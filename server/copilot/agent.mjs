/**
 * server/copilot/agent.mjs
 *
 * 求是学伴的「课程 Copilot」：一个多协议（OpenAI / Anthropic）、带工具调用、
 * 带真实引用校验的流式学习助手。
 *
 * 设计要点
 * --------
 * 1. `streamFn` 默认惰性 import `../llm/client.mjs`，这样单元测试可以注入假模型，
 *    在 Worker B 的 LLM 层尚未合入时也能完整跑通。
 * 2. 只读：所有工具都是查询，没有任何写库、上传、删除能力。
 * 3. 引用必须可核验：模型输出的 `[标签](cite://<id>)` 会逐条用
 *    `knowledgeIndex.getEvidence(id)` 校验，编造的引用会被剥掉链接、只留文字，
 *    并通过 `reset_text` 事件让前端覆盖已经流式打印的内容。
 * 4. 每一轮问答都会写进 `copilot_messages`（user + assistant），便于前端续聊。
 */

import { randomUUID } from 'node:crypto';
import { createKnowledgeIndex } from './index-store.mjs';
import { scanCourseClues } from '../zju/zhiyun-evidence.mjs';

const DEFAULT_MAX_STEPS = 6;
const DEFAULT_TIMEOUT_MS = 90_000;
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 20;

export const COPILOT_SYSTEM_PROMPT = `你是「求是学伴」（ZJU Study Copilot）的本地学习助手，为一名正在复习课程的大学生服务。

工作原则：
1. 只依据工具返回的真实课程数据回答。绝不编造课程、教师、作业、截止时间、PPT 页码或课堂原话。
2. 每一条事实性陈述都必须给出来源引用，格式为 [标签](cite://<citationId>)，例如 [数据结构与算法 第 2 讲 PPT P.12](cite://slide:l2:p12)。标签用简短中文，citationId 必须原样来自工具结果里的 citationId 字段。
3. 引用原文时保留原有措辞和限定词：不要把「可选」「建议」改写成「必须」，不要把「或」合并成「并且」，不要删掉条件从句。
4. 截止时间以结构化字段为准。缺少具体时刻时写「具体时刻未注明」，不要自行补一个时间；原文写 24:00 就写 24:00。
5. 工具结果里没有依据时，直接说明「当前课程资料中没有找到相关内容」，并说明还需要补充哪份资料；不要用通用常识冒充课程原文（可以另起一段标注「以下是通用解释」）。
6. 默认用简洁清晰的中文回答，可用小标题、有序列表、表格和公式；可支持复习提纲、公式汇总、自测题、作业汇总与概念讲解。
7. 不要输出 cite:// 之外的自造链接；外部 URL 只能来自工具结果里真实出现的字段。
8. 需要多步检索时先 search_study_materials，再用 read_evidence 读全文确认细节。

可用工具：list_my_courses、list_assignments、get_lesson_notes、search_study_materials、read_evidence。`;

const CITE_LINK_RE = /\[([^[\]\n]{0,200})\]\(cite:\/\/([^)\s]+)\)/g;

const TOOLS = Object.freeze([
  {
    type: 'function',
    function: {
      name: 'list_my_courses',
      description: '列出本地已同步的全部课程，包含授课教师、学期、课次数量和未完成作业数量。用于确认学生这学期有哪些课。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_assignments',
      description: '列出作业（含原文描述、结构化截止日期/时间、来源与来源引用）。可按课程过滤，或只看未完成的作业。',
      parameters: {
        type: 'object',
        properties: {
          courseId: { type: 'string', description: '只查这门课程的作业；留空表示全部课程' },
          onlyPending: { type: 'boolean', description: 'true 时只返回未完成（completed=0）的作业' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_lesson_notes',
      description: '获取某一次课的结构化笔记：摘要、要点、详细笔记、考点提示、复习提纲、回放地址。',
      parameters: {
        type: 'object',
        properties: { lessonId: { type: 'string', description: '课次 ID，可从 list_my_courses / search_study_materials 结果获得' } },
        required: ['lessonId']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_study_materials',
      description: '在 PPT 逐页内容、ASR 语音转写、课次笔记、作业、资料正文中做全文检索，返回原文片段与可引用的 citationId。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索词，可以是中文术语、公式名、作业名或自然语言短语' },
          courseIds: { type: 'array', items: { type: 'string' }, description: '限定课程 ID 列表' },
          docTypes: {
            type: 'array',
            items: { type: 'string', enum: ['course', 'lesson', 'slide', 'asr', 'assignment', 'material'] },
            description: '限定文档类型'
          },
          limit: { type: 'number', description: '返回条数，默认 8，最大 20' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_evidence',
      description: '读取若干 citationId 的完整原文，用于核对细节后再回答。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'citationId 列表，例如 ["slide:l2:p12"]' }
        },
        required: ['ids']
      }
    }
  }
]);

function formatClock(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function sampleAsrForCopilot(lessonId, segments, maxChars = 3500) {
  const entries = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg || typeof seg !== 'object') continue;
    const text = String(seg.text ?? '').trim();
    if (!text) continue;
    entries.push({
      citationId: `asr:${lessonId}:${i}`,
      time: formatClock(seg.startSec),
      text
    });
  }
  if (!entries.length) return [];

  const totalChars = entries.reduce((sum, item) => sum + item.text.length + 24, 0);
  if (totalChars <= maxChars) return entries;

  const picked = [];
  const headCount = Math.min(6, entries.length);
  let usedChars = 0;
  const seen = new Set();
  for (let i = 0; i < headCount; i += 1) {
    picked.push(entries[i]);
    seen.add(i);
    usedChars += entries[i].text.length + 24;
  }

  const remaining = entries.length - headCount;
  if (remaining > 0 && usedChars < maxChars) {
    const approxSlots = Math.max(4, Math.floor((maxChars - usedChars) / 80));
    const stride = Math.max(1, Math.floor(remaining / approxSlots));
    for (let i = headCount; i < entries.length && usedChars < maxChars; i += stride) {
      if (seen.has(i)) continue;
      const item = entries[i];
      if (usedChars + item.text.length + 24 > maxChars && picked.length >= headCount + 2) break;
      picked.push(item);
      seen.add(i);
      usedChars += item.text.length + 24;
    }
  }
  return picked;
}

function parseJsonValue(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•]\s*/, '').trim())
      .filter(Boolean);
  }
  return [];
}

function truncate(text, max = MAX_TOOL_RESULT_CHARS) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…[已截断，可用 read_evidence 查看全文]`;
}

function decodeSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeToolCalls(list) {
  if (!Array.isArray(list)) return [];
  const calls = [];
  list.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const name = String(raw.name || raw.function?.name || '').trim();
    if (!name) return;
    let args = raw.arguments ?? raw.function?.arguments ?? {};
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
    calls.push({
      id: String(raw.id || raw.tool_call_id || `call_${index + 1}`),
      name,
      arguments: args
    });
  });
  return calls;
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  const out = [];
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    const role = message.role === 'assistant' ? 'assistant' : message.role === 'user' ? 'user' : '';
    if (!role) continue;
    const content = typeof message.content === 'string' ? message.content : String(message.content ?? '');
    if (!content.trim()) continue;
    out.push({ role, content });
  }
  return out;
}

/**
 * 创建课程 Copilot。
 *
 * @param {{
 *   db: any,
 *   knowledgeIndex?: any,
 *   llmStore?: {resolveForRole?: (role: string) => any} | null,
 *   streamFn?: (model: any, options: any) => Promise<any>,
 *   llmModel?: any,
 *   maxSteps?: number,
 *   timeoutMs?: number,
 *   systemPrompt?: string
 * }} options
 */
export function createStudyCopilot({
  db,
  knowledgeIndex = null,
  llmStore = null,
  streamFn = null,
  llmModel = null,
  fetchImpl = undefined,
  maxSteps = DEFAULT_MAX_STEPS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  systemPrompt = COPILOT_SYSTEM_PROMPT
} = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createStudyCopilot 需要一个已打开的 SQLite 连接');
  }
  const index = knowledgeIndex || createKnowledgeIndex(db);
  const stepLimit = Math.min(Math.max(Number(maxSteps) || DEFAULT_MAX_STEPS, 1), 12);
  const timeLimit = Math.max(Number(timeoutMs) || DEFAULT_TIMEOUT_MS, 1_000);

  async function resolveStreamFn() {
    if (typeof streamFn === 'function') return streamFn;
    const module = await import('../llm/client.mjs');
    if (typeof module.streamChatCompletion !== 'function') {
      throw new Error('LLM 客户端缺少 streamChatCompletion 导出');
    }
    return module.streamChatCompletion;
  }

  function inScope(courseId, scopeCourseIds) {
    if (!scopeCourseIds.length) return true;
    return scopeCourseIds.includes(courseId);
  }

  function toolListCourses(scopeCourseIds) {
    const rows = db.prepare('SELECT * FROM courses ORDER BY name').all();
    return rows
      .filter((course) => inScope(course.id, scopeCourseIds))
      .map((course) => {
        const lessons = db.prepare('SELECT COUNT(*) AS total FROM lessons WHERE course_id = ?').get(course.id);
        const pending = db
          .prepare('SELECT COUNT(*) AS total FROM assignments WHERE course_id = ? AND completed = 0')
          .get(course.id);
        const recentRows = db
          .prepare(
            `SELECT id, index_num, title, date, start_time, note_status, slides_json, asr_json
             FROM lessons WHERE course_id = ?
             ORDER BY CASE WHEN date = '' THEN 1 ELSE 0 END, date DESC, index_num DESC
             LIMIT 6`
          )
          .all(course.id);
        const recentLessons = recentRows.map((lesson) => {
          const slides = parseJsonValue(lesson.slides_json, []);
          const asr = parseJsonValue(lesson.asr_json, []);
          return {
            id: lesson.id,
            indexNum: Number(lesson.index_num) || 0,
            title: lesson.title || '',
            date: lesson.date || '',
            startTime: lesson.start_time || '',
            noteStatus: lesson.note_status || 'none',
            slideCount: Array.isArray(slides) ? slides.length : 0,
            asrCount: Array.isArray(asr) ? asr.length : 0
          };
        });
        const rules = parseJsonValue(course.rules_json, {}) || {};
        const schedule = parseJsonValue(course.schedule_json, []);
        return {
          citationId: `course:${course.id}`,
          id: course.id,
          name: course.name,
          teacher: course.teacher || '',
          semester: course.semester || '',
          campus: course.campus || '',
          location: course.location || '',
          credits: course.credits ?? null,
          schedule: Array.isArray(schedule) ? schedule : [],
          rules: {
            assessment: typeof rules.assessment === 'string' ? rules.assessment : '',
            submission: typeof rules.submission === 'string' ? rules.submission : '',
            attendance: typeof rules.attendance === 'string' ? rules.attendance : '',
            notes: typeof rules.notes === 'string' ? rules.notes : ''
          },
          lessonCount: Number(lessons?.total) || 0,
          pendingAssignments: Number(pending?.total) || 0,
          recentLessons
        };
      });
  }

  function toolListAssignments(args, scopeCourseIds) {
    const courseId = typeof args.courseId === 'string' ? args.courseId.trim() : '';
    const onlyPending = Boolean(args.onlyPending);
    const where = [];
    const params = [];
    if (courseId) {
      where.push('a.course_id = ?');
      params.push(courseId);
    }
    if (scopeCourseIds.length) {
      where.push(`a.course_id IN (${scopeCourseIds.map(() => '?').join(',')})`);
      params.push(...scopeCourseIds);
    }
    if (onlyPending) where.push('a.completed = 0');
    const sql = `SELECT a.*, c.name AS course_name, c.teacher AS course_teacher
      FROM assignments a LEFT JOIN courses c ON c.id = a.course_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY CASE WHEN a.due_date = '' THEN 1 ELSE 0 END, a.due_date, a.due_time, a.title`;
    const rows = db.prepare(sql).all(...params);
    const targetCourseIds = courseId
      ? [courseId]
      : scopeCourseIds.length
        ? scopeCourseIds
        : db.prepare('SELECT id FROM courses').all().map((r) => r.id);
    const oralClues = [];
    for (const cid of targetCourseIds) {
      if (!inScope(cid, scopeCourseIds)) continue;
      const courseRow = db.prepare('SELECT * FROM courses WHERE id = ?').get(cid);
      if (!courseRow) continue;
      const lessonRows = db.prepare('SELECT * FROM lessons WHERE course_id = ?').all(cid);
      const clues = scanCourseClues({
        course: courseRow,
        lessons: lessonRows,
        existingAssignments: rows.filter((r) => r.course_id === cid),
        limit: 6
      });
      for (const clue of clues) {
        if (clue.alreadySaved) continue;
        oralClues.push({
          citationId: clue.citationId,
          courseId: clue.courseId,
          courseName: clue.courseName,
          lessonId: clue.lessonId,
          lessonIndex: clue.lessonIndex,
          lessonDate: clue.lessonDate,
          page: clue.page,
          startSec: clue.startSec,
          kind: clue.kind,
          confidence: clue.confidence,
          deadlineText: clue.deadlineText,
          suggestedDueDate: clue.suggestedDueDate,
          quote: clue.quote
        });
      }
    }
    return {
      assignments: rows.map((row) => ({
        citationId: `assignment:${row.id}`,
        id: row.id,
        courseId: row.course_id,
        courseName: row.course_name || '',
        lessonId: row.lesson_id || '',
        title: row.title,
        description: row.description || '',
        dueDate: row.due_date || '',
        dueTime: row.due_time || '',
        dueText: row.due_text || '',
        submitMethod: row.submit_method || '',
        source: row.source || '',
        sourceRef: row.source_ref || '',
        evidence: row.evidence || '',
        completed: Boolean(row.completed),
        submittedRemote: Boolean(row.submitted_remote)
      })),
      oralClues: oralClues.slice(0, 14)
    };
  }

  function toolGetLessonNotes(args, scopeCourseIds) {
    const lessonId = typeof args.lessonId === 'string' ? args.lessonId.trim() : '';
    if (!lessonId) return { ok: false, error: '缺少 lessonId' };
    const lesson = db
      .prepare(
        `SELECT l.*, c.name AS course_name, c.teacher AS course_teacher, c.semester AS course_semester
         FROM lessons l LEFT JOIN courses c ON c.id = l.course_id WHERE l.id = ?`
      )
      .get(lessonId);
    if (!lesson) return { ok: false, error: `没有找到课次 ${lessonId}` };
    if (!inScope(lesson.course_id, scopeCourseIds)) {
      return { ok: false, error: '该课次不在当前会话的课程范围内' };
    }
    const notes = parseJsonValue(lesson.notes_json, {});
    const slides = parseJsonValue(lesson.slides_json, []);
    const asr = parseJsonValue(lesson.asr_json, []);
    const slideCount = Array.isArray(slides) ? slides.length : 0;
    const asrCount = Array.isArray(asr) ? asr.length : 0;
    const summaryText = lesson.summary || '';
    const detailedText = typeof notes.detailed === 'string' ? notes.detailed : '';
    const examText = typeof notes.exam === 'string' ? notes.exam : '';
    const outlineText = typeof notes.outline === 'string' ? notes.outline : '';
    const asrExcerpt =
      !summaryText && !detailedText && Array.isArray(asr) && asr.length
        ? sampleAsrForCopilot(lesson.id, asr, 3500)
        : [];

    return {
      citationId: `lesson:${lesson.id}`,
      lessonId: lesson.id,
      courseId: lesson.course_id,
      courseName: lesson.course_name || '',
      teacher: lesson.course_teacher || '',
      semester: lesson.course_semester || '',
      title: lesson.title,
      date: lesson.date || '',
      startTime: lesson.start_time || '',
      endTime: lesson.end_time || '',
      location: lesson.location || '',
      lecturer: lesson.lecturer || '',
      replayUrl: lesson.replay_url || '',
      noteStatus: lesson.note_status || 'none',
      slideCount,
      asrCount,
      summary: summaryText,
      keyTakeaways: asArray(notes.keyTakeaways),
      detailedNotes: detailedText,
      examNotes: examText,
      outline: outlineText,
      ...(asrExcerpt.length ? { asrExcerpt } : {})
    };
  }

  function toolSearchMaterials(args, scope, scopeCourseIds, scopeDocTypes) {
    const query = typeof args.query === 'string' ? args.query : '';
    if (!query.trim()) return { ok: false, error: '缺少 query' };
    const requestedCourses = Array.isArray(args.courseIds) ? args.courseIds.map(String).filter(Boolean) : [];
    let courseIds = requestedCourses;
    if (scopeCourseIds.length) {
      courseIds = requestedCourses.length
        ? requestedCourses.filter((id) => scopeCourseIds.includes(id))
        : scopeCourseIds;
      if (!courseIds.length) {
        return { query, total: 0, results: [] };
      }
    }
    const requestedTypes = Array.isArray(args.docTypes) ? args.docTypes.map(String).filter(Boolean) : [];
    let docTypes = requestedTypes;
    if (scopeDocTypes.length) {
      docTypes = requestedTypes.length
        ? requestedTypes.filter((t) => scopeDocTypes.includes(t))
        : scopeDocTypes;
      if (!docTypes.length) {
        return { query, total: 0, results: [] };
      }
    }
    const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);
    const { results, total } = index.search({ query, courseIds, docTypes, limit });
    return {
      query,
      total,
      results: results.map((row) => ({
        citationId: row.id,
        docType: row.docType,
        courseId: row.courseId,
        courseName: row.courseName,
        lessonId: row.lessonId,
        lessonTitle: row.lessonTitle,
        page: row.page,
        timestampSec: row.timestampSec,
        replayUrl: row.replayUrl,
        title: row.title,
        text: truncate(row.body, 900),
        score: row.score
      }))
    };
  }

  function toolReadEvidence(args, scopeCourseIds = [], scopeDocTypes = []) {
    const ids = Array.isArray(args.ids) ? args.ids : typeof args.ids === 'string' ? [args.ids] : [];
    if (!ids.length) return { ok: false, error: '缺少 ids' };
    const evidence = [];
    for (const rawId of ids.slice(0, 12)) {
      const id = String(rawId || '').trim();
      if (!id) continue;
      const found = index.getEvidence(id);
      if (!found) {
        evidence.push({ citationId: id, ok: false, error: '引用不存在' });
        continue;
      }
      if (scopeCourseIds.length && found.courseId && !scopeCourseIds.includes(String(found.courseId))) {
        evidence.push({ citationId: id, ok: false, error: '引用超出当前课程范围' });
        continue;
      }
      if (scopeDocTypes.length && found.docType && !scopeDocTypes.includes(String(found.docType))) {
        evidence.push({ citationId: id, ok: false, error: '引用超出当前知识源范围' });
        continue;
      }
      evidence.push({
        citationId: found.id,
        ok: true,
        docType: found.docType,
        courseId: found.courseId,
        courseName: found.courseName,
        lessonId: found.lessonId,
        lessonTitle: found.lessonTitle,
        page: found.page,
        timestampSec: found.timestampSec,
        replayUrl: found.replayUrl,
        title: found.title,
        text: truncate(found.body, 4000)
      });
    }
    return { evidence };
  }

  function runTool(name, args, scope) {
    const scopeCourseIds = Array.isArray(scope?.courseIds) ? scope.courseIds : [];
    const scopeDocTypes = Array.isArray(scope?.docTypes) ? scope.docTypes : [];
    try {
      switch (name) {
        case 'list_my_courses':
          return { ok: true, courses: toolListCourses(scopeCourseIds) };
        case 'list_assignments':
          return { ok: true, ...toolListAssignments(args || {}, scopeCourseIds) };
        case 'get_lesson_notes':
          return toolGetLessonNotes(args || {}, scopeCourseIds);
        case 'search_study_materials':
          return toolSearchMaterials(args || {}, scope, scopeCourseIds, scopeDocTypes);
        case 'read_evidence':
          return { ok: true, ...toolReadEvidence(args || {}, scopeCourseIds, scopeDocTypes) };
        default:
          return { ok: false, error: `未知工具：${name}` };
      }
    } catch (error) {
      return { ok: false, error: error?.message || '工具执行失败' };
    }
  }

  function saveMessage({ sessionId, role, content, citations, scope }) {
    db.prepare(
      `INSERT INTO copilot_messages(id, session_id, role, content, citations_json, scope_json, created_at)
       VALUES(?,?,?,?,?,?,?)`
    ).run(
      randomUUID(),
      sessionId,
      role,
      String(content ?? ''),
      JSON.stringify(Array.isArray(citations) ? citations : []),
      JSON.stringify(scope || {}),
      new Date().toISOString()
    );
  }

  /**
   * 校验并清洗回答中的引用链接。
   * 合法引用保留，编造的 citationId 只保留文字标签。
   */
  function validateCitations(text) {
    const citations = [];
    const seen = new Set();
    const unknown = [];
    let changed = false;
    const cleaned = String(text ?? '').replace(CITE_LINK_RE, (full, label, rawId) => {
      const id = decodeSafe(rawId.trim());
      const evidence = index.getEvidence(id);
      if (!evidence) {
        changed = true;
        unknown.push(id);
        return String(label || id);
      }
      if (!seen.has(id)) {
        seen.add(id);
        citations.push({
          id,
          label: String(label || '').trim(),
          docType: evidence.docType || '',
          courseId: evidence.courseId || '',
          courseName: evidence.courseName || '',
          lessonId: evidence.lessonId || '',
          lessonTitle: evidence.lessonTitle || '',
          page: evidence.page ?? null,
          timestampSec: evidence.timestampSec ?? null,
          replayUrl: evidence.replayUrl || '',
          title: evidence.title || '',
          snippet: evidence.snippet || ''
        });
      }
      return full;
    });
    return { text: cleaned, citations, unknown, changed };
  }

  /**
   * 提问：跑工具循环并把结果流式回推。
   *
   * @param {{
   *   messages?: Array<{role: string, content: string}>,
   *   scope?: {courseIds?: string[], docTypes?: string[]},
   *   sessionId?: string,
   *   signal?: AbortSignal,
   *   emit?: (event: {type: string, [key: string]: any}) => void
   * }} request
   */
  async function ask({ messages = [], scope = null, sessionId = 'default', signal, emit = null } = {}) {
    const scopeCourseIds = Array.isArray(scope?.courseIds) ? scope.courseIds.map(String).filter(Boolean) : [];
    const scopeDocTypes = Array.isArray(scope?.docTypes) ? scope.docTypes.map(String).filter(Boolean) : [];
    const normalizedScope = { courseIds: scopeCourseIds, docTypes: scopeDocTypes };
    const session = String(sessionId || 'default');

    const emitEvent = (event) => {
      if (typeof emit !== 'function') return;
      try {
        emit(event);
      } catch {
        /* 前端回调异常不应中断回答 */
      }
    };

    const history = normalizeMessages(messages);
    if (!history.length) {
      const message = '请先输入一个问题。';
      emitEvent({ type: 'error', message });
      return { ok: false, content: '', citations: [], error: message };
    }

    let model = llmModel;
    if (!model && llmStore && typeof llmStore.resolveForRole === 'function') {
      try {
        model = llmStore.resolveForRole('copilot');
      } catch {
        model = null;
      }
    }
    if (!model) {
      const message = '尚未配置 Copilot 使用的模型，请先在设置里绑定一个 OpenAI 或 Anthropic 模型。';
      emitEvent({ type: 'error', message });
      return { ok: false, content: '', citations: [], error: message };
    }

    let stream;
    try {
      stream = await resolveStreamFn();
    } catch (error) {
      const message = `LLM 客户端不可用：${error?.message || error}`;
      emitEvent({ type: 'error', message });
      return { ok: false, content: '', citations: [], error: message };
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeLimit);

    let combinedSignal = controller.signal;
    if (signal) {
      if (typeof AbortSignal.any === 'function') combinedSignal = AbortSignal.any([controller.signal, signal]);
      else if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    const llmMessages = history.slice(-MAX_HISTORY_MESSAGES).map((message) => ({ ...message }));

    let answer = '';
    let usage = null;
    let finishReason = '';
    let stepsUsed = 0;

    const runStep = async ({ msgs, tools }) => {
      let stepText = '';
      let sawDelta = false;
      const onTextDelta = (delta) => {
        const chunk = String(delta ?? '');
        if (!chunk) return;
        sawDelta = true;
        stepText += chunk;
        emitEvent({ type: 'text', text: chunk });
      };

      const request = {
        messages: msgs.slice(),
        system: systemPrompt,
        tools,
        maxTokens: model.maxTokens ?? 4096,
        disableThinking: true,
        signal: combinedSignal,
        onTextDelta,
        ...(fetchImpl ? { fetchImpl } : {})
      };
      // temperature 未配置时不要传 null，避免严格的上游接口报参数错误。
      if (model.temperature !== null && model.temperature !== undefined) request.temperature = model.temperature;
      const result = await stream(model, request);

      if (!sawDelta && result && typeof result.content === 'string' && result.content) onTextDelta(result.content);
      if (result?.usage) usage = result.usage;
      if (result?.finishReason) finishReason = String(result.finishReason);
      return { stepText, result };
    };

    try {
      emitEvent({ type: 'status', text: '正在理解你的问题…' });
      for (let step = 0; step < stepLimit; step += 1) {
        stepsUsed = step + 1;
        const isForcedSynthesisStep = step === stepLimit - 1 && step > 0;
        const msgsForStep = isForcedSynthesisStep
          ? [
              ...llmMessages,
              {
                role: 'user',
                content:
                  '请直接根据以上工具返回的真实资料给出清晰回答并附上 cite:// 引用；如未查到相关记录，请明确说明并列出已查询的范围。'
              }
            ]
          : llmMessages;

        const { stepText, result } = await runStep({
          msgs: msgsForStep,
          tools: isForcedSynthesisStep ? undefined : TOOLS
        });

        const toolCalls = normalizeToolCalls(result?.toolCalls);
        if (!toolCalls.length) {
          if (stepText.trim()) {
            answer = stepText;
            break;
          }
          // Model returned neither text nor valid tool calls (e.g. empty tool name):
          // run one final synthesis pass without tool definitions so the user gets an answer.
          if (llmMessages.length > history.length || step > 0) {
            emitEvent({ type: 'status', text: '正在整理最终回答…' });
            const synth = await runStep({
              msgs: [
                ...llmMessages,
                {
                  role: 'user',
                  content:
                    '请直接根据以上工具返回的真实资料给出清晰回答并附上 cite:// 引用；如未查到相关记录，请明确说明并列出已查询的范围。'
                }
              ],
              tools: undefined
            });
            answer = synth.stepText;
          }
          break;
        }

        // 这一轮只是「我要查资料」的前言，清掉已流式输出的文字，避免和最终答案混在一起。
        if (stepText.trim()) emitEvent({ type: 'reset_text', text: '' });

        llmMessages.push({
          role: 'assistant',
          content: stepText,
          tool_calls: toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.arguments) }
          }))
        });

        for (const call of toolCalls) {
          emitEvent({ type: 'status', text: `正在检索：${call.name}` });
          const toolResult = runTool(call.name, call.arguments, normalizedScope);
          llmMessages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content: truncate(JSON.stringify(toolResult))
          });
        }
        emitEvent({ type: 'status', text: '正在整理资料与引用…' });
      }

      if (!answer.trim()) {
        if (stepsUsed >= stepLimit) {
          answer = '连续检索已达到上限，请把问题拆得更具体一些（例如指定课程或课次）后再试。';
          emitEvent({ type: 'text', text: answer });
        } else {
          const message = `模型未返回有效回答（steps=${stepsUsed}, finishReason=${finishReason || 'unknown'}），请重试或检查模型设置。`;
          emitEvent({ type: 'error', message });
          return { ok: false, content: '', citations: [], steps: stepsUsed, finishReason, error: message };
        }
      }

      emitEvent({ type: 'status', text: '正在核对引用…' });
      const validated = validateCitations(answer);
      if (validated.changed) emitEvent({ type: 'reset_text', text: validated.text });
      emitEvent({ type: 'citations', citations: validated.citations });

      const lastUserMessage = [...history].reverse().find((message) => message.role === 'user');
      try {
        if (lastUserMessage) {
          saveMessage({
            sessionId: session,
            role: 'user',
            content: lastUserMessage.content,
            citations: [],
            scope: normalizedScope
          });
        }
        saveMessage({
          sessionId: session,
          role: 'assistant',
          content: validated.text,
          citations: validated.citations,
          scope: normalizedScope
        });
      } catch {
        /* 持久化失败不影响本次回答 */
      }

      const payload = {
        ok: true,
        content: validated.text,
        citations: validated.citations,
        unknownCitations: validated.unknown,
        steps: stepsUsed,
        usage,
        finishReason
      };
      emitEvent({ type: 'done', ...payload });
      return payload;
    } catch (error) {
      const message = timedOut
        ? `回答超时（${Math.round(timeLimit / 1000)} 秒），请稍后重试或缩小问题范围。`
        : error?.message || '生成回答失败';
      emitEvent({ type: 'error', message, aborted: Boolean(combinedSignal?.aborted) });
      return { ok: false, content: '', citations: [], error: message };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ask, tools: TOOLS, knowledgeIndex: index, systemPrompt };
}
