import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLOUD_API_URL,
  ProRequiredError,
  WanApiError,
  WanClient,
  WanProtocolError,
  filterActiveHostDevices,
  parseWanAuthState,
  parseWanDevice,
  parseWanEntitlement,
  parseWanRelayState,
  parseWanSessionTicket,
  type WanFetch,
  type WanFetchInit,
  type WanFetchResponse,
  type WanRelayState,
  type WanWebSocketLike,
} from "./wan-client";

interface RecordedCall {
  readonly url: string;
  readonly init: WanFetchInit;
}

function createMockFetch(
  handler: (url: string, init: WanFetchInit) => Readonly<{ status: number; body: unknown }>,
): Readonly<{ fetchImpl: WanFetch; calls: RecordedCall[] }> {
  const calls: RecordedCall[] = [];
  const fetchImpl: WanFetch = async (url, init): Promise<WanFetchResponse> => {
    calls.push({ url, init });
    const result = handler(url, init);
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () =>
        result.body === undefined ? "" : JSON.stringify(result.body),
    };
  };
  return { fetchImpl, calls };
}

describe("WAN runtime parsers", () => {
  it("parses valid auth, entitlement, device, session ticket, and relay states", () => {
    const auth = parseWanAuthState({
      accessToken: "tok_abc123",
      user: {
        id: "usr_1",
        email: "dev@zoomouse.app",
        displayName: "Camilo",
      },
      expiresAtMs: 1800000000000,
    });
    expect(auth.user.email).toBe("dev@zoomouse.app");
    expect(auth.expiresAtMs).toBe(1800000000000);

    const entitlement = parseWanEntitlement({
      entitlement: {
        plan: "pro",
        status: "active",
        wanEnabled: true,
        currentPeriodEndMs: 1800000000000,
        maxHostDevices: 5,
      },
    });
    expect(entitlement.wanEnabled).toBe(true);
    expect(entitlement.plan).toBe("pro");

    const device = parseWanDevice({
      id: "dev_host_1",
      name: "APHANTASIA-PC",
      role: "host",
      platform: "windows",
      online: true,
      lastSeenAtMs: 1790000000000,
      revokedAtMs: null,
    });
    expect(device.role).toBe("host");
    expect(device.revokedAtMs).toBeNull();

    const ticket = parseWanSessionTicket({
      sessionId: "sess_01",
      bindingId: "bind_01",
      relayUrl: "wss://zoomouse-api.electrocicla.workers.dev/v1/wan/relay/sess_01",
      relayToken: "rtok_secret",
      hostDeviceId: "dev_host_1",
      controllerDeviceId: "dev_ctrl_1",
      expiresAtMs: 1800000060000,
    });
    expect(ticket.bindingId).toBe("bind_01");

    const relay = parseWanRelayState({
      phase: "connected",
      sessionId: "sess_01",
      bindingId: "bind_01",
      hostDeviceId: "dev_host_1",
      hostName: "APHANTASIA-PC",
      error: null,
    });
    expect(relay.phase).toBe("connected");
  });

  it("rejects malformed or forged payloads strictly", () => {
    expect(() => parseWanAuthState(null)).toThrow(WanProtocolError);
    expect(() =>
      parseWanAuthState({ accessToken: "", user: { id: "u", email: "a@b.c" } }),
    ).toThrow(WanProtocolError);
    expect(() =>
      parseWanEntitlement({ plan: "enterprise", wanEnabled: true }),
    ).toThrow(WanProtocolError);
    expect(() =>
      parseWanEntitlement({ plan: "pro", wanEnabled: "yes" }),
    ).toThrow(WanProtocolError);
    expect(() =>
      parseWanDevice({ id: "d1", name: "PC", role: "admin" }),
    ).toThrow(WanProtocolError);
    expect(() =>
      parseWanSessionTicket({
        sessionId: "sess_1",
        bindingId: "bind_1",
        relayUrl: "https://not-a-websocket.example",
        relayToken: "rtok",
        hostDeviceId: "h1",
        controllerDeviceId: "c1",
        expiresAtMs: 1800000000000,
      }),
    ).toThrow(WanProtocolError);
    expect(() =>
      parseWanRelayState({
        phase: "connected",
        sessionId: null,
        bindingId: null,
        hostDeviceId: null,
        hostName: null,
        error: null,
      }),
    ).toThrow(WanProtocolError);
  });
});

describe("WanClient", () => {
  it("filters active host devices by role === 'host' and revokedAtMs === null", async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: {
        devices: [
          {
            id: "host_active",
            name: "APHANTASIA-PC",
            role: "host",
            platform: "windows",
            online: true,
            lastSeenAtMs: 1790000000000,
            revokedAtMs: null,
          },
          {
            id: "host_revoked",
            name: "OLD-PC",
            role: "host",
            platform: "windows",
            online: false,
            lastSeenAtMs: 1780000000000,
            revokedAtMs: 1785000000000,
          },
          {
            id: "ctrl_android",
            name: "Pixel 9",
            role: "controller",
            platform: "android",
            online: true,
            lastSeenAtMs: 1790000000000,
            revokedAtMs: null,
          },
        ],
      },
    }));

    const client = new WanClient({ fetchImpl });
    const hosts = await client.listHostDevices("tok_pro");

    expect(calls[0]?.url).toBe(`${DEFAULT_CLOUD_API_URL}/api/devices`);
    expect(calls[0]?.init.headers.Authorization).toBe("Bearer tok_pro");
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.id).toBe("host_active");
    expect(filterActiveHostDevices(hosts)).toHaveLength(1);
  });

  it("throws ProRequiredError on HTTP 403 pro_subscription_required during session creation", async () => {
    const { fetchImpl } = createMockFetch(() => ({
      status: 403,
      body: {
        code: "pro_subscription_required",
        message: "Zoomouse Pro required for WAN relay.",
        upgradeUrl: "https://zoomouse-web.pages.dev/dashboard",
      },
    }));

    const client = new WanClient({ fetchImpl });

    let caught: unknown = null;
    try {
      await client.createWanSession("tok_free", "host_1", "ctrl_1");
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ProRequiredError);
    if (caught instanceof ProRequiredError) {
      expect(caught.status).toBe(403);
      expect(caught.code).toBe("pro_subscription_required");
      expect(caught.upgradeUrl).toBe("https://zoomouse-web.pages.dev/dashboard");
    }
  });

  it("throws WanApiError on other HTTP failures", async () => {
    const { fetchImpl } = createMockFetch(() => ({
      status: 401,
      body: { code: "invalid_credentials", message: "Credenciales inválidas." },
    }));

    const client = new WanClient({ fetchImpl });
    await expect(client.login("a@b.com", "wrong")).rejects.toBeInstanceOf(
      WanApiError,
    );
  });

  it("creates and closes a WAN session and tracks relay socket lifecycle", async () => {
    const { fetchImpl, calls } = createMockFetch((url, init) => {
      if (url.endsWith("/api/wan/sessions") && init.method === "POST") {
        return {
          status: 201,
          body: {
            sessionId: "sess_live_42",
            transportBindingId: "bind_live_42",
            wsUrl:
              "wss://zoomouse-api.electrocicla.workers.dev/api/wan/relay/sess_live_42",
            expiresAtMs: 1800000120000,
            iceServers: [],
          },
        };
      }
      if (url.endsWith("/api/wan/sessions/sess_live_42") && init.method === "DELETE") {
        return { status: 200, body: { ok: true, sessionId: "sess_live_42" } };
      }
      return { status: 404, body: { error: "not_found", message: "Not found" } };
    });

    let capturedSocketUrl = "";
    let createdSocket: WanWebSocketLike | null = null;
    const sentPayloads: string[] = [];

    const client = new WanClient({
      fetchImpl,
      webSocketFactory: (url) => {
        capturedSocketUrl = url;
        const socket: WanWebSocketLike = {
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send(data: string) {
            sentPayloads.push(data);
          },
          close() {
            socket.onclose?.({ code: 1000, reason: "client_disconnect" });
          },
        };
        createdSocket = socket;
        return socket;
      },
    });

    const ticket = await client.createWanSession("tok_pro", "host_1", "ctrl_1");
    expect(ticket.sessionId).toBe("sess_live_42");
    expect(ticket.bindingId).toBe("bind_live_42");

    const observedStates: WanRelayState[] = [];
    const connection = client.openRelaySocket(ticket, {
      hostName: "APHANTASIA-PC",
      onStateChange: (state) => {
        observedStates.push(state);
      },
    });

    expect(capturedSocketUrl).toContain("token=tok_pro");
    expect(capturedSocketUrl).toContain("deviceId=ctrl_1");
    expect(observedStates[0]?.phase).toBe("connecting");

    const socket = createdSocket;
    expect(socket).not.toBeNull();
    if (socket !== null) {
      (socket as WanWebSocketLike).onopen?.();
    }
    expect(observedStates[1]?.phase).toBe("connected");
    expect(observedStates[1]?.bindingId).toBe("bind_live_42");

    connection.send('{"type":"ping"}');
    expect(sentPayloads).toEqual(['{"type":"ping"}']);

    connection.close();
    expect(observedStates[2]?.phase).toBe("disconnected");

    await client.closeWanSession("tok_pro", ticket.sessionId);
    expect(calls[1]?.init.method).toBe("DELETE");
  });
});
