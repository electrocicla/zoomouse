package com.zoomouse.mobile
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.*
import org.junit.Test

class LiveTrustTest {
    @Test fun encrypted_store_round_trip_unique_nonce_and_tamper_rejection() {
        val key=SecretKeySpec(ByteArray(32) { it.toByte() },"AES")
        val value="test-only private credential"
        val sealed=LiveTrustSealing.seal(value,key)
        assertEquals(value,LiveTrustSealing.open(sealed,key))
        assertFalse(sealed.contentEquals(LiveTrustSealing.seal(value,key)))
        sealed[sealed.lastIndex]=(sealed.last().toInt() xor 1).toByte()
        assertThrows(Exception::class.java) { LiveTrustSealing.open(sealed,key) }
    }
    @Test fun proof_binds_direction_device_and_fresh_channel() {
        val token="01".repeat(32); val host="02".repeat(16); val device="03".repeat(16); val exporter=ByteArray(32) { 42 }
        val server=LiveTrustProof.proof(token,"server",host,device,exporter)
        assertTrue(LiveTrustProof.verify(token,host,device,exporter,server))
        assertFalse(LiveTrustProof.verify(token,host,device,ByteArray(32) {43},server))
        assertFalse(LiveTrustProof.verify(token,host,"04".repeat(16),exporter,server))
        val client=LiveTrustProof.proof(token,"client",host,device,exporter)
        assertFalse(LiveTrustProof.verify(token,host,device,exporter,client))
    }
}
