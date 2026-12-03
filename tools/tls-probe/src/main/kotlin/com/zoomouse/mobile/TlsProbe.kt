package com.zoomouse.mobile

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.Socket

/** Independent BoringSSL runtime, production Android candidate/TLS code. */
fun main() {
    if (System.getenv("ZOOMOUSE_TEST_MODE")=="text") { textFrames(); return }
    val port = requireNotNull(System.getenv("ZOOMOUSE_TEST_PORT")).toInt()
    if (System.getenv("ZOOMOUSE_TEST_MODE")=="enroll") { enrollment(port); return }
    Socket().use { raw ->
        raw.connect(InetSocketAddress("127.0.0.1", port), 5000)
        val host = System.getenv("ZOOMOUSE_TEST_HOST") ?: "127.0.0.1"
        LiveTls.wrap(raw, host, port, ConscryptTlsBackend).use { tls ->
            tls.startHandshake()
            check(tls.session.protocol == "TLSv1.3")
            val code = LiveTls.comparison(tls, ConscryptTlsBackend)
            val input = DataInputStream(tls.inputStream)
            val output = DataOutputStream(tls.outputStream)
            fun read(): String { val size = input.readUnsignedShort(); check(size in 1..4096); val bytes=ByteArray(size); input.readFully(bytes); return String(bytes,Charsets.UTF_8) }
            val candidate=read(); check(candidate.contains("\"phase\":\"candidate\""))
            val hostId=requireNotNull(Regex("\"hostId\":\"([0-9a-f]{32})\"").find(candidate)).groupValues[1]
            val deviceId="a".repeat(32)
            val token=System.getenv("ZOOMOUSE_TEST_TOKEN")
            val exporter=LiveTls.export(tls,ConscryptTlsBackend,LiveTrustProof.EXPORTER)
            val proof=token?.let { LiveTrustProof.proof(it,"client",hostId,deviceId,exporter) }
            val credential=proof?.let { ",\"proof\":\"$it\"" } ?: ""
            val hello = """{"version":4,"name":"Conscrypt shared-client probe","deviceId":"$deviceId"$credential}""".toByteArray(Charsets.UTF_8)
            output.writeShort(hello.size); output.write(hello); output.flush()
            var reply = read()
            check(reply.contains("\"phase\":\"pending\"")) { reply }
            check(reply.contains("\"code\":\"$code\"")) { "Exporter comparison mismatch" }
            if (token != null) {
                val serverProof=requireNotNull(Regex("\"serverProof\":\"([0-9a-f]{64})\"").find(reply)).groupValues[1]
                check(LiveTrustProof.verify(token,hostId,deviceId,exporter,serverProof))
                reply=read(); check(reply.contains("\"phase\":\"approved\""))
            }
            println("""{"phase":"${field(reply,"phase")}","id":"${field(reply,"id")}","code":"${field(reply,"code")}"}""")
        }
    }
}

private fun textFrames() {
    val writer=System.out.bufferedWriter(Charsets.UTF_8)
    val transfer=LiveTextTransfer("á中🙂\ttexto\n".repeat(10000)) { check(it.isSuccess) }
    var sequence=0
    while(transfer.active()) {
        val chunk=requireNotNull(transfer.next()).replace("\\","\\\\").replace("\"","\\\"").replace("\n","\\n").replace("\t","\\t")
        sequence++
        writer.write("""{"version":4,"sequence":$sequence,"command":{"kind":"text","text":"$chunk"}}""");writer.newLine()
        transfer.acknowledge()
    }
    writer.flush()
}
private fun field(value:String,key:String):String = requireNotNull(Regex("\"$key\":\"([^\"]*)\"").find(value)) {"Missing field $key"}.groupValues[1]
private fun packet(input:DataInputStream):String {
    val size=input.readUnsignedShort();check(size in 1..4096);val bytes=ByteArray(size);input.readFully(bytes);return String(bytes,Charsets.UTF_8)
}
private fun enrollment(port:Int) {
    val device="a".repeat(32);var token:String?=null
    for (round in 0..2) {
        if(round==2)check(readln()=="next")
        Socket().use { raw->
            raw.connect(InetSocketAddress("127.0.0.1",port),5000)
            LiveTls.wrap(raw,"127.0.0.1",port,ConscryptTlsBackend).use {tls->
                tls.startHandshake()
                val input=DataInputStream(tls.inputStream);val output=DataOutputStream(tls.outputStream)
                val candidate=packet(input);check(field(candidate,"phase")=="candidate")
                val host=field(candidate,"hostId");val exporter=LiveTls.export(tls,ConscryptTlsBackend,LiveTrustProof.EXPORTER)
                val credential=token?.let {",\"proof\":\"${LiveTrustProof.proof(it,"client",host,device,exporter)}\""}?:""
                val hello="""{"version":4,"name":"Enrollment probe","deviceId":"$device"$credential}""".toByteArray(Charsets.UTF_8)
                output.writeShort(hello.size);output.write(hello);output.flush()
                if(round==2){
                    var denied=false
                    try {packet(input)}catch(_:java.io.IOException){denied=true}
                    check(denied){"Revoked credential accepted"};println("""{"phase":"revoked"}""");System.out.flush()
                }else{
                    val pending=packet(input);check(field(pending,"phase")=="pending")
                    val code=LiveTls.comparison(tls,ConscryptTlsBackend);check(field(pending,"code")==code)
                    if(round==0){println("""{"phase":"enroll","id":"${field(pending,"id")}","code":"$code"}""");System.out.flush()}
                    else check(LiveTrustProof.verify(requireNotNull(token),host,device,exporter,field(pending,"serverProof")))
                    val approved=packet(input);check(field(approved,"phase")=="approved");check(field(approved,"code")==code)
                    if(round==0)token=field(approved,"rememberToken")
                    else {println("""{"phase":"auto","id":"${field(approved,"id")}"}""");System.out.flush()}
                }
            }
        }
    }
}
