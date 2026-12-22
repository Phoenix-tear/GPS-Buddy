package com.phoenixtear.gpsbuddy

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.phoenixtear.gpsbuddy.core.Point
import com.phoenixtear.gpsbuddy.core.RawFix
import com.phoenixtear.gpsbuddy.files.Backup
import com.phoenixtear.gpsbuddy.files.PhotoFacts
import com.phoenixtear.gpsbuddy.files.PhotoStore
import com.phoenixtear.gpsbuddy.files.Shared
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
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/** The bridge between the web app and Kotlin. The contract is src/recorder/types.ts. */
@CapacitorPlugin(
    name = "Recorder",
    permissions = [
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "notifications", strings = ["android.permission.POST_NOTIFICATIONS"]),
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA]),
        // Android 8 and 9 need this for saving into the gallery.
        Permission(alias = "storage", strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE]),
        Permission(alias = "cameraOld", strings = [Manifest.permission.CAMERA, Manifest.permission.WRITE_EXTERNAL_STORAGE]),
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
    private lateinit var photos: PhotoStore

    /** Backups and photos take seconds. The buttons of the recorder must not wait for them. */
    private val files = Executors.newSingleThreadExecutor()
    private val onProgress: (JSONObject) -> Unit = { if (visible) notifyListeners("downloadProgress", js(it)) }

    @Volatile
    private var visible = true

    private val onGps: () -> Unit = { gpsChanged() }
    private val onNetwork = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = tiles.online()
    }

    override fun load() {
        engine = Engine.get(context)
        engine.endDemo()
        engine.addListener(this)
        gpsThread = HandlerThread("gps-watch").apply { start() }
        RecorderService.createChannel(context)
        RecorderService.status = onGps
        tiles = TileStore.get(context)
        photos = PhotoStore(context, engine.db)
        DownloadService.downloader(context).addListener(onProgress)
        bridge.webViewClient = TileClient(bridge, tiles, photos::picture, ::screenLost)
        runCatching { connectivity().registerDefaultNetworkCallback(onNetwork) }
    }

    private fun connectivity() = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private fun screenLost() {
        engine.log.add("Android ended the web view. The screen is built again")
        // In the background nothing is needed: the next start of the app builds a new screen. The recorder keeps running.
        if (visible) activity.recreate() else activity.finish()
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
        // A new screen can exist already.
        if (RecorderService.status === onGps) RecorderService.status = null
        runCatching { connectivity().unregisterNetworkCallback(onNetwork) }
        DownloadService.downloader(context).removeListener(onProgress)
        watcher?.stop()
        gpsThread.quitSafely()
        worker.shutdown()
        files.shutdown()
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
        val searching = s?.running == true && (lastFix == 0L || now - lastFix > 15_000)
        val stored = engine.active?.takeIf { !it.isDemo }?.last?.fix
        val at = stored ?: watchedFix
        val age = if (stored != null) engine.lastPointAgeMs() else watchedFix?.let { now - it.mono }
        return JSObject()
            .put("permission", locationState())
            .put("enabled", (s ?: GpsSource(context, Handler(gpsThread.looper), {}, {})).enabled)
            .put("searching", searching)
            .put("satsSeen", s?.satsSeen ?: 0)
            .put("satsUsed", s?.satsUsed ?: 0)
            .put("searchingMs", if (searching) now - maxOf(lastFix, s.searchingSince) else 0L)
            .put("pressure", s?.pressure ?: JSONObject.NULL)
            .put("position", at?.let { JSObject().put("lat", it.lat).put("lon", it.lon).put("hAcc", it.hAcc ?: JSONObject.NULL).put("ageMs", age ?: 0L) } ?: JSONObject.NULL)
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

    /** Android 8 and 9 ask for the camera and the gallery together. */
    private fun alias(what: String) = if (what == "camera" && Build.VERSION.SDK_INT < 29) "cameraOld" else what

    private fun permission(alias: String): String = when {
        alias == "location" -> locationState()
        alias == "notifications" && Build.VERSION.SDK_INT < 33 -> "granted"
        getPermissionState(alias(alias)) == PermissionState.GRANTED -> "granted"
        getPermissionState(alias(alias)) == PermissionState.PROMPT -> "prompt"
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
        requestPermissionForAlias(alias(what), call, "permissionAnswered")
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
        JSObject().put("journey", journey(id)).put("events", engine.db.events(id)).put("photos", photos.photos(id))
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
        val downloader = DownloadService.downloader(context)
        val now = downloader.current
        tiles.db.set(
            id, "wifi_only" to (call.getBoolean("wifiOnly", true) == true), "status" to if (now == id) "downloading" else "waiting",
            "message" to if (now == null || now == id) "" else "Waiting for another download.",
        )
        if (downloader.want(id)) DownloadService.start(context, id)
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
        val downloader = DownloadService.downloader(context)
        val regions = tiles.db.regions()
        // The process was closed during a download. It continues when the user wants.
        for (i in 0 until regions.length()) regions.getJSONObject(i).let { r ->
            if (!downloader.isWanted(r.getString("id")) && r.getString("status") in setOf("downloading", "waiting")) {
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

    // Photos and files

    @PluginMethod
    fun savePhoto(call: PluginCall) = run(call, files) {
        val p = call.data.optJSONObject("point")
        fun real(k: String) = if (p == null || p.isNull(k)) null else p.getDouble(k)
        val t = call.data.getLong("t")
        val facts = PhotoFacts(t, real("lat"), real("lon"), real("altMsl"), real("speed"), real("heading"), if (p == null || p.isNull("t")) null else p.getLong("t"), call.getBoolean("isDemo", false) == true)
        val journeyId = if (call.data.isNull("journeyId")) null else call.data.getString("journeyId")
        JSObject().put("photo", photos.save(journeyId, picture(call, "clean"), picture(call, "stamped"), facts))
    }

    private fun picture(call: PluginCall, key: String): ByteArray = Base64.decode(call.data.getString(key), Base64.DEFAULT)

    @PluginMethod
    fun systemCamera(call: PluginCall) {
        val file = cameraFile().apply { delete() }
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, Shared.uri(context, file)).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        open(call, intent, "cameraClosed", "No camera app was found on this phone.")
    }

    private fun cameraFile() = File(context.cacheDir, "camera.jpg")

    @ActivityCallback
    fun cameraClosed(call: PluginCall?, result: ActivityResult) {
        call ?: return
        run(call, files) {
            val file = cameraFile()
            val jpeg = if (result.resultCode == Activity.RESULT_OK && file.length() > 0) Base64.encodeToString(file.readBytes(), Base64.NO_WRAP) else null
            file.delete()
            JSObject().put("jpeg", jpeg ?: JSONObject.NULL)
        }
    }

    @PluginMethod
    fun exportBackup(call: PluginCall) = run(call, files) {
        val day = SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(Date())
        val file = Shared.file(context, "GPS-Buddy-backup-$day.zip")
        file.outputStream().use { Backup(engine.db, photos).write(it, call.getBoolean("photos", true) == true, call.getString("settings")) }
        Shared.json(context, file).put("inDownloads", Shared.toDownloads(context, file, "application/zip"))
    }

    @PluginMethod
    fun importBackup(call: PluginCall) {
        // Android 8 and 9 need the permission for putting photos into the gallery. Journeys are restored without it as well.
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("storage") != PermissionState.GRANTED) requestPermissionForAlias("storage", call, "storageAnswered")
        else chooseBackup(call)
    }

    @PermissionCallback
    fun storageAnswered(call: PluginCall) = chooseBackup(call)

    private fun chooseBackup(call: PluginCall) = open(call, Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), "backupChosen", "No file app was found on this phone.")

    @ActivityCallback
    fun backupChosen(call: PluginCall?, result: ActivityResult) {
        call ?: return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject().put("cancelled", true))
        run(call, files) {
            val temp = File(context.cacheDir, "restore.zip")
            try {
                Backup(engine.db, photos).read(checkNotNull(context.contentResolver.openInputStream(uri)) { "The file could not be opened." }, temp).json()
            } finally {
                temp.delete()
            }
        }
    }

    private fun open(call: PluginCall, intent: Intent, callback: String, missing: String) {
        try {
            startActivityForResult(call, intent, callback)
        } catch (_: ActivityNotFoundException) {
            call.reject(missing)
        } catch (e: SecurityException) {
            engine.log.error(call.methodName, e)
            call.reject("Android did not allow this.")
        }
    }

    @PluginMethod
    fun saveText(call: PluginCall) = run(call, files) {
        val file = Shared.file(context, call.getString("name") ?: "journey.txt")
        file.writeText(call.getString("text") ?: "")
        Shared.json(context, file)
    }

    @PluginMethod
    fun saveImage(call: PluginCall) = run(call, files) {
        val file = Shared.file(context, call.getString("name") ?: "picture.png")
        file.writeBytes(picture(call, "base64"))
        Shared.json(context, file)
    }

    @PluginMethod
    fun shareFile(call: PluginCall) = onScreen(call) {
        val uri = Uri.parse(call.getString("uri"))
        val title = call.getString("title") ?: ""
        val name = uri.lastPathSegment ?: ""
        val type = when {
            name.endsWith(".gpx") -> "application/gpx+xml"
            name.endsWith(".zip") -> "application/zip"
            else -> context.contentResolver.getType(uri) ?: "application/octet-stream"
        }
        val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_SUBJECT, title).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(title, uri)
        activity.startActivity(Intent.createChooser(send, title))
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
    private fun run(call: PluginCall, on: Executor = worker, block: () -> JSONObject?) {
        on.execute {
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
