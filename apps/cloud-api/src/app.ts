import { Hono } from "hono";
import { cors } from "hono/cors";
import { createAssetRoutes } from "./routes/assets.ts";
import { createAuthRoutes } from "./routes/auth.ts";
import { createBillingRoutes, type BillingRoutesOptions } from "./routes/billing.ts";
import { createDeviceRoutes } from "./routes/devices.ts";
import { createEntitlementRoutes } from "./routes/entitlements.ts";
import { createHealthRoutes } from "./routes/health.ts";
import { createWanRoutes } from "./routes/wan.ts";
import type { ClockFn, CloudAppBindings } from "./types/env.ts";
import { AppError } from "./types/errors.ts";

export interface CloudApiAppOptions {
  readonly billing?: BillingRoutesOptions;
}

function parseAllowedOrigins(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [];
  }
  return raw
    .split(",")
    .map(origin => origin.trim())
    .filter(origin => origin.length > 0);
}

export function createCloudApiApp(
  now: ClockFn = () => Date.now(),
  options: CloudApiAppOptions = {}
): Hono<CloudAppBindings> {
  const app = new Hono<CloudAppBindings>();

  app.use(
    "/api/*",
    cors({
      origin: (origin, c) => {
        if (origin.length === 0) {
          return "";
        }
        const allowed = parseAllowedOrigins(c.env.ALLOWED_ORIGINS);
        return allowed.includes(origin) ? origin : "";
      },
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type", "X-Zoomouse-Device-Id"],
      maxAge: 86400
    })
  );

  app.use("/api/*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
  });

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        {
          error: err.code,
          message: err.message
        },
        err.status
      );
    }
    return c.json(
      {
        error: "internal_server_error",
        message: "Error interno del servidor."
      },
      500
    );
  });

  app.notFound(c => {
    return c.json(
      {
        error: "not_found",
        message: "Ruta no encontrada."
      },
      404
    );
  });

  app.route("/api/health", createHealthRoutes(now));
  app.route("/api/auth", createAuthRoutes(now));
  app.route("/api/entitlements", createEntitlementRoutes(now));
  app.route("/api/billing", createBillingRoutes(now, options.billing));
  app.route("/api/devices", createDeviceRoutes(now));
  app.route("/api/wan", createWanRoutes(now));
  app.route("/api/assets", createAssetRoutes(now));

  return app;
}
