import { bytesToBase64Url } from "../crypto/password.ts";
import type { ClockFn, CloudApiEnv } from "../types/env.ts";
import { AppError } from "../types/errors.ts";

export const GOOGLE_OAUTH_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const ANDROID_PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const JWT_LIFETIME_SECONDS = 3600;
const TOKEN_REFRESH_SKEW_MS = 60_000;

const textEncoder = new TextEncoder();

export interface GoogleServiceAccountCredentials {
  readonly clientEmail: string;
  readonly privateKeyPem: string;
  readonly tokenUri: string;
}

export interface GoogleAccessToken {
  readonly accessToken: string;
  readonly expiresAtMs: number;
}

export interface GoogleTokenProvider {
  getAccessToken(): Promise<string>;
}

export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface CachedTokenEntry {
  readonly accessToken: string;
  readonly expiresAtMs: number;
}

function normalizePem(rawPem: string): string {
  return rawPem.replace(/\\n/g, "\n").trim();
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function pemToPkcs8Bytes(pem: string): Uint8Array {
  const normalized = normalizePem(pem);
  const body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  if (body.length === 0) {
    throw new AppError(500, "google_auth_invalid_key", "Clave privada de Google Service Account vacía.");
  }
  try {
    return decodeBase64ToBytes(body);
  } catch {
    throw new AppError(500, "google_auth_invalid_key", "Formato PEM PKCS#8 inválido para Google Service Account.");
  }
}

export function parseGoogleServiceAccountFromEnv(env: CloudApiEnv): GoogleServiceAccountCredentials {
  const rawJson = env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson !== undefined && rawJson.length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new AppError(
        500,
        "google_auth_misconfigured",
        "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON no contiene un JSON válido."
      );
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new AppError(
        500,
        "google_auth_misconfigured",
        "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON debe ser un objeto JSON."
      );
    }
    const record = parsed as Readonly<Record<string, unknown>>;
    const clientEmail = typeof record.client_email === "string" ? record.client_email.trim() : "";
    const privateKey = typeof record.private_key === "string" ? record.private_key : "";
    const tokenUri = typeof record.token_uri === "string" && record.token_uri.trim().length > 0
      ? record.token_uri.trim()
      : GOOGLE_OAUTH_TOKEN_URI;
    if (clientEmail.length === 0 || privateKey.trim().length === 0) {
      throw new AppError(
        500,
        "google_auth_misconfigured",
        "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON requiere client_email y private_key."
      );
    }
    return {
      clientEmail,
      privateKeyPem: normalizePem(privateKey),
      tokenUri
    };
  }

  const email = env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  const privateKey = env.GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY ?? "";
  if (email.length > 0 && privateKey.trim().length > 0) {
    return {
      clientEmail: email,
      privateKeyPem: normalizePem(privateKey),
      tokenUri: GOOGLE_OAUTH_TOKEN_URI
    };
  }

  throw new AppError(
    503,
    "google_play_not_configured",
    "Las credenciales de Google Play Billing no están configuradas en el servidor."
  );
}

export async function createServiceAccountJwt(
  credentials: GoogleServiceAccountCredentials,
  nowMs: number,
  scope: string = ANDROID_PUBLISHER_SCOPE
): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + JWT_LIFETIME_SECONDS;

  const headerB64 = bytesToBase64Url(
    textEncoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  );
  const claimsB64 = bytesToBase64Url(
    textEncoder.encode(
      JSON.stringify({
        iss: credentials.clientEmail,
        scope,
        aud: credentials.tokenUri,
        iat,
        exp
      })
    )
  );
  const signingInput = `${headerB64}.${claimsB64}`;

  const keyBytes = pemToPkcs8Bytes(credentials.privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    textEncoder.encode(signingInput)
  );
  const signatureB64 = bytesToBase64Url(new Uint8Array(signatureBuffer));
  return `${signingInput}.${signatureB64}`;
}

export async function exchangeGoogleAccessToken(
  credentials: GoogleServiceAccountCredentials,
  nowMs: number,
  fetchImpl: FetchFn = fetch
): Promise<GoogleAccessToken> {
  const assertion = await createServiceAccountJwt(credentials, nowMs);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });

  const response = await fetchImpl(credentials.tokenUri, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  if (!response.ok) {
    throw new AppError(
      502,
      "google_oauth_failed",
      `Error al obtener token OAuth2 de Google (HTTP ${response.status}).`
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new AppError(502, "google_oauth_invalid_response", "Respuesta OAuth2 de Google inválida.");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AppError(502, "google_oauth_invalid_response", "Respuesta OAuth2 de Google inesperada.");
  }

  const record = parsed as Readonly<Record<string, unknown>>;
  const accessToken = typeof record.access_token === "string" ? record.access_token.trim() : "";
  const expiresInSec = typeof record.expires_in === "number" && Number.isFinite(record.expires_in)
    ? record.expires_in
    : 3600;

  if (accessToken.length === 0) {
    throw new AppError(502, "google_oauth_invalid_response", "Google OAuth2 no devolvió access_token.");
  }

  return {
    accessToken,
    expiresAtMs: nowMs + Math.max(60, Math.floor(expiresInSec)) * 1000
  };
}

export class GoogleAuthTokenProvider implements GoogleTokenProvider {
  private readonly credentials: GoogleServiceAccountCredentials;
  private readonly now: ClockFn;
  private readonly fetchImpl: FetchFn;
  private cached: CachedTokenEntry | null = null;

  public constructor(
    credentials: GoogleServiceAccountCredentials,
    now: ClockFn = () => Date.now(),
    fetchImpl: FetchFn = fetch
  ) {
    this.credentials = credentials;
    this.now = now;
    this.fetchImpl = fetchImpl;
  }

  public async getAccessToken(): Promise<string> {
    const nowMs = this.now();
    if (this.cached !== null && this.cached.expiresAtMs - TOKEN_REFRESH_SKEW_MS > nowMs) {
      return this.cached.accessToken;
    }
    const token = await exchangeGoogleAccessToken(this.credentials, nowMs, this.fetchImpl);
    this.cached = token;
    return token.accessToken;
  }
}
