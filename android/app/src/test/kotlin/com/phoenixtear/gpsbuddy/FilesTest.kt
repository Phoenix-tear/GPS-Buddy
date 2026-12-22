package com.phoenixtear.gpsbuddy

import android.content.Context
import android.graphics.Bitmap
import androidx.exifinterface.media.ExifInterface
import androidx.test.core.app.ApplicationProvider
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.files.Backup
import com.phoenixtear.gpsbuddy.files.PhotoFacts
import com.phoenixtear.gpsbuddy.files.PhotoStore
import com.phoenixtear.gpsbuddy.files.Shared
import com.phoenixtear.gpsbuddy.record.RecorderDb
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.TimeZone

/** Photos with EXIF data, and backup and restore without any difference. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FilesTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val opened = mutableListOf<RecorderDb>()
    private fun db(name: String) = RecorderDb(context, name).also { opened += it }

    @After
    fun close() = opened.forEach { it.close() }

    private fun jpeg(): ByteArray = ByteArrayOutputStream().use { Bitmap.createBitmap(64, 48, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.JPEG, 90, it); it.toByteArray() }

    @Test
    fun writesPlaceAltitudeSpeedAndTimeIntoThePhoto() {
        val store = PhotoStore(context, db("exif.db"))
        val t = 1_767_643_200_000 // 2026-01-05 20:00 UTC, already the next day in India
        val facts = PhotoFacts(t, -32.246813, 77.189212, 10_668.4, 231.5, 12.34, t - 5000)
        val exif = ExifInterface(ByteArrayInputStream(store.withExif(jpeg(), facts, TimeZone.getTimeZone("Asia/Kolkata"))))
        assertEquals(-32.246813, exif.latLong!![0], 1e-5)
        assertEquals(77.189212, exif.latLong!![1], 1e-5)
        assertEquals(10_668.4, exif.getAltitude(0.0), 0.5)
        assertEquals("K", exif.getAttribute(ExifInterface.TAG_GPS_SPEED_REF))
        assertEquals(833.4, exif.getAttributeDouble(ExifInterface.TAG_GPS_SPEED, 0.0), 0.01)
        assertEquals(12.34, exif.getAttributeDouble(ExifInterface.TAG_GPS_TRACK, 0.0), 0.01)
        assertEquals("2026:01:06 01:30:00", exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL))
        assertEquals("+05:30", exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL))
        assertEquals("2026:01:05", exif.getAttribute(ExifInterface.TAG_GPS_DATESTAMP))
    }

    @Test
    fun inventsNothingWithoutGps() {
        val store = PhotoStore(context, db("exif2.db"))
        val exif = ExifInterface(ByteArrayInputStream(store.withExif(jpeg(), PhotoFacts(1_767_643_200_000, null, null, null, null, null, null), TimeZone.getTimeZone("UTC"))))
        assertNull(exif.latLong)
        assertNull(exif.getAttribute(ExifInterface.TAG_GPS_ALTITUDE))
        assertNull(exif.getAttribute(ExifInterface.TAG_GPS_SPEED))
        assertEquals("2026:01:05 20:00:00", exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL))
        assertThrows(IllegalArgumentException::class.java) { store.withExif(byteArrayOf(1, 2, 3, 4, 5), PhotoFacts(0, null, null, null, null, null, null), TimeZone.getTimeZone("UTC")) }
    }

    @Test
    fun aPhotoOfADemoHasNoFalsePlace() {
        val store = PhotoStore(context, db("exif3.db"))
        val exif = ExifInterface(ByteArrayInputStream(store.withExif(jpeg(), PhotoFacts(1_767_643_200_000, 32.0, 77.0, 10_000.0, 230.0, 12.0, 1_767_643_200_000, true), TimeZone.getTimeZone("UTC"))))
        assertNull(exif.latLong)
        assertNull(exif.getAttribute(ExifInterface.TAG_GPS_SPEED))
        assertTrue(exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL)!! > "2026:01:06")
    }

    @Test
    fun theBackupContainsTheSettings() {
        val a = db("backup-s.db")
        fill(a, "Only", 3)
        val file = ByteArrayOutputStream()
        Backup(a, PhotoStore(context, a)).write(file, true, """{"units":"aviation"}""")
        val r = Backup(db("backup-t.db"), PhotoStore(context, a)).read(ByteArrayInputStream(file.toByteArray()), File(context.cacheDir, "in.zip"))
        assertEquals("""{"units":"aviation"}""", r.settings)
        assertEquals(0, r.photosFailed)
    }

    /** Every column of every table except the running numbers. */
    private fun everything(db: RecorderDb): String {
        val out = JSONArray()
        for ((table, order, skip) in listOf(Triple("journey", "id", setOf()), Triple("point", "id", setOf("id")), Triple("event", "id", setOf("id")))) {
            db.readableDatabase.rawQuery("SELECT * FROM $table ORDER BY $order", null).use { c ->
                while (c.moveToNext()) out.put((0 until c.columnCount).filter { c.getColumnName(it) !in skip }.joinToString("|") { "${c.getColumnName(it)}=${if (c.isNull(it)) "null" else if (c.getType(it) == 2) c.getDouble(it).toString() else c.getString(it)}" })
            }
        }
        return out.toString(1)
    }

    private fun fill(db: RecorderDb, name: String, n: Int): String {
        val id = db.createJourney(JSONObject().put("mode", "plane").put("zone", "Asia/Kolkata").put("name", name).put("origin", JSONObject().put("name", "Delhi \"T3\" – Süd").put("lat", 28.5556).put("lon", 77.1)), 5, 1_700_000_000_000, 2)
        repeat(n) { i ->
            val fix = RawFix(1_700_000_000_000 + i * 2000, i * 2000L, 20.123456789012 + i / 7.0, 70.1 + i / 3.0, if (i % 3 == 0) null else 1000.1 / (i + 1), 900.7, 0.1 + 0.2, 45.0, 5.0, null, 9, 801.33)
            db.insertPoint(id, Point(fix, fix.speed, fix.heading, i % 40))
        }
        db.insertEvent(id, 1_700_000_004_000, "moment", "Mountains & \"snow\" 🏔")
        db.setJourney(id, android.content.ContentValues().apply { put("status", "finished"); put("ended_at_utc", 1_700_000_100_000) })
        db.patchJourney(id, JSONObject().put("notes", "Line 1\nLine 2").put("countries", JSONArray(listOf("IN", "PK"))))
        return id
    }

    @Test
    fun restoresABackupWithoutAnyDifference() {
        val a = db("backup-a.db")
        fill(a, "First", 60)
        fill(a, "Second", 5)
        val file = ByteArrayOutputStream()
        val written = Backup(a, PhotoStore(context, a)).write(file, true)
        assertEquals(2, written.journeys)
        assertEquals(65, written.points)
        val b = db("backup-b.db")
        val temp = File(context.cacheDir, "in.zip")
        val restored = Backup(b, PhotoStore(context, b)).read(ByteArrayInputStream(file.toByteArray()), temp)
        assertEquals(listOf(2, 65, 0), listOf(restored.journeys, restored.points, restored.skipped))
        assertEquals(everything(a), everything(b))
        // A second time nothing is added or changed.
        val again = Backup(b, PhotoStore(context, b)).read(ByteArrayInputStream(file.toByteArray()), temp)
        assertEquals(listOf(0, 0, 2), listOf(again.journeys, again.points, again.skipped))
        assertEquals(everything(a), everything(b))
    }

    @Test
    fun bringsBackAJourneyThatWasDeleted() {
        val a = db("backup-c.db")
        val id = fill(a, "Gone", 8)
        val before = everything(a)
        val file = ByteArrayOutputStream()
        Backup(a, PhotoStore(context, a)).write(file, false)
        a.setDeleted(id, 77)
        assertEquals(0, a.listJourneys(true).length())
        assertEquals(1, Backup(a, PhotoStore(context, a)).read(ByteArrayInputStream(file.toByteArray()), File(context.cacheDir, "in.zip")).journeys)
        assertEquals(before, everything(a))
    }

    @Test
    fun refusesOtherFiles() {
        val a = db("backup-d.db")
        val b = Backup(a, PhotoStore(context, a))
        val e = assertThrows(IllegalArgumentException::class.java) { b.read(ByteArrayInputStream("hello".toByteArray()), File(context.cacheDir, "in.zip")) }
        assertTrue(e.message!!.startsWith("This is not a GPS Buddy backup"))
    }

    @Test
    fun fileNamesCannotLeaveTheFolder() {
        val name = Shared.safeName("../../Delhi to Leh/ü.gpx")
        assertFalse(name.contains('/') || name.startsWith("."))
        assertEquals("Delhi-to-Leh.gpx", Shared.safeName("Delhi to Leh.gpx"))
    }
}
