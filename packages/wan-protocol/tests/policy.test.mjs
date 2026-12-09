import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateConnection, evaluateSignal, WAN_LIMITS } from "../src/index.ts";

const now = 1_000_000;
const binding = {
  accountId: "account_A_0000001", sessionId: "session_A_0000001",
  controllerDeviceId: "controller_000001", hostDeviceId: "host_device_00001",
  transportBindingId: "transport_0000001"
};
function evidence() {
  const proof = { accountId: binding.accountId, sessionId: binding.sessionId, transportBindingId: binding.transportBindingId,
    enrolled: true, revoked: false, proofVerified: true, verifiedAtMs: now - 100, expiresAtMs: now + 120_000 };
  return {
    binding: { ...binding }, account: { accountId: binding.accountId, authenticated: true, revoked: false, expiresAtMs: now + 120_000 },
    entitlement: { accountId: binding.accountId, state: "active", verifiedAtMs: now - 50, expiresAtMs: now + 120_000 },
    controller: { ...proof, deviceId: binding.controllerDeviceId, role: "controller" },
    host: { ...proof, deviceId: binding.hostDeviceId, role: "host" },
    localGrant: { ...binding, scope: "wan", permission: "remote-input", generation: 7, issuedAtMs: now - 10,
      expiresAtMs: now + 120_000, revoked: false },
    currentGrantGeneration: 7, connected: true, interactiveDesktop: true
  };
}
function deny(mutate, reason) {
  const value = evidence();
  mutate(value);
  assert.deepEqual(evaluateConnection("wan", value, now), { kind: "wan-denied", reason });
}

test("offline LAN delegates to existing local authority, never cloud identity", () => {
  for (const value of [undefined, null, {}, evidence()]) {
    assert.deepEqual(evaluateConnection("lan", value, undefined), { kind: "lan-local-policy-required" });
  }
  assert.deepEqual(evaluateConnection("other", evidence(), now), { kind: "wan-denied", reason: "invalid_mode" });
});
test("only active, grace or canceled-unexpired are eligible within fresh expiry", () => {
  for (const state of ["active", "grace", "canceled-unexpired"]) {
    const value = evidence(); value.entitlement.state = state;
    assert.deepEqual(evaluateConnection("wan", value, now),
      { kind: "wan-eligible", permission: "remote-input", validUntilMs: now + WAN_LIMITS.maxDeviceProofAgeMs - 100 });
  }
  for (const state of ["pending", "hold", "paused", "expired", "revoked", "refunded", "unknown"]) {
    deny(value => { value.entitlement.state = state; }, "subscription_ineligible");
  }
  deny(value => { value.entitlement.state = "premium"; }, "invalid_evidence");
});
test("expiry and freshness fail closed at exact bounds", () => {
  deny(v => { v.entitlement.expiresAtMs = now; }, "subscription_expired");
  deny(v => { v.entitlement.verifiedAtMs = now - WAN_LIMITS.maxEntitlementAgeMs; }, "subscription_stale");
  deny(v => { v.entitlement.verifiedAtMs = now + 1; }, "subscription_stale");
  deny(v => { v.controller.expiresAtMs = now; }, "device_proof_stale");
  deny(v => { v.host.verifiedAtMs = now - WAN_LIMITS.maxDeviceProofAgeMs; }, "device_proof_stale");
  deny(v => { v.account.expiresAtMs = now; }, "account_unauthenticated");
  const v = evidence(); v.entitlement.expiresAtMs = now + 1;
  assert.equal(evaluateConnection("wan", v, now).validUntilMs, now + 1);
});
test("unauthenticated and cross-account evidence cannot unlock WAN", () => {
  deny(v => { v.account.authenticated = false; }, "account_unauthenticated");
  deny(v => { v.account.revoked = true; }, "account_unauthenticated");
  deny(v => { v.account.accountId = "account_B_0000001"; }, "account_mismatch");
  deny(v => { v.entitlement.accountId = "account_B_0000001"; }, "account_mismatch");
  deny(v => { v.controller.accountId = "account_B_0000001"; }, "device_binding_mismatch");
  deny(v => { v.host.sessionId = "session_B_0000001"; }, "device_binding_mismatch");
  deny(v => { v.controller.transportBindingId = "transport_0000002"; }, "device_binding_mismatch");
  deny(v => { v.host.role = "controller"; }, "device_binding_mismatch");
  deny(v => { v.binding.hostDeviceId = v.binding.controllerDeviceId; }, "device_binding_mismatch");
  for (const role of ["controller", "host"]) {
    deny(v => { v[role].enrolled = false; }, "device_untrusted");
    deny(v => { v[role].revoked = true; }, "device_untrusted");
    deny(v => { v[role].proofVerified = false; }, "device_untrusted");
  }
});
test("separate native grant and current desktop remain authoritative", () => {
  deny(v => { v.localGrant.scope = "lan"; }, "invalid_evidence");
  deny(v => { v.localGrant.sessionId = "session_B_0000001"; }, "local_grant_mismatch");
  deny(v => { v.localGrant.generation += 1; }, "local_grant_mismatch");
  deny(v => { v.localGrant.permission = "denied"; }, "local_grant_denied");
  deny(v => { v.localGrant.revoked = true; }, "local_grant_denied");
  deny(v => { v.localGrant.expiresAtMs = now; }, "local_grant_expired");
  deny(v => { v.localGrant.issuedAtMs = now + 1; }, "local_grant_expired");
  deny(v => { v.localGrant.expiresAtMs = now + WAN_LIMITS.maxLocalGrantMs; }, "local_grant_expired");
  deny(v => { v.connected = false; }, "host_unavailable");
  deny(v => { v.interactiveDesktop = false; }, "host_unavailable");
  const v = evidence(); v.localGrant.permission = "view-only";
  assert.equal(evaluateConnection("wan", v, now).permission, "view-only");
});
test("malformed evidence, unsafe clock and client flags rejected", () => {
  for (const value of [null, { pro: true }, { ...evidence(), extra: true }, { ...evidence(), localGrant: undefined },
    { ...evidence(), entitlement: { ...evidence().entitlement, verifiedAtMs: Infinity } },
    { ...evidence(), entitlement: Object.create(evidence().entitlement) }]) {
    assert.deepEqual(evaluateConnection("wan", value, now), { kind: "wan-denied", reason: "invalid_evidence" });
  }
  const malicious = evidence();
  Object.defineProperty(malicious, "account", { get() { throw new Error("getter"); }, enumerable: true });
  assert.deepEqual(evaluateConnection("wan", malicious, now), { kind: "wan-denied", reason: "invalid_evidence" });
  for (const value of [NaN, -1, 0.1, "1", Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(evaluateConnection("wan", evidence(), value), { kind: "wan-denied", reason: "invalid_clock" });
  }
});
const route = {
  accountId: binding.accountId, sessionId: binding.sessionId, transportBindingId: binding.transportBindingId,
  fromDeviceId: binding.controllerDeviceId, toDeviceId: binding.hostDeviceId, highestSequence: 0, validUntilMs: now + 100
};
const frame = {
  version: 1, accountId: route.accountId, sessionId: route.sessionId, transportBindingId: route.transportBindingId,
  fromDeviceId: route.fromDeviceId, toDeviceId: route.toDeviceId,
  timestampMs: now, sequence: 1, payload: { type: "offer", sdp: "v=0\r\n" }
};
function signal(patch, r = route) { return evaluateSignal(JSON.stringify({ ...frame, ...patch }), r, now); }
test("signaling requires admitted directional route and bounded monotonic sequence", () => {
  const accepted = signal({});
  assert.equal(accepted.ok, true);
  assert.equal(accepted.nextHighestSequence, 1);
  assert.deepEqual(signal({}, { ...route, highestSequence: 1 }), { ok: false, reason: "replay" });
  assert.deepEqual(signal({ sequence: 2 }), { ok: false, reason: "sequence_gap" });
  assert.deepEqual(signal({ sequence: 66 }, { ...route, highestSequence: 1 }), { ok: false, reason: "sequence_gap" });
  assert.equal(signal({ sequence: 2 }, { ...route, highestSequence: 1 }).ok, true);
  for (const key of ["accountId", "sessionId", "transportBindingId", "fromDeviceId", "toDeviceId"]) {
    assert.deepEqual(signal({ [key]: "other_id_00000001" }), { ok: false, reason: "wrong_binding" });
  }
});
test("signal expiration, time skew, malformed fields and UTF-8 bounds", () => {
  assert.deepEqual(signal({}, { ...route, validUntilMs: now }), { ok: false, reason: "route_expired" });
  assert.deepEqual(signal({ timestampMs: now - WAN_LIMITS.maxSignalAgeMs - 1 }), { ok: false, reason: "stale_signal" });
  assert.deepEqual(signal({ timestampMs: now + WAN_LIMITS.maxSignalFutureSkewMs + 1 }), { ok: false, reason: "future_signal" });
  for (const patch of [{ extra: true }, { version: 2 }, { sequence: 0 },
    { payload: { type: "ice", candidate: "candidate", sdpMid: null, sdpMLineIndex: null } },
    { payload: { type: "hangup", extra: true } }, { payload: { type: "offer", sdp: "x".repeat(WAN_LIMITS.maxSdpChars + 1) } }]) {
    assert.deepEqual(signal(patch), { ok: false, reason: "invalid_frame" });
  }
  assert.deepEqual(signal({ payload: { type: "offer", sdp: "界".repeat(30_000) } }), { ok: false, reason: "frame_too_large" });
  assert.deepEqual(evaluateSignal("{", route, now), { ok: false, reason: "invalid_frame" });
  assert.equal(signal({ payload: { type: "ice", candidate: "candidate", sdpMid: "0", sdpMLineIndex: null } }).ok, true);
  assert.equal(signal({ payload: { type: "hangup" } }).ok, true);
});
