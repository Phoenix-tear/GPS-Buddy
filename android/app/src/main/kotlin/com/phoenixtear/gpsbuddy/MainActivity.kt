package com.phoenixtear.gpsbuddy

import android.content.Intent
import android.os.Bundle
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
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        // The notification "Recording paused. Tap to continue" ends here. Now the app is visible, so Android allows GPS again.
        if (intent?.action == ACTION_CONTINUE) {
            intent.action = Intent.ACTION_MAIN
            val open = Engine.get(this).db.openJourney()
            if (open != null && !open.isDemo && GpsSource.allowed(this)) {
                Engine.get(this).resume()
                RecorderService.start(this)
            }
        }
    }

    companion object {
        const val ACTION_CONTINUE = "com.phoenixtear.gpsbuddy.CONTINUE"
    }
}
