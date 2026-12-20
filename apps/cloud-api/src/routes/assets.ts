import { Hono } from "hono";
import type { ClockFn, CloudAppBindings } from "../types/env.ts";
import { BadRequestError, NotFoundError } from "../types/errors.ts";

export interface ReleaseAssetItem {
  readonly key: string;
  readonly filename: string;
  readonly name: string;
  readonly version: string;
  readonly notes: string;
  readonly platform: "windows" | "android" | "other";
  readonly sizeBytes: number;
  readonly uploadedAt: string;
  readonly downloadUrl: string;
}

function inferPlatform(filename: string): "windows" | "android" | "other" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".exe") || lower.endsWith(".msi") || lower.endsWith(".appx") || lower.endsWith(".msix") || lower.includes("windows")) {
    return "windows";
  }
  if (lower.endsWith(".apk") || lower.endsWith(".aab") || lower.includes("android") || lower.includes("client-")) {
    return "android";
  }
  return "other";
}

function isDownloadableReleaseFilename(filename: string): boolean {
  if (!isSafeFilename(filename)) {
    return false;
  }
  const lower = filename.toLowerCase();
  return (
    lower.endsWith(".exe") ||
    lower.endsWith(".zip") ||
    lower.endsWith(".appx") ||
    lower.endsWith(".msix") ||
    lower.endsWith(".msi") ||
    lower.endsWith(".apk") ||
    lower.endsWith(".aab")
  );
}

function inferVersion(filename: string): string {
  const match = filename.match(/(\d+\.\d+\.\d+(?:\.\d+)?)/);
  return match?.[1] ?? "0.2.5";
}

function describeAsset(filename: string, platform: "windows" | "android" | "other"): { readonly name: string; readonly notes: string; readonly rank: number } {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".exe")) {
    return {
      name: "Zoomouse para Windows (.exe directo) — 100 % Gratis",
      notes: "Ejecutable directo autocontenido para Windows 10/11 con configurador integrado de permisos de Windows Firewall (1 clic).",
      rank: 1,
    };
  }
  if (lower.endsWith(".appx") || lower.endsWith(".msix")) {
    return {
      name: `Zoomouse para Windows (${lower.endsWith(".appx") ? ".appx" : ".msix"}) — Microsoft Store`,
      notes: "Paquete oficial para instalación moderna y publicación en Microsoft Store (Windows 10/11 x64).",
      rank: 2,
    };
  }
  if (lower.endsWith(".zip") && platform === "windows") {
    return {
      name: "Zoomouse para Windows (ZIP portable) — 100 % Gratis",
      notes: "Paquete portable con zoomouse-desktop.exe, Habilitar-LAN.cmd y script de permisos locales.",
      rank: 3,
    };
  }
  if (lower.endsWith(".apk")) {
    return {
      name: "Zoomouse para Android (APK)",
      notes: "Touchpad de precisión, teclado y vista en vivo. LAN gratis para siempre; Zoomouse Pro (Internet) vía Google Play Billing.",
      rank: 4,
    };
  }
  return {
    name: filename,
    notes: "Artefacto oficial de Zoomouse.",
    rank: 9,
  };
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
      key: "releases/Zoomouse-Windows-0.2.5-x64.exe",
      filename: "Zoomouse-Windows-0.2.5-x64.exe",
      name: "Zoomouse para Windows (.exe directo) — 100 % Gratis",
      version: "0.2.5",
      notes: "Ejecutable directo autocontenido para Windows 10/11 con configurador integrado de permisos de Windows Firewall (1 clic).",
      platform: "windows",
      sizeBytes: 0,
      uploadedAt: nowIso,
      downloadUrl: `${base}/api/assets/releases/Zoomouse-Windows-0.2.5-x64.exe`
    },
    {
      key: "releases/Zoomouse-client-0.2.5-alpha.apk",
      filename: "Zoomouse-client-0.2.5-alpha.apk",
      name: "Zoomouse para Android (APK)",
      version: "0.2.5",
      notes: "Touchpad de precisión, teclado y vista en vivo. LAN gratis para siempre; Zoomouse Pro (Internet) vía Google Play Billing.",
      platform: "android",
      sizeBytes: 0,
      uploadedAt: nowIso,
      downloadUrl: `${base}/api/assets/releases/Zoomouse-client-0.2.5-alpha.apk`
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
        .map(obj => ({
          obj,
          filename: obj.key.startsWith("releases/") ? obj.key.slice("releases/".length) : obj.key,
        }))
        .filter(({ filename }) => isDownloadableReleaseFilename(filename))
        .map(({ obj, filename }) => {
          const platform = inferPlatform(filename);
          const meta = describeAsset(filename, platform);
          return {
            rank: meta.rank,
            item: {
              key: obj.key,
              filename,
              name: meta.name,
              version: inferVersion(filename),
              notes: meta.notes,
              platform,
              sizeBytes: obj.size,
              uploadedAt: obj.uploaded.toISOString(),
              downloadUrl: `${publicOrigin}/api/assets/releases/${encodeURIComponent(filename)}`
            } satisfies ReleaseAssetItem,
          };
        })
        .sort((a, b) => a.rank - b.rank || b.item.uploadedAt.localeCompare(a.item.uploadedAt))
        .map(entry => entry.item);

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
