package com.phoenixtear.gpsbuddy.files

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.exifinterface.media.ExifInterface
import com.phoenixtear.gpsbuddy.record.RecorderDb
import com.phoenixtear.gpsbuddy.record.long
import com.phoenixtear.gpsbuddy.record.real
import com.phoenixtear.gpsbuddy.record.text
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/** Where the photo was taken. Only what is really known. */
data class PhotoFacts(val t: Long, val lat: Double?, val lon: Double?, val altM: Double?, val speedMps: Double?, val headingDeg: Double?, val fixAt: Long?, val demo: Boolean = false)

/** Saves each photo twice in the phone's gallery (stamped and clean) and remembers it with its journey. */
class PhotoStore(private val context: Context, private val db: RecorderDb) {
    private val previews = File(context.filesDir, "photos").apply { mkdirs() }

    fun save(journeyId: String?, clean: ByteArray, stamped: ByteArray, facts: PhotoFacts, zone: TimeZone = TimeZone.getDefault()): JSONObject {
        val id = UUID.randomUUID().toString()
        val taken = if (facts.demo) System.currentTimeMillis() else facts.t
        val name = "GPS-Buddy-" + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).apply { timeZone = zone }.format(Date(taken))
        val stampedUri = toGallery("$name.jpg", withExif(stamped, facts, zone))
        val cleanUri = toGallery("$name-clean.jpg", withExif(clean, facts, zone))
        remember(id, journeyId, facts.t, cleanUri, stampedUri, facts, facts.fixAt?.let { facts.t - it }, stamped)
        return photo(id)!!
    }

    /** From a backup. The pictures have their EXIF data already. */
    fun restore(o: JSONObject, journeyId: String?, clean: ByteArray?, stamped: ByteArray) {
        fun real(k: String) = if (o.isNull(k)) null else o.getDouble(k)
        val id = o.getString("id")
        val stampedUri = toGallery("GPS-Buddy-$id.jpg", stamped)
        val cleanUri = clean?.let { toGallery("GPS-Buddy-$id-clean.jpg", it) } ?: stampedUri
        val facts = PhotoFacts(o.getLong("t_utc_ms"), real("lat"), real("lon"), real("alt_msl_m"), real("speed_mps"), null, null)
        remember(id, journeyId, facts.t, cleanUri, stampedUri, facts, if (o.isNull("fix_age_ms")) null else o.getLong("fix_age_ms"), stamped)
    }

    private fun remember(id: String, journeyId: String?, t: Long, clean: Uri, stamped: Uri, f: PhotoFacts, ageMs: Long?, picture: ByteArray) {
        smaller(picture, PREVIEW_PX)?.let { File(previews, "$id.jpg").writeBytes(it) }
        db.writableDatabase.insertWithOnConflict("photo", null, ContentValues().apply {
            put("id", id)
            put("journey_id", journeyId)
            put("t_utc_ms", t)
            put("clean_uri", clean.toString())
            put("stamped_uri", stamped.toString())
            put("lat", f.lat)
            put("lon", f.lon)
            put("alt_msl_m", f.altM)
            put("speed_mps", f.speedMps)
            put("fix_age_ms", ageMs)
        }, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun photos(journeyId: String): JSONArray = query("journey_id = ?", journeyId)
    fun photo(id: String): JSONObject? = query("id = ?", id).optJSONObject(0)

    private fun query(where: String, arg: String): JSONArray {
        val out = JSONArray()
        db.readableDatabase.rawQuery("SELECT * FROM photo WHERE $where ORDER BY t_utc_ms", arrayOf(arg)).use { c ->
            while (c.moveToNext()) {
                val id = c.text("id")
                out.put(JSONObject().put("id", id).put("journeyId", c.text("journey_id") ?: JSONObject.NULL).put("t", c.long("t_utc_ms"))
                    .put("cleanUri", c.text("clean_uri")).put("stampedUri", c.text("stamped_uri")).put("src", "/photos/$id").put("cleanSrc", "/photos/$id-clean")
                    .put("lat", c.real("lat") ?: JSONObject.NULL).put("lon", c.real("lon") ?: JSONObject.NULL).put("altMsl", c.real("alt_msl_m") ?: JSONObject.NULL)
                    .put("speed", c.real("speed_mps") ?: JSONObject.NULL).put("fixAgeMs", c.long("fix_age_ms") ?: JSONObject.NULL))
            }
        }
        return out
    }

    /** Picture for the app's own screens: "{id}" or "{id}-clean". */
    fun picture(name: String): ByteArray? {
        val id = name.removeSuffix("-clean")
        if (!UUID_TEXT.matches(id)) return null
        val preview = File(previews, "$id.jpg")
        if (name == id && preview.exists()) return preview.readBytes()
        val uri = photo(id)?.getString(if (name == id) "stampedUri" else "cleanUri") ?: return null
        return read(uri)?.let { smaller(it, PREVIEW_PX) ?: it }
    }

    /** Null when the user deleted the picture in the gallery. */
    fun read(uri: String): ByteArray? = runCatching { context.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() } }.getOrNull()
    fun preview(id: String): ByteArray? = File(previews, "$id.jpg").takeIf { it.exists() }?.readBytes()

    fun withExif(jpeg: ByteArray, f: PhotoFacts, zone: TimeZone): ByteArray {
        require(jpeg.size > 4 && jpeg[0] == 0xFF.toByte() && jpeg[1] == 0xD8.toByte()) { "The photo is damaged." }
        val file = File.createTempFile("photo", ".jpg", context.cacheDir)
        try {
            file.writeBytes(jpeg)
            ExifInterface(file).apply {
                // A photo during a demo was really taken here and now, not where the demo is.
                val taken = if (f.demo) System.currentTimeMillis() else f.t
                if (f.demo) setAttribute(ExifInterface.TAG_IMAGE_DESCRIPTION, "GPS Buddy demo journey")
                val local = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).apply { timeZone = zone }.format(Date(taken))
                val offset = zone.getOffset(taken) / 60_000
                val offsetText = String.format(Locale.US, "%s%02d:%02d", if (offset < 0) "-" else "+", Math.abs(offset) / 60, Math.abs(offset) % 60)
                setAttribute(ExifInterface.TAG_DATETIME, local)
                setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, local)
                setAttribute(ExifInterface.TAG_DATETIME_DIGITIZED, local)
                setAttribute(ExifInterface.TAG_OFFSET_TIME, offsetText)
                setAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL, offsetText)
                setAttribute(ExifInterface.TAG_SOFTWARE, "GPS Buddy")
                setAttribute(ExifInterface.TAG_ORIENTATION, "1")
                if (!f.demo && f.lat != null && f.lon != null) {
                    setLatLong(f.lat, f.lon)
                    val fixed = Date(f.fixAt ?: f.t)
                    setAttribute(ExifInterface.TAG_GPS_DATESTAMP, utc("yyyy:MM:dd").format(fixed))
                    setAttribute(ExifInterface.TAG_GPS_TIMESTAMP, utc("HH:mm:ss").format(fixed))
                    f.altM?.let { setAltitude(it) }
                    f.speedMps?.let {
                        setAttribute(ExifInterface.TAG_GPS_SPEED_REF, "K")
                        setAttribute(ExifInterface.TAG_GPS_SPEED, "${Math.round(it * 360)}/100")
                    }
                    f.headingDeg?.let {
                        setAttribute(ExifInterface.TAG_GPS_TRACK_REF, "T")
                        setAttribute(ExifInterface.TAG_GPS_TRACK, "${Math.round(it * 100)}/100")
                    }
                }
                saveAttributes()
            }
            return file.readBytes()
        } finally {
            file.delete()
        }
    }

    private fun utc(pattern: String) = SimpleDateFormat(pattern, Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }

    private fun toGallery(name: String, jpeg: ByteArray): Uri {
        if (Build.VERSION.SDK_INT < 29) return toOldGallery(name, jpeg)
        val r = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$ALBUM")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = checkNotNull(r.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)) { "The gallery did not accept the photo." }
        try {
            checkNotNull(r.openOutputStream(uri)) { "The gallery did not accept the photo." }.use { it.write(jpeg) }
            r.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            r.delete(uri, null, null)
            throw e
        }
        return uri
    }

    @Suppress("DEPRECATION") // Android 8 and 9 have no other way.
    private fun toOldGallery(name: String, jpeg: ByteArray): Uri {
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM)
        check(dir.isDirectory || dir.mkdirs()) { "Allow storage in the settings, so photos can be saved." }
        var file = File(dir, name)
        var n = 2
        while (file.exists()) file = File(dir, name.replace(".jpg", "-${n++}.jpg"))
        file.writeBytes(jpeg)
        MediaScannerConnection.scanFile(context, arrayOf(file.path), arrayOf("image/jpeg"), null)
        return Shared.uri(context, file)
    }

    private fun smaller(jpeg: ByteArray, maxPx: Int): ByteArray? {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, size)
        if (size.outWidth <= 0) return null
        var sample = 1
        while (maxOf(size.outWidth, size.outHeight) / (sample * 2) >= maxPx) sample *= 2
        val b = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        return ByteArrayOutputStream().use { out ->
            b.compress(Bitmap.CompressFormat.JPEG, 85, out)
            b.recycle()
            out.toByteArray()
        }
    }

    companion object {
        const val ALBUM = "GPS Buddy"
        private const val PREVIEW_PX = 1280
        val UUID_TEXT = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    }
}
