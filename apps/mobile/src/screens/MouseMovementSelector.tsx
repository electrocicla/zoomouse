import { Pressable, Text, View } from "react-native";
import type { MouseDirection } from "../domain/mouse-movement";
import { palette } from "../ui/theme";

interface Props {
  readonly direction: MouseDirection;
  readonly onChange: (direction: MouseDirection) => void;
  readonly error: string | null;
}
export function MouseMovementSelector({ direction, onChange, error }: Props) {
  const inverted = direction === "inverted";
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", top: 4, right: 4, maxWidth: "70%", alignItems: "flex-end", zIndex: 1 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={inverted ? "Mouse invertido" : "Mouse directo"}
        accessibilityHint={inverted ? "Cambiar a movimiento directo" : "Cambiar a movimiento invertido"}
        onPress={() => onChange(inverted ? "direct" : "inverted")}
        style={{ minHeight: 48, minWidth: 48, justifyContent: "center", alignItems: "flex-end" }}
      >
        <View pointerEvents="none" style={{ backgroundColor: palette.panel, borderColor: palette.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
          <Text style={{ color: palette.primary, fontSize: 12, fontWeight: "700" }}>
            {inverted ? "↔ Invertido" : "→ Directo"}
          </Text>
        </View>
      </Pressable>
      {error && (
        <Text accessibilityLiveRegion="polite" style={{ color: palette.warning, backgroundColor: palette.panel, padding: 6 }}>
          {error}
        </Text>
      )}
    </View>
  );
}
