package com.zoomouse.mobile

import java.net.ConnectException
import java.net.SocketTimeoutException

internal enum class LiveStage { TRUST, ROUTE, TCP, TLS, HELLO, BINDING, COMPARISON, APPROVAL, SESSION }

/** A TCP failure must not be presented as a certificate or approval failure. */
internal object LiveFailure {
    fun describe(stage: LiveStage, host: String, port: Int, failure: Exception): String = when (stage) {
        LiveStage.TRUST -> "No se pudo verificar o guardar el vínculo del equipo. ${detail(failure)} Usa Olvidar equipos si necesitas emparejarlo de nuevo."
        LiveStage.ROUTE -> "No hay una ruta Wi-Fi/Ethernet directa hacia $host. Conecta ambos equipos a la misma red local y comprueba la VPN."
        LiveStage.TCP -> when (failure) {
            is SocketTimeoutException -> "Windows no responde en $host:$port. En Windows pulsa Reparar acceso LAN y acepta el aviso del sistema, o ejecuta Habilitar-LAN junto al EXE actual. Actualizar o mover el EXE requiere configurar su permiso. Si continúa, comprueba el aislamiento del router."
            is ConnectException -> "Windows rechazó $host:$port. Comprueba que el servidor esté abierto y que su IP y puerto coincidan."
            else -> "No se pudo abrir la conexión TCP a $host:$port. Comprueba el servidor, su permiso LAN y la red local."
        }
        LiveStage.TLS -> "No se pudo negociar TLS con $host:$port. ${detail(failure)}"
        LiveStage.HELLO -> "TLS se estableció, pero falló el saludo del servidor. ${detail(failure)}"
        LiveStage.BINDING -> "TLS se estableció, pero no se pudo verificar el vínculo del canal. ${detail(failure)}"
        LiveStage.COMPARISON -> "El código de conexión no coincide. Cancela la solicitud en Windows y vuelve a conectar; no la apruebes."
        LiveStage.APPROVAL -> "La solicitud terminó antes de completar la aprobación. Vuelve a conectar, compara el código y confirma en Android y Windows antes de 180 segundos. Si no ves el diálogo, usa Revisar y aprobar en el servidor."
        LiveStage.SESSION -> "La sesión terminó. Comprueba la red y que Windows siga desbloqueado. Vuelve a conectar; un teléfono recordado se verificará automáticamente. ${detail(failure)}"
    }
    private fun detail(failure: Exception): String {
        var cause: Throwable = failure
        repeat(4) { cause = cause.cause?.takeIf { it !== cause } ?: cause }
        val message = cause.message.orEmpty().filterNot { it.isISOControl() }.take(180)
        return "[${cause.javaClass.simpleName}] $message".trim()
    }
}
