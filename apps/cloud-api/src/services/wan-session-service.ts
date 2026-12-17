import type {
  IceServerConfig,
  WanSessionCreateResponse,
  WanSessionRecord
} from "@zoomouse/wan-protocol";
import { generatePrefixedId } from "../crypto/password.ts";
import type { CloudRepository } from "../repositories/d1-repository.ts";
import type { ClockFn } from "../types/env.ts";
import { BadRequestError, ForbiddenError, NotFoundError } from "../types/errors.ts";
import type { EntitlementService } from "./entitlement-service.ts";

const WAN_SESSION_TTL_MS = 60 * 60 * 1000;

export interface TurnServerOptions {
  readonly turnUrls?: string;
  readonly turnUsername?: string;
  readonly turnCredential?: string;
}

export interface CreateWanSessionInput {
  readonly accountId: string;
  readonly hostDeviceId: string;
  readonly controllerDeviceId: string;
}

export interface RelayRevocationNotifier {
  notifySessionRevoked(sessionId: string, reason: string): Promise<void>;
}

function buildWsUrl(publicApiOrigin: string, sessionId: string): string {
  const trimmed = publicApiOrigin.replace(/\/+$/g, "");
  const wsOrigin = trimmed.startsWith("https://")
    ? `wss://${trimmed.slice("https://".length)}`
    : trimmed.startsWith("http://")
      ? `ws://${trimmed.slice("http://".length)}`
      : `wss://${trimmed}`;
  return `${wsOrigin}/api/wan/relay/${encodeURIComponent(sessionId)}`;
}

function buildIceServers(turn: TurnServerOptions): readonly IceServerConfig[] {
  const servers: IceServerConfig[] = [
    { urls: "stun:stun.cloudflare.com:3478" }
  ];
  if (turn.turnUrls !== undefined && turn.turnUrls.trim().length > 0) {
    const urls = turn.turnUrls
      .split(",")
      .map(item => item.trim())
      .filter(item => item.length > 0);
    if (urls.length > 0) {
      const turnEntry: IceServerConfig = {
        urls,
        ...(turn.turnUsername !== undefined && turn.turnUsername.length > 0 ? { username: turn.turnUsername } : {}),
        ...(turn.turnCredential !== undefined && turn.turnCredential.length > 0 ? { credential: turn.turnCredential } : {})
      };
      servers.push(turnEntry);
    }
  }
  return servers;
}

export class WanSessionService {
  private readonly repo: CloudRepository;
  private readonly entitlements: EntitlementService;
  private readonly publicApiOrigin: string;
  private readonly turnOptions: TurnServerOptions;
  private readonly notifier: RelayRevocationNotifier | null;
  private readonly now: ClockFn;

  public constructor(params: {
    readonly repo: CloudRepository;
    readonly entitlements: EntitlementService;
    readonly publicApiOrigin: string;
    readonly turnOptions?: TurnServerOptions;
    readonly notifier?: RelayRevocationNotifier;
    readonly now?: ClockFn;
  }) {
    this.repo = params.repo;
    this.entitlements = params.entitlements;
    this.publicApiOrigin = params.publicApiOrigin;
    this.turnOptions = params.turnOptions ?? {};
    this.notifier = params.notifier ?? null;
    this.now = params.now ?? (() => Date.now());
  }

  public async createSession(input: CreateWanSessionInput): Promise<WanSessionCreateResponse> {
    await this.entitlements.assertProWanEntitlement(input.accountId);

    if (input.hostDeviceId === input.controllerDeviceId) {
      throw new BadRequestError("invalid_device_pair", "El dispositivo anfitrión y el controlador deben ser distintos.");
    }

    const nowMs = this.now();
    const [host, controller] = await Promise.all([
      this.repo.findDeviceById(input.hostDeviceId, nowMs),
      this.repo.findDeviceById(input.controllerDeviceId, nowMs)
    ]);

    if (host === null || host.accountId !== input.accountId) {
      throw new NotFoundError("host_device_not_found", "Equipo anfitrión no encontrado en esta cuenta.");
    }
    if (controller === null || controller.accountId !== input.accountId) {
      throw new NotFoundError("controller_device_not_found", "Dispositivo controlador no encontrado en esta cuenta.");
    }
    if (host.revokedAtMs !== null || controller.revokedAtMs !== null) {
      throw new ForbiddenError("device_revoked", "Uno de los dispositivos fue revocado.");
    }
    if (host.role !== "host" || controller.role !== "controller") {
      throw new BadRequestError("invalid_device_role", "Roles de dispositivo inválidos para sesión WAN.");
    }

    const sessionId = generatePrefixedId("ses");
    const transportBindingId = generatePrefixedId("bnd");
    const expiresAtMs = nowMs + WAN_SESSION_TTL_MS;

    const record: WanSessionRecord = {
      sessionId,
      accountId: input.accountId,
      hostDeviceId: host.id,
      controllerDeviceId: controller.id,
      transportBindingId,
      state: "active",
      createdAtMs: nowMs,
      expiresAtMs
    };

    await this.repo.createWanSession(record);
    await Promise.all([
      this.repo.touchDevice(host.id, nowMs),
      this.repo.touchDevice(controller.id, nowMs)
    ]);

    return {
      sessionId,
      transportBindingId,
      wsUrl: buildWsUrl(this.publicApiOrigin, sessionId),
      expiresAtMs,
      iceServers: buildIceServers(this.turnOptions)
    };
  }

  public async listSessions(accountId: string): Promise<readonly WanSessionRecord[]> {
    return this.repo.listWanSessionsByAccount(accountId);
  }

  public async closeSession(accountId: string, sessionId: string, reason = "session_closed"): Promise<void> {
    const nowMs = this.now();
    const closed = await this.repo.closeWanSession(sessionId, accountId, "revoked", nowMs);
    if (!closed) {
      const existing = await this.repo.findWanSessionById(sessionId);
      if (existing === null || existing.accountId !== accountId) {
        throw new NotFoundError("session_not_found", "Sesión WAN no encontrada.");
      }
      return;
    }
    if (this.notifier !== null) {
      await this.notifier.notifySessionRevoked(sessionId, reason);
    }
  }

  public async notifySessionsRevoked(sessionIds: readonly string[], reason: string): Promise<void> {
    if (this.notifier === null) {
      return;
    }
    await Promise.all(sessionIds.map(id => this.notifier?.notifySessionRevoked(id, reason)));
  }
}
