import { Hono } from "hono";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";

export function createHealthRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();

  routes.get("/", c => {
    return c.json({
      ok: true,
      service: "zoomouse-cloud-api",
      version: "0.1.0",
      timestampMs: now()
    });
  });

  return routes;
}
