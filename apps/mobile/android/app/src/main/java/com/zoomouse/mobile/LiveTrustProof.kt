package com.zoomouse.mobile

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Shared with the real JVM probe. Credentials are never sent on reconnect. */
internal object LiveTrustProof {
    const val EXPORTER = "EXPORTER-ZOOMOUSE-TRUST-V4"
    fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }
    fun decode(value: String, size: Int): ByteArray {
        require(value.length == size * 2 && value.all { it in '0'..'9' || it in 'a'..'f' }) { "Credencial LAN inválida" }
        return ByteArray(size) { value.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }
    fun proof(token: String, side: String, host: String, device: String, exporter: ByteArray): String {
        require(side == "client" || side == "server"); decode(host, 16); decode(device, 16); require(exporter.size == 32)
        val mac = Mac.getInstance("HmacSHA256"); mac.init(SecretKeySpec(decode(token, 32), "HmacSHA256"))
        mac.update("ZOOMOUSE-TRUST-V4|$side|$host|$device|".toByteArray(Charsets.UTF_8))
        return hex(mac.doFinal(exporter))
    }
    fun verify(token: String, host: String, device: String, exporter: ByteArray, received: String): Boolean =
        MessageDigest.isEqual(decode(proof(token, "server", host, device, exporter), 32), decode(received, 32))
}
