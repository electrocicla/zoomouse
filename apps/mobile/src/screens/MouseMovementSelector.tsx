import { Pressable, Text, View } from "react-native";
import type { MouseDirection } from "../domain/mouse-movement";
import { palette } from "../ui/theme";

interface Props {
  readonly direction: MouseDirection;
  readonly onChange: (direction: MouseDirection) => void;
  readonly error: string | null;
}
const choices = [
  { value: "inverted", label: "Invertido", detail: "Opuesto al dedo" },
  { value: "direct", label: "Directo", detail: "Mismo sentido" },
] as const;

export function MouseMovementSelector({ direction, onChange, error }: Props) {
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", top: 8, left: 8, right: 8, zIndex: 1 }}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Dirección del mouse"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          padding: 4,
          borderRadius: 12,
          backgroundColor: palette.panel,
          borderWidth: 1,
          borderColor: palette.border,
        }}
      >
        <Text
          style={{
            color: palette.muted,
            fontWeight: "700",
            paddingHorizontal: 6,
          }}
        >
          Mouse
        </Text>
        {choices.map((choice) => {
          const checked = direction === choice.value;
          const color = checked ? palette.background : palette.text;
          return (
            <Pressable
              key={choice.value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={`${choice.label}: ${choice.detail}${choice.value === "inverted" ? ", predeterminado" : ""}`}
              onPress={() => onChange(choice.value)}
              style={{
                flex: 1,
                minHeight: 48,
                justifyContent: "center",
                alignItems: "center",
                paddingHorizontal: 8,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: checked ? palette.primary : palette.raised,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ color, fontWeight: "800" }}
              >
                {choice.label}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ color, fontSize: 11 }}
              >
                {choice.detail}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error && (
        <Text
          style={{
            color: palette.warning,
            backgroundColor: palette.panel,
            padding: 6,
          }}
        >
          {error}
        </Text>
      )}
    </View>
  );
}
