import type { EntitlementSnapshot, PlanTier, SubscriptionState } from "@zoomouse/wan-protocol";
import { generatePrefixedId, sha256Hex } from "../crypto/password.ts";
import type { CloudRepository, StoredPlayPurchase } from "../repositories/d1-repository.ts";
import type { ClockFn } from "../types/env.ts";
import { BadRequestError, ConflictError } from "../types/errors.ts";
import type {
  GooglePlayClient,
  GooglePlaySubscriptionLineItem,
  GooglePlaySubscriptionPurchaseV2
} from "./google-play-client.ts";

export const DEFAULT_GOOGLE_PLAY_PACKAGE_NAME = "com.zoomouse.mobile";
export const DEFAULT_GOOGLE_PLAY_PRODUCT_ID = "zoomouse_pro";

const RTDN_SUBSCRIPTION_REVOKED = 12;

export interface VerifyGooglePlayPurchaseInput {
  readonly accountId: string;
  readonly purchaseToken: string;
  readonly productId: string;
}

export interface VerifyGooglePlayPurchaseResult {
  readonly entitlement: EntitlementSnapshot;
  readonly acknowledged: boolean;
  readonly orderId: string | null;
}

export interface RestoreGooglePlayPurchasesInput {
  readonly accountId: string;
  readonly purchaseTokens: readonly string[];
}

export interface RestorePurchaseConflict {
  readonly tokenHashPrefix: string;
  readonly reason: "owned_by_another_account";
}

export interface RestoreGooglePlayPurchasesResult {
  readonly entitlement: EntitlementSnapshot;
  readonly restoredCount: number;
  readonly conflicts: readonly RestorePurchaseConflict[];
}

export interface PubSubPushMessage {
  readonly data: string;
  readonly messageId: string;
  readonly publishTime?: string | undefined;
}

export interface PubSubPushEnvelope {
  readonly message: PubSubPushMessage;
  readonly subscription?: string | undefined;
}

export interface RtdnHandlingResult {
  readonly ok: true;
  readonly deduplicated?: boolean;
}

export interface GooglePlayBillingServiceOptions {
  readonly repo: CloudRepository;
  readonly playClient: GooglePlayClient;
  readonly packageName: string;
  readonly expectedProductId: string;
  readonly defaultBasePlanId?: string;
  readonly now?: ClockFn;
  readonly onEntitlementRevoked?: (accountId: string, reason: string) => Promise<void>;
}

interface DecodedRtdnPayload {
  readonly version?: string;
  readonly packageName?: string;
  readonly eventTimeMillis?: string;
  readonly subscriptionNotification?: {
    readonly version?: string;
    readonly notificationType?: number;
    readonly purchaseToken?: string;
    readonly subscriptionId?: string;
  };
  readonly testNotification?: {
    readonly version?: string;
  };
}

interface MappedSubscription {
  readonly plan: PlanTier;
  readonly state: SubscriptionState;
  readonly eligibleForAcknowledgement: boolean;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseIsoTimestampMs(value: string | undefined): number {
  if (value === undefined || value.trim().length === 0) {
    return 0;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function selectMatchingLineItem(
  purchase: GooglePlaySubscriptionPurchaseV2,
  expectedProductId: string
): GooglePlaySubscriptionLineItem | null {
  const items = purchase.lineItems;
  if (items === undefined || items.length === 0) {
    return null;
  }
  for (const item of items) {
    if (item.productId === expectedProductId) {
      return item;
    }
  }
  return null;
}

export function mapGooglePlaySubscriptionState(
  purchase: GooglePlaySubscriptionPurchaseV2,
  expiryTimeMs: number,
  nowMs: number,
  rtdnNotificationType?: number
): MappedSubscription {
  switch (purchase.subscriptionState) {
    case "SUBSCRIPTION_STATE_ACTIVE":
      return { plan: "pro", state: "active", eligibleForAcknowledgement: true };
    case "SUBSCRIPTION_STATE_IN_GRACE_PERIOD":
      return { plan: "pro", state: "grace", eligibleForAcknowledgement: true };
    case "SUBSCRIPTION_STATE_CANCELED":
      if (expiryTimeMs > nowMs) {
        return { plan: "pro", state: "canceled-unexpired", eligibleForAcknowledgement: true };
      }
      if (
        rtdnNotificationType === RTDN_SUBSCRIPTION_REVOKED ||
        purchase.canceledStateContext?.developerInitiatedCancellation !== undefined ||
        purchase.canceledStateContext?.replacementCancellation !== undefined
      ) {
        return { plan: "free", state: "revoked", eligibleForAcknowledgement: false };
      }
      return { plan: "free", state: "expired", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_ON_HOLD":
      return { plan: "free", state: "hold", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_PAUSED":
      return { plan: "free", state: "paused", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_PENDING":
      return { plan: "free", state: "pending", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_EXPIRED":
      if (rtdnNotificationType === RTDN_SUBSCRIPTION_REVOKED) {
        return { plan: "free", state: "revoked", eligibleForAcknowledgement: false };
      }
      return { plan: "free", state: "expired", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED":
      return { plan: "free", state: "revoked", eligibleForAcknowledgement: false };
    case "SUBSCRIPTION_STATE_UNSPECIFIED":
    default:
      if (rtdnNotificationType === RTDN_SUBSCRIPTION_REVOKED) {
        return { plan: "free", state: "revoked", eligibleForAcknowledgement: false };
      }
      return { plan: "free", state: "unknown", eligibleForAcknowledgement: false };
  }
}

function decodeBase64Json(base64Data: string): DecodedRtdnPayload {
  const normalized = base64Data.replace(/-/g, "+").replace(/_/g, "/").trim();
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  let jsonText: string;
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    jsonText = new TextDecoder().decode(bytes);
  } catch {
    throw new BadRequestError("invalid_rtdn_data", "No se pudo decodificar message.data en Base64.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new BadRequestError("invalid_rtdn_json", "message.data no contiene un JSON válido.");
  }

  if (!isRecord(parsed)) {
    throw new BadRequestError("invalid_rtdn_json", "Payload RTDN inválido.");
  }

  const subRaw = isRecord(parsed.subscriptionNotification) ? parsed.subscriptionNotification : undefined;
  const testRaw = isRecord(parsed.testNotification) ? parsed.testNotification : undefined;

  return {
    ...(typeof parsed.version === "string" ? { version: parsed.version } : {}),
    ...(typeof parsed.packageName === "string" ? { packageName: parsed.packageName } : {}),
    ...(typeof parsed.eventTimeMillis === "string" ? { eventTimeMillis: parsed.eventTimeMillis } : {}),
    ...(subRaw !== undefined
      ? {
          subscriptionNotification: {
            ...(typeof subRaw.version === "string" ? { version: subRaw.version } : {}),
            ...(typeof subRaw.notificationType === "number" && Number.isInteger(subRaw.notificationType)
              ? { notificationType: subRaw.notificationType }
              : {}),
            ...(typeof subRaw.purchaseToken === "string" ? { purchaseToken: subRaw.purchaseToken } : {}),
            ...(typeof subRaw.subscriptionId === "string" ? { subscriptionId: subRaw.subscriptionId } : {})
          }
        }
      : {}),
    ...(testRaw !== undefined
      ? {
          testNotification: {
            ...(typeof testRaw.version === "string" ? { version: testRaw.version } : {})
          }
        }
      : {})
  };
}

export class GooglePlayBillingService {
  private readonly repo: CloudRepository;
  private readonly playClient: GooglePlayClient;
  private readonly packageName: string;
  private readonly expectedProductId: string;
  private readonly defaultBasePlanId: string | null;
  private readonly now: ClockFn;
  private readonly onEntitlementRevoked: ((accountId: string, reason: string) => Promise<void>) | undefined;

  public constructor(options: GooglePlayBillingServiceOptions) {
    this.repo = options.repo;
    this.playClient = options.playClient;
    this.packageName = options.packageName;
    this.expectedProductId = options.expectedProductId;
    this.defaultBasePlanId = options.defaultBasePlanId ?? null;
    this.now = options.now ?? (() => Date.now());
    this.onEntitlementRevoked = options.onEntitlementRevoked;
  }

  public async verifyPurchase(input: VerifyGooglePlayPurchaseInput): Promise<VerifyGooglePlayPurchaseResult> {
    if (input.productId !== this.expectedProductId) {
      throw new BadRequestError(
        "invalid_product_id",
        `Producto no soportado. Se esperaba ${this.expectedProductId}.`
      );
    }

    const tokenHash = await sha256Hex(input.purchaseToken);
    const existing = await this.repo.findPlayPurchaseByTokenHash(tokenHash);
    if (existing !== null && existing.accountId !== input.accountId) {
      throw new ConflictError(
        "purchase_owned_by_another_account",
        "Esta suscripción de Google Play ya está asociada a otra cuenta de Zoomouse."
      );
    }

    const purchase = await this.playClient.getSubscriptionV2(this.packageName, input.purchaseToken);
    const lineItems = purchase.lineItems;
    const matchedItem = selectMatchingLineItem(purchase, this.expectedProductId);
    if (lineItems !== undefined && lineItems.length > 0 && matchedItem === null) {
      throw new BadRequestError(
        "product_mismatch",
        "La compra verificada en Google Play no corresponde a Zoomouse Pro."
      );
    }

    const linkedPurchaseTokenHash = purchase.linkedPurchaseToken !== undefined && purchase.linkedPurchaseToken.length > 0
      ? await sha256Hex(purchase.linkedPurchaseToken)
      : null;
    if (linkedPurchaseTokenHash !== null) {
      const linkedExisting = await this.repo.findPlayPurchaseByTokenHash(linkedPurchaseTokenHash);
      if (linkedExisting !== null && linkedExisting.accountId !== input.accountId) {
        throw new ConflictError(
          "purchase_owned_by_another_account",
          "La suscripción vinculada de Google Play pertenece a otra cuenta de Zoomouse."
        );
      }
    }

    const nowMs = this.now();
    const expiryTimeMs = parseIsoTimestampMs(matchedItem?.expiryTime);
    const mapped = mapGooglePlaySubscriptionState(purchase, expiryTimeMs, nowMs);
    const alreadyAcknowledged = purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
      || existing?.acknowledged === true;

    const storedRecord: StoredPlayPurchase = {
      purchaseTokenHash: tokenHash,
      accountId: input.accountId,
      packageName: this.packageName,
      productId: this.expectedProductId,
      basePlanId: matchedItem?.offerDetails?.basePlanId ?? existing?.basePlanId ?? this.defaultBasePlanId,
      linkedPurchaseTokenHash,
      subscriptionState: purchase.subscriptionState,
      acknowledged: alreadyAcknowledged,
      expiryTimeMs,
      latestOrderId: purchase.latestOrderId ?? existing?.latestOrderId ?? null,
      obfuscatedAccountId: purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId
        ?? existing?.obfuscatedAccountId
        ?? null,
      updatedAtMs: nowMs
    };

    // Persist play_purchases and entitlements in D1 BEFORE acknowledging in Google Play.
    await this.repo.upsertPlayPurchase(storedRecord);
    const entitlement = await this.repo.upsertEntitlement(
      {
        accountId: input.accountId,
        plan: mapped.plan,
        state: mapped.state,
        provider: "google_play",
        externalSubscriptionId: purchase.latestOrderId ?? tokenHash,
        verifiedAtMs: nowMs,
        expiresAtMs: expiryTimeMs,
        updatedAtMs: nowMs
      },
      nowMs
    );

    let acknowledged = alreadyAcknowledged;
    if (
      purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING" &&
      mapped.eligibleForAcknowledgement
    ) {
      await this.playClient.acknowledgeSubscription(
        this.packageName,
        this.expectedProductId,
        input.purchaseToken
      );
      await this.repo.markPlayPurchaseAcknowledged(tokenHash, this.now());
      acknowledged = true;
    }

    if (!entitlement.wanEnabled && this.onEntitlementRevoked !== undefined) {
      await this.onEntitlementRevoked(input.accountId, "google_play_subscription_inactive");
    }

    return {
      entitlement,
      acknowledged,
      orderId: storedRecord.latestOrderId
    };
  }

  public async restorePurchases(
    input: RestoreGooglePlayPurchasesInput
  ): Promise<RestoreGooglePlayPurchasesResult> {
    const seen = new Set<string>();
    const uniqueTokens: string[] = [];
    for (const token of input.purchaseTokens) {
      const trimmed = token.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        uniqueTokens.push(trimmed);
      }
    }

    const conflicts: RestorePurchaseConflict[] = [];
    let restoredCount = 0;

    for (const token of uniqueTokens) {
      try {
        await this.verifyPurchase({
          accountId: input.accountId,
          purchaseToken: token,
          productId: this.expectedProductId
        });
        restoredCount += 1;
      } catch (err: unknown) {
        if (err instanceof ConflictError && err.code === "purchase_owned_by_another_account") {
          const tokenHash = await sha256Hex(token);
          conflicts.push({
            tokenHashPrefix: tokenHash.slice(0, 12),
            reason: "owned_by_another_account"
          });
          continue;
        }
        throw err;
      }
    }

    const nowMs = this.now();
    const existingEntitlement = await this.repo.getEntitlement(input.accountId, nowMs);
    const entitlement = existingEntitlement ?? await this.repo.upsertEntitlement(
      {
        accountId: input.accountId,
        plan: "free",
        state: "expired",
        provider: "none",
        externalSubscriptionId: null,
        verifiedAtMs: nowMs,
        expiresAtMs: 0,
        updatedAtMs: nowMs
      },
      nowMs
    );

    return {
      entitlement,
      restoredCount,
      conflicts
    };
  }

  public async handleRtdnNotification(envelope: PubSubPushEnvelope): Promise<RtdnHandlingResult> {
    const messageId = envelope.message.messageId;
    const existingEvent = await this.repo.findPlayRtdnEventByMessageId(messageId);
    if (existingEvent !== null) {
      return { ok: true, deduplicated: true };
    }

    const decoded = decodeBase64Json(envelope.message.data);
    const nowMs = this.now();

    if (decoded.testNotification !== undefined && decoded.subscriptionNotification === undefined) {
      const inserted = await this.repo.insertPlayRtdnEvent({
        eventId: generatePrefixedId("rtdn"),
        messageId,
        notificationType: 0,
        purchaseTokenHash: null,
        receivedAtMs: nowMs,
        processedAtMs: nowMs,
        status: "processed_test"
      });
      return inserted ? { ok: true } : { ok: true, deduplicated: true };
    }

    const subNotif = decoded.subscriptionNotification;
    if (
      subNotif === undefined ||
      typeof subNotif.purchaseToken !== "string" ||
      subNotif.purchaseToken.trim().length === 0
    ) {
      await this.repo.insertPlayRtdnEvent({
        eventId: generatePrefixedId("rtdn"),
        messageId,
        notificationType: subNotif?.notificationType ?? -1,
        purchaseTokenHash: null,
        receivedAtMs: nowMs,
        processedAtMs: nowMs,
        status: "ignored_non_subscription"
      });
      return { ok: true };
    }

    const notificationType = subNotif.notificationType ?? -1;
    const purchaseToken = subNotif.purchaseToken.trim();
    const tokenHash = await sha256Hex(purchaseToken);
    const inserted = await this.repo.insertPlayRtdnEvent({
      eventId: generatePrefixedId("rtdn"),
      messageId,
      notificationType,
      purchaseTokenHash: tokenHash,
      receivedAtMs: nowMs,
      processedAtMs: null,
      status: "received"
    });
    if (!inserted) {
      return { ok: true, deduplicated: true };
    }

    const targetPackageName = decoded.packageName !== undefined && decoded.packageName.trim().length > 0
      ? decoded.packageName.trim()
      : this.packageName;

    // Always re-fetch authoritative state from Google Play Developer API; never trust RTDN payload alone.
    const purchase = await this.playClient.getSubscriptionV2(targetPackageName, purchaseToken);
    const linkedPurchaseTokenHash = purchase.linkedPurchaseToken !== undefined && purchase.linkedPurchaseToken.length > 0
      ? await sha256Hex(purchase.linkedPurchaseToken)
      : null;

    const existingPurchase = await this.repo.findPlayPurchaseByTokenHash(tokenHash);
    let accountId = existingPurchase?.accountId ?? null;

    if (accountId === null && linkedPurchaseTokenHash !== null) {
      const linkedPurchase = await this.repo.findPlayPurchaseByTokenHash(linkedPurchaseTokenHash);
      accountId = linkedPurchase?.accountId ?? null;
    }

    if (accountId === null) {
      const obfuscatedId = purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId?.trim() ?? "";
      if (obfuscatedId.length > 0) {
        const user = await this.repo.findUserById(obfuscatedId);
        if (user !== null) {
          accountId = user.id;
        }
      }
    }

    if (accountId === null) {
      await this.repo.updatePlayRtdnEventStatus(messageId, "ignored_unlinked", this.now());
      return { ok: true };
    }

    const matchedItem = selectMatchingLineItem(purchase, this.expectedProductId) ?? purchase.lineItems?.[0] ?? null;
    const productId = matchedItem?.productId ?? subNotif.subscriptionId ?? this.expectedProductId;
    const expiryTimeMs = parseIsoTimestampMs(matchedItem?.expiryTime);
    const processedAtMs = this.now();
    const mapped = mapGooglePlaySubscriptionState(purchase, expiryTimeMs, processedAtMs, notificationType);
    const acknowledged = purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
      || existingPurchase?.acknowledged === true;

    await this.repo.upsertPlayPurchase({
      purchaseTokenHash: tokenHash,
      accountId,
      packageName: targetPackageName,
      productId,
      basePlanId: matchedItem?.offerDetails?.basePlanId ?? existingPurchase?.basePlanId ?? this.defaultBasePlanId,
      linkedPurchaseTokenHash,
      subscriptionState: purchase.subscriptionState,
      acknowledged,
      expiryTimeMs,
      latestOrderId: purchase.latestOrderId ?? existingPurchase?.latestOrderId ?? null,
      obfuscatedAccountId: purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId
        ?? existingPurchase?.obfuscatedAccountId
        ?? null,
      updatedAtMs: processedAtMs
    });

    const entitlement = await this.repo.upsertEntitlement(
      {
        accountId,
        plan: mapped.plan,
        state: mapped.state,
        provider: "google_play",
        externalSubscriptionId: purchase.latestOrderId ?? tokenHash,
        verifiedAtMs: processedAtMs,
        expiresAtMs: expiryTimeMs,
        updatedAtMs: processedAtMs
      },
      processedAtMs
    );

    if (!entitlement.wanEnabled && this.onEntitlementRevoked !== undefined) {
      await this.onEntitlementRevoked(accountId, "google_play_rtdn_inactive");
    }

    await this.repo.updatePlayRtdnEventStatus(messageId, "processed", processedAtMs);
    return { ok: true };
  }
}
