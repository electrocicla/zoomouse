//! Keep TLS control traffic alive without accepting application input before consent.
use rustls::{IoState, ServerConnection};
use std::io::{self, Read, Write};

fn check(state: IoState) -> io::Result<()> {
    if state.plaintext_bytes_to_read() != 0 {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "El teléfono envió comandos antes de recibir aprobación",
        ));
    }
    if state.peer_has_closed() {
        return Err(io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "El teléfono cerró la conexión antes de recibir aprobación",
        ));
    }
    Ok(())
}

/// The caller configures a short, bounded read timeout and bounded writes.
/// rustls retains incomplete records between polls. TCP bytes alone convey no
/// application authority: KeyUpdate and other valid control traffic are allowed.
pub(super) fn poll(
    connection: &mut ServerConnection,
    transport: &mut (impl Read + Write),
) -> io::Result<()> {
    check(connection.process_new_packets().map_err(io::Error::other)?)?;
    match connection.read_tls(transport) {
        Ok(0) => {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "El teléfono cerró la conexión antes de recibir aprobación",
            ))
        }
        Ok(_) => check(connection.process_new_packets().map_err(|error| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("TLS durante aprobación: {error}"),
            )
        })?)?,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut | io::ErrorKind::Interrupted
            ) => {}
        Err(error) => return Err(error),
    }
    while connection.wants_write() {
        if connection.write_tls(transport)? == 0 {
            return Err(io::Error::new(
                io::ErrorKind::WriteZero,
                "TLS control write",
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustls::{ClientConfig, ClientConnection, RootCertStore};
    use std::{io::Cursor, net::Ipv4Addr, sync::Arc};

    struct Records {
        incoming: Cursor<Vec<u8>>,
        outgoing: Vec<u8>,
        chunk: usize,
        eof: bool,
    }
    impl Records {
        fn new(bytes: Vec<u8>) -> Self {
            Self {
                incoming: Cursor::new(bytes),
                outgoing: Vec::new(),
                chunk: 3,
                eof: false,
            }
        }
    }
    impl Read for Records {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            if self.incoming.position() as usize == self.incoming.get_ref().len() && !self.eof {
                return Err(io::ErrorKind::WouldBlock.into());
            }
            let size = self.chunk.min(buffer.len());
            self.incoming.read(&mut buffer[..size])
        }
    }
    impl Write for Records {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.outgoing.write(bytes)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    fn pair() -> (ClientConnection, ServerConnection) {
        let (server, _, certificate) =
            super::super::identity::generate(Ipv4Addr::LOCALHOST).unwrap();
        let mut roots = RootCertStore::empty();
        roots.add(certificate).unwrap();
        let config =
            ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_protocol_versions(&[&rustls::version::TLS13])
                .unwrap()
                .with_root_certificates(roots)
                .with_no_client_auth();
        let mut client =
            ClientConnection::new(Arc::new(config), Ipv4Addr::LOCALHOST.into()).unwrap();
        let mut server = ServerConnection::new(server).unwrap();
        for _ in 0..8 {
            let mut bytes = Vec::new();
            client.write_tls(&mut bytes).unwrap();
            if !bytes.is_empty() {
                server.read_tls(&mut bytes.as_slice()).unwrap();
                server.process_new_packets().unwrap();
            }
            let mut bytes = Vec::new();
            server.write_tls(&mut bytes).unwrap();
            if !bytes.is_empty() {
                client.read_tls(&mut bytes.as_slice()).unwrap();
                client.process_new_packets().unwrap();
            }
            if !server.is_handshaking()
                && !client.is_handshaking()
                && !client.wants_write()
                && !server.wants_write()
            {
                return (client, server);
            }
        }
        panic!("TLS handshake must finish");
    }
    #[test]
    fn fragmented_key_update_and_idle_wait_are_allowed() {
        let (mut client, mut server) = pair();
        client.refresh_traffic_keys().unwrap();
        let mut bytes = Vec::new();
        client.write_tls(&mut bytes).unwrap();
        assert!(!bytes.is_empty());
        let mut io = Records::new(bytes);
        for _ in 0..32 {
            poll(&mut server, &mut io).unwrap();
        }
        assert_eq!(io.incoming.position() as usize, io.incoming.get_ref().len());
        // rustls queues the reciprocal update until the next application write.
        // Verify that the later reply still decrypts with the updated keys.
        server.writer().write_all(b"reply after review").unwrap();
        server.write_tls(&mut io.outgoing).unwrap();
        client.read_tls(&mut io.outgoing.as_slice()).unwrap();
        client.process_new_packets().unwrap();
        let mut reply = [0u8; 18];
        client.reader().read_exact(&mut reply).unwrap();
        assert_eq!(&reply, b"reply after review");
    }
    #[test]
    fn application_data_is_denied_including_prebuffered_plaintext() {
        for buffered in [false, true] {
            let (mut client, mut server) = pair();
            client.writer().write_all(b"unapproved command").unwrap();
            let mut bytes = Vec::new();
            client.write_tls(&mut bytes).unwrap();
            if buffered {
                server.read_tls(&mut bytes.as_slice()).unwrap();
                server.process_new_packets().unwrap();
                bytes.clear();
            }
            let mut io = Records::new(bytes);
            io.chunk = usize::MAX;
            assert_eq!(
                poll(&mut server, &mut io).unwrap_err().kind(),
                io::ErrorKind::PermissionDenied
            );
        }
    }
    #[test]
    fn tls_close_and_tcp_eof_cancel_the_request() {
        for notified in [false, true] {
            let (mut client, mut server) = pair();
            let mut bytes = Vec::new();
            if notified {
                client.send_close_notify();
                client.write_tls(&mut bytes).unwrap();
            }
            let mut io = Records::new(bytes);
            io.eof = true;
            io.chunk = usize::MAX;
            assert_eq!(
                poll(&mut server, &mut io).unwrap_err().kind(),
                io::ErrorKind::UnexpectedEof
            );
        }
    }
    #[test]
    fn malformed_encrypted_record_is_rejected() {
        let (_, mut server) = pair();
        let mut io = Records::new(vec![23, 3, 3, 0, 1, 0]);
        io.chunk = usize::MAX;
        assert_eq!(
            poll(&mut server, &mut io).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }
}
