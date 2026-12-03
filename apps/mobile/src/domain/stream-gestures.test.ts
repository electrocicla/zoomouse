import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StreamGestures,
  type GestureOptions,
  type StreamZoom,
  type TouchPoint,
} from "./stream-gestures";
import type { RemoteCommand } from "./remote-input";

const point = (x = 100, y = 100): readonly TouchPoint[] => [{ x, y }];
const pair = (span = 100, x = 100, y = 100): readonly TouchPoint[] => [
  { x: x - span / 2, y },
  { x: x + span / 2, y },
];
function setup(overrides: Partial<GestureOptions> = {}) {
  const options: GestureOptions = {
    enabled: true,
    mode: "mouse",
    width: 300,
    height: 600,
    speed: 1,
    direction: "inverted",
    zoom: 2,
    buttonHeld: false,
    ...overrides,
  };
  const commands: RemoteCommand[] = [],
    zooms: StreamZoom[] = [],
    feedback: (string | null)[] = [];
  const gestures = new StreamGestures(() => options, {
    send: (command) => commands.push(command),
    zoom: (value) => zooms.push(value),
    feedback: (value) => feedback.push(value),
  });
  return { gestures, commands, zooms, feedback, options };
}
describe("stream interaction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  it("invalid touch data cancels input and releases an owned button", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    vi.advanceTimersByTime(550);
    gestures.move(point(110));
    gestures.end(point(NaN));
    vi.advanceTimersByTime(600);
    expect(commands).toEqual([
      { kind: "button", button: "left", pressed: true },
      { kind: "move", dx: -10, dy: 0 },
      { kind: "button", button: "left", pressed: false },
    ]);
  });
  it("changing finger count during a drag releases its button before zooming", () => {
    const { gestures, commands, zooms } = setup();
    gestures.start(point());
    vi.advanceTimersByTime(550);
    gestures.move(point(110));
    gestures.change(pair());
    gestures.end(pair(140));
    expect(commands.at(-1)).toEqual({
      kind: "button",
      button: "left",
      pressed: false,
    });
    expect(zooms).toEqual([4]);
    expect(commands.filter((command) => command.kind === "click")).toEqual([]);
  });
  it("pinch remains finite when fingertips meet", () => {
    const { gestures, commands, zooms } = setup({ zoom: 4 });
    gestures.start(pair());
    gestures.move(pair(0));
    gestures.move(pair(0));
    gestures.move(pair(0));
    gestures.end(pair(0));
    expect(zooms).toEqual([2]);
    expect(commands).toEqual([]);
  });
  it("delays a single click only for the double-tap window", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.end(point());
    expect(commands).toEqual([]);
    vi.advanceTimersByTime(280);
    expect(commands).toEqual([{ kind: "click", button: "left" }]);
  });
  it("emits exactly one native double click rather than three clicks", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.end(point());
    vi.advanceTimersByTime(100);
    gestures.start(point(105));
    gestures.end(point(105));
    vi.advanceTimersByTime(600);
    expect(commands).toEqual([{ kind: "doubleClick", button: "left" }]);
  });
  it("preserves separate clicks when the second touch is far away", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.end(point());
    gestures.start(point(200));
    gestures.end(point(200));
    vi.advanceTimersByTime(300);
    expect(commands).toEqual([
      { kind: "click", button: "left" },
      { kind: "click", button: "left" },
    ]);
  });
  it("flushes final inverted movement even within the throttle interval", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.move(point(110, 108));
    vi.advanceTimersByTime(10);
    gestures.move(point(114, 109));
    gestures.end(point(115, 110));
    expect(commands).toEqual([
      { kind: "move", dx: -10, dy: -8 },
      { kind: "move", dx: -5, dy: -2 },
    ]);
    vi.advanceTimersByTime(600);
    expect(commands).toHaveLength(2);
  });
  it("supports direct and precise movement without a click after sliding", () => {
    const { gestures, commands } = setup({ direction: "direct", speed: 0.6 });
    gestures.start(point());
    gestures.end(point(120, 90));
    vi.advanceTimersByTime(600);
    expect(commands).toEqual([{ kind: "move", dx: 12, dy: -6 }]);
  });
  it("long hold and release right-clicks without an accidental left down/up", () => {
    const { gestures, commands, feedback } = setup();
    gestures.start(point());
    vi.advanceTimersByTime(550);
    expect(feedback.at(-1)).toMatch(/arrastrar/);
    expect(commands).toEqual([]);
    gestures.end(point());
    expect(commands).toEqual([{ kind: "click", button: "right" }]);
  });
  it("hold and move owns the left button until release, including final delta", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    vi.advanceTimersByTime(550);
    gestures.move(point(110, 110));
    gestures.end(point(115, 115));
    expect(commands).toEqual([
      { kind: "button", button: "left", pressed: true },
      { kind: "move", dx: -10, dy: -10 },
      { kind: "move", dx: -5, dy: -5 },
      { kind: "button", button: "left", pressed: false },
    ]);
  });
  it("tap then slide drags immediately without waiting for a long hold", () => {
    const { gestures, commands } = setup({ direction: "direct" });
    gestures.start(point());
    gestures.end(point());
    vi.advanceTimersByTime(90);
    gestures.start(point());
    gestures.end(point(110, 95));
    vi.advanceTimersByTime(600);
    expect(commands).toEqual([
      { kind: "button", button: "left", pressed: true },
      { kind: "move", dx: 10, dy: -5 },
      { kind: "button", button: "left", pressed: false },
    ]);
  });
  it("does not release a toolbar-held button or add clicks during held drag", () => {
    const { gestures, commands } = setup({ buttonHeld: true });
    gestures.start(point());
    vi.advanceTimersByTime(700);
    gestures.end(point(110));
    gestures.start(point());
    gestures.end(point());
    vi.advanceTimersByTime(300);
    expect(commands).toEqual([{ kind: "move", dx: -10, dy: 0 }]);
  });
  it("two-finger translation scrolls independently from mouse inversion", () => {
    for (const direction of ["direct", "inverted"] as const) {
      const { gestures, commands } = setup({ direction });
      gestures.start(pair());
      gestures.end(pair(100, 110, 90));
      expect(commands).toEqual([{ kind: "scroll", dx: -40, dy: 40 }]);
    }
  });
  it("two- and three-finger taps invoke right and middle click", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.change(pair());
    gestures.end(pair());
    gestures.start([...pair(), { x: 100, y: 200 }]);
    gestures.end([...pair(), { x: 100, y: 200 }]);
    expect(commands).toEqual([
      { kind: "click", button: "right" },
      { kind: "click", button: "middle" },
    ]);
  });
  it("three-finger sliding never becomes a click", () => {
    const { gestures, commands } = setup();
    gestures.start([...pair(), { x: 100, y: 200 }]);
    gestures.end([...pair(100, 120), { x: 120, y: 200 }]);
    expect(commands).toEqual([]);
  });
  it("pinch changes bounded stream zoom without scroll or pointer input", () => {
    const { gestures, commands, zooms } = setup({ zoom: 1 });
    gestures.start(pair());
    gestures.move(pair(130));
    gestures.move(pair(170));
    gestures.move(pair(230));
    gestures.move(pair(170));
    gestures.move(pair(120));
    gestures.end(pair(120));
    expect(zooms).toEqual([2, 4, 2, 1]);
    expect(commands).toEqual([]);
  });
  it("pinch at zoom bounds is quiet and transitions cannot cause jumps or clicks", () => {
    const { gestures, commands, zooms } = setup({ zoom: 4 });
    gestures.start(pair());
    gestures.move(pair(140));
    gestures.change(point(900));
    gestures.end(point(910));
    expect(zooms).toEqual([]);
    expect(commands).toEqual([]);
  });
  it("manual panning stays independent from direction, with pinch still available", () => {
    const { gestures, commands, zooms } = setup({ mode: "view" });
    gestures.start(point());
    gestures.end(point(130, 160));
    expect(commands).toEqual([{ kind: "panView", dx: -0.1, dy: -0.1 }]);
    gestures.start(pair());
    gestures.end(pair(140));
    expect(zooms).toEqual([4]);
    expect(commands).toHaveLength(1);
  });
  it("adding/removing a finger rebases coordinates and cannot click after scrolling", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.change(pair(100, 400));
    gestures.move(pair(100, 410));
    gestures.change(point(1000));
    gestures.end(point(1010));
    expect(commands).toEqual([{ kind: "scroll", dx: -40, dy: 0 }]);
  });
  it("cancellation clears delayed clicks/holds and releases an owned drag exactly once", () => {
    const { gestures, commands } = setup();
    gestures.start(point());
    gestures.end(point());
    gestures.cancel();
    vi.advanceTimersByTime(1000);
    expect(commands).toEqual([]);
    gestures.start(point());
    vi.advanceTimersByTime(550);
    gestures.move(point(110));
    gestures.cancel();
    gestures.cancel();
    vi.advanceTimersByTime(1000);
    expect(commands.filter((command) => command.kind === "button")).toEqual([
      { kind: "button", button: "left", pressed: true },
      { kind: "button", button: "left", pressed: false },
    ]);
  });
  it("disabled interaction sends no input, including previously scheduled taps", () => {
    let enabled = true;
    const base = setup().options,
      commands: RemoteCommand[] = [];
    const gestures = new StreamGestures(() => ({ ...base, enabled }), {
      send: (command) => commands.push(command),
      zoom: () => {},
      feedback: () => {},
    });
    gestures.start(point());
    gestures.end(point());
    enabled = false;
    vi.advanceTimersByTime(600);
    gestures.start(point());
    gestures.end(point(150));
    expect(commands).toEqual([]);
  });
});
