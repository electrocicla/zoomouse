import { AppError, BadRequestError } from "../types/errors.ts";
import type { FetchFn, GoogleTokenProvider } from "./google-auth.ts";

export const ANDROID_PUBLISHER_API_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3";

export type GooglePlaySubscriptionState =
  | "SUBSCRIPTION_STATE_UNSPECIFIED"
  | "SUBSCRIPTION_STATE_PENDING"
  | "SUBSCRIPTION_STATE_ACTIVE"
  | "SUBSCRIPTION_STATE_PAUSED"
  | "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"
  | "SUBSCRIPTION_STATE_ON_HOLD"
  | "SUBSCRIPTION_STATE_CANCELED"
  | "SUBSCRIPTION_STATE_EXPIRED"
  | "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED";

export type GooglePlayAcknowledgementState =
  | "ACKNOWLEDGEMENT_STATE_UNSPECIFIED"
  | "ACKNOWLEDGEMENT_STATE_PENDING"
  | "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";

export interface GooglePlayOfferDetails {
  readonly basePlanId?: string;
  readonly offerId?: string;
}

export interface GooglePlaySubscriptionLineItem {
  readonly productId: string;
  readonly expiryTime?: string;
  readonly offerDetails?: GooglePlayOfferDetails;
}

export interface GooglePlayExternalAccountIdentifiers {
  readonly externalAccountId?: string;
  readonly obfuscatedExternalAccountId?: string;
  readonly obfuscatedExternalProfileId?: string;
}

export interface GooglePlayCanceledStateContext {
  readonly userInitiatedCancellation?: Readonly<Record<string, unknown>>;
  readonly systemInitiatedCancellation?: Readonly<Record<string, unknown>>;
  readonly developerInitiatedCancellation?: Readonly<Record<string, unknown>>;
  readonly replacementCancellation?: Readonly<Record<string, unknown>>;
}

export interface GooglePlaySubscriptionPurchaseV2 {
  readonly kind?: string;
  readonly startTime?: string;
  readonly regionCode?: string;
  readonly subscriptionState: GooglePlaySubscriptionState;
  readonly latestOrderId?: string;
  readonly linkedPurchaseToken?: string;
  readonly acknowledgementState?: GooglePlayAcknowledgementState;
  readonly externalAccountIdentifiers?: GooglePlayExternalAccountIdentifiers;
  readonly lineItems?: readonly GooglePlaySubscriptionLineItem[];
  readonly canceledStateContext?: GooglePlayCanceledStateContext;
}

export interface GooglePlayClient {
  getSubscriptionV2(packageName: string, purchaseToken: string): Promise<GooglePlaySubscriptionPurchaseV2>;
  acknowledgeSubscription(
    packageName: string,
    productId: string,
    purchaseToken: string,
    developerPayload?: string
  ): Promise<void>;
}

const KNOWN_SUBSCRIPTION_STATES: ReadonlySet<string> = new Set<GooglePlaySubscriptionState>([
  "SUBSCRIPTION_STATE_UNSPECIFIED",
  "SUBSCRIPTION_STATE_PENDING",
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_PAUSED",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  "SUBSCRIPTION_STATE_ON_HOLD",
  "SUBSCRIPTION_STATE_CANCELED",
  "SUBSCRIPTION_STATE_EXPIRED",
  "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED"
]);

const KNOWN_ACK_STATES: ReadonlySet<string> = new Set<GooglePlayAcknowledgementState>([
  "ACKNOWLEDGEMENT_STATE_UNSPECIFIED",
  "ACKNOWLEDGEMENT_STATE_PENDING",
  "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
]);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLineItems(raw: unknown): readonly GooglePlaySubscriptionLineItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: GooglePlaySubscriptionLineItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.productId !== "string" || entry.productId.trim().length === 0) {
      continue;
    }
    const offerRaw = isRecord(entry.offerDetails) ? entry.offerDetails : undefined;
    const offerDetails: GooglePlayOfferDetails | undefined = offerRaw !== undefined
      ? {
          ...(typeof offerRaw.basePlanId === "string" ? { basePlanId: offerRaw.basePlanId } : {}),
          ...(typeof offerRaw.offerId === "string" ? { offerId: offerRaw.offerId } : {})
        }
      : undefined;
    items.push({
      productId: entry.productId,
      ...(typeof entry.expiryTime === "string" ? { expiryTime: entry.expiryTime } : {}),
      ...(offerDetails !== undefined ? { offerDetails } : {})
    });
  }
  return items;
}

function parseExternalAccountIdentifiers(raw: unknown): GooglePlayExternalAccountIdentifiers | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  return {
    ...(typeof raw.externalAccountId === "string" ? { externalAccountId: raw.externalAccountId } : {}),
    ...(typeof raw.obfuscatedExternalAccountId === "string"
      ? { obfuscatedExternalAccountId: raw.obfuscatedExternalAccountId }
      : {}),
    ...(typeof raw.obfuscatedExternalProfileId === "string"
      ? { obfuscatedExternalProfileId: raw.obfuscatedExternalProfileId }
      : {})
  };
}

function parseCanceledStateContext(raw: unknown): GooglePlayCanceledStateContext | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  return {
    ...(isRecord(raw.userInitiatedCancellation) ? { userInitiatedCancellation: raw.userInitiatedCancellation } : {}),
    ...(isRecord(raw.systemInitiatedCancellation)
      ? { systemInitiatedCancellation: raw.systemInitiatedCancellation }
      : {}),
    ...(isRecord(raw.developerInitiatedCancellation)
      ? { developerInitiatedCancellation: raw.developerInitiatedCancellation }
      : {}),
    ...(isRecord(raw.replacementCancellation) ? { replacementCancellation: raw.replacementCancellation } : {})
  };
}

export function parseSubscriptionPurchaseV2(raw: unknown): GooglePlaySubscriptionPurchaseV2 {
  if (!isRecord(raw)) {
    throw new AppError(502, "google_play_invalid_response", "Respuesta inválida de Google Play Subscriptions API.");
  }

  const rawState = typeof raw.subscriptionState === "string"
    ? raw.subscriptionState
    : "SUBSCRIPTION_STATE_UNSPECIFIED";
  const subscriptionState: GooglePlaySubscriptionState = KNOWN_SUBSCRIPTION_STATES.has(rawState)
    ? (rawState as GooglePlaySubscriptionState)
    : "SUBSCRIPTION_STATE_UNSPECIFIED";

  const rawAck = typeof raw.acknowledgementState === "string" ? raw.acknowledgementState : undefined;
  const acknowledgementState: GooglePlayAcknowledgementState | undefined =
    rawAck !== undefined && KNOWN_ACK_STATES.has(rawAck)
      ? (rawAck as GooglePlayAcknowledgementState)
      : undefined;

  const externalAccountIdentifiers = parseExternalAccountIdentifiers(raw.externalAccountIdentifiers);
  const canceledStateContext = parseCanceledStateContext(raw.canceledStateContext);
  const lineItems = parseLineItems(raw.lineItems);

  return {
    ...(typeof raw.kind === "string" ? { kind: raw.kind } : {}),
    ...(typeof raw.startTime === "string" ? { startTime: raw.startTime } : {}),
    ...(typeof raw.regionCode === "string" ? { regionCode: raw.regionCode } : {}),
    subscriptionState,
    ...(typeof raw.latestOrderId === "string" ? { latestOrderId: raw.latestOrderId } : {}),
    ...(typeof raw.linkedPurchaseToken === "string" ? { linkedPurchaseToken: raw.linkedPurchaseToken } : {}),
    ...(acknowledgementState !== undefined ? { acknowledgementState } : {}),
    ...(externalAccountIdentifiers !== undefined ? { externalAccountIdentifiers } : {}),
    ...(lineItems.length > 0 ? { lineItems } : {}),
    ...(canceledStateContext !== undefined ? { canceledStateContext } : {})
  };
}

export class HttpGooglePlayClient implements GooglePlayClient {
  private readonly tokenProvider: GoogleTokenProvider;
  private readonly fetchImpl: FetchFn;
  private readonly apiBaseUrl: string;

  public constructor(
    tokenProvider: GoogleTokenProvider,
    fetchImpl: FetchFn = fetch,
    apiBaseUrl: string = ANDROID_PUBLISHER_API_BASE
  ) {
    this.tokenProvider = tokenProvider;
    this.fetchImpl = fetchImpl;
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, "");
  }

  public async getSubscriptionV2(
    packageName: string,
    purchaseToken: string
  ): Promise<GooglePlaySubscriptionPurchaseV2> {
    const accessToken = await this.tokenProvider.getAccessToken();
    const url =
      `${this.apiBaseUrl}/applications/${encodeURIComponent(packageName)}` +
      `/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;

    const response = await this.fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json"
      }
    });

    if (response.status === 404 || response.status === 410) {
      throw new BadRequestError(
        "purchase_not_found",
        "No se encontró la suscripción en Google Play."
      );
    }
    if (response.status === 400) {
      throw new BadRequestError(
        "invalid_purchase_token",
        "El token de compra de Google Play no es válido."
      );
    }
    if (!response.ok) {
      throw new AppError(
        502,
        "google_play_api_error",
        `Error al consultar Google Play Developer API (HTTP ${response.status}).`
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new AppError(502, "google_play_invalid_response", "No se pudo interpretar la respuesta de Google Play.");
    }
    return parseSubscriptionPurchaseV2(parsed);
  }

  public async acknowledgeSubscription(
    packageName: string,
    productId: string,
    purchaseToken: string,
    developerPayload?: string
  ): Promise<void> {
    const accessToken = await this.tokenProvider.getAccessToken();
    const url =
      `${this.apiBaseUrl}/applications/${encodeURIComponent(packageName)}` +
      `/purchases/subscriptions/${encodeURIComponent(productId)}` +
      `/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(
        developerPayload !== undefined ? { developerPayload } : {}
      )
    });

    if (!response.ok) {
      throw new AppError(
        502,
        "google_play_acknowledge_failed",
        `No se pudo confirmar (acknowledge) la suscripción en Google Play (HTTP ${response.status}).`
      );
    }
  }
}
