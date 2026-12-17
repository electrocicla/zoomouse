import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import {
  PlayPurchaseConflictError,
  ZOOMOUSE_PRO_PRODUCT_ID,
  formatBillingPeriodLabel,
  restoreGooglePlayPurchases,
  verifyGooglePlayPurchase,
  type PlayProOffer,
} from "../domain/play-billing";
import {
  ProRequiredError,
  WanClient,
  initialWanRelayState,
  type WanAuthState,
  type WanDevice,
  type WanEntitlement,
  type WanRelayConnection,
  type WanRelayState,
} from "../domain/wan-client";
import {
  isPlayBillingAlreadyOwnedError,
  isPlayBillingAvailable,
  isPlayBillingCanceledError,
  launchProSubscription,
  openManageSubscriptions,
  queryActivePurchases,
  queryProOffer,
} from "../native/play-billing";
import { Action, Panel } from "../ui/Elements";
import { palette, styles } from "../ui/theme";

type AuthMode = "login" | "register";

export interface WanConnectionPanelProps {
  readonly client?: WanClient;
  readonly webPortalUrl?: string;
}

function defaultControllerName(): string {
  return Platform.OS === "android" ? "Android Zoomouse" : "Móvil Zoomouse";
}

function formatErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message.trim().length > 0) {
    return cause.message;
  }
  return fallback;
}

export function WanConnectionPanel({ client }: WanConnectionPanelProps) {
  const wanClient = useMemo(() => client ?? new WanClient(), [client]);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [auth, setAuth] = useState<WanAuthState | null>(null);
  const [entitlement, setEntitlement] = useState<WanEntitlement | null>(null);
  const [controllerDevice, setControllerDevice] = useState<WanDevice | null>(null);
  const [hostDevices, setHostDevices] = useState<readonly WanDevice[]>([]);
  const [relayState, setRelayState] = useState<WanRelayState>(initialWanRelayState);
  const [playOffer, setPlayOffer] = useState<PlayProOffer | null>(null);
  const [playOfferLoading, setPlayOfferLoading] = useState(false);
  const [playOfferUnavailableReason, setPlayOfferUnavailableReason] = useState<string | null>(null);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const relayConnectionRef = useRef<WanRelayConnection | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      relayConnectionRef.current?.close();
      relayConnectionRef.current = null;
    };
  }, []);

  const loadProWorkspace = useCallback(
    async (accessToken: string, existingController: WanDevice | null) => {
      const enrolled =
        existingController ??
        (await wanClient.enrollControllerDevice(accessToken, defaultControllerName()));
      const hosts = await wanClient.listHostDevices(accessToken);
      if (!mountedRef.current) return;
      setControllerDevice(enrolled);
      setHostDevices(hosts);
    },
    [wanClient],
  );

  const refreshAccountState = useCallback(
    async (accessToken: string, existingController: WanDevice | null) => {
      const nextEntitlement = await wanClient.fetchEntitlement(accessToken);
      if (!mountedRef.current) return;
      setEntitlement(nextEntitlement);
      if (nextEntitlement.wanEnabled) {
        await loadProWorkspace(accessToken, existingController);
      } else {
        setHostDevices([]);
      }
    },
    [loadProWorkspace, wanClient],
  );

  const loadPlayOffer = useCallback(async () => {
    if (!isPlayBillingAvailable()) {
      setPlayOffer(null);
      setPlayOfferLoading(false);
      setPlayOfferUnavailableReason(
        "Google Play Billing no está disponible en esta compilación o dispositivo (por ejemplo, APK instalado fuera de Play Store o emulador sin Play Services).",
      );
      return;
    }

    setPlayOfferLoading(true);
    setPlayOfferUnavailableReason(null);
    try {
      const offer = await queryProOffer(ZOOMOUSE_PRO_PRODUCT_ID);
      if (!mountedRef.current) return;
      setPlayOffer(offer);
      setPlayOfferUnavailableReason(null);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setPlayOffer(null);
      setPlayOfferUnavailableReason(
        formatErrorMessage(
          cause,
          "Google Play Billing no está disponible en este momento para mostrar el precio localizado.",
        ),
      );
    } finally {
      if (mountedRef.current) {
        setPlayOfferLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!auth || entitlement?.wanEnabled) {
      return;
    }
    void loadPlayOffer();
  }, [auth, entitlement?.wanEnabled, loadPlayOffer]);

  const handleAuthSubmit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setBillingNotice(null);
    try {
      const nextAuth =
        authMode === "register"
          ? await wanClient.register(email, password, displayName)
          : await wanClient.login(email, password);
      if (!mountedRef.current) return;
      setAuth(nextAuth);
      setPassword("");
      await refreshAccountState(nextAuth.accessToken, null);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setError(
        formatErrorMessage(
          cause,
          authMode === "register"
            ? "No se pudo crear la cuenta de Zoomouse."
            : "No se pudo iniciar sesión en Zoomouse.",
        ),
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleRefreshEntitlement = async () => {
    if (!auth || busy) return;
    setBusy(true);
    setError(null);
    setBillingNotice(null);
    try {
      await refreshAccountState(auth.accessToken, controllerDevice);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setError(
        formatErrorMessage(
          cause,
          "No se pudo verificar el estado de tu suscripción.",
        ),
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleSubscribeGooglePlay = async () => {
    if (!auth || !playOffer || busy) return;
    setBusy(true);
    setError(null);
    setBillingNotice(null);
    try {
      const receipt = await launchProSubscription(
        playOffer.productId,
        playOffer.offerToken,
        auth.user.id,
      );
      if (!mountedRef.current) return;

      if (receipt.purchaseState === "pending") {
        setBillingNotice(
          "Tu pago en Google Play está pendiente de confirmación. Cuando se complete, pulsa \"Restaurar compra de Google Play\".",
        );
        return;
      }

      const verifyResult = await verifyGooglePlayPurchase(
        auth.accessToken,
        receipt.purchaseToken,
        receipt.productId,
        wanClient.baseUrl,
      );
      if (!mountedRef.current) return;

      if (verifyResult.pending) {
        setBillingNotice(
          verifyResult.message ??
            "Tu suscripción de Google Play está pendiente de confirmación. Verifica nuevamente en unos minutos.",
        );
        return;
      }

      if (verifyResult.entitlement !== null) {
        setEntitlement(verifyResult.entitlement);
      }
      await refreshAccountState(auth.accessToken, controllerDevice);
      if (!mountedRef.current) return;
      setBillingNotice("¡Zoomouse Pro activado mediante Google Play!");
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      if (isPlayBillingCanceledError(cause)) {
        setBillingNotice(
          "Compra cancelada. El control en red local (LAN) sigue siendo siempre gratuito.",
        );
      } else if (isPlayBillingAlreadyOwnedError(cause)) {
        setError(
          "Ya tienes una suscripción activa en Google Play. Pulsa \"Restaurar compra de Google Play\" para vincularla.",
        );
      } else if (cause instanceof PlayPurchaseConflictError) {
        setError(cause.message);
      } else {
        setError(
          formatErrorMessage(
            cause,
            "No se pudo completar la suscripción con Google Play.",
          ),
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleRestoreGooglePlayPurchases = async () => {
    if (!auth || busy) return;
    setBusy(true);
    setError(null);
    setBillingNotice(null);
    try {
      const activePurchases = await queryActivePurchases();
      if (!mountedRef.current) return;

      const matchingPro = activePurchases.filter(
        (item) =>
          item.productId === ZOOMOUSE_PRO_PRODUCT_ID ||
          item.products.includes(ZOOMOUSE_PRO_PRODUCT_ID),
      );
      const candidates = matchingPro.length > 0 ? matchingPro : activePurchases;
      const purchasedTokens = candidates
        .filter((item) => item.purchaseState !== "pending")
        .map((item) => item.purchaseToken);
      const hasPendingOnly =
        purchasedTokens.length === 0 &&
        candidates.some((item) => item.purchaseState === "pending");

      if (hasPendingOnly) {
        setBillingNotice(
          "Tu suscripción de Google Play todavía figura como pendiente de confirmación.",
        );
        return;
      }

      const restoreResult = await restoreGooglePlayPurchases(
        auth.accessToken,
        purchasedTokens,
        wanClient.baseUrl,
      );
      if (!mountedRef.current) return;

      if (restoreResult.restored) {
        if (restoreResult.entitlement !== null) {
          setEntitlement(restoreResult.entitlement);
        }
        await refreshAccountState(auth.accessToken, controllerDevice);
        if (!mountedRef.current) return;
        setBillingNotice(
          restoreResult.message ??
            "Suscripción Zoomouse Pro restaurada desde Google Play.",
        );
      } else if (restoreResult.pendingCount > 0) {
        setBillingNotice(
          restoreResult.message ??
            "Tu compra de Google Play está pendiente de confirmación.",
        );
      } else {
        setBillingNotice(
          restoreResult.message ??
            "No se encontraron suscripciones activas de Zoomouse Pro en Google Play.",
        );
      }
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      if (cause instanceof PlayPurchaseConflictError) {
        setError(cause.message);
      } else {
        setError(
          formatErrorMessage(
            cause,
            "No se pudieron restaurar tus compras de Google Play.",
          ),
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleManageGooglePlaySubscription = async () => {
    setError(null);
    try {
      await openManageSubscriptions(ZOOMOUSE_PRO_PRODUCT_ID);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setError(
        formatErrorMessage(
          cause,
          "No se pudo abrir la gestión de suscripciones en Google Play.",
        ),
      );
    }
  };

  const handleConnectHost = async (host: WanDevice) => {
    if (!auth || busy) return;
    setBusy(true);
    setError(null);
    try {
      const enrolled =
        controllerDevice ??
        (await wanClient.enrollControllerDevice(
          auth.accessToken,
          defaultControllerName(),
        ));
      if (!mountedRef.current) return;
      setControllerDevice(enrolled);

      relayConnectionRef.current?.close();
      relayConnectionRef.current = null;

      const ticket = await wanClient.createWanSession(
        auth.accessToken,
        host.id,
        enrolled.id,
      );
      if (!mountedRef.current) return;

      relayConnectionRef.current = wanClient.openRelaySocket(ticket, {
        hostName: host.name,
        onStateChange: (nextState) => {
          if (mountedRef.current) setRelayState(nextState);
        },
      });
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      if (cause instanceof ProRequiredError) {
        setEntitlement({
          plan: "free",
          status: "none",
          wanEnabled: false,
          currentPeriodEndMs: null,
          maxHostDevices: 0,
        });
        setError(cause.message);
      } else {
        setError(
          formatErrorMessage(
            cause,
            "No se pudo abrir la sesión WAN con el equipo seleccionado.",
          ),
        );
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleDisconnectSession = async () => {
    const activeSessionId =
      relayConnectionRef.current?.sessionId ?? relayState.sessionId;
    relayConnectionRef.current?.close();
    relayConnectionRef.current = null;
    setRelayState(initialWanRelayState());

    if (!auth || !activeSessionId) return;
    setBusy(true);
    setError(null);
    try {
      await wanClient.closeWanSession(auth.accessToken, activeSessionId);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setError(
        formatErrorMessage(
          cause,
          "Se cerró el relay local, pero no se pudo confirmar el cierre en la nube.",
        ),
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleSignOut = async () => {
    const activeSessionId =
      relayConnectionRef.current?.sessionId ?? relayState.sessionId;
    const activeToken = auth?.accessToken ?? null;
    relayConnectionRef.current?.close();
    relayConnectionRef.current = null;

    setRelayState(initialWanRelayState());
    setAuth(null);
    setEntitlement(null);
    setControllerDevice(null);
    setHostDevices([]);
    setPlayOffer(null);
    setPlayOfferUnavailableReason(null);
    setBillingNotice(null);
    setError(null);

    if (activeToken && activeSessionId) {
      try {
        await wanClient.closeWanSession(activeToken, activeSessionId);
      } catch {
        // Best-effort cloud session cleanup on sign-out.
      }
    }
  };

  const relayActive =
    relayState.phase === "connecting" || relayState.phase === "connected";

  if (!auth) {
    return (
      <>
        <Panel title="Zoomouse por Internet" badge="INTERNET · PRO">
          <Text style={styles.body}>
            Conéctate a tu PC desde cualquier red 4G/5G o Wi-Fi externa mediante
            Zoomouse Pro. La red local (LAN) es siempre gratuita.
          </Text>
          <View
            style={{
              flexDirection: "row",
              gap: 8,
              marginTop: 14,
              marginBottom: 4,
            }}
          >
            {(["login", "register"] as const).map((mode) => {
              const selected = authMode === mode;
              return (
                <Pressable
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setAuthMode(mode);
                    setError(null);
                  }}
                  style={[
                    styles.button,
                    !selected && styles.secondaryButton,
                    { flex: 1, marginTop: 0, paddingVertical: 10 },
                  ]}
                >
                  <Text
                    style={[
                      styles.buttonLabel,
                      !selected && styles.secondaryLabel,
                    ]}
                  >
                    {mode === "login" ? "Iniciar sesión" : "Crear cuenta"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {authMode === "register" && (
            <>
              <Text style={[styles.body, { marginTop: 12 }]}>
                Nombre visible (opcional)
              </Text>
              <TextInput
                accessibilityLabel="Nombre visible"
                style={styles.input}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Tu nombre"
                placeholderTextColor={palette.disabled}
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={128}
              />
            </>
          )}
          <Text style={[styles.body, { marginTop: 12 }]}>Correo electrónico</Text>
          <TextInput
            accessibilityLabel="Correo electrónico"
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="tu@correo.com"
            placeholderTextColor={palette.disabled}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            maxLength={254}
          />
          <Text style={[styles.body, { marginTop: 12 }]}>Contraseña</Text>
          <TextInput
            accessibilityLabel="Contraseña"
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            placeholderTextColor={palette.disabled}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            maxLength={256}
          />
          {error && (
            <Text selectable style={[styles.body, { color: palette.warning, marginTop: 12 }]}>
              {error}
            </Text>
          )}
          <Action
            label={
              busy
                ? "Conectando…"
                : authMode === "register"
                  ? "Crear cuenta"
                  : "Iniciar sesión"
            }
            onPress={() => {
              void handleAuthSubmit();
            }}
            disabled={busy || !email.trim() || !password.trim()}
          />
        </Panel>
      </>
    );
  }

  if (!entitlement || !entitlement.wanEnabled) {
    return (
      <>
        <Panel title="Acceso por Internet" badge="PLAN GRATUITO · SOLO LAN">
          <Text style={styles.strong}>
            {auth.user.displayName ? `${auth.user.displayName} · ` : ""}
            {auth.user.email}
          </Text>
          <Text style={[styles.body, { marginTop: 8 }]}>
            Tu cuenta está en el plan gratuito. El control en red local (LAN) es
            siempre gratuito y funciona sin conexión a la nube. Para controlar tu
            PC desde 4G/5G o cualquier Wi-Fi externa, suscríbete a Zoomouse Pro
            con Google Play.
          </Text>
          {playOfferLoading && (
            <Text style={[styles.body, { marginTop: 10 }]}>
              Consultando precio localizado en Google Play…
            </Text>
          )}
          {playOffer && !playOfferLoading && (
            <View
              style={{
                backgroundColor: palette.raised,
                borderColor: palette.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 12,
                marginTop: 12,
              }}
            >
              <Text style={styles.strong}>
                {playOffer.formattedPrice} / {formatBillingPeriodLabel(playOffer.billingPeriod)}
              </Text>
              <Text style={[styles.body, { marginTop: 4 }]}>
                Suscripción con renovación automática gestionada por Google Play.
                Puedes cancelar en cualquier momento desde Google Play antes de
                la renovación.
              </Text>
            </View>
          )}
          {!playOffer && !playOfferLoading && playOfferUnavailableReason && (
            <Text selectable style={[styles.body, { color: palette.warning, marginTop: 10 }]}>
              {playOfferUnavailableReason}
            </Text>
          )}
          {billingNotice && (
            <Text selectable style={[styles.body, { color: palette.primary, marginTop: 10 }]}>
              {billingNotice}
            </Text>
          )}
          {error && (
            <Text selectable style={[styles.body, { color: palette.warning, marginTop: 10 }]}>
              {error}
            </Text>
          )}
          {playOffer ? (
            <Action
              label={
                busy
                  ? "Procesando…"
                  : `Suscribirse a Zoomouse Pro · ${playOffer.formattedPrice}`
              }
              onPress={() => {
                void handleSubscribeGooglePlay();
              }}
              disabled={busy}
            />
          ) : (
            <Action
              label={playOfferLoading ? "Consultando Google Play…" : "Reintentar precio de Google Play"}
              onPress={() => {
                void loadPlayOffer();
              }}
              disabled={busy || playOfferLoading}
            />
          )}
          <Action
            label={busy ? "Restaurando…" : "Restaurar compra de Google Play"}
            onPress={() => {
              void handleRestoreGooglePlayPurchases();
            }}
            secondary
            disabled={busy}
          />
          <Action
            label="Gestionar suscripción en Google Play"
            onPress={() => {
              void handleManageGooglePlaySubscription();
            }}
            secondary
            disabled={busy}
          />
          <Action
            label={busy ? "Verificando…" : "Verificar suscripción"}
            onPress={() => {
              void handleRefreshEntitlement();
            }}
            secondary
            disabled={busy}
          />
          <Action
            label="Cerrar sesión"
            onPress={() => {
              void handleSignOut();
            }}
            secondary
            disabled={busy}
          />
        </Panel>
      </>
    );
  }

  return (
    <>
      <Panel title="Cuenta Zoomouse Pro" badge="ZOOMOUSE PRO · ACTIVO">
        <Text style={styles.strong}>
          {auth.user.displayName ? `${auth.user.displayName} · ` : ""}
          {auth.user.email}
        </Text>
        <Text style={[styles.body, { marginTop: 6 }]}>
          Controlador Android:{" "}
          {controllerDevice ? `${controllerDevice.name} (${controllerDevice.id})` : "Registrando…"}
        </Text>
        {billingNotice && (
          <Text selectable style={[styles.body, { color: palette.primary, marginTop: 10 }]}>
            {billingNotice}
          </Text>
        )}
        {error && (
          <Text selectable style={[styles.body, { color: palette.warning, marginTop: 10 }]}>
            {error}
          </Text>
        )}
        <Action
          label="Gestionar suscripción en Google Play"
          onPress={() => {
            void handleManageGooglePlaySubscription();
          }}
          secondary
          disabled={busy}
        />
        <Action
          label={busy ? "Actualizando…" : "Actualizar equipos"}
          onPress={() => {
            void handleRefreshEntitlement();
          }}
          secondary
          disabled={busy}
        />
        <Action
          label="Cerrar sesión"
          onPress={() => {
            void handleSignOut();
          }}
          secondary
          disabled={busy}
        />
      </Panel>

      {relayActive && (
        <Panel
          title={relayState.hostName ?? "Sesión WAN"}
          badge={
            relayState.phase === "connected"
              ? "SESIÓN WAN ACTIVA"
              : "CONECTANDO RELAY"
          }
        >
          <Text style={styles.body}>
            Estado:{" "}
            {relayState.phase === "connected"
              ? "Conectado por Cloudflare WAN Relay"
              : "Estableciendo túnel autenticado…"}
          </Text>
          {relayState.sessionId && (
            <Text selectable style={[styles.body, { marginTop: 6 }]}>
              Sesión: {relayState.sessionId}
            </Text>
          )}
          {relayState.bindingId && (
            <Text selectable style={[styles.body, { marginTop: 4 }]}>
              Binding ID: {relayState.bindingId}
            </Text>
          )}
          <Action
            label="Desconectar sesión WAN"
            onPress={() => {
              void handleDisconnectSession();
            }}
            secondary
            disabled={busy}
          />
        </Panel>
      )}

      {relayState.phase === "error" && relayState.error && (
        <Panel title="Relay WAN interrumpido" badge="ERROR DE RELAY">
          <Text selectable style={[styles.body, { color: palette.warning }]}>
            {relayState.error}
          </Text>
        </Panel>
      )}

      <Panel
        title="Tus PCs en Windows"
        badge={`${hostDevices.length} ${hostDevices.length === 1 ? "EQUIPO" : "EQUIPOS"}`}
      >
        {hostDevices.map((host) => (
          <Pressable
            key={host.id}
            disabled={busy || relayActive}
            accessibilityRole="button"
            accessibilityLabel={`Conectar por Internet a ${host.name}`}
            onPress={() => {
              void handleConnectHost(host);
            }}
            style={[
              styles.secondaryButton,
              {
                padding: 14,
                minHeight: 48,
                borderRadius: 12,
                borderWidth: 1,
                marginVertical: 5,
              },
            ]}
          >
            <Text style={styles.strong}>{host.name}</Text>
            <Text style={styles.body}>
              {host.platform} · {host.online ? "En línea" : "Sin conexión"}
            </Text>
            <Text
              style={{
                color: host.online ? palette.primary : palette.muted,
                marginTop: 4,
                fontWeight: "700",
              }}
            >
              {relayActive
                ? "Sesión WAN en curso"
                : host.online
                  ? "Toca para conectar por Internet"
                  : "Equipo desconectado (toca para reintentar)"}
            </Text>
          </Pressable>
        ))}
        {hostDevices.length === 0 && (
          <Text style={styles.body}>
            No hay PCs de Windows vinculados a esta cuenta todavía. Inicia sesión
            en Zoomouse para Windows para registrar tu equipo.
          </Text>
        )}
      </Panel>
    </>
  );
}
