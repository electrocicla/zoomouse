# LAN protocol4 — remembered pairing and full control

Delivery: Android/Windows0.2.2 (wire-compatible with0.2.0). Both endpoints require protocol4. Package versions and wall-clock dates are not authentication inputs. The v3 contract is historical. TCP53337 binds one OS-observed private physical IPv4 interface. Android binds to its same-link Wi-Fi/Ethernet network; route or desktop changes close the session.

## Discovery and framing

mDNS `_zoomouse._tcp.local.` advertises TXT `version=4`. UDP53338 accepts `ZOOMOUSE_DISCOVER_V4|` plus32lowercase hex nonce characters; JSON response contains `version:4`, matching `nonce`, `name`, `host`, `port`. The phone checks source IP/subnet and advertised host. Discovery locates devices without authenticating them. Manual private IP/port remains available. Scans last10seconds; Windows accepts at most8valid probes/second.

TLS1.3 uses a fresh self-signed EC P256 candidate with the exact destination IP SAN. Android checks signature, strength, non-CA shape and a well-formed validity interval without comparing dates to the wall clock. Android12+ uses the public system exporter API; Android10/11 uses Conscrypt. Initial candidates require independent comparison and local consent. This LAN pairing policy does not apply to Web-PKI.

JSON records have a two-byte big-endian byte length,1–4096bytes. Unknown fields, invalid keys, nonfinite/out-of-range values and replayed/noncontiguous sequences fail closed. Valid internal TLS messages, including fragmented KeyUpdate, are accepted while pending; application input is rejected until approval.

## Pairing and reconnection

After TLS the server sends `{version:4,phase:"candidate",hostId}`. Host/device IDs are random128-bit values encoded as32lowercase hex characters. Android sends `{version:4,name,deviceId,proof?}`. No credential crosses JavaScript.

Each side exports32bytes with `EXPORTER-ZOOMOUSE-PAIRING-V3`, no context; this existing label remains stable intentionally. The first6bytes form the48-bit code `AB12-CD34-EF56`. Android rejects a different server-reported code. First pairing requires the phone user's comparison confirmation and Windows native approval. The native dialog grants mouse, keyboard and cursor-following viewport across the connected display set. Its checked-by-default remember checkbox allows future verified reconnection. Tray approval is one-shot. Renderer IPC can open a dialog or revoke, but cannot grant.

Approval lasts180seconds on monotonic clocks; Android allows185seconds for delivery. Stale/disconnected reviews close automatically. Android sends no application messages while Windows is pending. After Windows approves, a phone awaiting its own comparison sends only ping heartbeats and accepts no pixels.

On remembered grant Windows generates a random256-bit token, delivered only in the initial approved reply over that compared TLS stream. Android saves it only after its own comparison. Windows uses current-user DPAPI; Android uses AES256-GCM with an Android Keystore key and app-private preferences. Stores retain at most16devices/hosts. Tokens are absent from discovery, logs and React IPC.

For reconnection export32bytes with `EXPORTER-ZOOMOUSE-TRUST-V4`, no context. Client proof is HMAC-SHA256(token, UTF8(`ZOOMOUSE-TRUST-V4|client|hostId|deviceId|`) || exporter). Windows verifies it and returns the corresponding `server` proof. Android verifies that before automatic connection. Direction separation prevents reflection and fresh exporter binding prevents cross-channel replay. New ephemeral certificates do not need reapproval. Wrong/unknown proofs are rejected. An IP presenting a different remembered identity requires explicit forgetting. LAN membership alone grants no control.

Pending and initial approved replies contain `version`, `phase`, random session `id`, `code`, video metadata, `hostId`, `trusted`, `serverProof`, `rememberToken`, `approvalSeconds`. Pending contains any server proof and no token. Initial approved contains a new token only for remembered enrollment. Later acknowledgments contain no credential. Forget closes current control and clears records. Windows serializes revocation and final automatic admission under one lock; Android fences saving against the current locally confirmed session so late callbacks cannot restore forgotten trust.

## Commands and input

Client records contain `{version:4,sequence,command}`, contiguous positive sequence, at most90messages/second. Every event rechecks existing consent, peer identity, expiry and the interactive OS desktop. Since0.2.2, valid live activity renews a rolling ten-minute grant window; renewal cannot create, resurrect or replace consent. The native desktop watcher still revokes on Windows lock, changed topology or explicit Stop. Transport inactivity is bounded to60seconds, while initial TLS/hello deadlines remain5seconds. A separate native watchdog releases held keys/buttons after5seconds without an authenticated frame while preserving the connection and network sequence. Android heartbeats run every5seconds in background (held inputs are released on Activity pause); command acknowledgments have a60second deadline.

| Command | Fields and bounds |
|---|---|
| move | finite dx/dy, absolute maximum8192 |
| scroll | finite dx/dy, absolute maximum2000; dx defaults0 |
| click/doubleClick | button left/right/middle; preserves a held button |
| button | button, pressed; idempotent held transition |
| key | strict DOM-style code, pressed; idempotent held transition |
| text | per-message maximum512UTF-16units, no controls except newline/tab; no total editor/transfer limit |
| hotkey |1–5 unique keys; modifiers first, nonmodifier target last; preserves held keys |
| releaseAll | releases remote held inputs without ending the session |
| follow | boolean enabled; defaults true |
| panView | normalized crop dx/dy, finite absolute maximum2; enables manual navigation |
| viewport | even width/height64–720, zoom1/2/4, enabled |
| ping/disconnect | no fields |

Keys: KeyA–KeyZ, Digit0–Digit9, F1–F12, Escape/Enter/Tab/Space/Backspace/Delete/Insert, arrows/Home/End/PageUp/PageDown, CapsLock and left/right Shift/Control/Alt/Meta. Native extended flags apply on both down/up. Unicode events retain conservative release debt after a failure. Native state tracks held keys/buttons and attempts release on disconnect, overflow, lock, failure, emergency stop, quit and drop. No arbitrary process/shell command exists.

## Viewport

Acknowledgments include frameLength, width, height, cursorX/Y; exactly frameLength JPEG bytes follow. Maximum512KiB, even dimensions64–720. No-video metadata is zero/null. In0.2.1 the grant snapshots the connected display set (up to16), rechecked before and after capture. Follow selects the display containing the physical OS cursor, including negative origins, different DPI and portrait displays. Only one crop is captured per frame; there is no combined-desktop allocation. Projection resets its source-local center on a monitor transition. Crop preserves aspect and stays within that monitor. Manual pan keeps fractional motion, clamps at edges and pins its current display; follow restores automatic selection. A changed topology ends the session and requires reconnection, preventing a remote viewport request from introducing an unobserved source. Protocol4 framing and stored pairing credentials are unchanged.

GDI scales the crop; JPEG targets about10fps at quality65. Android decodes bounded images off the UI thread and retains one latest native frame. Pixels never cross JavaScript as base64. Leaving Control stops video and releases held input; returning restores follow. The keyboard modal respects native safe areas and soft-keyboard resizing.

## Android background ownership and long text (0.2.2)

An explicitly requested connection starts a private `connectedDevice` foreground service while the Activity is visible. It has a persistent notification/Stop action, no boot receiver and no sticky restart. The existing multicast permission satisfies the connected-device prerequisite. A partial CPU wake lock is acquired with a2minute timeout and renewed once a minute only while that service registration is current; teardown cancels renewal and releases it. Notification permission is requested once per UI lifetime on Android13+; denial does not block the service.

Activity pause clears rendered pixels and queues release-all/video-disable without closing TCP. Resume restores the requested viewport. New pointer/key input requires visible Android UI; already-requested text is an explicit operation that can finish in background. Task removal, explicit Stop, transport destruction and Windows revocation close the connection and cancel pending text. There is no reconnect loop that overrides a Windows Stop.

Long text is retained as one draft and lazily sliced into at most512UTF-16unit messages, without splitting surrogate pairs. Only one text chunk is in flight; its acknowledgment advances progress. Per-connection pacing allows at most4chunks/second, respecting the native5text-events/second policy even across consecutive transfers. No total length cap or eager list of chunks exists. CRLF/CR normalize to LF. The editor clears only after complete acknowledgment. Cancellation/failure retains the draft and reports the acknowledged prefix plus possible partial last chunk; uncertain input is never automatically replayed.

References: [connected-device service requirements](https://developer.android.com/develop/background-work/services/fgs/service-types#connected-device), [wake-lock lifecycle](https://developer.android.com/develop/background-work/background-tasks/awake/wakelock). OEM process termination, Doze and physical phone power-policy behavior require on-device acceptance; local JVM/native tests do not prove them.

## Verification and limits

Local tests cover independent Conscrypt/OpenSSL peers, certificate date variants, comparison, enrollment, fresh-certificate reconnect, forgetting/rejection, TLS control traffic, JPEG dimensions, bounded pan, held-input cleanup and replay rejection. Physical phone/router/ergonomic acceptance remains separate.

References: [TLS exporters](https://www.rfc-editor.org/rfc/rfc8446#section-7.5), [Android Keystore GCM](https://developer.android.com/reference/kotlin/android/security/keystore/KeyGenParameterSpec), [SendInput integrity limits](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput), [extended key flags](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-keybdinput).

Display enumeration: [EnumDisplayMonitors](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-enumdisplaymonitors), [virtual-screen monitor bounds](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-monitorinfo).
