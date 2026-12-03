package com.zoomouse.mobile

import java.net.ConnectException
import java.net.SocketTimeoutException

internal enum class LiveStage { ROUTE, TCP, TLS, HELLO, BINDING, COMPARISON, APPROVAL, SESSION }

/** A TCP failure must not be presented as a certificate or approval failure. */
internal object LiveFailure {
    fun describe(stage: LiveStage, host: String, port: Int, failure: Exception): String = when (stage) {
        LiveStage.ROUTE -> "No hay una ruta Wi-Fi/Ethernet directa hacia $host. Conecta ambos equipos a la misma red local y comprueba la VPN."
        LiveStage.TCP -> when (failure) {
            is SocketTimeoutException -> "Windows no responde en $host:$port. Abre el servidor y ejecuta Habilitar-LAN en su carpeta para permitir Zoomouse en el firewall. Comprueba también el aislamiento del router."
            is ConnectException -> "Windows rechazó $host:$port. Comprueba que el servidor esté abierto y que su IP y puerto coincidan."
            else -> "No se pudo abrir la conexión TCP a $host:$port. Comprueba el servidor, su permiso LAN y la red local."
        }
        LiveStage.TLS -> "No se pudo negociar TLS con $host:$port. ${detail(failure)}"
        LiveStage.HELLO -> "TLS se estableció, pero falló el saludo del servidor. ${detail(failure)}"
        LiveStage.BINDING -> "TLS se estableció, pero no se pudo verificar el vínculo del canal. ${detail(failure)}"
        LiveStage.COMPARISON -> "El código de conexión no coincide. Cancela la solicitud en Windows y vuelve a conectar; no la apruebes."
        LiveStage.APPROVAL -> "La solicitud terminó sin aprobación de Windows. Vuelve a conectar, compara el código y pulsa «Aprobar mouse y vista» en la ventana de Windows antes de 60 segundos. Si no la ves, usa «Revisar y aprobar» en la pantalla del servidor."
        LiveStage.SESSION -> "La sesión terminó. Comprueba la red y que Windows siga desbloqueado; vuelve a conectar para solicitar una aprobación nueva."
    }
    private fun detail(failure: Exception): String {
        var cause: Throwable = failure
        repeat(4) { cause = cause.cause?.takeIf { it !== cause } ?: cause }
        val message = cause.message.orEmpty().filterNot { it.isISOControl() }.take(180)
        return "[${cause.javaClass.simpleName}] $message".trim()
    }
}
