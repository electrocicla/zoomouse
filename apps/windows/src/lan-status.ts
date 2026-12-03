export interface LanStatus {
  readonly available: boolean; readonly discovery: boolean; readonly address: string;
  readonly ip: string; readonly port: number; readonly discoveryError: string | null;
  readonly phase: "offline" | "idle" | "pending" | "approved" | "revoked";
  readonly phone: string; readonly approvalId: string; readonly code: string; readonly error: string | null;
}
export function parseLanStatus(value: unknown): LanStatus {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Estado LAN inválido");
  const fields = value as Record<string, unknown>;
  if (typeof fields.available !== "boolean" || typeof fields.discovery !== "boolean" ||
    typeof fields.address !== "string" || typeof fields.ip !== "string" ||
    typeof fields.port !== "number" || !Number.isInteger(fields.port) || fields.port < 0 || fields.port > 65535 ||
    (fields.discoveryError !== null && typeof fields.discoveryError !== "string") ||
    typeof fields.phone !== "string" || typeof fields.approvalId !== "string" || typeof fields.code !== "string" ||
    (fields.error !== null && typeof fields.error !== "string") ||
    typeof fields.phase !== "string" || !["offline", "idle", "pending", "approved", "revoked"].includes(fields.phase)) throw new Error("Estado LAN inválido");
  if ((fields.phase === "pending" || fields.phase === "approved") && !/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(fields.code)) throw new Error("Código LAN inválido");
  return fields as unknown as LanStatus;
}
