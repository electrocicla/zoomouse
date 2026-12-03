import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  PanResponder,
  type GestureResponderEvent,
} from "react-native";
import {
  StreamGestures,
  type GestureOptions,
  type GestureOutput,
  type TouchPoint,
} from "../domain/stream-gestures";

function touches(event: GestureResponderEvent): readonly TouchPoint[] {
  return event.nativeEvent.touches.map((point) => ({
    x: point.pageX,
    y: point.pageY,
  }));
}

/** Platform adapter: domain gestures never depend on React, native views or transport. */
export function useStreamGestures(
  options: GestureOptions,
  output: Omit<GestureOutput, "feedback"> &
    Readonly<{ cancelInputs: () => void }>,
) {
  const latest = useRef({ options, output });
  latest.current = { options, output };
  const [feedback, setFeedback] = useState<string | null>(null);
  const controller = useMemo(
    () =>
      new StreamGestures(() => latest.current.options, {
        send: (command) => latest.current.output.send(command),
        zoom: (zoom) => latest.current.output.zoom(zoom),
        feedback: setFeedback,
      }),
    [],
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") controller.cancel();
    });
    return () => {
      subscription.remove();
      controller.cancel();
    };
  }, [controller]);
  useEffect(() => {
    controller.cancel();
  }, [controller, options.enabled, options.mode, options.direction, options.width, options.height]);
  const responder = useMemo(() => {
    let previous: readonly TouchPoint[] = [];
    const enabled = () => latest.current.options.enabled;
    return PanResponder.create({
      onStartShouldSetPanResponder: enabled,
      onMoveShouldSetPanResponder: enabled,
      onPanResponderGrant: (event) => {
        previous = touches(event);
        controller.start(previous);
      },
      onPanResponderStart: (event) => {
        previous = touches(event);
        controller.change(previous);
      },
      onPanResponderMove: (event) => {
        previous = touches(event);
        controller.move(previous);
      },
      onPanResponderEnd: (event) => {
        const remaining = touches(event);
        if (remaining.length) {
          previous = remaining;
          controller.change(remaining);
        }
      },
      onPanResponderRelease: (event) => {
        const changed = event.nativeEvent.changedTouches.map((point) => ({
          x: point.pageX,
          y: point.pageY,
        }));
        controller.end(changed.length === previous.length ? changed : previous);
        previous = [];
      },
      onPanResponderTerminationRequest: () => true,
      onPanResponderTerminate: () => {
        controller.cancel();
        latest.current.output.cancelInputs();
        previous = [];
      },
    });
  }, [controller]);
  return { responder, feedback };
}
