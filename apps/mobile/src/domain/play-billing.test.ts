import { describe, expect, it } from "vitest";
import {
  GOOGLE_PLAY_CONFLICT_CODE,
  GOOGLE_PLAY_RESTORE_PATH,
  GOOGLE_PLAY_VERIFY_PATH,
  PlayBillingApiError,
  PlayBillingProtocolError,
  PlayPurchaseConflictError,
  ZOOMOUSE_ANDROID_PACKAGE_NAME,
  ZOOMOUSE_PRO_BASE_PLAN_ID,
  ZOOMOUSE_PRO_PRODUCT_ID,
  formatBillingPeriodLabel,
  parsePlayActivePurchases,
  parsePlayProOffer,
  parsePlayPurchaseReceipt,
  parsePlayRestoreResult,
  parsePlayVerifyResult,
  restoreGooglePlayPurchases,
  verifyGooglePlayPurchase,
} from "./play-billing";
import {
  DEFAULT_CLOUD_API_URL,
  type WanFetch,
  type WanFetchInit,
  type WanFetchResponse,
} from "./wan-client";

interface RecordedCall {
  readonly url: string;
  readonly init: WanFetchInit;
}

function createMockFetch(
  handler: (
    url: string,
    init: WanFetchInit,
  ) => Readonly<{ status: number; body: unknown }>,
): Readonly<{ fetchImpl: WanFetch; calls: RecordedCall[] }> {
  const calls: RecordedCall[] = [];
  const fetchImpl: WanFetch = async (url, init): Promise<WanFetchResponse> => {
    calls.push({ url, init });
    const result = handler(url, init);
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () =>
        result.body === undefined ? "" : JSON.stringify(result.body),
    };
  };
  return { fetchImpl, calls };
}

describe("Google Play Billing domain parsers", () => {
  it("parses localized PlayProOffer payload strictly", () => {
    const offer = parsePlayProOffer({
      productId: ZOOMOUSE_PRO_PRODUCT_ID,
      title: "Zoomouse Pro (Zoomouse)",
      description: "Controla tu PC desde Internet 4G/5G.",
      basePlanId: ZOOMOUSE_PRO_BASE_PLAN_ID,
      offerToken: "offer_tok_clp_monthly_01",
      formattedPrice: "CLP$3.990",
      billingPeriod: "P1M",
      priceCurrencyCode: "CLP",
      priceAmountMicros: 3990000000,
    });

    expect(offer.productId).toBe("zoomouse_pro");
    expect(offer.basePlanId).toBe("monthly");
    expect(offer.formattedPrice).toBe("CLP$3.990");
    expect(offer.priceCurrencyCode).toBe("CLP");
    expect(offer.priceAmountMicros).toBe(3990000000);
    expect(formatBillingPeriodLabel(offer.billingPeriod)).toBe("mes");
  });

  it("rejects malformed PlayProOffer payloads", () => {
    expect(() => parsePlayProOffer(null)).toThrow(PlayBillingProtocolError);
    expect(() =>
      parsePlayProOffer({
        productId: "zoomouse_pro",
        title: "Zoomouse Pro",
        basePlanId: "monthly",
        offerToken: "",
        formattedPrice: "$4.99",
        billingPeriod: "P1M",
        priceCurrencyCode: "USD",
        priceAmountMicros: 4990000,
      }),
    ).toThrow(PlayBillingProtocolError);
    expect(() =>
      parsePlayProOffer({
        productId: "zoomouse_pro",
        title: "Zoomouse Pro",
        basePlanId: "monthly",
        offerToken: "tok_1",
        formattedPrice: "$4.99",
        billingPeriod: "P1M",
        priceCurrencyCode: "USD",
        priceAmountMicros: -100,
      }),
    ).toThrow(PlayBillingProtocolError);
  });

  it("parses purchase receipts from launch flow and active purchases list", () => {
    const single = parsePlayPurchaseReceipt({
      purchaseToken: "gp_tok_abc123",
      orderId: "GPA.1234-5678-9012-34567",
      productId: ZOOMOUSE_PRO_PRODUCT_ID,
      purchaseState: "purchased",
      acknowledged: false,
    });
    expect(single.purchaseToken).toBe("gp_tok_abc123");
    expect(single.products).toEqual(["zoomouse_pro"]);
    expect(single.purchaseState).toBe("purchased");
    expect(single.acknowledged).toBe(false);

    const activeList = parsePlayActivePurchases([
      {
        purchaseToken: "gp_tok_pending_99",
        orderId: null,
        products: [ZOOMOUSE_PRO_PRODUCT_ID],
        purchaseState: "pending",
        acknowledged: false,
      },
    ]);
    expect(activeList).toHaveLength(1);
    expect(activeList[0]?.productId).toBe("zoomouse_pro");
    expect(activeList[0]?.orderId).toBeNull();
    expect(activeList[0]?.purchaseState).toBe("pending");
  });

  it("rejects malformed purchase receipts", () => {
    expect(() => parsePlayPurchaseReceipt({})).toThrow(PlayBillingProtocolError);
    expect(() =>
      parsePlayPurchaseReceipt({
        purchaseToken: "gp_tok_1",
        productId: "zoomouse_pro",
        purchaseState: "bogus",
        acknowledged: true,
      }),
    ).toThrow(PlayBillingProtocolError);
    expect(() => parsePlayActivePurchases("not-an-array")).toThrow(
      PlayBillingProtocolError,
    );
  });

  it("parses verify and restore results including pending state", () => {
    const pendingVerify = parsePlayVerifyResult({
      verified: false,
      status: "pending",
      pending: true,
      acknowledged: false,
      entitlement: null,
      message: "Pago pendiente en Google Play.",
    });
    expect(pendingVerify.verified).toBe(false);
    expect(pendingVerify.pending).toBe(true);
    expect(pendingVerify.status).toBe("pending");

    const restore = parsePlayRestoreResult({
      restored: true,
      restoredCount: 1,
      pendingCount: 0,
      entitlement: {
        plan: "pro",
        status: "active",
        wanEnabled: true,
        currentPeriodEndMs: 1800000000000,
        maxHostDevices: 5,
      },
    });
    expect(restore.restored).toBe(true);
    expect(restore.entitlement?.wanEnabled).toBe(true);
  });
});

describe("Google Play Billing cloud verification and restore", () => {
  it("verifies a purchase via POST /api/billing/google-play/verify", async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: {
        verified: true,
        status: "active",
        pending: false,
        acknowledged: true,
        entitlement: {
          plan: "pro",
          status: "active",
          wanEnabled: true,
          currentPeriodEndMs: 1805000000000,
          maxHostDevices: 5,
        },
      },
    }));

    const result = await verifyGooglePlayPurchase(
      "tok_user_1",
      "gp_purchase_tok_001",
      ZOOMOUSE_PRO_PRODUCT_ID,
      DEFAULT_CLOUD_API_URL,
      fetchImpl,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      `${DEFAULT_CLOUD_API_URL}${GOOGLE_PLAY_VERIFY_PATH}`,
    );
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers.Authorization).toBe("Bearer tok_user_1");
    expect(JSON.parse(calls[0]?.init.body ?? "{}")).toEqual({
      purchaseToken: "gp_purchase_tok_001",
      productId: ZOOMOUSE_PRO_PRODUCT_ID,
      packageName: ZOOMOUSE_ANDROID_PACKAGE_NAME,
    });
    expect(result.verified).toBe(true);
    expect(result.acknowledged).toBe(true);
    expect(result.entitlement?.wanEnabled).toBe(true);
  });

  it("throws PlayPurchaseConflictError on HTTP 409 purchase_owned_by_another_account", async () => {
    const { fetchImpl } = createMockFetch(() => ({
      status: 409,
      body: {
        code: GOOGLE_PLAY_CONFLICT_CODE,
        message: "This Google Play purchase is already linked to another Zoomouse account.",
      },
    }));

    let caught: unknown = null;
    try {
      await verifyGooglePlayPurchase(
        "tok_user_2",
        "gp_shared_tok_409",
        ZOOMOUSE_PRO_PRODUCT_ID,
        DEFAULT_CLOUD_API_URL,
        fetchImpl,
      );
    } catch (cause: unknown) {
      caught = cause;
    }

    expect(caught).toBeInstanceOf(PlayPurchaseConflictError);
    if (caught instanceof PlayPurchaseConflictError) {
      expect(caught.status).toBe(409);
      expect(caught.code).toBe(GOOGLE_PLAY_CONFLICT_CODE);
    }
  });

  it("throws PlayBillingApiError on unexpected HTTP errors", async () => {
    const { fetchImpl } = createMockFetch(() => ({
      status: 502,
      body: { code: "google_play_upstream_error", message: "Play Developer API unavailable" },
    }));

    await expect(
      verifyGooglePlayPurchase(
        "tok_user_1",
        "gp_tok_502",
        ZOOMOUSE_PRO_PRODUCT_ID,
        DEFAULT_CLOUD_API_URL,
        fetchImpl,
      ),
    ).rejects.toBeInstanceOf(PlayBillingApiError);
  });

  it("restores deduplicated purchase tokens via POST /api/billing/google-play/restore", async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: {
        restored: true,
        restoredCount: 1,
        pendingCount: 0,
        entitlement: {
          plan: "pro",
          status: "active",
          wanEnabled: true,
          currentPeriodEndMs: 1805000000000,
          maxHostDevices: 5,
        },
        message: "Suscripción restaurada correctamente.",
      },
    }));

    const result = await restoreGooglePlayPurchases(
      "tok_user_1",
      ["gp_tok_1", "  ", "gp_tok_1", "gp_tok_2"],
      DEFAULT_CLOUD_API_URL,
      fetchImpl,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      `${DEFAULT_CLOUD_API_URL}${GOOGLE_PLAY_RESTORE_PATH}`,
    );
    expect(JSON.parse(calls[0]?.init.body ?? "{}")).toEqual({
      purchaseTokens: ["gp_tok_1", "gp_tok_2"],
      productId: ZOOMOUSE_PRO_PRODUCT_ID,
      packageName: ZOOMOUSE_ANDROID_PACKAGE_NAME,
    });
    expect(result.restored).toBe(true);
    expect(result.restoredCount).toBe(1);
    expect(result.entitlement?.plan).toBe("pro");
  });

  it("returns empty restore result without network call when no tokens are supplied", async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 500,
      body: { code: "should_not_be_called" },
    }));

    const result = await restoreGooglePlayPurchases(
      "tok_user_1",
      ["", "   "],
      DEFAULT_CLOUD_API_URL,
      fetchImpl,
    );

    expect(calls).toHaveLength(0);
    expect(result.restored).toBe(false);
    expect(result.restoredCount).toBe(0);
  });
});
