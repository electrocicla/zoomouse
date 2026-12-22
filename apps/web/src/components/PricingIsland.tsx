import { useState } from "react";
import { Check, Globe, ShieldCheck, Wifi, Zap } from "lucide-react";
import type { PlanCycle } from "../types/api.ts";

const FREE_FEATURES: readonly string[] = [
  "Control remoto de mouse, teclado y gestos en red local (LAN)",
  "Streaming de pantalla de ultra baja latencia en tu Wi-Fi",
  "Descubrimiento automático mDNS sin abrir puertos ni crear cuenta",
  "Cifrado local de sesión y permisos de Firewall automatizados",
];

const PRO_FEATURES: readonly string[] = [
  "Todo lo incluido en el plan LAN Gratis para siempre",
  "Acceso remoto desde cualquier lugar por Internet (4G/5G/Wi-Fi externo)",
  "Relay global Cloudflare Edge + cifrado Zero-Trust E2EE (X25519 + AES-GCM)",
  "Vinculación de múltiples PCs Windows con códigos de un solo uso",
  "Panel web para revocar dispositivos y sesiones WAN al instante",
];

export function PricingIsland() {
  const [cycle, setCycle] = useState<PlanCycle>("annual");

  return (
    <section id="precios" className="mx-auto max-w-6xl px-6 py-20">
      <div className="mx-auto max-w-2xl text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-zm-cyan/30 bg-zm-cyan/10 px-3 py-1 font-mono text-xs font-semibold text-zm-cyan">
          <Zap className="h-3.5 w-3.5" />
          PRECIOS TRANSPARENTES
        </span>
        <h2 className="mt-3 text-3xl font-bold text-zm-text sm:text-4xl">
          LAN gratis para siempre. Pro para cruzar Internet.
        </h2>
        <p className="mt-3 text-sm text-zm-muted sm:text-base">
          Usa Zoomouse en tu casa u oficina sin pagar ni registrarte. Activa Zoomouse Pro cuando
          necesites controlar tu PC desde fuera de tu red local.
        </p>

        <div className="mt-7 inline-flex items-center rounded-2xl border border-zm-border bg-zm-surface p-1">
          <button
            type="button"
            onClick={() => setCycle("monthly")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              cycle === "monthly"
                ? "bg-zm-lime text-zm-bg"
                : "text-zm-muted hover:text-zm-text"
            }`}
          >
            Mensual
          </button>
          <button
            type="button"
            onClick={() => setCycle("annual")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              cycle === "annual"
                ? "bg-zm-lime text-zm-bg"
                : "text-zm-muted hover:text-zm-text"
            }`}
          >
            <span>Anual</span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                cycle === "annual"
                  ? "bg-zm-bg/20 text-zm-bg"
                  : "bg-zm-lime/15 text-zm-lime"
              }`}
            >
              -25%
            </span>
          </button>
        </div>
      </div>

      <div className="mt-12 grid gap-6 lg:grid-cols-2">
        <article className="flex flex-col justify-between rounded-3xl border border-zm-border bg-zm-surface/80 p-8">
          <div>
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-zm-cyan">
                <Wifi className="h-5 w-5" />
                <span className="font-mono text-xs font-semibold uppercase tracking-wider">
                  Plan Local
                </span>
              </div>
              <span className="rounded-full border border-zm-border bg-zm-bg px-3 py-1 text-xs font-medium text-zm-muted">
                Sin cuenta
              </span>
            </div>

            <h3 className="mt-4 text-2xl font-bold text-zm-text">Zoomouse LAN</h3>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="font-display text-4xl font-bold text-zm-text">$0</span>
              <span className="text-sm text-zm-muted">/ para siempre</span>
            </div>

            <ul className="mt-6 space-y-3 text-sm text-zm-muted">
              {FREE_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-zm-cyan" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          <a
            href="#descargas"
            className="mt-8 inline-flex w-full items-center justify-center rounded-xl border border-zm-border bg-zm-bg px-5 py-3 text-sm font-semibold text-zm-text transition-colors hover:border-zm-lime/50 hover:text-zm-lime"
          >
            Descargar gratis ahora
          </a>
        </article>

        <article className="relative flex flex-col justify-between rounded-3xl border border-zm-lime/50 bg-gradient-to-b from-zm-surface-elevated to-zm-surface p-8 shadow-[0_0_50px_-15px_rgba(197,250,113,0.2)]">
          <div>
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-zm-lime">
                <Globe className="h-5 w-5" />
                <span className="font-mono text-xs font-semibold uppercase tracking-wider">
                  Acceso WAN Global
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-zm-lime px-3 py-1 text-xs font-bold text-zm-bg">
                <ShieldCheck className="h-3.5 w-3.5" />
                Zero-Trust E2EE
              </span>
            </div>

            <h3 className="mt-4 text-2xl font-bold text-zm-text">Zoomouse Pro</h3>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="font-display text-4xl font-bold text-zm-text">
                {cycle === "annual" ? "$2.99" : "$3.99"}
              </span>
              <span className="text-sm text-zm-muted">
                USD / mes {cycle === "annual" ? "(facturado $35.88/año)" : "(cancela cuando quieras)"}
              </span>
            </div>

            <ul className="mt-6 space-y-3 text-sm text-zm-text/90">
              {PRO_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-zm-lime" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          <a
            href="/register"
            className="mt-8 inline-flex w-full items-center justify-center rounded-xl bg-zm-lime px-5 py-3 text-sm font-bold text-zm-bg transition-colors hover:bg-zm-lime-hover"
          >
            Crear cuenta y activar Pro
          </a>
        </article>
      </div>
    </section>
  );
}
