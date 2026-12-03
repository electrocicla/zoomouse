import { pointerDelta, type MouseDirection } from "./mouse-movement";
import { panFraction, type RemoteCommand } from "./remote-input";

export type StreamZoom = 1 | 2 | 4;
export interface TouchPoint {
  readonly x: number;
  readonly y: number;
}
export interface GestureOptions {
  readonly enabled: boolean;
  readonly mode: "mouse" | "view";
  readonly width: number;
  readonly height: number;
  readonly speed: number;
  readonly direction: MouseDirection;
  readonly zoom: StreamZoom;
  readonly buttonHeld: boolean;
}
export interface GestureOutput {
  readonly send: (command: RemoteCommand) => void;
  readonly zoom: (zoom: StreamZoom) => void;
  readonly feedback: (message: string | null) => void;
}
type Motion =
  | "pending"
  | "pointer"
  | "scroll"
  | "pan"
  | "pinch"
  | "drag"
  | "ignored";
interface Session {
  readonly origin: TouchPoint;
  previous: TouchPoint;
  span: number;
  fingers: number;
  maxFingers: number;
  motion: Motion;
  armed: boolean;
  secondTap: boolean;
  zoom: StreamZoom;
  sent: number;
  tappable: boolean;
}
const distance = (a: TouchPoint, b: TouchPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
function centroid(points: readonly TouchPoint[]): TouchPoint {
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}
function span(points: readonly TouchPoint[]): number {
  return points[0] && points[1] ? distance(points[0], points[1]) : 0;
}
const valid = (points: readonly TouchPoint[]): boolean =>
  points.length > 0 &&
  points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

/** One gesture owns at most one native button. No delayed input survives cancellation. */
export class StreamGestures {
  private session: Session | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private tapTimer: ReturnType<typeof setTimeout> | undefined;
  private tap: Readonly<{ point: TouchPoint; time: number }> | null = null;
  private ownsButton = false;
  constructor(
    private readonly options: () => GestureOptions,
    private readonly output: GestureOutput,
  ) {}

  start(points: readonly TouchPoint[]): void {
    if (!this.options().enabled || !valid(points)) {
      this.cancel();
      return;
    }
    this.endSession();
    const point = centroid(points),
      now = Date.now();
    const secondTap =
      points.length === 1 &&
      this.tap !== null &&
      now - this.tap.time <= 280 &&
      distance(point, this.tap.point) <= 24;
    if (this.tap && !secondTap) this.commitTap();
    if (secondTap) this.clearTap();
    this.session = {
      origin: point,
      previous: point,
      span: span(points),
      fingers: points.length,
      maxFingers: points.length,
      motion: "pending",
      armed: false,
      secondTap,
      zoom: this.options().zoom,
      sent: 0,
      tappable: true,
    };
    if (
      points.length === 1 &&
      this.options().mode === "mouse" &&
      !this.options().buttonHeld
    ) {
      this.holdTimer = setTimeout(() => {
        if (
          this.session?.motion === "pending" &&
          this.session.maxFingers === 1 &&
          this.options().enabled
        ) {
          this.session.armed = true;
          this.output.feedback(
            "Mueve para arrastrar · suelta para clic derecho",
          );
        }
      }, 550);
    }
  }

  change(points: readonly TouchPoint[]): void {
    const current = this.session;
    if (!current) return;
    if (!valid(points)) {
      this.cancel();
      return;
    }
    if (!this.options().enabled) {
      this.cancel();
      return;
    }
    if (points.length === current.fingers) return;
    this.clearHold();
    this.releaseButton();
    current.previous = centroid(points);
    current.span = span(points);
    current.fingers = points.length;
    current.maxFingers = Math.max(current.maxFingers, points.length);
    current.secondTap = false;
    current.armed = false;
    if (current.motion !== "pending") current.tappable = false;
    // Once a multi-touch gesture starts, lifting one finger cannot turn it into a click/drag.
    current.motion = "pending";
    this.output.feedback(null);
  }

  move(points: readonly TouchPoint[], final = false): void {
    const current = this.session,
      options = this.options();
    if (!current) return;
    if (!valid(points)) {
      this.cancel();
      return;
    }
    if (!options.enabled) {
      this.cancel();
      return;
    }
    if (points.length !== current.fingers) {
      this.change(points);
      return;
    }
    if (current.maxFingers >= 2 && points.length < 2) return;
    if (current.motion === "ignored") return;
    const point = centroid(points),
      dx = point.x - current.previous.x,
      dy = point.y - current.previous.y;
    const shift = Math.hypot(dx, dy),
      nextSpan = span(points);
    if (current.motion === "pending") {
      const spanShift = Math.abs(nextSpan - current.span);
      if (
        points.length === 2 &&
        current.span >= 24 &&
        spanShift >= 12 &&
        spanShift > shift
      ) {
        current.motion = "pinch";
        this.clearHold();
        this.output.feedback("Pellizca para zoom · 1× / 2× / 4×");
      } else if (shift >= 6) {
        this.clearHold();
        current.tappable = false;
        current.motion =
          points.length > 2
            ? "ignored"
            : options.mode === "view"
              ? "pan"
              : points.length === 2
                ? "scroll"
                : current.armed || current.secondTap
                  ? "drag"
                  : "pointer";
        if (current.motion === "ignored") return;
        if (current.motion === "drag" && !options.buttonHeld) {
          this.ownsButton = true;
          this.output.send({ kind: "button", button: "left", pressed: true });
        }
        this.output.feedback(
          current.motion === "drag"
            ? "Arrastrando · levanta para soltar"
            : null,
        );
      } else return;
    }
    if (current.motion === "pinch") {
      const measuredSpan = Math.max(24, nextSpan);
      const ratio = measuredSpan / current.span;
      if (ratio >= 1.25 || ratio <= 0.8) {
        const next: StreamZoom =
          ratio >= 1.25
            ? current.zoom === 1
              ? 2
              : 4
            : current.zoom === 4
              ? 2
              : 1;
        if (next !== current.zoom) {
          current.zoom = next;
          this.output.zoom(next);
          this.output.feedback(`Zoom ${next}×`);
        }
        current.span = measuredSpan;
      }
      current.previous = point;
      return;
    }
    const now = Date.now();
    if (!final && now - current.sent < 34) return;
    current.previous = point;
    current.sent = now;
    if (dx === 0 && dy === 0) return;
    if (current.motion === "pan")
      this.output.send({
        kind: "panView",
        ...panFraction(dx, dy, options.width, options.height),
      });
    else if (current.motion === "scroll")
      this.output.send({
        kind: "scroll",
        dx: dx === 0 ? 0 : Math.max(-2000, Math.min(2000, -dx * 4)),
        dy: dy === 0 ? 0 : Math.max(-2000, Math.min(2000, -dy * 4)),
      });
    else
      this.output.send({
        kind: "move",
        ...pointerDelta(dx, dy, options.speed, options.direction),
      });
  }

  end(points: readonly TouchPoint[]): void {
    const current = this.session;
    if (!current) return;
    if (!valid(points)) {
      this.cancel();
      return;
    }
    if (!this.options().enabled) {
      this.cancel();
      return;
    }
    this.move(points, true);
    if (
      current.motion === "pending" &&
      current.tappable &&
      this.options().mode === "mouse" &&
      !this.options().buttonHeld
    ) {
      if (current.maxFingers === 2)
        this.output.send({ kind: "click", button: "right" });
      else if (current.maxFingers === 3)
        this.output.send({ kind: "click", button: "middle" });
      else if (current.maxFingers === 1 && current.armed)
        this.output.send({ kind: "click", button: "right" });
      else if (current.maxFingers === 1 && current.secondTap)
        this.output.send({ kind: "doubleClick", button: "left" });
      else if (current.maxFingers === 1) {
        this.tap = { point: current.origin, time: Date.now() };
        this.tapTimer = setTimeout(() => this.commitTap(), 280);
      }
    }
    this.endSession();
  }

  cancel(): void {
    this.clearTap();
    this.endSession();
  }
  private endSession(): void {
    this.clearHold();
    this.releaseButton();
    this.session = null;
    this.output.feedback(null);
  }
  private releaseButton(): void {
    if (this.ownsButton) {
      this.ownsButton = false;
      this.output.send({ kind: "button", button: "left", pressed: false });
    }
  }
  private clearHold(): void {
    if (this.holdTimer !== undefined) clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
  }
  private clearTap(): void {
    if (this.tapTimer !== undefined) clearTimeout(this.tapTimer);
    this.tapTimer = undefined;
    this.tap = null;
  }
  private commitTap(): void {
    const pending = this.tap;
    this.clearTap();
    if (pending && this.options().enabled)
      this.output.send({ kind: "click", button: "left" });
  }
}
