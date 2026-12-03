import { LiveControlScreen } from "./src/screens/LiveControlScreen";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";

export default function App() {
  return <SafeAreaProvider initialMetrics={initialWindowMetrics}><LiveControlScreen /></SafeAreaProvider>;
}
