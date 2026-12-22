package com.phoenixtear.gpsbuddy.core

import java.io.InputStream
import java.nio.ByteBuffer
import kotlin.math.floor

/** Height of the sea-level surface above the GPS ellipsoid (EGM96, one value per degree, made by scripts/data/make-geoid.mjs). */
class Geoid(bytes: ByteArray) {
    private val grid = ShortArray(ROWS * COLS).also { ByteBuffer.wrap(bytes).asShortBuffer().get(it) }

    constructor(stream: InputStream) : this(stream.use { it.readBytes() })

    fun undulation(lat: Double, lon: Double): Double {
        val y = (90 - lat).coerceIn(0.0, 180.0)
        val x = lon + 180
        val y0 = floor(y).toInt().coerceAtMost(ROWS - 2)
        val x0 = floor(x).toInt()
        val fy = y - y0
        val fx = x - x0
        fun at(r: Int, c: Int) = grid[r * COLS + ((c % COLS) + COLS) % COLS] / 10.0
        return (at(y0, x0) * (1 - fx) + at(y0, x0 + 1) * fx) * (1 - fy) + (at(y0 + 1, x0) * (1 - fx) + at(y0 + 1, x0 + 1) * fx) * fy
    }

    private companion object {
        const val ROWS = 181
        const val COLS = 360
    }
}

/** Reads the geoid value from NMEA GGA messages: the 11th field is the height of sea level above the ellipsoid. */
object Nmea {
    fun geoidSeparation(message: String): Double? {
        val body = message.trim().substringBefore('*')
        val f = body.split(',')
        if (f.size < 13 || !f[0].endsWith("GGA") || f[6].isEmpty() || f[6] == "0") return null
        if (f[12] != "M") return null
        val value = f[11].toDoubleOrNull() ?: return null
        // Some chips always send 0 when they do not know it.
        return value.takeIf { it != 0.0 && it in -120.0..100.0 }
    }
}
