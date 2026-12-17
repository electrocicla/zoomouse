# Microsoft Store Submission Checklist — Zoomouse (Windows Host)

**Publisher:** Luis Camilo Salgado Reyes (Electrocicla)  
**Contact:** `owner@electrocicla.com`  
**Package Identity Name:** `Electrocicla.Zoomouse`  
**Target Architecture:** `x64` (`Windows.Desktop`, MinVersion `10.0.19041.0`, MaxVersionTested `10.0.26100.0`)  
**Executable:** `zoomouse-desktop.exe` (`Windows.FullTrustApplication`)

---

## 1. Partner Center Identity & Manifest Alignment

- [ ] Reserve the app name **Zoomouse** in Microsoft Partner Center under publisher **Luis Camilo Salgado Reyes (Electrocicla)**.
- [ ] Copy the Partner Center-assigned `Publisher` CN value (format `CN=<GUID>`) from **Product Management → Product Identity**.
- [ ] Confirm `apps/windows/msix/AppxManifest.xml` version is 4-part (`0.2.5.0`) and synchronized with `apps/windows/package.json` (`0.2.5`) and `apps/windows/src-tauri/tauri.conf.json`.
- [ ] Pass the Partner Center `Publisher` value when building the Store upload package:
  ```powershell
  pwsh -File scripts/package-windows-msix.ps1 -Format msix -Publisher "CN=<PARTNER-CENTER-GUID>"
  ```
  (Use `-Format both` if you also need a legacy `.appx` artifact alongside `.msix`.)
- [ ] Do **not** self-sign the upload package for Partner Center submission (Microsoft Store re-signs `.msix`/`.appx` packages automatically upon certification).

## 2. Restricted Capability Justification (`runFullTrust`)

Copy and adapt the following disclosure into **Notes for Certification** in Partner Center:

> **Why Zoomouse requires `runFullTrust`:**  
> Zoomouse is a local and remote input/screen host utility for Windows 10/11 that lets the user control their own PC from their Android phone (mouse cursor movement, clicks, scroll, keyboard input, and live screen streaming).  
> 1. Injecting desktop mouse/keyboard input (`SendInput`) and capturing desktop frames for the user's own session requires standard Win32 desktop APIs unavailable inside an AppContainer sandbox.  
> 2. Running a local LAN discovery/control listener and tray icon with mandatory native local user consent requires `Windows.FullTrustApplication`.  
> 3. Every remote or LAN control session is explicitly gated by local approval on the Windows PC and can be revoked immediately via the tray/window emergency stop.

## 3. Startup Task & Capabilities Compliance

- [ ] `windows.startupTask` (`TaskId="ZoomouseStartup"`) is declared with `Enabled="false"` by default (required by Microsoft Store Policy — apps must never silently auto-enable startup without user opt-in).
- [ ] Declared capabilities are strictly minimal:
  - `internetClient` (optional Zoomouse Pro outbound encrypted relay via Cloudflare Edge)
  - `privateNetworkClientServer` (free local Wi-Fi / LAN discovery and direct control)
  - `rescap:runFullTrust` (Win32 input/capture host + system tray)

## 4. Business Model & Free Host Disclosure (Store Policy 10.8)

- [ ] Price tier in Partner Center: **Free ($0.00)**.
- [ ] In-App Purchases on Windows: **None**. The Windows host application is 100% free forever for local LAN use and does **not** process payments or link to external web checkout flows inside the Windows app.
- [ ] Companion model note for certification: Optional **Zoomouse Pro** (Internet remote relay outside LAN) is subscribed and managed exclusively on the Android companion app via **Google Play Billing**. The Windows host acts solely as a free desktop receiver/host.

## 5. Privacy Policy & Age Rating

- [ ] Privacy Policy URL configured in Partner Center (e.g., `https://zoomouse.app/privacy`).
- [ ] Confirm disclosure matches runtime behavior:
  - Local LAN mode requires **zero accounts**, sends **zero telemetry**, and keeps all traffic on the user's local network.
  - Optional Pro Internet mode uses end-to-end encrypted DTLS/TLS media and input channels; Cloudflare Edge handles only signaling/TURN relay.
- [ ] Complete IARC Age Rating questionnaire (expected rating: **Everyone / 3+** — utility software, no user-generated public content).

## 6. Visual Assets & Store Listing

The build script `scripts/package-windows-msix.ps1` automatically generates all mandatory package tiles from `apps/windows/src-tauri/icons/icon.png` with `#09131C` background:

- [ ] `Assets\StoreLogo.png` (50×50)
- [ ] `Assets\Square44x44Logo.png` (44×44)
- [ ] `Assets\Square44x44Logo.targetsize-44_altform-unplated.png` (44×44, transparent unplated)
- [ ] `Assets\Square71x71Logo.png` (71×71)
- [ ] `Assets\Square150x150Logo.png` (150×150)
- [ ] `Assets\Wide310x150Logo.png` (310×150)
- [ ] `Assets\Square310x310Logo.png` (310×310)
- [ ] Upload Store listing screenshots (1920×1080 PNG, Spanish `es-419` and English `en-US`) showing the Windows Host window, LAN approval prompt, and tray status.

## 7. Pre-Submission Build & WACK Verification

1. Build the release binary:
   ```powershell
   pnpm --filter @zoomouse/windows tauri build
   ```
2. Run automated manifest & build readiness tests:
   ```powershell
   node --experimental-strip-types --test apps/windows/msix-readiness.test.mjs apps/windows/build-readiness.test.mjs
   ```
3. Package the Microsoft Store `.msix` (and optional `.appx`):
   ```powershell
   pwsh -File scripts/package-windows-msix.ps1 -Format msix -Publisher "CN=<PARTNER-CENTER-GUID>"
   ```
4. Package direct-download portable ZIP + NSIS installer + R2 manifest:
   ```powershell
   pwsh -File scripts/package-windows-direct.ps1
   ```
5. Run **Windows App Certification Kit (WACK)** locally on a Windows 11 machine against `dist/store/Zoomouse-Windows-0.2.5.0-x64.msix`:
   - [ ] Confirm **OVERALL RESULT: PASSED** (or only expected `runFullTrust` informational note).
   - [ ] Verify clean install, launch, LAN mode toggle, emergency stop, and clean uninstall leaving no orphaned processes.
