//! Input policy and trusted Windows host sink. Native SendInput is only used
//! after the live host authorizes each event through HostSession.
#[allow(dead_code)]
mod executor;
mod keys;
#[cfg(windows)]
#[allow(dead_code)]
mod native;
pub mod policy;
pub use policy::{Action, Button, Direction, InputFrame, InputPolicy, Key, Reject, SessionState};

#[cfg(windows)]
mod adapters;
#[cfg(windows)]
mod host_input;
#[cfg(windows)]
pub use adapters::{lan_addresses, LanAddress};
#[cfg(windows)]
pub use host_input::{interactive_session_id, WindowsHostInput};
#[cfg(windows)]
pub mod protected_data;
