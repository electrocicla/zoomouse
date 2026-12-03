package com.zoomouse.mobile

import org.junit.Assert.*
import org.junit.Test

class LiveTextTransferTest {
    @Test fun consecutive_text_transfers_cannot_burst_past_native_rate_policy() {
        val pacer = LiveTextPacer()
        assertEquals(0L,pacer.delayMillis(0)); pacer.sent(0)
        assertEquals(250L,pacer.delayMillis(0)); assertEquals(1L,pacer.delayMillis(249_999_999))
        assertEquals(0L,pacer.delayMillis(250_000_000)); pacer.sent(250_000_000)
        assertEquals(250L,pacer.delayMillis(250_000_000)); assertEquals(0L,pacer.delayMillis(10_000_000_000))
    }
    @Test fun large_unicode_text_is_lazy_bounded_and_identical_after_confirmations() {
        val source = ("á中🙂\ttexto largo\n".repeat(20000))
        var completed = 0
        val transfer = LiveTextTransfer(source) { assertTrue(it.isSuccess); completed++ }
        val received = StringBuilder()
        while (transfer.active()) {
            val chunk = requireNotNull(transfer.next())
            assertTrue(chunk.length in 1..512)
            assertFalse(chunk.last().isHighSurrogate()); assertFalse(chunk.first().isLowSurrogate())
            assertEquals(received.length, transfer.sent)
            assertThrows(IllegalStateException::class.java) { transfer.next() }
            received.append(chunk); transfer.acknowledge()
        }
        assertEquals(source, received.toString()); assertEquals(source.length, transfer.sent)
        assertEquals(1, completed); assertNull(transfer.next()); transfer.cancel("late"); assertEquals(1, completed)
    }
    @Test fun surrogate_boundary_and_cancel_never_report_unacknowledged_text_as_complete() {
        var failure: String? = null
        val transfer = LiveTextTransfer("x".repeat(511)+"🙂tail") { failure = it.exceptionOrNull()?.message }
        assertEquals(511, transfer.next()?.length); transfer.acknowledge()
        assertEquals("🙂tail", transfer.next()); transfer.cancel("cancelled")
        transfer.acknowledge(); assertEquals(511, transfer.sent); assertFalse(transfer.active())
        assertTrue(requireNotNull(failure).contains("511")); assertNull(transfer.next())
    }
    @Test fun invalid_unicode_and_controls_fail_before_any_input_is_sent() {
        for (text in listOf("", "\uD800", "\uDC00", "x\u0000y")) {
            assertThrows(IllegalArgumentException::class.java) { LiveTextTransfer(text) {} }
        }
    }
}
