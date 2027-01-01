import { create } from "zustand";
import { findActiveSegmentIndex, findNearestSegmentIndex } from "../utils/time";
import type {
  AudioCacheDirInfo,
  CachedTranscriptMeta,
  DecodedAudioInfo,
  EmbeddedSubtitleTrack,
  FuriganaStatusDto,
  ModelDownloadProgressEvent,
  ModelsOverview,
  OpenedMedia,
  RecentVideo,
  RubyToken,
  SubtitleOverlayMode,
  ThemeMode,
  TranscriptSegment,
  UiLocale,
} from "../types";

const THEME_STORAGE_KEY = "cinelingo_theme";
const LOCALE_STORAGE_KEY = "cinelingo_locale";
const FONT_STORAGE_KEY = "cinelingo_font_family";
const FURIGANA_STORAGE_KEY = "cinelingo_show_furigana";
const WHISPER_BEAM_STORAGE_KEY = "cinelingo_whisper_beam_search";
const HOTWORDS_STORAGE_KEY = "cinelingo_asr_hotwords";
const DENOISE_ENABLED_STORAGE_KEY = "cinelingo_denoise_enabled";
const DENOISE_MODEL_STORAGE_KEY = "cinelingo_denoise_model_id";
const VOCAL_SEP_ENABLED_STORAGE_KEY = "cinelingo_vocal_sep_enabled";
const VOCAL_SEP_MODEL_STORAGE_KEY = "cinelingo_vocal_sep_model_id";
const DIARIZATION_ENABLED_STORAGE_KEY = "cinelingo_diarization_enabled";
const DIARIZATION_MODEL_STORAGE_KEY = "cinelingo_diarization_model_id";
const LLM_BASE_URL_STORAGE_KEY = "cinelingo_llm_base_url";
const LLM_MODEL_STORAGE_KEY = "cinelingo_llm_model";
const LLM_API_KEY_STORAGE_KEY = "cinelingo_llm_api_key";
const OVERLAY_SUBTITLE_SCALE_STORAGE_KEY = "cinelingo_overlay_subtitle_scale";
const TRANSCRIPT_SUBTITLE_SCALE_STORAGE_KEY = "cinelingo_transcript_subtitle_scale";
const DEFAULT_FONT_STACK =
  '"Inter", "Segoe UI", "Microsoft YaHei UI", "Yu Gothic UI", system-ui, -apple-system, sans-serif';

const LOCALE_HTML_LANG: Record<UiLocale, string> = {
  zh: "zh-CN",
  en: "en",
  ja: "ja",
};

const LOCALE_TITLES: Record<UiLocale, string> = {
  zh: "CineLingo · 本地 AI 视频语言学习",
  en: "CineLingo · Local AI Video Language Learning",
  ja: "CineLingo · ローカル AI 動画語学学習",
};

export function readInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "dark";
}

export function readInitialLocale(): UiLocale {
  if (typeof window === "undefined") return "zh";
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "zh" || saved === "en" || saved === "ja") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "zh";
}

export function readInitialFontFamily(): string {
  if (typeof window === "undefined") return "";
  try {
    const saved = window.localStorage.getItem(FONT_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim();
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "";
}

export function readInitialShowFurigana(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(FURIGANA_STORAGE_KEY) === "true";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return false;
}

export function readInitialWhisperBeamSearch(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(WHISPER_BEAM_STORAGE_KEY) === "true";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return false;
}

export function readInitialHotwords(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(HOTWORDS_STORAGE_KEY) ?? "";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "";
}

export function readInitialDenoiseEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DENOISE_ENABLED_STORAGE_KEY) === "true";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return false;
}

export function readInitialDenoiseModelId(): string {
  if (typeof window === "undefined") return "gtcrn-simple";
  try {
    const saved = window.localStorage.getItem(DENOISE_MODEL_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "gtcrn-simple";
}

export function readInitialVocalSepEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(VOCAL_SEP_ENABLED_STORAGE_KEY) === "true";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return false;
}

export function readInitialVocalSepModelId(): string {
  if (typeof window === "undefined") return "uvr-mdx-voc-ft";
  try {
    const saved = window.localStorage.getItem(VOCAL_SEP_MODEL_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "uvr-mdx-voc-ft";
}

export function readInitialDiarizationEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DIARIZATION_ENABLED_STORAGE_KEY) === "true";
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return false;
}

export function readInitialDiarizationModelId(): string {
  if (typeof window === "undefined") return "campplus-zh-en";
  try {
    const saved = window.localStorage.getItem(DIARIZATION_MODEL_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "campplus-zh-en";
}

function readStorageString(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  try {
    const saved = window.localStorage.getItem(key);
    if (saved !== null) return saved;
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return fallback;
}

export function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document !== "undefined") {
    const isDark = theme === "dark";
    if (document.documentElement.classList.contains("dark") !== isDark) {
      document.documentElement.classList.toggle("dark", isDark);
    }
    if (document.documentElement.style.colorScheme !== theme) {
      document.documentElement.style.colorScheme = theme;
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }
}

export function applyLocaleToDom(locale: UiLocale): void {
  if (typeof document !== "undefined") {
    const nextLang = LOCALE_HTML_LANG[locale];
    if (document.documentElement.lang !== nextLang) {
      document.documentElement.lang = nextLang;
    }
    const nextTitle = LOCALE_TITLES[locale];
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage write errors
    }
  }
}

function readScale(key: string): number { if (typeof window === "undefined") return 100; try { const r = Number(window.localStorage.getItem(key)); if (Number.isFinite(r) && r >= 75 && r <= 180) return Math.round(r); } catch {} return 100; }
export function readInitialOverlaySubtitleScale(): number { return readScale(OVERLAY_SUBTITLE_SCALE_STORAGE_KEY); }
export function readInitialTranscriptSubtitleScale(): number { return readScale(TRANSCRIPT_SUBTITLE_SCALE_STORAGE_KEY); }
function applyScale(cssVar: string, key: string, pct: number): void { const c = Math.max(75, Math.min(180, Math.round(pct))); if (typeof document !== "undefined") { const v = String(c / 100); if (document.documentElement.style.getPropertyValue(cssVar) !== v) document.documentElement.style.setProperty(cssVar, v); } if (typeof window !== "undefined") { try { window.localStorage.setItem(key, String(c)); } catch {} } }
export function applyOverlaySubtitleScaleToDom(p: number): void { applyScale("--overlay-subtitle-scale", OVERLAY_SUBTITLE_SCALE_STORAGE_KEY, p); }
export function applyTranscriptSubtitleScaleToDom(p: number): void { applyScale("--transcript-subtitle-scale", TRANSCRIPT_SUBTITLE_SCALE_STORAGE_KEY, p); }
export function applyFontToDom(fontFamily: string): void {
  const trimmed = fontFamily.trim();
  if (typeof document !== "undefined") {
    if (trimmed) {
      const escaped = trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      document.documentElement.style.setProperty(
        "--app-font-family",
        `"${escaped}", ${DEFAULT_FONT_STACK}`
      );
    } else {
      document.documentElement.style.removeProperty("--app-font-family");
    }
  }
  if (typeof window !== "undefined") {
    try {
      if (trimmed) {
        window.localStorage.setItem(FONT_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(FONT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage write errors
    }
  }
}

export interface ToastItem {
  id: number;
  title: string;
  message?: string;
  variant?: "success" | "info" | "error";
  durationMs?: number;
}
let nextToastId = 1;
interface AppStoreState {
  // Appearance & i18n
  theme: ThemeMode;
  locale: UiLocale;
  fontFamily: string;
  audioCacheDirInfo: AudioCacheDirInfo | null;

  // Media & playback
  media: OpenedMedia | null;
  embeddedSubtitleTracks: EmbeddedSubtitleTrack[];
  recentVideos: RecentVideo[];
  currentTime: number;
  activeSegmentIndex: number;
  nearestSegmentIndex: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
  volume: number;
  muted: boolean;
  seekTarget: { time: number; seq: number } | null;

  // Language learning playback controls
  loopSentenceIndex: number | null;
  shadowingPauseSec: number;
  abLoop: { a: number | null; b: number | null };
  subtitleOverlayMode: SubtitleOverlayMode;

  // Japanese Furigana
  showFurigana: boolean;
  furiganaMap: Record<number, RubyToken[]>;
  furiganaStatus: FuriganaStatusDto | null;

  // Audio decode cache (decoupled from ASR)
  decodedAudio: DecodedAudioInfo | null;
  decodeTaskId: string | null;
  decodeStage: string;
  decodeMessage: string;
  decodeProgress: number;
  decodeError: string | null;

  // ASR & transcript
  selectedModelId: string;
  selectedLanguage: string;
  useGpu: boolean;
  whisperBeamSearch: boolean;
  hotwords: string;
  denoiseEnabled: boolean;
  denoiseModelId: string;
  vocalSepEnabled: boolean;
  vocalSepModelId: string;
  diarizationEnabled: boolean;
  diarizationModelId: string;
  llmBaseUrl: string;
  llmModel: string;
  llmApiKey: string;
  overlaySubtitleScale: number;
  transcriptSubtitleScale: number;
  minimizeToTray: boolean;
  toasts: ToastItem[];
  gpuLoadLimitPercent: number;
  segments: TranscriptSegment[];
  activeTaskId: string | null;
  asrStage: string;
  asrMessage: string;
  asrProgress: number;
  asrError: string | null;
  fromCache: boolean;
  lastElapsedSec: number | null;
  cachedTranscripts: CachedTranscriptMeta[];
  activeCachedMeta: CachedTranscriptMeta | null;
  isLoadingCache: boolean;
  cacheRefreshToken: number;

  // Filtering & UI
  searchQuery: string;
  bookmarkedOnly: boolean;
  autoScroll: boolean;
  showModelModal: boolean;
  showShortcutsModal: boolean;
  showSettingsModal: boolean;

  // Models
  modelsOverview: ModelsOverview | null;
  downloadProgress: Record<string, ModelDownloadProgressEvent>;

  // Actions
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLocale: (locale: UiLocale) => void;
  setFontFamily: (fontFamily: string) => void;
  setAudioCacheDirInfo: (info: AudioCacheDirInfo | null) => void;

  setMedia: (media: OpenedMedia | null) => void;
  setEmbeddedSubtitleTracks: (tracks: EmbeddedSubtitleTrack[]) => void;
  setRecentVideos: (videos: RecentVideo[]) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  requestSeek: (time: number) => void;

  setLoopSentenceIndex: (idx: number | null) => void;
  setShadowingPauseSec: (sec: number) => void;
  setAbLoop: (ab: { a: number | null; b: number | null }) => void;
  setSubtitleOverlayMode: (mode: SubtitleOverlayMode) => void;

  setShowFurigana: (show: boolean) => void;
  setFuriganaMap: (map: Record<number, RubyToken[]>) => void;
  patchFuriganaForSegment: (segmentIndex: number, tokens: RubyToken[]) => void;
  clearFuriganaMap: () => void;
  setFuriganaStatus: (status: FuriganaStatusDto | null) => void;

  setSelectedModelId: (id: string) => void;
  setSelectedLanguage: (lang: string) => void;
  setUseGpu: (useGpu: boolean) => void;
  setWhisperBeamSearch: (enabled: boolean) => void;
  setHotwords: (hotwords: string) => void;
  setDenoiseEnabled: (enabled: boolean) => void;
  setDenoiseModelId: (modelId: string) => void;
  setVocalSepEnabled: (enabled: boolean) => void;
  setVocalSepModelId: (modelId: string) => void;
  setDiarizationEnabled: (enabled: boolean) => void;
  setDiarizationModelId: (modelId: string) => void;
  setLlmBaseUrl: (url: string) => void;
  setLlmModel: (model: string) => void;
  setLlmApiKey: (key: string) => void;
  setOverlaySubtitleScale: (percent: number) => void;
  setTranscriptSubtitleScale: (percent: number) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: number) => void;
  setGpuLoadLimitPercent: (percent: number) => void;
  setSegments: (segments: TranscriptSegment[]) => void;
  appendSegment: (segment: TranscriptSegment) => void;
  appendSegmentsBatch: (batch: TranscriptSegment[]) => void;
  patchSegment: (
    segmentIndex: number,
    patch: Partial<Pick<TranscriptSegment, "text" | "bookmarked" | "note">>
  ) => void;

  setDecodedAudio: (info: DecodedAudioInfo | null) => void;
  beginDecodeTask: (taskId: string) => void;
  updateDecodeStatus: (
    taskId: string,
    stage: string,
    message: string,
    progress: number
  ) => void;
  completeDecodeTask: (fileHash: string, info: DecodedAudioInfo) => void;
  failDecodeTask: (taskId: string, message: string) => void;

  beginAsrTask: (taskId: string) => void;
  updateAsrStatus: (taskId: string, stage: string, message: string, progress: number) => void;
  completeAsrTask: (taskId: string, elapsedSec: number, fromCache: boolean) => void;
  failAsrTask: (taskId: string, message: string) => void;
  clearAsrState: () => void;
  setCachedTranscripts: (items: CachedTranscriptMeta[]) => void;
  setIsLoadingCache: (loading: boolean) => void;
  bumpCacheRefreshToken: () => void;
  applyCachedTranscript: (
    segments: TranscriptSegment[],
    meta: CachedTranscriptMeta | null
  ) => void;
  clearTranscriptForUncached: () => void;

  setSearchQuery: (q: string) => void;
  setBookmarkedOnly: (v: boolean) => void;
  setAutoScroll: (v: boolean) => void;
  setShowModelModal: (v: boolean) => void;
  setShowShortcutsModal: (v: boolean) => void;
  setShowSettingsModal: (v: boolean) => void;

  setModelsOverview: (overview: ModelsOverview) => void;
  updateDownloadProgress: (ev: ModelDownloadProgressEvent) => void;
}

export const useAppStore = create<AppStoreState>((set) => ({
  theme: readInitialTheme(),
  locale: readInitialLocale(),
  fontFamily: readInitialFontFamily(),
  audioCacheDirInfo: null,

  media: null,
  embeddedSubtitleTracks: [],
  recentVideos: [],
  currentTime: 0,
  activeSegmentIndex: -1,
  nearestSegmentIndex: -1,
  duration: 0,
  isPlaying: false,
  playbackRate: 1.0,
  volume: 1.0,
  muted: false,
  seekTarget: null,

  loopSentenceIndex: null,
  shadowingPauseSec: 0,
  abLoop: { a: null, b: null },
  subtitleOverlayMode: "show",

  showFurigana: readInitialShowFurigana(),
  furiganaMap: {},
  furiganaStatus: null,

  decodedAudio: null,
  decodeTaskId: null,
  decodeStage: "idle",
  decodeMessage: "",
  decodeProgress: 0,
  decodeError: null,

  selectedModelId: "sensevoice-small-int8",
  selectedLanguage: "auto",
  useGpu: true,
  whisperBeamSearch: readInitialWhisperBeamSearch(),
  hotwords: readInitialHotwords(),
  denoiseEnabled: readInitialDenoiseEnabled(),
  denoiseModelId: readInitialDenoiseModelId(),
  vocalSepEnabled: readInitialVocalSepEnabled(),
  vocalSepModelId: readInitialVocalSepModelId(),
  diarizationEnabled: readInitialDiarizationEnabled(),
  diarizationModelId: readInitialDiarizationModelId(),
  llmBaseUrl: readStorageString(LLM_BASE_URL_STORAGE_KEY, "http://localhost:11434/v1"),
  llmModel: readStorageString(LLM_MODEL_STORAGE_KEY, "qwen2.5:7b"),
  llmApiKey: readStorageString(LLM_API_KEY_STORAGE_KEY, ""),
  overlaySubtitleScale: readInitialOverlaySubtitleScale(),
  transcriptSubtitleScale: readInitialTranscriptSubtitleScale(),
  minimizeToTray: false,
  toasts: [],
  gpuLoadLimitPercent: 100,
  segments: [],
  activeTaskId: null,
  asrStage: "idle",
  asrMessage: "",
  asrProgress: 0,
  asrError: null,
  fromCache: false,
  lastElapsedSec: null,
  cachedTranscripts: [],
  activeCachedMeta: null,
  isLoadingCache: false,
  cacheRefreshToken: 0,

  searchQuery: "",
  bookmarkedOnly: false,
  autoScroll: true,
  showModelModal: false,
  showShortcutsModal: false,
  showSettingsModal: false,

  modelsOverview: null,
  downloadProgress: {},

  setTheme: (theme) => {
    applyThemeToDom(theme);
    set({ theme });
  },

  toggleTheme: () =>
    set((s) => {
      const next: ThemeMode = s.theme === "dark" ? "light" : "dark";
      applyThemeToDom(next);
      return { theme: next };
    }),

  setLocale: (locale) => {
    applyLocaleToDom(locale);
    set({ locale });
  },

  setFontFamily: (fontFamily) => {
    const trimmed = fontFamily.trim();
    applyFontToDom(trimmed);
    set({ fontFamily: trimmed });
  },

  setAudioCacheDirInfo: (audioCacheDirInfo) => set({ audioCacheDirInfo }),

  setMedia: (media) =>
    set({
      media,
      embeddedSubtitleTracks: [],
      currentTime: media?.last_position_sec ?? 0,
      activeSegmentIndex: -1,
      nearestSegmentIndex: -1,
      duration: 0,
      isPlaying: false,
      loopSentenceIndex: null,
      abLoop: { a: null, b: null },
      decodedAudio: media?.decoded_audio ?? null,
      decodeTaskId: null,
      decodeStage: "idle",
      decodeMessage: "",
      decodeProgress: 0,
      decodeError: null,
      segments: [],
      furiganaMap: {},
      asrStage: "idle",
      asrMessage: "",
      asrProgress: 0,
      asrError: null,
      fromCache: false,
      lastElapsedSec: null,
      cachedTranscripts: media?.cached_transcripts ?? [],
      activeCachedMeta: null,
      isLoadingCache: false,
    }),

  setEmbeddedSubtitleTracks: (embeddedSubtitleTracks) =>
    set({ embeddedSubtitleTracks }),

  setRecentVideos: (recentVideos) => set({ recentVideos }),
  setCurrentTime: (currentTime) =>
    set((s) => {
      if (s.currentTime === currentTime) return s;
      const activeSegmentIndex = findActiveSegmentIndex(s.segments, currentTime);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(s.segments, currentTime);
      return { currentTime, activeSegmentIndex, nearestSegmentIndex };
    }),
  setDuration: (duration) => set({ duration }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackRate: (playbackRate) => set({ playbackRate }),
  setVolume: (volume) => set({ volume }),
  setMuted: (muted) => set({ muted }),
  requestSeek: (time) =>
    set((s) => {
      const clamped = Math.max(0, time);
      const activeSegmentIndex = findActiveSegmentIndex(s.segments, clamped);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(s.segments, clamped);
      return {
        seekTarget: { time: clamped, seq: (s.seekTarget?.seq ?? 0) + 1 },
        currentTime: clamped,
        activeSegmentIndex,
        nearestSegmentIndex,
      };
    }),

  setLoopSentenceIndex: (loopSentenceIndex) => set({ loopSentenceIndex }),
  setShadowingPauseSec: (shadowingPauseSec) => set({ shadowingPauseSec }),
  setAbLoop: (abLoop) => set({ abLoop }),
  setSubtitleOverlayMode: (subtitleOverlayMode) => set({ subtitleOverlayMode }),

  setShowFurigana: (showFurigana) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(FURIGANA_STORAGE_KEY, String(showFurigana));
      } catch {
        // Ignore storage write errors
      }
    }
    set({ showFurigana });
  },
  setFuriganaMap: (furiganaMap) => set({ furiganaMap }),
  patchFuriganaForSegment: (segmentIndex, tokens) =>
    set((s) => ({
      furiganaMap: {
        ...s.furiganaMap,
        [segmentIndex]: tokens,
      },
    })),
  clearFuriganaMap: () => set({ furiganaMap: {} }),
  setFuriganaStatus: (furiganaStatus) => set({ furiganaStatus }),

  setSelectedModelId: (selectedModelId) => set({ selectedModelId }),
  setSelectedLanguage: (selectedLanguage) => set({ selectedLanguage }),
  setUseGpu: (useGpu) => set({ useGpu }),
  setWhisperBeamSearch: (whisperBeamSearch) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          WHISPER_BEAM_STORAGE_KEY,
          whisperBeamSearch ? "true" : "false"
        );
      } catch {
        // Ignore storage write errors
      }
    }
    set({ whisperBeamSearch });
  },
  setHotwords: (hotwords) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(HOTWORDS_STORAGE_KEY, hotwords);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ hotwords });
  },
  setDenoiseEnabled: (denoiseEnabled) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          DENOISE_ENABLED_STORAGE_KEY,
          denoiseEnabled ? "true" : "false"
        );
      } catch {
        // Ignore storage write errors
      }
    }
    set({ denoiseEnabled });
  },
  setDenoiseModelId: (denoiseModelId) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(DENOISE_MODEL_STORAGE_KEY, denoiseModelId);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ denoiseModelId });
  },
  setVocalSepEnabled: (vocalSepEnabled) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          VOCAL_SEP_ENABLED_STORAGE_KEY,
          vocalSepEnabled ? "true" : "false"
        );
      } catch {
        // Ignore storage write errors
      }
    }
    set({ vocalSepEnabled });
  },
  setVocalSepModelId: (vocalSepModelId) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VOCAL_SEP_MODEL_STORAGE_KEY, vocalSepModelId);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ vocalSepModelId });
  },
  setDiarizationEnabled: (diarizationEnabled) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          DIARIZATION_ENABLED_STORAGE_KEY,
          diarizationEnabled ? "true" : "false"
        );
      } catch {
        // Ignore storage write errors
      }
    }
    set({ diarizationEnabled });
  },
  setDiarizationModelId: (diarizationModelId) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(DIARIZATION_MODEL_STORAGE_KEY, diarizationModelId);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ diarizationModelId });
  },
  setLlmBaseUrl: (llmBaseUrl) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LLM_BASE_URL_STORAGE_KEY, llmBaseUrl);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ llmBaseUrl });
  },
  setLlmModel: (llmModel) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LLM_MODEL_STORAGE_KEY, llmModel);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ llmModel });
  },
  setLlmApiKey: (llmApiKey) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LLM_API_KEY_STORAGE_KEY, llmApiKey);
      } catch {
        // Ignore storage write errors
      }
    }
    set({ llmApiKey });
  },
  setOverlaySubtitleScale: (p) => { const c = Math.max(75, Math.min(180, Math.round(p))); applyOverlaySubtitleScaleToDom(c); set({ overlaySubtitleScale: c }); },
  setTranscriptSubtitleScale: (p) => { const c = Math.max(75, Math.min(180, Math.round(p))); applyTranscriptSubtitleScaleToDom(c); set({ transcriptSubtitleScale: c }); },
  setMinimizeToTray: (minimizeToTray) => set({ minimizeToTray }),
  pushToast: (toast) => {
    const id = nextToastId++;
    set((st) => ({ toasts: [...st.toasts.slice(-3), { ...toast, id }] }));
    if (typeof document !== "undefined" && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try { new Notification(toast.title, { body: toast.message ?? "" }); } catch {}
    }
  },
  dismissToast: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),
  setGpuLoadLimitPercent: (gpuLoadLimitPercent) => set({ gpuLoadLimitPercent }),
  setSegments: (segments) =>
    set((s) => {
      const activeSegmentIndex = findActiveSegmentIndex(segments, s.currentTime);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(segments, s.currentTime);
      return { segments, activeSegmentIndex, nearestSegmentIndex };
    }),
  appendSegment: (segment) =>
    set((s) => {
      const segments = [...s.segments, segment];
      const activeSegmentIndex = findActiveSegmentIndex(segments, s.currentTime);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(segments, s.currentTime);
      return { segments, activeSegmentIndex, nearestSegmentIndex };
    }),
  appendSegmentsBatch: (batch) =>
    set((s) => {
      if (batch.length === 0) return s;
      const segments = s.segments.concat(batch);
      const activeSegmentIndex = findActiveSegmentIndex(segments, s.currentTime);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(segments, s.currentTime);
      return { segments, activeSegmentIndex, nearestSegmentIndex };
    }),
  patchSegment: (segmentIndex, patch) =>
    set((s) => ({
      segments: s.segments.map((seg) =>
        seg.segment_index === segmentIndex ? { ...seg, ...patch } : seg
      ),
    })),

  setDecodedAudio: (decodedAudio) =>
    set({
      decodedAudio,
      ...(decodedAudio === null
        ? {
            decodeStage: "idle",
            decodeMessage: "",
            decodeProgress: 0,
            decodeError: null,
          }
        : {}),
    }),

  beginDecodeTask: (taskId) =>
    set({
      decodeTaskId: taskId,
      decodeStage: "starting",
      decodeMessage: "正在初始化音频解码...",
      decodeProgress: 0.02,
      decodeError: null,
    }),

  updateDecodeStatus: (taskId, stage, message, progress) =>
    set((s) => {
      if (s.decodeTaskId !== taskId) return s;
      return {
        decodeStage: stage,
        decodeMessage: message,
        decodeProgress: progress,
        ...(stage === "cancelled" ? { decodeTaskId: null } : {}),
      };
    }),

  completeDecodeTask: (fileHash, info) =>
    set((s) => {
      if (s.media?.file_hash !== fileHash) return s;
      return {
        decodedAudio: info,
        decodeTaskId: null,
        decodeStage: "done",
        decodeMessage: "",
        decodeProgress: 1,
        decodeError: null,
      };
    }),

  failDecodeTask: (taskId, message) =>
    set((s) => {
      if (s.decodeTaskId !== taskId) return s;
      return {
        decodeTaskId: null,
        decodeStage: "error",
        decodeMessage: "",
        decodeError: message,
      };
    }),

  beginAsrTask: (taskId) =>
    set({
      activeTaskId: taskId,
      segments: [],
      activeSegmentIndex: -1,
      nearestSegmentIndex: -1,
      furiganaMap: {},
      asrStage: "starting",
      asrMessage: "正在初始化识别任务...",
      asrProgress: 0.02,
      asrError: null,
      fromCache: false,
      lastElapsedSec: null,
      loopSentenceIndex: null,
    }),

  updateAsrStatus: (taskId, stage, message, progress) =>
    set((s) => {
      if (s.activeTaskId !== taskId) return s;
      return {
        asrStage: stage,
        asrMessage: message,
        asrProgress: progress,
        ...(stage === "cancelled" ? { activeTaskId: null } : {}),
      };
    }),

  completeAsrTask: (taskId, elapsedSec, fromCache) =>
    set((s) => {
      if (s.activeTaskId !== taskId) return s;
      return {
        activeTaskId: null,
        asrStage: "done",
        asrMessage: fromCache ? "已从本地缓存加载" : "识别完成",
        asrProgress: 1,
        fromCache,
        lastElapsedSec: elapsedSec,
      };
    }),

  failAsrTask: (taskId, message) =>
    set((s) => {
      if (s.activeTaskId !== taskId) return s;
      return {
        activeTaskId: null,
        asrStage: "error",
        asrMessage: "",
        asrError: message,
      };
    }),

  clearAsrState: () =>
    set({
      activeTaskId: null,
      asrStage: "idle",
      asrMessage: "",
      asrProgress: 0,
      asrError: null,
      fromCache: false,
      lastElapsedSec: null,
      activeCachedMeta: null,
    }),

  setCachedTranscripts: (cachedTranscripts) => set({ cachedTranscripts }),
  setIsLoadingCache: (isLoadingCache) => set({ isLoadingCache }),
  bumpCacheRefreshToken: () =>
    set((s) => ({ cacheRefreshToken: s.cacheRefreshToken + 1 })),
  applyCachedTranscript: (segments, meta) =>
    set((s) => {
      const activeSegmentIndex = findActiveSegmentIndex(segments, s.currentTime);
      const nearestSegmentIndex =
        activeSegmentIndex >= 0
          ? activeSegmentIndex
          : findNearestSegmentIndex(segments, s.currentTime);
      return {
        segments,
        activeSegmentIndex,
        nearestSegmentIndex,
        furiganaMap: {},
        activeCachedMeta: meta,
        asrStage: "done",
        asrMessage: "已从本地缓存加载",
        asrProgress: 1,
        fromCache: true,
        asrError: null,
        lastElapsedSec: null,
        loopSentenceIndex: null,
        isLoadingCache: false,
      };
    }),
  clearTranscriptForUncached: () =>
    set({
      segments: [],
      activeSegmentIndex: -1,
      nearestSegmentIndex: -1,
      furiganaMap: {},
      activeCachedMeta: null,
      asrStage: "idle",
      asrMessage: "",
      asrProgress: 0,
      asrError: null,
      fromCache: false,
      lastElapsedSec: null,
      loopSentenceIndex: null,
      isLoadingCache: false,
    }),

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setBookmarkedOnly: (bookmarkedOnly) => set({ bookmarkedOnly }),
  setAutoScroll: (autoScroll) => set({ autoScroll }),
  setShowModelModal: (showModelModal) => set({ showModelModal }),
  setShowShortcutsModal: (showShortcutsModal) => set({ showShortcutsModal }),
  setShowSettingsModal: (showSettingsModal) => set({ showSettingsModal }),

  setModelsOverview: (modelsOverview) => set({ modelsOverview }),
  updateDownloadProgress: (ev) =>
    set((s) => {
      const next = { ...s.downloadProgress };
      if (ev.status === "done" || ev.status === "cancelled") {
        delete next[ev.model_id];
      } else {
        next[ev.model_id] = ev;
      }
      return { downloadProgress: next };
    }),
}));
