import { useEffect, useState } from "react";
import { LayoutDashboard, LogIn, LogOut, Menu, UserPlus, X } from "lucide-react";
import { apiClient } from "../services/api-client.ts";
import type { UserProfile } from "../types/api.ts";

interface NavbarIslandProps {
  readonly currentPath: string;
}

export function NavbarIsland({ currentPath }: NavbarIslandProps) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const tokens = apiClient.getStoredTokens();
    if (!tokens) {
      setIsReady(true);
      return;
    }
    void apiClient
      .getMe()
      .then((profile) => {
        if (active) {
          setUser(profile);
        }
      })
      .catch(() => {
        apiClient.clearSession();
        if (active) {
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsReady(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    await apiClient.logout();
    setUser(null);
    if (currentPath === "/dashboard") {
      window.location.assign("/");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zm-border/80 bg-zm-bg/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
        <a
          href="/"
          className="group flex items-center gap-3 focus:outline-none"
          aria-label="Zoomouse inicio"
        >
          <img
            src="/images/zoomouse-logo.png"
            alt="Zoomouse"
            className="h-9 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <span className="hidden rounded-full border border-zm-lime/30 bg-zm-lime/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-zm-lime sm:inline-flex">
            0.2.5
          </span>
        </a>

        <nav className="hidden items-center gap-6 text-sm font-medium text-zm-muted md:flex">
          <a
            href="/#descargas"
            className="transition-colors hover:text-zm-text"
          >
            Descargas
          </a>
          <a
            href="/#caracteristicas"
            className="transition-colors hover:text-zm-text"
          >
            Arquitectura
          </a>
          <a
            href="/#precios"
            className="transition-colors hover:text-zm-text"
          >
            Precios
          </a>
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          {!isReady ? (
            <div className="h-9 w-36 animate-pulse rounded-xl bg-zm-surface" />
          ) : user ? (
            <>
              <a
                href="/dashboard"
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors ${
                  currentPath === "/dashboard"
                    ? "border-zm-lime/60 bg-zm-lime/15 text-zm-lime"
                    : "border-zm-border bg-zm-surface text-zm-text hover:border-zm-lime/40"
                }`}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>Panel</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-zm-border bg-transparent px-3.5 py-2 text-sm font-medium text-zm-muted transition-colors hover:border-red-400/40 hover:text-red-300"
              >
                <LogOut className="h-4 w-4" />
                <span>Salir</span>
              </button>
            </>
          ) : (
            <>
              <a
                href="/login"
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
                  currentPath === "/login"
                    ? "border-zm-lime/50 text-zm-lime"
                    : "border-zm-border text-zm-text hover:border-zm-lime/40"
                }`}
              >
                <LogIn className="h-4 w-4" />
                <span>Iniciar sesión</span>
              </a>
              <a
                href="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-zm-lime px-4 py-2 text-sm font-semibold text-zm-bg transition-colors hover:bg-zm-lime-hover"
              >
                <UserPlus className="h-4 w-4" />
                <span>Crear cuenta</span>
              </a>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zm-border bg-zm-surface text-zm-text md:hidden"
          aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="border-t border-zm-border bg-zm-surface px-6 py-4 md:hidden">
          <div className="flex flex-col gap-3 text-sm font-medium">
            <a href="/#descargas" onClick={() => setMobileOpen(false)} className="py-1.5 text-zm-muted hover:text-zm-text">
              Descargas
            </a>
            <a href="/#caracteristicas" onClick={() => setMobileOpen(false)} className="py-1.5 text-zm-muted hover:text-zm-text">
              Arquitectura
            </a>
            <a href="/#precios" onClick={() => setMobileOpen(false)} className="py-1.5 text-zm-muted hover:text-zm-text">
              Precios
            </a>
            <div className="mt-2 flex flex-col gap-2 border-t border-zm-border pt-3">
              {user ? (
                <>
                  <a
                    href="/dashboard"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-zm-lime px-4 py-2.5 text-sm font-semibold text-zm-bg"
                  >
                    <LayoutDashboard className="h-4 w-4" />
                    <span>Ir al panel ({user.displayName})</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void handleLogout();
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zm-border px-4 py-2.5 text-sm font-medium text-zm-muted"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Cerrar sesión</span>
                  </button>
                </>
              ) : (
                <>
                  <a
                    href="/login"
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zm-border px-4 py-2.5 text-sm font-medium text-zm-text"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Iniciar sesión</span>
                  </a>
                  <a
                    href="/register"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-zm-lime px-4 py-2.5 text-sm font-semibold text-zm-bg"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Crear cuenta</span>
                  </a>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
