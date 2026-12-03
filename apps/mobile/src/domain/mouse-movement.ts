export type MouseDirection = "inverted" | "direct";
export const DEFAULT_MOUSE_DIRECTION: MouseDirection = "inverted";

export function parseMouseDirection(value: unknown): MouseDirection {
  if (value !== "inverted" && value !== "direct") {
    throw new Error("Dirección del mouse inválida");
  }
  return value;
}

/** Apply direction and sensitivity once, including the final delta of a drag. */
export function pointerDelta(
  dx: number,
  dy: number,
  speed: number,
  direction: MouseDirection,
): Readonly<{ dx: number; dy: number }> {
  if (![dx, dy, speed].every(Number.isFinite) || speed <= 0 || speed > 2) {
    throw new Error("Movimiento del mouse inválido");
  }
  const factor = direction === "inverted" ? -speed : speed;
  const bounded = (value: number): number => {
    const delta = Math.max(-8192, Math.min(8192, value * factor));
    return delta === 0 ? 0 : delta;
  };
  return { dx: bounded(dx), dy: bounded(dy) };
}
