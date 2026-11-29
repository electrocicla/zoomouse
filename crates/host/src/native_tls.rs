//! TLS1.3 transport component. No desktop listener or input grant is activated.
//! Native private-interface provenance and local enrollment remain independent.

use super::*;
use rustls::client::danger::ServerCertVerifier;
use rustls::client::WebPkiServerVerifier;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, ServerName, UnixTime};
use rustls::server::NoServerSessionStorage;
use rustls::{HandshakeKind, ProtocolVersion, RootCertStore, ServerConfig, ServerConnection};
use sha2::{Digest, Sha256};
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

static GENERATION: AtomicU64 = AtomicU64::new(1);

/// Trusted native platform adapter contract: verify the selected physical
/// interface, same-link route, and current OS/VPN state for kernel endpoints.
/// No production implementation is enrolled yet; never implement using IPC.
pub(super) trait LocalPrivateLink {
    fn verify(&mut self, local: SocketAddrV4, peer: SocketAddrV4) -> bool;
}

enum RoutePolicy<'a> {
    Private(&'a mut dyn LocalPrivateLink),
    #[cfg(test)]
    LoopbackFixture,
}

impl RoutePolicy<'_> {
    fn verify(&mut self, local: SocketAddrV4, peer: SocketAddrV4) -> bool {
        match self {
            Self::Private(observer) => {
                private_ipv4(local) && private_ipv4(peer) && observer.verify(local, peer)
            }
            #[cfg(test)]
            Self::LoopbackFixture => local.ip().is_loopback() && peer.ip().is_loopback(),
        }
    }
}

/// Independently locally approved chain, private key, app-scoped CA and leaf pin.
pub(super) struct TlsIdentity {
    config: Arc<ServerConfig>,
    leaf: [u8; 32],
    local_ip: Ipv4Addr,
}

impl TlsIdentity {
    pub(super) fn new(
        local_ip: Ipv4Addr,
        chain: Vec<CertificateDer<'static>>,
        private_key: PrivateKeyDer<'static>,
        anchor: CertificateDer<'static>,
        pinned_leaf: [u8; 32],
    ) -> Result<Self, AssociationError> {
        if chain.is_empty()
            || chain.len() > 8
            || chain.iter().any(|c| c.len() > 32_768)
            || anchor.len() > 32_768
        {
            return Err(AssociationError::UntrustedConnection);
        }
        let leaf: [u8; 32] = Sha256::digest(&chain[0]).into();
        if leaf != pinned_leaf || leaf == [0; 32] {
            return Err(AssociationError::UntrustedConnection);
        }
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let mut roots = RootCertStore::empty();
        roots
            .add(anchor)
            .map_err(|_| AssociationError::UntrustedConnection)?;
        let verifier =
            WebPkiServerVerifier::builder_with_provider(Arc::new(roots), provider.clone())
                .build()
                .map_err(|_| AssociationError::UntrustedConnection)?;
        verifier
            .verify_server_cert(
                &chain[0],
                &chain[1..],
                &ServerName::IpAddress(std::net::IpAddr::V4(local_ip).into()),
                &[],
                UnixTime::now(),
            )
            .map_err(|_| AssociationError::UntrustedConnection)?;
        let mut config = ServerConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|_| AssociationError::UntrustedConnection)?
            .with_no_client_auth()
            .with_single_cert(chain, private_key)
            .map_err(|_| AssociationError::UntrustedConnection)?;
        config.max_early_data_size = 0;
        config.send_tls13_tickets = 0;
        config.session_storage = Arc::new(NoServerSessionStorage {});
        Ok(Self {
            config: Arc::new(config),
            leaf,
            local_ip,
        })
    }
}

/// Absolute monotonic deadline, re-applied before every kernel I/O syscall.
struct DeadlineIo {
    socket: TcpStream,
    deadline: Instant,
}

impl DeadlineIo {
    fn remaining(&self) -> io::Result<Duration> {
        self.deadline
            .checked_duration_since(Instant::now())
            .filter(|d| !d.is_zero())
            .ok_or_else(|| io::Error::from(io::ErrorKind::TimedOut))
    }
}

impl Read for DeadlineIo {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.socket.set_read_timeout(Some(self.remaining()?))?;
        self.socket.read(buf)
    }
}

impl Write for DeadlineIo {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.socket.set_write_timeout(Some(self.remaining()?))?;
        self.socket.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.remaining()?;
        self.socket.flush()
    }
}

fn io_error(err: io::Error) -> AssociationError {
    match err.kind() {
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock => AssociationError::Expired,
        io::ErrorKind::UnexpectedEof => AssociationError::TruncatedFrame,
        _ => AssociationError::UntrustedConnection,
    }
}

fn observe(
    socket: &TcpStream,
    expected_ip: Ipv4Addr,
    policy: &mut RoutePolicy<'_>,
) -> Result<(SocketAddrV4, SocketAddrV4), AssociationError> {
    let (SocketAddr::V4(local), SocketAddr::V4(peer)) = (
        socket.local_addr().map_err(io_error)?,
        socket.peer_addr().map_err(io_error)?,
    ) else {
        return Err(AssociationError::UntrustedConnection);
    };
    if *local.ip() != expected_ip
        || local.port() == 0
        || peer.port() == 0
        || !policy.verify(local, peer)
    {
        return Err(AssociationError::UntrustedConnection);
    }
    Ok((local, peer))
}

fn read_proof(stream: &mut impl Read) -> Result<Vec<u8>, AssociationError> {
    let mut prefix = [0u8; 2];
    stream.read_exact(&mut prefix).map_err(io_error)?;
    let len = usize::from(u16::from_be_bytes(prefix));
    if len != RESPONSE_LEN {
        return Err(AssociationError::InvalidFrame);
    }
    let mut frame = vec![0; len + 2];
    frame[..2].copy_from_slice(&prefix);
    stream.read_exact(&mut frame[2..]).map_err(io_error)?;
    Ok(frame)
}

/// Consumes a native accepted TCP stream, never emits an input or channel grant.
/// A production caller must supply a trusted route observer and local store.
pub(super) fn associate_private(
    socket: TcpStream,
    identity: &TlsIdentity,
    observer: &mut dyn LocalPrivateLink,
    store: &mut impl EpochStore,
    locally_selected_key: &[u8; 32],
) -> Result<(), AssociationError> {
    associate(
        socket,
        identity,
        RoutePolicy::Private(observer),
        store,
        locally_selected_key,
        PROOF_TTL,
    )
}

fn associate(
    socket: TcpStream,
    identity: &TlsIdentity,
    mut policy: RoutePolicy<'_>,
    store: &mut impl EpochStore,
    locally_selected_key: &[u8; 32],
    budget: Duration,
) -> Result<(), AssociationError> {
    let started = Instant::now();
    let deadline = started
        .checked_add(budget.min(PROOF_TTL))
        .ok_or(AssociationError::Expired)?;
    let endpoints = observe(&socket, identity.local_ip, &mut policy)?;
    socket.set_nonblocking(false).map_err(io_error)?;
    let mut io = DeadlineIo { socket, deadline };
    let mut conn = ServerConnection::new(identity.config.clone())
        .map_err(|_| AssociationError::UntrustedConnection)?;
    conn.set_buffer_limit(Some(32_768));
    while conn.is_handshaking() || conn.wants_write() {
        conn.complete_io(&mut io).map_err(io_error)?;
        io.remaining().map_err(io_error)?;
    }
    if conn.protocol_version() != Some(ProtocolVersion::TLSv1_3)
        || conn.handshake_kind() == Some(HandshakeKind::Resumed)
        || observe(&io.socket, identity.local_ip, &mut policy)? != endpoints
    {
        return Err(AssociationError::UntrustedConnection);
    }
    // Reject unsolicited plaintext already buffered inside the TLS session.
    match conn.reader().read(&mut [0; 1]) {
        Err(e) if e.kind() == io::ErrorKind::WouldBlock => {}
        _ => return Err(AssociationError::InvalidFrame),
    }
    let socket_generation = GENERATION
        .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |v| v.checked_add(1))
        .map_err(|_| AssociationError::UntrustedConnection)?;
    let verified = VerifiedTlsSocket {
        leaf_cert_sha256: identity.leaf,
        host: endpoints.0,
        phone: endpoints.1,
        socket_generation,
    };
    let state = store.load(&identity.leaf, locally_selected_key)?;
    if state.leaf_cert_sha256 != identity.leaf
        || state.enrollment.verifying_key != *locally_selected_key
    {
        return Err(AssociationError::UnenrolledPhone);
    }
    let enrollment = state.enrollment;
    let (mut pending, challenge) =
        PendingPhoneProof::begin(&verified, &enrollment, store, started)?;
    io.remaining().map_err(io_error)?;
    let proof = {
        let mut stream = rustls::Stream::new(&mut conn, &mut io);
        stream.write_all(&challenge).map_err(io_error)?;
        stream.flush().map_err(io_error)?;
        read_proof(&mut stream)?
    };
    // The proof is the only admitted application frame. Reject a suffix already
    // decrypted by rustls; never continue reading or reuse this consumed socket.
    match conn.reader().read(&mut [0; 1]) {
        Err(e) if e.kind() == io::ErrorKind::WouldBlock => {}
        Ok(0) => {} // A complete proof followed by orderly close grants nothing.
        _ => return Err(AssociationError::InvalidFrame),
    }
    if observe(&io.socket, identity.local_ip, &mut policy)? != endpoints {
        return Err(AssociationError::AssociationChanged);
    }
    let fresh = store.load(&identity.leaf, locally_selected_key)?;
    if fresh.leaf_cert_sha256 != identity.leaf
        || fresh.high_water > MAX_EPOCH
        || fresh.high_water
            < u64::from_be_bytes(
                pending.challenge[2..10]
                    .try_into()
                    .map_err(|_| AssociationError::InvalidFrame)?,
            )
    {
        return Err(AssociationError::EpochStateChanged);
    }
    io.remaining().map_err(io_error)?;
    pending.finish(
        &proof,
        Some(&verified),
        Some(&fresh.enrollment),
        Instant::now(),
    )
}

#[cfg(test)]
#[path = "native_tls_tests.rs"]
mod tests;
