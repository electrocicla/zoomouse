export const letters = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
  "X",
  "Y",
  "Z",
] as const;
export const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type Modifier =
  | "ControlLeft"
  | "ShiftLeft"
  | "AltLeft"
  | "MetaLeft"
  | "ControlRight"
  | "ShiftRight"
  | "AltRight"
  | "MetaRight";
export type KeyCode =
  | Modifier
  | `Key${(typeof letters)[number]}`
  | `Digit${(typeof digits)[number]}`
  | `F${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`
  | "Enter"
  | "Escape"
  | "Backspace"
  | "Delete"
  | "Tab"
  | "Space"
  | "Home"
  | "End"
  | "PageUp"
  | "PageDown"
  | "Insert"
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "CapsLock";
export type MouseButton = "left" | "right" | "middle";
export type RemoteCommand =
  | Readonly<{ kind: "move"; dx: number; dy: number }>
  | Readonly<{ kind: "scroll"; dx?: number; dy: number }>
  | Readonly<{ kind: "click" | "doubleClick"; button: MouseButton }>
  | Readonly<{ kind: "button"; button: MouseButton; pressed: boolean }>
  | Readonly<{ kind: "key"; code: KeyCode; pressed: boolean }>
  | Readonly<{ kind: "hotkey"; keys: readonly KeyCode[] }>
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "follow"; enabled: boolean }>
  | Readonly<{ kind: "panView"; dx: number; dy: number }>
  | Readonly<{ kind: "releaseAll" }>;
export interface Shortcut {
  readonly label: string;
  readonly keys: readonly KeyCode[];
}
export const shortcuts = [
  { label: "Copiar", keys: ["ControlLeft", "KeyC"] },
  { label: "Pegar", keys: ["ControlLeft", "KeyV"] },
  { label: "Cortar", keys: ["ControlLeft", "KeyX"] },
  { label: "Deshacer", keys: ["ControlLeft", "KeyZ"] },
  { label: "Rehacer", keys: ["ControlLeft", "KeyY"] },
  { label: "Seleccionar todo", keys: ["ControlLeft", "KeyA"] },
  { label: "Guardar", keys: ["ControlLeft", "KeyS"] },
  { label: "Buscar", keys: ["ControlLeft", "KeyF"] },
  { label: "Cambiar ventana", keys: ["AltLeft", "Tab"] },
  { label: "Cerrar ventana", keys: ["AltLeft", "F4"] },
  { label: "Escritorio", keys: ["MetaLeft", "KeyD"] },
  { label: "Explorador", keys: ["MetaLeft", "KeyE"] },
  { label: "Vista de tareas", keys: ["MetaLeft", "Tab"] },
  { label: "Ajustes", keys: ["MetaLeft", "KeyI"] },
  { label: "Captura", keys: ["MetaLeft", "ShiftLeft", "KeyS"] },
  {
    label: "Administrador de tareas",
    keys: ["ControlLeft", "ShiftLeft", "Escape"],
  },
  { label: "Nueva pestaña", keys: ["ControlLeft", "KeyT"] },
  { label: "Cerrar pestaña", keys: ["ControlLeft", "KeyW"] },
  { label: "Recuperar pestaña", keys: ["ControlLeft", "ShiftLeft", "KeyT"] },
  { label: "Dirección", keys: ["ControlLeft", "KeyL"] },
  { label: "Acoplar izquierda", keys: ["MetaLeft", "ArrowLeft"] },
  { label: "Acoplar derecha", keys: ["MetaLeft", "ArrowRight"] },
  { label: "Maximizar", keys: ["MetaLeft", "ArrowUp"] },
  { label: "Minimizar", keys: ["MetaLeft", "ArrowDown"] },
] as const satisfies readonly Shortcut[];

/** Fractions of the visible crop, independent of phone density or JPEG resolution. */
export function panFraction(
  dx: number,
  dy: number,
  width: number,
  height: number,
): Readonly<{ dx: number; dy: number }> {
  if (
    ![dx, dy, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("Superficie inválida");
  return {
    dx: Math.max(-2, Math.min(2, -dx / width)),
    dy: Math.max(-2, Math.min(2, -dy / height)),
  };
}
