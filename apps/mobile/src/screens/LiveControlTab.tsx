import { useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { viewportSize, type ViewportRequest } from "../domain/live-lan";
import {
  panFraction,
  type KeyCode,
  type RemoteCommand,
} from "../domain/remote-input";
import { LiveViewport } from "../native/LiveViewport";
import { palette } from "../ui/theme";
import { RemoteKeyboard } from "./RemoteKeyboard";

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
        justifyContent: "center",
        paddingVertical: 12,
        paddingHorizontal: 12,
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
}: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<1 | 2 | 4>(2);
  const [mode, setMode] = useState<"mouse" | "view">("mouse");
  const [following, setFollowing] = useState(true);
  const [speed, setSpeed] = useState<0.6 | 1 | 2>(1);
  const [keyboard, setKeyboard] = useState(false);
  const [held, setHeld] = useState<readonly KeyCode[]>([]);
  const heldRef = useRef(new Set<KeyCode>());
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(false);
  const gestureState = useRef({
    x: 0,
    y: 0,
    sent: 0,
    started: 0,
    touches: 1,
    moved: false,
  });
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
    if (!approved || size.width <= 0 || size.height <= 0) return;
    const output = viewportSize(size.width, size.height);
    viewport({ ...output, zoom, enabled: true });
    return () => viewport({ ...output, zoom, enabled: false });
  }, [approved, size, zoom, viewport]);
  const responder = useMemo(() => {
    const motion = (dx: number, dy: number, touches: number) => {
      if (mode === "view")
        send({
          kind: "panView",
          ...panFraction(dx, dy, size.width, size.height),
        });
      else if (touches >= 2)
        send({
          kind: "scroll",
          dx: Math.max(-2000, Math.min(2000, -dx * 4)),
          dy: Math.max(-2000, Math.min(2000, -dy * 4)),
        });
      else
        send({
          kind: "move",
          dx: Math.max(-8192, Math.min(8192, dx * speed)),
          dy: Math.max(-8192, Math.min(8192, dy * speed)),
        });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () =>
        approved && !textSending && size.width > 0 && size.height > 0,
      onMoveShouldSetPanResponder: () =>
        approved && !textSending && size.width > 0 && size.height > 0,
      onPanResponderGrant: (event) => {
        gestureState.current = {
          x: 0,
          y: 0,
          sent: 0,
          started: event.nativeEvent.timestamp,
          touches: Math.max(1, event.nativeEvent.touches.length),
          moved: false,
        };
      },
      onPanResponderStart: (event) => {
        gestureState.current.touches = Math.max(
          gestureState.current.touches,
          event.nativeEvent.touches.length,
        );
      },
      onPanResponderMove: (event, gesture) => {
        const now = event.nativeEvent.timestamp;
        const previous = gestureState.current;
        previous.touches = Math.max(
          previous.touches,
          gesture.numberActiveTouches,
        );
        if (
          !approved ||
          textSending ||
          now - previous.sent < 34 ||
          (!previous.moved && Math.hypot(gesture.dx, gesture.dy) < 6)
        )
          return;
        const dx = gesture.dx - previous.x;
        const dy = gesture.dy - previous.y;
        gestureState.current = {
          ...previous,
          x: gesture.dx,
          y: gesture.dy,
          sent: now,
          moved: true,
        };
        if (dx !== 0 || dy !== 0) motion(dx, dy, previous.touches);
      },
      onPanResponderRelease: (event, gesture) => {
        if (!approved || textSending) return;
        const previous = gestureState.current;
        if (previous.moved || Math.hypot(gesture.dx, gesture.dy) >= 6) {
          const dx = gesture.dx - previous.x;
          const dy = gesture.dy - previous.y;
          if (dx !== 0 || dy !== 0) motion(dx, dy, previous.touches);
        } else if (
          mode === "mouse" &&
          event.nativeEvent.timestamp - previous.started < 400
        )
          send({
            kind: "click",
            button: previous.touches >= 2 ? "right" : "left",
          });
      },
      onPanResponderTerminationRequest: () => true,
      onPanResponderTerminate: () => {
        if (approved) send({ kind: "releaseAll" });
        heldRef.current.clear();
        setHeld([]);
        dragRef.current = false;
        setDragging(false);
      },
    });
  }, [approved, mode, send, size, speed, textSending]);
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
              ? "Siguiendo cursor · todas las pantallas"
              : "Vista manual · pantalla actual"
            : "Control bloqueado"}
        </Text>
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
      <View
        {...responder.panHandlers}
        accessibilityLabel={
          mode === "mouse"
            ? "Touchpad: desliza para mover, toca para clic. Dos dedos para desplazar o clic derecho."
            : "Vista manual: arrastra la imagen para explorar el monitor."
        }
        style={{ flex: 1, backgroundColor: "#000" }}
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
      <View style={{ backgroundColor: palette.panel }}>
        {(held.length > 0 || dragging) && (
          <Text style={{ color: palette.warning, paddingHorizontal: 12 }}>
            Pulsadas: {held.join(" · ")}
            {dragging ? " · Mouse izquierdo" : ""} — usa Soltar todo
          </Text>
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
            label={mode === "mouse" ? "Touchpad ✓" : "Touchpad"}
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
            label="Soltar todo"
            action={release}
            disabled={!approved}
          />
        </ScrollView>
        <ScrollView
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
        </ScrollView>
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
    </View>
  );
}
