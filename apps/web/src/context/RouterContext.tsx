import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type AppRoute = "/" | "/login" | "/register" | "/dashboard";

interface RouterContextValue {
  readonly path: string;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function normalizePathname(rawPath: string): string {
  if (!rawPath || rawPath === "/") {
    return "/";
  }
  const withoutTrailing = rawPath.replace(/\/+$/, "");
  return withoutTrailing.length > 0 ? withoutTrailing : "/";
}

export function RouterProvider({ children }: { readonly children: ReactNode }) {
  const [path, setPath] = useState<string>(() =>
    normalizePathname(window.location.pathname),
  );

  useEffect(() => {
    const handlePopState = () => {
      setPath(normalizePathname(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  const navigate = useCallback(
    (to: string, options?: { readonly replace?: boolean }) => {
      const [rawRoute = "/", hashPart] = to.split("#");
      const targetPath = normalizePathname(rawRoute || "/");
      const targetUrl = hashPart ? `${targetPath}#${hashPart}` : targetPath;

      if (options?.replace) {
        window.history.replaceState({}, "", targetUrl);
      } else {
        window.history.pushState({}, "", targetUrl);
      }

      setPath(targetPath);

      if (hashPart) {
        window.requestAnimationFrame(() => {
          const section = document.getElementById(hashPart);
          if (section) {
            section.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [],
  );

  const value = useMemo<RouterContextValue>(
    () => ({ path, navigate }),
    [path, navigate],
  );

  return (
    <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
  );
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) {
    throw new Error("useRouter must be used inside RouterProvider");
  }
  return ctx;
}
