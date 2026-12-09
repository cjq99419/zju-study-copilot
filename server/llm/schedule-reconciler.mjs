/**
 * server/llm/schedule-reconciler.mjs
 *
 * Generic, year-agnostic LLM reconciler that reads official academic remarks
 * (`rules.notes` from yjsy `pyKcbj/queryById`) alongside the official teaching
 * calendar (`academicCalendar`) and proposes structured schedule diffs for
 * explicit user confirmation.
 *
 * - Read-only preview: never mutates the database until the user approves.
 * - Dynamically builds a week-to-date lookup table from the synced official
 *   term start date so the LLM never has to do mental calendar arithmetic and
 *   works identically across future years, semesters, and campuses.
 */

import { chatCompletion } from './client.mjs';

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

function isoToUtcDate(iso) {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatUtcIso(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildWeekReferenceTable(term) {
  const start = isoToUtcDate(term?.startDate);
  if (!start) return [];
  const dow = start.getUTCDay() === 0 ? 7 : start.getUTCDay();
  const week1MondayMs = start.getTime() - (dow - 1) * 86400000;
  const totalWeeks = Math.min(Math.max(Number(term?.totalWeeks) || 18, 1), 30);
  const rows = [];
  for (let w = 1; w <= totalWeeks; w += 1) {
    const monMs = week1MondayMs + (w - 1) * 7 * 86400000;
    const days = {};
    for (let d = 1; d <= 7; d += 1) {
      days[d] = formatUtcIso(new Date(monMs + (d - 1) * 86400000));
    }
    rows.push({
      week: w,
      monday: days[1],
      sunday: days[7],
      days
    });
  }
  return rows;
}

function normalizeWeeks(raw, maxWeek = 30) {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxWeek)
    )
  ].sort((a, b) => a - b);
}

function normalizeScheduleSlot(slot, existingSchedule = [], maxWeek = 30) {
  if (!slot || typeof slot !== 'object') return null;
  const dayOfWeek = Number(slot.dayOfWeek);
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) return null;

  const fallback =
    existingSchedule.find((s) => Number(s?.dayOfWeek) === dayOfWeek) ||
    existingSchedule[0] ||
    {};

  const startPeriod = Number(slot.startPeriod ?? fallback.startPeriod) || 0;
  let endPeriod = Number(slot.endPeriod ?? fallback.endPeriod ?? startPeriod) || startPeriod;
  if (endPeriod < startPeriod) endPeriod = startPeriod;
  if (startPeriod < 1 || startPeriod > 15) return null;

  const weeks = normalizeWeeks(slot.weeks, maxWeek);
  return {
    dayOfWeek,
    startPeriod,
    endPeriod: Math.min(15, endPeriod),
    startTime: String(slot.startTime || fallback.startTime || '').trim(),
    endTime: String(slot.endTime || fallback.endTime || '').trim(),
    weeks,
    oddEven: String(slot.oddEven ?? fallback.oddEven ?? '').trim(),
    room: String(slot.room || fallback.room || '').trim(),
    termLabel: String(slot.termLabel || fallback.termLabel || '').trim(),
    rawText: String(slot.rawText ?? fallback.rawText ?? '').trim()
  };
}

function scheduleSignature(schedule) {
  return JSON.stringify(
    (Array.isArray(schedule) ? schedule : [])
      .map((s) => ({
        d: Number(s?.dayOfWeek) || 0,
        sp: Number(s?.startPeriod) || 0,
        ep: Number(s?.endPeriod) || 0,
        st: String(s?.startTime || ''),
        et: String(s?.endTime || ''),
        w: normalizeWeeks(s?.weeks, 40)
      }))
      .sort((a, b) => a.d - b.d || a.sp - b.sp)
  );
}

function extractJsonObject(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    /* try fenced block */
  }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      /* fall through */
    }
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

const SYSTEM_PROMPT = [
  '你是「求是学伴」的教务课表备注校对助手。',
  '你的任务是：对照学校官方教学周历（weekReference 表，已给出每一教学周的周一至周日精确日期），逐门核对教务课程的官方备注（officialRemark）与当前结构化课表（currentSchedule）。',
  '',
  '严格规则：',
  '1. 只有当 officialRemark 明确写出了具体上课日期、补课日期或完整上课时间列表，且与 currentSchedule 不一致时，才输出 action="update" 并给出 proposedSchedule；否则输出 action="keep" 且 proposedSchedule 保持原样。',
  '2. 计算日期对应的教学周次（week）和星期几（dayOfWeek，周一=1…周日=7）时，必须严格查表 weekReference，不得心算或猜测。',
  '3. 若 officialRemark 给出了完整的「上课时间：日期1、日期2、…」列表，则以这些日期对应的星期和周次为准（保留原槽位的节次、起止时刻与教室）；若备注只写了补充/顺延课次（如「第7、8次课在某月某日」），则在原周次基础上并入新增周次。',
  '4. 若 officialRemark 提及实践调研、不在教室授课、停课、考试、线上群通知等非固定排课信息，写入 warnings 数组提醒学生，不要凭空捏造日期。',
  '5. evidence 必须逐字引用 officialRemark 中的原句，禁止编造。',
  '6. 仅输出合法 JSON 对象：{"proposals":[{"courseId":"...","action":"update"|"keep","reason":"...","evidence":"...","warnings":["..."],"proposedSchedule":[{"dayOfWeek":6,"startPeriod":2,"endPeriod":5,"startTime":"08:50","endTime":"12:25","weeks":[5,7],"room":"..."}]}]}。'
].join('\n');

export async function reconcileCourseListWithLlm({
  courses = [],
  model,
  academicCalendar = null,
  fetchImpl = fetch
} = {}) {
  if (!model) {
    throw Object.assign(
      new Error('尚未配置可用 AI 模型，无法执行高级模式备注校准。'),
      { status: 503 }
    );
  }

  const candidates = [];
  for (const item of Array.isArray(courses) ? courses : []) {
    if (!item || typeof item !== 'object') continue;
    const courseId = String(item.id || item.courseId || item.sourceId || '').trim();
    if (!courseId) continue;
    const officialRemark = String(item.officialRemark ?? item.rules?.notes ?? '').trim();
    if (!officialRemark) continue;
    const currentSchedule = Array.isArray(item.currentSchedule)
      ? item.currentSchedule
      : Array.isArray(item.schedule)
        ? item.schedule
        : [];
    candidates.push({
      courseId,
      name: String(item.name || '').trim(),
      teacher: String(item.teacher || '').trim(),
      semester: String(item.semester || '').trim(),
      campus: String(item.campus || '').trim(),
      location: String(item.location || '').trim(),
      meta: item.meta && typeof item.meta === 'object' ? item.meta : {},
      currentSchedule,
      officialRemark
    });
  }

  const currentTerm =
    academicCalendar?.currentTerm ||
    (Array.isArray(academicCalendar?.terms)
      ? academicCalendar.terms[academicCalendar.terms.length - 1]
      : null) ||
    null;

  if (!candidates.length) {
    return {
      ok: true,
      model: { id: model.id || 'default', name: model.name || model.model, model: model.model },
      calendarTerm: currentTerm,
      proposals: []
    };
  }

  const weekReference = buildWeekReferenceTable(currentTerm);
  const maxWeek = Math.max((Number(currentTerm?.totalWeeks) || 18) + 4, 24);

  const userPayload = {
    calendarTerm: currentTerm
      ? {
          semesterLabel: currentTerm.semesterLabel,
          startDate: currentTerm.startDate,
          endDate: currentTerm.endDate,
          secondHalfStartDate: currentTerm.secondHalfStartDate || '',
          secondHalfStartWeek: currentTerm.secondHalfStartWeek || 9,
          totalWeeks: currentTerm.totalWeeks || 18
        }
      : null,
    weekReference,
    courses: candidates.map((c) => ({
      courseId: c.courseId,
      name: c.name,
      semester: c.semester,
      campus: c.campus,
      ...(Object.keys(c.meta).length ? { structuredMeta: c.meta } : {}),
      currentSchedule: c.currentSchedule,
      officialRemark: c.officialRemark
    }))
  };

  const result = await chatCompletion(model, {
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: `请根据以下官方教学周历与教务备注，生成课表校对建议 JSON：\n${JSON.stringify(userPayload)}`
      }
    ],
    responseFormat: { type: 'json_object' },
    temperature: 0,
    maxTokens: 4096,
    disableThinking: true,
    fetchImpl
  });

  const parsed = extractJsonObject(result?.content);
  const rawProposals = Array.isArray(parsed?.proposals) ? parsed.proposals : [];
  const proposals = [];

  for (const candidate of candidates) {
    const raw = rawProposals.find((p) => String(p?.courseId || '') === candidate.courseId) || null;
    const normalizedProposed =
      raw && raw.action === 'update' && Array.isArray(raw.proposedSchedule)
        ? raw.proposedSchedule
            .map((slot) => normalizeScheduleSlot(slot, candidate.currentSchedule, maxWeek))
            .filter(Boolean)
        : candidate.currentSchedule;

    const finalSchedule = normalizedProposed.length
      ? normalizedProposed
      : candidate.currentSchedule;
    const changed =
      scheduleSignature(candidate.currentSchedule) !== scheduleSignature(finalSchedule);

    proposals.push({
      courseId: candidate.courseId,
      courseName: candidate.name,
      teacher: candidate.teacher,
      location: candidate.location,
      officialRemark: candidate.officialRemark,
      action: changed ? 'update' : 'keep',
      changed,
      reason: String(raw?.reason || (changed ? '根据官方教务备注调整上课周次' : '无需调整')).trim(),
      evidence: String(raw?.evidence || candidate.officialRemark).trim(),
      warnings: Array.isArray(raw?.warnings)
        ? raw.warnings.map((w) => String(w || '').trim()).filter(Boolean)
        : [],
      currentSchedule: candidate.currentSchedule,
      proposedSchedule: finalSchedule
    });
  }

  return {
    ok: true,
    model: { id: model.id || 'default', name: model.name || model.model, model: model.model },
    calendarTerm: currentTerm,
    proposals
  };
}

export async function reconcileSchedulesFromRemarks({
  db,
  llmStore,
  academicCalendar = null,
  fetchImpl = fetch
} = {}) {
  if (!db) throw Object.assign(new Error('缺少数据库实例'), { status: 500 });

  const model =
    llmStore?.resolveForRole?.('align') ||
    llmStore?.resolveForRole?.('copilot') ||
    null;
  if (!model) {
    throw Object.assign(
      new Error('尚未配置可用 AI 模型，请先在「同步与设置 → AI 模型」中绑定模型后再按备注校对课表。'),
      { status: 503 }
    );
  }

  const rows = db
    .prepare('SELECT * FROM courses WHERE COALESCE(is_demo, 0) = 0 ORDER BY name COLLATE NOCASE, id')
    .all();

  const courses = rows.map((row) => {
    const rules = parseJsonColumn(row.rules_json, {});
    const currentSchedule = parseJsonColumn(row.schedule_json, []);
    return {
      courseId: row.id,
      name: row.name,
      teacher: row.teacher || '',
      semester: row.semester || '',
      campus: row.campus || '',
      location: row.location || '',
      currentSchedule: Array.isArray(currentSchedule) ? currentSchedule : [],
      officialRemark: String(rules?.notes || '').trim()
    };
  });

  return reconcileCourseListWithLlm({
    courses,
    model,
    academicCalendar,
    fetchImpl
  });
}
