package com.phoenixtear.gpsbuddy.record

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.phoenixtear.gpsbuddy.MainActivity
import com.phoenixtear.gpsbuddy.R
import com.phoenixtear.gpsbuddy.core.MotionInterval
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import java.util.TimeZone

/**
 * Records in the background. It is a foreground service of type "location" that starts while the app is open, so Android lets it
 * use GPS with the screen off and without the "all the time" location permission. It writes to the database and never needs the web view.
 */
class RecorderService : Service(), Engine.Listener {
    private lateinit var engine: Engine
    private lateinit var thread: HandlerThread
    private lateinit var handler: Handler
    private lateinit var wakeLock: PowerManager.WakeLock
    /** Set by Stop, which runs on another thread than the timer. After it nobody may take the wake lock again. */
    private var closed = false
    private var gps: GpsSource? = null
    private var interval: MotionInterval? = null
    private var restarted = false
    private var asked = false
    private var beganAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        engine = Engine.get(this)
        thread = HandlerThread("recorder").apply { start() }
        handler = Handler(thread.looper)
        wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gpsbuddy:recording").apply { setReferenceCounted(false) }
        createChannel(this)
        engine.addListener(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            // When the phone is full this can fail. The journey then stays open and the app offers to finish it.
            runCatching { engine.stop(TimeZone.getDefault().id) }.onFailure { engine.log.error("stop", it) }
            shutDown()
            return START_NOT_STICKY
        }
        // Without an intent, Android restarted this service after the process was killed.
        restarted = intent == null
        val started = try {
            ServiceCompat.startForeground(this, NOTIFICATION, notification(), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
            true
        } catch (e: Exception) {
            // Newer Android versions can refuse this in the background. The journey stays open and continues after a tap.
            engine.log.error("starting in the foreground", e)
            false
        }
        val journey = if (started && GpsSource.allowed(this)) engine.resumeUnlessPaused() else null
        if (journey == null) {
            if (engine.db.openJourney()?.let { !it.isDemo && it.status == "recording" } == true) askToContinue()
            shutDown()
            return START_NOT_STICKY
        }
        cancel(this, ASK_NOTIFICATION)
        synchronized(wakeLock) { closed = false }
        asked = false
        beganAt = SystemClock.elapsedRealtime()
        interval = MotionInterval(journey.mode)
        handler.post { listen() }
        return START_STICKY
    }

    private fun listen() {
        val source = gps ?: GpsSource(this, handler, ::onPosition) { status?.invoke() }.also { gps = it }
        current = source
        if (engine.active?.paused == true) {
            source.stop()
            release()
        } else {
            source.start(interval?.currentMs ?: 2000)
            stayAwake()
        }
        handler.removeCallbacks(tick)
        handler.post(tick)
    }

    private fun onPosition(raw: RawFix) {
        if (asked) {
            asked = false
            cancel(this, ASK_NOTIFICATION)
        }
        engine.accept(raw)
        fix?.invoke()
    }

    override fun onFix(journeyId: String, rowId: Long, point: Point) {
        handler.post {
            if (interval?.add(point) == true && engine.active?.paused == false) gps?.start(interval!!.currentMs)
        }
    }

    override fun onStateChanged() {
        handler.post { if (engine.active == null) shutDown() else listen() }
    }

    /** Every five seconds: refresh the notification and renew the wake lock, which ends by itself if this service dies. */
    private val tick = object : Runnable {
        override fun run() {
            val a = engine.active ?: return
            if (!a.paused) stayAwake()
            notify(this@RecorderService, NOTIFICATION, notification())
            val waiting = SystemClock.elapsedRealtime() - maxOf(beganAt, gps?.lastFixAt ?: 0)
            // Some versions restart the service but give it no positions until the app is opened.
            if (restarted && !asked && !a.paused && waiting > 45_000) askToContinue()
            handler.postDelayed(this, 5000)
        }
    }

    private fun askToContinue() {
        asked = true
        engine.log.add("Asked to tap the notification to continue")
        notify(
            this, ASK_NOTIFICATION,
            NotificationCompat.Builder(this, CHANNEL_ASK).setSmallIcon(R.drawable.ic_notification).setContentTitle(getString(R.string.recording_paused)).setContentText(getString(R.string.tap_to_continue))
                .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(openApp(this, true)).build(),
        )
    }

    private fun notification(): Notification {
        val a = engine.active
        val b = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_notification).setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).setContentIntent(openApp(this, false))
        if (a == null) return b.setContentTitle(getString(R.string.recording)).build()
        val stop = PendingIntent.getService(this, 2, Intent(this, RecorderService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        val (title, text) = NotificationText.make(this, a, engine.lastPointAgeMs(), gps?.satsSeen ?: 0)
        return b.setContentTitle(title).setContentText(text).addAction(0, getString(R.string.stop), stop).build()
    }

    private fun stayAwake() = synchronized(wakeLock) { if (!closed) wakeLock.acquire(WAKE_MS) }

    private fun release() = synchronized(wakeLock) { if (wakeLock.isHeld) wakeLock.release() }

    private fun shutDown() {
        synchronized(wakeLock) { closed = true }
        gps?.stop()
        release()
        handler.removeCallbacks(tick)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        synchronized(wakeLock) { closed = true }
        engine.removeListener(this)
        handler.removeCallbacksAndMessages(null)
        gps?.stop()
        if (current === gps) current = null
        release()
        thread.quitSafely()
        super.onDestroy()
    }

    companion object {
        private const val ACTION_STOP = "com.phoenixtear.gpsbuddy.STOP"
        const val CHANNEL = "recording"
        const val CHANNEL_ASK = "continue"
        private const val NOTIFICATION = 1
        private const val ASK_NOTIFICATION = 2
        private const val WAKE_MS = 60_000L

        /** The GPS of the running service, for the satellite status in the app. */
        @Volatile var current: GpsSource? = null
            private set
        @Volatile var status: (() -> Unit)? = null
        @Volatile var fix: (() -> Unit)? = null

        /** Only call this while the app is visible. */
        fun start(context: Context) = ContextCompat.startForegroundService(context, Intent(context, RecorderService::class.java).setAction("start"))

        fun createChannel(context: Context) {
            val m = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            m.createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.notification_channel), NotificationManager.IMPORTANCE_LOW))
            m.createNotificationChannel(NotificationChannel(CHANNEL_ASK, context.getString(R.string.notification_channel_ask), NotificationManager.IMPORTANCE_HIGH))
        }

        fun openApp(context: Context, resume: Boolean): PendingIntent {
            val i = Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            if (resume) i.setAction(MainActivity.ACTION_CONTINUE)
            return PendingIntent.getActivity(context, if (resume) 1 else 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        fun notify(context: Context, id: Int, n: Notification) {
            // Without the notification permission this does nothing. Recording still works.
            runCatching { (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(id, n) }
        }

        fun cancel(context: Context, id: Int) = (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(id)
    }
}

/** A paused journey stays paused when Android restarts the service. */
private fun Engine.resumeUnlessPaused(): Engine.Active? {
    val row = db.openJourney() ?: return null
    if (row.isDemo) return null
    if (row.status == "paused") return active
    return resume()
}
