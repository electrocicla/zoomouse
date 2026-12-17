import { Hono } from "hono";
import { z } from "zod";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { createRequireAuth, createServices, parseJsonBody } from "./context.ts";

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(120)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(4096)
});

const logoutSchema = z.object({
  refreshToken: z.string().min(1).max(4096).optional()
});

export function createAuthRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();
  const requireAuth = createRequireAuth(now);

  routes.post("/register", async c => {
    const body = await parseJsonBody(c, registerSchema);
    const services = createServices(c.env, now);
    const result = await services.auth.register(body);
    return c.json(result, 201);
  });

  routes.post("/login", async c => {
    const body = await parseJsonBody(c, loginSchema);
    const services = createServices(c.env, now);
    const result = await services.auth.login(body);
    return c.json(result, 200);
  });

  routes.post("/refresh", async c => {
    const body = await parseJsonBody(c, refreshSchema);
    const services = createServices(c.env, now);
    const result = await services.auth.refresh(body.refreshToken);
    return c.json(result, 200);
  });

  routes.post("/logout", requireAuth, async c => {
    let refreshToken: string | undefined;
    try {
      const raw: unknown = await c.req.json();
      const parsed = logoutSchema.safeParse(raw);
      if (parsed.success) {
        refreshToken = parsed.data.refreshToken;
      }
    } catch {
      // Optional body on logout.
    }
    const services = createServices(c.env, now);
    const logoutParams: { readonly sessionId: string; readonly refreshToken?: string } = {
      sessionId: c.get("authSessionId"),
      ...(refreshToken !== undefined ? { refreshToken } : {})
    };
    await services.auth.logout(logoutParams);
    return c.json({ ok: true }, 200);
  });

  routes.get("/me", requireAuth, async c => {
    const services = createServices(c.env, now);
    const me = await services.auth.getMe(c.get("authUserId"));
    return c.json(me, 200);
  });

  routes.delete("/account", requireAuth, async c => {
    const services = createServices(c.env, now);
    const revokedSessions = await services.auth.deleteAccount(c.get("authUserId"));
    await services.wanSessions.notifySessionsRevoked(revokedSessions, "account_deleted");
    return c.json({ ok: true, deleted: true }, 200);
  });

  return routes;
}
