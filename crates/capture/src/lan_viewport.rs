//! Bounded JPEG fallback for the first LAN release. Only the approved primary
//! monitor crop is read back, never a full desktop buffer. WGC/H264 is separate.
mod gdi;

use crate::{authority::ensure, CaptureAuthorization, CaptureScope};
use zoomouse_viewport::{Point, Settings, Size, SourceGeometry, Topology, Viewport};

pub const MAX_JPEG: usize = 512 * 1024;

pub struct JpegFrame {
    pub bytes: Vec<u8>,
    pub width: u16,
    pub height: u16,
    pub cursor_x: Option<f64>,
    pub cursor_y: Option<f64>,
}

/// Constructed only by the trusted host after native consent. Its fixed source
/// and scope cannot be changed by a phone's viewport-size request.
pub struct PrimaryViewport {
    source: SourceGeometry,
    session: u32,
    scope: CaptureScope,
    viewport: Viewport,
}
impl PrimaryViewport {
    pub fn select(
        authority: &impl CaptureAuthorization,
        scope: CaptureScope,
    ) -> Result<Self, String> {
        ensure(authority, &scope).map_err(|error| error.to_string())?;
        let session =
            zoomouse_control::interactive_session_id().ok_or("Escritorio no disponible")?;
        let source = gdi::primary()?;
        Ok(Self {
            source,
            session,
            scope,
            viewport: Viewport::default(),
        })
    }
    pub fn frame(
        &mut self,
        authority: &impl CaptureAuthorization,
        width: u16,
        height: u16,
        zoom: u8,
    ) -> Result<JpegFrame, String> {
        ensure(authority, &self.scope).map_err(|error| error.to_string())?;
        self.require_source()?;
        if !(64..=720).contains(&width)
            || !(64..=720).contains(&height)
            || !width.is_multiple_of(2)
            || !height.is_multiple_of(2)
            || ![1, 2, 4].contains(&zoom)
        {
            return Err("Viewport inválido".into());
        }
        let cursor = gdi::cursor()?;
        let topology = Topology::new(vec![self.source]).map_err(|error| error.to_string())?;
        let output =
            Size::output(width.into(), height.into()).map_err(|error| error.to_string())?;
        let settings =
            Settings::new(true, true, true, zoom.into(), 0.0).map_err(|error| error.to_string())?;
        let projection = self
            .viewport
            .step(
                &topology,
                self.source.id(),
                output,
                settings,
                Some(cursor),
                100.0,
            )
            .map_err(|error| error.to_string())?
            .ok_or("Viewport desactivado")?;
        let pixels = gdi::crop(self.source, projection.crop, output)?;
        // Recheck after native readback and before any pixels leave this crate.
        self.require_source()?;
        ensure(authority, &self.scope).map_err(|error| error.to_string())?;
        let mut bytes = Vec::new();
        jpeg_encoder::Encoder::new(&mut bytes, 65)
            .encode(&pixels, width, height, jpeg_encoder::ColorType::Bgra)
            .map_err(|error| error.to_string())?;
        if bytes.len() > MAX_JPEG {
            return Err("Fotograma demasiado grande".into());
        }
        let point: Option<Point> = projection
            .physical_to_output(cursor)
            .map_err(|error| error.to_string())?;
        Ok(JpegFrame {
            bytes,
            width,
            height,
            cursor_x: point.map(|p| p.x),
            cursor_y: point.map(|p| p.y),
        })
    }
    fn require_source(&self) -> Result<(), String> {
        if zoomouse_control::interactive_session_id() != Some(self.session)
            || gdi::primary()? != self.source
        {
            return Err("El escritorio o monitor autorizado cambió".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn denied_scope_cannot_select_a_monitor_or_allocate_pixels() {
        let scope = CaptureScope::new("phone".into(), "0123456789abcdef0123456789abcdef".into(), 1)
            .unwrap();
        assert!(PrimaryViewport::select(&crate::DenyAll, scope).is_err());
    }
}
