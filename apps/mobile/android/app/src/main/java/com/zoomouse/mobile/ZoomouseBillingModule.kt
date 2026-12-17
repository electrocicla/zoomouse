package com.zoomouse.mobile

import android.content.Intent
import android.net.Uri
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import java.util.concurrent.ConcurrentHashMap

/**
 * Native Google Play BillingClient v7 bridge for Zoomouse Pro subscriptions.
 * Never hard-codes checkout prices; always queries localized ProductDetails from Play Store.
 */
@ReactModule(name = ZoomouseBillingModule.NAME)
class ZoomouseBillingModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), PurchasesUpdatedListener {

    companion object {
        const val NAME = "ZoomousePlayBilling"
        const val DEFAULT_PRODUCT_ID = "zoomouse_pro"
        const val DEFAULT_BASE_PLAN_ID = "monthly"
        const val PACKAGE_NAME = "com.zoomouse.mobile"

        private const val ERR_BILLING_UNAVAILABLE = "PLAY_BILLING_UNAVAILABLE"
        private const val ERR_PRODUCT_NOT_FOUND = "PLAY_BILLING_PRODUCT_NOT_FOUND"
        private const val ERR_OFFER_NOT_FOUND = "PLAY_BILLING_OFFER_NOT_FOUND"
        private const val ERR_NO_ACTIVITY = "PLAY_BILLING_NO_ACTIVITY"
        private const val ERR_FLOW_IN_PROGRESS = "PLAY_BILLING_FLOW_IN_PROGRESS"
        private const val ERR_CANCELED = "PLAY_BILLING_CANCELED"
        private const val ERR_ALREADY_OWNED = "PLAY_BILLING_ALREADY_OWNED"
        private const val ERR_PURCHASE_FAILED = "PLAY_BILLING_PURCHASE_FAILED"
        private const val ERR_QUERY_FAILED = "PLAY_BILLING_QUERY_FAILED"
        private const val ERR_MANAGE_FAILED = "PLAY_BILLING_MANAGE_FAILED"
        private const val MAX_CACHED_PRODUCTS = 16
        private const val MAX_PENDING_CONNECT_CALLBACKS = 32
    }

    private data class PendingConnectCallback(
        val promise: Promise,
        val onConnected: () -> Unit,
    )

    private val connectionLock = Any()
    private val purchaseLock = Any()
    private val pendingConnectCallbacks = ArrayDeque<PendingConnectCallback>()
    private val cachedProductDetails = ConcurrentHashMap<String, ProductDetails>()

    private var isConnecting = false
    private var pendingPurchasePromise: Promise? = null
    private var pendingProductId: String? = null

    private val billingClient: BillingClient = BillingClient.newBuilder(reactContext)
        .setListener(this)
        .enablePendingPurchases(
            PendingPurchasesParams.newBuilder()
                .enableOneTimeProducts()
                .build(),
        )
        .build()

    override fun getName(): String = NAME

    override fun invalidate() {
        val orphanedPurchase = synchronized(purchaseLock) {
            val existing = pendingPurchasePromise
            pendingPurchasePromise = null
            pendingProductId = null
            existing
        }
        orphanedPurchase?.reject(
            ERR_PURCHASE_FAILED,
            "La sesión de Google Play Billing se cerró antes de completar la compra.",
        )

        val orphanedConnections = synchronized(connectionLock) {
            isConnecting = false
            val copy = pendingConnectCallbacks.toList()
            pendingConnectCallbacks.clear()
            copy
        }
        for (entry in orphanedConnections) {
            entry.promise.reject(
                ERR_BILLING_UNAVAILABLE,
                "La conexión con Google Play Billing se interrumpió.",
            )
        }

        cachedProductDetails.clear()
        try {
            billingClient.endConnection()
        } catch (_: Exception) {
            // Safe cleanup when tearing down the React Native catalyst instance.
        }
        super.invalidate()
    }

    @ReactMethod
    fun queryProOffer(productId: String, promise: Promise) {
        val resolvedProductId = productId.trim().ifEmpty { DEFAULT_PRODUCT_ID }
        withConnectedClient(promise) {
            querySubscriptionProductDetails(resolvedProductId, promise) { details ->
                val offer = selectSubscriptionOffer(details)
                if (offer == null) {
                    promise.reject(
                        ERR_OFFER_NOT_FOUND,
                        "No se encontró una oferta de suscripción activa en Google Play para $resolvedProductId.",
                    )
                    return@querySubscriptionProductDetails
                }
                val pricingPhase = selectPrimaryPricingPhase(offer)
                if (pricingPhase == null) {
                    promise.reject(
                        ERR_OFFER_NOT_FOUND,
                        "La oferta de Google Play no contiene información de precio válida.",
                    )
                    return@querySubscriptionProductDetails
                }

                val map = Arguments.createMap().apply {
                    putString("productId", details.productId)
                    putString("title", details.title)
                    putString("description", details.description)
                    putString("basePlanId", offer.basePlanId)
                    putString("offerToken", offer.offerToken)
                    putString("formattedPrice", pricingPhase.formattedPrice)
                    putString("billingPeriod", pricingPhase.billingPeriod)
                    putString("priceCurrencyCode", pricingPhase.priceCurrencyCode)
                    putDouble("priceAmountMicros", pricingPhase.priceAmountMicros.toDouble())
                }
                promise.resolve(map)
            }
        }
    }

    @ReactMethod
    fun launchProSubscription(
        productId: String,
        offerToken: String,
        obfuscatedAccountId: String,
        promise: Promise,
    ) {
        val resolvedProductId = productId.trim().ifEmpty { DEFAULT_PRODUCT_ID }
        val resolvedOfferToken = offerToken.trim()
        val resolvedAccountId = obfuscatedAccountId.trim()

        if (resolvedOfferToken.isEmpty()) {
            promise.reject(
                ERR_OFFER_NOT_FOUND,
                "Falta el token de oferta de Google Play para iniciar la suscripción.",
            )
            return
        }

        val acquired = synchronized(purchaseLock) {
            if (pendingPurchasePromise != null) {
                false
            } else {
                pendingPurchasePromise = promise
                pendingProductId = resolvedProductId
                true
            }
        }
        if (!acquired) {
            promise.reject(
                ERR_FLOW_IN_PROGRESS,
                "Ya hay una operación de suscripción de Google Play en curso.",
            )
            return
        }

        val safeFailurePromise = object : Promise by promise {
            override fun reject(code: String?, message: String?) {
                val active = consumePendingPurchasePromise()
                active?.reject(code ?: ERR_PURCHASE_FAILED, message)
            }
        }

        withConnectedClient(safeFailurePromise) {
            val cached = cachedProductDetails[resolvedProductId]
            if (cached != null) {
                launchBillingFlowForDetails(
                    details = cached,
                    offerToken = resolvedOfferToken,
                    obfuscatedAccountId = resolvedAccountId,
                )
            } else {
                querySubscriptionProductDetails(resolvedProductId, safeFailurePromise) { details ->
                    launchBillingFlowForDetails(
                        details = details,
                        offerToken = resolvedOfferToken,
                        obfuscatedAccountId = resolvedAccountId,
                    )
                }
            }
        }
    }

    @ReactMethod
    fun queryActivePurchases(promise: Promise) {
        withConnectedClient(promise) {
            val params = QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.SUBS)
                .build()
            billingClient.queryPurchasesAsync(params) { billingResult, purchases ->
                if (billingResult.responseCode != BillingClient.BillingResponseCode.OK) {
                    promise.reject(
                        ERR_QUERY_FAILED,
                        formatBillingError("No se pudieron consultar tus compras activas", billingResult),
                    )
                    return@queryPurchasesAsync
                }
                val resultArray = Arguments.createArray()
                for (purchase in purchases) {
                    resultArray.pushMap(purchaseToWritableMap(purchase, null))
                }
                promise.resolve(resultArray)
            }
        }
    }

    @ReactMethod
    fun openManageSubscriptions(productId: String, promise: Promise) {
        val resolvedProductId = productId.trim().ifEmpty { DEFAULT_PRODUCT_ID }
        try {
            val uri = Uri.parse("https://play.google.com/store/account/subscriptions")
                .buildUpon()
                .appendQueryParameter("sku", resolvedProductId)
                .appendQueryParameter("package", PACKAGE_NAME)
                .build()
            val intent = Intent(Intent.ACTION_VIEW, uri)
            val activity = reactApplicationContext.currentActivity
            if (activity != null) {
                activity.startActivity(intent)
            } else {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                reactApplicationContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (failure: Exception) {
            promise.reject(
                ERR_MANAGE_FAILED,
                failure.message ?: "No se pudo abrir la gestión de suscripciones en Google Play.",
            )
        }
    }

    override fun onPurchasesUpdated(
        billingResult: BillingResult,
        purchases: MutableList<Purchase>?,
    ) {
        val (promise, targetProductId) = synchronized(purchaseLock) {
            val existingPromise = pendingPurchasePromise
            val existingProductId = pendingProductId
            pendingPurchasePromise = null
            pendingProductId = null
            Pair(existingPromise, existingProductId)
        }
        if (promise == null) return

        when (billingResult.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                val matched = selectMatchingPurchase(purchases, targetProductId)
                if (matched == null) {
                    promise.reject(
                        ERR_PURCHASE_FAILED,
                        "Google Play confirmó la operación, pero no devolvió un comprobante de suscripción.",
                    )
                    return
                }
                promise.resolve(purchaseToWritableMap(matched, targetProductId))
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> {
                promise.reject(ERR_CANCELED, "Compra cancelada por el usuario.")
            }
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                promise.reject(
                    ERR_ALREADY_OWNED,
                    "Ya tienes una suscripción activa en Google Play. Usa Restaurar compra.",
                )
            }
            else -> {
                promise.reject(
                    ERR_PURCHASE_FAILED,
                    formatBillingError("No se pudo completar la suscripción en Google Play", billingResult),
                )
            }
        }
    }

    private fun withConnectedClient(promise: Promise, onConnected: () -> Unit) {
        if (billingClient.isReady) {
            onConnected()
            return
        }

        val shouldStartConnection = synchronized(connectionLock) {
            if (billingClient.isReady) {
                false
            } else {
                if (pendingConnectCallbacks.size >= MAX_PENDING_CONNECT_CALLBACKS) {
                    promise.reject(
                        ERR_BILLING_UNAVAILABLE,
                        "Demasiadas solicitudes concurrentes a Google Play Billing.",
                    )
                    return
                }
                pendingConnectCallbacks.addLast(PendingConnectCallback(promise, onConnected))
                if (isConnecting) {
                    false
                } else {
                    isConnecting = true
                    true
                }
            }
        }

        if (billingClient.isReady && !shouldStartConnection) {
            val readyCallbacks = synchronized(connectionLock) {
                val copy = pendingConnectCallbacks.toList()
                pendingConnectCallbacks.clear()
                copy
            }
            if (readyCallbacks.isEmpty()) {
                onConnected()
            } else {
                for (entry in readyCallbacks) {
                    entry.onConnected()
                }
            }
            return
        }

        if (!shouldStartConnection) return

        try {
            billingClient.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(billingResult: BillingResult) {
                    val callbacks = synchronized(connectionLock) {
                        isConnecting = false
                        val copy = pendingConnectCallbacks.toList()
                        pendingConnectCallbacks.clear()
                        copy
                    }
                    if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                        for (entry in callbacks) {
                            entry.onConnected()
                        }
                    } else {
                        val message = formatBillingError(
                            "Google Play Billing no está disponible en este dispositivo",
                            billingResult,
                        )
                        for (entry in callbacks) {
                            entry.promise.reject(ERR_BILLING_UNAVAILABLE, message)
                        }
                    }
                }

                override fun onBillingServiceDisconnected() {
                    synchronized(connectionLock) {
                        isConnecting = false
                    }
                }
            })
        } catch (failure: Exception) {
            val callbacks = synchronized(connectionLock) {
                isConnecting = false
                val copy = pendingConnectCallbacks.toList()
                pendingConnectCallbacks.clear()
                copy
            }
            val message = failure.message ?: "No se pudo conectar con Google Play Billing."
            for (entry in callbacks) {
                entry.promise.reject(ERR_BILLING_UNAVAILABLE, message)
            }
        }
    }

    private fun querySubscriptionProductDetails(
        productId: String,
        promise: Promise,
        onFound: (ProductDetails) -> Unit,
    ) {
        val product = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(productId)
            .setProductType(BillingClient.ProductType.SUBS)
            .build()
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(listOf(product))
            .build()

        billingClient.queryProductDetailsAsync(params) { billingResult, productDetailsList ->
            if (billingResult.responseCode != BillingClient.BillingResponseCode.OK) {
                promise.reject(
                    ERR_QUERY_FAILED,
                    formatBillingError("No se pudo consultar el catálogo de Google Play", billingResult),
                )
                return@queryProductDetailsAsync
            }

            val matched = productDetailsList.firstOrNull { it.productId == productId }
            if (matched == null) {
                promise.reject(
                    ERR_PRODUCT_NOT_FOUND,
                    "El producto de suscripción $productId no está disponible en Google Play.",
                )
                return@queryProductDetailsAsync
            }

            if (cachedProductDetails.size >= MAX_CACHED_PRODUCTS && !cachedProductDetails.containsKey(productId)) {
                cachedProductDetails.clear()
            }
            cachedProductDetails[productId] = matched
            onFound(matched)
        }
    }

    private fun launchBillingFlowForDetails(
        details: ProductDetails,
        offerToken: String,
        obfuscatedAccountId: String,
    ) {
        reactApplicationContext.runOnUiQueueThread {
            val activity = reactApplicationContext.currentActivity
            if (activity == null) {
                consumePendingPurchasePromise()?.reject(
                    ERR_NO_ACTIVITY,
                    "No hay una actividad activa para abrir el flujo de pago de Google Play.",
                )
                return@runOnUiQueueThread
            }

            val productDetailsParams = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(details)
                .setOfferToken(offerToken)
                .build()
            val flowBuilder = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(listOf(productDetailsParams))
            if (obfuscatedAccountId.isNotEmpty()) {
                flowBuilder.setObfuscatedAccountId(obfuscatedAccountId)
            }

            val launchResult = billingClient.launchBillingFlow(activity, flowBuilder.build())
            if (launchResult.responseCode != BillingClient.BillingResponseCode.OK) {
                val activePromise = consumePendingPurchasePromise() ?: return@runOnUiQueueThread
                when (launchResult.responseCode) {
                    BillingClient.BillingResponseCode.USER_CANCELED -> {
                        activePromise.reject(ERR_CANCELED, "Compra cancelada por el usuario.")
                    }
                    BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                        activePromise.reject(
                            ERR_ALREADY_OWNED,
                            "Ya tienes una suscripción activa en Google Play. Usa Restaurar compra.",
                        )
                    }
                    else -> {
                        activePromise.reject(
                            ERR_PURCHASE_FAILED,
                            formatBillingError("No se pudo iniciar la compra en Google Play", launchResult),
                        )
                    }
                }
            }
        }
    }

    private fun consumePendingPurchasePromise(): Promise? = synchronized(purchaseLock) {
        val existing = pendingPurchasePromise
        pendingPurchasePromise = null
        pendingProductId = null
        existing
    }

    private fun selectSubscriptionOffer(
        details: ProductDetails,
    ): ProductDetails.SubscriptionOfferDetails? {
        val offers = details.subscriptionOfferDetails ?: return null
        return offers.firstOrNull {
            it.basePlanId == DEFAULT_BASE_PLAN_ID &&
                it.pricingPhases.pricingPhaseList.isNotEmpty()
        } ?: offers.firstOrNull { it.pricingPhases.pricingPhaseList.isNotEmpty() }
    }

    private fun selectPrimaryPricingPhase(
        offer: ProductDetails.SubscriptionOfferDetails,
    ): ProductDetails.PricingPhase? {
        val phases = offer.pricingPhases.pricingPhaseList
        return phases.firstOrNull {
            it.recurrenceMode != ProductDetails.RecurrenceMode.NON_RECURRING
        } ?: phases.firstOrNull()
    }

    private fun selectMatchingPurchase(
        purchases: List<Purchase>?,
        targetProductId: String?,
    ): Purchase? {
        if (purchases.isNullOrEmpty()) return null
        if (!targetProductId.isNullOrEmpty()) {
            val exact = purchases.firstOrNull { it.products.contains(targetProductId) }
            if (exact != null) return exact
        }
        return purchases.firstOrNull()
    }

    private fun purchaseToWritableMap(
        purchase: Purchase,
        fallbackProductId: String?,
    ): WritableMap {
        val productsArray = Arguments.createArray()
        for (sku in purchase.products) {
            productsArray.pushString(sku)
        }
        val primaryProductId = when {
            !fallbackProductId.isNullOrEmpty() && purchase.products.contains(fallbackProductId) -> fallbackProductId
            purchase.products.isNotEmpty() -> purchase.products[0]
            !fallbackProductId.isNullOrEmpty() -> fallbackProductId
            else -> DEFAULT_PRODUCT_ID
        }
        val stateLabel = when (purchase.purchaseState) {
            Purchase.PurchaseState.PURCHASED -> "purchased"
            Purchase.PurchaseState.PENDING -> "pending"
            else -> "unspecified"
        }

        return Arguments.createMap().apply {
            putString("purchaseToken", purchase.purchaseToken)
            val orderId = purchase.orderId
            if (orderId != null) {
                putString("orderId", orderId)
            } else {
                putNull("orderId")
            }
            putString("productId", primaryProductId)
            putArray("products", productsArray)
            putString("purchaseState", stateLabel)
            putBoolean("acknowledged", purchase.isAcknowledged)
        }
    }

    private fun formatBillingError(prefix: String, result: BillingResult): String {
        val debug = result.debugMessage.trim()
        return if (debug.isNotEmpty()) {
            "$prefix (código ${result.responseCode}: $debug)."
        } else {
            "$prefix (código ${result.responseCode})."
        }
    }
}
