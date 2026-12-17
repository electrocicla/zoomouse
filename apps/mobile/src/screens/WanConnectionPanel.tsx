import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, Pressable, Text, TextInput, View } from "react-native";
import {
  DEFAULT_WEB_PORTAL_URL,
  ProRequiredError,
  WanClient,
  initialWanRelayState,
  type WanAuthState,
  type WanDevice,
  type WanEntitlement,
  type WanRelayConnection,
  type WanRelayState,
} from "../domain/wan-client";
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

export function WanConnectionPanel({
  client,
  webPortalUrl = DEFAULT_WEB_PORTAL_URL,
}: WanConnectionPanelProps) {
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

  const handleAuthSubmit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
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

  const handleOpenUpgradePortal = async () => {
    setError(null);
    try {
      await Linking.openURL(webPortalUrl);
    } catch (cause: unknown) {
      if (!mountedRef.current) return;
      setError(
        formatErrorMessage(
          cause,
          "No se pudo abrir el portal web de Zoomouse Pro.",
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
            PC desde 4G/5G o cualquier Wi-Fi externa, activa Zoomouse Pro en el
            portal web.
          </Text>
          {error && (
            <Text selectable style={[styles.body, { color: palette.warning, marginTop: 10 }]}>
              {error}
            </Text>
          )}
          <Action
            label="Activar Zoomouse Pro"
            onPress={() => {
              void handleOpenUpgradePortal();
            }}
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
        {error && (
          <Text selectable style={[styles.body, { color: palette.warning, marginTop: 10 }]}>
            {error}
          </Text>
        )}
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
