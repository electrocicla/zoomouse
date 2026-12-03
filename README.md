# Zoomouse

**LAN-first mobile remote control with cursor-follow screen zoom.**

Zoomouse is designed as an Android remote (React Native + strict TypeScript) paired with a user-session Windows 11 host (Rust media/control engine + Tauri 2 settings/tray UI). Its signature feature is a low-latency, privacy-scoped video viewport that follows the Windows cursor.

## Current status

**Android/Windows0.2.3 — full LAN control.** IP/port and mDNS/UDP discovery connect both apps. Initial comparison/native approval lasts three minutes; remembered devices reconnect using mutual channel-bound proofs and protected credentials. Android keeps explicitly connected sessions in a visible connected-device service across minimize/lock; authenticated activity renews the session and long Unicode text streams without a total editor cap. The dedicated control tab offers precise multi-monitor cursor following, manual crop navigation, zoom, mouse/drag/scroll, Unicode text, held keys and Windows shortcuts. The visible Invertido/Directo selector defaults to inverted movement and remembers the choice. Stream gestures include tap/double tap, hold-and-move drag, two-finger scroll and pinch zoom; a classic Windows arrow replaces the crosshair. Native safe areas protect Android controls. Video uses bounded JPEG/TLS (up to720px/~10fps); hardware H264 remains future work. Physical phone acceptance stays distinct from automated QA. The web preview remains simulated.

See [LAN setup and delivery](docs/LIVE-LAN.md), [v4 protocol](docs/LAN-V4-PROTOCOL.md) and [verification workplan](workplan/REMOTE-CONTROL-V4.md). Older protocol documents describe historical milestones.

## Requirements

- Node.js 22+, pnpm 10
- Android builds: Android SDK 37.0, Build Tools 37.0.0, NDK 28.2, CMake 3.22.1, JDK 21 and React Native toolchain
- Windows builds: Rust with a compatible Windows C++ toolchain, WebView2 runtime and Windows SDK

## Run UI preview

```powershell
pnpm install
pnpm dev
```

Open the URL printed by Vite. Use the navigation and streaming/zoom toggles to review the intended UX.

## Validate

```powershell
pnpm check
```

## Repository layout

- `apps/preview`: working React/Vite prototype for UX validation only.
- `packages/protocol`: versioned Zod input, zoom and pairing contracts with strict types/tests.
- `apps/mobile`: Android React Native app, native LAN security components and standalone alpha build variant.
- `apps/windows`: Windows Tauri 2 tray/settings application with native desktop observation.
- `crates/host`: Rust session, consent, pairing and TLS components; native v4 LAN adapter and consent-gated input/capture.
- `docs`: architecture, implementation roadmap, security rules, reference screen inventory.

## Delivery priorities

1. **LAN pairing and input** with explicit Windows consent, mDNS and direct IP fallback.
2. **Cursor-follow capture, GPU crop and hardware-encoded WebRTC video** within the authorized display/window.
3. **Keyboard, multimedia, per-device settings and reconnection.**
4. **Internet/mobile network access** via authenticated signaling + TURN, after LAN quality and security gates.

See [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md) and the [M0 code/requirements QA report](docs/QA-2026-10-30.md). The CI gate now includes strict typecheck, ESLint, protocol/preview tests and production build.

## License

MIT; see LICENSE.

Zoomouse was created by **Luis Camilo Salgado Reyes** and **not-meta QOL tools**. Licensed under the [MIT License](LICENSE).
