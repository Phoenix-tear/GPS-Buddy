package com.phoenixtear.gpsbuddy.maps

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Semaphore

/** Downloads tiles. The map view and saved maps share the same four connections, so the free servers are never overloaded. */
class TileNet(
    private val userAgent: String,
    private val servers: Map<String, String> = SERVERS,
    private val vectorIndex: String = "https://tiles.openfreemap.org/planet",
    private val pauseMs: Long = 1000,
) {
    sealed interface Answer {
        class Tile(val bytes: ByteArray) : Answer
        /** The server has no such tile. Asking again would not help. */
        data object Missing : Answer
        data class Failed(val reason: String) : Answer
    }

    private val slots = Semaphore(PARALLEL, true)
    private var vectorUrl: String? = null
    private var vectorUrlAt = 0L

    /** quick: for the map on the screen, which can show something coarser instead of waiting. */
    fun load(t: Tile, attempts: Int, quick: Boolean = false): Answer {
        var last: Answer = Answer.Failed("not tried")
        for (attempt in 0 until attempts) {
            // Waits outside the connection limit: 1, 2, 4, 8 seconds.
            if (attempt > 0) Thread.sleep(pauseMs shl (attempt - 1))
            slots.acquire()
            try {
                last = once(t, quick)
            } finally {
                slots.release()
            }
            if (last !is Answer.Failed) return last
        }
        return last
    }

    private fun once(t: Tile, quick: Boolean): Answer = try {
        val template = if (t.source == "vector") vectorAddress(quick) else servers.getValue(t.source)
        val (code, body) = get(template.replace("{z}", "${t.z}").replace("{x}", "${t.x}").replace("{y}", "${t.y}"), quick)
        when {
            code == 404 || code == 410 -> Answer.Missing
            code == 204 && t.source == "vector" -> Answer.Tile(ByteArray(0))
            code != 200 -> Answer.Failed("HTTP $code")
            !TileCheck.valid(t.source, body) -> Answer.Failed("broken tile")
            else -> Answer.Tile(body)
        }
    } catch (e: IOException) {
        Answer.Failed(e.javaClass.simpleName)
    } catch (e: org.json.JSONException) {
        Answer.Failed("map list")
    }

    /** The address of OpenFreeMap's tiles changes every week, so it is asked again each day. */
    @Synchronized
    private fun vectorAddress(quick: Boolean): String {
        val now = System.nanoTime()
        vectorUrl?.let { if (now - vectorUrlAt < 86_400_000_000_000) return it }
        val (code, body) = get(vectorIndex, quick)
        if (code != 200) throw IOException("map list: HTTP $code")
        return JSONObject(String(body)).getJSONArray("tiles").getString(0).also {
            vectorUrl = it
            vectorUrlAt = now
        }
    }

    private fun get(address: String, quick: Boolean): Pair<Int, ByteArray> {
        val c = URL(address).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = if (quick) 5000 else 15_000
            c.readTimeout = if (quick) 10_000 else 30_000
            c.setRequestProperty("User-Agent", userAgent)
            val code = c.responseCode
            if (code !in 200..299) return code to ByteArray(0)
            val body = c.inputStream.use { it.readBytes() }
            return code to body
        } finally {
            // Keeps the connection open for the next tile when everything was read.
            if (Thread.currentThread().isInterrupted) c.disconnect()
        }
    }

    companion object {
        const val PARALLEL = 4
        private val SERVERS = mapOf(
            "satellite" to "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
            "terrain" to "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
        )
    }
}
