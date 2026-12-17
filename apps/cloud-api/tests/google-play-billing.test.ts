import { isAuthResponse, isEntitlementSnapshot } from "@zoomouse/wan-protocol";
import { describe, expect, it } from "vitest";
import { createCloudApiApp } from "../src/app.ts";
import {
  createServiceAccountJwt,
  GoogleAuthTokenProvider,
  type GoogleServiceAccountCredentials
} from "../src/billing/google-auth.ts";
import type {
  GooglePlayClient,
  GooglePlaySubscriptionPurchaseV2
} from "../src/billing/google-play-client.ts";
import { mapGooglePlaySubscriptionState } from "../src/billing/google-play-service.ts";
import { sha256Hex } from "../src/crypto/password.ts";
import type { CloudApiEnv } from "../src/types/env.ts";

type Row = Record<string, unknown>;

class BillingMockD1State {
  public readonly users = new Map<string, Row>();
  public readonly authSessions = new Map<string, Row>();
  public readonly entitlements = new Map<string, Row>();
  public readonly wanSessions = new Map<string, Row>();
  public readonly playPurchases = new Map<string, Row>();
  public readonly playRtdnEvents = new Map<string, Row>();
}

function createBillingMockD1(state: BillingMockD1State): D1Database {
  const createStatement = (sql: string, bindings: readonly unknown[] = []): D1PreparedStatement => {
    const normalized = sql.replace(/\s+/g, " ").trim();

    const executeFirst = (): Row | null => {
      if (normalized.startsWith("SELECT * FROM users WHERE email = ?1")) {
        for (const row of state.users.values()) {
          if (row.email === bindings[0] && row.deleted_at_ms === null) {
            return { ...row };
          }
        }
        return null;
      }
      if (normalized.startsWith("SELECT * FROM users WHERE id = ?1")) {
        const row = typeof bindings[0] === "string" ? state.users.get(bindings[0]) : undefined;
        return row !== undefined && row.deleted_at_ms === null ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM entitlements WHERE account_id = ?1")) {
        const row = typeof bindings[0] === "string" ? state.entitlements.get(bindings[0]) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM play_purchases WHERE purchase_token_hash = ?1")) {
        const row = typeof bindings[0] === "string" ? state.playPurchases.get(bindings[0]) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      if (normalized.startsWith("SELECT * FROM play_rtdn_events WHERE message_id = ?1")) {
        const row = typeof bindings[0] === "string" ? state.playRtdnEvents.get(bindings[0]) : undefined;
        return row !== undefined ? { ...row } : null;
      }
      throw new Error(`Unhandled billing mock D1 first(): ${normalized}`);
    };

    const executeAll = (): Row[] => {
      if (normalized.startsWith("SELECT session_id FROM wan_sessions WHERE account_id = ?1 AND state = 'active'")) {
        return [...state.wanSessions.values()]
          .filter(row => row.account_id === bindings[0] && row.state === "active")
          .map(row => ({ session_id: row.session_id }));
      }
      throw new Error(`Unhandled billing mock D1 all(): ${normalized}`);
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
      if (normalized.startsWith("INSERT INTO play_purchases")) {
        const hash = String(bindings[0]);
        state.playPurchases.set(hash, {
          purchase_token_hash: hash,
          account_id: bindings[1],
          package_name: bindings[2],
          product_id: bindings[3],
          base_plan_id: bindings[4],
          linked_purchase_token_hash: bindings[5],
          subscription_state: bindings[6],
          acknowledged: bindings[7],
          expiry_time_ms: bindings[8],
          latest_order_id: bindings[9],
          obfuscated_account_id: bindings[10],
          updated_at_ms: bindings[11]
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE play_purchases SET acknowledged = 1")) {
        const hash = String(bindings[1]);
        const row = state.playPurchases.get(hash);
        if (row !== undefined) {
          row.acknowledged = 1;
          row.updated_at_ms = bindings[0];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("INSERT OR IGNORE INTO play_rtdn_events")) {
        const messageId = String(bindings[1]);
        if (state.playRtdnEvents.has(messageId)) {
          return 0;
        }
        state.playRtdnEvents.set(messageId, {
          event_id: bindings[0],
          message_id: messageId,
          notification_type: bindings[2],
          purchase_token_hash: bindings[3],
          received_at_ms: bindings[4],
          processed_at_ms: bindings[5],
          status: bindings[6]
        });
        return 1;
      }
      if (normalized.startsWith("UPDATE play_rtdn_events SET status = ?1, processed_at_ms = ?2 WHERE message_id = ?3")) {
        const row = state.playRtdnEvents.get(String(bindings[2]));
        if (row !== undefined) {
          row.status = bindings[0];
          row.processed_at_ms = bindings[1];
          return 1;
        }
        return 0;
      }
      if (normalized.startsWith("UPDATE wan_sessions SET state = 'revoked'")) {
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
      throw new Error(`Unhandled billing mock D1 run(): ${normalized}`);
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
    withSession: () => createBillingMockD1(state),
    dump: async () => new ArrayBuffer(0)
  } as unknown as D1Database;
}

class FakeGooglePlayClient implements GooglePlayClient {
  public readonly subscriptions = new Map<string, GooglePlaySubscriptionPurchaseV2>();
  public readonly getCalls: Array<{ readonly packageName: string; readonly purchaseToken: string }> = [];
  public readonly acknowledgeCalls: Array<{
    readonly packageName: string;
    readonly productId: string;
    readonly purchaseToken: string;
  }> = [];

  public async getSubscriptionV2(
    packageName: string,
    purchaseToken: string
  ): Promise<GooglePlaySubscriptionPurchaseV2> {
    this.getCalls.push({ packageName, purchaseToken });
    const record = this.subscriptions.get(purchaseToken);
    if (record === undefined) {
      throw new Error(`No mock subscription registered for token`);
    }
    return record;
  }

  public async acknowledgeSubscription(
    packageName: string,
    productId: string,
    purchaseToken: string
  ): Promise<void> {
    this.acknowledgeCalls.push({ packageName, productId, purchaseToken });
  }
}

function encodeBase64Json(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function createBillingHarness(options: {
  readonly nowMs?: number;
  readonly allowPreviewPro?: string;
  readonly rtdnToken?: string;
} = {}) {
  let currentNowMs = options.nowMs ?? 1_770_000_000_000;
  const dbState = new BillingMockD1State();
  const playClient = new FakeGooglePlayClient();
  const revocations: Array<{ readonly roomName: string; readonly reason: string }> = [];

  const env: CloudApiEnv = {
    DB: createBillingMockD1(dbState),
    ASSETS_BUCKET: {} as unknown as R2Bucket,
    WAN_RELAY_ROOM: {
      idFromName: (name: string) => ({ toString: () => name, name }) as unknown as DurableObjectId,
      get: (id: DurableObjectId) => ({
        fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
          const parsed = typeof init?.body === "string" ? (JSON.parse(init.body) as { reason?: string }) : {};
          revocations.push({ roomName: id.toString(), reason: parsed.reason ?? "unknown" });
          return Response.json({ ok: true });
        }
      }) as unknown as DurableObjectStub
    } as unknown as DurableObjectNamespace,
    ALLOWED_ORIGINS: "https://zoomouse.com",
    PUBLIC_API_ORIGIN: "https://zoomouse-api.electrocicla.workers.dev",
    JWT_SECRET: "test-billing-jwt-secret-key-2026-secure",
    GOOGLE_PLAY_PACKAGE_NAME: "com.zoomouse.mobile",
    GOOGLE_PLAY_PRODUCT_ID: "zoomouse_pro",
    GOOGLE_PLAY_BASE_PLAN_ID: "pro-monthly",
    ...(options.rtdnToken !== undefined ? { GOOGLE_PLAY_RTDN_TOKEN: options.rtdnToken } : {}),
    ...(options.allowPreviewPro !== undefined ? { ALLOW_PREVIEW_PRO_ACTIVATION: options.allowPreviewPro } : {})
  };

  const app = createCloudApiApp(() => currentNowMs, {
    billing: {
      createPlayClient: () => playClient
    }
  });

  const req = async (path: string, init?: RequestInit): Promise<Response> =>
    app.fetch(new Request(`https://zoomouse-api.electrocicla.workers.dev${path}`, init), env);

  const registerUser = async (email: string) => {
    const res = await req("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: "StrongPassword123!",
        displayName: email.split("@")[0] ?? "User"
      })
    });
    const body: unknown = await res.json();
    if (!isAuthResponse(body)) {
      throw new Error("Expected AuthResponse");
    }
    return body;
  };

  return {
    env,
    dbState,
    playClient,
    revocations,
    req,
    registerUser,
    getNow: () => currentNowMs,
    advanceTime: (deltaMs: number) => {
      currentNowMs += deltaMs;
    }
  };
}

function arrayBufferToPemPkcs8(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const b64 = btoa(binary);
  const lines = b64.match(/.{1,64}/g) ?? [b64];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----`;
}

describe("Google Play Billing Backend", () => {
  it("guards /api/entitlements/activate-pro unless ALLOW_PREVIEW_PRO_ACTIVATION is true", async () => {
    const blockedHarness = createBillingHarness({ allowPreviewPro: "false" });
    const user = await blockedHarness.registerUser("blocked@zoomouse.com");

    const blockedRes = await blockedHarness.req("/api/entitlements/activate-pro", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ provider: "startup_preview", durationDays: 7 })
    });
    expect(blockedRes.status).toBe(403);
    const blockedBody = (await blockedRes.json()) as { error: string; message: string };
    expect(blockedBody.error).toBe("google_play_billing_required");
    expect(blockedBody.message).toBe("Activa Zoomouse Pro desde Google Play en la app de Android.");

    const allowedHarness = createBillingHarness({ allowPreviewPro: "true" });
    const allowedUser = await allowedHarness.registerUser("allowed@zoomouse.com");
    const allowedRes = await allowedHarness.req("/api/entitlements/activate-pro", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${allowedUser.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ provider: "startup_preview", durationDays: 7 })
    });
    expect(allowedRes.status).toBe(200);
  });

  it("verifies active purchase, stores hashed token in D1 before acknowledging, and blocks cross-account claim with 409", async () => {
    const h = createBillingHarness();
    const alice = await h.registerUser("alice@zoomouse.com");
    const bob = await h.registerUser("bob@zoomouse.com");

    const rawToken = "gp-purchase-token-secret-0001";
    const expiryIso = new Date(h.getNow() + 30 * 24 * 60 * 60 * 1000).toISOString();
    h.playClient.subscriptions.set(rawToken, {
      subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
      acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
      latestOrderId: "GPA.3311-2222-3333-44444",
      lineItems: [
        {
          productId: "zoomouse_pro",
          expiryTime: expiryIso,
          offerDetails: { basePlanId: "pro-monthly" }
        }
      ]
    });

    // Reject wrong productId
    const wrongProductRes = await h.req("/api/billing/google-play/verify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${alice.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ purchaseToken: rawToken, productId: "other_product" })
    });
    expect(wrongProductRes.status).toBe(400);

    // Verify valid purchase for Alice
    const verifyRes = await h.req("/api/billing/google-play/verify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${alice.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ purchaseToken: rawToken, productId: "zoomouse_pro" })
    });
    expect(verifyRes.status).toBe(200);
    const verifyBody = (await verifyRes.json()) as {
      entitlement: unknown;
      acknowledged: boolean;
      orderId: string | null;
    };
    expect(isEntitlementSnapshot(verifyBody.entitlement)).toBe(true);
    if (!isEntitlementSnapshot(verifyBody.entitlement)) throw new Error("Expected EntitlementSnapshot");
    expect(verifyBody.entitlement.plan).toBe("pro");
    expect(verifyBody.entitlement.state).toBe("active");
    expect(verifyBody.entitlement.provider).toBe("google_play");
    expect(verifyBody.entitlement.wanEnabled).toBe(true);
    expect(verifyBody.acknowledged).toBe(true);
    expect(verifyBody.orderId).toBe("GPA.3311-2222-3333-44444");
    expect(h.playClient.acknowledgeCalls).toHaveLength(1);

    // Ensure raw token is NOT stored as key in D1, only its SHA-256 hash
    const expectedHash = await sha256Hex(rawToken);
    expect(h.dbState.playPurchases.has(rawToken)).toBe(false);
    const storedPurchase = h.dbState.playPurchases.get(expectedHash);
    expect(storedPurchase?.account_id).toBe(alice.user.id);
    expect(storedPurchase?.acknowledged).toBe(1);

    // Bob attempts to claim Alice's purchase -> 409 purchase_owned_by_another_account
    const hijackRes = await h.req("/api/billing/google-play/verify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bob.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ purchaseToken: rawToken, productId: "zoomouse_pro" })
    });
    expect(hijackRes.status).toBe(409);
    const hijackBody = (await hijackRes.json()) as { error: string };
    expect(hijackBody.error).toBe("purchase_owned_by_another_account");
  });

  it("restores multiple tokens, reports ownership conflicts without failing, and enforces max 10 tokens", async () => {
    const h = createBillingHarness();
    const alice = await h.registerUser("restore-alice@zoomouse.com");
    const bob = await h.registerUser("restore-bob@zoomouse.com");

    const aliceToken = "gp-token-alice-owned-001";
    const bobToken = "gp-token-bob-owned-002";
    const expiryIso = new Date(h.getNow() + 15 * 24 * 60 * 60 * 1000).toISOString();

    h.playClient.subscriptions.set(aliceToken, {
      subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
      acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      latestOrderId: "GPA.ALICE-001",
      lineItems: [{ productId: "zoomouse_pro", expiryTime: expiryIso }]
    });
    h.playClient.subscriptions.set(bobToken, {
      subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
      acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      latestOrderId: "GPA.BOB-002",
      lineItems: [{ productId: "zoomouse_pro", expiryTime: expiryIso }]
    });

    // Alice claims aliceToken first
    const firstVerify = await h.req("/api/billing/google-play/verify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${alice.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ purchaseToken: aliceToken, productId: "zoomouse_pro" })
    });
    expect(firstVerify.status).toBe(200);

    // Bob restores both aliceToken (conflict) and bobToken (restored)
    const restoreRes = await h.req("/api/billing/google-play/restore", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bob.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ purchaseTokens: [aliceToken, bobToken] })
    });
    expect(restoreRes.status).toBe(200);
    const restoreBody = (await restoreRes.json()) as {
      entitlement: unknown;
      restoredCount: number;
      conflicts: readonly { tokenHashPrefix: string; reason: string }[];
    };
    expect(restoreBody.restoredCount).toBe(1);
    expect(restoreBody.conflicts).toHaveLength(1);
    expect(restoreBody.conflicts[0]?.reason).toBe("owned_by_another_account");
    expect(isEntitlementSnapshot(restoreBody.entitlement)).toBe(true);
    if (!isEntitlementSnapshot(restoreBody.entitlement)) throw new Error("Expected EntitlementSnapshot");
    expect(restoreBody.entitlement.state).toBe("grace");
    expect(restoreBody.entitlement.wanEnabled).toBe(true);

    // Reject > 10 tokens
    const tooManyRes = await h.req("/api/billing/google-play/restore", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bob.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        purchaseTokens: Array.from({ length: 11 }, (_, idx) => `gp-token-bulk-${idx}-padding`)
      })
    });
    expect(tooManyRes.status).toBe(400);
  });

  it("validates RTDN secret, deduplicates messageId, re-fetches subscriptionsv2, and revokes WAN sessions on expiry", async () => {
    const h = createBillingHarness({ rtdnToken: "super-secret-rtdn-push-token" });
    const user = await h.registerUser("rtdn@zoomouse.com");
    const token = "gp-rtdn-token-9999";

    const futureIso = new Date(h.getNow() + 10 * 24 * 60 * 60 * 1000).toISOString();
    h.playClient.subscriptions.set(token, {
      subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
      acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      latestOrderId: "GPA.RTDN-1",
      externalAccountIdentifiers: { obfuscatedExternalAccountId: user.user.id },
      lineItems: [{ productId: "zoomouse_pro", expiryTime: futureIso }]
    });

    // Unauthorized RTDN push without valid token -> 401
    const unauthRes = await h.req("/api/billing/google-play/rtdn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          messageId: "msg-unauth-1",
          data: encodeBase64Json({ testNotification: { version: "1.0" } })
        }
      })
    });
    expect(unauthRes.status).toBe(401);

    // Authorized RTDN push for active subscription linked via obfuscatedExternalAccountId
    const activeEnvelope = {
      message: {
        messageId: "msg-sub-active-001",
        data: encodeBase64Json({
          version: "1.0",
          packageName: "com.zoomouse.mobile",
          subscriptionNotification: {
            version: "1.0",
            notificationType: 2,
            purchaseToken: token,
            subscriptionId: "zoomouse_pro"
          }
        })
      }
    };

    const firstPush = await h.req("/api/billing/google-play/rtdn?token=super-secret-rtdn-push-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(activeEnvelope)
    });
    expect(firstPush.status).toBe(200);
    expect(h.playClient.getCalls).toHaveLength(1);
    expect(h.dbState.entitlements.get(user.user.id)?.plan).toBe("pro");

    // Duplicate messageId is deduplicated without re-fetching Google Play API
    const dupPush = await h.req("/api/billing/google-play/rtdn", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Zoomouse-RTDN-Token": "super-secret-rtdn-push-token"
      },
      body: JSON.stringify(activeEnvelope)
    });
    expect(dupPush.status).toBe(200);
    expect(h.playClient.getCalls).toHaveLength(1);

    // Seed an active WAN session and push a REVOKED notification
    h.dbState.wanSessions.set("ses_active_rtdn", {
      session_id: "ses_active_rtdn",
      account_id: user.user.id,
      state: "active"
    });
    h.playClient.subscriptions.set(token, {
      subscriptionState: "SUBSCRIPTION_STATE_EXPIRED",
      acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      latestOrderId: "GPA.RTDN-1",
      lineItems: [{ productId: "zoomouse_pro", expiryTime: new Date(h.getNow() - 1000).toISOString() }]
    });

    const revokePush = await h.req("/api/billing/google-play/rtdn", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer super-secret-rtdn-push-token"
      },
      body: JSON.stringify({
        message: {
          messageId: "msg-sub-revoked-002",
          data: encodeBase64Json({
            version: "1.0",
            packageName: "com.zoomouse.mobile",
            subscriptionNotification: {
              version: "1.0",
              notificationType: 12,
              purchaseToken: token,
              subscriptionId: "zoomouse_pro"
            }
          })
        }
      })
    });
    expect(revokePush.status).toBe(200);
    expect(h.playClient.getCalls).toHaveLength(2);
    expect(h.dbState.entitlements.get(user.user.id)?.state).toBe("revoked");
    expect(h.dbState.entitlements.get(user.user.id)?.plan).toBe("free");
    expect(h.revocations.some(r => r.roomName === "ses_active_rtdn")).toBe(true);
  });

  it("maps every Google Play SubscriptionState accurately", () => {
    const nowMs = 1_770_000_000_000;
    const futureMs = nowMs + 60_000;
    const pastMs = nowMs - 60_000;

    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }, futureMs, nowMs).state).toBe("active");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" }, futureMs, nowMs).state).toBe("grace");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_CANCELED" }, futureMs, nowMs).state).toBe("canceled-unexpired");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_CANCELED" }, pastMs, nowMs).state).toBe("expired");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_ON_HOLD" }, futureMs, nowMs).state).toBe("hold");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_PAUSED" }, futureMs, nowMs).state).toBe("paused");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_PENDING" }, futureMs, nowMs).state).toBe("pending");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_EXPIRED" }, pastMs, nowMs).state).toBe("expired");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED" }, pastMs, nowMs).state).toBe("revoked");
    expect(mapGooglePlaySubscriptionState({ subscriptionState: "SUBSCRIPTION_STATE_UNSPECIFIED" }, pastMs, nowMs).state).toBe("unknown");
  });

  it("signs RS256 Google Service Account JWTs via Web Crypto and caches OAuth2 tokens", async () => {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256"
      },
      true,
      ["sign", "verify"]
    );
    if (!("privateKey" in keyPair)) {
      throw new Error("Expected RSASSA-PKCS1-v1_5 CryptoKeyPair");
    }
    const pkcs8 = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
    if (!(pkcs8 instanceof ArrayBuffer)) {
      throw new Error("Expected ArrayBuffer PKCS#8 export");
    }
    const credentials: GoogleServiceAccountCredentials = {
      clientEmail: "zoomouse-billing@example.iam.gserviceaccount.com",
      privateKeyPem: arrayBufferToPemPkcs8(pkcs8),
      tokenUri: "https://oauth2.googleapis.com/token"
    };

    const nowMs = 1_770_000_000_000;
    const jwt = await createServiceAccountJwt(credentials, nowMs);
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);

    let fetchCount = 0;
    const provider = new GoogleAuthTokenProvider(
      credentials,
      () => nowMs,
      async () => {
        fetchCount += 1;
        return Response.json({ access_token: "ya29.mock-access-token", expires_in: 3600 });
      }
    );

    const token1 = await provider.getAccessToken();
    const token2 = await provider.getAccessToken();
    expect(token1).toBe("ya29.mock-access-token");
    expect(token2).toBe("ya29.mock-access-token");
    expect(fetchCount).toBe(1);
  });
});
