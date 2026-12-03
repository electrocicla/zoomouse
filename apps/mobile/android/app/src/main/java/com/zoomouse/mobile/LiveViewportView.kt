package com.zoomouse.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.view.View
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import java.lang.ref.WeakReference

internal data class LiveImage(val bitmap: Bitmap, val cursorX: Float?, val cursorY: Float?)

/** One latest frame, no JS/base64 traffic or unbounded UI runnable queue.
 * Session epochs prevent late network callbacks restoring revoked pixels. */
internal object LiveFrames {
    private val handler = Handler(Looper.getMainLooper())
    private val views = mutableListOf<WeakReference<LiveViewportView>>()
    private var epoch = 0L
    private var enabled = false
    private var image: LiveImage? = null
    private var scheduled = false
    @Synchronized fun begin(): Long { epoch += 1; enabled = false; image = null; notifyViews(); return epoch }
    @Synchronized fun enable(token: Long, value: Boolean) { if (token == epoch) { enabled = value; if (!value) { image = null; notifyViews() } } }
    @Synchronized fun end(token: Long) { if (token == epoch) { epoch += 1; enabled = false; image = null; notifyViews() } }
    @Synchronized fun publish(token: Long, next: LiveImage) { if (token == epoch && enabled) { image = next; notifyViews() } }
    @Synchronized private fun notifyViews() {
        if (scheduled) return
        scheduled = true
        handler.post {
            val current = synchronized(this) { scheduled = false; image }
            views.removeAll { it.get() == null }
            views.forEach { it.get()?.update(current) }
        }
    }
    fun attach(view: LiveViewportView) { views.add(WeakReference(view)); view.update(synchronized(this) { image }) }
    fun detach(view: LiveViewportView) { views.removeAll { it.get() == null || it.get() === view }; view.update(null) }
}

internal class LiveViewportView(context: Context) : View(context) {
    private val pixels = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val cursor = ClassicStreamCursor(resources.displayMetrics.density)
    private var image: LiveImage? = null
    fun update(next: LiveImage?) { image = next; invalidate() }
    override fun onAttachedToWindow() { super.onAttachedToWindow(); LiveFrames.attach(this) }
    override fun onDetachedFromWindow() { LiveFrames.detach(this); super.onDetachedFromWindow() }
    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val frame = image ?: return
        val geometry = LiveViewportGeometry.fit(frame.bitmap.width, frame.bitmap.height, width, height) ?: return
        val bounds = RectF(geometry.left, geometry.top, geometry.left + geometry.width, geometry.top + geometry.height)
        canvas.drawBitmap(frame.bitmap, null, bounds, pixels)
        geometry.cursor(frame.cursorX, frame.cursorY)?.let { point ->
            val saved = canvas.save()
            canvas.clipRect(bounds)
            cursor.draw(canvas, point)
            canvas.restoreToCount(saved)
        }
    }
}

internal class LiveViewportManager : SimpleViewManager<LiveViewportView>() {
    override fun getName(): String = "ZoomouseViewport"
    override fun createViewInstance(context: ThemedReactContext): LiveViewportView = LiveViewportView(context)
}
