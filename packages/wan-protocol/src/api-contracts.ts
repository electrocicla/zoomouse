import { isSubscriptionState, WAN_LIMITS, WAN_VERSION, type SubscriptionState } from "./contracts.ts";
import { type SignalEnvelope, type SignalPayload } from "./signaling.ts";
import { boundedText, exactRecord, isId, isTime } from "./validation.ts";

export const RELAY_LIMITS = Object.freeze({
  maxRelayFrameBase64Chars: 262_144,
  maxDisplayNameChars: 120,
  maxEmailChars: 254,
  maxDeviceNameChars: 120,
  maxFingerprintChars: 128,
  maxTokenChars: 4096,
  maxUrlChars: 2048,
  maxErrorMessageChars: 512,
  maxIceServers: 16
});

export type PlanTier = "free" | "pro";
export type EntitlementProvider = "none" | "web" | "google_play" | "startup_preview";
export type DeviceRole = "host" | "controller";
export type DevicePlatform = "windows" | "android" | "web";
export type WanSessionState = "active" | "closed" | "revoked";

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly createdAtMs: number;
}

export interface EntitlementSnapshot {
  readonly accountId: string;
  readonly plan: PlanTier;
  readonly state: SubscriptionState;
  readonly provider: EntitlementProvider;
  readonly verifiedAtMs: number;
  readonly expiresAtMs: number;
  readonly wanEnabled: boolean;
}

export interface DeviceRecord {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly role: DeviceRole;
  readonly platform: DevicePlatform;
  readonly publicKeyFingerprint: string;
  readonly online: boolean;
  readonly lastSeenAtMs: number;
  readonly createdAtMs: number;
  readonly revokedAtMs: number | null;
}

export interface WanSessionRecord {
  readonly sessionId: string;
  readonly accountId: string;
  readonly hostDeviceId: string;
  readonly controllerDeviceId: string;
  readonly transportBindingId: string;
  readonly state: WanSessionState;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export interface IceServerConfig {
  readonly urls: string | readonly string[];
  readonly username?: string;
  readonly credential?: string;
}

export interface AuthResponse {
  readonly user: UserProfile;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAtMs: number;
  readonly entitlement: EntitlementSnapshot;
}

export interface WanSessionCreateResponse {
  readonly sessionId: string;
  readonly transportBindingId: string;
  readonly wsUrl: string;
  readonly expiresAtMs: number;
  readonly iceServers: readonly IceServerConfig[];
}

export type RelayWireMessage =
  | { readonly type: "signal"; readonly envelope: SignalEnvelope }
  | { readonly type: "ping"; readonly timestampMs: number }
  | { readonly type: "pong"; readonly timestampMs: number }
  | {
      readonly type: "relay-frame";
      readonly frameId: string;
      readonly fromDeviceId: string;
      readonly toDeviceId: string;
      readonly payloadBase64: string;
      readonly timestampMs: number;
    }
  | {
      readonly type: "peer-status";
      readonly deviceId: string;
      readonly role: DeviceRole;
      readonly online: boolean;
      readonly timestampMs: number;
    }
  | {
      readonly type: "revoked";
      readonly reason: string;
      readonly timestampMs: number;
    }
  | {
      readonly type: "error";
      readonly code: string;
      readonly message: string;
    };

export function isPlanTier(value: unknown): value is PlanTier {
  return value === "free" || value === "pro";
}

export function isEntitlementProvider(value: unknown): value is EntitlementProvider {
  return value === "none" || value === "web" || value === "google_play" || value === "startup_preview";
}

export function isDeviceRole(value: unknown): value is DeviceRole {
  return value === "host" || value === "controller";
}

export function isDevicePlatform(value: unknown): value is DevicePlatform {
  return value === "windows" || value === "android" || value === "web";
}

export function isWanSessionState(value: unknown): value is WanSessionState {
  return value === "active" || value === "closed" || value === "revoked";
}

export function isUserProfile(value: unknown): value is UserProfile {
  return exactRecord(value, ["id", "email", "displayName", "createdAtMs"])
    && isId(value.id)
    && boundedText(value.email, RELAY_LIMITS.maxEmailChars)
    && value.email.includes("@")
    && boundedText(value.displayName, RELAY_LIMITS.maxDisplayNameChars)
    && isTime(value.createdAtMs);
}

export function isEntitlementSnapshot(value: unknown): value is EntitlementSnapshot {
  return exactRecord(value, ["accountId", "plan", "state", "provider", "verifiedAtMs", "expiresAtMs", "wanEnabled"])
    && isId(value.accountId)
    && isPlanTier(value.plan)
    && isSubscriptionState(value.state)
    && isEntitlementProvider(value.provider)
    && isTime(value.verifiedAtMs)
    && isTime(value.expiresAtMs)
    && typeof value.wanEnabled === "boolean";
}

export function isEntitlementWanActive(entitlement: EntitlementSnapshot, nowMs: number): boolean {
  if (!isTime(nowMs)) return false;
  return entitlement.plan === "pro"
    && (entitlement.state === "active" || entitlement.state === "grace" || entitlement.state === "canceled-unexpired")
    && entitlement.expiresAtMs > nowMs;
}

export function isDeviceRecord(value: unknown): value is DeviceRecord {
  return exactRecord(value, [
    "id",
    "accountId",
    "name",
    "role",
    "platform",
    "publicKeyFingerprint",
    "online",
    "lastSeenAtMs",
    "createdAtMs",
    "revokedAtMs"
  ])
    && isId(value.id)
    && isId(value.accountId)
    && boundedText(value.name, RELAY_LIMITS.maxDeviceNameChars)
    && isDeviceRole(value.role)
    && isDevicePlatform(value.platform)
    && boundedText(value.publicKeyFingerprint, RELAY_LIMITS.maxFingerprintChars)
    && typeof value.online === "boolean"
    && isTime(value.lastSeenAtMs)
    && isTime(value.createdAtMs)
    && (value.revokedAtMs === null || isTime(value.revokedAtMs));
}

export function isWanSessionRecord(value: unknown): value is WanSessionRecord {
  return exactRecord(value, [
    "sessionId",
    "accountId",
    "hostDeviceId",
    "controllerDeviceId",
    "transportBindingId",
    "state",
    "createdAtMs",
    "expiresAtMs"
  ])
    && isId(value.sessionId)
    && isId(value.accountId)
    && isId(value.hostDeviceId)
    && isId(value.controllerDeviceId)
    && value.hostDeviceId !== value.controllerDeviceId
    && isId(value.transportBindingId)
    && isWanSessionState(value.state)
    && isTime(value.createdAtMs)
    && isTime(value.expiresAtMs);
}

export function isIceServerConfig(value: unknown): value is IceServerConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const record = value as Readonly<Record<string, unknown>>;
  const keys = Reflect.ownKeys(record);
  const allowed = new Set<string | symbol>(["urls", "username", "credential"]);
  if (keys.length === 0 || keys.length > 3 || !keys.every(key => allowed.has(key))) return false;
  const urlsValid = boundedText(record.urls, RELAY_LIMITS.maxUrlChars)
    || (Array.isArray(record.urls) && record.urls.length > 0 && record.urls.length <= 8
      && record.urls.every(item => boundedText(item, RELAY_LIMITS.maxUrlChars)));
  if (!urlsValid) return false;
  if ("username" in record && record.username !== undefined && !boundedText(record.username, 256)) return false;
  if ("credential" in record && record.credential !== undefined && !boundedText(record.credential, 512)) return false;
  return true;
}

export function isAuthResponse(value: unknown): value is AuthResponse {
  return exactRecord(value, ["user", "accessToken", "refreshToken", "expiresAtMs", "entitlement"])
    && isUserProfile(value.user)
    && boundedText(value.accessToken, RELAY_LIMITS.maxTokenChars)
    && boundedText(value.refreshToken, RELAY_LIMITS.maxTokenChars)
    && isTime(value.expiresAtMs)
    && isEntitlementSnapshot(value.entitlement);
}

export function isWanSessionCreateResponse(value: unknown): value is WanSessionCreateResponse {
  return exactRecord(value, ["sessionId", "transportBindingId", "wsUrl", "expiresAtMs", "iceServers"])
    && isId(value.sessionId)
    && isId(value.transportBindingId)
    && boundedText(value.wsUrl, RELAY_LIMITS.maxUrlChars)
    && (value.wsUrl.startsWith("wss://") || value.wsUrl.startsWith("ws://"))
    && isTime(value.expiresAtMs)
    && Array.isArray(value.iceServers)
    && value.iceServers.length <= RELAY_LIMITS.maxIceServers
    && value.iceServers.every(item => isIceServerConfig(item));
}

function isSignalPayloadShape(value: unknown): value is SignalPayload {
  if (exactRecord(value, ["type", "sdp"])) {
    return (value.type === "offer" || value.type === "answer") && boundedText(value.sdp, WAN_LIMITS.maxSdpChars);
  }
  if (exactRecord(value, ["type", "candidate", "sdpMid", "sdpMLineIndex"])) {
    return value.type === "ice"
      && boundedText(value.candidate, WAN_LIMITS.maxIceChars)
      && (value.sdpMid === null || boundedText(value.sdpMid, 128))
      && (value.sdpMLineIndex === null || (isTime(value.sdpMLineIndex) && value.sdpMLineIndex <= 255))
      && (value.sdpMid !== null || value.sdpMLineIndex !== null);
  }
  return exactRecord(value, ["type"]) && (value.type === "ice-complete" || value.type === "hangup");
}

function isSignalEnvelopeShape(value: unknown): value is SignalEnvelope {
  return exactRecord(value, [
    "version",
    "accountId",
    "sessionId",
    "transportBindingId",
    "fromDeviceId",
    "toDeviceId",
    "sequence",
    "timestampMs",
    "payload"
  ])
    && value.version === WAN_VERSION
    && isId(value.accountId)
    && isId(value.sessionId)
    && isId(value.transportBindingId)
    && isId(value.fromDeviceId)
    && isId(value.toDeviceId)
    && value.fromDeviceId !== value.toDeviceId
    && isTime(value.sequence)
    && value.sequence > 0
    && isTime(value.timestampMs)
    && isSignalPayloadShape(value.payload);
}

export function isRelayWireMessage(value: unknown): value is RelayWireMessage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Readonly<Record<string, unknown>>;
  switch (candidate.type) {
    case "signal":
      return exactRecord(value, ["type", "envelope"]) && isSignalEnvelopeShape(value.envelope);
    case "ping":
    case "pong":
      return exactRecord(value, ["type", "timestampMs"]) && isTime(value.timestampMs);
    case "relay-frame":
      return exactRecord(value, ["type", "frameId", "fromDeviceId", "toDeviceId", "payloadBase64", "timestampMs"])
        && isId(value.frameId)
        && isId(value.fromDeviceId)
        && isId(value.toDeviceId)
        && value.fromDeviceId !== value.toDeviceId
        && boundedText(value.payloadBase64, RELAY_LIMITS.maxRelayFrameBase64Chars)
        && isTime(value.timestampMs);
    case "peer-status":
      return exactRecord(value, ["type", "deviceId", "role", "online", "timestampMs"])
        && isId(value.deviceId)
        && isDeviceRole(value.role)
        && typeof value.online === "boolean"
        && isTime(value.timestampMs);
    case "revoked":
      return exactRecord(value, ["type", "reason", "timestampMs"])
        && boundedText(value.reason, RELAY_LIMITS.maxErrorMessageChars)
        && isTime(value.timestampMs);
    case "error":
      return exactRecord(value, ["type", "code", "message"])
        && boundedText(value.code, 128)
        && boundedText(value.message, RELAY_LIMITS.maxErrorMessageChars);
    default:
      return false;
  }
}
