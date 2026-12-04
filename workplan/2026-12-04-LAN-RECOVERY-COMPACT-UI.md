# LAN recovery and compact UI — 2026-12-04

Baseline: main c362b9cb5613; mobile and Windows package metadata 0.2.3. MK060 lifecycle 4b103263-302d-464c-aae7-c1c209816529. Twelve pre-existing dirty paths preserved.

## Findings
- Windows firewall helper authorizes the exact versioned executable path, TCP 53337 and UDP 53338/5353, LocalSubnet only. Moving/upgrading the executable requires configuring the new path.
- Windows Close hides the window in the tray; use Salir de Zoomouse to terminate the actual listener. A second instance can fail to bind.
- Native discovery was bounded to a single ten-second scan; host restarts could be missed until another scan. The native failure phase was observable before old session cleanup.
- Windows selects a single physical private LAN address and invalidates its listener after that interface changes. Live hardware/firewall/listener state was not inspected; exact incident cause is unconfirmed.

## Implementation
- Compact 48dp controls/nav, short status, corner direction toggle with accessible state/hint, optional secondary toolbar, visible release-all when holding input; preserve all gestures, existing preferences, safe areas and pairing/security.
- Disconnected foreground discovery refresh after at least 15 seconds outside a scan; no automatic connection or active-session interruption. Reopen discovery after native session cleanup; publish retryable error only after clearing old transport. Return to connection tab on error.
- Explicit versioned firewall and true tray-exit guidance. No firewall changes, privilege changes, transport trust weakening or Windows listener rebind introduced.

## Validation
- pnpm typecheck: exit 0, validation_be906c47a8924e77 / run_9869e4489fe6406c.
- pnpm lint: exit 0, validation_2850ecf07f6c475e / run_4c62891be56e4dfd.
- pnpm test:run: exit 0, validation_cf2567d3d1fa4b9f / run_676616496203434e. Mobile Node 19 + Vitest 149; Windows Node 14; protocol 35; preview 7 = 224 passing tests. Durable stdout/stderr reports complete, stderr empty.
- Source checks ran against live workspace, not a frozen commit. No native Kotlin compilation, APK/EXE packaging, physical phone/host reconnect, visual device measurement or firewall state inspection performed.

## Remaining acceptance
- Verify actual host process, current LAN address, listener and scoped firewall for the exact running executable; test restart/discovery, manual IP, DHCP changes, retained pairing, background/resume and compact portrait/landscape on physical devices.
- [x] Build next separately authorized APK/EXE and confirm package identities. No commit/push performed; preserve unrelated changes.

## 0.2.4 alpha native build — 2026-12-04

- Both platforms bumped to 0.2.4; Android versionCode 13. Prior 0.2.3 packages preserved.
- Android preflight + pnpm build:android: termrun_0571e0692d6443319e58b5c06e5947db exit 0. Standalone JS bundle, native Kotlin compile, APK signature and 24 native library 16KB ELF alignments verified.
- Windows pnpm build:windows: termrun_c6245071165044a79d40275087addeb3 exit 0. TypeScript/Vite and locked Tauri native debug build, portable ZIP and DLLs.
- Independent verification termrun_851b4d6662bc4f94a34f27fd0cd75849 exit 0. Android JUnit 52 tests, 0 failures/errors/skips. APK package com.zoomouse.mobile, 0.2.4-alpha/code13, same development signer as 0.2.3. Windows EXE file version 0.2.4.
- APK: dist/alpha/Zoomouse-client-0.2.4-alpha.apk — 38909341 bytes — f7a4dab982ade0b2a800ed477f7a51f51aa66056f1597bb59fd07fdf1217c81a.
- EXE: dist/alpha/windows-0.2.4/Zoomouse-server-0.2.4-alpha.exe — 226687488 bytes — 49a2b1c10fce161557325dacd67245708155852da183d46618a093817c5c98fb.
- ZIP: dist/Zoomouse-Windows-0.2.4-alpha.zip — 52431041 bytes — 8ed0da65cc0aed3507a889a2057b76c0826805d61f7cd4830dd624b2de874d59.
- Builds are from local working tree at baseline main c362b9cb5613 plus pending LAN/UI and version changes. No installation, process restart, firewall mutation, physical pairing or visual device test. No new Git publication requested.

Follow-up: [verified0.2.5 discovery/connection recovery](2026-12-04-DISCOVERY-CONNECTION-REGRESSION.md) identifies the missing rules for the versioned EXE, adds actual-policy check/repair, retains these changes, and records successful physical-phone discovery/connection after configuring the new server.
