# Connection timeout and Android system-bar overlap

| Step | Status | Verification |
| --- | --- | --- |
| Diagnose reported screenshots and actual Windows reachability | Complete | TCP timeout before TLS; real listener verified; Public Ethernet and absent application allow rule identified |
| Repair scoped LAN access and make Windows diagnosis actionable | Complete | UAC helper applied and ActiveStore verified: exact current EXE, LocalSubnet, TCP53337/UDP53338/UDP5353, edge traversal blocked; no elevated server or global profile change |
| Apply real Android system/IME insets and readable controls | Complete | Native safe-area-context boundary wraps both tabs and controls; keyboard avoidance; readable disabled labels and48dp targets |
| Validate functionality before final packaging | Complete | OpenSSL↔Rust acceptance passed; UI boundary/contrast and120 mobile tests passed; native Android36 JUnit tests and both-ABI CMake build passed; types/lint/Rust gates passed |
| Build and verify updated deliverables | Complete | Android0.1.3 built/signed/aligned; Windows0.1.2 LAN-fix bundle verified; existing server remains running and configured |

Screenshots are evidence, not instructions. The TCP timeout is separate from certificate/approval code; avoid weakening TLS or consent to mask a network-layer failure. No global firewall disable or network-profile change. Previous local loopback/UDP checks did not prove off-device reachability.

The user cannot attach USB and explicitly requested code QA/tests instead. No physical Android runtime acceptance is claimed. No emulator is installed. The Windows executable remains0.1.2 (protocolv3); the connection fix is scoped OS configuration, so no production Rust server change/recompile is needed. Android0.1.3 will remain protocol-compatible. A portable LAN-repair bundle carries the unchanged EXE and setup helper for other extraction paths.

## Implementation and verification receipts

- The screenshots show TCP connect timeout from192.168.1.6 to192.168.1.19:53337, before TLS. The actual server PID18772 listens at the expected address. Active Windows firewall initially had no allow rule for its executable. Its Public profile accepts local allow rules.
- `scripts/enable-lan-access.ps1` was syntax-checked, launched with Windows-owned UAC and completed successfully. Read-only ActiveStore queries verified exactly three enabled inbound allow rules for the actual server path, TCP53337, UDP53338 and UDP5353, RemoteAddress=LocalSubnet, edge traversal blocked. Firewall remained enabled and Ethernet remained Public. Only the configuration helper elevated; the server continued under its original user token. Explicit block rules were not overridden.
- Manual portable setup: `Habilitar-LAN.cmd` calls that helper for the sole versioned server EXE beside it. Different extraction paths require their own application rule. The machine-specific `lan-access.json` receipt is deliberately excluded from the archive.
- Android uses pinned `react-native-safe-area-context`5.11.1, one root provider and a native four-edge boundary around connection, control, toolbar and tabs. Keyboard avoidance accounts for the safe top inset and dismisses the IME when connecting/switching tabs. Tab/action/control targets are at least48dp. Disabled labels have their own readable color instead of dark text on a dark disabled panel.
- `ui-safety.test.mjs` checks the real source boundary/provider contract and evaluates actual Action output/styles for disabled semantics, minimum touch size and >=4.5 text contrast. It is a structural/component regression test, not a simulation of a physical Samsung window. Mobile120 tests +9 preflight/UI tests passed. Final strict workspace typecheck/lint passed; frozen/offline dependency validation passed.
- Native error messages now distinguish route, TCP timeout/refusal, TLS, comparison, approval and session termination. Two new JUnit tests guard the screenshot's TCP error and distinct failure stages. Android36 JUnit tests passed with zero failures.
- Adding the native dependency exposed pnpm's non-hoisted Codegen path assumption. The app Gradle extension now resolves RN's exact Codegen directory through Node and shares it with native libraries. Autolinking generated `SafeAreaContextPackage`; external CMake builds passed for both arm64-v8a/x86_64 **before final APK packaging**.
- Added a test-only Node/OpenSSL peer against the real Rust `serve` function. Explicitly executed `native_openssl_client_checks_consent_video_input_and_replay`: verified TLS1.3 and independently equal exporter codes; rejected input before local consent; selected the actual primary monitor after a local test grant; received a real404×720 JPEG with matching JPEG SOF dimensions; dispatched one guarded Win32 zero-delta mouse event without clicking/moving the cursor; disabled video; rejected replay and ended revoked. Passed in1.14s. This tests production transport/capture/input code without adding a production approval endpoint or weakening subnet/TLS gates.
- Host102 default tests +1 doctest passed (two interactive tests remain opt-in; the new OpenSSL acceptance was run explicitly). Host Clippy `-D warnings` passed. No server production behavior changed in this repair; `socket_tests` is compiled only under cfg(test).
- Only after these implementation gates passed, built APK0.1.3-alpha in3m. `lintVitalAlpha`, APK signature verification, ZIP16KB alignment and all24 native-library ELF16KB checks passed. Packagecom.zoomouse.mobile, versionCode4, targetSDK36, arm64-v8a/x86_64. Signing certificate independently matched APK0.1.2 for in-place installation.
- Windows LAN-fix ZIP contains the unchanged known server EXE, required DLLs, licenses, setup/protocol documents and both repair launcher/script. Independently hashed its EXE stream and matched the original binary. Original APK0.1.2 and Windows alpha ZIP were preserved. No commit or destructive operation.

## Final artifacts

- `dist/alpha/Zoomouse-client-0.1.3-alpha.apk`: SHA256 `28ec39097df7b7066362796add2634691a8e39bc93dfc36699347968f6edfb5b`.
- `dist/Zoomouse-Windows-0.1.2-lanfix.zip`: SHA256 `dc6a83133910916788c6f15617dc053258a24a515fc4b1b87de1f37fd83cd846`.
- Unchanged server EXE: SHA256 `b9cdfbd2dede2d77c62ca265acfe29b32765b3d6260d9042ce5c9b669fe04d5c`, left running at192.168.1.19:53337.

Physical phone/router discovery and actual Android bar placement await the user's manual installation/acceptance, as requested. Neither the loopback protocol test nor source tests prove off-device LAN reachability or Samsung's rendered layout. A concrete post-install feedback question was sent with the final artifact links.
