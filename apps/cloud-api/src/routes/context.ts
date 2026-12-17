import type { Context, MiddlewareHandler } from "hono";
import type { ZodType } from "zod";
import { resolveJwtSecret, verifyAccessToken } from "../crypto/jwt.ts";
import { D1CloudRepository, type CloudRepository } from "../repositories/d1-repository.ts";
import { AuthService } from "../services/auth-service.ts";
import { DeviceService } from "../services/device-service.ts";
import { EntitlementService } from "../services/entitlement-service.ts";
import {
  WanSessionService,
  type RelayRevocationNotifier,
  type TurnServerOptions
} from "../services/wan-session-service.ts";
import type { ClockFn, CloudApiEnv, CloudAppBindings } from "../types/env.ts";
import { BadRequestError, UnauthorizedError } from "../types/errors.ts";

export interface ServiceContainer {
  readonly repo: CloudRepository;
  readonly auth: AuthService;
  readonly entitlements: EntitlementService;
  readonly devices: DeviceService;
  readonly wanSessions: WanSessionService;
  readonly now: ClockFn;
}

function createDurableObjectNotifier(namespace: DurableObjectNamespace): RelayRevocationNotifier {
  return {
    async notifySessionRevoked(sessionId: string, reason: string): Promise<void> {
      try {
        const id = namespace.idFromName(sessionId);
        const stub = namespace.get(id);
        await stub.fetch("https://wan-relay.internal/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason })
        });
      } catch {
        // Best-effort revocation broadcast; D1 state is already authoritative.
      }
    }
  };
}

export function createServices(env: CloudApiEnv, now: ClockFn = () => Date.now()): ServiceContainer {
  const repo = new D1CloudRepository(env.DB);
  const entitlements = new EntitlementService(repo, now);
  const auth = new AuthService(repo, entitlements, resolveJwtSecret(env.JWT_SECRET), now);
  const devices = new DeviceService(repo, now);
  const turnOptions: TurnServerOptions = {
    ...(env.TURN_URLS !== undefined ? { turnUrls: env.TURN_URLS } : {}),
    ...(env.TURN_USERNAME !== undefined ? { turnUsername: env.TURN_USERNAME } : {}),
    ...(env.TURN_CREDENTIAL !== undefined ? { turnCredential: env.TURN_CREDENTIAL } : {})
  };
  const wanSessions = new WanSessionService({
    repo,
    entitlements,
    publicApiOrigin: env.PUBLIC_API_ORIGIN,
    turnOptions,
    notifier: createDurableObjectNotifier(env.WAN_RELAY_ROOM),
    now
  });
  return { repo, auth, entitlements, devices, wanSessions, now };
}

export function createRequireAuth(now: ClockFn = () => Date.now()): MiddlewareHandler<CloudAppBindings> {
  return async (c, next) => {
    const authHeader = c.req.header("Authorization");
    if (authHeader === undefined || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedError("missing_token", "Encabezado Authorization Bearer requerido.");
    }
    const token = authHeader.slice("Bearer ".length).trim();
    if (token.length === 0) {
      throw new UnauthorizedError("missing_token", "Token de acceso vacío.");
    }
    const claims = await verifyAccessToken(token, resolveJwtSecret(c.env.JWT_SECRET), now());
    if (claims === null) {
      throw new UnauthorizedError("invalid_token", "Token de acceso inválido o expirado.");
    }
    const repo = new D1CloudRepository(c.env.DB);
    const user = await repo.findUserById(claims.sub);
    if (user === null) {
      throw new UnauthorizedError("account_not_found", "Cuenta no encontrada o eliminada.");
    }
    c.set("authUserId", claims.sub);
    c.set("authEmail", claims.email);
    c.set("authSessionId", claims.sid);
    await next();
  };
}

export async function parseJsonBody<T>(c: Context<CloudAppBindings>, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequestError("invalid_json", "Cuerpo JSON inválido.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const message = firstIssue !== undefined
      ? `${firstIssue.path.join(".") || "body"}: ${firstIssue.message}`
      : "Datos de entrada inválidos.";
    throw new BadRequestError("validation_error", message);
  }
  return parsed.data;
}
