package com.zoomouse.mobile

import android.annotation.TargetApi
import android.net.ssl.SSLSockets
import android.os.Build
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket

internal object AndroidTlsBackend {
    fun select(): LiveTlsBackend = if (Build.VERSION.SDK_INT >= 31) PlatformTls else ConscryptTlsBackend

    @TargetApi(31)
    private object PlatformTls : LiveTlsBackend {
        override fun context(): SSLContext = SSLContext.getInstance("TLSv1.3")
        override fun exporter(socket: SSLSocket): ByteArray {
            check(SSLSockets.isSupportedSocket(socket)) { "E_TLS_PROVIDER: unsupported platform TLS socket" }
            return requireNotNull(SSLSockets.exportKeyingMaterial(socket, "EXPORTER-ZOOMOUSE-PAIRING-V3", null, 32))
        }
    }
}
