import { useCallback, useEffect, useState } from "react";
import { NativeModules } from "react-native";
import { connectionEndpoint, parseLiveSnapshot, type LiveSnapshot, type MouseCommand, type ViewportRequest } from "../domain/live-lan";

interface LivePort {
  startDiscovery(): Promise<unknown>;
  liveStatus(): Promise<unknown>;
  connectLive(ip: string, port: number): Promise<unknown>;
  setLiveViewport(width: number, height: number, zoom: number, enabled: boolean): Promise<unknown>;
  disconnectLive(): Promise<unknown>;
  sendLiveInput(kind: string, dx: number, dy: number, button: string): Promise<unknown>;
}
function nativePort(): LivePort {
  const candidate: unknown = NativeModules.ZoomouseSecureLan;
  if (typeof candidate !== "object" || candidate === null) throw new Error("Instala el APK con transporte LAN nativo.");
  const fields = candidate as Record<string, unknown>;
  if (!["startDiscovery", "liveStatus", "connectLive", "disconnectLive", "sendLiveInput", "setLiveViewport"].every(key => typeof fields[key] === "function")) throw new Error("Actualiza el APK de Zoomouse.");
  return fields as unknown as LivePort;
}
const initial: LiveSnapshot = { phase: "idle", code: "", error: null, hosts: [], discoveryPhase: "idle", discoveryError: null, streamFrames: 0 };
function message(cause: unknown): string { return cause instanceof Error ? cause.message : "No se pudo completar la operación LAN."; }

export function useLiveLan() {
  const [snapshot, setSnapshot] = useState<LiveSnapshot>(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    let busy = false;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try { const next = parseLiveSnapshot(await nativePort().liveStatus()); if (mounted) setSnapshot(next); }
      catch (cause: unknown) { if (mounted) { setSnapshot(initial); setError(message(cause)); } }
      finally { busy = false; }
    };
    try { void nativePort().startDiscovery().catch(cause => { if (mounted) setError(message(cause)); }); }
    catch (cause: unknown) { setError(message(cause)); }
    void poll();
    const timer = setInterval(() => { void poll(); }, 500);
    return () => {
      mounted = false; clearInterval(timer);
      try { void nativePort().disconnectLive().catch(() => {}); } catch { /* already absent */ }
    };
  }, []);
  const scan = useCallback(() => {
    setError(null);
    try { void nativePort().startDiscovery().catch(cause => setError(message(cause))); }
    catch (cause: unknown) { setError(message(cause)); }
  }, []);
  const connect = useCallback((ip: string, port: string) => {
    setError(null);
    try { const endpoint = connectionEndpoint(ip, port); void nativePort().connectLive(endpoint.ip, endpoint.port).catch(cause => setError(message(cause))); }
    catch (cause: unknown) { setError(message(cause)); }
  }, []);
  const disconnect = useCallback(() => {
    try { void nativePort().disconnectLive().catch(cause => setError(message(cause))); }
    catch (cause: unknown) { setError(message(cause)); }
  }, []);
  const send = useCallback((command: MouseCommand) => {
    try {
      void nativePort().sendLiveInput(command.kind, command.kind === "move" ? command.dx : 0,
        command.kind === "click" ? 0 : command.dy, command.kind === "click" ? command.button : "")
        .catch(cause => setError(message(cause)));
    } catch (cause: unknown) { setError(message(cause)); }
  }, []);
  const viewport = useCallback((request: ViewportRequest) => {
    try { void nativePort().setLiveViewport(request.width, request.height, request.zoom, request.enabled).catch(cause => setError(message(cause))); }
    catch (cause: unknown) { setError(message(cause)); }
  }, []);
  return { snapshot, error, scan, connect, disconnect, send, viewport };
}
