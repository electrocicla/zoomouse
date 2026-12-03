# LAN connection and viewport release

| Step | Status | Verification |
| --- | --- | --- |
| Inspect discovery, pairing, consent and capture cascade | Complete | Reviewed native lifecycle/route/consent, capture authorization and existing viewport geometry; reused cursor-follow projection |
| Implement IP/port pairing and resilient discovery | Complete | TCP53337; restartable 10s scan; mDNS v3 + UDP53338; TLS-exporter comparison verified independently; negative parser tests |
| Implement approved viewport stream and separate control tab | Complete | Existing viewport geometry, authorized primary-monitor crop, JPEG bounded to720px/512KiB; native latest-frame rendering and revoke epochs; full control tab with zoom |
| Validate and package Windows and Android | Complete | Strict types/lint, JS/native tests, both binaries, signing/ELF alignment, real Windows UI, independent mDNS/UDP diagnostics and archive hash verification passed |
| Actual phone acceptance | Pending device | Discovery, manual IP, native approval, full-screen control and live viewport on the user's phone |

Preserve existing dirty source and historical v1 deny-by-default paths. No renderer approval command, automatic firewall change, persistent pairing secret or public network control listener. Discovery identifies candidates only. A pending TLS session cannot control or capture; a matching comparison code and the native Windows tray callback authorize each session.

Build cache relocation: the ignored Windows Rust target directory is moved to D:/Zoomouse-toolchain/cargo-windows with a junction at its original path because I: had only 0.57 GiB free. Source and existing builds remain intact.

## Release receipts — 0.1.2

- Android discovery now restarts on demand, displays scanning/completion/diagnostics, bounds scans to10s, merges selectable mDNS/UDP results and ignores callbacks from old scan generations. Direct private IPv4 + integer port replaces URI typing. Both endpoints independently derive a48-bit grouped TLS-exporter comparison; only the exact native tray selection grants Windows input/capture. TCP53337 remains physically bound; UDP53338 handles metadata only. Discovery failure does not disable manual TCP.
- Android Connection and Control tabs are separate. Control uses the remaining screen area in portrait/landscape, native latest-frame rendering, relative touchpad/tap/click/scroll and1×/2×/4× cursor-follow zoom. Adjacent motion coalesces without crossing click boundaries. Background/revoke clears native image epochs; late callbacks cannot restore a closed session's image.
- Capture reuses `zoomouse-viewport` geometry and `CaptureAuthorization`. A native-approved primary monitor is fixed/rechecked; bounded GDI crop readback and JPEG encoding produce up to720px/512KiB at about10fps. The JPEG encoder is optimized in the otherwise debuggable Windows alpha. WGC remains an optional separate feature and is not activated by this LAN release.
- Final strict workspace typecheck and lint passed. JS: mobile120 domain/navigation +7 preflight, Windows12, protocol35, preview7 passed. Scoped whitespace checks passed; inherited dirty files were preserved. Frozen/offline pnpm install validation passed. No commit.
- Rust: host102 default tests +1 doctest passed. The separately opt-in interactive Windows test `approved_primary_crop_produces_bounded_jpeg` passed on the real desktop: denied before consent, produced404×720 JPEG after a local test grant, dispatched zero real inputs and stopped producing frames after revoke. Capture8 tests and Windows19 tests passed. Clippy with `-D warnings` passed for host, capture (WGC and JPEG configurations) and Windows. Real phone→Win32 mouse injection is not claimed by these tests.
- Final Android build passed, including34 JUnit tests (zero failures), `lintVitalAlpha`, standalone Hermes bundle, signing verification and ZIP16KB alignment. Added reproducible ELF verification: all22 arm64-v8a/x86_64 native libraries meet16KB load alignment, including the new Conscrypt2.10.0 runtime. Package `com.zoomouse.mobile`, versionCode3, versionName0.1.2-alpha, targetSDK36.
- Final packaged Windows EXE was launched and visually inspected: `Esperando teléfono`, IP192.168.1.19, TCP53337, readable aligned address fields and discovery status. Independent mDNS diagnostic resolved `Zoomouse-630395f3._zoomouse._tcp.local. {192.168.1.19}:53337`. A separate Node UDP client received nonce-correlated v3 metadata at192.168.1.19:53337. UDP was tested with local unicast; this does not prove Android broadcast traffic crosses the user's router/firewall.
- Read-only Windows diagnostics report Ethernet as **Public**. This may block access from the phone; the UI/setup explain using the Private profile for a trusted home LAN and allowing the new EXE. No firewall, network-profile or permission setting was changed automatically.
- No ADB device was attached. Installation, discovery on the physical phone, comparison/native approval and full-screen live control still need the user's device acceptance. A structured feedback question was sent with the concrete final artifact links. This remains distinct from the completed local build/verification work.
- Old agent-started server0.1.1 was stopped only after verifying its exact executable path and no established TCP connection. The final0.1.2 server was left running (PID18772 at verification) for phone testing.

## Deliverables and SHA256

- `dist/alpha/Zoomouse-client-0.1.2-alpha.apk` — `f953b70f7e12f0ead885edcb32479f5afd735ef8d20616548ce3e3c3e499ff5f`.
- `dist/alpha/windows-0.1.2/Zoomouse-server-0.1.2-alpha.exe` — `b9cdfbd2dede2d77c62ca265acfe29b32765b3d6260d9042ce5c9b669fe04d5c`.
- `dist/Zoomouse-Windows-0.1.2-alpha.zip` — `ad20c6ba35fc661805fb15aa8626c71ab0f4d3d4d0236f397d9a2395df131699`. Contains the EXE, required DLLs, licenses, setup and v3 protocol. The executable hash was independently recomputed from the ZIP stream and matched the packaged EXE.

The APK uses the same development certificate for an in-place upgrade; Windows remains a portable technical alpha. Hardware H264/WebRTC, keyboard, drag gestures, secondary-monitor selection, WAN and persistent enrollment are outside this release.
