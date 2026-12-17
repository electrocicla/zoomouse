import { Hono } from "hono";
import { z } from "zod";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { createRequireAuth, createServices } from "./context.ts";

const activateProSchema = z.object({
  provider: z.enum(["web", "google_play", "startup_preview"]).optional(),
  externalSubscriptionId: z.string().trim().min(1).max(256).nullable().optional(),
  durationDays: z.number().int().min(1).max(365).optional()
});

const cancelProSchema = z.object({
  immediate: z.boolean().optional()
});

export function createEntitlementRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();
  const requireAuth = createRequireAuth(now);

  routes.use("*", requireAuth);

  routes.get("/", async c => {
    const services = createServices(c.env, now);
    const entitlement = await services.entitlements.getEntitlement(c.get("authUserId"));
    return c.json({ entitlement }, 200);
  });

  routes.post("/activate-pro", async c => {
    if (c.env.ALLOW_PREVIEW_PRO_ACTIVATION !== "true") {
      return c.json(
        {
          error: "google_play_billing_required",
          message: "Activa Zoomouse Pro desde Google Play en la app de Android."
        },
        403
      );
    }

    let parsedData: z.infer<typeof activateProSchema> = {};
    try {
      const raw: unknown = await c.req.json();
      const parsed = activateProSchema.safeParse(raw);
      if (parsed.success) {
        parsedData = parsed.data;
      }
    } catch {
      // Allow empty POST body to activate default 30-day Pro plan.
    }

    const services = createServices(c.env, now);
    const entitlement = await services.entitlements.activatePro({
      accountId: c.get("authUserId"),
      ...(parsedData.provider !== undefined ? { provider: parsedData.provider } : {}),
      ...(parsedData.externalSubscriptionId !== undefined
        ? { externalSubscriptionId: parsedData.externalSubscriptionId }
        : {}),
      ...(parsedData.durationDays !== undefined
        ? { durationMs: parsedData.durationDays * 24 * 60 * 60 * 1000 }
        : {})
    });
    return c.json({ entitlement }, 200);
  });

  routes.post("/cancel", async c => {
    let immediate: boolean | undefined;
    try {
      const raw: unknown = await c.req.json();
      const parsed = cancelProSchema.safeParse(raw);
      if (parsed.success) {
        immediate = parsed.data.immediate;
      }
    } catch {
      // Allow empty POST body.
    }

    const services = createServices(c.env, now);
    const entitlement = await services.entitlements.cancelPro({
      accountId: c.get("authUserId"),
      ...(immediate !== undefined ? { immediate } : {})
    });

    if (!entitlement.wanEnabled) {
      const revoked = await services.repo.revokeAllAccountWanSessions(c.get("authUserId"), now());
      await services.wanSessions.notifySessionsRevoked(revoked, "pro_subscription_canceled");
    }

    return c.json({ entitlement }, 200);
  });

  return routes;
}
