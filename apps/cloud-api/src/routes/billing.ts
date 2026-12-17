import { Hono } from "hono";
import { z } from "zod";
import { GoogleAuthTokenProvider, parseGoogleServiceAccountFromEnv } from "../billing/google-auth.ts";
import { HttpGooglePlayClient, type GooglePlayClient } from "../billing/google-play-client.ts";
import {
  DEFAULT_GOOGLE_PLAY_PACKAGE_NAME,
  DEFAULT_GOOGLE_PLAY_PRODUCT_ID,
  GooglePlayBillingService
} from "../billing/google-play-service.ts";
import { constantTimeEqual } from "../crypto/password.ts";
import type { ClockFn, CloudApiEnv, CloudAppBindings } from "../types/env.ts";
import { UnauthorizedError } from "../types/errors.ts";
import { createRequireAuth, createServices, parseJsonBody } from "./context.ts";

const textEncoder = new TextEncoder();

const verifyPurchaseSchema = z.object({
  purchaseToken: z.string().trim().min(8).max(4096),
  productId: z.string().trim().min(1).max(128)
});

const restorePurchasesSchema = z.object({
  purchaseTokens: z.array(z.string().trim().min(8).max(4096)).max(10)
});

const rtdnEnvelopeSchema = z.object({
  message: z.object({
    data: z.string().min(1).max(65_536),
    messageId: z.string().trim().min(1).max(256),
    publishTime: z.string().optional()
  }),
  subscription: z.string().optional()
});

export interface BillingRoutesOptions {
  readonly createPlayClient?: (env: CloudApiEnv, now: ClockFn) => GooglePlayClient;
}

function defaultCreatePlayClient(env: CloudApiEnv, now: ClockFn): GooglePlayClient {
  const credentials = parseGoogleServiceAccountFromEnv(env);
  const tokenProvider = new GoogleAuthTokenProvider(credentials, now);
  return new HttpGooglePlayClient(tokenProvider);
}

function verifyRtdnSecret(
  expectedSecret: string | undefined,
  providedCandidates: readonly (string | undefined)[]
): void {
  const trimmedExpected = expectedSecret?.trim();
  if (trimmedExpected === undefined || trimmedExpected.length === 0) {
    return;
  }
  const expectedBytes = textEncoder.encode(trimmedExpected);
  for (const candidate of providedCandidates) {
    const trimmedCandidate = candidate?.trim();
    if (trimmedCandidate === undefined || trimmedCandidate.length === 0) {
      continue;
    }
    const candidateBytes = textEncoder.encode(trimmedCandidate);
    if (constantTimeEqual(expectedBytes, candidateBytes)) {
      return;
    }
  }
  throw new UnauthorizedError("invalid_rtdn_token", "Token de verificación RTDN inválido.");
}

function buildBillingService(
  env: CloudApiEnv,
  now: ClockFn,
  createPlayClient: (env: CloudApiEnv, now: ClockFn) => GooglePlayClient
): GooglePlayBillingService {
  const services = createServices(env, now);
  const packageName = env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || DEFAULT_GOOGLE_PLAY_PACKAGE_NAME;
  const expectedProductId = env.GOOGLE_PLAY_PRODUCT_ID?.trim() || DEFAULT_GOOGLE_PLAY_PRODUCT_ID;
  const defaultBasePlanId = env.GOOGLE_PLAY_BASE_PLAN_ID?.trim() || undefined;
  return new GooglePlayBillingService({
    repo: services.repo,
    playClient: createPlayClient(env, now),
    packageName,
    expectedProductId,
    ...(defaultBasePlanId !== undefined ? { defaultBasePlanId } : {}),
    now,
    onEntitlementRevoked: async (accountId, reason) => {
      const revokedSessions = await services.repo.revokeAllAccountWanSessions(accountId, now());
      await services.wanSessions.notifySessionsRevoked(revokedSessions, reason);
    }
  });
}

export function createBillingRoutes(
  now: ClockFn = () => Date.now(),
  options: BillingRoutesOptions = {}
): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();
  const requireAuth = createRequireAuth(now);
  const createPlayClient = options.createPlayClient ?? defaultCreatePlayClient;

  routes.post("/google-play/verify", requireAuth, async c => {
    const body = await parseJsonBody(c, verifyPurchaseSchema);
    const service = buildBillingService(c.env, now, createPlayClient);
    const result = await service.verifyPurchase({
      accountId: c.get("authUserId"),
      purchaseToken: body.purchaseToken,
      productId: body.productId
    });
    return c.json(result, 200);
  });

  routes.post("/google-play/restore", requireAuth, async c => {
    const body = await parseJsonBody(c, restorePurchasesSchema);
    const service = buildBillingService(c.env, now, createPlayClient);
    const result = await service.restorePurchases({
      accountId: c.get("authUserId"),
      purchaseTokens: body.purchaseTokens
    });
    return c.json(result, 200);
  });

  routes.post("/google-play/rtdn", async c => {
    const authHeader = c.req.header("Authorization");
    const bearerToken = authHeader !== undefined && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length)
      : undefined;

    verifyRtdnSecret(c.env.GOOGLE_PLAY_RTDN_TOKEN, [
      c.req.header("X-Zoomouse-RTDN-Token"),
      c.req.query("token"),
      bearerToken
    ]);

    const body = await parseJsonBody(c, rtdnEnvelopeSchema);
    const service = buildBillingService(c.env, now, createPlayClient);
    await service.handleRtdnNotification(body);
    return c.json({ ok: true }, 200);
  });

  return routes;
}
