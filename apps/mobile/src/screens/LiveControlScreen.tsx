import { useEffect, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StatusBar, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLiveLan } from "../native/useLiveLan";
import type { LivePhase } from "../domain/live-lan";
import { Action, Panel } from "../ui/Elements";
import { palette, styles } from "../ui/theme";
import { LiveControlTab } from "./LiveControlTab";
import { version } from "../../package.json";

const labels: Readonly<Record<LivePhase, string>> = { idle: "SIN CONEXIÓN", connecting: "CONECTANDO", pending: "VERIFICA EL CÓDIGO", approved: "CONECTADO", error: "DESCONECTADO" };

export function LiveControlScreen() {
  const { snapshot, error, scan, connect, disconnect, send, viewport } = useLiveLan();
  const [tab, setTab] = useState<"connection" | "control">("connection");
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("53337");
  const insets = useSafeAreaInsets();
  const approved = snapshot.phase === "approved";
  const busy = snapshot.phase === "connecting" || snapshot.phase === "pending" || approved;
  useEffect(() => { if (approved) setTab("control"); }, [approved]);
  const close = () => { disconnect(); setTab("connection"); };
  const startConnection = (address: string, servicePort: string) => { Keyboard.dismiss(); connect(address, servicePort); };
  return <SafeAreaView style={styles.root} edges={["top", "bottom", "left", "right"]}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height" keyboardVerticalOffset={insets.top} enabled={tab === "connection"}>
    <StatusBar barStyle="light-content" hidden={tab === "control"} />
    {tab === "connection" ? <>
      <View style={styles.topBar}><Text style={styles.wordmark}>zoomouse</Text><Text style={styles.status}>{labels[snapshot.phase]}</Text></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll} style={styles.page}>
        <Text style={styles.title}>Conecta tu PC.</Text>
        <Text style={styles.subtitle}>Abre Zoomouse en Windows y conecta ambos dispositivos a la misma red local.</Text>
        {(error || snapshot.error) && <Panel title="No se pudo completar la conexión"><Text selectable style={[styles.body, { color: palette.warning }]}>{error || snapshot.error}</Text></Panel>}
        <Panel title="Equipos en tu red" badge={snapshot.discoveryPhase === "scanning" ? "BUSCANDO · HASTA 10 S" : `${snapshot.hosts.length} ENCONTRADOS`}>
          {snapshot.hosts.map(host => <Pressable key={`${host.ip}:${host.port}`} disabled={busy} accessibilityRole="button"
            accessibilityLabel={`Conectar a ${host.name}, ${host.ip}, puerto ${host.port}`} onPress={() => { setIp(host.ip); setPort(String(host.port)); startConnection(host.ip, String(host.port)); }}
            style={[styles.secondaryButton, { padding: 14, borderRadius: 12, marginVertical: 5 }]}>
            <Text style={styles.strong}>{host.name}</Text><Text selectable style={styles.body}>{host.ip} : {host.port}</Text>
            <Text style={{ color: palette.primary, marginTop: 4 }}>{busy ? "Sesión en curso" : "Toca para conectar"}</Text>
          </Pressable>)}
          {!snapshot.hosts.length && <Text style={styles.body}>{snapshot.discoveryPhase === "scanning" ? "Buscando por mDNS y broadcast UDP…" : "Puedes volver a buscar o introducir la IP de Windows abajo."}</Text>}
          {snapshot.discoveryError && <Text style={[styles.body, { color: palette.warning, marginTop: 8 }]}>{snapshot.discoveryError}</Text>}
          <Action label={snapshot.discoveryPhase === "scanning" ? "Reiniciar búsqueda" : "Buscar equipos"} onPress={scan} secondary />
        </Panel>
        {!busy && <Panel title="Conectar por IP y puerto">
          <Text style={styles.body}>Introduce los dos datos que muestra el servidor Windows.</Text>
          <Text style={[styles.body, { marginTop: 12 }]}>IP del equipo</Text>
          <TextInput accessibilityLabel="IP de Windows" style={styles.input} value={ip} onChangeText={setIp} placeholder="192.168.1.19"
            placeholderTextColor={palette.disabled} autoCapitalize="none" autoCorrect={false} keyboardType="default" maxLength={15} />
          <Text style={[styles.body, { marginTop: 12 }]}>Puerto TCP</Text>
          <TextInput accessibilityLabel="Puerto del servidor" style={styles.input} value={port} onChangeText={setPort} placeholder="53337"
            placeholderTextColor={palette.disabled} keyboardType="number-pad" maxLength={5} />
          <Action label="Conectar a Windows" onPress={() => startConnection(ip, port)} disabled={!ip.trim() || !port.trim()} />
        </Panel>}
        {snapshot.phase === "pending" && <Panel title="Compara este código en Windows" badge="APROBACIÓN LOCAL">
          <Text selectable adjustsFontSizeToFit numberOfLines={1} style={[styles.title, { fontSize: 27, letterSpacing: 2, marginVertical: 14 }]}>{snapshot.code}</Text>
          <Text style={styles.body}>Los códigos deben ser idénticos. En la ventana de aprobación que se abre en Windows, elige «Aprobar mouse y vista». Si no la ves, pulsa «Revisar y aprobar» en la pantalla del servidor. El icono junto al reloj también permite aprobar.</Text>
          <Text style={[styles.body, { marginTop: 10 }]}>Se compartirá el recorte del monitor principal que sigue al cursor durante esta sesión.</Text>
        </Panel>}
        {approved && <Action label="Abrir control a pantalla completa" onPress={() => setTab("control")} />}
        {busy && <Action label="Cancelar / desconectar" onPress={close} secondary />}
        <Text style={[styles.body, { marginTop: 12 }]}>Zoomouse {version} · LAN 3. Android 10 o posterior. Si Windows no responde, ejecuta Habilitar-LAN en la carpeta del servidor y revisa el aislamiento de dispositivos del router. Salir de la app o bloquear Windows termina la sesión.</Text>
      </ScrollView>
    </> : <LiveControlTab approved={approved} frames={snapshot.streamFrames} error={error || snapshot.error} send={send} viewport={viewport} disconnect={close} />}
    <View style={styles.nav} accessibilityRole="tablist">
      {(["connection", "control"] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => { Keyboard.dismiss(); setTab(item); }} style={styles.navItem}>
        <Text style={[styles.navText, tab === item && styles.navTextActive]}>{item === "connection" ? "Conexión" : "Control y pantalla"}</Text>
      </Pressable>)}
    </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
