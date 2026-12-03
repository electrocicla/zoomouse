use super::wire::{Button, Command, Frame};
use crate::consent::LocalDecision;
use crate::input::MouseButton;
use crate::{
    AuthenticatedPeer, ConsentPhase, DesktopContext, HostError, HostSession, InputAction,
    InputBackend,
};
use std::{
    collections::BTreeSet,
    net::{Shutdown, TcpStream},
    time::{Duration, Instant},
};
use zoomouse_capture::{
    lan_viewport::{DesktopViewport, JpegFrame},
    CaptureAuthorization, CaptureScope,
};

struct CaptureAuthority<'a, B: InputBackend> {
    host: &'a HostSession<B>,
    peer: &'a AuthenticatedPeer,
    id: &'a str,
}
impl<B: InputBackend> CaptureAuthorization for CaptureAuthority<'_, B> {
    fn permits(&self, scope: &CaptureScope) -> bool {
        scope.device_id() == self.id
            && scope.session_id() == self.id
            && scope.generation() == 1
            && desktop().is_ok_and(|context| {
                self.host
                    .consent()
                    .authorize(self.peer, &context, Instant::now())
                    .is_ok()
            })
    }
}

pub(super) fn desktop() -> Result<DesktopContext, HostError> {
    let id = zoomouse_control::interactive_session_id().ok_or(HostError::DesktopUnavailable)?;
    DesktopContext::from_local_os(format!("windows-console-{id}"), true, false)
}

pub(super) struct NativeBackend(pub zoomouse_control::WindowsHostInput);
impl InputBackend for NativeBackend {
    fn dispatch(&mut self, action: &InputAction) -> Result<(), HostError> {
        use zoomouse_control::{Action, Button, Direction};
        let command = match action {
            InputAction::PointerDelta { dx, dy } => Action::Move { dx: *dx, dy: *dy },
            InputAction::ScrollDelta { dx, dy } => Action::Scroll { dx: *dx, dy: *dy },
            InputAction::MouseButton { button, pressed } => Action::Button {
                button: match button {
                    MouseButton::Left => Button::Left,
                    MouseButton::Right => Button::Right,
                    MouseButton::Middle => Button::Middle,
                },
                direction: if *pressed {
                    Direction::Down
                } else {
                    Direction::Up
                },
            },
            InputAction::Key { code, pressed } => Action::Key {
                key: code.parse().map_err(|_| HostError::InvalidFrame)?,
                direction: if *pressed {
                    Direction::Down
                } else {
                    Direction::Up
                },
            },
            InputAction::Text(text) => Action::Text(text.clone()),
        };
        self.0
            .emit_authorized(command)
            .map_err(|_| HostError::NativeInputFailed)
    }
    fn release_all(&mut self) -> Result<(), HostError> {
        self.0.release_all().map_err(|_| HostError::CleanupFailed)
    }
}

pub(super) struct Slot<B: InputBackend> {
    pub id: String,
    pub code: String,
    pub name: String,
    pub host: HostSession<B>,
    pub deadline: Instant,
    pub device_id: String,
    pub remember_token: Option<String>,
    keys: BTreeSet<zoomouse_control::Key>,
    buttons: BTreeSet<Button>,
    peer: AuthenticatedPeer,
    sequence: u64,
    rate_start: Instant,
    events: u16,
    pub socket: Option<TcpStream>,
    capture: Option<DesktopViewport>,
    viewport: Option<(u16, u16, u8)>,
    last_frame: Option<Instant>,
    last_activity: Instant,
}

fn mouse_button(button: Button, pressed: bool) -> InputAction {
    InputAction::MouseButton {
        button: match button {
            Button::Left => MouseButton::Left,
            Button::Right => MouseButton::Right,
            Button::Middle => MouseButton::Middle,
        },
        pressed,
    }
}

impl<B: InputBackend> Slot<B> {
    pub fn new(
        id: String,
        code: String,
        name: String,
        binding: String,
        backend: B,
        desktop: &DesktopContext,
    ) -> Result<Self, HostError> {
        let peer = AuthenticatedPeer::from_verified_channel(id.clone(), id.clone(), binding)?;
        let mut host = HostSession::new(backend);
        host.begin_native_consent_request(peer.clone(), desktop, name.clone())?;
        Ok(Self {
            id,
            code,
            name,
            host,
            peer,
            sequence: 0,
            rate_start: Instant::now(),
            events: 0,
            socket: None,
            capture: None,
            viewport: None,
            last_frame: None,
            last_activity: Instant::now(),
            deadline: Instant::now() + Duration::from_secs(180),
            device_id: String::new(),
            remember_token: None,
            keys: BTreeSet::new(),
            buttons: BTreeSet::new(),
        })
    }
    pub fn approve(
        &mut self,
        id: &str,
        context: &DesktopContext,
        now: Instant,
    ) -> Result<(), HostError> {
        if self.id != id
            || now >= self.deadline
            || self.host.cleanup_failed()
            || self.host.phase() != ConsentPhase::Pending
        {
            return Err(HostError::InvalidApproval);
        }
        self.host.decide_native_consent(
            LocalDecision::Approve,
            context,
            now,
            Duration::from_secs(600),
        )?;
        self.deadline = now + Duration::from_secs(600);
        Ok(())
    }
    pub fn revoke(&mut self) -> Result<(), HostError> {
        self.capture = None;
        self.viewport = None;
        let result = self.host.revoke();
        if let Some(socket) = &self.socket {
            let _ = socket.shutdown(Shutdown::Both);
        }
        result
    }
    pub fn input(
        &mut self,
        frame: Frame,
        context: &DesktopContext,
        now: Instant,
    ) -> Result<bool, HostError> {
        if frame.version != super::wire::VERSION
            || frame.sequence
                != self
                    .sequence
                    .checked_add(1)
                    .ok_or(HostError::InvalidFrame)?
            || now >= self.deadline
        {
            return Err(HostError::InvalidFrame);
        }
        self.sequence = frame.sequence;
        if let Err(error) = self.host.consent().authorize(&self.peer, context, now) {
            if self.host.phase() == ConsentPhase::Approved {
                let _ = self.revoke();
            }
            return Err(error);
        }
        if now.duration_since(self.rate_start) >= Duration::from_secs(1) {
            self.rate_start = now;
            self.events = 0;
        }
        self.events += 1;
        if self.events > 90 {
            return Err(HostError::InvalidFrame);
        }
        self.host.renew_live_activity(&self.peer, context, now)?;
        self.deadline = now + Duration::from_secs(600);
        self.last_activity = now;
        let actions = match frame.command {
            Command::Follow { enabled } => {
                self.capture
                    .as_mut()
                    .ok_or(HostError::InvalidFrame)?
                    .follow(enabled);
                return Ok(true);
            }
            Command::PanView { dx, dy } => {
                self.capture
                    .as_mut()
                    .ok_or(HostError::InvalidFrame)?
                    .pan(dx, dy)
                    .map_err(|_| HostError::InvalidFrame)?;
                return Ok(true);
            }
            Command::Key { code, pressed } => {
                let changed = if pressed {
                    self.keys.insert(code.0)
                } else {
                    self.keys.remove(&code.0)
                };
                if !changed {
                    return Ok(true);
                }
                vec![InputAction::Key {
                    code: code.0.to_string(),
                    pressed,
                }]
            }
            Command::Text { text }
                if !text.is_empty()
                    && text.encode_utf16().count() <= 512
                    && !text
                        .chars()
                        .any(|c| c.is_control() && c != '\n' && c != '\t') =>
            {
                vec![InputAction::Text(text)]
            }
            Command::Hotkey { keys } => {
                if keys.is_empty()
                    || keys.len() > 5
                    || keys.iter().collect::<BTreeSet<_>>().len() != keys.len()
                {
                    return Err(HostError::InvalidFrame);
                }
                let (target, modifiers) = keys.split_last().ok_or(HostError::InvalidFrame)?;
                if target.0.is_modifier() || modifiers.iter().any(|key| !key.0.is_modifier()) {
                    return Err(HostError::InvalidFrame);
                }
                let temporary: Vec<_> = keys
                    .iter()
                    .filter(|key| !self.keys.contains(&key.0))
                    .collect();
                let mut actions = Vec::new();
                if self.keys.contains(&target.0) {
                    actions.push(InputAction::Key {
                        code: target.0.to_string(),
                        pressed: false,
                    });
                }
                for key in &temporary {
                    actions.push(InputAction::Key {
                        code: key.0.to_string(),
                        pressed: true,
                    });
                }
                if self.keys.contains(&target.0) {
                    actions.push(InputAction::Key {
                        code: target.0.to_string(),
                        pressed: true,
                    });
                    actions.push(InputAction::Key {
                        code: target.0.to_string(),
                        pressed: false,
                    });
                }
                for key in temporary.iter().rev() {
                    actions.push(InputAction::Key {
                        code: key.0.to_string(),
                        pressed: false,
                    });
                }
                if self.keys.contains(&target.0) {
                    actions.push(InputAction::Key {
                        code: target.0.to_string(),
                        pressed: true,
                    });
                }
                actions
            }
            Command::Button { button, pressed } => {
                let changed = if pressed {
                    self.buttons.insert(button)
                } else {
                    self.buttons.remove(&button)
                };
                if !changed {
                    return Ok(true);
                }
                vec![mouse_button(button, pressed)]
            }
            Command::DoubleClick { button } => {
                if self.buttons.contains(&button) {
                    return Ok(true);
                }
                vec![
                    mouse_button(button, true),
                    mouse_button(button, false),
                    mouse_button(button, true),
                    mouse_button(button, false),
                ]
            }
            Command::ReleaseAll => self.take_releases(),
            Command::Move { dx, dy }
                if dx.is_finite() && dy.is_finite() && dx.abs() <= 8192.0 && dy.abs() <= 8192.0 =>
            {
                vec![InputAction::PointerDelta { dx, dy }]
            }
            Command::Scroll { dx, dy }
                if dx.is_finite() && dx.abs() <= 2000.0 && dy.is_finite() && dy.abs() <= 2000.0 =>
            {
                vec![InputAction::ScrollDelta { dx, dy }]
            }
            Command::Click { button } => {
                if self.buttons.contains(&button) {
                    return Ok(true);
                }
                let button = match button {
                    Button::Left => MouseButton::Left,
                    Button::Right => MouseButton::Right,
                    Button::Middle => MouseButton::Middle,
                };
                vec![
                    InputAction::MouseButton {
                        button,
                        pressed: true,
                    },
                    InputAction::MouseButton {
                        button,
                        pressed: false,
                    },
                ]
            }
            Command::Ping => {
                // Heartbeats also verify the current consent and OS session.
                self.host.consent().authorize(&self.peer, context, now)?;
                return Ok(true);
            }
            Command::Viewport {
                width,
                height,
                zoom,
                enabled,
            } => {
                self.host.consent().authorize(&self.peer, context, now)?;
                if !(64..=720).contains(&width)
                    || !(64..=720).contains(&height)
                    || !width.is_multiple_of(2)
                    || !height.is_multiple_of(2)
                    || ![1, 2, 4].contains(&zoom)
                {
                    return Err(HostError::InvalidFrame);
                }
                self.viewport = enabled.then_some((width, height, zoom));
                return Ok(true);
            }
            Command::Disconnect => return Ok(false),
            _ => return Err(HostError::InvalidFrame),
        };
        for action in actions {
            self.host.dispatch(&self.peer, context, &action, now)?;
        }
        Ok(true)
    }
    fn take_releases(&mut self) -> Vec<InputAction> {
        let actions = self
            .keys
            .iter()
            .map(|key| InputAction::Key {
                code: key.to_string(),
                pressed: false,
            })
            .chain(
                self.buttons
                    .iter()
                    .map(|button| mouse_button(*button, false)),
            )
            .collect();
        self.keys.clear();
        self.buttons.clear();
        actions
    }
    /// Lost heartbeats must not leave keys held for the longer transport deadline.
    /// Cleanup preserves both the connection and the peer's next wire sequence.
    pub fn release_idle_inputs(
        &mut self,
        context: &DesktopContext,
        now: Instant,
    ) -> Result<(), HostError> {
        if self.host.phase() != ConsentPhase::Approved
            || now.saturating_duration_since(self.last_activity) < Duration::from_secs(5)
        {
            return Ok(());
        }
        for action in self.take_releases() {
            self.host.dispatch(&self.peer, context, &action, now)?;
        }
        Ok(())
    }
    pub fn select_capture(&mut self) -> Result<(), String> {
        let scope =
            CaptureScope::new(self.id.clone(), self.id.clone(), 1).map_err(|e| e.to_string())?;
        let authority = CaptureAuthority {
            host: &self.host,
            peer: &self.peer,
            id: &self.id,
        };
        self.capture = Some(DesktopViewport::select(&authority, scope)?);
        Ok(())
    }
    pub fn video_frame(&mut self) -> Result<Option<JpegFrame>, String> {
        let Some((width, height, zoom)) = self.viewport else {
            return Ok(None);
        };
        if self
            .last_frame
            .is_some_and(|time| time.elapsed() < Duration::from_millis(95))
        {
            return Ok(None);
        }
        let authority = CaptureAuthority {
            host: &self.host,
            peer: &self.peer,
            id: &self.id,
        };
        let capture = self.capture.as_mut().ok_or("No hay monitor autorizado")?;
        let frame = capture.frame(&authority, width, height, zoom)?;
        self.last_frame = Some(Instant::now());
        Ok(Some(frame))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DisabledInput;
    #[derive(Default)]
    struct Spy {
        dispatched: usize,
        releases: usize,
        actions: Vec<InputAction>,
    }
    impl InputBackend for Spy {
        fn dispatch(&mut self, action: &InputAction) -> Result<(), HostError> {
            self.dispatched += 1;
            self.actions.push(action.clone());
            Ok(())
        }
        fn release_all(&mut self) -> Result<(), HostError> {
            self.releases += 1;
            Ok(())
        }
    }

    #[test]
    #[ignore = "Requires tools/tls-probe installDist; exercises production Android text chunks through Rust parsing/dispatch without native key input"]
    fn android_long_text_chunks_round_trip_through_the_actual_host_input_path() {
        let java = std::path::Path::new("C:/Program Files/Android/Android Studio/jbr/bin/java.exe");
        let output = std::process::Command::new(java)
            .arg("-cp")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tools/tls-probe/build/install/zoomouse-tls-probe/lib/*"
            ))
            .arg("com.zoomouse.mobile.TlsProbeKt")
            .env("ZOOMOUSE_TEST_MODE", "text")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let id = "a".repeat(32);
        let mut slot = Slot::new(
            id.clone(),
            "AB12-CD34-EF56".into(),
            "Text probe".into(),
            id.clone(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        let start = Instant::now();
        slot.approve(&id, &context(), start).unwrap();
        for (index, line) in String::from_utf8(output.stdout)
            .map_err(|error| error.utf8_error())
            .unwrap()
            .lines()
            .enumerate()
        {
            assert!(line.len() <= super::super::wire::MAX_FRAME);
            let frame: Frame = serde_json::from_str(line).unwrap();
            slot.input(
                frame,
                &context(),
                start + Duration::from_millis(index as u64 * 250),
            )
            .unwrap();
        }
        let actual: String = slot
            .host
            .test_backend()
            .actions
            .iter()
            .map(|action| match action {
                InputAction::Text(value) => value.as_str(),
                _ => panic!("Unexpected non-text input"),
            })
            .collect();
        assert_eq!(actual, "á中🙂\ttexto\n".repeat(10000));
    }
    #[test]
    fn missing_heartbeats_release_held_inputs_without_closing_or_advancing_the_wire_sequence() {
        let id = "a".repeat(32);
        let mut slot = Slot::new(
            id.clone(),
            "AB12-CD34-EF56".into(),
            "Phone".into(),
            id.clone(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        let start = Instant::now();
        slot.approve(&id, &context(), start).unwrap();
        for (sequence, command) in [
            (
                1,
                Command::Key {
                    code: super::super::wire::KeyCode(zoomouse_control::Key::ControlLeft),
                    pressed: true,
                },
            ),
            (
                2,
                Command::Button {
                    button: Button::Left,
                    pressed: true,
                },
            ),
        ] {
            slot.input(
                Frame {
                    version: super::super::wire::VERSION,
                    sequence,
                    command,
                },
                &context(),
                start,
            )
            .unwrap();
        }
        slot.release_idle_inputs(&context(), start + Duration::from_secs(4))
            .unwrap();
        assert_eq!(slot.host.test_backend().dispatched, 2);
        slot.release_idle_inputs(&context(), start + Duration::from_secs(5))
            .unwrap();
        assert_eq!(slot.host.test_backend().dispatched, 4);
        assert!(slot.keys.is_empty() && slot.buttons.is_empty());
        assert_eq!(slot.host.phase(), ConsentPhase::Approved);
        slot.input(
            Frame {
                version: super::super::wire::VERSION,
                sequence: 3,
                command: Command::Ping,
            },
            &context(),
            start + Duration::from_secs(6),
        )
        .unwrap();
        assert_eq!(slot.host.phase(), ConsentPhase::Approved);
    }
    #[test]
    fn keyboard_chords_preserve_held_modifiers_and_release_all_inputs() {
        let id = "a".repeat(32);
        let mut slot = Slot::new(
            id.clone(),
            "AB12-CD34-EF56".into(),
            "Phone".into(),
            id.clone(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        slot.approve(&id, &context(), Instant::now()).unwrap();
        let commands = [
            Command::Key {
                code: super::super::wire::KeyCode(zoomouse_control::Key::ControlLeft),
                pressed: true,
            },
            Command::Hotkey {
                keys: vec![
                    super::super::wire::KeyCode(zoomouse_control::Key::ControlLeft),
                    super::super::wire::KeyCode(zoomouse_control::Key::Letter(b'C')),
                ],
            },
            Command::Button {
                button: Button::Left,
                pressed: true,
            },
            Command::ReleaseAll,
        ];
        for (index, command) in commands.into_iter().enumerate() {
            slot.input(
                Frame {
                    version: super::super::wire::VERSION,
                    sequence: index as u64 + 1,
                    command,
                },
                &context(),
                Instant::now(),
            )
            .unwrap();
        }
        assert!(slot.keys.is_empty() && slot.buttons.is_empty());
        let actions = &slot.host.test_backend().actions;
        assert_eq!(
            actions[0],
            InputAction::Key {
                code: "ControlLeft".into(),
                pressed: true
            }
        );
        assert_eq!(
            actions[1],
            InputAction::Key {
                code: "KeyC".into(),
                pressed: true
            }
        );
        assert_eq!(
            actions[2],
            InputAction::Key {
                code: "KeyC".into(),
                pressed: false
            }
        );
        assert_eq!(
            actions[4],
            InputAction::Key {
                code: "ControlLeft".into(),
                pressed: false
            }
        );
        assert_eq!(actions.len(), 6);
        slot.input(
            Frame {
                version: super::super::wire::VERSION,
                sequence: 5,
                command: Command::Text {
                    text: "á中🙂".into(),
                },
            },
            &context(),
            Instant::now(),
        )
        .unwrap();
        assert_eq!(
            slot.host.test_backend().actions.last(),
            Some(&InputAction::Text("á中🙂".into()))
        );
        slot.revoke().unwrap();
        assert!(slot.host.test_backend().releases > 0);
    }
    #[test]
    fn authenticated_heartbeats_keep_the_same_session_alive_beyond_ten_minutes_without_granting_after_revoke(
    ) {
        let id = "a".repeat(32);
        let mut slot = Slot::new(
            id.clone(),
            "AB12-CD34-EF56".into(),
            "Phone".into(),
            id.clone(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        let start = Instant::now();
        slot.approve(&id, &context(), start).unwrap();
        for sequence in 1..=90 {
            slot.input(
                Frame {
                    version: super::super::wire::VERSION,
                    sequence,
                    command: Command::Ping,
                },
                &context(),
                start + Duration::from_secs(sequence * 60),
            )
            .unwrap();
        }
        assert_eq!(slot.host.phase(), ConsentPhase::Approved);
        assert_eq!(slot.host.test_backend().dispatched, 0);
        assert!(slot.deadline > start + Duration::from_secs(5400));
        slot.revoke().unwrap();
        assert!(slot
            .input(
                Frame {
                    version: super::super::wire::VERSION,
                    sequence: 91,
                    command: Command::Ping
                },
                &context(),
                start + Duration::from_secs(5401)
            )
            .is_err());
        assert_eq!(slot.host.phase(), ConsentPhase::Revoked);
    }
    #[test]
    fn approval_window_allows_review_beyond_two_minutes_and_then_expires() {
        let id = "a".repeat(32);
        let now = Instant::now();
        let mut slot = Slot::new(
            id.clone(),
            "code".into(),
            "Phone".into(),
            id.clone(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        assert!(slot.deadline.duration_since(now) >= Duration::from_secs(179));
        slot.approve(&id, &context(), now + Duration::from_secs(121))
            .unwrap();
    }

    #[test]
    fn approved_mouse_click_dispatches_a_pair_and_replay_and_lock_deny() {
        let id = "0123456789abcdef0123456789abcdef";
        let mut slot = Slot::new(
            id.into(),
            "123456".into(),
            "Phone".into(),
            id.into(),
            Spy::default(),
            &context(),
        )
        .unwrap();
        slot.approve(id, &context(), Instant::now()).unwrap();
        let click = || Frame {
            version: super::super::wire::VERSION,
            sequence: 1,
            command: Command::Click {
                button: Button::Left,
            },
        };
        slot.input(click(), &context(), Instant::now()).unwrap();
        assert_eq!(slot.host.test_backend().dispatched, 2);
        assert!(slot.input(click(), &context(), Instant::now()).is_err());
        let locked = DesktopContext::from_local_os("test-console".into(), false, true).unwrap();
        assert!(slot
            .input(
                Frame {
                    version: super::super::wire::VERSION,
                    sequence: 2,
                    command: Command::Move { dx: 1.0, dy: 1.0 }
                },
                &locked,
                Instant::now()
            )
            .is_err());
        assert_eq!(slot.host.test_backend().dispatched, 2);
        assert_eq!(slot.host.phase(), ConsentPhase::Revoked);
        assert!(slot.host.test_backend().releases > 0);
    }
    fn context() -> DesktopContext {
        DesktopContext::from_local_os("test-console".into(), true, false).unwrap()
    }
    #[test]
    fn only_exact_fresh_native_selection_grants_and_revoke_is_terminal() {
        let id = "0123456789abcdef0123456789abcdef";
        let mut slot = Slot::new(
            id.into(),
            "123456".into(),
            "Phone".into(),
            "0123456789abcdef0123456789abcdef".into(),
            DisabledInput,
            &context(),
        )
        .unwrap();
        assert!(slot.approve("wrong", &context(), Instant::now()).is_err());
        assert_eq!(slot.host.phase(), ConsentPhase::Pending);
        slot.approve(id, &context(), Instant::now()).unwrap();
        assert_eq!(slot.host.phase(), ConsentPhase::Approved);
        slot.revoke().unwrap();
        assert!(slot.approve(id, &context(), Instant::now()).is_err());
    }
    #[test]
    fn pending_input_replay_and_expired_approval_are_denied() {
        let id = "0123456789abcdef0123456789abcdef";
        let mut slot = Slot::new(
            id.into(),
            "123456".into(),
            "Phone".into(),
            id.into(),
            DisabledInput,
            &context(),
        )
        .unwrap();
        let ping = || Frame {
            version: super::super::wire::VERSION,
            sequence: 1,
            command: Command::Ping,
        };
        assert!(slot.input(ping(), &context(), Instant::now()).is_err());
        slot.deadline = Instant::now();
        assert!(slot.approve(id, &context(), Instant::now()).is_err());
    }
    #[test]
    fn viewport_never_grants_consent_and_rejects_unbounded_sizes() {
        let id = "0123456789abcdef0123456789abcdef";
        let create = || {
            Slot::new(
                id.into(),
                "AB12-CD34-EF56".into(),
                "Phone".into(),
                id.into(),
                Spy::default(),
                &context(),
            )
            .unwrap()
        };
        let request = |sequence, width| Frame {
            version: super::super::wire::VERSION,
            sequence,
            command: Command::Viewport {
                width,
                height: 720,
                zoom: 2,
                enabled: true,
            },
        };
        let mut pending = create();
        assert!(pending
            .input(request(1, 404), &context(), Instant::now())
            .is_err());
        assert_eq!(pending.host.phase(), ConsentPhase::Pending);
        assert!(pending.viewport.is_none());
        let mut approved = create();
        approved.approve(id, &context(), Instant::now()).unwrap();
        assert!(approved
            .input(request(1, 65534), &context(), Instant::now())
            .is_err());
        approved
            .input(request(2, 404), &context(), Instant::now())
            .unwrap();
        assert_eq!(approved.viewport, Some((404, 720, 2)));
        assert_eq!(approved.host.test_backend().dispatched, 0);
        approved.revoke().unwrap();
        assert!(approved.viewport.is_none());
        assert!(approved.capture.is_none());
    }
    #[test]
    #[ignore = "Requires an interactive Windows primary monitor; run explicitly for native capture acceptance"]
    fn approved_primary_crop_produces_bounded_jpeg() {
        let context = desktop().expect("Interactive Windows desktop required");
        let id = "0123456789abcdef0123456789abcdef";
        let mut slot = Slot::new(
            id.into(),
            "AB12-CD34-EF56".into(),
            "Local test".into(),
            id.into(),
            Spy::default(),
            &context,
        )
        .unwrap();
        assert!(slot.select_capture().is_err());
        slot.approve(id, &context, Instant::now()).unwrap();
        slot.select_capture().unwrap();
        slot.input(
            Frame {
                version: super::super::wire::VERSION,
                sequence: 1,
                command: Command::Viewport {
                    width: 404,
                    height: 720,
                    zoom: 2,
                    enabled: true,
                },
            },
            &context,
            Instant::now(),
        )
        .unwrap();
        let frame = slot.video_frame().unwrap().unwrap();
        assert_eq!((frame.width, frame.height), (404, 720));
        assert!(
            frame.bytes.len() > 100
                && frame.bytes.len() <= zoomouse_capture::lan_viewport::MAX_JPEG
        );
        assert_eq!(&frame.bytes[..2], &[0xff, 0xd8]);
        assert_eq!(&frame.bytes[frame.bytes.len() - 2..], &[0xff, 0xd9]);
        assert_eq!(slot.host.test_backend().dispatched, 0);
        slot.revoke().unwrap();
        assert!(slot.video_frame().unwrap().is_none());
    }
}
