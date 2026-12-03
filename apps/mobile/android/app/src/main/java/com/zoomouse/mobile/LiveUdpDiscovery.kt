package com.zoomouse.mobile

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

/** Broadcast-only fallback. Each reply is a locator, never pairing authority. */
internal class LiveUdpDiscovery(private val context: Context) {
    private val closed = AtomicBoolean(false)
    @Volatile private var socket: DatagramSocket? = null
    private data class Link(val network: Network, val source: Inet4Address, val prefix: Int)

    @Suppress("DEPRECATION")
    private fun link(): Link {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val links = manager.allNetworks.take(64).mapNotNull { network ->
            val caps = manager.getNetworkCapabilities(network) ?: return@mapNotNull null
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI).xor(caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return@mapNotNull null
            val properties = manager.getLinkProperties(network) ?: return@mapNotNull null
            val name = properties.interfaceName ?: return@mapNotNull null
            val iface = NetworkInterface.getByName(name) ?: return@mapNotNull null
            if (!iface.isUp || iface.isVirtual || iface.isLoopback || iface.isPointToPoint || !Regex("(wlan|eth)[0-9]+").matches(name)) return@mapNotNull null
            val address = properties.linkAddresses.filter { it.address is Inet4Address && SecureLanPinnedTlsClient.privateIpv4(it.address.hostAddress ?: "") != null && it.prefixLength in 8..30 }.singleOrNull() ?: return@mapNotNull null
            Link(network, address.address as Inet4Address, address.prefixLength)
        }
        return links.singleOrNull() ?: error("Conecta Android a una única red Wi-Fi o Ethernet privada")
    }
    fun run(found: (String, String, Int) -> Unit, failed: (String) -> Unit) {
        try {
            val link = link()
            val raw = DatagramSocket(null); socket = raw
            if (closed.get()) { raw.close(); return }
            raw.broadcast = true; raw.soTimeout = 300
            link.network.bindSocket(raw); raw.bind(InetSocketAddress(link.source, 0))
            val source = link.source.address.fold(0) { value, byte -> (value shl 8) or (byte.toInt() and 255) }
            val broadcast = source or (-1 shl (32 - link.prefix)).inv()
            val directed = InetAddress.getByAddress(ByteArray(4) { index -> (broadcast ushr (24 - index * 8)).toByte() })
            val nonce = UUID.randomUUID().toString().replace("-", "")
            val request = "ZOOMOUSE_DISCOVER_V3|$nonce".toByteArray(Charsets.US_ASCII)
            val deadline = System.nanoTime() + 8_000_000_000L
            var nextSend = 0L
            var received = 0
            while (!closed.get() && System.nanoTime() < deadline && received < 128) {
                if (System.nanoTime() >= nextSend) {
                    for (destination in listOf(directed, InetAddress.getByAddress(byteArrayOf(-1, -1, -1, -1)))) raw.send(DatagramPacket(request, request.size, destination, 53338))
                    nextSend = System.nanoTime() + 2_500_000_000L
                }
                val packet = DatagramPacket(ByteArray(1024), 1024)
                try { raw.receive(packet) } catch (_: SocketTimeoutException) { continue }
                received += 1
                if (packet.length >= 1024 || packet.address !is Inet4Address || !SecureLanRoutePolicy.sameLink(link.source.address, packet.address.address, link.prefix)) continue
                try {
                    val value = JSONObject(String(packet.data, 0, packet.length, Charsets.UTF_8))
                    val host = value.getString("host"); val port = value.getInt("port")
                    if (value.getInt("version") == 3 && value.getString("nonce") == nonce && host == packet.address.hostAddress && port in 1..65535) found(value.getString("name").take(64).filterNot { it.isISOControl() }, host, port)
                } catch (_: Exception) { /* Ignore unrelated or malformed datagrams. */ }
            }
        } catch (failure: Exception) { if (!closed.get()) failed(failure.message?.take(160) ?: "Error de búsqueda UDP") }
        finally { socket?.close(); socket = null }
    }
    fun close() { closed.set(true); socket?.close() }
}
