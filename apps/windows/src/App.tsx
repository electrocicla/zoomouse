import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseLanStatus, type LanStatus } from "./lan-status";
import { version } from "../package.json";
import { PendingApproval } from "./PendingApproval";
import { LanAccessPanel } from "./LanAccessPanel";
import { WanPanel } from "./WanPanel";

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
  const review = async () => {
    try { await invoke("request_review"); }
    catch (cause: unknown) { setError(typeof cause === "string" ? cause : "No se pudo abrir la revisión. Vuelve a conectar desde Android."); }
  };
  const forget = async()=>{
    try {await invoke("forget_devices");await refresh();}
    catch(cause:unknown){setError(typeof cause==="string"?cause:"No se pudieron olvidar los teléfonos.");}
  };
  return <main className="shell">
    <header><div className="brand-lockup"><img src="/zoomouse-icon.png" alt="" width={40} height={40} /><span className="eyebrow">ZOOMOUSE / WINDOWS · {version}</span></div><h1>Tu PC, desde el teléfono.</h1>
      <p>Conecta ambos dispositivos a la misma red Wi-Fi o Ethernet.</p></header>
    {status?.phase === "pending" && <PendingApproval phone={status.phone} code={status.code}
      onReview={() => { void review(); }} onReject={() => { void disconnect(); }} />}
    <LanAccessPanel />
    <section className="card">
      <div className="row"><h2>Servidor LAN</h2><span className="badge">{status ? labels[status.phase] : "Sin verificar"}</span></div>
      {status?.available && <div className="endpoint-grid">
        <label>IP de Windows<input aria-label="IP de Windows" readOnly value={status.ip} onFocus={event => event.currentTarget.select()} /></label>
        <label>Puerto TCP<input aria-label="Puerto de Windows" readOnly value={status.port} onFocus={event => event.currentTarget.select()} /></label>
      </div>}
      <dl>
        <div><dt>Búsqueda automática</dt><dd>{status?.discovery ? "mDNS + UDP en la red local" : "Usa la IP manual"}</dd></div>
        <div><dt>Teléfono</dt><dd>{status?.phone || "Ninguno"}</dd></div></dl>
      {status?.phase==="approved"&&<p>Código de esta sesión: <strong>{status.code}</strong>. En la primera vinculación, confirma también la coincidencia en Android.</p>}
      {(error || status?.error) && <p className="error" role="alert">{error || status?.error}</p>}
      {status?.discoveryError && <p className="muted">{status.discoveryError}. {status.available ? "Prueba la conexión por IP." : "El servidor no está disponible."}</p>}
      <p className="muted">Cerrar la ventana mantiene el servidor activo en la bandeja. Para reiniciarlo de verdad, pulsa «Salir de Zoomouse» junto al reloj de Windows y vuelve a abrir el EXE.</p>
    </section>
    {status?.available && <section className="card"><h2>Conectar Android</h2>
      <p>En Android, pulsa <strong>Buscar equipos</strong> y toca este PC. También puedes introducir la IP y el puerto que aparecen arriba.</p>
      <p>Después compara el código y aprueba en la ventana que se abre en Windows. También puedes usar Revisar en esta pantalla o el icono de Zoomouse junto al reloj.</p>
      <p className="muted">Si Windows no responde, ejecuta Habilitar-LAN en la carpeta del EXE. El permiso se limita a ese EXE y tu red local: vuelve a ejecutarlo al instalar otra versión o mover la carpeta. Una red de invitados o el aislamiento del router pueden impedir la conexión.</p>
    </section>}
    <section className="card"><h2>Control local</h2>
      <p>{status?.phase === "approved" ? "El teléfono puede controlar mouse y teclado, usar atajos de Windows y ver el recorte de todas las pantallas conectadas. El seguimiento cambia de pantalla con el cursor. La sesión continúa mientras el teléfono mantenga la conexión autenticada y Windows esté desbloqueado." : "La primera conexión requiere aprobación. Un teléfono recordado puede reconectar directamente tras autenticarse."}</p>
      <button onClick={() => { void disconnect(); }} disabled={!status}>Desconectar / detener entradas</button>
      <button className="secondary" onClick={() => { void refresh(); }}>Actualizar estado</button>
      <button className="secondary" onClick={()=>{void forget();}}>Olvidar teléfonos y desconectar</button>
      <p className="muted">Android tiene una pestaña Control y pantalla con vista en directo y zoom 1×, 2× y 4×. Bloquear Windows o desconectar el teléfono cancela la sesión y la captura.</p>
    </section>
    <WanPanel />
    <footer className="muted"><p>Creada por Luis Camilo Salgado Reyes y not-meta QOL tools. Licencia MIT.</p></footer>
  </main>;
}
