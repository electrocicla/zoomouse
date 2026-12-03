# Windows socket 10035 — 0.1.6

## Plan
- [x] Inspect the current branch, inherited changes, TLS framing and running executable.
- [x] Verify the inherited blocking-socket correction against delayed TLS, fragmented hello and a silent peer; correct stale version labels.
- [x] Run remaining native acceptance checks and build Android and Windows 0.1.6.
- [x] Verify artifacts and replace the idle 0.1.4 process with the corrected server.

## Findings
Baseline `cc1240e` already contains the other agent's `set_nonblocking(false)` correction and 0.1.5 artifacts. Process 36968 still runs the 0.1.4 executable. Both UI version labels were hardcoded to 0.1.4, even in the 0.1.5 source. Preserve the inherited unrelated dirty files.

Winsock accepted sockets inherit listener properties. The listener must remain nonblocking, while the TLS worker must explicitly normalize each accepted socket before bounded blocking I/O. Reference: https://learn.microsoft.com/en-us/windows/win32/api/winsock2/nf-winsock2-accept . No blanket retries, TLS downgrade or removal of native approval is needed.

## Validation
- Exact Winsock10035 reproduced with a silent nonblocking socket, then the same socket completes TLS and byte-fragmented framing through production `serve()`.
- A silent TLS peer times out in5seconds, never reserves consent and does not prevent the next handshake.
- `pnpm check`: strict typechecks, ESLint, mobile120 domain/navigation +10 readiness/UI tests, Windows13, protocol35, preview7 and preview build passed.
- Host104 tests and1 doctest, Tauri19 tests and both Clippy runs passed. Shared actual Conscrypt client passed current/expired/future certificates and rejected wrong-IP/CA candidates.
- Real Node/OpenSSL native approval, JPEG viewport, zero-delta input and replay rejection passed. Host104 tests +1 doctest and Clippy passed again after sharing the test state fixture.
- Android37 JUnit tests (zero failures/errors/skips), alpha lint, both native ABIs and standalone Hermes build passed. APK v2 signature, ZIP16KB and24 native ELF16KB alignments verified. Certificate matches0.1.5, allowing in-place upgrade. Manifest version0.1.6-alpha/code7 confirmed independently.
- Locked Windows native build passed; portable archive EXE hash matches the separately packaged EXE. Machine-specific LAN receipt is excluded from the archive. Native file version is0.1.6.
- Exact-program LocalSubnet firewall rules verified for0.1.6. Old idle process36968 was verified by full executable path and absence of established TCP sessions before termination. New process36672 listens on192.168.1.19:53337. Native UI inspection confirmed0.1.6 in title and content, idle phase, discovery and no error.
- Physical Android acceptance remains pending owner installation; no USB access is available. The tests establish socket normalization and local interoperability, not a completed phone-to-PC session.

## Local artifacts (not committed)
| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `dist/alpha/Zoomouse-client-0.1.6-alpha.apk` | 38475968 | `9831aee95f1d1fd33b40266c378a89ae20c47b97a73d5578cc9315404eead267` |
| `dist/alpha/windows-0.1.6/Zoomouse-server-0.1.6-alpha.exe` | 219348480 | `05dbbdf13c3587d6f0100db61869cc3c71bd1e55a885f11e11cb5af0e9855d89` |
| `dist/Zoomouse-Windows-0.1.6-alpha.zip` | 50716028 | `cd58c3278ec38dc4bfe080b08accbd0cd07c39bc579624851c8e2843b04f0e75` |
