package com.phoenixtear.gpsbuddy.maps

import android.os.Handler
import android.os.Looper
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import java.io.ByteArrayInputStream

/**
 * Answers /tiles/{source}/{z}/{x}/{y} and /photos/{file} for the web app. This is faster than the plugin bridge,
 * which would have to turn every picture into text.
 */
class TileClient(bridge: Bridge, private val store: TileStore, private val photo: (String) -> ByteArray?, private val gone: () -> Unit) : BridgeWebViewClient(bridge) {
    /**
     * Android can end the web view's own process when memory is short. Without this, it would end the whole app and the recording too.
     * Only the screen is built again.
     */
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        Handler(Looper.getMainLooper()).post(gone)
        return true
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val path = request.url.path ?: return super.shouldInterceptRequest(view, request)
        if (request.url.host != "localhost") return super.shouldInterceptRequest(view, request)
        val p = path.split('/')
        if (path.startsWith("/photos/") && p.size == 3) return answer("image/jpeg", photo(p[2]))
        if (!path.startsWith("/tiles/") || p.size != 6) return super.shouldInterceptRequest(view, request)
        val z = p[3].toIntOrNull()
        val x = p[4].toIntOrNull()
        val y = p[5].toIntOrNull()
        if (p[2] !in TileDb.SOURCES || z == null || x == null || y == null || z !in 0..20 || x < 0 || y < 0) return answer(TYPE, null)
        val bytes = runCatching { store.get(Tile(p[2], z, x, y), request.url.getQueryParameter("net") != "0") }.getOrNull()
        return answer(TYPE, bytes)
    }

    private fun answer(type: String, bytes: ByteArray?): WebResourceResponse {
        val headers = mapOf("Cache-Control" to "no-store")
        return if (bytes == null) WebResourceResponse(type, null, 404, "Not Found", headers, ByteArrayInputStream(ByteArray(0)))
        else WebResourceResponse(type, null, 200, "OK", headers, ByteArrayInputStream(bytes))
    }

    private companion object {
        const val TYPE = "application/octet-stream"
    }
}
