package com.zoomouse.mobile

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path

/** Classic white Windows arrow. The tip is the hotspot, sized in device-independent pixels. */
internal class ClassicStreamCursor(private val density: Float) {
    private val arrow = Path().apply {
        moveTo(0f, 0f); lineTo(0f, 18f); lineTo(4.5f, 13.5f)
        lineTo(8f, 21f); lineTo(11.5f, 19.5f); lineTo(8f, 12f); lineTo(15f, 12f); close()
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.FILL }
    private val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK; style = Paint.Style.STROKE; strokeWidth = 1f; strokeJoin = Paint.Join.ROUND }
    fun draw(canvas: Canvas, point: StreamPoint) {
        val saved = canvas.save()
        canvas.translate(point.x, point.y); canvas.scale(density, density)
        canvas.drawPath(arrow, fill); canvas.drawPath(arrow, outline)
        canvas.restoreToCount(saved)
    }
}
