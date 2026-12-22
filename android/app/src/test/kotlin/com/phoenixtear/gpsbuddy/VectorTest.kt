package com.phoenixtear.gpsbuddy

import com.phoenixtear.gpsbuddy.core.FixFilter
import com.phoenixtear.gpsbuddy.core.FlightPhase
import com.phoenixtear.gpsbuddy.core.Geoid
import com.phoenixtear.gpsbuddy.core.MotionInterval
import com.phoenixtear.gpsbuddy.core.Nmea
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.core.StatsBuilder
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import kotlin.math.abs

/** Kotlin and TypeScript must make the same decisions. Both are checked against tests/vectors/recording.json. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class VectorTest {
    @Test
    fun followsTheSharedVectors() {
        val all = JSONObject(File(System.getProperty("vectors"), "recording.json").readText())
        var checked = 0
        for (name in all.keys()) {
            val o = all.getJSONObject(name)
            val raws = o.getJSONArray("raws")
            val filter = FixFilter()
            val stats = StatsBuilder()
            val phase = FlightPhase()
            val steps = mutableListOf<String>()
            val phases = mutableListOf<String>()
            var last: Point? = null
            var count = 0
            for (i in 0 until raws.length()) when (val r = filter.push(raw(raws.getJSONArray(i)))) {
                is FixFilter.Result.Rejected -> steps += r.reason
                is FixFilter.Result.Accepted -> {
                    steps += "${r.point.flags}${if (r.gapFrom != null) "g" else ""}"
                    stats.add(r.point)
                    count++
                    phase.add(r.point)?.let { phases += "$it@${count - 1}" }
                    last = r.point
                }
            }
            val want = o.getJSONObject("expected")
            assertEquals(name, want.getString("steps"), steps.joinToString(" "))
            assertEquals(name, want.getJSONArray("phases").let { a -> List(a.length()) { a.getString(it) } }, phases)
            same("$name speed", want.getJSONObject("last"), "speed", last?.speed)
            same("$name heading", want.getJSONObject("last"), "heading", last?.heading)
            val s = stats.result()
            val w = want.getJSONObject("stats")
            same(name, w, "distanceM", s.distanceM)
            same(name, w, "durationMs", s.durationMs.toDouble())
            same(name, w, "movingMs", s.movingMs.toDouble())
            same(name, w, "maxAltM", s.maxAltM)
            same(name, w, "minAltM", s.minAltM)
            same(name, w, "maxSpeedMps", s.maxSpeedMps)
            same(name, w, "avgSpeedMps", s.avgSpeedMps)
            same(name, w, "coveragePct", s.coveragePct)
            assertEquals(name, w.getInt("points"), s.points)
            checked++
        }
        assertTrue(checked >= 11)
    }

    private fun same(name: String, o: JSONObject, key: String, value: Double?) {
        if (o.isNull(key)) assertNull("$name $key", value)
        else assertTrue("$name $key: ${o.getDouble(key)} and $value", value != null && abs(o.getDouble(key) - value) <= 1e-6 * maxOf(1.0, abs(value)))
    }

    private fun raw(a: JSONArray): RawFix {
        fun real(i: Int) = if (a.isNull(i)) null else a.getDouble(i)
        return RawFix(a.getLong(0), a.getLong(1), a.getDouble(2), a.getDouble(3), real(4), real(5), real(6), real(7), real(8), real(9), if (a.isNull(10)) null else a.getInt(10), real(11))
    }

    @Test
    fun knowsTheGeoid() {
        val g = Geoid(RuntimeEnvironment.getApplication().assets.open("geoid.bin"))
        assertEquals(-52.2, g.undulation(28.5, 77.0), 2.0)
        assertEquals(-106.6, g.undulation(5.0, 79.0), 1.0)
        assertEquals(67.3, g.undulation(65.0, -18.0), 1.0)
        assertEquals(g.undulation(10.0, 179.999), g.undulation(10.0, -180.0), 0.1)
        assertEquals(13.6, g.undulation(90.0, 0.0), 0.2)
        g.undulation(-90.0, 180.0)
    }

    @Test
    fun readsTheGeoidFromNmea() {
        assertEquals(-34.0, Nmea.geoidSeparation("\$GPGGA,172814.0,3723.46587704,N,12202.26957864,W,2,6,1.2,18.893,M,-34.0,M,2.0,0031*4F\r\n")!!, 0.0)
        assertEquals(46.9, Nmea.geoidSeparation("\$GNGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47")!!, 0.0)
        assertNull(Nmea.geoidSeparation("\$GPGGA,172814.0,,,,,0,0,,,M,,M,,*66"))
        assertNull(Nmea.geoidSeparation("\$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A"))
        assertNull(Nmea.geoidSeparation("broken"))
    }

    @Test
    fun slowsDownWhenStandingAndSpeedsUpAgain() {
        val m = MotionInterval("car")
        fun p(s: Long, lat: Double, speed: Double) = Point(RawFix(s * 1000, s * 1000, lat, 77.0, null, null, speed, null, 5.0, null, 9, null), speed, null, 0)
        assertEquals(2000L, m.currentMs)
        for (s in 0L..170L step 2) m.add(p(s, 30.0, 0.0))
        assertEquals(2000L, m.currentMs)
        for (s in 172L..200L step 2) m.add(p(s, 30.0, 0.0))
        assertEquals(10_000L, m.currentMs)
        assertTrue(m.add(p(210, 30.0001, 5.0)))
        assertEquals(2000L, m.currentMs)
        assertEquals(5000L, MotionInterval("ship").currentMs)
        assertEquals(3000L, MotionInterval("walk").currentMs)
    }
}
