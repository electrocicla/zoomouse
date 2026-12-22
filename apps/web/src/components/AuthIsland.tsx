import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Lock, Mail, ShieldCheck, User } from "lucide-react";
import { apiClient, ZoomouseApiError } from "../services/api-client.ts";

interface AuthIslandProps {
  readonly mode: "login" | "register";
}

export function AuthIsland({ mode }: AuthIslandProps) {
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [displayName, setDisplayName] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (apiClient.getStoredTokens()) {
      void apiClient
        .getMe()
        .then(() => {
          window.location.assign("/dashboard");
        })
        .catch(() => {
          apiClient.clearSession();
        });
    }
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setErrorMessage("Completa tu correo y contraseña para continuar.");
      return;
    }

    if (mode === "register" && password.length < 8) {
      setErrorMessage("La contraseña debe tener al menos 8 caracteres.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await apiClient.login({ email: normalizedEmail, password });
      } else {
        const trimmedName =
          displayName.trim() || normalizedEmail.split("@")[0] || "Usuario";
        await apiClient.register({
          email: normalizedEmail,
          password,
          displayName: trimmedName,
        });
      }
      window.location.assign("/dashboard");
    } catch (error: unknown) {
      if (error instanceof ZoomouseApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("No se pudo autenticar tu cuenta. Inténtalo nuevamente.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isLogin = mode === "login";

  return (
    <div className="mx-auto flex max-w-md flex-col px-6 py-16">
      <div className="rounded-3xl border border-zm-border bg-zm-surface/90 p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <img
            src="/images/zoomouse-icon.png"
            alt="Zoomouse"
            className="h-14 w-14 rounded-2xl border border-zm-lime/30 bg-zm-bg p-1.5"
          />
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-zm-lime/30 bg-zm-lime/10 px-3 py-0.5 font-mono text-[11px] font-semibold text-zm-lime">
            <ShieldCheck className="h-3.5 w-3.5" />
            CUENTA ZERO-TRUST WAN
          </span>
          <h1 className="mt-3 font-display text-2xl font-bold text-zm-text">
            {isLogin ? "Inicia sesión en Zoomouse" : "Crea tu cuenta de Zoomouse"}
          </h1>
          <p className="mt-2 text-sm text-zm-muted">
            {isLogin
              ? "Administra tus dispositivos Windows, códigos de vinculación y suscripción Pro."
              : "Vincula tus PCs Windows y accede de forma segura desde cualquier red con Zoomouse Pro."}
          </p>
        </div>

        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="mt-7 space-y-4"
        >
          {!isLogin ? (
            <label className="block">
              <span className="text-xs font-medium text-zm-muted">Nombre visible (opcional)</span>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zm-muted" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Tu nombre"
                  autoComplete="name"
                  disabled={submitting}
                  className="w-full rounded-xl border border-zm-border bg-zm-bg py-2.5 pr-4 pl-10 text-sm text-zm-text placeholder:text-zm-muted/50 focus:border-zm-lime focus:outline-none"
                />
              </div>
            </label>
          ) : null}

          <label className="block">
            <span className="text-xs font-medium text-zm-muted">Correo electrónico</span>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zm-muted" />
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nombre@ejemplo.com"
                autoComplete="email"
                required
                disabled={submitting}
                className="w-full rounded-xl border border-zm-border bg-zm-bg py-2.5 pr-4 pl-10 text-sm text-zm-text placeholder:text-zm-muted/50 focus:border-zm-lime focus:outline-none"
              />
            </div>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-zm-muted">Contraseña</span>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zm-muted" />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isLogin ? "••••••••" : "Mínimo 8 caracteres"}
                autoComplete={isLogin ? "current-password" : "new-password"}
                required
                disabled={submitting}
                className="w-full rounded-xl border border-zm-border bg-zm-bg py-2.5 pr-4 pl-10 text-sm text-zm-text placeholder:text-zm-muted/50 focus:border-zm-lime focus:outline-none"
              />
            </div>
          </label>

          {errorMessage ? (
            <p
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
              role="alert"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zm-lime px-4 py-3 text-sm font-bold text-zm-bg transition-colors hover:bg-zm-lime-hover disabled:opacity-50"
          >
            <span>
              {submitting
                ? isLogin
                  ? "Ingresando..."
                  : "Creando cuenta..."
                : isLogin
                  ? "Iniciar sesión"
                  : "Crear cuenta"}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-zm-muted">
          {isLogin ? "¿Aún no tienes cuenta? " : "¿Ya tienes cuenta? "}
          <a
            href={isLogin ? "/register" : "/login"}
            className="font-semibold text-zm-lime hover:underline"
          >
            {isLogin ? "Créala gratis aquí" : "Inicia sesión aquí"}
          </a>
        </p>
      </div>
    </div>
  );
}
