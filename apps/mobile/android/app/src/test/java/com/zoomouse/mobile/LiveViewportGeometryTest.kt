package com.zoomouse.mobile

import org.junit.Assert.*
import org.junit.Test

class LiveViewportGeometryTest {
    @Test fun arrow_hotspot_tracks_the_letterboxed_stream_at_different_scales() {
        val portrait = requireNotNull(LiveViewportGeometry.fit(720, 360, 360, 800))
        assertEquals(StreamPoint(0f, 310f), portrait.cursor(0f, 0f))
        assertEquals(StreamPoint(180f, 400f), portrait.cursor(360f, 180f))
        val landscape = requireNotNull(LiveViewportGeometry.fit(360, 720, 1200, 600))
        assertEquals(StreamPoint(600f, 300f), landscape.cursor(180f, 360f))
        assertEquals(0.8333333f, landscape.scale, 0.000001f)
    }
    @Test fun invalid_or_outside_frame_coordinates_never_draw_a_stale_pointer() {
        assertNull(LiveViewportGeometry.fit(0, 720, 360, 800))
        assertNull(LiveViewportGeometry.fit(720, 360, 0, 800))
        val geometry = requireNotNull(LiveViewportGeometry.fit(720, 360, 360, 800))
        for (point in listOf(StreamPoint(-1f, 0f), StreamPoint(720f, 0f), StreamPoint(0f, 360f), StreamPoint(Float.NaN, 1f), StreamPoint(1f, Float.POSITIVE_INFINITY))) assertNull(geometry.cursor(point.x, point.y))
        assertNull(geometry.cursor(null, 1f)); assertNull(geometry.cursor(1f, null))
    }
}
