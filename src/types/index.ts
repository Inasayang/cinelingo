export type AsrEngineKind =
  | "whisper-rs"
  | "sensevoice-small"
  | "parakeet-tdt"
  | "qwen3-asr";
export type ModelCategory = "small" | "medium" | "large" | "vad";

export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: number;
  segment_index: number;
  start: number;
  end: number;
  text: string;
  language?: string | null;
  emotion?: string | null;
  event?: string | null;
  words: WordTimestamp[];
  bookmarked: boolean;
  note: string;
}

export interface DecodedAudioInfo {
  file_hash: string;
  wav_path: string;
  duration_sec: number;
  source_sample_rate: number;
  source_channels: number;
  file_size_bytes: number;
  created_at: string;
}

export interface AudioDecodeStatusEvent {
  task_id: string;
  file_hash: string;
  stage: string;
  message: string;
  progress: number;
}

export interface AudioDecodeDoneEvent {
  task_id: string;
  file_hash: string;
  info: DecodedAudioInfo;
  from_cache: boolean;
}

export interface AudioDecodeErrorEvent {
  task_id: string;
  file_hash: string;
  message: string;
}

export interface OpenedMedia {
  media_url: string;
  file_path: string;
  file_name: string;
  file_hash: string;
  last_position_sec: number;
  last_model_id?: string | null;
  last_language?: string | null;
  cached_models: string[];
  is_browser_friendly: boolean;
  decoded_audio?: DecodedAudioInfo | null;
}

export interface RecentVideo {
  file_hash: string;
  file_path: string;
  file_name: string;
  duration_sec: number;
  last_position_sec: number;
  last_model_id?: string | null;
  last_language?: string | null;
  last_opened_at: string;
  cached_models: string[];
}

export interface ModelStatusDto {
  id: string;
  name: string;
  engine: AsrEngineKind;
  category: ModelCategory;
  precision: string;
  is_vad: boolean;
  gpu_support: string;
  supported_languages: string;
  short_lang_hint: string;
  default_language_hint?: string | null;
  description: string;
  size_label: string;
  ram_hint: string;
  recommended_for: string;
  downloaded: boolean;
  disk_bytes: number;
  local_path: string;
  is_custom_path: boolean;
}

export interface ModelsOverview {
  use_mirror: boolean;
  models_dir: string;
  default_models_dir: string;
  is_custom_models_dir: boolean;
  whisper_compiled: boolean;
  directml_enabled: boolean;
  whisper_gpu_enabled: boolean;
  models: ModelStatusDto[];
}

export interface TranscribeRequest {
  file_path: string;
  file_hash: string;
  model_id: string;
  language: string;
  force_retranscribe: boolean;
  use_gpu: boolean;
}

export interface AsrStatusEvent {
  task_id: string;
  stage: "decoding" | "vad" | "loading_model" | "transcribing" | "done" | "cancelled" | string;
  message: string;
  progress: number;
}

export interface AsrSegmentEvent {
  task_id: string;
  segment: TranscriptSegment;
}

export interface AsrDoneEvent {
  task_id: string;
  total_segments: number;
  elapsed_sec: number;
  from_cache: boolean;
}

export interface AsrErrorEvent {
  task_id: string;
  message: string;
}

export interface ModelDownloadProgressEvent {
  model_id: string;
  file_name: string;
  downloaded_bytes: number;
  total_bytes: number;
  progress: number;
  speed_bps: number;
  status: "downloading" | "done" | "cancelled" | "error";
  error?: string | null;
}

export type SubtitleOverlayMode = "show" | "blur" | "hide";
export type ExportFormat = "srt" | "vtt" | "txt" | "md";

export const LANGUAGE_OPTIONS = [
  { value: "auto", label: "自动检测 (Auto)" },
  { value: "en", label: "英语 (English)" },
  { value: "zh", label: "中文 (Mandarin)" },
  { value: "ja", label: "日语 (日本語)" },
  { value: "ko", label: "韩语 (한국어)" },
  { value: "yue", label: "粤语 (Cantonese)" },
  { value: "fr", label: "法语 (Français)" },
  { value: "de", label: "德语 (Deutsch)" },
  { value: "es", label: "西班牙语 (Español)" },
] as const;

export const PLAYBACK_RATES = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0] as const;
