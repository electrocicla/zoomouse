import { useCallback, useEffect, useState } from "react";
import { DeleteAccountModal } from "../components/DeleteAccountModal.tsx";
import {
  GlobeIcon,
  KeyIcon,
  MonitorIcon,
  RefreshIcon,
  ShieldIcon,
  SmartphoneIcon,
  TrashIcon,
  WifiIcon,
} from "../components/Icons.tsx";
import { PairingCodeCard } from "../components/PairingCodeCard.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { useRouter } from "../context/RouterContext.tsx";
import { apiClient, ZoomouseApiError } from "../services/api-client.ts";
import type {
  EnrolledDevice,
  EntitlementState,
  PairingCodeResponse,
  PlanCycle,
  WanSession,
} from "../types/api.ts";

function formatDate(iso: string | null): string {
  if (!iso) {
    return "Sin fecha definida";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("es", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function deviceStatusLabel(status: EnrolledDevice["status"]): string {
  if (status === "online") {
    return "En línea";
  }
  if (status === "revoked") {
    return "Revocado";
  }
  return "Desconectado";
}

function sessionStatusLabel(status: WanSession["status"]): string {
  if (status === "active") {
    return "Activa";
  }
  if (status === "connecting") {
    return "Conectando";
  }
  return "Cerrada";
}

export function DashboardPage() {
  const { navigate } = useRouter();
  const { user, isAuthenticated, isLoading: authLoading, deleteAccount } = useAuth();

  const [entitlement, setEntitlement] = useState<EntitlementState | null>(null);
  const [devices, setDevices] = useState<readonly EnrolledDevice[]>([]);
  const [sessions, setSessions] = useState<readonly WanSession[]>([]);
  const [selectedCycle, setSelectedCycle] = useState<PlanCycle>("monthly");
  const [pairingCode, setPairingCode] = useState<PairingCodeResponse | null>(null);

  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      navigate("/login", { replace: true });
    }
  }, [authLoading, isAuthenticated, navigate]);

  const loadDashboard = useCallback(async () => {
    setIsLoadingData(true);
    setBannerError(null);
    try {
      const [entitlementData, deviceList, sessionList] = await Promise.all([
        apiClient.getEntitlements(),
        apiClient.listDevices(),
        apiClient.listWanSessions().catch((error: unknown) => {
          if (
            error instanceof ZoomouseApiError &&
            error.code === "pro_subscription_required"
          ) {
            return [] as readonly WanSession[];
          }
          throw error;
        }),
      ]);
      setEntitlement(entitlementData);
      setDevices(deviceList);
      setSessions(sessionList);
    } catch (error) {
      if (error instanceof ZoomouseApiError) {
        setBannerError(error.message);
      } else {
        setBannerError("No se pudieron cargar los datos de tu panel.");
      }
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      void loadDashboard();
    }
  }, [authLoading, isAuthenticated, loadDashboard]);

  const handleActivatePro = async () => {
    setBusyAction("activate-pro");
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const updated = await apiClient.activatePro({
        planCycle: selectedCycle,
        provider: "web",
      });
      setEntitlement(updated);
      setBannerSuccess(
        "Zoomouse Pro activado. Ya puedes conectar tus dispositivos por Internet.",
      );
      const latestSessions = await apiClient.listWanSessions().catch(() => []);
      setSessions(latestSessions);
    } catch (error) {
      setBannerError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo activar Zoomouse Pro.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelPro = async () => {
    setBusyAction("cancel-pro");
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const updated = await apiClient.cancelPro();
      setEntitlement(updated);
      setBannerSuccess(
        "Renovación cancelada. Tu acceso en red local (LAN) seguirá siendo gratis para siempre.",
      );
    } catch (error) {
      setBannerError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo cancelar la renovación.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreatePairingCode = async () => {
    setBusyAction("pairing-code");
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const response = await apiClient.createPairingCode();
      setPairingCode(response);
    } catch (error) {
      setBannerError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo generar el código de vinculación.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string, deviceName: string) => {
    setBusyAction(`revoke-device-${deviceId}`);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await apiClient.revokeDevice(deviceId);
      setDevices((prev) => prev.filter((item) => item.id !== deviceId));
      setBannerSuccess(`Dispositivo "${deviceName}" revocado correctamente.`);
    } catch (error) {
      setBannerError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo revocar el dispositivo.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(`revoke-session-${sessionId}`);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await apiClient.revokeWanSession(sessionId);
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      setBannerSuccess("Sesión de Internet revocada inmediatamente.");
    } catch (error) {
      setBannerError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo revocar la sesión activa.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setBusyAction("delete-account");
    setDeleteError(null);
    try {
      await deleteAccount();
      setShowDeleteModal(false);
      navigate("/", { replace: true });
    } catch (error) {
      setDeleteError(
        error instanceof ZoomouseApiError
          ? error.message
          : "No se pudo eliminar tu cuenta. Inténtalo nuevamente.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="zm-container zm-loading-state">
        <p className="zm-muted">Verificando sesión de Zoomouse...</p>
      </div>
    );
  }

  const isProActive = entitlement?.proActive === true;

  return (
    <div className="zm-container zm-dashboard">
      <div className="zm-dashboard-header">
        <div>
          <span className="zm-overline-inline">PANEL DE CONTROL</span>
          <h1 className="zm-h1-sm">Hola, {user.displayName}</h1>
          <p className="zm-muted zm-text-sm">{user.email}</p>
        </div>

        <button
          type="button"
          className="zm-btn zm-btn-secondary zm-btn-sm"
          onClick={() => {
            void loadDashboard();
          }}
          disabled={isLoadingData}
        >
          <RefreshIcon />
          <span>{isLoadingData ? "Actualizando..." : "Actualizar"}</span>
        </button>
      </div>

      {bannerError ? (
        <div className="zm-alert zm-alert-error" role="alert">
          {bannerError}
        </div>
      ) : null}

      {bannerSuccess ? (
        <div className="zm-alert zm-alert-success" role="status">
          {bannerSuccess}
        </div>
      ) : null}

      <div className="zm-dashboard-grid">
        <section className="zm-card zm-dash-card zm-dash-card-wide">
          <div className="zm-card-head">
            <div className="zm-inline-label">
              {isProActive ? (
                <GlobeIcon width={18} height={18} />
              ) : (
                <WifiIcon width={18} height={18} />
              )}
              <span>PLAN Y SUSCRIPCIÓN</span>
            </div>
            <span className={isProActive ? "zm-badge-primary" : "zm-badge-warning"}>
              {isProActive ? "PRO · INTERNET ACTIVO" : "FREE · SOLO LAN"}
            </span>
          </div>

          <div className="zm-plan-summary">
            <div>
              <h2 className="zm-card-title-lg">
                {isProActive ? "Zoomouse Pro activo" : "Plan LAN Gratis"}
              </h2>
              <p className="zm-muted zm-text-sm">
                {isProActive
                  ? entitlement?.cancelAtPeriodEnd
                    ? `Renovación cancelada. Mantienes acceso Internet Pro hasta ${formatDate(entitlement.expiresAt)}.`
                    : `Acceso remoto global habilitado. Próxima renovación o vencimiento: ${formatDate(entitlement?.expiresAt ?? null)}.`
                  : "Tienes uso ilimitado en red local (LAN) gratis para siempre. Activa Zoomouse Pro para conectar desde cualquier red del mundo."}
              </p>
            </div>

            {!isProActive ? (
              <div className="zm-plan-controls">
                <div
                  className="zm-cycle-toggle zm-cycle-toggle-sm"
                  role="group"
                  aria-label="Seleccionar ciclo de Zoomouse Pro"
                >
                  <button
                    type="button"
                    className={
                      selectedCycle === "monthly"
                        ? "zm-cycle-btn zm-cycle-btn-active"
                        : "zm-cycle-btn"
                    }
                    onClick={() => setSelectedCycle("monthly")}
                  >
                    $5/mes
                  </button>
                  <button
                    type="button"
                    className={
                      selectedCycle === "annual"
                        ? "zm-cycle-btn zm-cycle-btn-active"
                        : "zm-cycle-btn"
                    }
                    onClick={() => setSelectedCycle("annual")}
                  >
                    $48/año
                  </button>
                </div>

                <button
                  type="button"
                  className="zm-btn zm-btn-primary"
                  onClick={() => {
                    void handleActivatePro();
                  }}
                  disabled={busyAction !== null}
                >
                  {busyAction === "activate-pro"
                    ? "Activando Pro..."
                    : "Activar Zoomouse Pro"}
                </button>
              </div>
            ) : (
              <div className="zm-plan-controls">
                <button
                  type="button"
                  className="zm-btn zm-btn-secondary"
                  onClick={() => {
                    void handleCancelPro();
                  }}
                  disabled={
                    busyAction !== null || entitlement?.cancelAtPeriodEnd === true
                  }
                >
                  {busyAction === "cancel-pro"
                    ? "Cancelando..."
                    : entitlement?.cancelAtPeriodEnd
                      ? "Renovación ya cancelada"
                      : "Cancelar renovación — mantiene LAN gratis"}
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="zm-card zm-dash-card">
          <div className="zm-card-head">
            <div className="zm-inline-label">
              <MonitorIcon width={18} height={18} />
              <span>DISPOSITIVOS VINCULADOS ({devices.length})</span>
            </div>
            <button
              type="button"
              className="zm-btn zm-btn-primary zm-btn-sm"
              onClick={() => {
                void handleCreatePairingCode();
              }}
              disabled={busyAction !== null}
            >
              <KeyIcon width={15} height={15} />
              <span>
                {busyAction === "pairing-code"
                  ? "Generando..."
                  : "Generar código de vinculación"}
              </span>
            </button>
          </div>

          {pairingCode ? (
            <PairingCodeCard
              pairing={pairingCode}
              onDismiss={() => setPairingCode(null)}
            />
          ) : null}

          {isLoadingData ? (
            <p className="zm-muted zm-text-sm">Cargando dispositivos...</p>
          ) : devices.length === 0 ? (
            <div className="zm-empty-box">
              <p className="zm-muted zm-text-sm">
                Todavía no tienes dispositivos vinculados. Genera un código de
                vinculación e ingrésalo en Zoomouse para Windows o Android.
              </p>
            </div>
          ) : (
            <ul className="zm-item-list">
              {devices.map((device) => {
                const revoking = busyAction === `revoke-device-${device.id}`;
                return (
                  <li key={device.id} className="zm-item-row">
                    <div className="zm-item-main">
                      <div className="zm-icon-box">
                        {device.platform === "windows" ? (
                          <MonitorIcon width={18} height={18} />
                        ) : (
                          <SmartphoneIcon width={18} height={18} />
                        )}
                      </div>
                      <div className="zm-item-info">
                        <div className="zm-item-title-row">
                          <strong>{device.name}</strong>
                          <span
                            className={
                              device.status === "online"
                                ? "zm-pill-online"
                                : "zm-pill-muted"
                            }
                          >
                            {deviceStatusLabel(device.status)}
                          </span>
                        </div>
                        <span className="zm-muted zm-text-xs">
                          {device.platform === "windows" ? "Windows PC" : "Android"}
                          {device.appVersion ? ` · v${device.appVersion}` : ""}
                          {device.lastSeenAt
                            ? ` · Última actividad: ${formatDate(device.lastSeenAt)}`
                            : ""}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="zm-btn zm-btn-ghost-danger zm-btn-sm"
                      onClick={() => {
                        void handleRevokeDevice(device.id, device.name);
                      }}
                      disabled={busyAction !== null}
                    >
                      <TrashIcon width={15} height={15} />
                      <span>{revoking ? "Revocando..." : "Revocar dispositivo"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="zm-card zm-dash-card">
          <div className="zm-card-head">
            <div className="zm-inline-label">
              <GlobeIcon width={18} height={18} />
              <span>SESIONES DE INTERNET ACTIVAS ({sessions.length})</span>
            </div>
            <span className="zm-badge-muted">WAN EDGE</span>
          </div>

          {isLoadingData ? (
            <p className="zm-muted zm-text-sm">Cargando sesiones remotas...</p>
          ) : sessions.length === 0 ? (
            <div className="zm-empty-box">
              <p className="zm-muted zm-text-sm">
                {isProActive
                  ? "No hay sesiones WAN activas en este momento. Cuando conectes desde Android fuera de tu LAN aparecerán aquí."
                  : "Activa Zoomouse Pro para iniciar y supervisar sesiones remotas por Internet."}
              </p>
            </div>
          ) : (
            <ul className="zm-item-list">
              {sessions.map((session) => {
                const revoking = busyAction === `revoke-session-${session.id}`;
                return (
                  <li key={session.id} className="zm-item-row">
                    <div className="zm-item-main">
                      <div className="zm-icon-box zm-icon-box-primary">
                        <GlobeIcon width={18} height={18} />
                      </div>
                      <div className="zm-item-info">
                        <div className="zm-item-title-row">
                          <strong>{session.hostDeviceName}</strong>
                          <span className="zm-pill-online">
                            {sessionStatusLabel(session.status)}
                          </span>
                        </div>
                        <span className="zm-muted zm-text-xs">
                          {session.clientDeviceName
                            ? `Cliente: ${session.clientDeviceName}`
                            : "Cliente Android"}
                          {session.region ? ` · Edge ${session.region}` : ""}
                          {` · ${formatDate(session.createdAt)}`}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="zm-btn zm-btn-ghost-danger zm-btn-sm"
                      onClick={() => {
                        void handleRevokeSession(session.id);
                      }}
                      disabled={busyAction !== null}
                    >
                      {revoking ? "Revocando..." : "Revocar sesión"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="zm-card zm-dash-card zm-dash-card-wide">
          <div className="zm-card-head">
            <div className="zm-inline-label">
              <ShieldIcon width={18} height={18} />
              <span>CUENTA Y PRIVACIDAD</span>
            </div>
          </div>

          <div className="zm-privacy-row">
            <div>
              <h3 className="zm-card-title">Autoservicio de eliminación de cuenta</h3>
              <p className="zm-muted zm-text-sm">
                Puedes eliminar tu cuenta de Zoomouse y todos los registros de
                dispositivos o sesiones en la nube en cualquier momento. Tu uso local
                por Wi-Fi (LAN) seguirá funcionando sin cuenta.
              </p>
            </div>
            <button
              type="button"
              className="zm-btn zm-btn-danger"
              onClick={() => {
                setDeleteError(null);
                setShowDeleteModal(true);
              }}
              disabled={busyAction !== null}
            >
              <TrashIcon width={15} height={15} />
              <span>Eliminar cuenta</span>
            </button>
          </div>
        </section>
      </div>

      {showDeleteModal ? (
        <DeleteAccountModal
          email={user.email}
          isDeleting={busyAction === "delete-account"}
          errorMessage={deleteError}
          onCancel={() => setShowDeleteModal(false)}
          onConfirm={handleConfirmDeleteAccount}
        />
      ) : null}
    </div>
  );
}
