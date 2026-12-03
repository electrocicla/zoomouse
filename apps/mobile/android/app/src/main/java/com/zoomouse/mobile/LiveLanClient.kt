package com.zoomouse.mobile

import android.os.Build
import android.graphics.BitmapFactory
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.common.LifecycleState
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLSocket
import org.json.JSONObject

internal class LiveLanClient(private val context: ReactApplicationContext) {
    val discovery = LiveDiscovery(context)
    private val foreground = AtomicBoolean(context.lifecycleState == LifecycleState.RESUMED)
    private val executor = Executors.newSingleThreadExecutor()
    private val deadlines = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    @Volatile private var current: Session? = null
    @Volatile private var destroyed = false
    private var phase = "idle"
    private var code = ""
    private var error: String? = null

    private class Session {
        val raw = Socket(Proxy.NO_PROXY)
        val closed = AtomicBoolean(false)
        val imageToken = LiveFrames.begin()
        @Volatile var video = false
        @Volatile var frames = 0
        val commands = LiveCommands()
        @Volatile var route: SecureLanBoundNetwork? = null
        @Volatile var tls: SSLSocket? = null
        fun close() {
            closed.set(true)
            LiveFrames.end(imageToken)
            try { raw.close() } catch (_: Exception) { }
            route?.close()
            try { tls?.close() } catch (_: Exception) { }
            commands.clear()
        }
    }
    fun resume() { if (!destroyed) { foreground.set(true); discovery.start() } }
    fun pause() { foreground.set(false); disconnect(); discovery.stop() }
    fun destroy() { destroyed = true; pause(); executor.shutdownNow(); deadlines.shutdownNow() }
    @Synchronized fun disconnect() { val old = current; current = null; old?.close(); phase = "idle"; code = ""; error = null }
    @Synchronized fun startDiscovery() { check(foreground.get()) { "Abre Zoomouse para buscar" }; discovery.start() }
    @Synchronized fun snapshot(): WritableMap = Arguments.createMap().apply {
        putString("phase", phase); putString("code", code); putString("error", error)
        putString("discoveryPhase", discovery.phase); putString("discoveryError", discovery.error); putInt("streamFrames", current?.frames ?: 0)
        putArray("hosts", discovery.snapshot())
    }
    @Synchronized fun connect(ip: String, port: Double) {
        check(foreground.get()) { "La aplicación debe estar abierta" }
        check(!destroyed) { "El transporte está cerrado" }
        check(current == null) { "Desconecta la sesión anterior" }
        check(Build.VERSION.SDK_INT >= 29) { "El control TLS requiere Android 10 o posterior" }
        val pairing = LivePairing.endpoint(ip, port)
        val session = Session(); current = session; phase = "connecting"; error = null; code = ""
        executor.execute { runSession(session, pairing) }
    }
    @Synchronized private fun update(session: Session, next: String, nextCode: String = "", failure: String? = null) {
        if (current === session && foreground.get()) { phase = next; code = nextCode; error = failure }
    }
    @Synchronized fun input(kind: String, dx: Double, dy: Double, button: String) {
        val session = current ?: error("No hay conexión")
        check(foreground.get() && phase == "approved" && !session.closed.get()) { "Windows no ha aprobado esta sesión" }
        val command = when (kind) {
            "move" -> { require(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx) <= 8192 && kotlin.math.abs(dy) <= 8192); LiveCommand.Move(dx, dy) }
            "scroll" -> { require(dy.isFinite() && kotlin.math.abs(dy) <= 2000); LiveCommand.Scroll(dy) }
            "click" -> { require(button == "left" || button == "right"); LiveCommand.Click(button) }
            else -> error("Entrada no admitida")
        }
        check(session.commands.offer(command)) { "Demasiadas entradas pendientes" }
    }

    @Synchronized fun viewport(width: Double, height: Double, zoom: Double, enabled: Boolean) {
        val session = current ?: return
        if (!enabled) {
            session.video = false; session.frames = 0; LiveFrames.enable(session.imageToken, false)
            if (phase != "approved" || session.closed.get() || !foreground.get()) return
        }
        check(foreground.get() && phase == "approved" && !session.closed.get()) { "Primero aprueba el teléfono en Windows" }
        require(width.isFinite() && height.isFinite() && width % 2.0 == 0.0 && height % 2.0 == 0.0 && width in 64.0..720.0 && height in 64.0..720.0 && zoom in listOf(1.0, 2.0, 4.0))
        val command = LiveCommand.Viewport(width.toInt(), height.toInt(), zoom.toInt(), enabled)
        check(session.commands.offer(command)) { "Demasiadas entradas pendientes" }
        session.video = enabled; LiveFrames.enable(session.imageToken, enabled)
    }
    private fun receiveFrame(input: DataInputStream, value: JSONObject, session: Session) {
        val length = value.getInt("frameLength")
        require(length in 0..524288) { "Longitud de vídeo inválida" }
        if (length == 0) return
        val width = value.getInt("width"); val height = value.getInt("height")
        require(width in 64..720 && height in 64..720 && width % 2 == 0 && height % 2 == 0)
        val bytes = ByteArray(length); input.readFully(bytes)
        if (!session.video || session.closed.get() || !foreground.get()) return
        require(bytes.size >= 4 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte()) { "Vídeo no JPEG" }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        require(bounds.outWidth == width && bounds.outHeight == height && bounds.outMimeType == "image/jpeg") { "Dimensiones JPEG inválidas" }
        val bitmap = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
        require(bitmap.width == width && bitmap.height == height)
        fun coordinate(key: String, limit: Int): Float? {
            if (value.isNull(key)) return null
            val number = value.getDouble(key)
            require(number.isFinite() && number >= 0 && number < limit)
            return number.toFloat()
        }
        session.route?.requireCurrent()
        if (!session.closed.get() && foreground.get()) {
            LiveFrames.publish(session.imageToken, LiveImage(bitmap, coordinate("cursorX", width), coordinate("cursorY", height)))
            session.frames += 1
        }
    }

    private fun runSession(session: Session, pairing: LivePairing) {
        var stage = LiveStage.ROUTE
        try {
            val connectionTimeout = deadlines.schedule({ session.close() }, 10, TimeUnit.SECONDS)
            val destination = InetAddress.getByAddress(requireNotNull(SecureLanPinnedTlsClient.privateIpv4(pairing.host))) as Inet4Address
            val route = SecureLanBoundNetwork.open(context, destination, session.raw); session.route = route
            check(!session.closed.get())
            stage = LiveStage.TCP
            session.raw.connect(InetSocketAddress(destination, pairing.port), 5000)
            session.raw.soTimeout = 5000; session.raw.tcpNoDelay = true
            stage = LiveStage.TLS
            val backend = AndroidTlsBackend.select()
            val tls = LiveTls.wrap(session.raw, pairing.host, pairing.port, backend)
            session.tls = tls
            tls.startHandshake(); route.requireCurrent(); check(!session.closed.get())
            stage = LiveStage.HELLO
            val input = DataInputStream(tls.inputStream); val output = DataOutputStream(tls.outputStream)
            write(output, JSONObject().put("version", 3).put("name", "Android ${Build.MODEL.take(48)}").toString())
            val pending = reply(input, "pending")
            val id = pending.getString("id")
            stage = LiveStage.BINDING
            val comparison = LiveTls.comparison(tls, backend)
            stage = LiveStage.COMPARISON
            check(pending.getString("code") == comparison) { "El código de conexión no coincide. No apruebes esta solicitud." }
            check(pending.getInt("frameLength") == 0) { "Vídeo antes de aprobación" }
            connectionTimeout.cancel(false)
            update(session, "pending", comparison)
            stage = LiveStage.APPROVAL
            tls.soTimeout = 65000
            val approved = reply(input, "approved")
            check(approved.getString("id") == id && approved.getString("code") == comparison)
            check(approved.getInt("frameLength") == 0)
            route.requireCurrent(); check(foreground.get() && !session.closed.get())
            tls.soTimeout = 5000; update(session, "approved", comparison)
            stage = LiveStage.SESSION
            var sequence = 0L
            while (foreground.get() && !session.closed.get()) {
                val command = session.commands.poll(if (session.video) 100 else 1000)
                check(sequence < Long.MAX_VALUE); sequence += 1
                route.requireCurrent()
                val timeout = deadlines.schedule({ session.close() }, 5, TimeUnit.SECONDS)
                try {
                    write(output, JSONObject().put("version", 3).put("sequence", sequence).put("command", serialize(command)).toString())
                    val ack = reply(input, "approved")
                    check(ack.getString("id") == id && ack.getString("code") == comparison)
                    route.requireCurrent()
                    receiveFrame(input, ack, session)
                } finally { timeout.cancel(false) }
            }
        } catch (failure: Exception) {
            update(session, "error", failure = LiveFailure.describe(stage, pairing.host, pairing.port, failure))
        } finally {
            session.close()
            synchronized(this) { if (current === session) { current = null; if (phase != "error") phase = "idle" } }
        }
    }
    private fun serialize(command: LiveCommand): JSONObject = when (command) {
        is LiveCommand.Move -> JSONObject().put("kind", "move").put("dx", command.dx).put("dy", command.dy)
        is LiveCommand.Scroll -> JSONObject().put("kind", "scroll").put("dy", command.dy)
        is LiveCommand.Click -> JSONObject().put("kind", "click").put("button", command.button)
        is LiveCommand.Viewport -> JSONObject().put("kind", "viewport").put("width", command.width).put("height", command.height).put("zoom", command.zoom).put("enabled", command.enabled)
        LiveCommand.Ping -> JSONObject().put("kind", "ping")
    }
    private fun write(output: DataOutputStream, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8); require(bytes.size in 1..1024)
        output.writeShort(bytes.size); output.write(bytes); output.flush()
    }
    private fun reply(input: DataInputStream, expected: String): JSONObject {
        val size = input.readUnsignedShort(); require(size in 1..1024) { "E_LAN_FRAME_SIZE: $size" }
        val bytes = ByteArray(size); input.readFully(bytes)
        val value = JSONObject(String(bytes, Charsets.UTF_8))
        check(value.getInt("version") == 3) { "E_LAN_PROTOCOL: expected LAN protocol 3, received ${value.getInt("version")}" }
        check(value.getString("phase") == expected) { "E_LAN_STATE: expected $expected" }
        check(value.getString("id").matches(Regex("[0-9a-f]{32}")) && value.getString("code").matches(Regex("[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}"))) { "E_LAN_REPLY_INVALID" }
        return value
    }
}
