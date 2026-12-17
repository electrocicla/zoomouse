import { useEffect, useState, type FormEvent } from "react";
import { ShieldIcon, ZoomouseMark } from "../components/Icons.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { useRouter } from "../context/RouterContext.tsx";
import { ZoomouseApiError } from "../services/api-client.ts";

interface AuthPageProps {
  readonly mode: "login" | "register";
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function AuthPage({ mode }: AuthPageProps) {
  const { navigate } = useRouter();
  const { isAuthenticated, isLoading, login, register } = useAuth();
  const [displayName, setDisplayName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const isRegister = mode === "register";

  useEffect(() => {
    setErrorMessage(null);
  }, [mode]);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      navigate("/dashboard", { replace: true });
    }
  }, [isLoading, isAuthenticated, navigate]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedName = displayName.trim();

    if (isRegister && trimmedName.length < 2) {
      setErrorMessage("Ingresa tu nombre (al menos 2 caracteres).");
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      setErrorMessage("Ingresa un correo electrónico válido.");
      return;
    }
    if (password.length < 8) {
      setErrorMessage("La contraseña debe tener al menos 8 caracteres.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (isRegister) {
        await register({
          email: normalizedEmail,
          password,
          displayName: trimmedName,
        });
      } else {
        await login({
          email: normalizedEmail,
          password,
        });
      }
      navigate("/dashboard", { replace: true });
    } catch (error) {
      if (error instanceof ZoomouseApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("No se pudo autenticar tu cuenta. Inténtalo nuevamente.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="zm-auth-wrap">
      <div className="zm-card zm-auth-card">
        <div className="zm-auth-head">
          <ZoomouseMark width={42} height={42} />
          <span className="zm-overline-inline">
            {isRegister ? "CUENTA CLOUD ZOOMOUSE" : "BIENVENIDO DE VUELTA"}
          </span>
          <h1 className="zm-h2">
            {isRegister ? "Crea tu cuenta Zoomouse" : "Inicia sesión en Zoomouse"}
          </h1>
          <p className="zm-muted zm-text-sm">
            {isRegister
              ? "Administra tus dispositivos Windows y Android, códigos Zero-Trust y tu suscripción Internet Pro."
              : "Accede a tu panel para gestionar dispositivos vinculados, sesiones remotas y tu plan Pro."}
          </p>
        </div>

        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="zm-form"
          noValidate
        >
          {isRegister ? (
            <label className="zm-field">
              <span className="zm-label">Nombre visible</span>
              <input
                type="text"
                className="zm-input"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Tu nombre"
                autoComplete="name"
                required
                disabled={isSubmitting}
              />
            </label>
          ) : null}

          <label className="zm-field">
            <span className="zm-label">Correo electrónico</span>
            <input
              type="email"
              className="zm-input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="tu@correo.com"
              autoComplete="email"
              required
              disabled={isSubmitting}
            />
          </label>

          <label className="zm-field">
            <span className="zm-label">Contraseña</span>
            <input
              type="password"
              className="zm-input"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Mínimo 8 caracteres"
              autoComplete={isRegister ? "new-password" : "current-password"}
              required
              minLength={8}
              disabled={isSubmitting}
            />
          </label>

          {errorMessage ? (
            <p className="zm-alert zm-alert-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            className="zm-btn zm-btn-primary zm-btn-block"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? isRegister
                ? "Creando cuenta..."
                : "Iniciando sesión..."
              : isRegister
                ? "Crear cuenta"
                : "Iniciar sesión"}
          </button>
        </form>

        <div className="zm-auth-switch">
          {isRegister ? (
            <p className="zm-muted zm-text-sm">
              ¿Ya tienes cuenta?{" "}
              <button
                type="button"
                className="zm-link-btn"
                onClick={() => navigate("/login")}
              >
                Inicia sesión
              </button>
            </p>
          ) : (
            <p className="zm-muted zm-text-sm">
              ¿Aún no tienes cuenta?{" "}
              <button
                type="button"
                className="zm-link-btn"
                onClick={() => navigate("/register")}
              >
                Crear una cuenta
              </button>
            </p>
          )}
        </div>

        <div className="zm-auth-note">
          <ShieldIcon width={16} height={16} />
          <span>
            El modo red local (LAN) nunca requiere cuenta ni inicio de sesión.
          </span>
        </div>
      </div>
    </div>
  );
}
