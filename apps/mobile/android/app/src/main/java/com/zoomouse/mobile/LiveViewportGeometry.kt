package com.zoomouse.mobile

internal data class StreamPoint(val x: Float, val y: Float)
internal data class LiveViewportGeometry(
    val left: Float, val top: Float, val width: Float, val height: Float,
    val scale: Float, val sourceWidth: Int, val sourceHeight: Int,
) {
    fun cursor(x: Float?, y: Float?): StreamPoint? {
        if (x == null || y == null || !x.isFinite() || !y.isFinite() || x < 0 || y < 0 || x >= sourceWidth || y >= sourceHeight) return null
        return StreamPoint(left + x * scale, top + y * scale)
    }
    companion object {
        fun fit(sourceWidth: Int, sourceHeight: Int, viewWidth: Int, viewHeight: Int): LiveViewportGeometry? {
            if (sourceWidth <= 0 || sourceHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) return null
            val scale = minOf(viewWidth.toFloat() / sourceWidth, viewHeight.toFloat() / sourceHeight)
            val width = sourceWidth * scale; val height = sourceHeight * scale
            return LiveViewportGeometry((viewWidth - width) / 2f, (viewHeight - height) / 2f, width, height, scale, sourceWidth, sourceHeight)
        }
    }
}
