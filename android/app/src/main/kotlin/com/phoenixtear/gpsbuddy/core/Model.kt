package com.phoenixtear.gpsbuddy.core

/** Same values as FLAG in src/core/model.ts. */
object Flags {
    const val INACCURATE = 1
    const val SPEED_CALCULATED = 2
    const val ALTITUDE_ELLIPSOID = 4
    const val AFTER_GAP = 8
    const val SUSPICIOUS = 16
    const val AFTER_PAUSE = 32
    const val NO_RECORD = INACCURATE or SUSPICIOUS
}

/** A position as the GPS chip or the simulator gives it. Times are milliseconds, everything else is SI. */
data class RawFix(
    val t: Long,
    val mono: Long,
    val lat: Double,
    val lon: Double,
    val altRaw: Double?,
    val altMsl: Double?,
    val speed: Double?,
    val heading: Double?,
    val hAcc: Double?,
    val vAcc: Double?,
    val sats: Int?,
    val pressure: Double?,
)

data class Point(val fix: RawFix, val speed: Double?, val heading: Double?, val flags: Int) {
    fun has(flag: Int) = flags and flag != 0
}

data class Stats(
    val distanceM: Double = 0.0,
    val durationMs: Long = 0,
    val movingMs: Long = 0,
    val maxAltM: Double? = null,
    val minAltM: Double? = null,
    val maxSpeedMps: Double? = null,
    val avgSpeedMps: Double? = null,
    val coveragePct: Double = 0.0,
    val points: Int = 0,
)
