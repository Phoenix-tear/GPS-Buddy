package com.phoenixtear.gpsbuddy.core

/** How often to ask for a position. Slower after standing still for a while, to save battery. */
class MotionInterval(mode: String) {
    private val normalMs = when (mode) {
        "ship" -> 5000L
        "walk" -> 3000L
        else -> 2000L
    }
    private var still: RawFix? = null

    var currentMs = normalMs
        private set

    /** Returns true when the interval changed. */
    fun add(p: Point): Boolean {
        val from = still
        val moved = from == null || (p.speed ?: 0.0) > MOVING_MPS || Geo.distance(from, p.fix) > MOVED_M + (p.fix.hAcc ?: 0.0)
        if (moved) still = p.fix
        val next = if (!moved && from != null && FixFilter.elapsed(from, p.fix) > STILL_AFTER_MS) SLOW_MS else normalMs
        val changed = next != currentMs
        currentMs = next
        return changed
    }

    companion object {
        const val STILL_AFTER_MS = 180_000L
        /** One lost position must not count as a GPS gap of 15 seconds, and a point is stored at least every 5 seconds. */
        const val SLOW_MS = 5000L
        private const val MOVING_MPS = 1.0
        private const val MOVED_M = 25.0
    }
}
