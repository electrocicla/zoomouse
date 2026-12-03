use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};

pub const MAX_FRAME: usize = 1024;
pub const VERSION: u8 = 3;

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub(super) struct Hello {
    pub version: u8,
    pub name: String,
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
    Move {
        dx: f64,
        dy: f64,
    },
    Scroll {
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

#[derive(Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub(super) enum Button {
    Left,
    Right,
}

#[derive(Serialize)]
pub(super) struct Reply<'a> {
    pub version: u8,
    pub phase: &'a str,
    pub id: &'a str,
    pub code: &'a str,
    #[serde(flatten)]
    pub video: Video,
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
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "Invalid v3 frame"))
}

pub(super) fn write(stream: &mut impl Write, reply: &Reply<'_>) -> io::Result<()> {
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
            &mut encoded(br#"{"version":3,"name":"phone","approve":true}"#).as_slice()
        )
        .is_err());
        assert!(read::<Frame>(
            &mut encoded(br#"{"version":3,"sequence":1,"command":{"kind":"shell"}}"#).as_slice()
        )
        .is_err());
        assert!(read::<Hello>(&mut [0u8, 9, 1].as_slice()).is_err());
        assert!(read::<Hello>(&mut [4u8, 1].as_slice()).is_err());
    }
    #[test]
    fn accepts_bounded_mouse_command() {
        let frame = read::<Frame>(
            &mut encoded(br#"{"version":3,"sequence":1,"command":{"kind":"move","dx":2,"dy":-1}}"#)
                .as_slice(),
        )
        .unwrap();
        assert_eq!(frame.sequence, 1);
        assert!(matches!(frame.command, Command::Move { .. }));
    }
}
