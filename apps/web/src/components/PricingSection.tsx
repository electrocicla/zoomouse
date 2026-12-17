import { useState } from "react";
import { useAuth } from "../context/AuthContext.tsx";
import { useRouter } from "../context/RouterContext.tsx";
import type { PlanCycle } from "../types/api.ts";
import { CheckIcon, GlobeIcon, WifiIcon } from "./Icons.tsx";

const FREE_FEATURES: readonly string[] = [
  "App host de Windows 100 % gratis (descarga directa ZIP/instalador y paquete Microsoft Store)",
  "Control táctil de mouse, teclado y pantalla en red local (Wi-Fi / LAN)",
  "Descubrimiento automático de equipos Windows en tu red",
  "Cero cuentas obligatorias ni telemetría para uso local",
  "Aprobación local en Windows y latencia sub-milisegundo en LAN",
];

const PRO_FEATURES: readonly string[] = [
  "Todo lo incluido en Windows + LAN Gratis para siempre",
  "Acceso remoto desde cualquier lugar del mundo (4G / 5G / Wi-Fi externo)",
  "Señalización y relay Cloudflare Global Edge (Durable Objects + WebRTC/TURN)",
  "Suscripción gestionada en Android vía Google Play Billing (sin cobros web duplicados)",
  "Panel web de sesiones activas y revocación remota en un clic",
];

export function PricingSection() {
  const { navigate } = useRouter();
  const { isAuthenticated } = useAuth();
  const [cycle, setCycle] = useState<PlanCycle>("monthly");

  const priceDisplay = cycle === "monthly" ? "$5" : "$4";
  const billingCaption =
    cycle === "monthly"
      ? "USD / mes · vía Google Play Billing en Android"
      : "USD / mes · $48 anual vía Google Play Billing (-20%)";

  const handleProCta = () => {
    navigate(isAuthenticated ? "/dashboard" : "/register");
  };

  return (
    <section id="precios" className="zm-section">
      <div className="zm-container">
        <div className="zm-section-header">
          <span className="zm-overline">PLANES TRANSPARENTES</span>
          <h2 className="zm-h2">Windows 100 % gratis. Pro gestionado en Google Play.</h2>
          <p className="zm-subtitle">
            El servidor host de Windows es 100 % gratis (descarga directa o Microsoft Store)
            y el control en red local no tiene costo. Activa Zoomouse Pro en Android vía
            Google Play Billing solo cuando necesites acceso por Internet.
          </p>

          <div
            className="zm-cycle-toggle"
            role="group"
            aria-label="Ciclo de facturación de Zoomouse Pro"
          >
            <button
              type="button"
              className={
                cycle === "monthly"
                  ? "zm-cycle-btn zm-cycle-btn-active"
                  : "zm-cycle-btn"
              }
              onClick={() => setCycle("monthly")}
              aria-pressed={cycle === "monthly"}
            >
              Mensual · $5/mes
            </button>
            <button
              type="button"
              className={
                cycle === "annual"
                  ? "zm-cycle-btn zm-cycle-btn-active"
                  : "zm-cycle-btn"
              }
              onClick={() => setCycle("annual")}
              aria-pressed={cycle === "annual"}
            >
              Anual · $48/año
              <span className="zm-save-pill">-20%</span>
            </button>
          </div>
        </div>

        <div className="zm-pricing-grid">
          <article className="zm-card zm-pricing-card">
            <div className="zm-pricing-head">
              <div className="zm-plan-badge">
                <WifiIcon width={16} height={16} />
                <span>SOLO RED LOCAL</span>
              </div>
              <h3 className="zm-card-title-lg">LAN Gratis</h3>
              <div className="zm-price-row">
                <span className="zm-price-value">$0</span>
                <span className="zm-price-unit">para siempre</span>
              </div>
              <p className="zm-muted zm-text-sm">
                App de Windows 100 % gratis (descarga directa o paquete Microsoft Store)
                para controlar tu PC en el mismo Wi-Fi.
              </p>
            </div>

            <ul className="zm-feature-list">
              {FREE_FEATURES.map((item) => (
                <li key={item}>
                  <CheckIcon className="zm-check-muted" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              className="zm-btn zm-btn-secondary zm-btn-block"
              onClick={() => navigate("/#descargas")}
            >
              Descargar gratis
            </button>
          </article>

          <article className="zm-card zm-pricing-card zm-pricing-card-pro">
            <div className="zm-pricing-head">
              <div className="zm-plan-badge zm-plan-badge-pro">
                <GlobeIcon width={16} height={16} />
                <span>CLOUDFLARE GLOBAL EDGE</span>
              </div>
              <h3 className="zm-card-title-lg">Zoomouse Pro</h3>
              <div className="zm-price-row">
                <span className="zm-price-value zm-text-primary">{priceDisplay}</span>
                <span className="zm-price-unit">{billingCaption}</span>
              </div>
              <p className="zm-muted zm-text-sm">
                Conecta a tu PC Windows desde datos móviles o cualquier red del mundo con
                cifrado extremo a extremo. Suscripción gestionada en Android vía Google Play
                Billing, sin cobros web duplicados.
              </p>
            </div>

            <ul className="zm-feature-list">
              {PRO_FEATURES.map((item) => (
                <li key={item}>
                  <CheckIcon className="zm-check-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              className="zm-btn zm-btn-primary zm-btn-block"
              onClick={handleProCta}
            >
              {isAuthenticated ? "Administrar en mi panel" : "Activar Zoomouse Pro"}
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}
