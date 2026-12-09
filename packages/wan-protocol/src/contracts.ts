import { exactRecord, isId, isTime } from "./validation.ts";

export const WAN_VERSION = 1;
export const WAN_LIMITS = Object.freeze({
  maxEntitlementAgeMs: 60_000,
  maxDeviceProofAgeMs: 60_000,
  maxLocalGrantMs: 600_000,
  maxAdmissionLeaseMs: 60_000,
  maxSignalBytes: 65_536,
  maxSdpChars: 49_152,
  maxIceChars: 4096,
  maxSignalAgeMs: 15_000,
  maxSignalFutureSkewMs: 2_000,
  maxSignalSequenceAdvance: 64
});

export type ConnectionMode = "lan" | "wan";
export type SubscriptionState = "pending" | "active" | "grace" | "hold" | "paused"
  | "canceled-unexpired" | "expired" | "revoked" | "refunded" | "unknown";

export interface WanSessionBinding {
  readonly accountId: string;
  readonly sessionId: string;
  readonly controllerDeviceId: string;
  readonly hostDeviceId: string;
  readonly transportBindingId: string;
}

export interface VerifiedAccountSession {
  readonly accountId: string;
  readonly authenticated: boolean;
  readonly revoked: boolean;
  readonly expiresAtMs: number;
}

/** Construct exclusively from authoritative billing state, never client flags. */
export interface VerifiedEntitlement {
  readonly accountId: string;
  readonly state: SubscriptionState;
  readonly verifiedAtMs: number;
  readonly expiresAtMs: number;
}

export interface VerifiedDeviceProof {
  readonly accountId: string;
  readonly deviceId: string;
  readonly role: "controller" | "host";
  readonly sessionId: string;
  readonly transportBindingId: string;
  readonly enrolled: boolean;
  readonly revoked: boolean;
  readonly proofVerified: boolean;
  readonly verifiedAtMs: number;
  readonly expiresAtMs: number;
}

/** Independent native host grant; LAN pairing never confers WAN authority. */
export interface VerifiedLocalGrant extends WanSessionBinding {
  readonly scope: "wan";
  readonly permission: "remote-input" | "view-only" | "denied";
  readonly generation: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly revoked: boolean;
}

export interface WanAdmissionEvidence {
  readonly binding: WanSessionBinding;
  readonly account: VerifiedAccountSession;
  readonly entitlement: VerifiedEntitlement;
  readonly controller: VerifiedDeviceProof;
  readonly host: VerifiedDeviceProof;
  readonly localGrant: VerifiedLocalGrant;
  readonly currentGrantGeneration: number;
  readonly connected: boolean;
  readonly interactiveDesktop: boolean;
}

const bindingKeys = ["accountId", "sessionId", "controllerDeviceId", "hostDeviceId", "transportBindingId"];
function hasBindingFields(value: Readonly<Record<string, unknown>>): boolean {
  return bindingKeys.every(key => isId(value[key]));
}

export function isWanSessionBinding(value: unknown): value is WanSessionBinding {
  return exactRecord(value, bindingKeys) && hasBindingFields(value);
}

export function isSubscriptionState(value: unknown): value is SubscriptionState {
  switch (value) {
    case "pending": case "active": case "grace": case "hold": case "paused":
    case "canceled-unexpired": case "expired": case "revoked": case "refunded": case "unknown": return true;
    default: return false;
  }
}

function isAccount(value: unknown): value is VerifiedAccountSession {
  return exactRecord(value, ["accountId", "authenticated", "revoked", "expiresAtMs"])
    && isId(value.accountId) && typeof value.authenticated === "boolean"
    && typeof value.revoked === "boolean" && isTime(value.expiresAtMs);
}

export function isVerifiedEntitlement(value: unknown): value is VerifiedEntitlement {
  return exactRecord(value, ["accountId", "state", "verifiedAtMs", "expiresAtMs"])
    && isId(value.accountId) && isSubscriptionState(value.state)
    && isTime(value.verifiedAtMs) && isTime(value.expiresAtMs);
}

function isDevice(value: unknown): value is VerifiedDeviceProof {
  return exactRecord(value, ["accountId", "deviceId", "role", "sessionId", "transportBindingId",
    "enrolled", "revoked", "proofVerified", "verifiedAtMs", "expiresAtMs"])
    && isId(value.accountId) && isId(value.deviceId) && isId(value.sessionId)
    && isId(value.transportBindingId) && (value.role === "controller" || value.role === "host")
    && typeof value.enrolled === "boolean" && typeof value.revoked === "boolean"
    && typeof value.proofVerified === "boolean" && isTime(value.verifiedAtMs) && isTime(value.expiresAtMs);
}

function isLocalGrant(value: unknown): value is VerifiedLocalGrant {
  return exactRecord(value, [...bindingKeys, "scope", "permission", "generation", "issuedAtMs", "expiresAtMs", "revoked"])
    && hasBindingFields(value) && value.scope === "wan"
    && (value.permission === "remote-input" || value.permission === "view-only" || value.permission === "denied")
    && isTime(value.generation) && isTime(value.issuedAtMs) && isTime(value.expiresAtMs)
    && typeof value.revoked === "boolean";
}

/** Validates shape, NOT authenticity. Never use this as an untrusted grant-request schema. */
export function isWanAdmissionEvidence(value: unknown): value is WanAdmissionEvidence {
  return exactRecord(value, ["binding", "account", "entitlement", "controller", "host",
    "localGrant", "currentGrantGeneration", "connected", "interactiveDesktop"])
    && isWanSessionBinding(value.binding) && isAccount(value.account)
    && isVerifiedEntitlement(value.entitlement) && isDevice(value.controller) && isDevice(value.host)
    && isLocalGrant(value.localGrant) && isTime(value.currentGrantGeneration)
    && typeof value.connected === "boolean" && typeof value.interactiveDesktop === "boolean";
}
