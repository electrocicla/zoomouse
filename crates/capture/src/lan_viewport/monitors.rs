//! Pure selection within the display set observed at the session's native grant.
use zoomouse_viewport::{GeometryError, Point, SourceGeometry, Topology};

pub(super) struct Monitors {
    sources: Vec<SourceGeometry>,
    topology: Topology,
    selected: SourceGeometry,
}
impl Monitors {
    pub fn new(mut sources: Vec<SourceGeometry>, cursor: Point) -> Result<Self, GeometryError> {
        sources.sort_by_key(|source| source.id());
        let topology = Topology::new(sources.clone())?;
        let selected = sources[0];
        let mut monitors = Self {
            sources,
            topology,
            selected,
        };
        monitors.track(cursor, true)?;
        Ok(monitors)
    }
    pub fn track(
        &mut self,
        cursor: Point,
        following: bool,
    ) -> Result<SourceGeometry, GeometryError> {
        Point::new(cursor.x, cursor.y)?;
        if following {
            if let Some(source) = self
                .sources
                .iter()
                .find(|source| source.desktop().contains(cursor))
            {
                self.selected = *source;
            }
        }
        Ok(self.selected)
    }
    pub fn selected(&self) -> SourceGeometry {
        self.selected
    }
    pub fn topology(&self) -> &Topology {
        &self.topology
    }
    pub fn matches(&self, sources: &[SourceGeometry]) -> bool {
        self.sources == sources
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use zoomouse_viewport::{
        navigation::Navigation, PhysicalRect, Rotation, Settings, Size, Viewport,
    };
    fn source(id: u64, left: i32, top: i32, width: u32, height: u32, dpi: f64) -> SourceGeometry {
        SourceGeometry::new(
            id,
            1,
            PhysicalRect::new(left, top, width, height).unwrap(),
            Size::source(width, height).unwrap(),
            dpi,
            dpi,
            Rotation::Unrotated,
        )
        .unwrap()
    }
    fn displays() -> Vec<SourceGeometry> {
        vec![
            source(1, 0, 0, 1920, 1080, 1.0),
            source(2, -2560, 0, 2560, 1440, 1.5),
            source(3, 1920, 0, 1080, 1920, 1.25),
            source(4, 0, -2160, 3840, 2160, 2.0),
        ]
    }
    #[test]
    fn follows_four_displays_in_both_directions_with_physical_dpi_and_no_stale_crop() {
        let mut monitors = Monitors::new(displays(), Point { x: 800.0, y: 500.0 }).unwrap();
        let mut viewport = Viewport::default();
        let output = Size::output(400, 600).unwrap();
        let settings = Settings::new(true, true, true, 2.0, 1.0).unwrap();
        for (id, x, y) in [
            (1, 900.0, 600.0),
            (2, -1280.0, 720.0),
            (3, 2460.0, 960.0),
            (4, 1920.0, -1080.0),
            (3, 2460.0, 960.0),
            (2, -1280.0, 720.0),
            (1, 900.0, 600.0),
        ] {
            let cursor = Point { x, y };
            let selected = monitors.track(cursor, true).unwrap();
            assert_eq!(selected.id(), id);
            let projection = viewport
                .step(
                    monitors.topology(),
                    selected.id(),
                    output,
                    settings,
                    Some(cursor),
                    100.0,
                )
                .unwrap()
                .unwrap();
            let mapped = projection.physical_to_output(cursor).unwrap().unwrap();
            assert!((mapped.x - 200.0).abs() <= 2.0 && (mapped.y - 300.0).abs() <= 2.0);
            assert!(projection.crop.left + projection.crop.width <= selected.frame().width);
            assert!(projection.crop.top + projection.crop.height <= selected.frame().height);
        }
    }
    #[test]
    fn boundary_manual_navigation_gap_and_layout_validation() {
        let mut monitors = Monitors::new(displays(), Point { x: 0.0, y: 10.0 }).unwrap();
        assert_eq!(
            monitors
                .track(Point { x: -1.0, y: 10.0 }, true)
                .unwrap()
                .id(),
            2
        );
        assert_eq!(
            monitors
                .track(Point { x: 0.0, y: 10.0 }, true)
                .unwrap()
                .id(),
            1
        );
        assert_eq!(
            monitors
                .track(Point { x: 1920.0, y: 10.0 }, true)
                .unwrap()
                .id(),
            3
        );
        let mut navigation = Navigation::default();
        navigation.follow(false);
        assert!(!navigation.is_following()); // Manual can be chosen before the first frame.
        assert_eq!(
            monitors
                .track(
                    Point {
                        x: -1280.0,
                        y: 720.0
                    },
                    navigation.is_following()
                )
                .unwrap()
                .id(),
            3
        );
        navigation.follow(true);
        assert_eq!(
            monitors
                .track(
                    Point {
                        x: -1280.0,
                        y: 720.0
                    },
                    navigation.is_following()
                )
                .unwrap()
                .id(),
            2
        );
        assert_eq!(
            monitors
                .track(
                    Point {
                        x: 4000.0,
                        y: 2000.0
                    },
                    true
                )
                .unwrap()
                .id(),
            2
        );
        assert!(monitors
            .track(
                Point {
                    x: f64::NAN,
                    y: 0.0
                },
                true
            )
            .is_err());
        assert_eq!(monitors.selected().id(), 2);
        let mut canonical = displays();
        canonical.sort_by_key(|s| s.id());
        assert!(monitors.matches(&canonical));
        canonical.pop();
        assert!(!monitors.matches(&canonical));
        assert!(Monitors::new(Vec::new(), Point { x: 0.0, y: 0.0 }).is_err());
        assert!(
            Monitors::new(vec![displays()[0], displays()[0]], Point { x: 0.0, y: 0.0 }).is_err()
        );
    }
    #[test]
    fn every_supported_display_can_be_selected_not_only_the_first_four() {
        let sources = (1..=16)
            .map(|id| source(id, (id as i32 - 1) * 1920, 0, 1920, 1080, 1.0))
            .collect();
        let mut monitors = Monitors::new(sources, Point { x: 0.0, y: 0.0 }).unwrap();
        for id in 1..=16 {
            assert_eq!(
                monitors
                    .track(
                        Point {
                            x: (id - 1) as f64 * 1920.0 + 960.0,
                            y: 540.0
                        },
                        true
                    )
                    .unwrap()
                    .id(),
                id
            );
        }
    }
}
