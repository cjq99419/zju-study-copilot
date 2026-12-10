/* ==========================================================================
   求是学伴 · ZJU Study Copilot — Live Web Client
   Vanilla ES2020, zero build step, zero third-party dependencies.
   All data comes from the local /api/* server; nothing personal is bundled.
   ========================================================================== */

(function () {
  "use strict";

  /* ========================================================================
     Inline SVG icon library (no external CDN)
     ======================================================================== */
  const ICONS = {
    home: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V10Z"/></svg>',
    calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2.5"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    book: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
    sparkles: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.2L18.5 9l-4.6 1.8L12 15l-1.9-4.2L5.5 9l4.6-1.8L12 3z"/><path d="M19 15l.9 2 .9.4-.9.4-.9 2-.9-2-.9-.4.9-.4.9-2z"/></svg>',
    settings: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
    check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    info: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.4h.01"/></svg>',
    clock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
    user: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.75a1.25 1.25 0 0 1 1.9-1.07l11.5 7.25a1.25 1.25 0 0 1 0 2.14l-11.5 7.25A1.25 1.25 0 0 1 6 19.25V4.75Z"/></svg>',
    shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
    download: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
    upload: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
    file: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>',
    arrowRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 5l7 7-7 7"/></svg>',
    arrowLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 19l-7-7 7-7"/></svg>',
    send: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
    copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    target: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>',
    alert: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
    external: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>',
    chevronDown: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    folder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
    eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
    close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
  };

  /* ========================================================================
     Application state
     ======================================================================== */
  const state = {
    view: "timetable",
    theme: "light",
    command: { open: false, query: "", active: 0, recent: [] },
    courseEdit: null,
    forceOnboarding: false,
    lessonFilter: "all",
    sidebarCollapsed: false,
    mobileMenuOpen: false,
    booted: false,
    bootError: "",
    aligning: false,
    accountDraft: { studentId: "", password: "" },
    zjuTestResult: null,
    markdownPreview: null,
    lastRenderedView: "",
    applyingHash: false,

    settings: {},
    vault: {},
    models: [],
    bindings: {},
    parsers: [],
    syncLogs: [],
    indexStats: {},
    counts: {},
    syncProgress: { running: false, stage: "idle", percent: 0, detail: "" },
    syncTimer: null,
    syncRunning: false,

    courses: [],
    details: new Map(),
    assignments: [],
    detailsLoading: false,

    activeCourseId: "",
    activeLessonId: "",
    lessonData: null,
    lessonLoading: false,
    noteStyle: "detailed",
    activeSlidePage: null,
    expandedAsr: new Set(),
    slideSearch: "",
    slideOnlyKey: false,
    slideVisibleLimit: 40,

    courseTab: "lessons",
    courseSearch: "",
    courseSemester: "all",

    zhiyun: {
      bindings: [],
      jobs: [],
      busy: false,
      polling: null,
      activeJobId: "",
      candidateCourseId: "",
      candidates: [],
      candidateTarget: null,
      searchOpen: false,
      searchQuery: "",
      searchResults: [],
      searchLoading: false,
      searchError: "",
      exportDir: "",
      exportBusy: false,
      sync: { policy: null, states: [], running: false, lastTickAt: "" }
    },

    hwFilter: "all-todo",
    expandedHw: new Set(),

    scheduleMode: "week",
    weekOffset: 0,
    scheduleReconcile: {
      loading: false,
      applying: false,
      error: "",
      data: null,
      selected: new Set()
    },

    copilot: {
      messages: [],
      loaded: false,
      streaming: false,
      status: "",
      streamContent: "",
      streamCitations: [],
      streamError: "",
      courseIds: new Set(),
      docTypes: new Set(["course", "lesson", "slide", "asr", "assignment", "material"]),
      abort: null
    },
    lastCopilotPrompt: "",
    citationIndex: new Map(),

    evidence: null,
    evidenceLoading: false,

    settingsTab: "account",
    editingModelId: "",
    modelDraft: null,
    modelDraftTest: null,
    upload: { courseId: "", lessonId: "", files: [], busy: false },

    onboarding: {
      open: false,
      step: 1,
      identityType: "yjsy",
      sources: { jw: true, zhiyun: true, courses: false },
      busy: false,
      status: "",
      modelStatus: "",
      demoBusy: false
    },
    captcha: { open: false, pending: "", execution: "", image: "", error: "", busy: false },

    timetable: {
      config: null,
      mode: "advanced",
      week: null,
      form: { username: "", password: "" },
      showPassword: false,
      importing: false,
      importSource: "",
      progress: { pct: 0, stage: 0, timer: null },
      error: "",
      preview: null,
      confirmSelections: new Set(),
      confirmWeek: null,
      confirming: false,
      reimportMode: "advanced",
      settingsEditingAccount: false
    }
  };

  const PERIODS = [
    { n: 1, start: "08:00", end: "08:45" },
    { n: 2, start: "08:50", end: "09:35" },
    { n: 3, start: "10:00", end: "10:45" },
    { n: 4, start: "10:50", end: "11:35" },
    { n: 5, start: "11:40", end: "12:25" },
    { n: 6, start: "13:25", end: "14:10" },
    { n: 7, start: "14:15", end: "15:00" },
    { n: 8, start: "15:05", end: "15:50" },
    { n: 9, start: "16:15", end: "17:00" },
    { n: 10, start: "17:05", end: "17:50" },
    { n: 11, start: "18:50", end: "19:35" },
    { n: 12, start: "19:40", end: "20:25" },
    { n: 13, start: "20:30", end: "21:15" },
    { n: 14, start: "21:20", end: "22:05" }
  ];

  /* ========================================================================
     Small utilities
     ======================================================================== */
  const esc = (value) =>
    String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const pick = (obj, ...keys) => {
    if (!obj || typeof obj !== "object") return undefined;
    for (const key of keys) {
      const value = obj[key];
      if (value !== undefined && value !== null && value !== "") return value;
    }
    return undefined;
  };

  const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
  const asText = (value) => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value.trim();
    if (Array.isArray(value)) return value.map(asText).filter(Boolean).join("\n");
    if (typeof value === "object") return asText(pick(value, "text", "markdown", "content", "summary", "title"));
    return String(value);
  };
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  const pad2 = (n) => String(n).padStart(2, "0");
  const isoOf = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const todayIso = () => isoOf(new Date());

  const parseIsoDate = (value) => {
    const match = String(value || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const fmtDate = (value) => {
    const date = parseIsoDate(value);
    if (!date) return String(value || "");
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  };

  const fmtDateTime = (value) => {
    const raw = String(value || "");
    if (!raw) return "";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return raw;
    return `${isoOf(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  };

  const relativeTime = (value) => {
    const date = new Date(String(value || ""));
    if (Number.isNaN(date.getTime())) return "";
    const diffMs = Date.now() - date.getTime();
    const minutes = Math.round(diffMs / 60000);
    if (minutes < 1) return "刚刚";
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days} 天前`;
    return fmtDate(isoOf(date));
  };

  const fmtDuration = (seconds) => {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
  };

  const replayAt = (url, seconds) => {
    const base = String(url || "");
    if (!base) return "";
    if (!seconds) return base;
    return base.includes("#") ? base : `${base}#t=${Math.round(Number(seconds) || 0)}`;
  };

  const fmtBytes = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  const parseTimeToMinutes = (value) => {
    const match = String(value || "").match(/^(\d{1,2})[:：](\d{2})/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };

  const periodAt = (time, periods = PERIODS) => {
    const minutes = parseTimeToMinutes(time);
    if (minutes === null) return null;
    for (const period of periods) {
      if (minutes >= parseTimeToMinutes(period.start) - 5 && minutes < parseTimeToMinutes(period.end) + 5) return period.n;
    }
    for (const period of periods) {
      if (minutes < parseTimeToMinutes(period.end)) return period.n;
    }
    return periods[periods.length - 1].n;
  };

  const parseLessonPeriodRange = (lesson) => {
    const title = String((lesson && lesson.title) || "");
    const match = title.match(/第\s*(\d{1,2})\s*(?:[-~至]\s*(\d{1,2}))?\s*节/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (!Number.isFinite(start) || start < 1 || start > 15) return null;
    return { start, end: Number.isFinite(end) && end >= start ? end : start };
  };

  const formatLessonTitle = (lesson) => {
    if (!lesson) return "";
    let title = String(lesson.title || "").trim();
    const date = String(lesson.date || "").slice(0, 10);
    if (date && title.startsWith(date)) {
      const rest = title.slice(date.length).trim();
      if (rest) title = rest;
    } else {
      const m = title.match(/^(\d{4}-\d{2}-\d{2})(第.+)$/);
      if (m) title = m[2].trim();
    }
    return title;
  };

  const joinNotes = (items) =>
    asArray(items)
      .map((item) => String(item || "").trim().replace(/[。；;]+$/g, ""))
      .filter(Boolean)
      .join("；");

  const weekdayIndex = (date) => (date.getDay() + 6) % 7; // Monday = 0

  const weekStart = (offset) => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const start = new Date(now);
    start.setDate(now.getDate() - weekdayIndex(now) + offset * 7);
    return start;
  };

  const addDays = (date, days) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  };

  const deadlineOf = (assignment) => {
    const dueDate = String(pick(assignment, "dueDate", "due_date") || "");
    const dueTime = String(pick(assignment, "dueTime", "due_time") || "");
    const dueText = String(pick(assignment, "dueText", "due_text") || "");
    const completed = Boolean(pick(assignment, "completed", "done"));
    if (!dueDate) {
      return { label: dueText || "未标注截止时间", date: null, overdue: false, tone: "muted", dueDate: "", dueTime: "" };
    }
    const time = /^\d{1,2}:\d{2}$/.test(dueTime) ? dueTime : "23:59";
    const [hour, minute] = time.split(":").map(Number);
    const date = parseIsoDate(dueDate);
    const deadline = date ? new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute) : null;
    const now = new Date();
    const overdue = Boolean(deadline && !completed && deadline.getTime() < now.getTime());
    const sameDay = dueDate === todayIso();
    const days = deadline ? Math.ceil((deadline.getTime() - now.getTime()) / 86400000) : 99;
    const tone = completed ? "done" : overdue ? "overdue" : sameDay || days <= 1 ? "urgent" : days <= 7 ? "soon" : "later";
    const label = dueTime ? `${fmtDate(dueDate)} ${dueTime}` : `${fmtDate(dueDate)}（具体时刻未注明）`;
    return { label, date: deadline, overdue, tone, dueDate, dueTime };
  };

  const toneBadge = (tone) => {
    if (tone === "overdue") return "badge-rose";
    if (tone === "urgent") return "badge-rose";
    if (tone === "soon") return "badge-amber";
    if (tone === "done") return "badge-emerald";
    return "badge-neutral";
  };

  const sourceLabel = (source) => {
    if (source === "courses") return "学在浙大";
    if (source === "asr") return "课堂口头提取";
    if (source === "local") return "本地资料";
    return "手动添加";
  };

  /* ========================================================================
     HTTP client
     ======================================================================== */
  const api = async (path, options = {}) => {
    const { method = "GET", body, headers = {} } = options;
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetch(path, init);
    } catch (err) {
      throw new Error(`无法连接本地服务：${err && err.message ? err.message : "网络错误"}`);
    }
    const raw = await response.text();
    let data = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch (_) {
        data = null;
      }
    }
    if (!response.ok) {
      const message =
        (data && (data.error || data.message || (data.errors && data.errors[0]))) ||
        `请求失败（HTTP ${response.status}）`;
      const error = new Error(String(message));
      error.status = response.status;
      error.payload = data;
      throw error;
    }
    return data || {};
  };

  /* ========================================================================
     Toasts, clipboard, downloads
     ======================================================================== */
  const toast = (message, kind = "info") => {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = "toast";
    const dotColor = kind === "success" ? "#10B981" : kind === "warn" ? "#F59E0B" : kind === "error" ? "#E11D48" : "#60A5FA";
    el.innerHTML = `<span style="width:8px;height:8px;border-radius:999px;background:${dotColor};flex-shrink:0"></span><span>${esc(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 3600);
  };

  const copyText = async (text, okMessage = "已复制到剪贴板") => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text || ""));
        toast(okMessage, "success");
        return;
      }
    } catch (_) {
      /* fall through to the textarea fallback */
    }
    const area = document.createElement("textarea");
    area.value = String(text || "");
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      toast(okMessage, "success");
    } catch (_) {
      toast("复制失败，请手动选择文本复制", "warn");
    }
    area.remove();
  };

  const downloadText = (filename, content, mime = "text/plain;charset=utf-8") => {
    const blob = new Blob([String(content || "")], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const downloadBlob = (filename, blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const readFileAsBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
      reader.readAsDataURL(file);
    });

  /* ========================================================================
     Markdown rendering (safe subset, no third-party library)
     ======================================================================== */
  const inlineMarkdown = (value) => {
    let text = esc(value);
    text = text.replace(/`([^`\n]+)`/g, (_, code) => `<code>${code}</code>`);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    text = text.replace(/\[([^[\]\n]{1,200})\]\((cite:\/\/[^)\s]+)\)/g, (_, label, href) => {
      const id = href.replace("cite://", "");
      return `<button type="button" class="cite-inline" data-open-evidence="${esc(id)}" title="查看原文证据">${label}</button>`;
    });
    text = text.replace(/\[([^[\]\n]{1,200})\]\((https?:\/\/[^)\s]+)\)/g, (_, label, href) => {
      return `<a href="${href}" target="_blank" rel="noreferrer noopener">${label}${ICONS.external}</a>`;
    });
    return text;
  };

  const parseFrontmatter = (raw) => {
    const normalized = String(raw || "").replace(/\r\n/g, "\n");
    const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (!match) return { meta: [], body: normalized };
    const meta = [];
    for (const row of match[1].split("\n")) {
      const kv = row.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      let val = kv[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      meta.push({ key: kv[1], value: val });
    }
    return { meta, body: normalized.slice(match[0].length) };
  };

  const renderMarkdown = (markdown) => {
    const { meta, body } = parseFrontmatter(markdown);
    const lines = body.split("\n");
    const html = [];
    if (meta.length) {
      const labels = {
        course: "课程",
        code: "课程代码",
        teacher: "教师",
        semester: "学期",
        lesson: "课次",
        date: "日期",
        time: "时间",
        location: "地点",
        replay: "回放链接",
        tags: "标签"
      };
      html.push(
        `<dl class="md-frontmatter">${meta
          .map((item) => `<dt>${esc(labels[item.key] || item.key)}</dt><dd>${esc(item.value || "—")}</dd>`)
          .join("")}</dl>`
      );
    }
    let mode = "paragraph";
    let buffer = [];
    let listTag = "ul";
    let inCode = false;
    let codeBuffer = [];

    const flushParagraph = () => {
      if (!buffer.length) return;
      html.push(`<p>${inlineMarkdown(buffer.join(" "))}</p>`);
      buffer = [];
    };
    const closeList = () => {
      if (mode === "list") {
        html.push(`</${listTag}>`);
        mode = "paragraph";
      }
    };

    const splitTableRow = (row) =>
      row
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim());

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^```/.test(line.trim())) {
        if (!inCode) {
          flushParagraph();
          closeList();
          inCode = true;
          codeBuffer = [];
        } else {
          html.push(`<pre><code>${esc(codeBuffer.join("\n"))}</code></pre>`);
          inCode = false;
        }
        continue;
      }
      if (inCode) {
        codeBuffer.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (!trimmed) {
        flushParagraph();
        closeList();
        continue;
      }
      if (
        trimmed.startsWith("|") &&
        i + 1 < lines.length &&
        /^\|?[\s:|-]+\|?$/.test(lines[i + 1].trim()) &&
        lines[i + 1].includes("-")
      ) {
        flushParagraph();
        closeList();
        const header = splitTableRow(trimmed);
        const rows = [];
        i += 1;
        while (i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
          i += 1;
          rows.push(splitTableRow(lines[i].trim()));
        }
        html.push(
          `<table><thead><tr>${header.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${rows
            .map((row) => `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        );
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushParagraph();
        closeList();
        const level = heading[1].length;
        html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
        continue;
      }
      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        flushParagraph();
        closeList();
        html.push("<hr/>");
        continue;
      }
      if (/^>\s?/.test(trimmed)) {
        flushParagraph();
        closeList();
        const quoteText = trimmed.replace(/^>\s?/, "").trim();
        if (quoteText) html.push(`<blockquote>${inlineMarkdown(quoteText)}</blockquote>`);
        continue;
      }
      const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
      const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (bullet || ordered) {
        flushParagraph();
        const tag = bullet ? "ul" : "ol";
        if (mode !== "list") {
          listTag = tag;
          html.push(`<${tag}>`);
          mode = "list";
        } else if (listTag !== tag) {
          html.push(`</${listTag}>`);
          listTag = tag;
          html.push(`<${tag}>`);
        }
        html.push(`<li>${inlineMarkdown((bullet || ordered)[1])}</li>`);
        continue;
      }
      if (mode === "list") closeList();
      buffer.push(trimmed);
    }
    if (inCode && codeBuffer.length) html.push(`<pre><code>${esc(codeBuffer.join("\n"))}</code></pre>`);
    flushParagraph();
    closeList();
    return html.join("\n");
  };

  /* ========================================================================
     Shell rendering: sidebar / topbar / banners
     ======================================================================== */
  const pendingAssignments = () => state.assignments.filter((a) => !pick(a, "completed", "done"));

  const allLessons = () => {
    const rows = [];
    for (const detail of state.details.values()) {
      const course = detail.course || state.courses.find((c) => c.id === detail.courseId);
      for (const lesson of asArray(detail.lessons)) rows.push({ course, lesson });
    }
    rows.sort((a, b) => String(b.lesson.date || "").localeCompare(String(a.lesson.date || "")));
    return rows;
  };

  const courseById = (id) => state.courses.find((c) => c.id === id) || (state.details.get(id) || {}).course || null;

  const lessonsByDateDesc = (detail) =>
    asArray(detail && detail.lessons).slice().sort((a, b) => {
      const dateOrder = String(b.date || "").localeCompare(String(a.date || ""));
      if (dateOrder) return dateOrder;
      return (Number(pick(b, "indexNum", "index_num")) || 0) - (Number(pick(a, "indexNum", "index_num")) || 0);
    });

  const defaultLessonFor = (detail) => {
    const lessons = lessonsByDateDesc(detail);
    const today = todayIso();
    const past = lessons.filter((lesson) => String(lesson.date || "").slice(0, 10) <= today && lesson.date);
    return past[0] || lessons[0] || null;
  };

  const lessonById = (id) => {
    for (const detail of state.details.values()) {
      const lesson = asArray(detail.lessons).find((item) => item.id === id);
      if (lesson) return { course: detail.course, lesson };
    }
    return null;
  };

  const renderSidebar = () => {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (!sidebar) return;
    sidebar.classList.toggle("is-mobile-open", state.mobileMenuOpen);
    if (backdrop) backdrop.hidden = !state.mobileMenuOpen;

    const navItems = [
      { id: "timetable", label: "课表", icon: "calendar", badge: "" },
      { id: "courses", label: "课程资料", icon: "book", badge: state.courses.length ? String(state.courses.length) : "" }
    ];
    const activeNav =
      state.view === "courses" || state.view === "course-detail" || state.view === "lesson-studio"
        ? "courses"
        : "timetable";
    const nav = document.getElementById("sidebar-nav");
    if (nav) {
      nav.innerHTML =
        navItems
          .map(
            (item) => `
        <button type="button" class="nav-item ${activeNav === item.id ? "is-active" : ""}" data-nav="${item.id}" title="${esc(item.label)}">
          <span class="nav-icon">${ICONS[item.icon]}</span>
          <span class="nav-label">${esc(item.label)}</span>
          ${item.badge ? `<span class="nav-badge">${esc(item.badge)}</span>` : ""}
        </button>`
          )
          .join("");
    }

    const shortcuts = allLessons()
      .filter(
        ({ lesson }) =>
          pick(lesson, "noteStatus", "note_status") === "ready" ||
          asArray(pick(lesson, "slides")).length > 0 ||
          asArray(pick(lesson, "asr")).length > 0
      )
      .slice(0, 3);
    const shortcutsHost = document.getElementById("sidebar-shortcuts");
    if (shortcutsHost) {
      shortcutsHost.innerHTML = shortcuts.length
        ? shortcuts
            .map(({ course, lesson }) => {
              const active =
                state.view === "lesson-studio" && state.activeCourseId === (course && course.id) && state.activeLessonId === lesson.id;
              return `
              <button type="button" class="shortcut-item ${active ? "is-active" : ""}" data-open-studio="${esc((course && course.id) || "")}|${esc(lesson.id)}">
                <span class="shortcut-dot" style="background:${esc((course && course.color) || "#1D5BBF")}"></span>
                <span class="shortcut-meta">
                  <span class="shortcut-title">${esc((course && course.name) || "")} · 第 ${esc(pick(lesson, "indexNum", "index_num") || "")} 讲</span>
                  <span class="shortcut-sub">${esc(formatLessonTitle(lesson))}</span>
                </span>
              </button>`;
            })
            .join("")
        : `<div class="timetable-empty-note">${
            allLessons().length > 0
              ? "打开任意讲次后，会固定显示在这里。"
              : "同步课表并完成智云采集后，这里会显示最近讲次。"
          }</div>`;
    }

    const footNav = document.getElementById("sidebar-foot-nav");
    if (footNav) {
      footNav.innerHTML = `<button type="button" class="nav-item ${state.view === "settings" ? "is-active" : ""}" data-nav="settings" title="设置">
        <span class="nav-icon">${ICONS.settings}</span>
        <span class="nav-label">设置</span>
      </button>`;
    }
    const identity = document.getElementById("sidebar-identity");
    if (identity) {
      const configured = Boolean(state.vault && state.vault.configured);
      const masked = (state.vault && state.vault.usernameMasked) || "";
      const identityLabel = "研究生 (yjsy)";
      identity.innerHTML = `
        <span class="identity-avatar">浙</span>
        <div class="local-identity-text">
          <div class="identity-name mono">${esc(configured ? masked : "未连接浙大账号")}</div>
          <div class="identity-meta">${esc(configured ? `${identityLabel} · 本机加密` : "仅本机运行 · 未上传云端")}</div>
        </div>`;
    }
  };

  const renderTopbar = () => {
    const activeNav =
      state.view === "courses" || state.view === "course-detail" || state.view === "lesson-studio"
        ? "courses"
        : "timetable";
    document.querySelectorAll("#sidebar-nav .nav-item[data-nav]").forEach((button) => {
      const active = button.dataset.nav === activeNav;
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });

    const context = document.getElementById("topbar-context");
    if (context) {
      const course = courseById(state.activeCourseId);
      const crumb = (label) => `<span class="topbar-title">${esc(label)}</span>`;
      const sep = `<span class="topbar-crumb-sep">/</span>`;
      const meta = (label) => `<span class="topbar-meta">${esc(label)}</span>`;
      if (state.view === "course-detail" && course) {
        context.innerHTML = `${crumb("课程资料")}${sep}${meta(course.name || "课程")}`;
      } else if (state.view === "lesson-studio" && course) {
        const lesson = (state.lessonData && state.lessonData.lesson) || {};
        context.innerHTML = `<button type="button" class="topbar-crumb" data-open-course="${esc(course.id)}">${esc(course.name || "课程")}</button>${sep}${meta(`第 ${pick(lesson, "indexNum", "index_num") || "—"} 讲`)}`;
      } else if (state.view === "courses") {
        context.innerHTML = `${crumb("课程资料")}${sep}${meta(`${state.courses.length} 门课程`)}`;
      } else if (state.view === "settings") {
        context.innerHTML = `${crumb("设置")}${sep}${meta("本机配置")}`;
      } else {
        const semester = importedTimetable() ? semesterLabel() : "尚未导入课表";
        context.innerHTML = `${crumb("我的课表")}${sep}${meta(semester)}`;
      }
    }

    const banner = document.getElementById("demo-banner");
    if (banner) banner.hidden = !state.settings.demoMode;
  };

  /* ========================================================================
     Command palette (⌘K)
     ======================================================================== */
  const COMMAND_RECENT_KEY = "zju_copilot_command_recent";

  const loadCommandRecent = () => {
    try {
      const list = JSON.parse(localStorage.getItem(COMMAND_RECENT_KEY) || "[]");
      return asArray(list)
        .filter((entry) => entry && entry.id && entry.label && entry.action)
        .slice(0, 6);
    } catch (_) {
      return [];
    }
  };

  const rememberCommand = (item) => {
    if (!item || !item.id || !item.action) return;
    const entry = {
      id: item.id,
      label: item.label,
      hint: item.hint || "",
      icon: item.icon || "search",
      action: item.action
    };
    const list = [entry, ...(state.command.recent || []).filter((existing) => existing.id !== entry.id)].slice(0, 6);
    state.command.recent = list;
    try {
      localStorage.setItem(COMMAND_RECENT_KEY, JSON.stringify(list));
    } catch (_) {
      /* ignore quota errors */
    }
  };

  const commandBaseItems = () => {
    const items = [
      { id: "nav-timetable", group: "跳转", label: "我的课表", hint: "课表", icon: "calendar", action: { nav: "timetable" } },
      { id: "nav-courses", group: "跳转", label: "课程资料", hint: "课程", icon: "book", action: { nav: "courses" } },
      { id: "nav-settings", group: "跳转", label: "设置", hint: "账号 / 模型", icon: "settings", action: { action: "settings" } }
    ];
    for (const course of state.courses) {
      items.push({
        id: `course:${course.id}`,
        group: "课程",
        label: course.name || course.id,
        hint: [course.teacher, course.semester].filter(Boolean).join(" · "),
        icon: "book",
        action: { course: course.id }
      });
    }
    allLessons()
      .filter(({ lesson }) => pick(lesson, "noteStatus", "note_status") === "ready")
      .slice(0, 8)
      .forEach(({ course, lesson }) => {
        items.push({
          id: `studio:${(course && course.id) || ""}:${lesson.id}`,
          group: "最近讲次",
          label: `${(course && course.name) || "课程"} · 第 ${pick(lesson, "indexNum", "index_num") || ""} 讲`,
          hint: formatLessonTitle(lesson),
          icon: "play",
          action: { studio: `${(course && course.id) || ""}|${lesson.id}` }
        });
      });
    items.push(
      { id: "action-reimport", group: "操作", label: "重新导入 / 切换课表模式", hint: "教务账号", icon: "refresh", action: { action: "reimport" } },
      { id: "action-export", group: "操作", label: "导出课表 .ics", hint: "日历文件", icon: "download", action: { action: "export" } },
      { id: "action-theme", group: "操作", label: "切换深浅色主题", hint: "外观", icon: "settings", action: { action: "theme" } }
    );
    return items;
  };

  const commandRecentItems = () =>
    (state.command.recent || []).map((entry) => ({
      ...entry,
      id: `recent:${entry.id}`,
      group: "最近"
    }));

  const commandAllItems = () => [...commandRecentItems(), ...commandBaseItems()];

  const filteredCommandItems = () => {
    const query = String(state.command.query || "").trim().toLowerCase();
    if (!query) {
      const recentIds = new Set((state.command.recent || []).map((entry) => entry.id));
      return commandAllItems().filter((item) => item.group === "最近" || !recentIds.has(item.id));
    }
    return commandBaseItems().filter((item) => `${item.label} ${item.hint || ""}`.toLowerCase().includes(query));
  };

  const renderCommandPalette = () => {
    let root = document.getElementById("command-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "command-root";
      root.className = "cmdk-root";
      document.body.appendChild(root);
    }
    if (!state.command.open) {
      root.hidden = true;
      root.innerHTML = "";
      return;
    }
    const items = filteredCommandItems();
    const active = clamp(Number(state.command.active) || 0, 0, Math.max(0, items.length - 1));
    state.command.active = active;
    root.hidden = false;
    let list = "";
    let lastGroup = "";
    items.forEach((item, index) => {
      if (item.group !== lastGroup) {
        list += `<div class="cmdk-group-label">${esc(item.group)}</div>`;
        lastGroup = item.group;
      }
      list += `<button type="button" class="cmdk-item ${index === active ? "is-active" : ""}" data-command-item="${esc(item.id)}">
        <span class="cmdk-ico">${ICONS[item.icon] || ICONS.search}</span>
        <span>${esc(item.label)}</span>
        ${item.hint ? `<small>${esc(item.hint)}</small>` : ""}
      </button>`;
    });
    root.innerHTML = `<div class="cmdk" role="dialog" aria-modal="true" aria-label="命令面板">
      <div class="cmdk-input">
        ${ICONS.search}
        <input id="command-input" type="text" placeholder="搜索课程、讲次，或跳转…" value="${esc(state.command.query)}" autocomplete="off" spellcheck="false" />
        <span class="kbd">ESC</span>
      </div>
      <div class="cmdk-list">${items.length ? list : `<div class="cmdk-empty">没有匹配的命令或课程</div>`}</div>
      <div class="cmdk-foot"><span>↑↓ 选择</span><span>↵ 打开</span><span>esc 关闭</span></div>
    </div>`;
    const input = document.getElementById("command-input");
    if (input) {
      input.focus();
      const end = input.value.length;
      try {
        input.setSelectionRange(end, end);
      } catch (_) {
        /* ignore */
      }
    }
  };

  const openCommandPalette = () => {
    state.command = { open: true, query: "", active: 0, recent: state.command.recent || [] };
    renderCommandPalette();
  };

  const closeCommandPalette = () => {
    state.command.open = false;
    state.command.active = 0;
    renderCommandPalette();
  };

  const executeCommandItem = (id) => {
    const rawId = String(id || "");
    const isRecent = rawId.startsWith("recent:");
    const baseId = isRecent ? rawId.slice("recent:".length) : rawId;
    const item = isRecent
      ? (state.command.recent || []).find((entry) => entry.id === baseId)
      : commandBaseItems().find((entry) => entry.id === baseId);
    if (!item) return;
    closeCommandPalette();
    rememberCommand({ id: baseId, label: item.label, hint: item.hint, icon: item.icon, action: item.action });
    const action = item.action || {};
    if (action.nav) navigateTo(action.nav);
    else if (action.course) openCourse(action.course);
    else if (action.studio) {
      const [courseId, lessonId] = String(action.studio).split("|");
      openLessonStudio(courseId, lessonId);
    } else if (action.action === "settings") openSettingsModal();
    else if (action.action === "reimport") {
      if (importedTimetable()) openReimportModal(true);
      else navigateTo("timetable");
    } else if (action.action === "export") exportTimetableIcs();
    else if (action.action === "theme") applyTheme(state.theme === "dark" ? "light" : "dark");
  };

  /* ========================================================================
     Modal & drawer primitives
     ======================================================================== */
  const modalRoot = (nested) => document.getElementById(nested ? "nested-modal-root" : "modal-root");

  const openModal = (html, options = {}) => {
    const root = modalRoot(Boolean(options.nested));
    if (!root) return;
    root.innerHTML = html;
    root.hidden = false;
    const focusTarget =
      root.querySelector("[data-autofocus]") ||
      root.querySelector("input:not([type='hidden']):not([type='file']), select, textarea") ||
      root.querySelector(".modal-footer .btn-primary") ||
      root.querySelector(".modal-footer .btn");
    if (focusTarget && !options.noFocus) {
      requestAnimationFrame(() => {
        try {
          focusTarget.focus();
        } catch (_) {
          /* ignore */
        }
      });
    }
  };

  const closeModal = (nested) => {
    const root = modalRoot(Boolean(nested));
    if (!root) return;
    root.hidden = true;
    root.innerHTML = "";
  };

  const closeAllModals = () => {
    closeModal(false);
    closeModal(true);
  };

  const openEvidence = async (id) => {
    if (!id) return;
    const drawer = document.getElementById("evidence-drawer");
    const backdrop = document.getElementById("evidence-drawer-backdrop");
    if (!drawer || !backdrop) return;
    drawer.hidden = false;
    backdrop.hidden = false;
    const body = document.getElementById("drawer-body");
    const title = document.getElementById("drawer-title");
    const kicker = document.getElementById("drawer-kicker");
    const footer = document.getElementById("drawer-footer");
    if (title) title.textContent = "引用证据";
    if (kicker) kicker.textContent = "原文溯源";
    if (body) body.innerHTML = `<div class="empty-state"><span class="spinner spinner-lg"></span><span>正在读取原始片段…</span></div>`;
    if (footer) footer.innerHTML = "";
    state.evidenceLoading = true;

    let evidence = null;
    try {
      const data = await api(`/api/copilot/evidence/${encodeURIComponent(id)}`);
      evidence = data.evidence || null;
    } catch (err) {
      const known = state.citationIndex.get(id);
      if (known) {
        evidence = known;
      } else {
        if (body) {
          body.innerHTML = `<div class="empty-state"><strong>无法读取该引用</strong><span>${esc(err.message || "片段可能已被重新索引")}</span></div>`;
        }
        state.evidenceLoading = false;
        return;
      }
    }
    state.evidence = evidence;
    state.evidenceLoading = false;
    if (!evidence) {
      if (body) body.innerHTML = `<div class="empty-state"><strong>证据不存在</strong><span>该引用可能来自已被删除的课次或资料。</span></div>`;
      return;
    }
    if (state.citationIndex.get(id) === undefined) state.citationIndex.set(id, evidence);

    const docType = String(evidence.docType || evidence.type || "来源");
    const typeLabel = { course: "课程规则", lesson: "课次笔记", slide: "PPT 原页", asr: "ASR 转写", assignment: "作业原文", material: "课程资料" }[docType] || docType;
    const badgeClass =
      docType === "asr" ? "badge-amber" : docType === "assignment" ? "badge-rose" : docType === "slide" ? "badge-blue" : "badge-neutral";
    if (kicker) kicker.textContent = typeLabel;
    if (title) title.textContent = evidence.title || evidence.label || "引用证据";
    if (body) {
      const metaRows = [];
      if (evidence.courseName) metaRows.push(["课程", evidence.courseName]);
      if (evidence.lessonTitle) metaRows.push(["课次", evidence.lessonTitle]);
      if (evidence.page !== undefined && evidence.page !== null && evidence.page !== "") metaRows.push(["PPT 页码", `P.${evidence.page}`]);
      if (evidence.timestampSec !== undefined && evidence.timestampSec !== null && evidence.timestampSec !== "") {
        metaRows.push(["回放时间", fmtDuration(evidence.timestampSec)]);
      }
      if (evidence.replayUrl) metaRows.push(["回放地址", "可直达智云回放"]);
      body.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge ${badgeClass}">${esc(typeLabel)}</span>
          ${evidence.label ? `<span style="font-size:12px;color:var(--ink-muted)">${esc(evidence.label)}</span>` : ""}
        </div>
        ${
          metaRows.length
            ? `<dl class="drawer-kv">${metaRows
                .map(([key, value]) => `<dt>${esc(key)}</dt><dd>${esc(value)}</dd>`)
                .join("")}</dl>`
            : ""
        }
        <div class="evidence-quote-box">${esc(evidence.snippet || evidence.body || evidence.quote || "（该来源没有可展示的正文片段）").replace(/\n/g, "<br/>")}</div>
        <div style="font-size:12px;color:var(--ink-muted);line-height:1.6">
          <strong>保真说明：</strong>此片段直接取自本地已同步的原始课件 / ASR 时间轴 / 作业页面，未经模型改写原意。
        </div>`;
    }
    if (footer) {
      const canJump = Boolean(evidence.courseId && evidence.lessonId);
      footer.innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm" data-close-drawer>关闭</button>
        ${
          evidence.replayUrl
            ? `<a class="btn btn-ghost btn-sm" href="${esc(evidence.replayUrl)}" target="_blank" rel="noreferrer noopener">${ICONS.external} 打开智云回放</a>`
            : ""
        }
        ${
          canJump
            ? `<button type="button" class="btn btn-primary btn-sm" data-jump-evidence="${esc(evidence.courseId)}|${esc(evidence.lessonId)}|${esc(
                evidence.page || ""
              )}">前往对齐工作台 ${ICONS.arrowRight}</button>`
            : ""
        }`;
    }
  };

  const closeEvidence = () => {
    const drawer = document.getElementById("evidence-drawer");
    const backdrop = document.getElementById("evidence-drawer-backdrop");
    if (drawer) drawer.hidden = true;
    if (backdrop) backdrop.hidden = true;
  };

  /* ========================================================================
     Theme
     ======================================================================== */
  const applyTheme = (theme, persist = true) => {
    const next = ["light", "dark"].includes(theme) ? theme : "light";
    state.theme = next;
    document.documentElement.setAttribute("data-theme", next);
    if (persist) {
      try {
        localStorage.setItem("zju_copilot_theme", next);
      } catch (_) {
        /* ignore */
      }
    }
    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.themeValue === next);
    });
  };

  /* ========================================================================
     Bootstrap & data loading
     ======================================================================== */
  const applyBootstrap = (boot) => {
    if (!boot) return;
    state.settings = boot.settings || {};
    if (boot.timetable && typeof boot.timetable === "object") {
      state.timetable.config = boot.timetable;
      if (!state.timetable.importing) {
        state.timetable.mode =
          boot.timetable.mode ||
          (boot.timetable.advancedAvailable ? state.timetable.mode : "fast");
      }
    }
    state.vault = boot.vault || {};
    state.models = asArray(boot.models);
    state.bindings = boot.bindings || {};
    state.parsers = asArray(boot.parsers);
    state.syncLogs = asArray(boot.syncLogs);
    state.indexStats = boot.indexStats || {};
    state.counts = boot.counts || {};
    if (boot.zhiyun && typeof boot.zhiyun === "object") {
      state.zhiyun.bindings = asArray(boot.zhiyun.bindings);
      state.zhiyun.jobs = asArray(boot.zhiyun.jobs);
      state.zhiyun.sync = boot.zhiyun.sync || state.zhiyun.sync;
    }
    if (boot.syncProgress && typeof boot.syncProgress === "object") {
      state.syncProgress = { ...state.syncProgress, ...boot.syncProgress };
      state.syncRunning = Boolean(boot.syncProgress.running);
    }
    if (!state.noteStyleInit) {
      state.noteStyle = ["detailed", "exam", "outline"].includes(state.settings.defaultNoteStyle)
        ? state.settings.defaultNoteStyle
        : "detailed";
      state.noteStyleInit = true;
    }
    if (state.onboarding.identityType === "yjsy" && state.settings.identityType === "zdbk") {
      state.onboarding.identityType = "zdbk";
    }
    state.booted = true;
    state.bootError = "";
  };

  const loadBootstrap = async () => {
    const boot = await api("/api/bootstrap");
    applyBootstrap(boot);
    return boot;
  };

  const refreshCourses = async () => {
    const previousCourses = state.courses;
    const wasAllSelected =
      previousCourses.length > 0 && state.copilot.courseIds.size === previousCourses.length;
    const data = await api("/api/courses");
    state.courses = asArray(data.courses);
    const ids = new Set(state.courses.map((course) => course.id));
    for (const [id, detail] of [...state.details.entries()]) {
      if (!ids.has(id)) {
        state.details.delete(id);
        continue;
      }
      const fresh = state.courses.find((course) => course.id === id);
      if (fresh) detail.course = fresh;
    }
    if (state.activeCourseId && !ids.has(state.activeCourseId)) {
      state.activeCourseId = "";
      state.activeLessonId = "";
    }
    for (const id of [...state.copilot.courseIds]) {
      if (!ids.has(id)) state.copilot.courseIds.delete(id);
    }
    if (!state.copilot.loaded || wasAllSelected || state.copilot.courseIds.size === 0) {
      for (const course of state.courses) state.copilot.courseIds.add(course.id);
    }
    return state.courses;
  };

  const loadCourseDetail = async (courseId, options = {}) => {
    if (!courseId) return null;
    if (!options.force && state.details.has(courseId)) return state.details.get(courseId);
    const data = await api(`/api/courses/${encodeURIComponent(courseId)}`);
    const detail = {
      courseId,
      course: data.course || courseById(courseId) || { id: courseId, name: "" },
      lessons: asArray(data.lessons),
      assignments: asArray(data.assignments),
      materials: asArray(data.materials)
    };
    state.details.set(courseId, detail);
    return detail;
  };

  const loadAllCourseDetails = async (options = {}) => {
    const ids = state.courses.map((course) => course.id).filter(Boolean);
    if (!ids.length) return;
    state.detailsLoading = true;
    const queue = [...ids];
    const workers = [];
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift();
        try {
          await loadCourseDetail(id, options);
        } catch (err) {
          /* a single failing course must not break the whole dashboard */
        }
      }
    };
    for (let i = 0; i < Math.min(4, ids.length); i += 1) workers.push(worker());
    await Promise.all(workers);
    state.detailsLoading = false;
  };

  const refreshAssignments = async () => {
    const data = await api("/api/assignments");
    state.assignments = asArray(data.assignments);
    return state.assignments;
  };

  const refreshAll = async (options = {}) => {
    const boot = await loadBootstrap();
    await refreshCourses();
    if (options.details !== false) {
      state.details.clear();
      await loadAllCourseDetails();
    }
    await refreshAssignments();
    renderAll();
    return boot;
  };

  const ensureCourse = async (courseId) => {
    if (state.details.has(courseId)) return state.details.get(courseId);
    return loadCourseDetail(courseId);
  };

  /* ========================================================================
     Homework rendering helpers
     ======================================================================== */
  const hwGroupKey = (tone) => {
    if (tone === "overdue") return "overdue";
    if (tone === "urgent") return "urgent";
    if (tone === "soon") return "week";
    return "later";
  };

  const renderHwItem = (assignment) => {
    const info = deadlineOf(assignment);
    const completed = Boolean(pick(assignment, "completed", "done"));
    const expanded = state.expandedHw.has(assignment.id);
    const course = courseById(pick(assignment, "courseId", "course_id"));
    const courseName = (course && course.name) || pick(assignment, "courseName", "course_name") || "未关联课程";
    const source = String(pick(assignment, "source") || "manual");
    const description = String(pick(assignment, "description") || "");
    const evidence = String(pick(assignment, "evidence") || "");
    const submitMethod = String(pick(assignment, "submitMethod", "submit_method") || "");
    const sourceRefRaw = String(pick(assignment, "sourceRef", "source_ref") || "");
    const sourceRef = /^demo-/i.test(sourceRefRaw) ? "" : sourceRefRaw;
    const confidence = source === "manual" ? "" : String(pick(assignment, "confidence") || "");
    const attachments = asArray(pick(assignment, "attachments"));

    return `
      <div class="hw-item ${completed ? "is-done" : ""}">
        <div class="hw-row">
          <button type="button" class="hw-checkbox ${completed ? "is-checked" : ""}" data-toggle-hw="${esc(assignment.id)}" aria-label="切换完成状态">
            ${completed ? ICONS.check : ""}
          </button>
          <div class="hw-main">
            <div class="hw-title-line">
              <span class="hw-title">${esc(pick(assignment, "title") || "未命名作业")}</span>
              <span class="badge ${toneBadge(info.tone)}">${esc(info.label)}</span>
            </div>
            <div class="hw-meta">
              <span style="font-weight:600;color:var(--ink-primary)">${esc(courseName)}</span>
              <span>·</span>
              <span class="citation-pill ${source === "asr" ? "is-asr" : source === "courses" ? "is-courses" : ""}">${esc(sourceLabel(source))}</span>
              ${sourceRef ? `<span class="mono" style="font-size:11.5px;color:var(--ink-muted)">${esc(sourceRef)}</span>` : ""}
              <button type="button" class="hw-expand-btn" data-expand-hw="${esc(assignment.id)}">
                ${expanded ? "收起原文" : "展开要求"}
              </button>
            </div>
            ${
              expanded
                ? `<div class="hw-detail">
                    ${
                      description
                        ? `<div style="font-weight:600;color:var(--ink-primary);font-size:12px">作业要求原文</div>
                           <div class="hw-verbatim">${esc(description).replace(/\n/g, "<br/>")}</div>`
                        : `<div class="empty-state-inline">该作业没有记录更多文字要求。</div>`
                    }
                    ${
                      evidence && evidence !== description
                        ? `<div style="font-weight:600;color:var(--ink-primary);font-size:12px">来源依据</div>
                           <div class="hw-submit-note">${esc(evidence).replace(/\n/g, "<br/>")}</div>`
                        : ""
                    }
                    <div class="hw-submit-note">
                      ${submitMethod ? `提交方式：${esc(submitMethod)}` : "提交方式未记录。"}
                      ${confidence ? ` · 来源置信度：${esc({ high: "高", medium: "中", low: "低" }[confidence] || confidence)}` : ""}
                    </div>
                    ${
                      attachments.length
                        ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${attachments
                            .map((file) =>
                              file && file.id
                                ? `<a class="btn btn-secondary btn-xs" href="/api/materials/${esc(file.id)}/download" download>${ICONS.download} ${esc(file.name || "附件")}</a>`
                                : ""
                            )
                            .join("")}</div>`
                        : ""
                    }
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <button type="button" class="btn btn-ghost btn-xs" data-open-course="${esc(pick(assignment, "courseId", "course_id") || "")}">前往所属课程 ${ICONS.arrowRight}</button>
                      <button type="button" class="btn btn-ghost btn-xs danger-text" data-delete-hw="${esc(assignment.id)}">删除作业</button>
                    </div>
                  </div>`
                : ""
            }
          </div>
        </div>
      </div>`;
  };

  /* ========================================================================
     View 1: Dashboard
     ======================================================================== */
  const nextLesson = () => {
    const rows = allLessons().filter(({ lesson }) => lesson.date);
    const today = todayIso();
    const upcoming = rows
      .filter(({ lesson }) => String(lesson.date).slice(0, 10) >= today)
      .sort((a, b) => `${a.lesson.date} ${pick(a.lesson, "startTime", "start_time") || ""}`.localeCompare(`${b.lesson.date} ${pick(b.lesson, "startTime", "start_time") || ""}`));
    if (upcoming.length) return { ...upcoming[0], upcoming: true };
    const past = rows
      .filter(({ lesson }) => String(lesson.date).slice(0, 10) < today)
      .sort((a, b) => String(b.lesson.date).localeCompare(String(a.lesson.date)));
    return past.length ? { ...past[0], upcoming: false } : null;
  };

  const renderDashboard = () => {
    const pending = pendingAssignments();
    const lessonsAll = allLessons();
    const lessonsTotal = lessonsAll.length;
    const alignedTotal = lessonsAll.filter(({ lesson }) => pick(lesson, "noteStatus", "note_status") === "ready").length;
    const syncedDecksTotal = lessonsAll.filter(
      ({ lesson }) => asArray(pick(lesson, "slides")).length > 0 || pick(lesson, "pptStatus", "ppt_status") === "ready"
    ).length;
    const materialsTotal = [...state.details.values()].reduce((sum, detail) => sum + asArray(detail.materials).length, 0);
    const totalResourceCount = materialsTotal + syncedDecksTotal;
    const next = nextLesson();

    const filters = [
      { id: "all-todo", label: "全部待办" },
      { id: "courses", label: "学在浙大" },
      { id: "asr", label: "课堂口头提取" },
      { id: "manual", label: "手动添加" },
      { id: "done", label: "已完成" }
    ];

    const filtered = state.assignments.filter((assignment) => {
      const completed = Boolean(pick(assignment, "completed", "done"));
      const source = String(pick(assignment, "source") || "manual");
      if (state.hwFilter === "done") return completed;
      if (completed) return false;
      if (state.hwFilter === "courses") return source === "courses";
      if (state.hwFilter === "asr") return source === "asr";
      if (state.hwFilter === "manual") return source === "manual" || source === "local";
      return true;
    });

    const groups =
      state.hwFilter === "done"
        ? [{ key: "done", label: "已完成作业", badge: "badge-emerald", items: filtered }]
        : [
            { key: "overdue", label: "已逾期", badge: "badge-rose", items: [] },
            { key: "urgent", label: "今天 / 24 小时内", badge: "badge-rose", items: [] },
            { key: "week", label: "本周截止", badge: "badge-amber", items: [] },
            { key: "later", label: "后续安排 / 未注明", badge: "badge-neutral", items: [] }
          ];
    if (state.hwFilter !== "done") {
      for (const assignment of filtered) {
        const key = hwGroupKey(deadlineOf(assignment).tone);
        const group = groups.find((item) => item.key === key) || groups[groups.length - 1];
        group.items.push(assignment);
      }
    }
    const visibleGroups = groups.filter((group) => group.items.length > 0);

    const feed = allLessons().slice(0, 3);
    const now = new Date();
    const todayLabel = `${["日", "一", "二", "三", "四", "五", "六"][now.getDay()]} · ${fmtDate(todayIso())}`;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">今日与本周学习总览</h1>
          <p class="page-subtitle">${esc(todayLabel)} · 本机知识库已同步 ${state.courses.length} 门课程 / ${lessonsTotal} 个课次${
            state.indexStats && (state.indexStats.totalDocs || state.indexStats.documents || state.indexStats.chunks)
              ? ` · 索引 ${esc(String(state.indexStats.totalDocs || state.indexStats.documents || state.indexStats.chunks))} 条文档`
              : ""
          }</p>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-sm" data-nav="copilot">${ICONS.sparkles} 问 AI 复习私教</button>
          ${
            feed.length
              ? `<button type="button" class="btn btn-soft btn-sm" data-open-studio="${esc(feed[0].course ? feed[0].course.id : "")}|${esc(feed[0].lesson.id)}">${ICONS.book} 打开最新课次</button>`
              : ""
          }
        </div>
      </div>

      <section class="hero-grid">
        <div class="card focus-card">
          <div class="focus-kicker"><span class="sync-dot"></span> ${next && next.upcoming ? "下一节课" : next ? "最近一次课" : "尚未同步课表"}</div>
          ${
            next
              ? `<h2 class="focus-title">${esc((next.course && next.course.name) || "")} · 第 ${esc(pick(next.lesson, "indexNum", "index_num") || "")} 讲${formatLessonTitle(next.lesson) ? ` ${esc(formatLessonTitle(next.lesson))}` : ""}</h2>
                 <div class="focus-meta-row">
                   <span class="focus-meta-item">${ICONS.clock} ${esc(fmtDate(next.lesson.date))} ${
                     pick(next.lesson, "startTime", "start_time") ? `${esc(pick(next.lesson, "startTime", "start_time"))}–${esc(pick(next.lesson, "endTime", "end_time") || "")}` : ""
                   }</span>
                   <span class="focus-meta-item">${ICONS.pin} ${esc(pick(next.lesson, "location") || (next.course && next.course.location) || "地点未记录")}</span>
                   <span class="focus-meta-item">${ICONS.user} ${esc(pick(next.lesson, "lecturer") || (next.course && next.course.teacher) || "教师未记录")}</span>
                 </div>
                 <div class="focus-recap">
                   <strong>${next.upcoming ? "课前准备：" : "本讲摘要："}</strong>${
                     esc(pick(next.lesson, "summary") || "该课次尚未生成对齐笔记，可进入工作台手动生成或补充本地课件。")
                   }
                 </div>
                 <div class="focus-actions">
                   <button type="button" class="btn btn-primary btn-sm" data-open-studio="${esc(next.course ? next.course.id : "")}|${esc(next.lesson.id)}">
                     ${ICONS.book} 进入 PPT × ASR 工作台
                   </button>
                   ${pick(next.lesson, "replayUrl", "replay_url") ? `<a class="btn btn-secondary btn-sm" href="${esc(pick(next.lesson, "replayUrl", "replay_url"))}" target="_blank" rel="noreferrer noopener">${ICONS.external} 智云回放</a>` : ""}
                   <button type="button" class="btn btn-ghost btn-sm" data-open-course="${esc(next.course ? next.course.id : "")}">课程详情</button>
                 </div>`
              : `<div class="empty-state">
                   <span class="empty-icon">${ICONS.calendar}</span>
                   <strong>还没有课程与课次</strong>
                   <span>先在「同步与设置」中连接浙大账号并执行一次同步，或加载虚构示例体验界面。</span>
                   <div class="toolbar-group" style="justify-content:center">
                     <button type="button" class="btn btn-primary btn-sm" data-nav="settings">前往同步设置</button>
                     <button type="button" class="btn btn-secondary btn-sm" data-demo-seed>加载虚构示例体验</button>
                   </div>
                 </div>`
          }
        </div>

        <div class="stats-stack">
          <div class="card stat-card">
            <div class="stat-label">待交作业</div>
            <div class="stat-value" style="color:${pending.length ? "var(--rose)" : "var(--emerald)"}">${pending.length}</div>
            <div class="stat-foot">含 ${pending.filter((a) => pick(a, "source") === "asr").length} 项课堂口头提取</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">已对齐讲次</div>
            <div class="stat-value" style="color:var(--accent)">${alignedTotal}</div>
            <div class="stat-foot">PPT + ASR 逐页对齐完成</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">课程资料 / 课件</div>
            <div class="stat-value">${totalResourceCount}</div>
            <div class="stat-foot">${
              syncedDecksTotal || materialsTotal
                ? `含 ${syncedDecksTotal} 节智云课件 · ${materialsTotal} 份附件`
                : "本地 SQLite 原文可检索"
            }</div>
          </div>
        </div>
      </section>

      <section class="dashboard-split">
        <div class="card radar-card">
          <div class="section-header">
            <h3 class="section-title">作业与 DDL 雷达 <span class="badge badge-neutral">${pending.length} 项待办</span></h3>
            <div class="pill-tabs" role="tablist">
              ${filters
                .map(
                  (tab) =>
                    `<button type="button" class="pill-tab ${state.hwFilter === tab.id ? "is-active" : ""}" data-hw-filter="${tab.id}">${tab.label}</button>`
                )
                .join("")}
            </div>
          </div>
          ${
            visibleGroups.length === 0
              ? `<div class="empty-state">
                  <span class="empty-icon">${ICONS.check}</span>
                  <strong>${state.hwFilter === "done" ? "还没有已完成的作业" : "当前筛选下没有待办"}</strong>
                  <span>作业会从学在浙大与课堂口头要求中自动汇总，也可以手动添加。</span>
                  <button type="button" class="btn btn-primary btn-sm" data-add-hw>+ 添加作业</button>
                </div>`
              : visibleGroups
                  .map(
                    (group) => `
                <div class="hw-group">
                  <div class="hw-group-label">
                    <span class="badge ${group.badge}">${group.label}</span>
                    <span>${group.items.length} 项</span>
                  </div>
                  <div class="hw-list">${group.items.map(renderHwItem).join("")}</div>
                </div>`
                  )
                  .join("")
          }
          ${
            visibleGroups.length
              ? `<div style="padding-top:10px">
                  <button type="button" class="btn btn-secondary btn-sm" data-add-hw>+ 添加作业</button>
                </div>`
              : ""
          }
        </div>

        <div>
          <div class="section-header">
            <h3 class="section-title">${ICONS.sparkles} 最新课次与对齐状态</h3>
            <button type="button" class="btn btn-ghost btn-xs" data-nav="courses">全部课程 ${ICONS.arrowRight}</button>
          </div>
          <div class="feed-stack">
            ${
              feed.length === 0
                ? `<div class="card empty-state">
                    <span class="empty-icon">${ICONS.book}</span>
                    <strong>暂无课次</strong>
                    <span>同步课表后会按课次生成 PPT × ASR 对齐笔记。</span>
                  </div>`
                : feed
                    .map(({ course, lesson }) => {
                      const notes = pick(lesson, "notes") || {};
                      const summary = pick(lesson, "summary") || asText(pick(notes, "summary")) || "尚未生成对齐笔记";
                      const status = pick(lesson, "noteStatus", "note_status") || "none";
                      return `
                      <article class="card card-interactive feed-card" data-open-studio="${esc(course ? course.id : "")}|${esc(lesson.id)}">
                        <div class="feed-top">
                          <span class="feed-course-tag">
                            <span class="shortcut-dot" style="background:${esc((course && course.color) || "#1D5BBF")}"></span>
                            ${esc((course && course.name) || "")}${course && course.teacher ? ` · ${esc(course.teacher)}` : ""}
                          </span>
                          <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
                            ${
                              status === "ready"
                                ? '<span class="badge badge-emerald">已对齐</span>'
                                : status === "failed"
                                ? '<span class="badge badge-rose">生成失败</span>'
                                : '<span class="badge badge-neutral">待生成</span>'
                            }
                            <span style="font-size:11.5px;color:var(--ink-muted)">${esc(fmtDate(lesson.date))}</span>
                          </div>
                        </div>
                        <h4 class="feed-title">第 ${esc(pick(lesson, "indexNum", "index_num") || "")} 讲 · ${esc(formatLessonTitle(lesson) || "未命名课次")}</h4>
                        <p class="feed-summary">${esc(summary.length > 96 ? `${summary.slice(0, 96)}…` : summary)}</p>
                        <div class="feed-pipeline">
                          <span class="badge badge-neutral">${asArray(pick(lesson, "slides")).length} 页对齐片段</span>
                          <span class="badge badge-neutral">${asArray(pick(lesson, "asr")).length} 段 ASR</span>
                          ${
                            course && course.semester ? `<span class="badge badge-blue">${esc(course.semester)}</span>` : ""
                          }
                        </div>
                        <div class="feed-footer">
                          <span>进入 PPT × ASR 对齐笔记工作台</span>
                          <span>${ICONS.arrowRight}</span>
                        </div>
                      </article>`;
                    })
                    .join("")
            }
          </div>
        </div>
      </section>`;
  };

  /* ========================================================================
     View 2: Schedule
     ======================================================================== */
  const parseSlotWeeks = (raw) => {
    if (Array.isArray(raw)) {
      return [...new Set(raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 40))].sort((a, b) => a - b);
    }
    const text = String(raw || "").trim();
    if (!text) return [];
    const out = new Set();
    for (const part of text.split(/[,，、;\s]+/)) {
      const range = part.match(/^(\d{1,2})\s*[-~～至]\s*(\d{1,2})/);
      if (range) {
        const startW = Number(range[1]);
        const endW = Number(range[2]);
        for (let w = startW; w <= endW && w <= 40; w += 1) {
          if (w >= 1) out.add(w);
        }
        continue;
      }
      const single = part.match(/(\d{1,2})/);
      if (single) {
        const w = Number(single[1]);
        if (w >= 1 && w <= 40) out.add(w);
      }
    }
    return [...out].sort((a, b) => a - b);
  };

  const resolveOfficialTermForWeek = (weekMonday) => {
    const cal = state.settings && state.settings.academicCalendar;
    const terms = asArray(cal && cal.terms).filter((t) => t && parseIsoDate(t.startDate));
    if (!terms.length && cal && cal.currentTerm && parseIsoDate(cal.currentTerm.startDate)) {
      terms.push(cal.currentTerm);
    }
    if (!terms.length) return { term: null, weekNumber: null };

    const weekStartIso = isoOf(weekMonday);
    const weekEndIso = isoOf(addDays(weekMonday, 6));
    const matched =
      terms.find((t) => t.startDate <= weekEndIso && (!t.endDate || t.endDate >= weekStartIso)) ||
      (cal && cal.currentTerm && parseIsoDate(cal.currentTerm.startDate) ? cal.currentTerm : terms[terms.length - 1]);
    if (!matched) return { term: null, weekNumber: null };

    const rawStart = parseIsoDate(matched.startDate);
    if (!rawStart) return { term: null, weekNumber: null };
    const termStartMonday = addDays(rawStart, -weekdayIndex(rawStart));
    const weekNumber = Math.round((weekMonday.getTime() - termStartMonday.getTime()) / (7 * 86400000)) + 1;
    return { term: matched, weekNumber };
  };

  const hhmmMinutes = (value) => {
    const m = String(value || "").match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };

  const buildWeekEvents = (periods = PERIODS) => {
    const start = weekStart(state.weekOffset);
    const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
    const dayIsos = days.map(isoOf);
    const { term: officialTerm, weekNumber } = resolveOfficialTermForWeek(start);
    const cells = new Map();
    const pushCell = (dayIdx, period, event) => {
      const key = `${dayIdx}|${period}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(event);
    };

    // Timetable is strictly driven by the academic timetable (`course.schedule`).
    // Zhiyun lessons never inject extra timetable blocks; they only attach a replay/studio
    // link when a recorded lesson matches the exact scheduled date and time window.
    for (const course of state.courses) {
      if (!course) continue;
      const schedule = asArray(pick(course, "schedule"));
      const detail = state.details.get(course.id);
      const courseLessons = detail ? asArray(detail.lessons) : [];

      for (const slot of schedule) {
        const dayOfWeek = Number(pick(slot, "dayOfWeek", "day_of_week"));
        const startPeriod = Number(pick(slot, "startPeriod", "start_period")) || periodAt(pick(slot, "startTime", "start_time"), periods) || 1;
        const endPeriod = Number(pick(slot, "endPeriod", "end_period")) || startPeriod;
        if (!dayOfWeek || dayOfWeek < 1 || dayOfWeek > 7) continue;
        const slotWeeks = parseSlotWeeks(pick(slot, "weeks"));
        if (weekNumber !== null && slotWeeks.length > 0 && !slotWeeks.includes(weekNumber)) continue;

        const dayIdx = dayOfWeek - 1;
        const dayIso = dayIsos[dayIdx];
        const slotStart = pick(slot, "startTime", "start_time") || periods[clamp(startPeriod - 1, 0, periods.length - 1)].start;
        const slotEnd = pick(slot, "endTime", "end_time") || periods[clamp(endPeriod - 1, 0, periods.length - 1)].end;
        const slotStartMin = hhmmMinutes(slotStart);

        const matchedLesson = courseLessons.find((lesson) => {
          if (String(lesson.date || "").slice(0, 10) !== dayIso) return false;
          const lMin = hhmmMinutes(pick(lesson, "startTime", "start_time"));
          if (slotStartMin === null || lMin === null) return true;
          return Math.abs(lMin - slotStartMin) <= 35;
        });

        pushCell(dayIdx, startPeriod, {
          kind: matchedLesson ? "lesson" : "slot",
          courseId: course.id,
          lessonId: matchedLesson ? matchedLesson.id : "",
          title: course.name,
          room: pick(slot, "room") || course.location || "",
          teacher: course.teacher || "",
          time: `${slotStart}–${slotEnd}`,
          span: Math.max(1, endPeriod - startPeriod + 1)
        });
      }
    }
    return { start, days, cells, weekNumber, officialTerm };
  };

  const effectivePeriods = () => {
    const officialList = asArray(
      state.settings &&
        state.settings.academicCalendar &&
        state.settings.academicCalendar.currentTerm &&
        state.settings.academicCalendar.currentTerm.periods
    ).filter((p) => p && p.n >= 1 && p.n <= 14 && p.start && p.end);
    const basePeriods = officialList.length >= 10 ? officialList : PERIODS;

    let isEngineerCampus = false;
    let usesEarlyEvening = false;
    for (const course of state.courses) {
      const campusText = `${pick(course, "campus") || ""} ${pick(course, "location") || ""}`;
      if (campusText.includes("工程师学院")) {
        isEngineerCampus = true;
        break;
      }
    }
    if (!isEngineerCampus) {
      for (const detail of state.details.values()) {
        const campusText = `${pick(detail.course, "campus") || ""} ${pick(detail.course, "location") || ""}`;
        if (campusText.includes("工程师学院")) {
          isEngineerCampus = true;
          break;
        }
        for (const lesson of asArray(detail.lessons)) {
          const range = parseLessonPeriodRange(lesson);
          const st = String(pick(lesson, "startTime", "start_time") || "");
          if (st === "18:00" && (!range || range.start === 11)) {
            usesEarlyEvening = true;
            break;
          }
        }
        if (usesEarlyEvening) break;
        for (const slot of asArray(pick(detail.course, "schedule"))) {
          if (Number(pick(slot, "startPeriod", "start_period")) === 11 && String(pick(slot, "startTime", "start_time") || "") === "18:00") {
            usesEarlyEvening = true;
            break;
          }
        }
        if (usesEarlyEvening) break;
      }
    }
    if (!isEngineerCampus && !usesEarlyEvening) {
      return {
        periods: basePeriods,
        profileLabel: "浙大标准作息（晚间 18:50–22:05）",
        isEngineerCampus: false
      };
    }
    const earlyEvening = {
      11: { start: "18:00", end: "18:45" },
      12: { start: "18:50", end: "19:35" },
      13: { start: "19:40", end: "20:25" },
      14: { start: "20:30", end: "21:15" }
    };
    // Engineer College uses its complete official 1-14 bell table (Period 6 is 13:25-14:10,
    // Periods 11-14 are 18:00-21:15), avoiding main-campus quirks in getJxrlByXnxq.
    return {
      periods: PERIODS.map((p) => (earlyEvening[p.n] ? { n: p.n, ...earlyEvening[p.n] } : p)),
      profileLabel: "工程师学院官方作息（1–14 节 · 晚间 18:00–21:15）",
      isEngineerCampus: true
    };
  };

  const renderSchedule = () => {
    const { periods, profileLabel } = effectivePeriods();
    const { start, days, cells, weekNumber, officialTerm } = buildWeekEvents(periods);
    const totalWeeks = Number(officialTerm && officialTerm.totalWeeks) || 30;
    const monthLabel = `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())} ~ ${(() => {
      const end = addDays(start, 6);
      return `${pad2(end.getMonth() + 1)}-${pad2(end.getDate())}`;
    })()}${weekNumber !== null && weekNumber >= 1 && weekNumber <= totalWeeks ? ` · 第 ${weekNumber} 周` : ""}`;
    const dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
    const today = todayIso();

    const grid = `
      <div class="timetable-wrap">
        <table class="timetable">
          <thead>
            <tr>
              <th>节次 / 时间</th>
              ${days
                .map(
                  (day, index) =>
                    `<th class="${isoOf(day) === today ? "is-today" : ""}">${dayNames[index]}<div style="font-size:11px;font-weight:500;opacity:0.8">${pad2(
                      day.getMonth() + 1
                    )}-${pad2(day.getDate())}${isoOf(day) === today ? " · 今天" : ""}</div></th>`
                )
                .join("")}
            </tr>
          </thead>
          <tbody>
            ${(() => {
              const occupied = new Set();
              return periods.map((period) => {
                const rowCells = [];
                for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
                  const key = `${dayIdx}|${period.n}`;
                  if (occupied.has(key)) continue;
                  const list = cells.get(key) || [];
                  let rowSpan = 1;
                  if (list.length) {
                    const desiredSpan = Math.max(
                      ...list.map((ev) => clamp(Number(ev.span) || 1, 1, periods.length - period.n + 1))
                    );
                    rowSpan = desiredSpan;
                    for (let offset = 1; offset < desiredSpan; offset += 1) {
                      const nextKey = `${dayIdx}|${period.n + offset}`;
                      if ((cells.get(nextKey) || []).length > 0 || occupied.has(nextKey)) {
                        rowSpan = offset;
                        break;
                      }
                    }
                    for (let offset = 1; offset < rowSpan; offset += 1) {
                      occupied.add(`${dayIdx}|${period.n + offset}`);
                    }
                  }
                  const tdAttrs =
                    rowSpan > 1
                      ? ` rowspan="${rowSpan}" class="timetable-span-cell" style="--span:${rowSpan}"`
                      : "";
                  rowCells.push(`
                  <td${tdAttrs}>
                    ${
                      list.length
                        ? list
                            .map((event) =>
                              event.kind === "lesson"
                                ? `<button type="button" class="schedule-block" data-open-studio="${esc(event.courseId)}|${esc(event.lessonId)}" title="打开该课次">
                                    <span class="schedule-block-title">${esc(event.title)}</span>
                                    ${event.room ? `<span class="schedule-block-meta">${esc(event.room)}</span>` : ""}
                                    ${event.time ? `<span class="schedule-block-time">${esc(event.time)}</span>` : ""}
                                  </button>`
                                : `<button type="button" class="schedule-block" data-open-course="${esc(event.courseId)}" title="打开课程详情">
                                    <span class="schedule-block-title">${esc(event.title)}</span>
                                    ${event.room ? `<span class="schedule-block-meta">${esc(event.room)}</span>` : ""}
                                    ${event.time ? `<span class="schedule-block-time">${esc(event.time)}</span>` : ""}
                                  </button>`
                            )
                            .join("")
                        : ""
                    }
                  </td>`);
                }
                return `
              <tr>
                <td class="slot-label-cell">
                  <div class="slot-name">第 ${period.n} 节</div>
                  <div class="slot-time mono">${period.start}–${period.end}</div>
                </td>
                ${rowCells.join("")}
              </tr>`;
              }).join("");
            })()}
          </tbody>
        </table>
      </div>`;

    // Agenda list also derives class occurrences strictly from `course.schedule`
    // against the official teaching calendar rather than Zhiyun lessons.
    const agendaItems = [];
    const termStartRaw = officialTerm && officialTerm.startDate ? parseIsoDate(officialTerm.startDate) : null;
    const termMonday = termStartRaw ? addDays(termStartRaw, -weekdayIndex(termStartRaw)) : null;
    if (termMonday) {
      const maxW = Number(officialTerm && officialTerm.totalWeeks) || 18;
      for (const course of state.courses) {
        if (!course) continue;
        for (const slot of asArray(pick(course, "schedule"))) {
          const dow = Number(pick(slot, "dayOfWeek", "day_of_week"));
          if (!dow || dow < 1 || dow > 7) continue;
          const sp = Number(pick(slot, "startPeriod", "start_period")) || 1;
          const ep = Number(pick(slot, "endPeriod", "end_period")) || sp;
          const weeks = parseSlotWeeks(pick(slot, "weeks"));
          const targetWeeks = weeks.length ? weeks : Array.from({ length: maxW }, (_, i) => i + 1);
          const st = pick(slot, "startTime", "start_time") || periods[clamp(sp - 1, 0, periods.length - 1)].start;
          const et = pick(slot, "endTime", "end_time") || periods[clamp(ep - 1, 0, periods.length - 1)].end;
          for (const w of targetWeeks) {
            if (w < 1 || w > 30) continue;
            const dateStr = isoOf(addDays(termMonday, (w - 1) * 7 + (dow - 1)));
            if (dateStr < today) continue;
            agendaItems.push({
              type: "class",
              date: dateStr,
              time: `${st}–${et}`,
              title: `${course.name} · 第 ${sp}-${ep} 节`,
              sub: [`第 ${w} 周`, pick(slot, "room") || course.location, course.teacher].filter(Boolean).join(" · "),
              action: `data-open-course="${esc(course.id)}"`
            });
          }
        }
      }
      agendaItems.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      if (agendaItems.length > 16) agendaItems.length = 16;
    }
    const pending = pendingAssignments().sort((a, b) => {
      const da = deadlineOf(a);
      const db = deadlineOf(b);
      return (da.date ? da.date.getTime() : Infinity) - (db.date ? db.date.getTime() : Infinity) || 0;
    });
    for (const assignment of pending) {
      const info = deadlineOf(assignment);
      const course = courseById(pick(assignment, "courseId", "course_id"));
      agendaItems.push({
        type: "ddl",
        date: info.dueDate || "",
        time: info.dueTime || "",
        title: `${(course && course.name) || ""} · ${pick(assignment, "title") || "作业"}`,
        sub: `${sourceLabel(String(pick(assignment, "source") || "manual"))} · ${info.label}`,
        action: `data-goto-hw="${esc(assignment.id)}"`
      });
    }
    agendaItems.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

    const agendaByDate = new Map();
    for (const item of agendaItems) {
      const dateKey = String(item.date || "").slice(0, 10) || "未标注日期";
      if (!agendaByDate.has(dateKey)) agendaByDate.set(dateKey, []);
      agendaByDate.get(dateKey).push(item);
    }

    const agenda = `
      <div class="agenda-list">
        ${
          agendaByDate.size
            ? [...agendaByDate.entries()]
                .map(
                  ([dateKey, items]) => `
          <div class="card agenda-day-card">
            <div class="agenda-day-head">
              <span class="agenda-day-title">${esc(fmtDate(dateKey) || "日期未记录")}</span>
              <span class="badge badge-neutral">${items.length} 项安排</span>
            </div>
            <div class="agenda-items">
              ${items
                .map(
                  (item) => `
              <div class="agenda-row" ${item.action}>
                <span class="agenda-time mono">${esc(item.time || "—")}</span>
                <span class="badge ${item.type === "ddl" ? "badge-rose" : "badge-blue"}">${item.type === "ddl" ? "DDL" : "课程"}</span>
                <div class="agenda-info">
                  <div class="agenda-title">${esc(item.title)}</div>
                  <div class="agenda-sub">${esc(item.sub)}</div>
                </div>
                <span style="color:var(--ink-muted)">${ICONS.arrowRight}</span>
              </div>`
                )
                .join("")}
            </div>
          </div>`
                )
                .join("")
            : `<div class="card empty-state">
                <span class="empty-icon">${ICONS.calendar}</span>
                <strong>近期没有课程或作业</strong>
                <span>同步课表与作业后，会在这里按日期列出接下来的安排。</span>
              </div>`
        }
      </div>`;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">课表与日程</h1>
          <p class="page-subtitle">课表来自研究生教务系统 (yjsy)${
            officialTerm && officialTerm.startDate
              ? ` · 官方教学周历第 1 周起自 ${esc(officialTerm.startDate)}（共 ${esc(officialTerm.totalWeeks || 18)} 周）`
              : ""
          } · ${esc(profileLabel)}</p>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-sm" data-refresh-schedule>${ICONS.refresh} 刷新教务课表</button>
          <button type="button" class="btn btn-primary btn-sm" data-export-ics>${ICONS.download} 导出 .ics 日历</button>
        </div>
      </div>

      <div class="schedule-toolbar">
        <div class="pill-tabs">
          <button type="button" class="pill-tab ${state.scheduleMode === "week" ? "is-active" : ""}" data-schedule-mode="week">周视图</button>
          <button type="button" class="pill-tab ${state.scheduleMode === "agenda" ? "is-active" : ""}" data-schedule-mode="agenda">列表议程</button>
        </div>
        <div class="toolbar-group">
          <div class="week-nav">
            <button type="button" class="icon-btn" data-week-shift="-1" aria-label="上一周">${ICONS.arrowLeft}</button>
            <span>${esc(monthLabel)}</span>
            <button type="button" class="icon-btn" data-week-shift="1" aria-label="下一周">${ICONS.arrowRight}</button>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-week-shift="0">回到本周</button>
        </div>
      </div>

      ${state.scheduleMode === "week"
        ? `<p class="mobile-scroll-hint">左右滑动查看整周课表，或切换上方「列表议程」</p>${grid}`
        : agenda}`;
  };

  /* ========================================================================
     View 3A: Zhiyun class binding / collection (course materials)
     ======================================================================== */
  const zhiyunBindingFor = (courseId) =>
    asArray(state.zhiyun.bindings).find((item) => String(item.courseId) === String(courseId)) || null;

  const zhiyunJobFor = (courseId, activeOnly = false) => {
    const jobs = asArray(state.zhiyun.jobs)
      .filter((job) => String(job.courseId) === String(courseId))
      .filter((job) => !activeOnly || ["queued", "running"].includes(job.status))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return jobs[0] || null;
  };

  const zhiyunSyncFor = (courseId) =>
    asArray(state.zhiyun.sync && state.zhiyun.sync.states).find(
      (item) => String(item.courseId) === String(courseId)
    ) || null;

  const zhiyunSyncLabel = (sync) => {
    if (!sync) return "";
    return {
      pending: "等待后台检查",
      queued: "后台排队中",
      running: "后台采集中",
      ready: "已自动就绪",
      partial: "部分就绪",
      needs_binding: "待确认课堂",
      needs_search: "未找到课堂",
      auth_required: "需要重新登录",
      failed: "后台采集失败",
      disabled: "后台自动采集已关闭"
    }[sync.status] || "";
  };

  const zhiyunJobLabel = (job) => {
    if (!job) return "";
    if (job.status === "queued") return "等待开始";
    if (job.status === "running") return job.stage || "正在采集";
    if (job.status === "partial") return "部分完成";
    if (job.status === "failed") return "采集失败";
    return "已完成";
  };

  const renderZhiyunJobProgress = (job, course) => {
    if (!job) return "";
    const active = ["queued", "running"].includes(job.status);
    const pct = job.total ? Math.min(100, Math.round((Number(job.done) / Number(job.total)) * 100)) : 6;
    if (active) {
      return `<div class="zy-progress" role="status">
        <div class="zy-progress-head">
          <span>${esc(zhiyunJobLabel(job))}</span>
          <span class="mono">${esc(String(job.done || 0))}/${esc(String(job.total || "?"))} 讲</span>
        </div>
        <div class="zy-progress-track"><span style="width:${Math.max(6, pct)}%"></span></div>
        <div class="zy-progress-foot">
          <span>${esc(job.stage || "正在准备课件与转写")}</span>
          <span>可以离开本页，回来后继续。</span>
        </div>
      </div>`;
    }
    if (job.status === "failed") {
      return `<div class="zy-notice is-error">${ICONS.alert}<span>${esc(job.error || "采集失败，请重试。")}</span></div>`;
    }
    if (job.status === "partial") {
      const failed = asArray(job.failed).length;
      return `<div class="zy-notice is-warn">${ICONS.alert}<span>部分完成：${esc(String(failed))} 讲失败，可重试；已完成的讲次不会重复采集。</span></div>`;
    }
    return "";
  };

  const renderZhiyunPanel = (course) => {
    const binding = zhiyunBindingFor(course.id);
    const sync = zhiyunSyncFor(course.id);
    const job = zhiyunJobFor(course.id, true) || zhiyunJobFor(course.id);
    const running = Boolean(job && ["queued", "running"].includes(job.status));
    const autoPolicy = state.settings.zhiyunAutoSync || (state.zhiyun.sync && state.zhiyun.sync.policy) || {};
    const autoEnabled = autoPolicy.enabled !== false;
    const interval = Number(autoPolicy.intervalMinutes) || 60;
    const lastAt = binding && binding.lastCollectedAt ? fmtDateTime(binding.lastCollectedAt) : "";
    const lessonCount = Number(pick(course, "lessonCount")) || 0;
    const status = (sync && sync.status) || "";
    const needBinding = !binding || status === "needs_binding";
    const authRequired = status === "auth_required";
    const failed = status === "failed";
    const syncLabel = zhiyunSyncLabel(sync);

    const title = binding
      ? `${binding.teacher || "授课教师未记录"}${binding.title ? ` · ${binding.title}` : ""}`
      : "还没确认智云课堂";
    const desc = binding
      ? "后台会自动采集这个课堂的讲次、PPT 与原始 ASR，课后按间隔增量更新，不需要手动操作。"
      : "同名课程可能有多个平行班。确认一次后，系统会自动采集并持续增量更新。";

    const meta = binding
      ? `${
          autoEnabled
            ? `<span class="zy-pill is-ok">${ICONS.check} 自动采集 · 每 ${interval} 分钟</span>`
            : `<span class="zy-pill is-warn">自动采集已关闭</span>`
        }
        <span class="zy-pill">${lastAt ? `上次采集 ${esc(lastAt)}` : "尚未采集"}</span>
        ${lessonCount ? `<span class="zy-pill">${lessonCount} 讲</span>` : ""}
        ${syncLabel ? `<span class="zy-pill">${esc(syncLabel)}</span>` : ""}`
      : `<span class="zy-pill">未确认课堂</span>`;

    const actions = running
      ? `<span class="zy-pill is-ok"><span class="spinner"></span> 正在采集…</span>`
      : authRequired
        ? `<button type="button" class="btn btn-primary btn-sm" data-open-settings>${ICONS.shield} 重新登录智云</button>`
        : failed
          ? `<button type="button" class="btn btn-primary btn-sm" data-zy-collect="${esc(course.id)}">${ICONS.refresh} 重试采集</button>`
          : needBinding
            ? `<button type="button" class="btn btn-primary btn-sm" data-zy-confirm="${esc(course.id)}">确认课堂</button>`
            : !autoEnabled
              ? `<button type="button" class="btn btn-primary btn-sm" data-zy-collect="${esc(course.id)}">${ICONS.refresh} 立即采集</button>
                 <button type="button" class="btn btn-ghost btn-sm" data-zy-auto-settings>开启自动采集</button>`
              : `<button type="button" class="btn btn-ghost btn-sm" data-zy-collect="${esc(course.id)}">${ICONS.refresh} 立即检查</button>`;

    const exportsBlock = binding
      ? `<span class="zy-panel-exports">
          <button type="button" class="btn btn-ghost btn-xs" data-zy-export-md="${esc(course.id)}">Markdown</button>
          <button type="button" class="btn btn-ghost btn-xs" data-zy-export-obsidian="${esc(course.id)}">Obsidian</button>
        </span>`
      : "";

    const notices = [
      authRequired
        ? `<div class="zy-notice is-warn">${ICONS.alert}<span>${esc(sync.reason || "智云登录已失效，自动采集已暂停。重新登录后会继续。")}</span></div>`
        : "",
      status === "needs_binding"
        ? `<div class="zy-notice is-warn">${ICONS.alert}<span>${esc(sync.reason || "检测到同名平行班，请先确认课堂；确认前不会拉取讲次。")}</span></div>`
        : "",
      status === "needs_search"
        ? `<div class="zy-notice">${ICONS.info}<span>${esc(sync.reason || "暂未找到匹配的智云课堂，确认课程或稍后重试。")}</span></div>`
        : "",
      failed
        ? `<div class="zy-notice is-error">${ICONS.alert}<span>${esc(sync.reason || "自动采集失败，可重试；后续仍会自动检查。")}</span></div>`
        : "",
      !autoEnabled && binding
        ? `<div class="zy-notice">${ICONS.info}<span>自动采集已关闭。可以到「设置 → 后台采集」重新开启，也可以在此手动采集。</span></div>`
        : ""
    ]
      .filter(Boolean)
      .join("");

    return `<section class="card zy-panel" aria-label="智云课堂资料">
      <div class="zy-panel-main">
        <div class="zy-panel-mark">${ICONS.play}</div>
        <div class="zy-panel-copy">
          <div class="zy-panel-kicker">智云课堂 · 自动采集</div>
          <h3 class="zy-panel-title">${esc(title)}</h3>
          <p class="zy-panel-desc">${esc(desc)}</p>
          <div class="zy-panel-meta">${meta}</div>
        </div>
      </div>
      <div class="zy-panel-actions">
        ${actions}
        ${exportsBlock}
      </div>
      ${renderZhiyunJobProgress(job, course)}
      ${notices}
    </section>`;
  };

  const renderZhiyunCandidateModal = () => {
    const courseId = state.zhiyun.candidateCourseId;
    const candidates = asArray(state.zhiyun.candidates);
    const target = state.zhiyun.candidateTarget || {};
    if (!courseId) return;
    const rows = candidates.length
      ? candidates
          .map((candidate, index) => {
            const recommended = index === 0;
            const reasons = asArray(candidate.reasons);
            return `<label class="zy-candidate ${recommended ? "is-recommended" : ""}">
              <input type="radio" name="zy-candidate" value="${esc(candidate.zhiyunCourseId)}" ${recommended ? "checked" : ""} />
              <span class="zy-candidate-body">
                <strong>${esc(candidate.teacher || "教师未记录")}${candidate.title ? ` · ${esc(candidate.title)}` : ""}</strong>
                <span>${esc(candidate.code || "课程代码未记录")} · ${esc(candidate.semester || "学期未记录")} · ${esc(candidate.room || "教室未记录")}</span>
                <span>${esc(candidate.firstDate || "")}${candidate.lastDate ? ` – ${esc(candidate.lastDate)}` : ""} · ${esc(String(candidate.lectureCount || 0))} 讲</span>
                <span class="zy-reasons">${reasons.slice(0, 4).map((reason) => `<em>${esc(reason)}</em>`).join("")}</span>
              </span>
            </label>`;
          })
          .join("")
      : `<div class="empty-state" style="padding:30px 10px"><strong>没有找到与你课表匹配的智云课堂</strong><span>请确认课程名、教师或换一个账号后再试。</span></div>`;
    openModal(`<div class="modal-card zy-modal">
      <div class="modal-header">
        <div>
          <div class="modal-kicker">智云课堂</div>
          <h2 class="modal-title">哪个课堂是你上的？</h2>
          <p class="modal-subtitle">${esc(target.name || "当前课程")} · 同名平行班可能教师、时间不同。确认一次，以后只采集这个课堂。</p>
        </div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">${ICONS.close}</button>
      </div>
      <div class="modal-body">
        <div class="zy-candidate-list">${rows}</div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-close-modal>都不是我的课堂</button>
        <button type="button" class="btn btn-primary" data-zy-bind-selected ${candidates.length ? "" : "disabled"}>就是这门</button>
      </div>
    </div>`);
  };

  const openZhiyunCandidates = (courseId, discovery = {}) => {
    state.zhiyun.candidateCourseId = courseId;
    state.zhiyun.candidates = asArray(discovery.candidates);
    state.zhiyun.candidateTarget = discovery.course || courseById(courseId) || {};
    renderZhiyunCandidateModal();
  };

  const loadZhiyunOverview = async () => {
    const data = await api("/api/zhiyun/overview");
    state.zhiyun.bindings = asArray(data.bindings);
    state.zhiyun.jobs = asArray(data.jobs);
    if (data.sync) state.zhiyun.sync = data.sync;
    return data;
  };

  /* ========================================================================
     View 3A: Course list
     ======================================================================== */
  const renderCourses = () => {
    const query = state.courseSearch.trim().toLowerCase();
    const semesters = [...new Set(state.courses.map((course) => course.semester).filter(Boolean))];
    const list = state.courses.filter((course) => {
      if (state.courseSemester !== "all" && course.semester !== state.courseSemester) return false;
      if (!query) return true;
      return [course.name, course.teacher, course.code, course.location, course.semester]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });

    const rows = list
      .map((course) => {
        const detail = state.details.get(course.id);
        const lessons = asArray(detail && detail.lessons);
        const slideTotal = lessons.reduce((sum, lesson) => sum + asArray(pick(lesson, "slides")).length, 0);
        const sessionCount = Math.max(scheduledSessions(course).length, lessons.length);
        const binding = zhiyunBindingFor(course.id);
        const sync = zhiyunSyncFor(course.id);
        const statusBadges = [];
        if (binding) statusBadges.push('<span class="badge badge-emerald">智云已确认</span>');
        if (sync) {
          if (sync.status === "needs_binding") statusBadges.push('<span class="badge badge-amber">待确认课堂</span>');
          else if (sync.status === "auth_required") statusBadges.push('<span class="badge badge-rose">需重新登录</span>');
          else if (["queued", "running"].includes(sync.status)) statusBadges.push('<span class="badge badge-blue">后台采集中</span>');
          else if (sync.status === "ready") statusBadges.push('<span class="badge badge-emerald">资料已就绪</span>');
          else if (sync.status === "partial") statusBadges.push('<span class="badge badge-amber">部分就绪</span>');
          else if (sync.status === "failed") statusBadges.push('<span class="badge badge-rose">后台失败</span>');
        }
        if (pick(course, "isDemo", "is_demo")) statusBadges.push('<span class="badge badge-violet">示例</span>');
        if (!statusBadges.length) statusBadges.push('<span class="badge badge-neutral">待采集</span>');
        return `<div class="course-row" role="link" tabindex="0" data-open-course="${esc(course.id)}">
          <span class="course-row-main">
            <span class="course-row-dot" style="--course-color:${esc(course.color || "#7170ff")}"></span>
            <span class="course-row-text">
              <b>${esc(course.name)}${course.code ? ` <span class="mono" style="color:var(--ink-quaternary);font-size:10.5px">${esc(course.code)}</span>` : ""}</b>
              <small>${esc([course.teacher, course.location].filter(Boolean).join(" · ") || "教师 / 地点待同步")}</small>
            </span>
          </span>
          <span class="course-row-meta">${esc(course.semester || "—")}</span>
          <span class="course-row-stat">${sessionCount} 讲</span>
          <span class="course-row-stat">${slideTotal} 页</span>
          <span class="course-row-status">${statusBadges.join("")}</span>
          <span class="course-row-arrow">${ICONS.arrowRight}</span>
        </div>`;
      })
      .join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">课程资料</h1>
          <p class="page-subtitle">按课程查看智云讲次、逐页 PPT 图片与带时间戳的原始 ASR 转写</p>
        </div>
        <div class="toolbar-group">
          <span class="badge badge-neutral mono">${state.courses.length} 门课程</span>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="schedule">${ICONS.calendar}去课表导入</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="pill-tabs">
          <button type="button" class="pill-tab ${state.courseSemester === "all" ? "is-active" : ""}" data-course-sem="all">全部学期</button>
          ${semesters
            .map(
              (semester) =>
                `<button type="button" class="pill-tab ${state.courseSemester === semester ? "is-active" : ""}" data-course-sem="${esc(semester)}">${esc(semester)}</button>`
            )
            .join("")}
        </div>
        <div class="search-box">
          ${ICONS.search}
          <input type="text" class="input" id="course-search-input" placeholder="搜索课程名、教师或教室…" value="${esc(state.courseSearch)}" />
        </div>
      </div>

      ${
        list.length === 0
          ? `<div class="empty-state course-empty">
              <span class="empty-icon">${ICONS.book}</span>
              <strong>${state.courses.length ? "没有匹配的课程" : "还没有课程"}</strong>
              <span>${state.courses.length ? "换一个关键词或学期试试。" : "连接浙大账号导入课表后，课程会自动出现在这里。"}</span>
              <button type="button" class="btn btn-primary btn-sm" data-nav="timetable">前往课表导入</button>
            </div>`
          : `<div class="course-list">
              <div class="course-list-head">
                <span>课程</span><span>学期</span><span>讲次</span><span>PPT</span><span>状态</span><span></span>
              </div>
              ${rows}
            </div>`
      }`;
  };

  /* ========================================================================
     View 3B: Course detail
     ======================================================================== */

  const meaningfulLessonTitle = (lesson) => {
    const raw = formatLessonTitle(lesson).replace(/^第\s*\d+\s*讲[：:\s·-]*/, "").trim();
    if (!raw) return "";
    if (/^(第\s*)?\d+(\s*[-–~～]\s*\d+)?\s*节$/.test(raw)) return "";
    if (/^\d{1,2}:\d{2}\s*[-–~～]\s*\d{1,2}:\d{2}$/.test(raw)) return "";
    return raw;
  };

  const weeksToInput = (weeks) => {
    const list = asArray(weeks)
      .map((week) => Number(week))
      .filter((week) => Number.isInteger(week) && week > 0)
      .sort((a, b) => a - b);
    if (!list.length) return "";
    const groups = [];
    let start = list[0];
    let end = list[0];
    for (let i = 1; i < list.length; i += 1) {
      const week = list[i];
      if (week === end + 1) {
        end = week;
      } else {
        groups.push([start, end]);
        start = week;
        end = week;
      }
    }
    groups.push([start, end]);
    return groups.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(",");
  };

  const parseWeeksInput = (value) => {
    const weeks = new Set();
    for (const part of String(value || "").split(/[，,、;；\s]+/).filter(Boolean)) {
      const range = part.match(/^(\d+)\s*[-~–—]\s*(\d+)$/);
      if (range) {
        const start = Number(range[1]);
        const end = Number(range[2]);
        for (let week = Math.min(start, end); week <= Math.max(start, end); week += 1) {
          if (week > 0) weeks.add(week);
        }
        continue;
      }
      const single = part.match(/^(\d+)$/);
      if (single && Number(single[1]) > 0) weeks.add(Number(single[1]));
    }
    return [...weeks].sort((a, b) => a - b);
  };

  const slotPeriodValues = (slot) => {
    const parse = (value) => {
      const str = String(value === undefined || value === null ? "" : value).trim();
      const range = str.match(/^(\d+)\s*[-~–—]\s*(\d+)$/);
      if (range) return { start: Number(range[1]), end: Number(range[2]) };
      const num = Number(str);
      if (Number.isInteger(num) && num > 0) return { start: num, end: num };
      return null;
    };
    const start = parse(pick(slot, "startPeriod", "start_period"));
    const end = parse(pick(slot, "endPeriod", "end_period"));
    if (!start && !end) return null;
    return {
      start: start ? start.start : end.start,
      end: end ? end.end : start.end
    };
  };

  const courseWeekList = (slot) => {
    const rawWeeks = pick(slot, "weeks");
    let weeks = asArray(rawWeeks)
      .map((week) => Number(week))
      .filter((week) => Number.isInteger(week) && week > 0)
      .sort((a, b) => a - b);
    if (!weeks.length && typeof rawWeeks === "string" && rawWeeks.trim()) {
      weeks = parseWeeksInput(rawWeeks);
    }
    if (weeks.length) return weeks;
    const total = termInfo().totalWeeks;
    const oddEven = String(pick(slot, "oddEven", "odd_even") || "");
    const list = [];
    for (let week = 1; week <= total; week += 1) {
      if (oddEven === "单周" && week % 2 === 0) continue;
      if (oddEven === "双周" && week % 2 === 1) continue;
      list.push(week);
    }
    return list;
  };

  const sessionDate = (week, dayOfWeek) => {
    const info = termInfo();
    if (!info.monday || !info.totalWeeks) return "";
    const day = Number(dayOfWeek);
    if (day < 1 || day > 7) return "";
    const date = new Date(
      info.monday.getFullYear(),
      info.monday.getMonth(),
      info.monday.getDate() + (Number(week) - 1) * 7 + (day - 1)
    );
    return isoOf(date);
  };

  const scheduledSessions = (course) => {
    const sessions = [];
    for (const slot of asArray(pick(course, "schedule"))) {
      const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
      if (!(day >= 1 && day <= 7)) continue;
      if (!slotPeriodValues(slot)) continue;
      for (const week of courseWeekList(slot)) {
        const date = sessionDate(week, day);
        if (date) sessions.push({ date, week, slot });
      }
    }
    return sessions;
  };

  const mergeCourseLessons = (course, lessons) => {
    const byDate = new Map();
    for (const lesson of lessons) {
      const date = String(pick(lesson, "date") || "").slice(0, 10);
      if (date && !byDate.has(date)) byDate.set(date, lesson);
    }
    const entries = [];
    const usedDates = new Set();
    for (const session of scheduledSessions(course)) {
      if (usedDates.has(session.date)) continue;
      usedDates.add(session.date);
      entries.push({ date: session.date, slot: session.slot, week: session.week, lesson: byDate.get(session.date) || null });
    }
    for (const lesson of lessons) {
      const date = String(pick(lesson, "date") || "").slice(0, 10);
      if (!date || usedDates.has(date)) continue;
      entries.push({ date, slot: null, week: null, lesson });
    }
    entries.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return entries.map((entry, index) => ({ ...entry, index: index + 1 }));
  };


  const renderCourseDetail = () => {
    const detail = state.details.get(state.activeCourseId);
    const course = (detail && detail.course) || courseById(state.activeCourseId);
    if (!course) {
      return `<div class="card empty-state"><strong>课程不存在或已被删除</strong><button type="button" class="btn btn-secondary btn-sm" data-nav="courses">返回课程列表</button></div>`;
    }
    const lessons = asArray(detail && detail.lessons);
    const detailAssignments = asArray(detail && detail.assignments);
    const liveAssignments = state.assignments.filter(
      (assignment) => pick(assignment, "courseId", "course_id") === course.id
    );
    const courseAssignments = liveAssignments.length ? liveAssignments : detailAssignments;
    const materials = asArray(detail && detail.materials);
    const syncedMediaLessons = lessons
      .filter(
        (lesson) =>
          asArray(pick(lesson, "slides")).length > 0 ||
          asArray(pick(lesson, "asr")).length > 0 ||
          pick(lesson, "pptStatus", "ppt_status") === "ready" ||
          pick(lesson, "asrStatus", "asr_status") === "ready"
      )
      .slice()
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const totalMaterialCount = materials.length + syncedMediaLessons.length;
    const rulesRaw = pick(course, "rules");
    let rules = rulesRaw && typeof rulesRaw === "object" ? rulesRaw : {};
    if (typeof rulesRaw === "string" && rulesRaw.trim()) {
      try {
        rules = JSON.parse(rulesRaw);
      } catch (_) {
        rules = { notes: rulesRaw };
      }
    }
    const links = asArray(pick(rules, "links"));
    const ruleEntries = [
      { key: "attendance", title: "考勤与课堂要求" },
      { key: "assessment", title: "考核方式" },
      { key: "submission", title: "作业提交规则" },
      { key: "notes", title: "备注与注意事项" }
    ]
      .map((entry) => ({ ...entry, body: asText(rules[entry.key]) }))
      .filter((entry) => entry.body);

    const lessonEntries = mergeCourseLessons(course, lessons);
    const todayIsoValue = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());

    const collectedEntries = lessonEntries.filter((entry) => entry.lesson).slice().reverse();
    const pendingEntries = lessonEntries.filter((entry) => !entry.lesson).slice().reverse();

    const sessionMeta = (entry) => {
      const slot = entry.slot;
      const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
      const periods = slotPeriodValues(slot);
      const room = String(pick(entry.lesson, "location") || pick(slot, "room") || "").trim();
      return [
        entry.week ? `第 ${entry.week} 周` : "",
        periods ? `${WEEKDAY_LABELS[day] || ""} 第 ${periods.start}-${periods.end} 节` : "",
        room
      ]
        .filter(Boolean)
        .join(" · ");
    };

    const collectedRows = collectedEntries
      .map((entry) => {
        const lesson = entry.lesson;
        const slideCount = asArray(pick(lesson, "slides")).length;
        const asrCount = asArray(pick(lesson, "asr")).length;
        const futureLesson = Boolean(lesson.date && /^\d{4}-\d{2}-\d{2}$/.test(lesson.date) && lesson.date > todayIsoValue);
        const availability = futureLesson
          ? '<span class="badge badge-neutral">待发布</span>'
          : !slideCount && !asrCount
            ? '<span class="badge badge-amber">无课件 / 转写</span>'
            : !slideCount
              ? '<span class="badge badge-amber">仅转写</span>'
              : !asrCount
                ? '<span class="badge badge-amber">仅 PPT</span>'
                : '<span class="badge badge-emerald">已就绪</span>';
        return `<div class="lesson-row" role="link" tabindex="0" data-open-studio="${esc(course.id)}|${esc(lesson.id)}">
          <span class="lesson-row-index"><b>第 ${entry.index} 讲</b><span>${esc(fmtDate(entry.date))}</span></span>
          <span class="lesson-row-main">
            <b>${esc(meaningfulLessonTitle(lesson) || "课堂记录")}</b>
            <small>${esc(sessionMeta(entry) || "打开 PPT × ASR 原话工作台")}</small>
          </span>
          <span class="lesson-row-badges">
            <span class="badge badge-neutral mono">${slideCount} 页</span>
            <span class="badge badge-neutral mono">${asrCount} 段</span>
            ${availability}
          </span>
          <span class="lesson-row-arrow">${ICONS.arrowRight}</span>
        </div>`;
      })
      .join("");

    const pendingRows = pendingEntries
      .map((entry) => `<div class="lesson-row is-pending">
          <span class="lesson-row-index"><b>第 ${entry.index} 讲</b><span>${esc(fmtDate(entry.date))}</span></span>
          <span class="lesson-row-main">
            <b>课表安排</b>
            <small>${esc(sessionMeta(entry) || "按课表周次列出")} · 尚未采集</small>
          </span>
          <span class="lesson-row-badges">
            ${entry.week ? `<span class="badge badge-neutral">第 ${entry.week} 周</span>` : ""}
            <span class="badge badge-amber">未采集</span>
          </span>
          <span class="lesson-row-actions">
            <button type="button" class="btn btn-ghost btn-xs" data-zy-collect="${esc(course.id)}">${ICONS.refresh} 检查采集</button>
          </span>
        </div>`)
      .join("");

    const tabBody = lessonEntries.length
      ? `<div class="lesson-groups">
          ${
            collectedEntries.length
              ? `<div class="lesson-group">
                  <div class="lesson-group-head"><span>已采集课次</span><small>${collectedEntries.length} 讲的 PPT / ASR 已入库，点击打开工作台</small></div>
                  <div class="lesson-list">${collectedRows}</div>
                </div>`
              : ""
          }
          ${
            pendingEntries.length
              ? `<div class="lesson-group">
                  <div class="lesson-group-head"><span>课表排课 · 尚未采集</span><small>${pendingEntries.length} 讲按课表周次自动列出，采集后会自动并入上方，不是已保存的课次</small></div>
                  <div class="lesson-list">${pendingRows}</div>
                </div>`
              : ""
          }
        </div>`
      : `<div class="empty-state course-empty">
          <span class="empty-icon">${ICONS.calendar}</span>
          <strong>该课程还没有课次</strong>
          <span>课表中没有可用的上课时间；导入课表或编辑课程时间后，这里会按周次列出每一讲。</span>
          <button type="button" class="btn btn-primary btn-sm" data-zy-collect="${esc(course.id)}">${ICONS.refresh} 立即检查采集</button>
        </div>`;

    const description = String(pick(course, "description") || "").trim();
    const facts = [
      { label: "上课时间", value: scheduleSummary(asArray(pick(course, "schedule"))) },
      { label: "教师", value: course.teacher || "" },
      { label: "教室", value: course.location || "" },
      { label: "学期", value: course.semester || "" },
      { label: "学分", value: course.credits !== null && course.credits !== undefined ? String(course.credits) : "" },
      { label: "课程代码", value: course.code || "" }
    ].filter((fact) => fact.value);
    const infoCard = `<div class="card course-info">
      <div class="course-info-head">
        <div>
          <h3>课程信息</h3>
          <p>来自教务与智云的信息都汇总在这里，可以手动修改。</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-course-edit="${esc(course.id)}">编辑课程</button>
      </div>
      ${
        description
          ? `<p class="course-description">${esc(description).replace(/\n/g, "<br>")}</p>`
          : `<p class="course-description is-empty">还没有课程描述。点「编辑课程」补充课程简介、考核说明或注意事项。</p>`
      }
      <div class="course-facts">
        ${facts
          .map(
            (fact) => `<div class="course-fact"><span>${esc(fact.label)}</span><b>${esc(fact.value)}</b></div>`
          )
          .join("")}
      </div>
    </div>`;

    return `
      <div class="card course-hero" style="--course-color:${esc(course.color || "#7170ff")}">
        <div>
          <div class="course-hero-top">
            <button type="button" class="btn btn-ghost btn-xs" data-nav="courses">${ICONS.arrowLeft} 课程资料</button>
            ${course.code ? `<span class="badge badge-neutral mono">${esc(course.code)}</span>` : ""}
            ${course.semester ? `<span class="badge badge-blue">${esc(course.semester)}</span>` : ""}
          </div>
          <h1 class="page-title">${esc(course.name)}</h1>
          <div class="course-hero-tags">
            <span class="badge badge-neutral">${ICONS.user} ${esc(course.teacher || "教师未记录")}</span>
            ${course.location ? `<span class="badge badge-neutral">${ICONS.pin} ${esc(course.location)}</span>` : ""}
            ${course.credits ? `<span class="badge badge-neutral">${esc(String(course.credits))} 学分</span>` : ""}
            ${pick(course, "campus") ? `<span class="badge badge-neutral">${esc(pick(course, "campus"))}</span>` : ""}
            <span class="badge badge-neutral mono">${lessonEntries.length} 讲</span>
          </div>
        </div>
      </div>

      ${infoCard}

      ${renderZhiyunPanel(course)}

      <div class="course-section-heading course-section-heading-with-filter">
        <div class="course-section-heading-main">
          <h2>讲次</h2>
          <span>${lessonEntries.length} 讲 · 已采集 ${collectedEntries.length} 讲，课表排课 ${pendingEntries.length} 讲</span>
        </div>
      </div>

      ${tabBody}`;
  };

  const courseScheduleDraft = (course) =>
    asArray(course.schedule).map((slot) => ({
      dayOfWeek: Number(pick(slot, "dayOfWeek", "day_of_week")) || 1,
      startPeriod: Number(pick(slot, "startPeriod", "start_period")) || 1,
      endPeriod: Number(pick(slot, "endPeriod", "end_period")) || Number(pick(slot, "startPeriod", "start_period")) || 1,
      weeks: courseWeekList(slot),
      room: String(pick(slot, "room") || ""),
      startTime: String(pick(slot, "startTime", "start_time") || ""),
      endTime: String(pick(slot, "endTime", "end_time") || "")
    }));

  const openCourseEditor = (courseId) => {
    const course = courseById(courseId);
    if (!course) return;
    state.courseEdit = {
      courseId,
      draft: {
        name: course.name || "",
        code: course.code || "",
        teacher: course.teacher || "",
        semester: course.semester || "",
        campus: course.campus || "",
        location: course.location || "",
        credits: course.credits !== null && course.credits !== undefined ? String(course.credits) : "",
        description: course.description || "",
        schedule: courseScheduleDraft(course)
      }
    };
    renderCourseEditorModal();
  };

  const courseEditorSlotRow = (slot, index, periods) => `<div class="course-editor-slot" data-slot-row="${index}">
      <select class="select" data-slot-day aria-label="星期">
        ${WEEKDAY_LABELS.slice(1)
          .map((label, i) => `<option value="${i + 1}" ${Number(slot.dayOfWeek) === i + 1 ? "selected" : ""}>${label}</option>`)
          .join("")}
      </select>
      <select class="select" data-slot-start aria-label="开始节次">
        ${periods
          .map((period) => `<option value="${period.n}" ${Number(slot.startPeriod) === period.n ? "selected" : ""}>${period.n} 节</option>`)
          .join("")}
      </select>
      <span class="course-editor-dash">–</span>
      <select class="select" data-slot-end aria-label="结束节次">
        ${periods
          .map((period) => `<option value="${period.n}" ${Number(slot.endPeriod) === period.n ? "selected" : ""}>${period.n} 节</option>`)
          .join("")}
      </select>
      <input class="input mono" data-slot-weeks aria-label="周次" placeholder="周次 5,7,9-18" value="${esc(weeksToInput(slot.weeks))}" />
      <input class="input" data-slot-room aria-label="教室" placeholder="教室" value="${esc(slot.room || "")}" />
      <button type="button" class="icon-btn" data-course-slot-remove="${index}" aria-label="删除这个时间段">✕</button>
    </div>`;

  const renderCourseEditorModal = () => {
    const edit = state.courseEdit;
    if (!edit) return;
    const draft = edit.draft;
    const periods = timetablePeriods();
    const slots = draft.schedule.length
      ? draft.schedule
      : [{ dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [], room: draft.location || "" }];
    openModal(`<div class="modal-card modal-card-wide course-editor-modal">
      <div class="modal-header">
        <div>
          <h2 class="modal-title">编辑课程</h2>
          <p class="modal-subtitle">名称、教师、时间、教室与描述都会写入本机；手动修改后请勿直接覆盖同步数据。</p>
        </div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
      </div>
      <div class="modal-body modal-scroll">
        <div class="course-editor-grid">
          <label class="tlt-field"><span class="tlt-label">课程名称</span><input id="ce-name" class="input" value="${esc(draft.name)}" placeholder="课程名称" /></label>
          <label class="tlt-field"><span class="tlt-label">课程代码</span><input id="ce-code" class="input mono" value="${esc(draft.code)}" placeholder="例如 CS201" /></label>
          <label class="tlt-field"><span class="tlt-label">教师</span><input id="ce-teacher" class="input" value="${esc(draft.teacher)}" placeholder="任课教师" /></label>
          <label class="tlt-field"><span class="tlt-label">学期</span><input id="ce-semester" class="input" value="${esc(draft.semester)}" placeholder="例如 2026-2027 秋冬" /></label>
          <label class="tlt-field"><span class="tlt-label">校区</span><input id="ce-campus" class="input" value="${esc(draft.campus)}" placeholder="例如 工程师学院" /></label>
          <label class="tlt-field"><span class="tlt-label">教室</span><input id="ce-location" class="input" value="${esc(draft.location)}" placeholder="例如 工教二 101" /></label>
          <label class="tlt-field"><span class="tlt-label">学分</span><input id="ce-credits" class="input mono" inputmode="decimal" value="${esc(draft.credits)}" placeholder="例如 2" /></label>
        </div>
        <label class="tlt-field course-editor-desc">
          <span class="tlt-label">课程描述</span>
          <textarea id="ce-description" class="textarea" rows="4" placeholder="课程简介、考核说明或注意事项…">${esc(draft.description)}</textarea>
        </label>
        <div class="course-editor-schedule">
          <div class="course-editor-schedule-head">
            <span>上课时间</span>
            <small>周次支持 5,7,9-18 的写法；节次按当前作息换算起止时刻。</small>
          </div>
          <div class="course-editor-slots">
            ${slots.map((slot, index) => courseEditorSlotRow(slot, index, periods)).join("")}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-sm" data-course-slot-add>＋ 添加时间段</button>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-close-modal>取消</button>
        <button type="button" class="btn btn-primary" data-course-edit-save>保存课程</button>
      </div>
    </div>`, { noFocus: true });
  };

  const captureCourseEditorDraft = () => {
    const edit = state.courseEdit;
    if (!edit) return;
    const read = (id) => {
      const el = document.getElementById(id);
      return el ? el.value : "";
    };
    edit.draft = {
      ...edit.draft,
      name: read("ce-name"),
      code: read("ce-code"),
      teacher: read("ce-teacher"),
      semester: read("ce-semester"),
      campus: read("ce-campus"),
      location: read("ce-location"),
      credits: read("ce-credits"),
      description: read("ce-description"),
      schedule: [...document.querySelectorAll("[data-slot-row]")].map((row) => {
        const start = Number((row.querySelector("[data-slot-start]") || {}).value) || 1;
        const end = Number((row.querySelector("[data-slot-end]") || {}).value) || start;
        return {
          dayOfWeek: Number((row.querySelector("[data-slot-day]") || {}).value) || 1,
          startPeriod: clamp(start, 1, 14),
          endPeriod: clamp(end, start, 14),
          weeks: parseWeeksInput((row.querySelector("[data-slot-weeks]") || {}).value),
          room: String((row.querySelector("[data-slot-room]") || {}).value || "").trim()
        };
      })
    };
  };

  const saveCourseEditor = async () => {
    const edit = state.courseEdit;
    if (!edit) return;
    captureCourseEditorDraft();
    const draft = edit.draft;
    if (!draft.name.trim()) {
      toast("请填写课程名称", "warn");
      return;
    }
    const periods = timetablePeriods();
    const schedule = draft.schedule.map((slot) => {
      const start = clamp(Number(slot.startPeriod) || 1, 1, 14);
      const end = clamp(Number(slot.endPeriod) || start, start, 14);
      return {
        dayOfWeek: clamp(Number(slot.dayOfWeek) || 1, 1, 7),
        startPeriod: start,
        endPeriod: end,
        startTime: (periods[start - 1] || {}).start || "",
        endTime: (periods[end - 1] || {}).end || "",
        weeks: slot.weeks,
        room: slot.room || ""
      };
    });
    try {
      const data = await api(`/api/courses/${encodeURIComponent(edit.courseId)}`, {
        method: "PATCH",
        body: {
          name: draft.name.trim(),
          code: draft.code.trim(),
          teacher: draft.teacher.trim(),
          semester: draft.semester.trim(),
          campus: draft.campus.trim(),
          location: draft.location.trim(),
          description: draft.description.trim(),
          credits: draft.credits.trim() === "" ? null : Number(draft.credits),
          schedule
        }
      });
      const course = data.course;
      if (course) {
        state.courses = state.courses.map((item) => (item.id === course.id ? { ...item, ...course } : item));
        const detail = state.details.get(course.id);
        if (detail) detail.course = { ...detail.course, ...course };
      }
      state.courseEdit = null;
      closeModal(false);
      renderAll({ keepScroll: true });
      toast("课程信息已保存", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  /* ========================================================================
     View 3C: Lesson Studio (PPT × ASR)
     ======================================================================== */
  const slideTags = (tags) =>
    asArray(tags)
      .filter(Boolean)
      .map((tag) => {
        const value = String(tag);
        if (/重点|key/i.test(value)) return `<span class="slide-tag slide-tag-key">🔥 ${esc(value)}</span>`;
        if (/考点|exam/i.test(value)) return `<span class="slide-tag slide-tag-exam">🎯 ${esc(value)}</span>`;
        if (/作业|homework|hw/i.test(value)) return `<span class="slide-tag slide-tag-hw">📝 ${esc(value)}</span>`;
        return `<span class="slide-tag badge-neutral">${esc(value)}</span>`;
      })
      .join("");

  const meaningfulSlideTitle = (slide, page) => {
    const raw = String(pick(slide, "title") || "").trim();
    if (!raw) return "";
    const generic = [`第 ${page} 页`, `第${page}页`, `P.${page}`, `P${page}`];
    return generic.includes(raw) ? "" : raw;
  };

  const lessonNotes = (lesson) => pick(lesson, "notes") || {};

  const renderLessonStudio = () => {
    const detail = state.details.get(state.activeCourseId);
    const course = (detail && detail.course) || courseById(state.activeCourseId);
    if (!course || !course.id) {
      state.lessonData = null;
      return `<div class="card empty-state">
        <span class="empty-icon">${ICONS.book}</span>
        <strong>该课程或课次已不存在</strong>
        <span>演示数据可能已被清除，或课程已被删除。</span>
        <div class="toolbar-group" style="justify-content:center">
          <button type="button" class="btn btn-primary btn-sm" data-nav="schedule">返回我的课表</button>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="courses">查看我的课程</button>
        </div>
      </div>`;
    }
    const lessons = asArray(detail && detail.lessons);
    const lesson =
      (state.lessonData && state.lessonData.lesson && state.lessonData.lesson.id === state.activeLessonId
        ? state.lessonData.lesson
        : null) ||
      lessons.find((item) => item.id === state.activeLessonId) ||
      defaultLessonFor(detail) ||
      null;

    if (!lesson) {
      return `<div class="card empty-state">
        <span class="empty-icon">${ICONS.book}</span>
        <strong>该课程还没有课次</strong>
        <span>后台匹配智云课堂并完成采集后，讲次会出现在这里。</span>
        <button type="button" class="btn btn-secondary btn-sm" data-open-course="${esc(state.activeCourseId)}">返回课程详情</button>
      </div>`;
    }

    const slides = asArray(pick(lesson, "slides"));
    const asr = asArray(pick(lesson, "asr"));
    const replayUrl = pick(lesson, "replayUrl", "replay_url") || "";
    const slideQuery = String(state.slideSearch || "").trim().toLowerCase();
    const filteredSlides = slides.filter((slide) => {
      if (!slideQuery) return true;
      const page = String(Number(pick(slide, "page")) || "");
      const title = String(pick(slide, "title") || "").toLowerCase();
      const bullets = asArray(pick(slide, "pptBullets", "ppt_bullets")).join(" ").toLowerCase();
      const pageText = asr
        .filter((segment) => Number(pick(segment, "page")) === Number(pick(slide, "page")))
        .map((segment) => pick(segment, "text") || "")
        .join(" ")
        .toLowerCase();
      return (
        page === slideQuery ||
        `p.${page}`.includes(slideQuery) ||
        `第${page}页`.includes(slideQuery) ||
        title.includes(slideQuery) ||
        bullets.includes(slideQuery) ||
        pageText.includes(slideQuery)
      );
    });
    const visibleSlides = filteredSlides.slice(0, Math.max(10, state.slideVisibleLimit || 40));
    const remainingSlides = Math.max(0, filteredSlides.length - visibleSlides.length);

    const slideCards = visibleSlides
      .map((slide) => {
        const page = Number(pick(slide, "page")) || 1;
        const seconds = Number(pick(slide, "createdSec", "created_sec", "timestampSec", "timestamp_sec")) || 0;
        const bullets = asArray(pick(slide, "pptBullets", "ppt_bullets"));
        const pageSegments = asr.filter((segment) => Number(pick(segment, "page")) === page);
        const pageAsrText =
          String(pick(slide, "asrExcerpt", "asr_excerpt") || "") ||
          pageSegments.map((segment) => pick(segment, "text") || "").join("");
        const expanded = state.expandedAsr.has(page);
        const span = seconds ? fmtDuration(seconds) : `P.${page}`;
        const hasImage = Boolean(pick(slide, "imgUrl", "img_url"));
        const slideTitle = meaningfulSlideTitle(slide, page);
        const hasText = bullets.length > 0 || Boolean(pageAsrText);
        const layoutClass = !hasImage ? "is-text-only" : !hasText ? "is-media-only" : "";
        return `<article class="card aligned-card ${layoutClass} ${state.activeSlidePage === page ? "is-selected" : ""}" id="slide-card-${page}" data-card-slide="${page}">
          <div class="aligned-card-head">
            <div class="aligned-card-title-wrap">
              <span class="aligned-page-pill mono">P.${page}</span>
              ${slideTitle ? `<h3 class="aligned-card-title">${esc(slideTitle)}</h3>` : ""}
            </div>
            ${
              replayUrl
                ? `<a class="replay-capsule mono" href="${esc(replayAt(replayUrl, seconds))}" target="_blank" rel="noreferrer noopener" title="打开智云回放并在可支持时定位到该时间点">${ICONS.play} ${esc(seconds ? span : "回放")}</a>`
                : seconds
                  ? `<span class="replay-capsule mono">${ICONS.play} ${esc(span)}</span>`
                  : ""
            }
          </div>
          ${
            hasImage
              ? `<div class="media-frame"><img class="slide-thumb" src="${esc(pick(slide, "imgUrl", "img_url"))}" alt="第 ${page} 页课件图片" loading="lazy" style="max-height:320px;object-fit:contain"/></div>`
              : ""
          }
          ${
            !hasText
              ? `<div class="aligned-inline-note">本页没有可提取的文字或课堂转写。</div>`
              : ""
          }
          <div class="aligned-body-grid">
            ${
              bullets.length
                ? `<div class="aligned-panel aligned-panel-ppt">
              <div class="aligned-panel-label">📄 PPT 文字</div>
              <ul class="bullet-list">${bullets.map((bullet) => `<li>${esc(bullet)}</li>`).join("")}</ul>
            </div>`
                : ""
            }
            ${
              pageAsrText
                ? `<div class="aligned-panel aligned-panel-asr">
              <div class="aligned-panel-label">🎙️ 原始 ASR 转写</div>
              <div class="zy-page-asr">${esc(pageAsrText)}</div>
            </div>`
                : ""
            }
          </div>
          ${
            pageSegments.length
              ? `<div class="raw-asr-wrap">
                  <button type="button" class="raw-asr-toggle" data-toggle-asr="${page}">
                    ${ICONS.chevronDown}
                    <span>${expanded ? "收起逐句原始转写" : `查看逐句原始转写（${pageSegments.length} 段，带时间戳）`}</span>
                  </button>
                  ${
                    expanded
                      ? `<div class="raw-asr-box">${pageSegments
                          .map(
                            (segment) =>
                              `<div><span class="asr-line-time mono">[${esc(fmtDuration(pick(segment, "startSec", "start_sec")))}]</span><span>${esc(
                                pick(segment, "text") || ""
                              )}</span></div>`
                          )
                          .join("")}</div>`
                      : ""
                  }
                </div>`
              : ""
          }
        </article>`;
      })
      .join("");

    const asrOnly = slides.length
      ? ""
      : asr.length
        ? `<div class="card studio-asr-only">
            <div class="studio-asr-only-head">
              <span class="badge badge-blue">课堂原始转写</span>
              <span>${asr.length} 段 · 带时间戳</span>
            </div>
            <div class="studio-transcript-list">
              ${asr
                .map(
                  (segment) =>
                    `<div><span class="asr-line-time mono">[${esc(fmtDuration(pick(segment, "startSec", "start_sec")))}]</span><span>${esc(
                      pick(segment, "text") || ""
                    )}</span></div>`
                )
                .join("")}
            </div>
          </div>`
        : `<div class="card empty-state">
            <span class="empty-icon">${ICONS.book}</span>
            <strong>这讲还没有 PPT 或 ASR</strong>
            <span>后台采集完成后会自动出现；也可以返回课程详情手动检查。</span>
            ${replayUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(replayUrl)}" target="_blank" rel="noreferrer noopener">${ICONS.play} 打开智云回放</a>` : ""}
          </div>`;

    const rail = slides.length
      ? `<aside class="card slide-rail" aria-label="PPT 逐页导航">
          <div class="slide-rail-head">
            <span>PPT 逐页导航</span>
            <span class="mono">${filteredSlides.length}/${slides.length} 页</span>
          </div>
          <div class="slide-rail-controls">
            <div class="slide-rail-filter-row">
              <input id="slide-search-input" class="input" placeholder="筛选页码或关键词…" value="${esc(state.slideSearch)}" />
            </div>
          </div>
          ${
            visibleSlides.length
              ? visibleSlides
                  .map((slide) => {
                    const page = Number(pick(slide, "page")) || 1;
                    const seconds = Number(pick(slide, "createdSec", "created_sec", "timestampSec", "timestamp_sec")) || 0;
                    const railTitle = meaningfulSlideTitle(slide, page);
                    return `<button type="button" class="slide-nav-item ${state.activeSlidePage === page ? "is-active" : ""}" data-select-slide="${page}">
                      <span class="slide-nav-p mono">${page}</span>
                      <span class="slide-nav-title">${esc(railTitle)}</span>
                      <span class="slide-nav-time mono">${seconds ? esc(fmtDuration(seconds)) : ""}</span>
                    </button>`;
                  })
                  .join("")
              : `<div class="empty-state-inline">没有符合筛选条件的页码</div>`
          }
          ${
            remainingSlides
              ? `<button type="button" class="btn btn-secondary btn-xs" data-slide-show-more style="width:100%">加载后续页码（还有 ${remainingSlides} 页）</button>`
              : ""
          }
        </aside>`
      : "";

    const body = slides.length
      ? `<div class="studio-dual-pane">
          ${rail}
          <div class="aligned-stream">
            ${visibleSlides.length ? slideCards : `<div class="card empty-state"><strong>没有匹配的 PPT 页面</strong><span>清空筛选条件后再看全部页面。</span></div>`}
            ${
              remainingSlides
                ? `<div class="card" style="padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                    <span style="font-size:12.5px;color:var(--ink-secondary)">已显示前 ${visibleSlides.length} 页（共 ${filteredSlides.length} 页）</span>
                    <div class="toolbar-group">
                      <button type="button" class="btn btn-secondary btn-xs" data-slide-show-more>再加载 40 页</button>
                      <button type="button" class="btn btn-ghost btn-xs" data-slide-show-all>显示全部 (${filteredSlides.length})</button>
                    </div>
                  </div>`
                : ""
            }
          </div>
        </div>`
      : asrOnly;

    return `
      <div class="card studio-toolbar">
        <div class="studio-toolbar-left">
          <button type="button" class="btn btn-ghost btn-sm" data-open-course="${esc(course.id || state.activeCourseId)}">
            ${ICONS.arrowLeft} ${esc(course.name || "课程")}
          </button>
          <select id="studio-lesson-select" class="select studio-lesson-select" aria-label="切换课次">
            ${lessons
              .map(
                (item) =>
                  `<option value="${esc(item.id)}" ${item.id === lesson.id ? "selected" : ""}>第 ${esc(pick(item, "indexNum", "index_num") || "")} 讲${
                    meaningfulLessonTitle(item)
                      ? ` · ${esc(meaningfulLessonTitle(item))}`
                      : ""
                  }${item.date ? ` (${esc(fmtDate(item.date))})` : ""}</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="studio-toolbar-right">
          ${replayUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(replayUrl)}" target="_blank" rel="noreferrer noopener">${ICONS.play} 直达智云回放</a>` : ""}
          <button type="button" class="btn btn-secondary btn-sm" data-zy-search>${ICONS.search} 检索原话</button>
          <button type="button" class="btn btn-primary btn-sm" data-export-lesson-md="${esc(lesson.id)}">${ICONS.download} 导出 Markdown</button>
          <button type="button" class="btn btn-secondary btn-sm" data-zy-export-obsidian="${esc(course.id || state.activeCourseId)}">${ICONS.download} 导出 Obsidian</button>
        </div>
      </div>
      <div class="studio-simple-meta">
        <span>${esc(fmtDate(lesson.date))}</span>
        <span>${slides.length} 页 PPT</span>
        <span>${asr.length} 段原始 ASR</span>
        ${replayUrl ? `<span>回放可直达</span>` : ""}
      </div>
      ${body}`;
  };

  /* ========================================================================
     View 4: AI Study Copilot (streaming SSE)
     ======================================================================== */
  const DOC_TYPE_OPTIONS = [
    { id: "course", label: "课程规则与公告" },
    { id: "lesson", label: "课次对齐笔记" },
    { id: "slide", label: "PPT 原页" },
    { id: "asr", label: "ASR 语音转写" },
    { id: "assignment", label: "作业原文与 DDL" },
    { id: "material", label: "课程资料正文" }
  ];

  const PROMPT_CARDS = [
    { id: "deadlines", title: "理清最近的作业与截止时间", desc: "汇总学在浙大与课堂口头作业，保留原文要求与截止时刻。", query: "我最近有哪些待交作业？请按截止时间列出，并保留老师原文里的要求。" },
    { id: "review", title: "把最近一讲整理成复习提纲", desc: "从 PPT 原页与 ASR 转写中提炼结构，标出考点与易错点。", query: "把最近一讲的 PPT 与课堂转写整理成一份复习提纲，标出重点与易错点，并给出出处。" },
    { id: "quiz", title: "根据课程资料出 5 道自测题", desc: "题目与参考答案都要求能回到课件或转写原文核验。", query: "根据最近一讲的课件和课堂转写，出 5 道自测题并给出参考答案与原文出处。" },
    { id: "concept", title: "用课堂原话解释一个概念", desc: "先检索你的课程资料，再区分老师原话与通用解释。", query: "请用课件和老师课堂上讲过的话，解释这学期最核心的一个概念，并注明是原话还是通用解释。" }
  ];

  const activeCopilotModel = () => {
    const id = state.bindings && state.bindings.copilot;
    return state.models.find((model) => model.id === id) || state.models.find((model) => model.enabled !== false) || state.models[0] || null;
  };

  const scopeLabel = () => {
    const selected = state.copilot.courseIds;
    if (!state.courses.length) return "尚未同步课程";
    if (!selected.size || selected.size === state.courses.length) return `全部已同步课程（${state.courses.length} 门）`;
    const names = state.courses.filter((course) => selected.has(course.id)).map((course) => course.name);
    return names.length > 2 ? `${names.slice(0, 2).join("、")} 等 ${names.length} 门` : names.join("、");
  };

  const renderCitationBar = (citations) => {
    if (!asArray(citations).length) return "";
    return `<div class="ai-citations-bar">
      <span>原文溯源（点击右侧展开）：</span>
      ${citations
        .map(
          (citation) =>
            `<button type="button" class="citation-pill ${citation.docType === "asr" ? "is-asr" : citation.docType === "assignment" ? "is-courses" : ""}" data-open-evidence="${esc(
              citation.id
            )}">[${esc(citation.label || citation.title || citation.id)}]</button>`
        )
        .join("")}
    </div>`;
  };

  const renderCopilotMessages = () => {
    const copilot = state.copilot;
    const messages = copilot.messages
      .map((message) => {
        if (message.role === "user") {
          return `<div class="chat-msg chat-msg-user">${esc(message.content)}</div>`;
        }
        const looksLikeFailure =
          message.isError || /^(?:（本次回答没有完成|这次没有生成有效回答|模型未返回有效回答)/.test(String(message.content || "").trim());
        return `<div class="chat-msg chat-msg-ai">
          <div class="ai-msg-head">
            <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--accent)">${ICONS.sparkles} 求是学伴</span>
            <span>${esc(message.meta || "基于本机课程资料与引用作答")}</span>
          </div>
          <div class="ai-msg-body md-body">${renderMarkdown(message.content || "")}</div>
          ${
            looksLikeFailure
              ? `<div class="copilot-error-callout">
                  <span>未能完成本次回答。</span>
                  <div class="inline-actions">
                    ${state.lastCopilotPrompt ? `<button type="button" class="btn btn-primary btn-xs" data-retry-copilot>重新发送</button>` : ""}
                    <button type="button" class="btn btn-secondary btn-xs" data-open-model-settings>检查模型设置</button>
                  </div>
                </div>`
              : ""
          }
          ${renderCitationBar(message.citations)}
        </div>`;
      })
      .join("");

    const streaming = copilot.streaming
      ? `<div class="chat-msg chat-msg-ai" id="stream-msg">
          <div class="ai-msg-head">
            <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--accent)">${ICONS.sparkles} 求是学伴</span>
            <span class="stream-status" id="stream-status">${
              copilot.streamError ? esc(copilot.streamError) : `<span class="spinner"></span> ${esc(copilot.status || "正在检索课程资料…")}`
            }</span>
          </div>
          <div class="ai-msg-body md-body" id="stream-body">${renderMarkdown(copilot.streamContent || "")}${
            copilot.streamContent ? '<span class="stream-cursor"></span>' : ""
          }</div>
          <div id="stream-citations">${renderCitationBar(copilot.streamCitations)}</div>
        </div>`
      : "";

    const empty =
      !messages && !streaming
        ? `<div class="card empty-state" style="background:var(--bg-subtle);border-style:dashed">
            <span class="empty-icon">${ICONS.sparkles}</span>
            <strong>开始一次可溯源的复习问答</strong>
            <span>回答只基于本机已同步的 PPT、ASR 转写、对齐笔记和作业原文；每条结论都会带上可点击的原文引用。</span>
          </div>`
        : "";

    return `${empty}${messages}${streaming}`;
  };

  const renderCopilot = () => {
    const model = activeCopilotModel();
    const selectedCourses = state.copilot.courseIds;
    const allSelected = state.courses.length > 0 && selectedCourses.size === state.courses.length;
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">AI 复习私教（可溯源问答）</h1>
          <p class="page-subtitle">严格基于本机课程资料回答；点击任意来源胶囊会在右侧抽屉展示 PPT 原页、ASR 原话或作业原文</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-clear-copilot>${ICONS.trash} 清空对话</button>
      </div>

      <div class="copilot-layout">
        <aside class="card copilot-scope-panel">
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--ink-muted);margin-bottom:8px;text-transform:uppercase">检索课程范围</div>
            ${
              state.courses.length
                ? `<div class="scope-list">
                    <button type="button" class="scope-btn ${allSelected ? "is-active" : ""}" data-copilot-all>
                      <span>全部课程</span>
                      <span class="badge badge-neutral">${state.courses.length}</span>
                    </button>
                    ${state.courses
                      .map(
                        (course) => `
                      <div class="scope-btn ${selectedCourses.has(course.id) ? "is-active" : ""}">
                        <label class="source-check-row" style="gap:7px;min-width:0;cursor:pointer">
                          <input type="checkbox" data-copilot-course="${esc(course.id)}" ${selectedCourses.has(course.id) ? "checked" : ""} />
                          <span class="shortcut-dot" style="background:${esc(course.color || "#1D5BBF")}"></span>
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc(course.name)}</span>
                        </label>
                      </div>`
                      )
                      .join("")}
                  </div>`
                : `<div class="timetable-empty-note">还没有课程。同步或新建课程后即可限定检索范围。</div>`
            }
          </div>

          <div style="border-top:1px solid var(--border-subtle);padding-top:12px">
            <div style="font-size:12px;font-weight:700;color:var(--ink-muted);margin-bottom:8px;text-transform:uppercase">允许检索的知识源</div>
            ${DOC_TYPE_OPTIONS.map(
              (option) => `
              <label class="source-check-row">
                <input type="checkbox" data-copilot-doctype="${option.id}" ${state.copilot.docTypes.has(option.id) ? "checked" : ""} />
                <span>${option.label}</span>
              </label>`
            ).join("")}
          </div>

          <div style="border-top:1px solid var(--border-subtle);padding-top:12px;font-size:11.5px;color:var(--ink-muted);line-height:1.6">
            当前私教模型：<strong class="mono" style="color:var(--ink-primary)">${
              model ? esc(`${model.model}（${model.protocol === "anthropic" ? "Anthropic" : "OpenAI"}）`) : "尚未配置"
            }</strong><br/>
            引用来自本地全文索引，模型不会联网补写事实；找不到依据时会直接说明。
          </div>
        </aside>

        <div class="copilot-main">
          <div class="prompt-cards-grid">
            ${PROMPT_CARDS.map(
              (prompt) => `
              <button type="button" class="prompt-card" data-copilot-prompt="${esc(prompt.query)}">
                <div class="prompt-card-title">${ICONS.sparkles} ${esc(prompt.title)}</div>
                <div class="prompt-card-desc">${esc(prompt.desc)}</div>
              </button>`
            ).join("")}
          </div>

          <div class="chat-thread" id="copilot-thread">${renderCopilotMessages()}</div>

          ${
            state.models.length === 0
              ? `<div class="card" style="padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                  <span style="font-size:12.5px;color:var(--ink-secondary)">还没有配置 AI 模型，配置后才能生成回答。</span>
                  <button type="button" class="btn btn-primary btn-xs" data-nav="settings">去配置模型</button>
                </div>`
              : ""
          }

          <form id="copilot-form" class="card copilot-composer">
            <input type="text" id="copilot-input" class="input" placeholder="针对「${esc(scopeLabel())}」提问，例如：这次作业的原文要求是什么？" autocomplete="off" ${
              state.copilot.streaming ? "disabled" : ""
            } />
            ${
              state.copilot.streaming
                ? `<button type="button" class="btn btn-secondary btn-sm" data-stop-copilot>停止</button>`
                : `<button type="submit" class="btn btn-primary btn-sm">${ICONS.send} 发送</button>`
            }
          </form>
        </div>
      </div>`;
  };

  const scrollCopilot = () => {
    requestAnimationFrame(() => {
      const thread = document.getElementById("copilot-thread");
      if (thread && thread.lastElementChild) {
        thread.lastElementChild.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    });
  };

  const updateStreamDom = () => {
    const body = document.getElementById("stream-body");
    const status = document.getElementById("stream-status");
    const citations = document.getElementById("stream-citations");
    if (!body) return;
    if (state.copilot.streamError) {
      body.innerHTML = `<p>${esc(state.copilot.streamError)}</p>`;
    } else {
      body.innerHTML = renderMarkdown(state.copilot.streamContent || "") + (state.copilot.streamContent ? '<span class="stream-cursor"></span>' : "");
    }
    if (status) {
      status.innerHTML = state.copilot.streamError
        ? esc(state.copilot.streamError)
        : `<span class="spinner"></span> ${esc(state.copilot.status || "正在检索课程资料…")}`;
    }
    if (citations) citations.innerHTML = renderCitationBar(state.copilot.streamCitations);
  };

  const loadCopilotHistory = async () => {
    if (state.copilot.loaded) return;
    state.copilot.loaded = true;
    try {
      const data = await api("/api/copilot/history");
      const messages = asArray(data.messages).map((message) => ({
        id: message.id,
        role: message.role === "assistant" ? "assistant" : "user",
        content: String(message.content || ""),
        citations: asArray(message.citations),
        meta: ""
      }));
      for (const message of messages) {
        for (const citation of asArray(message.citations)) {
          if (citation && citation.id) state.citationIndex.set(citation.id, citation);
        }
      }
      state.copilot.messages = messages;
    } catch (err) {
      /* history is optional */
    }
  };

  const sendCopilot = async (text) => {
    const query = String(text || "").trim();
    if (!query || state.copilot.streaming) return;
    if (!state.models.length) {
      toast("请先在「同步与设置 → AI 模型」中配置一个模型", "warn");
      return;
    }
    state.lastCopilotPrompt = query;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    state.copilot.abort = controller;
    state.copilot.messages.push({ role: "user", content: query, citations: [] });
    state.copilot.streaming = true;
    state.copilot.streamContent = "";
    state.copilot.streamCitations = [];
    state.copilot.streamError = "";
    state.copilot.status = "正在检索课程资料…";
    renderWorkspace();
    scrollCopilot();

    const courseIds = [...state.copilot.courseIds];
    const scope = {
      courseIds: courseIds.length === state.courses.length ? [] : courseIds,
      docTypes: state.copilot.docTypes.size === DOC_TYPE_OPTIONS.length ? [] : [...state.copilot.docTypes]
    };
    const payload = {
      messages: state.copilot.messages.slice(-24).map((message) => ({ role: message.role, content: message.content })),
      scope
    };

    const reducer = (acc, event) => {
      if (!event || typeof event !== "object") return;
      if (event.type === "status") {
        state.copilot.status = String(event.text || "正在检索…");
        updateStreamDom();
      } else if (event.type === "text") {
        state.copilot.streamContent += String(event.text || "");
        updateStreamDom();
        scrollCopilot();
      } else if (event.type === "reset_text") {
        state.copilot.streamContent = String(event.text || "");
        updateStreamDom();
      } else if (event.type === "citations") {
        state.copilot.streamCitations = asArray(event.citations);
        for (const citation of state.copilot.streamCitations) {
          if (citation && citation.id) state.citationIndex.set(citation.id, citation);
        }
        updateStreamDom();
      } else if (event.type === "done") {
        if (event.content) state.copilot.streamContent = String(event.content);
        if (asArray(event.citations).length) state.copilot.streamCitations = asArray(event.citations);
        acc.done = true;
      } else if (event.type === "error") {
        state.copilot.streamError = String(event.message || "生成回答失败");
        acc.error = state.copilot.streamError;
      }
    };

    try {
      const response = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) {
        const raw = await response.text();
        let message = `请求失败（HTTP ${response.status}）`;
        try {
          const parsed = JSON.parse(raw);
          message = parsed.error || parsed.message || message;
        } catch (_) {
          /* keep generic message */
        }
        throw new Error(message);
      }
      if (!response.body || typeof response.body.getReader !== "function") {
        throw new Error("当前浏览器不支持流式响应，请使用最新版 Chrome / Edge / Safari");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const acc = { done: false, error: "" };
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf("\n\n");
        while (index >= 0) {
          const chunk = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          for (const line of chunk.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const bodyText = trimmed.slice(5).trim();
            if (!bodyText || bodyText === "[DONE]") continue;
            try {
              reducer(acc, JSON.parse(bodyText));
            } catch (_) {
              /* ignore malformed keep-alive frames */
            }
          }
          index = buffer.indexOf("\n\n");
        }
      }
      if (state.copilot.streamError) throw new Error(state.copilot.streamError);
      state.copilot.messages.push({
        role: "assistant",
        content: state.copilot.streamContent,
        citations: state.copilot.streamCitations,
        meta: `基于 ${scopeLabel()} · ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`
      });
    } catch (err) {
      const aborted = err && (err.name === "AbortError" || /aborted/i.test(String(err.message || "")));
      const message = aborted ? "已停止生成。" : err && err.message ? err.message : "生成回答失败";
      state.copilot.streamError = message;
      state.copilot.messages.push({
        role: "assistant",
        content: state.copilot.streamContent || `（本次回答没有完成：${message}）`,
        citations: state.copilot.streamCitations,
        meta: "请求未完成",
        isError: true
      });
      toast(message, "error");
    } finally {
      state.copilot.streaming = false;
      state.copilot.abort = null;
      state.copilot.status = "";
      state.copilot.streamContent = "";
      state.copilot.streamCitations = [];
      state.copilot.streamError = "";
      renderWorkspace({ keepScroll: true });
      scrollCopilot();
    }
  };

  /* ========================================================================
     View 5: Sync & Settings
     ======================================================================== */
  const protocolLabel = (protocol) => (protocol === "anthropic" ? "Anthropic" : "OpenAI");
  const modelOptionLabel = (model) =>
    `${model.name || model.model} · ${model.model} [${protocolLabel(model.protocol)}]${model.supportsVision ? " · 视觉" : ""}`;

  const currentModelForm = () => {
    if (state.editingModelId === "__new__") {
      return (
        state.modelDraft || {
          id: "__new__",
          name: "",
          protocol: "openai",
          baseUrl: "",
          apiKey: "",
          model: "",
          supportsVision: false,
          maxTokens: 4096,
          temperature: null
        }
      );
    }
    if (state.modelDraft) return state.modelDraft;
    return state.models.find((model) => model.id === state.editingModelId) || state.models[0] || null;
  };

  /* ========================================================================
     Onboarding, CAPTCHA, and task modals
     ======================================================================== */
  const captureOnboardForm = () => {
    const identity = state.onboarding.identityType;
    const studentId = document.getElementById("ob-student-id");
    const password = document.getElementById("ob-password");
    const protocol = document.querySelector("[data-ob-protocol].is-active");
    const baseUrl = document.getElementById("ob-base-url");
    const model = document.getElementById("ob-model");
    const apiKey = document.getElementById("ob-api-key");
    state.onboarding.draft = {
      identityType: identity,
      studentId: studentId ? studentId.value : state.onboarding.draft && state.onboarding.draft.studentId,
      password: password ? password.value : state.onboarding.draft && state.onboarding.draft.password,
      protocol: protocol ? protocol.dataset.obProtocol : (state.onboarding.draft && state.onboarding.draft.protocol) || "openai",
      baseUrl: baseUrl ? baseUrl.value : state.onboarding.draft && state.onboarding.draft.baseUrl,
      model: model ? model.value : state.onboarding.draft && state.onboarding.draft.model,
      apiKey: apiKey ? apiKey.value : state.onboarding.draft && state.onboarding.draft.apiKey
    };
  };

  const renderOnboarding = () => {
    const ob = state.onboarding;
    if (!ob.open) {
      closeModal(false);
      return;
    }
    const draft = ob.draft || {};
    const settings = state.settings;
    const step = ob.step;
    const steps = `
      <div class="wizard-steps" style="margin-bottom:8px">
        <span class="wizard-step-pill ${step === 1 ? "is-active" : step > 1 ? "is-done" : ""}">${step > 1 ? "✓ " : ""}1. 连接浙大统一认证</span>
        <span class="wizard-step-pill ${step === 2 ? "is-active" : ""}">2. 配置首个 AI 模型</span>
      </div>`;

    if (step === 1) {
      openModal(`
        <div class="modal-card">
          <div class="modal-header">
            <div>
              ${steps}
              <h2 class="modal-title">连接浙大统一身份认证</h2>
              <p class="modal-subtitle">账号密码只用于直接登录学校系统，并加密保存在本机，不经过任何第三方服务器。</p>
            </div>
            <button type="button" class="icon-btn" data-close-onboarding aria-label="关闭">✕</button>
          </div>
          <div class="modal-body">
            <div class="privacy-callout">
              <span class="privacy-callout-icon">${ICONS.shield}</span>
              <div><strong>本机运行：</strong>同步在本机 Node 服务中完成；课件、录音转写与笔记都只写入本地 SQLite。</div>
            </div>
            ${
              state.vault && state.vault.configured
                ? `<div class="privacy-callout" style="background:var(--emerald-soft);border-color:rgba(16,185,129,0.28)">
                    <span class="privacy-callout-icon" style="color:var(--emerald)">${ICONS.check}</span>
                    <div><strong>已连接账号：</strong><span class="mono">${esc(state.vault.usernameMasked || "")}</span>。可直接点击「下一步」，或填写新学号/密码更新。</div>
                  </div>`
                : ""
            }

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="field-group">
                <label class="field-label" for="ob-student-id">统一身份认证学号</label>
                <input id="ob-student-id" class="input mono" placeholder="如 22500001" autocomplete="username" value="${esc(draft.studentId || "")}" data-autofocus />
              </div>
              <div class="field-group">
                <label class="field-label" for="ob-password">统一认证密码</label>
                <input id="ob-password" type="password" class="input mono" placeholder="仅本机加密保存" autocomplete="current-password" value="${esc(
                  draft.password || ""
                )}" />
              </div>
            </div>

            <div class="field-group">
              <div class="field-label">需要同步的数据源</div>
              <div style="display:flex;gap:14px;flex-wrap:wrap;padding:6px 0">
                <label class="source-check-row"><input type="checkbox" data-ob-src="jw" ${ob.sources.jw ? "checked" : ""}/> 教务课表</label>
                <label class="source-check-row"><input type="checkbox" data-ob-src="zhiyun" ${ob.sources.zhiyun ? "checked" : ""}/> 智云课堂 PPT & ASR</label>
              </div>
            </div>

            ${
              ob.status
                ? `<div style="font-size:12.5px;font-weight:600;color:${
                    ob.statusKind === "error" ? "var(--rose)" : "var(--emerald)"
                  };padding:8px 10px;background:var(--bg-subtle);border-radius:8px">${esc(ob.status)}</div>`
                : ""
            }

            <div class="toolbar-group" style="padding-top:4px">
              <button type="button" class="btn btn-secondary btn-sm" data-ob-test ${ob.busy ? "disabled" : ""}>${
                ob.busy ? '<span class="spinner"></span> 测试中…' : "测试连接"
              }</button>
              <button type="button" class="btn btn-ghost btn-sm" data-demo-seed>${ob.demoBusy ? '<span class="spinner"></span> 正在载入…' : "先加载虚构示例体验"}</button>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-close-onboarding>稍后配置</button>
            <button type="button" class="btn btn-primary" data-ob-step="2">下一步：配置 AI 模型 ${ICONS.arrowRight}</button>
          </div>
        </div>`);
      return;
    }

    const models = state.models;
    const form = {
      protocol: draft.protocol || (models[0] && models[0].protocol) || "openai",
      baseUrl: draft.baseUrl !== undefined ? draft.baseUrl : models[0] ? models[0].baseUrl : "",
      model: draft.model !== undefined ? draft.model : models[0] ? models[0].model : "",
      apiKey: draft.apiKey !== undefined ? draft.apiKey : ""
    };
    openModal(`
      <div class="modal-card">
        <div class="modal-header">
          <div>
            ${steps}
            <h2 class="modal-title">配置首个 AI 模型</h2>
            <p class="modal-subtitle">支持 OpenAI 与 Anthropic 两种标准协议；之后可在「设置」里添加多个模型并按场景分配。</p>
          </div>
          <button type="button" class="icon-btn" data-close-onboarding aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          ${
            models.length
              ? `<div class="privacy-callout"><span class="privacy-callout-icon">${ICONS.check}</span><div>已有 ${models.length} 个模型配置。你可以直接沿用并开始首次同步，或在这里补充新的模型。</div></div>`
              : ""
          }

          <div class="field-group">
            <div class="field-label">接口协议</div>
            <div class="pill-tabs" style="width:fit-content">
              <button type="button" class="pill-tab ${form.protocol === "openai" ? "is-active" : ""}" data-ob-protocol="openai">OpenAI 协议 (/v1/chat/completions)</button>
              <button type="button" class="pill-tab ${form.protocol === "anthropic" ? "is-active" : ""}" data-ob-protocol="anthropic">Anthropic 协议 (/v1/messages)</button>
            </div>
            <div class="field-hint">${
              form.protocol === "anthropic"
                ? "适用于 Claude 官方与所有兼容 Anthropic Messages 协议的服务。"
                : "适用于 DeepSeek、OpenAI、通义千问、OpenRouter、本地 Ollama 等 OpenAI 兼容接口。"
            }</div>
          </div>

          <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="ob-base-url">Base URL</label>
              <input id="ob-base-url" class="input mono" placeholder="${
                form.protocol === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com/v1"
              }" value="${esc(form.baseUrl || "")}" />
            </div>
            <div class="field-group">
              <label class="field-label" for="ob-model">Model ID</label>
              <input id="ob-model" class="input mono" placeholder="${
                form.protocol === "anthropic" ? "claude-sonnet-4-5" : "deepseek-chat"
              }" value="${esc(form.model || "")}" />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="ob-api-key">API Key</label>
            <div style="display:flex;gap:8px;align-items:center">
              <input id="ob-api-key" type="password" class="input mono" placeholder="仅保存在本机 SQLite，不上传云端" autocomplete="off" value="${esc(
                form.apiKey || ""
              )}" />
              <button type="button" class="btn btn-secondary btn-sm" data-ob-test-model ${ob.busy ? "disabled" : ""}>${
                ob.busy ? '<span class="spinner"></span> 测试中…' : "测试连通性"
              }</button>
            </div>
            ${ob.modelStatus ? `<div style="font-size:12.5px;font-weight:600;color:${ob.modelStatusKind === "error" ? "var(--rose)" : "var(--emerald)"}">${esc(ob.modelStatus)}</div>` : ""}
          </div>

          ${
            ob.status
              ? `<div style="font-size:12.5px;font-weight:600;color:${ob.statusKind === "error" ? "var(--rose)" : "var(--emerald)"}">${esc(ob.status)}</div>`
              : ""
          }
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-ob-step="1">${ICONS.arrowLeft} 上一步</button>
          ${
            models.length
              ? `<button type="button" class="btn btn-secondary" data-ob-use-existing ${ob.busy ? "disabled" : ""}>沿用已有模型并完成</button>`
              : ""
          }
          <button type="button" class="btn btn-primary" data-ob-finish ${ob.busy ? "disabled" : ""}>${
            ob.busy ? '<span class="spinner"></span> 处理中…' : `保存并开始首次同步 ${ICONS.arrowRight}`
          }</button>
        </div>
      </div>`);
  };

  const openCaptcha = (pending, payload = {}) => {
    state.captcha = {
      open: true,
      pending,
      execution: payload.execution || "",
      image: payload.captchaImageBase64 || payload.image || "",
      challengeToken: payload.challengeToken || "",
      error: payload.error || "",
      creds: payload.creds || state.captcha.creds || null,
      busy: false
    };
    openModal(
      `<div class="modal-card" style="max-width:440px">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">完成学校验证码</h2>
            <p class="modal-subtitle">浙大统一认证要求输入图形验证码后继续，验证码只在本机提交。</p>
          </div>
          <button type="button" class="icon-btn" data-close-captcha aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          ${
            state.captcha.image
              ? `<img class="captcha-image" alt="图形验证码" src="${
                  String(state.captcha.image).startsWith("data:") ? esc(state.captcha.image) : `data:image/png;base64,${esc(state.captcha.image)}`
                }" />`
              : `<div class="timetable-empty-note">学校系统要求二次验证，请按页面提示输入验证码。</div>`
          }
          <div class="field-group">
            <label class="field-label" for="captcha-input">验证码</label>
            <input id="captcha-input" class="input mono" placeholder="输入图中的字符" autocomplete="off" data-autofocus />
          </div>
          ${
            state.captcha.error
              ? `<div style="font-size:12.5px;color:var(--rose);font-weight:600">${esc(state.captcha.error)}</div>`
              : ""
          }
          <div class="field-hint">提交后会继续当前课表导入；若验证码失效，会重新获取一张新的验证码。</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-captcha>取消</button>
          <button type="button" class="btn btn-primary" data-captcha-submit ${state.captcha.busy ? "disabled" : ""}>${
            state.captcha.busy ? '<span class="spinner"></span> 提交中…' : "提交验证码"
          }</button>
        </div>
      </div>`,
      { nested: true }
    );
  };

  const closeCaptcha = () => {
    state.captcha.open = false;
    state.captcha.creds = null;
    state.captcha.challengeToken = "";
    closeModal(true);
  };

  const readModelEditor = () => {
    const value = (id) => {
      const el = document.getElementById(id);
      return el ? el.value : "";
    };
    const checked = (id) => {
      const el = document.getElementById(id);
      return el ? Boolean(el.checked) : false;
    };
    const base = currentModelForm() || {};
    return {
      ...base,
      name: value("set-model-name").trim(),
      protocol: (document.querySelector("[data-model-protocol].is-active") || {}).dataset
        ? document.querySelector("[data-model-protocol].is-active").dataset.modelProtocol
        : base.protocol || "openai",
      baseUrl: value("set-base-url").trim(),
      model: value("set-model").trim(),
      apiKey: value("set-api-key"),
      maxTokens: Number(value("set-max-tokens")) || 4096,
      temperature: value("set-temperature") === "" ? null : Number(value("set-temperature")),
      timeoutMs: Number(value("set-timeout")) || 90000,
      supportsVision: checked("set-model-vision")
    };
  };

  const saveModelFromEditor = async () => {
    const form = readModelEditor();
    if (!form.model) {
      toast("请填写 Model ID", "warn");
      return;
    }
    if (!form.baseUrl) {
      toast("请填写 Base URL", "warn");
      return;
    }
    const payload = {
      name: form.name || form.model,
      protocol: form.protocol === "anthropic" ? "anthropic" : "openai",
      baseUrl: form.baseUrl,
      model: form.model,
      maxTokens: form.maxTokens,
      temperature: form.temperature,
      timeoutMs: form.timeoutMs,
      supportsVision: Boolean(form.supportsVision),
      enabled: form.enabled !== false
    };
    if (state.editingModelId && state.editingModelId !== "__new__") payload.id = state.editingModelId;
    if (form.apiKey) payload.apiKey = form.apiKey;
    else if (!payload.id) {
      toast("首次添加模型需要填写 API Key", "warn");
      return;
    }
    try {
      const data = await api("/api/models", { method: "POST", body: payload });
      state.models = asArray(data.models);
      state.bindings = data.bindings || state.bindings;
      const saved = data.model;
      state.editingModelId = saved && saved.id ? saved.id : state.models[0] ? state.models[0].id : "";
      state.modelDraft = null;
      state.modelDraftTest = null;
      if (saved && saved.id && !state.bindings.copilot) {
        try {
          const bound = await api("/api/models/bindings", {
            method: "PUT",
            body: { align: saved.id, copilot: saved.id, vision: state.bindings.vision || "" }
          });
          state.bindings = bound.bindings || state.bindings;
        } catch (_) {
          /* binding can be set manually */
        }
      }
      toast("模型已保存", "success");
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const testModel = async () => {
    const form = readModelEditor();
    state.modelDraft = { ...form };
    const isExisting = state.editingModelId && state.editingModelId !== "__new__";
    try {
      toast("正在测试连通性…", "info");
      const payload = isExisting && !form.apiKey ? { modelId: state.editingModelId } : {
        protocol: form.protocol,
        baseUrl: form.baseUrl,
        apiKey: form.apiKey,
        model: form.model
      };
      const data = await api("/api/models/test", { method: "POST", body: payload });
      state.modelDraftTest = {
        ok: Boolean(data.ok),
        model: data.model || form.model || "",
        latencyMs: data.latencyMs || 0,
        error: data.error || ""
      };
      if (data.ok) toast(`连通成功：${data.model || form.model} · ${data.latencyMs || "?"}ms`, "success");
      else toast(`测试失败：${data.error || "未知错误"}`, "error");
      await loadBootstrap();
      renderAll({ keepScroll: true });
    } catch (err) {
      state.modelDraftTest = {
        ok: false,
        model: form.model || "",
        latencyMs: 0,
        error: err.message || "测试失败"
      };
      toast(err.message, "error");
      renderAll({ keepScroll: true });
    }
  };

  /* ---------- Modals for create/edit tasks ---------- */
  const openAddCourse = () => {
    openModal(`
      <div class="modal-card" style="max-width:560px">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">新建课程</h2>
            <p class="modal-subtitle">手动创建的课程不会与教务系统同步，可作为本地补充。</p>
          </div>
          <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          <div class="field-group">
            <label class="field-label" for="new-course-name">课程名称 *</label>
            <input id="new-course-name" class="input" placeholder="课程名" data-autofocus />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="new-course-teacher">授课教师</label>
              <input id="new-course-teacher" class="input" placeholder="教师姓名" />
            </div>
            <div class="field-group">
              <label class="field-label" for="new-course-code">课程代码</label>
              <input id="new-course-code" class="input mono" placeholder="如 00000000" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="new-course-semester">学期</label>
              <input id="new-course-semester" class="input" placeholder="如 2026-秋冬" />
            </div>
            <div class="field-group">
              <label class="field-label" for="new-course-location">上课地点</label>
              <input id="new-course-location" class="input" placeholder="教室或校区" />
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>取消</button>
          <button type="button" class="btn btn-primary" data-create-course>创建课程</button>
        </div>
      </div>`);
  };

  const openAddHomework = (courseId) => {
    const courseOptions = state.courses
      .map((course) => `<option value="${esc(course.id)}" ${course.id === courseId ? "selected" : ""}>${esc(course.name)}</option>`)
      .join("");
    openModal(`
      <div class="modal-card" style="max-width:620px">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">添加作业</h2>
            <p class="modal-subtitle">手动添加的作业与学在浙大、课堂口头提取的作业一起进入 DDL 雷达。</p>
          </div>
          <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="new-hw-course">所属课程 *</label>
              <select id="new-hw-course" class="select" ${state.courses.length ? "" : "disabled"}>${courseOptions || '<option value="">暂无课程</option>'}</select>
            </div>
            <div class="field-group">
              <label class="field-label" for="new-hw-lesson">关联课次（可选）</label>
              <select id="new-hw-lesson" class="select"><option value="">不关联具体课次</option></select>
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="new-hw-title">作业标题 *</label>
            <input id="new-hw-title" class="input" placeholder="如 课后习题第 3 章" data-autofocus />
          </div>
          <div class="field-group">
            <label class="field-label" for="new-hw-desc">要求原文</label>
            <textarea id="new-hw-desc" class="input" rows="4" placeholder="按老师原话记录要求，不要改写条件与截止时间"></textarea>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="new-hw-due-date">截止日期</label>
              <input id="new-hw-due-date" class="input mono" type="date" />
            </div>
            <div class="field-group">
              <label class="field-label" for="new-hw-due-time">截止时刻</label>
              <input id="new-hw-due-time" class="input mono" type="time" />
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="new-hw-submit">提交方式</label>
            <input id="new-hw-submit" class="input" placeholder="如 学在浙大在线提交 PDF" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>取消</button>
          <button type="button" class="btn btn-primary" data-create-hw>保存作业</button>
        </div>
      </div>`);
    fillLessonSelect("new-hw-course", "new-hw-lesson", true).catch(() => {});
  };

  const fillLessonSelect = async (courseSelectId, lessonSelectId, includeEmpty) => {
    const courseSelect = document.getElementById(courseSelectId);
    const lessonSelect = document.getElementById(lessonSelectId);
    if (!courseSelect || !lessonSelect) return;
    const courseId = courseSelect.value;
    lessonSelect.innerHTML = includeEmpty ? '<option value="">不关联具体课次</option>' : "";
    if (!courseId) return;
    try {
      const detail = await ensureCourse(courseId);
      for (const lesson of asArray(detail.lessons)) {
        const option = document.createElement("option");
        option.value = lesson.id;
        option.textContent = `第 ${pick(lesson, "indexNum", "index_num") || ""} 讲 · ${lesson.title || ""}${lesson.date ? ` (${lesson.date})` : ""}`;
        lessonSelect.appendChild(option);
      }
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const openUpload = async (presetCourseId) => {
    if (!state.courses.length) {
      toast("请先同步或新建一门课程", "warn");
      return;
    }
    state.upload = {
      courseId: presetCourseId || state.activeCourseId || state.courses[0].id,
      lessonId: "",
      files: [],
      busy: false
    };
    await ensureCourse(state.upload.courseId).catch(() => {});
    renderUploadModal();
  };

  const renderUploadModal = () => {
    const courseOptions = state.courses
      .map((course) => `<option value="${esc(course.id)}" ${course.id === state.upload.courseId ? "selected" : ""}>${esc(course.name)}</option>`)
      .join("");
    const detail = state.details.get(state.upload.courseId);
    const lessonOptions = asArray(detail && detail.lessons)
      .map(
        (lesson) =>
          `<option value="${esc(lesson.id)}" ${lesson.id === state.upload.lessonId ? "selected" : ""}>第 ${esc(pick(lesson, "indexNum", "index_num") || "")} 讲 · ${esc(
            lesson.title || ""
          )}${lesson.date ? ` (${esc(lesson.date)})` : ""}</option>`
      )
      .join("");
    openModal(`
      <div class="modal-card" style="max-width:620px">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">上传本地课件 / ASR</h2>
            <p class="modal-subtitle">文件只在浏览器读取后发送到本机服务；支持 PPTX、PDF、DOCX、TXT、SRT、VTT 等。</p>
          </div>
          <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field-group">
              <label class="field-label" for="upload-course">课程 *</label>
              <select id="upload-course" class="select">${courseOptions}</select>
            </div>
            <div class="field-group">
              <label class="field-label" for="upload-lesson">归属课次</label>
              <select id="upload-lesson" class="select">
                <option value="">不关联具体课次</option>
                ${lessonOptions}
              </select>
            </div>
          </div>

          <div class="dropzone" id="upload-dropzone" style="position:relative">
            <div style="font-weight:600;color:var(--ink-primary);margin-bottom:4px">点击选择文件，或拖拽到这里</div>
            <div style="font-size:12px;color:var(--ink-muted)">可一次选择多个文件；单个文件建议不超过 30 MB</div>
            <input id="upload-files" type="file" multiple style="position:absolute;inset:0;opacity:0;cursor:pointer" />
          </div>
          <div id="upload-file-list" class="timetable-empty-note" style="margin-top:8px">尚未选择文件</div>

          <div class="field-hint">上传会覆盖同名同课次的资料版本；原始文件保存在本机 data/ 目录。</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>取消</button>
          <button type="button" class="btn btn-primary" data-submit-upload ${state.upload.busy ? "disabled" : ""}>${
            state.upload.busy ? '<span class="spinner"></span> 上传中…' : "开始上传"
          }</button>
        </div>
      </div>`);

    const input = document.getElementById("upload-files");
    const zone = document.getElementById("upload-dropzone");
    const list = document.getElementById("upload-file-list");
    const updateList = () => {
      if (!list) return;
      list.innerHTML = state.upload.files.length
        ? state.upload.files.map((file) => `<div>${esc(file.name)} · ${esc(fmtBytes(file.size))}</div>`).join("")
        : "尚未选择文件";
    };
    if (input) {
      input.addEventListener("change", () => {
        state.upload.files = Array.from(input.files || []);
        updateList();
      });
    }
    if (zone) {
      zone.addEventListener("dragover", (event) => {
        event.preventDefault();
        zone.classList.add("is-dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("is-dragover"));
      zone.addEventListener("drop", (event) => {
        event.preventDefault();
        zone.classList.remove("is-dragover");
        state.upload.files = Array.from(event.dataTransfer.files || []);
        updateList();
      });
    }
    const courseSelect = document.getElementById("upload-course");
    if (courseSelect) {
      courseSelect.addEventListener("change", async () => {
        state.upload.courseId = courseSelect.value;
        state.upload.lessonId = "";
        await ensureCourse(state.upload.courseId).catch(() => {});
        const refreshed = state.details.get(state.upload.courseId);
        const lessonSelect = document.getElementById("upload-lesson");
        if (lessonSelect) {
          lessonSelect.innerHTML =
            '<option value="">不关联具体课次</option>' +
            asArray(refreshed && refreshed.lessons)
              .map(
                (lesson) =>
                  `<option value="${esc(lesson.id)}">第 ${esc(pick(lesson, "indexNum", "index_num") || "")} 讲 · ${esc(lesson.title || "")}</option>`
              )
              .join("");
        }
      });
    }
    const lessonSelect = document.getElementById("upload-lesson");
    if (lessonSelect) lessonSelect.addEventListener("change", () => (state.upload.lessonId = lessonSelect.value));
  };

  const submitUpload = async () => {
    const courseId = state.upload.courseId;
    const files = state.upload.files;
    if (!courseId || !files.length) {
      toast("请选择课程与至少一个文件", "warn");
      return;
    }
    state.upload.busy = true;
    const button = document.querySelector("[data-submit-upload]");
    if (button) {
      button.disabled = true;
      button.innerHTML = '<span class="spinner"></span> 上传中…';
    }
    let uploaded = 0;
    try {
      for (const file of files) {
        const contentBase64 = await readFileAsBase64(file);
        await api(`/api/courses/${encodeURIComponent(courseId)}/materials`, {
          method: "POST",
          body: {
            lessonId: state.upload.lessonId || undefined,
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64,
            autoAlign: false
          }
        });
        uploaded += 1;
      }
      toast(`已上传 ${uploaded} 个文件`, "success");
      closeModal(false);
      await loadCourseDetail(courseId, { force: true });
      await refreshAssignments();
      state.upload.busy = false;
      state.upload.files = [];
      renderAll({ keepScroll: true });
    } catch (err) {
      state.upload.busy = false;
      toast(err.message, "error");
      if (button) {
        button.disabled = false;
        button.textContent = "开始上传";
      }
    }
  };

  const openMarkdownPreview = async (kind, id) => {
    try {
      const data = kind === "lesson" ? await api(`/api/lessons/${encodeURIComponent(id)}/markdown`) : await api(`/api/courses/${encodeURIComponent(id)}/markdown`);
      const filename = data.filename || "notes.md";
      const markdown = data.markdown || "";
      openModal(`
        <div class="modal-card modal-card-wide">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">${esc(filename)}</h2>
              <p class="modal-subtitle">导出的 Markdown 不含学号、密码与 API Key，可直接分享给同学或放入 Obsidian。</p>
            </div>
            <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-scroll">
              <div class="md-body">${renderMarkdown(markdown)}</div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-copy-markdown>${ICONS.copy} 复制全文</button>
            <button type="button" class="btn btn-primary" data-download-markdown="${esc(filename)}">${ICONS.download} 下载 .md</button>
          </div>
        </div>`);
      state.markdownPreview = { filename, markdown };
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const DAY_LABEL_MAP = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  const formatReconcileSlots = (slots) => {
    const list = asArray(slots);
    if (!list.length) return `<span class="reconcile-empty">无排课记录</span>`;
    return list
      .map((slot) => {
        const day = DAY_LABEL_MAP[Number(slot.dayOfWeek)] || `周${slot.dayOfWeek || "?"}`;
        const period =
          slot.startPeriod && slot.endPeriod
            ? slot.startPeriod === slot.endPeriod
              ? `第 ${slot.startPeriod} 节`
              : `第 ${slot.startPeriod}-${slot.endPeriod} 节`
            : "";
        const time = slot.startTime && slot.endTime ? `${slot.startTime}–${slot.endTime}` : "";
        const weeksList = Array.isArray(slot.weeks) ? slot.weeks.join(", ") : String(slot.weeks || "").trim();
        const weeks = weeksList ? `第 ${weeksList} 周` : "";
        const room = slot.room ? slot.room : "";
        const parts = [day, period, time ? `(${time})` : "", weeks, room].filter(Boolean);
        return `<div class="reconcile-slot-line">${esc(parts.join(" · "))}</div>`;
      })
      .join("");
  };

  const renderScheduleReconcileModal = () => {
    const rec = state.scheduleReconcile;
    const data = rec.data;
    const proposals = data && Array.isArray(data.proposals) ? data.proposals : [];
    const changedCount = proposals.filter((p) => p.changed).length;
    const selectedCount = [...rec.selected].filter((id) => proposals.some((p) => p.courseId === id)).length;

    let bodyHtml = "";
    if (rec.loading) {
      bodyHtml = `
        <div class="empty-state">
          <span class="spinner spinner-lg"></span>
          <strong>正在结合官方教学周历解析教务备注…</strong>
          <span>仅生成核对预览，确认前不会修改你的课表。</span>
        </div>`;
    } else if (rec.error) {
      const needModel = /模型/.test(rec.error);
      bodyHtml = `
        <div class="reconcile-alert reconcile-alert-error">
          <strong>${ICONS.alert} 无法生成课表校对预览</strong>
          <p>${esc(rec.error)}</p>
          ${
            needModel
              ? `<div style="margin-top:10px"><button type="button" class="btn btn-primary btn-sm" data-reconcile-goto-models>前往配置 AI 模型</button></div>`
              : ""
          }
        </div>`;
    } else if (!proposals.length) {
      bodyHtml = `
        <div class="empty-state">
          <span class="empty-icon">${ICONS.check}</span>
          <strong>当前课程没有需要校对的教务备注</strong>
          <span>已同步的课程均未携带额外教务备注，或请先点击「刷新教务课表」拉取最新备注。</span>
        </div>`;
    } else {
      const termMeta = data.calendarTerm
        ? `依据官方教学周历（${esc(data.calendarTerm.year || "")} 学年 · 第 1 周起自 ${esc(data.calendarTerm.startDate || "")}，共 ${esc(data.calendarTerm.totalWeeks || 18)} 周）`
        : "未读取到官方教学周历，仅按文字结构比对";
      const modelMeta = data.model && data.model.name ? ` · 模型：${esc(data.model.name)}` : "";
      bodyHtml = `
        <div class="reconcile-meta-bar">
          <span>${termMeta}${modelMeta}</span>
          <span>共检查 ${proposals.length} 门带备注课程，建议调整 <strong>${changedCount}</strong> 门</span>
        </div>
        <div class="reconcile-list">
          ${proposals
            .map((p) => {
              const checked = rec.selected.has(p.courseId);
              const warnings = asArray(p.warnings);
              const evidenceText = p.evidence || p.remark || "";
              return `
                <div class="reconcile-item ${p.changed ? "is-changed" : "is-unchanged"}">
                  <div class="reconcile-item-head">
                    <label class="reconcile-check-label">
                      <input type="checkbox" data-reconcile-toggle="${esc(p.courseId)}" ${checked ? "checked" : ""} ${rec.applying ? "disabled" : ""} />
                      <strong>${esc(p.courseName || p.courseId)}</strong>
                    </label>
                    <span class="badge ${p.changed ? "badge-accent" : "badge-muted"}">${p.changed ? "建议调整" : "与当前一致"}</span>
                  </div>
                  ${p.reason ? `<p class="reconcile-reason">${esc(p.reason)}</p>` : ""}
                  ${
                    evidenceText
                      ? `<div class="reconcile-evidence">
                          <span class="reconcile-label">教务原始备注</span>
                          <div>${esc(evidenceText)}</div>
                        </div>`
                      : ""
                  }
                  <div class="reconcile-diff-grid">
                    <div class="reconcile-diff-col">
                      <span class="reconcile-label">当前系统课表</span>
                      ${formatReconcileSlots(p.currentSchedule)}
                    </div>
                    <div class="reconcile-diff-col reconcile-diff-col-after">
                      <span class="reconcile-label">建议调整为</span>
                      ${formatReconcileSlots(p.proposedSchedule)}
                    </div>
                  </div>
                  ${
                    warnings.length
                      ? `<div class="reconcile-warning">${ICONS.alert} <span>${warnings.map((w) => esc(w)).join("；")}</span></div>`
                      : ""
                  }
                </div>`;
            })
            .join("")}
        </div>`;
    }

    openModal(
      `
        <div class="modal-card modal-card-wide">
          <div class="modal-header">
            <div>
              <h2 class="modal-title">${ICONS.sparkles} 按教务备注校对课表</h2>
              <p class="modal-subtitle">结合官方教学周历与教务原始备注逐门比对；确认应用后将锁定对应课程课表，避免下次同步被覆盖。</p>
            </div>
            <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-scroll">${bodyHtml}</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close-modal ${rec.applying ? "disabled" : ""}>取消</button>
            ${
              proposals.length
                ? `<button type="button" class="btn btn-primary" data-reconcile-apply ${
                    selectedCount === 0 || rec.applying || rec.loading ? "disabled" : ""
                  }>${rec.applying ? "正在应用…" : `确认应用所选调整（${selectedCount} 门）`}</button>`
                : ""
            }
          </div>
        </div>`,
      { noFocus: true }
    );
  };

  const openScheduleReconcile = async () => {
    state.scheduleReconcile = {
      loading: true,
      applying: false,
      error: "",
      data: null,
      selected: new Set()
    };
    renderScheduleReconcileModal();
    try {
      const data = await api("/api/schedule/reconcile/preview", { method: "POST", body: {} });
      const proposals = asArray(data.proposals);
      const selected = new Set(proposals.filter((p) => p.changed).map((p) => p.courseId));
      state.scheduleReconcile = {
        loading: false,
        applying: false,
        error: "",
        data,
        selected
      };
      renderScheduleReconcileModal();
    } catch (err) {
      state.scheduleReconcile = {
        loading: false,
        applying: false,
        error: err.message || "校对预览生成失败",
        data: null,
        selected: new Set()
      };
      renderScheduleReconcileModal();
    }
  };

  const applyScheduleReconcile = async () => {
    const rec = state.scheduleReconcile;
    const proposals = rec.data && Array.isArray(rec.data.proposals) ? rec.data.proposals : [];
    const updates = proposals
      .filter((p) => rec.selected.has(p.courseId))
      .map((p) => ({ courseId: p.courseId, schedule: p.proposedSchedule }));
    if (!updates.length || rec.applying) return;
    rec.applying = true;
    renderScheduleReconcileModal();
    try {
      const res = await api("/api/schedule/reconcile/apply", {
        method: "POST",
        body: { updates, lock: true }
      });
      closeModal(false);
      await refreshAll();
      toast(`已应用 ${res.updatedCount || updates.length} 门课程的课表调整，并已锁定防同步覆盖`, "success");
    } catch (err) {
      rec.applying = false;
      renderScheduleReconcileModal();
      toast(err.message || "应用课表调整失败", "error");
    }
  };

  const alignLesson = async (lessonId) => {
    if (!lessonId || state.aligning) return;
    if (!state.models.length) {
      toast("请先在设置中配置 AI 模型", "warn");
      return;
    }
    state.aligning = true;
    renderAll({ keepScroll: true });
    toast("正在调用模型生成 PPT × ASR 对齐笔记…", "info");
    try {
      const data = await api(`/api/lessons/${encodeURIComponent(lessonId)}/align`, {
        method: "POST",
        body: { style: state.noteStyle }
      });
      const lesson = data.lesson || (await api(`/api/lessons/${encodeURIComponent(lessonId)}`)).lesson;
      state.lessonData = { lesson };
      await Promise.all([
        refreshAssignments(),
        state.activeCourseId ? loadCourseDetail(state.activeCourseId, { force: true }) : Promise.resolve()
      ]);
      const assignments = asArray(data.assignments);
      toast(
        assignments.length ? `对齐完成，同时提取到 ${assignments.length} 条作业要求` : "对齐笔记已生成",
        "success"
      );
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    } finally {
      state.aligning = false;
      renderAll({ keepScroll: true });
    }
  };

  /* ========================================================================
     Sync engine wiring
     ======================================================================== */
  const stopSyncPolling = () => {
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
  };

  const pollSync = () => {
    stopSyncPolling();
    state.syncTimer = setInterval(async () => {
      try {
        const data = await api("/api/zju/sync/status");
        const progress = data.progress || {};
        state.syncLogs = asArray(data.logs).length ? asArray(data.logs) : state.syncLogs;
        state.syncProgress = progress;
        if (progress.status === "challenge_required" || progress.challengeType) {
          state.syncRunning = false;
          stopSyncPolling();
          renderTopbar();
          openCaptcha("sync", progress);
          return;
        }
        if (!progress.running) {
          state.syncRunning = false;
          stopSyncPolling();
          renderTopbar();
          if (progress.status === "failed" || progress.status === "partial") {
            toast(progress.error || progress.detail || "同步未完全成功，请查看同步日志", "warn");
          } else {
            toast("同步完成", "success");
          }
          try {
            await refreshAll();
          } catch (err) {
            toast(err.message, "error");
          }
          return;
        }
        renderTopbar();
        const progressLabel = document.getElementById("sync-progress-label");
        if (progressLabel) progressLabel.textContent = `${progress.detail || progress.stage || "同步中"} ${progress.percent || 0}%`;
      } catch (err) {
        state.syncRunning = false;
        stopSyncPolling();
        renderTopbar();
        toast(err.message, "error");
      }
    }, 1200);
  };

  const startSync = async (options = {}) => {
    if (state.syncRunning) {
      toast("同步正在进行中", "info");
      return;
    }
    state.syncRunning = true;
    state.syncProgress = { running: true, stage: "starting", percent: 0, detail: "准备同步" };
    renderTopbar();
    try {
      const data = await api("/api/zju/sync", {
        method: "POST",
        body: {
          sources: state.settings.sources || {},
          authcode: options.authcode || "",
          execution: options.execution || "",
          autoAlign: false,
          async: true
        }
      });
      if (data.status === "challenge_required" || data.challengeType) {
        state.syncRunning = false;
        renderTopbar();
        openCaptcha("sync", data);
        return;
      }
      if (data.ok === false) {
        throw new Error(data.message || "同步启动失败");
      }
      if (data.progress) state.syncProgress = { ...data.progress, running: true };
      renderTopbar();
      pollSync();
    } catch (err) {
      state.syncRunning = false;
      renderTopbar();
      toast(err.message, "error");
    }
  };

  /* ========================================================================
     Demo data
     ======================================================================== */
  const seedDemo = async () => {
    try {
      state.onboarding.demoBusy = true;
      const data = await api("/api/demo/seed", { method: "POST", body: {} });
      state.onboarding.demoBusy = false;
      state.onboarding.open = false;
      closeAllModals();
      const counts = data.counts || {};
      toast(
        `已载入虚构演示数据${counts.courses !== undefined ? `：${counts.courses} 门课程` : ""}${counts.assignments !== undefined ? ` / ${counts.assignments} 项作业` : ""}`,
        "success"
      );
      await refreshAll();
    } catch (err) {
      state.onboarding.demoBusy = false;
      toast(err.message, "error");
    }
  };

  const clearDemo = async () => {
    if (!window.confirm("确定移除全部虚构演示数据吗？已同步的真实课程不会被删除。")) return;
    try {
      await api("/api/demo/clear", { method: "POST", body: {} });
      state.lessonData = null;
      toast("演示数据已清除", "success");
      await refreshAll();
      if (
        (state.view === "course-detail" || state.view === "lesson-studio") &&
        (!state.activeCourseId || !courseById(state.activeCourseId))
      ) {
        state.activeCourseId = "";
        state.activeLessonId = "";
        navigateTo("schedule");
      }
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const hashForState = () => {
    if (state.view === "course-detail" && state.activeCourseId) {
      return `#/course/${encodeURIComponent(state.activeCourseId)}/${encodeURIComponent(state.courseTab || "lessons")}`;
    }
    if (state.view === "lesson-studio" && state.activeCourseId) {
      const lessonSeg = state.activeLessonId ? `/${encodeURIComponent(state.activeLessonId)}` : "";
      return `#/lesson/${encodeURIComponent(state.activeCourseId)}${lessonSeg}`;
    }
    if (state.view === "settings") {
      return `#/settings/${encodeURIComponent(state.settingsTab || "account")}`;
    }
    return `#/${encodeURIComponent(state.view || "timetable")}`;
  };

  const syncHash = () => {
    if (state.applyingHash || typeof window === "undefined") return;
    const nextHash = hashForState();
    if (window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, "", nextHash);
      } catch (_) {
        window.location.hash = nextHash;
      }
    }
  };

  const applyHashRoute = async () => {
    const raw = String(window.location.hash || "").replace(/^#\/?/, "");
    if (!raw) return;
    const parts = raw.split("/").map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch (_) {
        return seg;
      }
    });
    const route = parts[0];
    state.applyingHash = true;
    try {
      if (route === "course" && parts[1]) {
        if (parts[2]) state.courseTab = parts[2];
        await openCourse(parts[1]);
      } else if (route === "lesson" && parts[1]) {
        await openLessonStudio(parts[1], parts[2] || "");
      } else if (route === "settings") {
        await navigateTo("settings", { settingsTab: parts[1] });
      } else if (route === "timetable" || route === "schedule") {
        navigateTo("timetable");
      } else if (route === "courses") {
        navigateTo("courses");
      } else {
        navigateTo("timetable");
      }
    } finally {
      state.applyingHash = false;
    }
    syncHash();
  };

  /* ========================================================================
     View 1: 我的课表（单页导入 + 周网格 + sjddList）
     ======================================================================== */
  const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const ENGINEER_EVENING_FALLBACK = {
    11: { start: "18:00", end: "18:45" },
    12: { start: "18:50", end: "19:35" },
    13: { start: "19:40", end: "20:25" },
    14: { start: "20:30", end: "21:15" }
  };

  const timetableConfig = () => state.timetable.config || {};
  const timetableCourses = () =>
    state.courses.filter((course) => !pick(course, "isDemo", "is_demo"));
  const courseRules = (course) => {
    const raw = pick(course, "rules");
    if (raw && typeof raw === "object") return raw;
    if (typeof raw === "string" && raw.trim()) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        return { notes: raw };
      }
    }
    return {};
  };
  const courseYjsy = (course) => {
    const yjsy = courseRules(course).yjsy;
    return yjsy && typeof yjsy === "object" ? yjsy : {};
  };
  const courseIsYjsy = (course) => Boolean(pick(course, "sourceIds")?.yjsy) || Boolean(courseYjsy(course).importedMode);
  const validSchedule = (schedule) =>
    asArray(schedule).filter((slot) => {
      const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
      const start = Number(pick(slot, "startPeriod", "start_period"));
      return day >= 1 && day <= 7 && start >= 1;
    });
  const courseSchedule = (course) => validSchedule(pick(course, "schedule"));
  const courseRawSchedule = (course) => {
    const raw = courseYjsy(course).rawSchedule;
    return Array.isArray(raw) ? validSchedule(raw) : courseSchedule(course);
  };

  const termInfo = () => {
    const calendar = state.settings.academicCalendar || null;
    const terms = asArray(calendar && calendar.terms);
    const term = (calendar && calendar.currentTerm) || terms[terms.length - 1] || null;
    const start = parseIsoDate(term && term.startDate);
    const scheduledMax = Math.max(
      0,
      ...state.courses.flatMap((course) =>
        asArray(pick(course, "schedule")).flatMap((slot) =>
          asArray(pick(slot, "weeks")).map((week) => Number(week) || 0)
        )
      )
    );
    let monday = start;
    if (start) {
      const offset = (start.getDay() + 6) % 7;
      monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() - offset);
    }
    return {
      term,
      start,
      monday,
      totalWeeks: clamp(Math.max(Number(term && term.totalWeeks) || 18, scheduledMax, 18), 1, 30)
    };
  };

  const currentTimetableWeek = () => {
    const info = termInfo();
    if (!info.monday) return 1;
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.floor((todayStart - info.monday) / 86400000);
    if (diff < 0) return 1;
    const week = Math.floor(diff / 7) + 1;
    return clamp(week, 1, info.totalWeeks);
  };

  const ensureTimetableWeek = () => {
    const total = termInfo().totalWeeks;
    const current = currentTimetableWeek();
    if (!state.timetable.week || state.timetable.week < 1 || state.timetable.week > total) {
      state.timetable.week = current;
    }
    return state.timetable.week;
  };

  const weekDates = (week) => {
    const info = termInfo();
    if (!info.monday) return null;
    const monday = new Date(info.monday.getFullYear(), info.monday.getMonth(), info.monday.getDate());
    monday.setDate(monday.getDate() + (week - 1) * 7);
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      days.push(date);
    }
    return days;
  };

  const dateLabel = (date) => (date ? `${pad2(date.getMonth() + 1)}.${pad2(date.getDate())}` : "");
  const isTodayDate = (date) => {
    if (!date) return false;
    const today = new Date();
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth() &&
      date.getDate() === today.getDate()
    );
  };

  const timetablePeriods = () => {
    const cfg = timetableConfig();
    const info = termInfo();
    const engineer =
      Boolean(cfg.bellProfile && cfg.bellProfile.isEngineerCampus) ||
      state.courses.some((course) =>
        `${pick(course, "campus") || ""} ${pick(course, "location") || ""}`.includes("工程师学院")
      );
    const configured = asArray(cfg.bellProfile && cfg.bellProfile.periods);
    const official = asArray(info.term && info.term.periods);
    const periods = [];
    for (let n = 1; n <= 14; n += 1) {
      const match =
        configured.find((item) => Number(item.n) === n) ||
        official.find((item) => Number(item.n) === n) ||
        PERIODS[n - 1] ||
        { start: "", end: "" };
      let start = match.start || "";
      let end = match.end || "";
      if (engineer && ENGINEER_EVENING_FALLBACK[n]) {
        start = ENGINEER_EVENING_FALLBACK[n].start;
        end = ENGINEER_EVENING_FALLBACK[n].end;
      }
      periods.push({ n, start, end });
    }
    return periods;
  };

  const compactWeeks = (weeks) => {
    const list = asArray(weeks)
      .map((week) => Number(week))
      .filter((week) => Number.isInteger(week) && week > 0)
      .sort((a, b) => a - b);
    if (!list.length) return "";
    const unique = [...new Set(list)];
    const groups = [];
    let start = unique[0];
    let end = unique[0];
    for (let i = 1; i < unique.length; i += 1) {
      const week = unique[i];
      if (week === end + 1) {
        end = week;
      } else {
        groups.push([start, end]);
        start = week;
        end = week;
      }
    }
    groups.push([start, end]);
    return `${groups
      .map(([a, b]) => (a === b ? String(a) : `${a}–${b}`))
      .join("、")} 周`;
  };

  const slotWeeksText = (slot) => {
    const weeksText = compactWeeks(pick(slot, "weeks"));
    if (weeksText) return weeksText;
    const oddEven = String(pick(slot, "oddEven", "odd_even") || "").trim();
    if (oddEven === "单周" || oddEven === "双周") return oddEven;
    return "每周";
  };

  const slotMatchesWeek = (slot, week) => {
    const weeks = asArray(pick(slot, "weeks"))
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item > 0);
    if (weeks.length) return weeks.includes(week);
    const oddEven = String(pick(slot, "oddEven", "odd_even") || "").trim();
    if (oddEven === "单周") return week % 2 === 1;
    if (oddEven === "双周") return week % 2 === 0;
    return true;
  };

  const scheduleSummary = (schedule) => {
    const list = asArray(schedule);
    if (!list.length) return "无固定排课";
    const lines = list
      .map((slot) => {
        const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
        const periods = slotPeriodValues(slot);
        if (!periods || !(day >= 1 && day <= 7)) return "";
        const room = String(pick(slot, "room") || "").trim();
        return `${WEEKDAY_LABELS[day] || `周${day}`} ${periods.start}-${periods.end} 节 · ${slotWeeksText(slot)}${room ? ` · ${room}` : ""}`;
      })
      .filter(Boolean);
    return lines.length ? lines.join("；") : "无固定排课";
  };

  const effectiveScheduleFor = (course) => courseSchedule(course);

  const timetableWeekHasClass = (week) =>
    timetableCourses().some((course) =>
      effectiveScheduleFor(course).some((slot) => slotMatchesWeek(slot, week))
    );

  const importedTimetable = () =>
    Boolean(timetableConfig().imported) ||
    timetableCourses().some((course) => courseIsYjsy(course) && (courseSchedule(course).length || courseYjsy(course).unscheduled));

  const semesterLabel = () => {
    const info = termInfo();
    if (info.term && info.term.semesterLabel) return info.term.semesterLabel;
    const semesters = state.courses.map((course) => pick(course, "semester")).filter(Boolean);
    if (semesters.length) {
      const counts = new Map();
      semesters.forEach((semester) => counts.set(semester, (counts.get(semester) || 0) + 1));
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    return "当前学期";
  };

  const timetableMode = () => {
    const cfg = timetableConfig();
    if (cfg.mode) return cfg.mode;
    return state.timetable.mode === "fast" ? "fast" : "advanced";
  };

  const calibratedCourseCount = () =>
    timetableCourses().filter(
      (course) => courseYjsy(course).changed && courseYjsy(course).rawSchedule
    ).length;

  const renderTimetable = () => {
    if (!state.booted) {
      return `<div class="empty-state" style="padding:80px 20px"><span class="spinner spinner-lg"></span><span>正在读取本机数据…</span></div>`;
    }
    if (!importedTimetable()) return renderTimetableEmpty();
    return renderTimetableWorkspace();
  };

  const renderTimetableEmpty = () => {
    const cfg = timetableConfig();
    const advancedAvailable = Boolean(cfg.advancedAvailable);
    const savedAccount = Boolean(state.vault && state.vault.configured);
    const mode = state.timetable.mode === "advanced" && advancedAvailable ? "advanced" : "fast";
    return `<div class="tlt-page">
      <div class="tlt-onboard">
        ${
          state.timetable.preview || state.timetable.importing
            ? ""
            : `<header class="tlt-onboard-head">
          <span class="tlt-kicker">首次使用 · 一次连接</span>
          <h1>连接研究生教务，生成我的课表</h1>
          <p>研究生教务 yjsy 是唯一课表数据源。拉取后先进入确认页核对，确认并固定后才写入本地课表。</p>
        </header>`
        }
        <section class="tlt-import-card card ${state.timetable.importing ? "" : state.timetable.preview ? "is-confirm" : ""}">
          ${
            state.timetable.importing
              ? renderTimetableProgress()
              : state.timetable.preview
                ? renderTimetableConfirm(false)
                : renderTimetableImportForm(mode, advancedAvailable, savedAccount)
          }
        </section>
        <p class="tlt-foot">${ICONS.shield}账号凭据只加密保存在本机 · 课表写入本地 SQLite</p>
      </div>
    </div>`;
  };

  const renderTimetableImportForm = (mode, advancedAvailable, savedAccount) => {
    const form = state.timetable.form;
    return `<div class="tlt-import-head">
        <div>
          <span class="tlt-kicker">研究生教务 · yjsy</span>
          <h2>登录并拉取课表</h2>
          <p>使用浙大统一身份认证登录；课表、官方周历与备注只写入本机。</p>
        </div>
        <span class="tlt-secure">${ICONS.shield}本地加密存储</span>
      </div>
      <div class="tlt-stepper" aria-label="导入步骤">
        <span class="tlt-stepper-item is-active"><span class="tlt-stepper-num">1</span>登录教务</span>
        <span class="tlt-stepper-sep"></span>
        <span class="tlt-stepper-item"><span class="tlt-stepper-num">2</span>拉取与校准</span>
        <span class="tlt-stepper-sep"></span>
        <span class="tlt-stepper-item"><span class="tlt-stepper-num">3</span>确认并固定</span>
      </div>
      <form id="tt-import-form" class="tlt-form" novalidate>
        ${
          savedAccount
            ? `<div class="tlt-saved-account">${ICONS.check}<span>已保存账号 <b class="mono">${esc(state.vault.usernameMasked || "")}</b>，学号与密码可留空直接导入。</span></div>`
            : ""
        }
        <div class="tlt-field">
          <div class="tlt-field-head"><span class="tlt-label"><span class="tlt-step">01</span>学号</span><span class="tlt-hint">${savedAccount ? "留空则使用已保存账号" : "统一身份认证学号"}</span></div>
          <input id="tt-student-id" class="input mono" type="text" inputmode="numeric" autocomplete="username" placeholder="请输入学号" value="${esc(form.username)}" />
        </div>
        <div class="tlt-field">
          <div class="tlt-field-head"><span class="tlt-label"><span class="tlt-step">02</span>统一身份认证密码</span><span class="tlt-hint">仅用于登录教务系统</span></div>
          <div class="tlt-input-wrap">
            <input id="tt-password" class="input mono" type="${state.timetable.showPassword ? "text" : "password"}" autocomplete="current-password" placeholder="${savedAccount ? "留空则使用已保存密码" : "请输入统一认证密码"}" value="${esc(form.password)}" />
            <button type="button" class="tlt-input-affix" data-tt-toggle-password>${state.timetable.showPassword ? "隐藏" : "显示"}</button>
          </div>
        </div>
        <div class="tlt-field">
          <div class="tlt-field-head"><span class="tlt-label"><span class="tlt-step">03</span>导入模式</span><span class="tlt-hint">同一份教务数据，两种解析深度</span></div>
          <div class="tlt-mode-grid">
            <button type="button" class="tlt-mode ${mode === "fast" ? "is-selected" : ""}" data-tt-import-mode="fast" aria-pressed="${mode === "fast"}">
              <span class="tlt-mode-head"><span class="tlt-radio"></span><b>快速模式</b><span class="badge badge-neutral">纯结构化</span></span>
              <span class="tlt-mode-desc">直接读取教务排课网格、官方教学周历与未排课通知，不调用模型。</span>
              <span class="tlt-mode-foot">${ICONS.check}不解析 bz 备注</span>
            </button>
            <button type="button" class="tlt-mode ${mode === "advanced" ? "is-selected" : ""}" data-tt-import-mode="advanced" aria-pressed="${mode === "advanced"}" ${advancedAvailable ? "" : "disabled"}>
              <span class="tlt-mode-head"><span class="tlt-radio"></span><b>高级模式</b><span class="badge ${advancedAvailable ? "badge-emerald" : "badge-neutral"}">${advancedAvailable ? "模型已就绪" : "需配置模型"}</span></span>
              <span class="tlt-mode-desc">在结构化结果上，用内置模型对照官方周历校准教务 <code>bz</code> 备注：顺延、双周与教室变更（备注文本会发送给当前模型）。</span>
              <span class="tlt-mode-foot">${ICONS.check}${advancedAvailable ? "无需填写 API Key" : "可先配置模型，或稍后用快速模式导入"}</span>
            </button>
          </div>
        </div>
        <div class="tlt-model-callout ${advancedAvailable ? "is-ready" : ""}">
          <div class="tlt-model-callout-text">
            ${advancedAvailable ? `${ICONS.check}<b>已配置模型</b><small>高级模式可对照官方周历校准教务备注。</small>` : `${ICONS.info}<b>未配置模型</b><small>不配置也可以导入，只是只能用快速模式（纯结构化）。模型是可选的。</small>`}
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-model-setup>${advancedAvailable ? "调整模型" : "配置模型（可选）"}</button>
        </div>
        ${
          state.timetable.error
            ? `<div class="tlt-error">${ICONS.alert}<span>${esc(state.timetable.error)}</span></div>`
            : ""
        }
        <button type="submit" class="btn btn-primary tlt-submit" ${state.timetable.importing ? "disabled" : ""}>${ICONS.sparkles}拉取并生成确认稿 ${ICONS.arrowRight}</button>
        <p class="tlt-form-note">${ICONS.shield}预计 20 秒 · 课表写入本地 SQLite · 不读取你的其他教务数据</p>
      </form>`;
  };

  const openModelSetupModal = () => {
    const cfg = timetableConfig();
    const custom = cfg.custom || {};
    const active = cfg.activeModel || null;
    openModal(`<div class="modal-card">
      <div class="modal-header">
        <div>
          <h2 class="modal-title">配置课表模型（可选）</h2>
          <p class="modal-subtitle">模型只用于高级模式的教务备注校准。不配置也能用快速模式导入；密钥只保存在本机。</p>
        </div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <div class="tlt-model-custom" id="ms-custom">
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">Base URL</span></div>
            <input id="ms-base" class="input mono" type="url" placeholder="https://api.example.com/v1" value="${esc(custom.baseUrl || "")}" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">模型标识</span></div>
            <input id="ms-model" class="input mono" placeholder="例如 deepseek-chat" value="${esc(custom.model || "")}" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">API Key</span><span class="tlt-hint">${custom.hasApiKey ? "已保存，留空保持不变" : "仅保存在本机"}</span></div>
            <input id="ms-key" class="input mono" type="password" placeholder="${custom.hasApiKey ? "已保存，留空保持不变" : "sk-…"}" value="" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">协议</span></div>
            <select id="ms-protocol" class="input">
              <option value="openai" ${custom.protocol !== "anthropic" ? "selected" : ""}>OpenAI 兼容</option>
              <option value="anthropic" ${custom.protocol === "anthropic" ? "selected" : ""}>Anthropic</option>
            </select>
          </div>
        </div>
        <p class="tlt-model-status">${ICONS.sparkles}当前生效：${active ? esc(`${active.source === "custom" ? "自定义" : "服务端预置"} · ${active.name || active.model || ""}`) : "未配置（只能用快速模式）"}</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-close-modal>稍后再说</button>
        <button type="button" class="btn btn-primary" data-model-setup-save>保存并使用</button>
      </div>
    </div>`);
  };

  const saveModelSetup = async () => {
    const value = (id) => {
      const el = document.getElementById(id);
      return el ? el.value : "";
    };
    const baseUrl = value("ms-base").trim();
    const model = value("ms-model").trim();
    const apiKey = value("ms-key");
    const protocol = value("ms-protocol") || "openai";
    if (!baseUrl || !model) {
      toast("请填写 Base URL 与模型标识", "warn");
      return;
    }
    try {
      const data = await api("/api/timetable/model", {
        method: "PUT",
        body: { mode: "custom", baseUrl, model, protocol, apiKey, name: model }
      });
      state.timetable.config = data.timetable || state.timetable.config;
    } catch (err) {
      toast(err.message, "error");
      return;
    }
    closeModal(false);
    await loadBootstrap();
    state.timetable.mode = timetableConfig().advancedAvailable ? "advanced" : "fast";
    renderAll({ keepScroll: true });
    toast(timetableConfig().advancedAvailable ? "模型已保存，可以使用高级模式" : "模型已保存", "success");
  };

  const timetableSteps = (mode) => [
    { p: 0, label: "验证统一身份认证" },
    { p: 22, label: "读取排课网格与未排课通知" },
    { p: 46, label: "匹配官方教学周历" },
    { p: 70, label: mode === "advanced" ? "内置模型校准教务备注" : "跳过 AI 校准" },
    { p: 88, label: "生成导入确认稿" }
  ];

  const renderTimetableProgress = (compact = false) => {
    const cfg = timetableConfig();
    const mode = state.timetable.mode === "advanced" && cfg.advancedAvailable ? "advanced" : "fast";
    const steps = timetableSteps(mode);
    const pct = clamp(Number(state.timetable.progress.pct) || 0, 0, 100);
    let active = 0;
    steps.forEach((step, index) => {
      if (pct >= step.p) active = index;
    });
    return `<div class="tlt-progress" role="status" aria-live="polite">
      <div class="tlt-progress-head">
        <span class="spinner"></span>
        <div>
          <span class="tlt-kicker">导入进度 · ${mode === "advanced" ? "高级模式" : "快速模式"}</span>
          <h2>正在拉取并校准课表…</h2>
          <p data-tt-progress-detail>${esc(steps[active].label)}</p>
        </div>
        <strong data-tt-progress-pct>${Math.round(pct)}%</strong>
      </div>
      <div class="tlt-progress-track"><i data-tt-progress-bar style="width:${pct}%"></i></div>
      <ol class="tlt-steps">
        ${steps
          .map((step, index) => {
            const done = pct >= (steps[index + 1] ? steps[index + 1].p : 100);
            const isActive = index === active && !done;
            return `<li class="${done ? "is-done" : isActive ? "is-active" : ""}" data-tt-progress-step="${index}">
              <span class="tlt-step-dot">${done ? ICONS.check : ""}</span>
              <span>${esc(step.label)}</span>
              <small>${done ? "完成" : isActive ? "进行中" : ""}</small>
            </li>`;
          })
          .join("")}
      </ol>
      <p class="tlt-progress-foot">${compact ? "拉取完成后进入确认页；确认并固定后才替换课表。" : "拉取完成后先进入导入确认页，确认并固定后才写入主课表。"}</p>
    </div>`;
  };

  const renderTimetableWorkspace = () => {
    ensureTimetableWeek();
    const info = termInfo();
    const week = state.timetable.week;
    const dates = weekDates(week);
    const mode = timetableMode();
    const cfg = timetableConfig();
    const engLabel =
      cfg.bellProfile && cfg.bellProfile.isEngineerCampus
        ? "1–14 节 · 工程师学院作息"
        : timetablePeriods()[10].start === "18:00"
          ? "1–14 节 · 工程师学院作息"
          : "1–14 节 · 标准作息";
    const dots = [];
    for (let w = 1; w <= info.totalWeeks; w += 1) {
      const has = timetableWeekHasClass(w);
      const classes = ["tlt-week-dot"];
      if (has) classes.push("has-class");
      if (w === currentTimetableWeek()) classes.push("is-current");
      if (w === week) classes.push("is-active");
      const weekDate = weekDates(w);
      dots.push(`<button type="button" class="${classes.join(" ")}" data-tt-week="${w}" aria-label="第 ${w} 周" aria-pressed="${w === week}" title="第 ${w} 周${weekDate ? ` · ${dateLabel(weekDate[0])} – ${dateLabel(weekDate[6])}` : ""}${has ? " · 有课" : " · 无课"}"><span class="tlt-week-dot-num">${w}</span></button>`);
    }

    const weekCourses = timetableCourses().filter((course) => {
      const schedule = effectiveScheduleFor(course);
      return schedule.some((slot) => slotMatchesWeek(slot, week));
    });
    const weekPeriods = weekCourses.reduce((sum, course) => {
      const schedule = effectiveScheduleFor(course).filter((slot) => slotMatchesWeek(slot, week));
      return sum + schedule.reduce((acc, slot) => {
        const start = clamp(Number(pick(slot, "startPeriod", "start_period")) || 1, 1, 14);
        const end = clamp(Number(pick(slot, "endPeriod", "end_period")) || start, start, 14);
        return acc + (end - start + 1);
      }, 0);
    }, 0);
    const railCourses = timetableCourses()
      .slice(0, 6)
      .map(
        (course) =>
          `<button type="button" class="rail-course" data-open-course="${esc(course.id)}"><span class="rail-course-dot" style="background:${esc(course.color || "#7170ff")}"></span><span>${esc(course.name || "")}</span></button>`
      )
      .join("");

    return `<div class="tlt-page">
      <section class="tlt-summary">
        <div class="tlt-summary-main">
          <div class="tlt-kicker-row"><span class="tlt-kicker">我的课表</span></div>
          <h1 class="tlt-semester">${esc(semesterLabel())}</h1>
          <div class="tlt-sync-line">
            <span class="sync-dot"></span>
            <span>教务数据已同步${cfg.importedAt ? ` · ${fmtDateTime(cfg.importedAt)}` : ""}</span>
            <span class="tlt-dot"></span><span>第 ${week} 周</span>
            <span class="tlt-dot"></span><span>${timetableCourses().length} 门课程</span>
          </div>
          <div class="tlt-chips">
            <button type="button" class="tlt-chip tlt-chip-button" data-tt-bell>${ICONS.clock}${esc(engLabel)}</button>
          </div>
        </div>
        <div class="tlt-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-tt-export>${ICONS.download}导出 .ics</button>
          <button type="button" class="btn btn-soft btn-sm" data-tt-reimport>${ICONS.refresh}重新导入</button>
        </div>
      </section>

      <div class="tlt-workspace">
        <div class="tlt-main">
          <section class="tlt-card card">
            <div class="tlt-weekbar">
              <div class="tlt-weekhead">
                <span class="tlt-weeklabel">第 <b>${week}</b> 周</span>
                <span class="tlt-weekdates">${dates ? `${dates[0].getFullYear()}.${dateLabel(dates[0])} – ${dateLabel(dates[6])}` : "官方周历未获取"}</span>
                ${week === currentTimetableWeek() ? '<span class="tlt-weekflag">本周</span>' : ""}
                <span class="tlt-spacer"></span>
                ${week !== currentTimetableWeek() ? `<button type="button" class="btn btn-secondary btn-xs" data-tt-week-today>${ICONS.refresh}回到本周</button>` : ""}
              </div>
              <div class="tlt-weeks" role="group" aria-label="切换教学周">${dots.join("")}</div>
            </div>
            <div class="tlt-mobile-hint">${ICONS.info}左右滑动查看整周 · 点击课程块进入「课程资料」</div>
            ${renderTimetableBoard(week, dates)}
            <div class="tlt-toolbar">
              <span class="tlt-legend"><i></i>课程块</span>
              <span>${ICONS.clock}${esc(engLabel)} · 以教务与学院公告为准</span>
              <span class="tlt-toolbar-hint">点击课程块进入「课程资料」</span>
            </div>
          </section>
        </div>

        <aside class="tlt-rail" aria-label="课表概览">
          <div class="rail-card">
            <div class="rail-card-head"><span>本周概览</span><span>W${week}</span></div>
            <div class="rail-stat"><span>上课课程</span><b>${weekCourses.length}</b></div>
            <div class="rail-stat"><span>本周节次</span><b>${weekPeriods}</b></div>
            <div class="rail-stat"><span>教学周</span><b>${week} / ${info.totalWeeks}</b></div>
          </div>
          <div class="rail-card">
            <div class="rail-card-head"><span>课程</span><span>${timetableCourses().length}</span></div>
            ${railCourses || '<p class="rail-note">本学期还没有课程。</p>'}
          </div>
          <div class="rail-card">
            <div class="rail-card-head"><span>课程资料</span>${ICONS.book}</div>
            <p class="rail-note">智云课堂的逐页 PPT 与带时间戳的原始 ASR 已按课次归档。</p>
            <button type="button" class="rail-action" data-nav="courses">打开课程资料 ${ICONS.arrowRight}</button>
          </div>
        </aside>
      </div>

      ${renderTimetableOffgrid()}
      <footer class="tlt-foot">${ICONS.shield}课表来自研究生教务系统，写入本机 SQLite · 仅本机保存</footer>
    </div>`;
  };

  const renderTimetableBoard = (week, dates) => {
    const periods = timetablePeriods();
    const head = [`<div class="tlt-corner">节次</div>`]
      .concat(
        WEEKDAY_LABELS.slice(1).map((label, index) => {
          const date = dates ? dates[index] : null;
          const today = date && isTodayDate(date);
          return `<div class="tlt-day ${today ? "is-today" : ""}"><b>${label}</b><span>${date ? dateLabel(date) : ""}</span>${today ? "<em>今天</em>" : ""}</div>`;
        })
      )
      .join("");

    let cells = "";
    for (let n = 1; n <= 14; n += 1) {
      const slot = periods[n - 1];
      cells += `<div class="tlt-time ${n === 5 || n === 10 ? "is-break" : ""}"><b>${n}</b><span>${esc(slot.start)}</span></div>`;
      for (let day = 0; day < 7; day += 1) {
        const date = dates ? dates[day] : null;
        const today = date && isTodayDate(date);
        cells += `<div class="tlt-cell ${today ? "is-today" : ""} ${n === 5 || n === 10 ? "is-break" : ""}" style="grid-column:${day + 2};grid-row:${n + 1}"></div>`;
      }
    }

    let blocks = "";
    let blockCount = 0;
    timetableCourses().forEach((course) => {
      const schedule = effectiveScheduleFor(course);
      schedule.forEach((slot) => {
        if (!slotMatchesWeek(slot, week)) return;
        const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
        const start = clamp(Number(pick(slot, "startPeriod", "start_period")) || 1, 1, 14);
        const end = clamp(Number(pick(slot, "endPeriod", "end_period")) || start, start, 14);
        const room = String(pick(slot, "room") || "").trim();
        const teacher = String(pick(course, "teacher") || "").trim();
        const color = String(pick(course, "color") || "#1749A0");
        blockCount += 1;
        blocks += `<button type="button" class="tlt-block" style="grid-column:${day + 1};grid-row:${start + 1} / span ${end - start + 1};--course-color:${esc(color)}" data-open-course="${esc(course.id)}" title="${esc(`${course.name} · ${teacher} · ${WEEKDAY_LABELS[day]} ${start}-${end} 节 · ${room} · ${slotWeeksText(slot)}`)}">
          <span class="tlt-block-name">${esc(course.name)}</span>
          <span class="tlt-block-meta">${esc([teacher, room].filter(Boolean).join(" · ") || "地点待定")}</span>
          <span class="tlt-block-weeks">${esc(slotWeeksText(slot))}</span>
        </button>`;
      });
    });

    const empty = blockCount
      ? ""
      : `<div class="tlt-empty">
          <span class="tlt-empty-icon">${ICONS.calendar}</span>
          <strong>本周没有固定课程</strong>
          <span>本周为机动周，学院通知类安排见页面底部。</span>
        </div>`;

    return `<div class="tlt-scroll">
      <div class="tlt-board" role="group" aria-label="第 ${week} 周课表">
        ${head}${cells}${blocks}${empty}
      </div>
    </div>`;
  };

  const renderTimetableOffgrid = () => {
    const list = timetableCourses().filter((course) => {
      const schedule = courseSchedule(course);
      return !schedule.length && courseIsYjsy(course);
    });
    if (!list.length) {
      return `<section class="tlt-offgrid card">
        <div class="tlt-offgrid-head">
          <div><span class="tlt-kicker">未排入固定周网格</span><h3>学院通知类课程</h3></div>
          <span class="tlt-chip">0 条</span>
        </div>
        <p class="tlt-empty-text">当前没有单独的学院通知排课。</p>
      </section>`;
    }
    return `<section class="tlt-offgrid card">
      <div class="tlt-offgrid-head">
        <div>
          <span class="tlt-kicker">学院 / 学校通知</span>
          <h3>未排入固定周网格的课程</h3>
          <p>来自研究生教务的未排课通知；这类安排以通知为准，不进入 1–${termInfo().totalWeeks} 周课表。</p>
        </div>
        <span class="tlt-chip">${list.length} 条</span>
      </div>
      <div class="tlt-offgrid-list">
        ${list
          .map((course) => {
            const yjsy = courseYjsy(course);
            const note = String(yjsy.remark || yjsy.scheduleNotice || courseRules(course).notes || "时间地点待学院通知").trim();
            return `<button type="button" class="tlt-offgrid-item" data-tt-notice="${esc(course.id)}">
              <span class="tlt-notice-badge">${yjsy.scheduleStatus ? esc(yjsy.scheduleStatus) : "学院通知"}</span>
              <b>${esc(course.name)}</b>
              <small>${esc([course.teacher, course.semester].filter(Boolean).join(" · ") || "教师 / 学期待同步")}</small>
              <span class="tlt-offgrid-note">${esc(note.length > 58 ? `${note.slice(0, 58)}…` : note)}</span>
              <span class="tlt-offgrid-link">查看通知 ${ICONS.arrowRight}</span>
            </button>`;
          })
          .join("")}
      </div>
    </section>`;
  };


  /* ========================================================================
     Timetable actions: import, reimport, settings, compare, notices
     ======================================================================== */
  const captureTimetableForm = () => {
    const username = document.getElementById("tt-student-id");
    const password = document.getElementById("tt-password");
    if (username) state.timetable.form.username = username.value;
    if (password) state.timetable.form.password = password.value;
  };

  const captureReimportForm = () => {
    const username = document.getElementById("tt-reimport-id");
    const password = document.getElementById("tt-reimport-password");
    if (username) state.timetable.form.username = username.value;
    if (password) state.timetable.form.password = password.value;
  };

  const clearTimetableProgressTimer = () => {
    if (state.timetable.progress.timer) {
      clearInterval(state.timetable.progress.timer);
      state.timetable.progress.timer = null;
    }
  };

  const paintTimetableProgress = () => {
    const cfg = timetableConfig();
    const mode = state.timetable.mode === "advanced" && cfg.advancedAvailable ? "advanced" : "fast";
    const steps = timetableSteps(mode);
    const pct = clamp(Number(state.timetable.progress.pct) || 0, 0, 100);
    let active = 0;
    steps.forEach((step, index) => {
      if (pct >= step.p) active = index;
    });
    document.querySelectorAll("[data-tt-progress-pct]").forEach((node) => {
      node.textContent = `${Math.round(pct)}%`;
    });
    document.querySelectorAll("[data-tt-progress-bar]").forEach((node) => {
      node.style.width = `${pct}%`;
    });
    document.querySelectorAll("[data-tt-progress-detail]").forEach((node) => {
      node.textContent = steps[active].label;
    });
    document.querySelectorAll("[data-tt-progress-step]").forEach((node) => {
      const index = Number(node.dataset.ttProgressStep);
      const done = pct >= (steps[index + 1] ? steps[index + 1].p : 100);
      const isActive = index === active && !done;
      node.classList.toggle("is-done", done);
      node.classList.toggle("is-active", isActive);
      const dot = node.querySelector(".tlt-step-dot");
      if (dot) dot.innerHTML = done ? ICONS.check : "";
      const small = node.querySelector("small");
      if (small) small.textContent = done ? "完成" : isActive ? "进行中" : "";
    });
  };

  const startTimetableImport = async (body, { source = "first" } = {}) => {
    if (state.timetable.importing) return;
    clearTimetableProgressTimer();
    state.timetable.importing = true;
    state.timetable.importSource = source;
    state.timetable.error = "";
    state.timetable.progress.pct = 6;
    state.timetable.progress.stage = 0;
    if (source === "reimport") openReimportModal(false);
    else renderAll({ keepScroll: true });

    state.timetable.progress.timer = setInterval(() => {
      const pct = state.timetable.progress.pct || 0;
      if (pct < 86) {
        state.timetable.progress.pct = Math.min(86, pct + Math.random() * 3.4 + 1.2);
        paintTimetableProgress();
      }
    }, 240);

    try {
      const data = await api("/api/timetable/import", {
        method: "POST",
        body: { ...body, preview: true }
      });
      clearTimetableProgressTimer();
      if (data && data.ok === false && data.status === "challenge_required") {
        state.timetable.importing = false;
        state.timetable.progress.pct = 0;
        if (source === "reimport") closeModal(false);
        openCaptcha("timetable-import", {
          ...data,
          challengeToken: data.challengeToken || "",
          creds: body
        });
        if (source !== "reimport") renderAll({ keepScroll: true });
        return;
      }
      if (!data || data.ok !== true) {
        throw new Error((data && (data.error || data.message)) || "课表导入失败");
      }
      if (!data.preview || !data.confirmationToken) {
        throw new Error("服务端没有返回导入确认稿，请重新导入。");
      }
      state.timetable.importing = false;
      state.timetable.progress.pct = 100;
      state.timetable.preview = data;
      state.timetable.confirming = false;
      state.timetable.confirmWeek = null;
      state.timetable.confirmSelections = new Set(
        asArray(data.courses)
          .filter((course) => pick(course, "calibration") && pick(pick(course, "calibration"), "changed"))
          .map((course) => String(course.id))
      );
      state.timetable.error = "";
      if (source === "reimport") {
        renderReimportModal();
      } else {
        renderAll({ keepScroll: true });
      }
      toast("课表已拉取，请在确认页核对后固定", "success");
    } catch (err) {
      clearTimetableProgressTimer();
      state.timetable.importing = false;
      state.timetable.progress.pct = 0;
      state.timetable.error = err.message || "课表导入失败";
      toast(state.timetable.error, "error");
      if (state.timetable.importSource === "reimport") openReimportModal(false);
      else renderAll({ keepScroll: true });
    }
  };

  const finishTimetableImport = async (data) => {
    state.timetable.importing = false;
    state.timetable.importSource = "";
    state.timetable.error = "";
    state.timetable.preview = null;
    state.timetable.confirmSelections = new Set();
    state.timetable.confirmWeek = null;
    state.timetable.confirming = false;
    state.timetable.mode = data.mode === "fast" ? "fast" : "advanced";
    state.timetable.week = null;
    state.timetable.progress.pct = 100;
    try {
      await loadBootstrap();
      await refreshCourses();
      await refreshAssignments();
      state.timetable.form.password = "";
    } catch (err) {
      toast(`课表已写入，但刷新界面失败：${err.message}`, "warn");
    }
    ensureTimetableWeek();
    closeAllModals();
    navigateTo("timetable");
    const summary = data.summary || {};
    const modeLabel =
      data.mode === "advanced"
        ? `高级模式 · 校准 ${Number(summary.calibratedCourses) || 0} 门`
        : "快速模式 · 纯结构化";
    toast(
      `课表已生成：${Number(summary.totalCourses) || state.courses.length} 门课程 · ${modeLabel}；智云资料正在后台自动匹配。`,
      "success"
    );
    if (data.warning) toast(data.warning, "warn");
  };

  /* ========================================================================
     导入结果确认：直接看「最终课表」网格，逐门勾选是否采用校准
     ======================================================================== */

  const timetableConfirmTerm = () => {
    const preview = state.timetable.preview || {};
    const calendarTerm = pick(preview, "calendarTerm") || {};
    const fallback = termInfo();
    const start = parseIsoDate(calendarTerm.startDate) || fallback.start;
    let monday = null;
    if (start) {
      const offset = (start.getDay() + 6) % 7;
      monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() - offset);
    }
    return {
      monday,
      totalWeeks: clamp(Number(calendarTerm.totalWeeks) || fallback.totalWeeks, 1, 30)
    };
  };

  const confirmWeekDates = (week) => {
    const info = timetableConfirmTerm();
    if (!info.monday) return null;
    const monday = new Date(info.monday.getFullYear(), info.monday.getMonth(), info.monday.getDate());
    monday.setDate(monday.getDate() + (week - 1) * 7);
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      days.push(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
    }
    return days;
  };

  const confirmSlotKey = (slot) => {
    const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
    const start = Number(pick(slot, "startPeriod", "start_period"));
    const end = Number(pick(slot, "endPeriod", "end_period")) || start;
    const room = String(pick(slot, "room") || "").trim();
    return `${day}-${start}-${end}-${room}`;
  };

  const confirmSlotMatchesWeek = (slot, week) => {
    const weeks = asArray(pick(slot, "weeks"))
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item > 0);
    if (weeks.length) return weeks.includes(week);
    const oddEven = String(pick(slot, "oddEven", "odd_even") || "").trim();
    if (oddEven === "单周") return week % 2 === 1;
    if (oddEven === "双周") return week % 2 === 0;
    return true;
  };

  const confirmCourseSchedule = (course) => {
    const changed = Boolean(pick(pick(course, "calibration"), "changed"));
    const adopted = changed ? state.timetable.confirmSelections.has(String(course.id)) : true;
    return {
      changed,
      adopted,
      raw: validSchedule(course.rawSchedule),
      schedule: adopted ? validSchedule(course.calibratedSchedule) : validSchedule(course.rawSchedule)
    };
  };

  const confirmDiffWeeks = (course) => {
    const total = timetableConfirmTerm().totalWeeks;
    const raw = validSchedule(course.rawSchedule);
    const calibrated = validSchedule(course.calibratedSchedule);
    const list = [];
    for (let week = 1; week <= total; week += 1) {
      const rawKeys = new Set(raw.filter((slot) => confirmSlotMatchesWeek(slot, week)).map(confirmSlotKey));
      const calibratedKeys = new Set(
        calibrated.filter((slot) => confirmSlotMatchesWeek(slot, week)).map(confirmSlotKey)
      );
      if (rawKeys.size !== calibratedKeys.size || [...rawKeys].some((key) => !calibratedKeys.has(key))) {
        list.push(week);
      }
    }
    return list;
  };

  const confirmCurrentWeek = () => {
    const info = timetableConfirmTerm();
    if (!info.monday) return 1;
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.floor((todayStart - info.monday) / 86400000);
    if (diff < 0) return 1;
    return clamp(Math.floor(diff / 7) + 1, 1, info.totalWeeks);
  };

  const confirmWeekHasClass = (courses, week) =>
    courses.some((course) =>
      confirmCourseSchedule(course).schedule.some((slot) => confirmSlotMatchesWeek(slot, week))
    );

  const confirmDefaultWeek = (courses, changedCourses) => {
    const total = timetableConfirmTerm().totalWeeks;
    const current = confirmCurrentWeek();
    const diffWeeks = [...new Set(changedCourses.flatMap(confirmDiffWeeks))].sort((a, b) => a - b);
    if (confirmWeekHasClass(courses, current)) return current;
    const addedWeeks = changedCourses.flatMap((course) => {
      const raw = validSchedule(course.rawSchedule);
      const rawWeeks = new Set();
      raw.forEach((slot) => {
        for (let week = 1; week <= total; week += 1) {
          if (confirmSlotMatchesWeek(slot, week)) rawWeeks.add(`${confirmSlotKey(slot)}@${week}`);
        }
      });
      return confirmDiffWeeks(course).filter((week) =>
        validSchedule(course.calibratedSchedule).some(
          (slot) => confirmSlotMatchesWeek(slot, week) && !rawWeeks.has(`${confirmSlotKey(slot)}@${week}`)
        )
      );
    });
    if (addedWeeks.length) return Math.min(...addedWeeks);
    if (diffWeeks.length) return diffWeeks[0];
    for (let week = 1; week <= total; week += 1) {
      if (confirmWeekHasClass(courses, week)) return week;
    }
    return current;
  };

  const renderTimetableConfirmBoard = (week) => {
    const courses = asArray(pick(state.timetable.preview || {}, "courses"));
    const periods = timetablePeriods();
    const dates = confirmWeekDates(week);
    const head = [`<div class="tlt-corner">节次</div>`]
      .concat(
        WEEKDAY_LABELS.slice(1).map((label, index) => {
          const date = dates ? dates[index] : null;
          const today = date && isTodayDate(date);
          return `<div class="tlt-day ${today ? "is-today" : ""}"><b>${label}</b><span>${date ? dateLabel(date) : ""}</span>${today ? "<em>今天</em>" : ""}</div>`;
        })
      )
      .join("");

    let cells = "";
    for (let n = 1; n <= 14; n += 1) {
      const slot = periods[n - 1];
      cells += `<div class="tlt-time ${n === 5 || n === 10 ? "is-break" : ""}"><b>${n}</b><span>${esc(slot.start)}</span></div>`;
      for (let day = 0; day < 7; day += 1) {
        const date = dates ? dates[day] : null;
        const today = date && isTodayDate(date);
        cells += `<div class="tlt-cell ${today ? "is-today" : ""} ${n === 5 || n === 10 ? "is-break" : ""}" style="grid-column:${day + 2};grid-row:${n + 1}"></div>`;
      }
    }

    let blocks = "";
    let shown = 0;
    courses.forEach((course) => {
      const state2 = confirmCourseSchedule(course);
      state2.schedule.forEach((slot) => {
        if (!confirmSlotMatchesWeek(slot, week)) return;
        const day = Number(pick(slot, "dayOfWeek", "day_of_week"));
        const start = clamp(Number(pick(slot, "startPeriod", "start_period")) || 1, 1, 14);
        const end = clamp(Number(pick(slot, "endPeriod", "end_period")) || start, start, 14);
        const room =
          String(pick(slot, "room") || "").trim() || String(pick(course, "location") || "").trim();
        const teacher = String(pick(course, "teacher") || "").trim();
        const color = String(pick(course, "color") || "#1749A0");
        const isNew =
          state2.changed &&
          state2.adopted &&
          !state2.raw.some(
            (rawSlot) => confirmSlotKey(rawSlot) === confirmSlotKey(slot) && confirmSlotMatchesWeek(rawSlot, week)
          );
        shown += 1;
        const label = `${course.name} · ${[teacher, room].filter(Boolean).join(" · ") || "地点待定"} · ${WEEKDAY_LABELS[day]} ${start}-${end} 节 · ${slotWeeksText(slot)}`;
        const inner = `<span class="tlt-block-name">${esc(course.name)}</span>
          <span class="tlt-block-meta">${esc([teacher, room].filter(Boolean).join(" · ") || "地点待定")}</span>
          <span class="tlt-block-weeks">${esc(slotWeeksText(slot))}</span>`;
        const classes = ["tlt-block", state2.changed ? (state2.adopted ? "is-changed" : "is-raw") : "", isNew ? "is-calibrated" : ""]
          .filter(Boolean)
          .join(" ");
        const style = `grid-column:${day + 1};grid-row:${start + 1} / span ${end - start + 1};--course-color:${esc(color)}`;
        if (state2.changed) {
          blocks += `<button type="button" class="${classes}" style="${style}" data-tt-confirm-toggle="${esc(course.id)}" aria-pressed="${state2.adopted}" title="${esc(label)}${state2.adopted ? " · 已采用校准，点击恢复教务原始" : " · 保留原始，点击采用校准"}">${inner}</button>`;
        } else {
          blocks += `<span class="${classes}" style="${style}" title="${esc(label)}">${inner}</span>`;
        }
      });
    });

    return `<div class="tlt-scroll">
      <div class="tlt-board tlt-confirm-board" role="group" aria-label="第 ${week} 周预览课表">
        ${head}${cells}${blocks}
        ${
          shown
            ? ""
            : `<div class="tlt-empty"><span class="tlt-empty-icon">${ICONS.calendar}</span><strong>本周没有排课</strong><span>可切换其它周查看；仅影响确认稿，尚未写入主课表。</span></div>`
        }
      </div>
    </div>`;
  };

  const renderTimetableConfirm = (compact = false) => {
    const preview = state.timetable.preview;
    if (!preview) return "";
    const courses = asArray(preview.courses);
    const changed = courses.filter((course) => pick(course, "calibration") && pick(pick(course, "calibration"), "changed"));
    const selectedCount = changed.filter((course) => state.timetable.confirmSelections.has(String(course.id))).length;
    const summary = preview.summary || {};
    const warning = preview.warning || "";
    const mode = preview.mode === "advanced" ? "高级模式" : "快速模式";
    const total = timetableConfirmTerm().totalWeeks;
    const week = clamp(Number(state.timetable.confirmWeek) || confirmDefaultWeek(courses, changed), 1, total);
    const diffWeekSet = new Set(changed.flatMap(confirmDiffWeeks));
    const unscheduled = courses.filter(
      (course) => !validSchedule(course.rawSchedule).length && !validSchedule(course.calibratedSchedule).length
    );
    const warningCourses = changed.filter((course) =>
      asArray(pick(pick(course, "calibration"), "warnings")).length
    );

    const dots = [];
    for (let w = 1; w <= total; w += 1) {
      const has = courses.some((course) => {
        const view = confirmCourseSchedule(course);
        return view.schedule.some((slot) => confirmSlotMatchesWeek(slot, w));
      });
      const classes = ["tlt-week-dot"];
      if (has) classes.push("has-class");
      if (diffWeekSet.has(w)) classes.push("has-diff");
      if (w === confirmCurrentWeek()) classes.push("is-current");
      if (w === week) classes.push("is-active");
      const weekDate = confirmWeekDates(w);
      dots.push(
        `<button type="button" class="${classes.join(" ")}" data-tt-confirm-week="${w}" aria-label="第 ${w} 周" aria-pressed="${w === week}" title="第 ${w} 周${weekDate ? ` · ${dateLabel(weekDate[0])} – ${dateLabel(weekDate[6])}` : ""}${diffWeekSet.has(w) ? " · 有校准差异" : ""}"><span class="tlt-week-dot-num">${w}</span></button>`
      );
    }

    const chips = changed
      .map((course) => {
        const id = String(course.id);
        const on = state.timetable.confirmSelections.has(id);
        const warnings = asArray(pick(pick(course, "calibration"), "warnings"));
        return `<button type="button" class="tlt-confirm-chip ${on ? "is-on" : ""}" data-tt-confirm-toggle="${esc(id)}" aria-pressed="${on}" ${state.timetable.confirming ? "disabled" : ""}>
          <span class="tlt-confirm-chip-check">${on ? ICONS.check : ""}</span>
          <span>${esc(course.name || id)}</span>
          ${warnings.length ? `<span class="tlt-confirm-chip-warn" title="${esc(warnings.join("；"))}">${ICONS.alert}</span>` : ""}
        </button>`;
      })
      .join("");

    const details = changed
      .map((course) => {
        const calibration = pick(course, "calibration") || {};
        const warnings = asArray(pick(calibration, "warnings"));
        const diffWeeks = confirmDiffWeeks(course);
        const rawText = scheduleSummary(course.rawSchedule);
        const calibratedText = scheduleSummary(course.calibratedSchedule);
        return `<div class="tlt-confirm-detail">
          <div class="tlt-confirm-detail-head">
            <b>${esc(course.name || course.id)}</b>
            <small>${diffWeeks.length ? `差异：${compactWeeks(diffWeeks)}` : "有备注校准"}</small>
          </div>
          <p class="tlt-confirm-detail-schedule"><span>教务原始</span>${esc(rawText)}</p>
          <p class="tlt-confirm-detail-schedule is-after"><span>校准后</span>${esc(calibratedText)}</p>
          ${pick(calibration, "reason") ? `<p class="tlt-confirm-detail-reason">${esc(pick(calibration, "reason"))}</p>` : ""}
          ${pick(calibration, "evidence") ? `<p class="tlt-confirm-detail-evidence">依据：${esc(pick(calibration, "evidence"))}</p>` : ""}
          ${warnings.map((item) => `<p class="tlt-confirm-detail-warning">${ICONS.alert} ${esc(item)}</p>`).join("")}
        </div>`;
      })
      .join("");

    return `<div class="tlt-confirm ${compact ? "is-compact" : ""}">
      <div class="tlt-confirm-head">
        <span class="tlt-kicker">第 3 步 · 导入结果确认</span>
        <h2>确认并固定课表</h2>
        <p>下面就是固定后的课表；${changed.length ? "带角标的课程为本次校准结果，点击课块或下方课程名可切回教务原始排课。" : "本次没有校准差异。"}核对后点击底部按钮才会写入「我的课表」。</p>
      </div>
      <div class="tlt-confirm-summary">
        <span><b>${Number(summary.totalCourses) || courses.length}</b> 门课程</span>
        <span><b>${selectedCount}</b> 门采用校准</span>
        <span><b>${unscheduled.length || Number(summary.unscheduledCourses) || 0}</b> 门待通知/未排课</span>
        <span class="tlt-confirm-mode">${mode}</span>
      </div>
      ${warning ? `<div class="tlt-error">${ICONS.alert}<span>${esc(warning)}</span></div>` : ""}
      <div class="tlt-confirm-weekbar">
        <div class="tlt-confirm-weekhead">
          <span class="tlt-weeklabel">第 <b>${week}</b> 周</span>
          <span class="tlt-weekdates">${(() => {
            const weekDate = confirmWeekDates(week);
            return weekDate ? `${weekDate[0].getFullYear()}.${dateLabel(weekDate[0])} – ${dateLabel(weekDate[6])}` : "官方周历未获取";
          })()}</span>
          ${diffWeekSet.has(week) ? '<span class="tlt-confirm-weekflag">本周有校准差异</span>' : ""}
        </div>
        <div class="tlt-weeks" role="group" aria-label="切换教学周">${dots.join("")}</div>
      </div>
      <div class="tlt-mobile-hint">${ICONS.info}左右滑动查看整周；点击课块切换采用校准</div>
      ${renderTimetableConfirmBoard(week)}
      <div class="tlt-confirm-legend">
        <span class="tlt-legend"><i></i>最终排课</span>
        ${changed.length ? `<span class="tlt-legend is-calibrated"><i></i>校准新增周次</span><span class="tlt-legend is-raw"><i></i>保留教务原始</span>` : ""}
      </div>
      ${
        changed.length
          ? `<div class="tlt-confirm-pick">
              <div class="tlt-confirm-pick-head"><span>采用校准</span><small>点课程名或课块切换；不选则保留教务原始排课</small>
                <span class="tlt-confirm-pick-actions">
                  <button type="button" class="tlt-link-btn" data-tt-confirm-select-all ${selectedCount === changed.length || state.timetable.confirming ? "disabled" : ""}>全部采用</button>
                  <button type="button" class="tlt-link-btn" data-tt-confirm-select-none ${selectedCount === 0 || state.timetable.confirming ? "disabled" : ""}>全部保留原始</button>
                </span>
              </div>
              <div class="tlt-confirm-chips">${chips}</div>
            </div>
            <details class="tlt-confirm-details">
              <summary>查看校准说明（${changed.length} 门${warningCourses.length ? ` · ${warningCourses.length} 门有提示` : ""}）</summary>
              ${details}
            </details>`
          : `<div class="tlt-confirm-empty">${ICONS.check} 本次没有需要校准的排课差异，确认后直接固定教务原始课表。</div>`
      }
      ${
        unscheduled.length
          ? `<div class="tlt-confirm-unchanged"><span>待通知/未排课：</span>${unscheduled
              .map((course) => `<span class="tlt-confirm-plain-course">${esc(course.name || course.id)}</span>`)
              .join("")}</div>`
          : ""
      }
      <div class="tlt-confirm-actions">
        <button type="button" class="btn btn-secondary" data-tt-confirm-back ${state.timetable.confirming ? "disabled" : ""}>返回修改</button>
        <button type="button" class="btn btn-primary" data-tt-confirm-apply ${state.timetable.confirming ? "disabled" : ""}>
          ${state.timetable.confirming ? '<span class="spinner"></span> 正在固定…' : `${ICONS.check} 确认并固定课表`}
        </button>
      </div>
      ${state.timetable.error ? `<div class="tlt-error">${ICONS.alert}<span>${esc(state.timetable.error)}</span></div>` : ""}
    </div>`;
  };


  const discardTimetablePreview = () => {
    state.timetable.preview = null;
    state.timetable.confirmSelections = new Set();
    state.timetable.confirmWeek = null;
    state.timetable.confirming = false;
    state.timetable.error = "";
    if (state.timetable.importSource === "reimport") renderReimportModal();
    else renderAll({ keepScroll: true });
  };

  const confirmTimetableImport = async () => {
    const preview = state.timetable.preview;
    if (!preview || state.timetable.confirming) return;
    state.timetable.confirming = true;
    state.timetable.error = "";
    const selections = {};
    for (const course of asArray(preview.courses)) {
      if (pick(course, "calibration") && pick(pick(course, "calibration"), "changed")) {
        selections[course.id] = state.timetable.confirmSelections.has(String(course.id));
      }
    }
    if (state.timetable.importSource === "reimport") renderReimportModal();
    else renderAll({ keepScroll: true });
    try {
      const data = await api("/api/timetable/import/confirm", {
        method: "POST",
        body: {
          confirmationToken: preview.confirmationToken,
          selections
        }
      });
      if (!data || data.ok !== true) {
        throw new Error((data && (data.error || data.message)) || "课表确认失败");
      }
      await finishTimetableImport(data);
    } catch (err) {
      state.timetable.confirming = false;
      state.timetable.error = err.message || "课表确认失败";
      if (state.timetable.importSource === "reimport") renderReimportModal();
      else renderAll({ keepScroll: true });
      toast(state.timetable.error, "error");
    }
  };

  const submitTimetableImport = async () => {
    captureTimetableForm();
    const cfg = timetableConfig();
    const available = Boolean(cfg.advancedAvailable);
    const mode = state.timetable.mode === "advanced" && available ? "advanced" : "fast";
    const username = state.timetable.form.username.trim();
    const password = state.timetable.form.password;
    const saved = Boolean(state.vault && state.vault.configured);
    if ((!username || !password) && !saved) {
      state.timetable.error = "请输入统一身份认证学号和密码。";
      renderAll({ keepScroll: true });
      return;
    }
    if ((username && !password) || (!username && password)) {
      state.timetable.error = "请完整填写学号与密码，或留空使用已保存账号。";
      renderAll({ keepScroll: true });
      return;
    }
    await startTimetableImport(
      {
        mode,
        ...(username ? { username, password } : {}),
        academicYear: Number(state.settings.academicYear) || timetableConfig().defaultAcademicYear || undefined
      },
      { source: "first" }
    );
  };

  const renderReimportModal = () => {
    const cfg = timetableConfig();
    const available = Boolean(cfg.advancedAvailable);
    const selected =
      state.timetable.reimportMode === "advanced" && available ? "advanced" : "fast";
    const saved = Boolean(state.vault && state.vault.configured);
    if (state.timetable.preview && state.timetable.importSource === "reimport") {
      openModal(`<div class="modal-card tlt-modal tlt-confirm-modal">
        <div class="modal-body">${renderTimetableConfirm(true)}</div>
      </div>`);
      return;
    }
    if (state.timetable.importing && state.timetable.importSource === "reimport") {
      openModal(`<div class="modal-card tlt-modal">
        <div class="modal-header">
          <div><h2 class="modal-title">正在重新生成课表</h2><p class="modal-subtitle">账号保持不变；已采集的课程资料不会受到影响。</p></div>
        </div>
        <div class="modal-body">${renderTimetableProgress(true)}</div>
      </div>`);
      return;
    }
    openModal(`<div class="modal-card tlt-modal">
      <div class="modal-header">
        <div>
          <h2 class="modal-title">重新导入 / 切换模式</h2>
          <p class="modal-subtitle">重新生成只替换课表本身；课程资料、对齐笔记与导出设置保持原样。</p>
        </div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <div class="tlt-account-chip">
          <span class="tlt-avatar">浙</span>
          <div>
            <b class="mono">${esc(saved ? state.vault.usernameMasked || "已连接" : "未绑定账号")}</b>
            <small>${saved ? "账号保持不变" : "需要重新填写统一身份认证"}</small>
          </div>
        </div>
        ${
          saved
            ? ""
            : `<div class="tlt-field">
                <div class="tlt-field-head"><span class="tlt-label">学号</span></div>
                <input id="tt-reimport-id" class="input mono" autocomplete="username" placeholder="请输入学号" value="${esc(state.timetable.form.username)}" />
              </div>
              <div class="tlt-field">
                <div class="tlt-field-head"><span class="tlt-label">统一身份认证密码</span></div>
                <input id="tt-reimport-password" class="input mono" type="password" autocomplete="current-password" placeholder="请输入密码" value="${esc(state.timetable.form.password)}" />
              </div>`
        }
        <div class="tlt-mode-grid">
          <button type="button" class="tlt-mode ${selected === "fast" ? "is-selected" : ""}" data-tt-reimport-mode="fast" aria-pressed="${selected === "fast"}">
            <span class="tlt-mode-head"><span class="tlt-radio"></span><b>快速模式</b><span class="badge badge-neutral">纯结构化</span></span>
            <span class="tlt-mode-desc">只读取教务排课网格与官方周历，不调用模型。</span>
            <span class="tlt-mode-foot">${ICONS.check}不解析 bz 备注</span>
          </button>
          <button type="button" class="tlt-mode ${selected === "advanced" ? "is-selected" : ""}" data-tt-reimport-mode="advanced" aria-pressed="${selected === "advanced"}" ${available ? "" : "disabled"}>
            <span class="tlt-mode-head"><span class="tlt-radio"></span><b>高级模式</b><span class="badge ${available ? "badge-emerald" : "badge-neutral"}">${available ? "内置 AI" : "模型未配置"}</span></span>
            <span class="tlt-mode-desc">在结构化结果上校准顺延、双周与教室变更，无需 API Key。</span>
            <span class="tlt-mode-foot">${ICONS.check}${available ? "校准差异在导入确认页核对" : "可在设置中配置自定义模型"}</span>
          </button>
        </div>
        ${state.timetable.error ? `<div class="tlt-error">${ICONS.alert}<span>${esc(state.timetable.error)}</span></div>` : ""}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-close-modal>取消</button>
        <button type="button" class="btn btn-primary" data-tt-reimport-start>${ICONS.refresh}重新生成课表</button>
      </div>
    </div>`);
  };

  const openReimportModal = (reset = true) => {
    const cfg = timetableConfig();
    if (reset) {
      state.timetable.reimportMode =
        cfg.mode || (cfg.advancedAvailable ? "advanced" : "fast");
      state.timetable.error = "";
    }
    renderReimportModal();
  };

  const startReimport = async () => {
    captureReimportForm();
    const cfg = timetableConfig();
    const available = Boolean(cfg.advancedAvailable);
    const mode = state.timetable.reimportMode === "advanced" && available ? "advanced" : "fast";
    const saved = Boolean(state.vault && state.vault.configured);
    const username = state.timetable.form.username.trim();
    const password = state.timetable.form.password;
    if (!saved && (!username || !password)) {
      state.timetable.error = "请填写学号与密码；或在设置中保存浙大账号。";
      renderReimportModal();
      return;
    }
    state.timetable.mode = mode;
    closeModal(false);
    await startTimetableImport(
      {
        mode,
        ...(saved ? {} : { username, password }),
        academicYear: Number(state.settings.academicYear) || cfg.defaultAcademicYear || undefined
      },
      { source: "reimport" }
    );
  };

  const openTimetableNoticeModal = (courseId) => {
    const course = courseById(courseId);
    if (!course) return;
    const yjsy = courseYjsy(course);
    const note = String(yjsy.remark || yjsy.scheduleNotice || courseRules(course).notes || "").trim();
    openModal(`<div class="modal-card tlt-modal">
      <div class="modal-header">
        <div><h2 class="modal-title">${esc(course.name)}</h2><p class="modal-subtitle">来自研究生教务未排课通知的学院通知类安排。</p></div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <div class="tlt-notice-meta">
          <span class="badge badge-amber">${esc(yjsy.scheduleStatus || "学院通知")}</span>
          <span class="badge badge-neutral">${esc(course.teacher || "教师待同步")}</span>
          <span class="badge badge-neutral">${esc(course.semester || "学期待同步")}</span>
          ${yjsy.studyMode ? `<span class="badge badge-neutral">${esc(yjsy.studyMode)}</span>` : ""}
        </div>
        <div class="tlt-notice-body"><p>${esc(note || "具体上课时间与地点以学院通知为准。")}</p></div>
        <div class="tlt-notice-source">${ICONS.file}来源：研究生教务系统 · 课程备注 / 未排课通知</div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-open-course="${esc(course.id)}">查看课程资料</button>
        <button type="button" class="btn btn-primary" data-close-modal>关闭</button>
      </div>
    </div>`);
  };

  const openTimetableBellModal = () => {
    const periods = timetablePeriods();
    const groups = [
      { label: "上午 · 第 1–5 节", items: periods.slice(0, 5) },
      { label: "下午 · 第 6–10 节", items: periods.slice(5, 10) },
      { label: "晚上 · 第 11–14 节", items: periods.slice(10, 14) }
    ];
    openModal(`<div class="modal-card tlt-modal tlt-modal-wide">
      <div class="modal-header">
        <div><h2 class="modal-title">工程师学院 · 1–14 节</h2><p class="modal-subtitle">周网格按 14 节展开；上午 5 节、下午 5 节、晚上 4 节。</p></div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <div class="tlt-bell-grid">
          ${groups
            .map(
              (group) => `<div class="tlt-bell-group"><h4>${group.label}</h4><ul>${group.items
                .map((period) => `<li><b>第 ${period.n} 节</b><span>${esc(period.start)}–${esc(period.end)}</span></li>`)
                .join("")}</ul></div>`
            )
            .join("")}
        </div>
        <p class="tlt-form-note" style="justify-content:flex-start;margin-top:14px">${ICONS.clock}作息以教务系统与学院最新公告为准。</p>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-close-modal>关闭</button></div>
    </div>`);
  };

  const exportTimetableIcs = () => {
    const link = document.createElement("a");
    link.href = "/api/export/ics";
    link.download = "study-copilot.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast("正在导出 .ics 课表", "success");
  };

  const openSettingsModal = () => {
    navigateTo("settings");
  };

  const settingsData = () => {
    const cfg = timetableConfig();
    const vault = state.vault || {};
    const editing = Boolean(state.timetable.settingsEditingAccount);
    const custom = cfg.custom || {};
    const builtin = cfg.builtin || {};
    const modelMode = cfg.modelMode === "custom" ? "custom" : "builtin";
    const syncPolicy = state.settings.zhiyunAutoSync || (state.zhiyun.sync && state.zhiyun.sync.policy) || {
      enabled: true,
      intervalMinutes: 60,
      quietHours: { enabled: true, start: "23:00", end: "07:00" }
    };
    return { cfg, vault, editing, custom, builtin, modelMode, syncPolicy };
  };

  const settingsSectionAccount = (d) => {
    const { vault, editing } = d;
    return `<section class="tlt-settings-section" id="sec-account">
      <div class="tlt-settings-head"><span class="tlt-settings-num">01</span><div><h3>浙大账号</h3><p>研究生教务 · 统一身份认证</p></div></div>
      <div class="tlt-settings-body-inner">
        <div class="tlt-account-card">
          <span class="tlt-avatar">${vault.configured ? "浙" : "未"}</span>
          <div class="tlt-account-info">
            <b class="mono">${esc(vault.configured ? vault.usernameMasked || "已连接" : "未绑定账号")}</b>
            <small>${vault.configured ? `<span class="sync-dot"></span>已连接 · 凭据本机加密` : "导入课表或重新导入时需要登录"}</small>
          </div>
          <div class="tlt-account-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-tt-settings-account-edit>${vault.configured ? "更新" : "绑定账号"}</button>
            ${vault.configured ? `<button type="button" class="btn btn-ghost btn-sm" data-tt-settings-account-clear>清除</button>` : ""}
          </div>
        </div>
        ${
          editing
            ? `<div class="tlt-inline-form">
                <div class="tlt-field">
                  <div class="tlt-field-head"><span class="tlt-label">学号</span></div>
                  <input id="tt-settings-account-id" class="input mono" autocomplete="username" placeholder="输入研究生学号" value="" />
                </div>
                <div class="tlt-field">
                  <div class="tlt-field-head"><span class="tlt-label">统一身份认证密码</span></div>
                  <input id="tt-settings-account-password" class="input mono" type="password" autocomplete="current-password" placeholder="输入密码" value="" />
                </div>
                <div class="tlt-inline-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-tt-settings-account-cancel>取消</button>
                  <button type="button" class="btn btn-primary btn-sm" data-tt-settings-account-save>保存账号</button>
                </div>
              </div>`
            : ""
        }
      </div>
    </section>`;
  };

  const settingsSectionModel = (d) => {
    const { cfg, custom } = d;
    const active = cfg.activeModel || null;
    const statusText = active
      ? `${active.source === "custom" ? "自定义" : "服务端预置"} · ${esc(active.name || active.model || "")}`
      : "未配置模型（只能使用快速模式）";
    return `<section class="tlt-settings-section" id="sec-model">
      <div class="tlt-settings-head"><span class="tlt-settings-num">02</span><div><h3>课表模型（可选）</h3><p>仅用于高级模式校准；开源版默认不带密钥</p></div></div>
      <div class="tlt-settings-body-inner">
        <div class="tlt-model-option is-selected">
          <span class="tlt-radio"></span>
          <span><b>自定义模型</b><small>填写你自己的 OpenAI 兼容或 Anthropic 接口，密钥只保存在本机数据库；不配置也能用快速模式导入。</small></span>
        </div>
        <div class="tlt-model-custom" id="tt-model-custom">
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">Base URL</span></div>
            <input id="tt-model-base" class="input mono" type="url" placeholder="https://api.example.com/v1" value="${esc(custom.baseUrl || "")}" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">模型标识</span></div>
            <input id="tt-model-name" class="input mono" placeholder="例如 deepseek-chat" value="${esc(custom.model || "")}" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">API Key</span><span class="tlt-hint">${custom.hasApiKey ? "已保存，留空保持不变" : "仅保存在本机"}</span></div>
            <input id="tt-model-key" class="input mono" type="password" placeholder="${custom.hasApiKey ? "已保存，留空保持不变" : "sk-…"}" value="" />
          </div>
          <div class="tlt-field">
            <div class="tlt-field-head"><span class="tlt-label">协议</span></div>
            <select id="tt-model-protocol" class="input">
              <option value="openai" ${custom.protocol !== "anthropic" ? "selected" : ""}>OpenAI 兼容</option>
              <option value="anthropic" ${custom.protocol === "anthropic" ? "selected" : ""}>Anthropic</option>
            </select>
          </div>
        </div>
        <p class="tlt-model-status">${ICONS.sparkles}当前生效：${statusText}</p>
        <div class="tlt-inline-actions">
          <button type="button" class="btn btn-primary btn-sm" data-tt-settings-save-model>保存模型</button>
        </div>
      </div>
    </section>`;
  };

  const settingsSectionAppearance = () => `<section class="tlt-settings-section" id="sec-appearance">
      <div class="tlt-settings-head"><span class="tlt-settings-num">03</span><div><h3>界面主题</h3><p>只影响本机浏览器的显示</p></div></div>
      <div class="tlt-settings-body-inner">
        <div class="theme-switcher" role="group" aria-label="界面主题">
          <button type="button" class="theme-btn ${state.theme === "dark" ? "is-active" : ""}" data-theme-value="dark">深色</button>
          <button type="button" class="theme-btn ${state.theme === "light" ? "is-active" : ""}" data-theme-value="light">浅色</button>
        </div>
      </div>
    </section>`;

  const settingsSectionData = () => `<section class="tlt-settings-section" id="sec-data">
      <div class="tlt-settings-head"><span class="tlt-settings-num">04</span><div><h3>数据管理</h3><p>课表、课件与转写均保存在本机</p></div></div>
      <div class="tlt-settings-body-inner">
        <div class="tlt-data-card">
          ${ICONS.file}
          <div><b>${state.courses.length ? `本地数据 · ${state.courses.length} 门课程` : "本地数据 · 暂无课表"}</b><small>清空课表、课件与转写，不会删除浙大账号与模型配置</small></div>
          <button type="button" class="btn btn-secondary btn-sm" data-tt-settings-clear-data ${state.courses.length ? "" : "disabled"}>清空本地数据</button>
        </div>
        <div class="tlt-data-card is-quiet">
          ${ICONS.refresh}
          <div><b>重新运行初始化引导</b><small>不删除数据，仅重新打开连接教务与导入流程。</small></div>
          <button type="button" class="btn btn-secondary btn-sm" data-run-onboarding>重新运行</button>
        </div>
      </div>
    </section>`;

  const settingsSectionAdvanced = (d) => {
    const { syncPolicy } = d;
    return `<section class="tlt-settings-section" id="sec-advanced">
      <div class="tlt-settings-head"><span class="tlt-settings-num">05</span><div><h3>智云后台采集</h3><p>导入后自动采集，并在课后自动增量</p></div></div>
      <div class="tlt-settings-body-inner">
        <label class="tlt-check-row">
          <input type="checkbox" id="zy-auto-enabled" ${syncPolicy.enabled !== false ? "checked" : ""} />
          <span><b>导入后自动采集，并在课后自动增量</b><small>关闭后仍可在单课里手动采集；后台只在本地服务运行时执行。</small></span>
        </label>
        <div class="tlt-advanced-grid">
          <label class="tlt-field">
            <span class="tlt-label">检查间隔</span>
            <select id="zy-auto-interval" class="input">
              ${[30, 60, 120, 240].map((minutes) => `<option value="${minutes}" ${Number(syncPolicy.intervalMinutes) === minutes ? "selected" : ""}>每 ${minutes} 分钟</option>`).join("")}
            </select>
          </label>
          <label class="tlt-check-row" style="margin-top:22px">
            <input type="checkbox" id="zy-auto-quiet" ${syncPolicy.quietHours && syncPolicy.quietHours.enabled !== false ? "checked" : ""} />
            <span><b>夜间静默</b><small>${esc((syncPolicy.quietHours && syncPolicy.quietHours.start) || "23:00")}–${esc((syncPolicy.quietHours && syncPolicy.quietHours.end) || "07:00")}</small></span>
          </label>
        </div>
        <div class="tlt-inline-actions">
          <button type="button" class="btn btn-primary btn-sm" data-zy-save-sync>保存后台设置</button>
        </div>
      </div>
    </section>`;
  };

  const settingsTabs = () => [
    { id: "account", label: "浙大账号", desc: "统一身份认证" },
    { id: "model", label: "课表模型", desc: "高级模式校准" },
    { id: "appearance", label: "外观", desc: "深色 / 浅色" },
    { id: "data", label: "数据", desc: "本机存储" },
    { id: "advanced", label: "后台采集", desc: "智云自动同步" }
  ];

  const settingsTabId = () => {
    const aliased = state.settingsTab === "models" ? "model" : state.settingsTab === "storage" ? "data" : state.settingsTab;
    return settingsTabs().some((tab) => tab.id === aliased) ? aliased : "account";
  };

  const renderSettingsPage = () => {
    const d = settingsData();
    const active = settingsTabId();
    const sections = {
      account: settingsSectionAccount(d),
      model: settingsSectionModel(d),
      appearance: settingsSectionAppearance(),
      data: settingsSectionData(d),
      advanced: settingsSectionAdvanced(d)
    };
    return `<div class="settings-page">
      <div class="page-header">
        <div>
          <h1 class="page-title">设置</h1>
          <p class="page-subtitle">浙大账号、课表校准模型、外观、本机数据与智云后台采集。改动只影响本机。</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-nav="timetable">${ICONS.arrowLeft} 返回课表</button>
      </div>
      <div class="settings-layout">
        <nav class="settings-nav" aria-label="设置分区">
          ${settingsTabs()
            .map(
              (tab) => `<button type="button" class="settings-nav-item ${tab.id === active ? "is-active" : ""}" data-settings-tab="${tab.id}">
                <b>${esc(tab.label)}</b>
                <small>${esc(tab.desc)}</small>
              </button>`
            )
            .join("")}
        </nav>
        <div class="settings-panel">${sections[active] || sections.account}</div>
      </div>
    </div>`;
  };

  const refreshSettingsSurface = () => {
    if (state.view === "settings") renderAll({ keepScroll: true });
  };

  const saveTimetableAccount = async () => {
    const idEl = document.getElementById("tt-settings-account-id");
    const passwordEl = document.getElementById("tt-settings-account-password");
    const username = idEl ? idEl.value.trim() : "";
    const password = passwordEl ? passwordEl.value : "";
    if (!username || !password) {
      toast("请完整填写学号与密码", "warn");
      return;
    }
    try {
      const data = await api("/api/zju/credentials", {
        method: "PUT",
        body: { username, password, identityType: "yjsy" }
      });
      state.vault = data.vault || state.vault;
      state.settings = data.settings || state.settings;
      state.timetable.settingsEditingAccount = false;
      toast("浙大账号已加密保存", "success");
      renderTopbar();
      refreshSettingsSurface();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const clearTimetableAccount = async () => {
    if (!window.confirm("确定清除本机保存的浙大账号吗？已同步的课表与课程资料不会被删除。")) return;
    try {
      const data = await api("/api/zju/credentials", { method: "DELETE" });
      state.vault = data.vault || { configured: false };
      state.timetable.settingsEditingAccount = false;
      toast("账号凭据已清除", "success");
      renderTopbar();
      refreshSettingsSurface();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveTimetableModel = async () => {
    const value = (id) => {
      const el = document.getElementById(id);
      return el ? el.value : "";
    };
    const baseUrl = value("tt-model-base").trim();
    const model = value("tt-model-name").trim();
    const apiKey = value("tt-model-key");
    const protocol = value("tt-model-protocol") || "openai";
    if (!baseUrl || !model) {
      toast("请填写 Base URL 与模型标识", "warn");
      return;
    }
    try {
      const data = await api("/api/timetable/model", {
        method: "PUT",
        body: { mode: "custom", baseUrl, model, protocol, apiKey, name: model }
      });
      state.timetable.config = data.timetable || state.timetable.config;
      await loadBootstrap();
      renderTopbar();
      refreshSettingsSurface();
      toast("自定义模型已保存，仅在本机生效", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveZhiyunSyncSettings = async () => {
    const enabled = Boolean((document.getElementById("zy-auto-enabled") || {}).checked);
    const intervalMinutes = Number((document.getElementById("zy-auto-interval") || {}).value) || 60;
    const quiet = Boolean((document.getElementById("zy-auto-quiet") || {}).checked);
    const current = state.settings.zhiyunAutoSync || {};
    const quietHours = current.quietHours || { start: "23:00", end: "07:00" };
    const patch = {
      enabled,
      intervalMinutes,
      quietHours: { ...quietHours, enabled: quiet }
    };
    try {
      const data = await api("/api/settings", {
        method: "PUT",
        body: { zhiyunAutoSync: patch }
      });
      state.settings = data.settings || { ...state.settings, zhiyunAutoSync: patch };
      if (state.zhiyun.sync) state.zhiyun.sync.policy = patch;
      refreshSettingsSurface();
      toast(enabled ? "后台自动采集已开启" : "后台自动采集已关闭", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const clearLocalData = async () => {
    if (!window.confirm("确定清空本地课表、课件与转写吗？此操作不可撤销；浙大账号与模型配置会保留。")) return;
    try {
      const data = await api("/api/local-data/clear", { method: "POST", body: {} });
      state.courses = [];
      state.details.clear();
      state.assignments = [];
      state.activeCourseId = "";
      state.activeLessonId = "";
      state.lessonData = null;
      state.timetable.week = null;
      state.timetable.importing = false;
      state.timetable.error = "";
      state.timetable.form.password = "";
      clearTimetableProgressTimer();
      await loadBootstrap();
      closeAllModals();
      navigateTo("timetable");
      toast(`本地数据已清空${data && data.counts ? ` · 当前 ${data.counts.courses} 门课程` : ""}`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };


  /* ========================================================================
     Navigation & full render
     ======================================================================== */
  const onboardingActive = () =>
    state.booted &&
    !state.forceOnboarding &&
    state.courses.length === 0 &&
    !importedTimetable();

  const renderOnboardingPage = () => {
    const forced = Boolean(state.forceOnboarding);
    return `<div class="onboard-shell">
      <header class="onboard-head">
        <div class="onboard-brand">
          <span class="brand-mark" aria-hidden="true">${ICONS.book}</span>
          <div>
            <b>求是学伴</b>
            <small>本地个人学习工作台 · 首次使用引导</small>
          </div>
        </div>
        ${forced ? `<button type="button" class="btn btn-ghost btn-sm" data-exit-onboarding>退出引导</button>` : ""}
      </header>
      ${renderTimetableEmpty()}
      <div class="onboard-alt">
        <span>暂时没有浙大账号？</span>
        <button type="button" class="btn btn-ghost btn-sm" data-demo-seed>载入虚构示例体验</button>
        <span>示例数据完全虚构，可随时在设置中清除。</span>
      </div>
    </div>`;
  };

  const renderWorkspace = (options = {}) => {
    const workspace = document.getElementById("workspace");
    if (!workspace) return;
    const previousScroll = workspace.scrollTop;
    let html = "";
    if (!state.booted && state.bootError) {
      html = `<div class="card empty-state">
        <span class="empty-icon">${ICONS.alert}</span>
        <strong>无法连接本地服务</strong>
        <span>${esc(state.bootError)}</span>
        <button type="button" class="btn btn-primary btn-sm" data-retry-boot>重试连接</button>
      </div>`;
    } else if (!state.booted) {
      html = `<div class="empty-state" style="padding:80px 20px"><span class="spinner spinner-lg"></span><span>正在读取本机数据…</span></div>`;
    } else if (onboardingActive() || state.forceOnboarding) html = renderOnboardingPage();
    else if (state.view === "timetable" || state.view === "schedule") html = renderTimetable();
    else if (state.view === "courses") html = renderCourses();
    else if (state.view === "course-detail") html = renderCourseDetail();
    else if (state.view === "lesson-studio") html = state.lessonLoading ? `<div class="empty-state" style="padding:80px"><span class="spinner spinner-lg"></span><span>正在读取课次…</span></div>` : renderLessonStudio();
    else if (state.view === "settings") html = renderSettingsPage();
    else html = renderTimetable();

    workspace.innerHTML = html;
    if (options.resetScroll) workspace.scrollTop = 0;
    else if (options.keepScroll) workspace.scrollTop = previousScroll;
  };

  const centerTimetableWeek = () => {
    const host = document.querySelector(".tlt-weeks");
    if (!host) return;
    const active = host.querySelector(".tlt-week-dot.is-active");
    if (!active) return;
    if (host.scrollWidth <= host.clientWidth + 2) return;
    host.scrollLeft = Math.max(0, active.offsetLeft - host.clientWidth / 2 + active.offsetWidth / 2);
  };

  const renderAll = (options = {}) => {
    const onboarding = onboardingActive() || state.forceOnboarding;
    document.body.classList.toggle("is-onboarding", onboarding);
    renderSidebar();
    renderTopbar();
    const viewChanged = state.lastRenderedView !== `${state.view}:${state.activeCourseId}:${state.activeLessonId}`;
    renderWorkspace({ ...options, resetScroll: options.resetScroll !== undefined ? options.resetScroll : viewChanged });
    state.lastRenderedView = `${state.view}:${state.activeCourseId}:${state.activeLessonId}`;
    requestAnimationFrame(centerTimetableWeek);
  };

  const navigateTo = (view, options = {}) => {
    if (options.courseId !== undefined) state.activeCourseId = options.courseId;
    if (options.courseTab) state.courseTab = options.courseTab;
    if (options.lessonId) state.activeLessonId = options.lessonId;
    if (options.settingsTab) state.settingsTab = options.settingsTab;
    state.view = view;
    state.mobileMenuOpen = false;
    state.activeSlidePage = null;
    state.expandedAsr = new Set();
    if (view === "lesson-studio" && !state.activeLessonId) state.activeLessonId = "";
    syncHash();
    renderAll({ resetScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
    if (view === "copilot" && !state.copilot.loaded) {
      loadCopilotHistory().then(() => {
        if (state.view === "copilot") renderAll({ keepScroll: true });
      });
    }
  };

  const openCourse = async (courseId) => {
    if (!courseId) return;
    state.activeCourseId = courseId;
    state.courseTab = state.courseTab && ["lessons", "assignments", "materials", "rules"].includes(state.courseTab)
      ? state.courseTab
      : "lessons";
    if (!state.applyingHash) state.courseTab = "lessons";
    state.view = "course-detail";
    syncHash();
    renderAll({ resetScroll: true });
    try {
      await ensureCourse(courseId);
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const openLessonStudio = async (courseId, lessonId) => {
    if (!courseId && !lessonId) return;
    state.activeCourseId = courseId || state.activeCourseId;
    state.activeLessonId = lessonId || "";
    state.view = "lesson-studio";
    state.lessonLoading = true;
    state.activeSlidePage = null;
    state.expandedAsr = new Set();
    state.slideSearch = "";
    state.slideOnlyKey = false;
    state.slideVisibleLimit = 40;
    syncHash();
    renderAll({ resetScroll: true });
    try {
      if (state.activeCourseId) await ensureCourse(state.activeCourseId);
      const targetLessonId =
        state.activeLessonId ||
        (defaultLessonFor(state.details.get(state.activeCourseId)) || {}).id ||
        "";
      if (!targetLessonId) {
        state.lessonLoading = false;
        renderAll({ keepScroll: true });
        return;
      }
      const data = await api(`/api/lessons/${encodeURIComponent(targetLessonId)}`);
      state.lessonData = { course: data.course, lesson: data.lesson, assignments: asArray(data.assignments), materials: asArray(data.materials) };
      state.activeLessonId = data.lesson && data.lesson.id ? data.lesson.id : targetLessonId;
      if (data.course && data.course.id) state.activeCourseId = data.course.id;
      syncHash();
      state.noteStyle = ["detailed", "exam", "outline"].includes(state.noteStyle) ? state.noteStyle : "detailed";
    } catch (err) {
      toast(err.message, "error");
      state.lessonData = null;
    } finally {
      state.lessonLoading = false;
      renderAll({ keepScroll: true });
    }
  };

  /* ========================================================================
     Zhiyun actions
     ======================================================================== */
  const upsertZhiyunJob = (job) => {
    if (!job || !job.id) return;
    state.zhiyun.jobs = [
      job,
      ...asArray(state.zhiyun.jobs).filter((item) => item.id !== job.id)
    ];
  };

  const stopZhiyunPolling = () => {
    if (state.zhiyun.polling) {
      clearTimeout(state.zhiyun.polling);
      state.zhiyun.polling = null;
    }
    state.zhiyun.activeJobId = "";
  };

  const refreshAfterZhiyunJob = async (courseId, job) => {
    try {
      await loadZhiyunOverview();
      await refreshCourses();
      if (state.details.has(courseId)) await loadCourseDetail(courseId, { force: true });
      if (state.view === "lesson-studio" && state.activeCourseId === courseId) {
        await openLessonStudio(courseId, state.activeLessonId);
      } else {
        renderAll({ keepScroll: true });
      }
    } catch (err) {
      toast(err.message, "error");
    }
    if (job.status === "failed") {
      toast(job.error || "智云采集失败，请重试。", "error");
    } else if (job.status === "partial") {
      toast(`已采集 ${job.collected || job.done || 0} 讲，部分讲次失败，可重试。`, "warn");
    } else {
      toast(`课表资料已更新：${job.collected || job.done || 0} 讲。`, "success");
    }
  };

  const pollZhiyunJob = (jobId) => {
    stopZhiyunPolling();
    state.zhiyun.activeJobId = jobId;
    const tick = async () => {
      if (state.zhiyun.activeJobId !== jobId) return;
      try {
        const data = await api(`/api/zhiyun/jobs/${encodeURIComponent(jobId)}`);
        const job = data.job;
        if (!job) throw new Error("采集任务不存在");
        upsertZhiyunJob(job);
        if (["success", "partial", "failed"].includes(job.status)) {
          stopZhiyunPolling();
          await refreshAfterZhiyunJob(job.courseId, job);
          return;
        }
        if (state.view === "course-detail" && state.activeCourseId === job.courseId) {
          renderAll({ keepScroll: true });
        }
        state.zhiyun.polling = setTimeout(tick, 900);
      } catch (err) {
        stopZhiyunPolling();
        toast(err.message, "error");
      }
    };
    state.zhiyun.polling = setTimeout(tick, 500);
  };

  const resumeZhiyunPolling = () => {
    const job = asArray(state.zhiyun.jobs).find((item) => ["queued", "running"].includes(item.status));
    if (job) pollZhiyunJob(job.id);
  };

  const startZhiyunAutoPolling = () => {
    if (state.zhiyun.syncTimer) return;
    state.zhiyun.syncTimer = setInterval(async () => {
      try {
        const data = await api("/api/zhiyun/sync/status");
        const before = JSON.stringify(state.zhiyun.sync && state.zhiyun.sync.states);
        state.zhiyun.sync = data || state.zhiyun.sync;
        const states = asArray(data && data.states);
        const active = states.some((item) => ["queued", "running"].includes(item.status));
        const after = JSON.stringify(state.zhiyun.sync && state.zhiyun.sync.states);
        if (active || before !== after) {
          await loadZhiyunOverview();
          const job = asArray(state.zhiyun.jobs).find((item) =>
            ["queued", "running"].includes(item.status)
          );
          if (job && !state.zhiyun.activeJobId) pollZhiyunJob(job.id);
        }
        if (before !== after && ["courses", "course-detail"].includes(state.view)) {
          renderAll({ keepScroll: true });
        }
      } catch {
        /* 后台状态轮询失败不打扰用户；下一次继续 */
      }
    }, 8000);
    if (typeof state.zhiyun.syncTimer.unref === "function") state.zhiyun.syncTimer.unref();
  };

  const discoverZhiyun = async (courseId, { allowAuto = false } = {}) => {
    if (!courseId || state.zhiyun.busy) return;
    state.zhiyun.busy = true;
    openModal(`<div class="modal-card zy-modal"><div class="modal-body"><div class="empty-state" style="padding:48px 10px"><span class="spinner spinner-lg"></span><strong>正在读取智云课堂…</strong><span>会按课程名、教师、学期与上课时间匹配，不会改动课表。</span></div></div></div>`, { noFocus: true });
    try {
      const data = await api("/api/zhiyun/discover", {
        method: "POST",
        body: { courseId }
      });
      if (!asArray(data.candidates).length) {
        closeAllModals();
        toast("没有找到匹配的智云课堂，请确认课程名/教师或稍后重试。", "warn");
        return;
      }
      if (allowAuto && data.autoBindable && data.recommendedId) {
        const candidate = asArray(data.candidates).find(
          (item) => String(item.zhiyunCourseId) === String(data.recommendedId)
        );
        if (candidate) {
          await api("/api/zhiyun/bind", {
            method: "POST",
            body: {
              courseId,
              zhiyunCourseId: candidate.zhiyunCourseId,
              title: candidate.title,
              teacher: candidate.teacher,
              confidence: candidate.score
            }
          });
          closeAllModals();
          await loadZhiyunOverview();
          if (state.details.has(courseId)) await loadCourseDetail(courseId, { force: true });
          renderAll({ keepScroll: true });
          toast(`已自动匹配智云课堂：${candidate.teacher || "教师未记录"}`, "success");
          return;
        }
      }
      openZhiyunCandidates(courseId, data);
    } catch (err) {
      closeAllModals();
      toast(err.message, "error");
    } finally {
      state.zhiyun.busy = false;
    }
  };

  const bindSelectedZhiyun = async () => {
    const courseId = state.zhiyun.candidateCourseId;
    const selected = document.querySelector('input[name="zy-candidate"]:checked');
    if (!courseId || !selected) {
      toast("请选择一个课堂", "warn");
      return;
    }
    const candidate = asArray(state.zhiyun.candidates).find(
      (item) => String(item.zhiyunCourseId) === String(selected.value)
    );
    if (!candidate) return;
    try {
      await api("/api/zhiyun/bind", {
        method: "POST",
        body: {
          courseId,
          zhiyunCourseId: candidate.zhiyunCourseId,
          title: candidate.title,
          teacher: candidate.teacher,
          confidence: candidate.score
        }
      });
      closeAllModals();
      await loadZhiyunOverview();
      if (state.details.has(courseId)) await loadCourseDetail(courseId, { force: true });
      renderAll({ keepScroll: true });
      toast(`已确认智云课堂：${candidate.teacher || "教师未记录"}`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const startZhiyunCollection = async (courseId) => {
    if (!courseId || state.zhiyun.busy) return;
    state.zhiyun.busy = true;
    try {
      const data = await api("/api/zhiyun/collect", {
        method: "POST",
        body: { courseId, mode: "update" }
      });
      if (!data.ok) {
        if (asArray(data.candidates).length) {
          openZhiyunCandidates(courseId, data);
          toast("先确认哪个课堂是你上的，再开始采集。", "info");
        } else {
          toast("没有找到匹配的智云课堂，请确认账号与课程信息。", "warn");
        }
        return;
      }
      if (data.binding) {
        state.zhiyun.bindings = [
          data.binding,
          ...asArray(state.zhiyun.bindings).filter((item) => item.courseId !== courseId)
        ];
      }
      if (data.job) {
        upsertZhiyunJob(data.job);
        if (data.autoBound) toast("已自动匹配智云课堂，正在采集…", "success");
        else toast("已开始采集，可离开本页。", "success");
        pollZhiyunJob(data.job.id);
        renderAll({ keepScroll: true });
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      state.zhiyun.busy = false;
    }
  };

  const renderZhiyunSearchModal = () => {
    const results = asArray(state.zhiyun.searchResults);
    const rows = state.zhiyun.searchLoading
      ? `<div class="empty-state" style="padding:34px 10px"><span class="spinner spinner-lg"></span><strong>正在检索课堂原话…</strong></div>`
      : state.zhiyun.searchError
        ? `<div class="empty-state" style="padding:28px 10px"><strong>检索失败</strong><span>${esc(state.zhiyun.searchError)}</span></div>`
        : state.zhiyun.searchQuery && !results.length
          ? `<div class="empty-state" style="padding:28px 10px"><strong>没有找到匹配的原话</strong><span>换一个关键词，或试试老师常说的术语。</span></div>`
          : results.length
            ? `<div class="zy-search-results">${results
                .map(
                  (item) => `<button type="button" class="zy-search-result" data-zy-open-result data-lesson-id="${esc(item.lessonId || "")}" data-page="${esc(item.page ?? "")}" data-time="${esc(item.timestampSec ?? "")}">
                    <span class="zy-search-result-top"><strong>${esc(item.lessonTitle || "课次")}</strong><span>${item.page ? `P.${esc(String(item.page))}` : ""}${item.timestampSec !== null && item.timestampSec !== undefined ? ` · ${esc(fmtDuration(item.timestampSec))}` : ""}</span></span>
                    <span class="zy-search-result-body">${esc(item.snippet || item.body || "")}</span>
                  </button>`
                )
                .join("")}</div>`
            : `<div class="empty-state" style="padding:28px 10px"><strong>搜索课堂原话</strong><span>输入老师说过的一句话、术语或页码，结果会定位到讲次、页码和时间点。</span></div>`;
    openModal(`<div class="modal-card zy-modal zy-search-modal">
      <div class="modal-header">
        <div><div class="modal-kicker">原话检索</div><h2 class="modal-title">检索这门课</h2><p class="modal-subtitle">搜 PPT 原文与课堂原始转写；结果可直接回到对应页面。</p></div>
        <button type="button" class="icon-btn" data-close-modal aria-label="关闭">${ICONS.close}</button>
      </div>
      <div class="modal-body">
        <form id="zhiyun-search-form" class="zy-search-form">
          <div class="search-box">${ICONS.search}<input class="input" id="zhiyun-search-input" data-autofocus placeholder="例如：范围基准、老师说过的那句话…" value="${esc(state.zhiyun.searchQuery || "")}" /></div>
          <button type="submit" class="btn btn-primary btn-sm" ${state.zhiyun.searchLoading ? "disabled" : ""}>检索</button>
        </form>
        ${rows}
      </div>
    </div>`);
  };

  const openZhiyunSearch = () => {
    state.zhiyun.searchQuery = "";
    state.zhiyun.searchResults = [];
    state.zhiyun.searchError = "";
    state.zhiyun.searchLoading = false;
    renderZhiyunSearchModal();
  };

  const runZhiyunSearch = async (query) => {
    const courseId = state.activeCourseId;
    const q = String(query || "").trim();
    if (!courseId || !q) return;
    state.zhiyun.searchQuery = q;
    state.zhiyun.searchLoading = true;
    state.zhiyun.searchError = "";
    renderZhiyunSearchModal();
    try {
      const data = await api(
        `/api/zhiyun/search?courseId=${encodeURIComponent(courseId)}&q=${encodeURIComponent(q)}&limit=30`
      );
      state.zhiyun.searchResults = asArray(data.results);
    } catch (err) {
      state.zhiyun.searchError = err.message;
      state.zhiyun.searchResults = [];
    } finally {
      state.zhiyun.searchLoading = false;
      renderZhiyunSearchModal();
    }
  };

  const openZhiyunSearchResult = async (button) => {
    const lessonId = button.dataset.lessonId;
    if (!lessonId) return;
    const page = Number(button.dataset.page) || 0;
    const time = Number(button.dataset.time);
    closeAllModals();
    await openLessonStudio(state.activeCourseId, lessonId);
    let targetPage = page;
    if (!targetPage && Number.isFinite(time)) {
      const slides = asArray(pick(state.lessonData && state.lessonData.lesson, "slides"));
      const matched = slides.find((slide) => {
        const start = Number(pick(slide, "createdSec", "created_sec")) || 0;
        const end = Number(pick(slide, "endSec", "end_sec")) || Number.POSITIVE_INFINITY;
        return time >= start && time <= end;
      });
      targetPage = matched ? Number(pick(matched, "page")) : 0;
    }
    if (targetPage) {
      state.activeSlidePage = targetPage;
      state.slideVisibleLimit = Math.max(40, targetPage + 5);
      renderAll({ keepScroll: true });
      requestAnimationFrame(() => {
        const card = document.getElementById(`slide-card-${targetPage}`);
        if (card) card.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    }
  };

  const openZhiyunAnnotation = (page) => {
    const lesson = state.lessonData && state.lessonData.lesson;
    if (!lesson) return;
    const notes = pick(lesson, "notes") || {};
    const manual = pick(notes, "manual") || {};
    const pageNum = Number(page) || 0;
    const existing =
      pageNum > 0
        ? asArray(pick(manual, "pageNotes")).find((item) => Number(item.page) === pageNum)
        : null;
    const value = pageNum > 0 ? (existing && existing.text) || "" : asText(pick(manual, "lectureNote"));
    openModal(`<div class="modal-card zy-modal">
      <div class="modal-header"><div><div class="modal-kicker">我的批注</div><h2 class="modal-title">${pageNum > 0 ? `第 ${pageNum} 页` : "本讲"}补充</h2><p class="modal-subtitle">只保存在本机；重新采集不会覆盖。</p></div><button type="button" class="icon-btn" data-close-modal aria-label="关闭">${ICONS.close}</button></div>
      <div class="modal-body">
        <form id="zhiyun-annotation-form" data-page="${pageNum}">
          <textarea class="input" id="zhiyun-annotation-text" data-autofocus rows="6" placeholder="写下你的理解、考点或老师补充…">${esc(value)}</textarea>
          <input type="hidden" id="zhiyun-annotation-lesson" value="${esc(lesson.id)}" />
        </form>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-ghost" data-close-modal>取消</button><button type="submit" form="zhiyun-annotation-form" class="btn btn-primary">保存批注</button></div>
    </div>`);
  };

  const saveZhiyunAnnotation = async (form) => {
    const lessonId = (document.getElementById("zhiyun-annotation-lesson") || {}).value || "";
    const page = Number(form.dataset.page) || 0;
    const bodyText = (document.getElementById("zhiyun-annotation-text") || {}).value || "";
    if (!lessonId) return;
    try {
      const data = await api(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
        method: "POST",
        body: { page, text: bodyText }
      });
      if (state.lessonData && state.lessonData.lesson) state.lessonData.lesson = data.lesson;
      closeAllModals();
      renderAll({ keepScroll: true });
      toast("批注已保存", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const exportCourseMarkdown = async (courseId) => {
    try {
      const data = await api(`/api/courses/${encodeURIComponent(courseId)}/markdown`);
      downloadText(data.filename, data.markdown, "text/markdown;charset=utf-8");
      toast("Markdown 已开始下载", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const openObsidianExport = (courseId) => {
    state.zhiyun.exportDir = state.settings.obsidianDir || "";
    openModal(`<div class="modal-card zy-modal">
      <div class="modal-header"><div><div class="modal-kicker">导出</div><h2 class="modal-title">导出到 Obsidian</h2><p class="modal-subtitle">生成课程索引与逐讲 Markdown；不覆盖你手写的同名文件。</p></div><button type="button" class="icon-btn" data-close-modal aria-label="关闭">${ICONS.close}</button></div>
      <div class="modal-body">
        <form id="zhiyun-obsidian-form" data-course="${esc(courseId)}">
          <label class="field-label" for="zhiyun-obsidian-dir">Obsidian 库目录</label>
          <input class="input mono" id="zhiyun-obsidian-dir" data-autofocus placeholder="/Users/you/Documents/Obsidian/Study-Vault" value="${esc(state.zhiyun.exportDir)}" />
        </form>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-ghost" data-close-modal>取消</button><button type="submit" form="zhiyun-obsidian-form" class="btn btn-primary">导出</button></div>
    </div>`);
  };

  const saveObsidianExport = async (form) => {
    const courseId = form.dataset.course;
    const vaultDir = ((document.getElementById("zhiyun-obsidian-dir") || {}).value || "").trim();
    if (!vaultDir) {
      toast("请填写 Obsidian 库目录", "warn");
      return;
    }
    try {
      state.zhiyun.exportBusy = true;
      const data = await api("/api/export/obsidian", {
        method: "POST",
        body: { vaultDir, courseIds: [courseId] }
      });
      state.settings.obsidianDir = data.vaultDir || vaultDir;
      try {
        await api("/api/settings", { method: "PUT", body: { obsidianDir: state.settings.obsidianDir } });
      } catch {
        /* 保存目录失败不影响本次导出 */
      }
      state.zhiyun.exportBusy = false;
      closeAllModals();
      toast(`已导出 ${asArray(data.filesWritten).length} 个文件到 Obsidian`, "success");
    } catch (err) {
      state.zhiyun.exportBusy = false;
      toast(err.message, "error");
    }
  };

  /* ========================================================================
     Settings actions
     ======================================================================== */
  const patchSettings = async (patch, options = {}) => {
    try {
      const data = await api("/api/settings", { method: "PUT", body: patch });
      state.settings = data.settings || { ...state.settings, ...patch };
      if (options.toast !== false) toast("设置已保存", "success");
      renderTopbar();
      return state.settings;
    } catch (err) {
      toast(err.message, "error");
      throw err;
    }
  };

  const readSourceSwitches = () => {
    const sources = { ...(state.settings.sources || {}) };
    document.querySelectorAll("[data-toggle-source]").forEach((input) => {
      sources[input.dataset.toggleSource] = input.checked;
    });
    return sources;
  };

  const saveCredentials = async () => {
    const studentIdEl = document.getElementById("set-student-id");
    const passwordEl = document.getElementById("set-password");
    const username = studentIdEl ? studentIdEl.value.trim() : "";
    const password = passwordEl ? passwordEl.value : "";
    if (!username || !password) {
      toast("请填写学号与密码", "warn");
      return;
    }
    try {
      const data = await api("/api/zju/credentials", {
        method: "PUT",
        body: { username, password, identityType: "yjsy" }
      });
      state.vault = data.vault || state.vault;
      state.settings = data.settings || state.settings;
      state.accountDraft = { studentId: "", password: "" };
      toast("凭据已加密保存到本机", "success");
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const testConnection = async () => {
    const studentIdEl = document.getElementById("set-student-id");
    const passwordEl = document.getElementById("set-password");
    const username = studentIdEl ? studentIdEl.value.trim() : "";
    const password = passwordEl ? passwordEl.value : "";
    const creds = { identityType: "yjsy" };
    if (username) creds.username = username;
    if (password) creds.password = password;
    if (!username && !password && !state.vault.configured) {
      toast("请先填写学号与密码，或保存凭据后再测试", "warn");
      return;
    }
    try {
      toast("正在测试浙大统一身份认证登录…", "info");
      const data = await api("/api/zju/test", { method: "POST", body: creds });
      if (data.status === "challenge_required" || data.captchaImageBase64) {
        openCaptcha("test", { ...data, creds });
        return;
      }
      state.zjuTestResult = {
        ok: Boolean(data.ok),
        message: data.message || (data.ok ? "登录成功" : "登录失败"),
        testedAt: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
      };
      if (data.ok) toast(data.message || "登录成功", "success");
      else toast(data.message || "登录失败，请检查学号与密码", "error");
      renderAll({ keepScroll: true });
    } catch (err) {
      state.zjuTestResult = {
        ok: false,
        message: err.message || "登录测试失败",
        testedAt: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
      };
      toast(err.message, "error");
      renderAll({ keepScroll: true });
    }
  };

  const clearCredentials = async () => {
    if (!window.confirm("确定清除本机保存的浙大账号凭据吗？已同步的课程与笔记不会被删除。")) return;
    try {
      const data = await api("/api/zju/credentials", { method: "DELETE" });
      state.vault = data.vault || { configured: false };
      state.zjuTestResult = null;
      toast("凭据已清除", "success");
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveBindings = async () => {
    const selected = { align: "", copilot: "", vision: "" };
    document.querySelectorAll("[data-bind-role]").forEach((select) => {
      selected[select.dataset.bindRole] = select.value;
    });
    try {
      const data = await api("/api/models/bindings", { method: "PUT", body: selected });
      state.bindings = data.bindings || selected;
      toast("场景绑定已保存", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const toggleParser = async (parserId, enabled) => {
    const parser = state.parsers.find((item) => item.id === parserId);
    if (!parser) return;
    try {
      const data = await api("/api/parsers", {
        method: "POST",
        body: {
          id: parser.id,
          type: parser.type,
          name: parser.name,
          enabled,
          priority: parser.priority,
          extensions: asArray(parser.extensions),
          config: parser.config || {}
        }
      });
      state.parsers = asArray(data.parsers);
      toast(`${parser.name || parser.id} 已${enabled ? "启用" : "停用"}`, "success");
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
      renderAll({ keepScroll: true });
    }
  };

  const saveParserUrl = async (parserId) => {
    const parser = state.parsers.find((item) => item.id === parserId);
    if (!parser) return;
    const input = document.querySelector(`[data-parser-url="${parserId}"]`);
    const url = input ? input.value.trim() : "";
    try {
      const data = await api("/api/parsers", {
        method: "POST",
        body: {
          id: parser.id,
          type: parser.type,
          name: parser.name,
          enabled: parser.enabled,
          priority: parser.priority,
          extensions: asArray(parser.extensions),
          config: { ...(parser.config || {}), url }
        }
      });
      state.parsers = asArray(data.parsers);
      toast("解析器配置已保存", "success");
      renderAll({ keepScroll: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveStorageSettings = async () => {
    const dirEl = document.getElementById("set-obsidian-dir");
    const styleEl = document.getElementById("set-default-template");
    const syncEl = document.getElementById("toggle-obsidian-sync");
    const patch = {
      obsidianDir: dirEl ? dirEl.value.trim() : state.settings.obsidianDir,
      obsidianSync: syncEl ? syncEl.checked : Boolean(state.settings.obsidianSync),
      defaultNoteStyle: styleEl ? styleEl.value : state.settings.defaultNoteStyle
    };
    try {
      await patchSettings(patch);
      state.noteStyle = patch.defaultNoteStyle;
      renderAll({ keepScroll: true });
    } catch (_) {
      /* toast already shown */
    }
  };

  const exportObsidian = async () => {
    const dirEl = document.getElementById("set-obsidian-dir");
    const vaultDir = dirEl ? dirEl.value.trim() : state.settings.obsidianDir || "";
    if (!vaultDir) {
      toast("请先填写 Obsidian Vault 目录", "warn");
      return;
    }
    try {
      toast("正在写入 Obsidian Vault…", "info");
      const data = await api("/api/export/obsidian", { method: "POST", body: { vaultDir } });
      toast(`已写入 ${data.filesWritten || 0} 个 Markdown 文件到 ${data.vaultDir || vaultDir}`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  /* ========================================================================
     Global event wiring
     ======================================================================== */
  const bindEvents = () => {
    const sidebar = document.getElementById("sidebar");
    const collapseBtn = document.getElementById("sidebar-collapse-btn");
    if (collapseBtn) {
      collapseBtn.addEventListener("click", () => {
        state.sidebarCollapsed = !state.sidebarCollapsed;
        renderSidebar();
      });
    }
    const brand = document.getElementById("brand-home-btn");
    if (brand) brand.addEventListener("click", () => navigateTo("timetable"));
    for (const id of ["command-trigger", "command-open-btn"]) {
      const trigger = document.getElementById(id);
      if (trigger) trigger.addEventListener("click", () => openCommandPalette());
    }
    const mobileBtn = document.getElementById("mobile-menu-btn");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (mobileBtn) {
      mobileBtn.addEventListener("click", () => {
        state.mobileMenuOpen = !state.mobileMenuOpen;
        renderSidebar();
      });
    }
    if (backdrop) {
      backdrop.addEventListener("click", () => {
        state.mobileMenuOpen = false;
        renderSidebar();
      });
    }
    window.addEventListener("resize", () => {
      requestAnimationFrame(centerTimetableWeek);
    });
    const drawerClose = document.getElementById("drawer-close-btn");
    if (drawerClose) drawerClose.addEventListener("click", closeEvidence);
    const drawerBackdrop = document.getElementById("evidence-drawer-backdrop");
    if (drawerBackdrop) drawerBackdrop.addEventListener("click", closeEvidence);

    const syncBtn = document.getElementById("sync-now-btn");
    if (syncBtn) {
      syncBtn.addEventListener("click", () => {
        if (!state.vault.configured) {
          toast("请先在「同步与设置」中填写并保存浙大账号", "warn");
          navigateTo("settings");
          return;
        }
        startSync();
      });
    }

    const demoClear = document.getElementById("demo-clear-btn");
    if (demoClear) demoClear.addEventListener("click", clearDemo);

    const reopen = document.getElementById("reopen-onboarding-btn");
    if (reopen) {
      reopen.addEventListener("click", () => {
        state.onboarding.open = true;
        state.onboarding.step = 1;
        state.onboarding.status = "";
        state.onboarding.identityType = state.settings.identityType === "zdbk" ? "zdbk" : "yjsy";
        state.onboarding.draft = null;
        renderOnboarding();
      });
    }

    document.addEventListener("click", async (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const closest = (selector) => target.closest(selector);

      if (target.id === "command-root") {
        closeCommandPalette();
        return;
      }
      const commandItem = closest("[data-command-item]");
      if (commandItem) {
        executeCommandItem(commandItem.dataset.commandItem || "");
        return;
      }

      if (target.id === "modal-root") {
        closeModal(false);
        return;
      }
      if (target.id === "nested-modal-root") {
        closeModal(true);
        return;
      }
      if (closest("[data-close-modal]") && !closest("[data-close-onboarding]")) {
        closeModal(Boolean(closest("[data-close-modal]").dataset.closeModal === "nested"));
        return;
      }
      if (closest("[data-close-onboarding]")) {
        state.onboarding.open = false;
        closeModal(false);
        return;
      }
      if (closest("[data-close-captcha]")) {
        closeCaptcha();
        return;
      }
      if (closest("[data-theme-quick]")) {
        applyTheme(state.theme === "dark" ? "light" : "dark");
        return;
      }
      if (closest("[data-open-settings]")) {
        openSettingsModal();
        return;
      }
      if (closest("[data-tt-toggle-password]")) {
        captureTimetableForm();
        state.timetable.showPassword = !state.timetable.showPassword;
        renderAll({ keepScroll: true });
        return;
      }
      const importModeBtn = closest("[data-tt-import-mode]");
      if (importModeBtn) {
        captureTimetableForm();
        const nextMode = importModeBtn.dataset.ttImportMode === "advanced" ? "advanced" : "fast";
        if (nextMode === "advanced" && !timetableConfig().advancedAvailable) {
          toast("高级模式需要先配置模型；可以现在配置，也可以继续用快速模式", "warn");
          openModelSetupModal();
          return;
        }
        state.timetable.mode = nextMode;
        state.timetable.error = "";
        renderAll({ keepScroll: true });
        return;
      }
      const weekBtn = closest("[data-tt-week]");
      if (weekBtn) {
        state.timetable.week = Number(weekBtn.dataset.ttWeek) || 1;
        renderAll({ keepScroll: true });
        return;
      }
      if (closest("[data-tt-week-today]")) {
        state.timetable.week = currentTimetableWeek();
        renderAll({ keepScroll: true });
        return;
      }
      const confirmWeekBtn = closest("[data-tt-confirm-week]");
      if (confirmWeekBtn) {
        state.timetable.confirmWeek = Number(confirmWeekBtn.dataset.ttConfirmWeek) || 1;
        if (state.timetable.importSource === "reimport") renderReimportModal();
        else renderAll({ keepScroll: true });
        return;
      }
      const confirmToggle = closest("[data-tt-confirm-toggle]");
      if (confirmToggle) {
        const id = String(confirmToggle.dataset.ttConfirmToggle || "");
        if (id && !state.timetable.confirming) {
          if (state.timetable.confirmSelections.has(id)) state.timetable.confirmSelections.delete(id);
          else state.timetable.confirmSelections.add(id);
          if (state.timetable.importSource === "reimport") renderReimportModal();
          else renderAll({ keepScroll: true });
        }
        return;
      }
      if (closest("[data-tt-confirm-select-all]")) {
        state.timetable.confirmSelections = new Set(
          asArray(pick(state.timetable.preview || {}, "courses"))
            .filter((course) => pick(pick(course, "calibration"), "changed"))
            .map((course) => String(course.id))
        );
        if (state.timetable.importSource === "reimport") renderReimportModal();
        else renderAll({ keepScroll: true });
        return;
      }
      if (closest("[data-tt-confirm-select-none]")) {
        state.timetable.confirmSelections = new Set();
        if (state.timetable.importSource === "reimport") renderReimportModal();
        else renderAll({ keepScroll: true });
        return;
      }
      if (closest("[data-tt-confirm-back]")) {
        discardTimetablePreview();
        return;
      }
      if (closest("[data-tt-confirm-apply]")) {
        await confirmTimetableImport();
        return;
      }
      if (closest("[data-tt-export]")) {
        exportTimetableIcs();
        return;
      }
      if (closest("[data-tt-reimport]")) {
        openReimportModal(true);
        return;
      }
      const reimportModeBtn = closest("[data-tt-reimport-mode]");
      if (reimportModeBtn) {
        captureReimportForm();
        const nextMode = reimportModeBtn.dataset.ttReimportMode === "advanced" ? "advanced" : "fast";
        if (nextMode === "advanced" && !timetableConfig().advancedAvailable) {
          toast("高级模式需要先配置模型；可以现在配置，也可以继续用快速模式", "warn");
          openModelSetupModal();
          return;
        }
        state.timetable.reimportMode = nextMode;
        state.timetable.error = "";
        renderReimportModal();
        return;
      }
      if (closest("[data-tt-reimport-start]")) {
        await startReimport();
        return;
      }
      const noticeBtn = closest("[data-tt-notice]");
      if (noticeBtn) {
        openTimetableNoticeModal(noticeBtn.dataset.ttNotice);
        return;
      }
      if (closest("[data-tt-bell]")) {
        openTimetableBellModal();
        return;
      }
      if (closest("[data-tt-settings-account-edit]")) {
        state.timetable.settingsEditingAccount = true;
        refreshSettingsSurface();
        return;
      }
      if (closest("[data-tt-settings-account-cancel]")) {
        state.timetable.settingsEditingAccount = false;
        refreshSettingsSurface();
        return;
      }
      if (closest("[data-tt-settings-account-save]")) {
        await saveTimetableAccount();
        return;
      }
      if (closest("[data-tt-settings-account-clear]")) {
        await clearTimetableAccount();
        return;
      }
      if (closest("[data-tt-settings-save-model]")) {
        await saveTimetableModel();
        return;
      }
      if (closest("[data-tt-settings-clear-data]")) {
        await clearLocalData();
        return;
      }
      if (closest("[data-close-drawer]")) {
        closeEvidence();
        return;
      }
      if (closest("[data-jump-evidence]")) {
        const [courseId, lessonId, page] = closest("[data-jump-evidence]").dataset.jumpEvidence.split("|");
        closeEvidence();
        await openLessonStudio(courseId, lessonId);
        if (page) {
          state.activeSlidePage = Number(page);
          renderAll({ keepScroll: true });
          requestAnimationFrame(() => {
            const card = document.getElementById(`slide-card-${Number(page)}`);
            if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
          });
        }
        return;
      }
      const evidenceBtn = closest("[data-open-evidence]");
      if (evidenceBtn) {
        await openEvidence(evidenceBtn.dataset.openEvidence);
        return;
      }

      const themeBtn = closest("[data-theme-value]");
      if (themeBtn) {
        applyTheme(themeBtn.dataset.themeValue);
        return;
      }

      const navBtn = closest("[data-nav]");
      if (navBtn) {
        navigateTo(navBtn.dataset.nav);
        return;
      }

      const retryBtn = closest("[data-retry-boot]");
      if (retryBtn) {
        await init();
        return;
      }

      const settingsTabBtn = closest("[data-settings-tab]");
      if (settingsTabBtn) {
        state.settingsTab = settingsTabBtn.dataset.settingsTab;
        syncHash();
        renderAll({ keepScroll: true });
        return;
      }

      const hwFilterBtn = closest("[data-hw-filter]");
      if (hwFilterBtn) {
        state.hwFilter = hwFilterBtn.dataset.hwFilter;
        renderAll({ keepScroll: true });
        return;
      }

      const toggleHwBtn = closest("[data-toggle-hw]");
      if (toggleHwBtn) {
        const id = toggleHwBtn.dataset.toggleHw;
        const assignment = state.assignments.find((item) => item.id === id);
        if (!assignment) return;
        try {
          const data = await api(`/api/assignments/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: { completed: !pick(assignment, "completed", "done") }
          });
          if (data.assignment) {
            state.assignments = state.assignments.map((item) => (item.id === id ? data.assignment : item));
          }
          renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      const gotoHwBtn = closest("[data-goto-hw]");
      if (gotoHwBtn) {
        const hw = state.assignments.find((item) => item.id === gotoHwBtn.dataset.gotoHw);
        const cid = hw && pick(hw, "courseId", "course_id");
        if (cid) {
          state.courseTab = "assignments";
          openCourse(cid);
        } else {
          navigateTo("schedule");
        }
        return;
      }

      const expandHwBtn = closest("[data-expand-hw]");
      if (expandHwBtn) {
        const id = expandHwBtn.dataset.expandHw;
        if (state.expandedHw.has(id)) state.expandedHw.delete(id);
        else state.expandedHw.add(id);
        renderAll({ keepScroll: true });
        return;
      }

      const deleteHwBtn = closest("[data-delete-hw]");
      if (deleteHwBtn) {
        if (!window.confirm("删除后无法恢复，确定删除这条作业吗？")) return;
        try {
          await api(`/api/assignments/${encodeURIComponent(deleteHwBtn.dataset.deleteHw)}`, { method: "DELETE" });
          state.assignments = state.assignments.filter((item) => item.id !== deleteHwBtn.dataset.deleteHw);
          if (state.activeCourseId) await loadCourseDetail(state.activeCourseId, { force: true });
          toast("作业已删除", "success");
          renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      if (closest("[data-add-hw]")) {
        const trigger = closest("[data-add-hw]");
        openAddHomework(trigger.dataset.course || state.activeCourseId);
        return;
      }

      const courseSemBtn = closest("[data-course-sem]");
      if (courseSemBtn) {
        state.courseSemester = courseSemBtn.dataset.courseSem;
        renderAll({ keepScroll: true });
        return;
      }

      const courseTabBtn = closest("[data-course-tab]");
      if (courseTabBtn) {
        state.courseTab = courseTabBtn.dataset.courseTab;
        syncHash();
        renderAll({ keepScroll: true });
        return;
      }

      if (closest("[data-add-course]")) {
        openAddCourse();
        return;
      }

      if (closest("[data-create-course]")) {
        const name = (document.getElementById("new-course-name") || {}).value || "";
        if (!name.trim()) {
          toast("请填写课程名称", "warn");
          return;
        }
        try {
          const data = await api("/api/courses", {
            method: "POST",
            body: {
              name: name.trim(),
              teacher: ((document.getElementById("new-course-teacher") || {}).value || "").trim(),
              code: ((document.getElementById("new-course-code") || {}).value || "").trim(),
              semester: ((document.getElementById("new-course-semester") || {}).value || "").trim(),
              location: ((document.getElementById("new-course-location") || {}).value || "").trim()
            }
          });
          closeModal(false);
          await refreshCourses();
          toast("课程已创建", "success");
          if (data.course && data.course.id) await openCourse(data.course.id);
          else renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      if (closest("[data-create-hw]")) {
        const courseId = (document.getElementById("new-hw-course") || {}).value || "";
        const title = ((document.getElementById("new-hw-title") || {}).value || "").trim();
        if (!courseId) {
          toast("请选择所属课程", "warn");
          return;
        }
        if (!title) {
          toast("请填写作业标题", "warn");
          return;
        }
        try {
          const data = await api("/api/assignments", {
            method: "POST",
            body: {
              courseId,
              lessonId: (document.getElementById("new-hw-lesson") || {}).value || "",
              title,
              description: ((document.getElementById("new-hw-desc") || {}).value || "").trim(),
              dueDate: ((document.getElementById("new-hw-due-date") || {}).value || "").trim(),
              dueTime: ((document.getElementById("new-hw-due-time") || {}).value || "").trim(),
              submitMethod: ((document.getElementById("new-hw-submit") || {}).value || "").trim()
            }
          });
          closeModal(false);
          await refreshAssignments();
          if (state.details.has(courseId)) await loadCourseDetail(courseId, { force: true });
          toast("作业已添加", "success");
          if (data.assignment && data.assignment.id) state.expandedHw.add(data.assignment.id);
          renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      const lessonFilterBtn = closest("[data-lesson-filter]");
      if (lessonFilterBtn) {
        state.lessonFilter = lessonFilterBtn.dataset.lessonFilter || "all";
        renderAll({ keepScroll: true });
        return;
      }
      const courseEditBtn = closest("[data-course-edit]");
      if (courseEditBtn) {
        openCourseEditor(courseEditBtn.dataset.courseEdit || state.activeCourseId);
        return;
      }
      if (closest("[data-course-slot-add]")) {
        captureCourseEditorDraft();
        if (state.courseEdit) {
          state.courseEdit.draft.schedule.push({ dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [], room: "" });
          renderCourseEditorModal();
        }
        return;
      }
      const slotRemove = closest("[data-course-slot-remove]");
      if (slotRemove) {
        captureCourseEditorDraft();
        if (state.courseEdit) {
          state.courseEdit.draft.schedule.splice(Number(slotRemove.dataset.courseSlotRemove) || 0, 1);
          renderCourseEditorModal();
        }
        return;
      }
      if (closest("[data-course-edit-save]")) {
        await saveCourseEditor();
        return;
      }
      const uploadBtn = closest("[data-open-upload]");
      if (uploadBtn) {
        await openUpload(uploadBtn.dataset.course || state.activeCourseId);
        return;
      }

      if (closest("[data-submit-upload]")) {
        await submitUpload();
        return;
      }

      const deleteCourseBtn = closest("[data-delete-course]");
      if (deleteCourseBtn) {
        if (!window.confirm("删除课程会同时删除其课次、作业与资料关联，且无法恢复。确定删除吗？")) return;
        try {
          await api(`/api/courses/${encodeURIComponent(deleteCourseBtn.dataset.deleteCourse)}`, { method: "DELETE" });
          state.details.delete(deleteCourseBtn.dataset.deleteCourse);
          await refreshCourses();
          await refreshAssignments();
          toast("课程已删除", "success");
          navigateTo("courses");
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      const scheduleModeBtn = closest("[data-schedule-mode]");
      if (scheduleModeBtn) {
        state.scheduleMode = scheduleModeBtn.dataset.scheduleMode;
        renderAll({ keepScroll: true });
        return;
      }

      const weekShiftBtn = closest("[data-week-shift]");
      if (weekShiftBtn) {
        const shift = Number(weekShiftBtn.dataset.weekShift);
        state.weekOffset = shift === 0 ? 0 : state.weekOffset + shift;
        renderAll({ keepScroll: true });
        return;
      }

      if (closest("[data-refresh-schedule]")) {
        await startSync();
        return;
      }


      if (closest("[data-reconcile-apply]")) {
        await applyScheduleReconcile();
        return;
      }

      if (closest("[data-reconcile-goto-models]")) {
        closeModal(false);
        state.settingsTab = "models";
        setView("settings");
        return;
      }

      const reconcileToggle = closest("[data-reconcile-toggle]");
      if (reconcileToggle) {
        const cid = reconcileToggle.dataset.reconcileToggle;
        if (cid) {
          if (reconcileToggle.checked) state.scheduleReconcile.selected.add(cid);
          else state.scheduleReconcile.selected.delete(cid);
          renderScheduleReconcileModal();
        }
        return;
      }

      if (closest("[data-export-ics]")) {
        toast("正在生成 .ics 日历文件…", "info");
        window.location.href = "/api/export/ics";
        return;
      }

      if (closest("[data-sync-now]")) {
        await startSync();
        return;
      }

      const slideBtn = closest("[data-select-slide]");
      if (slideBtn) {
        const page = Number(slideBtn.dataset.selectSlide);
        state.activeSlidePage = page;
        const allSlides = asArray(
          state.lessonData && state.lessonData.lesson ? pick(state.lessonData.lesson, "slides") : []
        );
        const idx = allSlides.findIndex((s) => Number(pick(s, "page")) === page);
        if (idx >= state.slideVisibleLimit) state.slideVisibleLimit = idx + 15;
        renderAll({ keepScroll: true });
        requestAnimationFrame(() => {
          const card = document.getElementById(`slide-card-${page}`);
          if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        return;
      }

      if (closest("[data-slide-show-more]")) {
        state.slideVisibleLimit = (state.slideVisibleLimit || 40) + 40;
        renderAll({ keepScroll: true });
        return;
      }

      if (closest("[data-slide-show-all]")) {
        state.slideVisibleLimit = 99999;
        renderAll({ keepScroll: true });
        return;
      }

      const asrToggle = closest("[data-toggle-asr]");
      if (asrToggle) {
        const page = Number(asrToggle.dataset.toggleAsr);
        if (state.expandedAsr.has(page)) state.expandedAsr.delete(page);
        else state.expandedAsr.add(page);
        renderAll({ keepScroll: true });
        return;
      }

      const noteStyleBtn = closest("[data-note-style]");
      if (noteStyleBtn) {
        state.noteStyle = noteStyleBtn.dataset.noteStyle;
        renderAll({ keepScroll: true });
        return;
      }

      const alignBtn = closest("[data-align-lesson]");
      if (alignBtn) {
        await alignLesson(alignBtn.dataset.alignLesson);
        return;
      }

      const lessonMdBtn = closest("[data-export-lesson-md]");
      if (lessonMdBtn) {
        await openMarkdownPreview("lesson", lessonMdBtn.dataset.exportLessonMd);
        return;
      }

      const copyNotesBtn = closest("[data-copy-notes]");
      if (copyNotesBtn) {
        const notes = state.lessonData && state.lessonData.lesson ? lessonNotes(state.lessonData.lesson) : {};
        const style = copyNotesBtn.dataset.copyNotes;
        const markdown = asText(pick(notes, style === "exam" ? "exam" : style === "outline" ? "outline" : "detailed"));
        if (!markdown) toast("当前风格还没有可复制的笔记", "warn");
        else await copyText(markdown, "笔记已复制");
        return;
      }

      if (closest("[data-demo-seed]")) {
        await seedDemo();
        return;
      }

      if (closest("[data-demo-clear]")) {
        await clearDemo();
        return;
      }

      if (closest("[data-copilot-all]")) {
        const all = state.copilot.courseIds.size === state.courses.length;
        if (all) {
          toast("已经是全部课程范围", "info");
        } else {
          state.copilot.courseIds = new Set(state.courses.map((course) => course.id));
          renderAll({ keepScroll: true });
        }
        return;
      }

      const promptBtn = closest("[data-copilot-prompt]");
      if (promptBtn) {
        await sendCopilot(promptBtn.dataset.copilotPrompt);
        return;
      }

      if (closest("[data-retry-copilot]")) {
        if (state.lastCopilotPrompt) await sendCopilot(state.lastCopilotPrompt);
        return;
      }

      if (closest("[data-open-model-settings]")) {
        navigateTo("settings", { settingsTab: "models" });
        return;
      }

      if (closest("[data-stop-copilot]")) {
        if (state.copilot.abort) state.copilot.abort.abort();
        return;
      }

      if (closest("[data-clear-copilot]")) {
        if (!window.confirm("确定清空全部对话历史吗？该操作会同时删除本机保存的对话记录。")) return;
        try {
          await api("/api/copilot/history", { method: "DELETE" });
          state.copilot.messages = [];
          state.copilot.loaded = true;
          toast("对话已清空", "success");
          renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      const identityBtn = closest("[data-set-identity]");
      if (identityBtn) {
        const studentIdEl = document.getElementById("set-student-id");
        const passwordEl = document.getElementById("set-password");
        state.accountDraft = {
          studentId: studentIdEl ? studentIdEl.value : state.accountDraft.studentId,
          password: passwordEl ? passwordEl.value : state.accountDraft.password
        };
        try {
          await patchSettings({ identityType: identityBtn.dataset.setIdentity }, { toast: true });
        } catch (_) {
          return;
        }
        renderAll({ keepScroll: true });
        return;
      }

      if (closest("[data-toggle-password]")) {
        const input = document.getElementById("set-password");
        if (input) input.type = input.type === "password" ? "text" : "password";
        return;
      }

      if (closest("[data-save-credentials]")) {
        await saveCredentials();
        return;
      }

      if (closest("[data-test-connection]")) {
        await testConnection();
        return;
      }

      if (closest("[data-clear-credentials]")) {
        await clearCredentials();
        return;
      }

      if (closest("[data-add-model]")) {
        state.editingModelId = "__new__";
        state.modelDraftTest = null;
        state.modelDraft = {
          id: "__new__",
          name: "",
          protocol: "openai",
          baseUrl: "",
          apiKey: "",
          model: "",
          maxTokens: 4096,
          temperature: null,
          timeoutMs: 90000,
          supportsVision: false,
          enabled: true
        };
        renderAll({ keepScroll: true });
        return;
      }

      const modelSelectBtn = closest("[data-select-model]");
      if (modelSelectBtn) {
        state.editingModelId = modelSelectBtn.dataset.selectModel;
        state.modelDraft = null;
        state.modelDraftTest = null;
        renderAll({ keepScroll: true });
        return;
      }

      const protocolBtn = closest("[data-model-protocol]");
      if (protocolBtn) {
        const form = readModelEditor();
        form.protocol = protocolBtn.dataset.modelProtocol;
        state.modelDraft = form;
        renderAll({ keepScroll: true });
        return;
      }

      if (closest("[data-save-model]")) {
        await saveModelFromEditor();
        return;
      }

      if (closest("[data-test-model]")) {
        await testModel();
        return;
      }

      if (closest("[data-delete-model]")) {
        const model = currentModelForm();
        if (!model || !model.id || model.id === "__new__") return;
        if (!window.confirm(`确定删除模型「${model.name || model.model}」吗？`)) return;
        try {
          const data = await api(`/api/models/${encodeURIComponent(model.id)}`, { method: "DELETE" });
          state.models = asArray(data.models);
          state.bindings = data.bindings || state.bindings;
          state.editingModelId = state.models[0] ? state.models[0].id : "";
          state.modelDraft = null;
          toast("模型已删除", "success");
          renderAll({ keepScroll: true });
        } catch (err) {
          toast(err.message, "error");
        }
        return;
      }

      if (closest("[data-cancel-model]")) {
        state.editingModelId = state.models[0] ? state.models[0].id : "";
        state.modelDraft = null;
        state.modelDraftTest = null;
        renderAll({ keepScroll: true });
        return;
      }

      const saveParserBtn = closest("[data-save-parser]");
      if (saveParserBtn) {
        await saveParserUrl(saveParserBtn.dataset.saveParser);
        return;
      }

      if (closest("[data-export-obsidian]")) {
        await exportObsidian();
        return;
      }

      if (closest("[data-save-storage]")) {
        await saveStorageSettings();
        return;
      }

      if (closest("[data-export-course-md]")) {
        const select = document.getElementById("export-course-select");
        const courseId = select ? select.value : state.activeCourseId;
        if (!courseId) {
          toast("暂无可导出的课程", "warn");
          return;
        }
        await openMarkdownPreview("course", courseId);
        return;
      }

      if (closest("[data-copy-markdown]")) {
        if (state.markdownPreview) await copyText(state.markdownPreview.markdown, "Markdown 已复制");
        return;
      }

      const downloadMdBtn = closest("[data-download-markdown]");
      if (downloadMdBtn) {
        if (state.markdownPreview) {
          downloadText(state.markdownPreview.filename, state.markdownPreview.markdown, "text/markdown;charset=utf-8");
        }
        return;
      }

      const obIdentityBtn = closest("[data-ob-identity]");
      if (obIdentityBtn) {
        captureOnboardForm();
        state.onboarding.identityType = obIdentityBtn.dataset.obIdentity;
        state.onboarding.status = "";
        renderOnboarding();
        return;
      }

      const obProtocolBtn = closest("[data-ob-protocol]");
      if (obProtocolBtn) {
        captureOnboardForm();
        state.onboarding.draft = { ...(state.onboarding.draft || {}), protocol: obProtocolBtn.dataset.obProtocol };
        state.onboarding.modelStatus = "";
        renderOnboarding();
        return;
      }

      const obStepBtn = closest("[data-ob-step]");
      if (obStepBtn) {
        captureOnboardForm();
        state.onboarding.step = Number(obStepBtn.dataset.obStep);
        state.onboarding.status = "";
        renderOnboarding();
        return;
      }

      if (closest("[data-ob-test]")) {
        captureOnboardForm();
        const draft = state.onboarding.draft || {};
        if (!draft.studentId || !draft.password) {
          state.onboarding.status = "请先填写学号与密码";
          state.onboarding.statusKind = "error";
          renderOnboarding();
          return;
        }
        state.onboarding.busy = true;
        state.onboarding.status = "正在测试统一身份认证登录…";
        state.onboarding.statusKind = "info";
        renderOnboarding();
        try {
          const data = await api("/api/zju/test", {
            method: "POST",
            body: { username: draft.studentId, password: draft.password, identityType: state.onboarding.identityType }
          });
          state.onboarding.busy = false;
          if (data.status === "challenge_required" || data.captchaImageBase64) {
            openCaptcha("test", {
              ...data,
              creds: { username: draft.studentId, password: draft.password, identityType: state.onboarding.identityType }
            });
            state.onboarding.status = "需要输入学校验证码后才能继续。";
            renderOnboarding();
            return;
          }
          state.onboarding.status = data.ok ? data.message || "登录成功，可以继续下一步。" : data.message || "登录失败，请检查学号与密码。";
          state.onboarding.statusKind = data.ok ? "success" : "error";
          renderOnboarding();
        } catch (err) {
          state.onboarding.busy = false;
          state.onboarding.status = err.message;
          state.onboarding.statusKind = "error";
          renderOnboarding();
        }
        return;
      }

      if (closest("[data-ob-test-model]")) {
        captureOnboardForm();
        const draft = state.onboarding.draft || {};
        state.onboarding.busy = true;
        state.onboarding.modelStatus = "正在测试模型连通性…";
        state.onboarding.modelStatusKind = "info";
        renderOnboarding();
        try {
          const data = await api("/api/models/test", {
            method: "POST",
            body: {
              protocol: draft.protocol || "openai",
              baseUrl: draft.baseUrl || "",
              apiKey: draft.apiKey || "",
              model: draft.model || ""
            }
          });
          state.onboarding.busy = false;
          state.onboarding.modelStatus = data.ok
            ? `连通成功：${data.model || draft.model} · ${data.latencyMs || "?"}ms`
            : `测试失败：${data.error || "未知错误"}`;
          state.onboarding.modelStatusKind = data.ok ? "success" : "error";
          renderOnboarding();
        } catch (err) {
          state.onboarding.busy = false;
          state.onboarding.modelStatus = err.message;
          state.onboarding.modelStatusKind = "error";
          renderOnboarding();
        }
        return;
      }

      if (closest("[data-ob-use-existing]")) {
        state.onboarding.busy = true;
        state.onboarding.status = "正在完成向导配置…";
        state.onboarding.statusKind = "info";
        renderOnboarding();
        try {
          captureOnboardForm();
          const draft = state.onboarding.draft || {};
          if (draft.studentId && draft.password) {
            const credentialResult = await api("/api/zju/credentials", {
              method: "PUT",
              body: { username: draft.studentId, password: draft.password, identityType: state.onboarding.identityType }
            });
            state.vault = credentialResult.vault || state.vault;
            state.settings = credentialResult.settings || state.settings;
          }
          await api("/api/settings", {
            method: "PUT",
            body: {
              onboardingCompleted: true,
              identityType: state.onboarding.identityType,
              sources: { ...state.onboarding.sources },
              autoAlignNotes: false,
              autoExtractHw: false
            }
          });
          state.onboarding.busy = false;
          state.onboarding.open = false;
          closeAllModals();
          await loadBootstrap();
          await refreshCourses();
          toast("已沿用现有模型配置", "success");
          renderAll({ resetScroll: true });
          if (state.vault.configured && state.courses.length === 0) startSync();
        } catch (err) {
          state.onboarding.busy = false;
          state.onboarding.status = err.message;
          state.onboarding.statusKind = "error";
          renderOnboarding();
        }
        return;
      }

      if (closest("[data-ob-finish]")) {
        captureOnboardForm();
        const draft = state.onboarding.draft || {};
        state.onboarding.busy = true;
        state.onboarding.status = "正在保存配置并启动首次同步…";
        state.onboarding.statusKind = "info";
        renderOnboarding();
        try {
          if (draft.studentId && draft.password) {
            const credentialResult = await api("/api/zju/credentials", {
              method: "PUT",
              body: { username: draft.studentId, password: draft.password, identityType: state.onboarding.identityType }
            });
            state.vault = credentialResult.vault || state.vault;
            state.settings = credentialResult.settings || state.settings;
          }

          let modelId = state.editingModelId && state.editingModelId !== "__new__" ? state.editingModelId : "";
          if (draft.model && draft.baseUrl) {
            const payload = {
              name: draft.model,
              protocol: draft.protocol === "anthropic" ? "anthropic" : "openai",
              baseUrl: draft.baseUrl,
              model: draft.model,
              supportsVision: false
            };
            if (draft.apiKey) payload.apiKey = draft.apiKey;
            if (state.editingModelId && state.editingModelId !== "__new__") payload.id = state.editingModelId;
            const created = await api("/api/models", { method: "POST", body: payload });
            state.models = asArray(created.models);
            state.bindings = created.bindings || state.bindings;
            modelId = created.model && created.model.id ? created.model.id : "";
          } else if (state.models.length && !modelId) {
            modelId = state.models[0].id;
          }

          if (modelId) {
            try {
              const bound = await api("/api/models/bindings", {
                method: "PUT",
                body: { align: modelId, copilot: modelId, vision: state.bindings.vision || "" }
              });
              state.bindings = bound.bindings || state.bindings;
            } catch (err) {
              /* bindings are editable later in settings */
            }
          }

          await api("/api/settings", {
            method: "PUT",
            body: {
              onboardingCompleted: true,
              identityType: state.onboarding.identityType,
              sources: { ...state.onboarding.sources },
              autoAlignNotes: false,
              autoExtractHw: false
            }
          });
          state.onboarding.busy = false;
          state.onboarding.open = false;
          closeAllModals();
          await loadBootstrap();
          await refreshCourses();
          toast("配置完成，正在启动首次同步…", "success");
          renderAll({ resetScroll: true });
          if (state.vault.configured) startSync();
        } catch (err) {
          state.onboarding.busy = false;
          state.onboarding.status = err.message;
          state.onboarding.statusKind = "error";
          renderOnboarding();
        }
        return;
      }

      if (closest("[data-captcha-submit]")) {
        const input = document.getElementById("captcha-input");
        const authcode = input ? input.value.trim() : "";
        if (!authcode) {
          const errBox = document.querySelector("#nested-modal-root .field-hint");
          if (errBox) errBox.textContent = "请输入图中的验证码字符。";
          return;
        }
        state.captcha.busy = true;
        const pending = state.captcha.pending;
        const execution = state.captcha.execution;
        try {
          if (pending === "timetable-import") {
            const creds = state.captcha.creds || {};
            const challengeToken = state.captcha.challengeToken || "";
            const source = state.timetable.importSource || "first";
            closeCaptcha();
            await startTimetableImport(
              { ...creds, authcode, execution, challengeToken },
              { source }
            );
            return;
          }
          if (pending === "test") {
            const creds = state.captcha.creds || {};
            const data = await api("/api/zju/test", {
              method: "POST",
              body: { ...creds, authcode, execution }
            });
            if (data.ok) {
              closeCaptcha();
              state.zjuTestResult = {
                ok: true,
                message: data.message || "验证通过，登录成功",
                testedAt: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
              };
              toast(data.message || "验证通过，登录成功", "success");
              if (state.onboarding.open) {
                state.onboarding.status = "验证码已通过，登录成功。";
                state.onboarding.statusKind = "success";
                renderOnboarding();
              } else {
                renderAll({ keepScroll: true });
              }
            } else {
              state.captcha.busy = false;
              state.captcha.error = data.message || "验证码不正确，请重试";
              openCaptcha(pending, { ...state.captcha });
            }
          } else {
            closeCaptcha();
            await startSync({ authcode, execution });
          }
        } catch (err) {
          state.captcha.busy = false;
          state.captcha.error = err.message;
          openCaptcha(pending, { ...state.captcha });
        }
        return;
      }

      if (closest("[data-exit-onboarding]")) {
        state.forceOnboarding = false;
        navigateTo("timetable");
        return;
      }
      if (closest("[data-run-onboarding]")) {
        state.forceOnboarding = true;
        state.view = "timetable";
        state.mobileMenuOpen = false;
        syncHash();
        renderAll({ resetScroll: true });
        return;
      }
      if (closest("[data-model-setup]")) {
        openModelSetupModal();
        return;
      }
      if (closest("[data-model-setup-save]")) {
        await saveModelSetup();
        return;
      }
      if (closest("[data-zy-auto-settings]")) {
        navigateTo("settings", { settingsTab: "advanced" });
        return;
      }
      if (closest("[data-zy-save-sync]")) {
        await saveZhiyunSyncSettings();
        return;
      }

      const zyConfirmBtn = closest("[data-zy-confirm], [data-zy-change]");
      if (zyConfirmBtn) {
        await discoverZhiyun(zyConfirmBtn.dataset.zyConfirm || zyConfirmBtn.dataset.zyChange, {
          allowAuto: Boolean(zyConfirmBtn.dataset.zyConfirm)
        });
        return;
      }

      if (closest("[data-zy-bind-selected]")) {
        await bindSelectedZhiyun();
        return;
      }

      const zyCollectBtn = closest("[data-zy-collect]");
      if (zyCollectBtn) {
        await startZhiyunCollection(zyCollectBtn.dataset.zyCollect);
        return;
      }

      if (closest("[data-zy-search]")) {
        openZhiyunSearch();
        return;
      }

      const zyResultBtn = closest("[data-zy-open-result]");
      if (zyResultBtn) {
        await openZhiyunSearchResult(zyResultBtn);
        return;
      }

      const zyExportMdBtn = closest("[data-zy-export-md]");
      if (zyExportMdBtn) {
        await exportCourseMarkdown(zyExportMdBtn.dataset.zyExportMd);
        return;
      }

      const zyExportObBtn = closest("[data-zy-export-obsidian]");
      if (zyExportObBtn) {
        openObsidianExport(zyExportObBtn.dataset.zyExportObsidian);
        return;
      }

      const zyAnnotateBtn = closest("[data-zy-annotate]");
      if (zyAnnotateBtn) {
        openZhiyunAnnotation(zyAnnotateBtn.dataset.zyAnnotate);
        return;
      }

      const studioBtn = closest("[data-open-studio]");
      if (studioBtn) {
        const [courseId, lessonId] = studioBtn.dataset.openStudio.split("|");
        await openLessonStudio(courseId, lessonId);
        return;
      }

      const courseBtn = closest("[data-open-course]");
      if (courseBtn) {
        closeAllModals();
        await openCourse(courseBtn.dataset.openCourse);
        return;
      }
    });

    document.addEventListener("change", async (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.matches('input[name="ms-mode"]')) {
        const custom = document.getElementById("ms-custom");
        if (custom) custom.classList.toggle("is-hidden", target.value !== "custom");
        const modal = target.closest(".modal-card");
        if (modal) {
          modal.querySelectorAll(".tlt-model-option").forEach((option) => {
            const radio = option.querySelector('input[name="ms-mode"]');
            option.classList.toggle("is-selected", Boolean(radio && radio.checked));
          });
        }
        return;
      }
      if (target.matches('input[name="tt-model-mode"]')) {
        const custom = document.getElementById("tt-model-custom");
        if (custom) custom.classList.toggle("is-hidden", target.value !== "custom");
        const modal = target.closest(".tlt-settings-modal");
        if (modal) {
          modal.querySelectorAll(".tlt-model-option").forEach((option) => {
            const radio = option.querySelector('input[name="tt-model-mode"]');
            option.classList.toggle("is-selected", Boolean(radio && radio.checked));
          });
        }
        return;
      }
      if (target.matches("[data-copilot-course]")) {
        const id = target.dataset.copilotCourse;
        if (target.checked) state.copilot.courseIds.add(id);
        else state.copilot.courseIds.delete(id);
        if (state.copilot.courseIds.size === 0 && state.courses.length) {
          state.copilot.courseIds = new Set(state.courses.map((course) => course.id));
          toast("至少保留一门课程；已恢复为全部课程", "info");
        }
        renderAll({ keepScroll: true });
        return;
      }
      if (target.matches("[data-copilot-doctype]")) {
        const type = target.dataset.copilotDoctype;
        if (target.checked) state.copilot.docTypes.add(type);
        else state.copilot.docTypes.delete(type);
        return;
      }
      if (target.matches("[data-toggle-source]")) {
        try {
          await patchSettings({ sources: readSourceSwitches() }, { toast: false });
          renderTopbar();
          toast("数据源设置已保存", "success");
        } catch (_) {
          /* toast already shown */
        }
        return;
      }
      if (target.matches("[data-sync-schedule]")) {
        try {
          await patchSettings({ syncSchedule: target.value }, { toast: false });
          toast("同步策略已保存", "success");
        } catch (_) {
          /* error toast already shown */
        }
        return;
      }
      if (target.matches("[data-bind-role]")) {
        await saveBindings();
        return;
      }
      if (target.matches("[data-toggle-parser]")) {
        await toggleParser(target.dataset.toggleParser, target.checked);
        return;
      }
      if (target.matches("[data-tt-confirm-course]")) {
        const id = String(target.dataset.ttConfirmCourse || "");
        if (target.checked) state.timetable.confirmSelections.add(id);
        else state.timetable.confirmSelections.delete(id);
        if (state.timetable.importSource === "reimport") renderReimportModal();
        else renderAll({ keepScroll: true });
        return;
      }
      if (target.id === "studio-lesson-select") {
        await openLessonStudio(state.activeCourseId, target.value);
        return;
      }
      if (target.id === "new-hw-course") {
        await fillLessonSelect("new-hw-course", "new-hw-lesson", true);
        return;
      }
      if (target.id === "toggle-obsidian-sync") {
        await patchSettings({ obsidianSync: target.checked }, { toast: false }).catch(() => {});
        return;
      }
      if (target.id === "set-default-template") {
        try {
          await patchSettings({ defaultNoteStyle: target.value }, { toast: false });
          state.noteStyle = target.value;
          toast("默认笔记风格已保存", "success");
        } catch (_) {
          /* toast already shown */
        }
        return;
      }
      if (target.matches("[data-ob-src]")) {
        state.onboarding.sources[target.dataset.obSrc] = target.checked;
        return;
      }
      if (target.matches("[data-slide-only-key]")) {
        state.slideOnlyKey = Boolean(target.checked);
        renderAll({ keepScroll: true });
        return;
      }
    });

    window.addEventListener("hashchange", () => {
      if (state.booted) applyHashRoute();
    });

    document.addEventListener("input", (event) => {
      const target = event.target;
      if (!target) return;
      if (target.id === "tt-student-id") {
        state.timetable.form.username = target.value;
        state.timetable.error = "";
        const errorNode = document.querySelector(".tlt-error");
        if (errorNode) errorNode.remove();
        return;
      }
      if (target.id === "tt-password") {
        state.timetable.form.password = target.value;
        state.timetable.error = "";
        const errorNode = document.querySelector(".tlt-error");
        if (errorNode) errorNode.remove();
        return;
      }
      if (target.id === "command-input") {
        state.command.query = target.value;
        state.command.active = 0;
        renderCommandPalette();
        return;
      }
      if (target.id === "set-obsidian-dir") {
        const exportBtn = document.getElementById("export-obsidian-btn");
        if (exportBtn) exportBtn.disabled = !target.value.trim();
        return;
      }
      if (target.id === "slide-search-input") {
        const cursor = target.selectionStart;
        state.slideSearch = target.value;
        renderAll({ keepScroll: true });
        const nextInput = document.getElementById("slide-search-input");
        if (nextInput) {
          nextInput.focus();
          if (typeof cursor === "number") {
            try { nextInput.setSelectionRange(cursor, cursor); } catch (_) {}
          }
        }
        return;
      }
      if (target.id === "set-student-id") {
        state.accountDraft.studentId = target.value;
        return;
      }
      if (target.id === "set-password") {
        state.accountDraft.password = target.value;
        return;
      }
      if (target.id === "course-search-input") {
        const cursor = target.selectionStart;
        state.courseSearch = target.value;
        if (state.view === "courses") {
          renderAll({ keepScroll: true });
          const nextInput = document.getElementById("course-search-input");
          if (nextInput) {
            nextInput.focus();
            if (typeof cursor === "number") {
              try {
                nextInput.setSelectionRange(cursor, cursor);
              } catch (_) {
                /* ignore */
              }
            }
          }
        }
      }
    });

    document.addEventListener("submit", async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.id === "zhiyun-search-form") {
        event.preventDefault();
        const input = document.getElementById("zhiyun-search-input");
        await runZhiyunSearch(input ? input.value : "");
        return;
      }
      if (form.id === "zhiyun-annotation-form") {
        event.preventDefault();
        await saveZhiyunAnnotation(form);
        return;
      }
      if (form.id === "zhiyun-obsidian-form") {
        event.preventDefault();
        await saveObsidianExport(form);
        return;
      }
      if (form.id === "tt-import-form") {
        event.preventDefault();
        await submitTimetableImport();
        return;
      }
      if (form.id === "copilot-form") {
        event.preventDefault();
        const input = document.getElementById("copilot-input");
        const value = input ? input.value.trim() : "";
        if (!value) return;
        if (input) input.value = "";
        await sendCopilot(value);
      }
    });

    document.addEventListener("keydown", (event) => {
      const keyTarget = event.target instanceof Element ? event.target : null;
      const typing = Boolean(
        keyTarget &&
          (keyTarget.matches("input, textarea, select") || keyTarget.isContentEditable)
      );
      if (document.body.classList.contains("is-onboarding")) {
        if (event.key === "Escape" && state.forceOnboarding) {
          state.forceOnboarding = false;
          renderAll({ keepScroll: true });
        }
        return;
      }
      if ((event.metaKey || event.ctrlKey) && String(event.key || "").toLowerCase() === "k") {
        event.preventDefault();
        if (state.command.open) closeCommandPalette();
        else openCommandPalette();
        return;
      }
      if (state.command.open) {
        const items = filteredCommandItems();
        if (event.key === "Escape") {
          event.preventDefault();
          closeCommandPalette();
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!items.length) return;
          const delta = event.key === "ArrowDown" ? 1 : -1;
          const next = (Number(state.command.active) + delta + items.length) % items.length;
          state.command.active = next;
          renderCommandPalette();
          return;
        }
        if (event.key === "Enter") {
          const item = items[clamp(Number(state.command.active) || 0, 0, Math.max(0, items.length - 1))];
          if (item) {
            event.preventDefault();
            executeCommandItem(item.id);
          }
          return;
        }
      }
      if (event.key === "Enter" && keyTarget && !state.command.open) {
        const actionable = keyTarget.closest("[data-open-course], [data-open-studio]");
        if (actionable && actionable.getAttribute("role") === "link") {
          event.preventDefault();
          actionable.click();
          return;
        }
      }
      if (event.key === "/" && !typing && !state.command.open) {
        event.preventDefault();
        openCommandPalette();
        return;
      }
      if (event.key === "Escape") {
        if (!document.getElementById("nested-modal-root").hidden) {
          closeModal(true);
          return;
        }
        if (!document.getElementById("modal-root").hidden) {
          closeModal(false);
          return;
        }
        if (!document.getElementById("evidence-drawer").hidden) {
          closeEvidence();
          return;
        }
        if (state.mobileMenuOpen) {
          state.mobileMenuOpen = false;
          renderSidebar();
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && state.view === "copilot") {
        const input = document.getElementById("copilot-input");
        if (input && input.value.trim()) {
          const value = input.value.trim();
          input.value = "";
          sendCopilot(value);
        }
      }
    });
  };

  /* ========================================================================
     Startup
     ======================================================================== */
  const init = async () => {
    try {
      const savedTheme = (() => {
        try {
          return localStorage.getItem("zju_copilot_theme");
        } catch (_) {
          return null;
        }
      })();
      applyTheme(savedTheme || "light", false);
      state.command.recent = loadCommandRecent();
    } catch (_) {
      applyTheme("light", false);
    }

    state.booted = false;
    state.bootError = "";
    state.view = "timetable";
    renderSidebar();
    renderTopbar();
    renderWorkspace();

    try {
      const boot = await loadBootstrap();
      state.editingModelId = state.models[0] ? state.models[0].id : "";
      state.onboarding.identityType = state.settings.identityType === "zdbk" ? "zdbk" : "yjsy";
      state.onboarding.sources = {
        jw: state.settings.sources ? state.settings.sources.jw !== false : true,
        zhiyun: state.settings.sources ? state.settings.sources.zhiyun !== false : true,
        courses: state.settings.sources ? state.settings.sources.courses !== false : true
      };
      // 外观主题只保存在本机浏览器；旧的 settings.theme 不再作为默认值应用。

      await refreshCourses();
      await Promise.all([loadAllCourseDetails(), refreshAssignments()]);
      resumeZhiyunPolling();
      startZhiyunAutoPolling();
      await applyHashRoute();
      renderAll({ resetScroll: true });
      if (state.view === "copilot") await loadCopilotHistory();

      if (state.syncRunning) pollSync();

      // 首次使用由「我的课表」的单页导入卡承担，不再自动弹多步配置向导。
    } catch (err) {
      state.booted = true;
      state.bootError = err.message || "本地服务没有响应";
      renderAll({ resetScroll: true });
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindEvents();
      init();
    });
  } else {
    bindEvents();
    init();
  }
})();

