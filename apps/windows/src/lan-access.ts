export interface LanAccessStatus {
  readonly state: "configured" | "required" | "blocked" | "unavailable";
  readonly program: string;
  readonly missing: readonly string[];
  readonly message: string;
}
export function parseLanAccess(value: unknown): LanAccessStatus {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Estado del firewall inválido");
  const fields = value as Record<string, unknown>;
  if (
    (fields.state !== "configured" &&
      fields.state !== "required" &&
      fields.state !== "blocked" &&
      fields.state !== "unavailable") ||
    typeof fields.program !== "string" ||
    typeof fields.message !== "string" ||
    fields.message.length > 512 ||
    !Array.isArray(fields.missing) ||
    fields.missing.length > 3 ||
    !fields.missing.every(
      (port: unknown) =>
        typeof port === "string" &&
        ["TCP 53337", "UDP 53338", "UDP 5353"].includes(port),
    )
  )
    throw new Error("Estado del firewall inválido");
  return {
    state: fields.state,
    program: fields.program,
    missing: fields.missing,
    message: fields.message,
  };
}
