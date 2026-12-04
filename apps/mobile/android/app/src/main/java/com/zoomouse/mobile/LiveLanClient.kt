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
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLSocket
import org.json.JSONObject

internal class LiveLanClient(private val context: ReactApplicationContext) {
    val discovery = LiveDiscovery(context)
    private val trust = LiveTrustStore(context)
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
        val comparisonConfirmed=AtomicBoolean(false)
        val imageToken = LiveFrames.begin()
        @Volatile var video = false
        @Volatile var frames = 0
        @Volatile var transfer: LiveTextTransfer? = null
        var serviceId = 0L
        val commands = LiveCommands()
        val textPacer = LiveTextPacer()
        val presentation = LivePresentation(commands) { enabled ->
            video = enabled
            if (!enabled) frames = 0
            LiveFrames.enable(imageToken, enabled)
        }
        @Volatile var route: SecureLanBoundNetwork? = null
        @Volatile var tls: SSLSocket? = null
        fun close() {
            closed.set(true)
            transfer?.cancel("La conexión terminó.")
            LiveFrames.end(imageToken)
            try { raw.close() } catch (_: Exception) { }
            route?.close()
            try { tls?.close() } catch (_: Exception) { }
            commands.clear()
        }
    }
    @Synchronized fun resume() {
        if (destroyed) return
        foreground.set(true); discovery.start()
        current?.takeIf { !it.closed.get() }?.let { it.presentation.resume(phase == "approved") }
    }
    @Synchronized fun pause() {
        foreground.set(false); discovery.stop()
        current?.let { session ->
            session.presentation.pause(phase == "approved" && !session.closed.get())
        }
    }
    fun destroy() { destroyed = true; pause(); disconnect(); executor.shutdownNow(); deadlines.shutdownNow() }
    @Synchronized fun disconnect() {
        val old = current; current = null; old?.close()
        if (old != null) LiveConnectionService.stop(context, old.serviceId)
        phase = "idle"; code = ""; error = null
        if (foreground.get() && !destroyed) discovery.start()
    }
    @Synchronized fun startDiscovery() { check(foreground.get()) { "Abre Zoomouse para buscar" }; discovery.start() }
    @Synchronized fun forgetHosts() { disconnect(); trust.clear() }
    @Synchronized fun confirmComparison() {
        val session=current ?: error("No hay solicitud pendiente")
        check(foreground.get() && phase=="pending" && !session.closed.get()) {"No hay solicitud pendiente"}
        session.comparisonConfirmed.set(true)
    }
    @Synchronized fun snapshot(): WritableMap = Arguments.createMap().apply {
        putString("phase", phase); putString("code", code); putString("error", error)
        putString("discoveryPhase", discovery.phase); putString("discoveryError", discovery.error); putInt("streamFrames", current?.frames ?: 0)
        putArray("hosts", discovery.snapshot())
        val transfer = current?.transfer
        putInt("textSent", transfer?.sent ?: 0); putInt("textTotal", transfer?.total ?: 0); putBoolean("textSending", transfer?.active() == true)
    }
    @Synchronized fun connect(ip: String, port: Double) {
        check(foreground.get()) { "La aplicación debe estar abierta" }
        check(!destroyed) { "El transporte está cerrado" }
        check(current == null) { "Desconecta la sesión anterior" }
        check(Build.VERSION.SDK_INT >= 29) { "El control TLS requiere Android 10 o posterior" }
        val pairing = LivePairing.endpoint(ip, port)
        val session = Session(); current = session; phase = "connecting"; error = null; code = ""
        try { session.serviceId = LiveConnectionService.start(context) { synchronized(this) { if (current === session) disconnect() } } }
        catch (failure: Exception) { current = null; session.close(); phase = "error"; throw failure }
        executor.execute { runSession(session, pairing) }
    }
    @Synchronized private fun update(session: Session, next: String, nextCode: String = "", failure: String? = null) {
        if (current === session) { phase = next; code = nextCode; error = failure }
    }
    @Synchronized fun input(kind: String, dx: Double, dy: Double, button: String) {
        val session = current ?: error("No hay conexión")
        check(foreground.get() && phase == "approved" && !session.closed.get()) { "Windows no ha aprobado esta sesión" }
        check(session.transfer?.active() != true) { "Espera o cancela el envío de texto" }
        val command = when (kind) {
            "move" -> { require(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx) <= 8192 && kotlin.math.abs(dy) <= 8192); LiveCommand.Move(dx, dy) }
            "scroll" -> { require(dx.isFinite() && kotlin.math.abs(dx)<=2000 && dy.isFinite() && kotlin.math.abs(dy) <= 2000); LiveCommand.Scroll(dx,dy) }
            "click", "doubleClick" -> { require(button in listOf("left","right","middle")); if (kind=="click") LiveCommand.Click(button) else LiveCommand.DoubleClick(button) }
            else -> error("Entrada no admitida")
        }
        enqueue(session,command)
    }
    private fun enqueue(session:Session,command:LiveCommand) {
        if (!session.commands.offer(command)) {session.close();error("Cola de entradas llena. La sesión se cerró para soltar las teclas.")}
    }
    @Synchronized private fun active():Session {
        val session=current ?: error("No hay conexión")
        check(foreground.get() && phase=="approved" && !session.closed.get()) {"Windows no ha aprobado esta sesión"}
        return session
    }
    private fun writable(): Session {
        val session=active()
        check(session.transfer?.active() != true) { "Espera o cancela el envío de texto" }
        return session
    }
    @Synchronized fun key(code:String,pressed:Boolean) {LiveKeys.requireKey(code);enqueue(writable(),LiveCommand.Key(code,pressed))}
    @Synchronized fun text(text:String, finished: (Result<Unit>) -> Unit) {
        val session = writable()
        session.transfer = LiveTextTransfer(text.replace("\r\n","\n").replace('\r','\n'), finished)
        session.commands.offer(LiveCommand.Ping)
    }
    @Synchronized fun cancelText() { current?.transfer?.cancel("Envío cancelado.") }
    @Synchronized fun hotkey(keys:List<String>) {LiveKeys.requireChord(keys);enqueue(writable(),LiveCommand.Hotkey(keys.toList()))}
    @Synchronized fun button(button:String,pressed:Boolean) {require(button in listOf("left","right","middle"));enqueue(writable(),LiveCommand.Button(button,pressed))}
    @Synchronized fun follow(enabled:Boolean) {enqueue(active(),LiveCommand.Follow(enabled))}
    @Synchronized fun pan(dx:Double,dy:Double) {require(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx)<=2 && kotlin.math.abs(dy)<=2);enqueue(active(),LiveCommand.PanView(dx,dy))}
    @Synchronized fun releaseInputs() {
        val session=current ?: return
        if (foreground.get() && phase=="approved" && !session.closed.get()) { cancelText(); session.commands.releaseAll() }
    }


    @Synchronized fun viewport(width: Double, height: Double, zoom: Double, enabled: Boolean) {
        val session = current ?: return
        if (!enabled) {
            session.video = false; session.frames = 0; LiveFrames.enable(session.imageToken, false)
            if (phase != "approved" || session.closed.get()) return
        }
        // Layout can change while the Activity is hidden. Presentation caches
        // the request and only enables pixels after resume; consent is still required.
        check(phase == "approved" && !session.closed.get()) { "Primero aprueba el teléfono en Windows" }
        require(width.isFinite() && height.isFinite() && width % 2.0 == 0.0 && height % 2.0 == 0.0 && width in 64.0..720.0 && height in 64.0..720.0 && zoom in listOf(1.0, 2.0, 4.0))
        val command = LiveCommand.Viewport(width.toInt(), height.toInt(), zoom.toInt(), enabled)
        session.presentation.configure(command)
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
        var stage = LiveStage.TRUST
        var terminalFailure: String? = null
        var connectionTimeout: ScheduledFuture<*>? = null
        var approvalTimeout: ScheduledFuture<*>? = null
        try {
            val deviceId = trust.deviceId()
            stage = LiveStage.ROUTE
            connectionTimeout = deadlines.schedule({ session.close() }, 30, TimeUnit.SECONDS)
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
            val candidate = readObject(input)
            check(candidate.getString("phase") == "candidate") { "E_LAN_CANDIDATE" }
            val hostId = candidate.getString("hostId"); LiveTrustProof.decode(hostId,16)
            stage = LiveStage.TRUST
            val credential = trust.credential(hostId,pairing.host)
            val exporter = LiveTls.export(tls,backend,LiveTrustProof.EXPORTER)
            val hello = JSONObject().put("version",4).put("name","Android ${Build.MODEL.take(48)}").put("deviceId",deviceId)
            if (credential != null) hello.put("proof",LiveTrustProof.proof(credential.token,"client",hostId,deviceId,exporter))
            stage = LiveStage.HELLO
            write(output, hello.toString())
            val pending = reply(input, "pending")
            connectionTimeout.cancel(false)
            approvalTimeout = deadlines.schedule({ session.close() }, 185, TimeUnit.SECONDS)
            val id = pending.getString("id")
            stage = LiveStage.TRUST
            check(pending.getString("hostId") == hostId && pending.getInt("approvalSeconds") == 180) { "E_LAN_TRUST_REPLY" }
            if (credential != null) {
                check(pending.getBoolean("trusted") && LiveTrustProof.verify(credential.token,hostId,deviceId,exporter,pending.getString("serverProof"))) {
                    "El vínculo guardado no se verificó. Olvida el equipo para volver a emparejarlo."
                }
                session.comparisonConfirmed.set(true)
            } else check(!pending.getBoolean("trusted")) { "E_LAN_UNEXPECTED_TRUST" }
            stage = LiveStage.BINDING
            val comparison = LiveTls.comparison(tls, backend)
            stage = LiveStage.COMPARISON
            check(pending.getString("code") == comparison) { "El código de conexión no coincide. No apruebes esta solicitud." }
            check(pending.getInt("frameLength") == 0) { "Vídeo antes de aprobación" }
            update(session, "pending", comparison)
            stage = LiveStage.APPROVAL
            session.raw.soTimeout = 185000; tls.soTimeout = 185000
            val approved = reply(input, "approved")
            check(approved.getString("id") == id && approved.getString("code") == comparison)
            check(approved.getInt("frameLength") == 0)
            // First pairing also needs the phone user's comparison. A malicious
            // candidate cannot mark itself approved and silently become trusted.
            var sequence = 0L
            while (!session.comparisonConfirmed.get()) {
                route.requireCurrent();check(!session.closed.get())
                sequence += 1
                write(output,JSONObject().put("version",4).put("sequence",sequence).put("command",JSONObject().put("kind","ping")).toString())
                val waiting=reply(input,"approved")
                check(waiting.getString("id")==id && waiting.getString("code")==comparison && waiting.getInt("frameLength")==0) {"Datos antes de confirmar el código"}
                Thread.sleep(250)
            }
            approvalTimeout.cancel(false)
            stage=LiveStage.TRUST
            route.requireCurrent(); check(!session.closed.get())
            synchronized(this) {
                check(current===session && !session.closed.get())
                if (!approved.isNull("rememberToken")) trust.remember(hostId,approved.getString("rememberToken"),pairing.host)
                else if (credential != null) trust.remember(hostId,credential.token,pairing.host)
                check(!session.closed.get())
                session.raw.soTimeout = 60000; tls.soTimeout = 60000; update(session, "approved", comparison)
                if (!foreground.get()) session.presentation.pause(true)
            }
            stage = LiveStage.SESSION
            while (!session.closed.get()) {
                val transfer = session.transfer
                val sendingText = transfer?.active() == true
                val wait = if (sendingText) session.textPacer.delayMillis(System.nanoTime()) else if (foreground.get()) 1000L else 5000L
                val queued = session.commands.poll(if (session.video) minOf(wait,100L) else wait)
                val command = synchronized(this) {
                    if (queued is LiveCommand.Ping && session.textPacer.delayMillis(System.nanoTime()) == 0L) transfer?.next()?.let { session.textPacer.sent(System.nanoTime()); LiveCommand.Text(it) } ?: queued
                    else if (!foreground.get() && queued !is LiveCommand.ReleaseAll && !(queued is LiveCommand.Viewport && !queued.enabled)) LiveCommand.Ping
                    else queued
                }
                check(sequence < Long.MAX_VALUE); sequence += 1
                route.requireCurrent()
                val timeout = deadlines.schedule({ session.close() }, 60, TimeUnit.SECONDS)
                try {
                    write(output, JSONObject().put("version", 4).put("sequence", sequence).put("command", serialize(command)).toString())
                    val ack = reply(input, "approved")
                    check(ack.getString("id") == id && ack.getString("code") == comparison)
                    route.requireCurrent()
                    receiveFrame(input, ack, session)
                    if (command is LiveCommand.Text) transfer?.acknowledge()
                } finally { timeout.cancel(false) }
            }
        } catch (failure: Exception) {
            // Publish retryable state only after disposing the old transport.
            // Otherwise a tap on Connect can race with current still occupied.
            terminalFailure = LiveFailure.describe(stage, pairing.host, pairing.port, failure)
        } finally {
            connectionTimeout?.cancel(false); approvalTimeout?.cancel(false)
            session.close()
            synchronized(this) {
                if (current === session) {
                    current = null
                    LiveConnectionService.stop(context, session.serviceId)
                    phase = if (terminalFailure != null) "error" else "idle"
                    code = ""
                    error = terminalFailure
                    if (foreground.get() && !destroyed) discovery.start()
                }
            }
        }
    }
    private fun serialize(command: LiveCommand): JSONObject = when (command) {
        is LiveCommand.Move -> JSONObject().put("kind", "move").put("dx", command.dx).put("dy", command.dy)
        is LiveCommand.Scroll -> JSONObject().put("kind", "scroll").put("dx",command.dx).put("dy", command.dy)
        is LiveCommand.Click -> JSONObject().put("kind", "click").put("button", command.button)
        is LiveCommand.Viewport -> JSONObject().put("kind", "viewport").put("width", command.width).put("height", command.height).put("zoom", command.zoom).put("enabled", command.enabled)
        LiveCommand.Ping -> JSONObject().put("kind", "ping")
        is LiveCommand.Key -> JSONObject().put("kind","key").put("code",command.code).put("pressed",command.pressed)
        is LiveCommand.Text -> JSONObject().put("kind","text").put("text",command.text)
        is LiveCommand.Hotkey -> JSONObject().put("kind","hotkey").put("keys",org.json.JSONArray(command.keys))
        is LiveCommand.Button -> JSONObject().put("kind","button").put("button",command.button).put("pressed",command.pressed)
        is LiveCommand.DoubleClick -> JSONObject().put("kind","doubleClick").put("button",command.button)
        is LiveCommand.Follow -> JSONObject().put("kind","follow").put("enabled",command.enabled)
        is LiveCommand.PanView -> JSONObject().put("kind","panView").put("dx",command.dx).put("dy",command.dy)
        LiveCommand.ReleaseAll -> JSONObject().put("kind","releaseAll")
    }
    private fun write(output: DataOutputStream, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8); require(bytes.size in 1..4096)
        output.writeShort(bytes.size); output.write(bytes); output.flush()
    }
    private fun reply(input: DataInputStream, expected: String): JSONObject {
        val value = readObject(input)
        check(value.getString("phase") == expected) { "E_LAN_STATE: expected $expected" }
        check(value.getString("id").matches(Regex("[0-9a-f]{32}")) && value.getString("code").matches(Regex("[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}"))) { "E_LAN_REPLY_INVALID" }
        return value
    }
    private fun readObject(input: DataInputStream): JSONObject {
        val size = input.readUnsignedShort(); require(size in 1..4096) { "E_LAN_FRAME_SIZE: $size" }
        val bytes = ByteArray(size); input.readFully(bytes)
        val value = JSONObject(String(bytes, Charsets.UTF_8))
        check(value.getInt("version") == 4) { "E_LAN_PROTOCOL: expected LAN protocol 4, received ${value.getInt("version")}" }
        return value
    }
}
