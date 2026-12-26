import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Monitor,
  Package,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { apiClient, DEFAULT_API_BASE_URL } from "../services/api-client.ts";
import type { ReleaseAsset } from "../types/api.ts";

const FALLBACK_RELEASES: readonly ReleaseAsset[] = [
  {
    platform: "windows",
    name: "Zoomouse-Windows-0.2.5-x64.exe",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-Windows-0.2.5-x64.exe`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes: "Ejecutable autónomo Windows x64 con UI embebida y permisos automáticos de Firewall.",
  },
  {
    platform: "windows",
    name: "Zoomouse-Windows-0.2.5-x64-portable.zip",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-Windows-0.2.5-x64-portable.zip`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes: "Paquete ZIP portable sin instalación para Windows 10/11 x64.",
  },
  {
    platform: "windows",
    name: "Zoomouse-Windows-0.2.5.0-x64.appx",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-Windows-0.2.5.0-x64.appx`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes: "Paquete moderno APPX / MSIX firmado para instalación nativa en Windows.",
  },
  {
    platform: "android",
    name: "Zoomouse-client-0.2.5-alpha.apk",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-client-0.2.5-alpha.apk`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes: "Cliente Android nativo con trackpad multi-touch, teclado y streaming de pantalla.",
  },
];

function formatBytes(sizeBytes: number | null): string {
  if (sizeBytes === null || sizeBytes <= 0) {
    return "Binario verificado";
  }
  const mb = sizeBytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function getBadgeForAsset(asset: ReleaseAsset): { readonly label: string; readonly highlight: boolean } {
  const lower = asset.name.toLowerCase();
  if (lower.endsWith(".exe")) {
    return { label: "RECOMENDADO · EXE", highlight: true };
  }
  if (lower.endsWith(".apk")) {
    return { label: "ANDROID · APK", highlight: true };
  }
  if (lower.endsWith(".appx") || lower.endsWith(".msix")) {
    return { label: "STORE · APPX", highlight: false };
  }
  if (lower.endsWith(".zip")) {
    return { label: "PORTABLE · ZIP", highlight: false };
  }
  return { label: asset.platform.toUpperCase(), highlight: false };
}

export function DownloadsIsland() {
  const [releases, setReleases] = useState<readonly ReleaseAsset[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [usingFallback, setUsingFallback] = useState<boolean>(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const loadReleases = async () => {
    setLoading(true);
    try {
      const response = await apiClient.getReleases();
      if (response.releases.length > 0) {
        setReleases(response.releases);
        setUsingFallback(false);
      } else {
        setReleases(FALLBACK_RELEASES);
        setUsingFallback(true);
      }
    } catch {
      setReleases(FALLBACK_RELEASES);
      setUsingFallback(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReleases();
  }, []);

  const handleCopyHash = async (sha256: string) => {
    try {
      await navigator.clipboard.writeText(sha256);
      setCopiedHash(sha256);
      window.setTimeout(() => setCopiedHash(null), 2000);
    } catch {
      setCopiedHash(null);
    }
  };

  return (
    <section id="descargas" className="mx-auto max-w-6xl px-6 py-20">
      <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-zm-lime/30 bg-zm-lime/10 px-3 py-1 font-mono text-xs font-semibold text-zm-lime">
            <ShieldCheck className="h-3.5 w-3.5" />
            DISTRIBUCIÓN DIRECTA CLOUDFLARE R2
          </span>
          <h2 className="mt-3 text-3xl font-bold text-zm-text sm:text-4xl">
            Descarga Zoomouse 0.2.5
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-zm-muted sm:text-base">
            Instala el host nativo en tu PC Windows y conéctate al instante desde tu teléfono Android.
            Red local (LAN) 100% gratis para siempre, sin cuenta obligatoria.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadReleases();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-zm-border bg-zm-surface px-4 py-2 text-xs font-semibold text-zm-muted transition-colors hover:border-zm-lime/40 hover:text-zm-text sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Actualizar binarios</span>
        </button>
      </div>

      {usingFallback ? (
        <div className="mb-6 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
          Mostrando enlaces directos de respaldo mientras se sincroniza el catálogo de Cloudflare R2.
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-48 animate-pulse rounded-2xl border border-zm-border bg-zm-surface/70"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {releases.map((asset) => {
            const badge = getBadgeForAsset(asset);
            const isAndroid = asset.platform === "android";
            const isZipOrAppx =
              asset.name.toLowerCase().endsWith(".zip") ||
              asset.name.toLowerCase().endsWith(".appx") ||
              asset.name.toLowerCase().endsWith(".msix");

            return (
              <article
                key={`${asset.platform}-${asset.name}`}
                className={`group flex flex-col justify-between rounded-2xl border p-6 transition-all duration-200 ${
                  badge.highlight
                    ? "border-zm-lime/35 bg-gradient-to-b from-zm-surface-elevated/90 to-zm-surface hover:border-zm-lime/70"
                    : "border-zm-border bg-zm-surface/80 hover:border-zm-border/90 hover:bg-zm-surface"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-xl border ${
                          badge.highlight
                            ? "border-zm-lime/40 bg-zm-lime/15 text-zm-lime"
                            : "border-zm-border bg-zm-bg text-zm-cyan"
                        }`}
                      >
                        {isAndroid ? (
                          <Smartphone className="h-5 w-5" />
                        ) : isZipOrAppx ? (
                          <Package className="h-5 w-5" />
                        ) : (
                          <Monitor className="h-5 w-5" />
                        )}
                      </div>
                      <div>
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                            badge.highlight
                              ? "bg-zm-lime/15 text-zm-lime"
                              : "bg-zm-bg text-zm-muted"
                          }`}
                        >
                          {badge.label}
                        </span>
                        <h3 className="mt-1 break-all text-base font-semibold text-zm-text">
                          {asset.name}
                        </h3>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-zm-muted">
                      v{asset.version}
                    </span>
                  </div>

                  {asset.notes ? (
                    <p className="mt-3 text-sm leading-relaxed text-zm-muted">
                      {asset.notes}
                    </p>
                  ) : null}

                  {asset.sha256 ? (
                    <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-zm-border/70 bg-zm-bg/80 px-3 py-2">
                      <code className="truncate font-mono text-[11px] text-zm-muted">
                        SHA-256: {asset.sha256}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyHash(asset.sha256 ?? "");
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zm-lime hover:bg-zm-lime/10"
                      >
                        {copiedHash === asset.sha256 ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-zm-border/60 pt-4">
                  <span className="font-mono text-xs text-zm-muted">
                    {formatBytes(asset.sizeBytes)}
                  </span>
                  <a
                    href={asset.downloadUrl}
                    download={asset.name}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                      badge.highlight
                        ? "bg-zm-lime text-zm-bg hover:bg-zm-lime-hover"
                        : "border border-zm-border bg-zm-bg text-zm-text hover:border-zm-lime/50 hover:text-zm-lime"
                    }`}
                  >
                    <Download className="h-4 w-4" />
                    <span>Descargar</span>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
