import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { viewportSize, type MouseCommand, type ViewportRequest } from "../domain/live-lan";
import { LiveViewport } from "../native/LiveViewport";
import { palette } from "../ui/theme";

interface Props {
  readonly approved: boolean;
  readonly frames: number;
  readonly error: string | null;
  readonly send: (command: MouseCommand) => void;
  readonly viewport: (request: ViewportRequest) => void;
  readonly disconnect: () => void;
}

function ControlButton({ label, action, disabled = false }: { label: string; action: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={action}
    style={{ minHeight: 48, justifyContent: "center", paddingVertical: 12, paddingHorizontal: 12 }}><Text style={{ color: disabled ? palette.disabled : palette.text, fontWeight: "700" }}>{label}</Text></Pressable>;
}

export function LiveControlTab({ approved, frames, error, send, viewport, disconnect }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<1 | 2 | 4>(2);
  const gestureState = useRef({ x: 0, y: 0, sent: 0, started: 0 });
  useEffect(() => {
    if (!approved || size.width <= 0 || size.height <= 0) return;
    const output = viewportSize(size.width, size.height);
    viewport({ ...output, zoom, enabled: true });
    return () => viewport({ ...output, zoom, enabled: false });
  }, [approved, size, zoom, viewport]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => approved,
    onMoveShouldSetPanResponder: () => approved,
    onPanResponderGrant: () => { gestureState.current = { x: 0, y: 0, sent: 0, started: Date.now() }; },
    onPanResponderMove: (_event, gesture) => {
      const now = Date.now(); const previous = gestureState.current;
      if (!approved || now - previous.sent < 34) return;
      const dx = gesture.dx - previous.x; const dy = gesture.dy - previous.y;
      gestureState.current = { x: gesture.dx, y: gesture.dy, sent: now, started: previous.started };
      if (dx !== 0 || dy !== 0) send({ kind: "move", dx: Math.max(-8192, Math.min(8192, dx * 1.5)), dy: Math.max(-8192, Math.min(8192, dy * 1.5)) });
    },
    onPanResponderRelease: (_event, gesture) => {
      if (approved && Math.hypot(gesture.dx, gesture.dy) < 6 && Date.now() - gestureState.current.started < 300) send({ kind: "click", button: "left" });
    },
    onPanResponderTerminationRequest: () => false,
  }), [approved, send]);
  return <View style={{ flex: 1 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, backgroundColor: palette.panel }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, color: approved ? palette.primary : palette.warning, fontWeight: "700" }}>{approved ? "Monitor principal · en directo" : "Control bloqueado"}</Text>
      <ControlButton label="Desconectar" action={disconnect} />
    </View>
    <View {...responder.panHandlers} accessibilityLabel="Vista en directo y touchpad. Desliza para mover, toca para hacer clic."
      style={{ flex: 1, backgroundColor: "#000" }} onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
      }}>
      <LiveViewport pointerEvents="none" style={StyleSheet.absoluteFill} />
      {(!approved || frames === 0) && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
        <Text style={{ color: palette.text, textAlign: "center" }}>{approved ? "Recibiendo pantalla…" : "Conecta y aprueba el teléfono desde la pestaña Conexión."}</Text>
      </View>}
      {error && <View pointerEvents="none" style={{ position: "absolute", left: 12, right: 12, bottom: 10, backgroundColor: palette.panel, padding: 10 }}><Text style={{ color: palette.warning }}>{error}</Text></View>}
    </View>
    <View style={{ backgroundColor: palette.panel }}>
      <View style={{ flexDirection: "row", justifyContent: "space-evenly" }}>
        <ControlButton label="Izquierdo" action={() => send({ kind: "click", button: "left" })} disabled={!approved} />
        <ControlButton label="Derecho" action={() => send({ kind: "click", button: "right" })} disabled={!approved} />
        <ControlButton label="Subir" action={() => send({ kind: "scroll", dy: 120 })} disabled={!approved} />
        <ControlButton label="Bajar" action={() => send({ kind: "scroll", dy: -120 })} disabled={!approved} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-evenly" }}>
        <Text style={{ color: palette.muted }}>Zoom</Text>
        {([1, 2, 4] as const).map(value => <ControlButton key={value} label={`${zoom === value ? "● " : ""}${value}×`} action={() => setZoom(value)} />)}
        <Text style={{ color: palette.muted, fontSize: 11 }}>Desliza · toca</Text>
      </View>
    </View>
  </View>;
}
