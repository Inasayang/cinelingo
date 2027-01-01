export type AsrEngineKind =
  | "whisper-rs"
  | "sensevoice-small"
  | "parakeet-tdt"
  | "qwen3-asr"
  | "cohere-transcribe"
  | "llama-gguf"
  | "tiny-asr";
export type ModelCategory = "small" | "medium" | "large" | "vad";

export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

export interface RubyToken {
  text: string;
  reading?: string | null;
  char_start: number;
  char_end: number;
}

export interface FuriganaStatusDto {
  available: boolean;
  active_dict_id?: string | null;
  active_dict_name?: string | null;
  installed_dicts: string[];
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

export interface AudioCacheDirInfo {
  cache_dir: string;
  default_cache_dir: string;
  is_custom_cache_dir: boolean;
  has_default_legacy_cache: boolean;
}

export interface MigrationSummary {
  moved_items: number;
  skipped_items: number;
  moved_bytes: number;
}

export interface AudioCacheDirApplyResult {
  info: AudioCacheDirInfo;
  migration: MigrationSummary;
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

export interface CachedTranscriptMeta {
  model_id: string;
  language: string;
  segment_count: number;
  bookmarked_count: number;
  created_at: string;
}

export interface EmbeddedSubtitleTrack {
  track_index: number;
  track_id: number;
  codec: string;
  language: string;
  raw_language: string;
  title: string;
  cue_count: number;
}

export interface ExtractedSubtitleResult {
  model_id: string;
  language: string;
  segments: TranscriptSegment[];
  cached_transcripts: CachedTranscriptMeta[];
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
  cached_transcripts: CachedTranscriptMeta[];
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

export interface ModelFileSpec {
  filename: string;
  hf_repo: string;
  hf_path: string;
}

export interface ModelFileSnapshot {
  hf_path: string;
  filename: string;
  oid: string;
  size: number;
}

export interface HfModelCandidate {
  suggested_id: string;
  suggested_name: string;
  engine: AsrEngineKind;
  precision: string;
  category: ModelCategory;
  total_bytes: number;
  size_label: string;
  entry_file: string;
  files: ModelFileSpec[];
  file_snapshots: ModelFileSnapshot[];
  hf_repo: string;
  hf_revision: string;
  commit_sha: string;
  is_direct_match: boolean;
}

export interface HfRepoInspectResult {
  repo_id: string;
  revision: string;
  commit_sha: string;
  repo_url: string;
  candidates: HfModelCandidate[];
}

export interface AddHfModelRequest {
  suggested_id?: string | null;
  name: string;
  engine: AsrEngineKind;
  precision: string;
  hf_repo: string;
  hf_revision: string;
  commit_sha?: string | null;
  entry_file: string;
  files: ModelFileSpec[];
  file_snapshots?: ModelFileSnapshot[] | null;
  total_bytes: number;
  default_language_hint?: string | null;
  pin_version: boolean;
  start_download: boolean;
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
  is_custom_model: boolean;
  hf_repo?: string | null;
  tracked_revision?: string | null;
  pinned: boolean;
  installed_commit_sha?: string | null;
  remote_commit_sha?: string | null;
  has_update: boolean;
  has_backup: boolean;
  backup_bytes: number;
  backup_commit_sha?: string | null;
}

export interface ModelsOverview {
  models_dir: string;
  default_models_dir: string;
  is_custom_models_dir: boolean;
  has_default_legacy_models: boolean;
  whisper_compiled: boolean;
  directml_enabled: boolean;
  whisper_gpu_enabled: boolean;
  models: ModelStatusDto[];
}

export interface ModelsDirApplyResult {
  overview: ModelsOverview;
  migration: MigrationSummary;
}

export interface TranscribeRequest {
  file_path: string;
  file_hash: string;
  model_id: string;
  language: string;
  force_retranscribe: boolean;
  use_gpu: boolean;
  gpu_load_limit_percent?: number;
  whisper_beam_search?: boolean;
  hotwords?: string;
  denoise_enabled?: boolean;
  denoise_model_id?: string;
  vocal_sep_enabled?: boolean;
  vocal_sep_model_id?: string;
  diarization_enabled?: boolean;
  diarization_model_id?: string;
}

export interface ProofreadSegmentInput {
  segment_index: number;
  text: string;
}

export interface ProofreadRequest {
  segments: ProofreadSegmentInput[];
  language: string;
  hotwords: string;
  base_url: string;
  api_key: string;
  model: string;
}

export interface ProofreadPatch {
  segment_index: number;
  corrected_text: string;
}

export interface AsrStatusEvent {
  task_id: string;
  stage:
    | "decoding"
    | "vad"
    | "loading_model"
    | "transcribing"
    | "pausing"
    | "paused"
    | "done"
    | "cancelled"
    | string;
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

export interface AppUpdateInfo {
  current_version: string;
  latest_version: string | null;
  has_update: boolean;
  release_url: string;
  repo_url: string;
  published_at: string | null;
}

export type ThemeMode = "dark" | "light";
export type UiLocale = "zh" | "en" | "ja";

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

export const GPU_LOAD_PRESETS = [
  { value: 100, label: "100% 全速", shortLabel: "100%", desc: "全速识别（最高效率）" },
  { value: 75, label: "75% 均衡", shortLabel: "75%", desc: "边看视频边识别更流畅" },
  { value: 50, label: "50% 节能", shortLabel: "50%", desc: "显著降低 GPU 占用与发热噪音" },
  { value: 25, label: "25% 后台", shortLabel: "25%", desc: "后台低占用运行" },
] as const;
