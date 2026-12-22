package com.phoenixtear.gpsbuddy.core

import kotlin.math.abs
import kotlin.math.max

/** Decides which positions are kept. Twin of src/core/filter.ts, tested with the same tests/vectors/recording.json. */
class FixFilter(private var last: Point? = null) {
    sealed interface Result {
        data class Accepted(val point: Point, val gapFrom: Point?) : Result
        data class Rejected(val reason: String) : Result
    }

    private var jumped: RawFix? = null
    private var jumps = 0
    private var paused = false

    fun markPause() {
        paused = true
    }

    fun push(raw: RawFix): Result {
        if (!raw.lat.isFinite() || !raw.lon.isFinite() || abs(raw.lat) > 90 || abs(raw.lon) > 180) return Result.Rejected("invalid")
        if (raw.lat == 0.0 && raw.lon == 0.0) return Result.Rejected("invalid")
        val hAcc = raw.hAcc
        if (hAcc != null && hAcc.isFinite() && hAcc > USELESS_ACCURACY_M) return Result.Rejected("accuracy")

        val last = this.last
        var flags = 0
        var speed = raw.speed?.takeIf { it.isFinite() && it >= 0 }
        var heading = raw.heading?.takeIf { it.isFinite() }
        var gapFrom: Point? = null

        if (last != null) {
            val dt = elapsed(last.fix, raw)
            if (dt <= 0) return Result.Rejected("time")
            val seconds = dt / 1000.0
            val d = Geo.distance(last.fix, raw)
            val slack = (last.fix.hAcc ?: 0.0) + (raw.hAcc ?: 0.0)
            if (max(0.0, d - slack) / seconds > MAX_SPEED_MPS) {
                if (!jumpIsReal(raw)) return Result.Rejected("jump")
                flags = flags or Flags.SUSPICIOUS
            }
            if (paused) {
                flags = flags or Flags.AFTER_PAUSE
            } else if (dt > GAP_MS) {
                flags = flags or Flags.AFTER_GAP
                gapFrom = last
            }
            if (speed == null) {
                speed = d / seconds
                flags = flags or Flags.SPEED_CALCULATED
            }
            if (heading == null && speed >= MIN_HEADING_SPEED_MPS && d > 1) heading = Geo.bearing(last.fix, raw)
            val before = last.fix.altRaw
            val now = raw.altRaw
            if (before != null && now != null && abs(now - before) / seconds > MAX_CLIMB_MPS) flags = flags or Flags.SUSPICIOUS
        }
        if (speed != null && speed > MAX_SPEED_MPS) {
            speed = null
            flags = flags or Flags.SUSPICIOUS
        }
        if (speed != null && speed < MIN_HEADING_SPEED_MPS) heading = last?.heading
        if (hAcc != null && hAcc.isFinite() && hAcc > MODERATE_ACCURACY_M) flags = flags or Flags.INACCURATE
        if (raw.altRaw != null && raw.altMsl == null) flags = flags or Flags.ALTITUDE_ELLIPSOID

        val point = Point(raw, speed, heading, flags)
        this.last = point
        jumped = null
        jumps = 0
        paused = false
        return Result.Accepted(point, gapFrom)
    }

    private fun jumpIsReal(raw: RawFix): Boolean {
        val prev = jumped
        jumped = raw
        jumps = if (prev != null) {
            val dt = elapsed(prev, raw) / 1000.0
            val agrees = dt > 0 && max(0.0, Geo.distance(prev, raw) - (prev.hAcc ?: 0.0) - (raw.hAcc ?: 0.0)) / dt <= MAX_SPEED_MPS
            if (agrees) jumps + 1 else 1
        } else {
            1
        }
        return jumps >= ACCEPT_JUMP_AFTER
    }

    companion object {
        const val MAX_SPEED_MPS = 1500 / 3.6
        const val USELESS_ACCURACY_M = 500.0
        const val MODERATE_ACCURACY_M = 50.0
        const val GAP_MS = 15_000L
        const val MIN_HEADING_SPEED_MPS = 0.8
        const val ACCEPT_JUMP_AFTER = 5
        const val MAX_CLIMB_MPS = 120.0

        /** The monotonic clock restarts when the phone restarts. Then only the normal clock can be used. */
        fun elapsed(a: RawFix, b: RawFix): Long {
            val mono = b.mono - a.mono
            return if (mono >= 0) mono else b.t - a.t
        }
    }
}
