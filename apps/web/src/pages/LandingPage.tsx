import { useEffect, useState } from "react";
import {
  DownloadIcon,
  GlobeIcon,
  KeyIcon,
  MonitorIcon,
  ShieldIcon,
  SmartphoneIcon,
  WifiIcon,
  ZapIcon,
} from "../components/Icons.tsx";
import { PricingSection } from "../components/PricingSection.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { useRouter } from "../context/RouterContext.tsx";
import { apiClient, DEFAULT_API_BASE_URL } from "../services/api-client.ts";
import type { ReleaseAsset } from "../types/api.ts";

const FALLBACK_RELEASES: readonly ReleaseAsset[] = [
  {
    platform: "windows",
    name: "Zoomouse para Windows (.exe directo) — 100 % Gratis",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-Windows-0.2.5-x64.exe`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes:
      "Ejecutable directo autocontenido para Windows 10 y 11 con configurador integrado de permisos de Windows Firewall (1 clic). También disponible como ZIP portable y paquete .appx.",
  },
  {
    platform: "android",
    name: "Zoomouse para Android (Google Play / APK)",
    version: "0.2.5",
    downloadUrl: `${DEFAULT_API_BASE_URL}/api/assets/releases/Zoomouse-client-0.2.5-alpha.apk`,
    sha256: null,
    sizeBytes: null,
    publishedAt: null,
    notes:
      "Touchpad de precisión, teclado completo y streaming H.264. LAN gratis para siempre y suscripción opcional Zoomouse Pro gestionada vía Google Play Billing.",
  },
];

function formatFileSize(bytes: number | null): string | null {
  if (bytes === null || bytes <= 0) {
    return null;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function LandingPage() {
  const { navigate } = useRouter();
  const { isAuthenticated } = useAuth();
  const [releases, setReleases] = useState<readonly ReleaseAsset[]>(FALLBACK_RELEASES);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;

    void apiClient
      .getHealth()
      .then((res) => {
        if (active) {
          setApiHealthy(res.ok);
        }
      })
      .catch(() => {
        if (active) {
          setApiHealthy(false);
        }
      });

    void apiClient
      .getReleases()
      .then((res) => {
        if (active && res.releases.length > 0) {
          setReleases(res.releases);
        }
      })
      .catch(() => {
        // Keep graceful fallback releases when offline or API not yet populated.
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="zm-page">
      <section className="zm-hero">
        <div className="zm-container zm-hero-grid">
          <div className="zm-hero-copy">
            <div className="zm-status-pill">
              <span
                className={
                  apiHealthy === false
                    ? "zm-dot zm-dot-warning"
                    : "zm-dot zm-dot-primary"
                }
                aria-hidden="true"
              />
              <span>
                {apiHealthy === false
                  ? "MODO LAN SIEMPRE DISPONIBLE"
                  : "CLOUDFLARE GLOBAL EDGE · ACTIVO"}
              </span>
            </div>

            <h1 className="zm-h1">
              Tu PC, desde cualquier lugar del mundo.
            </h1>

            <p className="zm-hero-subtitle">
              Convierte tu Android en el touchpad, teclado y pantalla remota de tu
              PC Windows. <strong>Windows es 100 % gratis</strong> (descarga directa y
              paquete Microsoft Store) para usar en LAN sin costo, o activa{" "}
              <strong>Zoomouse Pro ($5/mes)</strong> en Android vía{" "}
              <strong>Google Play Billing</strong> sobre Cloudflare Global Edge.
            </p>

            <div className="zm-hero-actions">
              <button
                type="button"
                className="zm-btn zm-btn-primary zm-btn-lg"
                onClick={() => navigate(isAuthenticated ? "/dashboard" : "/register")}
              >
                {isAuthenticated ? "Ir a mi Panel Pro" : "Comenzar con Zoomouse Pro"}
              </button>
              <button
                type="button"
                className="zm-btn zm-btn-secondary zm-btn-lg"
                onClick={() => navigate("/#descargas")}
              >
                <DownloadIcon />
                <span>Descargar LAN Gratis</span>
              </button>
            </div>

            <div className="zm-hero-metrics" aria-label="Resumen de arquitectura">
              <div>
                <span className="zm-metric-value">$0</span>
                <span className="zm-metric-label">Windows + LAN gratis</span>
              </div>
              <div>
                <span className="zm-metric-value">$5/mes</span>
                <span className="zm-metric-label">Pro vía Google Play Billing</span>
              </div>
              <div>
                <span className="zm-metric-value">E2E</span>
                <span className="zm-metric-label">DTLS / TLS Zero-Trust</span>
              </div>
            </div>
          </div>

          <div className="zm-hero-preview" aria-label="Vista previa de conexión Zoomouse">
            <div className="zm-card zm-device-mockup">
              <div className="zm-mockup-top">
                <span className="zm-overline-inline">ESTADO DE RED</span>
                <span className="zm-badge-primary">PRO · INTERNET ACTIVO</span>
              </div>

              <div className="zm-mockup-host">
                <div className="zm-icon-box zm-icon-box-primary">
                  <MonitorIcon />
                </div>
                <div className="zm-mockup-host-meta">
                  <strong>STUDIO-WINDOWS-PC</strong>
                  <span className="zm-muted zm-text-sm">
                    Cloudflare Edge · WebRTC DTLS · 18 ms
                  </span>
                </div>
                <span className="zm-pill-online">En línea</span>
              </div>

              <div className="zm-mockup-host">
                <div className="zm-icon-box">
                  <WifiIcon />
                </div>
                <div className="zm-mockup-host-meta">
                  <strong>Modo Red Local (LAN)</strong>
                  <span className="zm-muted zm-text-sm">
                    192.168.1.22 : 53337 · Directo sin nube
                  </span>
                </div>
                <span className="zm-pill-muted">Gratis</span>
              </div>

              <div className="zm-mockup-footer">
                <ShieldIcon width={16} height={16} />
                <span>
                  Aprobación obligatoria en tu Windows antes de ceder control.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <PricingSection />

      <section id="seguridad" className="zm-section zm-section-alt">
        <div className="zm-container">
          <div className="zm-section-header">
            <span className="zm-overline">ARQUITECTURA Y SEGURIDAD</span>
            <h2 className="zm-h2">Diseñado para control remoto sin compromisos.</h2>
            <p className="zm-subtitle">
              Cada capa separa explícitamente tu uso local sin nube de tus sesiones
              remotas cifradas por Internet.
            </p>
          </div>

          <div className="zm-security-grid">
            <article className="zm-card zm-feature-card">
              <div className="zm-icon-box zm-icon-box-primary">
                <KeyIcon />
              </div>
              <h3 className="zm-card-title">Vinculación Zero-Trust</h3>
              <p className="zm-muted zm-text-sm">
                Cada PC Windows y teléfono Android se enrola con códigos de un solo uso
                y revocación inmediata desde tu panel web.
              </p>
            </article>

            <article className="zm-card zm-feature-card">
              <div className="zm-icon-box zm-icon-box-primary">
                <ShieldIcon />
              </div>
              <h3 className="zm-card-title">Cifrado E2E DTLS / TLS</h3>
              <p className="zm-muted zm-text-sm">
                El video de pantalla y los eventos de entrada viajan cifrados de extremo
                a extremo; el plano de control nunca ve tu teclado ni tu pantalla.
              </p>
            </article>

            <article className="zm-card zm-feature-card">
              <div className="zm-icon-box zm-icon-box-primary">
                <MonitorIcon />
              </div>
              <h3 className="zm-card-title">Autoridad local en Windows</h3>
              <p className="zm-muted zm-text-sm">
                Tu PC Windows mantiene siempre la última palabra: puedes aprobar,
                pausar o revocar cualquier sesión local o remota al instante.
              </p>
            </article>

            <article className="zm-card zm-feature-card">
              <div className="zm-icon-box zm-icon-box-primary">
                <ZapIcon />
              </div>
              <h3 className="zm-card-title">Cloudflare Global Edge</h3>
              <p className="zm-muted zm-text-sm">
                Señalización en Durable Objects, persistencia en D1 y relays WebRTC/TURN
                cercanos a tu ubicación para atravesar NAT sin abrir puertos.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section id="descargas" className="zm-section">
        <div className="zm-container">
          <div className="zm-section-header">
            <span className="zm-overline">DESCARGAS OFICIALES</span>
            <h2 className="zm-h2">Instala Zoomouse en Windows y Android.</h2>
            <p className="zm-subtitle">
              El servidor host de Windows es 100 % gratis en descarga directa (ZIP portable /
              instalador NSIS) y paquete Microsoft Store (.msix / .appx). Zoomouse Pro se
              gestiona en Android vía Google Play Billing, sin cobros web duplicados.
            </p>
          </div>

          <div className="zm-downloads-grid">
            {releases.map((asset) => {
              const formattedSize = formatFileSize(asset.sizeBytes);
              const isWindows = asset.platform === "windows";
              const lowerUrl = asset.downloadUrl.toLowerCase();
              const downloadLabel = lowerUrl.endsWith(".exe")
                ? "Descargar .exe para Windows"
                : lowerUrl.endsWith(".appx")
                  ? "Descargar paquete .appx"
                  : lowerUrl.endsWith(".msix")
                    ? "Descargar paquete .msix"
                    : lowerUrl.endsWith(".zip")
                      ? "Descargar ZIP portable"
                      : isWindows
                        ? "Descargar para Windows"
                        : "Descargar APK para Android";
              return (
                <article
                  key={asset.downloadUrl}
                  className="zm-card zm-download-card"
                >
                  <div className="zm-download-top">
                    <div className="zm-icon-box zm-icon-box-primary">
                      {isWindows ? <MonitorIcon /> : <SmartphoneIcon />}
                    </div>
                    <div>
                      <h3 className="zm-card-title">{asset.name}</h3>
                      <div className="zm-download-meta">
                        <span className="zm-badge-muted">v{asset.version}</span>
                        {formattedSize ? (
                          <span className="zm-muted zm-text-xs">{formattedSize}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {asset.notes ? (
                    <p className="zm-muted zm-text-sm">{asset.notes}</p>
                  ) : null}

                  {asset.sha256 ? (
                    <p className="zm-sha-text" title={asset.sha256}>
                      SHA-256: {asset.sha256.slice(0, 16)}…
                    </p>
                  ) : null}

                  <a
                    href={asset.downloadUrl}
                    className="zm-btn zm-btn-secondary zm-btn-block"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <DownloadIcon />
                    <span>{downloadLabel}</span>
                  </a>
                </article>
              );
            })}
          </div>

          <div className="zm-cta-banner zm-card">
            <div className="zm-cta-banner-copy">
              <div className="zm-inline-label">
                <GlobeIcon width={16} height={16} />
                <span>¿LISTO PARA CONTROLAR TU PC FUERA DE CASA?</span>
              </div>
              <h3 className="zm-card-title-lg">
                Crea tu cuenta y vincula tu PC Windows en menos de 2 minutos.
              </h3>
            </div>
            <button
              type="button"
              className="zm-btn zm-btn-primary"
              onClick={() => navigate(isAuthenticated ? "/dashboard" : "/register")}
            >
              {isAuthenticated ? "Abrir mi panel" : "Crear cuenta ahora"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
