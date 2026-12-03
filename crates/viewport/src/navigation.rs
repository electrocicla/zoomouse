//! Navigation changes the focus only, never the identity or bounds of a source.
use crate::{Crop, GeometryError, Point, Size};
#[derive(Default)]
pub struct Navigation {
    manual_mode: bool,
    manual: Option<Point>,
    last: Option<Crop>,
}
impl Navigation {
    pub fn is_following(&self) -> bool {
        !self.manual_mode
    }
    pub fn follow(&mut self, enabled: bool) {
        self.manual_mode = !enabled;
        self.manual = if enabled { None } else { self.last.map(center) };
    }
    pub fn target(&self) -> Option<Point> {
        self.manual
    }
    pub fn record(&mut self, crop: Crop) {
        let resized = self
            .last
            .is_some_and(|previous| previous.width != crop.width || previous.height != crop.height);
        self.last = Some(crop);
        if self.manual_mode && (self.manual.is_none() || resized) {
            self.manual = Some(center(crop));
        }
    }
    pub fn pan(&mut self, dx: f64, dy: f64, source: Size) -> Result<(), GeometryError> {
        if !dx.is_finite() || !dy.is_finite() {
            return Err(GeometryError::NonFinite);
        }
        if dx.abs() > 2.0 || dy.abs() > 2.0 {
            return Err(GeometryError::InvalidSettings);
        }
        let crop = self.last.ok_or(GeometryError::InvalidSettings)?;
        if crop.width > source.width || crop.height > source.height {
            return Err(GeometryError::OutsideSource);
        }
        let previous = self.manual.unwrap_or_else(|| center(crop));
        self.manual_mode = true;
        let half_x = f64::from(crop.width) / 2.0;
        let half_y = f64::from(crop.height) / 2.0;
        self.manual = Some(Point::new(
            (previous.x + dx * f64::from(crop.width))
                .clamp(half_x, f64::from(source.width) - half_x),
            (previous.y + dy * f64::from(crop.height))
                .clamp(half_y, f64::from(source.height) - half_y),
        )?);
        Ok(())
    }
}
fn center(crop: Crop) -> Point {
    Point {
        x: f64::from(crop.left) + f64::from(crop.width) / 2.0,
        y: f64::from(crop.top) + f64::from(crop.height) / 2.0,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manual_pan_clamps_without_overscroll_and_follow_restores() {
        let mut nav = Navigation::default();
        assert!(nav.target().is_none());
        nav.record(Crop {
            left: 200,
            top: 100,
            width: 400,
            height: 300,
        });
        nav.pan(0.5, 0.5, Size::source(1920, 1080).unwrap())
            .unwrap();
        assert_eq!(nav.target(), Some(Point { x: 600.0, y: 400.0 }));
        for _ in 0..10 {
            nav.pan(-2.0, -2.0, Size::source(1920, 1080).unwrap())
                .unwrap();
        }
        assert_eq!(nav.target(), Some(Point { x: 200.0, y: 150.0 }));
        nav.pan(0.1, 0.1, Size::source(1920, 1080).unwrap())
            .unwrap();
        assert_eq!(nav.target(), Some(Point { x: 240.0, y: 180.0 }));
        nav.follow(true);
        assert!(nav.target().is_none());
    }
    #[test]
    fn invalid_pan_and_missing_frame_are_rejected() {
        let mut nav = Navigation::default();
        let size = Size::source(1920, 1080).unwrap();
        assert!(nav.pan(0.1, 0.1, size).is_err());
        nav.record(Crop {
            left: 0,
            top: 0,
            width: 400,
            height: 300,
        });
        for value in [f64::NAN, f64::INFINITY, 3.0] {
            assert!(nav.pan(value, 0.0, size).is_err());
        }
    }
    #[test]
    fn manual_before_first_frame_latches_and_fractional_pan_is_not_lost() {
        let mut nav = Navigation::default();
        let crop = Crop {
            left: 200,
            top: 100,
            width: 400,
            height: 300,
        };
        nav.follow(false);
        nav.record(crop);
        assert_eq!(nav.target(), Some(center(crop)));
        for _ in 0..10 {
            nav.pan(0.001, 0.0, Size::source(1920, 1080).unwrap())
                .unwrap();
            nav.record(crop);
        }
        assert!(nav.target().unwrap().x > 403.9);
    }
}
