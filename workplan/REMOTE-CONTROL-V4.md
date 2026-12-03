# Full LAN control — 0.2.0 / protocol4

## Plan
- [x] Extend approval budgets and implement protected remembered pairing with channel-bound mutual proofs.
- [x] Correct exact cursor following and implement bounded manual viewport navigation.
- [x] Implement typed keyboard/text/hotkey/held-input and richer mouse commands with cleanup.
- [x] Implement Android controls, remembered-device management and native consent for the expanded scope.
- [x] Verify unit/native/interoperability/UI checks; compile, verify and publish both artifacts.

## Design
First pairing remains explicit. Remembering a device is a native Windows choice. Subsequent sessions require mutually verified, direction-separated HMAC proofs over a fresh TLS exporter and the remembered server/device IDs. Random256-bit credentials are delivered only over the approved compared TLS stream; DPAPI protects the Windows store and Android Keystore AES-GCM protects the Android store. LAN location/discovery is never identity. Revocation clears remembered devices and closes active control.

The approval budget becomes180seconds on both sides, independent of the connection watchdog. Default viewport follows precisely (`smoothing=1`; the old0 setting froze the center). Manual gestures pan the crop inside its fixed approved monitor. Keyboard, Unicode text, chords, held modifiers and drag must pass per-event authorization and always release on revocation/disconnect.

## Implementation
Core v4 greeting, protected stores and mutual HMAC proofs implemented. Native checkbox remembers a first approved phone; tray approval remains one-shot. Android first pairing also requires its user's code confirmation before pixels/input/credential persistence; remembered mutual proof skips both prompts. Phone sends heartbeat-only traffic while awaiting its first local confirmation. Forget and final trusted-grant publication share the same Windows state lock; proofs are rechecked there. Android credential save is fenced by the current session/foreground lock to prevent resurrection after Forget.

Precise follow fixed; manual navigation uses fractional image deltas and retains subpixel motion. Keyboard allowlist covers letters/digits/F1–F12, navigation, left/right modifiers and Windows keys. Native extended-key flags and releases are consistent. Typed wire commands include held inputs, Unicode text, chords, release-all, double/middle click, horizontal scroll, follow/pan. Android has keyboard/text/shortcut controls, hold mode and two toolbar rows constrained to48dp.

## QA evidence

- `pnpm check`: strict TypeScript, lint, mobile11 Node safety/gesture checks +122 Vitest cases, Windows14, protocol35, preview7 and preview build passed. The new gesture regression executes actual component handlers: stationary second-finger tap, final throttled motion flush and release on unmount.
- Android `testDebugUnitTest`:41 passed,0 failures/errors. Alpha assembly, Kotlin compilation and lintVital passed. APK signature verified, ZIP16KB alignment and24 native ELF load alignments verified. Version0.2.0-alpha/code9, ARM64 and x86_64. Signing certificate matches0.1.7, so manual update can retain app data.
- Host full suite111 passed +1 doctest, with5 opt-in native/interoperability cases run separately. Added sealed-store reload, failed-save and corruption regression subsequently passed. Focused session6, viewport16, capture9, control18 passed. Valid existing tests exposed locked-desktop revocation versus preserved pending requests; source behavior was corrected.
- All4 opt-in socket cases passed: Conscrypt current/expired/future/wrong-IP/CA candidates, independently computed TLS comparison, enrollment → automatic reconnect with a fresh certificate → native forgetting/rejection, fragmented pending TLS KeyUpdate, and OpenSSL pending-input denial/JPEG dimensions/zero-delta guarded Win32 input/manual pan/follow/release-all/replay rejection. The capture-only opt-in produces a bounded JPEG without physical keyboard/mouse actions.
- Tauri22 unit cases passed; native auto-expiring review dialog test passed separately. Host/Tauri Clippy all-targets with warnings denied passed. Debug portable Windows build with locked dependency resolution passed.
- Existing parallel branding resources were retained in both packages; Android image import now has an explicit image-source type. Unrelated root scripts, ignore rules, workplan worker notes and media import sources remain outside this change.

## Delivery

Feature commit `32ae9f0f5899ff04b1213b2f36524e3bdad1c2a8` pushed to `origin/main`; remote ref verified identical. Installable artifacts remain local in `dist`, with hashes below. User-specific trust data, local firewall receipt and unrelated edits were not committed.

Windows0.2.0 process17464 is listening on192.168.1.19:53337. Replacement occurred only after verifying no established phone session. Its exact executable path has the three LocalSubnet-only firewall rules configured through Windows elevation. Native UI inspection confirms version, IP/port, discovery and remembered-device controls. The ZIP excludes the machine-local firewall receipt and its EXE hash equals the launched binary.

| Artifact | SHA256 |
|---|---|
| `dist/alpha/Zoomouse-client-0.2.0-alpha.apk` | `4927282dea2c74dac0571b2fccd5da670c6b375ca72077f35393b42cd0a9fde5` |
| `dist/alpha/windows-0.2.0/Zoomouse-server-0.2.0-alpha.exe` | `3ca6052c8116f0aa811939cad5374299d3ba9789e49dbf058d8193855546db5c` |
| `dist/Zoomouse-Windows-0.2.0-alpha.zip` | `a5a5eaf01f6ab0501ddab149778551cd4473621e7cbf755f0f7c7f0fb48306ef` |

Both apps require LAN protocol4;0.1.7 is incompatible. First pairing still requires explicit comparison on both devices; remembered reconnection skips the dialogs. Physical Android interaction remains unverified because the user has no USB connection and installs manually. This build uses the existing development certificate and Windows debug profile. JPEG remains about10fps/720px on the fixed primary monitor; secure desktop/UAC/Ctrl+Alt+Del are outside SendInput scope. No physical hotkeys were injected by the tests.
