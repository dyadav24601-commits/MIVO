package com.mivo.app

import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * Registers as `window.MivoNativeAudio` inside the Android WebView hosting MIVO:
 *   webView.addJavascriptInterface(MivoNativeAudioBridge(this, webView), "MivoNativeAudio")
 *
 * Matches the JS contract in `src/lib/audioMedia.ts` and calls back into
 * `window.__mivoMediaBridge(action, arg)` for Lock Screen Next/Prev/Play/Pause/Seek.
 */
class MivoNativeAudioBridge(
    private val context: Context,
    webView: WebView
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private var lastUrl: String = ""

    init {
        webViewRef = WeakReference(webView)
        ensureController()
    }

    private fun ensureController() {
        if (controller != null || controllerFuture != null) return
        val token = SessionToken(context, ComponentName(context, MivoAudioService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        controllerFuture = future
        future.addListener({
            try {
                controller = future.get()
            } catch (_: Exception) {
                controller = null
            }
        }, ContextCompat.getMainExecutor(context))
    }

    @JavascriptInterface
    fun syncTrack(jsonPayload: String) {
        mainHandler.post {
            try {
                ensureController()
                val obj = JSONObject(jsonPayload)
                val url = obj.optString("url", "")
                if (url.isBlank()) return@post
                val title = obj.optString("title", "MIVO")
                val artist = obj.optString("artist", "MIVO Creator")
                val artworkUrl = obj.optString("artworkUrl", "").takeIf { it.isNotBlank() }
                val isPlaying = obj.optBoolean("isPlaying", false)
                val positionMs = (obj.optDouble("positionSec", 0.0) * 1000.0).toLong().coerceAtLeast(0L)
                val rate = obj.optDouble("playbackRate", 1.0).toFloat().coerceAtLeast(0.25f)

                val mc = controller ?: return@post
                if (url != lastUrl) {
                    lastUrl = url
                    val item = MivoAudioService.buildMediaItem(url, title, artist, artworkUrl)
                    mc.setMediaItem(item, positionMs)
                    mc.prepare()
                }
                mc.setPlaybackSpeed(rate)
                if (isPlaying) mc.play() else mc.pause()
            } catch (_: Exception) {
                // Keep WebView alive if native JSON payload fails
            }
        }
    }

    @JavascriptInterface
    fun setPlaybackState(isPlaying: Boolean, positionSec: Double, @Suppress("UNUSED_PARAMETER") durationSec: Double) {
        mainHandler.post {
            val mc = controller ?: return@post
            val posMs = (positionSec * 1000.0).toLong().coerceAtLeast(0L)
            if (kotlin.math.abs(mc.currentPosition - posMs) > 2500L && posMs > 0L) {
                mc.seekTo(posMs)
            }
            if (isPlaying && !mc.isPlaying) mc.play()
            else if (!isPlaying && mc.isPlaying) mc.pause()
        }
    }

    @JavascriptInterface
    fun stop() {
        mainHandler.post {
            lastUrl = ""
            controller?.stop()
            controller?.clearMediaItems()
        }
    }

    fun release() {
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
    }

    companion object {
        @Volatile
        private var webViewRef: WeakReference<WebView>? = null

        fun notifyWeb(action: String, arg: Double?) {
            val wv = webViewRef?.get() ?: return
            val jsArg = if (arg != null) arg.toString() else "undefined"
            Handler(Looper.getMainLooper()).post {
                wv.evaluateJavascript(
                    "window.__mivoMediaBridge && window.__mivoMediaBridge('$action', $jsArg);",
                    null
                )
            }
        }
    }
}
