//! Unauthenticated locators only. Never carries consent, pixels or input.
use super::same_subnet;
use serde::Serialize;
use std::{
    io,
    net::{IpAddr, Ipv4Addr, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use zoomouse_control::LanAddress;

pub const PORT: u16 = 53338;
const PREFIX: &str = "ZOOMOUSE_DISCOVER_V4|";

#[derive(Serialize)]
struct Locator<'a> {
    version: u8,
    nonce: &'a str,
    name: &'a str,
    host: Ipv4Addr,
    port: u16,
}

fn nonce(packet: &[u8]) -> Option<&str> {
    let value = std::str::from_utf8(packet).ok()?.strip_prefix(PREFIX)?;
    (value.len() == 32
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)))
    .then_some(value)
}

pub(super) fn start(
    address: LanAddress,
    port: u16,
    name: String,
    stopped: Arc<AtomicBool>,
) -> Result<(), String> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT))
        .map_err(|e| format!("Búsqueda UDP no disponible: {e}"))?;
    socket
        .set_read_timeout(Some(Duration::from_millis(300)))
        .map_err(|e| e.to_string())?;
    // Outbound replies use the same physical interface as the TCP control socket.
    let reply = UdpSocket::bind((address.ip, 0)).map_err(|e| e.to_string())?;
    reply
        .set_write_timeout(Some(Duration::from_millis(200)))
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("zoomouse-discovery-udp".into())
        .spawn(move || {
            let mut buffer = [0u8; 128];
            let mut window = Instant::now();
            let mut count = 0u8;
            while !stopped.load(Ordering::Acquire) {
                match socket.recv_from(&mut buffer) {
                    Ok((size, peer)) => {
                        let IpAddr::V4(ip) = peer.ip() else {
                            continue;
                        };
                        if ip != address.ip && !same_subnet(&address, ip) {
                            continue;
                        }
                        let Some(nonce) = nonce(&buffer[..size]) else {
                            continue;
                        };
                        if window.elapsed() >= Duration::from_secs(1) {
                            count = 0;
                            window = Instant::now();
                        }
                        if count >= 8 {
                            continue;
                        }
                        count += 1;
                        if let Ok(bytes) = serde_json::to_vec(&Locator {
                            version: super::wire::VERSION,
                            nonce,
                            name: &name,
                            host: address.ip,
                            port,
                        }) {
                            let _ = reply.send_to(&bytes, peer);
                        }
                    }
                    Err(error)
                        if matches!(
                            error.kind(),
                            io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                        ) => {}
                    Err(_) => break,
                }
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn discovery_requires_exact_version_and_nonce() {
        assert_eq!(
            nonce(b"ZOOMOUSE_DISCOVER_V4|0123456789abcdef0123456789abcdef"),
            Some("0123456789abcdef0123456789abcdef")
        );
        for invalid in [
            "ZOOMOUSE_DISCOVER_V2|0123456789abcdef0123456789abcdef",
            "ZOOMOUSE_DISCOVER_V3|x",
            "ZOOMOUSE_DISCOVER_V3|0123456789abcdef0123456789abcdef\n",
        ] {
            assert!(nonce(invalid.as_bytes()).is_none());
        }
    }
}
