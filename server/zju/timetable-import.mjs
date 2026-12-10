/**
 * server/zju/timetable-import.mjs
 *
 * 研究生教务「一键导入」：把 timetable-lite 验证过的 fast / advanced 两条链路
 * 正式并入主项目。
 *
 * - fast      : 纯结构化读取 yjsy（kcbMap + sjddList）与官方教学周历；
 * - advanced  : 在结构化结果上用内置模型校准教务 bz 备注；模型无需前端填 Key。
 * - 写入本地 SQLite 的 courses（schedule_json + rules_json.yjsy）与 app_settings
 *   的 academicCalendar / timetableImport 元数据。
 *
 * 设计约定：
 *  - 密码只用于登录，不写日志；成功后交给 vault 加密保存；
 *  - 高级模式模型优先读取「自定义覆盖」，否则读取 .env / ../.data/assistant.env；
 *  - 接口响应绝不包含 API Key；
 *  - 校准失败时回退教务原始结构化数据，并在 warning 中说明。
 */

import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CookieJar, redactSecrets } from './http-client.mjs';
import { loginZjuam } from './zjuam.mjs';
import {
  ZJU_PERIOD_TIMES,
  ENGINEER_EVENING_PERIOD_TIMES,
  authenticateYjsy,
  fetchYjsyCalendar,
  fetchYjsyTimetable,
} from './yjsy.mjs';
import { matchAndMergeCourses } from './matcher.mjs';
import { reconcileCourseListWithLlm } from '../llm/schedule-reconciler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

export const CUSTOM_TIMETABLE_MODEL_ID = 'timetable-custom';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const IMPORT_PREVIEW_TTL_MS = 15 * 60 * 1000;
const COURSE_COLORS = [
  '#1749A0',
  '#0F6B5C',
  '#6B3F7A',
  '#87580A',
  '#3F5566',
  '#5B6B2F',
  '#8A3B2E',
  '#2D5F8B',
];

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function parseJsonColumn(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function httpError(message, status = 400) {
  return Object.assign(new Error(redactSecrets(message)), { status });
}

export function parseEnvFile(filePath) {
  if (!filePath || !existsSync(filePath)) return {};
  try {
    const content = readFileSync(filePath, 'utf8');
    const out = {};
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      let value = line.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Resolve the built-in model from the server environment. The frontend never
 * needs to enter an API key for advanced mode.
 */
export function resolveBuiltinLlmModel({
  env = process.env,
  envFiles = [
    path.join(PROJECT_ROOT, '.env'),
    path.resolve(PROJECT_ROOT, '../.data/assistant.env'),
  ],
} = {}) {
  const merged = {};
  for (const file of envFiles) {
    Object.assign(merged, parseEnvFile(file));
  }
  for (const [key, value] of Object.entries(env || {})) {
    if (value !== undefined && value !== '') merged[key] = value;
  }

  const apiKey = text(
    merged.ZSC_LLM_API_KEY ||
      merged.LLM_API_KEY ||
      merged.DEEPSEEK_API_KEY ||
      merged.OPENAI_API_KEY ||
      ''
  );
  if (!apiKey) return null;

  const baseUrl = text(
    merged.ZSC_LLM_BASE_URL ||
      merged.LLM_BASE_URL ||
      merged.DEEPSEEK_BASE_URL ||
      merged.OPENAI_BASE_URL ||
      'https://api.deepseek.com'
  );
  const model = text(
    merged.ZSC_LLM_MODEL ||
      merged.LLM_MODEL ||
      merged.DEEPSEEK_MODEL ||
      merged.OPENAI_MODEL ||
      'deepseek-chat'
  );
  const protocol = text(merged.ZSC_LLM_PROTOCOL || merged.LLM_PROTOCOL || 'openai');

  return {
    id: 'builtin-default',
    name: model,
    protocol: protocol === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl,
    apiKey,
    model,
  };
}

export function buildBellProfile(courses = []) {
  const isEngineer = (Array.isArray(courses) ? courses : []).some((course) => {
    const scope = `${course?.campus || ''} ${course?.location || ''} ${
      course?.meta?.schedulingDept || ''
    }`;
    return scope.includes('工程师学院');
  });

  const periods = [];
  for (let n = 1; n <= 14; n += 1) {
    const slot =
      isEngineer && ENGINEER_EVENING_PERIOD_TIMES[n]
        ? ENGINEER_EVENING_PERIOD_TIMES[n]
        : ZJU_PERIOD_TIMES[n];
    periods.push({ n, start: slot.start, end: slot.end });
  }

  return {
    profileId: isEngineer ? 'engineer' : 'standard',
    isEngineerCampus: isEngineer,
    profileLabel: isEngineer
      ? '工程师学院官方作息（1–14 节 · 晚间 18:00–21:15）'
      : '浙大标准作息（1–14 节 · 晚间 18:50–22:05）',
    periods,
  };
}

export function defaultAcademicYear(now = new Date()) {
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  return month >= 8 ? year : year - 1;
}

function publicModel(model, source) {
  if (!model) return null;
  return {
    source,
    id: model.id || '',
    name: model.name || model.model || '',
    model: model.model || '',
    protocol: model.protocol || 'openai',
  };
}

/**
 * @param {{
 *   db: any,
 *   settingsStore: any,
 *   vault: any,
 *   llmStore: any,
 *   fetchImpl?: typeof fetch,
 *   builtinModel?: any,
 * }} options
 */
export function createTimetableImporter({
  db,
  settingsStore,
  vault,
  llmStore,
  fetchImpl = fetch,
  builtinModel = undefined,
} = {}) {
  if (!db) throw new Error('createTimetableImporter 需要数据库实例');
  if (!settingsStore) throw new Error('createTimetableImporter 需要 settingsStore');
  if (!llmStore) throw new Error('createTimetableImporter 需要 llmStore');

  // Pending CAPTCHA challenges: cookies only, never passwords.
  const challengeJars = new Map();
  // Import previews are server-side, short-lived drafts. The confirmation
  // screen may only toggle which already-generated calibration to apply.
  const importPreviews = new Map();

  function cleanupChallenges() {
    const now = Date.now();
    for (const [token, entry] of challengeJars.entries()) {
      if (now - entry.createdAt > CHALLENGE_TTL_MS) challengeJars.delete(token);
    }
    for (const [token, entry] of importPreviews.entries()) {
      if (now - entry.createdAt > IMPORT_PREVIEW_TTL_MS) importPreviews.delete(token);
    }
  }

  function builtin() {
    return builtinModel === undefined ? resolveBuiltinLlmModel() : builtinModel;
  }

  function customModel({ redact = true } = {}) {
    try {
      return llmStore.getModel(CUSTOM_TIMETABLE_MODEL_ID, { redact });
    } catch {
      return null;
    }
  }

  function selectedMode(settings) {
    return settings?.timetableModel?.mode === 'custom' ? 'custom' : 'builtin';
  }

  function activeModel(settings = settingsStore.getAll()) {
    const mode = selectedMode(settings);
    if (mode === 'custom') {
      const row = customModel({ redact: false });
      if (row && row.enabled && row.apiKey) {
        return { ...row, source: 'custom' };
      }
      return null;
    }
    const row = builtin();
    return row ? { ...row, source: 'builtin' } : null;
  }

  function importedCourseCount() {
    return (
      Number(
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM courses WHERE source_ids LIKE '%"yjsy"%'`
          )
          .get()?.c
      ) || 0
    );
  }

  function getConfig() {
    const settings = settingsStore.getAll();
    const builtinRow = builtin();
    const customRow = customModel({ redact: true });
    const mode = selectedMode(settings);
    const customUsable = Boolean(customRow && customRow.enabled && customRow.hasApiKey);
    const active = activeModel(settings);
    const importMeta = settings.timetableImport || null;

    return {
      imported: importedCourseCount() > 0,
      courseCount: importedCourseCount(),
      mode: importMeta?.mode || null,
      importedAt: importMeta?.importedAt || '',
      summary: importMeta?.summary || null,
      warning: importMeta?.warning || '',
      bellProfile: importMeta?.bellProfile || null,
      calendarTerm: settings.academicCalendar?.currentTerm || null,
      advancedAvailable: Boolean(active),
      activeModel: publicModel(active, active?.source || 'none'),
      modelMode: mode,
      builtin: {
        available: Boolean(builtinRow),
        name: builtinRow?.name || '',
        model: builtinRow?.model || '',
      },
      custom: {
        enabled: mode === 'custom',
        usable: customUsable,
        name: customRow?.name || '',
        model: customRow?.model || '',
        baseUrl: customRow?.baseUrl || '',
        protocol: customRow?.protocol || 'openai',
        hasApiKey: Boolean(customRow?.hasApiKey),
      },
      defaultAcademicYear: defaultAcademicYear(),
    };
  }

  function saveModel(input = {}) {
    const mode = input.mode === 'custom' ? 'custom' : 'builtin';
    if (mode === 'builtin') {
      settingsStore.update({ timetableModel: { mode: 'builtin' } });
      return getConfig();
    }

    const name = text(input.name) || '课表校准模型';
    const protocol = input.protocol === 'anthropic' ? 'anthropic' : 'openai';
    const baseUrl = text(input.baseUrl);
    const model = text(input.model);
    const apiKey = String(input.apiKey ?? '');
    if (!baseUrl) throw httpError('请填写 Base URL', 400);
    if (!model) throw httpError('请填写模型标识', 400);
    if (!apiKey && !customModel({ redact: false })?.apiKey) {
      throw httpError('请填写 API Key；如需免填 Key，请切换为内置模型', 400);
    }

    llmStore.upsertModel({
      id: CUSTOM_TIMETABLE_MODEL_ID,
      name,
      protocol,
      baseUrl,
      model,
      apiKey,
      enabled: true,
      supportsVision: false,
    });
    settingsStore.update({ timetableModel: { mode: 'custom' } });
    return getConfig();
  }

  function courseLocation(course) {
    const firstRoom = (Array.isArray(course?.schedule) ? course.schedule : [])
      .map((slot) => text(slot?.room))
      .find(Boolean);
    return text(course?.location) || firstRoom || '';
  }

  function storeCourses({ courses, mode, academicYear, importedAt }) {
    const incoming = [];
    const metaById = new Map();

    for (const course of Array.isArray(courses) ? courses : []) {
      if (!course || typeof course !== 'object') continue;
      const sourceId = text(course.sourceId);
      if (!sourceId) continue;
      const rawSchedule = Array.isArray(course.rawSchedule) ? course.rawSchedule : [];
      const calibratedSchedule = Array.isArray(course.calibratedSchedule)
        ? course.calibratedSchedule
        : rawSchedule;
      const effectiveSchedule = Array.isArray(course.schedule)
        ? course.schedule
        : course.useCalibrated
          ? calibratedSchedule
          : rawSchedule;
      const unscheduled =
        Boolean(course.meta?.unscheduled) ||
        (!rawSchedule.length && !calibratedSchedule.length);
      const yjsyMeta = {
        rawSchedule,
        calibratedSchedule,
        changed: Boolean(course.calibration?.changed),
        reason: text(course.calibration?.reason),
        evidence: text(course.calibration?.evidence),
        warnings: Array.isArray(course.calibration?.warnings)
          ? course.calibration.warnings.map(text).filter(Boolean)
          : [],
        remark: text(course.remark),
        unscheduled,
        scheduleNotice: text(course.meta?.scheduleNotice),
        scheduleStatus: text(course.meta?.scheduleStatus),
        studyMode: text(course.meta?.studyMode),
        schedulingDept: text(course.meta?.schedulingDept),
        classCode: text(course.meta?.classCode),
        importedMode: mode,
        importedAt,
      };
      const rules = {
        ...(course.rules && typeof course.rules === 'object' ? course.rules : {}),
        ...(text(course.remark) ? { notes: text(course.remark) } : {}),
        yjsy: yjsyMeta,
      };
      const item = {
        source: 'yjsy',
        sourceId,
        code: course.code || '',
        name: course.name || sourceId,
        teacher: course.teacher || '',
        semester: course.semester || '',
        campus: course.campus || '',
        location: courseLocation(course),
        schedule: effectiveSchedule,
        rules,
      };
      incoming.push(item);
      metaById.set(sourceId, { course, effectiveSchedule, yjsyMeta });
    }

    if (!incoming.length) return { mapping: {}, metaById };

    const mapping = matchAndMergeCourses(db, incoming);
    const now = new Date().toISOString();
    incoming.forEach((item, index) => {
      const canonicalId = mapping[`yjsy:${item.sourceId}`];
      if (!canonicalId) return;
      const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(canonicalId);
      if (!row) return;
      const existingRules = parseJsonColumn(row.rules_json, {});
      const rules = {
        ...existingRules,
        ...item.rules,
        yjsy: { ...(existingRules.yjsy || {}), ...item.rules.yjsy },
      };
      const currentColor = text(row.color);
      const color =
        currentColor && currentColor.toUpperCase() !== '#1D5BBF'
          ? currentColor
          : COURSE_COLORS[index % COURSE_COLORS.length];
      db.prepare(
        `UPDATE courses SET
           name = ?, code = ?, teacher = ?, semester = ?, campus = ?, location = ?,
           schedule_json = ?, rules_json = ?, color = ?, source_locked = 0,
           is_demo = 0, last_synced_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        item.name,
        item.code,
        item.teacher,
        item.semester,
        item.campus,
        item.location,
        JSON.stringify(item.schedule),
        JSON.stringify(rules),
        color,
        now,
        now,
        canonicalId
      );
      const meta = metaById.get(item.sourceId);
      if (meta) meta.dbId = canonicalId;
    });

    return { mapping, metaById };
  }

  async function importTimetable(input = {}) {
    cleanupChallenges();
    const settings = settingsStore.getAll();
    const mode = input.mode === 'advanced' ? 'advanced' : 'fast';
    const academicYear =
      Number(input.academicYear) || Number(settings.academicYear) || defaultAcademicYear();
    const authcode = text(input.authcode);
    const execution = text(input.execution);
    const challengeToken = text(input.challengeToken);

    let username = text(input.username);
    let password = input.password === undefined || input.password === null
      ? ''
      : String(input.password);
    if (!username && !password && vault) {
      const stored = vault.getCredentials();
      if (stored) {
        username = text(stored.username);
        password = String(stored.password || '');
      }
    }
    if (!username || !password) {
      throw httpError('请输入统一身份认证学号和密码。', 400);
    }

    const model = mode === 'advanced' ? activeModel(settings) : null;
    if (mode === 'advanced' && !model) {
      throw httpError(
        '服务端尚未配置可用的 AI 模型：可切换快速模式，或在设置中配置自定义模型覆盖。',
        503
      );
    }

    const jar =
      challengeToken && challengeJars.has(challengeToken)
        ? (() => {
            const entry = challengeJars.get(challengeToken);
            challengeJars.delete(challengeToken);
            return entry.jar;
          })()
        : new CookieJar();

    const login = await loginZjuam(jar, {
      username,
      password,
      ...(authcode ? { authcode } : {}),
      ...(execution ? { execution } : {}),
      fetchImpl,
    });

    if (!login.ok) {
      if (login.status === 'challenge_required') {
        const nextToken = randomToken();
        challengeJars.set(nextToken, { jar, createdAt: Date.now() });
        return {
          ok: false,
          status: 'challenge_required',
          challengeToken: nextToken,
          challengeType: login.challengeType || 'captcha',
          captchaImageBase64: login.captchaImageBase64 || '',
          execution: login.execution || '',
          message: login.message || '统一身份认证需要输入图形验证码。',
        };
      }
      throw httpError(
        login.message || '统一身份认证登录失败，请检查学号或密码。',
        401
      );
    }

    try {
      vault?.setCredentials({ username, password });
      vault?.setCookies?.(jar.toJSON());
    } catch {
      /* 保存凭据失败不影响本次导入 */
    }

    const yjsyAuth = await authenticateYjsy(jar, { fetchImpl });
    if (!yjsyAuth.ok) {
      throw httpError(
        yjsyAuth.message || '研究生教务系统登录失败。',
        502
      );
    }

    const [calendar, rawCourses] = await Promise.all([
      fetchYjsyCalendar(jar, {
        academicYear,
        token: yjsyAuth.token,
        fetchImpl,
      }).catch(() => null),
      fetchYjsyTimetable(jar, {
        academicYear,
        token: yjsyAuth.token,
        fetchImpl,
      }),
    ]);

    const coursesSource = Array.isArray(rawCourses) ? rawCourses : rawCourses?.courses || [];
    const calendarTerm =
      calendar?.currentTerm ||
      (Array.isArray(calendar?.terms) ? calendar.terms[calendar.terms.length - 1] : null) ||
      settings.academicCalendar?.currentTerm ||
      null;
    const bellProfile = buildBellProfile(coursesSource);

    let proposalById = new Map();
    let usedModel = null;
    let warning = '';

    if (mode === 'advanced') {
      try {
        const rec = await reconcileCourseListWithLlm({
          courses: coursesSource,
          model,
          academicCalendar: calendar || settings.academicCalendar || null,
          fetchImpl,
        });
        usedModel = publicModel(
          { ...model, name: rec.model?.name || model.name, model: rec.model?.model || model.model },
          model.source
        );
        proposalById = new Map((rec.proposals || []).map((proposal) => [proposal.courseId, proposal]));
      } catch (err) {
        warning = `高级模式模型校准未完成（已回退教务原始结构化数据）：${redactSecrets(
          err?.message || String(err)
        )}`;
      }
    }

    const importedAt = new Date().toISOString();
    const courses = coursesSource.map((course) => {
      const sourceId = text(course.sourceId) || text(course.code) || text(course.name);
      const remark = text(course.rules?.notes);
      const rawSchedule = Array.isArray(course.schedule) ? course.schedule : [];
      const proposal = proposalById.get(sourceId) || null;
      const calibratedSchedule = Array.isArray(proposal?.proposedSchedule)
        ? proposal.proposedSchedule
        : rawSchedule;
      const useCalibrated = mode === 'advanced' && Boolean(proposal?.changed);
      const schedule = useCalibrated ? calibratedSchedule : rawSchedule;
      return {
        id: sourceId,
        sourceId,
        code: course.code || '',
        name: course.name || sourceId,
        teacher: course.teacher || '',
        semester: course.semester || '',
        campus: course.campus || '',
        location: courseLocation(course),
        meta: course.meta || {},
        remark,
        rawSchedule,
        calibratedSchedule,
        schedule,
        useCalibrated,
        calibration: proposal
          ? {
              changed: Boolean(proposal.changed),
              reason: proposal.reason || '',
              evidence: proposal.evidence || remark,
              warnings: Array.isArray(proposal.warnings) ? proposal.warnings : [],
            }
          : null,
      };
    });

    const calibratedCourses = courses.filter((course) => course.calibration?.changed).length;
    const unscheduledCourses = courses.filter(
      (course) => !course.rawSchedule.length && !course.calibratedSchedule.length
    ).length;
    const warningCourses = courses.filter(
      (course) =>
        (course.calibration?.warnings && course.calibration.warnings.length > 0) ||
        course.meta?.scheduleStatus === '学院通知'
    ).length;
    const summary = {
      totalCourses: courses.length,
      scheduledCourses: courses.length - unscheduledCourses,
      unscheduledCourses,
      remarkCourses: courses.filter((course) => Boolean(course.remark)).length,
      calibratedCourses,
      warningCourses,
    };

    const importMeta = {
      mode,
      academicYear,
      importedAt,
      fetchedAt: new Date().toISOString(),
      calendarTerm,
      bellProfile,
      summary,
      model: usedModel,
      warning,
      courseCount: courses.length,
    };
    const settingsPatch = {
      academicYear,
      timetableImport: importMeta,
    };
    if (calendar && Array.isArray(calendar.terms) && calendar.terms.length) {
      settingsPatch.academicCalendar = calendar;
    }

    if (input.preview === true) {
      cleanupChallenges();
      const confirmationToken = randomToken();
      importPreviews.set(confirmationToken, {
        courses,
        importMeta,
        settingsPatch,
        mode,
        createdAt: Date.now(),
      });
      return {
        ok: true,
        preview: true,
        stored: false,
        confirmationToken,
        expiresAt: new Date(Date.now() + IMPORT_PREVIEW_TTL_MS).toISOString(),
        mode,
        fetchedAt: importMeta.fetchedAt,
        importedAt,
        academicYear,
        calendarTerm,
        bellProfile,
        model: usedModel,
        warning,
        summary,
        courses: courses.map((course) => ({ ...course, dbId: '' })),
      };
    }

    let stored;
    db.exec('BEGIN');
    try {
      stored = storeCourses({ courses, mode, academicYear, importedAt });
      settingsStore.update(settingsPatch);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 回滚失败时保留原始异常 */
      }
      throw error;
    }

    return {
      ok: true,
      stored: true,
      mode,
      fetchedAt: importMeta.fetchedAt,
      importedAt,
      academicYear,
      calendarTerm,
      bellProfile,
      model: usedModel,
      warning,
      summary,
      courses: courses.map((course) => ({
        ...course,
        dbId: stored.mapping[`yjsy:${course.sourceId}`] || '',
      })),
    };
  }

  function confirmTimetable(token, selections = {}) {
    cleanupChallenges();
    const key = text(token);
    const preview = importPreviews.get(key);
    if (!preview) {
      throw httpError('导入确认已过期，请重新拉取课表。', 409);
    }
    importPreviews.delete(key);
    const choice = selections && typeof selections === 'object' ? selections : {};
    const courses = preview.courses.map((course) => {
      const calibrated = Boolean(course.calibration?.changed);
      const useCalibrated = calibrated && choice[course.id] !== false;
      return {
        ...course,
        useCalibrated,
        schedule: useCalibrated ? course.calibratedSchedule : course.rawSchedule,
        calibration: course.calibration
          ? { ...course.calibration, changed: useCalibrated }
          : null,
      };
    });
    const calibratedCourses = courses.filter((course) => course.useCalibrated).length;
    const importMeta = {
      ...preview.importMeta,
      summary: { ...preview.importMeta.summary, calibratedCourses },
    };
    const settingsPatch = {
      ...preview.settingsPatch,
      timetableImport: importMeta,
    };
    let stored;
    db.exec('BEGIN');
    try {
      stored = storeCourses({
        courses,
        mode: preview.mode,
        academicYear: importMeta.academicYear,
        importedAt: importMeta.importedAt,
      });
      settingsStore.update(settingsPatch);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 回滚失败时保留原始异常 */
      }
      throw error;
    }
    return {
      ok: true,
      stored: true,
      mode: preview.mode,
      fetchedAt: importMeta.fetchedAt,
      importedAt: importMeta.importedAt,
      academicYear: importMeta.academicYear,
      calendarTerm: importMeta.calendarTerm,
      bellProfile: importMeta.bellProfile,
      model: importMeta.model,
      warning: importMeta.warning,
      summary: importMeta.summary,
      courses: courses.map((course) => ({
        ...course,
        dbId: stored.mapping[`yjsy:${course.sourceId}`] || '',
      })),
    };
  }

  function close() {
    challengeJars.clear();
    importPreviews.clear();
  }

  return {
    getConfig,
    saveModel,
    importTimetable,
    confirmTimetable,
    getActiveModel: () => activeModel(),
    close,
    _challengeCount: () => challengeJars.size,
  };
}

function randomToken() {
  return randomUUID();
}
