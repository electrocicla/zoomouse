import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  digits,
  letters,
  shortcuts,
  type KeyCode,
  type RemoteCommand,
} from "../domain/remote-input";
import { palette } from "../ui/theme";

interface Props {
  readonly visible: boolean;
  readonly close: () => void;
  readonly held: readonly KeyCode[];
  readonly toggle: (key: KeyCode) => void;
  readonly release: () => void;
  readonly send: (command: RemoteCommand) => void;
}
function KeyButton({
  label,
  action,
  selected = false,
  disabled = false,
}: {
  label: string;
  action: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={action}
      style={{
        minHeight: 48,
        minWidth: 48,
        padding: 12,
        margin: 3,
        borderRadius: 10,
        backgroundColor: selected ? palette.primary : palette.raised,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: selected ? palette.background : palette.text,
          fontWeight: "700",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
const navigation: readonly Readonly<{ label: string; code: KeyCode }>[] = [
  { label: "Esc", code: "Escape" },
  { label: "Tab", code: "Tab" },
  { label: "↵ Enter", code: "Enter" },
  { label: "⌫", code: "Backspace" },
  { label: "Supr", code: "Delete" },
  { label: "←", code: "ArrowLeft" },
  { label: "↑", code: "ArrowUp" },
  { label: "↓", code: "ArrowDown" },
  { label: "→", code: "ArrowRight" },
  { label: "Inicio", code: "Home" },
  { label: "Fin", code: "End" },
  { label: "Re Pág", code: "PageUp" },
  { label: "Av Pág", code: "PageDown" },
  { label: "Insert", code: "Insert" },
  { label: "Espacio", code: "Space" },
  { label: "Caps", code: "CapsLock" },
];
const functions: readonly KeyCode[] = [
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
];
export function RemoteKeyboard({
  visible,
  close,
  held,
  toggle,
  release,
  send,
}: Props) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<"text" | "keys" | "shortcuts">("text");
  const [text, setText] = useState("");
  const [hold, setHold] = useState(false);
  const tap = (code: KeyCode) => {
    if (hold) toggle(code);
    else send({ kind: "hotkey", keys: [code] });
  };
  return (
    <Modal
      visible={visible}
      onRequestClose={close}
      animationType="slide"
      presentationStyle="fullScreen"
    >
      <KeyboardAvoidingView
        behavior="height"
        style={{
          flex: 1,
          backgroundColor: palette.background,
          paddingTop: Math.max(insets.top, 8),
          paddingBottom: Math.max(insets.bottom, 16),
          paddingHorizontal: Math.max(insets.left, insets.right, 10),
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text
            style={{ color: palette.text, fontWeight: "800", fontSize: 22 }}
          >
            Teclado remoto
          </Text>
          <KeyButton label="Volver a pantalla" action={close} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <KeyButton
            label="Texto"
            selected={tab === "text"}
            action={() => setTab("text")}
          />
          <KeyButton
            label="Teclas"
            selected={tab === "keys"}
            action={() => setTab("keys")}
          />
          <KeyButton
            label="Atajos"
            selected={tab === "shortcuts"}
            action={() => setTab("shortcuts")}
          />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {(
            [
              { label: "Ctrl", code: "ControlLeft" },
              { label: "Shift", code: "ShiftLeft" },
              { label: "Alt", code: "AltLeft" },
              { label: "Win", code: "MetaLeft" },
              { label: "AltGr", code: "AltRight" },
            ] as const
          ).map((key) => (
            <KeyButton
              key={key.code}
              label={key.label}
              selected={held.includes(key.code)}
              action={() => toggle(key.code)}
            />
          ))}
          <KeyButton label="Soltar todo" action={release} />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 16 }}
          style={{ flex: 1 }}
        >
          {held.length > 0 && (
            <Text style={{ color: palette.warning, padding: 8 }}>
              Mantenidas: {held.join(" · ")}. Permanecen pulsadas hasta
              soltarlas.
            </Text>
          )}
          {tab === "text" && (
            <View>
              <Text style={{ color: palette.muted, padding: 8 }}>
                Escribe o pega texto y envíalo a la aplicación enfocada en
                Windows. Usa Enter para confirmar formularios y las teclas para
                combinar modificadores.
              </Text>
              <TextInput
                accessibilityLabel="Texto para Windows"
                multiline
                value={text}
                onChangeText={setText}
                maxLength={512}
                autoCorrect={false}
                autoCapitalize="none"
                placeholder="Texto para enviar…"
                placeholderTextColor={palette.disabled}
                style={{
                  minHeight: 120,
                  color: palette.text,
                  backgroundColor: palette.panel,
                  borderWidth: 1,
                  borderColor: palette.border,
                  borderRadius: 12,
                  padding: 14,
                  textAlignVertical: "top",
                }}
              />
              <Text style={{ color: palette.muted, padding: 6 }}>
                {text.length}/512
              </Text>
              <KeyButton
                label="Enviar texto"
                disabled={
                  !text.length ||
                  held.some(
                    (code) =>
                      code.startsWith("Control") ||
                      code.startsWith("Alt") ||
                      code.startsWith("Meta"),
                  )
                }
                action={() => {
                  send({ kind: "text", text });
                  setText("");
                }}
              />
            </View>
          )}
          {tab === "shortcuts" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {shortcuts.map((shortcut) => (
                <KeyButton
                  key={shortcut.label}
                  label={shortcut.label}
                  action={() => send({ kind: "hotkey", keys: shortcut.keys })}
                />
              ))}
            </View>
          ) : (
            <>
              {tab === "keys" && (
                <>
                  <KeyButton
                    label={
                      hold
                        ? "Mantener teclas: activado"
                        : "Mantener teclas: desactivado"
                    }
                    selected={hold}
                    action={() => setHold(!hold)}
                  />
                  <Text style={{ color: palette.muted, padding: 8 }}>
                    En modo mantener, toca una tecla para pulsarla y vuelve a
                    tocarla para soltarla. Puedes mantener varias teclas y
                    combinar con el mouse.
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {letters.map((letter) => {
                      const code: KeyCode = `Key${letter}`;
                      return (
                        <KeyButton
                          key={code}
                          label={letter}
                          selected={held.includes(code)}
                          action={() => tap(code)}
                        />
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {digits.map((digit) => {
                      const code: KeyCode = `Digit${digit}`;
                      return (
                        <KeyButton
                          key={code}
                          label={String(digit)}
                          selected={held.includes(code)}
                          action={() => tap(code)}
                        />
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {functions.map((code) => (
                      <KeyButton
                        key={code}
                        label={code}
                        selected={held.includes(code)}
                        action={() => tap(code)}
                      />
                    ))}
                  </View>
                </>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {navigation.map((key) => (
                  <KeyButton
                    key={key.code}
                    label={key.label}
                    selected={held.includes(key.code)}
                    action={() => tap(key.code)}
                  />
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
