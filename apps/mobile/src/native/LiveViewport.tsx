import { requireNativeComponent, type ViewProps } from "react-native";

/** Pixels stay in native memory; React only owns the layout. */
export const LiveViewport = requireNativeComponent<ViewProps>("ZoomouseViewport");
