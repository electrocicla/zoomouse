//! Socket regressions and opt-in native acceptance. Tests exercise real TLS
//! on loopback; native capture/input acceptance has no production approval shortcut.
use super::*;

fn empty_state() -> Arc<Mutex<State>> {
    Arc::new(Mutex::new(State {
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
        trust: Some(trust::TrustStore::memory().unwrap()),
    }))
}

fn tls_client(
    socket: TcpStream,
    cert: rustls::pki_types::CertificateDer<'static>,
) -> StreamOwned<rustls::ClientConnection, TcpStream> {
    use rustls::{ClientConfig, ClientConnection, RootCertStore};
    socket
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    let mut roots = RootCertStore::empty();
    roots.add(cert).unwrap();
    let config =
        ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_protocol_versions(&[&rustls::version::TLS13])
            .unwrap()
            .with_root_certificates(roots)
            .with_no_client_auth();
    StreamOwned::new(
        ClientConnection::new(Arc::new(config), Ipv4Addr::LOCALHOST.into()).unwrap(),
        socket,
    )
}

// Production accepts from a nonblocking listener. The connection worker must
// normalize the accepted socket independently of platform inheritance rules.
#[test]
fn nonblocking_accepted_socket_waits_for_delayed_tls_client() {
    let state = empty_state();
    let (config, _, cert) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    listener.set_nonblocking(true).unwrap();
    let endpoint = listener.local_addr().unwrap();
    let (accepted, ready) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(3);
        let (mut socket, _) = loop {
            match listener.accept() {
                Ok(connection) => break connection,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    assert!(Instant::now() < deadline, "Client must connect");
                    std::thread::sleep(Duration::from_millis(1));
                }
                Err(error) => panic!("Accept failed: {error}"),
            }
        };
        socket.set_nonblocking(true).unwrap();
        // Reproduce the exact pre-fix condition before handing the same socket
        // to production serve(). No bytes have been sent by the client yet.
        let error = socket.read(&mut [0u8; 1]).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::WouldBlock);
        #[cfg(windows)]
        assert_eq!(error.raw_os_error(), Some(10035));
        accepted.send(()).unwrap();
        serve(socket, config, &state)
    });
    let socket = TcpStream::connect(endpoint).unwrap();
    ready.recv_timeout(Duration::from_secs(2)).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    let mut client = tls_client(socket, cert);
    while client.conn.is_handshaking() {
        client.conn.complete_io(&mut client.sock).unwrap();
    }
    // A malformed hello must fail at the application stage, not at TLS.
    let body = br#"{"version":4,"name":"","deviceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}"#;
    // TLS records need not align with the two-byte prefix or JSON body.
    for byte in (body.len() as u16).to_be_bytes().iter().chain(body.iter()) {
        client.write_all(&[*byte]).unwrap();
        client.flush().unwrap();
        std::thread::sleep(Duration::from_millis(2));
    }
    assert_eq!(worker.join().unwrap().unwrap_err(), "Invalid hello");
}

#[test]
fn silent_tls_peer_times_out_without_reserving_consent() {
    let state = empty_state();
    let (config, _, cert) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let endpoint = listener.local_addr().unwrap();
    let worker_state = Arc::clone(&state);
    let (completed, result) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let (socket, _) = listener.accept().unwrap();
        let started = Instant::now();
        let failure = serve(socket, Arc::clone(&config), &worker_state).unwrap_err();
        completed.send((failure, started.elapsed())).unwrap();
        let (socket, _) = listener.accept().unwrap();
        serve(socket, config, &worker_state)
    });
    let silent = TcpStream::connect(endpoint).unwrap();
    let (failure, elapsed) = result.recv_timeout(Duration::from_secs(8)).unwrap();
    assert!(failure.starts_with("TLS handshake:"), "{failure}");
    assert!(elapsed >= Duration::from_secs(4), "No premature abort");
    assert!(
        elapsed < Duration::from_secs(8),
        "Handshake must be bounded"
    );
    assert!(state.lock().unwrap().slot.is_none());
    drop(silent);
    // A timed-out client must not stop the next TLS connection.
    let mut client = tls_client(TcpStream::connect(endpoint).unwrap(), cert);
    let body = br#"{"version":4,"name":"","deviceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}"#;
    client
        .write_all(&(body.len() as u16).to_be_bytes())
        .unwrap();
    client.write_all(body).unwrap();
    client.flush().unwrap();
    assert_eq!(worker.join().unwrap().unwrap_err(), "Invalid hello");
    assert!(state.lock().unwrap().slot.is_none());
}
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
};

#[test]
#[ignore = "Requires an interactive Windows desktop for the real pending/native approval path"]
fn pending_tls_key_update_survives_until_native_approval() {
    let state = empty_state();
    let (config, _, certificate) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let endpoint = listener.local_addr().unwrap();
    let worker_state = Arc::clone(&state);
    let worker = std::thread::spawn(move || {
        let (socket, _) = listener.accept().unwrap();
        serve(socket, config, &worker_state)
    });
    let mut client = tls_client(TcpStream::connect(endpoint).unwrap(), certificate);
    client.sock.set_nodelay(true).unwrap();
    let body = br#"{"version":4,"name":"Delayed approval / KeyUpdate","deviceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}"#;
    client
        .write_all(&(body.len() as u16).to_be_bytes())
        .unwrap();
    client.write_all(body).unwrap();
    client.flush().unwrap();
    let candidate: serde_json::Value = wire::read(&mut client).unwrap();
    assert_eq!(candidate["phase"], "candidate");
    let pending: serde_json::Value = wire::read(&mut client).unwrap();
    assert_eq!(pending["phase"], "pending");
    let id = pending["id"].as_str().unwrap();
    client.conn.refresh_traffic_keys().unwrap();
    let mut records = Vec::new();
    client.conn.write_tls(&mut records).unwrap();
    // Exercise fragmented encrypted control records while no application input
    // is sent. Raw TCP peeking incorrectly treats these bytes as early input.
    for fragment in records.chunks(3) {
        client.sock.write_all(fragment).unwrap();
        std::thread::sleep(Duration::from_millis(2));
    }
    // Human review must remain alive beyond the initial five-second TLS deadline.
    std::thread::sleep(Duration::from_secs(6));
    assert_eq!(
        state.lock().unwrap().slot.as_ref().unwrap().host.phase(),
        ConsentPhase::Pending
    );
    let host = LiveHost {
        state: Arc::clone(&state),
        stopped: Arc::new(AtomicBool::new(false)),
        discovery: None,
    };
    assert!(host.reject_from_native_ui(&"f".repeat(32)).is_err());
    host.report_native_review_failure(id);
    assert!(host.status().unwrap().error.is_some());
    host.approve_from_native_ui(id, false).unwrap();
    assert!(
        host.status().unwrap().error.is_none(),
        "A successful review clears its earlier dialog error"
    );
    assert!(
        host.reject_from_native_ui(id).is_err(),
        "A stale rejection cannot revoke an already approved session"
    );
    let approved: serde_json::Value = wire::read(&mut client).unwrap();
    assert_eq!(approved["phase"], "approved");
    assert_eq!(approved["code"], pending["code"]);
    let body = br#"{"version":4,"sequence":1,"command":{"kind":"disconnect"}}"#;
    client
        .write_all(&(body.len() as u16).to_be_bytes())
        .unwrap();
    client.write_all(body).unwrap();
    client.flush().unwrap();
    worker.join().unwrap().unwrap();
    assert_eq!(
        state.lock().unwrap().slot.as_ref().unwrap().host.phase(),
        ConsentPhase::Revoked
    );
}

#[test]
#[ignore = "Build tools/tls-probe installDist first; requires its Conscrypt desktop native runtime"]
fn shared_conscrypt_client_negotiates_tls_and_comparison() {
    for period in ["current", "expired", "future", "wrong-ip", "ca"] {
        let state = empty_state();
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
#[ignore = "Requires the shared JVM probe and interactive Windows desktop; verifies enrollment, automatic reconnect and revocation"]
fn shared_client_enrolls_reconnects_with_fresh_certificate_and_is_revoked() {
    let state = empty_state();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let worker_state = Arc::clone(&state);
    let (finished, completed) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let mut results = Vec::new();
        for round in 0..3 {
            let (tls, _, _) = identity::generate(Ipv4Addr::LOCALHOST).unwrap();
            let (socket, _) = listener.accept().unwrap();
            results.push(serve(socket, tls, &worker_state));
            finished.send(round).unwrap();
        }
        results
    });
    let java = std::env::var("JAVA_HOME")
        .map(|home| format!("{home}/bin/java.exe"))
        .unwrap_or_else(|_| "java".into());
    let mut child = Command::new(java)
        .arg("-cp")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tools/tls-probe/build/install/zoomouse-tls-probe/lib/*"
        ))
        .arg("com.zoomouse.mobile.TlsProbeKt")
        .env("ZOOMOUSE_TEST_PORT", port.to_string())
        .env("ZOOMOUSE_TEST_MODE", "enroll")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    stdout.read_line(&mut line).unwrap();
    let request: serde_json::Value = serde_json::from_str(&line).unwrap();
    assert_eq!(request["phase"], "enroll");
    let host = LiveHost {
        state: Arc::clone(&state),
        stopped: Arc::new(AtomicBool::new(false)),
        discovery: None,
    };
    assert_eq!(host.status().unwrap().code, request["code"]);
    host.approve_from_native_ui(request["id"].as_str().unwrap(), true)
        .unwrap();
    line.clear();
    stdout.read_line(&mut line).unwrap();
    let auto: serde_json::Value = serde_json::from_str(&line).unwrap();
    assert_eq!(auto["phase"], "auto");
    assert_eq!(completed.recv_timeout(Duration::from_secs(8)).unwrap(), 0);
    assert_eq!(completed.recv_timeout(Duration::from_secs(8)).unwrap(), 1);
    host.forget_devices().unwrap();
    child.stdin.as_mut().unwrap().write_all(b"next\n").unwrap();
    line.clear();
    stdout.read_line(&mut line).unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&line).unwrap()["phase"],
        "revoked"
    );
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let results = worker.join().unwrap();
    assert!(results.iter().all(Result::is_err));
    assert!(results[2]
        .as_ref()
        .unwrap_err()
        .contains("no está recordado"));
}

#[test]
#[ignore = "Requires Node and an interactive Windows desktop; explicitly runs one zero-delta native mouse event"]
fn native_openssl_client_checks_consent_video_input_and_replay() {
    for mode in ["early", "approved"] {
        let context = desktop().expect("Interactive desktop required");
        let state = empty_state();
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
