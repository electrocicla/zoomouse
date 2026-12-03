# Live LAN vertical slice

| Step | Status | Acceptance |
| --- | --- | --- |
| Inspect native cascade and define protocol | Complete | Existing security/session/input components reviewed; source-only entrypoints identified |
| Implement live native host and Android transport | Complete | Physical IPv4; mDNS; TLS1.3 exact certificate pin; native consent; bounded v2 frames; OS-session/release gates |
| Connect both application UIs | Complete | Native Android discovery; pairing URI; comparison code; live touchpad/click/scroll; revoke/disconnect; native-only approval |
| Validate and build deliverables | Complete | EXE/APK0.1.1 built; negative tests/checks; actual Windows UI and independent mDNS resolution; archive/hashes verified |
| Physical Android-to-Windows acceptance | Pending user/device | No ADB device attached; user must update APK and verify discovery, local consent and pointer actions on the actual phone |

First operational protocol is version2, separate from the historical DTLS v1 substrate. The Windows user copies the full pairing URI (IP, port and SHA256 certificate pin) to Android; mDNS is a locator only. Android checks the exact pinned self-signed certificate and IP SAN before sending a hello. A random per-connection comparison code is displayed on both devices; only the native Windows tray callback, correlated to that exact pending ID, grants a 10-minute input lease. No approval IPC exists. Identity is ephemeral: restart requires a fresh pairing link and approval. No persistent credential writer, software key fallback, plaintext input, WAN listener or automatic firewall mutation.

Existing HostSession consent/dispatch/revoke and native control executor are reused. Every event rechecks the OS desktop. Socket loss, timeout, background, lock, lease expiry and emergency stop close/revoke and release held input; release debt blocks a replacement session. Read/write lengths, deadlines, peer subnet, sequences and event rates are bounded. Native IO remains off the UI thread.

Android installation/launch has been confirmed by the user. Physical phone-to-PC acceptance remains distinct from unit/component tests. Windows firewall may require the user's private-network consent; no security prompt will be automated.

## Receipts

- Windows root/frontend: strict workspace typecheck and ESLint passed; final lint has no warnings. JS tests: mobile118 + preflight7, Windows12, protocol35 and preview7 passed. A test originally assumed single-line Rust handler formatting; replaced its whitespace-sensitive regex with an exact parsed command list after rustfmt changed layout. The policy remains status/revoke only, with no approval IPC.
- Rust: control16 tests, host100 tests +1 compile-fail doctest, Windows19 tests passed. New tests cover TLS1.3 socket framing and wrong trust anchor, strict frame rejection, private subnet, native consent correlation/expiry, replay, click down/up dispatch to a spy backend and lock cleanup. Clippy `-D warnings` passed for host/control/Windows. No physical native input injection was performed by the tests.
- Real Windows0.1.1 starts a listener on the physical Ethernet IPv4 `192.168.1.19`. Independent `cargo run --example discover` resolved the actual advertised service, most recently `Zoomouse-3023d305._zoomouse._tcp.local. {192.168.1.19}:52822`. Port/pin change on restart. The final packaged GUI showed native status `Esperando teléfono` and a pairing URI, with no terminal console or IPC permission error.
- Removed `core:default`: it included menu/tray mutation. Renderer built-in plugin permissions are now empty; native status/revoke custom commands remain functional and the consent menu is Rust-owned.
- Android final native build passed in2m36s, including31 JUnit tests and `lintVitalAlpha`. Exact pinned TLS and lifecycle/route ownership are native. Android NSD acquires/releases multicast reception only on older Wi-Fi stacks that require it. TargetSDK36 keeps the existing INTERNET-based local network permission behavior; no unnecessary ACCESS_LOCAL_NETWORK runtime prompt is added.
- APK inspection: package `com.zoomouse.mobile`, versionCode2, versionName0.1.1-alpha; arm64-v8a/x86_64; normal network/Wi-Fi/multicast permissions; no Metro overlay. Signing v2 and16KB APK alignment verification passed. APK SHA256 `785caa906b8b70cd0cd29945b248f55a9e6d8e49f49171e54d209156e081c6dd`.
- Windows final EXE SHA256 `18d94ba1e0fe4f86efbfd5af0af6cac46fe1b51ef6713b39b7e4ae3281595bc4`; ZIP SHA256 `504dc789ba125505e6dc8570ab5f680846dfafbdd62ef7bdfd7d878a78534e81`. The EXE inside the ZIP independently matches the packaged EXE hash. Versioned runtime folder avoids overwriting DLLs loaded by older builds.
- Frozen/offline pnpm install validation passed. Scoped diff whitespace checks passed. Existing dirty/untracked files were preserved; no commit or firewall mutation.
- Final artifacts: `dist/alpha/Zoomouse-client-0.1.1-alpha.apk`, `dist/alpha/windows-0.1.1/Zoomouse-server-0.1.1-alpha.exe`, `dist/Zoomouse-Windows-0.1.1-alpha.zip`. The final server was left open for the user's phone test. Old agent-started UI-only processes were stopped before replacement.
- Pending/unclaimed: physical Android Network/NSD behavior on the user's device, complete phone→native-tray-consent→SendInput acceptance, real click/scroll interaction, Wi-Fi loss/lock hardware tests. No video/keyboard/WAN, persistent enrollment, installer or public release signature.
