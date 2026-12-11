/**
 * server/api.mjs
 *
 * 求是学伴的本地 HTTP API：把数据库、加密 vault、LLM / 解析器配置、
 * 知识索引、Copilot、同步引擎和导出器组装成一个可测试的请求处理器。
 *
 * 设计约定：
 *  - 所有接口都返回 JSON（Copilot 聊天使用 SSE），错误统一为 `{error}`；
 *  - 所有响应带 `Cache-Control: no-store`，本地隐私数据不进入任何缓存；
 *  - 写操作拒绝跨站 Origin（CSRF 防护）；请求体大小有明确上限；
 *  - `createAppApi` 返回句柄，方便单元测试用临时目录反复创建 / 关闭。
 */

import { randomUUID, createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';

import { openDatabase, createSettingsStore } from './db.mjs';
import { createVault } from './vault.mjs';
import { createSyncEngine } from './zju/sync-engine.mjs';
import { createTimetableImporter } from './zju/timetable-import.mjs';
import { createZhiyunBindingService } from './zju/zhiyun-binding.mjs';
import { createZhiyunCollector } from './zju/zhiyun-collector.mjs';
import { createZhiyunAutoSync } from './zju/zhiyun-auto-sync.mjs';
import { scanCourseClues } from './zju/zhiyun-evidence.mjs';
import { chatCompletion } from './llm/client.mjs';
import { createLlmStore } from './llm/config.mjs';
import { testModelConnection } from './llm/client.mjs';
import { reconcileSchedulesFromRemarks } from './llm/schedule-reconciler.mjs';
import { createParserStore } from './parsers/registry.mjs';
import { extractFile, guessMime } from './parsers/extractors.mjs';
import {
  generateAlignedLessonNotes,
  persistAlignedLessonResult
} from './parsers/align-engine.mjs';
import { createKnowledgeIndex } from './copilot/index-store.mjs';
import { createStudyCopilot } from './copilot/agent.mjs';
import { exportScheduleToIcs } from './exporters/ics.mjs';
import {
  renderLessonMarkdown,
  renderCourseBundleMarkdown,
  exportToObsidianVault
} from './exporters/markdown.mjs';
import { seedDemoData, clearDemoData } from './demo-data.mjs';

const SMALL_BODY_LIMIT = 8 * 1024 * 1024;
const MATERIAL_BODY_LIMIT = 100 * 1024 * 1024;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ASSIGNMENT_SOURCES = ['courses', 'asr', 'manual', 'local'];
const IDENTITY_TYPES = ['yjsy'];

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function parseJson(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function sanitizeFilename(value, fallback = 'export') {
  const cleaned = text(value)
    .replace(/[\\/:*?"<>|\n\r\t]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function booleanFlag(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return !['0', 'false', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

/* ------------------------------------------------------------------ */
/* 行 → API 对象                                                        */
/* ------------------------------------------------------------------ */

function mapCourse(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    code: row.code || '',
    teacher: row.teacher || '',
    semester: row.semester || '',
    campus: row.campus || '',
    location: row.location || '',
    description: row.description || '',
    credits: row.credits === null || row.credits === undefined ? null : Number(row.credits),
    color: row.color || '#1D5BBF',
    sourceIds: parseJson(row.source_ids, {}),
    schedule: parseJson(row.schedule_json, []),
    rules: parseJson(row.rules_json, {}),
    sourceLocked: Number(row.source_locked) === 1,
    isDemo: Number(row.is_demo) === 1,
    lastSyncedAt: row.last_synced_at || '',
    updatedAt: row.updated_at || ''
  };
}

function mapLesson(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    indexNum: Number(row.index_num) || 1,
    title: row.title,
    date: row.date || '',
    startTime: row.start_time || '',
    endTime: row.end_time || '',
    location: row.location || '',
    lecturer: row.lecturer || '',
    zhiyunCourseId: row.zhiyun_course_id || '',
    zhiyunSubId: row.zhiyun_sub_id || '',
    zhiyunBindingId: row.zhiyun_binding_id || '',
    mediaHash: row.media_hash || '',
    collectedAt: row.collected_at || '',
    evidenceStatus: row.evidence_status || 'none',
    replayUrl: row.replay_url || '',
    asrStatus: row.asr_status || 'none',
    pptStatus: row.ppt_status || 'none',
    noteStatus: row.note_status || 'none',
    summary: row.summary || '',
    notes: parseJson(row.notes_json, {}),
    slides: parseJson(row.slides_json, []),
    asr: parseJson(row.asr_json, []),
    updatedAt: row.updated_at || ''
  };
}

function mapAssignment(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    courseName: row.course_name || '',
    courseColor: row.course_color || '',
    lessonId: row.lesson_id || '',
    lessonTitle: row.lesson_title || '',
    title: row.title,
    description: row.description || '',
    dueDate: row.due_date || '',
    dueTime: row.due_time || '',
    dueText: row.due_text || '',
    submitMethod: row.submit_method || '',
    source: row.source || 'manual',
    sourceRef: row.source_ref || '',
    evidence: row.evidence || '',
    confidence: row.confidence || 'high',
    completed: Number(row.completed) === 1,
    submittedRemote: Number(row.submitted_remote) === 1,
    attachments: parseJson(row.attachments_json, []),
    updatedAt: row.updated_at || ''
  };
}

function mapMaterial(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id || '',
    name: row.name,
    mimeType: row.mime_type || 'application/octet-stream',
    size: Number(row.size) || 0,
    sha256: row.sha256 || '',
    localPath: row.local_path || '',
    remoteUrl: row.remote_url || '',
    source: row.source || 'local',
    parseStatus: row.parse_status || 'pending',
    parserId: row.parser_id || '',
    parts: parseJson(row.parsed_parts_json, []),
    createdAt: row.created_at || ''
  };
}

function mapSyncLog(row) {
  return {
    id: row.id,
    startedAt: row.started_at || '',
    finishedAt: row.finished_at || '',
    status: row.status || 'running',
    sources: parseJson(row.sources_json, []),
    summary: row.summary || '',
    details: parseJson(row.details_json, {}),
    error: row.error || ''
  };
}

/* ------------------------------------------------------------------ */
/* 请求体读取                                                           */
/* ------------------------------------------------------------------ */

function readBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(httpError('请求体过大', 413));
        try {
          req.resume();
        } catch {
          /* 继续丢弃剩余请求体 */
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => fail(error));
    req.on('aborted', () => fail(httpError('请求被中止', 400)));
  });
}

async function readJson(req, limit = SMALL_BODY_LIMIT) {
  const buffer = await readBuffer(req, limit);
  if (!buffer.length) return {};
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw httpError('请求体不是合法 JSON', 400);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw httpError('请求体需要是 JSON 对象', 400);
  }
  return parsed;
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      /* 已结束 */
    }
    return;
  }
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

/* ------------------------------------------------------------------ */
/* 主入口                                                               */
/* ------------------------------------------------------------------ */

/**
 * 组装一个完整的本地 API 应用。
 *
 * @param {{dataDir?: string, fetchImpl?: typeof fetch, streamFn?: Function}} [options]
 * @returns {{
 *   handle: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>,
 *   close: () => void,
 *   db: any, vault: any, settingsStore: any, llmStore: any, parserStore: any,
 *   knowledgeIndex: any, syncEngine: any, copilot: any, dataDir: string
 * }}
 */
export function createAppApi({
  dataDir,
  fetchImpl = fetch,
  streamFn = null,
  timetableBuiltinModel = undefined
} = {}) {
  const resolvedDataDir = dataDir
    ? path.resolve(String(dataDir))
    : path.resolve(process.cwd(), 'data');
  mkdirSync(resolvedDataDir, { recursive: true, mode: 0o700 });

  const db = openDatabase(resolvedDataDir);
  const settingsStore = createSettingsStore(db);
  const vault = createVault(resolvedDataDir);
  const llmStore = createLlmStore(db);
  const parserStore = createParserStore(db);
  const knowledgeIndex = createKnowledgeIndex(db);
  const copilot = createStudyCopilot({
    db,
    knowledgeIndex,
    llmStore,
    streamFn,
    fetchImpl
  });

  function count(sql, ...params) {
    return Number(db.prepare(sql).get(...params)?.c) || 0;
  }

  function counts() {
    return {
      courses: count('SELECT COUNT(*) AS c FROM courses'),
      lessons: count('SELECT COUNT(*) AS c FROM lessons'),
      pendingAssignments: count('SELECT COUNT(*) AS c FROM assignments WHERE completed = 0'),
      totalAssignments: count('SELECT COUNT(*) AS c FROM assignments'),
      materials: count('SELECT COUNT(*) AS c FROM materials')
    };
  }

  function recentSyncLogs(limit = 15) {
    const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 100);
    return db
      .prepare('SELECT * FROM sync_logs ORDER BY started_at DESC, id DESC LIMIT ?')
      .all(safeLimit)
      .map(mapSyncLog);
  }

  function courseWithCounts(row) {
    const course = mapCourse(row);
    if (!course) return null;
    // 只统计当前生效课堂的讲次，避免重新绑定后旧平行班把计数撑大。
    let visible = [];
    try {
      visible = visibleLessons(row.id);
    } catch {
      visible = db.prepare('SELECT * FROM lessons WHERE course_id = ?').all(row.id);
    }
    let slideCount = 0;
    let readyLessonCount = 0;
    for (const lesson of visible) {
      const slides = parseJson(lesson.slides_json, []);
      const asr = parseJson(lesson.asr_json, []);
      const sLen = Array.isArray(slides) ? slides.length : 0;
      const aLen = Array.isArray(asr) ? asr.length : 0;
      slideCount += sLen;
      if (sLen > 0 || aLen > 0) readyLessonCount += 1;
    }
    return {
      ...course,
      lessonCount: visible.length,
      readyLessonCount,
      slideCount,
      pendingAssignmentCount: count(
        'SELECT COUNT(*) AS c FROM assignments WHERE course_id = ? AND completed = 0',
        row.id
      ),
      materialCount: count('SELECT COUNT(*) AS c FROM materials WHERE course_id = ?', row.id),
      alignedLessonCount: visible.filter((lesson) => lesson.note_status === 'ready').length
    };
  }

  function requireCourse(courseId) {
    const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(String(courseId || ''));
    if (!row) throw httpError('课程不存在', 404);
    return row;
  }

  function requireLesson(lessonId) {
    const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(String(lessonId || ''));
    if (!row) throw httpError('课次不存在', 404);
    return row;
  }

  function assignmentRow(assignmentId) {
    return db
      .prepare(
        `SELECT a.*, c.name AS course_name, c.color AS course_color, l.title AS lesson_title
         FROM assignments a
         LEFT JOIN courses c ON c.id = a.course_id
         LEFT JOIN lessons l ON l.id = a.lesson_id
         WHERE a.id = ?`
      )
      .get(String(assignmentId || ''));
  }

  function assignmentRowsForLesson(lessonId) {
    return db
      .prepare(
        `SELECT a.*, c.name AS course_name, c.color AS course_color, l.title AS lesson_title
         FROM assignments a
         LEFT JOIN courses c ON c.id = a.course_id
         LEFT JOIN lessons l ON l.id = a.lesson_id
         WHERE a.lesson_id = ?
         ORDER BY a.completed ASC, a.due_date ASC, a.title ASC`
      )
      .all(String(lessonId || ''));
  }

  function lessonMaterials(lessonId) {
    return db
      .prepare('SELECT * FROM materials WHERE lesson_id = ? ORDER BY name COLLATE NOCASE, id')
      .all(String(lessonId || ''))
      .map((row) => ({ name: row.name, parts: parseJson(row.parsed_parts_json, []) }));
  }

  function maybeAutoExport() {
    try {
      const settings = settingsStore.getAll();
      if (!settings.obsidianSync) return null;
      const dir = text(settings.obsidianDir);
      if (!dir) return null;
      return exportToObsidianVault(db, dir);
    } catch {
      return null;
    }
  }

  async function alignLesson(lessonId, { style = '' } = {}) {
    const lesson = requireLesson(lessonId);
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(lesson.course_id);
    if (!course) throw httpError('课程不存在', 404);

    const model =
      llmStore.resolveForRole('align') ||
      (text(lesson.zhiyun_binding_id) ? timetableImporter.getActiveModel() : null);
    if (!model) {
      throw httpError(
        '尚未配置可用的 AI 模型，请先在右上角设置中配置模型。',
        503
      );
    }

    const slides = parseJson(lesson.slides_json, []);
    const segments = parseJson(lesson.asr_json, []);
    const materials = lessonMaterials(lessonId);
    const hasMaterialParts = materials.some(
      (material) => Array.isArray(material.parts) && material.parts.length
    );
    if (
      (!Array.isArray(slides) || !slides.length) &&
      (!Array.isArray(segments) || !segments.length) &&
      !hasMaterialParts
    ) {
      throw httpError('缺少可对齐的课件、字幕或材料内容，请先同步课件或上传材料。', 400);
    }

    const settings = settingsStore.getAll();
    const analysis = await generateAlignedLessonNotes({
      course,
      lesson,
      slides: Array.isArray(slides) ? slides : [],
      asrSegments: Array.isArray(segments) ? segments : [],
      materials,
      style: style || settings.defaultNoteStyle || 'detailed',
      llmModel: model,
      fetchImpl
    });

    // 重新读取最新 notes_json，防止 LLM 等待期间用户并发保存的批注被旧快照覆盖
    const latestBeforePersist = db.prepare('SELECT notes_json FROM lessons WHERE id = ?').get(lessonId);
    const preservedNotes = parseJson(latestBeforePersist?.notes_json ?? lesson.notes_json, {});
    const saved = persistAlignedLessonResult(db, lessonId, lesson.course_id, analysis, {
      modelUsed: model.model || model.name || ''
    });
    // AI 解读是可选层：不能覆盖零模型证据与用户批注。
    const afterRow = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    const afterNotes = parseJson(afterRow.notes_json, {});
    if (preservedNotes && preservedNotes.manual) afterNotes.manual = preservedNotes.manual;
    if (preservedNotes && preservedNotes.evidence) afterNotes.evidence = preservedNotes.evidence;
    db.prepare('UPDATE lessons SET notes_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(afterNotes),
      new Date().toISOString(),
      lessonId
    );
    knowledgeIndex.upsertLesson(lessonId);
    return { saved, analysis };
  }

  const syncEngine = createSyncEngine({
    db,
    vault,
    dataDir: resolvedDataDir,
    fetchImpl
  });

  const timetableImporter = createTimetableImporter({
    db,
    settingsStore,
    vault,
    llmStore,
    fetchImpl,
    builtinModel: timetableBuiltinModel
  });

  const zhiyunBinding = createZhiyunBindingService({ db, vault, fetchImpl });
  const zhiyunCollector = createZhiyunCollector({
    db,
    vault,
    bindingService: zhiyunBinding,
    settingsStore,
    fetchImpl,
    onAfterChange: () => knowledgeIndex.rebuild()
  });

  const zhiyunAutoSync = createZhiyunAutoSync({
    db,
    settingsStore,
    bindingService: zhiyunBinding,
    collector: zhiyunCollector
  });

  function activeZhiyunBinding(courseId) {
    return zhiyunBinding.getActiveBinding(courseId);
  }

  function visibleLessonRow(row, binding) {
    if (!binding) return true;
    if (row.zhiyun_binding_id === binding.id) return true;
    if (row.zhiyun_binding_id) return false;
    // 兼容旧同步导入的课次：没有绑定 ID 的旧数据，只显示同课堂或纯手动课次。
    return !row.zhiyun_course_id || row.zhiyun_course_id === binding.zhiyunCourseId;
  }

  function visibleLessons(courseId, binding = activeZhiyunBinding(courseId)) {
    const rows = db
      .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY date, index_num')
      .all(String(courseId || ''));
    return rows.filter((row) => visibleLessonRow(row, binding));
  }

  /* ------------------------------ 路由 ------------------------------ */

  const routes = [];
  function route(method, pattern, handler) {
    routes.push({ method, pattern, handler });
  }

  route('GET', /^\/api\/bootstrap$/, async ({ res }) => {
    sendJson(res, 200, {
      settings: settingsStore.getAll(),
      vault: vault.getPublicStatus(),
      models: llmStore.listModels({ redact: true }),
      bindings: llmStore.getBindings(),
      parsers: parserStore.listParsers({ redact: true }),
      syncProgress: syncEngine.getProgress(),
      syncLogs: recentSyncLogs(15),
      indexStats: knowledgeIndex.stats(),
      counts: counts(),
      recentLessons: db
        .prepare(
          `SELECT l.id, l.course_id, l.index_num, l.title, l.date, l.slides_json, l.asr_json,
                  c.name AS course_name, c.color AS course_color
           FROM lessons l
           JOIN courses c ON c.id = l.course_id
           WHERE (l.slides_json NOT IN ('', '[]') OR l.asr_json NOT IN ('', '[]'))
             AND (
               NOT EXISTS (
                 SELECT 1 FROM zhiyun_bindings b
                 WHERE b.course_id = l.course_id AND b.status = 'active'
               )
               OR l.zhiyun_binding_id IN (
                 SELECT id FROM zhiyun_bindings
                 WHERE course_id = l.course_id AND status = 'active'
               )
               OR (
                 l.zhiyun_binding_id = ''
                 AND (
                   l.zhiyun_course_id = ''
                   OR l.zhiyun_course_id IN (
                     SELECT zhiyun_course_id FROM zhiyun_bindings
                     WHERE course_id = l.course_id AND status = 'active'
                   )
                 )
               )
             )
           ORDER BY l.date DESC, l.updated_at DESC
           LIMIT 6`
        )
        .all()
        .map((row) => ({
          id: row.id,
          courseId: row.course_id,
          courseName: row.course_name,
          courseColor: row.course_color || '#1D4ED8',
          indexNum: Number(row.index_num) || 1,
          title: row.title || '',
          date: row.date || '',
          slideCount: parseJson(row.slides_json, []).length
        })),
      timetable: timetableImporter.getConfig(),
      zhiyun: {
        bindings: zhiyunBinding.listBindings(),
        jobs: zhiyunCollector.listJobs(),
        sync: zhiyunAutoSync.getStatus()
      }
    });
  });

  route('PUT', /^\/api\/settings$/, async ({ req, res }) => {
    const patch = await readJson(req);
    const settings = settingsStore.update(patch);
    if (patch && patch.zhiyunAutoSync !== undefined) zhiyunAutoSync.wake();
    sendJson(res, 200, { settings });
  });

  route('GET', /^\/api\/timetable\/config$/, async ({ res }) => {
    sendJson(res, 200, { ok: true, timetable: timetableImporter.getConfig() });
  });

  function afterTimetableStored(result) {
    if (!result || !result.ok || !result.stored) return;
    knowledgeIndex.rebuild();
    const importedFromResult = Array.isArray(result.courses)
      ? [...new Set(result.courses.map((course) => text(course.dbId)).filter(Boolean))]
      : [];
    const imported = importedFromResult.length
      ? importedFromResult
      : db
          .prepare("SELECT id FROM courses WHERE is_demo = 0 AND source_ids LIKE '%yjsy%'")
          .all()
          .map((row) => row.id);
    zhiyunAutoSync.onCoursesImported(imported);
  }

  route('POST', /^\/api\/timetable\/import$/, async ({ req, res }) => {
    const body = await readJson(req);
    const result = await timetableImporter.importTimetable(body);
    afterTimetableStored(result);
    sendJson(res, 200, result);
  });

  route('POST', /^\/api\/timetable\/import\/confirm$/, async ({ req, res }) => {
    const body = await readJson(req);
    const result = timetableImporter.confirmTimetable(
      body.confirmationToken || body.token,
      body.selections && typeof body.selections === 'object' ? body.selections : {}
    );
    afterTimetableStored(result);
    sendJson(res, 200, result);
  });

  route('PUT', /^\/api\/timetable\/model$/, async ({ req, res }) => {
    const body = await readJson(req);
    const config = timetableImporter.saveModel(body);
    sendJson(res, 200, { ok: true, timetable: config });
  });

  route('GET', /^\/api\/zhiyun\/overview$/, async ({ res }) => {
    sendJson(res, 200, {
      ok: true,
      bindings: zhiyunBinding.listBindings(),
      jobs: zhiyunCollector.listJobs(),
      sync: zhiyunAutoSync.getStatus()
    });
  });

  route('POST', /^\/api\/zhiyun\/discover$/,  async ({ req, res }) => {
    const body = await readJson(req);
    const course = requireCourse(text(body.courseId || body.course_id));
    const result = await zhiyunBinding.discover(course.id);
    sendJson(res, 200, result);
  });

  route('POST', /^\/api\/zhiyun\/bind$/, async ({ req, res }) => {
    const body = await readJson(req);
    const course = requireCourse(text(body.courseId || body.course_id));
    const result = zhiyunBinding.bind(course.id, body);
    zhiyunAutoSync.wake(course.id);
    sendJson(res, 200, result);
  });

  route('POST', /^\/api\/zhiyun\/unbind$/, async ({ req, res }) => {
    const body = await readJson(req);
    const course = requireCourse(text(body.courseId || body.course_id));
    sendJson(res, 200, zhiyunBinding.unbind(course.id));
  });

  route('POST', /^\/api\/zhiyun\/collect$/, async ({ req, res }) => {
    const body = await readJson(req);
    const course = requireCourse(text(body.courseId || body.course_id));
    const result = await zhiyunCollector.startCollection(course.id, {
      mode: text(body.mode) || 'update'
    });
    if (result && result.ok && result.job) zhiyunAutoSync.noteManualJob(course.id, result.job.id);
    sendJson(res, 200, result);
  });

  route('GET', /^\/api\/zhiyun\/jobs$/, async ({ res, url }) => {
    const courseId = text(url.searchParams.get('courseId'));
    if (courseId) requireCourse(courseId);
    sendJson(res, 200, {
      ok: true,
      jobs: zhiyunCollector.listJobs(courseId),
      bindings: zhiyunBinding.listBindings(courseId ? [courseId] : [])
    });
  });

  route('GET', /^\/api\/zhiyun\/jobs\/([^/]+)$/, async ({ res, params }) => {
    const job = zhiyunCollector.getJob(decodeSegment(params[0]));
    if (!job) throw httpError('采集任务不存在', 404);
    const course = requireCourse(job.courseId);
    sendJson(res, 200, {
      ok: true,
      job,
      course: mapCourse(course),
      binding: activeZhiyunBinding(course.id)
    });
  });

  function visibleSearchScope(includeDemo = false) {
    const allCourses = db.prepare('SELECT id, is_demo FROM courses').all();
    const hasReal = allCourses.some((c) => Number(c.is_demo) === 0);
    const visibleCourseIds = new Set();
    const visibleLessonIds = new Set();
    for (const c of allCourses) {
      if (hasReal && !includeDemo && Number(c.is_demo) === 1) continue;
      visibleCourseIds.add(c.id);
      for (const l of visibleLessons(c.id)) visibleLessonIds.add(l.id);
    }
    return { visibleCourseIds, visibleLessonIds };
  }

  route('GET', /^\/api\/search$/, async ({ res, url }) => {
    const query = text(url.searchParams.get('q'));
    if (!query) {
      sendJson(res, 200, { ok: true, query: '', results: [], total: 0 });
      return;
    }
    const courseIds = (url.searchParams.get('courseIds') || url.searchParams.get('courseId') || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const docTypes = (url.searchParams.get('docTypes') || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const includeDemo = booleanFlag(url.searchParams.get('includeDemo'), false);
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 24, 1), 60);
    const { visibleCourseIds, visibleLessonIds } = visibleSearchScope(includeDemo);
    const allowedCourses = courseIds.length
      ? courseIds.filter((id) => visibleCourseIds.has(id))
      : [...visibleCourseIds];
    if (!allowedCourses.length) {
      sendJson(res, 200, { ok: true, query, results: [], total: 0 });
      return;
    }
    const found = knowledgeIndex.search({
      query,
      courseIds: allowedCourses,
      docTypes,
      limit: Math.min(limit * 2, 50)
    });
    const results = found.results
      .filter((item) => {
        if (item.courseId && !visibleCourseIds.has(item.courseId)) return false;
        if (item.lessonId && !visibleLessonIds.has(item.lessonId)) return false;
        return true;
      })
      .slice(0, limit)
      .map(({ body: _omitBody, ...rest }) => rest);
    sendJson(res, 200, { ok: true, query: found.query, results, total: results.length });
  });

  route('GET', /^\/api\/zhiyun\/search$/, async ({ res, url }) => {
    const courseId = text(url.searchParams.get('courseId'));
    const course = requireCourse(courseId);
    const query = text(url.searchParams.get('q'));
    if (!query) {
      sendJson(res, 200, { ok: true, query: '', results: [], total: 0 });
      return;
    }
    const visibleIds = new Set(visibleLessons(course.id).map((lesson) => lesson.id));
    const found = knowledgeIndex.search({
      query,
      courseIds: [course.id],
      docTypes: ['slide', 'asr'],
      limit: Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 50)
    });
    const results = found.results.filter(
      (item) => !item.lessonId || visibleIds.has(item.lessonId)
    );
    sendJson(res, 200, { ok: true, query: found.query, results, total: results.length });
  });

  route('GET', /^\/api\/zhiyun\/sync\/status$/, async ({ res, url }) => {
    const courseId = text(url.searchParams.get('courseId'));
    if (courseId) requireCourse(courseId);
    sendJson(res, 200, {
      ok: true,
      ...zhiyunAutoSync.getStatus(courseId ? [courseId] : [])
    });
  });

  route('POST', /^\/api\/zhiyun\/sync\/run$/, async ({ req, res }) => {
    const body = await readJson(req);
    const courseId = text(body.courseId || body.course_id);
    if (courseId) requireCourse(courseId);
    const result = await zhiyunAutoSync.runOnce({
      force: body.force !== false,
      courseIds: courseId ? [courseId] : []
    });
    sendJson(res, 200, { ok: true, ...result });
  });

  route('POST', /^\/api\/local-data\/clear$/, async ({ res }) => {
    db.exec('BEGIN');
    try {
      db.exec(`
        DELETE FROM copilot_messages;
        DELETE FROM materials;
        DELETE FROM assignments;
        DELETE FROM collection_jobs;
        DELETE FROM lessons;
        DELETE FROM zhiyun_bindings;
        DELETE FROM courses;
        DELETE FROM sync_logs;
      `);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 回滚失败时保留原始异常 */
      }
      throw error;
    }
    settingsStore.update({
      academicCalendar: null,
      localTermStart: '',
      timetableImport: null,
      onboardingCompleted: false,
      demoMode: false
    });
    try {
      rmSync(path.join(resolvedDataDir, 'files'), { recursive: true, force: true });
    } catch {
      /* 文件目录清理失败不应阻塞数据记录清理 */
    }
    knowledgeIndex.rebuild();
    sendJson(res, 200, { ok: true, counts: counts() });
  });

  route('POST', /^\/api\/demo\/seed$/, async ({ res }) => {
    const seeded = seedDemoData(db);
    knowledgeIndex.rebuild();
    sendJson(res, 200, {
      ok: true,
      counts: {
        ...counts(),
        // 前端演示提示会直接读 counts.assignments（总数），与 bootstrap 的
        // totalAssignments 同义；两个名字都保留，避免调用方混淆。
        assignments: seeded.assignments
      }
    });
  });

  route('POST', /^\/api\/demo\/clear$/, async ({ res }) => {
    clearDemoData(db);
    knowledgeIndex.rebuild();
    sendJson(res, 200, { ok: true });
  });

  route('PUT', /^\/api\/zju\/credentials$/, async ({ req, res }) => {
    const body = await readJson(req);
    if (body.identityType !== undefined && !IDENTITY_TYPES.includes(text(body.identityType))) {
      throw httpError("identityType 仅支持 'yjsy'", 400);
    }
    vault.setCredentials({ username: body.username, password: body.password });
    if (body.identityType !== undefined) {
      settingsStore.update({ identityType: text(body.identityType) });
    }
    zhiyunAutoSync.wake();
    sendJson(res, 200, {
      vault: vault.getPublicStatus(),
      settings: settingsStore.getAll()
    });
  });

  route('DELETE', /^\/api\/zju\/credentials$/, async ({ res }) => {
    vault.clearCredentials();
    zhiyunAutoSync.wake();
    sendJson(res, 200, { vault: vault.getPublicStatus() });
  });

  route('POST', /^\/api\/zju\/test$/, async ({ req, res }) => {
    const body = await readJson(req);
    if (body.identityType !== undefined && !IDENTITY_TYPES.includes(text(body.identityType))) {
      throw httpError("identityType 仅支持 'yjsy'", 400);
    }
    const username = text(body.username);
    const password = text(body.password);
    if (username && password) {
      vault.setCredentials({ username, password });
    }
    if (body.identityType !== undefined) {
      settingsStore.update({ identityType: text(body.identityType) });
    }
    const result = await syncEngine.testConnection({
      username,
      password,
      identityType: text(body.identityType),
      authcode: text(body.authcode),
      execution: text(body.execution)
    });
    sendJson(res, 200, result);
  });

  route('POST', /^\/api\/zju\/sync$/, async ({ req, res }) => {
    const body = await readJson(req);
    const options = {
      sources: body.sources,
      authcode: text(body.authcode),
      execution: text(body.execution),
      autoAlign: body.autoAlign === undefined ? true : booleanFlag(body.autoAlign, true)
    };

    if (body.async === true) {
      if (syncEngine.isRunning()) {
        sendJson(res, 200, {
          ok: true,
          started: false,
          progress: syncEngine.getProgress()
        });
        return;
      }
      const task = syncEngine
        .runSync(options)
        .then(() => {
          knowledgeIndex.rebuild();
          maybeAutoExport();
        })
        .catch(() => null);
      void task;
      sendJson(res, 200, {
        ok: true,
        started: true,
        progress: syncEngine.getProgress()
      });
      return;
    }

    const result = await syncEngine.runSync(options);
    knowledgeIndex.rebuild();
    maybeAutoExport();
    sendJson(res, 200, result);
  });

  route('GET', /^\/api\/zju\/sync\/status$/, async ({ res }) => {
    sendJson(res, 200, {
      progress: syncEngine.getProgress(),
      logs: recentSyncLogs(20)
    });
  });

  route('GET', /^\/api\/models$/, async ({ res }) => {
    sendJson(res, 200, {
      models: llmStore.listModels({ redact: true }),
      bindings: llmStore.getBindings()
    });
  });

  route('POST', /^\/api\/models$/, async ({ req, res }) => {
    const body = await readJson(req);
    const model = llmStore.upsertModel(body);
    sendJson(res, 200, {
      model,
      models: llmStore.listModels({ redact: true }),
      bindings: llmStore.getBindings()
    });
  });

  route('PUT', /^\/api\/models\/bindings$/, async ({ req, res }) => {
    const body = await readJson(req);
    sendJson(res, 200, { bindings: llmStore.setBindings(body) });
  });

  route('POST', /^\/api\/models\/test$/, async ({ req, res }) => {
    const body = await readJson(req);
    const modelId = text(body.modelId);
    let provider;
    if (modelId) {
      const model = llmStore.getModel(modelId, { redact: false });
      if (!model) throw httpError('模型不存在', 404);
      provider = model;
    } else {
      if (!text(body.protocol) || !text(body.baseUrl) || !text(body.model)) {
        throw httpError('请提供 modelId，或完整的 protocol / baseUrl / model', 400);
      }
      provider = {
        id: 'inline-test',
        name: text(body.name) || '临时测试模型',
        protocol: text(body.protocol),
        baseUrl: text(body.baseUrl),
        apiKey: String(body.apiKey || ''),
        model: text(body.model),
        maxTokens: Number(body.maxTokens) || 1024,
        temperature: null,
        timeoutMs: 15000,
        supportsVision: false
      };
    }

    const result = await testModelConnection(provider, { fetchImpl });
    if (modelId) {
      try {
        llmStore.updateStatus(
          modelId,
          result.ok ? `ok · ${result.latencyMs}ms` : `失败：${result.error || '连接失败'}`
        );
      } catch {
        /* 状态写入失败不影响测试结果 */
      }
    }
    sendJson(res, 200, {
      ok: result.ok === true,
      latencyMs: Number(result.latencyMs) || 0,
      model: result.model || '',
      protocol: result.protocol || '',
      reply: result.reply || '',
      error: result.ok ? '' : String(result.error || '连接失败')
    });
  });

  route('DELETE', /^\/api\/models\/([^/]+)$/, async ({ res, params }) => {
    llmStore.deleteModel(decodeSegment(params[0]));
    sendJson(res, 200, {
      ok: true,
      models: llmStore.listModels({ redact: true }),
      bindings: llmStore.getBindings()
    });
  });

  route('GET', /^\/api\/parsers$/, async ({ res }) => {
    sendJson(res, 200, { parsers: parserStore.listParsers({ redact: true }) });
  });

  route('POST', /^\/api\/parsers$/, async ({ req, res }) => {
    const body = await readJson(req);
    const parser = parserStore.upsertParser(body);
    sendJson(res, 200, {
      parser,
      parsers: parserStore.listParsers({ redact: true })
    });
  });

  route('DELETE', /^\/api\/parsers\/([^/]+)$/, async ({ res, params }) => {
    parserStore.deleteParser(decodeSegment(params[0]));
    sendJson(res, 200, {
      ok: true,
      parsers: parserStore.listParsers({ redact: true })
    });
  });

  route('GET', /^\/api\/courses$/, async ({ res }) => {
    const rows = db.prepare('SELECT * FROM courses ORDER BY name COLLATE NOCASE, id').all();
    sendJson(res, 200, { courses: rows.map(courseWithCounts) });
  });

  route('POST', /^\/api\/schedule\/reconcile\/preview$/, async ({ res }) => {
    const result = await reconcileSchedulesFromRemarks({
      db,
      llmStore,
      academicCalendar: settingsStore.getAll().academicCalendar,
      fetchImpl
    });
    sendJson(res, 200, result);
  });

  route('POST', /^\/api\/schedule\/reconcile\/apply$/, async ({ req, res }) => {
    const body = await readJson(req);
    const updates = Array.isArray(body?.updates) ? body.updates : [];
    if (!updates.length) throw httpError('请至少选择一条要应用的课表调整', 400);
    const lock = body.lock !== false;
    const ts = nowIso();
    let updatedCount = 0;

    for (const item of updates) {
      const courseId = text(item?.courseId);
      if (!courseId || !Array.isArray(item?.schedule)) continue;
      const existing = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId);
      if (!existing) continue;
      db.prepare(
        `UPDATE courses SET schedule_json = ?, source_locked = ?, updated_at = ? WHERE id = ?`
      ).run(JSON.stringify(item.schedule), lock ? 1 : 0, ts, courseId);
      updatedCount += 1;
    }

    if (updatedCount > 0) knowledgeIndex.rebuild();
    const rows = db.prepare('SELECT * FROM courses ORDER BY name COLLATE NOCASE, id').all();
    sendJson(res, 200, {
      ok: true,
      updatedCount,
      courses: rows.map(courseWithCounts)
    });
  });

  route('POST', /^\/api\/courses$/, async ({ req, res }) => {
    const body = await readJson(req);
    const name = text(body.name);
    if (!name) throw httpError('请填写课程名称', 400);

    let credits = null;
    if (body.credits !== undefined && body.credits !== null && body.credits !== '') {
      credits = Number(body.credits);
      if (!Number.isFinite(credits)) throw httpError('学分需要是数字', 400);
    }
    const schedule = body.schedule === undefined ? [] : body.schedule;
    if (!Array.isArray(schedule)) throw httpError('上课时间需要是数组', 400);
    const rules = body.rules === undefined ? {} : body.rules;
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
      throw httpError('课程要求需要是对象', 400);
    }
    const description = text(body.description);

    const id = `course_${randomUUID().slice(0, 12)}`;
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO courses(
         id, name, code, teacher, semester, campus, location, description, credits, color,
         source_ids, schedule_json, rules_json, source_locked, is_demo,
         last_synced_at, updated_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,'',?)`
    ).run(
      id,
      name,
      text(body.code),
      text(body.teacher),
      text(body.semester),
      text(body.campus),
      text(body.location),
      description,
      credits,
      text(body.color) || '#1D5BBF',
      JSON.stringify({}),
      JSON.stringify(schedule),
      JSON.stringify(rules),
      timestamp
    );

    knowledgeIndex.rebuild();
    const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    sendJson(res, 200, { course: courseWithCounts(row) });
  });

  route('GET', /^\/api\/courses\/([^/]+)\/markdown$/, async ({ res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const lessons = visibleLessons(course.id);
    const assignments = db
      .prepare(
        "SELECT * FROM assignments WHERE course_id = ? ORDER BY CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date, due_time"
      )
      .all(course.id);
    const materials = db
      .prepare('SELECT * FROM materials WHERE course_id = ? ORDER BY name')
      .all(course.id);
    const markdown = renderCourseBundleMarkdown(course, lessons, assignments, materials);
    sendJson(res, 200, {
      filename: `${sanitizeFilename(course.name, '课程')}-课程包.md`,
      markdown
    });
  });

  route('GET', /^\/api\/courses\/([^/]+)$/, async ({ res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const lessons = visibleLessons(course.id);
    const assignments = db
      .prepare(
        `SELECT a.*, c.name AS course_name, c.color AS course_color, l.title AS lesson_title
         FROM assignments a
         LEFT JOIN courses c ON c.id = a.course_id
         LEFT JOIN lessons l ON l.id = a.lesson_id
         WHERE a.course_id = ?
         ORDER BY a.completed ASC, CASE WHEN a.due_date = '' THEN 1 ELSE 0 END, a.due_date, a.due_time`
      )
      .all(course.id);
    const materials = db
      .prepare('SELECT * FROM materials WHERE course_id = ? ORDER BY name COLLATE NOCASE, id')
      .all(course.id);
    sendJson(res, 200, {
      course: courseWithCounts(course),
      lessons: lessons.map(mapLesson),
      assignments: assignments.map(mapAssignment),
      materials: materials.map(mapMaterial),
      detectedClues: scanCourseClues({
        course,
        lessons,
        existingAssignments: assignments,
        limit: 20
      })
    });
  });

  route('POST', /^\/api\/courses\/([^/]+)\/scan-assignments$/, async ({ req, res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const body = await readJson(req);
    const useAi = Boolean(body?.useAi);
    const lessons = visibleLessons(course.id);
    const assignments = db
      .prepare('SELECT * FROM assignments WHERE course_id = ?')
      .all(course.id);
    const clues = scanCourseClues({
      course,
      lessons,
      existingAssignments: assignments,
      limit: 24
    });

    if (!useAi) {
      sendJson(res, 200, {
        ok: true,
        mode: 'rules',
        clues,
        extractedAssignments: [],
        assessmentSummary: ''
      });
      return;
    }

    const model =
      llmStore.resolveForRole('copilot') ||
      llmStore.resolveForRole('align') ||
      llmStore.resolveForRole('timetable');
    if (!model) {
      throw httpError('尚未配置模型，请先在「设置 → 课表模型」配置后再使用 AI 精提作业与考核。', 400);
    }

    const rulesObj = parseJson(course.rules_json, {}) || {};
    const courseRemark = text(rulesObj.notes || rulesObj.assessment || '');
    const lessonById = new Map(lessons.map((l) => [l.id, l]));
    const evidenceLines = clues.slice(0, 22).map((clue, idx) => {
      const lesson = lessonById.get(clue.lessonId);
      const asr = lesson ? parseJson(lesson.asr_json, []) : [];
      let contextQuote = clue.quote;
      if (Array.isArray(asr) && asr.length) {
        const hitIdx = asr.findIndex((seg) => Math.abs((Number(seg.startSec) || 0) - clue.startSec) <= 2);
        if (hitIdx >= 0) {
          contextQuote = asr
            .slice(Math.max(0, hitIdx - 4), Math.min(asr.length, hitIdx + 6))
            .map((seg) => text(seg.text))
            .filter(Boolean)
            .join(' ');
        }
      }
      const sec = Math.max(0, Math.round(Number(clue.startSec) || 0));
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      return `${idx + 1}. [lessonId=${clue.lessonId} 第${clue.lessonIndex || 1}讲 ${clue.lessonDate || ''} P.${clue.page || '?'} ${mm}:${ss}] ${contextQuote.slice(0, 520)}`;
    });

    if (!evidenceLines.length && !courseRemark) {
      sendJson(res, 200, {
        ok: true,
        mode: 'ai',
        modelUsed: model.model || model.name || '',
        clues: [],
        extractedAssignments: [],
        assessmentSummary: '',
        message: '本课程暂无可供分析的课堂转写或教务备注。'
      });
      return;
    }

    const prompt = [
      `课程：${course.name}（教师：${course.teacher || '未知'}，学期：${course.semester || '未知'}）`,
      courseRemark ? `教务备注/课程规则：${courseRemark}` : '',
      '以下是从本课多讲智云/本地语音转写（ASR）中初筛出的带上下文原话片段（含语音识别谐音错字，且混杂了老师举例子、闲聊或案例背景）：',
      evidenceLines.join('\n') || '（无课堂原话片段）',
      '',
      '提取要求（宁缺毋滥）：',
      '1. 严格剔除一切非本课真实布置的噪音：例如“假如说我举个例子…”、闲聊吐槽、讲别的班或企业案例、历史事件时间等，绝不把举例当作业；',
      '2. 跨讲次合并同一项作业：如果第 1、2、3 讲反复提到同一项大作业/报告，合并为 1 条完整清晰的记录，不要拆成多条重复项；',
      '3. 在 title、description 和 assessmentSummary 中修正明显的 ASR 同音错字（如“文字转30% 汇报赚20%”写规范为“文字报告占 30%，课堂汇报占 20%”），但在 evidence 字段保留最关键的一句原始转写供核验；',
      '4. 严禁编造日期、比例或提交渠道；未明确说明的字段留空字符串；',
      '5. 只输出单个合法 JSON 对象（不要 markdown 代码块或额外解释）：',
      '{"extractedAssignments":[{"title":"简洁规范的作业名称","description":"合并后的完整要求（占比、字数、格式、分组等）","dueDate":"YYYY-MM-DD或空字符串","dueTime":"HH:MM或空字符串","dueText":"原文截止时间表述","submitMethod":"提交方式或空字符串","lessonId":"最主要出处对应的lessonId","sourceRef":"如 第3讲 P.1 · 07:13","evidence":"支撑原话摘录"}],"assessmentSummary":"1-3句干净规范的课程考核方式与成绩占比总结（无明确证据则留空）"}'
    ]
      .filter(Boolean)
      .join('\n');

    const reply = await chatCompletion(model, {
      messages: [
        {
          role: 'system',
          content:
            '你是高精度的大学课程作业与考核结构化提取引擎。宁缺毋滥：彻底过滤举例与闲聊，跨讲合并重复提及的同一作业，输出干净规范的单个 JSON 对象。'
        },
        { role: 'user', content: prompt }
      ],
      temperature: 0.1,
      maxTokens: 1600,
      fetchImpl
    });

    let parsed = {};
    const rawText = text(reply?.content || '');
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]) || {};
      } catch {
        parsed = {};
      }
    }
    const extractedAssignments = (Array.isArray(parsed.extractedAssignments) ? parsed.extractedAssignments : [])
      .filter((item) => item && text(item.title))
      .map((item) => ({
        title: text(item.title),
        description: text(item.description),
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(text(item.dueDate)) ? text(item.dueDate) : '',
        dueTime: /^\d{1,2}:\d{2}$/.test(text(item.dueTime)) ? text(item.dueTime) : '',
        dueText: text(item.dueText),
        submitMethod: text(item.submitMethod),
        lessonId: lessonById.has(text(item.lessonId)) ? text(item.lessonId) : '',
        sourceRef: text(item.sourceRef),
        evidence: text(item.evidence)
      }));

    sendJson(res, 200, {
      ok: true,
      mode: 'ai',
      modelUsed: model.model || model.name || '',
      clues,
      extractedAssignments,
      assessmentSummary: text(parsed.assessmentSummary)
    });
  });

  route('PATCH', /^\/api\/courses\/([^/]+)$/, async ({ req, res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const body = await readJson(req);
    const updates = [];
    const values = [];

    const setField = (column, value) => {
      updates.push(`${column} = ?`);
      values.push(value);
    };

    if (body.name !== undefined) {
      const name = text(body.name);
      if (!name) throw httpError('请填写课程名称', 400);
      setField('name', name);
    }
    for (const [key, column] of [
      ['code', 'code'],
      ['teacher', 'teacher'],
      ['semester', 'semester'],
      ['campus', 'campus'],
      ['location', 'location'],
      ['description', 'description']
    ]) {
      if (body[key] !== undefined) setField(column, text(body[key]));
    }
    if (body.color !== undefined) setField('color', text(body.color) || '#1D5BBF');
    if (body.credits !== undefined) {
      let credits = null;
      if (body.credits !== null && body.credits !== '') {
        credits = Number(body.credits);
        if (!Number.isFinite(credits)) throw httpError('学分需要是数字', 400);
      }
      setField('credits', credits);
    }
    if (body.schedule !== undefined) {
      if (!Array.isArray(body.schedule)) throw httpError('上课时间需要是数组', 400);
      setField('schedule_json', JSON.stringify(body.schedule));
    }
    if (body.rules !== undefined) {
      if (!body.rules || typeof body.rules !== 'object' || Array.isArray(body.rules)) {
        throw httpError('课程要求需要是对象', 400);
      }
      setField('rules_json', JSON.stringify(body.rules));
    }

    if (updates.length) {
      db.prepare(
        `UPDATE courses SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`
      ).run(...values, nowIso(), course.id);
      knowledgeIndex.rebuild();
    }
    const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(course.id);
    sendJson(res, 200, { course: courseWithCounts(row) });
  });

  route('DELETE', /^\/api\/courses\/([^/]+)$/, async ({ res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    db.prepare('DELETE FROM courses WHERE id = ?').run(course.id);
    knowledgeIndex.rebuild();
    sendJson(res, 200, { ok: true });
  });

  route('POST', /^\/api\/courses\/([^/]+)\/lessons$/, async ({ req, res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const body = await readJson(req);

    const maxIndex =
      Number(
        db
          .prepare('SELECT MAX(index_num) AS max_index FROM lessons WHERE course_id = ?')
          .get(course.id)?.max_index
      ) || 0;
    let indexNum = Number(body.indexNum ?? body.index_num);
    if (!Number.isFinite(indexNum) || indexNum <= 0) indexNum = maxIndex + 1;
    indexNum = Math.round(indexNum);

    const replayUrlRaw = text(body.replayUrl ?? body.replay_url);
    if (replayUrlRaw && !/^https?:\/\//i.test(replayUrlRaw)) {
      throw httpError('回放链接必须以 http:// 或 https:// 开头', 400);
    }

    const lessonId = `lesson_${randomUUID().slice(0, 12)}`;
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO lessons(
         id, course_id, index_num, title, date, start_time, end_time, location,
         lecturer, zhiyun_course_id, zhiyun_sub_id, replay_url, asr_status,
         ppt_status, note_status, summary, notes_json, slides_json, asr_json,
         updated_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'none','none','none','','{}','[]','[]',?)`
    ).run(
      lessonId,
      course.id,
      indexNum,
      text(body.title) || `第 ${indexNum} 讲`,
      text(body.date),
      text(body.startTime ?? body.start_time),
      text(body.endTime ?? body.end_time),
      text(body.location),
      text(body.lecturer),
      text(body.zhiyunCourseId ?? body.zhiyun_course_id),
      text(body.zhiyunSubId ?? body.zhiyun_sub_id),
      replayUrlRaw,
      timestamp
    );

    knowledgeIndex.upsertLesson(lessonId);
    const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    sendJson(res, 200, { lesson: mapLesson(row) });
  });

  route('GET', /^\/api\/lessons\/([^/]+)\/markdown$/, async ({ res, params }) => {
    const lesson = requireLesson(decodeSegment(params[0]));
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(lesson.course_id);
    if (!course) throw httpError('课程不存在', 404);
    const assignments = db
      .prepare('SELECT * FROM assignments WHERE lesson_id = ? ORDER BY due_date, due_time')
      .all(lesson.id);
    const markdown = renderLessonMarkdown(course, lesson, assignments);
    sendJson(res, 200, {
      filename: `${sanitizeFilename(course.name, '课程')}-${String(lesson.index_num || 1).padStart(
        2,
        '0'
      )}-${sanitizeFilename(lesson.title, '课次')}.md`,
      markdown
    });
  });

  route('POST', /^\/api\/lessons\/([^/]+)\/align$/, async ({ req, res, params }) => {
    const lessonId = decodeSegment(params[0]);
    requireLesson(lessonId);
    const body = await readJson(req);
    const { analysis } = await alignLesson(lessonId, { style: text(body.style) });
    const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    const assignments = assignmentRowsForLesson(lessonId);
    sendJson(res, 200, {
      ok: true,
      lesson: mapLesson(lesson),
      analysis,
      assignments: assignments.map(mapAssignment)
    });
  });

  route('POST', /^\/api\/lessons\/([^/]+)\/annotations$/, async ({ req, res, params }) => {
    const lessonId = decodeSegment(params[0]);
    const body = await readJson(req);
    const hasPage = body.page !== undefined && body.page !== null && String(body.page).trim() !== '';
    const page = hasPage ? Number(body.page) : null;
    if (hasPage && (!Number.isInteger(page) || page < 1)) {
      throw httpError('page 必须是正整数', 400);
    }
    const hasText = Object.prototype.hasOwnProperty.call(body, 'text');
    const hasTag = Object.prototype.hasOwnProperty.call(body, 'tag');
    if (!hasText && !hasTag) {
      throw httpError('至少需要提供 text 或 tag 字段', 400);
    }
    const bodyText = hasText ? text(body.text).slice(0, 4000) : null;
    const allowedTags = new Set(['', 'key', 'exam', 'question']);
    let tagValue = null;
    if (hasTag) {
      const rawTag = String(body.tag ?? '').trim();
      if (!allowedTags.has(rawTag)) {
        throw httpError('无效的页面标记类型，仅支持 key / exam / question 或空值', 400);
      }
      tagValue = rawTag;
    }

    let changed = false;
    let manual = {};
    db.exec('BEGIN IMMEDIATE');
    try {
      const lesson = requireLesson(lessonId);
      const slides = parseJson(lesson.slides_json, []);
      if (hasPage && Array.isArray(slides) && slides.length > 0) {
        const knownPages = new Set(slides.map((s) => Number(s && s.page)).filter(Number.isFinite));
        if (knownPages.size > 0 && !knownPages.has(page)) {
          throw httpError(`第 ${page} 页不存在于本讲课件中`, 400);
        }
      }
      const notes = parseJson(lesson.notes_json, {});
      manual = notes && typeof notes.manual === 'object' && notes.manual ? { ...notes.manual } : {};
      const pageNotes = Array.isArray(manual.pageNotes) ? manual.pageNotes.slice() : [];
      if (hasPage) {
        const existing = pageNotes.find((item) => Number(item.page) === page) || {};
        const prevText = String(existing.text || '');
        const prevTag = String(existing.tag || '');
        const nextText = bodyText !== null ? bodyText : prevText;
        const nextTag = tagValue !== null ? tagValue : prevTag;
        if (nextText !== prevText || nextTag !== prevTag) {
          changed = true;
          const next = pageNotes.filter((item) => Number(item.page) !== page);
          if (nextText || nextTag) {
            next.push({ page, text: nextText, tag: nextTag, updatedAt: new Date().toISOString() });
          }
          manual.pageNotes = next.sort((a, b) => Number(a.page) - Number(b.page));
        }
      } else if (bodyText !== null) {
        const prevLecture = String(manual.lectureNote || '');
        if (bodyText !== prevLecture) {
          changed = true;
          manual.lectureNote = bodyText;
        }
      }
      if (changed) {
        manual.updatedAt = new Date().toISOString();
        notes.manual = manual;
        db.prepare('UPDATE lessons SET notes_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(notes),
          new Date().toISOString(),
          lesson.id
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 事务已结束 */
      }
      throw error;
    }

    if (changed) {
      knowledgeIndex.upsertLesson(lessonId);
    }
    const updated = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    sendJson(res, 200, { ok: true, changed, lesson: mapLesson(updated), manual });
  });

  route('POST', /^\/api\/lessons\/([^/]+)\/asr-page$/, async ({ req, res, params }) => {
    const lessonId = decodeSegment(params[0]);
    const body = await readJson(req);
    const segIndex = Number(body.index);
    if (!Number.isInteger(segIndex) || segIndex < 0) {
      throw httpError('字幕段序号必须为非负整数', 400);
    }
    const rawPage = body.page;
    const clearPage = rawPage === null || rawPage === undefined || rawPage === '' || rawPage === 0;
    const targetPage = clearPage ? null : Number(rawPage);
    if (!clearPage && (!Number.isInteger(targetPage) || targetPage <= 0)) {
      throw httpError('目标页码必须为正整数或留空', 400);
    }

    let changed = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      const lesson = requireLesson(lessonId);
      const slides = parseJson(lesson.slides_json, []);
      const asr = parseJson(lesson.asr_json, []);
      if (!Array.isArray(asr) || segIndex >= asr.length) {
        throw httpError('指定的字幕段不存在', 404);
      }
      if (!clearPage) {
        const validPages = new Set(
          (Array.isArray(slides) ? slides : []).map((s) => Number(s?.page)).filter((n) => Number.isInteger(n) && n > 0)
        );
        if (validPages.size && !validPages.has(targetPage)) {
          throw httpError(`第 ${targetPage} 页不存在`, 400);
        }
      }
      const prev = asr[segIndex]?.page ?? null;
      if (prev !== targetPage) {
        asr[segIndex] = { ...asr[segIndex], page: targetPage };
        changed = true;
        db.prepare('UPDATE lessons SET asr_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(asr),
          nowIso(),
          lessonId
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 事务已结束 */
      }
      throw error;
    }

    if (changed) {
      knowledgeIndex.upsertLesson(lessonId);
    }
    const updated = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    sendJson(res, 200, { ok: true, changed, lesson: mapLesson(updated) });
  });

  function tokenizeForMatch(input) {
    const raw = String(input || '').toLowerCase().normalize('NFKC');
    const tokens = new Set();
    const segments = raw.match(/[\u4e00-\u9fff]+|[a-z0-9_]+/g) || [];
    for (const seg of segments) {
      if (/^[\u4e00-\u9fff]+$/.test(seg)) {
        if (seg.length === 1) continue;
        for (let i = 0; i < seg.length - 1; i += 1) tokens.add(seg.slice(i, i + 2));
      } else if (seg.length >= 2) {
        tokens.add(seg);
      }
    }
    return tokens;
  }

  function autoBindAsrToSlides(slides, asr, { mode = 'keyword', overwrite = false } = {}) {
    if (!Array.isArray(slides) || !slides.length || !Array.isArray(asr) || !asr.length) {
      return { boundCount: 0, asr };
    }
    const orderedSlides = slides
      .map((s) => ({
        page: Number(s?.page),
        tokens: tokenizeForMatch(
          `${s?.title || ''} ${(Array.isArray(s?.pptBullets) ? s.pptBullets : []).join(' ')}`
        )
      }))
      .filter((s) => Number.isInteger(s.page) && s.page > 0);
    if (!orderedSlides.length) return { boundCount: 0, asr };

    let boundCount = 0;
    const nextAsr = asr.map((seg, idx) => {
      const hasPage = Number.isInteger(Number(seg?.page)) && Number(seg.page) > 0;
      if (hasPage && !overwrite) return seg;

      if (mode === 'distribute') {
        const slot = Math.min(
          orderedSlides.length - 1,
          Math.floor((idx * orderedSlides.length) / asr.length)
        );
        const targetPage = orderedSlides[slot].page;
        if (seg?.page !== targetPage) boundCount += 1;
        return { ...seg, page: targetPage };
      }

      const segTokens = tokenizeForMatch(seg?.text || '');
      if (!segTokens.size) return seg;
      let bestPage = null;
      let bestScore = 0;
      for (const slide of orderedSlides) {
        let score = 0;
        for (const tok of segTokens) {
          if (slide.tokens.has(tok)) score += /^[a-z0-9_]{3,}$/.test(tok) ? 2 : 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestPage = slide.page;
        }
      }
      if (bestPage && bestScore >= 2) {
        if (seg?.page !== bestPage) boundCount += 1;
        return { ...seg, page: bestPage };
      }
      return seg;
    });

    return { boundCount, asr: nextAsr };
  }

  route('POST', /^\/api\/lessons\/([^/]+)\/asr-auto-bind$/, async ({ req, res, params }) => {
    const lessonId = decodeSegment(params[0]);
    const body = await readJson(req);
    const mode = body.mode === 'distribute' ? 'distribute' : 'keyword';
    const overwrite = Boolean(body.overwrite);
    let boundCount = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      const lesson = requireLesson(lessonId);
      const slides = parseJson(lesson.slides_json, []);
      const asr = parseJson(lesson.asr_json, []);
      const result = autoBindAsrToSlides(slides, asr, { mode, overwrite });
      boundCount = result.boundCount;
      if (boundCount > 0) {
        db.prepare('UPDATE lessons SET asr_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(result.asr),
          nowIso(),
          lessonId
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 事务已结束 */
      }
      throw error;
    }
    if (boundCount > 0) {
      knowledgeIndex.upsertLesson(lessonId);
    }
    const updated = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    sendJson(res, 200, { ok: true, boundCount, mode, lesson: mapLesson(updated) });
  });

  route('GET', /^\/api\/lessons\/([^/]+)$/, async ({ res, params }) => {
    const lesson = requireLesson(decodeSegment(params[0]));
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(lesson.course_id);
    const assignments = assignmentRowsForLesson(lesson.id);
    const materials = db
      .prepare('SELECT * FROM materials WHERE lesson_id = ? ORDER BY name COLLATE NOCASE, id')
      .all(lesson.id);
    sendJson(res, 200, {
      lesson: mapLesson(lesson),
      course: mapCourse(course),
      assignments: assignments.map(mapAssignment),
      materials: materials.map(mapMaterial),
      detectedClues: scanCourseClues({
        course,
        lessons: [lesson],
        existingAssignments: assignments,
        limit: 10
      })
    });
  });

  route('GET', /^\/api\/assignments$/, async ({ res }) => {
    const rows = db
      .prepare(
        `SELECT a.*, c.name AS course_name, c.color AS course_color, l.title AS lesson_title
         FROM assignments a
         LEFT JOIN courses c ON c.id = a.course_id
         LEFT JOIN lessons l ON l.id = a.lesson_id
         ORDER BY a.completed ASC, a.due_date ASC, a.due_time ASC, a.title ASC`
      )
      .all();
    sendJson(res, 200, { assignments: rows.map(mapAssignment) });
  });

  route('POST', /^\/api\/assignments$/, async ({ req, res }) => {
    const body = await readJson(req);
    const courseId = text(body.courseId ?? body.course_id);
    if (!courseId) throw httpError('请选择课程', 400);
    requireCourse(courseId);

    const title = text(body.title);
    if (!title) throw httpError('请填写作业标题', 400);

    const lessonId = text(body.lessonId ?? body.lesson_id);
    if (lessonId) {
      const lesson = db
        .prepare('SELECT id FROM lessons WHERE id = ? AND course_id = ?')
        .get(lessonId, courseId);
      if (!lesson) throw httpError('课次不属于该课程', 400);
    }

    const source = ASSIGNMENT_SOURCES.includes(text(body.source))
      ? text(body.source)
      : 'manual';
    const id = `asg_${randomUUID().slice(0, 12)}`;
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO assignments(
         id, course_id, lesson_id, title, description, due_date, due_time,
         due_text, submit_method, source, source_ref, evidence, confidence,
         completed, submitted_remote, attachments_json, updated_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)`
    ).run(
      id,
      courseId,
      lessonId,
      title,
      text(body.description),
      text(body.dueDate ?? body.due_date),
      text(body.dueTime ?? body.due_time),
      text(body.dueText ?? body.due_text),
      text(body.submitMethod ?? body.submit_method),
      source,
      text(body.sourceRef ?? body.source_ref),
      text(body.evidence),
      text(body.confidence) || 'high',
      JSON.stringify(Array.isArray(body.attachments) ? body.attachments : []),
      timestamp
    );

    knowledgeIndex.rebuild();
    sendJson(res, 200, { assignment: mapAssignment(assignmentRow(id)) });
  });

  route('PATCH', /^\/api\/assignments\/([^/]+)$/, async ({ req, res, params }) => {
    const id = decodeSegment(params[0]);
    const current = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
    if (!current) throw httpError('作业不存在', 404);
    const body = await readJson(req);

    const updates = [];
    const values = [];
    const setField = (column, value) => {
      updates.push(`${column} = ?`);
      values.push(value);
    };

    if (body.completed !== undefined) setField('completed', booleanFlag(body.completed) ? 1 : 0);
    if (body.title !== undefined) {
      const title = text(body.title);
      if (!title) throw httpError('请填写作业标题', 400);
      setField('title', title);
    }
    if (body.description !== undefined) setField('description', text(body.description));
    if (body.dueDate !== undefined || body.due_date !== undefined) {
      setField('due_date', text(body.dueDate ?? body.due_date));
    }
    if (body.dueTime !== undefined || body.due_time !== undefined) {
      setField('due_time', text(body.dueTime ?? body.due_time));
    }
    if (body.dueText !== undefined || body.due_text !== undefined) {
      setField('due_text', text(body.dueText ?? body.due_text));
    }
    if (body.submitMethod !== undefined || body.submit_method !== undefined) {
      setField('submit_method', text(body.submitMethod ?? body.submit_method));
    }
    if (body.lessonId !== undefined || body.lesson_id !== undefined) {
      const lessonId = text(body.lessonId ?? body.lesson_id);
      if (lessonId) {
        const lesson = db
          .prepare('SELECT id FROM lessons WHERE id = ? AND course_id = ?')
          .get(lessonId, current.course_id);
        if (!lesson) throw httpError('课次不属于该课程', 400);
      }
      setField('lesson_id', lessonId);
    }

    if (updates.length) {
      db.prepare(
        `UPDATE assignments SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`
      ).run(...values, nowIso(), id);
      knowledgeIndex.rebuild();
    }
    sendJson(res, 200, { assignment: mapAssignment(assignmentRow(id)) });
  });

  route('DELETE', /^\/api\/assignments\/([^/]+)$/, async ({ res, params }) => {
    const id = decodeSegment(params[0]);
    const current = db.prepare('SELECT id FROM assignments WHERE id = ?').get(id);
    if (!current) throw httpError('作业不存在', 404);
    db.prepare('DELETE FROM assignments WHERE id = ?').run(id);
    knowledgeIndex.rebuild();
    sendJson(res, 200, { ok: true });
  });

  function slidesFromLocalParts(fileName, parts, { sha256 = '', materialId = '' } = {}) {
    const ext = path.extname(String(fileName || '')).toLowerCase();
    const baseName = path.basename(String(fileName || ''), ext) || '本地资料';
    const rawParts = Array.isArray(parts) ? parts : [];
    if (!rawParts.length) return [];

    // Markdown / 纯文本按二级/一级标题自动拆页，形成可直接逐页批注的讲义卡片
    if (ext === '.md' || ext === '.markdown' || ext === '.txt') {
      const fullText = rawParts
        .map((part) => String(part?.text || '').trim())
        .filter(Boolean)
        .join('\n\n');
      const lines = fullText.split(/\r?\n/);
      const sections = [];
      let current = { title: '', bullets: [] };
      const pushCurrent = () => {
        if (current.title || current.bullets.length) {
          sections.push({
            title: current.title || baseName,
            bullets: current.bullets.length ? current.bullets : [current.title]
          });
        }
      };
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const heading = line.match(/^#{1,3}\s+(.+)$/);
        if (heading) {
          pushCurrent();
          current = { title: heading[1].trim(), bullets: [] };
          continue;
        }
        const cleaned = line.replace(/^[-*•]\s+/, '').trim();
        if (cleaned) current.bullets.push(cleaned);
      }
      pushCurrent();
      if (sections.length) {
        return sections.map((sec, idx) => ({
          page: idx + 1,
          title: sec.title,
          imgUrl: '',
          localPath: '',
          createdSec: 0,
          endSec: 0,
          tags: [],
          pptBullets: sec.bullets.slice(0, 40),
          asrExcerpt: '',
          ...(materialId ? { materialId } : {})
        }));
      }
    }

    return rawParts
      .map((part, idx) => {
        const body = String(part?.text || '').trim();
        const imageFile = typeof part?.imageFile === 'string' ? part.imageFile.trim() : '';
        if (!body && !imageFile) return null;
        const bullets = body
          ? body
              .split(/\r?\n/)
              .map((line) => line.replace(/^[-*•]\s+/, '').trim())
              .filter(Boolean)
              .slice(0, 40)
          : [];
        const loc = String(part?.location || '').trim();
        const firstLine = bullets.find((line) => line.length >= 2 && line.length <= 42) || '';
        const title =
          ext === '.pdf' && firstLine
            ? firstLine
            : loc && loc !== '文本'
              ? `${baseName} · ${loc}`
              : `${baseName} · 第 ${idx + 1} 页`;
        const imgUrl =
          sha256 && /^[a-f0-9]{64}$/.test(sha256) && /^page-\d+\.png$/.test(imageFile)
            ? `/api/files/pdf-pages/${sha256}/${imageFile}`
            : '';
        return {
          page: idx + 1,
          title,
          imgUrl,
          localPath: '',
          createdSec: 0,
          endSec: 0,
          tags: [],
          pptBullets: bullets,
          asrExcerpt: '',
          ...(materialId ? { materialId } : {})
        };
      })
      .filter(Boolean);
  }

  function hydrateLessonFromUpload(lessonId, fileName, extraction, { sha256 = '', materialId = '' } = {}) {
    if (!lessonId) return null;
    const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    if (!lesson) return null;
    const segments = Array.isArray(extraction?.segments) ? extraction.segments : [];
    const parts = Array.isArray(extraction?.parts) ? extraction.parts : [];
    let slides = parseJson(lesson.slides_json, []);
    if (!Array.isArray(slides)) slides = [];
    let asr = parseJson(lesson.asr_json, []);
    if (!Array.isArray(asr)) asr = [];
    let pptStatus = lesson.ppt_status || 'none';
    let asrStatus = lesson.asr_status || 'none';
    let changed = false;

    if (segments.length) {
      const seen = new Set(asr.map((seg) => `${Math.round(Number(seg?.startSec) || 0)}|${String(seg?.text || '').trim()}`));
      for (const seg of segments) {
        const body = String(seg?.text || '').trim();
        if (!body) continue;
        const startSec = Number.isFinite(Number(seg.startSec)) ? Number(seg.startSec) : 0;
        const endSec = Number.isFinite(Number(seg.endSec)) ? Number(seg.endSec) : startSec;
        const key = `${Math.round(startSec)}|${body}`;
        if (seen.has(key)) continue;
        seen.add(key);
        asr.push({ startSec, endSec, text: body, source: 'local', ...(materialId ? { materialId } : {}) });
        changed = true;
      }
      asr.sort((a, b) => (Number(a.startSec) || 0) - (Number(b.startSec) || 0));
      if (asr.length) asrStatus = 'ready';
    } else if (parts.length) {
      const nextSlides = slidesFromLocalParts(fileName, parts, { sha256, materialId });
      if (nextSlides.length) {
        const basePage = slides.reduce((max, item) => Math.max(max, Number(item?.page) || 0), 0);
        for (let i = 0; i < nextSlides.length; i += 1) {
          slides.push({ ...nextSlides[i], page: basePage + i + 1 });
        }
        pptStatus = 'ready';
        changed = true;
      }
    }

    if (slides.length && asr.length) {
      const autoBound = autoBindAsrToSlides(slides, asr, { mode: 'keyword', overwrite: false });
      if (autoBound.boundCount > 0) {
        asr = autoBound.asr;
        changed = true;
      }
    }

    if (changed) {
      db.prepare(
        'UPDATE lessons SET slides_json = ?, asr_json = ?, ppt_status = ?, asr_status = ?, updated_at = ? WHERE id = ?'
      ).run(JSON.stringify(slides), JSON.stringify(asr), pptStatus, asrStatus, nowIso(), lessonId);
    }
    return db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
  }

  route('POST', /^\/api\/courses\/([^/]+)\/materials$/, async ({ req, res, params }) => {
    const course = requireCourse(decodeSegment(params[0]));
    const body = await readJson(req, MATERIAL_BODY_LIMIT);

    const name = text(body.name);
    if (!name) throw httpError('请填写材料文件名', 400);

    let buffer;
    if (typeof body.contentBase64 === 'string' && body.contentBase64.trim()) {
      buffer = Buffer.from(body.contentBase64, 'base64');
    } else if (typeof body.textContent === 'string') {
      buffer = Buffer.from(body.textContent, 'utf8');
    } else {
      throw httpError('缺少文件内容（contentBase64 或 textContent）', 400);
    }
    if (buffer.length > MATERIAL_BODY_LIMIT) throw httpError('文件超过 100 MiB 上限', 413);

    let lessonId = text(body.lessonId ?? body.lesson_id);
    let createdLesson = null;
    if (lessonId) {
      const lesson = db
        .prepare('SELECT * FROM lessons WHERE id = ? AND course_id = ?')
        .get(lessonId, course.id);
      if (!lesson) throw httpError('课次不存在或不属于该课程', 404);
    } else if (text(body.lessonTitle ?? body.lesson_title)) {
      const lessonTitleText = text(body.lessonTitle ?? body.lesson_title);
      const maxIndex =
        Number(
          db
            .prepare('SELECT MAX(index_num) AS max_index FROM lessons WHERE course_id = ?')
            .get(course.id)?.max_index
        ) || 0;
      const requestedIndex = Number(body.lessonIndex ?? body.indexNum ?? body.index_num);
      const titleIndexMatch = lessonTitleText.match(/^第\s*(\d+)\s*讲/);
      const resolvedIndex =
        Number.isInteger(requestedIndex) && requestedIndex > 0
          ? requestedIndex
          : titleIndexMatch && Number(titleIndexMatch[1]) > 0
            ? Number(titleIndexMatch[1])
            : maxIndex + 1;
      const newLessonId = `lesson_${randomUUID().slice(0, 12)}`;
      db.prepare(
        `INSERT INTO lessons(
           id, course_id, index_num, title, date, start_time, end_time, location,
           lecturer, zhiyun_course_id, zhiyun_sub_id, replay_url, asr_status,
           ppt_status, note_status, summary, notes_json, slides_json, asr_json,
           updated_at
         ) VALUES(?,?,?,?,?,?,'','','','','','','none','none','none','','{}','[]','[]',?)`
      ).run(
        newLessonId,
        course.id,
        resolvedIndex,
        lessonTitleText,
        text(body.lessonDate ?? body.lesson_date),
        '',
        nowIso()
      );
      lessonId = newLessonId;
      createdLesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(newLessonId);
    }

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const filesDir = path.join(resolvedDataDir, 'files');
    mkdirSync(filesDir, { recursive: true, mode: 0o700 });
    const filePath = path.join(filesDir, sha256);
    if (!existsSync(filePath)) {
      writeFileSync(filePath, buffer, { mode: 0o600 });
    }

    const extLower = path.extname(name).toLowerCase();
    const isAudioUpload = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.aac']).has(extLower);
    const isPdfUpload = extLower === '.pdf';
    const pdfRenderDir = isPdfUpload ? path.join(resolvedDataDir, 'pdf-pages', sha256) : '';
    const extraction = isAudioUpload
      ? { status: 'ready', parserId: 'local-audio', parts: [], segments: [] }
      : await extractFile(filePath, name, {
          parserStore,
          llmStore,
          fetchImpl,
          renderDir: pdfRenderDir
        });
    const parts = Array.isArray(extraction?.parts) ? extraction.parts : [];
    const segments = Array.isArray(extraction?.segments) ? extraction.segments : [];
    const parseStatus =
      isAudioUpload || (extraction?.status === 'ready' && (parts.length > 0 || segments.length > 0))
        ? 'ready'
        : 'unavailable';
    const parseError =
      parseStatus === 'ready'
        ? ''
        : String(extraction?.failures?.[0]?.error || extraction?.warnings?.[0] || '未能解析出页面或正文').trim();
    const materialId = `material_${randomUUID().slice(0, 12)}`;
    const mimeType = text(body.mimeType) || guessMime(name);
    const timestamp = nowIso();

    db.prepare(
      `INSERT INTO materials(
         id, course_id, lesson_id, name, mime_type, size, sha256, local_path,
         remote_url, source, parse_status, parser_id, parsed_parts_json, created_at
       ) VALUES(?,?,?,?,?,?,?,?,'','local',?,?,?,?)`
    ).run(
      materialId,
      course.id,
      lessonId,
      name,
      mimeType,
      buffer.length,
      sha256,
      filePath,
      parseStatus,
      text(extraction?.parserId),
      JSON.stringify(parts),
      timestamp
    );

    let hydratedLesson = null;
    if (lessonId && body.importToLesson !== false) {
      hydratedLesson = hydrateLessonFromUpload(lessonId, name, extraction, { sha256, materialId });
    }

    knowledgeIndex.rebuild();

    if (body.autoAlign === true && lessonId) {
      try {
        if (llmStore.resolveForRole('align')) {
          await alignLesson(lessonId);
        }
      } catch {
        /* 自动对齐失败绝不能影响上传结果 */
      }
    }

    const row = db.prepare('SELECT * FROM materials WHERE id = ?').get(materialId);
    const targetLessonId = createdLesson?.id || hydratedLesson?.id || '';
    const lessonRow = targetLessonId
      ? db.prepare('SELECT * FROM lessons WHERE id = ?').get(targetLessonId)
      : null;
    sendJson(res, 200, {
      ok: true,
      material: mapMaterial(row),
      ...(parseError ? { parseError } : {}),
      ...(lessonRow ? { lesson: mapLesson(lessonRow) } : {})
    });
  });

  route('GET', /^\/api\/files\/pdf-pages\/([a-f0-9]{64})\/(page-\d+\.png)$/, async ({ res, params }) => {
    const hash = params[0];
    const pageFile = params[1];
    const pagesRoot = path.resolve(resolvedDataDir, 'pdf-pages');
    const targetPath = path.resolve(pagesRoot, hash, pageFile);
    if (!targetPath.startsWith(`${pagesRoot}${path.sep}`) || !existsSync(targetPath)) {
      throw httpError('页面图片不存在', 404);
    }
    const stat = statSync(targetPath);
    if (!stat.isFile()) throw httpError('页面图片不可读取', 404);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400'
    });
    const stream = createReadStream(targetPath);
    stream.on('error', () => {
      try {
        res.destroy();
      } catch {
        /* 已关闭 */
      }
    });
    stream.pipe(res);
  });

  route('GET', /^\/api\/materials\/([^/]+)\/stream$/, async ({ req, res, params }) => {
    const material = db
      .prepare('SELECT * FROM materials WHERE id = ?')
      .get(decodeSegment(params[0]));
    if (!material) throw httpError('材料不存在', 404);
    const localPath = text(material.local_path);
    if (!localPath || !existsSync(localPath)) throw httpError('本地音频文件不存在', 404);
    const stat = statSync(localPath);
    if (!stat.isFile()) throw httpError('本地文件不可读取', 404);
    const total = stat.size;
    const contentType = material.mime_type || guessMime(material.name) || 'application/octet-stream';
    const rangeHeader = String(req.headers.range || '').trim();
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (rangeMatch) {
      const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch[2] ? Math.min(Number(rangeMatch[2]), total - 1) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store'
      });
      createReadStream(localPath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    createReadStream(localPath).pipe(res);
  });

  route('GET', /^\/api\/demo\/audio\/([^/]+)$/, async ({ req, res, params }) => {
    const lessonId = decodeSegment(params[0]);
    const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    if (!lesson) throw httpError('课次不存在', 404);
    const course = db.prepare('SELECT is_demo FROM courses WHERE id = ?').get(lesson.course_id);
    if (!course || !course.is_demo) throw httpError('仅示例课次提供演示音轨', 404);

    // 按需生成 8kHz 8-bit mono WAV 字节范围（内存占用极小），在各 ASR 时间点给出柔和提示音，用于演示时间戳跳转播放
    const sampleRate = 8000;
    const asr = parseJson(lesson.asr_json, []);
    const markers = (Array.isArray(asr) ? asr : [])
      .map((s) => Number(s?.startSec))
      .filter((n) => Number.isFinite(n) && n >= 0);
    const maxSec = Math.max(
      60,
      ...(Array.isArray(asr) ? asr.map((s) => Number(s?.endSec ?? s?.startSec) || 0) : []),
      725
    );
    const durationSec = Math.min(Math.ceil(maxSec), 900);
    const dataLength = durationSec * sampleRate;
    const totalLength = 44 + dataLength;

    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataLength, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(1, 22); // mono
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate, 28);
    header.writeUInt16LE(1, 32);
    header.writeUInt16LE(8, 34); // 8-bit unsigned
    header.write('data', 36);
    header.writeUInt32LE(dataLength, 40);

    const buildSlice = (startByte, endByte) => {
      const len = endByte - startByte + 1;
      const buf = Buffer.alloc(len);
      for (let i = 0; i < len; i += 1) {
        const pos = startByte + i;
        if (pos < 44) {
          buf[i] = header[pos];
          continue;
        }
        const sampleIdx = pos - 44;
        const t = sampleIdx / sampleRate;
        let amp = 0;
        // 在每个 ASR 段落起始的 2.2 秒内播放柔和三和弦提示音，便于听觉确认时间点切换
        for (let mIdx = 0; mIdx < markers.length; mIdx += 1) {
          const dt = t - markers[mIdx];
          if (dt >= 0 && dt < 2.2) {
            const baseFreq = 392 + (mIdx % 3) * 66;
            const env = Math.sin((Math.PI * dt) / 2.2) * 0.45;
            amp += env * (Math.sin(2 * Math.PI * baseFreq * t) + 0.5 * Math.sin(2 * Math.PI * baseFreq * 1.25 * t));
            break;
          }
        }
        if (amp === 0) {
          // 轻微背景底音，表明播放器处于连续播放状态
          amp = 0.04 * Math.sin(2 * Math.PI * 220 * t);
        }
        buf[i] = Math.max(0, Math.min(255, Math.round(128 + amp * 52)));
      }
      return buf;
    };

    const rangeHeader = String(req.headers.range || '').trim();
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (rangeMatch) {
      const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch[2]
        ? Math.min(Number(rangeMatch[2]), totalLength - 1)
        : Math.min(start + 131071, totalLength - 1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalLength) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalLength}` });
        res.end();
        return;
      }
      const chunk = buildSlice(start, end);
      res.writeHead(206, {
        'Content-Type': 'audio/wav',
        'Content-Range': `bytes ${start}-${end}/${totalLength}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunk.length,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store'
      });
      res.end(chunk);
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Accept-Ranges': 'bytes',
      'Content-Length': totalLength,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    const chunkSize = 65536;
    for (let offset = 0; offset < totalLength; offset += chunkSize) {
      const end = Math.min(offset + chunkSize - 1, totalLength - 1);
      res.write(buildSlice(offset, end));
    }
    res.end();
  });

  route('DELETE', /^\/api\/materials\/([^/]+)$/, async ({ res, params }) => {
    const id = decodeSegment(params[0]);
    const material = db.prepare('SELECT * FROM materials WHERE id = ?').get(id);
    if (!material) throw httpError('材料不存在', 404);
    db.prepare('DELETE FROM materials WHERE id = ?').run(id);

    // 同步撤销由该附件导入到讲次中的课件页与字幕段，确保工作台与全文检索即时一致
    const linkedLessonId = text(material.lesson_id);
    if (linkedLessonId) {
      const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(linkedLessonId);
      if (lesson) {
        const slides = parseJson(lesson.slides_json, []);
        const asr = parseJson(lesson.asr_json, []);
        const nextSlides = Array.isArray(slides)
          ? slides
              .filter((s) => String(s?.materialId || '') !== id)
              .map((s, idx) => ({ ...s, page: idx + 1 }))
          : [];
        const nextAsr = Array.isArray(asr)
          ? asr.filter((seg) => String(seg?.materialId || '') !== id)
          : [];
        if (nextSlides.length !== (Array.isArray(slides) ? slides.length : 0) || nextAsr.length !== (Array.isArray(asr) ? asr.length : 0)) {
          const nextPptStatus = nextSlides.length ? 'ready' : 'none';
          const nextAsrStatus = nextAsr.length ? 'ready' : 'none';
          db.prepare(
            'UPDATE lessons SET slides_json = ?, asr_json = ?, ppt_status = ?, asr_status = ?, updated_at = ? WHERE id = ?'
          ).run(
            JSON.stringify(nextSlides),
            JSON.stringify(nextAsr),
            nextPptStatus,
            nextAsrStatus,
            nowIso(),
            linkedLessonId
          );
        }
      }
    }

    // 仅当没有其他材料引用同一份内容哈希且位于 data/files/ 内时才清理磁盘文件
    const sha256 = text(material.sha256);
    const localPath = text(material.local_path);
    if (sha256 && localPath) {
      const remaining = Number(
        db.prepare('SELECT COUNT(*) AS c FROM materials WHERE sha256 = ?').get(sha256)?.c
      ) || 0;
      const filesDir = path.resolve(resolvedDataDir, 'files');
      const resolvedLocal = path.resolve(localPath);
      if (remaining === 0 && resolvedLocal.startsWith(`${filesDir}${path.sep}`) && existsSync(resolvedLocal)) {
        try {
          rmSync(resolvedLocal, { force: true });
        } catch {
          /* 忽略清理失败 */
        }
      }
    }
    knowledgeIndex.rebuild();
    sendJson(res, 200, { ok: true, deletedId: id });
  });

  route('GET', /^\/api\/materials\/([^/]+)\/download$/, async ({ res, params }) => {
    const material = db
      .prepare('SELECT * FROM materials WHERE id = ?')
      .get(decodeSegment(params[0]));
    if (!material) throw httpError('材料不存在', 404);
    const localPath = text(material.local_path);
    if (!localPath) throw httpError('该材料没有本地文件，可通过原始链接访问', 404);
    if (!existsSync(localPath)) throw httpError('本地文件已丢失', 404);
    const stat = statSync(localPath);
    if (!stat.isFile()) throw httpError('本地文件不可读取', 404);

    res.writeHead(200, {
      'Content-Type': material.mime_type || 'application/octet-stream',
      'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
        material.name || 'download'
      )}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    const stream = createReadStream(localPath);
    stream.on('error', () => {
      try {
        res.destroy();
      } catch {
        /* 已关闭 */
      }
    });
    stream.pipe(res);
  });

  route('GET', /^\/api\/copilot\/history$/, async ({ res }) => {
    const rows = db
      .prepare('SELECT * FROM copilot_messages ORDER BY created_at ASC, rowid ASC')
      .all();
    sendJson(res, 200, {
      messages: rows.map((row) => ({
        id: row.id,
        sessionId: row.session_id || 'default',
        role: row.role,
        content: row.content,
        citations: parseJson(row.citations_json, []),
        scope: parseJson(row.scope_json, {}),
        createdAt: row.created_at || ''
      }))
    });
  });

  route('DELETE', /^\/api\/copilot\/history$/, async ({ res }) => {
    db.prepare('DELETE FROM copilot_messages').run();
    sendJson(res, 200, { ok: true });
  });

  route('POST', /^\/api\/copilot\/chat$/, async ({ req, res }) => {
    const body = await readJson(req, SMALL_BODY_LIMIT);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders?.();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        try {
          controller.abort();
        } catch {
          /* 已中止 */
        }
      }
    });

    const emit = (event) => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      } catch {
        /* 客户端断开 */
      }
    };

    try {
      await copilot.ask({
        messages: Array.isArray(body.messages) ? body.messages : [],
        scope: body.scope ?? null,
        sessionId: text(body.sessionId) || 'default',
        signal: controller.signal,
        emit
      });
    } catch (error) {
      emit({ type: 'error', message: String(error?.message || '生成回答失败') });
    } finally {
      if (!res.writableEnded) {
        try {
          res.end();
        } catch {
          /* 已关闭 */
        }
      }
    }
  });

  route('GET', /^\/api\/copilot\/evidence\/([^/]+)$/, async ({ res, params }) => {
    const evidence = knowledgeIndex.getEvidence(decodeSegment(params[0]));
    if (!evidence) throw httpError('引用不存在', 404);
    sendJson(res, 200, { evidence });
  });

  route('GET', /^\/api\/export\/ics$/, async ({ res, url }) => {
    const requestedCourseIds = (url.searchParams.get('courseId') || url.searchParams.get('courseIds') || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    let courseIds = requestedCourseIds;
    if (!courseIds.length) {
      const realCourses = db.prepare('SELECT id FROM courses WHERE is_demo = 0').all().map((r) => String(r.id));
      if (realCourses.length) courseIds = realCourses;
    }
    const includeAssignments = url.searchParams.has('includeAssignments')
      ? booleanFlag(url.searchParams.get('includeAssignments'), true)
      : true;
    const allSettings = settingsStore.getAll() || {};
    const currentTermStart = String(allSettings?.academicCalendar?.currentTerm?.startDate || '').trim();
    const localTermStart = String(allSettings?.localTermStart || '').trim();
    const fallbackMonday = (() => {
      const now = new Date();
      const offset = (now.getDay() + 6) % 7;
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const y = mon.getFullYear();
      const m = String(mon.getMonth() + 1).padStart(2, '0');
      const d = String(mon.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    })();
    const resolvedTermStart = /^\d{4}-\d{2}-\d{2}$/.test(currentTermStart)
      ? currentTermStart
      : /^\d{4}-\d{2}-\d{2}$/.test(localTermStart)
        ? localTermStart
        : fallbackMonday;
    const termStartDates = { '*': resolvedTermStart };
    const bellProfile = ['main', 'engineer', 'auto'].includes(String(allSettings?.bellProfile || ''))
      ? String(allSettings.bellProfile)
      : 'auto';
    const ics = exportScheduleToIcs(db, { courseIds, includeAssignments, termStartDates, bellProfile });
    res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="study-copilot.ics"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': Buffer.byteLength(ics)
    });
    res.end(ics);
  });

  route('GET', /^\/api\/export\/backup$/, async ({ res }) => {
    const courses = db.prepare('SELECT * FROM courses ORDER BY name COLLATE NOCASE').all().map(mapCourse);
    const lessons = db.prepare('SELECT * FROM lessons ORDER BY course_id, date, index_num').all().map(mapLesson);
    const assignments = db.prepare('SELECT * FROM assignments ORDER BY due_date, title').all().map(mapAssignment);
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      note: '求是学伴课程数据归档 JSON（仅含课程、课次、批注与作业结构化文本；不含附件文件、图片、周历、账号密码或 API 密钥；当前仅支持导出归档）',
      courses,
      lessons,
      assignments
    };
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="zju-study-copilot-courses-${new Date().toISOString().slice(0, 10)}.json"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    res.end(body);
  });

  route('POST', /^\/api\/export\/obsidian$/, async ({ req, res }) => {
    const body = await readJson(req);
    const settings = settingsStore.getAll();
    const vaultDir = text(body.vaultDir ?? body.vault_dir) || text(settings.obsidianDir);
    if (!vaultDir) throw httpError('尚未配置 Obsidian 库目录', 400);
    const courseIds = Array.isArray(body.courseIds)
      ? body.courseIds.map((item) => text(item)).filter(Boolean)
      : [];
    const result = exportToObsidianVault(db, vaultDir, { courseIds });
    sendJson(res, 200, {
      ok: true,
      vaultDir: result.vaultDir,
      filesWritten: result.filesWritten
    });
  });

  /* ---------------------------- 请求分发 ---------------------------- */

  function isCrossSite(req) {
    const origin = req.headers.origin;
    if (!origin) return false;
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      return true;
    }
    return originHost !== req.headers.host;
  }

  async function handle(req, res) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: '请求地址不合法' });
      return;
    }

    const pathname = url.pathname;
    const method = String(req.method || 'GET').toUpperCase();

    if (!pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: '接口不存在' });
      return;
    }

    if (MUTATING_METHODS.has(method) && isCrossSite(req)) {
      sendJson(res, 403, { error: '跨站请求被拒绝' });
      return;
    }

    for (const entry of routes) {
      if (entry.method !== method) continue;
      const match = entry.pattern.exec(pathname);
      if (!match) continue;
      const params = match.slice(1).map(decodeSegment);
      try {
        await entry.handler({ req, res, url, params });
      } catch (error) {
        const status = Number(error?.status) || 500;
        const message = error?.message || '服务器内部错误';
        if (res.headersSent) {
          try {
            res.end();
          } catch {
            /* 已结束 */
          }
        } else {
          sendJson(res, status, { error: message });
        }
      }
      return;
    }

    sendJson(res, 404, { error: '接口不存在' });
  }

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    try {
      zhiyunAutoSync.stop();
    } catch {
      /* 已关闭 */
    }
    try {
      timetableImporter.close();
    } catch {
      /* 已关闭 */
    }
    try {
      db.close();
    } catch {
      /* 已关闭 */
    }
  }

  zhiyunAutoSync.start();
  // 服务器重启后也要能从现有课件/ASR 直接检索，而不是等下一次同步。
  try {
    knowledgeIndex.rebuild();
  } catch {
    /* 索引失败不应阻止 API 启动，后续保存/同步会重试 */
  }

  return {
    handle,
    close,
    db,
    vault,
    settingsStore,
    llmStore,
    parserStore,
    knowledgeIndex,
    syncEngine,
    copilot,
    timetableImporter,
    zhiyunBinding,
    zhiyunCollector,
    zhiyunAutoSync,
    dataDir: resolvedDataDir
  };
}

export default createAppApi;
