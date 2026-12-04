package com.zoomouse.mobile

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ext.SdkExtensions
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableArray
import java.net.Inet4Address

/** Restartable, time-bounded mDNS + UDP discovery. Locators confer no authority. */
@Suppress("DEPRECATION")
internal class LiveDiscovery(private val context: Context) {
    private val manager = context.getSystemService(NsdManager::class.java)
    private val wifi = context.applicationContext.getSystemService(WifiManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private var multicast: WifiManager.MulticastLock? = null
    private data class Host(val name: String, val ip: String, val port: Int)
    private val hosts = mutableMapOf<String, Host>()
    private val pending = ArrayDeque<NsdServiceInfo>()
    private var resolving = false
    private var generation = 0L
    private var listener: NsdManager.DiscoveryListener? = null
    private var udp: LiveUdpDiscovery? = null
    @Volatile var phase = "idle"
        private set
    @Volatile var error: String? = null
        private set

    @Synchronized fun start() {
        stop()
        phase = "scanning"; error = null
        val scan = generation
        try {
            val needsLock = Build.VERSION.SDK_INT < 33 || SdkExtensions.getExtensionVersion(Build.VERSION_CODES.TIRAMISU) < 7
            if (needsLock && wifi?.isWifiEnabled == true) multicast = wifi.createMulticastLock("Zoomouse discovery").apply { setReferenceCounted(false); acquire() }
        } catch (_: Exception) { error = "No se pudo habilitar multicast; se intentará UDP e IP manual" }
        val callback = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) = Unit
            override fun onDiscoveryStopped(type: String) = Unit
            override fun onStartDiscoveryFailed(type: String, code: Int) { failure(scan, "mDNS no disponible ($code); intentando UDP") }
            override fun onStopDiscoveryFailed(type: String, code: Int) = Unit
            override fun onServiceLost(info: NsdServiceInfo) = Unit
            override fun onServiceFound(info: NsdServiceInfo) { enqueue(info, scan) }
        }
        listener = callback
        try { manager.discoverServices("_zoomouse._tcp.", NsdManager.PROTOCOL_DNS_SD, callback) }
        catch (_: Exception) { failure(scan, "No se pudo iniciar mDNS; intentando UDP") }
        val worker = LiveUdpDiscovery(context); udp = worker
        Thread({ worker.run({ name, ip, port -> found(scan, name, ip, port) }, { failure(scan, it) }) }, "zoomouse-discovery").start()
        handler.postDelayed({ finish(scan) }, 10000)
    }
    @Synchronized private fun failure(scan: Long, message: String) { if (scan == generation && phase == "scanning") error = message }
    @Synchronized private fun found(scan: Long, name: String, ip: String, port: Int) {
        if (scan != generation || phase != "scanning" || hosts.size >= 32 || SecureLanPinnedTlsClient.privateIpv4(ip) == null || port !in 1..65535) return
        hosts["$ip:$port"] = Host(name.take(64).filterNot { it.isISOControl() }, ip, port)
    }
    @Synchronized private fun enqueue(info: NsdServiceInfo, scan: Long) {
        if (scan != generation || phase != "scanning" || pending.size >= 16 || hosts.size >= 32) return
        if (info.serviceType != "_zoomouse._tcp." && info.serviceType != "_zoomouse._tcp") return
        pending.addLast(info); resolveNext(scan)
    }
    @Synchronized private fun resolveNext(scan: Long) {
        if (scan != generation || resolving || pending.isEmpty() || phase != "scanning") return
        resolving = true
        val info = pending.removeFirst()
        try {
            manager.resolveService(info, object : NsdManager.ResolveListener {
                override fun onResolveFailed(service: NsdServiceInfo, code: Int) { resolved(null, scan) }
                override fun onServiceResolved(service: NsdServiceInfo) { resolved(service, scan) }
            })
        } catch (_: Exception) { resolved(null, scan) }
    }
    @Synchronized private fun resolved(info: NsdServiceInfo?, scan: Long) {
        if (scan != generation || phase != "scanning") return
        resolving = false
        if (info != null && info.attributes["version"]?.toString(Charsets.UTF_8) == "4") {
            val ip = (info.host as? Inet4Address)?.hostAddress
            if (ip != null) found(scan, info.attributes["name"]?.toString(Charsets.UTF_8) ?: info.serviceName, ip, info.port)
        }
        resolveNext(scan)
    }
    @Synchronized private fun finish(scan: Long) {
        if (scan != generation || phase != "scanning") return
        release()
        phase = "complete"
        if (hosts.isNotEmpty()) error = null
        else if (error == null) error = "No se encontraron equipos en 10 s. En Windows comprueba Acceso desde Android y pulsa Reparar acceso LAN si falta el permiso del EXE actual. También puedes usar su IP y puerto."
    }
    @Synchronized fun snapshot(): WritableArray = Arguments.createArray().apply {
        hosts.values.forEach { host -> pushMap(Arguments.createMap().apply {
            putString("name", host.name); putString("ip", host.ip); putInt("port", host.port)
        }) }
    }
    private fun release() {
        val old = listener; listener = null; resolving = false; pending.clear()
        if (old != null) try { manager.stopServiceDiscovery(old) } catch (_: Exception) { }
        udp?.close(); udp = null
        multicast?.let { try { if (it.isHeld) it.release() } catch (_: Exception) { } }; multicast = null
        handler.removeCallbacksAndMessages(null)
    }
    @Synchronized fun stop() { generation += 1; release(); hosts.clear(); phase = "idle"; error = null }
}
