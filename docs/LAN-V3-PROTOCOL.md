# LAN protocol v3 — IP/port and approved viewport

Both applications must be 0.1.2 or newer. v3 is intentionally incompatible with the old v2 pairing URI. TCP53337 is bound to one OS-observed physical private IPv4 interface. No control socket binds to wildcard, loopback, cellular or VPN. The Android socket explicitly owns a same-link Wi-Fi/Ethernet Network; route changes close it.

## Discovery

mDNS `_zoomouse._tcp.local.` advertises TXT `version=3` and the Windows name. A restartable Android scan lasts10seconds and displays its state, results and diagnostic. It also sends bounded broadcast probes to UDP53338 on its physical LAN. Request: ASCII `ZOOMOUSE_DISCOVER_V3|` followed by32lowercase hex nonce characters. JSON response contains `version`, the same `nonce`, `name`, `host` and `port`. Android checks the datagram source IP against the claimed host and its selected subnet. Windows accepts at most8valid probes/second from its subnet. No discovery field grants authority; mDNS failure does not prevent UDP/manual TCP operation.

## Pairing and consent

Android accepts private IP and integer port, not a URL or copied certificate fingerprint. TLS1.3 uses a fresh self-signed EC P256 certificate with the exact destination IP SAN. Candidate validation checks signature, key strength, IP, non-CA shape and a well-formed validity interval. It does not compare the ephemeral certificate's dates against the device clock: live exporter comparison and native consent authenticate the channel; leases expire using monotonic time. This candidate is **not authenticated until local comparison/consent**. This policy does not apply to Web-PKI or the historical pinned v1 path.

Release0.1.4 uses Android's system TLS provider and public `SSLSockets.exportKeyingMaterial` API on Android12/API31 and newer. Android10/11 uses Conscrypt2.10.0. Both adapters share the same extended trust manager, TLS1.3 configuration and comparison logic. Application release versions are not authentication inputs; LAN protocol3 framing remains required. TLS negotiation, hello parsing, exporter binding and code comparison report separate bounded diagnostics. Windows also records pre-session handshake failures, busy requests and rate-limit rejection instead of silently discarding them.

Both sides independently export32bytes using label `EXPORTER-ZOOMOUSE-PAIRING-V3`, absent application context. The first6bytes become12uppercase hex digits grouped `AB12-CD34-EF56` (48bits). Android computes its own value and rejects a different reported value. No peer-supplied ID or nonce influences the exporter context. Terminating TLS on an intermediary produces different comparison codes. The Windows user compares the code on the phone, then selects the exact current request from the native tray menu **Aprobar mouse y vista**. There is no renderer approval IPC or remembered trust. Each connection needs fresh approval. Pending requests expire after60seconds; approved input/capture leases last at most10minutes.

## Frames

Each JSON message has a big-endian unsigned16-bit length,1–1024bytes, with strict Rust unknown-field rejection. Hello: `{"version":3,"name":"Android …"}`. Windows replies with `version`, `phase` (`pending`, then `approved`), random128-bit `id`, comparison `code`, and video metadata described below. Android sends nothing while pending.

Approved client messages contain `version:3`, contiguous positive `sequence` and `command`. Commands: `move(dx,dy)`, `click(button=left|right)`, `scroll(dy)`, `ping`, `disconnect`, `viewport(width,height,zoom,enabled)`. Finite move deltas are bounded to8192; scroll to2000; at most90messages/second. Adjacent Android motion coalesces without crossing clicks. The host rechecks consent and the actual interactive desktop for every message.

Each approved acknowledgment includes `frameLength`, `width`, `height`, `cursorX`, `cursorY`. If length is nonzero, exactly that many JPEG bytes immediately follow the JSON. Length is at most512KiB; dimensions are even and64–720; zoom is1,2or4. Default/no-video metadata has length/dimensions0 and null cursor. No bytes or image allocation are allowed during pending approval.

The native tray action explicitly grants mouse and primary-monitor viewport capture. The source identity/physical bounds are selected locally at that action and revalidated before/after each readback. Changing monitor topology or OS desktop ends the session. The existing viewport projection follows the cursor, clamps the crop inside this fixed source and preserves output aspect. A pointer outside the approved monitor does not expand capture to another display. GDI reads only the scaled crop; JPEG encoding targets at most10frames/second at quality65. This is a functional CPU/JPEG fallback, not the planned WGC/H264 hardware path. Android decodes bounded images off the UI thread, draws them in a native view and retains one latest frame. Pixels never cross the React bridge as base64.

Switching to Connection disables streaming and clears the view. Background, disconnect, route loss, lock, expiry, emergency stop or native quit revoke the lease, close TCP and release input. Native image epochs reject late callbacks from closed sessions. Closing a Window hides the server in the tray; Quit ends it.

## Validation limits

Unit/native tests and local Windows discovery diagnostics cannot prove a phone's router, firewall or Wi-Fi isolation permits traffic. A Windows private-network firewall permission and a shared, non-isolated LAN are required. No firewall policy is changed automatically. Android hardware acceptance remains a separate check.

References: [TLS1.3 exporters](https://www.rfc-editor.org/rfc/rfc8446#section-7.5), [channel bindings](https://www.rfc-editor.org/rfc/rfc9266), [Conscrypt exporter API](https://github.com/google/conscrypt/blob/master/common/src/main/java/org/conscrypt/Conscrypt.java), [GDI crop scaling](https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-stretchblt), [DIB synchronization](https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-createdibsection).
