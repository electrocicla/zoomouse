package com.zoomouse.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class LivePairingTest {
    @Test fun accepts_private_ip_and_integer_port_without_uri_or_pin() {
        val parsed = LivePairing.endpoint(" 192.168.1.19 ", 53337.0)
        assertEquals("192.168.1.19", parsed.host)
        assertEquals(53337, parsed.port)
    }
    @Test fun rejects_wan_dns_urls_and_invalid_ports() {
        for (ip in listOf("8.8.8.8", "localhost", "zoomouse://connect", "192.168.1.0", "192.168.1.999", "192.168.1.19:53337")) {
            assertThrows(Exception::class.java) { LivePairing.endpoint(ip, 53337.0) }
        }
        for (port in listOf(0.0, 65536.0, 1.5, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertThrows(Exception::class.java) { LivePairing.endpoint("192.168.1.19", port) }
        }
    }
    @Test fun comparison_is_exactly_48_bits_of_independent_exporter() {
        val bytes = ByteArray(32) { it.toByte() }
        assertEquals("0001-0203-0405", LivePairing.comparison(bytes))
        bytes[0] = 0xff.toByte()
        assertEquals("FF01-0203-0405", LivePairing.comparison(bytes))
        assertThrows(Exception::class.java) { LivePairing.comparison(ByteArray(6)) }
    }
}
