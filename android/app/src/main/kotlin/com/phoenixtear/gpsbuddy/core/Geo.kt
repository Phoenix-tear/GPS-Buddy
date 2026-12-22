package com.phoenixtear.gpsbuddy.core

import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** The parts of src/core/geo.ts that recording needs. */
object Geo {
    private const val EARTH_RADIUS_M = 6_371_008.8
    private const val RAD = Math.PI / 180

    fun distance(latA: Double, lonA: Double, latB: Double, lonB: Double): Double {
        val dLat = (latB - latA) * RAD
        val dLon = (lonB - lonA) * RAD
        val a = sin(dLat / 2)
        val b = sin(dLon / 2)
        val h = a * a + cos(latA * RAD) * cos(latB * RAD) * b * b
        return 2 * EARTH_RADIUS_M * asin(min(1.0, sqrt(h)))
    }

    fun distance(a: RawFix, b: RawFix) = distance(a.lat, a.lon, b.lat, b.lon)

    fun bearing(a: RawFix, b: RawFix): Double {
        val p1 = a.lat * RAD
        val p2 = b.lat * RAD
        val dLon = (b.lon - a.lon) * RAD
        val deg = atan2(sin(dLon) * cos(p2), cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dLon)) / RAD
        return ((deg % 360) + 360) % 360
    }
}
