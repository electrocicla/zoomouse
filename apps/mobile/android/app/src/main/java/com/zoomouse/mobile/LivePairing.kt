package com.zoomouse.mobile

internal data class LivePairing(val host: String, val port: Int) {
    companion object {
        fun endpoint(ip: String, port: Double): LivePairing {
            val host = ip.trim()
            require(SecureLanPinnedTlsClient.privateIpv4(host) != null) { "Introduce una IPv4 privada, por ejemplo 192.168.1.19" }
            require(port.isFinite() && port % 1.0 == 0.0 && port in 1.0..65535.0) { "El puerto debe estar entre 1 y 65535" }
            return LivePairing(host, port.toInt())
        }
        fun comparison(exporter: ByteArray): String {
            return LiveTls.formatComparison(exporter)
        }
    }
}
