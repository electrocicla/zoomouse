import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, NativeModules, PermissionsAndroid, Platform } from "react-native";
import {
  connectionEndpoint,
  parseLiveSnapshot,
  shouldRefreshDiscovery,
  type LiveSnapshot,
  type ViewportRequest,
} from "../domain/live-lan";
import type { RemoteCommand } from "../domain/remote-input";

interface LivePort {
  startDiscovery(): Promise<unknown>;
  liveStatus(): Promise<unknown>;
  connectLive(ip: string, port: number): Promise<unknown>;
  setLiveViewport(
    width: number,
    height: number,
    zoom: number,
    enabled: boolean,
  ): Promise<unknown>;
  disconnectLive(): Promise<unknown>;
  sendLiveInput(
    kind: string,
    dx: number,
    dy: number,
    button: string,
  ): Promise<unknown>;
  sendLiveKey(code: string, pressed: boolean): Promise<unknown>;
  sendLiveText(text: string): Promise<unknown>;
  cancelLiveText(): Promise<unknown>;
  sendLiveHotkey(keys: readonly string[]): Promise<unknown>;
  sendLiveButton(button: string, pressed: boolean): Promise<unknown>;
  setLiveFollow(enabled: boolean): Promise<unknown>;
  panLiveView(dx: number, dy: number): Promise<unknown>;
  releaseLiveInputs(): Promise<unknown>;
  forgetLiveHosts(): Promise<unknown>;
  confirmLiveComparison(): Promise<unknown>;
}
function nativePort(): LivePort {
  const candidate: unknown = NativeModules.ZoomouseSecureLan;
  if (typeof candidate !== "object" || candidate === null)
    throw new Error("Instala el APK con transporte LAN nativo.");
  const fields = candidate as Record<string, unknown>;
  if (
    ![
      "startDiscovery",
      "liveStatus",
      "connectLive",
      "disconnectLive",
      "sendLiveInput",
      "setLiveViewport",
      "sendLiveKey",
      "sendLiveText",
      "cancelLiveText",
      "sendLiveHotkey",
      "sendLiveButton",
      "setLiveFollow",
      "panLiveView",
      "releaseLiveInputs",
      "forgetLiveHosts",
      "confirmLiveComparison",
    ].every((key) => typeof fields[key] === "function")
  )
    throw new Error("Actualiza el APK de Zoomouse.");
  return fields as unknown as LivePort;
}
const initial: LiveSnapshot = {
  phase: "idle",
  code: "",
  error: null,
  hosts: [],
  discoveryPhase: "idle",
  discoveryError: null,
  streamFrames: 0,
  textSent: 0,
  textTotal: 0,
  textSending: false,
};
function message(cause: unknown): string {
  return cause instanceof Error
    ? cause.message
    : "No se pudo completar la operación LAN.";
}

export function useLiveLan() {
  const [snapshot, setSnapshot] = useState<LiveSnapshot>(initial);
  const [error, setError] = useState<string | null>(null);
  const notificationRequested = useRef(false);
  useEffect(() => {
    let mounted = true;
    let busy = false;
    let lastScan = Date.now();
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const next = parseLiveSnapshot(await nativePort().liveStatus());
        if (!mounted) return;
        setSnapshot(next);
        if (next.discoveryPhase === "scanning") lastScan = Date.now();
        // Discover again after a host restart or DHCP change, without
        // automatically connecting or interrupting an active session.
        if (
          shouldRefreshDiscovery(next, AppState.currentState === "active", Date.now() - lastScan)
        ) {
          lastScan = Date.now();
          // A background transition can race the native foreground check.
          // Preserve the last valid connection snapshot if only discovery fails.
          await nativePort().startDiscovery().catch(() => {});
        }
      } catch (cause: unknown) {
        if (mounted) {
          setSnapshot(initial);
          setError(message(cause));
        }
      } finally {
        busy = false;
      }
    };
    try {
      void nativePort()
        .startDiscovery()
        .catch((cause) => {
          if (mounted) setError(message(cause));
        });
    } catch (cause: unknown) {
      setError(message(cause));
    }
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 500);
    return () => {
      mounted = false;
      clearInterval(timer);
      try {
        void nativePort()
          .releaseLiveInputs()
          .catch(() => {});
      } catch {
        /* already absent */
      }
    };
  }, []);
  const scan = useCallback(() => {
    setError(null);
    try {
      void nativePort()
        .startDiscovery()
        .catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const connect = useCallback((ip: string, port: string) => {
    setError(null);
    try {
      const endpoint = connectionEndpoint(ip, port);
      void (async () => {
        await nativePort().connectLive(endpoint.ip, endpoint.port);
        if (
          Platform.OS === "android" &&
          Number(Platform.Version) >= 33 &&
          !notificationRequested.current
        ) {
          notificationRequested.current = true;
          try {
            await PermissionsAndroid.request(
              PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
            );
          } catch {
            /* Connection also works without notification permission. */
          }
        }
      })().catch((cause: unknown) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const disconnect = useCallback(() => {
    try {
      void nativePort()
        .disconnectLive()
        .catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const send = useCallback((command: RemoteCommand) => {
    try {
      const port = nativePort();
      let result: Promise<unknown>;
      switch (command.kind) {
        case "move":
          result = port.sendLiveInput("move", command.dx, command.dy, "");
          break;
        case "scroll":
          result = port.sendLiveInput(
            "scroll",
            command.dx ?? 0,
            command.dy,
            "",
          );
          break;
        case "click":
        case "doubleClick":
          result = port.sendLiveInput(command.kind, 0, 0, command.button);
          break;
        case "key":
          result = port.sendLiveKey(command.code, command.pressed);
          break;
        case "hotkey":
          result = port.sendLiveHotkey(command.keys);
          break;
        case "button":
          result = port.sendLiveButton(command.button, command.pressed);
          break;
        case "follow":
          result = port.setLiveFollow(command.enabled);
          break;
        case "panView":
          result = port.panLiveView(command.dx, command.dy);
          break;
        case "releaseAll":
          result = port.releaseLiveInputs();
          break;
      }
      void result.catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const sendText = useCallback(async (text: string): Promise<void> => {
    await nativePort().sendLiveText(text);
  }, []);
  const cancelText = useCallback(() => {
    try {
      void nativePort()
        .cancelLiveText()
        .catch((cause: unknown) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const forget = useCallback(() => {
    try {
      void nativePort()
        .forgetLiveHosts()
        .catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const confirm = useCallback(() => {
    try {
      void nativePort()
        .confirmLiveComparison()
        .catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  const viewport = useCallback((request: ViewportRequest) => {
    try {
      void nativePort()
        .setLiveViewport(
          request.width,
          request.height,
          request.zoom,
          request.enabled,
        )
        .catch((cause) => setError(message(cause)));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }, []);
  return {
    snapshot,
    error,
    scan,
    connect,
    disconnect,
    send,
    viewport,
    forget,
    confirm,
    sendText,
    cancelText,
  };
}
