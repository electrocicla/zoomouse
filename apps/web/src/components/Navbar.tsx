import { useAuth } from "../context/AuthContext.tsx";
import { useRouter } from "../context/RouterContext.tsx";
import { LogOutIcon, ZoomouseMark } from "./Icons.tsx";

export function Navbar() {
  const { path, navigate } = useRouter();
  const { user, isAuthenticated, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <header className="zm-header">
      <div className="zm-container zm-header-inner">
        <a
          href="/"
          className="zm-brand"
          onClick={(event) => {
            event.preventDefault();
            navigate("/");
          }}
        >
          <ZoomouseMark width={34} height={34} />
          <span className="zm-wordmark">zoomouse</span>
        </a>

        <nav className="zm-nav" aria-label="Navegación principal">
          <a
            href="/#precios"
            className="zm-nav-link"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#precios");
            }}
          >
            Precios
          </a>
          <a
            href="/#seguridad"
            className="zm-nav-link"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#seguridad");
            }}
          >
            Seguridad
          </a>
          <a
            href="/#descargas"
            className="zm-nav-link"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#descargas");
            }}
          >
            Descargas
          </a>
        </nav>

        <div className="zm-header-actions">
          {isAuthenticated && user ? (
            <>
              <button
                type="button"
                className={
                  path === "/dashboard"
                    ? "zm-btn zm-btn-primary zm-btn-sm"
                    : "zm-btn zm-btn-secondary zm-btn-sm"
                }
                onClick={() => navigate("/dashboard")}
              >
                Panel Pro
              </button>
              <button
                type="button"
                className="zm-btn zm-btn-ghost zm-btn-sm"
                onClick={() => {
                  void handleLogout();
                }}
                aria-label="Cerrar sesión"
                title={`Cerrar sesión (${user.email})`}
              >
                <LogOutIcon />
                <span className="zm-hide-mobile">Salir</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="zm-btn zm-btn-ghost zm-btn-sm"
                onClick={() => navigate("/login")}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                className="zm-btn zm-btn-primary zm-btn-sm"
                onClick={() => navigate("/register")}
              >
                Crear cuenta
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
