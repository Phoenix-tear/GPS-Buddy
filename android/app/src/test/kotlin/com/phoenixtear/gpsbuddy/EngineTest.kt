package com.phoenixtear.gpsbuddy

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.phoenixtear.gpsbuddy.core.Flags
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.record.Engine
import com.phoenixtear.gpsbuddy.record.EventLog
import com.phoenixtear.gpsbuddy.record.PhoneClock
import com.phoenixtear.gpsbuddy.record.RecorderDb
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The three promises of the recorder: nothing is lost, the same journey continues, and estimates never become data. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class EngineTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val clock = object : PhoneClock {
        var now = 1_769_903_940_000 // 23:59 UTC, so journeys cross midnight
        var up = 50_000L
        var boot = 3
        override fun now() = now
        override fun elapsed() = up
        override fun bootCount() = boot
        fun pass(ms: Long) {
            now += ms
            up += ms
        }
    }

    @Before
    fun clean() {
        context.deleteDatabase(RecorderDb.NAME)
    }

    /** Like a new process: only what is in the database file is known. */
    private fun engine() = Engine(RecorderDb(context), clock, EventLog(context))
    private fun options(demo: Boolean = false) = JSONObject().put("mode", "plane").put("zone", "Asia/Kolkata").put("isDemo", demo)
    private var step = 0

    private fun Engine.fly(fixes: Int) = repeat(fixes) {
        clock.pass(2000)
        step++
        accept(RawFix(clock.now, clock.up, 20.0, 70.0 + step * 0.0038, 9000.0, 8950.0, 200.0, 90.0, 5.0, 8.0, 12, 800.0))
    }
    private fun Engine.total(id: String) = db.points(id, 0, 0, Long.MAX_VALUE, 0).getInt("total")

    @Test
    fun everyPointIsStoredAtOnce() {
        val e = engine()
        val id = e.start(options()).id
        e.fly(10)
        // A second connection sees all points although nothing was stopped or closed.
        assertEquals(10, RecorderDb(context).points(id, 0, 0, Long.MAX_VALUE, 0).getInt("total"))
    }

    /** 14 hours with a position every 2 seconds must stay small on the phone and quick to open. */
    @Test
    fun aFlightOf14HoursStaysHealthy() {
        val e = engine()
        val id = e.start(options()).id
        val db = e.db.writableDatabase
        // One transaction only for this test. On the phone each point is written by itself.
        db.beginTransaction()
        e.fly(25_200)
        db.setTransactionSuccessful()
        db.endTransaction()
        db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null).use { it.moveToFirst() }
        val bytes = context.getDatabasePath(RecorderDb.NAME).length()
        assertTrue("database has ${bytes / 1000} kB", bytes < 6_000_000)
        val t = System.nanoTime()
        val page = e.db.points(id, 0, 0, Long.MAX_VALUE, 8000)
        val ms = (System.nanoTime() - t) / 1_000_000
        println("14-hour flight: ${bytes / 1000} kB, ${page.getJSONArray("rows").length()} rows of the trail in $ms ms")
        assertEquals(25_200, page.getInt("total"))
        assertTrue("opening took $ms ms", ms < 3000)
        val stats = e.also { it.stop("UTC") }.db.journeyJson(id)!!.getJSONObject("stats")
        assertEquals(25_199 * 2000L, stats.getLong("durationMs"))
    }

    @Test
    fun continuesTheSameJourneyAfterTheProcessWasKilled() {
        val first = engine()
        val id = first.start(options()).id
        first.fly(20)
        clock.pass(40_000)
        step += 20

        val second = engine()
        assertEquals("interrupted", second.state().getString("status"))
        assertEquals(id, second.resume()!!.id)
        second.fly(20)
        second.stop("Asia/Kolkata")

        assertEquals(40, second.total(id))
        val stats = second.db.journeyJson(id)!!.getJSONObject("stats")
        assertEquals(78_000L + 42_000L - 2000L, stats.getLong("durationMs"))
        val events = second.db.events(id).toString()
        assertTrue(events, events.contains("service_restart") && events.contains("gap_start") && events.contains("gap_end"))
        assertEquals("idle", second.state().getString("status"))
    }

    @Test
    fun timeContinuesAfterThePhoneRestarted() {
        val first = engine()
        val id = first.start(options()).id
        clock.up = 20_000
        first.fly(5)
        clock.now += 600_000
        clock.up = 90_000 // more than before, although the clock began again
        clock.boot++
        step += 300
        val second = engine()
        second.resume()
        second.fly(5)
        second.stop("UTC")
        val times = mutableListOf<Long>()
        second.db.forEachPoint(id) { _, p -> times += p.fix.mono }
        assertEquals(10, times.size)
        assertEquals(602_000L, times[5] - times[4])
        assertEquals(618_000L, second.db.journeyJson(id)!!.getJSONObject("stats").getLong("durationMs"))
    }

    @Test
    fun aPausedJourneyStaysPausedAndPausesDoNotCount() {
        val e = engine()
        val id = e.start(options()).id
        e.fly(5)
        e.pause()
        e.fly(100)
        assertEquals(5, e.total(id))
        val again = engine()
        assertEquals("paused", again.state().getString("status"))
        again.resume()
        again.fly(5)
        again.stop("UTC")
        assertEquals(10, again.total(id))
        assertEquals(16_000L, again.db.journeyJson(id)!!.getJSONObject("stats").getLong("durationMs"))
        var paused = 0
        again.db.forEachPoint(id) { _, p -> if (p.has(Flags.AFTER_PAUSE)) paused++ }
        assertEquals(1, paused)
    }

    @Test
    fun onlyOneJourneyAtATime() {
        val e = engine()
        e.start(options())
        assertTrue(runCatching { e.start(options()) }.exceptionOrNull() is IllegalStateException)
    }

    @Test
    fun anInterruptedDemoIsFinishedAndNeverCounted() {
        val first = engine()
        first.start(options(demo = true))
        first.fly(5)
        val second = engine()
        assertEquals("idle", second.state().getString("status"))
        assertEquals(1, second.db.listJourneys(true).length())
        assertEquals(0, second.db.listJourneys(false).length())
    }

    @Test
    fun aDemoEndsWithItsScreenButARealJourneyDoesNot() {
        val e = engine()
        e.start(options(demo = true))
        e.fly(5)
        e.endDemo()
        assertEquals("idle", e.state().getString("status"))
        e.start(options())
        e.fly(5)
        e.endDemo()
        assertEquals("recording", e.state().getString("status"))
    }

    @Test
    fun theAgeOfAPositionIgnoresTheWallClock() {
        val e = engine()
        e.start(options())
        assertNull(e.lastPointAgeMs())
        e.fly(3)
        val before = e.lastPointAgeMs()!!
        clock.up += 40_000
        clock.now += 9_000_000
        assertEquals(before + 40_000, e.lastPointAgeMs())
    }

    @Test
    fun stopWithoutAnyPointKeepsAnEmptyJourney() {
        val e = engine()
        val id = e.start(options()).id
        assertEquals(id, e.stop("UTC"))
        assertEquals(0, e.db.journeyJson(id)!!.getJSONObject("stats").getInt("points"))
        assertNull(e.stop("UTC"))
    }

    @Test
    fun pagesAndThinningKeepTheImportantPoints() {
        val e = engine()
        val id = e.start(options()).id
        e.fly(300)
        clock.pass(60_000)
        step += 30
        e.fly(300)
        val thin = e.db.points(id, 0, 0, Long.MAX_VALUE, 50)
        assertEquals(600, thin.getInt("total"))
        val rows = thin.getJSONArray("rows")
        assertTrue("${rows.length()}", rows.length() in 45..53)
        assertTrue((0 until rows.length()).any { rows.getJSONArray(it).getInt(13) and Flags.AFTER_GAP != 0 })
        assertEquals(600L, rows.getJSONArray(rows.length() - 1).getLong(0))
        val later = e.db.points(id, 590, 0, Long.MAX_VALUE, 0).getJSONArray("rows")
        assertEquals(10, later.length())
        assertEquals(591L, later.getJSONArray(0).getLong(0))
    }

    @Test
    fun deletedJourneysCanComeBackForThirtyDays() {
        val e = engine()
        val id = e.start(options()).id
        e.fly(3)
        e.stop("UTC")
        e.db.setDeleted(id, clock.now)
        assertEquals(0, e.db.listJourneys(true).length())
        clock.now += 29L * 86_400_000
        val later = engine()
        later.db.setDeleted(id, null)
        assertEquals(1, later.db.listJourneys(true).length())
        later.db.setDeleted(id, clock.now)
        clock.now += 31L * 86_400_000
        val much = engine()
        assertNull(much.db.journeyJson(id))
        assertEquals(0, much.total(id))
    }

    @Test
    fun changesNamesAndPlaces() {
        val e = engine()
        val id = e.start(options()).id
        e.db.patchJourney(id, JSONObject("""{"name":"Delhi to Leh","countries":["IN"],"destination":{"name":"Leh \"IXL\"","lat":34.1,"lon":77.5},"seatSide":"left"}"""))
        val j = e.db.journeyJson(id)!!
        assertEquals("Delhi to Leh", j.getString("name"))
        assertEquals("IN", j.getJSONArray("countries").getString(0))
        assertEquals("Leh \"IXL\"", j.getJSONObject("destination").getString("name"))
        assertEquals("left", j.getString("seatSide"))
        assertTrue(j.isNull("origin"))
        assertTrue(runCatching { e.db.patchJourney(id, JSONObject("""{"id":"x"}""")) }.isFailure)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class DatabaseTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun upgradesFromTheFirstVersionWithoutLosingData() {
        context.deleteDatabase("upgrade.db")
        val point = Point(RawFix(1000, 2000, 20.5, 70.25, 900.0, null, 100.0, 45.0, 5.0, null, 9, null), 100.0, 45.0, 4)
        val id = RecorderDb(context, "upgrade.db", 1).run {
            val id = createJourney(JSONObject().put("mode", "car").put("zone", "UTC").put("name", "Old"), 1, 1, 0)
            insertPoint(id, point)
            insertEvent(id, 5, "moment", "hello")
            assertFalse(tables().contains("offline_region"))
            close()
            id
        }
        val now = RecorderDb(context, "upgrade.db")
        assertEquals(RecorderDb.VERSION, now.readableDatabase.version)
        assertEquals("Old", now.journeyJson(id)!!.getString("name"))
        assertEquals(point, now.lastPoint(id)!!.second)
        assertEquals("hello", now.events(id).getJSONObject(0).getString("data"))
        assertTrue(now.tables().containsAll(listOf("offline_region", "offline_tile", "region_tile")))
        now.close()
    }

    @Test
    fun aNewDatabaseHasTheSameTablesAsAnUpgradedOne() {
        context.deleteDatabase("a.db")
        context.deleteDatabase("b.db")
        RecorderDb(context, "a.db", 1).apply { writableDatabase }.close()
        assertEquals(RecorderDb(context, "a.db").tables(), RecorderDb(context, "b.db").tables())
        assertNotNull(RecorderDb(context, "b.db").openJourney() ?: Unit)
    }

    private fun RecorderDb.tables(): Set<String> = readableDatabase.rawQuery("SELECT name FROM sqlite_master WHERE type IN ('table','index')", null).use { c -> buildSet { while (c.moveToNext()) add(c.getString(0)) } }
}
