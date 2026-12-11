/**
 * server/exporters/markdown.mjs
 *
 * Obsidian 兼容的 Markdown 导出：
 * - `renderLessonMarkdown`：单次课的复习笔记（YAML frontmatter + 逐页对齐笔记 + 作业清单）
 * - `renderCourseBundleMarkdown`：整门课的可分享复习包
 * - `exportToObsidianVault`：把一个库目录写成 `<vault>/<课程>/00-课程总览与作业.md`、
 *   `01-<课次>.md` … 以及 `_index.md` MOC，全部用 `[[wikilink]]` 串联
 *
 * 所有函数都同时兼容 SQLite 行对象（snake_case）和普通对象（camelCase），
 * 这样 API 层和测试层可以复用同一套渲染逻辑。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/* ---------------------------------- 取值工具 -------------------------------- */

function field(source, ...keys) {
  if (!source || typeof source !== 'object') return '';
  for (const key of keys) {
    const value = source[key];
    if (value === undefined || value === null || value === '') continue;
    return value;
  }
  return '';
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

function toStringValue(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.filter(Boolean).join('\n');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** JSON 字符串是合法的 YAML flow scalar，用来安全地输出带引号的值。 */
function yamlString(value) {
  return JSON.stringify(toStringValue(value));
}

function pad(value) {
  return String(value).padStart(2, '0');
}

/** 秒 → `HH:MM:SS`。 */
export function formatReplayTimestamp(totalSeconds) {
  const seconds = Number(totalSeconds);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(rest)}`;
}

function formatSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function courseNameOf(course) {
  return toStringValue(field(course, 'name', 'courseName', 'title')) || '未命名课程';
}

function isGenericPeriodTitle(title) {
  const clean = String(title || '').trim();
  if (!clean) return true;
  return /^(第\s*)?\d+(\s*[-–~～]\s*\d+)?\s*节$/.test(clean) || /^\d{1,2}:\d{2}\s*[-–~～]\s*\d{1,2}:\d{2}$/.test(clean);
}

function lessonTitleOf(lesson, index = 0) {
  const title = toStringValue(field(lesson, 'title', 'name')).trim();
  const number = Number(field(lesson, 'index_num', 'indexNum', 'index')) || index + 1;
  const date = toStringValue(field(lesson, 'date')).slice(5, 10);
  if (title && !isGenericPeriodTitle(title)) return title;
  if (date) return `第 ${number} 讲（${date}）`;
  return `第 ${number} 讲`;
}

const SOURCE_LABELS = Object.freeze({
  manual: '手动登记',
  asr: '课堂原话',
  courses: '学在浙大',
  local: '本地资料',
  zhiyun: '智云课堂'
});

function formatSourceName(source) {
  const key = String(source || '').trim().toLowerCase();
  return SOURCE_LABELS[key] || String(source || '').trim();
}

function lessonNumberOf(lesson, index = 0) {
  const value = Number(field(lesson, 'index_num', 'indexNum', 'index'));
  return Number.isFinite(value) && value > 0 ? value : index + 1;
}

function replayUrlOf(lesson) {
  return toStringValue(field(lesson, 'replay_url', 'replayUrl'));
}

function replayUrlAt(url, seconds) {
  const base = toStringValue(url).trim().split('#')[0];
  if (!base) return '';
  const whole = Number(seconds);
  return Number.isFinite(whole) && whole > 0 ? `${base}#t=${Math.floor(whole)}` : base;
}

function notesOf(lesson) {
  return parseJsonValue(field(lesson, 'notes_json', 'notes'), {}) || {};
}

function slidesOf(lesson) {
  const slides = parseJsonValue(field(lesson, 'slides_json', 'slides'), []);
  return Array.isArray(slides) ? slides.filter((slide) => slide && typeof slide === 'object') : [];
}

function takeawayList(notes) {
  return asArray(notes?.keyTakeaways ?? notes?.key_takeaways).filter(Boolean);
}

function deadlineLabel(assignment) {
  const dueDate = toStringValue(field(assignment, 'due_date', 'dueDate'));
  const dueTime = toStringValue(field(assignment, 'due_time', 'dueTime'));
  const dueText = toStringValue(field(assignment, 'due_text', 'dueText'));
  if (dueDate) {
    if (dueTime) return `${dueDate} ${dueTime}`;
    if (dueText) return `${dueDate}（原文：${dueText}）`;
    return `${dueDate} 24:00`;
  }
  if (dueText) return dueText;
  return '截止时间未注明';
}

function wikiTarget(fileName) {
  return fileName.replace(/\.md$/i, '');
}

/**
 * 渲染单次课的 Markdown 笔记。
 *
 * @param {object} course 课程（DB 行或普通对象）
 * @param {object} lesson 课次
 * @param {object[]} assignments 与该课次相关的作业
 * @returns {string} Obsidian 友好的 Markdown
 */
export function renderLessonMarkdown(course, lesson, assignments = []) {
  const courseName = courseNameOf(course);
  const teacher = toStringValue(field(course, 'teacher', 'instructor'));
  const semester = toStringValue(field(course, 'semester', 'term'));
  const number = lessonNumberOf(lesson);
  const title = lessonTitleOf(lesson);
  const date = toStringValue(field(lesson, 'date'));
  const replayUrl = replayUrlOf(lesson);
  const summary = toStringValue(field(lesson, 'summary'));
  const notes = notesOf(lesson);
  const slides = slidesOf(lesson);
  const takeaways = takeawayList(notes);
  const detailed = toStringValue(field(notes, 'detailed'));
  const exam = toStringValue(field(notes, 'exam'));
  const outline = toStringValue(field(notes, 'outline'));

  const tags = ['zju', 'study-copilot'];
  if (courseName) tags.push(courseName);

  const lines = [];
  lines.push('---');
  lines.push(`course: ${yamlString(courseName)}`);
  lines.push(`teacher: ${yamlString(teacher)}`);
  lines.push(`semester: ${yamlString(semester)}`);
  lines.push(`lesson: ${yamlString(title)}`);
  lines.push(`date: ${yamlString(date)}`);
  lines.push(`replay_url: ${yamlString(replayUrl)}`);
  lines.push('tags:');
  for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  lines.push('---');
  lines.push('');
  lines.push(`# ${title}`);
  lines.push('');

  const metaLine = [`课程：${courseName}`];
  if (teacher) metaLine.push(`教师：${teacher}`);
  if (date) metaLine.push(`日期：${date}`);
  if (semester) metaLine.push(`学期：${semester}`);
  lines.push(`> ${metaLine.join(' · ')}`);
  if (replayUrl) {
    lines.push('>');
    lines.push(`> 回放：[打开课堂回放](${replayUrl})`);
  }
  lines.push('');

  if (summary && summary.trim()) {
    lines.push('## 课堂摘要');
    lines.push('');
    lines.push(summary.trim());
    lines.push('');
  }

  if (takeaways.length) {
    lines.push('## 本节要点');
    lines.push('');
    for (const item of takeaways) lines.push(`- ${toStringValue(item)}`);
    lines.push('');
  }

  const manual = field(notes, 'manual') || {};
  const manualPages = asArray(field(manual, 'pageNotes', 'page_notes'));
  const lectureNote = toStringValue(field(manual, 'lectureNote', 'lecture_note'));
  const tagNames = { key: '重点', exam: '考点', question: '疑问' };
  const manualPageMap = new Map();
  for (const note of manualPages) {
    const p = Number(field(note, 'page')) || 0;
    if (p > 0) manualPageMap.set(p, note);
  }

  lines.push('## 幻灯片对齐笔记');
  lines.push('');
  if (!slides.length) {
    lines.push('> 本次课还没有对齐过的幻灯片记录。');
    lines.push('');
  }
  let skippedSilentSlides = 0;
  for (const slide of slides) {
    const page = Number(field(slide, 'page')) || 0;
    const slideTitle = toStringValue(field(slide, 'title')).trim();
    const bullets = asArray(field(slide, 'pptBullets', 'ppt_bullets'));
    const aiNote = toStringValue(field(slide, 'aiNote', 'ai_note'));
    const teacherNote = aiNote || toStringValue(field(slide, 'teacherNote', 'teacher_note'));
    const asrExcerpt = toStringValue(field(slide, 'asrExcerpt', 'asr_excerpt'));
    const pageManual = page ? manualPageMap.get(page) : null;
    const mText = pageManual ? toStringValue(field(pageManual, 'text')) : '';
    const mTag = pageManual ? tagNames[toStringValue(field(pageManual, 'tag'))] || '' : '';
    const hasSlideContent = Boolean(slideTitle || bullets.length || teacherNote || asrExcerpt || mText || mTag);
    if (!hasSlideContent && slides.length > 10) {
      skippedSilentSlides += 1;
      continue;
    }

    const heading = page ? `### P.${pad(page)}${slideTitle ? ` ${slideTitle}` : ''}` : `### ${slideTitle || '幻灯片'}`;
    lines.push(heading);

    for (const bullet of bullets) lines.push(`- ${toStringValue(bullet)}`);
    if (teacherNote) lines.push(`- **${aiNote ? 'AI 整理要点' : '老师口述补充'}**：${teacherNote}`);
    if (asrExcerpt) lines.push(`- **课堂原话摘录**：${asrExcerpt}`);
    if (mText || mTag) {
      lines.push(`- **我的批注**：${mTag ? `[${mTag}] ` : ''}${mText || '已标记'}`);
    }

    const seconds = Number(field(slide, 'createdSec', 'created_sec', 'startSec', 'start_sec'));
    const endSec = Number(field(slide, 'endSec', 'end_sec'));
    const hasTiming = (Number.isFinite(seconds) && seconds > 0) || (Number.isFinite(endSec) && endSec > 0) || Boolean(replayUrl);
    const timestamp = hasTiming ? formatReplayTimestamp(seconds) : '';
    if (timestamp) {
      const targetReplayUrl = replayUrl ? replayUrlAt(replayUrl, seconds) : '';
      lines.push(targetReplayUrl ? `- [▶ ${timestamp}](${targetReplayUrl})` : `- ▶ ${timestamp}`);
    }
    lines.push('');
  }
  if (skippedSilentSlides > 0) {
    lines.push(`> 已自动略过 ${skippedSilentSlides} 页无转写、无文字且无批注的纯截屏页。`);
    lines.push('');
  }

  if (lectureNote || manualPages.length) {
    lines.push('## 我的批注');
    lines.push('');
    if (lectureNote) {
      lines.push(`- **本讲**：${lectureNote}`);
    }
    for (const note of manualPages) {
      const page = Number(field(note, 'page')) || 0;
      const text = toStringValue(field(note, 'text'));
      const tag = tagNames[toStringValue(field(note, 'tag'))] || '';
      if (text || tag) {
        const prefix = tag ? `[${tag}] ` : '';
        lines.push(`- **P.${page || '—'}**：${prefix}${text || '已标记'}`);
      }
    }
    lines.push('');
  }

  const asrSegments = asArray(parseJsonValue(field(lesson, 'asr_json', 'asr'), [])).filter(
    (seg) => seg && typeof seg === 'object' && toStringValue(seg.text).trim()
  );
  if (asrSegments.length) {
    lines.push('## 课堂原始转写（ASR）');
    lines.push('');
    for (const seg of asrSegments) {
      const startSec = Number(field(seg, 'startSec', 'start_sec'));
      const ts = Number.isFinite(startSec) && startSec >= 0 ? formatReplayTimestamp(startSec) : '';
      lines.push(ts ? `- [${ts}] ${toStringValue(seg.text).trim()}` : `- ${toStringValue(seg.text).trim()}`);
    }
    lines.push('');
  }

  if (detailed.trim()) {
    lines.push('## 详细笔记');
    lines.push('');
    lines.push(detailed.trim());
    lines.push('');
  }

  if (outline.trim()) {
    lines.push('## 复习提纲');
    lines.push('');
    lines.push(outline.trim());
    lines.push('');
  }

  if (exam.trim()) {
    lines.push('## 考点提示');
    lines.push('');
    lines.push(exam.trim());
    lines.push('');
  }

  lines.push('## 作业清单');
  lines.push('');
  const list = Array.isArray(assignments) ? assignments.filter(Boolean) : [];
  if (!list.length) {
    lines.push('> 本次课暂无已记录的作业。');
    lines.push('');
  }
  for (const assignment of list) {
    const done = Boolean(Number(field(assignment, 'completed')) || field(assignment, 'completed') === true);
    const checkbox = done ? '- [x]' : '- [ ]';
    const assignmentTitle = toStringValue(field(assignment, 'title')) || '未命名作业';
    lines.push(`${checkbox} **${assignmentTitle}** ｜ 截止 ${deadlineLabel(assignment)}`);
    const description = toStringValue(field(assignment, 'description'));
    if (description) {
      for (const line of description.split(/\r?\n/)) lines.push(`  - ${line.trim()}`);
    }
    const submit = toStringValue(field(assignment, 'submit_method', 'submitMethod'));
    if (submit) lines.push(`  - 提交方式：${submit}`);
  }
  lines.push('');

  lines.push('---');
  lines.push('');
  lines.push(`*第 ${number} 讲 · 由求是学伴（ZJU Study Copilot）本地生成*`);
  lines.push('');
  return lines.join('\n');
}

function renderRulesSection(course) {
  const rules = parseJsonValue(field(course, 'rules_json', 'rules'), {});
  const labels = [
    ['attendance', '考勤方式'],
    ['assessment', '考核方式'],
    ['submission', '作业提交'],
    ['notes', '课程备注']
  ];
  const lines = [];
  for (const [key, label] of labels) {
    const value = toStringValue(rules?.[key]).trim();
    if (!value) continue;
    lines.push(`### ${label}`);
    lines.push('');
    lines.push(value);
    lines.push('');
  }
  const links = rules?.links;
  const linkList = Array.isArray(links) ? links : typeof links === 'string' && links.trim() ? [links] : [];
  if (linkList.length) {
    lines.push('### 相关链接');
    lines.push('');
    for (const link of linkList) {
      if (typeof link === 'string') lines.push(`- ${link}`);
      else {
        const linkTitle = toStringValue(link?.title ?? link?.name);
        const url = toStringValue(link?.url);
        if (url) lines.push(`- [${linkTitle || url}](${url})`);
        else if (linkTitle) lines.push(`- ${linkTitle}`);
      }
    }
    lines.push('');
  }
  if (!lines.length) {
    lines.push('> 暂无已录入的课程要求。');
    lines.push('');
  }
  return lines;
}

function renderAssignmentChecklist(assignments) {
  const list = Array.isArray(assignments) ? assignments.filter(Boolean) : [];
  const lines = [];
  if (!list.length) {
    lines.push('> 暂无已记录的作业。');
    lines.push('');
    return lines;
  }
  for (const assignment of list) {
    const done = Boolean(Number(field(assignment, 'completed')) || field(assignment, 'completed') === true);
    const assignmentTitle = toStringValue(field(assignment, 'title')) || '未命名作业';
    const courseId = toStringValue(field(assignment, 'course_id', 'courseId'));
    lines.push(`${done ? '- [x]' : '- [ ]'} **${assignmentTitle}** ｜ 截止 ${deadlineLabel(assignment)}`);
    const description = toStringValue(field(assignment, 'description'));
    if (description) {
      for (const line of description.split(/\r?\n/)) lines.push(`  - ${line.trim()}`);
    }
    const submit = toStringValue(field(assignment, 'submit_method', 'submitMethod'));
    if (submit) lines.push(`  - 提交方式：${submit}`);
    const source = toStringValue(field(assignment, 'source'));
    const sourceRef = toStringValue(field(assignment, 'source_ref', 'sourceRef'));
    if (source || sourceRef) lines.push(`  - 出处：${[formatSourceName(source), sourceRef].filter(Boolean).join(' ')}`);
  }
  lines.push('');
  return lines;
}

/**
 * 渲染整门课的 Markdown 复习包（单文件，方便分享给别人或丢进任何笔记软件）。
 *
 * @param {object} course
 * @param {object[]} lessons
 * @param {object[]} assignments
 * @param {object[]} materials
 * @returns {string}
 */
export function renderCourseBundleMarkdown(course, lessons = [], assignments = [], materials = []) {
  const courseName = courseNameOf(course);
  const teacher = toStringValue(field(course, 'teacher', 'instructor'));
  const semester = toStringValue(field(course, 'semester', 'term'));
  const code = toStringValue(field(course, 'code'));
  const credits = toStringValue(field(course, 'credits'));
  const campus = toStringValue(field(course, 'campus'));
  const location = toStringValue(field(course, 'location'));
  const lessonList = Array.isArray(lessons) ? lessons.filter(Boolean) : [];
  const materialList = Array.isArray(materials) ? materials.filter(Boolean) : [];

  const lines = [];
  lines.push(`# ${courseName} · 课程复习包`);
  lines.push('');
  lines.push('| 项目 | 内容 |');
  lines.push('| --- | --- |');
  lines.push(`| 课程 | ${courseName} |`);
  if (code) lines.push(`| 课程代码 | ${code} |`);
  if (teacher) lines.push(`| 教师 | ${teacher} |`);
  if (semester) lines.push(`| 学期 | ${semester} |`);
  if (credits) lines.push(`| 学分 | ${credits} |`);
  if (campus || location) lines.push(`| 上课地点 | ${[campus, location].filter(Boolean).join(' ')} |`);
  lines.push(`| 课次 | ${lessonList.length} |`);
  lines.push('');
  lines.push('> 本文件由求是学伴（ZJU Study Copilot）在本地根据已同步数据生成。');
  lines.push('');

  lines.push('## 课程要求');
  lines.push('');
  lines.push(...renderRulesSection(course));

  lines.push('## 课次笔记');
  lines.push('');
  if (!lessonList.length) {
    lines.push('> 暂无已同步的课次。');
    lines.push('');
  }
  for (const [index, lesson] of lessonList.entries()) {
    const number = lessonNumberOf(lesson, index);
    const title = lessonTitleOf(lesson, index);
    lines.push(`### 第 ${number} 讲 · ${title.replace(/^第\s*\d+\s*讲\s*/, '')}`);
    lines.push('');
    const date = toStringValue(field(lesson, 'date'));
    const replayUrl = replayUrlOf(lesson);
    const meta = [];
    if (date) meta.push(`日期：${date}`);
    if (replayUrl) meta.push(`[回放](${replayUrl})`);
    if (meta.length) {
      lines.push(meta.join(' · '));
      lines.push('');
    }

    const summary = toStringValue(field(lesson, 'summary')).trim();
    lines.push('**摘要**');
    lines.push('');
    lines.push(summary || '> 暂无摘要。');
    lines.push('');

    const takeaways = takeawayList(notesOf(lesson));
    if (takeaways.length) {
      lines.push('**要点**');
      lines.push('');
      for (const item of takeaways) lines.push(`- ${toStringValue(item)}`);
      lines.push('');
    }

    const slides = slidesOf(lesson);
    if (slides.length) {
      lines.push('**幻灯片**');
      lines.push('');
      for (const slide of slides) {
        const page = Number(field(slide, 'page')) || 0;
        const slideTitle = toStringValue(field(slide, 'title'));
        const bullets = asArray(field(slide, 'pptBullets', 'ppt_bullets')).map((bullet) => toStringValue(bullet));
        const aiNote = toStringValue(field(slide, 'aiNote', 'ai_note'));
        const teacherNote = aiNote || toStringValue(field(slide, 'teacherNote', 'teacher_note'));
        const head = `P.${pad(page)}${slideTitle ? ` ${slideTitle}` : ''}`;
        lines.push(`- **${head}**${bullets.length ? `：${bullets.join('；')}` : ''}`);
        if (teacherNote) lines.push(`  - ${aiNote ? 'AI 整理要点' : '老师口述补充'}：${teacherNote}`);
      }
      lines.push('');
    }

    const lessonNotes = notesOf(lesson);
    const manual = field(lessonNotes, 'manual') || {};
    const manualPages = asArray(field(manual, 'pageNotes', 'page_notes'));
    const lectureNote = toStringValue(field(manual, 'lectureNote', 'lecture_note'));
    if (lectureNote || manualPages.length) {
      lines.push('**我的批注**');
      lines.push('');
      if (lectureNote) lines.push(`- 本讲：${lectureNote}`);
      for (const note of manualPages) {
        const page = Number(field(note, 'page')) || 0;
        const text = toStringValue(field(note, 'text'));
        if (text) lines.push(`- P.${page || '—'}：${text}`);
      }
      lines.push('');
    }
  }

  lines.push('## 作业清单');
  lines.push('');
  lines.push(...renderAssignmentChecklist(assignments));

  lines.push('## 资料清单');
  lines.push('');
  if (!materialList.length) {
    lines.push('> 暂无已同步的资料文件。');
    lines.push('');
  }
  for (const material of materialList) {
    const name = toStringValue(field(material, 'name')) || '未命名资料';
    const size = formatSize(field(material, 'size'));
    const status = toStringValue(field(material, 'parse_status', 'parseStatus'));
    const parts = parseJsonValue(field(material, 'parsed_parts_json', 'parsedParts'), []);
    const partCount = Array.isArray(parts) ? parts.length : 0;
    const remoteUrl = toStringValue(field(material, 'remote_url', 'remoteUrl'));
    const facts = [];
    if (size) facts.push(size);
    if (partCount) facts.push(`已解析 ${partCount} 段`);
    else if (status) facts.push(`解析状态：${status}`);
    const suffix = facts.length ? `（${facts.join('，')}）` : '';
    lines.push(remoteUrl ? `- [${name}](${remoteUrl})${suffix}` : `- ${name}${suffix}`);
  }
  lines.push('');

  return lines.join('\n');
}

/* --------------------------------- Obsidian 库 ------------------------------ */

const ILLEGAL_NAME_PATTERN = /[\\/:*?"<>|\u0000-\u001f]/g;
const ROOT_INDEX_MARKER = '由 ZJU Study Copilot 本地生成';
const ROOT_INDEX_FALLBACK = '求是学伴库索引.md';

function sanitizeSegment(value, fallback = '未命名', maxLength = 60) {
  const text = String(value ?? '')
    .replace(ILLEGAL_NAME_PATTERN, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '');
  if (!text) return fallback;
  return text.length > maxLength ? text.slice(0, maxLength).trim() : text;
}

function uniqueName(used, candidate) {
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let index = 2;
  while (used.has(`${candidate} (${index})`)) index += 1;
  const next = `${candidate} (${index})`;
  used.add(next);
  return next;
}

function renderOverviewMarkdown(course, lessons, assignments, materials, lessonFileNames) {
  const courseName = courseNameOf(course);
  const teacher = toStringValue(field(course, 'teacher', 'instructor'));
  const semester = toStringValue(field(course, 'semester', 'term'));
  const lines = [];
  lines.push(`# ${courseName} · 课程总览与作业`);
  lines.push('');
  lines.push(`> 由求是学伴（ZJU Study Copilot）生成 · 课次 ${lessons.length} · 作业 ${assignments.length}`);
  lines.push('');
  lines.push('| 项目 | 内容 |');
  lines.push('| --- | --- |');
  lines.push(`| 课程 | ${courseName} |`);
  if (teacher) lines.push(`| 教师 | ${teacher} |`);
  if (semester) lines.push(`| 学期 | ${semester} |`);
  lines.push(`| 课次 | ${lessons.length} |`);
  lines.push('');
  lines.push('## 课程要求');
  lines.push('');
  lines.push(...renderRulesSection(course));
  lines.push('## 作业清单');
  lines.push('');
  lines.push(...renderAssignmentChecklist(assignments));
  lines.push('## 资料清单');
  lines.push('');
  if (!materials.length) {
    lines.push('> 暂无已同步的资料文件。');
    lines.push('');
  }
  for (const material of materials) {
    const name = toStringValue(field(material, 'name')) || '未命名资料';
    const size = formatSize(field(material, 'size'));
    const parts = parseJsonValue(field(material, 'parsed_parts_json', 'parsedParts'), []);
    const partCount = Array.isArray(parts) ? parts.length : 0;
    const facts = [size, partCount ? `已解析 ${partCount} 段` : ''].filter(Boolean);
    lines.push(`- ${name}${facts.length ? `（${facts.join('，')}）` : ''}`);
  }
  lines.push('');
  lines.push('## 课次索引');
  lines.push('');
  if (!lessonFileNames.length) {
    lines.push('> 暂无已同步的课次。');
    lines.push('');
  }
  for (const item of lessonFileNames) {
    lines.push(`- [[${wikiTarget(item.fileName)}|${item.label}]]${item.date ? ` · ${item.date}` : ''}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 把课程写成 Obsidian 库目录。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} vaultDir 目标库目录（必须是不含 NUL 的合法路径）
 * @param {{courseIds?: string[]}} options
 * @returns {{ok: true, vaultDir: string, filesWritten: string[]}}
 */
export function exportToObsidianVault(db, vaultDir, { courseIds = [] } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('exportToObsidianVault 需要一个已打开的 SQLite 连接');
  if (typeof vaultDir !== 'string' || !vaultDir.trim()) {
    throw Object.assign(new Error('Obsidian 库目录不能为空'), { status: 400 });
  }
  if (vaultDir.includes('\u0000')) {
    throw Object.assign(new Error('Obsidian 库目录包含非法字符'), { status: 400 });
  }

  const resolvedVault = path.resolve(vaultDir);
  mkdirSync(resolvedVault, { recursive: true, mode: 0o700 });

  const filter = Array.isArray(courseIds) ? courseIds.map(String).filter(Boolean) : [];
  const courses = filter.length
    ? db.prepare(`SELECT * FROM courses WHERE id IN (${filter.map(() => '?').join(',')}) ORDER BY name`).all(...filter)
    : db.prepare('SELECT * FROM courses ORDER BY name').all();

  const filesWritten = [];
  const usedFolders = new Set();
  const indexEntries = [];

  for (const course of courses) {
    const folder = uniqueName(usedFolders, sanitizeSegment(courseNameOf(course), `课程-${course.id}`));
    const courseDir = path.join(resolvedVault, folder);
    mkdirSync(courseDir, { recursive: true, mode: 0o700 });

    const lessons = db
      .prepare(
        `SELECT l.* FROM lessons l
         WHERE l.course_id = ?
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
         ORDER BY l.date, l.index_num`
      )
      .all(course.id);
    const assignments = db
      .prepare("SELECT * FROM assignments WHERE course_id = ? ORDER BY CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date, due_time")
      .all(course.id);
    const materials = db.prepare('SELECT * FROM materials WHERE course_id = ? ORDER BY name').all(course.id);

    const usedFiles = new Set(['00-课程总览与作业.md', '_index.md']);
    const lessonFileNames = [];
    for (const [index, lesson] of lessons.entries()) {
      const number = lessonNumberOf(lesson, index);
      const lessonTitle = lessonTitleOf(lesson, index);
      const fileName = uniqueName(
        usedFiles,
        `${pad(number)}-${sanitizeSegment(lessonTitle, `第 ${number} 讲`)}.md`
      );
      const content = renderLessonMarkdown(course, lesson, assignments.filter((item) => item.lesson_id === lesson.id));
      const target = path.join(courseDir, fileName);
      writeFileSync(target, content, 'utf8');
      filesWritten.push(target);
      lessonFileNames.push({ fileName, label: lessonTitle, date: toStringValue(field(lesson, 'date')) });
    }

    const overviewName = '00-课程总览与作业.md';
    const overviewTarget = path.join(courseDir, overviewName);
    writeFileSync(overviewTarget, renderOverviewMarkdown(course, lessons, assignments, materials, lessonFileNames), 'utf8');
    filesWritten.push(overviewTarget);

    const mocLines = [
      `# ${courseNameOf(course)} · 目录`,
      '',
      `- [[${wikiTarget(overviewName)}|课程总览与作业]]`,
      '',
      '## 课次',
      ''
    ];
    if (!lessonFileNames.length) mocLines.push('> 暂无已同步的课次。');
    for (const item of lessonFileNames) mocLines.push(`- [[${wikiTarget(item.fileName)}|${item.label}]]`);
    mocLines.push('');
    const mocTarget = path.join(courseDir, '_index.md');
    writeFileSync(mocTarget, mocLines.join('\n'), 'utf8');
    filesWritten.push(mocTarget);

    indexEntries.push({ folder, courseName: courseNameOf(course), lessonFileNames, overviewName });
  }

  const rootIndex = [
    '# 求是学伴 · 学习库',
    '',
    `> ${ROOT_INDEX_MARKER}，共 ${courses.length} 门课程。`,
    '',
    '> 本索引文件由求是学伴维护，重新导出仅更新本索引及对应课程笔记，不会改动库内其他手写文件。',
    ''
  ];
  for (const entry of indexEntries) {
    rootIndex.push(`## ${entry.courseName}`);
    rootIndex.push('');
    rootIndex.push(`- [[${entry.folder}/${wikiTarget(entry.overviewName)}|课程总览与作业]]`);
    for (const item of entry.lessonFileNames) {
      rootIndex.push(`- [[${entry.folder}/${wikiTarget(item.fileName)}|${item.label}]]`);
    }
    rootIndex.push('');
  }
  if (!indexEntries.length) rootIndex.push('> 还没有任何课程，先在求是学伴里同步一次课表。', '');
  // 库根目录可能已经有用户自己的 _index.md，绝不覆盖别人的笔记：
  // 只有文件不存在、或者上一份就是我们生成的（带固定标记）时才复用同名文件。
  const preferredIndex = path.join(resolvedVault, '_index.md');
  let rootIndexTarget = preferredIndex;
  if (existsSync(preferredIndex)) {
    let existing = '';
    try {
      existing = readFileSync(preferredIndex, 'utf8');
    } catch {
      existing = '';
    }
    if (!existing.includes(ROOT_INDEX_MARKER)) rootIndexTarget = path.join(resolvedVault, ROOT_INDEX_FALLBACK);
  }
  writeFileSync(rootIndexTarget, rootIndex.join('\n'), 'utf8');
  filesWritten.push(rootIndexTarget);

  return { ok: true, vaultDir: resolvedVault, filesWritten };
}

export default { renderLessonMarkdown, renderCourseBundleMarkdown, exportToObsidianVault };
