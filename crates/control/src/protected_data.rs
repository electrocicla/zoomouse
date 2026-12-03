//! Current-user DPAPI boundary. Never uses machine-wide protection or UI prompts.
#![allow(unsafe_code)]
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
};
const LIMIT: usize = 65536;
struct OwnedBlob(CRYPT_INTEGER_BLOB);
impl Drop for OwnedBlob {
    fn drop(&mut self) {
        if !self.0.pbData.is_null() {
            unsafe {
                LocalFree(self.0.pbData.cast());
            }
        }
    }
}
fn transform(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    if bytes.is_empty() || bytes.len() > LIMIT {
        return Err("Invalid protected data size".into());
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let entropy = b"Zoomouse LAN remembered devices v4";
    let entropy = CRYPT_INTEGER_BLOB {
        cbData: entropy.len() as u32,
        pbData: entropy.as_ptr().cast_mut(),
    };
    let mut output = OwnedBlob(CRYPT_INTEGER_BLOB::default());
    // SAFETY: input and entropy are immutable borrowed blobs; DPAPI does not
    // modify them. The OS-allocated output is owned and always LocalFree'd.
    let success = unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                std::ptr::null(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output.0,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output.0,
            )
        }
    };
    if success == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    if output.0.pbData.is_null() || output.0.cbData as usize > LIMIT {
        return Err("Invalid DPAPI output".into());
    }
    Ok(unsafe { std::slice::from_raw_parts(output.0.pbData, output.0.cbData as usize) }.to_vec())
}
pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> {
    transform(bytes, true)
}
pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> {
    transform(bytes, false)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protected_data_round_trip_and_tamper_rejection() {
        let input = b"test-only remembered credential";
        let mut sealed = protect(input).unwrap();
        assert_ne!(sealed.as_slice(), input);
        assert_eq!(unprotect(&sealed).unwrap(), input);
        let last = sealed.len() - 1;
        sealed[last] ^= 1;
        assert!(unprotect(&sealed).is_err());
    }
}
