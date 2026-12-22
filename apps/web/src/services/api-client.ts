import type {
  ActivateProRequest,
  AuthResponse,
  AuthTokens,
  CreateWanSessionRequest,
  CreateWanSessionResponse,
  DevicePlatform,
  DeviceStatus,
  EnrollDeviceRequest,
  EnrolledDevice,
  EntitlementProvider,
  EntitlementState,
  HealthResponse,
  LoginRequest,
  PairingCodeResponse,
  PlanCycle,
  PlanTier,
  RegisterRequest,
  ReleaseAsset,
  ReleasesResponse,
  UserProfile,
  WanSession,
  WanSessionStatus,
} from "../types/api.ts";
import { BrowserTokenStorage, type TokenStorage } from "./token-storage.ts";

export const DEFAULT_API_BASE_URL =
  "https://zoomouse-api.electrocicla.workers.dev";

export class ZoomouseApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  public constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ZoomouseApiError";
    this.status = status;
    this.code = code;
  }
}

export interface ApiClientOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly storage?: TokenStorage;
  readonly onSessionCleared?: () => void;
}

interface RequestOptions {
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly body?: unknown;
  readonly auth?: boolean;
  readonly allowRefresh?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(
  obj: Record<string, unknown>,
  keys: readonly string[],
  fallback = "",
): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string") {
      return val;
    }
  }
  return fallback;
}

function readNullableString(
  obj: Record<string, unknown>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  return null;
}

function readBoolean(
  obj: Record<string, unknown>,
  keys: readonly string[],
  fallback: boolean,
): boolean {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "boolean") {
      return val;
    }
  }
  return fallback;
}

function readNullableNumber(
  obj: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}

function parseUserProfile(raw: unknown): UserProfile {
  const source = isRecord(raw) && isRecord(raw["user"]) ? raw["user"] : raw;
  if (!isRecord(source)) {
    throw new ZoomouseApiError(
      "Respuesta inválida del perfil de usuario.",
      500,
      "invalid_response",
    );
  }
  const id = readString(source, ["id", "userId", "user_id"]);
  const email = readString(source, ["email"]);
  const displayName = readString(
    source,
    ["displayName", "display_name", "name"],
    email.split("@")[0] ?? "Usuario",
  );
  const createdAt = readNullableString(source, ["createdAt", "created_at"]);
  if (!id || !email) {
    throw new ZoomouseApiError(
      "Faltan datos obligatorios del usuario.",
      500,
      "invalid_response",
    );
  }
  return { id, email, displayName, createdAt };
}

function parseTokens(raw: unknown): AuthTokens {
  if (!isRecord(raw)) {
    throw new ZoomouseApiError(
      "Respuesta de sesión inválida.",
      500,
      "invalid_response",
    );
  }
  const tokenSource = isRecord(raw["tokens"]) ? raw["tokens"] : raw;
  const accessToken = readString(tokenSource, ["accessToken", "access_token"]);
  const refreshToken = readString(tokenSource, [
    "refreshToken",
    "refresh_token",
  ]);
  const expiresAt = readNullableString(tokenSource, [
    "expiresAt",
    "expires_at",
  ]);
  if (!accessToken || !refreshToken) {
    throw new ZoomouseApiError(
      "No se recibieron tokens de autenticación válidos.",
      500,
      "invalid_response",
    );
  }
  return { accessToken, refreshToken, expiresAt };
}

function parsePlanTier(value: string, proActive: boolean): PlanTier {
  if (value.toLowerCase() === "pro" || proActive) {
    return "pro";
  }
  return "free";
}

function parsePlanCycle(value: string | null): PlanCycle | null {
  if (value === "monthly" || value === "annual") {
    return value;
  }
  return null;
}

function parseProvider(value: string | null): EntitlementProvider | null {
  if (value === "web" || value === "google_play" || value === "manual") {
    return value;
  }
  return null;
}

function parseEntitlement(raw: unknown): EntitlementState {
  const source =
    isRecord(raw) && isRecord(raw["entitlement"]) ? raw["entitlement"] : raw;
  if (!isRecord(source)) {
    return {
      tier: "free",
      proActive: false,
      lanAlwaysFree: true,
      planCycle: null,
      provider: null,
      cancelAtPeriodEnd: false,
      expiresAt: null,
      updatedAt: null,
    };
  }
  const rawTier = readString(source, ["tier", "plan", "status"], "free");
  const proActive = readBoolean(
    source,
    ["proActive", "pro_active", "isPro", "active"],
    rawTier.toLowerCase() === "pro",
  );
  const tier = parsePlanTier(rawTier, proActive);
  return {
    tier,
    proActive: tier === "pro" && proActive,
    lanAlwaysFree: readBoolean(
      source,
      ["lanAlwaysFree", "lan_always_free"],
      true,
    ),
    planCycle: parsePlanCycle(
      readNullableString(source, ["planCycle", "plan_cycle", "cycle"]),
    ),
    provider: parseProvider(readNullableString(source, ["provider"])),
    cancelAtPeriodEnd: readBoolean(
      source,
      ["cancelAtPeriodEnd", "cancel_at_period_end"],
      false,
    ),
    expiresAt: readNullableString(source, [
      "expiresAt",
      "expires_at",
      "currentPeriodEnd",
      "current_period_end",
    ]),
    updatedAt: readNullableString(source, ["updatedAt", "updated_at"]),
  };
}

function parsePlatform(value: string): DevicePlatform {
  return value.toLowerCase() === "android" ? "android" : "windows";
}

function parseDeviceStatus(value: string): DeviceStatus {
  const normalized = value.toLowerCase();
  if (normalized === "online" || normalized === "active") {
    return "online";
  }
  if (normalized === "revoked") {
    return "revoked";
  }
  return "offline";
}

function parseDevice(raw: unknown): EnrolledDevice | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = readString(raw, ["id", "deviceId", "device_id"]);
  if (!id) {
    return null;
  }
  const name = readString(
    raw,
    ["name", "deviceName", "device_name", "hostname"],
    "Dispositivo sin nombre",
  );
  const platform = parsePlatform(readString(raw, ["platform", "os"], "windows"));
  const status = parseDeviceStatus(readString(raw, ["status"], "offline"));
  return {
    id,
    name,
    platform,
    status,
    appVersion: readNullableString(raw, ["appVersion", "app_version"]),
    lastSeenAt: readNullableString(raw, ["lastSeenAt", "last_seen_at"]),
    createdAt: readNullableString(raw, ["createdAt", "created_at"]),
  };
}

function parseWanSessionStatus(value: string): WanSessionStatus {
  const normalized = value.toLowerCase();
  if (normalized === "connecting" || normalized === "pending") {
    return "connecting";
  }
  if (normalized === "closed" || normalized === "revoked") {
    return "closed";
  }
  return "active";
}

function parseWanSession(raw: unknown): WanSession | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = readString(raw, ["id", "sessionId", "session_id"]);
  if (!id) {
    return null;
  }
  const hostDeviceId = readString(raw, [
    "hostDeviceId",
    "host_device_id",
    "deviceId",
  ]);
  const hostDeviceName = readString(
    raw,
    ["hostDeviceName", "host_device_name", "deviceName"],
    hostDeviceId || "PC Windows",
  );
  return {
    id,
    hostDeviceId,
    hostDeviceName,
    clientDeviceId: readNullableString(raw, [
      "clientDeviceId",
      "client_device_id",
    ]),
    clientDeviceName: readNullableString(raw, [
      "clientDeviceName",
      "client_device_name",
    ]),
    status: parseWanSessionStatus(readString(raw, ["status"], "active")),
    region: readNullableString(raw, ["region", "colo", "edgeRegion"]),
    createdAt: readString(
      raw,
      ["createdAt", "created_at"],
      new Date().toISOString(),
    ),
    expiresAt: readNullableString(raw, ["expiresAt", "expires_at"]),
  };
}

function parseReleaseAsset(raw: unknown): ReleaseAsset | null {
  if (!isRecord(raw)) {
    return null;
  }
  const downloadUrl = readString(raw, ["downloadUrl", "download_url", "url"]);
  if (!downloadUrl) {
    return null;
  }
  const platform = parsePlatform(readString(raw, ["platform", "os"], "windows"));
  return {
    platform,
    name: readString(
      raw,
      ["name", "filename"],
      platform === "windows" ? "Zoomouse Windows" : "Zoomouse Android",
    ),
    version: readString(raw, ["version"], "0.1.0"),
    downloadUrl,
    sha256: readNullableString(raw, ["sha256"]),
    sizeBytes: readNullableNumber(raw, ["sizeBytes", "size_bytes"]),
    publishedAt: readNullableString(raw, ["publishedAt", "published_at"]),
    notes: readNullableString(raw, ["notes", "changelog"]),
  };
}

export function resolveDefaultApiBaseUrl(): string {
  const env = (import.meta as ImportMeta & {
    readonly env?: Readonly<Record<string, string | undefined>>;
  }).env;
  const envUrl = env?.["PUBLIC_API_BASE_URL"] ?? env?.["VITE_API_BASE_URL"];
  if (typeof envUrl === "string" && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, "");
  }
  return DEFAULT_API_BASE_URL;
}

export class ZoomouseApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly storage: TokenStorage;
  private readonly onSessionCleared?: () => void;
  private refreshInFlight: Promise<AuthTokens> | null = null;

  public constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? resolveDefaultApiBaseUrl()).replace(
      /\/+$/,
      "",
    );
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.storage = options.storage ?? new BrowserTokenStorage();
    if (options.onSessionCleared) {
      this.onSessionCleared = options.onSessionCleared;
    }
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getStoredTokens(): AuthTokens | null {
    return this.storage.getTokens();
  }

  public clearSession(): void {
    this.storage.clearTokens();
    this.onSessionCleared?.();
  }

  public async getHealth(): Promise<HealthResponse> {
    const raw = await this.request({
      method: "GET",
      path: "/api/health",
      auth: false,
      allowRefresh: false,
    });
    if (!isRecord(raw)) {
      return {
        ok: true,
        service: "zoomouse-cloud-api",
        version: "unknown",
        timestamp: new Date().toISOString(),
      };
    }
    return {
      ok: readBoolean(raw, ["ok"], true),
      service: readString(raw, ["service"], "zoomouse-cloud-api"),
      version: readString(raw, ["version"], "1.0.0"),
      timestamp: readString(raw, ["timestamp"], new Date().toISOString()),
    };
  }

  public async register(payload: RegisterRequest): Promise<AuthResponse> {
    const raw = await this.request({
      method: "POST",
      path: "/api/auth/register",
      body: payload,
      auth: false,
      allowRefresh: false,
    });
    const tokens = parseTokens(raw);
    const user = parseUserProfile(raw);
    this.storage.setTokens(tokens);
    return { user, tokens };
  }

  public async login(payload: LoginRequest): Promise<AuthResponse> {
    const raw = await this.request({
      method: "POST",
      path: "/api/auth/login",
      body: payload,
      auth: false,
      allowRefresh: false,
    });
    const tokens = parseTokens(raw);
    const user = parseUserProfile(raw);
    this.storage.setTokens(tokens);
    return { user, tokens };
  }

  public async refresh(refreshToken: string): Promise<AuthTokens> {
    const raw = await this.request({
      method: "POST",
      path: "/api/auth/refresh",
      body: { refreshToken },
      auth: false,
      allowRefresh: false,
    });
    const tokens = parseTokens(raw);
    this.storage.setTokens(tokens);
    return tokens;
  }

  public async logout(): Promise<void> {
    const tokens = this.storage.getTokens();
    try {
      if (tokens) {
        await this.request({
          method: "POST",
          path: "/api/auth/logout",
          body: { refreshToken: tokens.refreshToken },
          auth: true,
          allowRefresh: false,
        });
      }
    } finally {
      this.clearSession();
    }
  }

  public async getMe(): Promise<UserProfile> {
    const raw = await this.request({
      method: "GET",
      path: "/api/auth/me",
      auth: true,
      allowRefresh: true,
    });
    return parseUserProfile(raw);
  }

  public async deleteAccount(): Promise<void> {
    await this.request({
      method: "DELETE",
      path: "/api/auth/account",
      auth: true,
      allowRefresh: true,
    });
    this.clearSession();
  }

  public async getEntitlements(): Promise<EntitlementState> {
    const raw = await this.request({
      method: "GET",
      path: "/api/entitlements",
      auth: true,
      allowRefresh: true,
    });
    return parseEntitlement(raw);
  }

  public async activatePro(
    payload: ActivateProRequest,
  ): Promise<EntitlementState> {
    const raw = await this.request({
      method: "POST",
      path: "/api/entitlements/activate-pro",
      body: payload,
      auth: true,
      allowRefresh: true,
    });
    return parseEntitlement(raw);
  }

  public async cancelPro(): Promise<EntitlementState> {
    const raw = await this.request({
      method: "POST",
      path: "/api/entitlements/cancel",
      auth: true,
      allowRefresh: true,
    });
    return parseEntitlement(raw);
  }

  public async listDevices(): Promise<readonly EnrolledDevice[]> {
    const raw = await this.request({
      method: "GET",
      path: "/api/devices",
      auth: true,
      allowRefresh: true,
    });
    const list = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw["devices"])
        ? raw["devices"]
        : [];
    const parsed: EnrolledDevice[] = [];
    for (const item of list) {
      const device = parseDevice(item);
      if (device) {
        parsed.push(device);
      }
    }
    return parsed;
  }

  public async enrollDevice(
    payload: EnrollDeviceRequest,
  ): Promise<EnrolledDevice> {
    const raw = await this.request({
      method: "POST",
      path: "/api/devices/enroll",
      body: payload,
      auth: true,
      allowRefresh: true,
    });
    const source = isRecord(raw) && isRecord(raw["device"]) ? raw["device"] : raw;
    const device = parseDevice(source);
    if (!device) {
      throw new ZoomouseApiError(
        "No se pudo interpretar el dispositivo vinculado.",
        500,
        "invalid_response",
      );
    }
    return device;
  }

  public async createPairingCode(): Promise<PairingCodeResponse> {
    const raw = await this.request({
      method: "POST",
      path: "/api/devices/pairing-code",
      auth: true,
      allowRefresh: true,
    });
    if (!isRecord(raw)) {
      throw new ZoomouseApiError(
        "Respuesta inválida al generar código de vinculación.",
        500,
        "invalid_response",
      );
    }
    const code = readString(raw, ["code", "pairingCode", "pairing_code"]);
    if (!code) {
      throw new ZoomouseApiError(
        "El servidor no devolvió un código de vinculación.",
        500,
        "invalid_response",
      );
    }
    const expiresInSeconds =
      readNullableNumber(raw, ["expiresInSeconds", "expires_in_seconds", "ttlSeconds"]) ??
      300;
    const expiresAt = readString(
      raw,
      ["expiresAt", "expires_at"],
      new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    );
    return { code, expiresAt, expiresInSeconds };
  }

  public async revokeDevice(deviceId: string): Promise<void> {
    await this.request({
      method: "DELETE",
      path: `/api/devices/${encodeURIComponent(deviceId)}`,
      auth: true,
      allowRefresh: true,
    });
  }

  public async listWanSessions(): Promise<readonly WanSession[]> {
    const raw = await this.request({
      method: "GET",
      path: "/api/wan/sessions",
      auth: true,
      allowRefresh: true,
    });
    const list = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw["sessions"])
        ? raw["sessions"]
        : [];
    const parsed: WanSession[] = [];
    for (const item of list) {
      const session = parseWanSession(item);
      if (session) {
        parsed.push(session);
      }
    }
    return parsed;
  }

  public async createWanSession(
    payload: CreateWanSessionRequest,
  ): Promise<CreateWanSessionResponse> {
    const raw = await this.request({
      method: "POST",
      path: "/api/wan/sessions",
      body: payload,
      auth: true,
      allowRefresh: true,
    });
    const sessionRaw =
      isRecord(raw) && isRecord(raw["session"]) ? raw["session"] : raw;
    const session = parseWanSession(sessionRaw);
    if (!session) {
      throw new ZoomouseApiError(
        "Respuesta inválida al crear la sesión de Internet.",
        500,
        "invalid_response",
      );
    }
    const signalingUrl = isRecord(raw)
      ? readNullableString(raw, ["signalingUrl", "signaling_url"])
      : null;
    return { session, signalingUrl };
  }

  public async revokeWanSession(sessionId: string): Promise<void> {
    await this.request({
      method: "DELETE",
      path: `/api/wan/sessions/${encodeURIComponent(sessionId)}`,
      auth: true,
      allowRefresh: true,
    });
  }

  public async getReleases(): Promise<ReleasesResponse> {
    const raw = await this.request({
      method: "GET",
      path: "/api/assets/releases",
      auth: false,
      allowRefresh: false,
    });
    const list = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw["releases"])
        ? raw["releases"]
        : isRecord(raw) && Array.isArray(raw["assets"])
          ? raw["assets"]
          : [];
    const releases: ReleaseAsset[] = [];
    for (const item of list) {
      const asset = parseReleaseAsset(item);
      if (asset) {
        releases.push(asset);
      }
    }
    return { releases };
  }

  private async request(options: RequestOptions): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (options.auth) {
      const tokens = this.storage.getTokens();
      if (tokens?.accessToken) {
        headers["Authorization"] = `Bearer ${tokens.accessToken}`;
      }
    }

    const requestInit: RequestInit = {
      method: options.method,
      headers,
    };

    if (options.body !== undefined) {
      requestInit.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${options.path}`, requestInit);
    } catch {
      throw new ZoomouseApiError(
        "No fue posible conectar con el servidor de Zoomouse. Revisa tu conexión a Internet.",
        0,
        "network_error",
      );
    }

    if (response.status === 401 && options.auth && options.allowRefresh) {
      const refreshed = await this.tryRefreshTokens();
      if (refreshed) {
        return this.request({
          ...options,
          allowRefresh: false,
        });
      }
    }

    const parsedBody = await this.readResponseBody(response);

    if (!response.ok) {
      throw this.buildError(response.status, parsedBody);
    }

    return parsedBody;
  }

  private async tryRefreshTokens(): Promise<boolean> {
    const current = this.storage.getTokens();
    if (!current?.refreshToken) {
      this.clearSession();
      return false;
    }

    if (!this.refreshInFlight) {
      this.refreshInFlight = this.refresh(current.refreshToken).finally(() => {
        this.refreshInFlight = null;
      });
    }

    try {
      await this.refreshInFlight;
      return true;
    } catch {
      this.clearSession();
      return false;
    }
  }

  private async readResponseBody(response: Response): Promise<unknown> {
    if (response.status === 204) {
      return null;
    }
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    if (!text) {
      return null;
    }
    if (contentType.includes("application/json")) {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return null;
      }
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  private buildError(status: number, body: unknown): ZoomouseApiError {
    if (isRecord(body)) {
      const code = readString(
        body,
        ["code", "error"],
        status === 401 ? "unauthorized" : "unknown_error",
      );
      const message = readString(
        body,
        ["message", "error_description"],
        this.defaultMessageForError(status, code),
      );
      return new ZoomouseApiError(message, status, code);
    }
    const fallbackCode = status === 401 ? "unauthorized" : "unknown_error";
    return new ZoomouseApiError(
      this.defaultMessageForError(status, fallbackCode),
      status,
      fallbackCode,
    );
  }

  private defaultMessageForError(status: number, code: string): string {
    if (code === "pro_subscription_required") {
      return "Esta función requiere una suscripción activa de Zoomouse Pro.";
    }
    if (code === "invalid_credentials") {
      return "Correo o contraseña incorrectos.";
    }
    if (code === "email_already_exists") {
      return "Ya existe una cuenta registrada con este correo.";
    }
    if (status === 401) {
      return "Tu sesión expiró. Inicia sesión nuevamente.";
    }
    if (status === 404) {
      return "El recurso solicitado no existe o ya fue revocado.";
    }
    if (status >= 500) {
      return "Error temporal en el servicio de Zoomouse. Inténtalo nuevamente.";
    }
    return "No se pudo completar la operación solicitada.";
  }
}

export const apiClient = new ZoomouseApiClient();
