//! Operational v3 LAN adapter. Native approval is correlated to one established
//! TLS stream; discovery data and renderer IPC cannot grant input authority.
mod discovery;
mod identity;
mod pending;
mod session;
#[cfg(test)]
mod socket_tests;
mod trust;
mod wire;

use crate::ConsentPhase;
use mdns_sd::{IfKind, ServiceDaemon, ServiceInfo};
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use serde::Serialize;
use session::{desktop, NativeBackend, Slot};
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use zoomouse_control::LanAddress;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStatus {
    pub available: bool,
    pub discovery: bool,
    pub address: String,
    pub ip: String,
    pub port: u16,
    pub discovery_error: Option<String>,
    pub phase: String,
    pub phone: String,
    pub approval_id: String,
    pub code: String,
    pub error: Option<String>,
}

struct State {
    status: LiveStatus,
    slot: Option<Slot<NativeBackend>>,
    was_interactive: bool,
    trust: Option<trust::TrustStore>,
}
pub struct LiveHost {
    state: Arc<Mutex<State>>,
    stopped: Arc<AtomicBool>,
    discovery: Option<ServiceDaemon>,
}

impl LiveHost {
    pub fn start() -> Self {
        let state = Arc::new(Mutex::new(State {
            status: LiveStatus {
                available: false,
                discovery: false,
                address: String::new(),
                ip: String::new(),
                port: 0,
                discovery_error: None,
                phase: "offline".into(),
                phone: String::new(),
                approval_id: String::new(),
                code: String::new(),
                error: None,
            },
            slot: None,
            was_interactive: false,
            trust: None,
        }));
        let mut host = Self {
            state,
            stopped: Arc::new(AtomicBool::new(false)),
            discovery: None,
        };
        if let Err(error) = host.initialize() {
            host.stopped.store(true, Ordering::Release);
            host.revoke();
            if let Some(daemon) = &host.discovery {
                let _ = daemon.shutdown();
            }
            if let Ok(mut state) = host.state.lock() {
                state.status.available = false;
                state.status.discovery = false;
                state.status.error = Some(error);
            }
        }
        host
    }

    fn initialize(&mut self) -> Result<(), String> {
        let address = zoomouse_control::lan_addresses()?
            .into_iter()
            .next()
            .ok_or("Conecta Windows a Ethernet o Wi-Fi con una IPv4 privada")?;
        let listener = TcpListener::bind((address.ip, 53337)).map_err(|error| format!("No se pudo abrir {}:53337. Cierra otra instancia de Zoomouse que use este puerto. {error}", address.ip))?;
        let endpoint = listener.local_addr().map_err(|error| error.to_string())?;
        self.state
            .lock()
            .map_err(|_| "LAN state unavailable")?
            .trust = Some(trust::TrustStore::load_default()?);
        listener
            .set_nonblocking(true)
            .map_err(|error| error.to_string())?;
        let (tls, _pin, _certificate) = identity::generate(address.ip)?;
        let name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows".into());
        let suffix = identity::random_id()?;
        let advertised = format!("Zoomouse-{}", &suffix[..8]);
        let service = ServiceInfo::new(
            "_zoomouse._tcp.local.",
            &advertised,
            &format!("zoomouse-{}.local.", &suffix[..8]),
            IpAddr::V4(address.ip),
            endpoint.port(),
            &[("version", "4"), ("name", name.as_str())][..],
        )
        .map_err(|error| error.to_string())?;
        let mdns = (|| -> Result<ServiceDaemon, String> {
            let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
            let registered = (|| -> Result<(), String> {
                daemon
                    .disable_interface(IfKind::All)
                    .map_err(|e| e.to_string())?;
                daemon
                    .enable_interface(IfKind::Addr(IpAddr::V4(address.ip)))
                    .map_err(|e| e.to_string())?;
                daemon.register(service).map_err(|e| e.to_string())?;
                Ok(())
            })();
            if let Err(error) = registered {
                let _ = daemon.shutdown();
                return Err(error);
            }
            Ok(daemon)
        })();
        let mdns_error = mdns.as_ref().err().map(|e| format!("mDNS: {e}"));
        self.discovery = mdns.ok();
        let udp = discovery::start(
            address.clone(),
            endpoint.port(),
            name,
            Arc::clone(&self.stopped),
        );
        {
            let mut state = self.state.lock().map_err(|_| "LAN state unavailable")?;
            state.status.available = true;
            state.status.discovery = self.discovery.is_some() || udp.is_ok();
            state.status.phase = "idle".into();
            state.status.address = endpoint.to_string();
            state.status.ip = address.ip.to_string();
            state.status.port = endpoint.port();
            state.status.discovery_error = mdns_error.or_else(|| udp.err());
        }
        let monitor_address = address.clone();
        let state = Arc::clone(&self.state);
        let stopped = Arc::clone(&self.stopped);
        std::thread::Builder::new()
            .name("zoomouse-lan-listener".into())
            .spawn(move || {
                let mut attempts = std::collections::VecDeque::new();
                let mut last_monitor = Instant::now();
                let mut last_interface_check = Instant::now();
                while !stopped.load(Ordering::Acquire) {
                    if last_monitor.elapsed() >= Duration::from_millis(250) {
                        monitor(&state);
                        last_monitor = Instant::now();
                    }
                    if last_interface_check.elapsed() >= Duration::from_secs(2) {
                        if !zoomouse_control::lan_addresses()
                            .is_ok_and(|addresses| addresses.contains(&address))
                        {
                            revoke_state(&state);
                            if let Ok(mut guard) = state.lock() {
                                guard.status.available = false;
                                guard.status.discovery = false;
                                guard.status.error =
                                    Some("La interfaz LAN cambió. Reinicia el servidor.".into());
                            }
                            break;
                        }
                        last_interface_check = Instant::now();
                    }
                    match listener.accept() {
                        Ok((socket, peer)) => {
                            let IpAddr::V4(peer_ip) = peer.ip() else {
                                continue;
                            };
                            if !same_subnet(&address, peer_ip) {
                                continue;
                            }
                            let now = Instant::now();
                            while attempts.front().is_some_and(|time: &Instant| {
                                now.duration_since(*time) >= Duration::from_secs(60)
                            }) {
                                attempts.pop_front();
                            }
                            if attempts.len() >= 8 {
                                if let Ok(mut guard) = state.lock() { guard.status.error = Some("Límite de intentos LAN: espera hasta 60 segundos antes de reconectar.".into()); }
                                continue;
                            }
                            attempts.push_back(now);
                            // Reserve one candidate before TLS work: bounded threads and no queue hijack.
                            let busy = state.lock().map_or(true, |state| {
                                state.slot.as_ref().is_some_and(|slot| {
                                    matches!(
                                        slot.host.phase(),
                                        ConsentPhase::Pending | ConsentPhase::Approved
                                    ) || slot.host.cleanup_failed()
                                })
                            });
                            if busy {
                                if let Ok(mut guard) = state.lock() { guard.status.error = Some("Ya hay un teléfono o una aprobación pendiente. Cancela esa sesión antes de reconectar.".into()); }
                                continue;
                            }
                            // Serial handshake is bounded to five seconds. Existing sessions are monitored by the worker itself.
                            if let Err(error) = serve(socket, Arc::clone(&tls), &state) {
                                if let Ok(mut guard) = state.lock() {
                                    guard.status.error = Some(format!("Conexión entrante: {}", error.chars().filter(|c| !c.is_control()).take(220).collect::<String>()));
                                }
                            }
                        }
                        Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(30))
                        }
                        Err(_) => break,
                    }
                }
                revoke_state(&state);
            })
            .map_err(|error| error.to_string())?;
        // Independent native desktop guard must run even during blocked TLS IO.
        let state = Arc::clone(&self.state);
        let stopped = Arc::clone(&self.stopped);
        std::thread::Builder::new()
            .name("zoomouse-live-desktop".into())
            .spawn(move || {
                let mut last_interface_check = Instant::now();
                while !stopped.load(Ordering::Acquire) {
                    monitor(&state);
                    if last_interface_check.elapsed() >= Duration::from_secs(2) {
                        if !zoomouse_control::lan_addresses()
                            .is_ok_and(|addresses| addresses.contains(&monitor_address))
                        {
                            revoke_state(&state);
                            stopped.store(true, Ordering::Release);
                            if let Ok(mut guard) = state.lock() {
                                guard.status.available = false;
                                guard.status.discovery = false;
                                guard.status.error =
                                    Some("La interfaz LAN cambió. Reinicia el servidor.".into());
                            }
                            break;
                        }
                        last_interface_check = Instant::now();
                    }
                    std::thread::sleep(Duration::from_millis(250));
                }
            })
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn status(&self) -> Result<LiveStatus, String> {
        let state = self.state.lock().map_err(|_| "LAN state unavailable")?;
        let mut status = state.status.clone();
        if let Some(slot) = &state.slot {
            status.phase = match slot.host.phase() {
                ConsentPhase::Pending => "pending",
                ConsentPhase::Approved => "approved",
                _ => "revoked",
            }
            .into();
            status.phone = slot.name.clone();
            status.code = slot.code.clone();
            if slot.host.phase() == ConsentPhase::Pending {
                status.approval_id = slot.id.clone();
            }
            if slot.host.cleanup_failed() {
                status.error = Some(
                    "No se pudo liberar una entrada. Bloqueado hasta recuperar el escritorio."
                        .into(),
                );
            }
        }
        Ok(status)
    }
    /// Only call from an OS-native menu/dialog event, never register this as IPC.
    pub fn approve_from_native_ui(&self, id: &str, remember: bool) -> Result<(), String> {
        let context = desktop().map_err(|error| error.to_string())?;
        let mut state = self.state.lock().map_err(|_| "LAN state unavailable")?;
        if !state.status.available || self.stopped.load(Ordering::Acquire) {
            return Err("El servidor no está disponible".into());
        }
        let slot = state.slot.as_mut().ok_or("No hay solicitud pendiente")?;
        slot.approve(id, &context, Instant::now())
            .map_err(|error| error.to_string())?;
        if let Err(error) = slot.select_capture() {
            let _ = slot.revoke();
            state.status.error = Some(format!("No se pudo iniciar la vista autorizada: {error}"));
            return Err(error);
        }
        if remember {
            let device = slot.device_id.clone();
            let name = slot.name.clone();
            let result = state
                .trust
                .as_mut()
                .ok_or("No hay almacén de vínculos")?
                .remember(&device, &name);
            match result {
                Ok(token) => {
                    if let Some(slot) = state.slot.as_mut() {
                        slot.remember_token = Some(token);
                    }
                }
                Err(error) => {
                    if let Some(slot) = state.slot.as_mut() {
                        let _ = slot.revoke();
                    }
                    state.status.error = Some(format!("No se pudo recordar el teléfono: {error}"));
                    return Err(error);
                }
            }
        }
        state.status.error = None;
        Ok(())
    }
    /// Native rejection is correlated to one pending request, never its successor.
    pub fn reject_from_native_ui(&self, id: &str) -> Result<(), String> {
        let mut state = self.state.lock().map_err(|_| "LAN state unavailable")?;
        let slot = state
            .slot
            .as_mut()
            .filter(|slot| slot.id == id && slot.host.phase() == ConsentPhase::Pending)
            .ok_or("La solicitud ya no está pendiente")?;
        slot.revoke().map_err(|error| error.to_string())?;
        state.status.error =
            Some("Solicitud rechazada en Windows. Puedes volver a conectar.".into());
        Ok(())
    }
    pub fn report_native_review_failure(&self, id: &str) {
        if let Ok(mut state) = self.state.lock() {
            if state
                .slot
                .as_ref()
                .is_some_and(|slot| slot.id == id && slot.host.phase() == ConsentPhase::Pending)
            {
                state.status.error = Some("No se pudo abrir la ventana de aprobación. Pulsa Revisar o usa el icono de Zoomouse en la bandeja.".into());
            }
        }
    }
    pub fn revoke(&self) -> bool {
        revoke_state(&self.state)
    }
    pub fn forget_devices(&self) -> Result<(), String> {
        let mut state = self.state.lock().map_err(|_| "LAN state unavailable")?;
        let clean = state.slot.as_mut().is_none_or(|slot| slot.revoke().is_ok());
        state
            .trust
            .as_mut()
            .ok_or("No hay vínculos disponibles")?
            .clear()?;
        if clean {
            Ok(())
        } else {
            Err("Vínculos borrados; no se pudo confirmar la liberación de entradas".into())
        }
    }
}
impl Default for LiveHost {
    fn default() -> Self {
        Self::start()
    }
}
impl Drop for LiveHost {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
        if let Ok(mut state) = self.state.lock() {
            state.status.available = false;
        }
        self.revoke();
        if let Some(daemon) = &self.discovery {
            let _ = daemon.shutdown();
        }
    }
}

fn same_subnet(address: &LanAddress, peer: Ipv4Addr) -> bool {
    let mask = u32::MAX << (32 - address.prefix);
    let network = u32::from(address.ip) & mask;
    let value = u32::from(peer);
    peer.is_private()
        && peer != address.ip
        && value & mask == network
        && value != network
        && value != network | !mask
}

fn revoke_state(state: &Mutex<State>) -> bool {
    let mut guard = match state.lock() {
        Ok(guard) => guard,
        Err(error) => error.into_inner(),
    };
    guard.slot.as_mut().is_none_or(|slot| slot.revoke().is_ok())
}
fn monitor(state: &Mutex<State>) {
    let context = desktop();
    let interactive = context.is_ok();
    let mut guard = match state.lock() {
        Ok(guard) => guard,
        Err(error) => {
            let mut guard = error.into_inner();
            if let Some(slot) = &mut guard.slot {
                let _ = slot.revoke();
            }
            return;
        }
    };
    let restored = interactive && !guard.was_interactive;
    guard.was_interactive = interactive;
    if let Some(slot) = &mut guard.slot {
        if ((!interactive || Instant::now() >= slot.deadline)
            && matches!(
                slot.host.phase(),
                ConsentPhase::Pending | ConsentPhase::Approved
            ))
            || (restored && slot.host.cleanup_failed())
        {
            let _ = slot.revoke();
        } else if let Ok(context) = &context {
            if slot.release_idle_inputs(context, Instant::now()).is_err() {
                let _ = slot.revoke();
            }
        }
    }
}

struct Socket {
    raw: TcpStream,
    deadline: Option<Instant>,
}
impl Read for Socket {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let timeout = self
            .deadline
            .map_or(Some(Duration::from_secs(60)), |deadline| {
                deadline.checked_duration_since(Instant::now())
            });
        let timeout = timeout
            .filter(|duration| !duration.is_zero())
            .ok_or_else(|| io::Error::new(io::ErrorKind::TimedOut, "TLS deadline"))?;
        self.raw
            .set_read_timeout(Some(timeout.min(Duration::from_secs(
                if self.deadline.is_some() { 5 } else { 60 },
            ))))?;
        self.raw.read(buffer)
    }
}
impl Write for Socket {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        self.raw.set_write_timeout(Some(Duration::from_secs(3)))?;
        self.raw.write(buffer)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.raw.flush()
    }
}

fn serve(socket: TcpStream, tls: Arc<ServerConfig>, state: &Mutex<State>) -> Result<(), String> {
    // Winsock accepted sockets inherit the listener's nonblocking mode.
    // TLS and framed reads below require blocking I/O with bounded timeouts.
    socket
        .set_nonblocking(false)
        .map_err(|error| format!("TCP blocking mode: {error}"))?;
    socket
        .set_nodelay(true)
        .map_err(|error| error.to_string())?;
    let cleanup_socket = socket.try_clone().map_err(|error| error.to_string())?;
    let mut stream = StreamOwned::new(
        ServerConnection::new(tls).map_err(|error| error.to_string())?,
        Socket {
            raw: socket,
            deadline: Some(Instant::now() + Duration::from_secs(5)),
        },
    );
    while stream.conn.is_handshaking() {
        stream
            .conn
            .complete_io(&mut stream.sock)
            .map_err(|error| format!("TLS handshake: {error}"))?;
    }
    let host_id = state
        .lock()
        .map_err(|_| "LAN state unavailable")?
        .trust
        .as_ref()
        .ok_or("No hay almacén de vínculos")?
        .host_id()
        .to_owned();
    wire::write(
        &mut stream,
        &wire::Candidate {
            version: wire::VERSION,
            phase: "candidate",
            host_id: &host_id,
        },
    )
    .map_err(|e| e.to_string())?;
    let hello: wire::Hello =
        wire::read(&mut stream).map_err(|error| format!("TLS establecido; saludo: {error}"))?;
    if hello.version != wire::VERSION
        || hello.name.trim().is_empty()
        || hello.name.len() > 96
        || hello.name.chars().any(char::is_control)
    {
        return Err("Invalid hello".into());
    }
    let trust_exporter = stream
        .conn
        .export_keying_material([0u8; 32], trust::EXPORTER, None)
        .map_err(|e| e.to_string())?;
    let server_proof = state
        .lock()
        .map_err(|_| "LAN state unavailable")?
        .trust
        .as_ref()
        .ok_or("No hay almacén de vínculos")?
        .verify(&hello.device_id, hello.proof.as_deref(), &trust_exporter)?;
    let trusted = server_proof.is_some();
    let id = identity::random_id()?;
    let binding = stream
        .conn
        .export_keying_material([0u8; 32], b"ZOOMOUSE-LIVE-V3", Some(id.as_bytes()))
        .map_err(|error| error.to_string())?;
    let comparison = stream
        .conn
        .export_keying_material([0u8; 32], b"EXPORTER-ZOOMOUSE-PAIRING-V3", None)
        .map_err(|e| e.to_string())?;
    let code = identity::comparison(&comparison);
    let context = desktop().map_err(|error| error.to_string())?;
    let mut slot = Slot::new(
        id.clone(),
        code.clone(),
        hello.name,
        identity::hex(&binding),
        NativeBackend(zoomouse_control::WindowsHostInput::new(id.clone())),
        &context,
    )
    .map_err(|error| error.to_string())?;
    slot.socket = Some(cleanup_socket);
    slot.device_id = hello.device_id;
    {
        let mut state = state.lock().map_err(|_| "LAN state unavailable")?;
        if !state.status.available {
            return Err("LAN service stopped".into());
        }
        if trusted {
            // Revalidate under the same lock as publication: forgetting a device
            // cannot race an earlier proof check and silently restore authority.
            state
                .trust
                .as_ref()
                .ok_or("No hay vínculos disponibles")?
                .verify(&slot.device_id, hello.proof.as_deref(), &trust_exporter)?;
            slot.approve(&id, &context, Instant::now())
                .map_err(|e| e.to_string())?;
            slot.select_capture()?;
        }
        state.status.error = None;
        state.slot = Some(slot);
    }
    stream.sock.deadline = None;
    let outcome = (|| -> io::Result<()> {
        wire::write(
            &mut stream,
            &wire::Reply {
                version: wire::VERSION,
                phase: "pending",
                id: &id,
                code: &code,
                video: wire::Video::default(),
                authentication: wire::Authentication {
                    host_id: host_id.clone(),
                    trusted,
                    server_proof,
                    remember_token: None,
                    approval_seconds: 180,
                },
            },
        )?;
        stream
            .sock
            .raw
            .set_read_timeout(Some(Duration::from_millis(50)))?;
        loop {
            let phase = state
                .lock()
                .map_err(|_| io::Error::other("LAN state unavailable"))?
                .slot
                .as_ref()
                .filter(|slot| slot.id == id)
                .map(|slot| slot.host.phase());
            match phase {
                Some(ConsentPhase::Approved) => {
                    if !trusted {
                        pending::poll(&mut stream.conn, &mut stream.sock.raw)?;
                    }
                    break;
                }
                Some(ConsentPhase::Pending) => {
                    pending::poll(&mut stream.conn, &mut stream.sock.raw)?;
                    std::thread::sleep(Duration::from_millis(50));
                }
                _ => return Err(io::Error::other("Consent denied")),
            }
        }
        let remember_token = state
            .lock()
            .map_err(|_| io::Error::other("LAN state unavailable"))?
            .slot
            .as_ref()
            .filter(|slot| slot.id == id)
            .and_then(|slot| slot.remember_token.clone());
        wire::write(
            &mut stream,
            &wire::Reply {
                version: wire::VERSION,
                phase: "approved",
                id: &id,
                code: &code,
                video: wire::Video::default(),
                authentication: wire::Authentication {
                    host_id: host_id.clone(),
                    trusted,
                    server_proof: None,
                    remember_token,
                    approval_seconds: 180,
                },
            },
        )?;
        loop {
            let frame: wire::Frame = wire::read(&mut stream)?;
            let context = desktop().map_err(io::Error::other)?;
            let mut state = state
                .lock()
                .map_err(|_| io::Error::other("LAN state unavailable"))?;
            let slot = state
                .slot
                .as_mut()
                .filter(|slot| slot.id == id)
                .ok_or_else(|| io::Error::other("Session gone"))?;
            let keep = slot
                .input(frame, &context, Instant::now())
                .map_err(io::Error::other)?;
            let frame = if keep {
                slot.video_frame().map_err(io::Error::other)?
            } else {
                None
            };
            // Revoke closes the cloned TCP socket. Do not hold the native
            // consent lock during network IO: emergency stop remains responsive.
            drop(state);
            if !keep {
                break;
            }
            let video = frame
                .as_ref()
                .map_or_else(wire::Video::default, |frame| wire::Video {
                    frame_length: frame.bytes.len(),
                    width: frame.width,
                    height: frame.height,
                    cursor_x: frame.cursor_x,
                    cursor_y: frame.cursor_y,
                });
            wire::write(
                &mut stream,
                &wire::Reply {
                    version: wire::VERSION,
                    phase: "approved",
                    id: &id,
                    code: &code,
                    video,
                    authentication: wire::Authentication::default(),
                },
            )?;
            if let Some(frame) = frame {
                stream.write_all(&frame.bytes)?;
                stream.flush()?;
            }
        }
        Ok(())
    })();
    if let Ok(mut state) = state.lock() {
        if let Some(slot) = state.slot.as_mut().filter(|slot| slot.id == id) {
            let _ = slot.revoke();
        }
        if let Err(error) = &outcome {
            state.status.error = Some(error.to_string());
        }
    }
    outcome.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn peers_must_share_a_physical_private_subnet() {
        let local = LanAddress {
            ip: Ipv4Addr::new(192, 168, 1, 2),
            prefix: 24,
        };
        for ip in [
            "192.168.2.3",
            "192.168.1.0",
            "192.168.1.255",
            "8.8.8.8",
            "192.168.1.2",
        ] {
            assert!(!same_subnet(&local, ip.parse().unwrap()));
        }
        assert!(same_subnet(&local, "192.168.1.4".parse().unwrap()));
    }
}
