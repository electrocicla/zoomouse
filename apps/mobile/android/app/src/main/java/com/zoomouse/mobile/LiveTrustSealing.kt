package com.zoomouse.mobile
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object LiveTrustSealing {
    private val aad = "Zoomouse LAN trust v4".toByteArray(Charsets.UTF_8)
    fun seal(document: String, key: SecretKey): ByteArray {
        require(document.toByteArray(Charsets.UTF_8).size <= 60000)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE,key); cipher.updateAAD(aad)
        check(cipher.iv.size==12)
        return cipher.iv + cipher.doFinal(document.toByteArray(Charsets.UTF_8))
    }
    fun open(bytes: ByteArray, key: SecretKey): String {
        require(bytes.size in 29..65536)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,bytes.copyOfRange(0,12))); cipher.updateAAD(aad)
        return String(cipher.doFinal(bytes.copyOfRange(12,bytes.size)),Charsets.UTF_8)
    }
}
