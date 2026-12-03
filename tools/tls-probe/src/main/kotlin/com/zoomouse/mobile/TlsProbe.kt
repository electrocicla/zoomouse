package com.zoomouse.mobile

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.Socket

/** Independent BoringSSL runtime, production Android candidate/TLS code. */
fun main() {
    val port = requireNotNull(System.getenv("ZOOMOUSE_TEST_PORT")).toInt()
    Socket().use { raw ->
        raw.connect(InetSocketAddress("127.0.0.1", port), 5000)
        val host = System.getenv("ZOOMOUSE_TEST_HOST") ?: "127.0.0.1"
        LiveTls.wrap(raw, host, port, ConscryptTlsBackend).use { tls ->
            tls.startHandshake()
            check(tls.session.protocol == "TLSv1.3")
            val code = LiveTls.comparison(tls, ConscryptTlsBackend)
            val input = DataInputStream(tls.inputStream)
            val output = DataOutputStream(tls.outputStream)
            val hello = """{"version":3,"name":"Conscrypt shared-client probe"}""".toByteArray(Charsets.UTF_8)
            output.writeShort(hello.size); output.write(hello); output.flush()
            val size = input.readUnsignedShort(); check(size in 1..1024)
            val body = ByteArray(size); input.readFully(body)
            val reply = String(body, Charsets.UTF_8)
            check(reply.contains("\"phase\":\"pending\"")) { reply }
            check(reply.contains("\"code\":\"$code\"")) { "Exporter comparison mismatch" }
            println(reply)
        }
    }
}
