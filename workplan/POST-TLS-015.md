# 0.1.5 post-TLS connection repair

Baseline f737eb80bd4d, main 0/0. Owner reports Android TLS established, hello Broken pipe; no physical phone access. Single worker, no competing claims. Preserve six inherited paths (.gitignore, root package.json, R6-WIN, R19B plan, R13-ANDROID, R19B-HOST).

## Plan and acceptance
- [x] Trace v3 framing, TLS, route, consent, previous release and packaging.
- [x] Reproduce connection abort on nonblocking accepted socket, normalize mode before TLS; maintain deadlines, native approval and exporter comparison.
- [x] Pass focused RED/GREEN, host and Tauri tests, host Clippy, Windows renderer test/build, Android native tests and standalone alpha packaging.
- [x] Verify both artifacts, signing compatibility and shared Conscrypt interoperability.
- [ ] Publish exact owned files (commit/push receipt recorded in Agents Global).
- [ ] Physical Android-to-Windows pairing, approval and control acceptance by owner.

## Root cause and scope
The production listener is nonblocking, but serve() previously relied on blocking framed TLS I/O without normalizing the accepted socket. Winsock accept inherits listener properties (https://learn.microsoft.com/en-us/windows/win32/api/winsock2/nf-winsock2-accept). A delayed native TCP/TLS client on an explicitly nonblocking accepted socket failed before application validation. Explicit set_nonblocking(false) at entry corrected it; the same test now reaches the expected invalid-hello rejection. Exact physical device error not reproduced. Other inspected concerns (shared handshake/hello deadline, raw pending peek, TLS tickets, Android framing) were deliberately not changed in this narrowly validated hotfix. No protocol, provider, trust, local consent, permission or firewall changes. Version bump only on Android. Windows listener remains nonblocking; accepted stream retains bounded timeouts.

## Worklog and evidence
- RED termrun_2c20dd7c356f4ee5bd709063071de374 exit101: native TCP connection aborted.
- GREEN termrun_85971c8f7c3d481f90ca048f689b8050 exit0: exact regression passed.
- Combined termrun_99503e0945084572b693546676b7be5a exit0: host103 unit tests +1 doctest (3 ignored); Clippy all targets denied warnings; Windows Node suite, 19 Tauri tests, typecheck/Vite build, locked Windows native build and ZIP; Android SDK preflight and Gradle :app:testDebugUnitTest :app:assembleAlpha; verified APK v2 signature, ZIP alignment and all24 ELF load alignments.
- Independent termrun_244933bdd9d3415da183bcdf0011e8ee exit0: 37 Android JUnit tests (0 failures/errors/skips), shared Conscrypt probe (normal/expired/future accepted; wrong IP/CA denied), artifact sizes/hash, matching signing certificate with0.1.4. Windows EXE file version0.1.5. Shared desktop JVM probe is not the physical Android platform provider.
- Build commands: pnpm build:windows; set process ANDROID_HOME=D:/Zoomouse-toolchain/android-sdk, ANDROID_SDK_ROOT equal and JDK21; pnpm build:android. Android0.1.5-alpha code6, debug signing, embedded JS, unchanged native trust policy. Windows portable unsigned debug EXE, retain DLLs.
- No installation, process replacement, firewall mutation, real mouse input, production approval or physical screen capture performed by this worker. Existing0.1.4 process may still be running; owner must exit it and run0.1.5 from extracted ZIP with exact-program LAN permission.

## Artifacts (local, ignored by Git)
- dist/alpha/Zoomouse-client-0.1.5-alpha.apk — 38474808 bytes — b0b0152b0b951ddc2212b80c8e6d92201672d2cbad494054d7ae8894ef791832
- dist/alpha/windows-0.1.5/Zoomouse-server-0.1.5-alpha.exe — 219720192 bytes — 53449d69bc70c14aa3605c5ee1e501a723633bf29df0dda14e0c3351a256fcd7
- dist/Zoomouse-Windows-0.1.5-alpha.zip — 50783515 bytes — 0ec96223c1fb90382781ebaa358c1cd62ce32557eb567a1f084df74cae97a2e9
