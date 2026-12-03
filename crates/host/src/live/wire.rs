use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};

pub const MAX_FRAME: usize = 4096;
pub const VERSION: u8 = 4;

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Hello {
    pub version: u8,
    pub name: String,
    pub device_id: String,
    pub proof: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Candidate<'a> {
    pub version: u8,
    pub phase: &'static str,
    pub host_id: &'a str,
}
#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Authentication {
    pub host_id: String,
    pub trusted: bool,
    pub server_proof: Option<String>,
    pub remember_token: Option<String>,
    pub approval_seconds: u16,
}

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub(super) struct Frame {
    pub version: u8,
    pub sequence: u64,
    pub command: Command,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Command {
    Key {
        code: KeyCode,
        pressed: bool,
    },
    Text {
        text: String,
    },
    Hotkey {
        keys: Vec<KeyCode>,
    },
    Button {
        button: Button,
        pressed: bool,
    },
    DoubleClick {
        button: Button,
    },
    ReleaseAll,
    Follow {
        enabled: bool,
    },
    PanView {
        dx: f64,
        dy: f64,
    },
    Move {
        dx: f64,
        dy: f64,
    },
    Scroll {
        #[serde(default)]
        dx: f64,
        dy: f64,
    },
    Click {
        button: Button,
    },
    Ping,
    Viewport {
        width: u16,
        height: u16,
        zoom: u8,
        enabled: bool,
    },
    Disconnect,
}

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub(super) enum Button {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct KeyCode(pub zoomouse_control::Key);
impl<'de> Deserialize<'de> for KeyCode {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer)?
            .parse::<zoomouse_control::Key>()
            .map(Self)
            .map_err(serde::de::Error::custom)
    }
}

#[derive(Serialize)]
pub(super) struct Reply<'a> {
    pub version: u8,
    pub phase: &'a str,
    pub id: &'a str,
    pub code: &'a str,
    #[serde(flatten)]
    pub video: Video,
    #[serde(flatten)]
    pub authentication: Authentication,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Video {
    pub frame_length: usize,
    pub width: u16,
    pub height: u16,
    pub cursor_x: Option<f64>,
    pub cursor_y: Option<f64>,
}

pub(super) fn read<T: serde::de::DeserializeOwned>(stream: &mut impl Read) -> io::Result<T> {
    let mut prefix = [0; 2];
    stream.read_exact(&mut prefix)?;
    let size = usize::from(u16::from_be_bytes(prefix));
    if size == 0 || size > MAX_FRAME {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Frame size rejected",
        ));
    }
    let mut body = vec![0; size];
    stream.read_exact(&mut body)?;
    serde_json::from_slice(&body)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "Invalid v4 frame"))
}

pub(super) fn write(stream: &mut impl Write, reply: &impl Serialize) -> io::Result<()> {
    let body = serde_json::to_vec(reply)?;
    stream.write_all(&(body.len() as u16).to_be_bytes())?;
    stream.write_all(&body)?;
    stream.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn encoded(body: &[u8]) -> Vec<u8> {
        [&(body.len() as u16).to_be_bytes()[..], body].concat()
    }
    #[test]
    fn rejects_extra_fields_bad_commands_and_truncated_frames() {
        assert!(read::<Hello>(
            &mut encoded(br#"{"version":4,"name":"phone","deviceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","approve":true}"#).as_slice()
        )
        .is_err());
        assert!(read::<Frame>(
            &mut encoded(br#"{"version":4,"sequence":1,"command":{"kind":"shell"}}"#).as_slice()
        )
        .is_err());
        assert!(read::<Hello>(&mut [0u8, 9, 1].as_slice()).is_err());
        assert_eq!(
            read::<Hello>(&mut [16u8, 1].as_slice()).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }
    #[test]
    fn accepts_bounded_mouse_command() {
        let frame = read::<Frame>(
            &mut encoded(br#"{"version":4,"sequence":1,"command":{"kind":"move","dx":2,"dy":-1}}"#)
                .as_slice(),
        )
        .unwrap();
        assert_eq!(frame.sequence, 1);
        assert!(matches!(frame.command, Command::Move { .. }));
    }
}
