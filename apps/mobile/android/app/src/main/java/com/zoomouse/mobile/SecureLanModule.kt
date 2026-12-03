package com.zoomouse.mobile

import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray

/**
 * Native protocol4 discovery/TLS bridge. Historical openSecureChannel stays denied.
 * IP/port locates a candidate; independent TLS comparison and native Windows
 * approval authenticate the session. Activity visibility gates interactive input;
 * the connected-device foreground service owns background connection lifetime.
 */
class SecureLanModule(context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    companion object {
        const val NAME = "ZoomouseSecureLan"
    }

    private val fence = SecureLanNativeOpenGuard()
    private val live = LiveLanClient(context)
    private val inputPreferences = context.getSharedPreferences("zoomouse-input", android.content.Context.MODE_PRIVATE)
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
    @ReactMethod fun getLiveMouseDirection(promise: Promise) {
        try { promise.resolve(LiveMouseDirection.saved(inputPreferences.getString("mouse-direction",null)).value) }
        catch (_: Exception) { promise.reject("E_INPUT_PREFERENCE", "No se pudo leer la dirección del mouse") }
    }
    @ReactMethod fun setLiveMouseDirection(value: String,promise: Promise) = liveCall(promise) {
        val direction = LiveMouseDirection.parse(value)
        check(inputPreferences.edit().putString("mouse-direction",direction.value).commit()) { "No se pudo guardar la dirección del mouse" }
    }
    @ReactMethod fun connectLive(ip: String, port: Double, promise: Promise) = liveCall(promise) { live.connect(ip, port) }
    @ReactMethod fun setLiveViewport(width: Double, height: Double, zoom: Double, enabled: Boolean, promise: Promise) =
        liveCall(promise) { live.viewport(width, height, zoom, enabled) }
    @ReactMethod fun disconnectLive(promise: Promise) = liveCall(promise) { live.disconnect() }
    @ReactMethod fun forgetLiveHosts(promise: Promise) = liveCall(promise) { live.forgetHosts() }
    @ReactMethod fun confirmLiveComparison(promise:Promise)=liveCall(promise){live.confirmComparison()}
    @ReactMethod fun sendLiveKey(code:String,pressed:Boolean,promise:Promise)=liveCall(promise) {live.key(code,pressed)}
    @ReactMethod fun sendLiveText(text:String,promise:Promise) {
        try { live.text(text) { result -> result.fold({ promise.resolve(null) }, { promise.reject("E_LIVE_TEXT", it.message ?: "No se completó el envío") }) } }
        catch (failure: Exception) { promise.reject("E_LIVE_TEXT", failure.message ?: "No se inició el envío") }
    }
    @ReactMethod fun cancelLiveText(promise:Promise)=liveCall(promise) {live.cancelText()}
    @ReactMethod fun sendLiveHotkey(keys:ReadableArray,promise:Promise)=liveCall(promise) {
        require(keys.size() in 1..5);live.hotkey((0 until keys.size()).map {requireNotNull(keys.getString(it))})
    }
    @ReactMethod fun sendLiveButton(button:String,pressed:Boolean,promise:Promise)=liveCall(promise) {live.button(button,pressed)}
    @ReactMethod fun setLiveFollow(enabled:Boolean,promise:Promise)=liveCall(promise) {live.follow(enabled)}
    @ReactMethod fun panLiveView(dx:Double,dy:Double,promise:Promise)=liveCall(promise) {live.pan(dx,dy)}
    @ReactMethod fun releaseLiveInputs(promise:Promise)=liveCall(promise) {live.releaseInputs()}
    @ReactMethod fun sendLiveInput(kind: String, dx: Double, dy: Double, button: String, promise: Promise) =
        liveCall(promise) { live.input(kind, dx, dy, button) }

    private fun liveCall(promise: Promise, operation: () -> Unit) {
        try { operation(); promise.resolve(null) }
        catch (failure: Exception) { promise.reject("E_LIVE_LAN", failure.message ?: "Error LAN") }
    }
}
