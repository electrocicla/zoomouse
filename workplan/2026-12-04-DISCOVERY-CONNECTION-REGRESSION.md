# Discovery and direct-IP regression recovery — 2026-12-04

- [x] Establish the cause using the running EXE, current LAN listener, effective firewall policy, UDP response and the pending0.2.4 source changes.
- [x] Fix the diagnostic/repair workflow and make Windows show its actual LAN readiness; preserve pending compact UI and lifecycle work. Actual OS rule repair/phone reachability remains tracked in the final step.
- [x] Add regression tests, run appropriate static/native/network checks, build and verify the corrected APK/Windows packages.
- [x] Publish the verified source and final record. Feature commit `abaeed74b69c3d9428b1e03eb800ec34f068dda2` pushed to `origin/main`; remote HEAD independently matched. Running-server and phone discovery/connection acceptance completed below.

Observed before changes: running `dist/alpha/windows-0.2.4/Zoomouse-server-0.2.4-alpha.exe`, PID8828, TCP192.168.1.19:53337, UDP0.0.0.0:53338. Ethernet profile is Public. Both automatic discovery and direct-IP access fail on the phone; an active local listener alone does not establish inbound LAN reachability. Pending0.2.4 changes were created by another agent and are preserved for review rather than reset.

Confirmed cause: effective COM firewall policy has LocalSubnet allowances for0.2.2 and older executable paths only; none for the running0.2.4 path. A local nonce-correlated UDP probe returned the correct protocol4 locator. The new actual-policy diagnostic reports TCP53337/UDP53338/UDP5353 missing for0.2.4. Local probes do not establish phone-to-PC reachability through inbound firewall.

Implementation: host-owned asynchronous commands check the effective COM policy and repair only the current executable using the bundled source-verified helper and native Windows UAC. Renderer accepts no program/rule/script argument, cannot grant pairing authority, and does not trust the old `lan-access.json` receipt. Checks include active profiles, enabled/disabled and blocked rules, all three ports and LocalSubnet scope. Android points to the repair action and retains scan refresh/error cleanup improvements. Read-only mDNS diagnostic now recognizes protocol4 rather than stale protocol3.

Validation so far: workspace typecheck and ESLint passed; mobile149 Vitest +19 Node, Windows17 Node (including real PowerShell policy fixtures and actual React panel behavior), protocol35 and preview7 tests plus preview build passed. Windows native24 passed/0 failed/1 intentionally ignored interactive-dialog test. A transient incorrect dependency entry from the release-version bump was corrected; the final Cargo lock changes only desktop version and its already-resolved serde_json dependency.

## Delivered/runtime verification

- Windows0.2.5 built with locked Cargo dependencies; file/product version0.2.5. Native helper path/content checks and typed diagnostic tests passed.
- The existing elevated helper completed with exit0; the user reported no visible UAC prompt. Actual policy was rechecked afterward and reports `configured`, no missing ports, for the exact0.2.5 path. Windows Firewall was not disabled, the Public network profile was not changed, and the three allowances remain restricted to that executable and LocalSubnet.
- Old PID8828 had zero established TCP sessions before replacement. New PID25536 runs `dist/alpha/windows-0.2.5/Zoomouse-server-0.2.5-alpha.exe`, listening192.168.1.19:53337. Its UDP discovery53338 returned the correct nonce/version4/endpoint independently.
- **Physical acceptance:** the user retried with the currently installed Android app and answered **“The PC appears and connects”** after the server replacement/rule repair. This confirms recovery of discovery and connection on the actual phone. The new Android0.2.5 APK has not yet been manually installed; no additional input/stream/background tests were performed on that new APK. The working phone/server connection was left undisturbed.
- Android52 native JVM tests passed, zero failures/errors/skips. Final `pnpm build:android` passed native compilation, Android vital lint, signature,16KB ZIP and all24 ELF load alignments, and embedded MIT license verification. APK `com.zoomouse.mobile`0.2.5-alpha/code14 has the same signer SHA256 `a3113907322fff747329c8f449de0125fbffb2b2beaa5ddf525d4ad05fa270f6`.
- Packaging inspection caught stale JS version0.2.4 in the first APK: RN's bundle task tracks JS/TS but excludes package.json. Explicit `zoomousePackageMetadata` task input now invalidates that bundle on metadata changes; regression assertion added and UI suite12/12 rerun successfully. The corrected embedded Hermes bundle contains0.2.5 and exactly matches the generated bundle SHA256 `d9e04fadfe2d51886ffdeab394fbbf489353833b1c6c09c37429e7bf4889560f`.
- Local ignored artifacts are separate from Git source publication. Pending compact UI/lifecycle/discovery work was reviewed, tested and retained; unrelated root package alias, `.gitignore`, worker notes, `.not-code/` and master branding assets remain outside this change.

| Local artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `dist/alpha/Zoomouse-client-0.2.5-alpha.apk` |38909341|`0325913205bfadb6e50c0f3f04d8359f5c9b3efc750377717078a64ae75f2708`|
| `dist/alpha/windows-0.2.5/Zoomouse-server-0.2.5-alpha.exe` |227298816|`a319a951ab6add03a324e887eb222882e103c754d14160e6ac1ea812479d650e`|
| `dist/Zoomouse-Windows-0.2.5-alpha.zip` |52591827|`df585db40b3a5de3b658d956113c865c0966ed6d5ba6d874d138665ef7c15c7d`|
