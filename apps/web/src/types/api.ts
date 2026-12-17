export interface HealthResponse {
  readonly ok: boolean;
  readonly service: string;
  readonly version: string;
  readonly timestamp: string;
}

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly createdAt: string | null;
}

export interface AuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: string | null;
}

export interface AuthResponse {
  readonly user: UserProfile;
  readonly tokens: AuthTokens;
}

export interface RegisterRequest {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}

export interface LoginRequest {
  readonly email: string;
  readonly password: string;
}

export interface RefreshRequest {
  readonly refreshToken: string;
}

export interface LogoutRequest {
  readonly refreshToken: string;
}

export type PlanTier = "free" | "pro";
export type PlanCycle = "monthly" | "annual";
export type EntitlementProvider = "web" | "google_play" | "manual";

export interface EntitlementState {
  readonly tier: PlanTier;
  readonly proActive: boolean;
  readonly lanAlwaysFree: boolean;
  readonly planCycle: PlanCycle | null;
  readonly provider: EntitlementProvider | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly expiresAt: string | null;
  readonly updatedAt: string | null;
}

export interface ActivateProRequest {
  readonly planCycle: PlanCycle;
  readonly provider: "web";
}

export type DevicePlatform = "windows" | "android";
export type DeviceStatus = "online" | "offline" | "revoked";

export interface EnrolledDevice {
  readonly id: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly status: DeviceStatus;
  readonly appVersion: string | null;
  readonly lastSeenAt: string | null;
  readonly createdAt: string | null;
}

export interface EnrollDeviceRequest {
  readonly deviceName: string;
  readonly platform: DevicePlatform;
  readonly pairingCode?: string;
  readonly publicKey?: string;
}

export interface PairingCodeResponse {
  readonly code: string;
  readonly expiresAt: string;
  readonly expiresInSeconds: number;
}

export type WanSessionStatus = "active" | "connecting" | "closed";

export interface WanSession {
  readonly id: string;
  readonly hostDeviceId: string;
  readonly hostDeviceName: string;
  readonly clientDeviceId: string | null;
  readonly clientDeviceName: string | null;
  readonly status: WanSessionStatus;
  readonly region: string | null;
  readonly createdAt: string;
  readonly expiresAt: string | null;
}

export interface CreateWanSessionRequest {
  readonly hostDeviceId: string;
  readonly clientDeviceId?: string;
}

export interface CreateWanSessionResponse {
  readonly session: WanSession;
  readonly signalingUrl: string | null;
}

export interface ReleaseAsset {
  readonly platform: DevicePlatform;
  readonly name: string;
  readonly version: string;
  readonly downloadUrl: string;
  readonly sha256: string | null;
  readonly sizeBytes: number | null;
  readonly publishedAt: string | null;
  readonly notes: string | null;
}

export interface ReleasesResponse {
  readonly releases: readonly ReleaseAsset[];
}

export type KnownApiErrorCode =
  | "pro_subscription_required"
  | "unauthorized"
  | "invalid_credentials"
  | "email_already_exists"
  | "validation_error"
  | "not_found"
  | "rate_limited"
  | "network_error"
  | "unknown_error";
