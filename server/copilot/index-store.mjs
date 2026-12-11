/**
 * server/copilot/index-store.mjs
 *
 * SQLite FTS5 学习资料索引：把课程、课次、逐页 PPT、ASR 转写、作业和资料正文
 * 全部写进 `knowledge_fts`，让 Copilot 可以在**不装任何分词扩展**的前提下，
 * 用纯 SQLite 检索中文课程知识。
 *
 * 中文分词策略（零依赖）
 * ----------------------
 * FTS5 自带的 unicode61 分词器会把一整段连续汉字当成一个 token，
 * 所以中文查询几乎匹配不到东西。这里我们在**写入时**把连续汉字切成
 * 重叠的双字（bigram）并用空格连接，FTS5 就会把每个 bigram 当成独立 token：
 *
 *   "数据结构与算法" -> 数据 据结 结构 构与 与算 算法
 *
 * 检索时再用**短语查询**（"数据 据结 结构"）把这几个 bigram 按顺序粘回去，
 * 等价于一次精确的中文子串匹配；BM25 负责排序。
 *
 * 为了让单字查询（例如「法」）也能命中，`buildIndexTerms` 会在 bigram 序列
 * **末尾**追加单字 token。因为追加在末尾，bigram 之间的相邻关系完全不变，
 * 短语查询仍然精确。
 */

const CJK_PATTERN = /[\u3400-\u9fff]/;
const SEGMENT_PATTERN = /[\u3400-\u9fff]+|[a-z0-9]+/g;

/** 索引里允许出现过的文档类型（用于参数校验与统计）。 */
export const DOC_TYPES = Object.freeze(['course', 'lesson', 'slide', 'asr', 'assignment', 'material']);

const DOC_TYPE_STAT_KEY = Object.freeze({
  course: 'courses',
  lesson: 'lessons',
  slide: 'slides',
  asr: 'asrChunks',
  assignment: 'assignments',
  material: 'materials'
});

function normalizeInput(input) {
  let text = input === null || input === undefined ? '' : String(input);
  text = text.normalize('NFKC');
  return text.toLowerCase();
}

/** 把文本切分成「连续汉字段」和「拉丁/数字段」两类片段。 */
function segmentsOf(input) {
  const text = normalizeInput(input);
  if (!text) return [];
  return [...text.matchAll(SEGMENT_PATTERN)].map((match) => match[0]);
}

function isCjk(segment) {
  return CJK_PATTERN.test(segment[0]);
}

/**
 * 中文 bigram 分词器（拉丁字母与数字转小写后整体保留）。
 *
 * @param {string} input
 * @returns {string} 以空格连接的 token 串，可直接作为 FTS5 的 `terms` 列
 * @example tokenizeCjk('数据结构与算法') // '数据 据结 结构 构与 与算 算法'
 */
export function tokenizeCjk(input) {
  const tokens = [];
  for (const segment of segmentsOf(input)) {
    if (!isCjk(segment)) {
      tokens.push(segment);
      continue;
    }
    if (segment.length === 1) {
      tokens.push(segment);
      continue;
    }
    for (let i = 0; i < segment.length - 1; i += 1) tokens.push(segment.slice(i, i + 2));
  }
  return tokens.join(' ');
}

/**
 * 实际写入 `knowledge_fts.terms` 的 token 串：bigram 在前，单字在后。
 * 单字 token 只用于兜底单字检索，不会破坏 bigram 的相邻关系。
 */
export function buildIndexTerms(input) {
  const bigrams = tokenizeCjk(input);
  const unigrams = [];
  for (const segment of segmentsOf(input)) {
    if (!isCjk(segment) || segment.length < 2) continue;
    for (const char of segment) unigrams.push(char);
  }
  if (!unigrams.length) return bigrams;
  return `${bigrams} ${unigrams.join(' ')}`.trim();
}

/**
 * 把用户问题转成 FTS5 MATCH 表达式：每个连续片段是一个 bigram 短语，片段之间用 AND。
 *
 * @example buildMatchQuery('数据结构 复杂度')
 *   // 'terms : ("数据 据结 结构" AND "复杂 杂度")'
 */
export function buildMatchQuery(input) {
  const groups = [];
  for (const segment of segmentsOf(input)) {
    if (isCjk(segment) && segment.length > 1) {
      const tokens = [];
      for (let i = 0; i < segment.length - 1; i += 1) tokens.push(segment.slice(i, i + 2));
      groups.push(`"${tokens.join(' ')}"`);
    } else {
      groups.push(`"${segment}"`);
    }
  }
  if (!groups.length) return '';
  return `terms : (${groups.join(' AND ')})`;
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

function asText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.filter(Boolean).join('\n');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function snippetOf(body, length = 160) {
  const flat = String(body || '').replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length)}…` : flat;
}

function pushDoc(docs, doc) {
  const id = String(doc.id);
  const title = String(doc.title || '');
  const body = String(doc.body || '').trim();
  if (!body && !title) return;
  docs.push({
    id,
    docType: doc.docType,
    courseId: String(doc.courseId || ''),
    courseName: String(doc.courseName || ''),
    lessonId: doc.lessonId ? String(doc.lessonId) : '',
    lessonTitle: doc.lessonTitle ? String(doc.lessonTitle) : '',
    page: Number.isFinite(doc.page) ? doc.page : null,
    timestampSec: Number.isFinite(doc.timestampSec) ? doc.timestampSec : null,
    endSec: Number.isFinite(doc.endSec) ? doc.endSec : null,
    source: String(doc.source || ''),
    confidence: doc.confidence ?? null,
    replayUrl: String(doc.replayUrl || ''),
    title,
    body
  });
}

function courseRulesText(rules) {
  if (!rules || typeof rules !== 'object') return [];
  const lines = [];
  const labels = [
    ['attendance', '考勤方式'],
    ['assessment', '考核方式'],
    ['submission', '作业提交'],
    ['notes', '课程备注']
  ];
  for (const [key, label] of labels) {
    const value = asText(rules[key]).trim();
    if (value) lines.push(`${label}：${value}`);
  }
  const links = rules.links;
  if (Array.isArray(links) && links.length) {
    const rendered = links
      .map((link) => (typeof link === 'string' ? link : [link?.title, link?.url].filter(Boolean).join(' ')))
      .filter(Boolean);
    if (rendered.length) lines.push(`相关链接：${rendered.join('；')}`);
  } else if (typeof links === 'string' && links.trim()) {
    lines.push(`相关链接：${links.trim()}`);
  }
  return lines;
}

/**
 * 创建 FTS5 知识索引读写器。
 *
 * @param {import('node:sqlite').DatabaseSync} db 已由 `openDatabase()` 建表的连接
 */
export function createKnowledgeIndex(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createKnowledgeIndex 需要一个已打开的 SQLite 连接');
  }

  /** @type {Map<string, any>|null} */
  let evidenceCache = null;

  function invalidate() {
    evidenceCache = null;
  }

  function ensureEvidenceCache() {
    if (evidenceCache) return evidenceCache;
    const cache = new Map();
    for (const row of db.prepare('SELECT meta, body FROM knowledge_fts').all()) {
      let meta;
      try {
        meta = JSON.parse(row.meta);
      } catch {
        continue;
      }
      if (!meta || !meta.id) continue;
      cache.set(String(meta.id), { ...meta, body: row.body });
    }
    evidenceCache = cache;
    return cache;
  }

  const TAG_LABELS = { key: '重点', exam: '考点', question: '疑问' };

  function displayLessonTitle(lesson) {
    const raw = String(lesson.title || '').trim();
    const num = Number(lesson.index_num) || 0;
    const shortDate = String(lesson.date || '').slice(5, 10);
    const generic =
      !raw ||
      /^(第\s*)?\d+(\s*[-–~～]\s*\d+)?\s*节$/.test(raw) ||
      /^\d{1,2}:\d{2}\s*[-–~～]\s*\d{1,2}:\d{2}$/.test(raw);
    if (!generic) return raw;
    const base = num > 0 ? `第 ${num} 讲` : raw || '课次';
    return shortDate ? `${base}（${shortDate}）` : base;
  }

  function buildLessonDocs(lesson, courseName) {
    const docs = [];
    const lessonLabel = displayLessonTitle(lesson);
    const notes = parseJsonValue(lesson.notes_json, {});
    const notesLines = [];
    if (lesson.summary) notesLines.push(`摘要：${lesson.summary}`);
    const takeaways = asArray(notes.keyTakeaways);
    if (takeaways.length) notesLines.push(`要点：\n${takeaways.map((item) => `- ${item}`).join('\n')}`);
    if (notes.detailed) notesLines.push(`详细笔记：\n${asText(notes.detailed)}`);
    if (notes.exam) notesLines.push(`考点提示：\n${asText(notes.exam)}`);
    if (notes.outline) notesLines.push(`复习提纲：\n${asText(notes.outline)}`);
    const manualObj = notes && typeof notes.manual === 'object' && notes.manual ? notes.manual : {};
    const lectureNote = asText(manualObj.lectureNote || manualObj.lecture_note).trim();
    if (lectureNote) notesLines.push(`本讲批注：${lectureNote}`);
    const alerts = asArray(notes.ruleAlerts);
    if (alerts.length) notesLines.push(`规则提醒：${alerts.join('；')}`);
    const warnings = asArray(notes.warnings);
    if (warnings.length) notesLines.push(`注意事项：${warnings.join('；')}`);
    if (lesson.lecturer) notesLines.push(`主讲：${lesson.lecturer}`);
    if (lesson.date) notesLines.push(`上课日期：${lesson.date}`);

    pushDoc(docs, {
      id: `lesson:${lesson.id}`,
      docType: 'lesson',
      courseId: lesson.course_id,
      courseName,
      lessonId: lesson.id,
      lessonTitle: lessonLabel,
      replayUrl: lesson.replay_url || '',
      title: lessonLabel,
      body: notesLines.join('\n')
    });

    const manualPageNotes = new Map();
    if (Array.isArray(manualObj.pageNotes)) {
      for (const item of manualObj.pageNotes) {
        const p = Number(item && item.page);
        if (Number.isFinite(p) && p > 0) manualPageNotes.set(p, item);
      }
    }

    const asrList = parseJsonValue(lesson.asr_json, []);
    const hasLessonAsr =
      Array.isArray(asrList) &&
      asrList.some((seg) => seg && typeof seg === 'object' && Boolean(asText(seg.text).trim()));

    const slides = parseJsonValue(lesson.slides_json, []);
    if (Array.isArray(slides)) {
      for (const slide of slides) {
        if (!slide || typeof slide !== 'object') continue;
        const page = Number(slide.page);
        if (!Number.isFinite(page)) continue;
        const bullets = asArray(slide.pptBullets);
        const slideLines = [];
        if (slide.title) slideLines.push(`页码标题：${slide.title}`);
        if (bullets.length) slideLines.push(`PPT 要点：\n${bullets.map((item) => `- ${item}`).join('\n')}`);
        const pageNote = asText(slide.aiNote || slide.teacherNote);
        if (pageNote) slideLines.push(`AI 整理要点：${pageNote}`);
        if (slide.asrExcerpt && !hasLessonAsr) slideLines.push(`课堂原话摘录：${asText(slide.asrExcerpt)}`);
        const personal = manualPageNotes.get(page);
        if (personal) {
          const tagLabel = TAG_LABELS[String(personal.tag || '')] || '';
          if (tagLabel) slideLines.push(`页面标记：${tagLabel}`);
          if (personal.text) slideLines.push(`个人批注：${asText(personal.text)}`);
        }
        const startSec = Number(slide.createdSec ?? slide.startSec);
        const endSec = Number(slide.endSec);
        const hasTiming =
          (Number.isFinite(startSec) && startSec > 0) ||
          (Number.isFinite(endSec) && endSec > 0);
        pushDoc(docs, {
          id: `slide:${lesson.id}:p${page}`,
          docType: 'slide',
          courseId: lesson.course_id,
          courseName,
          lessonId: lesson.id,
          lessonTitle: lessonLabel,
          page,
          timestampSec: hasTiming && Number.isFinite(startSec) ? startSec : null,
          replayUrl: lesson.replay_url || '',
          title: slide.title ? `P.${page} ${slide.title}` : `P.${page}`,
          body: slideLines.join('\n')
        });
      }
    }

    const slideWindows = [];
    if (Array.isArray(slides)) {
      for (const slide of slides) {
        if (!slide || typeof slide !== 'object') continue;
        const p = Number(slide.page);
        const sSec = Number(slide.createdSec ?? slide.startSec);
        const eSec = Number(slide.endSec);
        if (Number.isFinite(p) && p > 0 && Number.isFinite(sSec) && (sSec > 0 || (Number.isFinite(eSec) && eSec > sSec))) {
          slideWindows.push({ page: p, startSec: sSec, endSec: Number.isFinite(eSec) && eSec > sSec ? eSec : null });
        }
      }
      slideWindows.sort((a, b) => a.startSec - b.startSec);
    }

    const inferAsrPage = (sec) => {
      if (!Number.isFinite(sec) || !slideWindows.length) return null;
      for (let i = 0; i < slideWindows.length; i += 1) {
        const win = slideWindows[i];
        const isLast = i === slideWindows.length - 1;
        if (win.endSec !== null && sec >= win.startSec && (isLast ? sec <= win.endSec : sec < win.endSec)) {
          return win.page;
        }
      }
      let matched = null;
      for (const win of slideWindows) {
        if (sec >= win.startSec) matched = win.page;
      }
      return matched;
    };

    const asrChunks = parseJsonValue(lesson.asr_json, []);
    if (Array.isArray(asrChunks)) {
      asrChunks.forEach((chunk, index) => {
        if (!chunk || typeof chunk !== 'object') return;
        const text = asText(chunk.text).trim();
        if (!text) return;
        const startSec = Number(chunk.startSec);
        const endSec = Number(chunk.endSec);
        const explicitPage = chunk.page === null || chunk.page === undefined || chunk.page === '' ? null : Number(chunk.page);
        const page = Number.isFinite(explicitPage) && explicitPage > 0 ? explicitPage : inferAsrPage(startSec);
        const citationId = asText(chunk.citationId) || `asr:${lesson.id}:${index}`;
        pushDoc(docs, {
          id: citationId,
          docType: 'asr',
          courseId: lesson.course_id,
          courseName,
          lessonId: lesson.id,
          lessonTitle: lessonLabel,
          page,
          timestampSec: Number.isFinite(startSec) ? startSec : null,
          endSec: Number.isFinite(endSec) ? endSec : null,
          source: chunk.source || 'zhiyun',
          confidence: chunk.confidence ?? null,
          replayUrl: lesson.replay_url || '',
          title: `${lessonLabel} · 语音识别 第 ${index + 1} 段`,
          body: text
        });
      });
    }
    return docs;
  }

  function docToRow(doc) {
    const meta = {
      id: doc.id,
      docType: doc.docType,
      courseId: doc.courseId,
      courseName: doc.courseName,
      lessonId: doc.lessonId,
      lessonTitle: doc.lessonTitle,
      page: doc.page,
      timestampSec: doc.timestampSec,
      endSec: doc.endSec,
      source: doc.source,
      confidence: doc.confidence,
      replayUrl: doc.replayUrl,
      title: doc.title,
      snippet: snippetOf(doc.body)
    };
    return {
      terms: buildIndexTerms(doc.docType === 'asr' ? doc.body : `${doc.title}\n${doc.body}`),
      body: doc.body,
      meta,
      metaJson: JSON.stringify(meta),
      courseId: doc.courseId,
      docType: doc.docType
    };
  }

  function excerptAround(body, query, maxLength = 120) {
    const flat = String(body || '').replace(/\s+/g, ' ').trim();
    if (!flat) return '';
    const q = String(query || '').trim().toLowerCase();
    const lower = flat.toLowerCase();
    let idx = q ? lower.indexOf(q) : -1;
    if (idx < 0 && q) {
      for (const token of q.split(/\s+/).filter(Boolean)) {
        const pos = lower.indexOf(token);
        if (pos >= 0) {
          idx = pos;
          break;
        }
      }
    }
    if (idx < 0 && q.length >= 2) {
      idx = lower.indexOf(q.slice(0, 2));
    }
    if (idx < 0) {
      return flat.length <= maxLength ? flat : `${flat.slice(0, maxLength - 1)}…`;
    }
    // 即使整段文本略短于 maxLength，只要命中位置靠后（如卡片末尾的个人批注），
    // 也围绕命中词居中裁剪，确保两行摘要必然露出命中的关键词。
    if (idx <= 28) {
      return flat.length <= maxLength ? flat : `${flat.slice(0, maxLength - 1)}…`;
    }
    const start = Math.max(0, idx - 22);
    const end = Math.min(flat.length, start + maxLength);
    return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
  }

  /** 增量更新单讲索引（lesson / slide / asr），避免每次批注全库重建 FTS5。 */
  function upsertLesson(lessonId) {
    const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    const courseName = lesson
      ? db.prepare('SELECT name FROM courses WHERE id = ?').get(lesson.course_id)?.name || ''
      : '';
    const nextDocs = lesson ? buildLessonDocs(lesson, courseName) : [];
    const existingRows = lesson
      ? db.prepare("SELECT rowid, meta FROM knowledge_fts WHERE course_id = ? AND doc_type IN ('lesson','slide','asr')").all(lesson.course_id)
      : db.prepare("SELECT rowid, meta FROM knowledge_fts WHERE doc_type IN ('lesson','slide','asr')").all();
    const deleteIds = [];
    const removedDocIds = [];
    for (const row of existingRows) {
      let meta;
      try {
        meta = JSON.parse(row.meta);
      } catch {
        continue;
      }
      if (meta && String(meta.lessonId || '') === String(lessonId)) {
        deleteIds.push(row.rowid);
        if (meta.id) removedDocIds.push(String(meta.id));
      }
    }
    const delStmt = db.prepare('DELETE FROM knowledge_fts WHERE rowid = ?');
    const insStmt = db.prepare(
      'INSERT INTO knowledge_fts(terms, body, meta, course_id, doc_type) VALUES(?,?,?,?,?)'
    );
    const prepared = nextDocs.map(docToRow);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const rowid of deleteIds) delStmt.run(rowid);
      for (const item of prepared) {
        insStmt.run(item.terms, item.body, item.metaJson, item.courseId, item.docType);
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
    if (evidenceCache) {
      for (const id of removedDocIds) evidenceCache.delete(id);
      for (const item of prepared) {
        evidenceCache.set(String(item.meta.id), { ...item.meta, body: item.body });
      }
    }
  }

  /** 重新索引全部课程数据；返回最新统计信息。 */
  function rebuild() {
    const docs = [];

    const courses = db.prepare('SELECT * FROM courses ORDER BY name').all();
    const courseNameById = new Map();
    for (const course of courses) courseNameById.set(course.id, course.name);

    const lessons = db.prepare('SELECT * FROM lessons ORDER BY course_id, date, index_num').all();

    for (const course of courses) {
      const rules = parseJsonValue(course.rules_json, {});
      const lines = [
        `课程：${course.name}`,
        course.code ? `课程代码：${course.code}` : '',
        course.teacher ? `授课教师：${course.teacher}` : '',
        course.semester ? `学期：${course.semester}` : '',
        course.campus ? `校区：${course.campus}` : '',
        course.location ? `上课地点：${course.location}` : '',
        Number.isFinite(course.credits) && course.credits ? `学分：${course.credits}` : '',
        ...courseRulesText(rules)
      ].filter(Boolean);
      pushDoc(docs, {
        id: `course:${course.id}`,
        docType: 'course',
        courseId: course.id,
        courseName: course.name,
        title: course.name,
        body: lines.join('\n')
      });
    }

    for (const lesson of lessons) {
      const courseName = courseNameById.get(lesson.course_id) || '';
      docs.push(...buildLessonDocs(lesson, courseName));
    }

    const parseRefSeconds = (raw) => {
      const m = String(raw || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (!m) return null;
      if (m[3] !== undefined) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      return Number(m[1]) * 60 + Number(m[2]);
    };

    const assignments = db.prepare('SELECT * FROM assignments ORDER BY course_id, due_date').all();
    for (const assignment of assignments) {
      const courseName = courseNameById.get(assignment.course_id) || '';
      const refText = String(assignment.source_ref || '').trim();
      const readableRef = refText && (/[:：]|P\.\d+|[\u4e00-\u9fff]/.test(refText)) ? refText : '';
      const lines = [
        `作业：${assignment.title}`,
        `所属课程：${courseName}`,
        `截止日期：${assignment.due_date || '未注明'}`,
        `截止时间：${assignment.due_time || '具体时刻未注明'}`,
        assignment.due_text ? `原文截止表述：${assignment.due_text}` : '',
        assignment.submit_method ? `提交方式：${assignment.submit_method}` : '',
        assignment.description ? `作业说明：${assignment.description}` : '',
        assignment.evidence ? `原文依据：${assignment.evidence}` : '',
        readableRef ? `来源引用：${readableRef}` : ''
      ].filter(Boolean);
      const refSec = parseRefSeconds(assignment.source_ref || assignment.evidence);
      pushDoc(docs, {
        id: `assignment:${assignment.id}`,
        docType: 'assignment',
        courseId: assignment.course_id,
        courseName,
        lessonId: assignment.lesson_id || '',
        timestampSec: Number.isFinite(refSec) ? refSec : null,
        source: assignment.source || '',
        title: assignment.title,
        body: lines.join('\n')
      });
    }

    const lessonsWithAsr = new Set(
      lessons
        .filter((lesson) => {
          const chunks = parseJsonValue(lesson.asr_json, []);
          return Array.isArray(chunks) && chunks.length > 0;
        })
        .map((lesson) => String(lesson.id))
    );

    const materials = db.prepare('SELECT * FROM materials ORDER BY course_id, name').all();
    for (const material of materials) {
      // 已导入到课次 ASR 时间轴的字幕文件（.srt / .vtt）由 asr 文档承载检索，
      // 避免再产生重复的「资料 P.1」命中并误导页码跳转。
      if (
        material.lesson_id &&
        lessonsWithAsr.has(String(material.lesson_id)) &&
        (material.parser_id === 'builtin-asr' || /\.(srt|vtt)$/i.test(String(material.name || '')))
      ) {
        continue;
      }
      const courseName = courseNameById.get(material.course_id) || '';
      const parts = parseJsonValue(material.parsed_parts_json, []);
      if (!Array.isArray(parts)) continue;
      parts.forEach((part, index) => {
        if (part === null || part === undefined) return;
        const isObject = typeof part === 'object';
        const text = isObject ? asText(part.text ?? part.content ?? part.body ?? '') : String(part);
        if (!text.trim() && !(isObject && part.title)) return;
        const rawPage = isObject ? Number(part.page ?? part.pageNo) : NaN;
        const page = Number.isFinite(rawPage) ? rawPage : index + 1;
        const title = isObject && part.title ? String(part.title) : `${material.name} 第 ${page} 部分`;
        pushDoc(docs, {
          id: `material:${material.id}:p${page}`,
          docType: 'material',
          courseId: material.course_id,
          courseName,
          lessonId: material.lesson_id || '',
          page,
          title,
          body: text.trim()
        });
      });
    }

    const insert = db.prepare(
      'INSERT INTO knowledge_fts(terms, body, meta, course_id, doc_type) VALUES(?,?,?,?,?)'
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM knowledge_fts');
      for (const doc of docs) {
        const meta = {
          id: doc.id,
          docType: doc.docType,
          courseId: doc.courseId,
          courseName: doc.courseName,
          lessonId: doc.lessonId,
          lessonTitle: doc.lessonTitle,
          page: doc.page,
          timestampSec: doc.timestampSec,
          endSec: doc.endSec,
          source: doc.source,
          confidence: doc.confidence,
          replayUrl: doc.replayUrl,
          title: doc.title,
          snippet: snippetOf(doc.body)
        };
        insert.run(
          buildIndexTerms(doc.docType === 'asr' ? doc.body : `${doc.title}\n${doc.body}`),
          doc.body,
          JSON.stringify(meta),
          doc.courseId,
          doc.docType
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 事务已经结束 */
      }
      throw error;
    }
    invalidate();
    return stats();
  }

  function runSearch(matchExpression, courseIds, docTypes, limit) {
    const where = ['knowledge_fts MATCH ?'];
    const params = [matchExpression];
    if (courseIds.length) {
      where.push(`course_id IN (${courseIds.map(() => '?').join(',')})`);
      params.push(...courseIds);
    }
    if (docTypes.length) {
      where.push(`doc_type IN (${docTypes.map(() => '?').join(',')})`);
      params.push(...docTypes);
    }
    const sql = `SELECT meta, body, bm25(knowledge_fts) AS rank
      FROM knowledge_fts
      WHERE ${where.join(' AND ')}
      ORDER BY rank
      LIMIT ?`;
    params.push(limit);
    return db.prepare(sql).all(...params);
  }

  function titleBoost(title, queryTokens) {
    if (!queryTokens.length) return 0;
    const titleTokens = new Set(buildIndexTerms(title).split(' ').filter(Boolean));
    if (!titleTokens.size) return 0;
    let hit = 0;
    for (const token of queryTokens) if (titleTokens.has(token)) hit += 1;
    const ratio = hit / queryTokens.length;
    if (ratio >= 0.6) return 5;
    if (ratio > 0) return 1.5;
    return 0;
  }

  /**
   * FTS5 全文检索。
   *
   * @param {{query?: string, courseIds?: string[], docTypes?: string[], limit?: number}} options
   * @returns {{query: string, results: Array<any>, total: number}}
   */
  function search({ query, courseIds = [], docTypes = [], limit = 10 } = {}) {
    const text = typeof query === 'string' ? query.trim() : '';
    const matchExpression = text ? buildMatchQuery(text) : '';
    if (!matchExpression) return { query: text, results: [], total: 0 };

    const courseFilter = Array.isArray(courseIds) ? courseIds.map(String).filter(Boolean) : [];
    const docTypeFilter = Array.isArray(docTypes)
      ? docTypes.map(String).filter((type) => DOC_TYPES.includes(type))
      : [];
    const max = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const fetchLimit = Math.min(max * 4, 200);

    let rows = [];
    try {
      rows = runSearch(matchExpression, courseFilter, docTypeFilter, fetchLimit);
    } catch {
      rows = [];
    }

    if (!rows.length && text) {
      // 兜底：短语没命中时放宽「必须相邻」，但仍要求所有 bigram 都出现。
      // 这里不用 OR、也不用单字 token，否则「空间」这样的片段会让
      // 「样本空间」误命中只含「概率空间」的文档。
      const fallback = tokenizeCjk(text)
        .split(' ')
        .filter(Boolean)
        .map((token) => `"${token}"`)
        .join(' AND ');
      if (fallback) {
        try {
          rows = runSearch(`terms : (${fallback})`, courseFilter, docTypeFilter, fetchLimit);
        } catch {
          rows = [];
        }
      }
    }

    const queryTokens = tokenizeCjk(text).split(' ').filter(Boolean);
    const results = [];
    for (const row of rows) {
      let meta;
      try {
        meta = JSON.parse(row.meta);
      } catch {
        continue;
      }
      if (!meta || !meta.id) continue;
      const bm25 = Number(row.rank);
      const score = Number.isFinite(bm25) ? -bm25 : 0;
      results.push({
        id: String(meta.id),
        docType: meta.docType || row.doc_type || '',
        courseId: meta.courseId || '',
        courseName: meta.courseName || '',
        lessonId: meta.lessonId || '',
        lessonTitle: meta.lessonTitle || '',
        page: meta.page ?? null,
        timestampSec: meta.timestampSec ?? null,
        replayUrl: meta.replayUrl || '',
        title: meta.title || '',
        body: row.body || '',
        snippet: excerptAround(row.body, text, 110) || meta.snippet || snippetOf(row.body),
        score: Number((score + titleBoost(meta.title, queryTokens)).toFixed(6))
      });
    }
    results.sort((a, b) => b.score - a.score);
    const sliced = results.slice(0, max);
    return { query: text, results: sliced, total: results.length };
  }

  /**
   * 取回某条引用的完整原文（前端 Evidence Drawer 用）。
   * @param {string} citationId
   * @returns {null | {id: string, docType: string, title: string, body: string, [key: string]: any}}
   */
  function getEvidence(citationId) {
    if (typeof citationId !== 'string' || !citationId.trim()) return null;
    let id = citationId.trim();
    try {
      id = decodeURIComponent(id);
    } catch {
      /* 保持原样 */
    }
    const found = ensureEvidenceCache().get(id);
    if (!found) return null;
    return {
      id: found.id,
      docType: found.docType || '',
      courseId: found.courseId || '',
      courseName: found.courseName || '',
      lessonId: found.lessonId || '',
      lessonTitle: found.lessonTitle || '',
      page: found.page ?? null,
      timestampSec: found.timestampSec ?? null,
      endSec: found.endSec ?? null,
      source: found.source || '',
      confidence: found.confidence ?? null,
      replayUrl: found.replayUrl || '',
      title: found.title || '',
      snippet: found.snippet || snippetOf(found.body),
      body: found.body || ''
    };
  }

  /** 索引统计：总文档数与各类型文档数。 */
  function stats() {
    const counts = { course: 0, lesson: 0, slide: 0, asr: 0, assignment: 0, material: 0 };
    let totalDocs = 0;
    for (const row of db.prepare('SELECT doc_type, COUNT(*) AS total FROM knowledge_fts GROUP BY doc_type').all()) {
      const type = String(row.doc_type || '');
      const total = Number(row.total) || 0;
      totalDocs += total;
      if (type in counts) counts[type] += total;
    }
    const result = { totalDocs };
    for (const [type, key] of Object.entries(DOC_TYPE_STAT_KEY)) result[key] = counts[type];
    return result;
  }

  function clear() {
    db.exec('DELETE FROM knowledge_fts');
    invalidate();
    return stats();
  }

  return { rebuild, upsertLesson, search, getEvidence, stats, clear, tokenizeCjk };
}
