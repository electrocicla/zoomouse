import { base64UrlToBytes, bytesToBase64Url } from "./password.ts";

export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const JWT_HEADER_B64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface AccessTokenClaims {
  readonly sub: string;
  readonly email: string;
  readonly sid: string;
  readonly iat: number;
  readonly exp: number;
}

export interface SignedAccessToken {
  readonly token: string;
  readonly expiresAtMs: number;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signAccessToken(
  params: {
    readonly userId: string;
    readonly email: string;
    readonly sessionId: string;
    readonly nowMs: number;
    readonly ttlMs?: number;
  },
  secret: string
): Promise<SignedAccessToken> {
  const ttlMs = params.ttlMs ?? ACCESS_TOKEN_TTL_MS;
  const expiresAtMs = params.nowMs + ttlMs;
  const claims: AccessTokenClaims = {
    sub: params.userId,
    email: params.email,
    sid: params.sessionId,
    iat: Math.floor(params.nowMs / 1000),
    exp: Math.floor(expiresAtMs / 1000)
  };
  const payloadB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify(claims)));
  const signingInput = `${JWT_HEADER_B64}.${payloadB64}`;
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, textEncoder.encode(signingInput));
  const signatureB64 = bytesToBase64Url(new Uint8Array(signature));
  return {
    token: `${signingInput}.${signatureB64}`,
    expiresAtMs
  };
}

function isClaimsRecord(value: unknown): value is AccessTokenClaims {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Readonly<Record<string, unknown>>;
  return typeof candidate.sub === "string" && candidate.sub.length > 0
    && typeof candidate.email === "string" && candidate.email.length > 0
    && typeof candidate.sid === "string" && candidate.sid.length > 0
    && typeof candidate.iat === "number" && Number.isSafeInteger(candidate.iat)
    && typeof candidate.exp === "number" && Number.isSafeInteger(candidate.exp);
}

export async function verifyAccessToken(
  token: string,
  secret: string,
  nowMs: number
): Promise<AccessTokenClaims | null> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  if (headerB64 === undefined || payloadB64 === undefined || signatureB64 === undefined) {
    return null;
  }
  const headerBytes = base64UrlToBytes(headerB64);
  const payloadBytes = base64UrlToBytes(payloadB64);
  const signatureBytes = base64UrlToBytes(signatureB64);
  if (headerBytes === null || payloadBytes === null || signatureBytes === null) {
    return null;
  }
  let headerObj: unknown;
  try {
    headerObj = JSON.parse(textDecoder.decode(headerBytes));
  } catch {
    return null;
  }
  if (typeof headerObj !== "object" || headerObj === null || Array.isArray(headerObj)) {
    return null;
  }
  const headerRecord = headerObj as Readonly<Record<string, unknown>>;
  if (headerRecord.alg !== "HS256" || headerRecord.typ !== "JWT") {
    return null;
  }

  const key = await importHmacKey(secret);
  const validSig = await crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes,
    textEncoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!validSig) {
    return null;
  }

  let payloadObj: unknown;
  try {
    payloadObj = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return null;
  }
  if (!isClaimsRecord(payloadObj)) {
    return null;
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (payloadObj.exp <= nowSec) {
    return null;
  }
  return payloadObj;
}

export function resolveJwtSecret(envSecret: string | undefined): string {
  if (envSecret !== undefined && envSecret.trim().length >= 16) {
    return envSecret;
  }
  return "zoomouse-local-dev-jwt-secret-change-in-prod-2026";
}
