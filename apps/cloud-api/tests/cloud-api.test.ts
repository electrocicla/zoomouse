import {
  WAN_VERSION,
  evaluateSignal,
  isAuthResponse,
  isEntitlementSnapshot,
  isWanSessionCreateResponse,
  type SignalRoute
} from "@zoomouse/wan-protocol";
import { describe, expect, it } from "vitest";
import { createCloudApiApp } from "../src/app.ts";
import type { CloudApiEnv } from "../src/types/env.ts";

type Row = Record<string, unknown>;

class InMemoryD1State {
  public readonly users = new Map<string, Row>();
  public readonly authSessions = new Map<string, Row>();
  public readonly entitlements = new Map<string, Row>();
  public readonly devices = new Map<string, Row>();
  public readonly pairingCodes = new Map<string, Row>();
  public readonly wanSessions = new Map<string, Row>();
}

function createMockD1(state: InMemoryD1State): D1Database {
  const createStatement = (sql: string, bindings: readonly unknown[] = []): D1PreparedStatement => {
    const normalized = sql.replace(/\s+/g, " ").trim();

    const executeFirst = (): Row | null => {
      if (normalized.startsWith("SELECT * FROM users WHERE email = ?1")) {
        const email = bindings[0];
        for (const row of state.users.values()) {
          if (row.email === email && row.deleted_at_ms === null) {
            return { ...row };
          }
        }
        return null;
      }
      if (normalized.startsWith("SELECT * FROM users WHERE id = ?1")) {
        const id = bindings[0];
        const row = typeof id === "string" ? state.users.get(id) : undefined;
        return row !== undefined && row.deleted_at_ms === null ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM auth_sessions WHERE refresh_token_hash = ?1")) {
        const hash = bindings[0];
        for (const row of state.authSessions.values()) {
          if (row.refresh_token_hash === hash) {
            return { ...row };
          }
        }
        return null;
      }
      if (normalized.startsWith("SELECT * FROM entitlements WHERE account_id = ?1")) {
        const accountId = bindings[0];
        const row = typeof accountId === "string" ? state.entitlements.get(accountId) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM devices WHERE id = ?1")) {
        const id = bindings[0];
        const row = typeof id === "string" ? state.devices.get(id) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM pairing_codes WHERE code = ?1")) {
        const code = bindings[0];
        const row = typeof code === "string" ? state.pairingCodes.get(code) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM wan_sessions WHERE session_id = ?1")) {
        const sessionId = bindings[0];
        const row = typeof sessionId === "string" ? state.wanSessions.get(sessionId) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      throw new Error(`Unhandled mock D1 first(): ${normalized}`);
    };

    const executeAll = (): Row[] => {
      if (normalized.startsWith("SELECT * FROM devices WHERE account_id = ?1")) {
        const accountId = bindings[0];
        return [...state.devices.values()]
          .filter(row => row.account_id === accountId)
          .sort((a, b) => Number(b.created_at_ms) - Number(a.created_at_ms))
          .map(row => ({ ...row }));
      }
      if (normalized.startsWith("SELECT * FROM wan_sessions WHERE account_id = ?1")) {
        const accountId = bindings[0];
        return [...state.wanSessions.values()]
          .filter(row => row.account_id === accountId)
          .sort((a, b) => Number(b.created_at_ms) - Number(a.created_at_ms))
          .map(row => ({ ...row }));
      }
      if (normalized.startsWith("SELECT session_id FROM wan_sessions WHERE state = 'active' AND (host_device_id = ?1 OR controller_device_id = ?1)")) {
        const deviceId = bindings[0];
        return [...state.wanSessions.values()]
          .filter(row => row.state === "active" && (row.host_device_id === deviceId || row.controller_device_id === deviceId))
          .map(row => ({ session_id: row.session_id }));
      }
      if (normalized.startsWith("SELECT session_id FROM wan_sessions WHERE account_id = ?1 AND state = 'active'")) {
        const accountId = bindings[0];
        return [...state.wanSessions.values()]
          .filter(row => row.account_id === accountId && row.state === "active")
          .map(row => ({ session_id: row.session_id }));
      }
      throw new Error(`Unhandled mock D1 all(): ${normalized}`);
    };

    const executeRun = (): number => {
      if (normalized.startsWith("INSERT INTO users")) {
        const id = String(bindings[0]);
        state.users.set(id, {
          id,
          email: bindings[1],
          display_name: bindings[2],
          password_hash: bindings[3],
          password_salt: bindings[4],
          oidc_issuer: bindings[5],
          oidc_sub: bindings[6],
          created_at_ms: bindings[7],
          deleted_at_ms: bindings[8]
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE users SET deleted_at_ms = ?1 WHERE id = ?2")) {
        const row = state.users.get(String(bindings[1]));
        if (row !== undefined && row.deleted_at_ms === null) {
          row.deleted_at_ms = bindings[0];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("INSERT INTO auth_sessions")) {
        const id = String(bindings[0]);
        state.authSessions.set(id, {
          id,
          user_id: bindings[1],
          refresh_token_hash: bindings[2],
          expires_at_ms: bindings[3],
          revoked_at_ms: bindings[4],
          created_at_ms: bindings[5]
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE auth_sessions SET revoked_at_ms = ?1 WHERE id = ?2")) {
        const row = state.authSessions.get(String(bindings[1]));
        if (row !== undefined && row.revoked_at_ms === null) {
          row.revoked_at_ms = bindings[0];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("UPDATE auth_sessions SET revoked_at_ms = ?1 WHERE user_id = ?2")) {
        let count = 0;
        for (const row of state.authSessions.values()) {
          if (row.user_id === bindings[1] && row.revoked_at_ms === null) {
            row.revoked_at_ms = bindings[0];
            count += 1;
          }
        }
        return count;
      }
      if (normalized.startsWith("INSERT INTO entitlements")) {
        const accountId = String(bindings[0]);
        state.entitlements.set(accountId, {
          account_id: accountId,
          plan: bindings[1],
          state: bindings[2],
          provider: bindings[3],
          external_subscription_id: bindings[4],
          verified_at_ms: bindings[5],
          expires_at_ms: bindings[6],
          updated_at_ms: bindings[7]
        });
        return 1;
      }
      if (normalized.startsWith("INSERT INTO devices")) {
        const id = String(bindings[0]);
        state.devices.set(id, {
          id,
          account_id: bindings[1],
          name: bindings[2],
          role: bindings[3],
          platform: bindings[4],
          public_key_fingerprint: bindings[5],
          last_seen_at_ms: bindings[6],
          created_at_ms: bindings[7],
          revoked_at_ms: null
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE devices SET last_seen_at_ms = ?1 WHERE id = ?2")) {
        const row = state.devices.get(String(bindings[1]));
        if (row !== undefined && row.revoked_at_ms === null) {
          row.last_seen_at_ms = bindings[0];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("UPDATE devices SET revoked_at_ms = ?1 WHERE id = ?2 AND account_id = ?3")) {
        const row = state.devices.get(String(bindings[1]));
        if (row !== undefined && row.account_id === bindings[2] && row.revoked_at_ms === null) {
          row.revoked_at_ms = bindings[0];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("UPDATE devices SET revoked_at_ms = ?1 WHERE account_id = ?2")) {
        let count = 0;
        for (const row of state.devices.values()) {
          if (row.account_id === bindings[1] && row.revoked_at_ms === null) {
            row.revoked_at_ms = bindings[0];
            count += 1;
          }
        }
        return count;
      }
      if (normalized.startsWith("INSERT INTO pairing_codes")) {
        const code = String(bindings[0]);
        state.pairingCodes.set(code, {
          code,
          account_id: bindings[1],
          host_device_id: bindings[2],
          expires_at_ms: bindings[3],
          consumed_at_ms: bindings[4],
          created_at_ms: bindings[5]
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE pairing_codes SET consumed_at_ms = ?1 WHERE code = ?2")) {
        const row = state.pairingCodes.get(String(bindings[1]));
        const nowVal = Number(bindings[0]);
        if (row !== undefined && row.consumed_at_ms === null && Number(row.expires_at_ms) > nowVal) {
          row.consumed_at_ms = nowVal;
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("INSERT INTO wan_sessions")) {
        const sessionId = String(bindings[0]);
        state.wanSessions.set(sessionId, {
          session_id: sessionId,
          account_id: bindings[1],
          host_device_id: bindings[2],
          controller_device_id: bindings[3],
          transport_binding_id: bindings[4],
          state: bindings[5],
          created_at_ms: bindings[6],
          expires_at_ms: bindings[7],
          closed_at_ms: null
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE wan_sessions SET state = ?1, closed_at_ms = ?2 WHERE session_id = ?3 AND account_id = ?4")) {
        const row = state.wanSessions.get(String(bindings[2]));
        if (row !== undefined && row.account_id === bindings[3] && row.state === "active") {
          row.state = bindings[0];
          row.closed_at_ms = bindings[1];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("UPDATE wan_sessions SET state = 'revoked', closed_at_ms = ?1 WHERE state = 'active' AND (host_device_id = ?2 OR controller_device_id = ?2)")) {
        let count = 0;
        for (const row of state.wanSessions.values()) {
          if (row.state === "active" && (row.host_device_id === bindings[1] || row.controller_device_id === bindings[1])) {
            row.state = "revoked";
            row.closed_at_ms = bindings[0];
            count += 1;
          }
        }
        return count;
      }
      if (normalized.startsWith("UPDATE wan_sessions SET state = 'revoked', closed_at_ms = ?1 WHERE account_id = ?2 AND state = 'active'")) {
        let count = 0;
        for (const row of state.wanSessions.values()) {
          if (row.account_id === bindings[1] && row.state === "active") {
            row.state = "revoked";
            row.closed_at_ms = bindings[0];
            count += 1;
          }
        }
        return count;
      }
      throw new Error(`Unhandled mock D1 run(): ${normalized}`);
    };

    const stmt = {
      bind: (...values: unknown[]) => createStatement(sql, values),
      first: async <T = Row>() => executeFirst() as T | null,
      all: async <T = Row>() => ({
        results: executeAll() as T[],
        success: true,
        meta: { duration: 0, changes: 0, last_row_id: 0, changed_db: false, size_after: 0, rows_read: 0, rows_written: 0 }
      }),
      run: async () => {
        const changes = executeRun();
        return {
          results: [],
          success: true,
          meta: { duration: 0, changes, last_row_id: 0, changed_db: changes > 0, size_after: 0, rows_read: 0, rows_written: changes }
        };
      },
      raw: async () => []
    };

    return stmt as unknown as D1PreparedStatement;
  };

  return {
    prepare: (sql: string) => createStatement(sql),
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    withSession: () => createMockD1(state),
    dump: async () => new ArrayBuffer(0)
  } as unknown as D1Database;
}

interface MockR2Entry {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly uploaded: Date;
}

function createMockR2(entries: Map<string, MockR2Entry>): R2Bucket {
  return {
    list: async (options?: R2ListOptions) => {
      const prefix = options?.prefix ?? "";
      const objects = [...entries.values()]
        .filter(item => item.key.startsWith(prefix))
        .map(item => ({
          key: item.key,
          size: item.bytes.byteLength,
          uploaded: item.uploaded,
          httpEtag: `"etag-${item.key}"`
        }));
      return { objects, truncated: false, delimitedPrefixes: [] };
    },
    get: async (key: string) => {
      const item = entries.get(key);
      if (item === undefined) {
        return null;
      }
      return {
        key: item.key,
        size: item.bytes.byteLength,
        httpEtag: `"etag-${item.key}"`,
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(item.bytes);
            controller.close();
          }
        }),
        writeHttpMetadata: (headers: Headers) => {
          headers.set("Content-Type", "application/octet-stream");
        }
      };
    }
  } as unknown as R2Bucket;
}

interface RevocationCall {
  readonly roomName: string;
  readonly reason: string;
}

function createMockDurableObjectNamespace(revocations: RevocationCall[]): DurableObjectNamespace {
  return {
    idFromName: (name: string) => ({ toString: () => name, name }) as unknown as DurableObjectId,
    get: (id: DurableObjectId) => ({
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.endsWith("/revoke")) {
          const parsed = typeof init?.body === "string" ? (JSON.parse(init.body) as { reason?: string }) : {};
          revocations.push({ roomName: id.toString(), reason: parsed.reason ?? "unknown" });
          return Response.json({ ok: true });
        }
        return Response.json({ ok: true });
      }
    }) as unknown as DurableObjectStub
  } as unknown as DurableObjectNamespace;
}

function createTestHarness(initialNowMs = 1_770_000_000_000) {
  let currentNowMs = initialNowMs;
  const dbState = new InMemoryD1State();
  const r2Entries = new Map<string, MockR2Entry>();
  const revocations: RevocationCall[] = [];

  const env: CloudApiEnv = {
    DB: createMockD1(dbState),
    ASSETS_BUCKET: createMockR2(r2Entries),
    WAN_RELAY_ROOM: createMockDurableObjectNamespace(revocations),
    ALLOWED_ORIGINS: "https://zoomouse.com,http://localhost:5173",
    PUBLIC_API_ORIGIN: "https://zoomouse-api.electrocicla.workers.dev",
    JWT_SECRET: "test-super-secret-jwt-signing-key-2026",
    ALLOW_PREVIEW_PRO_ACTIVATION: "true"
  };

  const app = createCloudApiApp(() => currentNowMs);

  const req = async (path: string, init?: RequestInit): Promise<Response> => {
    return app.fetch(new Request(`https://zoomouse-api.electrocicla.workers.dev${path}`, init), env);
  };

  return {
    env,
    app,
    req,
    r2Entries,
    revocations,
    advanceTime: (deltaMs: number) => {
      currentNowMs += deltaMs;
    },
    getNow: () => currentNowMs
  };
}

describe("Zoomouse Cloud API", () => {
  it("returns health status", async () => {
    const h = createTestHarness();
    const res = await h.req("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("zoomouse-cloud-api");
  });

  it("handles register, login, me, refresh rotation, logout, and delete-account", async () => {
    const h = createTestHarness();

    const regRes = await h.req("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "Owner@Zoomouse.com",
        password: "StrongPassword123!",
        displayName: "Zoomouse Owner"
      })
    });
    expect(regRes.status).toBe(201);
    const regBody: unknown = await regRes.json();
    expect(isAuthResponse(regBody)).toBe(true);
    if (!isAuthResponse(regBody)) throw new Error("Expected AuthResponse");
    expect(regBody.user.email).toBe("owner@zoomouse.com");
    expect(regBody.entitlement.plan).toBe("free");
    expect(regBody.entitlement.wanEnabled).toBe(false);

    const meRes = await h.req("/api/auth/me", {
      headers: { Authorization: `Bearer ${regBody.accessToken}` }
    });
    expect(meRes.status).toBe(200);

    const loginRes = await h.req("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@zoomouse.com",
        password: "StrongPassword123!"
      })
    });
    expect(loginRes.status).toBe(200);
    const loginBody: unknown = await loginRes.json();
    if (!isAuthResponse(loginBody)) throw new Error("Expected AuthResponse");

    const refreshRes = await h.req("/api/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: loginBody.refreshToken })
    });
    expect(refreshRes.status).toBe(200);
    const refreshedBody: unknown = await refreshRes.json();
    if (!isAuthResponse(refreshedBody)) throw new Error("Expected AuthResponse");

    // Old refresh token is rotated and must fail.
    const replayRefreshRes = await h.req("/api/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: loginBody.refreshToken })
    });
    expect(replayRefreshRes.status).toBe(401);

    const logoutRes = await h.req("/api/auth/logout", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${refreshedBody.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ refreshToken: refreshedBody.refreshToken })
    });
    expect(logoutRes.status).toBe(200);

    const deleteRes = await h.req("/api/auth/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${refreshedBody.accessToken}` }
    });
    expect(deleteRes.status).toBe(200);

    const meAfterDelete = await h.req("/api/auth/me", {
      headers: { Authorization: `Bearer ${refreshedBody.accessToken}` }
    });
    expect(meAfterDelete.status).toBe(401);
  });

  it("enforces LAN-free vs WAN-Pro 403 gating, Pro activation -> 201 session, and cancellation", async () => {
    const h = createTestHarness();

    const regRes = await h.req("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pro@zoomouse.com",
        password: "StrongPassword123!",
        displayName: "Pro Tester"
      })
    });
    const auth: unknown = await regRes.json();
    if (!isAuthResponse(auth)) throw new Error("Expected AuthResponse");
    const headers = {
      Authorization: `Bearer ${auth.accessToken}`,
      "Content-Type": "application/json"
    };

    // Enroll host + controller
    const hostRes = await h.req("/api/devices/enroll", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "APHANTASIA-PC",
        role: "host",
        platform: "windows",
        publicKeyFingerprint: "sha256:host-key-0001"
      })
    });
    expect(hostRes.status).toBe(201);
    const hostDevice = ((await hostRes.json()) as { device: { id: string } }).device;

    const ctrlRes = await h.req("/api/devices/enroll", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Galaxy S24",
        role: "controller",
        platform: "android",
        publicKeyFingerprint: "sha256:ctrl-key-0001"
      })
    });
    expect(ctrlRes.status).toBe(201);
    const ctrlDevice = ((await ctrlRes.json()) as { device: { id: string } }).device;

    // Free account MUST be blocked with HTTP 403 pro_subscription_required
    const deniedRes = await h.req("/api/wan/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        hostDeviceId: hostDevice.id,
        controllerDeviceId: ctrlDevice.id
      })
    });
    expect(deniedRes.status).toBe(403);
    const deniedBody = (await deniedRes.json()) as { error: string; message: string };
    expect(deniedBody.error).toBe("pro_subscription_required");
    expect(deniedBody.message).toBe(
      "La conexión por Internet requiere Zoomouse Pro. La conexión en red local (LAN) es siempre gratuita."
    );

    // Activate Pro
    const activateRes = await h.req("/api/entitlements/activate-pro", {
      method: "POST",
      headers,
      body: JSON.stringify({ provider: "startup_preview", durationDays: 7 })
    });
    expect(activateRes.status).toBe(200);
    const activated = (await activateRes.json()) as { entitlement: unknown };
    expect(isEntitlementSnapshot(activated.entitlement)).toBe(true);
    if (!isEntitlementSnapshot(activated.entitlement)) throw new Error("Expected EntitlementSnapshot");
    expect(activated.entitlement.plan).toBe("pro");
    expect(activated.entitlement.wanEnabled).toBe(true);

    // Now WAN session creation succeeds with 201
    const sessionRes = await h.req("/api/wan/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        hostDeviceId: hostDevice.id,
        controllerDeviceId: ctrlDevice.id
      })
    });
    expect(sessionRes.status).toBe(201);
    const sessionBody: unknown = await sessionRes.json();
    expect(isWanSessionCreateResponse(sessionBody)).toBe(true);
    if (!isWanSessionCreateResponse(sessionBody)) throw new Error("Expected WanSessionCreateResponse");

    // Close session and verify DO revocation notification
    const closeRes = await h.req(`/api/wan/sessions/${sessionBody.sessionId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${auth.accessToken}` }
    });
    expect(closeRes.status).toBe(200);
    expect(h.revocations.some(r => r.roomName === sessionBody.sessionId)).toBe(true);

    // Cancel Pro immediately -> next WAN session returns 403 again
    const cancelRes = await h.req("/api/entitlements/cancel", {
      method: "POST",
      headers,
      body: JSON.stringify({ immediate: true })
    });
    expect(cancelRes.status).toBe(200);

    const deniedAgainRes = await h.req("/api/wan/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        hostDeviceId: hostDevice.id,
        controllerDeviceId: ctrlDevice.id
      })
    });
    expect(deniedAgainRes.status).toBe(403);
  });

  it("supports pairing-code creation, single-use pair-with-code, and device revocation", async () => {
    const h = createTestHarness();

    const regRes = await h.req("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pair@zoomouse.com",
        password: "StrongPassword123!",
        displayName: "Pair Tester"
      })
    });
    const auth: unknown = await regRes.json();
    if (!isAuthResponse(auth)) throw new Error("Expected AuthResponse");
    const headers = {
      Authorization: `Bearer ${auth.accessToken}`,
      "Content-Type": "application/json"
    };

    const hostRes = await h.req("/api/devices/enroll", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "WORKSTATION-WIN",
        role: "host",
        platform: "windows",
        publicKeyFingerprint: "sha256:host-pair-0001"
      })
    });
    const hostDevice = ((await hostRes.json()) as { device: { id: string } }).device;

    const codeRes = await h.req("/api/devices/pairing-code", {
      method: "POST",
      headers,
      body: JSON.stringify({ hostDeviceId: hostDevice.id })
    });
    expect(codeRes.status).toBe(201);
    const { code } = (await codeRes.json()) as { code: string };
    expect(code).toHaveLength(6);

    const pairRes = await h.req("/api/devices/pair-with-code", {
      method: "POST",
      headers,
      body: JSON.stringify({
        code,
        controllerName: "Pixel 9",
        platform: "android",
        publicKeyFingerprint: "sha256:ctrl-pair-0001"
      })
    });
    expect(pairRes.status).toBe(201);
    const paired = (await pairRes.json()) as { controllerDevice: { id: string; role: string } };
    expect(paired.controllerDevice.role).toBe("controller");

    // Reusing the code fails
    const reuseRes = await h.req("/api/devices/pair-with-code", {
      method: "POST",
      headers,
      body: JSON.stringify({
        code,
        controllerName: "Duplicate",
        platform: "android",
        publicKeyFingerprint: "sha256:ctrl-pair-0002"
      })
    });
    expect(reuseRes.status).toBe(400);

    // Revoke controller device
    const revokeRes = await h.req(`/api/devices/${paired.controllerDevice.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${auth.accessToken}` }
    });
    expect(revokeRes.status).toBe(200);
  });

  it("enforces evaluateSignal sequence and binding rules for relay signaling", () => {
    const nowMs = 1_770_000_000_000;
    const route: SignalRoute = {
      accountId: "usr_1234567890abcdef",
      sessionId: "ses_1234567890abcdef",
      transportBindingId: "bnd_1234567890abcdef",
      fromDeviceId: "dev_controller_12345",
      toDeviceId: "dev_host_1234567890",
      highestSequence: 0,
      validUntilMs: nowMs + 60_000
    };

    const envelope1 = JSON.stringify({
      version: WAN_VERSION,
      accountId: route.accountId,
      sessionId: route.sessionId,
      transportBindingId: route.transportBindingId,
      fromDeviceId: route.fromDeviceId,
      toDeviceId: route.toDeviceId,
      sequence: 1,
      timestampMs: nowMs,
      payload: { type: "offer", sdp: "v=0\r\n" }
    });

    const first = evaluateSignal(envelope1, route, nowMs);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Expected first signal ok");
    expect(first.nextHighestSequence).toBe(1);

    const replay = evaluateSignal(envelope1, { ...route, highestSequence: first.nextHighestSequence }, nowMs);
    expect(replay.ok).toBe(false);
    if (!replay.ok) {
      expect(replay.reason).toBe("replay");
    }

    const wrongBinding = evaluateSignal(
      JSON.stringify({
        version: WAN_VERSION,
        accountId: route.accountId,
        sessionId: route.sessionId,
        transportBindingId: "bnd_different_binding",
        fromDeviceId: route.fromDeviceId,
        toDeviceId: route.toDeviceId,
        sequence: 2,
        timestampMs: nowMs,
        payload: { type: "ice-complete" }
      }),
      { ...route, highestSequence: 1 },
      nowMs
    );
    expect(wrongBinding.ok).toBe(false);
    if (!wrongBinding.ok) {
      expect(wrongBinding.reason).toBe("wrong_binding");
    }
  });

  it("lists R2 releases with graceful fallback and proxies downloads", async () => {
    const h = createTestHarness();

    const fallbackRes = await h.req("/api/assets/releases");
    expect(fallbackRes.status).toBe(200);
    const fallbackBody = (await fallbackRes.json()) as { source: string; releases: readonly unknown[] };
    expect(fallbackBody.source).toBe("fallback");
    expect(fallbackBody.releases.length).toBeGreaterThan(0);

    h.r2Entries.set("releases/zoomouse-0.1.0-win64.exe", {
      key: "releases/zoomouse-0.1.0-win64.exe",
      bytes: new TextEncoder().encode("MZ-MOCK-BINARY"),
      uploaded: new Date(h.getNow())
    });

    const r2Res = await h.req("/api/assets/releases");
    expect(r2Res.status).toBe(200);
    const r2Body = (await r2Res.json()) as { source: string; releases: readonly { filename: string }[] };
    expect(r2Body.source).toBe("r2");
    expect(r2Body.releases[0]?.filename).toBe("zoomouse-0.1.0-win64.exe");

    const dlRes = await h.req("/api/assets/releases/zoomouse-0.1.0-win64.exe");
    expect(dlRes.status).toBe(200);
    expect(await dlRes.text()).toBe("MZ-MOCK-BINARY");
  });
});
