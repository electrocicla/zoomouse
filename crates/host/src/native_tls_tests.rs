//! Real loopback TCP/TLS fixtures only. Public test credentials, never provisioned.
//! P-256 certificates generated for this test: 2020-01-01 to 2040-01-01,
//! CA pathLen=0, leaf serverAuth and literal 127.0.0.1 SAN.
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use rustls::pki_types::PrivatePkcs8KeyDer;
use rustls::{ClientConfig, ClientConnection};
use std::net::TcpListener;
use std::thread;

const CA: &str = "308201493081f1a003020102020101300a06082a8648ce3d040302301b3119301706035504030c105a6f6f6d6f7573652054455354204341301e170d3230303130313030303030305a170d3430303130313030303030305a301b3119301706035504030c105a6f6f6d6f75736520544553542043413059301306072a8648ce3d020106082a8648ce3d0301070342000457d21c066261be79857eb145890a1e546192b9055fa1968afb397372f605a74bdddfee2fe97c5518c917c067fd3cc53b057947085dacb031ffe38fdfbbce1f32a326302430120603551d130101ff040830060101ff020100300e0603551d0f0101ff040403020106300a06082a8648ce3d04030203470030440220256566310f3c4ca650069cbeea6b40f1cebcd5e8bfd8c7c498c6118972d02ea702201d576392c3244c231d9fc0da98068c5f277bab51f8c6947ec09457ec64a3cc46";
const LEAF: &str = "3082017130820117a003020102020102300a06082a8648ce3d040302301b3119301706035504030c105a6f6f6d6f7573652054455354204341301e170d3230303130313030303030305a170d3430303130313030303030305a3021311f301d06035504030c165a6f6f6d6f7573652054455354204c4f4f504241434b3059301306072a8648ce3d020106082a8648ce3d030107034200044f4b1a9005b990dd8b3a1de3e72d17c536d9f5590f07cca218c2b6bbcb531c6fb0ffe26811a6d15de673b1285365b4a7bbfa64c9383e3211d0d98a867187bd0ba3463044300c0603551d130101ff04023000300f0603551d110408300687047f00000130130603551d25040c300a06082b06010505070301300e0603551d0f0101ff040403020780300a06082a8648ce3d0403020348003045022100b2774616ea03c3e74c27240bcdcb73cbb4e4bb080fc7cf1f0a214a0b6d8b1639022069d722aa45d57eef4020f094b40b6423d9f17799b22fb39d7b8b1aaf00735ab9";
const KEY: &str = "308187020100301306072a8648ce3d020106082a8648ce3d030107046d306b0201010420aab4abee743a85328a629a2ade08b5fd7d4ee3071a0bc51b5326330a6fcbff59a144034200044f4b1a9005b990dd8b3a1de3e72d17c536d9f5590f07cca218c2b6bbcb531c6fb0ffe26811a6d15de673b1285365b4a7bbfa64c9383e3211d0d98a867187bd0b";
const WRONG_CA: &str = "308201343081dba003020102020103300a06082a8648ce3d04030230183116301406035504030c0d57726f6e672054455354204341301e170d3230303130313030303030305a170d3430303130313030303030305a30183116301406035504030c0d57726f6e6720544553542043413059301306072a8648ce3d020106082a8648ce3d030107034200043817a72b37ed885b186fc77a35f44d5d2e4302053f5e2673ba9480d030a20ae9958d696ca3a800295e0d19d6cdd78c467607d7bb65b9b1e6c18c4464e4a004fda316301430120603551d130101ff040830060101ff020100300a06082a8648ce3d0403020348003045022079433b4c4edb13fb973b529da1bd95bdfaa15600634505a815a06fc3958f9bfa022100885fbe77442ee20d3a9271e7e1abf330981795e2b5011c8dff314daacf2fe51c";
const WRONG_KEY: &str = "308187020100301306072a8648ce3d020106082a8648ce3d030107046d306b0201010420df937bf9b28b3a72319248bba7764e1082c9cc9868c2455d49205794faf7d967a144034200043817a72b37ed885b186fc77a35f44d5d2e4302053f5e2673ba9480d030a20ae9958d696ca3a800295e0d19d6cdd78c467607d7bb65b9b1e6c18c4464e4a004fd";

fn der(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect()
}
fn pin() -> [u8; 32] {
    Sha256::digest(der(LEAF)).into()
}
fn identity(
    ip: Ipv4Addr,
    ca: &str,
    key: &str,
    leaf_pin: [u8; 32],
) -> Result<TlsIdentity, AssociationError> {
    TlsIdentity::new(
        ip,
        vec![CertificateDer::from(der(LEAF))],
        PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(der(key))),
        CertificateDer::from(der(ca)),
        leaf_pin,
    )
}

#[test]
fn identity_rejects_wrong_ca_key_ip_san_and_pin() {
    assert!(identity(Ipv4Addr::LOCALHOST, CA, KEY, pin()).is_ok());
    for result in [
        identity(Ipv4Addr::LOCALHOST, WRONG_CA, KEY, pin()),
        identity(Ipv4Addr::LOCALHOST, CA, WRONG_KEY, pin()),
        identity(Ipv4Addr::new(127, 0, 0, 2), CA, KEY, pin()),
        identity(Ipv4Addr::LOCALHOST, CA, KEY, [1; 32]),
    ] {
        assert!(matches!(result, Err(AssociationError::UntrustedConnection)));
    }
}

// Fixture-only state. Atomicity and durable rollback resistance are NOT proved
// by this in-memory adapter. Faults model failures reported by a future OS store.
#[derive(Clone, Copy)]
enum Fault {
    None,
    Revoke,
    Rollback,
    Uncertain,
    Concurrent,
    OutOfRange,
}
struct Store {
    state: EpochState,
    fault: Fault,
}
impl EpochStore for Store {
    fn load(&mut self, leaf: &[u8; 32], key: &[u8; 32]) -> Result<EpochState, AssociationError> {
        if *leaf != self.state.leaf_cert_sha256 || *key != self.state.enrollment.verifying_key {
            return Err(AssociationError::EpochStateChanged);
        }
        let mut state = self.state.clone();
        if state.high_water > 0 {
            match self.fault {
                Fault::Revoke => {
                    state.enrollment.active = false;
                    state.enrollment.revision += 1;
                }
                Fault::Rollback => state.high_water = 0,
                Fault::OutOfRange => state.high_water = MAX_EPOCH + 1,
                _ => {}
            }
        }
        Ok(state)
    }
    fn compare_and_commit(
        &mut self,
        expected: &EpochState,
        next: u64,
    ) -> Result<(), AssociationError> {
        if matches!(self.fault, Fault::Concurrent) {
            self.state.high_water += 1;
        }
        if &self.state != expected || self.state.high_water.checked_add(1) != Some(next) {
            return Err(AssociationError::EpochStateChanged);
        }
        self.state.high_water = next;
        if matches!(self.fault, Fault::Uncertain) {
            return Err(AssociationError::EpochCommitUncertain);
        }
        Ok(())
    }
}
fn store(phone: &SigningKey, fault: Fault) -> Store {
    Store {
        state: EpochState {
            leaf_cert_sha256: pin(),
            high_water: 0,
            enrollment: LocalEnrollment {
                verifying_key: phone.verifying_key().to_bytes(),
                revision: 1,
                active: true,
            },
        },
        fault,
    }
}
fn client(socket: TcpStream, ca: &str) -> rustls::StreamOwned<ClientConnection, TcpStream> {
    socket
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    socket
        .set_write_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    let mut roots = RootCertStore::empty();
    roots.add(CertificateDer::from(der(ca))).unwrap();
    let config =
        ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_protocol_versions(&[&rustls::version::TLS13])
            .unwrap()
            .with_root_certificates(roots)
            .with_no_client_auth();
    let conn = ClientConnection::new(
        Arc::new(config),
        ServerName::IpAddress(std::net::IpAddr::V4(Ipv4Addr::LOCALHOST).into()),
    )
    .unwrap();
    rustls::StreamOwned::new(conn, socket)
}

#[derive(Clone, Copy)]
enum Response {
    Valid,
    WrongKey,
    WrongEndpoint,
    Truncated,
    Stall,
    Replay,
    Trailing,
}
fn exchange(
    mut store: Store,
    response: Response,
    prior: Option<Vec<u8>>,
) -> (Result<(), AssociationError>, Store, Option<Vec<u8>>) {
    let phone = SigningKey::from_bytes(&[7; 32]);
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let address = listener.local_addr().unwrap();
    let socket = TcpStream::connect(address).unwrap();
    let (server, _) = listener.accept().unwrap();
    let budget = if matches!(response, Response::Stall) {
        Duration::from_millis(700)
    } else {
        Duration::from_secs(3)
    };
    let worker = thread::spawn(move || {
        let id = identity(Ipv4Addr::LOCALHOST, CA, KEY, pin()).unwrap();
        let key = store.state.enrollment.verifying_key;
        let result = associate(
            server,
            &id,
            RoutePolicy::LoopbackFixture,
            &mut store,
            &key,
            budget,
        );
        (result, store)
    });
    let mut tls = client(socket, CA);
    let mut frame = [0u8; CHALLENGE_LEN + 2];
    let sent = if tls.read_exact(&mut frame).is_ok() {
        assert_eq!(tls.conn.protocol_version(), Some(ProtocolVersion::TLSv1_3));
        assert_eq!(&frame[..2], &(CHALLENGE_LEN as u16).to_be_bytes());
        let mut challenge: [u8; CHALLENGE_LEN] = frame[2..].try_into().unwrap();
        assert_eq!(&challenge[10..42], &pin());
        assert_eq!(&challenge[46..48], &address.port().to_be_bytes());
        let nonce = [4; 32];
        if matches!(response, Response::WrongEndpoint) {
            challenge[47] ^= 1;
        }
        let signer = if matches!(response, Response::WrongKey) {
            SigningKey::from_bytes(&[8; 32])
        } else {
            phone
        };
        let mut payload = vec![VERSION, PROOF_TAG];
        payload.extend_from_slice(&nonce);
        payload.extend_from_slice(&signer.sign(&proof_preimage(&challenge, &nonce)).to_bytes());
        let proof = if matches!(response, Response::Replay) {
            prior.unwrap()
        } else {
            encode_frame(&payload).unwrap()
        };
        match response {
            Response::Stall => {}
            Response::Trailing => {
                let mut extended = proof.clone();
                extended.push(0);
                tls.write_all(&extended).unwrap();
                tls.flush().unwrap();
            }
            Response::Truncated => {
                tls.write_all(&proof[..10]).unwrap();
                tls.conn.send_close_notify();
                tls.flush().unwrap();
            }
            _ => {
                tls.write_all(&proof).unwrap();
                tls.flush().unwrap();
            }
        }
        Some(proof)
    } else {
        None
    };
    // Keep the socket open for the stall case so the server observes a deadline.
    let (result, state) = worker.join().unwrap();
    drop(tls);
    (result, state, sent)
}
#[test]
fn real_tls_proof_and_replay_are_distinct_epochs() {
    let phone = SigningKey::from_bytes(&[7; 32]);
    let (result, state, proof) = exchange(store(&phone, Fault::None), Response::Valid, None);
    assert_eq!(result, Ok(()));
    assert_eq!(state.state.high_water, 1);
    let (result, state, _) = exchange(state, Response::Replay, proof);
    assert_eq!(result, Err(AssociationError::InvalidSignature));
    assert_eq!(state.state.high_water, 2);
}
#[test]
fn real_tls_rejects_wrong_key_endpoint_and_state_faults() {
    let phone = SigningKey::from_bytes(&[7; 32]);
    for (fault, response, expected) in [
        (
            Fault::None,
            Response::WrongKey,
            AssociationError::InvalidSignature,
        ),
        (
            Fault::None,
            Response::WrongEndpoint,
            AssociationError::InvalidSignature,
        ),
        (
            Fault::Revoke,
            Response::Valid,
            AssociationError::AssociationChanged,
        ),
        (
            Fault::Rollback,
            Response::Valid,
            AssociationError::EpochStateChanged,
        ),
        (
            Fault::Uncertain,
            Response::Valid,
            AssociationError::EpochCommitUncertain,
        ),
        (
            Fault::Concurrent,
            Response::Valid,
            AssociationError::EpochStateChanged,
        ),
        (
            Fault::OutOfRange,
            Response::Valid,
            AssociationError::EpochStateChanged,
        ),
        (
            Fault::None,
            Response::Trailing,
            AssociationError::InvalidFrame,
        ),
    ] {
        let (result, state, proof) = exchange(store(&phone, fault), response, None);
        assert_eq!(result, Err(expected));
        assert_eq!(state.state.high_water, 1);
        if matches!(fault, Fault::Uncertain | Fault::Concurrent) {
            assert!(proof.is_none());
        }
    }
}
#[test]
fn real_tls_truncation_and_deadline_are_terminal() {
    let phone = SigningKey::from_bytes(&[7; 32]);
    let (result, _, _) = exchange(store(&phone, Fault::None), Response::Truncated, None);
    assert_eq!(result, Err(AssociationError::TruncatedFrame));
    let (result, _, _) = exchange(store(&phone, Fault::None), Response::Stall, None);
    assert_eq!(result, Err(AssociationError::Expired));
}
#[test]
fn real_tls_client_with_wrong_anchor_cannot_get_challenge() {
    let phone = SigningKey::from_bytes(&[7; 32]);
    let mut state = store(&phone, Fault::None);
    let key = phone.verifying_key().to_bytes();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let socket = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    let (server, _) = listener.accept().unwrap();
    let worker = thread::spawn(move || {
        let id = identity(Ipv4Addr::LOCALHOST, CA, KEY, pin()).unwrap();
        let result = associate(
            server,
            &id,
            RoutePolicy::LoopbackFixture,
            &mut state,
            &key,
            Duration::from_secs(3),
        );
        (result, state)
    });
    let mut tls = client(socket, WRONG_CA);
    assert!(tls.read_exact(&mut [0; 2]).is_err());
    drop(tls);
    let (result, state) = worker.join().unwrap();
    assert!(result.is_err());
    assert_eq!(state.state.high_water, 0);
}
