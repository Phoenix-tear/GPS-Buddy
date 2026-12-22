package com.phoenixtear.gpsbuddy.files

import android.content.ContentValues
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import com.phoenixtear.gpsbuddy.record.RecorderDb
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/**
 * One ZIP file with everything: manifest.json, one JSON file for each journey with every column of the database, and the photos.
 * Journeys are handled one after the other, so a large collection does not have to fit into memory.
 */
class Backup(private val db: RecorderDb, private val photos: PhotoStore) {
    data class Result(var journeys: Int = 0, var points: Int = 0, var photos: Int = 0, var skipped: Int = 0, var photosFailed: Int = 0, var settings: String? = null) {
        fun json(): JSONObject = JSONObject().put("journeys", journeys).put("points", points).put("photos", photos).put("skipped", skipped).put("photosFailed", photosFailed).put("settings", settings ?: JSONObject.NULL)
    }

    fun write(out: OutputStream, withPhotos: Boolean, settings: String? = null): Result {
        val result = Result()
        val sql = db.readableDatabase
        ZipOutputStream(out.buffered()).use { zip ->
            zip.entry("manifest.json", JSONObject().put("format", FORMAT).put("version", 1).put("database", RecorderDb.VERSION).put("madeAt", System.currentTimeMillis()).toString().toByteArray())
            if (settings != null) zip.entry("settings.json", settings.toByteArray())
            val ids = sql.rawQuery("SELECT id FROM journey WHERE status = 'finished' AND deleted_at IS NULL ORDER BY started_at_utc", null).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }
            for (id in ids) {
                val journey = sql.rawQuery("SELECT * FROM journey WHERE id = ?", arrayOf(id)).use { c -> c.moveToFirst(); record(c) }
                val points = table(sql, "point", id, setOf("id", "journey_id"))
                val pictures = rows(sql, "SELECT * FROM photo WHERE journey_id = ? ORDER BY t_utc_ms", id)
                val o = JSONObject().put("journey", journey).put("points", points).put("events", table(sql, "event", id, setOf("id", "journey_id"))).put("photos", pictures)
                zip.entry("journeys/$id.json", o.toString().toByteArray())
                result.journeys++
                result.points += points.getJSONArray("rows").length()
                if (withPhotos) result.photos += writePhotos(zip, pictures)
            }
            val loose = rows(sql, "SELECT * FROM photo WHERE journey_id IS NULL ORDER BY t_utc_ms", null)
            if (loose.length() > 0) {
                zip.entry("photos.json", loose.toString().toByteArray())
                if (withPhotos) result.photos += writePhotos(zip, loose)
            }
        }
        return result
    }

    private fun writePhotos(zip: ZipOutputStream, list: JSONArray): Int {
        var n = 0
        for (i in 0 until list.length()) {
            val p = list.getJSONObject(i)
            val id = p.getString("id")
            // When the user deleted the picture in the gallery, the app's small copy is still better than nothing.
            val stamped = photos.read(p.getString("stamped_uri")) ?: photos.preview(id) ?: continue
            zip.entry("photos/$id.jpg", stamped)
            photos.read(p.getString("clean_uri"))?.let { zip.entry("photos/$id-clean.jpg", it) }
            n++
        }
        return n
    }

    /** Adds everything that is not on the phone yet. Nothing that exists is changed. */
    fun read(input: InputStream, temp: File): Result {
        input.use { i -> temp.outputStream().use { i.copyTo(it) } }
        val zip = try {
            ZipFile(temp)
        } catch (e: java.util.zip.ZipException) {
            throw IllegalArgumentException("This is not a GPS Buddy backup, or the file is damaged.", e)
        }
        zip.use {
            val manifest = it.text("manifest.json")?.let(::JSONObject)
            require(manifest?.optString("format") == FORMAT) { "This is not a GPS Buddy backup." }
            require(manifest.getInt("version") <= 1) { "This backup was made by a newer version. Update the app first." }
            val result = Result()
            for (e in it.entries()) {
                if (!JOURNEY_FILE.matches(e.name)) continue
                restore(it, JSONObject(it.text(e.name)!!), result)
            }
            it.text("photos.json")?.let { text -> restorePhotos(it, JSONArray(text), null, result) }
            result.settings = it.text("settings.json")
            return result
        }
    }

    private fun restore(zip: ZipFile, o: JSONObject, result: Result) {
        val sql = db.writableDatabase
        val journey = o.getJSONObject("journey")
        val id = journey.getString("id")
        require(PhotoStore.UUID_TEXT.matches(id)) { "The backup is damaged." }
        val here = sql.rawQuery("SELECT deleted_at FROM journey WHERE id = ?", arrayOf(id)).use { c -> if (c.moveToFirst()) (if (c.isNull(0)) HERE else DELETED) else MISSING }
        if (here == HERE) {
            result.skipped++
            // Photos that could not be saved the first time get another chance.
            restorePhotos(zip, o.getJSONArray("photos"), id, result)
            return
        }
        val points = o.getJSONObject("points")
        sql.beginTransaction()
        try {
            if (here == DELETED) sql.delete("journey", "id = ?", arrayOf(id))
            insert(sql, "journey", journey.keys().asSequence().associateWith { k -> journey.get(k) })
            insertTable(sql, "point", id, points)
            insertTable(sql, "event", id, o.getJSONObject("events"))
            sql.setTransactionSuccessful()
        } finally {
            sql.endTransaction()
        }
        result.journeys++
        result.points += points.getJSONArray("rows").length()
        restorePhotos(zip, o.getJSONArray("photos"), id, result)
    }

    private fun restorePhotos(zip: ZipFile, list: JSONArray, journeyId: String?, result: Result) {
        for (i in 0 until list.length()) {
            val p = list.getJSONObject(i)
            val id = p.getString("id")
            if (!PhotoStore.UUID_TEXT.matches(id)) continue
            // The same photo may be here already, for example without its journey. Then no second copy goes to the gallery.
            val known = db.readableDatabase.rawQuery("SELECT 1 FROM photo WHERE id = ?", arrayOf(id)).use { c -> c.moveToFirst() }
            if (known) {
                if (journeyId != null) db.writableDatabase.update("photo", ContentValues().apply { put("journey_id", journeyId) }, "id = ?", arrayOf(id))
                continue
            }
            val stamped = zip.bytes("photos/$id.jpg") ?: continue
            try {
                photos.restore(p, journeyId, zip.bytes("photos/$id-clean.jpg"), stamped)
                result.photos++
            } catch (_: Exception) {
                // One photo must not stop the journeys that come after it. The user is told the number.
                result.photosFailed++
            }
        }
    }

    private fun insertTable(sql: SQLiteDatabase, table: String, journeyId: String, o: JSONObject) {
        val names = o.getJSONArray("columns").let { a -> List(a.length()) { a.getString(it) } }
        val rows = o.getJSONArray("rows")
        for (i in 0 until rows.length()) {
            val r = rows.getJSONArray(i)
            insert(sql, table, names.withIndex().associate { (k, n) -> n to r.get(k) } + ("journey_id" to journeyId))
        }
    }

    private val columns = mutableMapOf<String, Set<String>>()

    /** Only columns that this version has. So backups of other versions work too. */
    private fun insert(sql: SQLiteDatabase, table: String, values: Map<String, Any?>) {
        val known = columns.getOrPut(table) { sql.rawQuery("SELECT * FROM $table LIMIT 0", null).use { it.columnNames.toSet() } }
        val v = ContentValues(values.size)
        for ((k, x) in values) if (k in known) when (x) {
            null, JSONObject.NULL -> v.putNull(k)
            is Int -> v.put(k, x)
            is Long -> v.put(k, x)
            is Number -> v.put(k, x.toDouble())
            else -> v.put(k, x.toString())
        }
        sql.insertOrThrow(table, null, v)
    }

    private fun table(sql: SQLiteDatabase, table: String, journeyId: String, without: Set<String>): JSONObject =
        sql.rawQuery("SELECT * FROM $table WHERE journey_id = ? ORDER BY id", arrayOf(journeyId)).use { c ->
            val use = c.columnNames.indices.filter { c.getColumnName(it) !in without }
            val rows = JSONArray()
            while (c.moveToNext()) rows.put(JSONArray().apply { use.forEach { put(value(c, it)) } })
            JSONObject().put("columns", JSONArray(use.map { c.getColumnName(it) })).put("rows", rows)
        }

    private fun rows(sql: SQLiteDatabase, query: String, arg: String?): JSONArray =
        sql.rawQuery(query, arg?.let { arrayOf(it) }).use { c -> JSONArray().apply { while (c.moveToNext()) put(record(c)) } }

    private fun record(c: Cursor) = JSONObject().apply { for (i in 0 until c.columnCount) put(c.getColumnName(i), value(c, i)) }

    private fun value(c: Cursor, i: Int): Any = when (c.getType(i)) {
        Cursor.FIELD_TYPE_NULL -> JSONObject.NULL
        Cursor.FIELD_TYPE_INTEGER -> c.getLong(i)
        Cursor.FIELD_TYPE_FLOAT -> c.getDouble(i)
        else -> c.getString(i)
    }

    private fun ZipOutputStream.entry(name: String, bytes: ByteArray) {
        putNextEntry(ZipEntry(name))
        write(bytes)
        closeEntry()
    }

    private fun ZipFile.bytes(name: String): ByteArray? = getEntry(name)?.let { e -> getInputStream(e).use { it.readBytes() } }
    private fun ZipFile.text(name: String): String? = bytes(name)?.toString(Charsets.UTF_8)

    private companion object {
        const val FORMAT = "gps-buddy-backup"
        const val MISSING = 0
        const val DELETED = 1
        const val HERE = 2
        val JOURNEY_FILE = Regex("journeys/[0-9a-f-]{36}\\.json")
    }
}
