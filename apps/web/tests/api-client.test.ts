import { describe, expect, it, vi } from "vitest";
import { ZoomouseApiClient, ZoomouseApiError } from "../src/services/api-client.ts";
import { MemoryTokenStorage } from "../src/services/token-storage.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ZoomouseApiClient", () => {
  it("parses GET /api/health responses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        ok: true,
        service: "zoomouse-cloud-api",
        version: "1.2.0",
        timestamp: "2026-12-16T20:00:00.000Z",
      }),
    );

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage: new MemoryTokenStorage(),
    });

    const health = await client.getHealth();
    expect(health.ok).toBe(true);
    expect(health.service).toBe("zoomouse-cloud-api");
    expect(health.version).toBe("1.2.0");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.zoomouse.test/api/health",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("persists tokens on login and attaches Bearer header on getMe", async () => {
    const storage = new MemoryTokenStorage();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/auth/login")) {
        return jsonResponse({
          user: {
            id: "usr_123",
            email: "alice@zoomouse.app",
            displayName: "Alice",
            createdAt: "2026-12-01T10:00:00.000Z",
          },
          accessToken: "acc_initial",
          refreshToken: "ref_initial",
        });
      }
      if (url.endsWith("/api/auth/me")) {
        const headers = new Headers(init?.headers);
        expect(headers.get("Authorization")).toBe("Bearer acc_initial");
        return jsonResponse({
          user: {
            id: "usr_123",
            email: "alice@zoomouse.app",
            displayName: "Alice",
          },
        });
      }
      return jsonResponse({ error: "not_found" }, 404);
    });

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage,
    });

    const loginResult = await client.login({
      email: "alice@zoomouse.app",
      password: "supersecretpassword",
    });

    expect(loginResult.user.email).toBe("alice@zoomouse.app");
    expect(storage.getTokens()?.accessToken).toBe("acc_initial");

    const me = await client.getMe();
    expect(me.id).toBe("usr_123");
    expect(me.displayName).toBe("Alice");
  });

  it("refreshes access token automatically on 401 and retries original request", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({
      accessToken: "expired_access",
      refreshToken: "valid_refresh",
      expiresAt: null,
    });

    let deviceCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);

      if (url.endsWith("/api/devices")) {
        deviceCalls += 1;
        if (deviceCalls === 1) {
          expect(headers.get("Authorization")).toBe("Bearer expired_access");
          return jsonResponse({ code: "unauthorized", message: "Expired" }, 401);
        }
        expect(headers.get("Authorization")).toBe("Bearer fresh_access");
        return jsonResponse({
          devices: [
            {
              id: "dev_win_1",
              name: "APHANTASIA-PC",
              platform: "windows",
              status: "online",
            },
          ],
        });
      }

      if (url.endsWith("/api/auth/refresh")) {
        return jsonResponse({
          accessToken: "fresh_access",
          refreshToken: "fresh_refresh",
        });
      }

      return jsonResponse({ code: "not_found" }, 404);
    });

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage,
    });

    const devices = await client.listDevices();
    expect(devices).toHaveLength(1);
    expect(devices[0]?.name).toBe("APHANTASIA-PC");
    expect(storage.getTokens()?.accessToken).toBe("fresh_access");
    expect(storage.getTokens()?.refreshToken).toBe("fresh_refresh");
  });

  it("clears stored tokens and notifies callback when refresh fails on 401", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({
      accessToken: "expired_access",
      refreshToken: "revoked_refresh",
      expiresAt: null,
    });
    const onSessionCleared = vi.fn();

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/auth/refresh")) {
        return jsonResponse({ code: "unauthorized", message: "Revoked" }, 401);
      }
      return jsonResponse({ code: "unauthorized", message: "Expired" }, 401);
    });

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage,
      onSessionCleared,
    });

    await expect(client.getMe()).rejects.toBeInstanceOf(ZoomouseApiError);
    expect(storage.getTokens()).toBeNull();
    expect(onSessionCleared).toHaveBeenCalledTimes(1);
  });

  it("surfaces pro_subscription_required cleanly as ZoomouseApiError", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({
      accessToken: "acc_free",
      refreshToken: "ref_free",
      expiresAt: null,
    });

    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        {
          code: "pro_subscription_required",
          message: "Zoomouse Pro is required for WAN sessions.",
        },
        402,
      ),
    );

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage,
    });

    try {
      await client.createWanSession({ hostDeviceId: "dev_win_1" });
      expect.unreachable("Expected createWanSession to throw ZoomouseApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(ZoomouseApiError);
      if (error instanceof ZoomouseApiError) {
        expect(error.status).toBe(402);
        expect(error.code).toBe("pro_subscription_required");
      }
    }
  });

  it("activates Pro plan, creates pairing code, and clears session on logout", async () => {
    const storage = new MemoryTokenStorage();
    storage.setTokens({
      accessToken: "acc_ok",
      refreshToken: "ref_ok",
      expiresAt: null,
    });

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/entitlements/activate-pro")) {
        expect(init?.body).toBe(
          JSON.stringify({ planCycle: "annual", provider: "web" }),
        );
        return jsonResponse({
          entitlement: {
            tier: "pro",
            proActive: true,
            planCycle: "annual",
            provider: "web",
            cancelAtPeriodEnd: false,
            expiresAt: "2027-12-16T20:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/devices/pairing-code")) {
        return jsonResponse({
          code: "ZM7K9P",
          expiresAt: "2026-12-16T20:05:00.000Z",
          expiresInSeconds: 300,
        });
      }
      if (url.endsWith("/api/auth/logout")) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({}, 404);
    });

    const client = new ZoomouseApiClient({
      baseUrl: "https://api.zoomouse.test",
      fetchImpl: fetchMock,
      storage,
    });

    const entitlement = await client.activatePro({
      planCycle: "annual",
      provider: "web",
    });
    expect(entitlement.tier).toBe("pro");
    expect(entitlement.proActive).toBe(true);
    expect(entitlement.planCycle).toBe("annual");

    const pairing = await client.createPairingCode();
    expect(pairing.code).toBe("ZM7K9P");
    expect(pairing.expiresInSeconds).toBe(300);

    await client.logout();
    expect(storage.getTokens()).toBeNull();
  });
});
