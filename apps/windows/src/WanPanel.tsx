import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearPersistedWanState,
  createWanClient,
  DASHBOARD_URL,
  type EnrolledHostDevice,
  loadPersistedWanState,
  type RemoteWanSession,
  savePersistedWanState,
  WanApiError,
  type WanClient,
  type WindowsWanEntitlement,
  type WindowsWanSession,
} from "./wan-client";

export interface WanPanelProps {
  readonly client?: WanClient;
}

const DEFAULT_PC_NAME = "Windows PC";

function formatError(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message.trim().length > 0) {
    return cause.message;
  }
  return fallback;
}

function getBadgeLabel(
  entitlement: WindowsWanEntitlement | null,
  hostDevice: EnrolledHostDevice | null,
): "SOLO LAN · GRATIS" | "PRO · CONECTADO" | "PRO · SIN VINCULAR" {
  const isProActive = entitlement?.plan === "pro" && entitlement.active;
  if (!isProActive) {
    return "SOLO LAN · GRATIS";
  }
  if (hostDevice !== null && hostDevice.status !== "revoked") {
    return "PRO · CONECTADO";
  }
  return "PRO · SIN VINCULAR";
}

function formatDeviceStatus(status: EnrolledHostDevice["status"]): string {
  switch (status) {
    case "online":
      return "En línea";
    case "offline":
      return "En espera";
    case "revoked":
      return "Revocado";
  }
}

function formatSessionStatus(status: RemoteWanSession["status"]): string {
  switch (status) {
    case "active":
      return "Activa";
    case "pending":
      return "Pendiente";
    case "ended":
      return "Finalizada";
    case "revoked":
      return "Revocada";
  }
}

export function WanPanel({ client }: WanPanelProps) {
  const wanClient = useMemo(() => client ?? createWanClient(), [client]);
  const initial = useMemo(() => loadPersistedWanState(), []);

  const [session, setSession] = useState<WindowsWanSession | null>(initial.session);
  const [hostDevice, setHostDevice] = useState<EnrolledHostDevice | null>(
    initial.hostDevice,
  );
  const [entitlement, setEntitlement] = useState<WindowsWanEntitlement | null>(null);
  const [activeSessions, setActiveSessions] = useState<readonly RemoteWanSession[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pcName, setPcName] = useState(initial.hostDevice?.name ?? DEFAULT_PC_NAME);
  const [pairingCode, setPairingCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const hostDeviceIdRef = useRef<string | null>(initial.hostDevice?.id ?? null);

  useEffect(() => {
    hostDeviceIdRef.current = hostDevice?.id ?? null;
  }, [hostDevice]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncAccount = useCallback(
    async (activeSession: WindowsWanSession) => {
      setBusy(true);
      try {
        const account = await wanClient.fetchMe(activeSession.accessToken);
        const sessions = await wanClient.listActiveSessions(activeSession.accessToken);
        if (!mountedRef.current) return;

        const currentHostId = hostDeviceIdRef.current;
        const matchedHost =
          currentHostId !== null
            ? account.devices.find(
                (device) =>
                  device.id === currentHostId && device.status !== "revoked",
              ) ?? null
            : null;

        setEntitlement(account.entitlement);
        setHostDevice(matchedHost);
        setActiveSessions(sessions);
        savePersistedWanState({ session: activeSession, hostDevice: matchedHost });
        setError(null);
      } catch (cause: unknown) {
        if (!mountedRef.current) return;
        if (cause instanceof WanApiError && cause.status === 401) {
          clearPersistedWanState();
          setSession(null);
          setHostDevice(null);
          setEntitlement(null);
          setActiveSessions([]);
          setError("Tu sesión en la nube expiró. Vuelve a iniciar sesión.");
          return;
        }
        setError(
          formatError(cause, "No se pudo sincronizar el estado de Zoomouse Pro."),
        );
      } finally {
        if (mountedRef.current) {
          setBusy(false);
        }
      }
    },
    [wanClient],
  );

  useEffect(() => {
    if (session !== null) {
      void syncAccount(session);
    }
  }, [session, syncAccount]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const nextSession = await wanClient.login(email, password);
      if (!mountedRef.current) return;
      savePersistedWanState({ session: nextSession, hostDevice: null });
      setSession(nextSession);
      setPassword("");
      setNotice("Sesión iniciada correctamente.");
    } catch (cause: unknown) {
      if (mountedRef.current) {
        setError(formatError(cause, "No se pudo iniciar sesión en Zoomouse."));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleEnrollDirect = async () => {
    if (session === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const enrolled = await wanClient.enrollHostDevice(session.accessToken, pcName);
      if (!mountedRef.current) return;
      setHostDevice(enrolled);
      savePersistedWanState({ session, hostDevice: enrolled });
      setNotice(`Equipo «${enrolled.name}» vinculado como host Windows.`);
    } catch (cause: unknown) {
      if (mountedRef.current) {
        setError(formatError(cause, "No se pudo vincular este PC."));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handlePairWithCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (session === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const enrolled = await wanClient.pairHostWithCode(
        session.accessToken,
        pairingCode,
        pcName,
      );
      if (!mountedRef.current) return;
      setHostDevice(enrolled);
      setPairingCode("");
      savePersistedWanState({ session, hostDevice: enrolled });
      setNotice(`Equipo «${enrolled.name}» vinculado mediante código.`);
    } catch (cause: unknown) {
      if (mountedRef.current) {
        setError(
          formatError(cause, "No se pudo vincular este PC con el código ingresado."),
        );
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleRevoke = async () => {
    if (session === null || hostDevice === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await wanClient.revokeDevice(session.accessToken, hostDevice.id);
      if (!mountedRef.current) return;
      setHostDevice(null);
      setActiveSessions([]);
      savePersistedWanState({ session, hostDevice: null });
      setNotice("Este PC fue desvinculado del acceso por Internet.");
    } catch (cause: unknown) {
      if (mountedRef.current) {
        setError(formatError(cause, "No se pudo desvincular este PC."));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleSignOut = () => {
    clearPersistedWanState();
    setSession(null);
    setHostDevice(null);
    setEntitlement(null);
    setActiveSessions([]);
    setPairingCode("");
    setError(null);
    setNotice("Sesión en la nube cerrada en este equipo.");
  };

  const badgeLabel = getBadgeLabel(entitlement, hostDevice);
  const isProActive = entitlement?.plan === "pro" && entitlement.active;
  const hostSessions =
    hostDevice !== null
      ? activeSessions.filter((item) => item.hostDeviceId === hostDevice.id)
      : activeSessions;

  return (
    <section className="card" aria-label="Acceso por Internet (Pro)">
      <div className="row">
        <h2>Acceso por Internet (Pro)</h2>
        <span
          className={
            badgeLabel === "PRO · CONECTADO" ? "badge badge-pro" : "badge"
          }
        >
          {badgeLabel}
        </span>
      </div>

      {session === null ? (
        <form className="wan-form" onSubmit={(event) => { void handleLogin(event); }}>
          <p className="muted">
            Inicia sesión con tu cuenta de Zoomouse para vincular este PC y
            acceder desde fuera de tu red local.
          </p>
          <label>
            Correo
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.currentTarget.value);
              }}
              placeholder="tu@correo.com"
            />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => {
                setPassword(event.currentTarget.value);
              }}
              placeholder="••••••••"
            />
          </label>
          <div className="wan-actions">
            <button type="submit" disabled={busy}>
              {busy ? "Iniciando sesión…" : "Iniciar sesión"}
            </button>
            <a
              className="wan-link"
              href={DASHBOARD_URL}
              target="_blank"
              rel="noreferrer noopener"
            >
              Crear cuenta o ver planes
            </a>
          </div>
        </form>
      ) : (
        <>
          <dl>
            <div>
              <dt>Cuenta</dt>
              <dd>{session.email}</dd>
            </div>
            <div>
              <dt>Plan</dt>
              <dd>{isProActive ? "Zoomouse Pro (activo)" : "Gratis (solo LAN)"}</dd>
            </div>
            {hostDevice !== null && (
              <>
                <div>
                  <dt>Equipo vinculado</dt>
                  <dd>{hostDevice.name}</dd>
                </div>
                <div>
                  <dt>Estado del host</dt>
                  <dd>{formatDeviceStatus(hostDevice.status)}</dd>
                </div>
              </>
            )}
          </dl>

          {!isProActive && (
            <div className="wan-upgrade">
              <p className="muted">
                Tu cuenta está en el plan gratuito (solo LAN). El acceso por
                Internet es exclusivo de Zoomouse Pro; actívalo desde la app
                Android con Google Play y vuelve a pulsar «Actualizar nube».
              </p>
              <a
                className="wan-link"
                href={DASHBOARD_URL}
                target="_blank"
                rel="noreferrer noopener"
              >
                Ver estado de cuenta en el panel web
              </a>
            </div>
          )}

          {isProActive && hostDevice === null && (
            <div className="wan-form">
              <label>
                Nombre de este PC
                <input
                  type="text"
                  value={pcName}
                  onChange={(event) => {
                    setPcName(event.currentTarget.value);
                  }}
                  placeholder="Windows PC"
                />
              </label>
              <div className="wan-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void handleEnrollDirect();
                  }}
                >
                  {busy ? "Vinculando…" : "Vincular este PC"}
                </button>
              </div>
              <form
                className="wan-form"
                onSubmit={(event) => {
                  void handlePairWithCode(event);
                }}
              >
                <label>
                  Código de vinculación (6 caracteres del panel web)
                  <input
                    type="text"
                    maxLength={6}
                    value={pairingCode}
                    onChange={(event) => {
                      setPairingCode(event.currentTarget.value.toUpperCase());
                    }}
                    placeholder="ABC123"
                  />
                </label>
                <div className="wan-actions">
                  <button
                    type="submit"
                    className="secondary"
                    disabled={busy || pairingCode.trim().length < 6}
                  >
                    Vincular con código
                  </button>
                </div>
              </form>
            </div>
          )}

          {isProActive && hostDevice !== null && (
            <div className="wan-sessions-block">
              <p>
                <strong>Sesiones remotas activas ({hostSessions.length})</strong>
              </p>
              {hostSessions.length === 0 ? (
                <p className="muted">
                  No hay sesiones remotas activas en este momento.
                </p>
              ) : (
                <ul className="wan-sessions">
                  {hostSessions.map((item) => (
                    <li key={item.id}>
                      <span>{item.controllerName}</span>
                      <span className="muted">
                        {formatSessionStatus(item.status)} · {item.createdAt}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="wan-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                void syncAccount(session);
              }}
            >
              Actualizar nube
            </button>
            {hostDevice !== null && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  void handleRevoke();
                }}
              >
                Desvincular este PC
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={handleSignOut}
            >
              Cerrar sesión
            </button>
          </div>
        </>
      )}

      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        El acceso LAN local sigue siendo gratuito y sin cuenta. Incluso con
        Acceso por Internet (Pro), la aprobación local y el control de entradas
        permanecen siempre bajo control de Windows.
      </p>
    </section>
  );
}
