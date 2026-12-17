import {
  evaluateSignal,
  isEntitlementWanActive,
  isRelayWireMessage,
  RELAY_LIMITS,
  type DeviceRole,
  type RelayWireMessage,
  type SignalRoute
} from "@zoomouse/wan-protocol";
import { resolveJwtSecret, verifyAccessToken } from "../crypto/jwt.ts";
import { D1CloudRepository } from "../repositories/d1-repository.ts";
import type { CloudApiEnv } from "../types/env.ts";

const LEASE_CHECK_INTERVAL_MS = 60_000;
const REVOCATION_CLOSE_CODE = 4003;

interface PeerAttachment {
  readonly accountId: string;
  readonly sessionId: string;
  readonly transportBindingId: string;
  readonly deviceId: string;
  readonly peerDeviceId: string;
  readonly role: DeviceRole;
  readonly expiresAtMs: number;
}

interface StoredRoomMeta {
  readonly accountId: string;
  readonly sessionId: string;
}

function isPeerAttachment(value: unknown): value is PeerAttachment {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Readonly<Record<string, unknown>>;
  return typeof candidate.accountId === "string"
    && typeof candidate.sessionId === "string"
    && typeof candidate.transportBindingId === "string"
    && typeof candidate.deviceId === "string"
    && typeof candidate.peerDeviceId === "string"
    && (candidate.role === "host" || candidate.role === "controller")
    && typeof candidate.expiresAtMs === "number";
}

function isStoredRoomMeta(value: unknown): value is StoredRoomMeta {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Readonly<Record<string, unknown>>;
  return typeof candidate.accountId === "string" && typeof candidate.sessionId === "string";
}

function sendJson(ws: WebSocket, message: RelayWireMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Socket may already be closing.
  }
}

function extractBearerOrQueryToken(request: Request, url: URL): string | null {
  const authHeader = request.headers.get("Authorization");
  if (authHeader !== null && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token.length > 0) {
      return token;
    }
  }
  const queryToken = url.searchParams.get("token");
  if (queryToken !== null && queryToken.trim().length > 0) {
    return queryToken.trim();
  }
  return null;
}

export class WanRelayRoom implements DurableObject {
  private readonly ctx: DurableObjectState;
  private readonly env: CloudApiEnv;

  public constructor(ctx: DurableObjectState, env: CloudApiEnv) {
    this.ctx = ctx;
    this.env = env;
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname.endsWith("/revoke")) {
      let reason = "session_revoked";
      try {
        const body: unknown = await request.json();
        if (typeof body === "object" && body !== null && "reason" in body && typeof body.reason === "string") {
          reason = body.reason;
        }
      } catch {
        // Use default reason.
      }
      await this.broadcastRevocationAndClose(reason);
      return Response.json({ ok: true });
    }

    const upgrade = request.headers.get("Upgrade");
    if (upgrade === null || upgrade.toLowerCase() !== "websocket") {
      return Response.json(
        { error: "upgrade_required", message: "Se requiere una conexión WebSocket." },
        { status: 426 }
      );
    }

    const nowMs = Date.now();
    const token = extractBearerOrQueryToken(request, url);
    if (token === null) {
      return Response.json({ error: "unauthorized", message: "Token de acceso requerido." }, { status: 401 });
    }

    const claims = await verifyAccessToken(token, resolveJwtSecret(this.env.JWT_SECRET), nowMs);
    if (claims === null) {
      return Response.json({ error: "unauthorized", message: "Token inválido o expirado." }, { status: 401 });
    }

    const sessionId = url.searchParams.get("sessionId") ?? url.pathname.split("/").pop() ?? "";
    const deviceId = url.searchParams.get("deviceId") ?? request.headers.get("X-Zoomouse-Device-Id") ?? "";
    if (sessionId.length === 0 || deviceId.length === 0) {
      return Response.json(
        { error: "bad_request", message: "Se requieren sessionId y deviceId." },
        { status: 400 }
      );
    }

    const repo = new D1CloudRepository(this.env.DB);
    const entitlement = await repo.getEntitlement(claims.sub, nowMs);
    if (entitlement === null || !isEntitlementWanActive(entitlement, nowMs)) {
      return Response.json(
        {
          error: "pro_subscription_required",
          message: "La conexión por Internet requiere Zoomouse Pro. La conexión en red local (LAN) es siempre gratuita."
        },
        { status: 403 }
      );
    }

    const session = await repo.findWanSessionById(sessionId);
    if (
      session === null
      || session.accountId !== claims.sub
      || session.state !== "active"
      || session.expiresAtMs <= nowMs
    ) {
      return Response.json(
        { error: "session_unavailable", message: "La sesión WAN no está activa o expiró." },
        { status: 403 }
      );
    }

    let role: DeviceRole;
    let peerDeviceId: string;
    if (deviceId === session.hostDeviceId) {
      role = "host";
      peerDeviceId = session.controllerDeviceId;
    } else if (deviceId === session.controllerDeviceId) {
      role = "controller";
      peerDeviceId = session.hostDeviceId;
    } else {
      return Response.json(
        { error: "device_not_bound", message: "El dispositivo no pertenece a esta sesión WAN." },
        { status: 403 }
      );
    }

    const device = await repo.findDeviceById(deviceId, nowMs);
    if (device === null || device.accountId !== claims.sub || device.revokedAtMs !== null) {
      return Response.json(
        { error: "device_revoked", message: "El dispositivo fue revocado." },
        { status: 403 }
      );
    }

    await repo.touchDevice(deviceId, nowMs);

    const pair = new WebSocketPair();
    const clientSocket = pair[0];
    const serverSocket = pair[1];

    const attachment: PeerAttachment = {
      accountId: claims.sub,
      sessionId: session.sessionId,
      transportBindingId: session.transportBindingId,
      deviceId,
      peerDeviceId,
      role,
      expiresAtMs: Math.min(session.expiresAtMs, entitlement.expiresAtMs)
    };

    // Replace any stale connection for the same deviceId.
    for (const existing of this.ctx.getWebSockets(deviceId)) {
      try {
        existing.close(4000, "replaced_by_new_connection");
      } catch {
        // Ignore close errors.
      }
    }

    this.ctx.acceptWebSocket(serverSocket, [role, deviceId]);
    serverSocket.serializeAttachment(attachment);

    await this.ctx.storage.put<StoredRoomMeta>("room_meta", {
      accountId: claims.sub,
      sessionId: session.sessionId
    });
    await this.ctx.storage.setAlarm(nowMs + LEASE_CHECK_INTERVAL_MS);

    this.broadcastPeerStatus(deviceId, role, true, nowMs);

    return new Response(null, { status: 101, webSocket: clientSocket });
  }

  public async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") {
      sendJson(ws, { type: "error", code: "invalid_frame", message: "Se esperaba mensaje JSON UTF-8." });
      return;
    }

    const rawAttachment: unknown = ws.deserializeAttachment();
    if (!isPeerAttachment(rawAttachment)) {
      ws.close(4001, "missing_peer_context");
      return;
    }

    const nowMs = Date.now();
    if (rawAttachment.expiresAtMs <= nowMs) {
      sendJson(ws, { type: "revoked", reason: "session_expired", timestampMs: nowMs });
      ws.close(REVOCATION_CLOSE_CODE, "session_expired");
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      sendJson(ws, { type: "error", code: "invalid_json", message: "JSON inválido." });
      return;
    }

    if (!isRelayWireMessage(parsed)) {
      sendJson(ws, { type: "error", code: "invalid_message", message: "Formato de mensaje relay inválido." });
      return;
    }

    switch (parsed.type) {
      case "ping": {
        sendJson(ws, { type: "pong", timestampMs: nowMs });
        return;
      }
      case "pong": {
        return;
      }
      case "signal": {
        const seqKey = `seq:${rawAttachment.deviceId}:${rawAttachment.peerDeviceId}`;
        const storedSeq = await this.ctx.storage.get<number>(seqKey);
        const highestSequence = typeof storedSeq === "number" && Number.isSafeInteger(storedSeq) ? storedSeq : 0;

        const route: SignalRoute = {
          accountId: rawAttachment.accountId,
          sessionId: rawAttachment.sessionId,
          transportBindingId: rawAttachment.transportBindingId,
          fromDeviceId: rawAttachment.deviceId,
          toDeviceId: rawAttachment.peerDeviceId,
          highestSequence,
          validUntilMs: rawAttachment.expiresAtMs
        };

        const decision = evaluateSignal(JSON.stringify(parsed.envelope), route, nowMs);
        if (!decision.ok) {
          sendJson(ws, {
            type: "error",
            code: decision.reason,
            message: `Señalización rechazada: ${decision.reason}`
          });
          return;
        }

        await this.ctx.storage.put(seqKey, decision.nextHighestSequence);
        this.forwardToDevice(rawAttachment.peerDeviceId, parsed);
        return;
      }
      case "relay-frame": {
        if (
          parsed.fromDeviceId !== rawAttachment.deviceId
          || parsed.toDeviceId !== rawAttachment.peerDeviceId
          || parsed.payloadBase64.length > RELAY_LIMITS.maxRelayFrameBase64Chars
        ) {
          sendJson(ws, {
            type: "error",
            code: "invalid_relay_frame",
            message: "Marco relay no coincide con el enlace de sesión o excede el límite."
          });
          return;
        }
        this.forwardToDevice(rawAttachment.peerDeviceId, parsed);
        return;
      }
      default: {
        sendJson(ws, {
          type: "error",
          code: "unsupported_client_message",
          message: "Tipo de mensaje reservado para el servidor."
        });
      }
    }
  }

  public async webSocketClose(ws: WebSocket): Promise<void> {
    const rawAttachment: unknown = ws.deserializeAttachment();
    if (isPeerAttachment(rawAttachment)) {
      this.broadcastPeerStatus(rawAttachment.deviceId, rawAttachment.role, false, Date.now());
    }
  }

  public async webSocketError(ws: WebSocket): Promise<void> {
    const rawAttachment: unknown = ws.deserializeAttachment();
    if (isPeerAttachment(rawAttachment)) {
      this.broadcastPeerStatus(rawAttachment.deviceId, rawAttachment.role, false, Date.now());
    }
  }

  public async alarm(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) {
      return;
    }

    const meta: unknown = await this.ctx.storage.get("room_meta");
    if (!isStoredRoomMeta(meta)) {
      await this.broadcastRevocationAndClose("missing_room_metadata");
      return;
    }

    const nowMs = Date.now();
    const repo = new D1CloudRepository(this.env.DB);
    const [entitlement, session] = await Promise.all([
      repo.getEntitlement(meta.accountId, nowMs),
      repo.findWanSessionById(meta.sessionId)
    ]);

    if (entitlement === null || !isEntitlementWanActive(entitlement, nowMs)) {
      await this.broadcastRevocationAndClose("pro_subscription_expired");
      return;
    }
    if (session === null || session.state !== "active" || session.expiresAtMs <= nowMs) {
      await this.broadcastRevocationAndClose("session_expired");
      return;
    }

    await this.ctx.storage.setAlarm(nowMs + LEASE_CHECK_INTERVAL_MS);
  }

  private forwardToDevice(targetDeviceId: string, message: RelayWireMessage): void {
    const targets = this.ctx.getWebSockets(targetDeviceId);
    for (const target of targets) {
      sendJson(target, message);
    }
  }

  private broadcastPeerStatus(deviceId: string, role: DeviceRole, online: boolean, timestampMs: number): void {
    const statusMsg: RelayWireMessage = {
      type: "peer-status",
      deviceId,
      role,
      online,
      timestampMs
    };
    for (const socket of this.ctx.getWebSockets()) {
      const rawAttachment: unknown = socket.deserializeAttachment();
      if (isPeerAttachment(rawAttachment) && rawAttachment.deviceId !== deviceId) {
        sendJson(socket, statusMsg);
      }
    }
  }

  private async broadcastRevocationAndClose(reason: string): Promise<void> {
    const nowMs = Date.now();
    const revokedMsg: RelayWireMessage = {
      type: "revoked",
      reason,
      timestampMs: nowMs
    };
    for (const socket of this.ctx.getWebSockets()) {
      sendJson(socket, revokedMsg);
      try {
        socket.close(REVOCATION_CLOSE_CODE, reason);
      } catch {
        // Ignore close errors.
      }
    }
    await this.ctx.storage.deleteAlarm();
  }
}
