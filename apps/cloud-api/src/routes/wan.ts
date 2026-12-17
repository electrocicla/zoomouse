import { Hono } from "hono";
import { z } from "zod";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { createRequireAuth, createServices, parseJsonBody } from "./context.ts";

const createSessionSchema = z.object({
  hostDeviceId: z.string().trim().min(16).max(128),
  controllerDeviceId: z.string().trim().min(16).max(128)
});

export function createWanRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();
  const requireAuth = createRequireAuth(now);

  routes.post("/sessions", requireAuth, async c => {
    const body = await parseJsonBody(c, createSessionSchema);
    const services = createServices(c.env, now);
    const session = await services.wanSessions.createSession({
      accountId: c.get("authUserId"),
      hostDeviceId: body.hostDeviceId,
      controllerDeviceId: body.controllerDeviceId
    });
    return c.json(session, 201);
  });

  routes.get("/sessions", requireAuth, async c => {
    const services = createServices(c.env, now);
    const sessions = await services.wanSessions.listSessions(c.get("authUserId"));
    return c.json({ sessions }, 200);
  });

  routes.delete("/sessions/:sessionId", requireAuth, async c => {
    const sessionId = c.req.param("sessionId");
    const services = createServices(c.env, now);
    await services.wanSessions.closeSession(c.get("authUserId"), sessionId, "closed_by_user");
    return c.json({ ok: true, sessionId }, 200);
  });

  routes.get("/relay/:sessionId", async c => {
    const sessionId = c.req.param("sessionId");
    const upgrade = c.req.header("Upgrade");
    if (upgrade === undefined || upgrade.toLowerCase() !== "websocket") {
      return c.json(
        { error: "upgrade_required", message: "El endpoint de relay requiere WebSocket." },
        426
      );
    }

    const doId = c.env.WAN_RELAY_ROOM.idFromName(sessionId);
    const stub = c.env.WAN_RELAY_ROOM.get(doId);

    const forwardUrl = new URL(c.req.url);
    forwardUrl.searchParams.set("sessionId", sessionId);
    const forwardRequest = new Request(forwardUrl.toString(), {
      method: c.req.method,
      headers: c.req.raw.headers
    });

    return stub.fetch(forwardRequest);
  });

  return routes;
}
