import { isWanAdmissionEvidence, WAN_LIMITS, type VerifiedDeviceProof, type WanSessionBinding } from "./contracts.ts";
import { isTime } from "./validation.ts";

export type WanDenialReason = "invalid_mode" | "invalid_clock" | "invalid_evidence" | "account_unauthenticated"
  | "account_mismatch" | "subscription_ineligible" | "subscription_stale" | "subscription_expired"
  | "device_binding_mismatch" | "device_untrusted" | "device_proof_stale" | "host_unavailable"
  | "local_grant_mismatch" | "local_grant_denied" | "local_grant_expired";

export type AdmissionDecision =
  | { readonly kind: "lan-local-policy-required" }
  | { readonly kind: "wan-denied"; readonly reason: WanDenialReason }
  | { readonly kind: "wan-eligible"; readonly permission: "remote-input" | "view-only"; readonly validUntilMs: number };

function deny(reason: WanDenialReason): AdmissionDecision {
  return { kind: "wan-denied", reason };
}

function sameBinding(a: WanSessionBinding, b: WanSessionBinding): boolean {
  return a.accountId === b.accountId && a.sessionId === b.sessionId
    && a.controllerDeviceId === b.controllerDeviceId && a.hostDeviceId === b.hostDeviceId
    && a.transportBindingId === b.transportBindingId;
}

function fresh(verifiedAt: number, expiresAt: number, now: number, maxAge: number): boolean {
  return verifiedAt <= now && expiresAt > now && expiresAt > verifiedAt && now - verifiedAt < maxAge;
}

function deviceDenial(device: VerifiedDeviceProof, binding: WanSessionBinding,
  role: "controller" | "host", now: number): WanDenialReason | null {
  if (device.accountId !== binding.accountId || device.sessionId !== binding.sessionId
    || device.transportBindingId !== binding.transportBindingId || device.role !== role
    || device.deviceId !== (role === "controller" ? binding.controllerDeviceId : binding.hostDeviceId)) {
    return "device_binding_mismatch";
  }
  if (!device.enrolled || device.revoked || !device.proofVerified) return "device_untrusted";
  return fresh(device.verifiedAtMs, device.expiresAtMs, now, WAN_LIMITS.maxDeviceProofAgeMs)
    ? null : "device_proof_stale";
}

/**
 * Pure eligibility over host/backend VERIFIED facts and trusted time. A valid schema,
 * client boolean or JSON payload is NOT proof of identity, entitlement or consent.
 * Adapters must authenticate the channel, atomically consume replay challenges,
 * observe revocation and renew before the bounded lease expires.
 * LAN remains subject to the existing native local authority.
 */
export function evaluateConnection(mode: unknown, evidence: unknown, nowMs: unknown): AdmissionDecision {
  if (mode === "lan") return { kind: "lan-local-policy-required" };
  if (mode !== "wan") return deny("invalid_mode");
  if (!isTime(nowMs) || nowMs > Number.MAX_SAFE_INTEGER - WAN_LIMITS.maxAdmissionLeaseMs) return deny("invalid_clock");
  if (!isWanAdmissionEvidence(evidence)) return deny("invalid_evidence");
  const { binding, account, entitlement, controller, host, localGrant } = evidence;
  if (!account.authenticated || account.revoked || account.expiresAtMs <= nowMs) return deny("account_unauthenticated");
  if (account.accountId !== binding.accountId || entitlement.accountId !== binding.accountId) return deny("account_mismatch");
  if (entitlement.state !== "active" && entitlement.state !== "grace" && entitlement.state !== "canceled-unexpired") {
    return deny("subscription_ineligible");
  }
  if (entitlement.expiresAtMs <= nowMs) return deny("subscription_expired");
  if (!fresh(entitlement.verifiedAtMs, entitlement.expiresAtMs, nowMs, WAN_LIMITS.maxEntitlementAgeMs)) {
    return deny("subscription_stale");
  }
  if (binding.controllerDeviceId === binding.hostDeviceId) return deny("device_binding_mismatch");
  const controllerError = deviceDenial(controller, binding, "controller", nowMs);
  if (controllerError) return deny(controllerError);
  const hostError = deviceDenial(host, binding, "host", nowMs);
  if (hostError) return deny(hostError);
  if (!evidence.connected || !evidence.interactiveDesktop) return deny("host_unavailable");
  if (!sameBinding(localGrant, binding) || localGrant.generation !== evidence.currentGrantGeneration) {
    return deny("local_grant_mismatch");
  }
  if (localGrant.revoked || localGrant.permission === "denied") return deny("local_grant_denied");
  if (localGrant.issuedAtMs > nowMs || localGrant.expiresAtMs <= nowMs
    || localGrant.expiresAtMs <= localGrant.issuedAtMs
    || localGrant.expiresAtMs - localGrant.issuedAtMs > WAN_LIMITS.maxLocalGrantMs) {
    return deny("local_grant_expired");
  }
  const validUntilMs = Math.min(account.expiresAtMs, entitlement.expiresAtMs,
    entitlement.verifiedAtMs + WAN_LIMITS.maxEntitlementAgeMs,
    controller.expiresAtMs, controller.verifiedAtMs + WAN_LIMITS.maxDeviceProofAgeMs,
    host.expiresAtMs, host.verifiedAtMs + WAN_LIMITS.maxDeviceProofAgeMs,
    localGrant.expiresAtMs, nowMs + WAN_LIMITS.maxAdmissionLeaseMs);
  return { kind: "wan-eligible", permission: localGrant.permission, validUntilMs };
}
