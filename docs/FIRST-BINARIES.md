# Native technical alpha 0.1.0

Historical delivery. The operational `0.1.1` update is documented in [LIVE-LAN.md](LIVE-LAN.md); its artifact locations and functionality supersede this UI-only build.

Windows startup correction: React and ReactDOM now use the same pinned version, fixing the blank window. The EXE uses the Windows GUI subsystem so it no longer opens a companion console. The corrected packaged application has been visually verified; see `workplan/WINDOWS-STARTUP-FIX.md`.

These applications exercise the native UI and security foundations. They do not yet provide working phone-to-PC remote control, discovery, pairing enrollment or video. Native authorization remains denied until the transport, trusted enrollment and local consent flow are integrated.

## Prerequisites

- Node >=22.13, pnpm 10.33.0; install with `pnpm install --frozen-lockfile`.
- Android: JDK 21, SDK Platform 37.0, Build Tools 37.0.0, NDK 28.2.13676358 and CMake 3.22.1. Use the official Android SDK manager. Set `JAVA_HOME` and `ANDROID_HOME` for the build process; if set, `ANDROID_SDK_ROOT` must agree.
- Windows: Rust and its matching Windows C++ linker/toolchain, Tauri 2 prerequisites and WebView2 on the destination machine.

On the current build machine the additional Android SDK is isolated at `D:/Zoomouse-toolchain/android-sdk`; the existing SDK is preserved. No global environment setting is required.

## Validate and build (PowerShell, repository root)

```powershell
pnpm check
pnpm --filter @zoomouse/mobile android:preflight
pnpm build:android
cargo test --manifest-path apps/windows/src-tauri/Cargo.toml --locked
cargo test --manifest-path crates/host/Cargo.toml --locked
pnpm build:windows
```

`pnpm build:android` runs native debug unit tests, assembles `apps/mobile/android/app/build/outputs/apk/alpha/app-alpha.apk`, verifies its signing/alignment and copies it to `dist/alpha/Zoomouse-client-0.1.0-alpha.apk`. The alpha variant bundles JavaScript/Hermes so Metro is unnecessary. It uses the Android SDK development signing certificate and the main manifest's cleartext prohibition. It is for local testing; a stable private release signing key is required before public distribution. The configured ABIs are arm64-v8a and x86_64; minimum Android API is 24, target API is 36.

`pnpm build:windows` embeds the Vite frontend, builds the unsigned debug executable and packages it at `dist/alpha/Zoomouse-server-0.1.0-alpha.exe`. Keep `WebView2Loader.dll`, and for GNU LLVM builds `libunwind.dll`, beside it. The packaging script also includes the LLVM license and Windows checksums. Copy the entire folder to the destination, rather than the EXE alone. Open it in an interactive Windows session with WebView2 installed. Closing the settings window hides it to the tray; use the tray's Quit action to exit. This is a development executable, not an MSI/NSIS installer.

Compilation, unit tests, signature inspection and installation/physical end-to-end testing are separate checks. Actual build receipts are recorded in `workplan/FIRST-BINARIES.md`.

Official tooling reference: https://developer.android.com/tools/sdkmanager

## Remaining product integration

1. Provision persistent host identity and phone enrollment through a real local approval flow. The protected-store interfaces currently deny missing state; the shipping apps expose no enrollment writer.
2. Connect the native TLS association to the host admission controller and Android bridge. `SecureLanModule.openSecureChannel` still rejects every attempt, while the Windows shell uses `DisabledInput` and starts no listener.
3. Add the Windows input backend with held-key/button cleanup, revocation, lock and reconnect acceptance tests on physical devices.
4. Integrate capture, video transport and cursor-follow viewport. The existing capture/media/viewport crates do not constitute an operational screen-sharing pipeline.

The alpha must not be advertised as a working remote mouse until these flows pass Android-to-Windows acceptance.
