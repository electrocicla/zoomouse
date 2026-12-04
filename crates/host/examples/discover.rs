//! Read-only diagnostic: independently resolve an operational Zoomouse mDNS service.
#[cfg(windows)]
use mdns_sd::{IfKind, ServiceDaemon, ServiceEvent};
#[cfg(windows)]
use std::{
    net::IpAddr,
    time::{Duration, Instant},
};

#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let daemon = ServiceDaemon::new()?;
    daemon.disable_interface(IfKind::All)?;
    for address in zoomouse_control::lan_addresses()? {
        daemon.enable_interface(IfKind::Addr(IpAddr::V4(address.ip)))?;
    }
    let events = daemon.browse("_zoomouse._tcp.local.")?;
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut found = false;
    while Instant::now() < deadline {
        if let Ok(ServiceEvent::ServiceResolved(info)) =
            events.recv_timeout(Duration::from_millis(500))
        {
            if info.get_property_val_str("version") != Some("4") {
                continue;
            }
            println!(
                "{} {:?}:{}",
                info.get_fullname(),
                info.get_addresses_v4(),
                info.get_port()
            );
            found = true;
            break;
        }
    }
    daemon.stop_browse("_zoomouse._tcp.local.")?;
    let _ = daemon.shutdown();
    if !found {
        return Err("No Zoomouse service resolved on the physical LAN within 15 seconds".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn main() {
    eprintln!("This native LAN diagnostic requires Windows.");
}
