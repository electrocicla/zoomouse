import { parsePrivateIpv4 } from "./network";

export interface DiscoveredHost {
  readonly name: string;
  readonly ip: string;
  readonly port: number;
}
export type LivePhase =
  | "idle"
  | "connecting"
  | "pending"
  | "approved"
  | "error";
export interface LiveSnapshot {
  readonly phase: LivePhase;
  readonly code: string;
  readonly error: string | null;
  readonly hosts: readonly DiscoveredHost[];
  readonly discoveryPhase: "idle" | "scanning" | "complete";
  readonly discoveryError: string | null;
  readonly streamFrames: number;
  readonly textSent: number;
  readonly textTotal: number;
  readonly textSending: boolean;
}

/** Keep discovery bounded to disconnected, foreground sessions; never auto-connect. */
export function shouldRefreshDiscovery(
  snapshot: Pick<LiveSnapshot, "phase" | "discoveryPhase">,
  foreground: boolean,
  elapsedMs: number,
): boolean {
  return (
    foreground &&
    (snapshot.phase === "idle" || snapshot.phase === "error") &&
    snapshot.discoveryPhase !== "scanning" &&
    elapsedMs >= 15000
  );
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Respuesta LAN inválida");
  return value as Record<string, unknown>;
}
export function parseLiveSnapshot(value: unknown): LiveSnapshot {
  const fields = record(value);
  const phase = fields.phase;
  if (
    (phase !== "idle" &&
      phase !== "connecting" &&
      phase !== "pending" &&
      phase !== "approved" &&
      phase !== "error") ||
    typeof fields.code !== "string" ||
    (fields.error !== null && typeof fields.error !== "string") ||
    !Array.isArray(fields.hosts) ||
    fields.hosts.length > 32
  )
    throw new Error("Respuesta LAN inválida");
  if (
    (phase === "pending" || phase === "approved") &&
    !/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(fields.code)
  )
    throw new Error("Código de sesión inválido");
  const { discoveryPhase, discoveryError, streamFrames } = fields;
  if (
    (discoveryPhase !== "idle" &&
      discoveryPhase !== "scanning" &&
      discoveryPhase !== "complete") ||
    (discoveryError !== null && typeof discoveryError !== "string") ||
    typeof streamFrames !== "number" ||
    !Number.isSafeInteger(streamFrames) ||
    streamFrames < 0
  )
    throw new Error("Estado de búsqueda o vídeo inválido");
  const hosts = fields.hosts.map((value: unknown): DiscoveredHost => {
    const host = record(value);
    if (
      typeof host.name !== "string" ||
      host.name.length > 128 ||
      typeof host.ip !== "string" ||
      parsePrivateIpv4(host.ip) !== host.ip ||
      typeof host.port !== "number" ||
      !Number.isInteger(host.port) ||
      host.port < 1 ||
      host.port > 65535
    )
      throw new Error("Equipo LAN inválido");
    return { name: host.name, ip: host.ip, port: host.port };
  });
  const textSent = fields.textSent ?? 0;
  const textTotal = fields.textTotal ?? 0;
  const textSending = fields.textSending ?? false;
  if (
    typeof textSent !== "number" ||
    !Number.isSafeInteger(textSent) ||
    textSent < 0 ||
    typeof textTotal !== "number" ||
    !Number.isSafeInteger(textTotal) ||
    textTotal < textSent ||
    typeof textSending !== "boolean"
  )
    throw new Error("Progreso de texto inválido");
  return {
    phase,
    code: fields.code,
    error: fields.error,
    hosts,
    discoveryPhase,
    discoveryError,
    streamFrames,
    textSent,
    textTotal,
    textSending,
  };
}

export function connectionEndpoint(
  ip: string,
  port: string,
): Readonly<{ ip: string; port: number }> {
  const address = ip.trim();
  const value = port.trim();
  if (parsePrivateIpv4(address) !== address)
    throw new Error("Introduce una IPv4 privada válida, como 192.168.1.19.");
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535)
    throw new Error("El puerto debe estar entre 1 y 65535.");
  return { ip: address, port: Number(value) };
}

export interface ViewportRequest {
  readonly width: number;
  readonly height: number;
  readonly zoom: 1 | 2 | 4;
  readonly enabled: boolean;
}
/** Preserve the control surface aspect ratio with a bounded even-sized image. */
export function viewportSize(
  width: number,
  height: number,
): Readonly<{ width: number; height: number }> {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("Superficie de control inválida");
  const scale = Math.min(1, 720 / Math.max(width, height));
  return {
    width: Math.max(64, Math.floor((width * scale) / 2) * 2),
    height: Math.max(64, Math.floor((height * scale) / 2) * 2),
  };
}
