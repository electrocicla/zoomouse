#![windows_subsystem = "windows"]
#![forbid(unsafe_code)]

use std::env;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const DESKTOP_EXE_BYTES: &[u8] = include_bytes!(env!("ZOOMOUSE_EMBED_DESKTOP_EXE"));
const WEBVIEW2_DLL_BYTES: &[u8] = include_bytes!(env!("ZOOMOUSE_EMBED_WEBVIEW2_DLL"));
const LIBUNWIND_DLL_BYTES: &[u8] = include_bytes!(env!("ZOOMOUSE_EMBED_LIBUNWIND_DLL"));

fn fnv1a64(chunks: &[&[u8]]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for chunk in chunks {
        for &byte in *chunk {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
    }
    hash
}

fn resolve_runtime_root() -> PathBuf {
    if let Some(local_app_data) = env::var_os("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        if !base.as_os_str().is_empty() {
            return base.join("Zoomouse").join("runtime");
        }
    }
    env::temp_dir().join("Zoomouse").join("runtime")
}

fn ensure_file_written(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Ok(());
    }
    if let Ok(meta) = fs::metadata(path) {
        if meta.is_file() && meta.len() == bytes.len() as u64 {
            return Ok(());
        }
    }

    let tmp_path = path.with_extension("tmp");
    {
        let mut file = File::create(&tmp_path)
            .map_err(|err| format!("Failed creating {}: {err}", tmp_path.display()))?;
        file.write_all(bytes)
            .map_err(|err| format!("Failed writing {}: {err}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|err| format!("Failed flushing {}: {err}", tmp_path.display()))?;
    }

    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp_path, path)
        .map_err(|err| format!("Failed moving {} to {}: {err}", tmp_path.display(), path.display()))
}

fn run() -> Result<(), String> {
    let fingerprint = fnv1a64(&[DESKTOP_EXE_BYTES, WEBVIEW2_DLL_BYTES, LIBUNWIND_DLL_BYTES]);
    let runtime_dir = resolve_runtime_root().join(format!("{APP_VERSION}-{fingerprint:016x}"));
    fs::create_dir_all(&runtime_dir)
        .map_err(|err| format!("Failed creating runtime dir {}: {err}", runtime_dir.display()))?;

    let webview_dll_path = runtime_dir.join("WebView2Loader.dll");
    let libunwind_dll_path = runtime_dir.join("libunwind.dll");
    let desktop_exe_path = runtime_dir.join("zoomouse-desktop.exe");

    ensure_file_written(&webview_dll_path, WEBVIEW2_DLL_BYTES)?;
    ensure_file_written(&libunwind_dll_path, LIBUNWIND_DLL_BYTES)?;
    ensure_file_written(&desktop_exe_path, DESKTOP_EXE_BYTES)?;

    let args: Vec<_> = env::args_os().skip(1).collect();
    Command::new(&desktop_exe_path)
        .args(&args)
        .current_dir(&runtime_dir)
        .spawn()
        .map_err(|err| format!("Failed launching {}: {err}", desktop_exe_path.display()))?;

    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE,
    }
}
