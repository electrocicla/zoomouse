# Pending TLS and visible native consent — 0.1.7

## Plan
- [x] Trace TLS pending transport, Android wait, native menu authority and renderer placement.
- [x] Reproduce post-handshake control data rejection, fix pending transport and implement visible native review.
- [x] Validate cancellation, stale requests, pre-approval input rejection, UI and native interaction boundaries.
- [x] Build and verify Windows/Android artifacts and replace the idle server.

## Baseline
`245cc7b`. Preserve the six inherited unrelated dirty paths. Windows0.1.6 receives Android's hello and enters pending, then reports `Phone disconnected or sent early TLS data`. Raw TCP bytes cannot identify TLS application data: encrypted control records must be processed by rustls. The current renderer places the comparison after instructions and offers no review action; only the tray can approve.

Native consent remains independent of renderer IPC. The renderer may request display of a native review, never grant it. Approval is bound to the exact live request, OS desktop, deadline and exporter comparison. Dialog cancellation/expiry must not affect a replacement session.

## Evidence
- RED: real TLS KeyUpdate sent in3-byte fragments caused `Revoked` instead of `Pending` with0.1.6. GREEN: same connection survives six seconds and subsequently receives approved; stale rejection cannot revoke the approved session. This reproduces the transport defect, not the exact phone's packet trace.
- Four automatic TLS tests cover fragmented control, buffered/application input denial, EOF/close_notify and malformed encrypted records.
- `pnpm check` passed strict types, ESLint, mobile120+10, Windows14, protocol35, preview7 and build.
- Host108 tests +1 doctest, Clippy, real shared Conscrypt and native OpenSSL consent/JPEG/input/replay checks passed.
- Initial native test loading exposed a static optional Common Controls entry-point dependency. Resolve the documented system export at dialog display time under the application's v6 context, retaining the module through the synchronous call. Tests activate the same manifest assembly explicitly; no startup dependency on this optional UI entry point remains. Native dialog expiry test,22 native tests and Clippy passed after the owner-window change. The dialog is owned by the main window, with rejection as the default action.
- Android37 native tests, lint, standalone alpha build, v2 signing, ZIP16KB and24 native ELF16KB checks passed. Upgrade certificate matches0.1.6. Manifest0.1.7-alpha/code8.
- Windows locked build and archive checks passed. LocalSubnet permission verified for the exact0.1.7 executable. Idle0.1.6 process36672 replaced by0.1.7 process8132. Native UI inspected. Owner subsequently confirmed connection and video, and requested a larger follow-up for longer approval, remembered pairing, viewport navigation and keyboard control.

## Artifacts
- APK:38476176bytes, SHA256 `f6b6b5a6ba58023cf02345ac1a27460f6344050f6e125beeb348a606adb0e419`.
- EXE:222121984bytes, SHA256 `64c9f6211e36888aeb62e16e7712ca4ada48ea928c55aada38e38c7cf713262c`.
- ZIP:51350321bytes, SHA256 `ff24f98152f68d0f18a2642c820189bf7122772146a0e5e2d371d267113a15f9`.
