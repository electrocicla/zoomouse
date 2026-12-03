# Shared TLS interoperability probe

This JVM application compiles the actual Android `LiveTls.kt` and `LiveCandidateTrust.kt` source files. Conscrypt2.10.0 supplies the desktop BoringSSL runtime. It neither emulates Android nor tests its route APIs; Android12+ uses the public platform adapter instead of the bundled provider. No mock trust manager is substituted.

From the repository root (JDK21 in JAVA_HOME):

```powershell
./apps/mobile/android/gradlew.bat -p tools/tls-probe --no-daemon installDist
cargo test --manifest-path crates/host/Cargo.toml shared_conscrypt_client_negotiates_tls_and_comparison -- --ignored --nocapture
```

The explicitly enabled Windows test runs real loopback TLS sessions against the Rust server: normal, expired and future self-signed candidates must negotiate and independently match the exporter code; wrong-IP and CA candidates must fail before a slot exists. Closing the probe revokes the pending session. Existing Node/OpenSSL acceptance covers local approval, real JPEG streaming, a zero-delta Win32 input event and replay rejection. Probe binaries, JNI libraries, Gradle caches and certificates are not committed.
