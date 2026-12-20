export const DEFAULT_CLOUD_API_URL = "https://zoomouse-api.electrocicla.workers.dev";
export const DEFAULT_WEB_PORTAL_URL = "https://zoomouse-web.pages.dev/dashboard";

export interface WanUser {
  readonly id: string;
  readonly email: string;
  readonly displayName: string | null;
}

export interface WanAuthState {
  readonly accessToken: string;
  readonly user: WanUser;
  readonly expiresAtMs: number | null;
}

export type WanPlanTier = "free" | "pro";
export type WanSubscriptionStatus =
  | "none"
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "expired";

export interface WanEntitlement {
  readonly plan: WanPlanTier;
  readonly status: WanSubscriptionStatus;
  readonly wanEnabled: boolean;
  readonly currentPeriodEndMs: number | null;
  readonly maxHostDevices: number;
}

export type WanDeviceRole = "host" | "controller";

export interface WanDevice {
  readonly id: string;
  readonly name: string;
  readonly role: WanDeviceRole;
  readonly platform: string;
  readonly online: boolean;
  readonly lastSeenAtMs: number | null;
  readonly revokedAtMs: number | null;
}

export interface WanSessionTicket {
  readonly sessionId: string;
  readonly bindingId: string;
  readonly relayUrl: string;
  readonly relayToken: string;
  readonly hostDeviceId: string;
  readonly controllerDeviceId: string;
  readonly expiresAtMs: number;
}

export type WanRelayPhase =
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";

export interface WanRelayState {
  readonly phase: WanRelayPhase;
  readonly sessionId: string | null;
  readonly bindingId: string | null;
  readonly hostDeviceId: string | null;
  readonly hostName: string | null;
  readonly error: string | null;
}

export class WanProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WanProtocolError";
  }
}

export class WanApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "WanApiError";
    this.status = status;
    this.code = code;
  }
}

export class ProRequiredError extends WanApiError {
  readonly upgradeUrl: string;

  constructor(
    message = "Se requiere una suscripción Zoomouse Pro para conectar por Internet.",
    upgradeUrl = DEFAULT_WEB_PORTAL_URL,
  ) {
    super(403, "pro_subscription_required", message);
    this.name = "ProRequiredError";
    this.upgradeUrl = upgradeUrl;
  }
}

export interface WanFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export interface WanFetchInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

export type WanFetch = (
  url: string,
  init: WanFetchInit,
) => Promise<WanFetchResponse>;

export interface WanWebSocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { readonly code?: number; readonly reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WanWebSocketFactory = (url: string) => WanWebSocketLike;

export interface WanRelayHandlers {
  readonly hostName?: string;
  readonly onStateChange: (state: WanRelayState) => void;
  readonly onMessage?: (payload: string) => void;
}

export interface WanRelayConnection {
  readonly sessionId: string;
  readonly bindingId: string;
  send(payload: string): void;
  close(): void;
}

export interface WanClientOptions {
  readonly baseUrl?: string;
  readonly webPortalUrl?: string;
  readonly fetchImpl?: WanFetch;
  readonly webSocketFactory?: WanWebSocketFactory;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new WanProtocolError(`${label} inválido`);
  }
  return value;
}

function requireNonEmptyString(
  value: unknown,
  label: string,
  maxLength = 512,
): string {
  if (typeof value !== "string") {
    throw new WanProtocolError(`${label} inválido`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new WanProtocolError(`${label} inválido`);
  }
  return trimmed;
}

function parseNullableString(
  value: unknown,
  label: string,
  maxLength = 512,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new WanProtocolError(`${label} inválido`);
  }
  return value;
}

function parseNullableTimestamp(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new WanProtocolError(`${label} inválido`);
  }
  return value;
}

function parseRequiredTimestamp(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new WanProtocolError(`${label} inválido`);
  }
  return value;
}

function isPlanTier(value: unknown): value is WanPlanTier {
  return value === "free" || value === "pro";
}

function isSubscriptionStatus(value: unknown): value is WanSubscriptionStatus {
  return (
    value === "none" ||
    value === "active" ||
    value === "trialing" ||
    value === "past_due" ||
    value === "canceled" ||
    value === "expired"
  );
}

function isDeviceRole(value: unknown): value is WanDeviceRole {
  return value === "host" || value === "controller";
}

function isRelayPhase(value: unknown): value is WanRelayPhase {
  return (
    value === "disconnected" ||
    value === "connecting" ||
    value === "connected" ||
    value === "error"
  );
}

function isAllowedWebSocketUrl(value: string): boolean {
  return value.startsWith("wss://") || value.startsWith("ws://");
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    throw new WanProtocolError("URL de API cloud inválida");
  }
  return trimmed;
}

export function parseWanAuthState(value: unknown): WanAuthState {
  const fields = requireRecord(value, "Estado de autenticación WAN");
  const accessToken = requireNonEmptyString(
    fields.accessToken,
    "Token de acceso",
    4096,
  );
  const userRecord = requireRecord(fields.user, "Usuario WAN");
  const id = requireNonEmptyString(userRecord.id, "ID de usuario", 128);
  const email = requireNonEmptyString(userRecord.email, "Correo de usuario", 254);
  const displayName = parseNullableString(
    userRecord.displayName,
    "Nombre de usuario",
    128,
  );
  const expiresAtMs = parseNullableTimestamp(
    fields.expiresAtMs,
    "Expiración de sesión",
  );

  return {
    accessToken,
    user: { id, email, displayName },
    expiresAtMs,
  };
}

function normalizeCloudEntitlementStatus(
  fields: Record<string, unknown>,
  wanEnabled: boolean,
): WanSubscriptionStatus {
  if (fields.status !== undefined) {
    if (isSubscriptionStatus(fields.status)) {
      return fields.status;
    }
    throw new WanProtocolError("Estado de suscripción inválido");
  }
  const state = fields.state;
  if (state === undefined) {
    return wanEnabled ? "active" : "none";
  }
  if (state === "active") return "active";
  if (state === "grace") return "past_due";
  if (state === "canceled-unexpired") return "canceled";
  if (state === "expired" || state === "revoked") return "expired";
  throw new WanProtocolError("Estado de suscripción inválido");
}

function buildMobileDeviceFingerprint(deviceName: string): string {
  const clean = deviceName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  let hash = 2166136261;
  const seed = `android-ctrl:${deviceName.trim()}`;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `android-${clean || "device"}-${hash.toString(16).padStart(8, "0")}`;
}

export function parseWanEntitlement(value: unknown): WanEntitlement {
  const root = requireRecord(value, "Suscripción WAN");
  const fields = isRecord(root.entitlement) ? root.entitlement : root;

  if (!isPlanTier(fields.plan)) {
    throw new WanProtocolError("Plan de suscripción inválido");
  }
  if (typeof fields.wanEnabled !== "boolean") {
    throw new WanProtocolError("Estado de acceso WAN inválido");
  }

  const status = normalizeCloudEntitlementStatus(fields, fields.wanEnabled);

  const currentPeriodEndMs = parseNullableTimestamp(
    fields.currentPeriodEndMs ?? fields.expiresAtMs,
    "Fin de periodo",
  );

  const rawMax = fields.maxHostDevices ?? fields.maxDevices;
  let maxHostDevices: number;
  if (rawMax === undefined) {
    maxHostDevices = fields.wanEnabled ? 5 : 0;
  } else if (
    typeof rawMax === "number" &&
    Number.isSafeInteger(rawMax) &&
    rawMax >= 0 &&
    rawMax <= 100
  ) {
    maxHostDevices = rawMax;
  } else {
    throw new WanProtocolError("Límite de equipos inválido");
  }

  return {
    plan: fields.plan,
    status,
    wanEnabled: fields.wanEnabled,
    currentPeriodEndMs,
    maxHostDevices,
  };
}

export function parseWanDevice(value: unknown): WanDevice {
  const root = requireRecord(value, "Dispositivo WAN");
  const fields = isRecord(root.device) ? root.device : root;

  const id = requireNonEmptyString(fields.id, "ID de dispositivo", 128);
  const name = requireNonEmptyString(fields.name, "Nombre de dispositivo", 128);
  if (!isDeviceRole(fields.role)) {
    throw new WanProtocolError("Rol de dispositivo inválido");
  }

  let platform = "unknown";
  if (fields.platform !== undefined) {
    platform = requireNonEmptyString(fields.platform, "Plataforma", 64);
  }

  let online = false;
  if (fields.online !== undefined) {
    if (typeof fields.online !== "boolean") {
      throw new WanProtocolError("Estado en línea inválido");
    }
    online = fields.online;
  }

  const lastSeenAtMs = parseNullableTimestamp(
    fields.lastSeenAtMs,
    "Última conexión",
  );
  const revokedAtMs = parseNullableTimestamp(
    fields.revokedAtMs,
    "Fecha de revocación",
  );

  return {
    id,
    name,
    role: fields.role,
    platform,
    online,
    lastSeenAtMs,
    revokedAtMs,
  };
}

export function parseWanDeviceList(value: unknown): readonly WanDevice[] {
  let rawItems: unknown;
  if (Array.isArray(value)) {
    rawItems = value;
  } else {
    const root = requireRecord(value, "Lista de dispositivos WAN");
    rawItems = root.devices;
  }

  if (!Array.isArray(rawItems) || rawItems.length > 128) {
    throw new WanProtocolError("Lista de dispositivos WAN inválida");
  }

  return rawItems.map((item: unknown) => parseWanDevice(item));
}

export function filterActiveHostDevices(
  devices: readonly WanDevice[],
): readonly WanDevice[] {
  return devices.filter(
    (device) => device.role === "host" && device.revokedAtMs === null,
  );
}

export interface WanSessionTicketFallback {
  readonly relayToken?: string;
  readonly hostDeviceId?: string;
  readonly controllerDeviceId?: string;
}

export function parseWanSessionTicket(
  value: unknown,
  fallback?: WanSessionTicketFallback,
): WanSessionTicket {
  const root = requireRecord(value, "Ticket de sesión WAN");
  const fields = isRecord(root.session) ? root.session : root;

  const sessionId = requireNonEmptyString(fields.sessionId, "ID de sesión WAN", 128);
  const rawBindingId = fields.bindingId ?? fields.transportBindingId;
  const bindingId =
    rawBindingId === undefined
      ? sessionId
      : requireNonEmptyString(rawBindingId, "ID de enlace WAN", 128);
  const relayUrl = requireNonEmptyString(
    fields.relayUrl ?? fields.wsUrl,
    "URL de relay WAN",
    2048,
  );
  if (!isAllowedWebSocketUrl(relayUrl)) {
    throw new WanProtocolError("URL de relay WAN inválida");
  }
  const relayToken = requireNonEmptyString(
    fields.relayToken ?? fallback?.relayToken,
    "Token de relay WAN",
    4096,
  );
  const hostDeviceId = requireNonEmptyString(
    fields.hostDeviceId ?? fallback?.hostDeviceId,
    "ID de PC anfitrión",
    128,
  );
  const controllerDeviceId = requireNonEmptyString(
    fields.controllerDeviceId ?? fallback?.controllerDeviceId,
    "ID de dispositivo controlador",
    128,
  );
  const expiresAtMs = parseRequiredTimestamp(
    fields.expiresAtMs,
    "Expiración del ticket WAN",
  );

  return {
    sessionId,
    bindingId,
    relayUrl,
    relayToken,
    hostDeviceId,
    controllerDeviceId,
    expiresAtMs,
  };
}

export function parseWanRelayState(value: unknown): WanRelayState {
  const fields = requireRecord(value, "Estado de relay WAN");
  if (!isRelayPhase(fields.phase)) {
    throw new WanProtocolError("Fase de relay WAN inválida");
  }

  const sessionId = parseNullableString(fields.sessionId, "ID de sesión WAN", 128);
  const bindingId = parseNullableString(fields.bindingId, "ID de enlace WAN", 128);
  const hostDeviceId = parseNullableString(
    fields.hostDeviceId,
    "ID de PC anfitrión",
    128,
  );
  const hostName = parseNullableString(fields.hostName, "Nombre del PC", 128);
  const error = parseNullableString(fields.error, "Error de relay WAN", 512);

  if (
    fields.phase === "connected" &&
    (sessionId === null ||
      sessionId.trim().length === 0 ||
      bindingId === null ||
      bindingId.trim().length === 0)
  ) {
    throw new WanProtocolError("Estado conectado requiere sesión y enlace válidos");
  }

  return {
    phase: fields.phase,
    sessionId,
    bindingId,
    hostDeviceId,
    hostName,
    error,
  };
}

export function initialWanRelayState(): WanRelayState {
  return {
    phase: "disconnected",
    sessionId: null,
    bindingId: null,
    hostDeviceId: null,
    hostName: null,
    error: null,
  };
}

function parseJsonSafe(raw: string): unknown {
  if (raw.trim().length === 0) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function extractErrorDetails(payload: unknown): Readonly<{
  code: string | null;
  message: string | null;
  upgradeUrl: string | null;
}> {
  if (!isRecord(payload)) {
    return { code: null, message: null, upgradeUrl: null };
  }
  const nestedError = isRecord(payload.error) ? payload.error : null;
  const code =
    typeof payload.code === "string"
      ? payload.code
      : typeof nestedError?.code === "string"
        ? nestedError.code
        : typeof payload.error === "string"
          ? payload.error
          : null;
  const message =
    typeof payload.message === "string"
      ? payload.message
      : typeof nestedError?.message === "string"
        ? nestedError.message
        : null;
  const upgradeUrl =
    typeof payload.upgradeUrl === "string"
      ? payload.upgradeUrl
      : typeof nestedError?.upgradeUrl === "string"
        ? nestedError.upgradeUrl
        : null;

  return { code, message, upgradeUrl };
}

function defaultFetch(): WanFetch {
  if (typeof globalThis.fetch !== "function") {
    throw new Error("Cliente HTTP no disponible en este entorno.");
  }
  return (url, init) => globalThis.fetch(url, init);
}

function defaultWebSocketFactory(): WanWebSocketFactory {
  return (url: string): WanWebSocketLike => {
    if (typeof WebSocket !== "function") {
      throw new Error("WebSocket no disponible en este entorno.");
    }
    return new WebSocket(url) as unknown as WanWebSocketLike;
  };
}

function buildAuthenticatedRelayUrl(ticket: WanSessionTicket): string {
  const separator = ticket.relayUrl.includes("?") ? "&" : "?";
  return `${ticket.relayUrl}${separator}token=${encodeURIComponent(ticket.relayToken)}&deviceId=${encodeURIComponent(ticket.controllerDeviceId)}`;
}

export class WanClient {
  readonly baseUrl: string;
  readonly webPortalUrl: string;
  private readonly fetchImpl: WanFetch;
  private readonly webSocketFactory: WanWebSocketFactory;

  constructor(options: WanClientOptions = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_CLOUD_API_URL);
    this.webPortalUrl = options.webPortalUrl ?? DEFAULT_WEB_PORTAL_URL;
    this.fetchImpl = options.fetchImpl ?? defaultFetch();
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory();
  }

  private async requestJson(
    method: string,
    path: string,
    accessToken: string | null,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (accessToken !== null) {
      headers.Authorization = `Bearer ${requireNonEmptyString(accessToken, "Token de acceso", 4096)}`;
    }

    const init: WanFetchInit =
      body !== undefined
        ? { method, headers, body: JSON.stringify(body) }
        : { method, headers };

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, init);
    const rawText = await response.text();
    const payload = parseJsonSafe(rawText);

    if (!response.ok) {
      const details = extractErrorDetails(payload);
      if (
        response.status === 403 &&
        details.code === "pro_subscription_required"
      ) {
        throw new ProRequiredError(
          details.message ??
            "Se requiere una suscripción Zoomouse Pro para conectar por Internet.",
          details.upgradeUrl ?? this.webPortalUrl,
        );
      }
      throw new WanApiError(
        response.status,
        details.code ?? `http_${response.status}`,
        details.message ?? `Error del servidor cloud (HTTP ${response.status}).`,
      );
    }

    return payload;
  }

  async login(email: string, password: string): Promise<WanAuthState> {
    const normalizedEmail = requireNonEmptyString(email, "Correo electrónico", 254);
    const normalizedPassword = requireNonEmptyString(password, "Contraseña", 256);
    const payload = await this.requestJson("POST", "/api/auth/login", null, {
      email: normalizedEmail,
      password: normalizedPassword,
    });
    return parseWanAuthState(payload);
  }

  async register(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<WanAuthState> {
    const normalizedEmail = requireNonEmptyString(email, "Correo electrónico", 254);
    const normalizedPassword = requireNonEmptyString(password, "Contraseña", 256);
    const trimmedName = displayName?.trim() ?? "";
    const emailPrefix = normalizedEmail.split("@")[0]?.trim() ?? "";
    const effectiveDisplayName =
      trimmedName.length > 0
        ? trimmedName
        : emailPrefix.length > 0
          ? emailPrefix.slice(0, 120)
          : "Zoomouse User";
    const payload = await this.requestJson("POST", "/api/auth/register", null, {
      email: normalizedEmail,
      password: normalizedPassword,
      displayName: effectiveDisplayName,
    });
    return parseWanAuthState(payload);
  }

  async fetchEntitlement(accessToken: string): Promise<WanEntitlement> {
    const payload = await this.requestJson(
      "GET",
      "/api/entitlements",
      accessToken,
    );
    return parseWanEntitlement(payload);
  }

  async enrollControllerDevice(
    accessToken: string,
    name: string,
  ): Promise<WanDevice> {
    const deviceName = requireNonEmptyString(name, "Nombre de dispositivo", 128);
    const payload = await this.requestJson("POST", "/api/devices/enroll", accessToken, {
      name: deviceName,
      role: "controller",
      platform: "android",
      publicKeyFingerprint: buildMobileDeviceFingerprint(deviceName),
    });
    return parseWanDevice(payload);
  }

  async listHostDevices(accessToken: string): Promise<readonly WanDevice[]> {
    const payload = await this.requestJson("GET", "/api/devices", accessToken);
    return filterActiveHostDevices(parseWanDeviceList(payload));
  }

  async createWanSession(
    accessToken: string,
    hostDeviceId: string,
    controllerDeviceId: string,
  ): Promise<WanSessionTicket> {
    const safeHostId = requireNonEmptyString(hostDeviceId, "ID de PC anfitrión", 128);
    const safeControllerId = requireNonEmptyString(
      controllerDeviceId,
      "ID de dispositivo controlador",
      128,
    );
    const payload = await this.requestJson(
      "POST",
      "/api/wan/sessions",
      accessToken,
      {
        hostDeviceId: safeHostId,
        controllerDeviceId: safeControllerId,
      },
    );
    return parseWanSessionTicket(payload, {
      relayToken: accessToken,
      hostDeviceId: safeHostId,
      controllerDeviceId: safeControllerId,
    });
  }

  async closeWanSession(accessToken: string, sessionId: string): Promise<void> {
    const safeSessionId = encodeURIComponent(
      requireNonEmptyString(sessionId, "ID de sesión WAN", 128),
    );
    await this.requestJson("DELETE", `/api/wan/sessions/${safeSessionId}`, accessToken);
  }

  openRelaySocket(
    ticket: WanSessionTicket,
    handlers: WanRelayHandlers,
  ): WanRelayConnection {
    const hostName = handlers.hostName ?? null;
    let closedByClient = false;

    handlers.onStateChange({
      phase: "connecting",
      sessionId: ticket.sessionId,
      bindingId: ticket.bindingId,
      hostDeviceId: ticket.hostDeviceId,
      hostName,
      error: null,
    });

    const socket = this.webSocketFactory(buildAuthenticatedRelayUrl(ticket));

    socket.onopen = () => {
      if (closedByClient) return;
      handlers.onStateChange({
        phase: "connected",
        sessionId: ticket.sessionId,
        bindingId: ticket.bindingId,
        hostDeviceId: ticket.hostDeviceId,
        hostName,
        error: null,
      });
    };

    socket.onmessage = (event) => {
      if (typeof event.data === "string" && handlers.onMessage) {
        handlers.onMessage(event.data);
      }
    };

    socket.onerror = () => {
      if (closedByClient) return;
      handlers.onStateChange({
        phase: "error",
        sessionId: ticket.sessionId,
        bindingId: ticket.bindingId,
        hostDeviceId: ticket.hostDeviceId,
        hostName,
        error: "Se interrumpió la conexión con el relay WAN.",
      });
    };

    socket.onclose = () => {
      handlers.onStateChange({
        phase: "disconnected",
        sessionId: null,
        bindingId: null,
        hostDeviceId: null,
        hostName: null,
        error: null,
      });
    };

    return {
      sessionId: ticket.sessionId,
      bindingId: ticket.bindingId,
      send(payload: string): void {
        socket.send(payload);
      },
      close(): void {
        closedByClient = true;
        socket.close(1000, "client_disconnect");
      },
    };
  }
}
