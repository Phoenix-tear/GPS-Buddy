package com.phoenixtear.gpsbuddy

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.maps.DownloadService
import com.phoenixtear.gpsbuddy.maps.TileClient
import com.phoenixtear.gpsbuddy.maps.TileStore
import com.phoenixtear.gpsbuddy.record.Engine
import com.phoenixtear.gpsbuddy.record.GpsSource
import com.phoenixtear.gpsbuddy.record.NotificationText
import com.phoenixtear.gpsbuddy.record.RecorderDb
import com.phoenixtear.gpsbuddy.record.RecorderService
import org.json.JSONArray
import org.json.JSONObject
import java.util.TimeZone
import java.util.concurrent.Executors

/** The bridge between the web app and Kotlin. The contract is src/recorder/types.ts. */
@CapacitorPlugin(
    name = "Recorder",
    permissions = [
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "notifications", strings = ["android.permission.POST_NOTIFICATIONS"]),
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA]),
    ],
)
class RecorderPlugin : Plugin(), Engine.Listener {
    private lateinit var engine: Engine
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var gpsThread: HandlerThread
    private var watcher: GpsSource? = null
    private var watching = false
    private var watchedFix: RawFix? = null
    private var lastStatusAt = 0L
    private lateinit var tiles: TileStore
    private val onProgress: (JSONObject) -> Unit = { if (visible) notifyListeners("downloadProgress", js(it)) }

    @Volatile
    private var visible = true

    override fun load() {
        engine = Engine.get(context)
        engine.addListener(this)
        gpsThread = HandlerThread("gps-watch").apply { start() }
        RecorderService.createChannel(context)
        RecorderService.status = ::gpsChanged
        tiles = TileStore.get(context)
        DownloadService.downloader(context).addListener(onProgress)
        bridge.webViewClient = TileClient(bridge, tiles) { null }
    }

    override fun handleOnResume() {
        visible = true
        // The web app reads the points it missed by itself. This tells it to look now.
        notifyListeners("stateChanged", js(engine.state()))
        if (watching) startWatching()
    }

    override fun handleOnPause() {
        visible = false
        watcher?.stop()
    }

    override fun handleOnDestroy() {
        engine.removeListener(this)
        RecorderService.status = null
        DownloadService.downloader(context).removeListener(onProgress)
        watcher?.stop()
        gpsThread.quitSafely()
        worker.shutdown()
    }

    // Events. While the app is hidden nothing is sent, because the web view would only collect it.

    override fun onFix(journeyId: String, rowId: Long, point: Point) {
        if (visible) notifyListeners("fix", JSObject().put("journeyId", journeyId).put("row", RecorderDb.row(rowId, point)))
    }

    override fun onStateChanged() {
        if (visible) notifyListeners("stateChanged", js(engine.state()))
    }

    override fun onError(code: String, message: String) {
        if (visible) notifyListeners("error", JSObject().put("code", code).put("message", message))
    }

    private fun gpsChanged() {
        val now = SystemClock.elapsedRealtime()
        if (!visible || now - lastStatusAt < 1000) return
        lastStatusAt = now
        notifyListeners("gpsStatus", gpsStatus())
    }

    private fun gpsStatus(): JSObject {
        val s = RecorderService.current ?: watcher
        val now = SystemClock.elapsedRealtime()
        val lastFix = s?.lastFixAt ?: 0
        val searching = s != null && (lastFix == 0L || now - lastFix > 15_000)
        val at = engine.active?.takeIf { !it.isDemo }?.last?.fix ?: watchedFix
        return JSObject()
            .put("permission", locationState())
            .put("enabled", (s ?: GpsSource(context, Handler(gpsThread.looper), {}, {})).enabled)
            .put("searching", searching)
            .put("satsSeen", s?.satsSeen ?: 0)
            .put("satsUsed", s?.satsUsed ?: 0)
            .put("searchingMs", if (searching) now - maxOf(lastFix, s?.searchingSince ?: now) else 0L)
            .put("pressure", s?.pressure ?: JSONObject.NULL)
            .put("position", at?.let { JSObject().put("lat", it.lat).put("lon", it.lon).put("hAcc", it.hAcc ?: JSONObject.NULL) } ?: JSONObject.NULL)
    }

    // Recording

    @PluginMethod
    fun start(call: PluginCall) = run(call) {
        val demo = call.getBoolean("isDemo", false) == true
        if (!demo) check(GpsSource.allowed(context)) { "Location permission is missing." }
        engine.start(call.data)
        if (!demo) {
            watcher?.stop()
            RecorderService.start(context)
        }
        engine.state()
    }

    @PluginMethod
    fun stop(call: PluginCall) = run(call) {
        engine.stop(call.getString("zone") ?: TimeZone.getDefault().id)
        engine.state()
    }

    @PluginMethod
    fun pause(call: PluginCall) = run(call) {
        engine.pause()
        engine.state()
    }

    @PluginMethod
    fun resume(call: PluginCall) = run(call) {
        val open = engine.db.openJourney()
        if (open != null && !open.isDemo) check(GpsSource.allowed(context)) { "Location permission is missing." }
        val a = engine.resume()
        if (a != null && !a.isDemo) RecorderService.start(context)
        engine.state()
    }

    @PluginMethod
    fun getState(call: PluginCall) = run(call) { engine.state() }

    @PluginMethod
    fun markMoment(call: PluginCall) = run(call) {
        engine.markMoment(call.getString("note") ?: "")
        null
    }

    @PluginMethod
    fun feedDemo(call: PluginCall) = run(call) {
        check(engine.active?.isDemo == true) { "No demo is running." }
        val fixes = call.getArray("fixes") ?: JSArray()
        for (i in 0 until fixes.length()) engine.accept(rawFix(fixes.getJSONObject(i)))
        null
    }

    private fun rawFix(o: JSONObject): RawFix {
        fun real(k: String) = if (o.isNull(k)) null else o.getDouble(k)
        return RawFix(
            t = o.getLong("t"), mono = o.getLong("mono"), lat = o.getDouble("lat"), lon = o.getDouble("lon"), altRaw = real("altRaw"), altMsl = real("altMsl"), speed = real("speed"),
            heading = real("heading"), hAcc = real("hAcc"), vAcc = real("vAcc"), sats = if (o.isNull("sats")) null else o.getInt("sats"), pressure = real("pressure"),
        )
    }

    @PluginMethod
    fun watchGps(call: PluginCall) = run(call) {
        watching = call.getBoolean("on", false) == true
        if (watching) startWatching() else watcher?.stop()
        gpsStatus()
    }

    private fun startWatching() {
        if (engine.active?.isDemo == false) return
        val w = watcher ?: GpsSource(context, Handler(gpsThread.looper), {
            watchedFix = it
            gpsChanged()
        }, ::gpsChanged).also { watcher = it }
        w.start(2000)
    }

    // Permissions

    private fun locationState(): String = when {
        GpsSource.allowed(context) -> "granted"
        getPermissionState("location") == PermissionState.PROMPT -> "prompt"
        else -> "denied"
    }

    private fun permission(alias: String): String = when {
        alias == "location" -> locationState()
        alias == "notifications" && Build.VERSION.SDK_INT < 33 -> "granted"
        getPermissionState(alias) == PermissionState.GRANTED -> "granted"
        getPermissionState(alias) == PermissionState.PROMPT -> "prompt"
        else -> "denied"
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) = run(call) {
        JSObject().put("location", permission("location")).put("notifications", permission("notifications")).put("camera", permission("camera"))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        val what = call.getString("what") ?: return call.reject("what is missing")
        if (permission(what) == "granted") return call.resolve(JSObject().put("result", "granted"))
        requestPermissionForAlias(what, call, "permissionAnswered")
    }

    @PermissionCallback
    fun permissionAnswered(call: PluginCall) {
        call.resolve(JSObject().put("result", permission(call.getString("what") ?: "location")))
    }

    // Journeys

    @PluginMethod
    fun listJourneys(call: PluginCall) = run(call) { JSObject().put("journeys", engine.db.listJourneys(call.getBoolean("includeDemo", true) == true)) }

    @PluginMethod
    fun getJourney(call: PluginCall) = run(call) {
        val id = id(call)
        JSObject().put("journey", journey(id)).put("events", engine.db.events(id)).put("photos", JSONArray())
    }

    private fun journey(id: String): JSONObject = engine.db.journeyJson(id) ?: throw IllegalArgumentException("Journey not found.")

    @PluginMethod
    fun getPoints(call: PluginCall) = run(call) {
        engine.db.points(id(call), call.data.optLong("afterId", 0), call.data.optLong("fromTime", Long.MIN_VALUE), call.data.optLong("toTime", Long.MAX_VALUE), call.data.optInt("maxPoints", 0))
    }

    @PluginMethod
    fun updateJourney(call: PluginCall) = run(call) {
        engine.db.patchJourney(id(call), call.data.getJSONObject("patch"))
        JSObject().put("journey", journey(id(call)))
    }

    @PluginMethod
    fun deleteJourney(call: PluginCall) = run(call) {
        engine.db.setDeleted(id(call), System.currentTimeMillis())
        null
    }

    @PluginMethod
    fun restoreJourney(call: PluginCall) = run(call) {
        engine.db.setDeleted(id(call), null)
        null
    }

    // Offline maps

    @PluginMethod
    fun estimateRegion(call: PluginCall) = run(call) { tiles.estimate(call.data.getJSONArray("parts")) }

    @PluginMethod
    fun createRegion(call: PluginCall) = run(call) { region(tiles.db.createRegion(call.data)) }

    private fun region(id: String): JSONObject = JSObject().put("region", tiles.db.region(id))

    @PluginMethod
    fun downloadRegion(call: PluginCall) = run(call) {
        val id = id(call)
        val other = DownloadService.downloader(context).current
        if (other != id) {
            tiles.db.set(id, "wifi_only" to (call.getBoolean("wifiOnly", true) == true), "status" to "waiting", "message" to if (other == null) "" else "Waiting for another download.")
            DownloadService.start(context, id)
        }
        region(id)
    }

    @PluginMethod
    fun resumeDownload(call: PluginCall) = downloadRegion(call)

    @PluginMethod
    fun pauseDownload(call: PluginCall) = run(call) {
        DownloadService.downloader(context).pause(id(call))
        region(id(call))
    }

    @PluginMethod
    fun deleteRegion(call: PluginCall) = run(call) {
        DownloadService.downloader(context).pause(id(call))
        tiles.deleteRegion(id(call))
        null
    }

    @PluginMethod
    fun verifyRegion(call: PluginCall) = run(call) {
        val missing = tiles.verify(id(call))
        JSObject().put("region", tiles.db.region(id(call))).put("missing", missing)
    }

    @PluginMethod
    fun listRegions(call: PluginCall) = run(call) {
        val running = DownloadService.downloader(context).current
        val regions = tiles.db.regions()
        // The process was closed during a download. It continues when the user wants.
        for (i in 0 until regions.length()) regions.getJSONObject(i).let { r ->
            if (running == null && r.getString("status") in setOf("downloading", "waiting")) {
                tiles.db.set(r.getString("id"), "status" to "paused", "message" to "")
                r.put("status", "paused").put("message", "")
            }
        }
        JSObject().put("regions", regions)
    }

    @PluginMethod
    fun storageInfo(call: PluginCall) = run(call) { tiles.storage(context.getDatabasePath(RecorderDb.NAME).length()) }

    @PluginMethod
    fun clearCache(call: PluginCall) = run(call) {
        tiles.clearCache()
        null
    }

    // Phone settings

    @PluginMethod
    fun setUnits(call: PluginCall) = run(call) {
        NotificationText.setUnits(context, call.getString("units") ?: "metric")
        null
    }

    @PluginMethod
    fun keepScreenOn(call: PluginCall) = onScreen(call) {
        val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (call.getBoolean("on", false) == true) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
    }

    @PluginMethod
    fun setBrightness(call: PluginCall) = onScreen(call) {
        activity.window.attributes = activity.window.attributes.apply { screenBrightness = (call.getDouble("value") ?: -1.0).toFloat().coerceIn(-1f, 1f) }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) = onScreen(call) {
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
    }

    @PluginMethod
    fun openLocationSettings(call: PluginCall) = onScreen(call) { activity.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }

    /** Phone makers hide their battery limits in different places. Opens the first page that exists on this phone. */
    @PluginMethod
    fun openBatterySettings(call: PluginCall) {
        activity.runOnUiThread {
            val pages = BATTERY_PAGES.map { (pkg, cls) -> "maker" to Intent().setComponent(ComponentName(pkg, cls)) } + listOf(
                "battery" to Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                "app" to Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
            )
            for ((name, intent) in pages) {
                try {
                    activity.startActivity(intent)
                    return@runOnUiThread call.resolve(JSObject().put("opened", name))
                } catch (_: ActivityNotFoundException) {
                } catch (_: SecurityException) {
                }
            }
            call.resolve(JSObject().put("opened", "none"))
        }
    }

    @PluginMethod
    fun deviceInfo(call: PluginCall) = run(call) {
        JSObject().put("manufacturer", Build.MANUFACTURER).put("model", Build.MODEL).put("android", Build.VERSION.RELEASE).put("version", version())
            .put("batteryUnrestricted", (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName))
    }

    private fun version(): String = context.packageManager.getPackageInfo(context.packageName, 0).let { "${it.versionName} (${PackageInfoCompat.getLongVersionCode(it)})" }

    @PluginMethod
    fun problemReport(call: PluginCall) = run(call) {
        val errors = call.getArray("appErrors") ?: JSArray()
        val gps = gpsStatus()
        val lines = buildList {
            add("GPS Buddy problem report")
            add("Version: ${version()}")
            add("Phone: ${Build.MANUFACTURER} ${Build.MODEL}")
            add("Android: ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            add("Web view: ${android.webkit.WebView.getCurrentWebViewPackage()?.versionName ?: "unknown"}")
            add("Permissions: location ${permission("location")}, notifications ${permission("notifications")}, camera ${permission("camera")}")
            add("Location switched on: ${gps.getBool("enabled")}, satellites seen ${gps.getInteger("satsSeen")}, used ${gps.getInteger("satsUsed")}")
            add("Battery limits off: ${(context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName)}")
            add("Free storage: ${context.filesDir.usableSpace / 1_000_000} MB, database: ${context.getDatabasePath(RecorderDb.NAME).length() / 1000} kB")
            add("Recorder: ${engine.state().getString("status")}")
            add("")
            add("App errors:")
            for (i in 0 until errors.length()) add("  ${errors.getString(i)}")
            add("Recorder history:")
            engine.log.last(80).forEach { add("  $it") }
        }
        JSObject().put("text", lines.joinToString("\n"))
    }

    // Helpers

    private fun id(call: PluginCall): String = call.getString("id") ?: throw IllegalArgumentException("id is missing")
    private fun js(o: JSONObject): JSObject = JSObject.fromJSONObject(o)

    /** Runs on a background thread. Returned objects go to the web app, exceptions become readable errors. */
    private fun run(call: PluginCall, block: () -> JSONObject?) {
        worker.execute {
            try {
                val result = block()
                if (result == null) call.resolve() else call.resolve(js(result))
            } catch (e: Exception) {
                engine.log.error(call.methodName, e)
                call.reject(e.message ?: "Something went wrong.")
            }
        }
    }

    private fun onScreen(call: PluginCall, block: () -> Unit) = activity.runOnUiThread {
        try {
            block()
            call.resolve()
        } catch (e: Exception) {
            engine.log.error(call.methodName, e)
            call.reject(e.message ?: "This page could not be opened.")
        }
    }

    private companion object {
        val BATTERY_PAGES = listOf(
            "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
            "com.coloros.safecenter" to "com.coloros.safecenter.startupapp.StartupAppListActivity",
            "com.oplus.safecenter" to "com.oplus.safecenter.startupapp.StartupAppListActivity",
            "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
            "com.oneplus.security" to "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity",
            "com.samsung.android.lool" to "com.samsung.android.sm.battery.ui.BatteryActivity",
        )
    }
}
