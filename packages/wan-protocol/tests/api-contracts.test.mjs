import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  WAN_VERSION,
  isAuthResponse,
  isDeviceRecord,
  isEntitlementSnapshot,
  isEntitlementWanActive,
  isIceServerConfig,
  isRelayWireMessage,
  isUserProfile,
  isWanSessionCreateResponse,
  isWanSessionRecord
} from "../src/index.ts";

const ID_A = "usr_1234567890abcdef";
const ID_B = "dev_1234567890abcdef";
const ID_C = "dev_fedcba0987654321";
const ID_S = "ses_1234567890abcdef";
const ID_T = "bnd_1234567890abcdef";
const ID_F = "frm_1234567890abcdef";
const NOW = 1_770_000_000_000;

describe("@zoomouse/wan-protocol api-contracts", () => {
  it("validates UserProfile and rejects invalid shapes", () => {
    const valid = {
      id: ID_A,
      email: "owner@zoomouse.com",
      displayName: "Zoomouse Owner",
      createdAtMs: NOW
    };
    assert.equal(isUserProfile(valid), true);
    assert.equal(isUserProfile({ ...valid, email: "not-an-email" }), false);
    assert.equal(isUserProfile({ ...valid, extra: 1 }), false);
  });

  it("validates EntitlementSnapshot and enforces Pro + active state + unexpired check", () => {
    const proActive = {
      accountId: ID_A,
      plan: "pro",
      state: "active",
      provider: "web",
      verifiedAtMs: NOW,
      expiresAtMs: NOW + 86_400_000,
      wanEnabled: true
    };
    const freePlan = {
      accountId: ID_A,
      plan: "free",
      state: "expired",
      provider: "none",
      verifiedAtMs: NOW,
      expiresAtMs: 0,
      wanEnabled: false
    };
    const expiredPro = {
      ...proActive,
      expiresAtMs: NOW - 1
    };
    const canceledUnexpired = {
      ...proActive,
      state: "canceled-unexpired"
    };

    assert.equal(isEntitlementSnapshot(proActive), true);
    assert.equal(isEntitlementSnapshot(freePlan), true);
    assert.equal(isEntitlementWanActive(proActive, NOW), true);
    assert.equal(isEntitlementWanActive(canceledUnexpired, NOW), true);
    assert.equal(isEntitlementWanActive(freePlan, NOW), false);
    assert.equal(isEntitlementWanActive(expiredPro, NOW), false);
    assert.equal(isEntitlementSnapshot({ ...proActive, plan: "enterprise" }), false);
  });

  it("validates DeviceRecord and WanSessionRecord", () => {
    const device = {
      id: ID_B,
      accountId: ID_A,
      name: "APHANTASIA-PC",
      role: "host",
      platform: "windows",
      publicKeyFingerprint: "sha256:abcdef0123456789",
      online: true,
      lastSeenAtMs: NOW,
      createdAtMs: NOW - 1000,
      revokedAtMs: null
    };
    assert.equal(isDeviceRecord(device), true);
    assert.equal(isDeviceRecord({ ...device, revokedAtMs: NOW }), true);
    assert.equal(isDeviceRecord({ ...device, platform: "ios" }), false);

    const session = {
      sessionId: ID_S,
      accountId: ID_A,
      hostDeviceId: ID_B,
      controllerDeviceId: ID_C,
      transportBindingId: ID_T,
      state: "active",
      createdAtMs: NOW,
      expiresAtMs: NOW + 3_600_000
    };
    assert.equal(isWanSessionRecord(session), true);
    assert.equal(isWanSessionRecord({ ...session, controllerDeviceId: ID_B }), false);
  });

  it("validates AuthResponse, IceServerConfig, and WanSessionCreateResponse", () => {
    const auth = {
      user: {
        id: ID_A,
        email: "dev@zoomouse.com",
        displayName: "Dev",
        createdAtMs: NOW
      },
      accessToken: "header.payload.signature",
      refreshToken: "refresh_token_secret_value",
      expiresAtMs: NOW + 900_000,
      entitlement: {
        accountId: ID_A,
        plan: "pro",
        state: "active",
        provider: "startup_preview",
        verifiedAtMs: NOW,
        expiresAtMs: NOW + 86_400_000,
        wanEnabled: true
      }
    };
    assert.equal(isAuthResponse(auth), true);
    assert.equal(isAuthResponse({ ...auth, accessToken: "" }), false);

    const stun = { urls: "stun:stun.cloudflare.com:3478" };
    const turn = {
      urls: ["turn:turn.cloudflare.com:3478?transport=udp"],
      username: "user1",
      credential: "cred1"
    };
    assert.equal(isIceServerConfig(stun), true);
    assert.equal(isIceServerConfig(turn), true);
    assert.equal(isIceServerConfig({ urls: [] }), false);

    const createResp = {
      sessionId: ID_S,
      transportBindingId: ID_T,
      wsUrl: `wss://zoomouse-api.electrocicla.workers.dev/api/wan/relay/${ID_S}`,
      expiresAtMs: NOW + 3_600_000,
      iceServers: [stun, turn]
    };
    assert.equal(isWanSessionCreateResponse(createResp), true);
    assert.equal(isWanSessionCreateResponse({ ...createResp, wsUrl: "https://not-ws.example" }), false);
  });

  it("validates all RelayWireMessage variants and rejects malformed frames", () => {
    const signalMsg = {
      type: "signal",
      envelope: {
        version: WAN_VERSION,
        accountId: ID_A,
        sessionId: ID_S,
        transportBindingId: ID_T,
        fromDeviceId: ID_C,
        toDeviceId: ID_B,
        sequence: 1,
        timestampMs: NOW,
        payload: { type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n" }
      }
    };
    const pingMsg = { type: "ping", timestampMs: NOW };
    const pongMsg = { type: "pong", timestampMs: NOW };
    const relayFrame = {
      type: "relay-frame",
      frameId: ID_F,
      fromDeviceId: ID_C,
      toDeviceId: ID_B,
      payloadBase64: "ZW5jcnlwdGVkLWZyYW1l",
      timestampMs: NOW
    };
    const peerStatus = {
      type: "peer-status",
      deviceId: ID_B,
      role: "host",
      online: true,
      timestampMs: NOW
    };
    const revoked = { type: "revoked", reason: "entitlement_expired", timestampMs: NOW };
    const error = { type: "error", code: "replay", message: "Duplicate sequence number" };

    assert.equal(isRelayWireMessage(signalMsg), true);
    assert.equal(isRelayWireMessage(pingMsg), true);
    assert.equal(isRelayWireMessage(pongMsg), true);
    assert.equal(isRelayWireMessage(relayFrame), true);
    assert.equal(isRelayWireMessage(peerStatus), true);
    assert.equal(isRelayWireMessage(revoked), true);
    assert.equal(isRelayWireMessage(error), true);

    assert.equal(isRelayWireMessage({ type: "relay-frame", frameId: ID_F, fromDeviceId: ID_B, toDeviceId: ID_B, payloadBase64: "AA==", timestampMs: NOW }), false);
    assert.equal(isRelayWireMessage({ type: "unknown" }), false);
  });
});
