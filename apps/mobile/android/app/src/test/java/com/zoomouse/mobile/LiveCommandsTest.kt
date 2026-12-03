package com.zoomouse.mobile

import org.junit.Assert.*
import org.junit.Test

class LiveCommandsTest {
    @Test fun coalesces_motion_but_preserves_click_order_and_protocol_bounds() {
        val queue = LiveCommands()
        repeat(1000) { assertTrue(queue.offer(LiveCommand.Move(1.0, -1.0))) }
        assertTrue(queue.offer(LiveCommand.Click("left")))
        assertTrue(queue.offer(LiveCommand.Move(8192.0, 0.0)))
        assertTrue(queue.offer(LiveCommand.Move(1.0, 0.0)))
        assertEquals(LiveCommand.Move(1000.0, -1000.0), queue.poll(0))
        assertEquals(LiveCommand.Click("left"), queue.poll(0))
        assertEquals(LiveCommand.Move(8192.0, 0.0), queue.poll(0))
        assertEquals(LiveCommand.Move(1.0, 0.0), queue.poll(0))
        assertEquals(LiveCommand.Ping, queue.poll(0))
    }
    @Test fun bounds_non_coalescing_commands_and_clears_pending_input() {
        val queue = LiveCommands()
        repeat(64) { assertTrue(queue.offer(LiveCommand.Click("left"))) }
        assertFalse(queue.offer(LiveCommand.Click("right")))
        queue.clear()
        assertEquals(LiveCommand.Ping, queue.poll(0))
    }
    @Test fun release_barrier_discards_pending_down_events_and_preserves_new_order() {
        val queue=LiveCommands()
        queue.offer(LiveCommand.Key("ControlLeft",true));queue.offer(LiveCommand.Move(1.0,1.0));queue.offer(LiveCommand.Button("left",true))
        queue.releaseAll()
        assertEquals(LiveCommand.ReleaseAll,queue.poll(0));assertEquals(LiveCommand.Ping,queue.poll(0))
        queue.offer(LiveCommand.Key("MetaLeft",true));queue.offer(LiveCommand.Hotkey(listOf("ControlLeft","KeyC")));queue.offer(LiveCommand.Key("MetaLeft",false))
        assertEquals(LiveCommand.Key("MetaLeft",true),queue.poll(0));assertEquals(LiveCommand.Hotkey(listOf("ControlLeft","KeyC")),queue.poll(0));assertEquals(LiveCommand.Key("MetaLeft",false),queue.poll(0))
    }
}
