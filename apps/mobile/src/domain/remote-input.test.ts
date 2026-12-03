import { describe, it, expect } from "vitest";
import { panFraction, shortcuts } from "./remote-input";
describe("remote viewport gestures and keyboard shortcuts", () => {
  it("converts panning to image fractions independent of phone pixel density", () => {
    expect(panFraction(40, -80, 400, 800)).toEqual({ dx: -0.1, dy: 0.1 });
    expect(panFraction(80, -160, 800, 1600)).toEqual({ dx: -0.1, dy: 0.1 });
    expect(panFraction(8000, 8000, 400, 800)).toEqual({ dx: -2, dy: -2 });
    expect(() => panFraction(1, 1, 0, 800)).toThrow();
    expect(() => panFraction(NaN, 1, 400, 800)).toThrow();
  });
  it("ships bounded chords with modifier prefixes and a normal final key", () => {
    const modifier = /^(Control|Shift|Alt|Meta)(Left|Right)$/;
    for (const shortcut of shortcuts) {
      expect(shortcut.keys.length).toBeLessThanOrEqual(5);
      expect(new Set(shortcut.keys).size).toBe(shortcut.keys.length);
      expect(
        shortcut.keys.slice(0, -1).every((key) => modifier.test(key)),
      ).toBe(true);
      expect(modifier.test(shortcut.keys.at(-1) ?? "")).toBe(false);
    }
  });
});
