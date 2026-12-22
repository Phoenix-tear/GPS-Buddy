package com.phoenixtear.gpsbuddy.record

import android.content.Context
import android.os.SystemClock
import com.phoenixtear.gpsbuddy.R
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToLong

/** Units and wording of the recording notification. */
object NotificationText {
    private const val PREFS = "settings"

    fun setUnits(context: Context, units: String) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("units", units).apply()
    fun units(context: Context): String = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("units", "metric") ?: "metric"

    fun altitude(m: Double, units: String) = if (units == "metric") "${number(m)} m" else "${number(m / 0.3048)} ft"
    fun speed(mps: Double, units: String) = when (units) {
        "imperial" -> "${number(mps * 3600 / 1609.344)} mph"
        "aviation" -> "${number(mps * 3600 / 1852)} kt"
        else -> "${number(mps * 3.6)} km/h"
    }

    fun duration(ms: Long): String {
        val s = ms / 1000
        return String.format(Locale.US, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
    }

    private fun number(v: Double) = NumberFormat.getIntegerInstance(Locale.US).format(v.roundToLong())

    fun make(context: Context, a: Engine.Active, lastFixAt: Long, satsSeen: Int): Pair<String, String> {
        val time = duration(System.currentTimeMillis() - a.startedAt)
        if (a.paused) return context.getString(R.string.paused) to time
        val last = a.last
        val age = SystemClock.elapsedRealtime() - lastFixAt
        if (last == null || lastFixAt == 0L) return context.getString(R.string.searching) to "$time · ${context.getString(R.string.satellites, satsSeen)}"
        if (age > 15_000) return context.getString(R.string.no_gps_for, if (age < 60_000) "${age / 1000} s" else "${age / 60_000} min") to time
        val u = units(context)
        val parts = listOfNotNull(last.fix.altMsl?.let { altitude(it, u) }, last.speed?.let { speed(it, u) })
        return parts.joinToString(" · ").ifEmpty { context.getString(R.string.recording) } to time
    }
}
