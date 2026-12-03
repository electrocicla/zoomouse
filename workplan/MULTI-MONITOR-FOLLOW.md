# Automatic multi-monitor following — 0.2.1

- [x] Inspect native capture, geometry, manual navigation, consent copy and packaging dependencies.
- [x] Enumerate the connected desktop and select the cursor's monitor using physical coordinates; preserve manual navigation.
- [x] Test monitor transitions, negative origins, mixed DPI, boundaries and native crops; update both app interfaces.
- [x] Build and verify APK/Windows artifacts, publish source and record delivery evidence.

The session authorizes the connected display set at grant time. Automatic follow selects only the monitor containing the physical cursor, without capturing a combined desktop buffer. Manual navigation stays on its selected monitor. A changed display layout requires reconnection, preserving existing desktop/session checks. Capture remains bounded to a single crop per frame. Protocol4 framing and remembered credentials remain unchanged.

## Verification

- Capture13/13, including native readback/JPEG of both connected1920×1080 monitors at (0,0) and (1920,0), without moving the physical cursor. Four-display synthetic transitions cover negative origins, portrait,100/125/150/200% DPI, return transitions and centered cursor projection; all16 supported sources are selectable. Manual-before-first-frame, boundaries, missing/gap/nonfinite coordinates and changed layouts are covered.
- Viewport16/16; host112/112 +1 doctest; Tauri22/22. The auto-expiring native-dialog test is unchanged and was not repeated for a copy-only update. Capture/Tauri Clippy all-targets with warnings denied passed.
- `pnpm check` passed: strict types, lint, Android11 Node safety/gesture cases +122 Vitest cases, Windows14, protocol35, preview7 and preview build. Windows/Android approval copy now describes the connected display set.
- Android native code, TLS and remembered-store format are unchanged. Builds target version0.2.1/code10 with protocol4 compatibility retained.
- OpenSSL real serve-path acceptance passed: independent comparison, denied early input, native JPEG dimensions, zero-delta guarded mouse input, manual pan/follow, release-all and replay rejection.
- `pnpm build:windows` with locked Cargo dependencies and `pnpm build:android` passed. Android41 native tests passed, signing certificate matches0.2.0, APK16KB ZIP alignment and all24 native ELF load alignments verified. Windows ZIP has the exact compiled EXE plus runtime DLLs and omits the machine-local LAN receipt.

## Artifacts

| Artifact | Bytes | SHA256 |
|---|---:|---|
| `dist/alpha/Zoomouse-client-0.2.1-alpha.apk` |38871560| `b8ca4f46511407857b281b9469543afd5bdcbb019b5d5fc218af6ec7634b3235` |
| `dist/alpha/windows-0.2.1/Zoomouse-server-0.2.1-alpha.exe` |227031552| `afc1dd41dbdad0281d112bee9524244929272f653758c2bbb9a0a4a430695ba1` |
| `dist/Zoomouse-Windows-0.2.1-alpha.zip` |52505854| `8369a5f112cb4532f4a350ac86713784a65a46e072bbee0086536297d419a35a` |

The physical Android app is installed manually by the owner; no USB is available. Four/16-display transitions are synthetic geometry tests; actual native crop/JPEG verification ran on the two connected displays. Dynamic monitor attachment/removal/rearrangement requires reconnecting. The existing720px/~10fps JPEG fallback and ten-minute session lease remain in place. Both packages remain technical alpha/development builds.

Windows0.2.1 process18124 is listening on192.168.1.19:53337. Replacement occurred only after verifying no established phone connection and matching the exact old executable identity. Its new exact-path firewall rules are enabled/Allow and LocalSubnet-only for TCP53337 and UDP53338/5353. Existing0.2.0 remembered credentials were retained. Native UI inspection confirmed0.2.1, the endpoint, discovery and a usable waiting state.

Feature commit `570b237548b6808d1090d8202a6862db5eb178ad` pushed to `origin/main`, remote ref verified identical. APK/ZIP/EXE are local delivery artifacts at the paths above. Unrelated ignore/root script/worker notes and media source files were preserved outside the commits.
