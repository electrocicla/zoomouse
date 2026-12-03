package com.zoomouse.mobile

import java.net.Socket
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import org.conscrypt.Conscrypt

internal interface LiveTlsBackend {
    fun context(): SSLContext
    fun exporter(socket: SSLSocket, label: String = "EXPORTER-ZOOMOUSE-PAIRING-V3"): ByteArray
}
internal object ConscryptTlsBackend : LiveTlsBackend {
    override fun context(): SSLContext = SSLContext.getInstance("TLSv1.3", Conscrypt.newProvider())
    override fun exporter(socket: SSLSocket, label: String): ByteArray = requireNotNull(Conscrypt.exportKeyingMaterial(socket, label, null, 32))
}

/** Shared by Android and the desktop JVM interoperability probe. */
internal object LiveTls {
    fun wrap(raw: Socket, host: String, port: Int, backend: LiveTlsBackend): SSLSocket {
        val context = try { backend.context() } catch (failure: LinkageError) { throw SSLException("E_TLS_PROVIDER_LOAD", failure) }
        context.apply {
            init(null, arrayOf(LiveCandidateTrust(host)), null)
        }
        return (context.socketFactory.createSocket(raw, host, port, true) as SSLSocket).apply {
            enabledProtocols = arrayOf("TLSv1.3")
            soTimeout = 5000
            sslParameters = sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
        }
    }
    fun comparison(socket: SSLSocket, backend: LiveTlsBackend): String {
        val bytes = export(socket,backend,"EXPORTER-ZOOMOUSE-PAIRING-V3")
        return formatComparison(bytes)
    }
    fun export(socket: SSLSocket, backend: LiveTlsBackend, label: String): ByteArray =
        try { backend.exporter(socket,label) } catch (failure: LinkageError) { throw SSLException("E_TLS_EXPORTER", failure) }
    fun formatComparison(exporter: ByteArray): String {
        require(exporter.size == 32)
        return exporter.take(6).joinToString("") { "%02X".format(it.toInt() and 255) }.chunked(4).joinToString("-")
    }
}
