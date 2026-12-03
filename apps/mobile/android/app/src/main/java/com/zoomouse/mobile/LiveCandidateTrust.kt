package com.zoomouse.mobile

import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.interfaces.ECPublicKey
import java.net.Socket
import javax.net.ssl.SSLEngine
import javax.net.ssl.X509ExtendedTrustManager

/** Validates only a candidate. Comparison/native consent authenticate a session. */
internal class LiveCandidateTrust(private val host: String) : X509ExtendedTrustManager() {
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    override fun checkClientTrusted(chain: Array<X509Certificate>?, authType: String?) {
        throw CertificateException("No client certificates")
    }
    override fun checkServerTrusted(chain: Array<X509Certificate>?, authType: String?) {
        val certificate = chain?.singleOrNull() ?: throw CertificateException("Unexpected certificate chain")
        // This is not Web-PKI trust. A fresh certificate only supplies the
        // ephemeral key for SAS/native-consent authentication of this channel.
        // Wall clocks cannot grant/deny that authentication; leases use monotonic
        // time. Still reject malformed validity intervals and all key/IP failures.
        if (certificate.notBefore.after(certificate.notAfter)) throw CertificateException("Invalid certificate interval")
        val key = certificate.publicKey as? ECPublicKey ?: throw CertificateException("EC certificate required")
        if (key.params.curve.field.fieldSize < 256 || certificate.sigAlgOID != "1.2.840.10045.4.3.2") throw CertificateException("Weak certificate")
        val matchesIp = certificate.subjectAlternativeNames?.any { san -> san.size == 2 && san[0] == 7 && san[1] == host } == true
        if (!matchesIp || certificate.basicConstraints >= 0) throw CertificateException("Invalid host IP certificate")
        certificate.verify(certificate.publicKey)
    }
    override fun checkServerTrusted(chain: Array<X509Certificate>?, authType: String?, socket: Socket?) = checkServerTrusted(chain, authType)
    override fun checkServerTrusted(chain: Array<X509Certificate>?, authType: String?, engine: SSLEngine?) = checkServerTrusted(chain, authType)
    override fun checkClientTrusted(chain: Array<X509Certificate>?, authType: String?, socket: Socket?) = checkClientTrusted(chain, authType)
    override fun checkClientTrusted(chain: Array<X509Certificate>?, authType: String?, engine: SSLEngine?) = checkClientTrusted(chain, authType)
}
