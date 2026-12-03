package com.zoomouse.mobile

import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Native v3 discovery/TLS bridge. Historical openSecureChannel stays denied.
 * IP/port locates a candidate; independent TLS comparison, foreground ownership
 * and native Windows approval bind the live input/capture session.
 */
class SecureLanModule(context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    companion object {
        const val NAME = "ZoomouseSecureLan"
    }

    private val fence = SecureLanNativeOpenGuard()
    private val live = LiveLanClient(context)
    // Kotlin-only pairing proof precondition. No JS path can start it without
    // a future audited native encrypted-connection observer.
    private val pairingProof = SecureLanPairingProof()

    init {
        context.addLifecycleEventListener(this)
    }

    override fun getName(): String = NAME

    override fun onHostResume() {
        live.resume()
        fence.onForeground()
    }

    override fun onHostPause() {
        live.pause()
        pairingProof.abortAll()
        fence.onBackground()
    }

    override fun onHostDestroy() {
        live.pause()
        pairingProof.abortAll()
        fence.onDestroyed()
    }

    override fun invalidate() {
        live.destroy()
        pairingProof.abortAll()
        fence.onDestroyed()
        reactApplicationContext.removeLifecycleEventListener(this)
        super.invalidate()
    }

    @ReactMethod
    fun openSecureChannel(
        attemptId: Double,
        ipv4: String,
        port: Double,
        pinnedHostPublicKeyHex: String?,
        promise: Promise,
    ) {
        // QR host/port/pin are untrusted hints. Consume the attempt before
        // native OS-interface preflight; neither a match nor a QR pin grants
        // cryptographic peer identity, a live channel or OS-local consent.
        // This implementation ALWAYS rejects, including after foreground.
        val denial = fence.rejectOpen(attemptId, ipv4, port, pinnedHostPublicKeyHex)
        promise.reject(denial, "No authenticated Android TLS/DTLS peer or Windows consent is installed.")
    }

    @ReactMethod
    fun closeAttempt(attemptId: Double, promise: Promise) {
        val invalid = fence.closeAttempt(attemptId)
        if (invalid != null) {
            promise.reject(invalid, "Invalid native attempt identifier.")
        } else {
            pairingProof.abortAttempt(attemptId.toLong())
            // Safe for repeated close: the deny-only module creates no resources.
            promise.resolve(null)
        }
    }

    @ReactMethod fun startDiscovery(promise: Promise) = liveCall(promise) { live.startDiscovery() }
    @ReactMethod fun liveStatus(promise: Promise) { promise.resolve(live.snapshot()) }
    @ReactMethod fun connectLive(ip: String, port: Double, promise: Promise) = liveCall(promise) { live.connect(ip, port) }
    @ReactMethod fun setLiveViewport(width: Double, height: Double, zoom: Double, enabled: Boolean, promise: Promise) =
        liveCall(promise) { live.viewport(width, height, zoom, enabled) }
    @ReactMethod fun disconnectLive(promise: Promise) = liveCall(promise) { live.disconnect() }
    @ReactMethod fun sendLiveInput(kind: String, dx: Double, dy: Double, button: String, promise: Promise) =
        liveCall(promise) { live.input(kind, dx, dy, button) }

    private fun liveCall(promise: Promise, operation: () -> Unit) {
        try { operation(); promise.resolve(null) }
        catch (failure: Exception) { promise.reject("E_LIVE_LAN", failure.message ?: "Error LAN") }
    }
}
