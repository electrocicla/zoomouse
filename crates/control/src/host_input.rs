//! Trusted host adapter. Network/UI code must authorize through HostSession
//! before calling this sink; native desktop checks also run inside every emit.
use crate::executor::Executor;
use crate::native::{observed_session_id, NativeInput};
use crate::{Action, InputFrame};
use std::time::Instant;

pub fn interactive_session_id() -> Option<u32> {
    observed_session_id()
}

pub struct WindowsHostInput {
    executor: Executor<NativeInput>,
    session: String,
    sequence: u64,
    started: Instant,
}

impl WindowsHostInput {
    pub fn new(session: String) -> Self {
        Self {
            executor: Executor::new(NativeInput::default(), session.clone()),
            session,
            sequence: 0,
            started: Instant::now(),
        }
    }

    pub fn emit_authorized(&mut self, action: Action) -> Result<(), String> {
        self.sequence = self
            .sequence
            .checked_add(1)
            .ok_or("Input sequence exhausted")?;
        let now = self.started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64;
        self.executor
            .dispatch_authorized(
                &InputFrame {
                    session_id: self.session.clone(),
                    sequence: self.sequence,
                    timestamp_ms: now,
                    encoded_bytes: 128,
                    action,
                },
                now,
            )
            .map_err(|error| format!("{error:?}"))
    }

    pub fn release_all(&mut self) -> Result<(), String> {
        self.executor.revoke().map_err(|error| format!("{error:?}"))
    }
}
