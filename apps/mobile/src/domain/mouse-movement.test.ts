import { describe, expect, it } from "vitest";
import {
  DEFAULT_MOUSE_DIRECTION,
  parseMouseDirection,
  pointerDelta,
} from "./mouse-movement";

describe("mouse direction", () => {
  it("defaults to moving opposite the finger on both axes", () => {
    expect(DEFAULT_MOUSE_DIRECTION).toBe("inverted");
    expect(pointerDelta(20, -10, 1, DEFAULT_MOUSE_DIRECTION)).toEqual({
      dx: -20,
      dy: 10,
    });
    expect(pointerDelta(-20, 10, 1, DEFAULT_MOUSE_DIRECTION)).toEqual({
      dx: 20,
      dy: -10,
    });
  });
  it("offers direct movement and applies sensitivity once", () => {
    for (const speed of [0.6, 1, 2]) {
      expect(pointerDelta(20, -10, speed, "direct")).toEqual({
        dx: 20 * speed,
        dy: -10 * speed,
      });
      expect(pointerDelta(20, -10, speed, "inverted")).toEqual({
        dx: -20 * speed,
        dy: 10 * speed,
      });
    }
  });
  it("bounds remote movement and normalizes zero", () => {
    expect(pointerDelta(10000, -10000, 2, "inverted")).toEqual({
      dx: -8192,
      dy: 8192,
    });
    expect(pointerDelta(10000, -10000, 2, "direct")).toEqual({
      dx: 8192,
      dy: -8192,
    });
    expect(pointerDelta(0, -0, 1, "inverted")).toEqual({ dx: 0, dy: 0 });
  });
  it("rejects invalid native preference values and non-finite movement", () => {
    expect(parseMouseDirection("direct")).toBe("direct");
    expect(parseMouseDirection("inverted")).toBe("inverted");
    for (const value of [null, undefined, "normal", "", 0, {}])
      expect(() => parseMouseDirection(value)).toThrow();
    for (const [x, y, speed] of [
      [NaN, 1, 1],
      [1, Infinity, 1],
      [1, 1, NaN],
      [1, 1, 0],
      [1, 1, -1],
      [1, 1, 3],
    ] as const)
      expect(() => pointerDelta(x, y, speed, "inverted")).toThrow();
  });
});
