use rustls::{pki_types::PrivatePkcs8KeyDer, ServerConfig};
use sha2::{Digest, Sha256};
use std::{net::Ipv4Addr, sync::Arc};

pub(super) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub(super) fn comparison(exporter: &[u8; 32]) -> String {
    let text = hex(&exporter[..6]).to_uppercase();
    format!("{}-{}-{}", &text[..4], &text[4..8], &text[8..12])
}

pub(super) fn random_id() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::getrandom(&mut bytes).map_err(|_| "OS randomness unavailable")?;
    Ok(hex(&bytes))
}

pub(super) fn generate(
    ip: Ipv4Addr,
) -> Result<
    (
        Arc<ServerConfig>,
        String,
        rustls::pki_types::CertificateDer<'static>,
    ),
    String,
> {
    from_params(
        rcgen::CertificateParams::new(vec![ip.to_string()]).map_err(|error| error.to_string())?,
    )
}

#[cfg(test)]
pub(super) fn fixture(
    ip: Ipv4Addr,
    period: &str,
) -> (
    Arc<ServerConfig>,
    String,
    rustls::pki_types::CertificateDer<'static>,
) {
    let mut params = rcgen::CertificateParams::new(vec![ip.to_string()]).unwrap();
    match period {
        "expired" => {
            params.not_before = rcgen::date_time_ymd(1990, 1, 1);
            params.not_after = rcgen::date_time_ymd(2000, 1, 1);
        }
        "future" => {
            params.not_before = rcgen::date_time_ymd(3000, 1, 1);
            params.not_after = rcgen::date_time_ymd(4000, 1, 1);
        }
        "ca" => {
            params.is_ca = rcgen::IsCa::Ca(rcgen::BasicConstraints::Unconstrained);
        }
        _ => {}
    }
    from_params(params).unwrap()
}

fn from_params(
    params: rcgen::CertificateParams,
) -> Result<
    (
        Arc<ServerConfig>,
        String,
        rustls::pki_types::CertificateDer<'static>,
    ),
    String,
> {
    let key = rcgen::KeyPair::generate().map_err(|error| error.to_string())?;
    let cert = params
        .self_signed(&key)
        .map_err(|error| error.to_string())?;
    let pin = hex(&Sha256::digest(cert.der()));
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ServerConfig::builder_with_provider(provider)
        .with_protocol_versions(&[&rustls::version::TLS13])
        .map_err(|error| error.to_string())?
        .with_no_client_auth()
        .with_single_cert(
            vec![cert.der().clone()],
            PrivatePkcs8KeyDer::from(key.serialize_der()).into(),
        )
        .map_err(|error| error.to_string())?;
    Ok((Arc::new(config), pin, cert.der().clone()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::wire;
    use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
    use std::{
        io::Write,
        net::{TcpListener, TcpStream},
        time::Duration,
    };

    #[test]
    fn actual_tls13_framing_round_trip_and_wrong_anchor_rejection() {
        for wrong_anchor in [false, true] {
            let (config, _, certificate) = generate(Ipv4Addr::LOCALHOST).unwrap();
            let root = if wrong_anchor {
                generate(Ipv4Addr::LOCALHOST).unwrap().2
            } else {
                certificate
            };
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let endpoint = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || -> Result<(), String> {
                let (socket, _) = listener.accept().map_err(|e| e.to_string())?;
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut tls =
                    StreamOwned::new(rustls::ServerConnection::new(config).unwrap(), socket);
                let hello: wire::Hello = wire::read(&mut tls).map_err(|e| e.to_string())?;
                assert_eq!(hello.version, wire::VERSION);
                assert_eq!(
                    tls.conn.protocol_version(),
                    Some(rustls::ProtocolVersion::TLSv1_3)
                );
                let code = comparison(
                    &tls.conn
                        .export_keying_material([0u8; 32], b"EXPORTER-ZOOMOUSE-PAIRING-V3", None)
                        .unwrap(),
                );
                wire::write(
                    &mut tls,
                    &wire::Reply {
                        authentication: wire::Authentication::default(),
                        version: wire::VERSION,
                        phase: "pending",
                        id: "0123456789abcdef0123456789abcdef",
                        code: &code,
                        video: wire::Video::default(),
                    },
                )
                .map_err(|e| e.to_string())
            });
            let mut roots = RootCertStore::empty();
            roots.add(root).unwrap();
            let client_config = ClientConfig::builder_with_provider(Arc::new(
                rustls::crypto::ring::default_provider(),
            ))
            .with_protocol_versions(&[&rustls::version::TLS13])
            .unwrap()
            .with_root_certificates(roots)
            .with_no_client_auth();
            let socket = TcpStream::connect(endpoint).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut client = StreamOwned::new(
                ClientConnection::new(Arc::new(client_config), Ipv4Addr::LOCALHOST.into()).unwrap(),
                socket,
            );
            let body = br#"{"version":4,"name":"Test phone","deviceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}"#;
            let result = (|| -> std::io::Result<serde_json::Value> {
                client.write_all(&(body.len() as u16).to_be_bytes())?;
                client.write_all(body)?;
                client.flush()?;
                wire::read(&mut client)
            })();
            if wrong_anchor {
                assert!(result.is_err());
                assert!(server.join().unwrap().is_err());
            } else {
                let result = result.unwrap();
                assert_eq!(result["phase"], "pending");
                assert_eq!(result["frameLength"], 0);
                let exporter = client
                    .conn
                    .export_keying_material([0u8; 32], b"EXPORTER-ZOOMOUSE-PAIRING-V3", None)
                    .unwrap();
                assert_eq!(result["code"], comparison(&exporter));
                let other = client
                    .conn
                    .export_keying_material(
                        [0u8; 32],
                        b"EXPORTER-ZOOMOUSE-PAIRING-V3",
                        Some(b"untrusted-nonce"),
                    )
                    .unwrap();
                assert_ne!(comparison(&other), result["code"]);
                assert!(server.join().unwrap().is_ok());
            }
        }
    }
}
