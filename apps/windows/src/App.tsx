import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseLanStatus, type LanStatus } from "./lan-status";
import { version } from "../package.json";

const labels: Readonly<Record<LanStatus["phase"], string>> = {
  offline: "Sin red", idle: "Esperando teléfono", pending: "Pendiente de aprobación",
  approved: "Conectado", revoked: "Desconectado",
};
export function App() {
  const [status, setStatus] = useState<LanStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef({ value: 0 });
  const refresh = useCallback(async () => {
    const request = ++latestRequest.current.value;
    try {
      if (!isTauri()) throw new Error("Abre el ejecutable de Zoomouse para iniciar el servidor.");
      const next = parseLanStatus(await invoke<unknown>("lan_status"));
      if (request !== latestRequest.current.value) return;
      setStatus(next); setError(null);
    } catch (cause: unknown) {
      if (request !== latestRequest.current.value) return;
      setStatus(null); setError(cause instanceof Error ? cause.message : "No se pudo consultar el servidor.");
    }
  }, []);
  useEffect(() => {
    const epoch = latestRequest.current;
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 1000);
    return () => { window.clearInterval(timer); ++epoch.value; };
  }, [refresh]);
  const disconnect = async () => {
    try { await invoke("emergency_stop"); await refresh(); }
    catch { setError("No se pudo confirmar la liberación de entradas. Comprueba Windows antes de reconectar."); }
  };
  return <main className="shell">
    <header><span className="eyebrow">ZOOMOUSE / WINDOWS · {version}</span><h1>Tu PC, desde el teléfono.</h1>
      <p>Conecta ambos dispositivos a la misma red Wi-Fi o Ethernet.</p></header>
    <section className="card">
      <div className="row"><h2>Servidor LAN</h2><span className="badge">{status ? labels[status.phase] : "Sin verificar"}</span></div>
      {status?.available && <div className="endpoint-grid">
        <label>IP de Windows<input aria-label="IP de Windows" readOnly value={status.ip} onFocus={event => event.currentTarget.select()} /></label>
        <label>Puerto TCP<input aria-label="Puerto de Windows" readOnly value={status.port} onFocus={event => event.currentTarget.select()} /></label>
      </div>}
      <dl>
        <div><dt>Búsqueda automática</dt><dd>{status?.discovery ? "mDNS + UDP en la red local" : "Usa la IP manual"}</dd></div>
        <div><dt>Teléfono</dt><dd>{status?.phone || "Ninguno"}</dd></div></dl>
      {(error || status?.error) && <p className="error" role="alert">{error || status?.error}</p>}
      {status?.discoveryError && <p className="muted">{status.discoveryError}. La conexión por IP sigue disponible.</p>}
    </section>
    {status?.available && <section className="card"><h2>Conectar Android</h2>
      <p>En Android, pulsa <strong>Buscar equipos</strong> y toca este PC. También puedes introducir la IP y el puerto que aparecen arriba.</p>
      <p>Después compara el código en ambos dispositivos y aprueba desde el icono de Zoomouse junto al reloj.</p>
      <p className="muted">Si Windows solicita acceso a la red, permite tu red privada. El router debe permitir la comunicación entre dispositivos; una red de invitados puede bloquearla.</p>
      <p className="muted">Si no detecta el PC: en Configuración de Windows → Red e Internet → Ethernet o Wi-Fi, comprueba que tu red doméstica use el perfil Privado. El perfil Público puede bloquear búsqueda y conexión por IP.</p>
    </section>}
    {status?.phase === "pending" && <section className="card"><h2>Verifica el teléfono</h2>
      <p>Comprueba que Android muestre el mismo código:</p><p style={{ fontSize: 30, letterSpacing: 3, fontWeight: 700, userSelect: "text" }}>{status.code}</p>
      <p>Después abre el icono de Zoomouse junto al reloj de Windows y elige <strong>Aprobar mouse y vista · {status.code}</strong>.</p>
      <p>Esta aprobación comparte el control del mouse y el recorte del monitor principal que sigue al cursor.</p>
      <p className="muted">No apruebes una solicitud cuyo código no veas en tu teléfono.</p></section>}
    <section className="card"><h2>Control local</h2>
      <p>{status?.phase === "approved" ? "El teléfono puede mover el cursor, hacer clic, desplazar y ver el recorte del monitor principal. La sesión dura hasta 10 minutos." : "El control y la captura solo se habilitan tras tu aprobación en Windows."}</p>
      <button onClick={() => { void disconnect(); }} disabled={!status}>Desconectar / detener entradas</button>
      <button className="secondary" onClick={() => { void refresh(); }}>Actualizar estado</button>
      <p className="muted">Android tiene una pestaña Control y pantalla con vista en directo y zoom 1×, 2× y 4×. Bloquear Windows o desconectar el teléfono cancela la sesión y la captura.</p>
    </section>
  </main>;
}
