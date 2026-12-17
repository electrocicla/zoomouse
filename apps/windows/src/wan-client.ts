export const DEFAULT_CLOUD_API_URL = "https://zoomouse-api.electrocicla.workers.dev";
export const DASHBOARD_URL = "https://zoomouse-web.pages.dev/dashboard";
export const WAN_STORAGE_KEY = "zoomouse.windows.wan.v1";

export type WanPlan = "free" | "pro";
export type WanSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "inactive";
export type EnrolledDeviceRole = "host" | "controller";
export type EnrolledDevicePlatform = "windows" | "android" | "web" | "macos" | "linux";
export type EnrolledDeviceStatus = "online" | "offline" | "revoked";
export type RemoteSessionStatus = "pending" | "active" | "ended" | "revoked";

export interface WindowsWanSession {
  readonly accessToken: string;
  readonly userId: string;
  readonly email: string;
  readonly expiresAt: string | null;
}

export interface WindowsWanEntitlement {
  readonly plan: WanPlan;
  readonly active: boolean;
  readonly status: WanSubscriptionStatus;
  readonly currentPeriodEnd: string | null;
  readonly maxHosts: number;
}

export interface EnrolledHostDevice {
  readonly id: string;
  readonly name: string;
  readonly role: EnrolledDeviceRole;
  readonly platform: EnrolledDevicePlatform;
  readonly status: EnrolledDeviceStatus;
  readonly createdAt: string;
  readonly lastSeenAt: string | null;
}

export interface RemoteWanSession {
  readonly id: string;
  readonly hostDeviceId: string;
  readonly controllerName: string;
  readonly status: RemoteSessionStatus;
  readonly createdAt: string;
  readonly expiresAt: string | null;
}

export interface WindowsWanAccountSummary {
  readonly userId: string;
  readonly email: string;
  readonly entitlement: WindowsWanEntitlement;
  readonly devices: readonly EnrolledHostDevice[];
}

export interface PersistedWanState {
  readonly session: WindowsWanSession | null;
  readonly hostDevice: EnrolledHostDevice | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface WanClientOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: FetchLike;
}

export interface WanClient {
  login(email: string, password: string): Promise<WindowsWanSession>;
  fetchMe(accessToken: string): Promise<WindowsWanAccountSummary>;
  enrollHostDevice(accessToken: string, pcName: string): Promise<EnrolledHostDevice>;
  pairHostWithCode(
    accessToken: string,
    code: string,
    pcName: string,
  ): Promise<EnrolledHostDevice>;
  revokeDevice(accessToken: string, deviceId: string): Promise<void>;
  listActiveSessions(accessToken: string): Promise<readonly RemoteWanSession[]>;
}

export class WanApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "WanApiError";
    this.status = status;
    this.code = code;
  }
}

const VALID_PLANS: readonly WanPlan[] = ["free", "pro"];
const VALID_SUBSCRIPTION_STATUSES: readonly WanSubscriptionStatus[] = [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "inactive",
];
const VALID_ROLES: readonly EnrolledDeviceRole[] = ["host", "controller"];
const VALID_PLATFORMS: readonly EnrolledDevicePlatform[] = [
  "windows",
  "android",
  "web",
  "macos",
  "linux",
];
const VALID_DEVICE_STATUSES: readonly EnrolledDeviceStatus[] = [
  "online",
  "offline",
  "revoked",
];
const VALID_SESSION_STATUSES: readonly RemoteSessionStatus[] = [
  "pending",
  "active",
  "ended",
  "revoked",
];
const PAIRING_CODE_PATTERN = /^[A-Z0-9]{6}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(
  record: Record<string, unknown>,
  key: string,
  errorMessage: string,
): string {
  const raw = record[key];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(errorMessage);
  }
  return raw.trim();
}

function readNullableString(
  record: Record<string, unknown>,
  key: string,
  errorMessage: string,
): string | null {
  const raw = record[key];
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(errorMessage);
  }
  return raw.trim();
}

function isIncluded<T extends string>(
  allowed: readonly T[],
  value: unknown,
): value is T {
  return typeof value === "string" && allowed.includes(value as T);
}

export function normalizePairingCode(rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!PAIRING_CODE_PATTERN.test(normalized)) {
    throw new Error("El código de vinculación debe tener 6 caracteres alfanuméricos.");
  }
  return normalized;
}

export function parseWindowsWanSession(value: unknown): WindowsWanSession {
  if (!isRecord(value)) {
    throw new Error("Sesión WAN inválida.");
  }
  const userRecord = isRecord(value.user) ? value.user : null;
  const accessToken =
    typeof value.accessToken === "string" && value.accessToken.trim().length > 0
      ? value.accessToken.trim()
      : readNonEmptyString(value, "token", "Token de sesión WAN inválido.");
  const userId = userRecord
    ? readNonEmptyString(userRecord, "id", "Identificador de usuario WAN inválido.")
    : readNonEmptyString(value, "userId", "Identificador de usuario WAN inválido.");
  const email = userRecord
    ? readNonEmptyString(userRecord, "email", "Correo de usuario WAN inválido.")
    : readNonEmptyString(value, "email", "Correo de usuario WAN inválido.");
  const expiresAt = readNullableString(
    value,
    "expiresAt",
    "Fecha de expiración WAN inválida.",
  );
  return { accessToken, userId, email, expiresAt };
}

export function parseWindowsWanEntitlement(value: unknown): WindowsWanEntitlement {
  if (!isRecord(value)) {
    throw new Error("Suscripción WAN inválida.");
  }
  if (!isIncluded(VALID_PLANS, value.plan)) {
    throw new Error("Plan de suscripción WAN inválido.");
  }
  if (typeof value.active !== "boolean") {
    throw new Error("Estado activo de suscripción WAN inválido.");
  }
  if (!isIncluded(VALID_SUBSCRIPTION_STATUSES, value.status)) {
    throw new Error("Estado de suscripción WAN inválido.");
  }
  const currentPeriodEnd = readNullableString(
    value,
    "currentPeriodEnd",
    "Fecha de renovación WAN inválida.",
  );
  const rawMaxHosts = value.maxHosts;
  if (
    typeof rawMaxHosts !== "number" ||
    !Number.isInteger(rawMaxHosts) ||
    rawMaxHosts < 0
  ) {
    throw new Error("Límite de equipos WAN inválido.");
  }
  return {
    plan: value.plan,
    active: value.active,
    status: value.status,
    currentPeriodEnd,
    maxHosts: rawMaxHosts,
  };
}

export function parseEnrolledHostDevice(value: unknown): EnrolledHostDevice {
  if (!isRecord(value)) {
    throw new Error("Dispositivo host WAN inválido.");
  }
  const source = isRecord(value.device) ? value.device : value;
  const id = readNonEmptyString(source, "id", "Identificador de equipo WAN inválido.");
  const name = readNonEmptyString(source, "name", "Nombre de equipo WAN inválido.");
  if (!isIncluded(VALID_ROLES, source.role)) {
    throw new Error("Rol de dispositivo WAN inválido.");
  }
  if (!isIncluded(VALID_PLATFORMS, source.platform)) {
    throw new Error("Plataforma de dispositivo WAN inválida.");
  }
  if (!isIncluded(VALID_DEVICE_STATUSES, source.status)) {
    throw new Error("Estado de dispositivo WAN inválido.");
  }
  const createdAt = readNonEmptyString(
    source,
    "createdAt",
    "Fecha de registro del equipo WAN inválida.",
  );
  const lastSeenAt = readNullableString(
    source,
    "lastSeenAt",
    "Última actividad del equipo WAN inválida.",
  );
  return {
    id,
    name,
    role: source.role,
    platform: source.platform,
    status: source.status,
    createdAt,
    lastSeenAt,
  };
}

export function parseRemoteWanSession(value: unknown): RemoteWanSession {
  if (!isRecord(value)) {
    throw new Error("Sesión remota WAN inválida.");
  }
  const id = readNonEmptyString(value, "id", "Identificador de sesión remota inválido.");
  const hostDeviceId = readNonEmptyString(
    value,
    "hostDeviceId",
    "Identificador de equipo host inválido.",
  );
  const controllerName = readNonEmptyString(
    value,
    "controllerName",
    "Nombre del dispositivo remoto inválido.",
  );
  if (!isIncluded(VALID_SESSION_STATUSES, value.status)) {
    throw new Error("Estado de sesión remota inválido.");
  }
  const createdAt = readNonEmptyString(
    value,
    "createdAt",
    "Fecha de inicio de sesión remota inválida.",
  );
  const expiresAt = readNullableString(
    value,
    "expiresAt",
    "Fecha de fin de sesión remota inválida.",
  );
  return {
    id,
    hostDeviceId,
    controllerName,
    status: value.status,
    createdAt,
    expiresAt,
  };
}

export function parseWindowsWanAccountSummary(
  value: unknown,
): WindowsWanAccountSummary {
  if (!isRecord(value)) {
    throw new Error("Respuesta de cuenta WAN inválida.");
  }
  const userRecord = isRecord(value.user) ? value.user : value;
  const userId = readNonEmptyString(
    userRecord,
    "id",
    "Identificador de usuario en /api/me inválido.",
  );
  const email = readNonEmptyString(
    userRecord,
    "email",
    "Correo de usuario en /api/me inválido.",
  );
  const entitlement = parseWindowsWanEntitlement(value.entitlement);
  let devices: readonly EnrolledHostDevice[] = [];
  if (value.devices !== undefined) {
    if (!Array.isArray(value.devices)) {
      throw new Error("Lista de dispositivos en /api/me inválida.");
    }
    devices = value.devices.map((item: unknown) => parseEnrolledHostDevice(item));
  }
  return { userId, email, entitlement, devices };
}

export function parseRemoteWanSessionList(
  value: unknown,
): readonly RemoteWanSession[] {
  const rawList = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.sessions)
      ? value.sessions
      : null;
  if (rawList === null) {
    throw new Error("Lista de sesiones remotas WAN inválida.");
  }
  return rawList.map((item: unknown) => parseRemoteWanSession(item));
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadPersistedWanState(
  storage: StorageLike | null = resolveDefaultStorage(),
): PersistedWanState {
  if (!storage) {
    return { session: null, hostDevice: null };
  }
  try {
    const raw = storage.getItem(WAN_STORAGE_KEY);
    if (!raw) {
      return { session: null, hostDevice: null };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return { session: null, hostDevice: null };
    }
    const session =
      parsed.session === null || parsed.session === undefined
        ? null
        : parseWindowsWanSession(parsed.session);
    const hostDevice =
      parsed.hostDevice === null || parsed.hostDevice === undefined
        ? null
        : parseEnrolledHostDevice(parsed.hostDevice);
    return { session, hostDevice };
  } catch {
    return { session: null, hostDevice: null };
  }
}

export function savePersistedWanState(
  state: PersistedWanState,
  storage: StorageLike | null = resolveDefaultStorage(),
): void {
  if (!storage) return;
  storage.setItem(WAN_STORAGE_KEY, JSON.stringify(state));
}

export function clearPersistedWanState(
  storage: StorageLike | null = resolveDefaultStorage(),
): void {
  if (!storage) return;
  storage.removeItem(WAN_STORAGE_KEY);
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    throw new Error("URL base de API WAN inválida.");
  }
  return trimmed;
}

function extractApiErrorDetail(payload: unknown, fallbackStatus: number): {
  message: string;
  code: string;
} {
  if (isRecord(payload)) {
    const errorField = payload.error;
    if (isRecord(errorField)) {
      const message =
        typeof errorField.message === "string" && errorField.message.trim().length > 0
          ? errorField.message.trim()
          : `Error HTTP ${fallbackStatus}`;
      const code =
        typeof errorField.code === "string" && errorField.code.trim().length > 0
          ? errorField.code.trim()
          : `http_${fallbackStatus}`;
      return { message, code };
    }
    const message =
      typeof payload.message === "string" && payload.message.trim().length > 0
        ? payload.message.trim()
        : typeof errorField === "string" && errorField.trim().length > 0
          ? errorField.trim()
          : `Error HTTP ${fallbackStatus}`;
    const code =
      typeof payload.code === "string" && payload.code.trim().length > 0
        ? payload.code.trim()
        : `http_${fallbackStatus}`;
    return { message, code };
  }
  return {
    message: `Error HTTP ${fallbackStatus}`,
    code: `http_${fallbackStatus}`,
  };
}

function requireAccessToken(accessToken: string): string {
  const trimmed = accessToken.trim();
  if (trimmed.length === 0) {
    throw new Error("Se requiere un token de acceso WAN.");
  }
  return trimmed;
}

function requirePcName(pcName: string): string {
  const trimmed = pcName.trim();
  if (trimmed.length === 0) {
    throw new Error("Ingresa un nombre para este PC.");
  }
  return trimmed;
}

export function createWanClient(options: WanClientOptions = {}): WanClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_CLOUD_API_URL);
  const fetchImpl: FetchLike =
    options.fetchImpl ??
    ((input: string | URL, init?: RequestInit) => globalThis.fetch(input, init));

  async function requestJson(
    path: string,
    init: {
      readonly method: "GET" | "POST" | "DELETE";
      readonly accessToken?: string;
      readonly body?: Readonly<Record<string, unknown>>;
    },
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (init.accessToken !== undefined) {
      headers.Authorization = `Bearer ${requireAccessToken(init.accessToken)}`;
    }
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch (cause: unknown) {
      const detail =
        cause instanceof Error && cause.message.trim().length > 0
          ? cause.message.trim()
          : "No se pudo conectar con el servicio en la nube de Zoomouse.";
      throw new WanApiError(detail, 0, "network_error");
    }

    const rawText = await response.text();
    let parsedBody: unknown = null;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        if (!response.ok) {
          throw new WanApiError(
            `Error HTTP ${response.status}`,
            response.status,
            `http_${response.status}`,
          );
        }
        throw new WanApiError(
          "Respuesta JSON inválida del servidor WAN.",
          response.status,
          "invalid_json",
        );
      }
    }

    if (!response.ok) {
      const detail = extractApiErrorDetail(parsedBody, response.status);
      throw new WanApiError(detail.message, response.status, detail.code);
    }

    return parsedBody;
  }

  return {
    async login(email: string, password: string): Promise<WindowsWanSession> {
      const trimmedEmail = email.trim();
      if (trimmedEmail.length === 0 || password.length === 0) {
        throw new Error("Ingresa correo y contraseña para iniciar sesión.");
      }
      const payload = await requestJson("/api/auth/login", {
        method: "POST",
        body: { email: trimmedEmail, password },
      });
      return parseWindowsWanSession(payload);
    },

    async fetchMe(accessToken: string): Promise<WindowsWanAccountSummary> {
      const payload = await requestJson("/api/me", {
        method: "GET",
        accessToken,
      });
      return parseWindowsWanAccountSummary(payload);
    },

    async enrollHostDevice(
      accessToken: string,
      pcName: string,
    ): Promise<EnrolledHostDevice> {
      const payload = await requestJson("/api/devices/enroll", {
        method: "POST",
        accessToken,
        body: {
          name: requirePcName(pcName),
          role: "host",
          platform: "windows",
        },
      });
      return parseEnrolledHostDevice(payload);
    },

    async pairHostWithCode(
      accessToken: string,
      code: string,
      pcName: string,
    ): Promise<EnrolledHostDevice> {
      const normalizedCode = normalizePairingCode(code);
      const payload = await requestJson("/api/devices/pair-with-code", {
        method: "POST",
        accessToken,
        body: {
          code: normalizedCode,
          name: requirePcName(pcName),
          role: "host",
          platform: "windows",
        },
      });
      return parseEnrolledHostDevice(payload);
    },

    async revokeDevice(accessToken: string, deviceId: string): Promise<void> {
      const trimmedId = deviceId.trim();
      if (trimmedId.length === 0) {
        throw new Error("Identificador de dispositivo requerido para desvincular.");
      }
      await requestJson(`/api/devices/${encodeURIComponent(trimmedId)}`, {
        method: "DELETE",
        accessToken,
      });
    },

    async listActiveSessions(
      accessToken: string,
    ): Promise<readonly RemoteWanSession[]> {
      const payload = await requestJson("/api/sessions/active", {
        method: "GET",
        accessToken,
      });
      return parseRemoteWanSessionList(payload);
    },
  };
}
