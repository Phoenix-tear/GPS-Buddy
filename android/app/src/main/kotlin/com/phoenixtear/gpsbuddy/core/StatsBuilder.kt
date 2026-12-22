package com.phoenixtear.gpsbuddy.core

import kotlin.math.max
import kotlin.math.min

/** Twin of src/core/stats.ts. Adds points one at a time, so long journeys never have to be in memory completely. */
class StatsBuilder {
    private var prev: Point? = null
    private var anchor: Point? = null
    private var distanceM = 0.0
    private var durationMs = 0L
    private var movingMs = 0L
    private var gapMs = 0L
    private var maxAlt: Double? = null
    private var minAlt: Double? = null
    private var maxSpeed: Double? = null
    private var count = 0

    fun add(p: Point) {
        count++
        val prev = this.prev
        if (prev != null && !p.has(Flags.AFTER_PAUSE)) {
            val dt = max(0L, FixFilter.elapsed(prev.fix, p.fix))
            durationMs += dt
            val gap = p.has(Flags.AFTER_GAP) || dt > FixFilter.GAP_MS
            if (gap) gapMs += dt
            val anchor = this.anchor ?: prev
            val step = Geo.distance(anchor.fix, p.fix)
            val noise = max(3.0, min(30.0, ((anchor.fix.hAcc ?: 5.0) + (p.fix.hAcc ?: 5.0)) / 2))
            val moving = (p.speed ?: 0.0) >= MOVING_MPS || (gap && step > noise * 3)
            val impossible = dt > 0 && p.has(Flags.SUSPICIOUS) &&
                max(0.0, step - (anchor.fix.hAcc ?: 0.0) - (p.fix.hAcc ?: 0.0)) / (dt / 1000.0) > FixFilter.MAX_SPEED_MPS
            if (impossible) {
                this.anchor = p
            } else if (step >= noise) {
                distanceM += step
                this.anchor = p
            }
            if (moving) movingMs += dt
        } else {
            anchor = p
        }
        if (!p.has(Flags.NO_RECORD)) {
            p.fix.altMsl?.let { alt ->
                maxAlt = max(maxAlt ?: alt, alt)
                minAlt = min(minAlt ?: alt, alt)
            }
            if (p.speed != null && !p.has(Flags.SPEED_CALCULATED)) maxSpeed = max(maxSpeed ?: p.speed, p.speed)
        }
        this.prev = p
    }

    fun result() = Stats(
        distanceM = distanceM,
        durationMs = durationMs,
        movingMs = movingMs,
        maxAltM = maxAlt,
        minAltM = minAlt,
        maxSpeedMps = maxSpeed,
        avgSpeedMps = if (movingMs > 0) distanceM / (movingMs / 1000.0) else null,
        coveragePct = if (durationMs > 0) 100.0 * (durationMs - gapMs) / durationMs else if (count > 0) 100.0 else 0.0,
        points = count,
    )

    private companion object {
        const val MOVING_MPS = 0.5
    }
}
