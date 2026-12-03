package com.zoomouse.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.json.JSONObject

/** One app-private AES-GCM sealed document; its AES key never leaves Android Keystore. */
internal class LiveTrustStore(context: Context) {
    data class Credential(val hostId: String, val token: String, val ip: String)
    private val preferences = context.getSharedPreferences("zoomouse-lan-trust-v4", Context.MODE_PRIVATE)
    private val alias = "zoomouse.lan.trust.v4"
    private var loaded: JSONObject? = null
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(alias, null)
        if (existing is SecretKey) return existing
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        }.generateKey()
    }
    private fun document(): JSONObject {
        loaded?.let { return it }
        val encoded = preferences.getString("sealed", null)
        val document = if (encoded == null) {
            val id = ByteArray(16).also { SecureRandom().nextBytes(it) }
            JSONObject().put("version", 4).put("deviceId", LiveTrustProof.hex(id)).put("hosts", JSONObject())
        } else {
            require(encoded.length <= 90000) { "Vínculos demasiado grandes" }
            val bytes = Base64.decode(encoded, Base64.NO_WRAP); require(bytes.size in 29..65536)
            JSONObject(LiveTrustSealing.open(bytes,key()))
        }
        check(document.getInt("version") == 4); LiveTrustProof.decode(document.getString("deviceId"), 16)
        val hosts = document.getJSONObject("hosts"); require(hosts.length() <= 16)
        for (id in hosts.keys()) { LiveTrustProof.decode(id, 16); LiveTrustProof.decode(hosts.getJSONObject(id).getString("token"), 32) }
        loaded = document
        if (encoded == null) save(document)
        return document
    }
    private fun save(document: JSONObject) {
        val bytes = LiveTrustSealing.seal(document.toString(),key())
        check(preferences.edit().putString("sealed", Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()) { "No se pudo guardar el vínculo" }
        loaded = document
    }
    @Synchronized fun deviceId(): String = document().getString("deviceId")
    @Synchronized fun credential(hostId: String, ip: String): Credential? {
        LiveTrustProof.decode(hostId, 16)
        val hosts = document().getJSONObject("hosts")
        for (id in hosts.keys()) {
            if (hosts.getJSONObject(id).optString("ip") == ip && id != hostId) error("La identidad del equipo cambió. Usa Olvidar equipos para volver a emparejarlo.")
        }
        if (!hosts.has(hostId)) return null
        return Credential(hostId, hosts.getJSONObject(hostId).getString("token"), ip)
    }
    @Synchronized fun remember(hostId: String, token: String, ip: String) {
        LiveTrustProof.decode(hostId, 16); LiveTrustProof.decode(token, 32)
        val next = JSONObject(document().toString()); val hosts = next.getJSONObject("hosts")
        check(hosts.has(hostId) || hosts.length() < 16) { "Olvida equipos antes de guardar otro" }
        hosts.put(hostId, JSONObject().put("token", token).put("ip", ip)); save(next)
    }
    @Synchronized fun clear() { check(preferences.edit().clear().commit()); loaded = null }
}
