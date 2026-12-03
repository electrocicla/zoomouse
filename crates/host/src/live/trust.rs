//! Remembered native grants, sealed at rest; fresh direction-bound TLS proofs.
use super::identity::{hex, random_id};
use ring::hmac;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::Write, path::PathBuf};

pub(super) const EXPORTER: &[u8] = b"EXPORTER-ZOOMOUSE-TRUST-V4";
const MAX_DEVICES: usize = 16;
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Device {
    name: String,
    token: String,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Records {
    version: u8,
    host_id: String,
    devices: BTreeMap<String, Device>,
}
pub(super) struct TrustStore {
    records: Records,
    path: Option<PathBuf>,
}

pub(super) fn decode<const N: usize>(value: &str) -> Result<[u8; N], String> {
    if value.len() != N * 2
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err("Credencial LAN inválida".into());
    }
    let mut bytes = [0; N];
    for (index, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16)
            .map_err(|_| "Credencial LAN inválida")?;
    }
    Ok(bytes)
}
fn message(side: &str, host: &str, device: &str, exporter: &[u8; 32]) -> Vec<u8> {
    [
        format!("ZOOMOUSE-TRUST-V4|{side}|{host}|{device}|").as_bytes(),
        exporter,
    ]
    .concat()
}
pub(super) fn proof(
    token: &str,
    side: &str,
    host: &str,
    device: &str,
    exporter: &[u8; 32],
) -> Result<String, String> {
    let key = hmac::Key::new(hmac::HMAC_SHA256, &decode::<32>(token)?);
    Ok(hex(hmac::sign(
        &key,
        &message(side, host, device, exporter),
    )
    .as_ref()))
}
impl TrustStore {
    pub fn memory() -> Result<Self, String> {
        Ok(Self {
            records: Records {
                version: 4,
                host_id: random_id()?,
                devices: BTreeMap::new(),
            },
            path: None,
        })
    }
    pub fn load_default() -> Result<Self, String> {
        let root = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA no disponible")?;
        let path = PathBuf::from(root)
            .join("Zoomouse")
            .join("lan-trust-v4.bin");
        Self::load(path)
    }
    fn load(path: PathBuf) -> Result<Self, String> {
        let records = if path.exists() {
            if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 65536 {
                return Err("Almacén de vínculos demasiado grande".into());
            }
            let sealed = fs::read(&path).map_err(|e| e.to_string())?;
            let plain = zoomouse_control::protected_data::unprotect(&sealed)?;
            let records: Records =
                serde_json::from_slice(&plain).map_err(|_| "Vínculos guardados inválidos")?;
            decode::<16>(&records.host_id)?;
            if records.version != 4 || records.devices.len() > MAX_DEVICES {
                return Err("Vínculos guardados inválidos".into());
            }
            for (id, device) in &records.devices {
                decode::<16>(id)?;
                decode::<32>(&device.token)?;
                if device.name.len() > 96 {
                    return Err("Nombre de vínculo inválido".into());
                }
            }
            records
        } else {
            Self::memory()?.records
        };
        let store = Self {
            records,
            path: Some(path),
        };
        store.persist(&store.records)?;
        Ok(store)
    }
    fn persist(&self, records: &Records) -> Result<(), String> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        let plain = serde_json::to_vec(records).map_err(|e| e.to_string())?;
        let sealed = zoomouse_control::protected_data::protect(&plain)?;
        fs::create_dir_all(path.parent().ok_or("Ruta de vínculos inválida")?)
            .map_err(|e| e.to_string())?;
        let temporary = path.with_extension("new");
        fs::File::create(&temporary)
            .and_then(|mut file| {
                file.write_all(&sealed)?;
                file.sync_all()
            })
            .map_err(|e| e.to_string())?;
        fs::rename(&temporary, path).map_err(|e| e.to_string())
    }
    pub fn host_id(&self) -> &str {
        &self.records.host_id
    }
    pub fn remember(&mut self, id: &str, name: &str) -> Result<String, String> {
        decode::<16>(id)?;
        if !self.records.devices.contains_key(id) && self.records.devices.len() >= MAX_DEVICES {
            return Err("Olvida algún teléfono antes de recordar otro".into());
        }
        let mut token = [0u8; 32];
        getrandom::getrandom(&mut token).map_err(|_| "No se pudo generar una credencial")?;
        let token = hex(&token);
        let mut next = self.records.clone();
        next.devices.insert(
            id.into(),
            Device {
                name: name.into(),
                token: token.clone(),
            },
        );
        self.persist(&next)?;
        self.records = next;
        Ok(token)
    }
    pub fn verify(
        &self,
        id: &str,
        received: Option<&str>,
        exporter: &[u8; 32],
    ) -> Result<Option<String>, String> {
        decode::<16>(id)?;
        let Some(received) = received else {
            return Ok(None);
        };
        let device = self.records.devices.get(id).ok_or(
            "Este teléfono no está recordado. Olvida el vínculo en Android y vuelve a emparejar.",
        )?;
        let key = hmac::Key::new(hmac::HMAC_SHA256, &decode::<32>(&device.token)?);
        hmac::verify(
            &key,
            &message("client", self.host_id(), id, exporter),
            &decode::<32>(received)?,
        )
        .map_err(|_| "La prueba del teléfono recordado no corresponde a este canal TLS")?;
        proof(&device.token, "server", self.host_id(), id, exporter).map(Some)
    }
    pub fn clear(&mut self) -> Result<(), String> {
        let mut next = self.records.clone();
        next.devices.clear();
        self.persist(&next)?;
        self.records = next;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sealed_store_survives_reload_and_failed_save_does_not_grant_trust() {
        let path =
            std::env::temp_dir().join(format!("zoomouse-trust-{}.bin", random_id().unwrap()));
        let mut store = TrustStore::load(path.clone()).unwrap();
        let host = store.host_id().to_owned();
        let id = "a".repeat(32);
        let token = store.remember(&id, "Phone").unwrap();
        let bytes = fs::read(&path).unwrap();
        assert!(!bytes
            .windows(token.len())
            .any(|part| part == token.as_bytes()));
        let exporter = [42; 32];
        let client = proof(&token, "client", &host, &id, &exporter).unwrap();
        let mut restored = TrustStore::load(path.clone()).unwrap();
        assert_eq!(restored.host_id(), host);
        assert!(restored
            .verify(&id, Some(&client), &exporter)
            .unwrap()
            .is_some());
        let blocked = path.with_extension("new");
        fs::create_dir(&blocked).unwrap();
        assert!(restored.remember(&id, "Replacement").is_err());
        assert!(restored
            .verify(&id, Some(&client), &exporter)
            .unwrap()
            .is_some());
        assert!(restored.clear().is_err());
        fs::remove_dir(&blocked).unwrap();
        restored.clear().unwrap();
        assert!(TrustStore::load(path.clone())
            .unwrap()
            .verify(&id, Some(&client), &exporter)
            .is_err());
        let mut corrupted = fs::read(&path).unwrap();
        corrupted[0] ^= 1;
        fs::write(&path, corrupted).unwrap();
        assert!(TrustStore::load(path.clone()).is_err());
        fs::remove_file(path).unwrap();
    }
    #[test]
    fn remembered_proofs_bind_direction_channel_device_and_revocation() {
        let mut store = TrustStore::memory().unwrap();
        let id = "a".repeat(32);
        let token = store.remember(&id, "Phone").unwrap();
        let exporter = [42; 32];
        let client = proof(&token, "client", store.host_id(), &id, &exporter).unwrap();
        assert_eq!(
            store
                .verify(&id, Some(&client), &exporter)
                .unwrap()
                .unwrap(),
            proof(&token, "server", store.host_id(), &id, &exporter).unwrap()
        );
        assert!(store.verify(&id, Some(&client), &[43; 32]).is_err());
        assert!(store
            .verify(&"b".repeat(32), Some(&client), &exporter)
            .is_err());
        let server = proof(&token, "server", store.host_id(), &id, &exporter).unwrap();
        assert!(store.verify(&id, Some(&server), &exporter).is_err());
        store.clear().unwrap();
        assert!(store.verify(&id, Some(&client), &exporter).is_err());
        assert!(store.verify(&id, None, &exporter).unwrap().is_none());
    }
}
