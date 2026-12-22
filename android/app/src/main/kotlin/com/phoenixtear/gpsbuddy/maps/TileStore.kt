package com.phoenixtear.gpsbuddy.maps

import android.content.Context
import com.phoenixtear.gpsbuddy.UserAgent
import com.phoenixtear.gpsbuddy.record.Engine
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/** Every map tile goes through here: world map in the app, saved maps, cache, internet. */
class TileStore(
    private val folder: File,
    val db: TileDb,
    val net: TileNet,
    private val bundled: (String) -> ByteArray?,
    private val cacheLimit: Long = CACHE_LIMIT,
) {
    private val recentlyUsed = ConcurrentHashMap.newKeySet<Tile>()
    /** Tiles the server does not have or that just failed, with the time until which they are not asked again. */
    private val silent = ConcurrentHashMap<Tile, Long>()
    private val savedSinceTrim = java.util.concurrent.atomic.AtomicInteger()

    /** A Wi-Fi without internet lets every request wait until it fails. After a few failures the map stops asking for a while. */
    private val failures = java.util.concurrent.atomic.AtomicInteger()
    @Volatile private var quietUntil = Long.MIN_VALUE

    fun file(t: Tile) = File(folder, t.path)

    fun read(t: Tile): ByteArray? {
        val f = file(t)
        if (f.isFile) {
            val b = runCatching { f.readBytes() }.getOrNull()
            if (b != null) {
                recentlyUsed += t
                if (recentlyUsed.size > 300) noteUse()
                return b
            }
        }
        val ext = when (t.source) {
            "satellite" -> "jpg"
            "terrain" -> "png"
            else -> return null
        }
        return bundled("world-tiles/${t.path}.$ext")
    }

    private fun noteUse() {
        val now = recentlyUsed.toList()
        recentlyUsed.removeAll(now.toSet())
        db.used(now)
    }

    fun get(t: Tile, network: Boolean): ByteArray? {
        read(t)?.let { return it }
        val now = System.nanoTime()
        if (!network || now < quietUntil || (silent[t] ?: Long.MIN_VALUE) > now) return null
        val a = net.load(t, 1, quick = true)
        if (a !is TileNet.Answer.Failed) failures.set(0)
        else if (failures.incrementAndGet() >= TileNet.PARALLEL) quietUntil = System.nanoTime() + QUIET_NS
        return when (a) {
            is TileNet.Answer.Tile -> a.bytes.also { save(t, it) }
            TileNet.Answer.Missing -> null.also { silent[t] = System.nanoTime() + 3_600_000_000_000 }
            is TileNet.Answer.Failed -> null.also { silent[t] = System.nanoTime() + 5_000_000_000 }
        }
    }

    /** The phone has a new connection: ask again at once. */
    fun online() {
        failures.set(0)
        quietUntil = Long.MIN_VALUE
        silent.clear()
    }

    /** First under another name, then renamed. A crash can never leave half a tile. */
    @Throws(IOException::class)
    fun save(t: Tile, bytes: ByteArray) {
        val f = file(t)
        f.parentFile?.mkdirs()
        val part = File(f.path + "." + Thread.currentThread().id + ".part")
        try {
            part.writeBytes(bytes)
            if (!part.renameTo(f)) throw IOException("rename")
        } finally {
            part.delete()
        }
        db.saved(t, bytes.size)
        silent.remove(t)
        if (savedSinceTrim.incrementAndGet() >= 200) {
            savedSinceTrim.set(0)
            trim(cacheLimit)
        }
    }

    fun trim(limit: Long) {
        noteUse()
        val over = db.cacheBytes() - limit
        if (over > 0) remove(db.oldest(over + limit / 10))
    }

    private fun remove(tiles: List<Tile>) {
        db.forget(tiles)
        tiles.forEach { file(it).delete() }
    }

    fun clearCache() = remove(db.oldest(Long.MAX_VALUE))
    fun deleteRegion(id: String) = db.deleteRegion(id).forEach { file(it).delete() }

    /** Reads every file of a saved map. Broken or missing ones are taken off the list, so the next download gets them again. */
    fun verify(region: String): Int {
        val bad = db.allTiles(region).filter { t ->
            val b = runCatching { file(t).readBytes() }.getOrNull()
            b == null || !TileCheck.valid(t.source, b)
        }
        remove(bad)
        db.refresh(region)
        val r = db.region(region)
        if (bad.isEmpty()) db.set(region, "status" to "ready", "message" to "", "verified_at" to System.currentTimeMillis())
        else if (r.getString("status") == "ready" || r.getString("status") == "downloading") {
            db.set(region, "status" to "failed", "message" to "${bad.size} map pieces are missing or damaged. Download them again.", "verified_at" to null)
        }
        if (bad.isNotEmpty()) checkOthers(region)
        return bad.size
    }

    /** Saved maps share tiles. Another map that lost one is not ready any more either. */
    private fun checkOthers(region: String) {
        val all = db.regions()
        for (i in 0 until all.length()) {
            val id = all.getJSONObject(i).getString("id")
            if (id == region || all.getJSONObject(i).getString("status") != "ready") continue
            db.refresh(id)
            val r = db.region(id)
            val lost = r.getInt("tilesTotal") - r.getInt("tilesDone")
            if (lost > 0) db.set(id, "status" to "failed", "message" to "$lost map pieces are missing or damaged. Download them again.", "verified_at" to null)
        }
    }

    fun estimate(parts: org.json.JSONArray): JSONObject {
        var tiles = 0
        var have = 0
        for (p in 0 until parts.length()) for (g in 0 until parts.getJSONArray(p).length()) {
            val group = parts.getJSONArray(p).getJSONObject(g)
            val xy = group.getJSONArray("xy")
            for (i in 0 until xy.length() step 2) {
                tiles++
                if (file(Tile(group.getString("source"), group.getInt("z"), xy.getInt(i), xy.getInt(i + 1))).isFile) have++
            }
        }
        return JSONObject().put("tiles", tiles).put("alreadySaved", have).put("freeBytes", folder.usable()).put("measured", db.measured())
    }

    fun storage(databaseBytes: Long): JSONObject {
        noteUse()
        return JSONObject().put("regionBytes", db.regionBytes()).put("cacheBytes", db.cacheBytes()).put("cacheLimit", cacheLimit).put("databaseBytes", databaseBytes).put("freeBytes", folder.usable())
    }

    fun freeBytes() = folder.usable()

    companion object {
        const val CACHE_LIMIT = 300_000_000L
        private const val QUIET_NS = 30_000_000_000L
        private fun File.usable(): Long {
            mkdirs()
            return usableSpace
        }

        @Volatile
        private var instance: TileStore? = null

        fun get(context: Context): TileStore = instance ?: synchronized(this) {
            instance ?: run {
                val app = context.applicationContext
                val version = app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "dev"
                val assets = app.assets
                TileStore(File(app.filesDir, "tiles"), TileDb(Engine.get(app).db), TileNet(UserAgent.forVersion(version)), { path ->
                    try {
                        assets.open(path).use { it.readBytes() }
                    } catch (_: IOException) {
                        null
                    }
                }).also { instance = it }
            }
        }
    }
}
