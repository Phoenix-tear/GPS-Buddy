package com.phoenixtear.gpsbuddy.maps

/** A file is only kept as a map tile when it is complete. A login page of an airport Wi-Fi, for example, is not. */
object TileCheck {
    fun valid(source: String, b: ByteArray): Boolean = when (source) {
        // The satellite server sends a tiny PNG where it has no picture, for example at the poles.
        "satellite" -> jpeg(b) || png(b)
        "terrain" -> png(b)
        // An empty vector tile is normal: there is nothing on the open sea.
        "vector" -> layersComplete(b)
        else -> false
    }

    private fun jpeg(b: ByteArray) = b.size > 100 && b.at(0) == 0xFF && b.at(1) == 0xD8 && b.at(b.size - 2) == 0xFF && b.at(b.size - 1) == 0xD9
    private fun png(b: ByteArray) = b.size > 60 && PNG.indices.all { b.at(it) == PNG[it] } && String(b, b.size - 8, 4, Charsets.ISO_8859_1) == "IEND"

    private val PNG = intArrayOf(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    private fun ByteArray.at(i: Int) = this[i].toInt() and 0xFF

    /** A vector tile is a list of layers: field 3, each with its length. The lengths have to end exactly at the end of the file. */
    private fun layersComplete(b: ByteArray): Boolean {
        var i = 0
        while (i < b.size) {
            if (b.at(i++) != 0x1A) return false
            var length = 0L
            var shift = 0
            while (true) {
                if (i >= b.size || shift > 28) return false
                val v = b.at(i++)
                length = length or ((v and 0x7F).toLong() shl shift)
                if (v and 0x80 == 0) break
                shift += 7
            }
            if (length > b.size - i) return false
            i += length.toInt()
        }
        return true
    }
}
