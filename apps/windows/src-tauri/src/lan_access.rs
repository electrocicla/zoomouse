//! OS-owned firewall configuration. No renderer path, rule or command argument is accepted.
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const CHECK: &str = include_str!("../../../../scripts/check-lan-access.ps1");
const HELPER: &str = include_str!("../../../../scripts/enable-lan-access.ps1");
static REPAIRING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AccessState {
    Configured,
    Required,
    Blocked,
    Unavailable,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct LanAccessStatus {
    state: AccessState,
    program: String,
    missing: Vec<String>,
    message: String,
}

#[cfg(windows)]
fn powershell(
    script: &str,
    program: &Path,
    helper: Option<&Path>,
    timeout: Duration,
) -> Result<Vec<u8>, String> {
    use std::os::windows::process::CommandExt;
    let binary =
        std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows no disponible")?)
            .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut command = Command::new(binary);
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            script.trim_start_matches('\u{feff}'),
        ])
        .env("ZOOMOUSE_LAN_PROGRAM", program)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(helper) = helper {
        command.env("ZOOMOUSE_LAN_HELPER", helper);
    }
    let mut child = command
        .spawn()
        .map_err(|_| "No se pudo iniciar la comprobación de Windows")?;
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Windows no completó la operación a tiempo".into());
            }
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|_| "No se pudo consultar Windows")?;
    if !output.status.success() {
        return Err(
            "No se configuró el acceso LAN. Acepta el aviso de Windows o ejecuta Habilitar-LAN."
                .into(),
        );
    }
    Ok(output.stdout)
}

#[cfg(not(windows))]
fn powershell(_: &str, _: &Path, _: Option<&Path>, _: Duration) -> Result<Vec<u8>, String> {
    Err("Requiere Windows".into())
}

pub fn check() -> Result<LanAccessStatus, String> {
    let program = std::env::current_exe().map_err(|_| "No se pudo identificar el EXE actual")?;
    let bytes = powershell(CHECK, &program, None, Duration::from_secs(15))?;
    serde_json::from_slice(&bytes).map_err(|_| "Windows devolvió un estado LAN inválido".into())
}

struct VerifiedHelper {
    path: std::path::PathBuf,
    cleanup_on_drop: bool,
}

impl Drop for VerifiedHelper {
    fn drop(&mut self) {
        if self.cleanup_on_drop {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

fn validate_safe_path(path: &Path) -> Result<(), String> {
    if path
        .to_string_lossy()
        .chars()
        .any(|c| matches!(c, '"' | '`' | '$' | '\r' | '\n'))
    {
        return Err(
            "Usa una carpeta sin comillas, dólar ni acento grave para configurar LAN".into(),
        );
    }
    Ok(())
}

fn verified_helper(program: &Path) -> Result<VerifiedHelper, String> {
    validate_safe_path(program)?;
    let adjacent = program
        .parent()
        .ok_or("Carpeta del EXE no disponible")?
        .join("enable-lan-access.ps1");
    if adjacent.exists() {
        let contents = std::fs::read_to_string(&adjacent)
            .map_err(|_| "No se pudo leer enable-lan-access.ps1 junto al EXE")?;
        if contents.replace("\r\n", "\n") != HELPER.replace("\r\n", "\n") {
            return Err(
                "El configurador LAN no coincide con esta versión. Actualiza o descarga Zoomouse nuevamente."
                    .into(),
            );
        }
        return Ok(VerifiedHelper {
            path: adjacent,
            cleanup_on_drop: false,
        });
    }
    // Standalone EXE mode: materialize the compiled-in verified helper to a temporary file
    // so users who downloaded the single .exe can grant Windows Firewall permissions with one click.
    let suffix = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "Reloj del sistema no disponible")?
        .as_nanos();
    let temp_helper =
        std::env::temp_dir().join(format!("zoomouse-lan-helper-{}-{suffix}.ps1", std::process::id()));
    validate_safe_path(&temp_helper)?;
    std::fs::write(&temp_helper, HELPER.replace("\r\n", "\n").replace('\n', "\r\n"))
        .map_err(|_| "No se pudo preparar el configurador integrado de permisos de Windows")?;
    Ok(VerifiedHelper {
        path: temp_helper,
        cleanup_on_drop: true,
    })
}

pub fn repair() -> Result<LanAccessStatus, String> {
    if REPAIRING
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("Ya hay una configuración LAN en curso".into());
    }
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            REPAIRING.store(false, Ordering::Release);
        }
    }
    let _reset = Reset;
    let program = std::env::current_exe().map_err(|_| "No se pudo identificar el EXE actual")?;
    let helper = verified_helper(&program)?;
    let launcher = r#"
        $ErrorActionPreference='Stop'
        $arguments=@('-NoProfile','-ExecutionPolicy','Bypass','-File',('"'+$env:ZOOMOUSE_LAN_HELPER+'"'),'-Program',('"'+$env:ZOOMOUSE_LAN_PROGRAM+'"'))
        $child=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList $arguments
        if($child.ExitCode -ne 0){exit 1}
    "#;
    powershell(launcher, &program, Some(&helper.path), Duration::from_secs(300))?;
    check()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn diagnostic_payload_is_typed_and_unknown_fields_are_rejected() {
        let status: LanAccessStatus = serde_json::from_str(r#"{"state":"required","program":"test.exe","missing":["TCP 53337"],"message":"configure"}"#).unwrap();
        assert_eq!(status.state, AccessState::Required);
        assert!(serde_json::from_str::<LanAccessStatus>(
            r#"{"state":"ready","program":"test.exe","missing":[],"message":""}"#
        )
        .is_err());
        assert!(serde_json::from_str::<LanAccessStatus>(r#"{"state":"configured","program":"test.exe","missing":[],"message":"","approve":true}"#).is_err());
    }
    #[test]
    fn privileged_helper_supports_embedded_standalone_and_rejects_tampered_adjacent_file() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("zoomouse-helper-{}-{suffix}", std::process::id()));
        std::fs::create_dir(&directory).unwrap();
        let program = directory.join("Zoomouse-Windows-0.2.5-x64.exe");
        let helper = directory.join("enable-lan-access.ps1");

        // Standalone EXE without adjacent script extracts embedded verified helper and cleans it up on drop.
        let extracted_path = {
            let embedded = verified_helper(&program).unwrap();
            assert!(embedded.cleanup_on_drop);
            assert!(embedded.path.exists());
            embedded.path.clone()
        };
        assert!(!extracted_path.exists());

        // Adjacent matching helper is used directly without deleting it.
        std::fs::write(&helper, HELPER.replace("\r\n", "\n").replace('\n', "\r\n")).unwrap();
        {
            let adjacent = verified_helper(&program).unwrap();
            assert!(!adjacent.cleanup_on_drop);
            assert_eq!(adjacent.path, helper);
        }
        assert!(helper.exists());

        // Unsafe characters in program path are rejected.
        assert!(verified_helper(&directory.join("Zoomouse-$test.exe")).is_err());

        // Tampered adjacent helper is rejected.
        std::fs::write(&helper, "modified helper").unwrap();
        assert!(verified_helper(&program).is_err());

        std::fs::remove_file(helper).unwrap();
        std::fs::remove_dir(directory).unwrap();
    }
}
