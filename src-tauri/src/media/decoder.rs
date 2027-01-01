use crate::media::preprocess::AudioPreprocessor;
use anyhow::{anyhow, Context, Result};
use rubato::{FftFixedInOut, Resampler};
use std::{
    fs::File,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use symphonia::core::{
    audio::SampleBuffer,
    codecs::{DecoderOptions, CODEC_TYPE_NULL},
    errors::Error as SymphoniaError,
    formats::FormatOptions,
    io::{MediaSourceStream, MediaSourceStreamOptions},
    meta::MetadataOptions,
    probe::Hint,
};

pub const TARGET_SAMPLE_RATE: u32 = 16_000;

#[derive(Debug, Clone)]
pub struct DecodedAudio {
    pub samples_16k: Vec<f32>,
    pub duration_sec: f64,
    pub source_sample_rate: u32,
    pub source_channels: usize,
}

pub trait AudioDecoder: Send + Sync {
    fn decode_to_16k_mono(
        &self,
        path: &Path,
        cancel: &Arc<AtomicBool>,
        on_progress: &mut dyn FnMut(f64, Option<f64>),
    ) -> Result<DecodedAudio>;
}

pub struct SymphoniaAudioDecoder;

impl SymphoniaAudioDecoder {
    /// Decodes and streams 16kHz mono PCM blocks to `on_16k_chunk` as they are produced
    /// (~2s batches), enabling downstream consumers (such as Silero VAD) to run in parallel
    /// with decoding instead of waiting for EOF.
    pub fn decode_to_16k_mono_streaming(
        &self,
        path: &Path,
        cancel: &Arc<AtomicBool>,
        on_progress: &mut dyn FnMut(f64, Option<f64>),
        on_16k_chunk: &mut dyn FnMut(&[f32]) -> Result<()>,
    ) -> Result<DecodedAudio> {
        let file = File::open(path)
            .with_context(|| format!("无法打开本地媒体文件: {}", path.display()))?;
        let mss = MediaSourceStream::new(
            Box::new(file),
            MediaSourceStreamOptions {
                buffer_len: 256 * 1024,
            },
        );

        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(&ext.to_ascii_lowercase());
        }

        let probed = symphonia::default::get_probe()
            .format(
                &hint,
                mss,
                &FormatOptions {
                    enable_gapless: true,
                    ..Default::default()
                },
                &MetadataOptions::default(),
            )
            .map_err(|e| {
                anyhow!(
                    "当前无 FFmpeg 模式下无法识别该媒体封装格式 ({})。推荐使用 MP4 (H.264/AAC)、WebM、MOV、M4A、MP3 或 WAV 文件。",
                    e
                )
            })?;

        let mut format = probed.format;
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| anyhow!("文件中未找到可解码的音轨"))?;

        let track_id = track.id;
        let codec_params = track.codec_params.clone();
        let source_sample_rate = codec_params
            .sample_rate
            .ok_or_else(|| anyhow!("音轨缺少采样率信息"))?;
        let source_channels = codec_params.channels.map(|c| c.count()).unwrap_or(1).max(1);
        let estimated_total_sec = codec_params
            .n_frames
            .map(|frames| frames as f64 / source_sample_rate as f64);

        let mut decoder = symphonia::default::get_codecs()
            .make(&codec_params, &DecoderOptions::default())
            .map_err(|e| {
                anyhow!(
                    "当前无 FFmpeg 模式下不支持该音频编码 ({})。例如 AC3/DTS 音轨暂不支持，建议转换为 AAC/MP4 或 WAV/MP3。",
                    e
                )
            })?;

        let expected_16k_len = estimated_total_sec
            .map(|s| (s * TARGET_SAMPLE_RATE as f64).ceil() as usize + 1024)
            .unwrap_or(TARGET_SAMPLE_RATE as usize * 60);
        let mut samples_16k: Vec<f32> = Vec::with_capacity(expected_16k_len);

        let mut streaming_resampler = if source_sample_rate != TARGET_SAMPLE_RATE {
            let chunk_size = 4096usize;
            let resampler = FftFixedInOut::<f32>::new(
                source_sample_rate as usize,
                TARGET_SAMPLE_RATE as usize,
                chunk_size,
                1,
            )
            .map_err(|e| {
                anyhow!("初始化重采样器失败 ({source_sample_rate}Hz -> 16000Hz): {e}")
            })?;
            let max_in = resampler.input_frames_max();
            Some((
                resampler,
                Vec::<f32>::with_capacity(max_in * 2),
                vec![vec![0.0_f32; max_in]],
            ))
        } else {
            None
        };

        let mut sample_buf: Option<SampleBuffer<f32>> = None;
        let mut decoded_frames: u64 = 0;
        let mut total_src_mono_samples: usize = 0;
        let mut last_reported_sec: f64 = -1.0;
        let mut streamed_cursor: usize = 0;
        let mut preprocessor = AudioPreprocessor::new_16k_default();
        const STREAM_BATCH_SAMPLES: usize = 32_768; // ~2.05s at 16kHz

        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("任务已取消"));
            }

            let packet = match format.next_packet() {
                Ok(packet) => packet,
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    break;
                }
                Err(SymphoniaError::ResetRequired) => {
                    decoder.reset();
                    continue;
                }
                Err(err) => {
                    tracing::warn!("Symphonia packet read ended with warning: {err}");
                    break;
                }
            };

            if packet.track_id() != track_id {
                continue;
            }

            let audio_buf = match decoder.decode(&packet) {
                Ok(buf) => buf,
                Err(SymphoniaError::DecodeError(msg)) => {
                    tracing::debug!("Skipping corrupted audio packet: {msg}");
                    continue;
                }
                Err(SymphoniaError::IoError(_)) => break,
                Err(err) => return Err(anyhow!("音频解码失败: {err}")),
            };

            let spec = *audio_buf.spec();
            let channels = spec.channels.count().max(1);
            let frames = audio_buf.frames();

            let buf = sample_buf.get_or_insert_with(|| {
                SampleBuffer::<f32>::new(audio_buf.capacity() as u64, spec)
            });
            if buf.capacity() < frames * channels {
                *buf = SampleBuffer::<f32>::new(audio_buf.capacity() as u64, spec);
            }

            buf.copy_interleaved_ref(audio_buf);
            let samples = buf.samples();

            if let Some((ref mut resampler, ref mut pending, ref mut input_buf)) =
                streaming_resampler
            {
                let before = pending.len();
                downmix_interleaved_to_mono(samples, channels, pending);
                total_src_mono_samples += pending.len() - before;

                let mut consumed = 0usize;
                loop {
                    let needed = resampler.input_frames_next();
                    if pending.len() - consumed < needed {
                        break;
                    }
                    input_buf[0].resize(needed, 0.0);
                    input_buf[0].copy_from_slice(&pending[consumed..consumed + needed]);
                    let out_chunks = resampler
                        .process(input_buf, None)
                        .map_err(|e| anyhow!("重采样过程失败: {e}"))?;
                    samples_16k.extend_from_slice(&out_chunks[0]);
                    consumed += needed;
                }
                if consumed > 0 {
                    pending.drain(..consumed);
                }
            } else {
                let before = samples_16k.len();
                downmix_interleaved_to_mono(samples, channels, &mut samples_16k);
                total_src_mono_samples += samples_16k.len() - before;
            }

            decoded_frames += frames as u64;
            if samples_16k.len() - streamed_cursor >= STREAM_BATCH_SAMPLES {
                let chunk = &mut samples_16k[streamed_cursor..];
                preprocessor.process_in_place(chunk);
                on_16k_chunk(chunk)?;
                streamed_cursor = samples_16k.len();
            }

            let current_sec = decoded_frames as f64 / source_sample_rate as f64;
            if current_sec - last_reported_sec >= 0.5 {
                last_reported_sec = current_sec;
                on_progress(current_sec, estimated_total_sec);
            }
        }

        if total_src_mono_samples == 0 {
            return Err(anyhow!("解码完成但未提取到任何音频数据"));
        }

        if let Some((mut resampler, pending, mut input_buf)) = streaming_resampler {
            if !pending.is_empty() {
                let needed = resampler.input_frames_next();
                input_buf[0].resize(needed, 0.0);
                let copy_len = pending.len().min(needed);
                input_buf[0][..copy_len].copy_from_slice(&pending[..copy_len]);
                if copy_len < needed {
                    input_buf[0][copy_len..needed].fill(0.0);
                }
                let out_chunks = resampler
                    .process(&input_buf, None)
                    .map_err(|e| anyhow!("重采样尾块失败: {e}"))?;
                samples_16k.extend_from_slice(&out_chunks[0]);
            }
            let expected_len = ((total_src_mono_samples as f64) * (TARGET_SAMPLE_RATE as f64)
                / (source_sample_rate as f64))
                .ceil() as usize;
            if samples_16k.len() > expected_len {
                samples_16k.truncate(expected_len);
            }
        }

        if streamed_cursor < samples_16k.len() {
            let tail = &mut samples_16k[streamed_cursor..];
            preprocessor.process_in_place(tail);
            on_16k_chunk(tail)?;
        }

        let duration_sec = samples_16k.len() as f64 / TARGET_SAMPLE_RATE as f64;
        on_progress(duration_sec, Some(duration_sec));

        Ok(DecodedAudio {
            samples_16k,
            duration_sec,
            source_sample_rate,
            source_channels,
        })
    }
}

impl AudioDecoder for SymphoniaAudioDecoder {
    fn decode_to_16k_mono(
        &self,
        path: &Path,
        cancel: &Arc<AtomicBool>,
        on_progress: &mut dyn FnMut(f64, Option<f64>),
    ) -> Result<DecodedAudio> {
        self.decode_to_16k_mono_streaming(path, cancel, on_progress, &mut |_| Ok(()))
    }
}

#[inline]
fn downmix_interleaved_to_mono(samples: &[f32], channels: usize, out: &mut Vec<f32>) {
    match channels {
        1 => out.extend_from_slice(samples),
        2 => {
            out.reserve(samples.len() / 2);
            out.extend(samples.chunks_exact(2).map(|pair| (pair[0] + pair[1]) * 0.5_f32));
        }
        _ => {
            let inv_ch = 1.0_f32 / channels as f32;
            out.reserve(samples.len() / channels);
            out.extend(samples.chunks_exact(channels).map(|frame| {
                let sum: f32 = frame.iter().copied().sum();
                sum * inv_ch
            }));
        }
    }
}

pub fn resample_mono_to_16k(input: &[f32], src_rate: u32) -> Result<Vec<f32>> {
    if src_rate == TARGET_SAMPLE_RATE {
        return Ok(input.to_vec());
    }
    if input.is_empty() {
        return Ok(Vec::new());
    }

    let chunk_size = 4096usize;
    let mut resampler = FftFixedInOut::<f32>::new(
        src_rate as usize,
        TARGET_SAMPLE_RATE as usize,
        chunk_size,
        1,
    )
    .map_err(|e| anyhow!("初始化重采样器失败 ({src_rate}Hz -> 16000Hz): {e}"))?;

    let frames_needed = resampler.input_frames_max();
    let expected_len =
        ((input.len() as f64) * (TARGET_SAMPLE_RATE as f64) / (src_rate as f64)).ceil() as usize;
    let mut output = Vec::with_capacity(expected_len + 1024);

    let mut pos = 0usize;
    let mut input_buf = vec![vec![0.0_f32; frames_needed]];

    while pos < input.len() {
        let needed = resampler.input_frames_next();
        input_buf[0].resize(needed, 0.0);
        let available = input.len() - pos;
        let copy_len = available.min(needed);
        input_buf[0][..copy_len].copy_from_slice(&input[pos..pos + copy_len]);
        if copy_len < needed {
            input_buf[0][copy_len..needed].fill(0.0);
        }

        let out_chunks = resampler
            .process(&input_buf, None)
            .map_err(|e| anyhow!("重采样过程失败: {e}"))?;
        output.extend_from_slice(&out_chunks[0]);
        pos += copy_len;
    }

    // Trim padding beyond true target duration
    if output.len() > expected_len {
        output.truncate(expected_len);
    }

    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn test_resample_48k_to_16k() {
        let src_rate = 48_000u32;
        let duration = 1.0_f32;
        let n = (src_rate as f32 * duration) as usize;
        let sine: Vec<f32> = (0..n)
            .map(|i| (2.0 * std::f32::consts::PI * 440.0 * i as f32 / src_rate as f32).sin() * 0.5)
            .collect();

        let resampled = resample_mono_to_16k(&sine, src_rate).unwrap();
        assert!((resampled.len() as isize - 16_000).abs() <= 16);
        let rms: f32 =
            (resampled.iter().map(|x| x * x).sum::<f32>() / resampled.len() as f32).sqrt();
        assert!(rms > 0.25 && rms < 0.45, "unexpected RMS: {rms}");
    }

    #[test]
    fn test_decode_wav_file() {
        let tmp = std::env::temp_dir().join("cinelingo_test_44k.wav");
        let sample_rate = 44_100u32;
        let channels = 2u16;
        let num_frames = sample_rate as usize / 2; // 0.5s
        let data_bytes = (num_frames * channels as usize * 2) as u32;

        let mut f = File::create(&tmp).unwrap();
        f.write_all(b"RIFF").unwrap();
        f.write_all(&(36 + data_bytes).to_le_bytes()).unwrap();
        f.write_all(b"WAVE").unwrap();
        f.write_all(b"fmt ").unwrap();
        f.write_all(&16u32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap(); // PCM
        f.write_all(&channels.to_le_bytes()).unwrap();
        f.write_all(&sample_rate.to_le_bytes()).unwrap();
        f.write_all(&(sample_rate * channels as u32 * 2).to_le_bytes())
            .unwrap();
        f.write_all(&(channels * 2).to_le_bytes()).unwrap();
        f.write_all(&16u16.to_le_bytes()).unwrap();
        f.write_all(b"data").unwrap();
        f.write_all(&data_bytes.to_le_bytes()).unwrap();

        for i in 0..num_frames {
            let v = ((2.0 * std::f32::consts::PI * 300.0 * i as f32 / sample_rate as f32).sin()
                * 12000.0) as i16;
            f.write_all(&v.to_le_bytes()).unwrap();
            f.write_all(&v.to_le_bytes()).unwrap();
        }
        drop(f);

        let cancel = Arc::new(AtomicBool::new(false));
        let decoder = SymphoniaAudioDecoder;
        let decoded = decoder
            .decode_to_16k_mono(&tmp, &cancel, &mut |_, _| {})
            .unwrap();
        let _ = std::fs::remove_file(&tmp);

        assert_eq!(decoded.source_sample_rate, 44_100);
        assert_eq!(decoded.source_channels, 2);
        assert!((decoded.duration_sec - 0.5).abs() < 0.05);
    }
}
