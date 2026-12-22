package com.phoenixtear.gpsbuddy.record

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.OnNmeaMessageListener
import android.location.altitude.AltitudeConverter
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.phoenixtear.gpsbuddy.core.Geoid
import com.phoenixtear.gpsbuddy.core.Nmea
import com.phoenixtear.gpsbuddy.core.RawFix

/** Reads the phone's GPS chip directly, without Google services, so it works in airplane mode. All callbacks run on the handler. */
class GpsSource(private val context: Context, private val handler: Handler, private val onFix: (RawFix) -> Unit, private val onStatus: () -> Unit) {
    private val location = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val converter: AltitudeConverter? = if (Build.VERSION.SDK_INT >= 34) AltitudeConverter() else null
    private val geoid by lazy { Geoid(context.assets.open("geoid.bin")) }
    private var nmeaSeparation: Double? = null
    private var nmeaAt = 0L
    @Volatile var running = false
        private set

    @Volatile var satsSeen = 0
        private set
    @Volatile var satsUsed = 0
        private set
    @Volatile var pressure: Double? = null
        private set
    @Volatile var searchingSince = 0L
        private set
    @Volatile var lastFixAt = 0L
        private set

    val enabled: Boolean
        get() = runCatching { location.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)

    private val listener = object : LocationListener {
        override fun onLocationChanged(l: Location) {
            lastFixAt = SystemClock.elapsedRealtime()
            onFix(convert(l))
        }

        @Deprecated("Needed before Android 11")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
        override fun onProviderEnabled(provider: String) = onStatus()
        override fun onProviderDisabled(provider: String) = onStatus()
    }

    private val satellites = object : GnssStatus.Callback() {
        override fun onSatelliteStatusChanged(s: GnssStatus) {
            satsSeen = (0 until s.satelliteCount).count { s.getCn0DbHz(it) > 0 }
            satsUsed = (0 until s.satelliteCount).count { s.usedInFix(it) }
            onStatus()
        }
    }

    private val nmea = OnNmeaMessageListener { message, _ ->
        Nmea.geoidSeparation(message)?.let {
            nmeaSeparation = it
            nmeaAt = SystemClock.elapsedRealtime()
        }
    }

    private val barometer = object : SensorEventListener {
        override fun onSensorChanged(e: SensorEvent) {
            val v = e.values[0].toDouble()
            pressure = pressure?.let { it + (v - it) * 0.2 } ?: v
        }

        override fun onAccuracyChanged(s: Sensor?, accuracy: Int) = Unit
    }

    /** Starts, or changes the interval while running. Returns false without permission. */
    @SuppressLint("MissingPermission")
    fun start(intervalMs: Long): Boolean {
        if (!allowed(context)) return false
        location.requestLocationUpdates(LocationManager.GPS_PROVIDER, intervalMs, 0f, listener, handler.looper)
        if (!running) {
            running = true
            searchingSince = SystemClock.elapsedRealtime()
            location.registerGnssStatusCallback(satellites, handler)
            location.addNmeaListener(nmea, handler)
            sensors.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sensors.registerListener(barometer, it, 1_000_000, handler) }
        }
        return true
    }

    fun stop() {
        if (!running) return
        running = false
        location.removeUpdates(listener)
        location.unregisterGnssStatusCallback(satellites)
        location.removeNmeaListener(nmea)
        sensors.unregisterListener(barometer)
        satsSeen = 0
        satsUsed = 0
    }

    private fun convert(l: Location) = RawFix(
        t = l.time,
        mono = l.elapsedRealtimeNanos / 1_000_000,
        lat = l.latitude,
        lon = l.longitude,
        altRaw = if (l.hasAltitude()) l.altitude else null,
        altMsl = seaLevelAltitude(l),
        speed = if (l.hasSpeed()) l.speed.toDouble() else null,
        heading = if (l.hasBearing()) l.bearing.toDouble() else null,
        hAcc = if (l.hasAccuracy()) l.accuracy.toDouble() else null,
        vAcc = if (l.hasVerticalAccuracy()) l.verticalAccuracyMeters.toDouble() else null,
        sats = satsUsed.takeIf { it > 0 },
        pressure = pressure,
    )

    /** GPS altitude is measured from an ellipsoid, up to about 100 m away from sea level. Three ways to correct it, best first. */
    private fun seaLevelAltitude(l: Location): Double? {
        if (!l.hasAltitude()) return null
        if (Build.VERSION.SDK_INT >= 34) {
            if (!l.hasMslAltitude()) runCatching { converter!!.addMslAltitudeToLocation(context, l) }
            if (l.hasMslAltitude()) return l.mslAltitudeMeters
        }
        val separation = nmeaSeparation?.takeIf { SystemClock.elapsedRealtime() - nmeaAt < 600_000 }
        return l.altitude - (separation ?: geoid.undulation(l.latitude, l.longitude))
    }

    companion object {
        fun allowed(context: Context) = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }
}
