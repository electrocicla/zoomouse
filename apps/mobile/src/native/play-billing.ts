import { Linking, NativeModules, Platform } from "react-native";
import {
  ZOOMOUSE_ANDROID_PACKAGE_NAME,
  ZOOMOUSE_PRO_PRODUCT_ID,
  parsePlayActivePurchases,
  parsePlayProOffer,
  parsePlayPurchaseReceipt,
  type PlayProOffer,
  type PlayPurchaseReceipt,
} from "../domain/play-billing";

export type PlayBillingErrorCode =
  | "PLAY_BILLING_UNAVAILABLE"
  | "PLAY_BILLING_CANCELED"
  | "PLAY_BILLING_ALREADY_OWNED"
  | "PLAY_BILLING_PRODUCT_NOT_FOUND"
  | "PLAY_BILLING_OFFER_NOT_FOUND"
  | "PLAY_BILLING_NO_ACTIVITY"
  | "PLAY_BILLING_FLOW_IN_PROGRESS"
  | "PLAY_BILLING_PURCHASE_FAILED"
  | "PLAY_BILLING_QUERY_FAILED"
  | "PLAY_BILLING_MANAGE_FAILED";

interface PlayBillingNativePort {
  queryProOffer(productId: string): Promise<unknown>;
  launchProSubscription(
    productId: string,
    offerToken: string,
    obfuscatedAccountId: string,
  ): Promise<unknown>;
  queryActivePurchases(): Promise<unknown>;
  openManageSubscriptions(productId: string): Promise<unknown>;
}

export class PlayBillingNativeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PlayBillingNativeError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveNativePort(): PlayBillingNativePort | null {
  if (Platform.OS !== "android") return null;
  const candidate: unknown = NativeModules.ZoomousePlayBilling;
  if (!isRecord(candidate)) return null;
  if (
    typeof candidate.queryProOffer !== "function" ||
    typeof candidate.launchProSubscription !== "function" ||
    typeof candidate.queryActivePurchases !== "function" ||
    typeof candidate.openManageSubscriptions !== "function"
  ) {
    return null;
  }
  return candidate as unknown as PlayBillingNativePort;
}

function requireNativePort(): PlayBillingNativePort {
  const port = resolveNativePort();
  if (port === null) {
    throw new PlayBillingNativeError(
      "PLAY_BILLING_UNAVAILABLE",
      "Google Play Billing no está disponible en esta compilación o dispositivo.",
    );
  }
  return port;
}

function normalizeNativeError(
  cause: unknown,
  fallbackCode: PlayBillingErrorCode,
  fallbackMessage: string,
): PlayBillingNativeError {
  if (cause instanceof PlayBillingNativeError) {
    return cause;
  }
  let code: string = fallbackCode;
  let message = fallbackMessage;
  if (isRecord(cause)) {
    if (typeof cause.code === "string" && cause.code.trim().length > 0) {
      code = cause.code.trim();
    }
    if (typeof cause.message === "string" && cause.message.trim().length > 0) {
      message = cause.message.trim();
    }
  } else if (cause instanceof Error && cause.message.trim().length > 0) {
    message = cause.message.trim();
  }
  return new PlayBillingNativeError(code, message);
}

export function isPlayBillingAvailable(): boolean {
  return resolveNativePort() !== null;
}

export function isPlayBillingCanceledError(cause: unknown): boolean {
  return (
    cause instanceof PlayBillingNativeError &&
    cause.code === "PLAY_BILLING_CANCELED"
  );
}

export function isPlayBillingAlreadyOwnedError(cause: unknown): boolean {
  return (
    cause instanceof PlayBillingNativeError &&
    cause.code === "PLAY_BILLING_ALREADY_OWNED"
  );
}

export function isPlayBillingUnavailableError(cause: unknown): boolean {
  return (
    cause instanceof PlayBillingNativeError &&
    (cause.code === "PLAY_BILLING_UNAVAILABLE" ||
      cause.code === "PLAY_BILLING_PRODUCT_NOT_FOUND" ||
      cause.code === "PLAY_BILLING_OFFER_NOT_FOUND")
  );
}

export async function queryProOffer(
  productId: string = ZOOMOUSE_PRO_PRODUCT_ID,
): Promise<PlayProOffer> {
  const port = requireNativePort();
  try {
    const raw = await port.queryProOffer(productId);
    return parsePlayProOffer(raw);
  } catch (cause: unknown) {
    throw normalizeNativeError(
      cause,
      "PLAY_BILLING_QUERY_FAILED",
      "No se pudo obtener el precio localizado desde Google Play.",
    );
  }
}

export async function launchProSubscription(
  productId: string,
  offerToken: string,
  obfuscatedAccountId: string,
): Promise<PlayPurchaseReceipt> {
  const port = requireNativePort();
  try {
    const raw = await port.launchProSubscription(
      productId,
      offerToken,
      obfuscatedAccountId,
    );
    return parsePlayPurchaseReceipt(raw);
  } catch (cause: unknown) {
    throw normalizeNativeError(
      cause,
      "PLAY_BILLING_PURCHASE_FAILED",
      "No se pudo completar la suscripción en Google Play.",
    );
  }
}

export async function queryActivePurchases(): Promise<
  readonly PlayPurchaseReceipt[]
> {
  const port = requireNativePort();
  try {
    const raw = await port.queryActivePurchases();
    return parsePlayActivePurchases(raw);
  } catch (cause: unknown) {
    throw normalizeNativeError(
      cause,
      "PLAY_BILLING_QUERY_FAILED",
      "No se pudieron consultar tus compras activas en Google Play.",
    );
  }
}

export function buildManageSubscriptionsUrl(
  productId: string = ZOOMOUSE_PRO_PRODUCT_ID,
): string {
  const safeSku = encodeURIComponent(productId.trim() || ZOOMOUSE_PRO_PRODUCT_ID);
  const safePkg = encodeURIComponent(ZOOMOUSE_ANDROID_PACKAGE_NAME);
  return `https://play.google.com/store/account/subscriptions?sku=${safeSku}&package=${safePkg}`;
}

export async function openManageSubscriptions(
  productId: string = ZOOMOUSE_PRO_PRODUCT_ID,
): Promise<void> {
  const port = resolveNativePort();
  if (port !== null) {
    try {
      await port.openManageSubscriptions(productId);
      return;
    } catch (cause: unknown) {
      throw normalizeNativeError(
        cause,
        "PLAY_BILLING_MANAGE_FAILED",
        "No se pudo abrir la gestión de suscripciones en Google Play.",
      );
    }
  }
  await Linking.openURL(buildManageSubscriptionsUrl(productId));
}
