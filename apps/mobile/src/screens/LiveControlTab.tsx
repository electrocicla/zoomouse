import { useEffect, useRef, useState } from "react";
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { viewportSize, type ViewportRequest } from "../domain/live-lan";
import { type KeyCode, type RemoteCommand } from "../domain/remote-input";
import { LiveViewport } from "../native/LiveViewport";
import type { MouseDirection } from "../domain/mouse-movement";
import { useStreamGestures } from "../native/useStreamGestures";
import { palette } from "../ui/theme";
import { RemoteKeyboard } from "./RemoteKeyboard";
import { MouseMovementSelector } from "./MouseMovementSelector";
import { StreamGestureHelp } from "./StreamGestureHelp";

interface Props {
  readonly approved: boolean;
  readonly frames: number;
  readonly error: string | null;
  readonly send: (command: RemoteCommand) => void;
  readonly viewport: (request: ViewportRequest) => void;
  readonly disconnect: () => void;
  readonly sendText: (text: string) => Promise<void>;
  readonly cancelText: () => void;
  readonly textSent: number;
  readonly textTotal: number;
  readonly textSending: boolean;
  readonly direction: MouseDirection;
  readonly onDirectionChange: (direction: MouseDirection) => void;
  readonly directionError: string | null;
}
function ControlButton({
  label,
  action,
  disabled = false,
  selected = false,
}: {
  label: string;
  action: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={action}
      style={{
        minHeight: 48,
        minWidth: 48,
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: 4,
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: selected ? palette.primary : "transparent",
      }}
    >
      <Text
        style={{
          color: disabled
            ? palette.disabled
            : selected
              ? palette.background
              : palette.text,
          fontWeight: "700",
          fontSize: 12,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function LiveControlTab({
  approved,
  frames,
  error,
  send,
  viewport,
  disconnect,
  sendText,
  cancelText,
  textSent,
  textTotal,
  textSending,
  direction,
  onDirectionChange,
  directionError,
}: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<1 | 2 | 4>(2);
  const [mode, setMode] = useState<"mouse" | "view">("mouse");
  const [following, setFollowing] = useState(true);
  const [speed, setSpeed] = useState<0.6 | 1 | 2>(1);
  const [keyboard, setKeyboard] = useState(false);
  const [help, setHelp] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [held, setHeld] = useState<readonly KeyCode[]>([]);
  const heldRef = useRef(new Set<KeyCode>());
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(false);
  const lastViewport = useRef<ViewportRequest | null>(null);
  const release = () => {
    send({ kind: "releaseAll" });
    heldRef.current.clear();
    setHeld([]);
    dragRef.current = false;
    setDragging(false);
  };
  const toggle = (code: KeyCode) => {
    const pressed = !heldRef.current.has(code);
    send({ kind: "key", code, pressed });
    if (pressed) heldRef.current.add(code);
    else heldRef.current.delete(code);
    setHeld([...heldRef.current]);
  };
  useEffect(() => {
    const subscription = AppState.addEventListener("change", () => {
      heldRef.current.clear();
      setHeld([]);
      dragRef.current = false;
      setDragging(false);
    });
    return () => subscription.remove();
  }, []);
  useEffect(
    () => () => {
      if (approved) send({ kind: "releaseAll" });
    },
    [approved, send],
  );
  useEffect(() => {
    if (approved) send({ kind: "follow", enabled: true });
  }, [approved, send]);
  useEffect(() => {
    if (!approved) {
      if (lastViewport.current)
        viewport({ ...lastViewport.current, enabled: false });
      lastViewport.current = null;
      return;
    }
    if (size.width <= 0 || size.height <= 0) return;
    const output = viewportSize(size.width, size.height);
    const request = { ...output, zoom, enabled: true };
    lastViewport.current = request;
    viewport(request);
  }, [approved, size, zoom, viewport]);
  useEffect(
    () => () => {
      if (lastViewport.current)
        viewport({ ...lastViewport.current, enabled: false });
      lastViewport.current = null;
    },
    [viewport],
  );
  const { responder, feedback } = useStreamGestures(
    {
      enabled:
        approved &&
        !textSending &&
        !keyboard &&
        !help &&
        size.width > 0 &&
        size.height > 0,
      mode,
      width: size.width,
      height: size.height,
      speed,
      direction,
      zoom,
      buttonHeld: dragging,
    },
    { send, zoom: setZoom, cancelInputs: release },
  );
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          backgroundColor: palette.panel,
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            flex: 1,
            color: approved ? palette.primary : palette.warning,
            fontWeight: "700",
          }}
        >
          {approved
            ? following
              ? "Siguiendo cursor"
              : "Vista manual"
            : "Control bloqueado"}
        </Text>
        <ControlButton label="Gestos" action={() => setHelp(true)} />
        <ControlButton label="Desconectar" action={disconnect} />
      </View>
      {textSending && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: palette.panel,
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ flex: 1, color: palette.warning }}>
            Enviando texto: {textSent} / {textTotal}
          </Text>
          <ControlButton label="Cancelar envío" action={cancelText} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <View
          {...responder.panHandlers}
          accessibilityLabel={
            mode === "mouse"
              ? "Touchpad: desliza para mover; toca para clic; mantén y mueve para arrastrar; pellizca para zoom. Ayuda en Gestos."
              : "Vista manual: arrastra la imagen para explorar el monitor."
          }
          style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }]}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setSize((previous) =>
              previous.width === width && previous.height === height
                ? previous
                : { width, height },
            );
          }}
        >
          <LiveViewport pointerEvents="none" style={StyleSheet.absoluteFill} />
          {(!approved || frames === 0) && (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { alignItems: "center", justifyContent: "center", padding: 24 },
              ]}
            >
              <Text style={{ color: palette.text, textAlign: "center" }}>
                {approved
                  ? "Recibiendo pantalla…"
                  : "Conecta y aprueba el teléfono desde Conexión."}
              </Text>
            </View>
          )}
          {error && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 12,
                right: 12,
                bottom: 10,
                backgroundColor: palette.panel,
                padding: 10,
              }}
            >
              <Text style={{ color: palette.warning }}>{error}</Text>
            </View>
          )}
        </View>
        <MouseMovementSelector
          direction={direction}
          onChange={onDirectionChange}
          error={directionError}
        />
        {feedback && (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 12,
              right: 12,
              bottom: 12,
              alignItems: "center",
            }}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={{
                color: palette.text,
                backgroundColor: palette.panel,
                padding: 10,
                borderRadius: 8,
              }}
            >
              {feedback}
            </Text>
          </View>
        )}
      </View>
      <View style={{ backgroundColor: palette.panel }}>
        {(held.length > 0 || dragging) && (
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: palette.warning, fontSize: 12 }}>
              Pulsadas: {held.join(" · ")}
              {dragging ? " · Mouse izquierdo" : ""}
            </Text>
            <ControlButton label="Soltar todo" action={release} disabled={!approved} />
          </View>
        )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          keyboardShouldPersistTaps="handled"
          style={{ height: 48, flexGrow: 0 }}
        >
          <ControlButton
            label="Teclado"
            action={() => setKeyboard(true)}
            disabled={!approved}
          />
          <ControlButton
            label="Touchpad"
            selected={mode === "mouse"}
            action={() => setMode("mouse")}
            disabled={!approved}
          />
          <ControlButton
            label="Mover vista"
            selected={mode === "view"}
            action={() => {
              setMode("view");
              setFollowing(false);
              send({ kind: "follow", enabled: false });
            }}
            disabled={!approved || frames === 0}
          />
          <ControlButton
            label="Seguir cursor"
            selected={following}
            action={() => {
              setFollowing(true);
              setMode("mouse");
              send({ kind: "follow", enabled: true });
            }}
            disabled={!approved}
          />
          <ControlButton
            label={showTools ? "Menos" : "Más"}
            selected={showTools}
            action={() => setShowTools((visible) => !visible)}
          />
        </ScrollView>
        {showTools && <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          style={{ height: 48, flexGrow: 0 }}
        >
          <ControlButton
            label="Izquierdo"
            action={() => send({ kind: "click", button: "left" })}
            disabled={!approved || textSending}
          />
          <ControlButton
            label="Doble clic"
            action={() => send({ kind: "doubleClick", button: "left" })}
            disabled={!approved || textSending}
          />
          <ControlButton
            label="Derecho"
            action={() => send({ kind: "click", button: "right" })}
            disabled={!approved || textSending}
          />
          <ControlButton
            label="Central"
            action={() => send({ kind: "click", button: "middle" })}
            disabled={!approved || textSending}
          />
          <ControlButton
            label={dragging ? "Soltar arrastre" : "Arrastrar"}
            selected={dragging}
            action={() => {
              dragRef.current = !dragRef.current;
              setDragging(dragRef.current);
              send({
                kind: "button",
                button: "left",
                pressed: dragRef.current,
              });
            }}
            disabled={!approved}
          />
          <ControlButton
            label="↑ Scroll"
            action={() => send({ kind: "scroll", dy: 120 })}
            disabled={!approved}
          />
          <ControlButton
            label="↓ Scroll"
            action={() => send({ kind: "scroll", dy: -120 })}
            disabled={!approved}
          />
          {([1, 2, 4] as const).map((value) => (
            <ControlButton
              key={value}
              label={`${value}×`}
              selected={zoom === value}
              action={() => setZoom(value)}
            />
          ))}
          {([0.6, 1, 2] as const).map((value) => (
            <ControlButton
              key={`speed${value}`}
              label={
                value === 0.6 ? "Preciso" : value === 1 ? "Normal" : "Rápido"
              }
              selected={speed === value}
              action={() => setSpeed(value)}
            />
          ))}
          <ControlButton label="Soltar todo" action={release} disabled={!approved} />
        </ScrollView>}
      </View>
      <RemoteKeyboard
        sendText={sendText}
        cancelText={cancelText}
        textSent={textSent}
        textTotal={textTotal}
        visible={keyboard && approved}
        close={() => setKeyboard(false)}
        held={held}
        toggle={toggle}
        release={release}
        send={send}
      />
      <StreamGestureHelp visible={help} close={() => setHelp(false)} />
    </View>
  );
}
