import type { Locale } from "./catalog";

export interface SiteCopy {
  nav: {
    features: string;
    engines: string;
    preview: string;
    faq: string;
    download: string;
    openMenu: string;
    closeMenu: string;
  };
  hero: {
    meta: string;
    headlinePrimary: string;
    headlineMuted: string;
    subheadline: string;
    primaryCta: string;
    secondaryCta: string;
    themeDark: string;
    themeLight: string;
    screenshotDarkLabel: string;
    screenshotLightLabel: string;
    screenshotDarkCaption: string;
    screenshotLightCaption: string;
    stats: Array<{ value: string; label: string; detail: string }>;
  };
  preview: {
    kicker: string;
    sectionTitlePrimary: string;
    sectionTitleMuted: string;
    sectionDesc: string;
    tabSandbox: string;
    tabDarkShot: string;
    tabLightShot: string;
    furiganaLabel: string;
    loopLabel: string;
    speedLabel: string;
    playBtn: string;
    pauseBtn: string;
    bookmarkBtn: string;
    bookmarkedBtn: string;
    noteLabel: string;
    notePlaceholder: string;
    hintText: string;
    activeWordLabel: string;
  };
  features: {
    kicker: string;
    sectionTitlePrimary: string;
    sectionTitleMuted: string;
    sectionDesc: string;
    items: Array<{
      num: string;
      title: string;
      summary: string;
      detail: string;
      span: "wide" | "normal";
    }>;
  };
  engines: {
    kicker: string;
    sectionTitlePrimary: string;
    sectionTitleMuted: string;
    sectionDesc: string;
    searchPlaceholder: string;
    tabs: {
      all: string;
      small: string;
      medium: string;
      large: string;
      addon: string;
    };
    columns: {
      model: string;
      backend: string;
      footprint: string;
      scenario: string;
      download: string;
    };
    directDownloadBtn: string;
    filesBtn: (count: number) => string;
    hideFilesBtn: string;
    repoLink: string;
    copyBatchCmd: string;
    copiedCmd: string;
    importHint: (modelId: string) => string;
    emptyState: string;
    resetFilter: string;
    countLabel: (shown: number, total: number) => string;
  };
  download: {
    kicker: string;
    sectionTitle: string;
    sectionDesc: string;
    versionLabel: string;
    platformRowLabel: string;
    platformRowHint: string;
    androidRowLabel: string;
    androidRowStatus: string;
    androidRowHint: string;
    androidBadgeText: string;
    androidDownloadBtn: string;
    primaryExeBtn: string;
    secondaryMsiBtn: string;
    systemReqNote: string;
    checksumLabel: string;
    sourceSectionTitle: string;
    sourceSectionDesc: string;
    copyCommand: string;
    copied: string;
    devLabel: string;
    buildLabel: string;
    reqLabel: string;
    dataDirTitle: string;
    dataDirDesc: string;
    dataDirItems: Array<{ path: string; role: string }>;
  };
  modal: {
    title: string;
    subtitle: string;
    filenameLabel: string;
    sizeLabel: string;
    shaLabel: string;
    shaPendingNotice: string;
    verifyLabel: string;
    directDownloadBtn: string;
    openReleasesBtn: string;
    downloadScriptBtn: string;
    downloadChecksumsBtn: string;
    downloadedFeedback: string;
    stepsTitle: string;
    steps: string[];
    releaseNote: string;
    releaseLiveNote: string;
    closeBtn: string;
  };
  faq: {
    kicker: string;
    sectionTitlePrimary: string;
    sectionTitleMuted: string;
    items: Array<{ q: string; a: string }>;
  };
  footer: {
    tagline: string;
    license: string;
    platform: string;
    copyright: string;
  };
  lightbox: {
    clickToZoom: string;
    close: string;
    prev: string;
    next: string;
    zoomIn: string;
    zoomOut: string;
    resetZoom: string;
    hint: string;
  };
}

export const SITE_COPY: Record<Locale, SiteCopy> = {
  zh: {
    nav: {
      features: "核心特性",
      engines: "模型库",
      preview: "交互预览",
      faq: "常见问题",
      download: "立即下载",
      openMenu: "打开导航菜单",
      closeMenu: "关闭导航菜单",
    },
    hero: {
      meta: "Windows 10 / 11 (x64) · Android 即将支持 · 纯 Rust 驱动 · MIT 开源",
      headlinePrimary: "把每一部本地视频，",
      headlineMuted: "变成你的离线精听教室。",
      subheadline:
        "纯 Rust 驱动的本地视频精听桌面软件。无需 Python 或外部 FFmpeg，内置 5 套离线语音引擎与 Vibrato 日语汉字振假名，生成可点击跳词、可单句循环、可记笔记的交互式学习字幕。",
      primaryCta: "下载 Windows 版",
      secondaryCta: "浏览 14 个离线模型",
      themeDark: "深色",
      themeLight: "浅色",
      screenshotDarkLabel: "日语精听 · SenseVoice",
      screenshotLightLabel: "英语双语 · TinyASR",
      screenshotDarkCaption:
        "实机界面：SenseVoice-Small (INT8) 日剧转写、情感标注与 Vibrato 汉字振假名（英文界面）",
      screenshotLightCaption:
        "实机界面：TinyASR English+ (INT4) 33 MB 轻量离线转写与内封中英双语字幕（日文界面）",
      stats: [
        {
          value: "5 套引擎",
          label: "离线语音识别后端",
          detail: "内置 TinyASR、SenseVoice、Parakeet TDT、Whisper 与 Qwen3-ASR，全部本地运行。",
        },
        {
          value: "11 + 3 组件",
          label: "开源模型与振假名词典",
          detail: "从 33 MB 纯 CPU 模型到 Large-v3，支持软件内管理或直接从 Hugging Face 下载。",
        },
        {
          value: "零外部依赖",
          label: "免装 Python 与 FFmpeg",
          detail: "纯 Rust 解码管线、16 kHz WAV 缓存与内置 Axum HTTP 206 流式播放，开箱即用。",
        },
        {
          value: "4 种导出",
          label: "字幕与精听笔记沉淀",
          detail: "支持单句循环、书签收藏与行内修订，一键导出 .srt / .vtt / .txt / .md。",
        },
      ],
    },
    preview: {
      kicker: "交互式精听工作台",
      sectionTitlePrimary: "每一句影视对白，",
      sectionTitleMuted: "都读得像精听讲义。",
      sectionDesc:
        "直接在线体验 CineLingo 的词级时间戳点击跳转、Vibrato 日语振假名切换、单句循环与行内学习笔记。",
      tabSandbox: "交互字幕沙盒",
      tabDarkShot: "日语振假名实机",
      tabLightShot: "英语双语实机",
      furiganaLabel: "日语振假名",
      loopLabel: "单句循环",
      speedLabel: "倍速",
      playBtn: "播放当前句",
      pauseBtn: "暂停播放",
      bookmarkBtn: "收藏此句",
      bookmarkedBtn: "已收藏",
      noteLabel: "精听笔记",
      notePlaceholder: "记录生词、连读规律或句型笔记...",
      hintText: "点击任意词元定位词级时间点，点击开关实时预览 Vibrato 振假名剥离效果。",
      activeWordLabel: "当前定位词",
    },
    features: {
      kicker: "核心架构",
      sectionTitlePrimary: "为高强度精听打磨，",
      sectionTitleMuted: "每一处工程细节。",
      sectionDesc:
        "从大文件毫秒级拖动到显存温控，每一个环节都围绕本地长期语言学习重新设计。",
      items: [
        {
          num: "01",
          title: "纯 Rust 两步解耦管线，切模型零重复解码",
          summary:
            "内置 Axum HTTP 206 Partial Content 本地流式服务，数 GB 高清电影也能毫秒级拖动。",
          detail:
            "将音轨解码（持久化 16 kHz 单声道 WAV 缓存）与 Silero VAD + 离线 ASR 彻底解耦。对比不同引擎结果时直接复用音频缓存，无需重新解包。",
          span: "wide",
        },
        {
          num: "02",
          title: "Vibrato 纯 Rust 日语振假名",
          summary: "离线形态素分析，自动剥离送假名且防误伤中文。",
          detail:
            "按需获取 UniDic（~24 MB）或轻量 IPADIC（~7.7 MB），字幕列表与视频悬浮字幕同步渲染 <ruby>。",
          span: "normal",
        },
        {
          num: "03",
          title: "GPU 动态限流与分片续传",
          summary: "100% / 75% / 50% / 25% 四档限流，边看边转不卡顿。",
          detail:
            "支持分片级暂停与恢复；同一视频按「模型 + 语言」独立缓存多份字幕，一键切换对比。",
          span: "normal",
        },
        {
          num: "04",
          title: "虚拟滚动、跟读与多格式导出",
          summary: "长电影数千条字幕流畅自动跟随，专注单句反复磨耳朵。",
          detail:
            "内置单句循环、A-B 区间复读、倍速精听、行内修订、书签筛选与 .srt / .vtt / .txt / .md 导出。",
          span: "normal",
        },
        {
          num: "05",
          title: "本地优先存储与跨盘原子迁移",
          summary: "所有模型、音频缓存与 SQLite 记录 100% 本地掌控。",
          detail:
            "内置深浅双主题、三语界面与系统字体选择器；模型库与 audio-cache 可安全迁移到任意磁盘。",
          span: "normal",
        },
      ],
    },
    engines: {
      kicker: "Hugging Face 直链",
      sectionTitlePrimary: "离线语音模型库，",
      sectionTitleMuted: "按需直链下载。",
      sectionDesc:
        "支持在软件「模型管理」内自动获取，也可以直接点击下方 Hugging Face 官方直链下载权重文件，并在软件内指定本地路径导入。",
      searchPlaceholder: "搜索模型、语种或仓库名（如 Kotoba、Parakeet、日语）",
      tabs: {
        all: "全部组件",
        small: "轻量极速",
        medium: "均衡推荐",
        large: "高精度旗舰",
        addon: "VAD 与词典",
      },
      columns: {
        model: "模型 / 引擎",
        backend: "推理后端",
        footprint: "体积 / 内存",
        scenario: "推荐场景与语种",
        download: "Hugging Face 下载",
      },
      directDownloadBtn: "直接下载",
      filesBtn: (count) => `查看 ${count} 个文件`,
      hideFilesBtn: "收起文件",
      repoLink: "仓库",
      copyBatchCmd: "复制 PowerShell 批量下载命令",
      copiedCmd: "已复制命令",
      importHint: (modelId) =>
        `下载后放入 %APPDATA%\\com.cinelingo.app\\models\\${modelId}\\ 或在软件「模型管理 → 手动指定路径」导入。`,
      emptyState: "未找到匹配的离线模型，请尝试清除筛选条件。",
      resetFilter: "重置筛选",
      countLabel: (shown, total) => `显示 ${shown} / ${total} 个组件`,
    },
    download: {
      kicker: "免费开源 · Windows 10 / 11",
      sectionTitle: "获取 CineLingo。",
      sectionDesc:
        "单一统一安装包，完整包含 5 套离线语音引擎与日语振假名支持，无需区分版本，安装后即可使用。",
      versionLabel: "版本",
      platformRowLabel: "Windows",
      platformRowHint: "单一统一版 · 支持 CUDA / DirectML / Vulkan / CPU",
      androidRowLabel: "Android",
      androidRowStatus: "即将支持",
      androidRowHint: "后续版本将原生支持安卓设备离线视频精听与字幕学习",
      androidBadgeText: "后续支持 · .apk",
      androidDownloadBtn: "下载安装包",
      primaryExeBtn: "标准安装程序",
      secondaryMsiBtn: "MSI 安装包",
      systemReqNote:
        "Windows 10 / 11 (x64) · 零外部依赖 · 数据 100% 本地保存",
      checksumLabel: "SHA-256",
      sourceSectionTitle: "开发者源码构建（Rust + Bun）",
      sourceSectionDesc:
        "全部代码 MIT 开源，开发者也可以在本地自由切换 Cargo 特性自行打包。",
      copyCommand: "复制",
      copied: "已复制",
      devLabel: "启动开发模式",
      buildLabel: "打包 Windows 安装程序",
      reqLabel: "编译环境依赖",
      dataDirTitle: "本地数据目录",
      dataDirDesc:
        "零云端上传，所有记录、缓存与模型清晰保存在本地目录，支持在设置中跨盘迁移。",
      dataDirItems: [
        { path: "cinelingo.db", role: "SQLite 数据库（设置、字幕缓存、书签、笔记与播放进度）" },
        { path: "audio-cache\\", role: "16 kHz 单声道 WAV 音频缓存（支持自定义路径跨盘迁移）" },
        { path: "models\\", role: "离线 ASR 模型、降噪/人声分离/说话人分离、Silero VAD 与 Vibrato 词典" },
        { path: "sherpa-runtime\\", role: "Qwen3-ASR 与 Cohere ONNX 隔离运行库，避免 DLL 冲突" },
        { path: "llama-runtime\\", role: "GGUF 语音模型自动下载的 llama-server 隔离运行库" },
        { path: "whisper-runtime\\", role: "Whisper GGML 自动下载的 whisper-server 隔离运行库" },
      ],
    },
    modal: {
      title: "下载 CineLingo",
      subtitle: "核对安装版本与校验指纹，直接从 GitHub Releases 获取安装包或校验脚本。",
      filenameLabel: "安装包文件",
      sizeLabel: "文件体积",
      shaLabel: "SHA-256 校验值",
      shaPendingNotice:
        "该版本在 GitHub Releases 正式发布后，此处将自动同步真实的 SHA-256 校验值与直链地址。",
      verifyLabel: "Windows PowerShell 完整性校验命令",
      directDownloadBtn: "直接下载安装包",
      openReleasesBtn: "GitHub Releases",
      downloadScriptBtn: "下载 PowerShell 安装与校验脚本 (.ps1)",
      downloadChecksumsBtn: "下载校验清单 (SHA256SUMS.txt)",
      downloadedFeedback: "文件已开始下载",
      stepsTitle: "安装与首次上手建议",
      steps: [
        "运行安装包（或使用上方 PowerShell 脚本自动下载、校验 SHA-256 并启动安装）。",
        "打开软件右上角「模型管理」，下载 Silero VAD 与一款匹配语种的 ASR 模型（或直接从本页 Hugging Face 下载）。",
        "如需学习日语，在「VAD 与词典」下载 Vibrato UniDic（~24 MB）开启汉字振假名。",
        "拖入任意本地 MP4 / MKV 视频，点击「解码音频 → 开始识别」即可离线精听。",
      ],
      releaseNote:
        "说明：本页通过 GitHub Releases API 自动获取最新已发布版本的 .exe / .msi 直链与 SHA-256。若当前版本仍处于 Draft 草稿状态，正式发布后刷新即可自动同步。",
      releaseLiveNote:
        "已通过 GitHub Releases API 实时同步最新下载地址与官方 SHA-256 摘要，点击上方按钮即可直接下载。",
      closeBtn: "关闭",
    },
    faq: {
      kicker: "常见解答",
      sectionTitlePrimary: "关于 CineLingo，",
      sectionTitleMuted: "你可能想问的。",
      items: [
        {
          q: "CineLingo 需要配置 Python 环境或自行安装 FFmpeg 吗？",
          a: "完全不需要。音视频解码、16 kHz 重采样、Silero VAD 断句、HTTP 206 流式播放与日语 Vibrato 形态素分词全部由 Rust 原生实现，安装后即可直接运行。",
        },
        {
          q: "我的轻薄本没有 NVIDIA 独立显卡，也能流畅离线转写吗？",
          a: "可以。内置的 TinyASR（33–39 MB）专为纯 CPU SIMD 极速推理设计，仅占 50–80 MB 内存；此外 SenseVoice-Small 与 NVIDIA Parakeet TDT 均支持 Windows 原生 DirectML 加速，Intel/AMD 核显同样受益，无需安装任何显卡 SDK。",
        },
        {
          q: "如何开启日语字幕的汉字振假名（振り仮名）？",
          a: "打开软件顶部「模型管理」或在页面模型库下载 Vibrato UniDic（~24 MB，推荐）或 IPADIC（~7.7 MB）。加载后字幕列表与视频悬浮字幕都会自动显示 <ruby> 注音，并自动剥离送假名、避免误标注中文字幕。",
        },
        {
          q: "下载的语音模型和解码缓存会占满 C 盘吗？",
          a: "不会。你可以在「设置」中随时将 models 与 audio-cache 目录更改到 D 盘或任意外置硬盘，软件内置原子级复制校验与安全跨盘迁移工具，不会丢失已有模型。",
        },
        {
          q: "生成的学习字幕和笔记支持导出吗？",
          a: "支持。你可以在字幕面板随时进行行内修改、添加精听笔记与书签，并一键导出为 .srt、.vtt、.txt 或 .md 格式用于外部复习。",
        },
        {
          q: "后续会支持 Android 安卓手机或平板吗？",
          a: "会的。Android 版本已在后续开发计划中，未来将支持在安卓设备上直接进行本地视频精听、离线字幕学习与笔记查看。",
        },
      ],
    },
    footer: {
      tagline: "纯 Rust 本地视频精听与离线语音学习桌面软件。",
      license: "MIT 开源协议",
      platform: "Windows 10 / 11 (x64)",
      copyright: "CineLingo Project",
    },
    lightbox: {
      clickToZoom: "点击放大查看",
      close: "关闭大图预览",
      prev: "上一张截图",
      next: "下一张截图",
      zoomIn: "放大",
      zoomOut: "缩小",
      resetZoom: "重置缩放",
      hint: "点击图片切换缩放（100% / 150% / 200%）· ← → 切换截图 · Esc 关闭",
    },
  },
  en: {
    nav: {
      features: "Features",
      engines: "Models",
      preview: "Preview",
      faq: "FAQ",
      download: "Download",
      openMenu: "Open navigation menu",
      closeMenu: "Close navigation menu",
    },
    hero: {
      meta: "Windows 10 / 11 (x64) · Android coming soon · Pure Rust · MIT Open Source",
      headlinePrimary: "Turn any local video,",
      headlineMuted: "into an offline listening classroom.",
      subheadline:
        "A pure-Rust desktop workbench for intensive video listening. Zero Python or external FFmpeg—built with 5 offline ASR engines, Vibrato Japanese Furigana, word-click seeking, sentence looping, and inline study notes.",
      primaryCta: "Download for Windows",
      secondaryCta: "Browse 14 offline models",
      themeDark: "Dark",
      themeLight: "Light",
      screenshotDarkLabel: "Japanese · SenseVoice",
      screenshotLightLabel: "English Bilingual · TinyASR",
      screenshotDarkCaption:
        "Live app: SenseVoice-Small (INT8) Japanese transcription, emotion tags, and Vibrato Furigana",
      screenshotLightCaption:
        "Live app: TinyASR English+ (INT4) 33 MB offline transcription with embedded bilingual subtitles",
      stats: [
        {
          value: "5 Engines",
          label: "Offline ASR backends",
          detail: "TinyASR, SenseVoice, Parakeet TDT, Whisper, and Qwen3-ASR—all running locally on your machine.",
        },
        {
          value: "11 + 3 Packs",
          label: "Models & Furigana packs",
          detail: "From 33 MB CPU models to Large-v3, downloadable inside the app or directly from Hugging Face.",
        },
        {
          value: "Zero Deps",
          label: "No Python or FFmpeg",
          detail: "Pure-Rust audio decoding, 16 kHz WAV caching, and built-in Axum HTTP 206 local video streaming.",
        },
        {
          value: "4 Formats",
          label: "Transcript & note export",
          detail: "Loop lines, bookmark phrases, edit inline, and export clean .srt, .vtt, .txt, or .md files.",
        },
      ],
    },
    preview: {
      kicker: "Interactive Listening Workbench",
      sectionTitlePrimary: "Every line of dialogue,",
      sectionTitleMuted: "read like a study transcript.",
      sectionDesc:
        "Try CineLingo's word-level click seeking, Vibrato Japanese Furigana annotations, sentence looping, and inline study notes right in your browser.",
      tabSandbox: "Interactive Sandbox",
      tabDarkShot: "Japanese Furigana",
      tabLightShot: "English Bilingual",
      furiganaLabel: "Furigana",
      loopLabel: "Loop Line",
      speedLabel: "Speed",
      playBtn: "Play Line",
      pauseBtn: "Pause",
      bookmarkBtn: "Bookmark",
      bookmarkedBtn: "Bookmarked",
      noteLabel: "Study Note",
      notePlaceholder: "Add vocabulary, pronunciation, or grammar notes...",
      hintText:
        "Click any word token to jump to its timestamp, or toggle Furigana to preview Vibrato okurigana stripping.",
      activeWordLabel: "Focused Word",
    },
    features: {
      kicker: "Architecture",
      sectionTitlePrimary: "Built for daily immersion,",
      sectionTitleMuted: "down to every detail.",
      sectionDesc:
        "Every stage—from instant multi-gigabyte video scrubbing to GPU thermal throttling—is designed for local study.",
      items: [
        {
          num: "01",
          title: "Decoupled pure-Rust pipeline with zero re-decoding",
          summary:
            "Built-in Axum HTTP 206 server enables instant scrubbing across multi-gigabyte films.",
          detail:
            "Audio decoding (16 kHz mono WAV cache) is completely decoupled from Silero VAD + offline ASR, so switching engines never re-decodes the video.",
          span: "wide",
        },
        {
          num: "02",
          title: "Pure-Rust Vibrato Japanese Furigana",
          summary: "Offline morphological analysis with automatic okurigana stripping.",
          detail:
            "Download UniDic (~24 MB) or IPADIC (~7.7 MB) on demand to render synchronized <ruby> readings while leaving Chinese subtitles untouched.",
          span: "normal",
        },
        {
          num: "03",
          title: "Dynamic GPU load cap & resumable chunks",
          summary: "Throttle GPU load at 100% / 75% / 50% / 25% while watching.",
          detail:
            "Pause or resume between chunks and keep independent subtitle caches per (model, language) pair.",
          span: "normal",
        },
        {
          num: "04",
          title: "Virtualized shadowing & 4-format export",
          summary: "Handles feature-length transcripts smoothly with auto-follow.",
          detail:
            "Loop single lines, set A-B ranges, edit inline, attach study notes or bookmarks, and export .srt, .vtt, .txt, or .md.",
          span: "normal",
        },
        {
          num: "05",
          title: "Local-first storage & cross-drive migration",
          summary: "All models, WAV caches, and SQLite records stay on disk.",
          detail:
            "Dark/Light themes, trilingual UI, searchable font picker, and safe atomic cross-drive migration for models and caches.",
          span: "normal",
        },
      ],
    },
    engines: {
      kicker: "Direct from Hugging Face",
      sectionTitlePrimary: "Offline model library,",
      sectionTitleMuted: "download straight from source.",
      sectionDesc:
        "Download automatically inside Model Manager or pull raw weights directly from Hugging Face below and point CineLingo to your local folder.",
      searchPlaceholder: "Search models, languages, or repos (e.g. Kotoba, Parakeet)",
      tabs: {
        all: "All Packs",
        small: "Compact",
        medium: "Balanced",
        large: "Flagship",
        addon: "VAD & Dictionaries",
      },
      columns: {
        model: "Model / Engine",
        backend: "Backend",
        footprint: "Disk / RAM",
        scenario: "Best For & Languages",
        download: "Hugging Face",
      },
      directDownloadBtn: "Download",
      filesBtn: (count) => `${count} files`,
      hideFilesBtn: "Hide files",
      repoLink: "Repo",
      copyBatchCmd: "Copy PowerShell batch download",
      copiedCmd: "Copied",
      importHint: (modelId) =>
        `Save into %APPDATA%\\com.cinelingo.app\\models\\${modelId}\\ or import via Model Manager → Custom Path.`,
      emptyState: "No matching models found. Try clearing your filter.",
      resetFilter: "Reset filters",
      countLabel: (shown, total) => `Showing ${shown} of ${total} packs`,
    },
    download: {
      kicker: "Free & Open Source · Windows 10 / 11",
      sectionTitle: "Get CineLingo.",
      sectionDesc:
        "One unified Windows installer bundling all 5 offline ASR engines and Vibrato Furigana—ready out of the box.",
      versionLabel: "Version",
      platformRowLabel: "Windows",
      platformRowHint: "Unified x64 build · CUDA / DirectML / Vulkan / CPU",
      androidRowLabel: "Android",
      androidRowStatus: "Coming soon",
      androidRowHint: "Offline video listening and interactive transcript study for Android phones & tablets",
      androidBadgeText: "Planned · .apk",
      androidDownloadBtn: "Download APK",
      primaryExeBtn: "Installer",
      secondaryMsiBtn: "MSI Package",
      systemReqNote:
        "Windows 10 / 11 (x64) · Zero external dependencies · 100% local storage",
      checksumLabel: "SHA-256",
      sourceSectionTitle: "Build from Source (Rust + Bun)",
      sourceSectionDesc:
        "Open-source under MIT. Customize Cargo feature flags when compiling locally.",
      copyCommand: "Copy",
      copied: "Copied",
      devLabel: "Run desktop dev mode",
      buildLabel: "Bundle Windows installer",
      reqLabel: "Build prerequisites",
      dataDirTitle: "Local Data Directory",
      dataDirDesc:
        "Zero cloud uploads. Every database record, cache, and model stays transparently on disk.",
      dataDirItems: [
        { path: "cinelingo.db", role: "SQLite database (settings, transcripts, bookmarks, notes)" },
        { path: "audio-cache\\", role: "Decoded 16 kHz mono WAV cache (relocatable across drives)" },
        { path: "models\\", role: "Offline ASR models, Silero VAD & Vibrato Japanese dictionaries" },
        { path: "sherpa-runtime\\", role: "Isolated sherpa-onnx runtime for Qwen3-ASR & Cohere ONNX" },
        { path: "llama-runtime\\", role: "Auto-downloaded llama-server runtime for GGUF audio models" },
        { path: "whisper-runtime\\", role: "Auto-downloaded whisper-server runtime for Whisper GGML models" },
      ],
    },
    modal: {
      title: "Download CineLingo",
      subtitle: "Verify package metadata and download directly from GitHub Releases.",
      filenameLabel: "Package File",
      sizeLabel: "Package Size",
      shaLabel: "SHA-256 Digest",
      shaPendingNotice:
        "Official SHA-256 digest and direct binary URL sync automatically from the GitHub Releases API once this release is published.",
      verifyLabel: "Windows PowerShell checksum verification command",
      directDownloadBtn: "Download Installer",
      openReleasesBtn: "GitHub Releases",
      downloadScriptBtn: "Download PowerShell Setup & Verify Script (.ps1)",
      downloadChecksumsBtn: "Download Checksums (SHA256SUMS.txt)",
      downloadedFeedback: "Download started",
      stepsTitle: "Quick Setup Checklist",
      steps: [
        "Run the Windows installer (or execute the PowerShell helper script to download, verify SHA-256, and launch it).",
        "Open Model Manager in the top bar and download Silero VAD (~2 MB) plus an ASR model for your target language.",
        "For Japanese study, download Vibrato UniDic (~24 MB) under VAD & Dictionaries to enable live Furigana.",
        "Drop any local MP4 / MKV video onto the player and click Decode Audio → Transcribe.",
      ],
      releaseNote:
        "Note: This page fetches the latest published .exe / .msi URLs and SHA-256 digests directly from the GitHub Releases API. Draft releases sync automatically as soon as they are published.",
      releaseLiveNote:
        "Synced live from the GitHub Releases API with the official binary URL and SHA-256 digest.",
      closeBtn: "Close",
    },
    faq: {
      kicker: "Questions",
      sectionTitlePrimary: "About CineLingo,",
      sectionTitleMuted: "answered simply.",
      items: [
        {
          q: "Does CineLingo require Python or a separate FFmpeg installation?",
          a: "No. Audio decoding, 16 kHz resampling, Silero VAD segmentation, HTTP 206 local video streaming, and Vibrato Japanese tokenization are all implemented natively in Rust.",
        },
        {
          q: "Can I use CineLingo smoothly without an NVIDIA GPU?",
          a: "Yes. TinyASR (33–39 MB) runs fast on pure CPU SIMD using only 50–80 MB of RAM, and both SenseVoice-Small and NVIDIA Parakeet TDT run on native Windows DirectML without requiring any GPU SDK.",
        },
        {
          q: "How do I enable Japanese Kanji Furigana?",
          a: "Open Model Manager (or use the direct link above) and download Vibrato UniDic (~24 MB, recommended) or IPADIC (~7.7 MB). Both the transcript panel and video overlay immediately render <ruby> annotations with automatic okurigana stripping.",
        },
        {
          q: "Will downloaded models fill up my C: drive?",
          a: "No. You can change both the models directory and audio-cache path to any drive in Settings, with built-in atomic verification and safe cross-drive migration.",
        },
        {
          q: "What export formats are supported for transcripts and notes?",
          a: "You can edit lines inline, add study notes and bookmarks, and export your transcript to .srt, .vtt, .txt, or .md at any time.",
        },
        {
          q: "Will CineLingo support Android devices?",
          a: "Yes. Android support is on the roadmap so you can bring offline local video listening and interactive transcripts to Android phones and tablets.",
        },
      ],
    },
    footer: {
      tagline: "Pure-Rust local video listening & offline speech learning desktop software.",
      license: "MIT License",
      platform: "Windows 10 / 11 (x64)",
      copyright: "CineLingo Project",
    },
    lightbox: {
      clickToZoom: "Click to zoom",
      close: "Close preview",
      prev: "Previous screenshot",
      next: "Next screenshot",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      resetZoom: "Reset zoom",
      hint: "Click image to cycle zoom (100% / 150% / 200%) · ← → Switch capture · Esc to close",
    },
  },
  ja: {
    nav: {
      features: "主な機能",
      engines: "モデル一覧",
      preview: "プレビュー",
      faq: "よくある質問",
      download: "ダウンロード",
      openMenu: "メニューを開く",
      closeMenu: "メニューを閉じる",
    },
    hero: {
      meta: "Windows 10 / 11 (x64) · Android 近日対応予定 · 純 Rust 駆動 · MIT オープンソース",
      headlinePrimary: "手元の動画を、",
      headlineMuted: "オフライン精聴の語学教室へ。",
      subheadline:
        "純 Rust 駆動のローカル動画精聴デスクトップアプリ。Python・外部 FFmpeg 不要で、5 つのオフライン ASR エンジンと Vibrato 日本語ふりがな、単語クリックシーク、1文ループを搭載しています。",
      primaryCta: "Windows 版をダウンロード",
      secondaryCta: "内蔵モデル 14 種を見る",
      themeDark: "ダーク",
      themeLight: "ライト",
      screenshotDarkLabel: "日本語精聴 · SenseVoice",
      screenshotLightLabel: "英語バイリンガル · TinyASR",
      screenshotDarkCaption:
        "実機画面：SenseVoice-Small (INT8) による日本語文字起こし・感情タグ・Vibrato ふりがな表示",
      screenshotLightCaption:
        "実機画面：TinyASR English+ (INT4) 超軽量オフライン文字起こしと中英バイリンガル字幕",
      stats: [
        {
          value: "5 エンジン",
          label: "オフライン音声認識",
          detail: "TinyASR、SenseVoice、Parakeet TDT、Whisper、Qwen3-ASR をすべてローカルで実行。",
        },
        {
          value: "11 + 3 種",
          label: "モデル・ふりがな辞書",
          detail: "33 MB 超軽量から Large-v3 まで。アプリ内または Hugging Face から直接取得できます。",
        },
        {
          value: "依存ゼロ",
          label: "Python / FFmpeg 不要",
          detail: "純 Rust 音声デコード、WAV キャッシュ、Axum HTTP 206 ローカル配信を内蔵。",
        },
        {
          value: "4 形式出力",
          label: "字幕・学習メモ書き出し",
          detail: "1文ループ・ブックマーク・編集に対応し、.srt / .vtt / .txt / .md へエクスポート。",
        },
      ],
    },
    preview: {
      kicker: "インタラクティブ精聴ワークベンチ",
      sectionTitlePrimary: "映画のセリフを、",
      sectionTitleMuted: "対話するように精聴する。",
      sectionDesc:
        "単語クリックでのシーク、Vibrato 日本語ふりがなの切替、1文ループや学習メモをブラウザ上で体験できます。",
      tabSandbox: "字幕サンドボックス",
      tabDarkShot: "日本語ふりがな実機",
      tabLightShot: "英語バイリンガル実機",
      furiganaLabel: "ふりがな表示",
      loopLabel: "1文ループ",
      speedLabel: "再生速度",
      playBtn: "この文を再生",
      pauseBtn: "一時停止",
      bookmarkBtn: "ブックマーク",
      bookmarkedBtn: "登録済み",
      noteLabel: "学習メモ",
      notePlaceholder: "単語の意味や発音メモを記録...",
      hintText:
        "単語をクリックすると該当タイムスタンプへ移動します。ふりがな切替で送り仮名分離を確認できます。",
      activeWordLabel: "選択中の単語",
    },
    features: {
      kicker: "設計とアーキテクチャ",
      sectionTitlePrimary: "毎日の精聴を支える、",
      sectionTitleMuted: "細部まで堅実な設計。",
      sectionDesc:
        "大容量動画の高速シークから GPU 負荷制御まで、ローカル学習に特化して設計されています。",
      items: [
        {
          num: "01",
          title: "純 Rust 2段階分離パイプラインで再デコード不要",
          summary:
            "内蔵 Axum HTTP 206 サーバーにより数 GB の動画でも瞬時にシーク可能。",
          detail:
            "音声デコード（16 kHz WAV キャッシュ）と Silero VAD + ASR を分離。モデルを切り替えても再デコードは不要です。",
          span: "wide",
        },
        {
          num: "02",
          title: "純 Rust Vibrato 日本語ふりがな",
          summary: "送り仮名を自動分離し、中国語字幕への誤付与も防止。",
          detail:
            "UniDic（約24 MB）または IPADIC（約7.7 MB）を取得し、字幕一覧と動画オーバーレイに <ruby> を同期表示。",
          span: "normal",
        },
        {
          num: "03",
          title: "GPU 負荷制限とチャンク単位の再開",
          summary: "100% / 75% / 50% / 25% の4段階で負荷を動的制御。",
          detail:
            "視聴しながらバックグラウンド認識が可能。モデルと言語ごとに独立した字幕キャッシュを保持します。",
          span: "normal",
        },
        {
          num: "04",
          title: "精聴・シャドーイング・4形式書き出し",
          summary: "仮想スクロールで長編映画の字幕も軽快に追従。",
          detail:
            "1文ループ、A-B リピート、倍速再生、インライン編集、メモと .srt / .vtt / .txt / .md 書き出しに対応。",
          span: "normal",
        },
        {
          num: "05",
          title: "ローカル完結ストレージとドライブ移行",
          summary: "モデル・キャッシュ・SQLite データをすべて手元で管理。",
          detail:
            "ダーク/ライト切替、中英日 UI、フォント検索プレビューに加え、安全なドライブ間移行に対応します。",
          span: "normal",
        },
      ],
    },
    engines: {
      kicker: "Hugging Face 直リンク",
      sectionTitlePrimary: "オフラインモデル一覧、",
      sectionTitleMuted: "公式リポジトリから直接取得。",
      sectionDesc:
        "アプリ内の「モデル管理」から自動取得できるほか、下の Hugging Face 直リンクから手動ダウンロードしてローカルパスを指定することも可能です。",
      searchPlaceholder: "モデル名・言語・リポジトリで検索（例：Kotoba、Parakeet）",
      tabs: {
        all: "すべて",
        small: "軽量高速",
        medium: "バランス推奨",
        large: "高精度",
        addon: "VAD・辞書",
      },
      columns: {
        model: "モデル / エンジン",
        backend: "バックエンド",
        footprint: "容量 / メモリ",
        scenario: "用途・対応言語",
        download: "Hugging Face",
      },
      directDownloadBtn: "ダウンロード",
      filesBtn: (count) => `${count} ファイル`,
      hideFilesBtn: "閉じる",
      repoLink: "リポジトリ",
      copyBatchCmd: "PowerShell 一括DLコマンドをコピー",
      copiedCmd: "コピー済",
      importHint: (modelId) =>
        `%APPDATA%\\com.cinelingo.app\\models\\${modelId}\\ に配置するか、アプリ内の「カスタムパス指定」から読み込めます。`,
      emptyState: "条件に一致するモデルが見つかりません。",
      resetFilter: "フィルタをリセット",
      countLabel: (shown, total) => `${total} 件中 ${shown} 件を表示`,
    },
    download: {
      kicker: "無料オープンソース · Windows 10 / 11",
      sectionTitle: "CineLingo を入手。",
      sectionDesc:
        "バージョン選び不要の統合パッケージ。5 つのオフライン ASR と Vibrato ふりがなをすべて内蔵しています。",
      versionLabel: "バージョン",
      platformRowLabel: "Windows",
      platformRowHint: "統合 x64 版 · CUDA / DirectML / Vulkan / CPU 対応",
      androidRowLabel: "Android",
      androidRowStatus: "近日対応予定",
      androidRowHint: "今後のアップデートで Android 端末でのオフライン動画精聴にも対応予定",
      androidBadgeText: "対応予定 · .apk",
      androidDownloadBtn: "APK をダウンロード",
      primaryExeBtn: "インストーラー",
      secondaryMsiBtn: "MSI パッケージ",
      systemReqNote:
        "Windows 10 / 11 (x64) · 外部依存ゼロ · データは 100% ローカル保存",
      checksumLabel: "SHA-256",
      sourceSectionTitle: "ソースからビルド（Rust + Bun）",
      sourceSectionDesc:
        "MIT ライセンスで公開中。開発者向けにバックエンド別のビルドコマンドも用意しています。",
      copyCommand: "コピー",
      copied: "コピー済",
      devLabel: "開発モード起動",
      buildLabel: "Windows インストーラー作成",
      reqLabel: "必要なビルド環境",
      dataDirTitle: "ローカルデータ保存構成",
      dataDirDesc:
        "クラウド送信なし。設定・キャッシュ・モデルはすべてローカルに保存され、別ドライブへ移行できます。",
      dataDirItems: [
        { path: "cinelingo.db", role: "SQLite データベース（設定・字幕キャッシュ・メモ・履歴）" },
        { path: "audio-cache\\", role: "16 kHz モノラル WAV キャッシュ（ドライブ移行対応）" },
        { path: "models\\", role: "ASR モデル・Silero VAD・Vibrato 日本語辞書" },
        { path: "sherpa-runtime\\", role: "Qwen3-ASR・Cohere ONNX 専用分離ランタイム" },
        { path: "llama-runtime\\", role: "GGUF 音声モデル用に自動取得される llama-server ランタイム" },
        { path: "whisper-runtime\\", role: "Whisper GGML 用に自動取得される whisper-server ランタイム" },
      ],
    },
    modal: {
      title: "CineLingo ダウンロード",
      subtitle: "GitHub Releases から最新インストーラーと公式 SHA-256 を確認・取得できます。",
      filenameLabel: "ファイル名",
      sizeLabel: "ファイルサイズ",
      shaLabel: "SHA-256 チェックサム",
      shaPendingNotice:
        "GitHub Releases で正式公開されると、公式の SHA-256 と直リンクが自動的に同期されます。",
      verifyLabel: "Windows PowerShell 整合性検証コマンド",
      directDownloadBtn: "インストーラーを直接ダウンロード",
      openReleasesBtn: "GitHub Releases",
      downloadScriptBtn: "PowerShell 導入・検証スクリプトを取得 (.ps1)",
      downloadChecksumsBtn: "チェックサム一覧を取得 (SHA256SUMS.txt)",
      downloadedFeedback: "ダウンロードを開始しました",
      stepsTitle: "初回セットアップ手順",
      steps: [
        "インストーラーを実行します（または PowerShell スクリプトで取得・SHA-256 検証後に起動できます）。",
        "アプリ右上の「モデル管理」を開き、Silero VAD（約2 MB）と学習言語の ASR モデルを取得します。",
        "日本語学習時は「VAD・辞書」タブから Vibrato UniDic（約24 MB）を入れるとふりがなが有効になります。",
        "ローカルの MP4 / MKV 動画をドラッグ＆ドロップし、音声デコード → 音声認識を実行します。",
      ],
      releaseNote:
        "補足：本ページは GitHub Releases API から公開済みの .exe / .msi URL と SHA-256 を自動取得します。Draft 状態のリリースは公開後に自動反映されます。",
      releaseLiveNote:
        "GitHub Releases API から最新のダウンロード URL と公式 SHA-256 をリアルタイム取得しています。",
      closeBtn: "閉じる",
    },
    faq: {
      kicker: "よくある質問",
      sectionTitlePrimary: "CineLingo についての",
      sectionTitleMuted: "疑問にお答えします。",
      items: [
        {
          q: "Python や外部の FFmpeg を事前にインストールする必要がありますか？",
          a: "いいえ。音声デコード、16 kHz 変換、Silero VAD、HTTP 206 ローカルストリーミング、Vibrato 日本語形態素解析はすべて Rust で完結しています。",
        },
        {
          q: "NVIDIA GPU がないノート PC でも使えますか？",
          a: "はい。TinyASR（33–39 MB）は CPU SIMD だけで高速に動作しメモリ消費も 50–80 MB 程度です。さらに SenseVoice-Small や Parakeet TDT は Windows 標準の DirectML GPU 加速に対応しています。",
        },
        {
          q: "日本語のふりがな（ルビ）はどうやって有効化しますか？",
          a: "「モデル管理」または本ページのモデル一覧から Vibrato UniDic（約24 MB・推奨）や IPADIC（約7.7 MB）を取得するだけで、字幕一覧と動画オーバーレイの両方に自動で表示されます。",
        },
        {
          q: "モデルやキャッシュで C ドライブの容量が圧迫されませんか？",
          a: "設定画面から models と audio-cache の保存先を D ドライブなど任意の場所へ変更でき、整合性チェック付きの安全なドライブ間移行機能も備えています。",
        },
        {
          q: "作成した字幕やメモは書き出せますか？",
          a: "はい。インライン編集・メモ・ブックマークに対応し、.srt / .vtt / .txt / .md 形式でいつでもエクスポートできます。",
        },
        {
          q: "今後 Android にも対応する予定はありますか？",
          a: "はい。今後のリリースで Android 端末（スマートフォン・タブレット）への対応を予定しています。",
        },
      ],
    },
    footer: {
      tagline: "純 Rust ローカル動画精聴＆オフライン音声学習デスクトップアプリ。",
      license: "MIT ライセンス",
      platform: "Windows 10 / 11 (x64)",
      copyright: "CineLingo Project",
    },
    lightbox: {
      clickToZoom: "クリックして拡大",
      close: "プレビューを閉じる",
      prev: "前のスクリーンショット",
      next: "次のスクリーンショット",
      zoomIn: "拡大",
      zoomOut: "縮小",
      resetZoom: "ズームをリセット",
      hint: "画像クリックで倍率切替（100% / 150% / 200%）· ← → 画像切替 · Esc で閉じる",
    },
  },
};
