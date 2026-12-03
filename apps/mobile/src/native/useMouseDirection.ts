import { useCallback, useEffect, useRef, useState } from "react";
import { NativeModules } from "react-native";
import {
  DEFAULT_MOUSE_DIRECTION,
  parseMouseDirection,
  type MouseDirection,
} from "../domain/mouse-movement";

interface PreferencesPort {
  getLiveMouseDirection(): Promise<unknown>;
  setLiveMouseDirection(value: MouseDirection): Promise<unknown>;
}
function preferences(): PreferencesPort {
  const candidate: unknown = NativeModules.ZoomouseSecureLan;
  if (typeof candidate !== "object" || candidate === null)
    throw new Error("Preferencias no disponibles");
  const fields = candidate as Record<string, unknown>;
  if (
    typeof fields.getLiveMouseDirection !== "function" ||
    typeof fields.setLiveMouseDirection !== "function"
  )
    throw new Error("Actualiza la APK para guardar la dirección");
  return fields as unknown as PreferencesPort;
}

export function useMouseDirection() {
  const [direction, setDirection] = useState<MouseDirection>(
    DEFAULT_MOUSE_DIRECTION,
  );
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const revision = useRef(0);
  const writing = useRef(false);
  const pending = useRef<Readonly<{
    value: MouseDirection;
    revision: number;
  }> | null>(null);
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    const initialRevision = revision.current;
    try {
      void preferences()
        .getLiveMouseDirection()
        .then((value) => {
          const saved = parseMouseDirection(value);
          if (!cancelled && revision.current === initialRevision)
            setDirection(saved);
        })
        .catch(() => {
          if (!cancelled && revision.current === initialRevision)
            setError("No se pudo leer la preferencia guardada.");
        });
    } catch {
      if (mounted.current) setError("No se pudo leer la preferencia guardada.");
    }
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, []);
  const selectDirection = useCallback((value: MouseDirection) => {
    const current = ++revision.current;
    setDirection(value);
    setError(null);
    pending.current = { value, revision: current };
    if (writing.current) return;
    writing.current = true;
    void (async () => {
      try {
        while (pending.current) {
          const next = pending.current;
          pending.current = null;
          try {
            await preferences().setLiveMouseDirection(next.value);
          } catch {
            if (mounted.current && next.revision === revision.current)
              setError(
                "Dirección activa; no se pudo guardar para la próxima vez.",
              );
          }
        }
      } finally {
        writing.current = false;
      }
    })();
  }, []);
  return { direction, selectDirection, error };
}
