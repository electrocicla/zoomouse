use crate::Key;
use std::{fmt, str::FromStr};
impl Key {
    pub fn is_modifier(self) -> bool {
        matches!(
            self,
            Self::ShiftLeft
                | Self::ShiftRight
                | Self::ControlLeft
                | Self::ControlRight
                | Self::AltLeft
                | Self::AltRight
                | Self::MetaLeft
                | Self::MetaRight
        )
    }
    pub fn extended(self) -> bool {
        matches!(
            self,
            Self::ControlRight
                | Self::AltRight
                | Self::MetaLeft
                | Self::MetaRight
                | Self::Insert
                | Self::Delete
                | Self::Home
                | Self::End
                | Self::PageUp
                | Self::PageDown
                | Self::ArrowLeft
                | Self::ArrowRight
                | Self::ArrowUp
                | Self::ArrowDown
        )
    }
}
impl FromStr for Key {
    type Err = &'static str;
    fn from_str(code: &str) -> Result<Self, Self::Err> {
        let key = match code {
            "Enter" => Self::Enter,
            "Escape" => Self::Escape,
            "Backspace" => Self::Backspace,
            "Delete" => Self::Delete,
            "Tab" => Self::Tab,
            "Space" => Self::Space,
            "Home" => Self::Home,
            "End" => Self::End,
            "PageUp" => Self::PageUp,
            "PageDown" => Self::PageDown,
            "Insert" => Self::Insert,
            "ArrowUp" => Self::ArrowUp,
            "ArrowDown" => Self::ArrowDown,
            "ArrowLeft" => Self::ArrowLeft,
            "ArrowRight" => Self::ArrowRight,
            "ShiftLeft" => Self::ShiftLeft,
            "ShiftRight" => Self::ShiftRight,
            "ControlLeft" => Self::ControlLeft,
            "ControlRight" => Self::ControlRight,
            "AltLeft" => Self::AltLeft,
            "AltRight" => Self::AltRight,
            "MetaLeft" => Self::MetaLeft,
            "MetaRight" => Self::MetaRight,
            "CapsLock" => Self::CapsLock,
            value
                if value.len() == 4
                    && value.starts_with("Key")
                    && value.as_bytes()[3].is_ascii_uppercase() =>
            {
                Self::Letter(value.as_bytes()[3])
            }
            value
                if value.len() == 6
                    && value.starts_with("Digit")
                    && value.as_bytes()[5].is_ascii_digit() =>
            {
                Self::Digit(value.as_bytes()[5] - b'0')
            }
            value => {
                let number = value
                    .strip_prefix('F')
                    .and_then(|s| s.parse::<u8>().ok())
                    .filter(|n| (1..=12).contains(n) && format!("F{n}") == value)
                    .ok_or("Tecla no admitida")?;
                Self::F(number)
            }
        };
        Ok(key)
    }
}
impl fmt::Display for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Letter(byte) => write!(f, "Key{}", char::from(*byte)),
            Self::Digit(n) => write!(f, "Digit{n}"),
            Self::F(n) => write!(f, "F{n}"),
            value => write!(f, "{value:?}"),
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowlist_round_trips_and_rejects_arbitrary_input() {
        for code in [
            "KeyA",
            "KeyZ",
            "Digit0",
            "Digit9",
            "MetaLeft",
            "ControlRight",
            "ArrowLeft",
            "F1",
            "F12",
            "CapsLock",
        ] {
            assert_eq!(code.parse::<Key>().unwrap().to_string(), code);
        }
        for code in [
            "Keya", "Keyé", "Digit10", "F0", "F01", "F13", "cmd.exe", "Power", "",
        ] {
            assert!(code.parse::<Key>().is_err());
        }
        assert!(Key::MetaLeft.extended());
        assert!(Key::ControlRight.extended());
        assert!(!Key::ControlLeft.extended());
    }
}
