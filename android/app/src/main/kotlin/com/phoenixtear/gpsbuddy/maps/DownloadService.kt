package com.phoenixtear.gpsbuddy.maps

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.phoenixtear.gpsbuddy.R
import com.phoenixtear.gpsbuddy.record.Engine
import com.phoenixtear.gpsbuddy.record.RecorderService
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/** Keeps a map download alive while the app is in the background or closed. */
class DownloadService : Service() {
    private val worker = Executors.newSingleThreadExecutor()
    private val waiting = AtomicInteger()
    private lateinit var wakeLock: PowerManager.WakeLock
    private val onProgress: (JSONObject) -> Unit = { show(it) }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gpsbuddy:download").apply { setReferenceCounted(false) }
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
            .createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.notification_channel_download), NotificationManager.IMPORTANCE_LOW))
        downloader(this).addListener(onProgress)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val id = intent?.getStringExtra(ID)
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, notification(null), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
        } catch (e: Exception) {
            Engine.get(this).log.error("starting a download", e)
            id?.let { downloader(this).pause(it) }
            id?.let { TileStore.get(this).db.set(it, "status" to "paused", "message" to "Android stopped the download. Open the app and continue.") }
            stopSelf()
            return START_NOT_STICKY
        }
        if (id == null) {
            if (waiting.get() == 0) stopSelf()
            return START_NOT_STICKY
        }
        waiting.incrementAndGet()
        worker.execute {
            try {
                wakeLock.acquire(LONGEST_MS)
                downloader(this).runWanted(id)
            } catch (e: Exception) {
                Engine.get(this).log.error("download", e)
            } finally {
                if (waiting.decrementAndGet() == 0) {
                    if (wakeLock.isHeld) wakeLock.release()
                    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
                    stopSelf()
                }
            }
        }
        return START_NOT_STICKY
    }

    /** Android 15 allows six hours of downloads a day. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        downloader(this).pauseAll()
        stopSelf()
    }

    private fun show(region: JSONObject) {
        if (waiting.get() > 0) RecorderService.notify(this, NOTIFICATION, notification(region))
    }

    private fun notification(region: JSONObject?) = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_notification).setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
        .setContentTitle(getString(R.string.downloading_map)).setContentIntent(RecorderService.openApp(this, false)).apply {
            if (region != null) {
                val total = region.getInt("tilesTotal")
                val done = region.getInt("tilesDone")
                val message = region.getString("message")
                setContentText(message.ifEmpty { "${region.getString("name")} · ${if (total > 0) done * 100L / total else 0} %" })
                setProgress(total, done, false)
            }
        }.build()

    override fun onDestroy() {
        downloader(this).removeListener(onProgress)
        if (wakeLock.isHeld) wakeLock.release()
        worker.shutdown()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "download"
        private const val NOTIFICATION = 3
        private const val ID = "id"
        private const val LONGEST_MS = 6 * 3_600_000L

        @Volatile
        private var instance: Downloader? = null

        fun downloader(context: Context): Downloader = instance ?: synchronized(this) {
            instance ?: run {
                val app = context.applicationContext
                Downloader(TileStore.get(app), { networkProblem(app, it) }).also { instance = it }
            }
        }

        fun start(context: Context, id: String) = ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java).putExtra(ID, id))

        /** Null when tiles can be loaded now, otherwise the reason in plain words. */
        private fun networkProblem(context: Context, wifiOnly: Boolean): String? {
            val m = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val c = m.activeNetwork?.let(m::getNetworkCapabilities)
            if (c == null || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "Waiting for an internet connection."
            val free = c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) || c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            return if (wifiOnly && !free) "Waiting for Wi-Fi." else null
        }
    }
}
