import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AddHfModelRequest,
  AppUpdateInfo,
  AsrDoneEvent,
  AsrErrorEvent,
  AsrSegmentEvent,
  AsrStatusEvent,
  AudioCacheDirApplyResult,
  AudioCacheDirInfo,
  AudioDecodeDoneEvent,
  AudioDecodeErrorEvent,
  AudioDecodeStatusEvent,
  CachedTranscriptMeta,
  DecodedAudioInfo,
  EmbeddedSubtitleTrack,
  ExportFormat,
  ExtractedSubtitleResult,
  FuriganaStatusDto,
  HfRepoInspectResult,
  ModelDownloadProgressEvent,
  ModelsDirApplyResult,
  ModelsOverview,
  OpenedMedia,
  ProofreadPatch,
  ProofreadRequest,
  RecentVideo,
  RubyToken,
  TranscribeRequest,
  TranscriptSegment,
} from "../types";

export async function pickVideoFile(texts?: {
  title?: string;
  filterName?: string;
}): Promise<string | null> {
  const selected = await open({
    multiple: false,
    title: texts?.title ?? "选择本地视频或音频文件",
    filters: [
      {
        name: texts?.filterName ?? "视频与音频",
        extensions: ["mp4", "webm", "mov", "m4v", "m4a", "mp3", "wav", "ogg", "flac", "mkv"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickLocalModelPath(
  isDirectory: boolean,
  texts?: { dirTitle?: string; fileTitle?: string; filterName?: string }
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: isDirectory,
    title: isDirectory
      ? texts?.dirTitle ?? "选择 SenseVoice 模型目录"
      : texts?.fileTitle ?? "选择本地模型文件 (.bin / .onnx)",
    filters: isDirectory
      ? undefined
      : [
          {
            name: texts?.filterName ?? "模型文件",
            extensions: ["bin", "gguf", "onnx"],
          },
        ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickModelsDirectory(
  defaultPath?: string,
  title?: string
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: true,
    defaultPath,
    title: title ?? "选择模型安装目录",
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickAudioCacheDirectory(
  defaultPath?: string,
  title?: string
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: true,
    defaultPath,
    title: title ?? "选择音频缓存保存目录",
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickExportSavePath(
  defaultName: string,
  format: ExportFormat,
  texts?: { title?: string; filterName?: string }
): Promise<string | null> {
  const extMap: Record<ExportFormat, { name: string; ext: string }> = {
    srt: { name: "SRT 字幕", ext: "srt" },
    vtt: { name: "WebVTT 字幕", ext: "vtt" },
    txt: { name: "纯文本字幕", ext: "txt" },
    md: { name: "Markdown 学习笔记", ext: "md" },
  };
  const meta = extMap[format];
  const baseName = defaultName.replace(/\.[^.]+$/, "");
  const path = await save({
    title: texts?.title ?? `导出为 ${meta.name}`,
    defaultPath: `${baseName}.${meta.ext}`,
    filters: [{ name: texts?.filterName ?? meta.name, extensions: [meta.ext] }],
  });
  return path ?? null;
}

export const api = {
  openMediaFile: (filePath: string) =>
    invoke<OpenedMedia>("open_media_file", { filePath }),

  getRecentVideos: () => invoke<RecentVideo[]>("get_recent_videos"),

  deleteRecentVideo: (fileHash: string) =>
    invoke<boolean>("delete_recent_video", { fileHash }),

  savePlaybackPosition: (fileHash: string, positionSec: number, durationSec?: number) =>
    invoke<void>("save_playback_position", {
      fileHash,
      positionSec,
      durationSec: durationSec ?? null,
    }),

  startTranscription: (req: TranscribeRequest) =>
    invoke<string>("start_transcription", { req }),

  pauseTranscription: () => invoke<void>("pause_transcription"),

  resumeTranscription: () => invoke<void>("resume_transcription"),

  cancelTranscription: () => invoke<void>("cancel_transcription"),

  getAsrGpuLoadLimit: () => invoke<number>("get_asr_gpu_load_limit"),

  setAsrGpuLoadLimit: (percent: number) =>
    invoke<number>("set_asr_gpu_load_limit", { percent }),

  decodeMediaAudio: (filePath: string, fileHash: string, forceRedecode: boolean) =>
    invoke<string>("decode_media_audio", { filePath, fileHash, forceRedecode }),

  cancelAudioDecode: () => invoke<void>("cancel_audio_decode"),

  getDecodedAudioInfo: (fileHash: string) =>
    invoke<DecodedAudioInfo | null>("get_decoded_audio_info", { fileHash }),

  deleteDecodedAudioCache: (fileHash: string) =>
    invoke<void>("delete_decoded_audio_cache", { fileHash }),

  getAudioCacheDirInfo: () =>
    invoke<AudioCacheDirInfo>("get_audio_cache_dir_info"),

  setAudioCacheDir: (dirPath: string) =>
    invoke<AudioCacheDirInfo>("set_audio_cache_dir", { dirPath }),

  resetAudioCacheDir: () =>
    invoke<AudioCacheDirInfo>("reset_audio_cache_dir"),

  applyAudioCacheDir: (dirPath: string | null, migrate: boolean) =>
    invoke<AudioCacheDirApplyResult>("apply_audio_cache_dir", { dirPath, migrate }),

  migrateAudioCacheFromDefault: () =>
    invoke<AudioCacheDirApplyResult>("migrate_audio_cache_from_default"),

  listSystemFonts: () => invoke<string[]>("list_system_fonts"),

  loadCachedTranscript: (fileHash: string, modelId: string, language: string) =>
    invoke<TranscriptSegment[] | null>("load_cached_transcript", {
      fileHash,
      modelId,
      language,
    }),

  listVideoTranscripts: (fileHash: string) =>
    invoke<CachedTranscriptMeta[]>("list_video_transcripts", { fileHash }),

  deleteCachedTranscript: (fileHash: string, modelId: string, language: string) =>
    invoke<boolean>("delete_cached_transcript", { fileHash, modelId, language }),

  setVideoActiveModel: (fileHash: string, modelId: string, language: string) =>
    invoke<void>("set_video_active_model", { fileHash, modelId, language }),

  updateSegment: (params: {
    fileHash: string;
    modelId: string;
    language: string;
    segmentIndex: number;
    text: string;
    bookmarked: boolean;
    note: string;
  }) => invoke<void>("update_segment", params),

  listModels: () => invoke<ModelsOverview>("list_models"),

  setModelsDir: (dirPath: string) =>
    invoke<ModelsOverview>("set_models_dir", { dirPath }),

  resetModelsDir: () => invoke<ModelsOverview>("reset_models_dir"),

  applyModelsDir: (dirPath: string | null, migrate: boolean) =>
    invoke<ModelsDirApplyResult>("apply_models_dir", { dirPath, migrate }),

  migrateModelsFromDefault: () =>
    invoke<ModelsDirApplyResult>("migrate_models_from_default"),

  downloadModel: (modelId: string) =>
    invoke<void>("download_model", { modelId }),

  cancelModelDownload: (modelId: string) =>
    invoke<void>("cancel_model_download", { modelId }),

  deleteModel: (modelId: string) =>
    invoke<void>("delete_model", { modelId }),

  importLocalModel: (modelId: string, localPath: string) =>
    invoke<void>("import_local_model", { modelId, localPath }),

  inspectHuggingfaceRepo: (input: string, revision?: string | null) =>
    invoke<HfRepoInspectResult>("inspect_huggingface_repo", {
      input,
      revision: revision ?? null,
    }),

  addHuggingfaceModel: (req: AddHfModelRequest) =>
    invoke<ModelsOverview>("add_huggingface_model", { req }),

  removeCustomModel: (modelId: string) =>
    invoke<ModelsOverview>("remove_custom_model", { modelId }),

  checkModelUpdates: (modelId?: string | null) =>
    invoke<ModelsOverview>("check_model_updates", { modelId: modelId ?? null }),

  upgradeModel: (modelId: string, keepBackup: boolean) =>
    invoke<ModelsOverview>("upgrade_model", { modelId, keepBackup }),

  setModelVersionPin: (modelId: string, pinned: boolean) =>
    invoke<ModelsOverview>("set_model_version_pin", { modelId, pinned }),

  rollbackModelVersion: (modelId: string) =>
    invoke<ModelsOverview>("rollback_model_version", { modelId }),

  cleanupModelBackup: (modelId: string) =>
    invoke<ModelsOverview>("cleanup_model_backup", { modelId }),

  exportTranscript: (
    savePath: string,
    format: ExportFormat,
    title: string,
    segments: TranscriptSegment[]
  ) =>
    invoke<void>("export_transcript", {
      savePath,
      format,
      title,
      segments,
    }),

  annotateJapaneseFurigana: (texts: string[]) =>
    invoke<RubyToken[][]>("annotate_japanese_furigana", { texts }),

  getFuriganaStatus: () =>
    invoke<FuriganaStatusDto>("get_furigana_status"),

  listMp4SubtitleTracks: (filePath: string) =>
    invoke<EmbeddedSubtitleTrack[]>("list_mp4_subtitle_tracks", { filePath }),

  extractMp4SubtitleTrack: (params: {
    filePath: string;
    fileHash: string;
    trackIndex: number;
    secondaryTrackIndex?: number | null;
  }) =>
    invoke<ExtractedSubtitleResult>("extract_mp4_subtitle_track", {
      filePath: params.filePath,
      fileHash: params.fileHash,
      trackIndex: params.trackIndex,
      secondaryTrackIndex: params.secondaryTrackIndex ?? null,
    }),

  checkAppUpdate: () => invoke<AppUpdateInfo>("check_app_update"),

  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  proofreadTranscriptLlm: (request: ProofreadRequest) =>
    invoke<ProofreadPatch[]>("proofread_transcript_llm", { request }),

  getMinimizeToTray: () => invoke<boolean>("get_minimize_to_tray"),

  setMinimizeToTray: (enabled: boolean) =>
    invoke<boolean>("set_minimize_to_tray", { enabled }),
};

export const events = {
  onAsrStatus: (cb: (payload: AsrStatusEvent) => void): Promise<UnlistenFn> =>
    listen<AsrStatusEvent>("asr:status", (e) => cb(e.payload)),

  onAsrSegment: (cb: (payload: AsrSegmentEvent) => void): Promise<UnlistenFn> =>
    listen<AsrSegmentEvent>("asr:segment", (e) => cb(e.payload)),

  onAsrDone: (cb: (payload: AsrDoneEvent) => void): Promise<UnlistenFn> =>
    listen<AsrDoneEvent>("asr:done", (e) => cb(e.payload)),

  onAsrError: (cb: (payload: AsrErrorEvent) => void): Promise<UnlistenFn> =>
    listen<AsrErrorEvent>("asr:error", (e) => cb(e.payload)),

  onAudioDecodeStatus: (
    cb: (payload: AudioDecodeStatusEvent) => void
  ): Promise<UnlistenFn> =>
    listen<AudioDecodeStatusEvent>("audio:decode-status", (e) => cb(e.payload)),

  onAudioDecodeDone: (
    cb: (payload: AudioDecodeDoneEvent) => void
  ): Promise<UnlistenFn> =>
    listen<AudioDecodeDoneEvent>("audio:decode-done", (e) => cb(e.payload)),

  onAudioDecodeError: (
    cb: (payload: AudioDecodeErrorEvent) => void
  ): Promise<UnlistenFn> =>
    listen<AudioDecodeErrorEvent>("audio:decode-error", (e) => cb(e.payload)),

  onModelDownloadProgress: (
    cb: (payload: ModelDownloadProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<ModelDownloadProgressEvent>("model:download-progress", (e) =>
      cb(e.payload)
    ),
};
