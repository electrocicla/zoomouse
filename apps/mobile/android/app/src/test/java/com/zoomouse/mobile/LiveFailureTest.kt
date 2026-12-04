package com.zoomouse.mobile

import java.net.ConnectException
import java.net.SocketTimeoutException
import org.junit.Assert.*
import org.junit.Test

class LiveFailureTest {
    @Test fun tcp_timeout_has_network_remediation_without_claiming_tls_failed() {
        val message = LiveFailure.describe(LiveStage.TCP, "192.168.1.19", 53337, SocketTimeoutException())
        assertTrue(message.contains("192.168.1.19:53337"))
        assertTrue(message.contains("Habilitar-LAN"))
        assertTrue(message.contains("Reparar acceso LAN"))
        assertFalse(message.contains("TLS"))
    }
    @Test fun refusal_route_tls_and_consent_are_distinct() {
        assertTrue(LiveFailure.describe(LiveStage.TCP, "192.168.1.19", 53337, ConnectException()).contains("rechazó"))
        assertTrue(LiveFailure.describe(LiveStage.ROUTE, "192.168.1.19", 53337, Exception()).contains("ruta"))
        assertTrue(LiveFailure.describe(LiveStage.TLS, "192.168.1.19", 53337, Exception()).contains("negociar TLS"))
        assertTrue(LiveFailure.describe(LiveStage.COMPARISON, "192.168.1.19", 53337, Exception()).contains("no la apruebes"))
        assertTrue(LiveFailure.describe(LiveStage.APPROVAL, "192.168.1.19", 53337, Exception()).contains("180 segundos"))
    }
    @Test fun tls_diagnostic_preserves_actual_cause_and_never_invents_clock_or_app_version_advice() {
        val failure = javax.net.ssl.SSLHandshakeException("outer").apply { initCause(java.security.cert.CertificateException("Invalid host IP certificate\n")) }
        val message = LiveFailure.describe(LiveStage.TLS, "192.168.1.19", 53337, failure)
        assertTrue(message.contains("CertificateException")); assertTrue(message.contains("Invalid host IP certificate"))
        assertFalse(message.contains("fecha")); assertFalse(message.contains("versiones")); assertFalse(message.contains("\n"))
        assertTrue(LiveFailure.describe(LiveStage.HELLO, "192.168.1.19", 53337, Exception("protocol3")).contains("TLS se estableció"))
    }
}
