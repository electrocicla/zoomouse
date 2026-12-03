//! Native review only: IPC can display this dialog, never choose its decision.
use crate::desktop_observer::{observe, DesktopObservation};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{AppHandle, Manager};
use zoomouse_host::live::{LiveHost, LiveStatus};

#[derive(Clone)]
struct Request {
    id: String,
    code: String,
    phone: String,
}
impl Request {
    fn from_status(status: &LiveStatus) -> Option<Self> {
        let code_valid = status.code.len() == 14
            && status.code.bytes().enumerate().all(|(index, byte)| {
                if index == 4 || index == 9 {
                    byte == b'-'
                } else {
                    byte.is_ascii_digit() || (b'A'..=b'F').contains(&byte)
                }
            });
        (status.available
            && status.phase == "pending"
            && status.approval_id.len() == 32
            && status
                .approval_id
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
            && code_valid)
            .then(|| Self {
                id: status.approval_id.clone(),
                code: status.code.clone(),
                phone: status.phone.clone(),
            })
    }
    fn matches(&self, status: &LiveStatus) -> bool {
        status.available
            && status.phase == "pending"
            && status.approval_id == self.id
            && status.code == self.code
    }
}
struct Active(Arc<AtomicBool>);
impl Drop for Active {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Default)]
pub(crate) struct Reviews {
    shown: Option<String>,
    active: Arc<AtomicBool>,
}
impl Reviews {
    pub fn display(
        &mut self,
        app: &AppHandle,
        status: &LiveStatus,
        automatic: bool,
    ) -> Result<(), String> {
        let request = Request::from_status(status)
            .ok_or("No hay una solicitud pendiente. Vuelve a conectar desde Android.")?;
        if automatic && self.shown.as_ref() == Some(&request.id) {
            return Ok(());
        }
        if self
            .active
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Ok(());
        }
        let active = Active(Arc::clone(&self.active));
        let app = app.clone();
        let id = request.id.clone();
        std::thread::Builder::new()
            .name("zoomouse-native-review".into())
            .spawn(move || {
                let _active = active;
                let current = || {
                    observe() == Ok(DesktopObservation::InteractiveDefault)
                        && app
                            .state::<LiveHost>()
                            .status()
                            .is_ok_and(|status| request.matches(&status))
                };
                let owner = native::owner(&app);
                match native::show(&request, &current, owner) {
                    Ok(Decision::Approve { remember }) => {
                        let _ = app
                            .state::<LiveHost>()
                            .approve_from_native_ui(&request.id, remember);
                    }
                    Ok(Decision::Reject) => {
                        let _ = app.state::<LiveHost>().reject_from_native_ui(&request.id);
                    }
                    Ok(Decision::Expired) => {}
                    Err(_) => app
                        .state::<LiveHost>()
                        .report_native_review_failure(&request.id),
                }
            })
            .map_err(|error| error.to_string())?;
        self.shown = Some(id);
        Ok(())
    }
}
#[derive(Debug, PartialEq, Eq)]
enum Decision {
    Approve { remember: bool },
    Reject,
    Expired,
}

#[cfg(not(windows))]
mod native {
    use super::*;
    pub(super) fn owner(_: &AppHandle) -> isize {
        0
    }
    pub(super) fn show(_: &Request, _: &dyn Fn() -> bool, _: isize) -> Result<Decision, String> {
        Err("Native review requires Windows".into())
    }
}

// The only unsafe boundary is the synchronous Win32 dialog and its callback.
// All UTF-16 buffers and callback state outlive TaskDialogIndirect. No remote
// payload is interpreted as markup or a decision. Windows owns both buttons.
#[cfg(windows)]
#[allow(unsafe_code)]
mod native {
    use super::{Decision, Request};
    use std::{
        cell::Cell,
        panic::{catch_unwind, AssertUnwindSafe},
    };
    use windows_sys::Win32::{
        Foundation::{FreeLibrary, HMODULE, HWND, LPARAM, WPARAM},
        System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
        UI::{
            Controls::*,
            WindowsAndMessaging::{PostMessageW, IDCANCEL},
        },
    };
    const APPROVE: i32 = 100;
    pub(super) fn owner(app: &tauri::AppHandle) -> isize {
        use tauri::Manager;
        app.get_webview_window("main")
            .and_then(|window| window.hwnd().ok())
            .map_or(0, |handle| handle.0 as isize)
    }
    struct Library(HMODULE);
    impl Drop for Library {
        fn drop(&mut self) {
            unsafe {
                FreeLibrary(self.0);
            }
        }
    }
    type TaskDialog =
        unsafe extern "system" fn(*const TASKDIALOGCONFIG, *mut i32, *mut i32, *mut i32) -> i32;

    // Cargo's unit-test harness does not carry Tauri's application manifest.
    // Reproduce the shipped EXE's v6 activation context on this test thread.
    #[cfg(test)]
    fn test_context() -> Result<impl Drop, String> {
        use windows_sys::Win32::{
            Foundation::{HANDLE, INVALID_HANDLE_VALUE},
            System::ApplicationInstallationAndServicing::*,
        };
        struct Context {
            handle: HANDLE,
            cookie: usize,
        }
        impl Drop for Context {
            fn drop(&mut self) {
                unsafe {
                    DeactivateActCtx(0, self.cookie);
                    ReleaseActCtx(self.handle);
                }
            }
        }
        let source = wide(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/native-review-test.manifest"
        ));
        let config = ACTCTXW {
            cbSize: std::mem::size_of::<ACTCTXW>() as u32,
            lpSource: source.as_ptr(),
            ..Default::default()
        };
        let handle = unsafe { CreateActCtxW(&config) };
        if handle == INVALID_HANDLE_VALUE {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut cookie = 0;
        if unsafe { ActivateActCtx(handle, &mut cookie) } == 0 {
            unsafe {
                ReleaseActCtx(handle);
            }
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(Context { handle, cookie })
    }
    struct Callback<'a> {
        current: &'a dyn Fn() -> bool,
        expired: Cell<bool>,
    }
    unsafe extern "system" fn callback(
        hwnd: HWND,
        message: u32,
        _: WPARAM,
        _: LPARAM,
        data: isize,
    ) -> i32 {
        // SAFETY: data points to Callback on show()'s stack until the dialog returns.
        let state = unsafe { &*(data as *const Callback<'_>) };
        if message == TDN_CREATED as u32 || message == TDN_TIMER as u32 {
            let current = catch_unwind(AssertUnwindSafe(state.current)).unwrap_or(false);
            if !current {
                state.expired.set(true);
                // Posting cancellation avoids reentering the callback.
                unsafe {
                    PostMessageW(hwnd, TDM_CLICK_BUTTON as u32, IDCANCEL as usize, 0);
                }
            }
        }
        0
    }
    fn wide(value: &str) -> Vec<u16> {
        value
            .encode_utf16()
            .filter(|unit| *unit != 0)
            .chain([0])
            .collect()
    }
    pub(super) fn show(
        request: &Request,
        current: &dyn Fn() -> bool,
        owner: isize,
    ) -> Result<Decision, String> {
        if !current() {
            return Ok(Decision::Expired);
        }
        #[cfg(test)]
        let _context = test_context()?;
        // Resolve under the active v6 context. A missing optional UI entry point
        // must report a review error, never prevent the entire EXE from starting.
        let dll = wide("comctl32.dll");
        let module = unsafe {
            LoadLibraryExW(
                dll.as_ptr(),
                std::ptr::null_mut(),
                LOAD_LIBRARY_SEARCH_SYSTEM32,
            )
        };
        if module.is_null() {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let _library = Library(module);
        let entry = unsafe { GetProcAddress(module, c"TaskDialogIndirect".as_ptr().cast()) }
            .ok_or("TaskDialogIndirect unavailable")?;
        // SAFETY: this exact documented export has the TaskDialog ABI above;
        // Library retains its module until after the synchronous call returns.
        let task_dialog = unsafe {
            std::mem::transmute::<unsafe extern "system" fn() -> isize, TaskDialog>(entry)
        };
        let title = wide("Zoomouse · Aprobar conexión");
        let instruction = wide(&format!("Compara el código con Android\n{}", request.code));
        let content = wide(&format!("Teléfono: {}\n\nDispones de 3 minutos. Aprueba solo si ves este código en tu teléfono. Se permitirá controlar mouse y teclado (incluidos atajos de Windows) y ver el recorte de todas las pantallas conectadas mientras la conexión esté activa y Windows permanezca desbloqueado.\n\nRecordar permite reconectar con este teléfono autenticado sin repetir la aprobación. Puedes olvidar los teléfonos desde Zoomouse. Si no reconoces la solicitud, pulsa Rechazar.", request.phone));
        let approve = wide("Aprobar mouse, teclado y vista");
        let reject = wide("Rechazar");
        let remember = wide("Recordar este teléfono y permitir reconexión automática");
        let buttons = [
            TASKDIALOG_BUTTON {
                nButtonID: APPROVE,
                pszButtonText: approve.as_ptr(),
            },
            TASKDIALOG_BUTTON {
                nButtonID: IDCANCEL,
                pszButtonText: reject.as_ptr(),
            },
        ];
        let state = Callback {
            current,
            expired: Cell::new(false),
        };
        let config = TASKDIALOGCONFIG {
            cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
            hwndParent: owner as HWND,
            dwFlags: TDF_ALLOW_DIALOG_CANCELLATION
                | TDF_CALLBACK_TIMER
                | TDF_POSITION_RELATIVE_TO_WINDOW
                | TDF_VERIFICATION_FLAG_CHECKED,
            pszVerificationText: remember.as_ptr(),
            pszWindowTitle: title.as_ptr(),
            pszMainInstruction: instruction.as_ptr(),
            pszContent: content.as_ptr(),
            cButtons: buttons.len() as u32,
            pButtons: buttons.as_ptr(),
            nDefaultButton: IDCANCEL,
            pfCallback: Some(callback),
            lpCallbackData: (&state as *const Callback<'_>) as isize,
            cxWidth: 320,
            ..Default::default()
        };
        let mut button = IDCANCEL;
        let mut remembered = 0;
        // SAFETY: the dialog is synchronous; every pointer refers to live local storage.
        let result =
            unsafe { task_dialog(&config, &mut button, std::ptr::null_mut(), &mut remembered) };
        if result < 0 {
            return Err(format!("TaskDialogIndirect: {result:#x}"));
        }
        if state.expired.get() || !current() {
            return Ok(Decision::Expired);
        }
        Ok(if button == APPROVE {
            Decision::Approve {
                remember: remembered != 0,
            }
        } else {
            Decision::Reject
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn status() -> LiveStatus {
        LiveStatus {
            available: true,
            discovery: true,
            address: String::new(),
            ip: String::new(),
            port: 53337,
            discovery_error: None,
            phase: "pending".into(),
            phone: "Android".into(),
            approval_id: "a".repeat(32),
            code: "AB12-CD34-EF56".into(),
            error: None,
        }
    }
    #[test]
    fn review_is_bound_to_one_pending_request_and_comparison() {
        let mut status = status();
        let request = Request::from_status(&status).unwrap();
        assert!(request.matches(&status));
        status.approval_id = "b".repeat(32);
        assert!(!request.matches(&status));
        status.approval_id = request.id.clone();
        status.code = "FFFF-FFFF-FFFF".into();
        assert!(!request.matches(&status));
        status.code = request.code.clone();
        status.phase = "revoked".into();
        assert!(!request.matches(&status));
        status.phase = "pending".into();
        status.available = false;
        assert!(!request.matches(&status));
    }
    #[test]
    fn invalid_or_non_pending_snapshots_never_open_a_review() {
        for phase in ["idle", "approved", "revoked", "offline"] {
            let mut value = status();
            value.phase = phase.into();
            assert!(Request::from_status(&value).is_none());
        }
        let mut value = status();
        value.approval_id.clear();
        assert!(Request::from_status(&value).is_none());
        let mut value = status();
        value.code = "<script>".into();
        assert!(Request::from_status(&value).is_none());
    }
    #[test]
    fn active_guard_releases_on_every_exit_path() {
        let active = Arc::new(AtomicBool::new(true));
        {
            let _guard = Active(Arc::clone(&active));
            assert!(active.load(Ordering::Acquire));
        }
        assert!(!active.load(Ordering::Acquire));
    }
    #[cfg(windows)]
    #[test]
    #[ignore = "Displays an ungrantable native dialog for two seconds, then automatically expires"]
    fn native_dialog_cancels_on_request_expiry() {
        let request = Request::from_status(&status()).unwrap();
        let started = std::time::Instant::now();
        assert_eq!(
            native::show(
                &request,
                &|| started.elapsed() < std::time::Duration::from_secs(2),
                0
            )
            .unwrap(),
            Decision::Expired
        );
    }
}
