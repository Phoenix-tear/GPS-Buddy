package com.phoenixtear.gpsbuddy.core

/** Finds take-off and landing. Twin of src/core/phase.ts. */
class FlightPhase {
    private var ground: Double? = null
    private var flying = false

    fun add(p: Point): String? {
        val speed = p.speed ?: return null
        val alt = p.fix.altMsl ?: return null
        if (!flying) {
            if (speed < 30) ground = alt
            val from = ground
            if (speed > 65 && from != null && alt > from + 60) {
                flying = true
                return "takeoff"
            }
            if (speed > 120) flying = true
            return null
        }
        if (speed < 30) {
            flying = false
            ground = alt
            return "landing"
        }
        return null
    }
}
