//! Bounded JPEG fallback. Follows the physical cursor across the approved display
//! set, reading one monitor crop at a time, never a full desktop buffer.
mod gdi;
mod monitors;

use crate::{authority::ensure, CaptureAuthorization, CaptureScope};
use zoomouse_viewport::{Point, Settings, Size, Viewport};

pub const MAX_JPEG: usize = 512 * 1024;

pub struct JpegFrame {
    pub bytes: Vec<u8>,
    pub width: u16,
    pub height: u16,
    pub cursor_x: Option<f64>,
    pub cursor_y: Option<f64>,
}

/// Constructed by the host after consent for the connected display set. Remote
/// viewport requests cannot introduce a source outside that native snapshot.
pub struct DesktopViewport {
    monitors: monitors::Monitors,
    session: u32,
    scope: CaptureScope,
    viewport: Viewport,
    navigation: zoomouse_viewport::navigation::Navigation,
}
impl DesktopViewport {
    pub fn select(
        authority: &impl CaptureAuthorization,
        scope: CaptureScope,
    ) -> Result<Self, String> {
        ensure(authority, &scope).map_err(|error| error.to_string())?;
        let session =
            zoomouse_control::interactive_session_id().ok_or("Escritorio no disponible")?;
        let monitors = monitors::Monitors::new(gdi::monitors()?, gdi::cursor()?)
            .map_err(|error| error.to_string())?;
        Ok(Self {
            monitors,
            session,
            scope,
            viewport: Viewport::default(),
            navigation: zoomouse_viewport::navigation::Navigation::default(),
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
        let source = self
            .monitors
            .track(cursor, self.navigation.is_following())
            .map_err(|error| error.to_string())?;
        let output =
            Size::output(width.into(), height.into()).map_err(|error| error.to_string())?;
        let settings = live_settings(zoom).map_err(|error| error.to_string())?;
        let focus = match self.navigation.target() {
            Some(point) => source.desktop_point(point).map_err(|e| e.to_string())?,
            None => Some(cursor),
        };
        let projection = self
            .viewport
            .step(
                self.monitors.topology(),
                source.id(),
                output,
                settings,
                focus,
                100.0,
            )
            .map_err(|error| error.to_string())?
            .ok_or("Viewport desactivado")?;
        self.navigation.record(projection.crop);
        let pixels = gdi::crop(source, projection.crop, output)?;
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
            || !self.monitors.matches(&gdi::monitors()?)
        {
            return Err(
                "El escritorio o la configuración de pantallas cambió; vuelve a conectar".into(),
            );
        }
        Ok(())
    }
    pub fn follow(&mut self, enabled: bool) {
        self.navigation.follow(enabled);
    }
    pub fn pan(&mut self, dx: f64, dy: f64) -> Result<(), String> {
        self.navigation
            .pan(dx, dy, self.monitors.selected().frame())
            .map_err(|e| e.to_string())
    }
}
fn live_settings(zoom: u8) -> Result<Settings, zoomouse_viewport::GeometryError> {
    Settings::new(true, true, true, zoom.into(), 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Reads a bounded native crop from each connected display; requires interactive Windows"]
    fn native_crops_every_connected_display_without_moving_the_cursor() {
        assert!(zoomouse_control::interactive_session_id().is_some());
        let sources = gdi::monitors().unwrap();
        let mut monitors =
            monitors::Monitors::new(sources.clone(), gdi::cursor().unwrap()).unwrap();
        let mut viewport = Viewport::default();
        let output = Size::output(400, 600).unwrap();
        println!("Connected displays: {}", sources.len());
        for source in sources {
            let bounds = source.desktop();
            let center = Point {
                x: f64::from(bounds.left) + f64::from(bounds.width) / 2.0,
                y: f64::from(bounds.top) + f64::from(bounds.height) / 2.0,
            };
            assert_eq!(monitors.track(center, true).unwrap(), source);
            let projection = viewport
                .step(
                    monitors.topology(),
                    source.id(),
                    output,
                    live_settings(2).unwrap(),
                    Some(center),
                    100.0,
                )
                .unwrap()
                .unwrap();
            let pixels = gdi::crop(source, projection.crop, output).unwrap();
            assert_eq!(pixels.len(), 400 * 600 * 4);
            let mut jpeg = Vec::new();
            jpeg_encoder::Encoder::new(&mut jpeg, 65)
                .encode(&pixels, 400, 600, jpeg_encoder::ColorType::Bgra)
                .unwrap();
            assert!(jpeg.len() > 100 && jpeg.len() <= MAX_JPEG);
            assert_eq!(&jpeg[..2], &[0xff, 0xd8]);
            println!(
                "Verified display {}: {}x{} at ({}, {})",
                source.id(),
                bounds.width,
                bounds.height,
                bounds.left,
                bounds.top
            );
        }
    }
    #[test]
    fn denied_scope_cannot_select_a_monitor_or_allocate_pixels() {
        let scope = CaptureScope::new("phone".into(), "0123456789abcdef0123456789abcdef".into(), 1)
            .unwrap();
        assert!(DesktopViewport::select(&crate::DenyAll, scope).is_err());
    }
    #[test]
    fn live_projection_tracks_new_cursor_position_without_lag() {
        use zoomouse_viewport::{PhysicalRect, Rotation, SourceGeometry, Topology};
        let source = SourceGeometry::new(
            1,
            1,
            PhysicalRect::new(0, 0, 1920, 1080).unwrap(),
            Size::source(1920, 1080).unwrap(),
            1.0,
            1.0,
            Rotation::Unrotated,
        )
        .unwrap();
        let topology = Topology::new(vec![source]).unwrap();
        let output = Size::output(400, 600).unwrap();
        let mut viewport = Viewport::default();
        let first = viewport
            .step(
                &topology,
                1,
                output,
                live_settings(2).unwrap(),
                Some(Point { x: 400.0, y: 350.0 }),
                100.0,
            )
            .unwrap()
            .unwrap();
        let cursor = Point { x: 900.0, y: 600.0 };
        let second = viewport
            .step(
                &topology,
                1,
                output,
                live_settings(2).unwrap(),
                Some(cursor),
                100.0,
            )
            .unwrap()
            .unwrap();
        assert!(second.crop.left > first.crop.left);
        let mapped = second.physical_to_output(cursor).unwrap().unwrap();
        assert!((mapped.x - 200.0).abs() < 2.0 && (mapped.y - 300.0).abs() < 2.0);
    }
}
