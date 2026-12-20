import assert from "node:assert/strict";
import test from "node:test";
import {
  clearPersistedWanState,
  createWanClient,
  DEFAULT_CLOUD_API_URL,
  loadPersistedWanState,
  normalizePairingCode,
  parseEnrolledHostDevice,
  parseRemoteWanSessionList,
  parseWindowsWanEntitlement,
  parseWindowsWanSession,
  savePersistedWanState,
  WanApiError,
} from "./src/wan-client.ts";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

const sampleSession = {
  accessToken: "zm_tok_abc123",
  userId: "usr_01",
  email: "owner@zoomouse.app",
  expiresAt: "2026-12-31T00:00:00Z",
};

const sampleEntitlement = {
  plan: "pro",
  active: true,
  status: "active",
  currentPeriodEnd: "2027-01-16T00:00:00Z",
  maxHosts: 5,
};

const sampleHost = {
  id: "dev_win_01",
  name: "APHANTASIA-PC",
  role: "host",
  platform: "windows",
  status: "online",
  createdAt: "2026-12-16T20:00:00Z",
  lastSeenAt: "2026-12-16T20:55:00Z",
};

test("strict validators accept valid session, entitlement, host device, and active sessions", () => {
  assert.deepEqual(parseWindowsWanSession(sampleSession), sampleSession);
  assert.deepEqual(
    parseWindowsWanSession({
      token: "zm_tok_nested",
      user: { id: "usr_02", email: "nested@zoomouse.app" },
    }),
    {
      accessToken: "zm_tok_nested",
      userId: "usr_02",
      email: "nested@zoomouse.app",
      expiresAt: null,
    },
  );
  assert.deepEqual(parseWindowsWanEntitlement(sampleEntitlement), sampleEntitlement);
  assert.deepEqual(parseEnrolledHostDevice({ device: sampleHost }), sampleHost);
  assert.deepEqual(
    parseRemoteWanSessionList({
      sessions: [
        {
          id: "sess_01",
          hostDeviceId: "dev_win_01",
          controllerName: "Galaxy S25",
          status: "active",
          createdAt: "2026-12-16T20:50:00Z",
          expiresAt: null,
        },
      ],
    }),
    [
      {
        id: "sess_01",
        hostDeviceId: "dev_win_01",
        controllerName: "Galaxy S25",
        status: "active",
        createdAt: "2026-12-16T20:50:00Z",
        expiresAt: null,
      },
    ],
  );
  assert.equal(normalizePairingCode(" ab-12c9 "), "AB12C9");
});

test("strict validators reject malformed payloads and invalid pairing codes", () => {
  for (const invalid of [
    null,
    [],
    { accessToken: "", userId: "u1", email: "a@b.c" },
    { accessToken: "tok", userId: 123, email: "a@b.c" },
  ]) {
    assert.throws(() => parseWindowsWanSession(invalid));
  }

  for (const invalid of [
    null,
    { ...sampleEntitlement, plan: "enterprise" },
    { ...sampleEntitlement, active: "yes" },
    { ...sampleEntitlement, maxHosts: -1 },
    { ...sampleEntitlement, status: "unknown" },
  ]) {
    assert.throws(() => parseWindowsWanEntitlement(invalid));
  }

  for (const invalid of [
    null,
    { ...sampleHost, role: "admin" },
    { ...sampleHost, platform: "ios" },
    { ...sampleHost, status: "deleted" },
    { ...sampleHost, id: "" },
  ]) {
    assert.throws(() => parseEnrolledHostDevice(invalid));
  }

  for (const badCode of ["", "12345", "1234567", "AB12$!"]) {
    assert.throws(() => normalizePairingCode(badCode));
  }
});

test("client performs login, fetchMe, direct enrollment, pairing-code linking, active sessions, and revoke", async () => {
  const calls = [];
  const client = createWanClient({
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      calls.push({ url, method: init.method ?? "GET", headers: init.headers, body: init.body });
      if (url === `${DEFAULT_CLOUD_API_URL}/api/auth/login`) {
        return jsonResponse(sampleSession);
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/auth/me`) {
        return jsonResponse({
          user: { id: "usr_01", email: "owner@zoomouse.app" },
          entitlement: sampleEntitlement,
        });
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/devices`) {
        return jsonResponse({ devices: [sampleHost] });
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/devices/enroll`) {
        return jsonResponse({ device: sampleHost }, 201);
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/devices/pair-with-code`) {
        return jsonResponse({ device: { ...sampleHost, id: "dev_win_paired" } }, 201);
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/wan/sessions`) {
        return jsonResponse({ sessions: [] });
      }
      if (url === `${DEFAULT_CLOUD_API_URL}/api/devices/dev_win_01`) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: { code: "not_found", message: "Not found" } }, 404);
    },
  });

  const session = await client.login("owner@zoomouse.app", "secret-pass");
  assert.equal(session.accessToken, "zm_tok_abc123");

  const account = await client.fetchMe(session.accessToken);
  assert.equal(account.entitlement.plan, "pro");
  assert.equal(account.devices.length, 1);

  const enrolled = await client.enrollHostDevice(session.accessToken, "APHANTASIA-PC");
  assert.equal(enrolled.id, "dev_win_01");
  assert.equal(enrolled.platform, "windows");
  assert.equal(enrolled.role, "host");

  const paired = await client.pairHostWithCode(session.accessToken, "ab12cd", "APHANTASIA-PC");
  assert.equal(paired.id, "dev_win_paired");
  const pairCall = calls.find((entry) => entry.url.endsWith("/api/devices/pair-with-code"));
  assert.ok(pairCall);
  const parsedPairBody = JSON.parse(String(pairCall.body));
  assert.equal(parsedPairBody.code, "AB12CD");
  assert.equal(parsedPairBody.name, "APHANTASIA-PC");
  assert.equal(parsedPairBody.controllerName, "APHANTASIA-PC");
  assert.equal(parsedPairBody.role, "host");
  assert.equal(parsedPairBody.platform, "windows");
  assert.match(parsedPairBody.publicKeyFingerprint, /^win-host-/);

  const sessions = await client.listActiveSessions(session.accessToken);
  assert.deepEqual(sessions, []);

  await client.revokeDevice(session.accessToken, "dev_win_01");
  const revokeCall = calls.find((entry) => entry.url.endsWith("/api/devices/dev_win_01"));
  assert.equal(revokeCall?.method, "DELETE");
});

test("client surfaces structured WanApiError on HTTP errors and network failures", async () => {
  const authFailClient = createWanClient({
    fetchImpl: async () =>
      jsonResponse(
        { error: { code: "invalid_credentials", message: "Credenciales inválidas" } },
        401,
      ),
  });

  await assert.rejects(
    () => authFailClient.login("owner@zoomouse.app", "wrong"),
    (error) => {
      assert.ok(error instanceof WanApiError);
      assert.equal(error.status, 401);
      assert.equal(error.code, "invalid_credentials");
      assert.equal(error.message, "Credenciales inválidas");
      return true;
    },
  );

  const offlineClient = createWanClient({
    fetchImpl: async () => {
      throw new Error("socket hang up");
    },
  });

  await assert.rejects(
    () => offlineClient.fetchMe("zm_tok_abc123"),
    (error) => {
      assert.ok(error instanceof WanApiError);
      assert.equal(error.status, 0);
      assert.equal(error.code, "network_error");
      return true;
    },
  );
});

test("localStorage persistence saves, loads, recovers from corrupt JSON, and clears cleanly", () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadPersistedWanState(storage), { session: null, hostDevice: null });

  savePersistedWanState({ session: sampleSession, hostDevice: sampleHost }, storage);
  assert.deepEqual(loadPersistedWanState(storage), {
    session: sampleSession,
    hostDevice: sampleHost,
  });

  clearPersistedWanState(storage);
  assert.deepEqual(loadPersistedWanState(storage), { session: null, hostDevice: null });

  storage.setItem("zoomouse.windows.wan.v1", "{not-valid-json");
  assert.deepEqual(loadPersistedWanState(storage), { session: null, hostDevice: null });
});
