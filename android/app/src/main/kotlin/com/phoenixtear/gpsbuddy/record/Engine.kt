package com.phoenixtear.gpsbuddy.record

import android.content.ContentValues
import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import com.phoenixtear.gpsbuddy.core.FixFilter
import com.phoenixtear.gpsbuddy.core.FlightPhase
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.core.Stats
import com.phoenixtear.gpsbuddy.core.StatsBuilder
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArraySet

interface PhoneClock {
    fun now(): Long
    fun elapsed(): Long
    fun bootCount(): Int
}

/**
 * Turns positions into a stored journey. Real GPS and demo journeys both go through accept().
 * It lives as long as the process and does not need the web view. After a restart it continues from the database.
 */
class Engine(val db: RecorderDb, private val clock: PhoneClock, val log: EventLog) {
    interface Listener {
        fun onFix(journeyId: String, rowId: Long, point: Point) {}
        fun onStateChanged() {}
        fun onError(code: String, message: String) {}
    }

    class Active(
        val id: String,
        val mode: String,
        val isDemo: Boolean,
        val startedAt: Long,
        val monoOffset: Long,
        internal val filter: FixFilter,
        internal val stats: StatsBuilder,
        internal val phase: FlightPhase,
        @Volatile var last: Point?,
    ) {
        @Volatile var paused = false
        internal var unsaved = 0
        fun stats(): Stats = stats.result()
    }

    @Volatile
    var active: Active? = null
        private set
    private val listeners = CopyOnWriteArraySet<Listener>()

    init {
        // A demo cannot continue after the app was closed. What it has so far is kept.
        db.openJourney()?.takeIf { it.isDemo }?.let { finish(it.id, it.startZone, it.startedAt) }
        db.purgeDeleted(clock.now())
    }

    fun addListener(l: Listener) = listeners.add(l)
    fun removeListener(l: Listener) = listeners.remove(l)

    @Synchronized
    fun start(options: JSONObject): Active {
        check(db.openJourney() == null) { "A journey is already being recorded." }
        val demo = options.optBoolean("isDemo")
        val startedAt = if (demo) options.optJSONObject("demoStart")?.getLong("t") ?: clock.now() else clock.now()
        val id = db.createJourney(options, clock.now(), startedAt, clock.bootCount())
        return Active(id, options.getString("mode"), demo, startedAt, 0, FixFilter(), StatsBuilder(), FlightPhase(), null).also {
            active = it
            log.add("Recording started, mode ${it.mode}${if (demo) ", demo" else ""}")
            listeners.forEach { l -> l.onStateChanged() }
        }
    }

    /** Continues the unfinished journey, after a pause or after the process was killed. Returns null when there is none. */
    @Synchronized
    fun resume(): Active? {
        val current = active
        if (current != null && !current.paused) return current
        val row = db.openJourney() ?: return null
        val a = current ?: restore(row)
        val wasPaused = row.status == "paused"
        if (wasPaused) {
            a.filter.markPause()
            db.insertEvent(a.id, timeNow(a), "resume")
        }
        a.paused = false
        active = a
        db.setJourney(a.id, ContentValues().apply { put("status", "recording") })
        log.add(if (wasPaused) "Recording resumed" else "Recording restored after a restart")
        listeners.forEach { it.onStateChanged() }
        return a
    }

    private fun restore(row: JourneyRow): Active {
        val stats = StatsBuilder()
        val phase = FlightPhase()
        var last: Point? = null
        db.forEachPoint(row.id) { _, p ->
            stats.add(p)
            phase.add(p)
            last = p
        }
        // The monotonic clock starts at zero when the phone starts. The offset makes the stored one continue.
        var offset = row.monoOffset
        val boot = clock.bootCount()
        val before = last
        if (boot != row.bootCount && before != null) {
            val away = (clock.now() - before.fix.t).coerceAtLeast(1)
            offset = before.fix.mono + away - clock.elapsed()
            db.setJourney(row.id, ContentValues().apply {
                put("mono_offset", offset)
                put("boot_count", boot)
            })
        }
        if (row.status == "recording") db.insertEvent(row.id, clock.now(), "service_restart")
        return Active(row.id, row.mode, row.isDemo, row.startedAt, offset, FixFilter(last), stats, phase, last)
    }

    @Synchronized
    fun pause() {
        val row = db.openJourney() ?: return
        if (row.status == "paused") return
        active?.paused = true
        db.setJourney(row.id, ContentValues().apply {
            put("status", "paused")
            active?.let { put("stats", RecorderDb.statsJson(it.stats()).toString()) }
        })
        db.insertEvent(row.id, active?.let(::timeNow) ?: clock.now(), "pause")
        log.add("Recording paused")
        listeners.forEach { it.onStateChanged() }
    }

    @Synchronized
    fun stop(zone: String): String? {
        val row = db.openJourney() ?: return null
        finish(row.id, zone, row.startedAt)
        active = null
        log.add("Recording finished")
        listeners.forEach { it.onStateChanged() }
        return row.id
    }

    private fun finish(id: String, zone: String, startedAt: Long) {
        val stats = active?.takeIf { it.id == id }?.stats() ?: StatsBuilder().also { b -> db.forEachPoint(id) { _, p -> b.add(p) } }.result()
        db.setJourney(id, ContentValues().apply {
            put("status", "finished")
            put("ended_at_utc", db.lastPoint(id)?.second?.fix?.t ?: startedAt)
            put("end_zone", zone)
            put("stats", RecorderDb.statsJson(stats).toString())
        })
    }

    /** One position from the GPS chip or the simulator. It is on the disk when this returns. */
    @Synchronized
    fun accept(raw: RawFix) {
        val a = active ?: return
        if (a.paused) return
        val fix = if (a.monoOffset == 0L) raw else raw.copy(mono = raw.mono + a.monoOffset)
        val result = a.filter.push(fix) as? FixFilter.Result.Accepted ?: return
        val p = result.point
        val id = try {
            db.insertPoint(a.id, p)
        } catch (e: Exception) {
            log.error("saving a point", e)
            listeners.forEach { it.onError("storage", "The phone could not save a position. Free some storage space.") }
            return
        }
        a.last = p
        a.stats.add(p)
        try {
            noteEvents(a, p, result.gapFrom)
        } catch (e: Exception) {
            // The position itself is safe. Statistics are counted again from the points.
            log.error("saving an event", e)
        }
        listeners.forEach { it.onFix(a.id, id, p) }
    }

    private fun noteEvents(a: Active, p: Point, gapFrom: Point?) {
        gapFrom?.let {
            db.insertEvent(a.id, it.fix.t, "gap_start")
            db.insertEvent(a.id, p.fix.t, "gap_end")
            log.add("GPS was missing for ${FixFilter.elapsed(it.fix, p.fix) / 1000} s")
        }
        if (a.mode == "plane") a.phase.add(p)?.let { db.insertEvent(a.id, p.fix.t, it) }
        if (++a.unsaved >= 30) {
            a.unsaved = 0
            db.setJourney(a.id, ContentValues().apply { put("stats", RecorderDb.statsJson(a.stats()).toString()) })
        }
    }

    /** Age of the last stored position. The phone's wall clock can be wrong or change, so it is not used. */
    fun lastPointAgeMs(): Long? = active?.takeIf { !it.isDemo }?.let { a -> a.last?.let { (clock.elapsed() + a.monoOffset - it.fix.mono).coerceAtLeast(0) } }

    /** A demo is played by the screen. When the screen was built again, the demo ends and is kept. */
    @Synchronized
    fun endDemo() {
        if (active?.isDemo == true) db.openJourney()?.let { stop(it.startZone) }
    }

    @Synchronized
    fun markMoment(note: String) {
        active?.let { db.insertEvent(it.id, timeNow(it), "moment", note) }
    }

    /** A demo has its own time, which can run faster. */
    private fun timeNow(a: Active) = if (a.isDemo) a.last?.fix?.t ?: a.startedAt else clock.now()

    @Synchronized
    fun state(): JSONObject {
        val row = db.openJourney()
        val a = active
        val status = when {
            row == null -> "idle"
            row.status == "paused" -> "paused"
            a != null -> "recording"
            else -> "interrupted"
        }
        val journey = row?.let { db.journeyJson(it.id) }
        if (journey != null && a != null) journey.put("stats", RecorderDb.statsJson(a.stats()))
        return JSONObject().put("status", status).put("journey", journey ?: JSONObject.NULL).put("lastPointId", row?.let { db.lastPoint(it.id)?.first } ?: JSONObject.NULL)
            .put("lastPointAgeMs", lastPointAgeMs() ?: JSONObject.NULL)
    }

    companion object {
        @Volatile
        private var instance: Engine? = null

        fun get(context: Context): Engine = instance ?: synchronized(this) {
            instance ?: run {
                val app = context.applicationContext
                val clock = object : PhoneClock {
                    override fun now() = System.currentTimeMillis()
                    override fun elapsed() = SystemClock.elapsedRealtime()
                    override fun bootCount() = Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, 0)
                }
                Engine(RecorderDb(app), clock, EventLog(app)).also { instance = it }
            }
        }
    }
}
