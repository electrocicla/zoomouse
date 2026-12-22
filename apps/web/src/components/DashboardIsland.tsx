import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Crown,
  KeyRound,
  Monitor,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Unlink,
} from "lucide-react";
import { apiClient, ZoomouseApiError } from "../services/api-client.ts";
import type {
  EnrolledDevice,
  EntitlementState,
  PairingCodeResponse,
  PlanCycle,
  UserProfile,
  WanSession,
} from "../types/api.ts";
import { DeleteAccountModal } from "./DeleteAccountModal.tsx";
import { PairingCodeCard } from "./PairingCodeCard.tsx";

function formatShortDate(iso: string | null): string {
  if (!iso) {
    return "Reciente";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("es-CL", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function DashboardIsland() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementState | null>(null);
  const [devices, setDevices] = useState<readonly EnrolledDevice[]>([]);
  const [sessions, setSessions] = useState<readonly WanSession[]>([]);
  const [pairing, setPairing] = useState<PairingCodeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setBannerError(null);

    if (!apiClient.getStoredTokens()) {
      window.location.assign("/login");
      return;
    }

    try {
      const profile = await apiClient.getMe();
      setUser(profile);
      const [ent, devList, wanList] = await Promise.all([
        apiClient.getEntitlements(),
        apiClient.listDevices(),
        apiClient.listWanSessions().catch((): readonly WanSession[] => []),
      ]);
      setEntitlement(ent);
      setDevices(devList);
      setSessions(wanList);
    } catch (error: unknown) {
      if (error instanceof ZoomouseApiError && error.status === 401) {
        apiClient.clearSession();
        window.location.assign("/login");
        return;
      }
      setBannerError(
        error instanceof Error
          ? error.message
          : "No se pudo cargar tu panel de control.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleGeneratePairing = async () => {
    setBusyAction("pairing");
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const result = await apiClient.createPairingCode();
      setPairing(result);
    } catch (error: unknown) {
      setBannerError(
        error instanceof Error
          ? error.message
          : "No se pudo generar el código de vinculación.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivatePro = async (planCycle: PlanCycle) => {
    setBusyAction(`pro-${planCycle}`);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const updated = await apiClient.activatePro({
        planCycle,
        provider: "web",
      });
      setEntitlement(updated);
      setBannerSuccess(
        `Suscripción Zoomouse Pro (${planCycle === "annual" ? "anual" : "mensual"}) activada.`,
      );
    } catch (error: unknown) {
      setBannerError(
        error instanceof Error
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
      setBannerSuccess("Renovación automática de Zoomouse Pro cancelada.");
    } catch (error: unknown) {
      setBannerError(
        error instanceof Error
          ? error.message
          : "No se pudo cancelar la suscripción.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusyAction(`device-${deviceId}`);
    setBannerError(null);
    try {
      await apiClient.revokeDevice(deviceId);
      setDevices((prev) => prev.filter((item) => item.id !== deviceId));
      setBannerSuccess("Dispositivo revocado correctamente.");
    } catch (error: unknown) {
      setBannerError(
        error instanceof Error
          ? error.message
          : "No se pudo revocar el dispositivo.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(`session-${sessionId}`);
    setBannerError(null);
    try {
      await apiClient.revokeWanSession(sessionId);
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      setBannerSuccess("Sesión WAN cerrada.");
    } catch (error: unknown) {
      setBannerError(
        error instanceof Error
          ? error.message
          : "No se pudo cerrar la sesión WAN.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await apiClient.deleteAccount();
      window.location.assign("/");
    } catch (error: unknown) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "No se pudo eliminar la cuenta.",
      );
      setIsDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-16">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="h-44 animate-pulse rounded-3xl bg-zm-surface" />
          <div className="h-44 animate-pulse rounded-3xl bg-zm-surface" />
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const isPro = entitlement?.proActive ?? false;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zm-lime">
            PANEL DE CONTROL
          </span>
          <h1 className="mt-1 font-display text-3xl font-bold text-zm-text">
            Hola, {user.displayName}
          </h1>
          <p className="text-sm text-zm-muted">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadDashboard();
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-zm-border bg-zm-surface px-4 py-2 text-xs font-semibold text-zm-text hover:border-zm-lime/50"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Sincronizar</span>
        </button>
      </div>

      {bannerError ? (
        <div
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          role="alert"
        >
          {bannerError}
        </div>
      ) : null}

      {bannerSuccess ? (
        <div
          className="rounded-2xl border border-zm-lime/40 bg-zm-lime/10 px-4 py-3 text-sm text-zm-lime"
          role="status"
        >
          {bannerSuccess}
        </div>
      ) : null}

      <section className="rounded-3xl border border-zm-border bg-zm-surface/85 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-zm-lime/30 bg-zm-lime/10 text-zm-lime">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-zm-text">
                Estado de Suscripción
              </h2>
              <p className="mt-1 text-sm text-zm-muted">
                {isPro
                  ? `Zoomouse Pro activo (${entitlement?.planCycle === "annual" ? "Plan Anual" : "Plan Mensual"}). Acceso WAN Zero-Trust habilitado.`
                  : "Plan LAN Gratis activo. Activa Pro para habilitar sesiones WAN por Internet."}
              </p>
            </div>
          </div>

          <span
            className={`rounded-full px-3 py-1 font-mono text-xs font-bold ${
              isPro
                ? "bg-zm-lime text-zm-bg"
                : "border border-zm-border bg-zm-bg text-zm-muted"
            }`}
          >
            {isPro ? "PRO ACTIVO" : "LAN GRATIS"}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          {isPro ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                void handleCancelPro();
              }}
              className="rounded-xl border border-zm-border bg-zm-bg px-4 py-2 text-xs font-semibold text-zm-muted hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-50"
            >
              {busyAction === "cancel-pro" ? "Cancelando..." : "Cancelar renovación Pro"}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  void handleActivatePro("monthly");
                }}
                className="rounded-xl bg-zm-lime px-4 py-2 text-xs font-bold text-zm-bg hover:bg-zm-lime-hover disabled:opacity-50"
              >
                {busyAction === "pro-monthly" ? "Activando..." : "Activar Pro Mensual ($3.99)"}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  void handleActivatePro("annual");
                }}
                className="rounded-xl border border-zm-lime/40 bg-zm-lime/10 px-4 py-2 text-xs font-bold text-zm-lime hover:bg-zm-lime/20 disabled:opacity-50"
              >
                {busyAction === "pro-annual" ? "Activando..." : "Activar Pro Anual ($2.99/mes)"}
              </button>
            </>
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-3xl border border-zm-border bg-zm-surface/85 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-zm-text">
              Dispositivos vinculados ({devices.length})
            </h2>
            <p className="text-xs text-zm-muted">
              Genera un código de un solo uso para vincular tu host Windows o cliente Android.
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleGeneratePairing();
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-zm-lime px-4 py-2 text-xs font-bold text-zm-bg hover:bg-zm-lime-hover disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            <span>
              {busyAction === "pairing" ? "Generando..." : "Generar código de vinculación"}
            </span>
          </button>
        </div>

        {pairing ? (
          <PairingCodeCard pairing={pairing} onDismiss={() => setPairing(null)} />
        ) : null}

        {devices.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zm-border bg-zm-bg/60 p-6 text-center text-sm text-zm-muted">
            Aún no tienes dispositivos vinculados a tu cuenta WAN.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-zm-border bg-zm-bg/80 p-4"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zm-border bg-zm-surface text-zm-cyan">
                    {device.platform === "android" ? (
                      <Smartphone className="h-5 w-5" />
                    ) : (
                      <Monitor className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-zm-text">{device.name}</p>
                    <p className="font-mono text-[11px] text-zm-muted">
                      {device.platform.toUpperCase()} · {device.status} ·{" "}
                      {formatShortDate(device.lastSeenAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `device-${device.id}`}
                  onClick={() => {
                    void handleRevokeDevice(device.id);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-zm-border px-3 py-1.5 text-xs font-medium text-zm-muted hover:border-red-400/50 hover:text-red-300"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  <span>Revocar</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-3xl border border-zm-border bg-zm-surface/85 p-6">
        <div className="flex items-center gap-2.5">
          <Activity className="h-5 w-5 text-zm-cyan" />
          <h2 className="font-display text-lg font-bold text-zm-text">
            Sesiones WAN activas ({sessions.length})
          </h2>
        </div>

        {sessions.length === 0 ? (
          <p className="text-sm text-zm-muted">
            No hay sesiones WAN activas en este momento.
          </p>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zm-border bg-zm-bg/80 p-4"
              >
                <div>
                  <p className="text-sm font-semibold text-zm-text">
                    {session.hostDeviceName}
                    {session.clientDeviceName ? ` ← ${session.clientDeviceName}` : ""}
                  </p>
                  <p className="font-mono text-[11px] text-zm-muted">
                    Estado: {session.status} · Región: {session.region ?? "Edge"} ·{" "}
                    {formatShortDate(session.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `session-${session.id}`}
                  onClick={() => {
                    void handleRevokeSession(session.id);
                  }}
                  className="rounded-xl border border-zm-border px-3 py-1.5 text-xs font-medium text-zm-muted hover:border-red-400/50 hover:text-red-300"
                >
                  Cerrar sesión
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-red-500/30 bg-red-950/15 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-red-400" />
            <div>
              <h2 className="font-display text-base font-bold text-red-200">Zona de peligro</h2>
              <p className="text-xs text-red-200/70">
                Elimina permanentemente tu cuenta, dispositivos y tokens WAN.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
          >
            <Trash2 className="h-4 w-4" />
            <span>Eliminar cuenta</span>
          </button>
        </div>
      </section>

      {showDeleteModal ? (
        <DeleteAccountModal
          email={user.email}
          isDeleting={isDeleting}
          errorMessage={deleteError}
          onCancel={() => {
            setShowDeleteModal(false);
            setDeleteError(null);
          }}
          onConfirm={handleConfirmDeleteAccount}
        />
      ) : null}
    </div>
  );
}
