import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { palette } from "../ui/theme";

const gestures = [
  [
    "Deslizar",
    "Un dedo mueve el puntero. Invertido mueve en sentido opuesto; Directo sigue tu dedo.",
  ],
  [
    "Tocar / doble toque",
    "Clic izquierdo / doble clic en la posición actual del puntero.",
  ],
  [
    "Mantener y soltar",
    "Mantén un dedo quieto hasta ver el aviso y suelta: clic derecho.",
  ],
  [
    "Mantener y mover",
    "Mantén hasta ver el aviso, después desliza para arrastrar con el botón izquierdo. Levanta para soltar.",
  ],
  [
    "Toque y arrastre",
    "Toca una vez y vuelve a tocar enseguida; mueve el segundo toque para arrastrar sin esperar.",
  ],
  [
    "Dos dedos",
    "Desliza para scroll vertical u horizontal. Un toque de dos dedos hace clic derecho.",
  ],
  [
    "Pellizcar",
    "Separa o acerca dos dedos para cambiar el zoom del stream entre 1×, 2× y 4×; no cambia el zoom de Windows.",
  ],
  ["Tres dedos", "Un toque hace clic con el botón central."],
  [
    "Mover vista",
    "Arrastra el recorte sin mover el mouse. Seguir cursor vuelve al seguimiento automático entre monitores.",
  ],
  [
    "Arrastre mantenido",
    "El botón Arrastrar mantiene el botón izquierdo entre varios gestos. Soltar arrastre o Soltar todo lo libera.",
  ],
] as const;

export function StreamGestureHelp({
  visible,
  close,
}: {
  readonly visible: boolean;
  readonly close: () => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView
        edges={["top", "bottom", "left", "right"]}
        style={{ flex: 1, backgroundColor: palette.background }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 16,
          }}
        >
          <Text
            style={{
              flex: 1,
              color: palette.text,
              fontSize: 22,
              fontWeight: "800",
            }}
          >
            Gestos del stream
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar ayuda de gestos"
            onPress={close}
            style={{
              minHeight: 48,
              minWidth: 64,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <Text style={{ color: palette.primary, fontWeight: "700" }}>
              Cerrar
            </Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
          {gestures.map(([title, description]) => (
            <View key={title}>
              <Text
                style={{
                  color: palette.primary,
                  fontWeight: "700",
                  fontSize: 17,
                }}
              >
                {title}
              </Text>
              <Text
                style={{
                  color: palette.text,
                  fontSize: 16,
                  lineHeight: 24,
                  marginTop: 4,
                }}
              >
                {description}
              </Text>
            </View>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
