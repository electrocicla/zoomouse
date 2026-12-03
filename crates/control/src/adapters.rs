//! Read-only IP Helper enumeration, restricted to live physical LAN adapters.
#![allow(unsafe_code)]
use std::net::Ipv4Addr;
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, GetIfEntry2, IP_ADAPTER_ADDRESSES_LH, MIB_IF_ROW2,
};
use windows_sys::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LanAddress {
    pub ip: Ipv4Addr,
    pub prefix: u8,
}

pub fn lan_addresses() -> Result<Vec<LanAddress>, String> {
    let mut bytes = 16_384u32;
    for _ in 0..3 {
        if bytes > 262_144 {
            return Err("Adapter list too large".into());
        }
        // u64 storage provides the alignment required by Windows adapter structs.
        let mut buffer = vec![0u64; (bytes as usize).div_ceil(8)];
        let head = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // SAFETY: aligned owned buffer and length; OS writes linked records inside it.
        let result = unsafe {
            GetAdaptersAddresses(u32::from(AF_INET), 0x0E, std::ptr::null(), head, &mut bytes)
        };
        if result == 111 {
            continue;
        }
        if result != 0 {
            return Err(format!("Cannot inspect LAN adapters ({result})"));
        }
        let mut addresses = Vec::new();
        let mut cursor = head;
        let mut count = 0;
        while !cursor.is_null() && count < 128 {
            count += 1;
            // SAFETY: OS-owned linked record remains inside the live buffer.
            let adapter = unsafe { &*cursor };
            cursor = adapter.Next;
            if !matches!(adapter.IfType, 6 | 71)
                || adapter.OperStatus != 1
                || adapter.TunnelType != 0
            {
                continue;
            }
            let mut row = MIB_IF_ROW2 {
                InterfaceLuid: adapter.Luid,
                ..Default::default()
            };
            // SAFETY: initialized row; GetIfEntry2 fills owned storage.
            if unsafe { GetIfEntry2(&mut row) } != 0
                || row.InterfaceAndOperStatusFlags._bitfield & 1 == 0
            {
                continue;
            }
            let mut unicast = adapter.FirstUnicastAddress;
            let mut seen = 0;
            while !unicast.is_null() && seen < 128 {
                seen += 1;
                // SAFETY: same live adapter buffer, valid linked unicast record.
                let address = unsafe { &*unicast };
                unicast = address.Next;
                if address.Address.lpSockaddr.is_null()
                    || address.Address.iSockaddrLength < std::mem::size_of::<SOCKADDR_IN>() as i32
                    || !(8..=30).contains(&address.OnLinkPrefixLength)
                {
                    continue;
                }
                // SAFETY: AF_INET enumeration and validated socket address size.
                let socket = unsafe { &*address.Address.lpSockaddr.cast::<SOCKADDR_IN>() };
                if socket.sin_family != AF_INET {
                    continue;
                }
                // SAFETY: AF_INET's initialized S_addr union field.
                let ip = Ipv4Addr::from(unsafe { socket.sin_addr.S_un.S_addr }.to_ne_bytes());
                if ip.is_private() {
                    addresses.push(LanAddress {
                        ip,
                        prefix: address.OnLinkPrefixLength,
                    });
                }
            }
        }
        addresses.sort_by_key(|entry| entry.ip);
        addresses.dedup();
        return Ok(addresses);
    }
    Err("LAN adapters changed during enumeration".into())
}
