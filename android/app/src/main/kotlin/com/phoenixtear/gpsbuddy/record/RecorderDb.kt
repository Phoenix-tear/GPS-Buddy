package com.phoenixtear.gpsbuddy.record

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.core.Stats
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class JourneyRow(
    val id: String,
    val mode: String,
    val status: String,
    val isDemo: Boolean,
    val startedAt: Long,
    val startZone: String,
    val monoOffset: Long,
    val bootCount: Int,
)

/** All journeys, points, events, photos and saved maps. Upgrades run step by step and are tested in DatabaseTest. */
class RecorderDb(context: Context, name: String? = NAME, private val target: Int = VERSION) : SQLiteOpenHelper(context, name, null, target) {

    init {
        setWriteAheadLoggingEnabled(true)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        db.setForeignKeyConstraintsEnabled(true)
        // Each point is really on the disk before the next one comes, also when the battery dies.
        db.execSQL("PRAGMA synchronous=FULL")
    }

    override fun onCreate(db: SQLiteDatabase) = onUpgrade(db, 0, target)

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        for (v in oldVersion until newVersion) UPGRADES[v].forEach(db::execSQL)
    }

    // Journeys

    fun createJourney(o: JSONObject, now: Long, startedAt: Long, bootCount: Int): String {
        val id = UUID.randomUUID().toString()
        val v = ContentValues().apply {
            put("id", id)
            put("name", o.optString("name"))
            put("mode", o.getString("mode"))
            put("status", "recording")
            put("is_demo", if (o.optBoolean("isDemo")) 1 else 0)
            put("started_at_utc", startedAt)
            put("start_zone", o.getString("zone"))
            put("origin", o.jsonText("origin"))
            put("destination", o.jsonText("destination"))
            put("planned_route", o.jsonText("plannedRoute"))
            put("seat_side", o.jsonText("seatSide"))
            put("stats", statsJson(Stats()).toString())
            put("boot_count", bootCount)
            put("created_at", now)
            put("updated_at", now)
        }
        writableDatabase.insertOrThrow("journey", null, v)
        return id
    }

    fun openJourney(): JourneyRow? = readableDatabase.rawQuery(
        "SELECT id, mode, status, is_demo, started_at_utc, start_zone, mono_offset, boot_count FROM journey WHERE status <> 'finished' ORDER BY started_at_utc DESC LIMIT 1", null,
    ).use { c ->
        if (!c.moveToFirst()) null
        else JourneyRow(c.getString(0), c.getString(1), c.getString(2), c.getInt(3) == 1, c.getLong(4), c.getString(5), c.getLong(6), c.getInt(7))
    }

    fun setJourney(id: String, v: ContentValues) {
        v.put("updated_at", System.currentTimeMillis())
        writableDatabase.update("journey", v, "id = ?", arrayOf(id))
    }

    fun journeyJson(id: String): JSONObject? = queryJourneys("j.id = ?", arrayOf(id)).optJSONObject(0)

    fun listJourneys(includeDemo: Boolean): JSONArray =
        queryJourneys("j.deleted_at IS NULL AND j.status = 'finished'" + if (includeDemo) "" else " AND j.is_demo = 0", emptyArray())

    private fun queryJourneys(where: String, args: Array<String>): JSONArray {
        val out = JSONArray()
        readableDatabase.rawQuery(
            "SELECT j.*, (SELECT COUNT(*) FROM photo p WHERE p.journey_id = j.id) AS photo_count FROM journey j WHERE $where ORDER BY j.started_at_utc DESC", args,
        ).use { c -> while (c.moveToNext()) out.put(journeyJson(c)) }
        return out
    }

    private fun journeyJson(c: Cursor) = JSONObject().apply {
        put("id", c.text("id"))
        put("name", c.text("name"))
        put("mode", c.text("mode"))
        put("status", c.text("status"))
        put("isDemo", c.long("is_demo") == 1L)
        put("startedAt", c.long("started_at_utc"))
        put("endedAt", c.long("ended_at_utc") ?: JSONObject.NULL)
        put("startZone", c.text("start_zone"))
        put("endZone", c.text("end_zone") ?: JSONObject.NULL)
        for ((key, column) in JSON_COLUMNS) put(key, parseJson(c.text(column)))
        put("notes", c.text("notes"))
        put("photoCount", c.long("photo_count"))
        put("createdAt", c.long("created_at"))
        put("updatedAt", c.long("updated_at"))
    }

    fun patchJourney(id: String, patch: JSONObject) {
        val v = ContentValues()
        for (key in patch.keys()) when (key) {
            "name", "mode", "notes" -> v.put(key, patch.getString(key))
            "endZone" -> v.put("end_zone", patch.optString(key))
            "origin", "destination", "plannedRoute", "seatSide", "countries" -> v.put(JSON_COLUMNS.getValue(key), patch.jsonText(key))
            else -> throw IllegalArgumentException("Unknown field $key")
        }
        setJourney(id, v)
    }

    fun setDeleted(id: String, at: Long?) = setJourney(id, ContentValues().apply { put("deleted_at", at) })

    /** Deleted journeys stay for 30 days, in case the undo was missed. Then their data is really removed. */
    fun purgeDeleted(now: Long) {
        writableDatabase.delete("journey", "deleted_at IS NOT NULL AND deleted_at < ?", arrayOf((now - 30L * 86_400_000).toString()))
    }

    // Points

    fun insertPoint(journeyId: String, p: Point): Long = writableDatabase.insertOrThrow("point", null, pointValues(journeyId, p))

    private fun pointValues(journeyId: String, p: Point) = ContentValues(14).apply {
        val f = p.fix
        put("journey_id", journeyId)
        put("t_utc_ms", f.t)
        put("monotonic_ms", f.mono)
        put("lat", f.lat)
        put("lon", f.lon)
        put("alt_raw_m", f.altRaw)
        put("alt_msl_m", f.altMsl)
        put("speed_mps", p.speed)
        put("heading_deg", p.heading)
        put("h_acc_m", f.hAcc)
        put("v_acc_m", f.vAcc)
        put("sats_used", f.sats)
        put("pressure_hpa", f.pressure)
        put("flags", p.flags)
    }

    fun lastPoint(journeyId: String): Pair<Long, Point>? = readableDatabase.rawQuery("$SELECT_POINT WHERE journey_id = ? ORDER BY id DESC LIMIT 1", arrayOf(journeyId)).use { c ->
        if (c.moveToFirst()) c.getLong(0) to point(c) else null
    }

    fun forEachPoint(journeyId: String, visit: (Long, Point) -> Unit) {
        readableDatabase.rawQuery("$SELECT_POINT WHERE journey_id = ? ORDER BY id", arrayOf(journeyId)).use { c -> while (c.moveToNext()) visit(c.getLong(0), point(c)) }
    }

    /** One page of points as plain rows, see PointRow in src/recorder/types.ts. */
    fun points(journeyId: String, afterId: Long, from: Long, to: Long, maxPoints: Int): JSONObject {
        val range = "journey_id = ? AND t_utc_ms >= ? AND t_utc_ms <= ?"
        val args = arrayOf(journeyId, from.toString(), to.toString())
        val db = readableDatabase
        val (total, lastId) = db.rawQuery("SELECT COUNT(*), MAX(id) FROM point WHERE $range", args).use { c -> c.moveToFirst(); c.getInt(0) to c.getLong(1) }
        val step = if (maxPoints in 1 until total) (total + maxPoints - 1) / maxPoints else 1
        val rows = JSONArray()
        var last = 0L
        var more = false
        db.rawQuery("$SELECT_POINT WHERE $range ORDER BY id", args).use { c ->
            var i = 0
            while (c.moveToNext()) {
                val id = c.getLong(0)
                val keep = i++ % step == 0 || id == lastId || c.getInt(13) and KEEP_WHEN_THINNING != 0
                if (!keep || id <= afterId) continue
                if (rows.length() >= PAGE) {
                    more = true
                    break
                }
                rows.put(JSONArray().apply { for (k in 0..13) put(if (c.isNull(k)) JSONObject.NULL else if (k in INTEGERS) c.getLong(k) else c.getDouble(k)) })
                last = id
            }
        }
        return JSONObject().put("rows", rows).put("next", if (more) last else JSONObject.NULL).put("total", total)
    }

    // Events and photos

    fun insertEvent(journeyId: String, t: Long, type: String, data: String = "") {
        writableDatabase.insertOrThrow("event", null, ContentValues().apply {
            put("journey_id", journeyId)
            put("t_utc_ms", t)
            put("type", type)
            put("data", data)
        })
    }

    fun events(journeyId: String): JSONArray {
        val out = JSONArray()
        readableDatabase.rawQuery("SELECT id, t_utc_ms, type, data FROM event WHERE journey_id = ? ORDER BY t_utc_ms, id", arrayOf(journeyId)).use { c ->
            while (c.moveToNext()) out.put(JSONObject().put("id", c.getLong(0)).put("t", c.getLong(1)).put("type", c.getString(2)).put("data", c.getString(3)))
        }
        return out
    }

    companion object {
        const val NAME = "gps-buddy.db"
        const val PAGE = 5000
        private const val KEEP_WHEN_THINNING = 8 or 32
        private val INTEGERS = setOf(0, 1, 2, 11, 13)
        private const val SELECT_POINT =
            "SELECT id, t_utc_ms, monotonic_ms, lat, lon, alt_raw_m, alt_msl_m, speed_mps, heading_deg, h_acc_m, v_acc_m, sats_used, pressure_hpa, flags FROM point"
        private val JSON_COLUMNS = mapOf(
            "origin" to "origin", "destination" to "destination", "plannedRoute" to "planned_route", "seatSide" to "seat_side", "stats" to "stats", "countries" to "countries",
        )

        /** Entry n upgrades from version n to n + 1. Never change an entry that was released. Add a new one. */
        private val UPGRADES = listOf(
            listOf(
                """CREATE TABLE journey (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL, status TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0,
                    started_at_utc INTEGER NOT NULL, ended_at_utc INTEGER, start_zone TEXT NOT NULL, end_zone TEXT,
                    origin TEXT, destination TEXT, planned_route TEXT, seat_side TEXT, notes TEXT NOT NULL DEFAULT '', stats TEXT NOT NULL, countries TEXT,
                    mono_offset INTEGER NOT NULL DEFAULT 0, boot_count INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER)""",
                """CREATE TABLE point (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, journey_id TEXT NOT NULL REFERENCES journey(id) ON DELETE CASCADE,
                    t_utc_ms INTEGER NOT NULL, monotonic_ms INTEGER NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, alt_raw_m REAL, alt_msl_m REAL,
                    speed_mps REAL, heading_deg REAL, h_acc_m REAL, v_acc_m REAL, sats_used INTEGER, pressure_hpa REAL, flags INTEGER NOT NULL DEFAULT 0)""",
                "CREATE INDEX point_journey_time ON point(journey_id, t_utc_ms)",
                """CREATE TABLE event (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, journey_id TEXT NOT NULL REFERENCES journey(id) ON DELETE CASCADE,
                    t_utc_ms INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL DEFAULT '')""",
                "CREATE INDEX event_journey ON event(journey_id)",
                """CREATE TABLE photo (
                    id TEXT PRIMARY KEY, journey_id TEXT REFERENCES journey(id) ON DELETE SET NULL, t_utc_ms INTEGER NOT NULL,
                    clean_uri TEXT NOT NULL, stamped_uri TEXT NOT NULL, lat REAL, lon REAL, alt_msl_m REAL, speed_mps REAL, fix_age_ms INTEGER)""",
                "CREATE INDEX photo_journey ON photo(journey_id)",
            ),
            listOf(
                """CREATE TABLE offline_region (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, detail TEXT NOT NULL, geometry TEXT NOT NULL, stops TEXT NOT NULL,
                    status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', tiles_total INTEGER NOT NULL, tiles_done INTEGER NOT NULL DEFAULT 0,
                    bytes INTEGER NOT NULL DEFAULT 0, bytes_estimated INTEGER NOT NULL DEFAULT 0, parts INTEGER NOT NULL, parts_done INTEGER NOT NULL DEFAULT 0,
                    wifi_only INTEGER NOT NULL DEFAULT 1, verified_at INTEGER, created_at INTEGER NOT NULL)""",
                """CREATE TABLE offline_tile (
                    source TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, bytes INTEGER NOT NULL, last_used INTEGER NOT NULL,
                    PRIMARY KEY (source, z, x, y)) WITHOUT ROWID""",
                """CREATE TABLE region_tile (
                    region_id TEXT NOT NULL REFERENCES offline_region(id) ON DELETE CASCADE, part INTEGER NOT NULL,
                    source TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
                    PRIMARY KEY (region_id, source, z, x, y)) WITHOUT ROWID""",
                "CREATE INDEX region_tile_tile ON region_tile(source, z, x, y)",
            ),
        )
        val VERSION = UPGRADES.size

        fun point(c: Cursor): Point {
            fun real(i: Int) = if (c.isNull(i)) null else c.getDouble(i)
            val fix = RawFix(
                t = c.getLong(1), mono = c.getLong(2), lat = c.getDouble(3), lon = c.getDouble(4), altRaw = real(5), altMsl = real(6), speed = real(7), heading = real(8),
                hAcc = real(9), vAcc = real(10), sats = if (c.isNull(11)) null else c.getInt(11), pressure = real(12),
            )
            return Point(fix, fix.speed, fix.heading, c.getInt(13))
        }

        fun row(id: Long, p: Point) = JSONArray().apply {
            val f = p.fix
            for (v in listOf(id, f.t, f.mono, f.lat, f.lon, f.altRaw, f.altMsl, p.speed, p.heading, f.hAcc, f.vAcc, f.sats, f.pressure, p.flags)) put(v ?: JSONObject.NULL)
        }

        fun statsJson(s: Stats) = JSONObject().apply {
            put("distanceM", s.distanceM)
            put("durationMs", s.durationMs)
            put("movingMs", s.movingMs)
            put("maxAltM", s.maxAltM ?: JSONObject.NULL)
            put("minAltM", s.minAltM ?: JSONObject.NULL)
            put("maxSpeedMps", s.maxSpeedMps ?: JSONObject.NULL)
            put("avgSpeedMps", s.avgSpeedMps ?: JSONObject.NULL)
            put("coveragePct", s.coveragePct)
            put("points", s.points)
        }

        fun parseJson(text: String?): Any = if (text == null) JSONObject.NULL else JSONArray("[$text]").get(0)
    }
}

fun Cursor.text(name: String): String? = getColumnIndexOrThrow(name).let { if (isNull(it)) null else getString(it) }
fun Cursor.long(name: String): Long? = getColumnIndexOrThrow(name).let { if (isNull(it)) null else getLong(it) }
fun Cursor.real(name: String): Double? = getColumnIndexOrThrow(name).let { if (isNull(it)) null else getDouble(it) }

/** A field as JSON text, or null when it is missing. */
fun JSONObject.jsonText(key: String): String? = when (val v = opt(key)) {
    null, JSONObject.NULL -> null
    is String -> JSONObject.quote(v)
    else -> v.toString()
}
