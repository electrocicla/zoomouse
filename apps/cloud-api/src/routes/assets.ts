import { Hono } from "hono";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { BadRequestError, NotFoundError } from "../types/errors.ts";

export interface ReleaseAssetItem {
  readonly key: string;
  readonly filename: string;
  readonly platform: "windows" | "android" | "other";
  readonly sizeBytes: number;
  readonly uploadedAt: string;
  readonly downloadUrl: string;
}

function inferPlatform(filename: string): "windows" | "android" | "other" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".exe") || lower.endsWith(".msi") || lower.includes("windows")) {
    return "windows";
  }
  if (lower.endsWith(".apk") || lower.endsWith(".aab") || lower.includes("android")) {
    return "android";
  }
  return "other";
}

function isSafeFilename(name: string): boolean {
  return name.length > 0
    && name.length <= 180
    && /^[A-Za-z0-9._-]+$/.test(name)
    && !name.includes("..");
}

function buildFallbackReleases(publicApiOrigin: string, nowIso: string): readonly ReleaseAssetItem[] {
  const base = publicApiOrigin.replace(/\/+$/g, "");
  return [
    {
      key: "releases/zoomouse-windows-latest.exe",
      filename: "zoomouse-windows-latest.exe",
      platform: "windows",
      sizeBytes: 0,
      uploadedAt: nowIso,
      downloadUrl: `${base}/api/assets/releases/zoomouse-windows-latest.exe`
    },
    {
      key: "releases/zoomouse-android-latest.apk",
      filename: "zoomouse-android-latest.apk",
      platform: "android",
      sizeBytes: 0,
      uploadedAt: nowIso,
      downloadUrl: `${base}/api/assets/releases/zoomouse-android-latest.apk`
    }
  ];
}

export function createAssetRoutes(now: ClockFn = () => Date.now()): Hono<CloudAppBindings> {
  const routes = new Hono<CloudAppBindings>();

  routes.get("/releases", async c => {
    const publicOrigin = c.env.PUBLIC_API_ORIGIN.replace(/\/+$/g, "");
    const nowIso = new Date(now()).toISOString();

    try {
      const listed = await c.env.ASSETS_BUCKET.list({ prefix: "releases/", limit: 50 });
      const items: ReleaseAssetItem[] = listed.objects
        .filter(obj => !obj.key.endsWith("/"))
        .map(obj => {
          const filename = obj.key.startsWith("releases/") ? obj.key.slice("releases/".length) : obj.key;
          return {
            key: obj.key,
            filename,
            platform: inferPlatform(filename),
            sizeBytes: obj.size,
            uploadedAt: obj.uploaded.toISOString(),
            downloadUrl: `${publicOrigin}/api/assets/releases/${encodeURIComponent(filename)}`
          };
        });

      if (items.length === 0) {
        return c.json({
          source: "fallback",
          releases: buildFallbackReleases(publicOrigin, nowIso)
        });
      }

      return c.json({
        source: "r2",
        releases: items
      });
    } catch {
      return c.json({
        source: "fallback",
        releases: buildFallbackReleases(publicOrigin, nowIso)
      });
    }
  });

  routes.get("/releases/:filename", async c => {
    const filename = c.req.param("filename");
    if (!isSafeFilename(filename)) {
      throw new BadRequestError("invalid_asset_name", "Nombre de archivo inválido.");
    }

    const object = await c.env.ASSETS_BUCKET.get(`releases/${filename}`);
    if (object === null) {
      throw new NotFoundError("release_not_found", "Archivo de lanzamiento no encontrado en R2.");
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/octet-stream");
    }
    headers.set("Content-Disposition", `attachment; filename="${filename}"`);
    headers.set("ETag", object.httpEtag);

    return new Response(object.body, {
      status: 200,
      headers
    });
  });

  return routes;
}
