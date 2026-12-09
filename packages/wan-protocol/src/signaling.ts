import { WAN_LIMITS, WAN_VERSION } from "./contracts.ts";
import { boundedText, exactRecord, isId, isTime, withinUtf8Limit } from "./validation.ts";

export type SignalPayload =
  | { readonly type: "offer" | "answer"; readonly sdp: string }
  | { readonly type: "ice"; readonly candidate: string; readonly sdpMid: string | null; readonly sdpMLineIndex: number | null }
  | { readonly type: "ice-complete" | "hangup" };

export interface SignalEnvelope {
  readonly version: typeof WAN_VERSION;
  readonly accountId: string;
  readonly sessionId: string;
  readonly transportBindingId: string;
  readonly fromDeviceId: string;
  readonly toDeviceId: string;
  readonly sequence: number;
  readonly timestampMs: number;
  readonly payload: SignalPayload;
}

/** Authenticated server routing state, per direction and session. */
export interface SignalRoute {
  readonly accountId: string;
  readonly sessionId: string;
  readonly transportBindingId: string;
  readonly fromDeviceId: string;
  readonly toDeviceId: string;
  readonly highestSequence: number;
  readonly validUntilMs: number;
}

type SignalDenial = "invalid_frame" | "frame_too_large" | "invalid_route" | "route_expired"
  | "wrong_binding" | "stale_signal" | "future_signal" | "replay" | "sequence_gap";

export type SignalDecision = { readonly ok: false; readonly reason: SignalDenial }
  | { readonly ok: true; readonly envelope: SignalEnvelope; readonly nextHighestSequence: number };

function isSignalPayload(value: unknown): value is SignalPayload {
  if (exactRecord(value, ["type", "sdp"])) {
    return (value.type === "offer" || value.type === "answer") && boundedText(value.sdp, WAN_LIMITS.maxSdpChars);
  }
  if (exactRecord(value, ["type", "candidate", "sdpMid", "sdpMLineIndex"])) {
    return value.type === "ice" && boundedText(value.candidate, WAN_LIMITS.maxIceChars)
      && (value.sdpMid === null || boundedText(value.sdpMid, 128))
      && (value.sdpMLineIndex === null || (isTime(value.sdpMLineIndex) && value.sdpMLineIndex <= 255))
      && (value.sdpMid !== null || value.sdpMLineIndex !== null);
  }
  return exactRecord(value, ["type"]) && (value.type === "ice-complete" || value.type === "hangup");
}

const routeKeys = ["accountId", "sessionId", "transportBindingId", "fromDeviceId", "toDeviceId"];
function routeFieldsValid(value: Readonly<Record<string, unknown>>): boolean {
  return routeKeys.every(key => isId(value[key])) && value.fromDeviceId !== value.toDeviceId;
}

function isEnvelope(value: unknown): value is SignalEnvelope {
  return exactRecord(value, [...routeKeys, "version", "sequence", "timestampMs", "payload"])
    && routeFieldsValid(value) && value.version === WAN_VERSION && isTime(value.sequence) && value.sequence > 0
    && isTime(value.timestampMs) && isSignalPayload(value.payload);
}

function isRoute(value: unknown): value is SignalRoute {
  return exactRecord(value, [...routeKeys, "highestSequence", "validUntilMs"])
    && routeFieldsValid(value) && isTime(value.highestSequence) && isTime(value.validUntilMs);
}

/** Route must originate from an admitted channel. Atomically persist nextHighestSequence
 * before relay; reauthenticate with a new binding after revocation or lost sequence state.
 * SDP semantics and DTLS fingerprint authentication belong to the native adapter.
 */
export function evaluateSignal(raw: unknown, route: unknown, nowMs: unknown): SignalDecision {
  if (!isTime(nowMs) || !isRoute(route)) return { ok: false, reason: "invalid_route" };
  if (route.validUntilMs <= nowMs) return { ok: false, reason: "route_expired" };
  if (typeof raw !== "string") return { ok: false, reason: "invalid_frame" };
  if (!withinUtf8Limit(raw, WAN_LIMITS.maxSignalBytes)) return { ok: false, reason: "frame_too_large" };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { ok: false, reason: "invalid_frame" }; }
  if (!isEnvelope(value)) return { ok: false, reason: "invalid_frame" };
  if (value.accountId !== route.accountId || value.sessionId !== route.sessionId
    || value.transportBindingId !== route.transportBindingId || value.fromDeviceId !== route.fromDeviceId
    || value.toDeviceId !== route.toDeviceId) return { ok: false, reason: "wrong_binding" };
  if (nowMs - value.timestampMs > WAN_LIMITS.maxSignalAgeMs) return { ok: false, reason: "stale_signal" };
  if (value.timestampMs - nowMs > WAN_LIMITS.maxSignalFutureSkewMs) return { ok: false, reason: "future_signal" };
  if (value.sequence <= route.highestSequence) return { ok: false, reason: "replay" };
  if ((route.highestSequence === 0 && value.sequence !== 1)
    || value.sequence - route.highestSequence > WAN_LIMITS.maxSignalSequenceAdvance) return { ok: false, reason: "sequence_gap" };
  return { ok: true, envelope: value, nextHighestSequence: value.sequence };
}
