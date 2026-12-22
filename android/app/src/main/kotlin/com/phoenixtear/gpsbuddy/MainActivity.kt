package com.phoenixtear.gpsbuddy

import android.content.Intent
import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import com.getcapacitor.BridgeActivity
import com.phoenixtear.gpsbuddy.record.Engine
import com.phoenixtear.gpsbuddy.record.GpsSource
import com.phoenixtear.gpsbuddy.record.RecorderService

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(RecorderPlugin::class.java)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // The app closes its newest page. When nothing is open, it goes to the background and keeps recording.
                val view = bridge?.webView
                if (view == null) moveTaskToBack(true)
                else view.evaluateJavascript("window.androidBack ? window.androidBack() : false") { if (it != "true") moveTaskToBack(true) }
            }
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        val engine = Engine.get(this)
        // The notification "Recording paused. Tap to continue" ends here. Now the app is visible, so Android allows GPS again.
        if (intent?.action == ACTION_CONTINUE) {
            intent.action = Intent.ACTION_MAIN
            val open = engine.db.openJourney()
            if (open != null && !open.isDemo && GpsSource.allowed(this)) engine.resume()
        }
        // Also when the app is opened in another way: a service that Android restarted by itself has no GPS in the background until this.
        val a = engine.active
        if (a != null && !a.isDemo && !a.paused && GpsSource.allowed(this)) {
            try {
                RecorderService.start(this)
            } catch (e: IllegalStateException) {
                engine.log.error("starting the recorder", e)
            }
        }
    }

    companion object {
        const val ACTION_CONTINUE = "com.phoenixtear.gpsbuddy.CONTINUE"
    }
}
