# Persistent Android session and unrestricted text — 0.2.2

- [x] Inspect lifecycle, background requirements, lease/transport deadlines, text queue and native dispatch.
- [x] Keep an explicitly connected session in a visible connected-device foreground service; pause pixels/input on background and renew only currently authorized leases.
- [x] Implement lazy Unicode-safe text chunks, completion/progress/cancellation and remove the editor's total length cap.
- [x] Verify lifecycle/queue/lease/text regressions, native interoperability and strict types; build both versions.
- [x] Verify artifacts, deploy an idle Windows host and commit/push scoped changes.

No auto-grant after revocation, no automatic reconnect loop overriding Windows Stop, no unbounded wire records/command queues. User text has no product length limit; streaming uses bounded existing protocol4 text frames and backpressure. Explicit disconnect/service Stop, Windows lock, lost route and real transport failure still end the session. Android process/OEM force-stop cannot be guaranteed against. A foreground service notification owns a Stop action and a partial wake lock only while a user-requested connection exists.

## Evidence

- `pnpm check` passed: strict TypeScript/lint, mobile13 Node checks +123 Vitest cases, Windows14, protocol35, preview7 and preview build. The actual editor component accepts a10000-unit draft and preserves it until its native promise resolves. The initial cross-VM promise test needed an event-loop flush, not a product change.
- Android47 native tests passed before the final copy/idempotent-resume adjustment, with340000-unit mixed Unicode text, surrogate boundaries, in-flight acknowledgement, cancellation and native rate pacing; Activity pause/restore tests verify queued held-input cleanup and exact viewport restoration. Final package rebuild reruns these checks.
- Host114 +1 doctest passed;90minutes of synthetic authenticated activity keeps the same session alive, while expiry/revocation/locked desktops cannot renew or resurrect it. Tauri22 passed; host/Tauri Clippy all-targets with warnings denied passed. The unchanged native-dialog expiry test was not repeated.
- Independent production Kotlin chunker → Rust parser/authorized Spy input path passed for110000UTF-16units. A Windows JVM stdout encoding defect in the probe was fixed with an explicit UTF-8 writer; production Android already uses explicit UTF-8. No physical text was injected into the owner's desktop by this test.
- All4 opt-in socket cases passed: independent Conscrypt/TLS date/candidate checks, enrollment/reconnect/revocation, fragmented TLS KeyUpdate, OpenSSL comparison/early-input denial/JPEG/zero-delta native move/pan/follow/release/replay rejection.

Foreground service runtime, phone locking, Doze and OEM power policies cannot be physically verified without this owner's manual Android installation. Do not equate the pure lifecycle model/manifest/compiler checks with a physical Android acceptance test. The connection is kept across ordinary minimize/lock; real network loss and explicit stop remain terminal. Existing text transfers continue in background with one acknowledged chunk at a time. Wire records remain bounded; the editor/transfer total is uncapped. Remembered credentials and multi-monitor capture remain compatible with protocol4.

Windows debug portable0.2.2 built successfully using locked dependencies. Android alpha build/lintVital/signature/16KB ELF/ZIP checks passed; a final incremental rebuild includes the revised connection-screen explanation and idempotent resume. Version metadata:0.2.2-alpha/code11. Local delivery will include the APK and EXE+runtime ZIP, without machine-local firewall receipts or trust credentials.

The longer60second transport tolerance is decoupled from held-input cleanup: a5second native inactivity watchdog emits tracked key/button releases without terminating consent or consuming a client sequence number. Its regression verifies short gaps preserve holds, stale holds release, and the next contiguous heartbeat remains valid. Windows is rebuilt after this final native adjustment.

Final host suite115 +1 doctest passed after the watchdog; final Android47 tests passed, alpha lintVital/signing/16KB ZIP/24native ELF alignment passed. The editor has a fixed scrollable180dp presentation so long drafts do not expand the entire control layout. Mobile typecheck, actual UI component tests and lint passed after final copy/layout adjustments. Windows packaging is refreshed after its final native rebuild, then deployed only with no established phone connection.

Windows0.2.2 process27060 is listening on192.168.1.19:53337. Exact old executable identity and no established phone connection were verified before replacement; same-path LocalSubnet rules remain configured. Native UI inspection confirmed0.2.2, endpoint, discovery and a usable waiting state. Android compiled manifest confirms the private connected-device service and required normal/runtime permissions. APK uses code11 and the same signing certificate as prior versions, retaining app data/trust. Both packages remain development/technical alpha artifacts.

Final Android suite48/48 passed after adding background layout caching: an authorized viewport-size update while hidden is stored without starting pixels, and duplicate resume calls do not enqueue duplicate work. Final APK packaging/signing/16KB ZIP/ELF verification passed. Notification denial behavior was checked against the official Android notification-permission documentation. There is still no physical Samsung/Doze runtime acceptance claim.

## Final artifacts

| Artifact | Bytes | SHA256 |
|---|---:|---|
| `dist/alpha/Zoomouse-client-0.2.2-alpha.apk` |38893016| `fd49c832207e53f199daf34a4e2237f4f66929215a65f636eecc4f88ffeac50b` |
| `dist/alpha/windows-0.2.2/Zoomouse-server-0.2.2-alpha.exe` |226383360| `2a487fac93622245459f36b9d9815028ddaa18da77a7f30918ba64bd15b063d5` |
| `dist/Zoomouse-Windows-0.2.2-alpha.zip` |53179793| `8dd111465c9b1f4237e1eb0dcb5362086292bb47005453618b93ecf6ad765379` |

ZIP EXE digest matches the launched binary. The portable archive contains runtime DLLs, latest setup/protocol docs and exact-path firewall helpers, without the local LAN receipt. The three final firewall rules are enabled/Allow and LocalSubnet-only. All unrelated root script/ignore/worker notes and media source edits remain outside this change.

Feature commit `f1e9f13e77c593fa3deb9288ad2300d6b317ae03` pushed to `origin/main`; remote ref verified identical. Artifacts remain local at the paths above. Android notification behavior reference: [official notification runtime permission](https://developer.android.com/develop/ui/compose/notifications/notification-permission).
