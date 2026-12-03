//! Opt-in native acceptance. The real serve/TLS/capture/input path is exercised
//! against Node/OpenSSL, on loopback only; no production approval shortcut.
use super::*;

// Production accepts from a nonblocking listener. The connection worker must
// normalize the accepted socket independently of platform inheritance rules.
#[test]
fn nonblocking_accepted_socket_waits_for_delayed_tls_client() {
    use rustls::{ClientConfig, ClientConnection, RootCertStore};
    let state = Arc::new(Mutex::new(State {
        status: LiveStatus {
            available: true,
            discovery: false,
            address: String::new(),
            ip: String::new(),
            port: 0,
            discovery_error: None,
            phase: "idle".into(),
            phone: String::new(),
            approval_id: String::new(),
            code: String::new(),
            error: None,
        },
        slot: None,
        was_interactive: true,
    }));
    let (config, _, cert) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let endpoint = listener.local_addr().unwrap();
    let (accepted, ready) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let (socket, _) = listener.accept().unwrap();
        socket.set_nonblocking(true).unwrap();
        accepted.send(()).unwrap();
        serve(socket, config, &state)
    });
    let socket = TcpStream::connect(endpoint).unwrap();
    socket
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    ready.recv_timeout(Duration::from_secs(2)).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    let mut roots = RootCertStore::empty();
    roots.add(cert).unwrap();
    let config =
        ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_protocol_versions(&[&rustls::version::TLS13])
            .unwrap()
            .with_root_certificates(roots)
            .with_no_client_auth();
    let mut client = StreamOwned::new(
        ClientConnection::new(Arc::new(config), Ipv4Addr::LOCALHOST.into()).unwrap(),
        socket,
    );
    while client.conn.is_handshaking() {
        client.conn.complete_io(&mut client.sock).unwrap();
    }
    // A malformed hello must fail at the application stage, not at TLS.
    let body = br#"{"version":3,"name":""}"#;
    client
        .write_all(&(body.len() as u16).to_be_bytes())
        .unwrap();
    client.write_all(body).unwrap();
    client.flush().unwrap();
    assert_eq!(worker.join().unwrap().unwrap_err(), "Invalid hello");
}
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
};

#[test]
#[ignore = "Build tools/tls-probe installDist first; requires its Conscrypt desktop native runtime"]
fn shared_conscrypt_client_negotiates_tls_and_comparison() {
    for period in ["current", "expired", "future", "wrong-ip", "ca"] {
        let state = Arc::new(Mutex::new(State {
            status: LiveStatus {
                available: true,
                discovery: false,
                address: String::new(),
                ip: String::new(),
                port: 0,
                discovery_error: None,
                phase: "idle".into(),
                phone: String::new(),
                approval_id: String::new(),
                code: String::new(),
                error: None,
            },
            slot: None,
            was_interactive: true,
        }));
        let certificate_ip = if period == "wrong-ip" {
            Ipv4Addr::new(127, 0, 0, 2)
        } else {
            Ipv4Addr::LOCALHOST
        };
        let (config, _, _) = identity::fixture(certificate_ip, period);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let worker_state = Arc::clone(&state);
        let worker = std::thread::spawn(move || {
            let (socket, _) = listener.accept().unwrap();
            serve(socket, config, &worker_state)
        });
        let java = std::env::var("JAVA_HOME")
            .map(|home| format!("{home}/bin/java.exe"))
            .unwrap_or_else(|_| "java".into());
        let output = Command::new(java)
            .arg("-cp")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tools/tls-probe/build/install/zoomouse-tls-probe/lib/*"
            ))
            .arg("com.zoomouse.mobile.TlsProbeKt")
            .env("ZOOMOUSE_TEST_PORT", port.to_string())
            .output()
            .unwrap();
        if matches!(period, "wrong-ip" | "ca") {
            assert!(
                !output.status.success(),
                "Invalid candidate must be rejected: {period}"
            );
            assert!(worker.join().unwrap().is_err());
            assert!(state.lock().unwrap().slot.is_none());
            continue;
        }
        assert!(
            output.status.success(),
            "Shared Conscrypt client failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let reply: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(reply["phase"], "pending");
        assert!(worker.join().unwrap().is_err());
        assert_eq!(
            state.lock().unwrap().slot.as_ref().unwrap().host.phase(),
            ConsentPhase::Revoked
        );
    }
}

#[test]
#[ignore = "Requires Node and an interactive Windows desktop; explicitly runs one zero-delta native mouse event"]
fn native_openssl_client_checks_consent_video_input_and_replay() {
    for mode in ["early", "approved"] {
        let context = desktop().expect("Interactive desktop required");
        let state = Arc::new(Mutex::new(State {
            status: LiveStatus {
                available: true,
                discovery: false,
                address: String::new(),
                ip: String::new(),
                port: 0,
                discovery_error: None,
                phase: "idle".into(),
                phone: String::new(),
                approval_id: String::new(),
                code: String::new(),
                error: None,
            },
            slot: None,
            was_interactive: true,
        }));
        let (config, _, certificate) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server_state = Arc::clone(&state);
        let worker = std::thread::spawn(move || {
            let (socket, _) = listener.accept().unwrap();
            serve(socket, config, &server_state)
        });
        let mut child = Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/fixtures/live-client.mjs"
            ))
            .env("ZOOMOUSE_TEST_PORT", port.to_string())
            .env("ZOOMOUSE_TEST_CERT", identity::hex(&certificate))
            .env("ZOOMOUSE_TEST_MODE", mode)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdout = BufReader::new(child.stdout.take().unwrap());
        let mut first = String::new();
        stdout.read_line(&mut first).unwrap();
        let observed: serde_json::Value =
            serde_json::from_str(&first).expect("Client must independently verify TLS comparison");
        assert_eq!(observed["phase"], "compared");
        {
            let mut state = state.lock().unwrap();
            let slot = state.slot.as_mut().unwrap();
            assert_eq!(observed["id"], slot.id);
            assert_eq!(observed["code"], slot.code);
            if mode == "approved" {
                slot.approve(observed["id"].as_str().unwrap(), &context, Instant::now())
                    .unwrap();
                slot.select_capture().unwrap();
            }
        }
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "OpenSSL client failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        // Both early input and replay are terminal; neither may leave a lease.
        assert!(worker.join().unwrap().is_err());
        assert_eq!(
            state.lock().unwrap().slot.as_ref().unwrap().host.phase(),
            ConsentPhase::Revoked
        );
    }
}
