# First binary delivery

Scope: build and validate Android APK and Windows executable from the existing native applications. These are technical alpha clients; production pairing, input and video are not implemented end to end.

| Step | Status | Validation |
| --- | --- | --- |
| Inspect architecture and build prerequisites | Complete | Reviewed mobile/native bridge, host authority, Tauri shell, prior build receipts and dirty tree |
| Resolve native build prerequisites and packaging | Complete | Official SDK 37.0, BT37, NDK28.2 installed on D; preflight passes; standalone alpha variant and Windows runtime packaging added |
| Validate source and compile both applications | Complete | Root check; Windows 19 Rust tests; host 93+1 tests; Android 29 JUnit tests; both native builds; Windows process/window smoke pass |
| Deliver artifacts and reproducible instructions | Complete | APK signing/alignment/ABI/bundle checks; Windows runtime archive; hashes and instructions delivered |

Cascade: Android Gradle settings, React Native autolinking, SDK preflight, Kotlin bridge, JS bundle and signing all affect APK delivery. Tauri frontend, host dependency graph, native session observation and embedded assets affect Windows delivery. Root validation must include both native application frontends.

No commit, device installation, firewall modification or credential provisioning is part of this delivery.

## Validation receipts

- `pnpm check`: passed after using sequential workspace execution; mobile 116 domain/navigation + 6 preflight tests, Windows 9, protocol 35, preview 7. Initial concurrent attempt failed starting the preview Vitest worker (timeout), with no test assertions executed there; sequential rerun passed.
- Windows: 19 Rust unit tests passed; host: 93 unit tests + 1 compile-fail doctest passed, both locked/offline.
- Tauri real debug/no-bundle build passed. EXE is 192183808 bytes, SHA256 `b60f34584a4fa19c2f6a204fd1a62f2faddb1ed40e3a87ed291cc9afe57fddc8`, unsigned.
- Raw EXE alone exits `C0000135` (missing runtime). Added matching x64 LLVM `libunwind.dll` and native build's `WebView2Loader.dll`; process then remained running with `Responding=True`, nonzero main window handle and title `Zoomouse · Windows Host`. This is process/window smoke only, not visual interaction or physical remote control. Test process stopped after inspection.
- First Android build reached AGP9 evaluation and failed on obsolete `proguard-android.txt`; switched to supported optimize configuration. Native alpha build retried.
- AGP exposes native unit tests on the debug test variant; inspected actual task graph and changed the build to `testDebugUnitTest` plus `assembleAlpha`. Metro now sees the workspace's pnpm module store and uses two workers. Android packaging verifies signing and 16KB-compatible APK alignment before copying output and emitting its SHA256.
- First Kotlin compile succeeded with a deprecated `ReactPackage.createNativeModules` warning. Migrated registration to the installed RN0.88 `BaseReactPackage` API, centralized the module name and retained legacy bridge interoperability without claiming TurboModule codegen. Final build must include this migration.
- Android native JUnit reports: 29 tests, zero failures/errors across six suites (attempt fencing, local interfaces, pairing proof, TLS framing, private trust and phone proof). These tests run on the JVM, not a physical phone.
- Metro generated the JS bundle; Gradle then failed its hoisted `hermes-compiler` lookup under pnpm. Added Node-based resolution through React Native's own dependency so compiler/runtime versions stay matched; no dependency replacement or third-party binary download. Retried with native build outputs cached.
- Windows distributable ZIP: `dist/Zoomouse-Windows-0.1.0-alpha.zip`. Contains EXE, DLLs, license, checksums and instructions. Final SHA256 is alongside the ZIP.
- Inherited changes preserved. A full `git diff --check` reports preexisting trailing whitespace in `workplan/workers/R6-WIN.md:81`; that unrelated file was not edited.

## Final delivery receipts

- Android: `BUILD SUCCESSFUL in 4m 32s`, 98 tasks, including updated native registration, JUnit and `lintVitalAlpha`. AGP/RN legacy DSL deprecation warnings remain upstream.
- APK SHA256: `0a8938876df17bc0c51e2eabb70d603d643e71eba1fcb3f3e58084e7d8c84f49`, about 30.32 MiB. Signature verification passes v2 with Android Debug certificate; `zipalign -c -P 16 4` passes.
- APK inspection: launcher `com.zoomouse.mobile.MainActivity`, min SDK24/target36, exactly arm64-v8a/x86_64, embedded 1028532-byte Hermes bundle with HBC magic, `DEBUG=false`, version `0.1.0-alpha`, cleartext/backup disabled and no Metro overlay permission.
- Packaging initially failed on `Get-FileHash` availability in pnpm-spawned Windows PowerShell after APK copy. Shared .NET SHA256 helper fixes that environment dependency. Both packaging scripts subsequently passed through `pnpm exec powershell`. All emitted hashes independently matched `Get-FileHash`.
- Missing-Hermes preflight regression: final 7 preflight tests pass; installed compiler/toolchain preflight passes. Other JS code is unchanged since the successful root check.
- Final Windows ZIP SHA256: `99a9ffe5c9945abe64a1f3446b4132020870d114dd581598ea1ff5250a36d836`.
- Scoped diff whitespace checks pass. No commit was created.
- No APK installation/launch, physical phone-to-PC acceptance, actual input, production enrollment/listener, video, installer or public release signature is claimed.
