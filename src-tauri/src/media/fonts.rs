use anyhow::Result;

#[cfg(target_os = "windows")]
mod imp {
    use anyhow::{anyhow, Result};
    use std::{collections::BTreeSet, ffi::c_void, ptr};

    const DEFAULT_CHARSET: u8 = 1;

    #[repr(C)]
    #[allow(dead_code)]
    struct LogFontW {
        lf_height: i32,
        lf_width: i32,
        lf_escapement: i32,
        lf_orientation: i32,
        lf_weight: i32,
        lf_italic: u8,
        lf_underline: u8,
        lf_strike_out: u8,
        lf_char_set: u8,
        lf_out_precision: u8,
        lf_clip_precision: u8,
        lf_quality: u8,
        lf_pitch_and_family: u8,
        lf_face_name: [u16; 32],
    }

    type Hwnd = *mut c_void;
    type Hdc = *mut c_void;
    type FontEnumProcW = unsafe extern "system" fn(
        lpelfe: *const LogFontW,
        lpntme: *const c_void,
        font_type: u32,
        lparam: isize,
    ) -> i32;

    #[link(name = "user32")]
    extern "system" {
        fn GetDC(hwnd: Hwnd) -> Hdc;
        fn ReleaseDC(hwnd: Hwnd, hdc: Hdc) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn EnumFontFamiliesExW(
            hdc: Hdc,
            lp_logfont: *mut LogFontW,
            lp_proc: FontEnumProcW,
            lparam: isize,
            dw_flags: u32,
        ) -> i32;
    }

    unsafe extern "system" fn enum_font_cb(
        lpelfe: *const LogFontW,
        _lpntme: *const c_void,
        _font_type: u32,
        lparam: isize,
    ) -> i32 {
        if lpelfe.is_null() || lparam == 0 {
            return 1;
        }

        let face = &(*lpelfe).lf_face_name;
        let len = face.iter().position(|&c| c == 0).unwrap_or(face.len());
        let name = String::from_utf16_lossy(&face[..len]);
        let trimmed = name.trim();

        if !trimmed.is_empty() && !trimmed.starts_with('@') {
            let fonts = &mut *(lparam as *mut BTreeSet<String>);
            fonts.insert(trimmed.to_string());
        }

        1
    }

    pub fn list_system_fonts() -> Result<Vec<String>> {
        let mut fonts = BTreeSet::<String>::new();
        let mut logfont = LogFontW {
            lf_height: 0,
            lf_width: 0,
            lf_escapement: 0,
            lf_orientation: 0,
            lf_weight: 0,
            lf_italic: 0,
            lf_underline: 0,
            lf_strike_out: 0,
            lf_char_set: DEFAULT_CHARSET,
            lf_out_precision: 0,
            lf_clip_precision: 0,
            lf_quality: 0,
            lf_pitch_and_family: 0,
            lf_face_name: [0; 32],
        };

        unsafe {
            let hdc = GetDC(ptr::null_mut());
            if hdc.is_null() {
                return Err(anyhow!("获取系统设备上下文 (GetDC) 失败"));
            }

            EnumFontFamiliesExW(
                hdc,
                &mut logfont,
                enum_font_cb,
                (&mut fonts as *mut BTreeSet<String>) as isize,
                0,
            );

            ReleaseDC(ptr::null_mut(), hdc);
        }

        Ok(fonts.into_iter().collect())
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use anyhow::Result;

    pub fn list_system_fonts() -> Result<Vec<String>> {
        Ok(Vec::new())
    }
}

pub fn list_system_fonts() -> Result<Vec<String>> {
    imp::list_system_fonts()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_list_system_fonts_returns_sorted_unique_list() {
        let fonts = list_system_fonts().unwrap();

        #[cfg(target_os = "windows")]
        assert!(!fonts.is_empty(), "expected non-empty system font list on Windows");

        for name in &fonts {
            assert!(!name.is_empty(), "font name should not be empty");
            assert!(
                !name.starts_with('@'),
                "vertical font name should be filtered out: {name}"
            );
        }

        for pair in fonts.windows(2) {
            assert!(
                pair[0] < pair[1],
                "fonts should be strictly sorted and unique: {:?} vs {:?}",
                pair[0],
                pair[1]
            );
        }
    }
}
