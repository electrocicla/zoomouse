use std::env;
use std::path::Path;

fn main() {
    println!("cargo:rerun-if-env-changed=ZOOMOUSE_EMBED_DESKTOP_EXE");
    println!("cargo:rerun-if-env-changed=ZOOMOUSE_EMBED_WEBVIEW2_DLL");
    println!("cargo:rerun-if-env-changed=ZOOMOUSE_EMBED_LIBUNWIND_DLL");
    println!("cargo:rerun-if-env-changed=ZOOMOUSE_EMBED_RESOURCE_LIB");

    if let Ok(resource_lib) = env::var("ZOOMOUSE_EMBED_RESOURCE_LIB") {
        let trimmed = resource_lib.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_file() {
            println!("cargo:rustc-link-arg-bins={trimmed}");
        }
    }
}
