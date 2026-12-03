//! Narrow synchronous GDI boundary. All handles are thread-local RAII resources;
//! the DIB pointer is read only after GdiFlush and before its bitmap is deleted.
#![allow(unsafe_code)]
use std::{ffi::c_void, mem::size_of, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{LPARAM, POINT, RECT},
    Graphics::Gdi::*,
    UI::{HiDpi::*, WindowsAndMessaging::GetPhysicalCursorPos},
};
use zoomouse_viewport::{Crop, PhysicalRect, Point, Rotation, Size, SourceGeometry, MAX_MONITORS};

struct Dpi(DPI_AWARENESS_CONTEXT);
impl Dpi {
    fn enter() -> Result<Self, String> {
        // SAFETY: changes only this worker thread; Drop restores its exact context.
        let old =
            unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
        if old.is_null() {
            return Err("No se pudo obtener coordenadas físicas".into());
        }
        Ok(Self(old))
    }
}
impl Drop for Dpi {
    fn drop(&mut self) {
        unsafe {
            SetThreadDpiAwarenessContext(self.0);
        }
    }
}

pub(super) fn monitors() -> Result<Vec<SourceGeometry>, String> {
    let _dpi = Dpi::enter()?;
    let mut result = Enumeration {
        sources: Vec::new(),
        error: None,
    };
    // SAFETY: callback is synchronous, does not unwind, and borrows this live
    // stack value only during enumeration. Null HDC/clip selects the desktop.
    let success = unsafe {
        EnumDisplayMonitors(
            null_mut(),
            std::ptr::null(),
            Some(enumerate),
            (&mut result as *mut Enumeration) as LPARAM,
        )
    };
    if let Some(error) = result.error {
        return Err(error);
    }
    if success == 0 || result.sources.is_empty() {
        return Err("Pantallas no disponibles".into());
    }
    result.sources.sort_by_key(|source| source.id());
    Ok(result.sources)
}
struct Enumeration {
    sources: Vec<SourceGeometry>,
    error: Option<String>,
}
unsafe extern "system" fn enumerate(monitor: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> i32 {
    // SAFETY: `monitors` passes a live unique Enumeration to this synchronous callback.
    let result = unsafe { &mut *(data as *mut Enumeration) };
    let outcome = monitor_geometry(monitor).and_then(|source| {
        // Mirroring drivers can expose duplicate rectangles for one desktop area.
        if let Some(existing) = result
            .sources
            .iter_mut()
            .find(|existing| existing.desktop() == source.desktop())
        {
            if source.id() < existing.id() {
                *existing = source;
            }
            return Ok(());
        }
        if result.sources.len() >= MAX_MONITORS {
            return Err("Demasiadas pantallas: máximo 16".into());
        }
        result
            .sources
            .try_reserve(1)
            .map_err(|_| "No se pudo reservar la lista de pantallas")?;
        result.sources.push(source);
        Ok(())
    });
    match outcome {
        Ok(()) => 1,
        Err(error) => {
            result.error = Some(error);
            0
        }
    }
}
fn monitor_geometry(monitor: HMONITOR) -> Result<SourceGeometry, String> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        rcMonitor: RECT::default(),
        rcWork: RECT::default(),
        dwFlags: 0,
    };
    // SAFETY: valid initialized output; handle was enumerated by the local OS.
    if monitor.is_null() || unsafe { GetMonitorInfoW(monitor, &mut info) } == 0 {
        return Err("Monitor no disponible".into());
    }
    let rect = info.rcMonitor;
    let width = u32::try_from(i64::from(rect.right) - i64::from(rect.left))
        .map_err(|_| "Monitor inválido")?;
    let height = u32::try_from(i64::from(rect.bottom) - i64::from(rect.top))
        .map_err(|_| "Monitor inválido")?;
    let bounds =
        PhysicalRect::new(rect.left, rect.top, width, height).map_err(|e| e.to_string())?;
    SourceGeometry::new(
        monitor as usize as u64,
        1,
        bounds,
        Size::source(width, height).map_err(|e| e.to_string())?,
        1.0,
        1.0,
        Rotation::Unrotated,
    )
    .map_err(|e| e.to_string())
}
pub(super) fn cursor() -> Result<Point, String> {
    let mut point = POINT::default();
    // SAFETY: output points to a live POINT. Physical API ignores DPI virtualization.
    if unsafe { GetPhysicalCursorPos(&mut point) } == 0 {
        return Err("Cursor no disponible".into());
    }
    Point::new(point.x.into(), point.y.into()).map_err(|e| e.to_string())
}
struct Surface {
    desktop: HDC,
    memory: HDC,
    bitmap: HBITMAP,
    previous: HGDIOBJ,
}
impl Drop for Surface {
    fn drop(&mut self) {
        // SAFETY: reverse acquisition order; never delete a selected bitmap.
        unsafe {
            if !self.previous.is_null() && !self.memory.is_null() {
                SelectObject(self.memory, self.previous);
            }
            if !self.bitmap.is_null() {
                DeleteObject(self.bitmap);
            }
            if !self.memory.is_null() {
                DeleteDC(self.memory);
            }
            if !self.desktop.is_null() {
                ReleaseDC(null_mut(), self.desktop);
            }
        }
    }
}
pub(super) fn crop(source: SourceGeometry, crop: Crop, size: Size) -> Result<Vec<u8>, String> {
    let _dpi = Dpi::enter()?;
    if size.width > 720
        || size.height > 720
        || size.width < 64
        || size.height < 64
        || crop
            .left
            .checked_add(crop.width)
            .is_none_or(|x| x > source.frame().width)
        || crop
            .top
            .checked_add(crop.height)
            .is_none_or(|y| y > source.frame().height)
    {
        return Err("Recorte fuera del monitor".into());
    }
    let mut surface = Surface {
        desktop: null_mut(),
        memory: null_mut(),
        bitmap: null_mut(),
        previous: null_mut(),
    };
    let mut bits: *mut c_void = null_mut();
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size.width as i32,
            biHeight: -(size.height as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..Default::default()
        },
        ..Default::default()
    };
    // SAFETY: OS handles checked before use; fixed bounded top-down BGRA layout
    // has width*4 stride. No source-sized allocation or unchecked remote rect.
    unsafe {
        surface.desktop = GetDC(null_mut());
        if surface.desktop.is_null() {
            return Err("Captura no disponible".into());
        }
        surface.memory = CreateCompatibleDC(surface.desktop);
        if surface.memory.is_null() {
            return Err("Captura no disponible".into());
        }
        surface.bitmap = CreateDIBSection(
            surface.desktop,
            &info,
            DIB_RGB_COLORS,
            &mut bits,
            null_mut(),
            0,
        );
        if surface.bitmap.is_null() || bits.is_null() {
            return Err("Captura no disponible".into());
        }
        surface.previous = SelectObject(surface.memory, surface.bitmap);
        if surface.previous.is_null() || surface.previous as isize == -1 {
            surface.previous = null_mut();
            return Err("Captura no disponible".into());
        }
        SetStretchBltMode(surface.memory, HALFTONE);
        SetBrushOrgEx(surface.memory, 0, 0, null_mut());
        let bounds = source.desktop();
        if StretchBlt(
            surface.memory,
            0,
            0,
            size.width as i32,
            size.height as i32,
            surface.desktop,
            bounds.left + crop.left as i32,
            bounds.top + crop.top as i32,
            crop.width as i32,
            crop.height as i32,
            SRCCOPY | CAPTUREBLT,
        ) == 0
            || GdiFlush() == 0
        {
            return Err("No se pudo leer el recorte".into());
        }
        Ok(std::slice::from_raw_parts(
            bits.cast::<u8>(),
            size.width as usize * size.height as usize * 4,
        )
        .to_vec())
    }
}
