package com.zoomouse.mobile

import org.junit.Assert.*
import org.junit.Test

class LivePresentationTest {
    @Test fun background_layout_changes_are_cached_without_starting_pixels_and_resume_is_idempotent() {
        val queue=LiveCommands();val rendering=mutableListOf<Boolean>()
        val presentation=LivePresentation(queue) {rendering.add(it)}
        presentation.pause(true);assertEquals(LiveCommand.ReleaseAll,queue.poll(0))
        val landscape=LiveCommand.Viewport(720,404,2,true)
        presentation.configure(landscape);assertEquals(LiveCommand.Ping,queue.poll(0));assertFalse(rendering.last())
        presentation.resume(true);assertEquals(landscape,queue.poll(0));assertTrue(rendering.last())
        presentation.resume(true);assertEquals(LiveCommand.Ping,queue.poll(0))
    }
    @Test fun background_releases_queued_keys_and_pixels_but_resume_restores_the_exact_viewport() {
        val queue = LiveCommands(); val rendering = mutableListOf<Boolean>()
        val presentation = LivePresentation(queue) { rendering.add(it) }
        val view = LiveCommand.Viewport(404,720,4,true)
        presentation.configure(view); assertEquals(view,queue.poll(0))
        queue.offer(LiveCommand.Key("ControlLeft",true)); queue.offer(LiveCommand.Button("left",true))
        presentation.pause(true)
        assertEquals(LiveCommand.ReleaseAll,queue.poll(0)); assertEquals(view.copy(enabled=false),queue.poll(0)); assertEquals(LiveCommand.Ping,queue.poll(0))
        assertFalse(rendering.last())
        presentation.resume(true); assertEquals(view,queue.poll(0)); assertTrue(rendering.last())
    }
    @Test fun pending_background_never_creates_input_and_disabled_view_does_not_restart_video() {
        val queue=LiveCommands(); val rendering=mutableListOf<Boolean>()
        val presentation=LivePresentation(queue) { rendering.add(it) }
        presentation.pause(false); assertEquals(LiveCommand.Ping,queue.poll(0))
        val view=LiveCommand.Viewport(404,720,2,false)
        presentation.configure(view); assertEquals(LiveCommand.Ping,queue.poll(0))
        presentation.resume(true); assertEquals(view,queue.poll(0)); assertTrue(rendering.none { it })
    }
}
