import { Hono } from "hono";
import { z } from "zod";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { createRequireAuth, createServices, parseJsonBody } from "./context.ts";

const enrollSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.enum(["host", "controller"]),
  platform: z.enum(["windows", "android", "web"]),
  publicKeyFingerprint: z.string().trim().min(8).max(128)
});

const pairingCodeSchema = z.object({
  hostDeviceId: z.string().trim().min(16).max(128)
});

const pairWithCodeSchema = z.object({
  code: z.string().trim().min(4).max(16),
  controllerName: z.string().trim().min(1).max(120),
  platform: z.enum(["windows", "android", "web"]),
  publicKeyFingerprint: z.string().trim().min(8).max(128)
});

export function createDeviceRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();
  const requireAuth = createRequireAuth(now);

  routes.use("*", requireAuth);

  routes.get("/", async c => {
    const services = createServices(c.env, now);
    const devices = await services.devices.listDevices(c.get("authUserId"));
    return c.json({ devices }, 200);
  });

  routes.post("/enroll", async c => {
    const body = await parseJsonBody(c, enrollSchema);
    const services = createServices(c.env, now);
    const device = await services.devices.enrollDevice({
      accountId: c.get("authUserId"),
      name: body.name,
      role: body.role,
      platform: body.platform,
      publicKeyFingerprint: body.publicKeyFingerprint
    });
    return c.json({ device }, 201);
  });

  routes.post("/pairing-code", async c => {
    const body = await parseJsonBody(c, pairingCodeSchema);
    const services = createServices(c.env, now);
    const pairing = await services.devices.createPairingCode(c.get("authUserId"), body.hostDeviceId);
    return c.json(pairing, 201);
  });

  routes.post("/pair-with-code", async c => {
    const body = await parseJsonBody(c, pairWithCodeSchema);
    const services = createServices(c.env, now);
    const paired = await services.devices.pairWithCode({
      accountId: c.get("authUserId"),
      code: body.code,
      controllerName: body.controllerName,
      platform: body.platform,
      publicKeyFingerprint: body.publicKeyFingerprint
    });
    return c.json(paired, 201);
  });

  routes.delete("/:deviceId", async c => {
    const deviceId = c.req.param("deviceId");
    const services = createServices(c.env, now);
    const revokedSessions = await services.devices.revokeDevice(c.get("authUserId"), deviceId);
    await services.wanSessions.notifySessionsRevoked(revokedSessions, "device_revoked");
    return c.json({ ok: true, deviceId, revokedSessions }, 200);
  });

  return routes;
}
