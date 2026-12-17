import {
  DEFAULT_CLOUD_API_URL,
  parseWanEntitlement,
  type WanEntitlement,
  type WanFetch,
  type WanFetchInit,
} from "./wan-client";

export const ZOOMOUSE_PRO_PRODUCT_ID = "zoomouse_pro";
export const ZOOMOUSE_PRO_BASE_PLAN_ID = "monthly";
export const ZOOMOUSE_ANDROID_PACKAGE_NAME = "com.zoomouse.mobile";

export const GOOGLE_PLAY_VERIFY_PATH = "/api/billing/google-play/verify";
export const GOOGLE_PLAY_RESTORE_PATH = "/api/billing/google-play/restore";
export const GOOGLE_PLAY_CONFLICT_CODE = "purchase_owned_by_another_account";

export type PlayPurchaseState = "purchased" | "pending" | "unspecified";
export type PlayVerifyStatus =
  | "active"
  | "pending"
  | "expired"
  | "canceled"
  | "unknown";

export interface PlayProOffer {
  readonly productId: string;
  readonly title: string;
  readonly description: string;
  readonly basePlanId: string;
  readonly offerToken: string;
  readonly formattedPrice: string;
  readonly billingPeriod: string;
  readonly priceCurrencyCode: string;
  readonly priceAmountMicros: number;
}

export interface PlayPurchaseReceipt {
  readonly purchaseToken: string;
  readonly orderId: string | null;
  readonly productId: string;
  readonly products: readonly string[];
  readonly purchaseState: PlayPurchaseState;
  readonly acknowledged: boolean;
}

export interface PlayVerifyResult {
  readonly verified: boolean;
  readonly status: PlayVerifyStatus;
  readonly pending: boolean;
  readonly acknowledged: boolean;
  readonly entitlement: WanEntitlement | null;
  readonly message: string | null;
}

export interface PlayRestoreResult {
  readonly restored: boolean;
  readonly restoredCount: number;
  readonly pendingCount: number;
  readonly entitlement: WanEntitlement | null;
  readonly message: string | null;
}

export class PlayBillingProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlayBillingProtocolError";
  }
}

export class PlayBillingApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PlayBillingApiError";
    this.status = status;
    this.code = code;
  }
}

export class PlayPurchaseConflictError extends PlayBillingApiError {
  constructor(
    message = "Esta suscripción de Google Play ya está vinculada a otra cuenta de Zoomouse.",
  ) {
    super(409, GOOGLE_PLAY_CONFLICT_CODE, message);
    this.name = "PlayPurchaseConflictError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  return value;
}

function requireNonEmptyString(
  value: unknown,
  label: string,
  maxLength = 1024,
): string {
  if (typeof value !== "string") {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  return trimmed;
}

function parseOptionalString(
  value: unknown,
  label: string,
  maxLength = 1024,
): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > maxLength) {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  return value.trim();
}

function parseNullableString(
  value: unknown,
  label: string,
  maxLength = 1024,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNonNegativeInteger(value: unknown, label: string): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new PlayBillingProtocolError(`${label} inválido`);
  }
  return value;
}

function normalizePurchaseState(value: unknown): PlayPurchaseState {
  if (value === "purchased" || value === 1) return "purchased";
  if (value === "pending" || value === 2) return "pending";
  if (value === "unspecified" || value === 0) return "unspecified";
  throw new PlayBillingProtocolError("Estado de compra de Google Play inválido");
}

function normalizeVerifyStatus(value: unknown, fallbackPending: boolean): PlayVerifyStatus {
  if (value === undefined || value === null) {
    return fallbackPending ? "pending" : "active";
  }
  if (
    value === "active" ||
    value === "pending" ||
    value === "expired" ||
    value === "canceled" ||
    value === "unknown"
  ) {
    return value;
  }
  if (value === "trialing" || value === "grace_period") {
    return "active";
  }
  if (value === "on_hold" || value === "paused") {
    return "pending";
  }
  throw new PlayBillingProtocolError("Estado de verificación de Google Play inválido");
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    throw new PlayBillingProtocolError("URL de API cloud inválida");
  }
  return trimmed;
}

function parseJsonSafe(raw: string): unknown {
  if (raw.trim().length === 0) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function extractApiError(payload: unknown): Readonly<{
  code: string | null;
  message: string | null;
}> {
  if (!isRecord(payload)) {
    return { code: null, message: null };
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
  return { code, message };
}

function defaultFetch(): WanFetch {
  if (typeof globalThis.fetch !== "function") {
    throw new Error("Cliente HTTP no disponible en este entorno.");
  }
  return (url, init) => globalThis.fetch(url, init);
}

export function parsePlayProOffer(value: unknown): PlayProOffer {
  const fields = requireRecord(value, "Oferta de Google Play");

  const productId = requireNonEmptyString(fields.productId, "ID de producto", 128);
  const title = requireNonEmptyString(fields.title, "Título de producto", 256);
  const description = parseOptionalString(
    fields.description,
    "Descripción de producto",
    1024,
  );
  const basePlanId = requireNonEmptyString(
    fields.basePlanId,
    "Plan base de suscripción",
    128,
  );
  const offerToken = requireNonEmptyString(
    fields.offerToken,
    "Token de oferta",
    2048,
  );
  const formattedPrice = requireNonEmptyString(
    fields.formattedPrice,
    "Precio formateado",
    64,
  );
  const billingPeriod = requireNonEmptyString(
    fields.billingPeriod,
    "Periodo de facturación",
    32,
  );
  const priceCurrencyCode = requireNonEmptyString(
    fields.priceCurrencyCode,
    "Código de moneda",
    16,
  );
  const priceAmountMicros = parseNonNegativeInteger(
    fields.priceAmountMicros,
    "Monto en micros",
  );

  return {
    productId,
    title,
    description,
    basePlanId,
    offerToken,
    formattedPrice,
    billingPeriod,
    priceCurrencyCode,
    priceAmountMicros,
  };
}

export function parsePlayPurchaseReceipt(value: unknown): PlayPurchaseReceipt {
  const fields = requireRecord(value, "Comprobante de Google Play");

  const purchaseToken = requireNonEmptyString(
    fields.purchaseToken,
    "Token de compra",
    4096,
  );
  const orderId = parseNullableString(fields.orderId, "ID de orden", 256);

  let products: string[] = [];
  if (fields.products !== undefined) {
    if (!Array.isArray(fields.products) || fields.products.length > 32) {
      throw new PlayBillingProtocolError("Lista de productos de compra inválida");
    }
    products = fields.products.map((item: unknown) =>
      requireNonEmptyString(item, "Producto de compra", 128),
    );
  }

  let productId: string;
  if (fields.productId !== undefined && fields.productId !== null) {
    productId = requireNonEmptyString(fields.productId, "ID de producto", 128);
    if (products.length === 0) {
      products = [productId];
    }
  } else {
    const firstProduct = products[0];
    if (firstProduct === undefined) {
      throw new PlayBillingProtocolError("ID de producto faltante en comprobante");
    }
    productId = firstProduct;
  }

  const purchaseState = normalizePurchaseState(fields.purchaseState);
  if (typeof fields.acknowledged !== "boolean") {
    throw new PlayBillingProtocolError("Estado acknowledged inválido");
  }

  return {
    purchaseToken,
    orderId,
    productId,
    products,
    purchaseState,
    acknowledged: fields.acknowledged,
  };
}

export function parsePlayActivePurchases(
  value: unknown,
): readonly PlayPurchaseReceipt[] {
  if (!Array.isArray(value) || value.length > 64) {
    throw new PlayBillingProtocolError("Lista de compras activas inválida");
  }
  return value.map((item: unknown) => parsePlayPurchaseReceipt(item));
}

export function parsePlayVerifyResult(value: unknown): PlayVerifyResult {
  const fields = requireRecord(value, "Resultado de verificación Google Play");

  const entitlement =
    fields.entitlement !== undefined && fields.entitlement !== null
      ? parseWanEntitlement(fields.entitlement)
      : null;

  const rawPending =
    typeof fields.pending === "boolean"
      ? fields.pending
      : fields.status === "pending";
  const status = normalizeVerifyStatus(fields.status, rawPending);
  const pending = rawPending || status === "pending";

  let verified: boolean;
  if (typeof fields.verified === "boolean") {
    verified = fields.verified;
  } else if (typeof fields.ok === "boolean") {
    verified = fields.ok && !pending;
  } else if (entitlement !== null) {
    verified = entitlement.wanEnabled;
  } else {
    verified = status === "active";
  }

  const acknowledged =
    typeof fields.acknowledged === "boolean" ? fields.acknowledged : verified;
  const message = parseNullableString(fields.message, "Mensaje de verificación", 512);

  return {
    verified,
    status,
    pending,
    acknowledged,
    entitlement,
    message,
  };
}

export function parsePlayRestoreResult(value: unknown): PlayRestoreResult {
  const fields = requireRecord(value, "Resultado de restauración Google Play");

  const entitlement =
    fields.entitlement !== undefined && fields.entitlement !== null
      ? parseWanEntitlement(fields.entitlement)
      : null;

  const restoredCount =
    fields.restoredCount !== undefined
      ? parseNonNegativeInteger(fields.restoredCount, "Cantidad restaurada")
      : entitlement?.wanEnabled
        ? 1
        : 0;
  const pendingCount =
    fields.pendingCount !== undefined
      ? parseNonNegativeInteger(fields.pendingCount, "Cantidad pendiente")
      : 0;

  let restored: boolean;
  if (typeof fields.restored === "boolean") {
    restored = fields.restored;
  } else if (entitlement !== null) {
    restored = entitlement.wanEnabled;
  } else {
    restored = restoredCount > 0;
  }

  const message = parseNullableString(fields.message, "Mensaje de restauración", 512);

  return {
    restored,
    restoredCount,
    pendingCount,
    entitlement,
    message,
  };
}

export function formatBillingPeriodLabel(billingPeriod: string): string {
  switch (billingPeriod.trim().toUpperCase()) {
    case "P1W":
      return "semana";
    case "P1M":
      return "mes";
    case "P3M":
      return "3 meses";
    case "P6M":
      return "6 meses";
    case "P1Y":
      return "año";
    default:
      return billingPeriod.trim() || "mes";
  }
}

async function postBillingJson(
  accessToken: string,
  path: string,
  body: Readonly<Record<string, unknown>>,
  apiBaseUrl: string,
  fetchImpl: WanFetch,
): Promise<unknown> {
  const baseUrl = normalizeBaseUrl(apiBaseUrl);
  const bearer = requireNonEmptyString(accessToken, "Token de acceso", 4096);
  const init: WanFetchInit = {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify(body),
  };

  const response = await fetchImpl(`${baseUrl}${path}`, init);
  const rawText = await response.text();
  const payload = parseJsonSafe(rawText);

  if (!response.ok) {
    const details = extractApiError(payload);
    if (
      response.status === 409 &&
      details.code === GOOGLE_PLAY_CONFLICT_CODE
    ) {
      throw new PlayPurchaseConflictError(
        details.message ??
          "Esta suscripción de Google Play ya está vinculada a otra cuenta de Zoomouse.",
      );
    }
    throw new PlayBillingApiError(
      response.status,
      details.code ?? `http_${response.status}`,
      details.message ??
        `No se pudo verificar la suscripción con el servidor (HTTP ${response.status}).`,
    );
  }

  return payload;
}

export async function verifyGooglePlayPurchase(
  accessToken: string,
  purchaseToken: string,
  productId: string = ZOOMOUSE_PRO_PRODUCT_ID,
  apiBaseUrl: string = DEFAULT_CLOUD_API_URL,
  fetchImpl: WanFetch = defaultFetch(),
): Promise<PlayVerifyResult> {
  const safeToken = requireNonEmptyString(
    purchaseToken,
    "Token de compra de Google Play",
    4096,
  );
  const safeProductId = requireNonEmptyString(
    productId,
    "ID de producto de Google Play",
    128,
  );

  const payload = await postBillingJson(
    accessToken,
    GOOGLE_PLAY_VERIFY_PATH,
    {
      purchaseToken: safeToken,
      productId: safeProductId,
      packageName: ZOOMOUSE_ANDROID_PACKAGE_NAME,
    },
    apiBaseUrl,
    fetchImpl,
  );

  return parsePlayVerifyResult(payload);
}

export async function restoreGooglePlayPurchases(
  accessToken: string,
  purchaseTokens: readonly string[],
  apiBaseUrl: string = DEFAULT_CLOUD_API_URL,
  fetchImpl: WanFetch = defaultFetch(),
): Promise<PlayRestoreResult> {
  const uniqueTokens: string[] = [];
  const seen = new Set<string>();
  for (const rawToken of purchaseTokens) {
    const trimmed = rawToken.trim();
    if (trimmed.length === 0 || trimmed.length > 4096 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    uniqueTokens.push(trimmed);
    if (uniqueTokens.length >= 32) {
      break;
    }
  }

  if (uniqueTokens.length === 0) {
    return {
      restored: false,
      restoredCount: 0,
      pendingCount: 0,
      entitlement: null,
      message: "No se encontraron suscripciones activas en Google Play para restaurar.",
    };
  }

  const payload = await postBillingJson(
    accessToken,
    GOOGLE_PLAY_RESTORE_PATH,
    {
      purchaseTokens: uniqueTokens,
      productId: ZOOMOUSE_PRO_PRODUCT_ID,
      packageName: ZOOMOUSE_ANDROID_PACKAGE_NAME,
    },
    apiBaseUrl,
    fetchImpl,
  );

  return parsePlayRestoreResult(payload);
}
