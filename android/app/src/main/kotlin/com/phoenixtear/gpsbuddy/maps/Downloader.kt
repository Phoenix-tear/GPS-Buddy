package com.phoenixtear.gpsbuddy.maps

import org.json.JSONObject
import java.io.IOException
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

    @Volatile
    private var stop = false

    @Volatile
    var current: String? = null
        private set

    fun addListener(l: (JSONObject) -> Unit) = listeners.add(l)
    fun removeListener(l: (JSONObject) -> Unit) = listeners.remove(l)
    fun report(id: String) = store.db.region(id).let { r -> listeners.forEach { it(r) } }

    fun pause(id: String) {
        if (current == id) stop = true
        val status = store.db.region(id).getString("status")
        if (status == "downloading" || status == "waiting") store.db.set(id, "status" to "paused", "message" to "")
        report(id)
    }

    /** Blocks until the part is finished, paused or failed. Only one map is loaded at a time. */
    @Synchronized
    fun run(id: String) {
        val db = store.db
        stop = false
        current = id
        try {
            val region = db.region(id)
            // Not "partsDone", because files can also be damaged or deleted later.
            val part = db.firstOpenPart(id)
            if (part == null) {
                db.set(id, "parts_done" to region.getInt("parts"))
                store.verify(id)
                return
            }
            if (!waitForNetwork(id, region.getBoolean("wifiOnly"))) return
            db.set(id, "status" to "downloading", "message" to "")
            report(id)
            val budget = VectorBudget(db.vectorBytes(id, part))
            while (!stop) {
                val batch = db.missing(id, part, 400)
                if (batch.isEmpty()) break
                if (store.freeBytes() < KEEP_FREE) return fail(id, "The phone is almost full. Free some storage space and try again.")
                val outcome = load(batch, budget)
                db.refresh(id)
                if (stop) break
                if (outcome.full) {
                    db.moveVectorRestToNewPart(id, part)
                } else if (outcome.failed > 0) {
                    if (network(region.getBoolean("wifiOnly")) != null) {
                        if (!waitForNetwork(id, region.getBoolean("wifiOnly"))) return
                        db.set(id, "status" to "downloading", "message" to "")
                    } else {
                        return fail(id, "The map server did not answer for ${outcome.failed} map pieces (${outcome.reason}). Try again later.")
                    }
                }
                report(id)
            }
            if (stop) return
            val next = db.firstOpenPart(id)
            db.set(id, "parts_done" to (next ?: db.region(id).getInt("parts")))
            if (next != null) db.set(id, "status" to "part_done", "message" to "") else store.verify(id)
        } catch (e: IOException) {
            fail(id, "The map could not be saved. Check the free storage space.")
        } finally {
            current = null
            runCatching { report(id) }
        }
    }

    private fun fail(id: String, message: String) = store.db.set(id, "status" to "failed", "message" to message)

    private class Outcome(val failed: Int, val reason: String, val full: Boolean)

    private fun load(batch: List<Tile>, budget: VectorBudget): Outcome {
        val queue = ConcurrentLinkedQueue(batch)
        val failed = AtomicInteger()
        val done = AtomicInteger()
        val id = current
        var reason = ""
        var broken: IOException? = null
        var full = false
        List(TileNet.PARALLEL) {
            thread(name = "tiles-$it") {
                while (!stop && broken == null) {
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
                        // Nothing exists there. An empty file remembers this for vector tiles, others show the lower zoom.
                        TileNet.Answer.Missing -> if (t.source == "vector") store.save(t, ByteArray(0)) else store.db.dropFromRegions(t)
                        is TileNet.Answer.Failed -> {
                            failed.incrementAndGet()
                            reason = a.reason
                        }
                    }
                    if (done.incrementAndGet() % 25 == 0 && id != null) {
                        store.db.refresh(id)
                        report(id)
                    }
                }
            }
        }.forEach(Thread::join)
        broken?.let { throw it }
        return Outcome(failed.get(), reason, full)
    }

    /** Returns false when it was stopped or waited too long. */
    private fun waitForNetwork(id: String, wifiOnly: Boolean): Boolean {
        val until = System.nanoTime() + WAIT_AT_MOST
        var shown = ""
        while (true) {
            val problem = network(wifiOnly) ?: return !stop
            if (stop) return false
            if (System.nanoTime() > until) {
                store.db.set(id, "status" to "paused", "message" to problem)
                return false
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
