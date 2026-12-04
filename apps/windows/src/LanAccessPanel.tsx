import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { parseLanAccess, type LanAccessStatus } from "./lan-access";

/** Readiness is checked against the running EXE, independently of the LAN listener. */
export function LanAccessPanel() {
  const [status, setStatus] = useState<LanAccessStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef({ mounted: false, busy: false });
  const run = useCallback(async (repair: boolean) => {
    const state = current.current;
    if (!state.mounted || state.busy) return;
    state.busy = true;
    setBusy(true);
    try {
      if (!isTauri())
        throw new Error("Abre el EXE de Zoomouse para comprobar el firewall.");
      const next = parseLanAccess(
        await invoke<unknown>(
          repair ? "repair_lan_access" : "check_lan_access",
        ),
      );
      if (state.mounted) {
        setStatus(next);
        setError(null);
      }
    } catch (cause: unknown) {
      if (state.mounted)
        setError(
          typeof cause === "string"
            ? cause
            : cause instanceof Error
              ? cause.message
              : "No se pudo comprobar el acceso LAN.",
        );
    } finally {
      state.busy = false;
      if (state.mounted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const state = current.current;
    state.mounted = true;
    void run(false);
    const timer = window.setInterval(() => {
      void run(false);
    }, 30000);
    return () => {
      state.mounted = false;
      window.clearInterval(timer);
    };
  }, [run]);
  const configured = status?.state === "configured" && !error;
  return (
    <section className="card" aria-label="Acceso desde Android">
      <div className="row">
        <h2>Acceso desde Android</h2>
        <span className="badge">
          {configured
            ? "Permisos LAN configurados"
            : busy
              ? "Comprobando Windows…"
              : "Acceso LAN sin confirmar"}
        </span>
      </div>
      <p
        className={configured ? "muted" : "error"}
        role={configured ? undefined : "status"}
      >
        {error ??
          status?.message ??
          "Comprobando los permisos del EXE que está ejecutándose…"}
      </p>
      {!!status?.missing.length && (
        <p>Faltan permisos: {status.missing.join(" · ")}</p>
      )}
      {!configured && (
        <>
          <p>
            Si no aparece el PC y tampoco conecta por IP, repara el acceso LAN.
            Windows solicitará permiso de administrador solo para configurar
            este EXE y la subred local.
          </p>
          <button
            disabled={busy}
            onClick={() => {
              void run(true);
            }}
          >
            Reparar acceso LAN
          </button>
        </>
      )}
      <button
        className="secondary"
        disabled={busy}
        onClick={() => {
          void run(false);
        }}
      >
        Comprobar permisos
      </button>
      {status?.program && (
        <p className="muted" style={{ overflowWrap: "anywhere" }}>
          EXE comprobado: {status.program}
        </p>
      )}
    </section>
  );
}
