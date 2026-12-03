# Zoomouse

**LAN-first mobile remote control with cursor-follow screen zoom.**

Zoomouse is designed as an Android remote (React Native + strict TypeScript) paired with a user-session Windows 11 host (Rust media/control engine + Tauri 2 settings/tray UI). Its signature feature is a low-latency, privacy-scoped video viewport that follows the Windows cursor.

## Current status

**Android0.1.4 / Windows0.1.4 LAN viewport MVP.** Native Android safe areas protect tabs/controls from system bars, with keyboard handling and readable disabled buttons. A scoped Windows firewall helper enables the actual EXE for LocalSubnet traffic without changing global firewall/profile settings. Restartable mDNS/UDP discovery, IP/port pairing, independent TLS comparison and native Windows consent connect both apps. A full-screen control tab renders the real primary-monitor cursor crop with zoom and mouse/click/scroll. Video uses bounded JPEG/TLS (up to720px/~10fps); hardware H264/keyboard remain future work. Physical phone acceptance stays distinct from automated QA. The web preview remains simulated.

See [LAN setup and delivery](docs/LIVE-LAN.md), [v3 protocol](docs/LAN-V3-PROTOCOL.md) and [verification workplan](workplan/LAN-UX-STREAM.md). The v1/v2 and0.1.0 documentation describes historical milestones.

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
- `crates/host`: Rust session, consent, pairing and TLS components; native v3 LAN adapter and consent-gated input/capture.
- `docs`: architecture, implementation roadmap, security rules, reference screen inventory.

## Delivery priorities

1. **LAN pairing and input** with explicit Windows consent, mDNS and direct IP fallback.
2. **Cursor-follow capture, GPU crop and hardware-encoded WebRTC video** within the authorized display/window.
3. **Keyboard, multimedia, per-device settings and reconnection.**
4. **Internet/mobile network access** via authenticated signaling + TURN, after LAN quality and security gates.

See [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md) and the [M0 code/requirements QA report](docs/QA-2026-10-30.md). The CI gate now includes strict typecheck, ESLint, protocol/preview tests and production build.

## License

MIT; see LICENSE.
