import { useEffect, useState } from "react";
import { Image, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StatusBar, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLiveLan } from "../native/useLiveLan";
import { useMouseDirection } from "../native/useMouseDirection";
import type { LivePhase } from "../domain/live-lan";
import { Action, Panel } from "../ui/Elements";
import { palette, styles } from "../ui/theme";
import { LiveControlTab } from "./LiveControlTab";
import { WanConnectionPanel } from "./WanConnectionPanel";
import { version } from "../../package.json";
import zoomouseIcon from "../../assets/zoomouse-icon.png";

const labels: Readonly<Record<LivePhase, string>> = { idle: "SIN CONEXIÓN", connecting: "CONECTANDO", pending: "VERIFICA EL CÓDIGO", approved: "CONECTADO", error: "DESCONECTADO" };

export function LiveControlScreen() {
  const { snapshot, error, scan, connect, disconnect, send, viewport, forget, confirm, sendText, cancelText } = useLiveLan();
  const { direction, selectDirection, error: directionError } = useMouseDirection();
  const [tab, setTab] = useState<"connection" | "control">("connection");
  const [connectionMode, setConnectionMode] = useState<"lan" | "wan">("lan");
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("53337");
  const insets = useSafeAreaInsets();
  const approved = snapshot.phase === "approved";
  const busy = snapshot.phase === "connecting" || snapshot.phase === "pending" || approved;
  useEffect(() => { if (approved) setTab("control"); else if (snapshot.phase === "error") setTab("connection"); }, [approved, snapshot.phase]);
  const close = () => { disconnect(); setTab("connection"); };
  const startConnection = (address: string, servicePort: string) => { Keyboard.dismiss(); connect(address, servicePort); };
  return <SafeAreaView style={styles.root} edges={["top", "bottom", "left", "right"]}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height" keyboardVerticalOffset={insets.top} enabled={tab === "connection"}>
    <StatusBar barStyle="light-content" hidden={tab === "control"} />
    {tab === "connection" ? <>
      <View style={styles.topBar}><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Image source={zoomouseIcon} style={{ width: 32, height: 32 }} accessible={false} /><Text style={styles.wordmark}>zoomouse</Text></View><Text style={styles.status}>{labels[snapshot.phase]}</Text></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll} style={styles.page}>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 18 }}>
          {([
            { id: "lan", label: "Red Local (Gratis)" },
            { id: "wan", label: "Internet (Pro)" },
          ] as const).map(mode => {
            const selected = connectionMode === mode.id;
            return <Pressable
              key={mode.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => { Keyboard.dismiss(); setConnectionMode(mode.id); }}
              style={[styles.button, !selected && styles.secondaryButton, { flex: 1, marginTop: 0, paddingHorizontal: 10, paddingVertical: 12 }]}
            >
              <Text style={[styles.buttonLabel, !selected && styles.secondaryLabel]}>{mode.label}</Text>
            </Pressable>;
          })}
        </View>
        {connectionMode === "wan" ? <WanConnectionPanel /> : <>
          <Text style={styles.title}>{snapshot.phase==="pending"?"Verifica tu equipo.":"Conecta tu PC."}</Text>
          <Text style={styles.subtitle}>Abre Zoomouse en Windows y conecta ambos dispositivos a la misma red local.</Text>
          {(error || snapshot.error) && <Panel title="No se pudo completar la conexión"><Text selectable style={[styles.body, { color: palette.warning }]}>{error || snapshot.error}</Text></Panel>}
          {!busy&&<Panel title="Equipos en tu red" badge={snapshot.discoveryPhase === "scanning" ? "BUSCANDO · HASTA 10 S" : `${snapshot.hosts.length} ENCONTRADOS`}>
            {snapshot.hosts.map(host => <Pressable key={`${host.ip}:${host.port}`} disabled={busy} accessibilityRole="button"
              accessibilityLabel={`Conectar a ${host.name}, ${host.ip}, puerto ${host.port}`} onPress={() => { setIp(host.ip); setPort(String(host.port)); startConnection(host.ip, String(host.port)); }}
              style={[styles.secondaryButton, { padding: 14, borderRadius: 12, marginVertical: 5 }]}>
              <Text style={styles.strong}>{host.name}</Text><Text selectable style={styles.body}>{host.ip} : {host.port}</Text>
              <Text style={{ color: palette.primary, marginTop: 4 }}>{busy ? "Sesión en curso" : "Toca para conectar"}</Text>
            </Pressable>)}
            {!snapshot.hosts.length && <Text style={styles.body}>{snapshot.discoveryPhase === "scanning" ? "Buscando por mDNS y broadcast UDP…" : "Puedes volver a buscar o introducir la IP de Windows abajo."}</Text>}
            {snapshot.discoveryError && <Text style={[styles.body, { color: palette.warning, marginTop: 8 }]}>{snapshot.discoveryError}</Text>}
            <Action label={snapshot.discoveryPhase === "scanning" ? "Reiniciar búsqueda" : "Buscar equipos"} onPress={scan} secondary />
          </Panel>}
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
            <Text style={styles.body}>Dispones de 3 minutos. Los códigos deben ser idénticos. En Windows, aprueba mouse, teclado y vista. Deja «Recordar este teléfono» activado para entrar directamente en las próximas conexiones. Si no ves la ventana, pulsa «Revisar y aprobar» en el servidor.</Text>
            <Text style={[styles.body, { marginTop: 10 }]}>Se permitirá controlar mouse y teclado y ver el recorte de las pantallas conectadas. Seguir cursor cambia automáticamente a su pantalla; Mover vista permite explorar manualmente la pantalla actual.</Text>
            <Action label="He comparado el código: coincide" onPress={confirm}/>
          </Panel>}
          {approved && <Action label="Abrir control a pantalla completa" onPress={() => setTab("control")} />}
          {busy && <Action label="Cancelar / desconectar" onPress={close} secondary />}
          <Action label="Olvidar equipos guardados y desconectar" onPress={()=>{forget();setTab("connection");}} secondary />
          <Text style={[styles.body, { marginTop: 12 }]}>Zoomouse {version} · LAN 4. Minimizar o bloquear Android conserva la conexión y pausa el vídeo. Usa Desconectar para terminar; bloquear Windows también termina la sesión. Los equipos guardados se verifican antes de reconectar sin aprobación. Android 10 o posterior. Si Windows no responde, sal de Zoomouse desde la bandeja, abre el EXE actual y ejecuta Habilitar-LAN en su carpeta. El permiso LAN depende de la ruta del EXE.</Text>
          <Text selectable style={[styles.body, { marginTop: 12 }]}>Creada por Luis Camilo Salgado Reyes y not-meta QOL tools. Licencia MIT.</Text>
        </>}
      </ScrollView>
    </> : <LiveControlTab approved={approved} frames={snapshot.streamFrames} error={error || snapshot.error} send={send} viewport={viewport} disconnect={close} sendText={sendText} cancelText={cancelText} textSent={snapshot.textSent} textTotal={snapshot.textTotal} textSending={snapshot.textSending} direction={direction} onDirectionChange={selectDirection} directionError={directionError} />}
    <View style={styles.nav} accessibilityRole="tablist">
      {(["connection", "control"] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => { Keyboard.dismiss(); setTab(item); }} style={styles.navItem}>
        <Text style={[styles.navText, tab === item && styles.navTextActive]}>{item === "connection" ? "Conexión" : "Control y pantalla"}</Text>
      </Pressable>)}
    </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
