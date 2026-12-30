use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

const MP4_EXTENSIONS: &[&str] = &["mp4", "m4v", "mov", "m4a"];
const SUPPORTED_SUBTITLE_CODECS: &[[u8; 4]] = &[*b"tx3g", *b"text", *b"wvtt"];
const SUPPORTED_HANDLERS: &[[u8; 4]] = &[*b"sbtl", *b"text"];
const KNOWN_TOP_LEVEL_BOXES: &[[u8; 4]] = &[
    *b"ftyp", *b"moov", *b"mdat", *b"free", *b"skip", *b"wide", *b"pnot", *b"uuid", *b"pdin",
    *b"styp", *b"meta", *b"moof",
];
/// Safety cap when reading a `moov` box into memory (128 MiB).
const MAX_MOOV_BYTES: u64 = 128 * 1024 * 1024;
/// Safety cap for an individual subtitle sample payload (1 MiB).
const MAX_SAMPLE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmbeddedSubtitleTrack {
    pub track_index: usize,
    pub track_id: u32,
    pub codec: String,
    pub language: String,
    pub raw_language: String,
    pub title: String,
    pub cue_count: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SubtitleCue {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Debug, Clone)]
struct BoxHeader {
    box_type: [u8; 4],
    payload_start: u64,
    box_end: u64,
}

#[derive(Debug, Clone)]
struct SttsEntry {
    sample_count: u32,
    sample_delta: u32,
}

#[derive(Debug, Clone)]
struct StscEntry {
    first_chunk: u32,
    samples_per_chunk: u32,
}

#[derive(Debug, Clone)]
struct ParsedSubtitleTrack {
    track_id: u32,
    codec: [u8; 4],
    timescale: u32,
    raw_language: String,
    language: String,
    title: String,
    stts: Vec<SttsEntry>,
    stsc: Vec<StscEntry>,
    constant_sample_size: u32,
    sample_count: u32,
    sample_sizes: Vec<u32>,
    chunk_offsets: Vec<u64>,
}

/// Lists all embedded text-based subtitle tracks (`tx3g`, `text`, `wvtt`) in an MP4/MOV file.
///
/// Returns `Ok(Vec::new())` gracefully for non-MP4 files or files that do not start with valid
/// ISO BMFF boxes.
pub fn list_mp4_subtitle_tracks(path: &Path) -> Result<Vec<EmbeddedSubtitleTrack>> {
    if !has_mp4_extension(path) {
        return Ok(Vec::new());
    }

    let mut file = File::open(path)
        .with_context(|| format!("Failed to open media file: {}", path.display()))?;
    list_mp4_subtitle_tracks_from_reader(&mut file)
}

/// Extracts all non-empty subtitle cues from the `track_index`-th detected embedded subtitle track.
pub fn extract_mp4_subtitle_cues(
    path: &Path,
    track_index: usize,
) -> Result<(EmbeddedSubtitleTrack, Vec<SubtitleCue>)> {
    if !has_mp4_extension(path) {
        return Err(anyhow!(
            "Unsupported file extension for MP4 subtitle extraction: {}",
            path.display()
        ));
    }

    let mut file = File::open(path)
        .with_context(|| format!("Failed to open media file: {}", path.display()))?;
    extract_mp4_subtitle_cues_from_reader(&mut file, track_index)
}

/// Merges primary and secondary subtitle cue lists into bilingual cues.
///
/// Each secondary cue is matched to the best overlapping primary cue (overlap > 0.05 s or
/// midpoint containment) and joined as `"{primary}\n{secondary}"`. Any unmatched secondary cues
/// are appended, and the final list is sorted by `start`.
pub fn merge_bilingual_cues(
    primary: &[SubtitleCue],
    secondary: &[SubtitleCue],
) -> Vec<SubtitleCue> {
    if primary.is_empty() {
        let mut out = secondary.to_vec();
        out.sort_by(|a, b| a.start.total_cmp(&b.start));
        return out;
    }
    if secondary.is_empty() {
        let mut out = primary.to_vec();
        out.sort_by(|a, b| a.start.total_cmp(&b.start));
        return out;
    }

    let mut matched_by_primary: Vec<Vec<&str>> = vec![Vec::new(); primary.len()];
    let mut unmatched_secondary: Vec<SubtitleCue> = Vec::new();

    for sec in secondary {
        let sec_mid = (sec.start + sec.end) * 0.5;
        let mut best_primary: Option<(usize, f64)> = None;

        for (p_idx, pri) in primary.iter().enumerate() {
            let overlap = pri.end.min(sec.end) - pri.start.max(sec.start);
            let pri_mid = (pri.start + pri.end) * 0.5;
            let midpoint_contained = (sec_mid >= pri.start && sec_mid <= pri.end)
                || (pri_mid >= sec.start && pri_mid <= sec.end);

            if overlap > 0.05 || midpoint_contained {
                let score = overlap.max(0.0);
                let replace = match best_primary {
                    None => true,
                    Some((_, best_score)) => score > best_score,
                };
                if replace {
                    best_primary = Some((p_idx, score));
                }
            }
        }

        if let Some((p_idx, _)) = best_primary {
            matched_by_primary[p_idx].push(sec.text.as_str());
        } else {
            unmatched_secondary.push(sec.clone());
        }
    }

    let mut merged = Vec::with_capacity(primary.len() + unmatched_secondary.len());
    for (p_idx, pri) in primary.iter().enumerate() {
        if matched_by_primary[p_idx].is_empty() {
            merged.push(pri.clone());
        } else {
            let secondary_joined = matched_by_primary[p_idx].join("\n");
            merged.push(SubtitleCue {
                start: pri.start,
                end: pri.end,
                text: format!("{}\n{}", pri.text, secondary_joined),
            });
        }
    }

    merged.extend(unmatched_secondary);
    merged.sort_by(|a, b| a.start.total_cmp(&b.start));
    merged
}

fn has_mp4_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            MP4_EXTENSIONS
                .iter()
                .any(|allowed| ext.eq_ignore_ascii_case(allowed))
        })
}

fn list_mp4_subtitle_tracks_from_reader<R: Read + Seek>(
    reader: &mut R,
) -> Result<Vec<EmbeddedSubtitleTrack>> {
    let parsed_tracks = match parse_moov_subtitle_tracks(reader)? {
        Some(tracks) => tracks,
        None => return Ok(Vec::new()),
    };

    let mut result = Vec::new();
    for (track_index, track) in parsed_tracks.iter().enumerate() {
        let cues = decode_track_cues(reader, track)?;
        result.push(EmbeddedSubtitleTrack {
            track_index,
            track_id: track.track_id,
            codec: String::from_utf8_lossy(&track.codec).into_owned(),
            language: track.language.clone(),
            raw_language: track.raw_language.clone(),
            title: track.title.clone(),
            cue_count: cues.len(),
        });
    }

    Ok(result)
}

fn extract_mp4_subtitle_cues_from_reader<R: Read + Seek>(
    reader: &mut R,
    track_index: usize,
) -> Result<(EmbeddedSubtitleTrack, Vec<SubtitleCue>)> {
    let parsed_tracks = parse_moov_subtitle_tracks(reader)?
        .ok_or_else(|| anyhow!("Not a valid ISO BMFF / MP4 container"))?;

    let track = parsed_tracks.get(track_index).ok_or_else(|| {
        anyhow!(
            "Subtitle track index {} out of range (found {} tracks)",
            track_index,
            parsed_tracks.len()
        )
    })?;

    let cues = decode_track_cues(reader, track)?;
    let info = EmbeddedSubtitleTrack {
        track_index,
        track_id: track.track_id,
        codec: String::from_utf8_lossy(&track.codec).into_owned(),
        language: track.language.clone(),
        raw_language: track.raw_language.clone(),
        title: track.title.clone(),
        cue_count: cues.len(),
    };

    Ok((info, cues))
}

/// Scans top-level ISO BMFF boxes to locate `moov` and parse all supported subtitle tracks.
///
/// Returns `Ok(None)` if the stream does not start with a valid ISO BMFF box.
fn parse_moov_subtitle_tracks<R: Read + Seek>(
    reader: &mut R,
) -> Result<Option<Vec<ParsedSubtitleTrack>>> {
    let file_len = reader.seek(SeekFrom::End(0))?;
    if file_len < 8 {
        return Ok(None);
    }

    let first_box = match read_box_header(reader, 0, file_len)? {
        Some(hdr) if is_valid_top_level_box(&hdr.box_type) => hdr,
        _ => return Ok(None),
    };

    let mut tracks = Vec::new();
    let mut pos = 0u64;
    let mut is_first = true;

    while pos + 8 <= file_len {
        let hdr = if is_first {
            is_first = false;
            first_box.clone()
        } else {
            match read_box_header(reader, pos, file_len)? {
                Some(h) => h,
                None => break,
            }
        };

        if &hdr.box_type == b"moov" {
            let moov_len = hdr.box_end.saturating_sub(hdr.payload_start);
            if moov_len > MAX_MOOV_BYTES {
                return Err(anyhow!(
                    "MP4 moov box exceeds safety limit ({} bytes)",
                    moov_len
                ));
            }
            reader.seek(SeekFrom::Start(hdr.payload_start))?;
            let mut moov_bytes = vec![0u8; moov_len as usize];
            reader.read_exact(&mut moov_bytes)?;
            parse_moov_bytes(&moov_bytes, &mut tracks);
        }

        if hdr.box_end <= pos {
            break;
        }
        pos = hdr.box_end;
    }

    Ok(Some(tracks))
}

fn is_valid_top_level_box(box_type: &[u8; 4]) -> bool {
    KNOWN_TOP_LEVEL_BOXES.contains(box_type)
}

fn read_box_header<R: Read + Seek>(
    reader: &mut R,
    box_start: u64,
    parent_end: u64,
) -> Result<Option<BoxHeader>> {
    if box_start + 8 > parent_end {
        return Ok(None);
    }

    reader.seek(SeekFrom::Start(box_start))?;
    let mut header = [0u8; 8];
    if reader.read_exact(&mut header).is_err() {
        return Ok(None);
    }

    let size32 = u32::from_be_bytes([header[0], header[1], header[2], header[3]]);
    let box_type = [header[4], header[5], header[6], header[7]];

    let (payload_start, box_end) = match size32 {
        0 => (box_start + 8, parent_end),
        1 => {
            if box_start + 16 > parent_end {
                return Ok(None);
            }
            let mut ext = [0u8; 8];
            if reader.read_exact(&mut ext).is_err() {
                return Ok(None);
            }
            let size64 = u64::from_be_bytes(ext);
            if size64 < 16 {
                return Ok(None);
            }
            let end = match box_start.checked_add(size64) {
                Some(e) if e <= parent_end => e,
                _ => return Ok(None),
            };
            (box_start + 16, end)
        }
        n if n >= 8 => {
            let end = match box_start.checked_add(u64::from(n)) {
                Some(e) if e <= parent_end => e,
                _ => return Ok(None),
            };
            (box_start + 8, end)
        }
        _ => return Ok(None),
    };

    Ok(Some(BoxHeader {
        box_type,
        payload_start,
        box_end,
    }))
}

fn iter_slice_boxes(data: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut boxes = Vec::new();
    let mut pos = 0usize;
    let total = data.len();

    while pos + 8 <= total {
        let size32 = u32::from_be_bytes([data[pos], data[pos + 1], data[pos + 2], data[pos + 3]]);
        let box_type = [data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]];

        let (payload_start, box_end) = match size32 {
            0 => (pos + 8, total),
            1 => {
                if pos + 16 > total {
                    break;
                }
                let size64 = u64::from_be_bytes([
                    data[pos + 8],
                    data[pos + 9],
                    data[pos + 10],
                    data[pos + 11],
                    data[pos + 12],
                    data[pos + 13],
                    data[pos + 14],
                    data[pos + 15],
                ]);
                if size64 < 16 {
                    break;
                }
                let end = match (pos as u64).checked_add(size64) {
                    Some(e) if e <= total as u64 => e as usize,
                    _ => break,
                };
                (pos + 16, end)
            }
            n if n >= 8 => {
                let end = match pos.checked_add(n as usize) {
                    Some(e) if e <= total => e,
                    _ => break,
                };
                (pos + 8, end)
            }
            _ => break,
        };

        boxes.push((box_type, &data[payload_start..box_end]));
        if box_end <= pos {
            break;
        }
        pos = box_end;
    }

    boxes
}

fn parse_moov_bytes(moov_data: &[u8], tracks: &mut Vec<ParsedSubtitleTrack>) {
    for (box_type, payload) in iter_slice_boxes(moov_data) {
        if &box_type == b"trak" {
            if let Some(track) = parse_trak(payload) {
                tracks.push(track);
            }
        }
    }
}

fn parse_trak(trak_data: &[u8]) -> Option<ParsedSubtitleTrack> {
    let mut track_id: Option<u32> = None;
    let mut mdia_payload: Option<&[u8]> = None;

    for (box_type, payload) in iter_slice_boxes(trak_data) {
        match &box_type {
            b"tkhd" => track_id = parse_tkhd(payload),
            b"mdia" => mdia_payload = Some(payload),
            _ => {}
        }
    }

    let mdia = mdia_payload?;
    let mut timescale: Option<u32> = None;
    let mut raw_language = String::new();
    let mut language = "auto".to_string();
    let mut handler_ok = false;
    let mut title = String::new();
    let mut minf_payload: Option<&[u8]> = None;

    for (box_type, payload) in iter_slice_boxes(mdia) {
        match &box_type {
            b"mdhd" => {
                if let Some((ts, raw_lang)) = parse_mdhd(payload) {
                    timescale = Some(ts);
                    language = normalize_iso639_2(&raw_lang);
                    raw_language = raw_lang;
                }
            }
            b"hdlr" => {
                if let Some((handler_type, hdlr_name)) = parse_hdlr(payload) {
                    if SUPPORTED_HANDLERS.contains(&handler_type) {
                        handler_ok = true;
                        title = hdlr_name;
                    }
                }
            }
            b"minf" => minf_payload = Some(payload),
            _ => {}
        }
    }

    if !handler_ok {
        return None;
    }

    let timescale = timescale.filter(|&ts| ts > 0)?;
    let minf = minf_payload?;
    let stbl = iter_slice_boxes(minf)
        .into_iter()
        .find(|(ty, _)| ty == b"stbl")
        .map(|(_, payload)| payload)?;

    let mut codec: Option<[u8; 4]> = None;
    let mut stts: Vec<SttsEntry> = Vec::new();
    let mut stsc: Vec<StscEntry> = Vec::new();
    let mut constant_sample_size = 0u32;
    let mut sample_count = 0u32;
    let mut sample_sizes: Vec<u32> = Vec::new();
    let mut chunk_offsets: Vec<u64> = Vec::new();

    for (box_type, payload) in iter_slice_boxes(stbl) {
        match &box_type {
            b"stsd" => codec = parse_stsd(payload),
            b"stts" => stts = parse_stts(payload),
            b"stsc" => stsc = parse_stsc(payload),
            b"stsz" => {
                if let Some((const_sz, count, sizes)) = parse_stsz(payload) {
                    constant_sample_size = const_sz;
                    sample_count = count;
                    sample_sizes = sizes;
                }
            }
            b"stco" => chunk_offsets = parse_stco(payload),
            b"co64" => chunk_offsets = parse_co64(payload),
            _ => {}
        }
    }

    let codec = codec.filter(|c| SUPPORTED_SUBTITLE_CODECS.contains(c))?;

    Some(ParsedSubtitleTrack {
        track_id: track_id.unwrap_or(0),
        codec,
        timescale,
        raw_language,
        language,
        title,
        stts,
        stsc,
        constant_sample_size,
        sample_count,
        sample_sizes,
        chunk_offsets,
    })
}

fn parse_tkhd(data: &[u8]) -> Option<u32> {
    if data.len() < 4 {
        return None;
    }
    let version = data[0];
    match version {
        0 => read_u32_be(data, 12),
        1 => read_u32_be(data, 20),
        _ => None,
    }
}

fn parse_mdhd(data: &[u8]) -> Option<(u32, String)> {
    if data.len() < 4 {
        return None;
    }
    let version = data[0];
    let (timescale, lang_raw) = match version {
        0 => (read_u32_be(data, 12)?, read_u16_be(data, 20)?),
        1 => (read_u32_be(data, 20)?, read_u16_be(data, 32)?),
        _ => return None,
    };
    Some((timescale, decode_packed_iso639_2(lang_raw)))
}

/// Decodes an MP4 `mdhd` 15-bit packed ISO-639-2 language code into a 3-letter lowercase string.
pub(crate) fn decode_packed_iso639_2(packed: u16) -> String {
    let c1 = ((packed >> 10) & 0x1F) as u8;
    let c2 = ((packed >> 5) & 0x1F) as u8;
    let c3 = (packed & 0x1F) as u8;

    if (1..=26).contains(&c1) && (1..=26).contains(&c2) && (1..=26).contains(&c3) {
        let bytes = [c1 + 0x60, c2 + 0x60, c3 + 0x60];
        String::from_utf8_lossy(&bytes).into_owned()
    } else {
        String::new()
    }
}

/// Maps an ISO-639-2 language code to CineLingo's normalized language code.
pub(crate) fn normalize_iso639_2(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "eng" => "en".to_string(),
        "zho" | "chi" | "cmn" => "zh".to_string(),
        "jpn" => "ja".to_string(),
        "kor" => "ko".to_string(),
        "yue" => "yue".to_string(),
        "fra" | "fre" => "fr".to_string(),
        "deu" | "ger" => "de".to_string(),
        "spa" => "es".to_string(),
        "und" | "" => "auto".to_string(),
        other => other.to_string(),
    }
}

fn parse_hdlr(data: &[u8]) -> Option<([u8; 4], String)> {
    if data.len() < 24 {
        return None;
    }
    let handler_type = [data[8], data[9], data[10], data[11]];
    let raw_name = &data[24..];
    let title = decode_hdlr_name(raw_name);
    Some((handler_type, title))
}

fn decode_hdlr_name(raw_name: &[u8]) -> String {
    if raw_name.is_empty() {
        return String::new();
    }

    // QuickTime MOV uses Pascal-prefixed strings; ISO BMFF uses null-terminated UTF-8.
    let first = raw_name[0] as usize;
    let slice = if first > 0
        && 1 + first <= raw_name.len()
        && ((first == raw_name.len() - 1 && raw_name.last() != Some(&0)) || raw_name[0] < 0x20)
    {
        &raw_name[1..1 + first]
    } else {
        raw_name.split(|&b| b == 0).next().unwrap_or(&[])
    };

    String::from_utf8_lossy(slice).trim().to_string()
}

fn parse_stsd(data: &[u8]) -> Option<[u8; 4]> {
    if data.len() < 16 {
        return None;
    }
    let entry_count = read_u32_be(data, 4)?;
    if entry_count == 0 {
        return None;
    }
    Some([data[12], data[13], data[14], data[15]])
}

fn parse_stts(data: &[u8]) -> Vec<SttsEntry> {
    let Some(count) = read_u32_be(data, 4) else {
        return Vec::new();
    };
    let max_entries = (data.len().saturating_sub(8)) / 8;
    let n = (count as usize).min(max_entries);
    let mut entries = Vec::with_capacity(n);
    for i in 0..n {
        let off = 8 + i * 8;
        if let (Some(sample_count), Some(sample_delta)) =
            (read_u32_be(data, off), read_u32_be(data, off + 4))
        {
            entries.push(SttsEntry {
                sample_count,
                sample_delta,
            });
        }
    }
    entries
}

fn parse_stsc(data: &[u8]) -> Vec<StscEntry> {
    let Some(count) = read_u32_be(data, 4) else {
        return Vec::new();
    };
    let max_entries = (data.len().saturating_sub(8)) / 12;
    let n = (count as usize).min(max_entries);
    let mut entries = Vec::with_capacity(n);
    for i in 0..n {
        let off = 8 + i * 12;
        if let (Some(first_chunk), Some(samples_per_chunk)) =
            (read_u32_be(data, off), read_u32_be(data, off + 4))
        {
            entries.push(StscEntry {
                first_chunk,
                samples_per_chunk,
            });
        }
    }
    entries
}

fn parse_stsz(data: &[u8]) -> Option<(u32, u32, Vec<u32>)> {
    let constant_size = read_u32_be(data, 4)?;
    let sample_count = read_u32_be(data, 8)?;
    if constant_size != 0 {
        return Some((constant_size, sample_count, Vec::new()));
    }
    let max_entries = (data.len().saturating_sub(12)) / 4;
    let n = (sample_count as usize).min(max_entries);
    let mut sizes = Vec::with_capacity(n);
    for i in 0..n {
        if let Some(sz) = read_u32_be(data, 12 + i * 4) {
            sizes.push(sz);
        }
    }
    Some((0, n as u32, sizes))
}

fn parse_stco(data: &[u8]) -> Vec<u64> {
    let Some(count) = read_u32_be(data, 4) else {
        return Vec::new();
    };
    let max_entries = (data.len().saturating_sub(8)) / 4;
    let n = (count as usize).min(max_entries);
    let mut offsets = Vec::with_capacity(n);
    for i in 0..n {
        if let Some(off) = read_u32_be(data, 8 + i * 4) {
            offsets.push(u64::from(off));
        }
    }
    offsets
}

fn parse_co64(data: &[u8]) -> Vec<u64> {
    let Some(count) = read_u32_be(data, 4) else {
        return Vec::new();
    };
    let max_entries = (data.len().saturating_sub(8)) / 8;
    let n = (count as usize).min(max_entries);
    let mut offsets = Vec::with_capacity(n);
    for i in 0..n {
        if let Some(off) = read_u64_be(data, 8 + i * 8) {
            offsets.push(off);
        }
    }
    offsets
}

fn decode_track_cues<R: Read + Seek>(
    reader: &mut R,
    track: &ParsedSubtitleTrack,
) -> Result<Vec<SubtitleCue>> {
    let total_samples = track.sample_count as usize;
    if total_samples == 0 || track.chunk_offsets.is_empty() || track.stsc.is_empty() {
        return Ok(Vec::new());
    }

    // Build per-sample (start_ticks, duration_ticks) from `stts`.
    let mut timings: Vec<(u64, u64)> = Vec::with_capacity(total_samples);
    let mut acc_ticks = 0u64;
    'stts_loop: for entry in &track.stts {
        for _ in 0..entry.sample_count {
            if timings.len() >= total_samples {
                break 'stts_loop;
            }
            let dur = u64::from(entry.sample_delta);
            timings.push((acc_ticks, dur));
            acc_ticks = acc_ticks.saturating_add(dur);
        }
    }

    // Resolve per-sample (file_offset, byte_size) from `stsc` + `stco`/`co64` + `stsz`.
    let mut locations: Vec<(u64, usize)> = Vec::with_capacity(total_samples);
    let total_chunks = track.chunk_offsets.len();
    let mut sample_idx = 0usize;

    'stsc_loop: for i in 0..track.stsc.len() {
        let first_chunk = track.stsc[i].first_chunk;
        if first_chunk == 0 {
            continue;
        }
        let next_first_chunk = if i + 1 < track.stsc.len() {
            track.stsc[i + 1].first_chunk
        } else {
            (total_chunks as u32).saturating_add(1)
        };

        let start_chunk_idx = (first_chunk - 1) as usize;
        let end_chunk_idx = (next_first_chunk.saturating_sub(1) as usize).min(total_chunks);

        for chunk_idx in start_chunk_idx..end_chunk_idx {
            let mut offset = track.chunk_offsets[chunk_idx];
            for _ in 0..track.stsc[i].samples_per_chunk {
                if sample_idx >= total_samples {
                    break 'stsc_loop;
                }
                let size = if track.constant_sample_size != 0 {
                    track.constant_sample_size as usize
                } else {
                    track.sample_sizes.get(sample_idx).copied().unwrap_or(0) as usize
                };
                locations.push((offset, size));
                offset = offset.saturating_add(size as u64);
                sample_idx += 1;
            }
        }
    }

    let file_len = reader.seek(SeekFrom::End(0))?;
    let timescale_f64 = f64::from(track.timescale);
    let count = timings.len().min(locations.len());
    let mut cues = Vec::new();
    let mut buf = Vec::new();

    for i in 0..count {
        let (offset, size) = locations[i];
        if size == 0 || size > MAX_SAMPLE_BYTES {
            continue;
        }
        let Some(end_pos) = offset.checked_add(size as u64) else {
            continue;
        };
        if end_pos > file_len {
            continue;
        }

        reader.seek(SeekFrom::Start(offset))?;
        buf.resize(size, 0);
        reader.read_exact(&mut buf)?;

        let decoded = match &track.codec {
            b"tx3g" | b"text" => decode_tx3g_sample(&buf),
            b"wvtt" => decode_wvtt_sample(&buf),
            _ => None,
        };

        if let Some(text) = decoded {
            let (start_ticks, dur_ticks) = timings[i];
            let start = start_ticks as f64 / timescale_f64;
            let end = (start_ticks.saturating_add(dur_ticks)) as f64 / timescale_f64;
            cues.push(SubtitleCue { start, end, text });
        }
    }

    Ok(cues)
}

fn decode_tx3g_sample(payload: &[u8]) -> Option<String> {
    if payload.len() < 2 {
        return None;
    }
    let text_len = u16::from_be_bytes([payload[0], payload[1]]) as usize;
    if text_len == 0 {
        return None;
    }
    let end = (2 + text_len).min(payload.len());
    let raw = String::from_utf8_lossy(&payload[2..end]);
    let normalized = normalize_cue_text(&raw);
    if normalized.is_empty() {
        None
    } else {
        Some(normalized)
    }
}

fn decode_wvtt_sample(payload: &[u8]) -> Option<String> {
    let mut parts = Vec::new();
    for (box_type, box_data) in iter_slice_boxes(payload) {
        if &box_type == b"vttc" {
            for (child_type, child_data) in iter_slice_boxes(box_data) {
                if &child_type == b"payl" {
                    let raw = String::from_utf8_lossy(child_data);
                    let normalized = normalize_cue_text(&raw);
                    if !normalized.is_empty() {
                        parts.push(normalized);
                    }
                }
            }
        }
    }

    if parts.is_empty() {
        None
    } else {
        Some(parts.join("\n"))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineScript {
    Japanese,
    Korean,
    Chinese,
    Western,
}

fn classify_line_script(line: &str) -> LineScript {
    let mut has_kana = false;
    let mut has_hangul = false;
    let mut has_han = false;
    for ch in line.chars() {
        match ch {
            '\u{3040}'..='\u{30FF}' | '\u{FF65}'..='\u{FF9F}' => has_kana = true,
            '\u{AC00}'..='\u{D7AF}' | '\u{1100}'..='\u{11FF}' => has_hangul = true,
            '\u{4E00}'..='\u{9FFF}' | '\u{3400}'..='\u{4DBF}' | '\u{3005}' => has_han = true,
            _ => {}
        }
    }
    if has_kana {
        LineScript::Japanese
    } else if has_hangul {
        LineScript::Korean
    } else if has_han {
        LineScript::Chinese
    } else {
        LineScript::Western
    }
}

fn starts_with_dialogue_dash(line: &str) -> bool {
    let trimmed = line.trim_start();
    trimmed.starts_with("- ")
        || trimmed.starts_with("– ")
        || trimmed.starts_with("— ")
        || trimmed.starts_with('－')
}

/// Reflows hard-wrapped same-language lines (e.g. two wrapped English lines in a movie cue)
/// while preserving bilingual splits (e.g. English + Chinese, Japanese + Chinese) and
/// multi-speaker dialogue lines starting with a dash.
fn normalize_cue_text(raw: &str) -> String {
    let cleaned = raw.replace("\r\n", "\n").replace('\r', "\n");
    let raw_lines: Vec<&str> = cleaned
        .split('\n')
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();

    if raw_lines.len() <= 1 {
        return raw_lines.first().copied().unwrap_or("").to_string();
    }

    let mut merged: Vec<(LineScript, String)> = Vec::with_capacity(raw_lines.len());
    for line in raw_lines {
        let script = classify_line_script(line);
        if let Some((prev_script, prev_text)) = merged.last_mut() {
            if *prev_script == script && !starts_with_dialogue_dash(line) {
                match script {
                    LineScript::Western | LineScript::Korean => {
                        if !prev_text.ends_with('-') {
                            prev_text.push(' ');
                        }
                        prev_text.push_str(line);
                    }
                    LineScript::Chinese | LineScript::Japanese => {
                        prev_text.push_str(line);
                    }
                }
                continue;
            }
        }
        merged.push((script, line.to_string()));
    }

    merged
        .into_iter()
        .map(|(_, text)| text)
        .collect::<Vec<_>>()
        .join("\n")
}

fn read_u16_be(data: &[u8], offset: usize) -> Option<u16> {
    let bytes: [u8; 2] = data.get(offset..offset + 2)?.try_into().ok()?;
    Some(u16::from_be_bytes(bytes))
}

fn read_u32_be(data: &[u8], offset: usize) -> Option<u32> {
    let bytes: [u8; 4] = data.get(offset..offset + 4)?.try_into().ok()?;
    Some(u32::from_be_bytes(bytes))
}

fn read_u64_be(data: &[u8], offset: usize) -> Option<u64> {
    let bytes: [u8; 8] = data.get(offset..offset + 8)?.try_into().ok()?;
    Some(u64::from_be_bytes(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn pack_iso639_2(code: &str) -> u16 {
        let b = code.as_bytes();
        assert_eq!(b.len(), 3);
        let c1 = u16::from(b[0] - 0x60);
        let c2 = u16::from(b[1] - 0x60);
        let c3 = u16::from(b[2] - 0x60);
        (c1 << 10) | (c2 << 5) | c3
    }

    fn make_box(box_type: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let size = (8 + payload.len()) as u32;
        let mut out = Vec::with_capacity(size as usize);
        out.extend_from_slice(&size.to_be_bytes());
        out.extend_from_slice(box_type);
        out.extend_from_slice(payload);
        out
    }

    fn make_full_box(box_type: &[u8; 4], version: u8, flags: [u8; 3], body: &[u8]) -> Vec<u8> {
        let mut payload = Vec::with_capacity(4 + body.len());
        payload.push(version);
        payload.extend_from_slice(&flags);
        payload.extend_from_slice(body);
        make_box(box_type, &payload)
    }

    fn make_tx3g_sample(text: &str) -> Vec<u8> {
        let bytes = text.as_bytes();
        let len = bytes.len() as u16;
        let mut out = Vec::with_capacity(2 + bytes.len());
        out.extend_from_slice(&len.to_be_bytes());
        out.extend_from_slice(bytes);
        out
    }

    /// Builds a valid synthetic MP4 in memory with `ftyp`, `mdat` (2 text cues + 1 empty clear-screen cue),
    /// and `moov` containing a `tx3g` subtitle track.
    fn build_synthetic_mp4() -> Vec<u8> {
        let ftyp = make_box(b"ftyp", b"isom\x00\x00\x02\x00isommp41");

        // Build 3 samples in mdat: cue 1, empty clear-screen cue, cue 2.
        let s1 = make_tx3g_sample("Hello\r\nWorld");
        let s2 = make_tx3g_sample("");
        let s3 = make_tx3g_sample("Second line");

        let mdat_payload_offset = (ftyp.len() + 8) as u32;
        let mut mdat_payload = Vec::new();
        mdat_payload.extend_from_slice(&s1);
        mdat_payload.extend_from_slice(&s2);
        mdat_payload.extend_from_slice(&s3);
        let mdat = make_box(b"mdat", &mdat_payload);

        // tkhd v0: creation(4) + mod(4) + track_id(4) + reserved(4) + duration(4)
        let mut tkhd_body = Vec::new();
        tkhd_body.extend_from_slice(&0u32.to_be_bytes());
        tkhd_body.extend_from_slice(&0u32.to_be_bytes());
        tkhd_body.extend_from_slice(&3u32.to_be_bytes()); // track_id = 3
        tkhd_body.extend_from_slice(&0u32.to_be_bytes());
        tkhd_body.extend_from_slice(&6000u32.to_be_bytes());
        let tkhd = make_full_box(b"tkhd", 0, [0, 0, 3], &tkhd_body);

        // mdhd v0: creation(4) + mod(4) + timescale(4) + duration(4) + lang(2) + pre_defined(2)
        let mut mdhd_body = Vec::new();
        mdhd_body.extend_from_slice(&0u32.to_be_bytes());
        mdhd_body.extend_from_slice(&0u32.to_be_bytes());
        mdhd_body.extend_from_slice(&1000u32.to_be_bytes()); // timescale = 1000
        mdhd_body.extend_from_slice(&6000u32.to_be_bytes());
        mdhd_body.extend_from_slice(&pack_iso639_2("eng").to_be_bytes());
        mdhd_body.extend_from_slice(&0u16.to_be_bytes());
        let mdhd = make_full_box(b"mdhd", 0, [0, 0, 0], &mdhd_body);

        // hdlr: pre_defined(4) + handler_type(4) + reserved(12) + name\0
        let mut hdlr_body = Vec::new();
        hdlr_body.extend_from_slice(&0u32.to_be_bytes());
        hdlr_body.extend_from_slice(b"sbtl");
        hdlr_body.extend_from_slice(&[0u8; 12]);
        hdlr_body.extend_from_slice(b"English Subtitles\0");
        let hdlr = make_full_box(b"hdlr", 0, [0, 0, 0], &hdlr_body);

        // stsd: entry_count(4) + tx3g sample entry box
        let tx3g_entry = make_box(b"tx3g", &[0u8; 8]);
        let mut stsd_body = Vec::new();
        stsd_body.extend_from_slice(&1u32.to_be_bytes());
        stsd_body.extend_from_slice(&tx3g_entry);
        let stsd = make_full_box(b"stsd", 0, [0, 0, 0], &stsd_body);

        // stts: 3 samples with durations 2000ms, 1000ms (empty), 3000ms
        let mut stts_body = Vec::new();
        stts_body.extend_from_slice(&3u32.to_be_bytes());
        stts_body.extend_from_slice(&1u32.to_be_bytes());
        stts_body.extend_from_slice(&2000u32.to_be_bytes());
        stts_body.extend_from_slice(&1u32.to_be_bytes());
        stts_body.extend_from_slice(&1000u32.to_be_bytes());
        stts_body.extend_from_slice(&1u32.to_be_bytes());
        stts_body.extend_from_slice(&3000u32.to_be_bytes());
        let stts = make_full_box(b"stts", 0, [0, 0, 0], &stts_body);

        // stsc: 1 entry (first_chunk=1, samples_per_chunk=3, sdi=1)
        let mut stsc_body = Vec::new();
        stsc_body.extend_from_slice(&1u32.to_be_bytes());
        stsc_body.extend_from_slice(&1u32.to_be_bytes());
        stsc_body.extend_from_slice(&3u32.to_be_bytes());
        stsc_body.extend_from_slice(&1u32.to_be_bytes());
        let stsc = make_full_box(b"stsc", 0, [0, 0, 0], &stsc_body);

        // stsz: constant_size=0, sample_count=3, [s1.len(), s2.len(), s3.len()]
        let mut stsz_body = Vec::new();
        stsz_body.extend_from_slice(&0u32.to_be_bytes());
        stsz_body.extend_from_slice(&3u32.to_be_bytes());
        stsz_body.extend_from_slice(&(s1.len() as u32).to_be_bytes());
        stsz_body.extend_from_slice(&(s2.len() as u32).to_be_bytes());
        stsz_body.extend_from_slice(&(s3.len() as u32).to_be_bytes());
        let stsz = make_full_box(b"stsz", 0, [0, 0, 0], &stsz_body);

        // stco: 1 chunk at mdat_payload_offset
        let mut stco_body = Vec::new();
        stco_body.extend_from_slice(&1u32.to_be_bytes());
        stco_body.extend_from_slice(&mdat_payload_offset.to_be_bytes());
        let stco = make_full_box(b"stco", 0, [0, 0, 0], &stco_body);

        let mut stbl_payload = Vec::new();
        stbl_payload.extend_from_slice(&stsd);
        stbl_payload.extend_from_slice(&stts);
        stbl_payload.extend_from_slice(&stsc);
        stbl_payload.extend_from_slice(&stsz);
        stbl_payload.extend_from_slice(&stco);
        let stbl = make_box(b"stbl", &stbl_payload);

        let minf = make_box(b"minf", &stbl);

        let mut mdia_payload = Vec::new();
        mdia_payload.extend_from_slice(&mdhd);
        mdia_payload.extend_from_slice(&hdlr);
        mdia_payload.extend_from_slice(&minf);
        let mdia = make_box(b"mdia", &mdia_payload);

        let mut trak_payload = Vec::new();
        trak_payload.extend_from_slice(&tkhd);
        trak_payload.extend_from_slice(&mdia);
        let trak = make_box(b"trak", &trak_payload);

        let moov = make_box(b"moov", &trak);

        let mut mp4 = Vec::new();
        mp4.extend_from_slice(&ftyp);
        mp4.extend_from_slice(&mdat);
        mp4.extend_from_slice(&moov);
        mp4
    }

    #[test]
    fn synthetic_mp4_lists_and_extracts_tx3g_subtitles() {
        let mp4 = build_synthetic_mp4();
        let mut cursor = Cursor::new(mp4.as_slice());

        let tracks = list_mp4_subtitle_tracks_from_reader(&mut cursor).unwrap();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].track_index, 0);
        assert_eq!(tracks[0].track_id, 3);
        assert_eq!(tracks[0].codec, "tx3g");
        assert_eq!(tracks[0].language, "en");
        assert_eq!(tracks[0].raw_language, "eng");
        assert_eq!(tracks[0].title, "English Subtitles");
        assert_eq!(tracks[0].cue_count, 2);

        let (info, cues) = extract_mp4_subtitle_cues_from_reader(&mut cursor, 0).unwrap();
        assert_eq!(info.cue_count, 2);
        assert_eq!(
            cues,
            vec![
                SubtitleCue {
                    start: 0.0,
                    end: 2.0,
                    text: "Hello World".to_string(),
                },
                SubtitleCue {
                    start: 3.0,
                    end: 6.0,
                    text: "Second line".to_string(),
                },
            ]
        );
    }

    #[test]
    fn reflows_wrapped_same_language_lines_while_keeping_bilingual_and_dialogue() {
        let raw = "to chase a higher glory and serve\nin the United States Marine Corps.\n为了追求更高的荣耀加入美国海军陆战队";
        assert_eq!(
            normalize_cue_text(raw),
            "to chase a higher glory and serve in the United States Marine Corps.\n为了追求更高的荣耀加入美国海军陆战队"
        );
        assert_eq!(
            normalize_cue_text("- Hello.\n- Hi there."),
            "- Hello.\n- Hi there."
        );
        assert_eq!(
            normalize_cue_text("おはようございます\n早上好"),
            "おはようございます\n早上好"
        );
    }

    #[test]
    fn non_mp4_data_returns_empty_tracks_gracefully() {
        let matroska_header = [0x1Au8, 0x45, 0xDF, 0xA3, 0x01, 0x00, 0x00, 0x00, 0x00];
        let mut cursor = Cursor::new(matroska_header.as_slice());
        let tracks = list_mp4_subtitle_tracks_from_reader(&mut cursor).unwrap();
        assert!(tracks.is_empty());

        let non_mp4_path = Path::new("nonexistent_video.mkv");
        assert!(list_mp4_subtitle_tracks(non_mp4_path).unwrap().is_empty());
    }

    #[test]
    fn decodes_and_normalizes_packed_iso639_2_languages() {
        assert_eq!(decode_packed_iso639_2(pack_iso639_2("eng")), "eng");
        assert_eq!(normalize_iso639_2("eng"), "en");

        assert_eq!(decode_packed_iso639_2(pack_iso639_2("jpn")), "jpn");
        assert_eq!(normalize_iso639_2("jpn"), "ja");

        assert_eq!(decode_packed_iso639_2(pack_iso639_2("zho")), "zho");
        assert_eq!(normalize_iso639_2("zho"), "zh");
        assert_eq!(normalize_iso639_2("chi"), "zh");
        assert_eq!(normalize_iso639_2("cmn"), "zh");

        assert_eq!(decode_packed_iso639_2(pack_iso639_2("und")), "und");
        assert_eq!(normalize_iso639_2("und"), "auto");
        assert_eq!(normalize_iso639_2(""), "auto");
        assert_eq!(decode_packed_iso639_2(0), "");
    }

    #[test]
    fn decodes_wvtt_vttc_payl_sample() {
        let payl = make_box(b"payl", b"WebVTT line 1\r\nWebVTT line 2");
        let vttc = make_box(b"vttc", &payl);
        assert_eq!(
            decode_wvtt_sample(&vttc),
            Some("WebVTT line 1 WebVTT line 2".to_string())
        );

        let vtte = make_box(b"vtte", &[]);
        assert_eq!(decode_wvtt_sample(&vtte), None);
    }

    #[test]
    fn merges_bilingual_cues_with_overlapping_and_unmatched_entries() {
        let primary = vec![
            SubtitleCue {
                start: 1.0,
                end: 3.0,
                text: "おはようございます".to_string(),
            },
            SubtitleCue {
                start: 5.0,
                end: 7.0,
                text: "元気ですか".to_string(),
            },
        ];
        let secondary = vec![
            SubtitleCue {
                start: 0.0,
                end: 0.5,
                text: "（开场）".to_string(),
            },
            SubtitleCue {
                start: 1.1,
                end: 2.9,
                text: "早上好".to_string(),
            },
            SubtitleCue {
                start: 5.5,
                end: 5.52, // short cue matched via midpoint containment
                text: "你好吗".to_string(),
            },
            SubtitleCue {
                start: 9.0,
                end: 10.0,
                text: "（结束）".to_string(),
            },
        ];

        let merged = merge_bilingual_cues(&primary, &secondary);
        assert_eq!(
            merged,
            vec![
                SubtitleCue {
                    start: 0.0,
                    end: 0.5,
                    text: "（开场）".to_string(),
                },
                SubtitleCue {
                    start: 1.0,
                    end: 3.0,
                    text: "おはようございます\n早上好".to_string(),
                },
                SubtitleCue {
                    start: 5.0,
                    end: 7.0,
                    text: "元気ですか\n你好吗".to_string(),
                },
                SubtitleCue {
                    start: 9.0,
                    end: 10.0,
                    text: "（结束）".to_string(),
                },
            ]
        );
    }
}
