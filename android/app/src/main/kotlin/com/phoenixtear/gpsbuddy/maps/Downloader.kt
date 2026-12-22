package com.phoenixtear.gpsbuddy.maps

import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Counts OpenFreeMap's 50 MB for one download. Room for every running request is kept free, so the limit is never crossed. */
private class VectorBudget(private var done: Long) {
    private var running = 0
    private var largest = 1_000_000L

    @Synchronized
    fun reserve(): Boolean {
        if (done + (running + 1) * largest > TileDb.VECTOR_BYTES) return false
        running++
        return true
    }

    @Synchronized
    fun used(bytes: Int) {
        running--
        done += bytes
        largest = maxOf(largest, bytes.toLong())
    }
}

/** Loads one part of a saved map. What is on the phone already is skipped, so it always continues where it stopped. */
class Downloader(private val store: TileStore, private val network: (wifiOnly: Boolean) -> String?, private val waitMs: Long = 5000) {
    private val listeners = CopyOnWriteArraySet<(JSONObject) -> Unit>()

    /** What the user wants to have loaded. Pausing takes it out, and the running work notices that. */
    private val wanted = ConcurrentHashMap.newKeySet<String>()
    /** Asked for, but its job has not begun. */
    private val queued = ConcurrentHashMap.newKeySet<String>()

    @Volatile
    var current: String? = null
        private set

    fun addListener(l: (JSONObject) -> Unit) = listeners.add(l)
    fun removeListener(l: (JSONObject) -> Unit) = listeners.remove(l)
    fun report(id: String) = store.db.region(id).let { r -> listeners.forEach { it(r) } }

    fun isWanted(id: String) = wanted.contains(id)

    /** Returns true when a job with runWanted() has to be started for it. */
    fun want(id: String): Boolean {
        wanted.add(id)
        return queued.add(id)
    }

    fun pauseAll() = wanted.toList().forEach { runCatching { pause(it) } }

    fun pause(id: String) {
        wanted.remove(id)
        val status = store.db.region(id).getString("status")
        if (status == "downloading" || status == "waiting") store.db.set(id, "status" to "paused", "message" to "")
        report(id)
    }

    fun run(id: String) {
        want(id)
        runWanted(id)
    }

    /** Blocks until the part is finished, paused or failed. Only one map is loaded at a time. Does nothing when it was paused before its turn. */
    @Synchronized
    fun runWanted(id: String) {
        queued.remove(id)
        if (!isWanted(id)) return
        current = id
        var stopped = false
        try {
            stopped = !work(id)
        } catch (e: IOException) {
            fail(id, "The map could not be saved. Check the free storage space.")
        } finally {
            // Finished or failed: a second job of the same map must not start the next part, only the user does.
            if (!stopped) wanted.remove(id)
            else if (!isWanted(id)) store.db.set(id, "status" to "paused", "message" to "")
            current = null
            runCatching { report(id) }
        }
    }

    /** Returns false when the user stopped it. */
    private fun work(id: String): Boolean {
        val db = store.db
        val region = db.region(id)
        // Not "partsDone", because files can also be damaged or deleted later.
        val part = db.firstOpenPart(id)
        if (part == null) {
            db.set(id, "parts_done" to region.getInt("parts"))
            store.verify(id)
            return true
        }
        val wifiOnly = region.getBoolean("wifiOnly")
        val budget = VectorBudget(db.vectorBytes(id, part))
        while (true) {
            when (waitForNetwork(id, wifiOnly)) {
                Wait.STOPPED -> return false
                Wait.TOO_LONG -> return true
                Wait.READY -> Unit
            }
            db.set(id, "status" to "downloading", "message" to "")
            report(id)
            val batch = db.missing(id, part, 400)
            if (batch.isEmpty()) break
            if (store.freeBytes() < KEEP_FREE) {
                fail(id, "The phone is almost full. Free some storage space and try again.")
                return true
            }
            val outcome = load(id, batch, budget)
            db.refresh(id)
            if (!isWanted(id)) return false
            if (outcome.full) {
                db.moveVectorRestToNewPart(id, part)
            } else if (outcome.failed > 0 && network(wifiOnly) == null) {
                fail(id, "The map server did not answer for ${outcome.failed} map pieces (${outcome.reason}). Try again later.")
                return true
            }
        }
        val next = db.firstOpenPart(id)
        db.set(id, "parts_done" to (next ?: db.region(id).getInt("parts")))
        if (next != null) db.set(id, "status" to "part_done", "message" to "") else store.verify(id)
        return true
    }

    private fun fail(id: String, message: String) = store.db.set(id, "status" to "failed", "message" to message)

    private class Outcome(val failed: Int, val reason: String, val full: Boolean)

    private fun load(id: String, batch: List<Tile>, budget: VectorBudget): Outcome {
        val queue = ConcurrentLinkedQueue(batch)
        val failed = AtomicInteger()
        val done = AtomicInteger()
        val missing = ConcurrentLinkedQueue<Tile>()
        var reason = ""
        var broken: IOException? = null
        var full = false
        List(TileNet.PARALLEL) {
            thread(name = "tiles-$it") {
                while (isWanted(id) && broken == null) {
                    // Several failures one after the other: the connection is gone. Stop instead of trying all tiles.
                    if (failed.get() >= 8) break
                    val t = queue.poll() ?: break
                    if (t.source == "vector" && !budget.reserve()) {
                        full = true
                        continue
                    }
                    val a = store.net.load(t, 5)
                    if (t.source == "vector") budget.used((a as? TileNet.Answer.Tile)?.bytes?.size ?: 0)
                    when (a) {
                        is TileNet.Answer.Tile -> try {
                            store.save(t, a.bytes)
                        } catch (e: IOException) {
                            broken = e
                        }
                        TileNet.Answer.Missing -> missing.add(t)
                        is TileNet.Answer.Failed -> {
                            failed.incrementAndGet()
                            reason = a.reason
                        }
                    }
                    if (done.incrementAndGet() % 25 == 0) {
                        store.db.refresh(id)
                        report(id)
                    }
                }
            }
        }.forEach(Thread::join)
        broken?.let { throw it }
        // Single tiles may not exist. But when many are "not found", or even the tile of the whole world, something between us and the server
        // answers wrongly, for example the login of a Wi-Fi. Then nothing is marked as finished.
        val wrong = missing.size > maxOf(5, batch.size / 20) || missing.map { it.source }.distinct().any { store.net.load(Tile(it, 0, 0, 0), 2) !is TileNet.Answer.Tile }
        if (wrong) return Outcome(failed.get() + missing.size, "HTTP 404", full)
        // Nothing exists there. An empty file remembers this for vector tiles, others show the lower zoom.
        for (t in missing) if (t.source == "vector") store.save(t, ByteArray(0)) else store.db.dropFromRegions(t)
        return Outcome(failed.get(), reason, full)
    }

    private enum class Wait { READY, STOPPED, TOO_LONG }

    private fun waitForNetwork(id: String, wifiOnly: Boolean): Wait {
        val until = System.nanoTime() + WAIT_AT_MOST
        var shown = ""
        while (true) {
            if (!isWanted(id)) return Wait.STOPPED
            val problem = network(wifiOnly) ?: return Wait.READY
            if (System.nanoTime() > until) {
                store.db.set(id, "status" to "paused", "message" to problem)
                return Wait.TOO_LONG
            }
            if (problem != shown) {
                shown = problem
                store.db.set(id, "status" to "waiting", "message" to problem)
                report(id)
            }
            Thread.sleep(waitMs)
        }
    }

    private companion object {
        const val KEEP_FREE = 300_000_000L
        const val WAIT_AT_MOST = 1_800_000_000_000
    }
}
