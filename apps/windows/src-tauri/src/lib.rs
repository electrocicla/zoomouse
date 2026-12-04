//! User-session desktop shell with v4 encrypted LAN and native dialog/tray consent.
mod desktop_observer;
mod lan_access;
mod live_review;
mod native_local_approval;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use desktop_observer::{observe, DesktopObservation};
use native_local_approval::NativeTrayApproval;

use serde::Serialize;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, State};
use zoomouse_host::live::{LiveHost, LiveStatus};
use zoomouse_host::{ConsentPhase, DisabledInput, HostError, HostSession, InputBackend};

/// Historical v1 diagnostic seam remains disabled. Operational v2 authority
/// lives in LiveHost; renderer IPC never approves either session controller.
const APPROVAL_GATE: &str = "missingVerifiedChannelAndNativeApproval";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum ReleaseOutcome {
    NotAttempted,
    Confirmed,
    Failed,
}

/// The only mutable local state is host-owned; renderer IPC cannot mutate
/// consent, channel evidence, desktop authority, or the release outcome.
struct LocalHostState<B: InputBackend> {
    session: HostSession<B>,
    last_release: ReleaseOutcome,
    last_desktop: DesktopObservation,
    native_approval: NativeTrayApproval,
}

impl<B: InputBackend> LocalHostState<B> {
    fn new(backend: B) -> Self {
        Self {
            session: HostSession::new(backend),
            last_release: ReleaseOutcome::NotAttempted,
            last_desktop: DesktopObservation::Unavailable,
            native_approval: NativeTrayApproval::new(),
        }
    }

    fn stop(&mut self) -> Result<(), HostError> {
        // A stop destroys pending local human decisions even if release fails.
        self.native_approval.revoke();
        // Record failures even when the UI cannot receive an IPC reply.
        let result = self.session.revoke();
        self.last_release = if result.is_ok() {
            ReleaseOutcome::Confirmed
        } else {
            ReleaseOutcome::Failed
        };
        result
    }

    // A lock, secure desktop or console switch revokes immediately. A failed
    // native release may be impossible *during* a secure desktop; retry once
    // the interactive desktop is observed again, without restoring authority.
    // Repeated unavailable samples must not erase or flood failed cleanup.
    fn observe_desktop(&mut self, desktop: DesktopObservation) {
        self.native_approval
            .observe_desktop(desktop, Instant::now());
        let desktop_restored = self.last_desktop == DesktopObservation::Unavailable
            && desktop == DesktopObservation::InteractiveDefault;
        self.last_desktop = desktop;
        match desktop {
            DesktopObservation::Unavailable if self.session.phase() != ConsentPhase::Revoked => {
                let _ = self.stop();
            }
            DesktopObservation::InteractiveDefault
                if desktop_restored
                    && (self.session.cleanup_failed()
                        || self.last_release == ReleaseOutcome::Failed) =>
            {
                // Retry only on the lock/unlock edge, not on every 500ms
                // observation. The backend separately verifies current OS
                // context; a successful probe cannot create a grant.
                let _ = self.stop();
            }
            _ => {}
        }
    }

    fn status(&self, desktop: DesktopObservation) -> HostStatus {
        HostStatus {
            phase: phase_label(self.session.phase()),
            input_enabled: false,
            cleanup_failed: self.session.cleanup_failed()
                || self.last_release == ReleaseOutcome::Failed,
            discovery_enabled: false,
            capture_enabled: false,
            local_user_session_only: false,
            desktop_observation: desktop,
            approval_gate: APPROVAL_GATE,
            last_release_outcome: self.last_release,
        }
    }
}

type LocalHost = Mutex<LocalHostState<DisabledInput>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HostStatus {
    phase: &'static str,
    input_enabled: bool,
    cleanup_failed: bool,
    discovery_enabled: bool,
    capture_enabled: bool,
    local_user_session_only: bool,
    desktop_observation: DesktopObservation,
    approval_gate: &'static str,
    last_release_outcome: ReleaseOutcome,
}

fn phase_label(phase: ConsentPhase) -> &'static str {
    match phase {
        ConsentPhase::Denied => "Denied",
        ConsentPhase::Pending => "Pending",
        ConsentPhase::Approved => "Approved",
        ConsentPhase::Revoked => "Revoked",
    }
}

#[tauri::command]
fn host_status(host: State<'_, LocalHost>) -> Result<HostStatus, String> {
    // Native Win32 reads are independent of renderer/network claims.
    let desktop = observe().unwrap_or(DesktopObservation::Unavailable);
    let mut current = match host.lock() {
        Ok(guard) => guard,
        Err(poisoned) => {
            // A panic while holding mutable host state invalidates authority.
            // Salvage a best-effort release even though status is untrusted.
            let mut guard = poisoned.into_inner();
            let _ = guard.stop();
            return Err("host lock poisoned; access revoked".to_owned());
        }
    };
    current.observe_desktop(desktop);
    Ok(current.status(desktop))
}

/// Explicitly exposed UI command: deny/release, never grant.
#[tauri::command]
fn emergency_stop(host: State<'_, LocalHost>, lan: State<'_, LiveHost>) -> Result<(), String> {
    let lan_clean = lan.revoke();
    // Emergency release must still be attempted after a Rust panic poisons
    // the mutex. Poison is never a reason to preserve an input grant.
    let mut current = host
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    current.stop().map_err(|error| error.to_string())?;
    if lan_clean {
        Ok(())
    } else {
        Err("No se pudo liberar la entrada nativa".into())
    }
}

#[tauri::command]
fn lan_status(lan: State<'_, LiveHost>) -> Result<LiveStatus, String> {
    lan.status()
}

#[tauri::command]
async fn check_lan_access() -> Result<lan_access::LanAccessStatus, String> {
    tauri::async_runtime::spawn_blocking(lan_access::check)
        .await
        .map_err(|_| "No se pudo comprobar el acceso LAN".to_owned())?
}

#[tauri::command]
async fn repair_lan_access() -> Result<lan_access::LanAccessStatus, String> {
    tauri::async_runtime::spawn_blocking(lan_access::repair)
        .await
        .map_err(|_| "No se pudo configurar el acceso LAN".to_owned())?
}

/// Display native review only. This command has no approval/decision argument.
#[tauri::command]
fn request_review(
    app: tauri::AppHandle,
    lan: State<'_, LiveHost>,
    reviews: State<'_, Mutex<live_review::Reviews>>,
) -> Result<(), String> {
    let status = lan.status()?;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    reviews
        .lock()
        .map_err(|_| "No se pudo abrir la revisión nativa")?
        .display(&app, &status, false)
}

#[tauri::command]
fn forget_devices(lan: State<'_, LiveHost>) -> Result<(), String> {
    lan.forget_devices()
}

fn try_revoke(state: &LocalHost) -> bool {
    // Revoke is fail-safe cleanup, not a read of trusted approval. Recover the
    // poisoned guard and attempt key/button release instead of giving up.
    let mut host = state
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    host.stop().is_ok()
}

// Approval is never attempted on poisoned host state, an unavailable desktop,
// or outstanding input-release debt. A later valid OS observation cannot
// restore a request that was discarded at this boundary.
fn try_approve_native<B: InputBackend>(
    state: &Mutex<LocalHostState<B>>,
    desktop: DesktopObservation,
    now: Instant,
) -> bool {
    let mut host = match state.lock() {
        Ok(guard) => guard,
        Err(poisoned) => {
            let _ = poisoned.into_inner().stop();
            return false;
        }
    };
    if desktop != DesktopObservation::InteractiveDefault
        || host.session.cleanup_failed()
        || host.last_release == ReleaseOutcome::Failed
    {
        let _ = host.stop();
        return false;
    }
    if !host.native_approval.has_pending_verified_request()
        || host
            .native_approval
            .approve_from_native_tray(desktop, now)
            .is_err()
    {
        host.native_approval.revoke();
        return false;
    }
    true
}

fn tray_icon() -> Image<'static> {
    Image::new_owned(include_bytes!("../icons/tray.rgba").to_vec(), 32, 32)
}

pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .manage(Mutex::new(LocalHostState::new(DisabledInput)))
        .manage(LiveHost::start())
        .manage(Mutex::new(live_review::Reviews::default()))
        .invoke_handler(tauri::generate_handler![
            host_status,
            emergency_stop,
            lan_status,
            check_lan_access,
            repair_lan_access,
            request_review,
            forget_devices
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Closing settings must not silently terminate a running tray host.
                // Only the explicit Quit tray action attempts revocation and exit.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "Abrir Zoomouse", true, None::<&str>)?;
            // The native watcher replaces this with the exact pending TLS ID
            // and independently derived comparison code. No renderer approval.
            let approve = MenuItem::with_id(
                app,
                "approve_native",
                "No hay teléfono pendiente",
                false,
                None::<&str>,
            )?;
            let revoke = MenuItem::with_id(
                app,
                "revoke",
                "Detener control y captura",
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Salir de Zoomouse", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &approve, &revoke, &quit])?;
            let consent_menu = menu.clone();

            TrayIconBuilder::new()
                .icon(tray_icon())
                .tooltip("Zoomouse · servidor LAN")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    if let Some(id) = event.id().as_ref().strip_prefix("live_approve_") {
                        let _ = app.state::<LiveHost>().approve_from_native_ui(id, false);
                        return;
                    }
                    if event.id() == "show" {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    } else if event.id() == "approve_native" {
                        // Native OS tray callback, never renderer-origin IPC.
                        // A local click is not an input grant.
                        let desktop = observe().unwrap_or(DesktopObservation::Unavailable);
                        let state = app.state::<LocalHost>();
                        // Poisoned state and cleanup debt cannot be approved.
                        let _ = try_approve_native(state.inner(), desktop, Instant::now());
                    } else if event.id() == "revoke" {
                        let lan_clean = app.state::<LiveHost>().revoke();
                        // Never discard a native release failure while hidden in the tray.
                        let state = app.state::<LocalHost>();
                        let cleanup_ok = try_revoke(state.inner());
                        if !cleanup_ok || !lan_clean {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    } else if event.id() == "quit" {
                        let lan_clean = app.state::<LiveHost>().revoke();
                        // A native key-release failure must not be hidden by exit.
                        let state = app.state::<LocalHost>();
                        let cleanup_ok = try_revoke(state.inner());
                        if cleanup_ok && lan_clean {
                            app.exit(0);
                        } else if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            // The UI may be hidden to tray: native desktop-loss monitoring
            // cannot depend on an IPC status request or renderer focus.
            let observer_app = app.handle().clone();
            std::thread::Builder::new()
                .name("zoomouse-desktop-guard".into())
                .spawn(move || {
                    let mut displayed_id = String::new();
                    loop {
                        std::thread::sleep(Duration::from_millis(500));
                        let desktop = observe().unwrap_or(DesktopObservation::Unavailable);
                        let state = observer_app.state::<LocalHost>();
                        match state.lock() {
                            Ok(mut host) => host.observe_desktop(desktop),
                            Err(poisoned) => {
                                // A panic invalidates all native authority even if
                                // the next desktop probe is positive.
                                let mut host = poisoned.into_inner();
                                let _ = host.stop();
                            }
                        };
                        if let Ok(status) = observer_app.state::<LiveHost>().status() {
                            if !status.approval_id.is_empty() {
                                if let Some(window) = observer_app.get_webview_window("main") {
                                    if status.approval_id != displayed_id {
                                        let _ = window.show();
                                    }
                                }
                                if let Ok(mut reviews) =
                                    observer_app.state::<Mutex<live_review::Reviews>>().lock()
                                {
                                    let _ = reviews.display(&observer_app, &status, true);
                                }
                            }
                            if status.approval_id != displayed_id {
                                let id = format!("live_approve_{}", status.approval_id);
                                let enabled = !status.approval_id.is_empty();
                                let label = if enabled {
                                    format!("Aprobar mouse, teclado y vista · {}", status.code)
                                } else {
                                    "No hay teléfono pendiente".into()
                                };
                                if let Ok(item) = MenuItem::with_id(
                                    &observer_app,
                                    id,
                                    label,
                                    enabled,
                                    None::<&str>,
                                ) {
                                    let _ = consent_menu.remove_at(1);
                                    let _ = consent_menu.insert(&item, 1);
                                }
                                displayed_id = status.approval_id;
                            }
                        }
                    }
                })?;
            Ok(())
        })
        .run(tauri::generate_context!())
}

#[cfg(test)]
mod tests {
    use super::*;
    use zoomouse_host::InputAction;

    struct FailingRelease;

    impl InputBackend for FailingRelease {
        fn dispatch(&mut self, _action: &InputAction) -> Result<(), HostError> {
            Err(HostError::Unauthorized)
        }

        fn release_all(&mut self) -> Result<(), HostError> {
            Err(HostError::CleanupFailed)
        }
    }

    #[test]
    fn local_shell_never_advertises_approval_or_a_verified_user_session() {
        let mut host = LocalHostState::new(DisabledInput);
        let status = host.status(DesktopObservation::Unavailable);
        assert_eq!(status.phase, "Denied");
        assert_eq!(status.approval_gate, APPROVAL_GATE);
        assert!(!status.input_enabled);
        assert!(!status.local_user_session_only);
        assert!(!status.discovery_enabled);
        assert!(!status.capture_enabled);
        assert_eq!(status.last_release_outcome, ReleaseOutcome::NotAttempted);
        host.stop().expect("disabled backend safely releases");
        assert_eq!(
            host.status(DesktopObservation::Unavailable).phase,
            "Revoked"
        );
        assert_eq!(
            host.status(DesktopObservation::Unavailable)
                .last_release_outcome,
            ReleaseOutcome::Confirmed
        );
    }

    #[test]
    fn observed_interactive_desktop_cannot_grant_access() {
        let host = LocalHostState::new(DisabledInput);
        let status = host.status(DesktopObservation::InteractiveDefault);
        assert_eq!(
            status.desktop_observation,
            DesktopObservation::InteractiveDefault
        );
        assert_eq!(status.phase, "Denied");
        assert!(!status.local_user_session_only);
        assert!(!status.input_enabled);
        assert_eq!(status.approval_gate, APPROVAL_GATE);
    }

    #[test]
    fn desktop_loss_revokes_without_erasing_cleanup_failure() {
        let mut host = LocalHostState::new(FailingRelease);
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(host.session.phase(), ConsentPhase::Denied);
        host.observe_desktop(DesktopObservation::Unavailable);
        assert_eq!(host.session.phase(), ConsentPhase::Revoked);
        assert_eq!(host.last_release, ReleaseOutcome::Failed);
        host.observe_desktop(DesktopObservation::Unavailable);
        assert_eq!(host.last_release, ReleaseOutcome::Failed);
        assert!(host.status(DesktopObservation::Unavailable).cleanup_failed);
    }

    #[test]
    fn native_release_failure_latches_diagnostics_and_never_restores_access() {
        let mut host = LocalHostState::new(FailingRelease);
        assert!(host.stop().is_err());
        let status = host.status(DesktopObservation::Unavailable);
        assert_eq!(status.phase, "Revoked");
        assert_eq!(status.last_release_outcome, ReleaseOutcome::Failed);
        assert!(status.cleanup_failed);
        assert!(!status.input_enabled);
    }

    #[test]
    fn unlock_retries_failed_cleanup_without_regrant_or_spamming_while_locked() {
        use std::cell::Cell;
        use std::rc::Rc;

        struct ReleaseAfterUnlock(Rc<Cell<usize>>);
        impl InputBackend for ReleaseAfterUnlock {
            fn dispatch(&mut self, _: &InputAction) -> Result<(), HostError> {
                Err(HostError::Unauthorized)
            }
            fn release_all(&mut self) -> Result<(), HostError> {
                let count = self.0.get() + 1;
                self.0.set(count);
                if count == 1 {
                    Err(HostError::CleanupFailed)
                } else {
                    Ok(())
                }
            }
        }

        let calls = Rc::new(Cell::new(0));
        let mut host = LocalHostState::new(ReleaseAfterUnlock(Rc::clone(&calls)));
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(calls.get(), 0);
        host.observe_desktop(DesktopObservation::Unavailable);
        assert_eq!(calls.get(), 1);
        assert_eq!(host.session.phase(), ConsentPhase::Revoked);
        assert!(host.status(DesktopObservation::Unavailable).cleanup_failed);
        host.observe_desktop(DesktopObservation::Unavailable);
        assert_eq!(calls.get(), 1, "locked samples must not flood release");
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(calls.get(), 2, "recovered desktop retries native release");
        assert!(
            !host
                .status(DesktopObservation::InteractiveDefault)
                .cleanup_failed
        );
        assert_eq!(host.last_release, ReleaseOutcome::Confirmed);
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(calls.get(), 2, "successful release is not repeated");
        assert_eq!(host.session.phase(), ConsentPhase::Revoked);
        assert!(
            !host
                .status(DesktopObservation::InteractiveDefault)
                .input_enabled
        );
    }

    #[test]
    fn poisoned_host_mutex_still_attempts_tray_emergency_release() {
        let host: LocalHost = Mutex::new(LocalHostState::new(DisabledInput));
        let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = host.lock().expect("initial lock");
            panic!("simulate native state panic");
        }));
        assert!(caught.is_err());
        assert!(host.is_poisoned());
        assert!(
            try_revoke(&host),
            "poison must not bypass emergency release"
        );
        let guard = match host.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        assert_eq!(guard.session.phase(), ConsentPhase::Revoked);
        assert_eq!(guard.last_release, ReleaseOutcome::Confirmed);
    }

    #[test]
    fn native_approval_on_poisoned_host_revokes_instead_of_approving() {
        let host: LocalHost = Mutex::new(LocalHostState::new(DisabledInput));
        let now = Instant::now();
        host.lock()
            .expect("initial lock")
            .native_approval
            .queue_shell_test_request(now, 1)
            .expect("fixture request");
        let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = host.lock().expect("initial lock");
            panic!("simulate native state panic");
        }));
        assert!(caught.is_err());
        assert!(!try_approve_native(
            &host,
            DesktopObservation::InteractiveDefault,
            now
        ));
        let guard = match host.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        assert_eq!(guard.session.phase(), ConsentPhase::Revoked);
        assert_eq!(guard.last_release, ReleaseOutcome::Confirmed);
        assert!(!guard.native_approval.has_pending_verified_request());
    }

    #[test]
    fn native_approval_denies_unavailable_desktop_and_release_debt() {
        let host = Mutex::new(LocalHostState::new(FailingRelease));
        let now = Instant::now();
        host.lock()
            .expect("host lock")
            .native_approval
            .queue_shell_test_request(now, 1)
            .expect("fixture request");
        assert!(!try_approve_native(
            &host,
            DesktopObservation::Unavailable,
            now
        ));
        {
            let mut guard = host.lock().expect("host lock");
            assert!(!guard.native_approval.has_pending_verified_request());
            assert_eq!(guard.last_release, ReleaseOutcome::Failed);
            guard
                .native_approval
                .queue_shell_test_request(now, 2)
                .expect("fresh fixture request");
        }
        assert!(!try_approve_native(
            &host,
            DesktopObservation::InteractiveDefault,
            now
        ));
        let guard = host.lock().expect("host lock");
        assert_eq!(guard.session.phase(), ConsentPhase::Revoked);
        assert_eq!(guard.last_release, ReleaseOutcome::Failed);
        assert!(!guard.native_approval.has_pending_verified_request());
        assert!(
            !guard
                .status(DesktopObservation::InteractiveDefault)
                .input_enabled
        );
    }

    #[test]
    fn persistent_release_failure_retries_only_on_desktop_recovery_edges() {
        use std::cell::Cell;
        use std::rc::Rc;

        struct AlwaysFails(Rc<Cell<usize>>);
        impl InputBackend for AlwaysFails {
            fn dispatch(&mut self, _: &InputAction) -> Result<(), HostError> {
                Err(HostError::Unauthorized)
            }
            fn release_all(&mut self) -> Result<(), HostError> {
                self.0.set(self.0.get() + 1);
                Err(HostError::CleanupFailed)
            }
        }

        let count = Rc::new(Cell::new(0));
        let mut host = LocalHostState::new(AlwaysFails(Rc::clone(&count)));
        host.observe_desktop(DesktopObservation::Unavailable);
        assert_eq!(count.get(), 1);
        for _ in 0..10 {
            host.observe_desktop(DesktopObservation::Unavailable);
        }
        assert_eq!(count.get(), 1);
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(count.get(), 2);
        for _ in 0..10 {
            host.observe_desktop(DesktopObservation::InteractiveDefault);
        }
        assert_eq!(count.get(), 2, "no repeated SendInput release flood");
        host.observe_desktop(DesktopObservation::Unavailable);
        host.observe_desktop(DesktopObservation::InteractiveDefault);
        assert_eq!(count.get(), 3, "new recovery edge permits another attempt");
        assert_eq!(host.session.phase(), ConsentPhase::Revoked);
        assert!(
            host.status(DesktopObservation::InteractiveDefault)
                .cleanup_failed
        );
    }
}
