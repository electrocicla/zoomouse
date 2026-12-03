# Conscrypt TLS connection repair and release

| Step | Status | Verification |
| --- | --- | --- |
| Inspect TLS, certificate validation, framing and repository state | Complete | Discovery/TCP confirmed; misleading TLS stage also covered hello parsing; no original device exception was available |
| Reproduce with the actual shared Conscrypt client implementation | Complete | Baseline shared client successfully negotiated with Rust; no claim of reproducing the exact device-specific failure. New real tests pass normal/expired/future certificates and reject wrong-IP/CA candidates |
| Fix compatibility and bounded diagnostics | Complete | Android12+ uses public platform TLS/exporter API; Android10/11 keeps tested Conscrypt fallback; extended candidate validation is clock-independent; hello/TLS stages and actual errors are separate; Windows exposes incoming failures |
| Validate and build both versioned packages | Complete | pnpm check; Android37 JUnit tests; host102 tests +doctest; Windows19 tests; Clippy; actual shared Conscrypt and OpenSSL acceptance; signed/aligned APK and packaged EXE verified |
| Commit and push reviewed project changes | Complete | Code commit a3c2e895173d6028c2fab05f18b51d1a7be396b2 pushed normally to origin/main; ls-remote independently matched the published hash; unrelated local edits preserved |

No USB is available per prior user instruction. Build tests must exercise the TLS implementation actually used by Android, not only Node/OpenSSL. A new version number is not itself an authentication rule. Date handling for an ephemeral self-signed LAN candidate must be assessed against its actual comparison/native-consent trust model, not copied from public-Web PKI.

## Validation and delivery

- The old generic message did not expose the original Android exception and combined TLS negotiation with hello parsing. The original exact device failure was **not reproduced**: the shared Conscrypt2.10.0/JVM baseline negotiated successfully against Rust. No claim is made that device clocks or app versions caused that report.
- Android12/API31+ now uses the system TLS provider and public [SSLSockets exporter API](https://developer.android.com/reference/android/net/ssl/SSLSockets). Android10/11 retains Conscrypt. Shared `LiveTls` and `LiveCandidateTrust` are compiled into both Android and the JVM probe. Extended trust-manager overloads handle socket/engine contexts explicitly. No private API reflection or global provider mutation.
- Candidate validation remains exact-IP, non-CA, strong EC and cryptographically self-signed. It checks interval shape but does not use the device wall clock. Fresh TLS-exporter comparison and the exact native tray grant authenticate each session; monotonic leases govern expiry. The historical v1/pinned implementation is unchanged. Real TLS tests pass normal, expired and future candidates; wrong-IP and CA candidates fail before any session slot is created.
- Diagnostics distinguish route, TCP, TLS, hello, exporter binding, comparison, approval and session termination. Real exception class/cause is bounded and sanitized. Version/date advice is no longer invented. Windows exposes handshake/hello failures, busy sessions and attempt limits that previously caused silent socket closure. The application release version is informational; LAN protocol3 framing stays compatible and enforced.
- Final pnpm check passed: strict types/lint, mobile120 +9 preflight/UI, Windows12, protocol35, preview7 and preview build. Native Android37 JUnit tests passed. Host102 tests +1 doctest and Windows19 tests passed. Host/Tauri Clippy with denied warnings passed. Explicit shared Conscrypt acceptance and independent OpenSSL consent/JPEG/zero-delta Win32/replay acceptance passed. The JVM probe does not emulate Android platform networking or its API31 provider, so physical device acceptance remains separate.
- Android0.1.4-alpha (code5) built successfully; signature, ZIP16KB and all24 ELF load-alignment checks passed. Upgrade signing certificate matches0.1.3. Windows0.1.4-alpha built and was launched; native UI showed version0.1.4, Esperando teléfono and192.168.1.19:53337. The old agent-started0.1.2 process was stopped only after checking its exact path and no established TCP session. Final process at verification:36968. UAC configuration succeeded for the new executable and three exact-program LocalSubnet rules were verified active.
- Packager now uses explicit archive entries, hashes setup helpers, and excludes machine-specific permission receipts and unexpected files. The EXE stream inside the ZIP independently matches the packaged executable. Frozen/offline dependency validation and staged whitespace/type/credential/artifact scans passed. Existing unrelated edits remain in the working tree.

## Artifacts

- `dist/alpha/Zoomouse-client-0.1.4-alpha.apk`: `c06dfe14ada233777799a668b29db73f8d45859e0b73357b1250d09c44129b53`.
- `dist/alpha/windows-0.1.4/Zoomouse-server-0.1.4-alpha.exe`: `936a5d9f932810ba1eb17e894b5336bc4e83bf8d26b8dd605efc517270ddc6a7`.
- `dist/Zoomouse-Windows-0.1.4-alpha.zip`: `85d2ae2fd5623325211250134aab4180fa830015fcd3dcdad420add20d0288b3`.

## Publication

Code publication verified: `a3c2e895173d6028c2fab05f18b51d1a7be396b2` (`feat(lan): deliver native control and viewport with robust TLS pairing`), origin/main advanced from ebcfe4f to a3c2e89. This documentation follow-up records that completed push. The inherited root test:run alias, /.not-errors-logs ignore, R6 worker-log edit and unrelated R19B/R13 planning files were intentionally excluded and remain local. Binary packages remain ignored local deliverables; no private keys, build caches or machine permission receipts were committed.
