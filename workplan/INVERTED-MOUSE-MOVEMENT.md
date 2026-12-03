# Mouse direction and stream gestures — Android/Windows0.2.3

- [x] Inspect pointer/drag gestures, manual view/scroll, control layout and native preference bridge.
- [x] Add typed inverted/direct movement with inverted default, a fixed visible selector and remembered preference. Mobile typecheck,17 Node tests and127 Vitest tests passed before gesture expansion.
- [x] Verify both axes, speed/bounds, real gesture handlers, preference races and native validation; build/verify APK.
- [x] Commit/push scoped changes and record artifact evidence. Feature commit `ddd00e87ec5342a6af91ad5618040527a4cc63ab` pushed to `origin/main`; remote SHA verified against local HEAD.

## Additional tasks (after direction validation)

- [x] Implement and verify native-feeling stream gestures: slide, tap/double tap, long press/right click, hold-and-move/drag, two-finger scroll, pinch zoom.21 new domain gesture tests; final mobile total148 Vitest +19 Node tests passed.
- [x] Replace stream crosshair with a classic Windows pointer, respecting scale and crop coordinates; native geometry test added.
- [x] Update the existing MIT license attribution and add credits: Luis Camilo Salgado Reyes and not-meta QOL tools. Include license in APK assets and Windows package.
- [x] Validate native release and package Android and Windows0.2.3. Windows changes only version metadata and visible credits; protocol4/Windows0.2.2 remains compatible. Source publication is tracked above.

Confirmed user intent: dragging right moves the cursor left by default. Direction applies to pointer movement including held-button drag. Two-finger scrolling and manual view panning retain their existing semantics. The selector overlays the video as a sibling of the gesture surface, preserving viewport area and keeping its taps out of pointer gestures. Windows0.2.2/protocol4 remains compatible. A Windows0.2.3 package was also built for the subsequently requested visible credits; the running0.2.2 server was not restarted.

## Verification — 2026-12-03

- `pnpm check` passed: workspace typechecks, ESLint, mobile/domain/UI, Windows14, protocol35, preview7 tests and preview build. After additional cancellation/geometry edge tests, mobile148 Vitest +19 Node tests passed. Final mobile typecheck and workspace ESLint passed.
- `pnpm build:android` passed with52 native JVM tests (zero failures/errors/skips), standalone JS/Hermes bundle and Android vital lint. The first build rejected a legacy SourceSet provider; the final implementation uses the current generated-assets Variant API. Full MIT text is compared against the repository license during packaging.
- APK0.2.3-alpha/versionCode12, signature verification passed; certificate SHA256 `a3113907322fff747329c8f449de0125fbffb2b2beaa5ddf525d4ad05fa270f6` matches the prior install. ZIP16KB alignment and all24 ELF load alignments passed.
- `pnpm build:windows` passed with locked Cargo dependencies. EXE file/product version0.2.3. Portable ZIP includes runtime DLLs, LAN helpers, docs and exact MIT license; no machine-local LAN receipt.
- Physical Android interaction/installation and perceptual UI checks remain pending: no USB/device is available. Automated event routing, cancellation, saved-choice races, pinch bounds and arrow hotspot/letterboxing are covered. Zoom remains protocol4's discrete1×/2×/4× stream zoom.
- Unrelated root `package.json`, `.gitignore`, worker notes, `.not-code/` and branding master changes are excluded from this task's commits.

| Local artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `dist/alpha/Zoomouse-client-0.2.3-alpha.apk` | 38908825 | `23f880e2f6c2a416e8790f6f45dbe8898ebf2196aaf1c606f0c9d60d7f1effe7` |
| `dist/alpha/windows-0.2.3/Zoomouse-server-0.2.3-alpha.exe` | 226789888 | `949fd2723a7551bf2cf37350285b20b22e526d490d8ec25cf70e04c265d586a1` |
| `dist/Zoomouse-Windows-0.2.3-alpha.zip` | 52457521 | `bfff6355d0f18c73625c3c2cedb2d91bcb030dad793bebce8ff08c8dde84cae1` |

Binaries are local ignored build artifacts; source is published through Git separately.
