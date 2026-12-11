/**
 * server/exporters/ics.mjs
 *
 * RFC 5545 `.ics` 导出：把课表（课次 + 按周次展开的固定上课时段）与作业截止时间
 * 变成可以直接导入 iOS 日历 / Google Calendar / Outlook 的文件。
 *
 * 规范要点
 * --------
 * - 行分隔符必须是 CRLF，且单行不超过 75 个八位组（octet），超出要折行：
 *   续行以一个空格开头（折行本身也是 75 octet 预算的一部分）。
 * - TEXT 值需要转义：反斜杠、逗号、分号、换行。
 * - 所有时间使用 `TZID=Asia/Shanghai` 的本地时间，并在文件里内嵌 VTIMEZONE，
 *   这样即使日历软件不认识该时区名也能正确显示。
 */

const TIMEZONE = 'Asia/Shanghai';
const PRODID = '-//ZJU Study Copilot//ICS Export 1.0//EN';
const UID_DOMAIN = 'zju-study-copilot';

const DEFAULT_LESSON_MINUTES = 45;
const ASSIGNMENT_EVENT_MINUTES = 30;

/* ---------------------------------- 基础工具 --------------------------------- */

/** ICS TEXT 转义：反斜杠 → 逗号 → 分号 → 换行。 */
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** 75 octet 折行（UTF-8 感知），返回带 CRLF 的多行文本。 */
export function foldIcsLine(line) {
  const text = String(line ?? '');
  if (Buffer.byteLength(text, 'utf8') <= 75) return text;
  const parts = [];
  let current = '';
  let currentBytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8');
    if (currentBytes + size > 75) {
      parts.push(current);
      current = ` ${char}`;
      currentBytes = 1 + size;
    } else {
      current += char;
      currentBytes += size;
    }
  }
  parts.push(current);
  return parts.join('\r\n');
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function utcStamp(date = new Date()) {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function parseIsoDate(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, date };
}

function isoDateOf(utcDate) {
  return `${utcDate.getUTCFullYear()}-${pad(utcDate.getUTCMonth() + 1)}-${pad(utcDate.getUTCDate())}`;
}

function addDaysUtc(utcDate, days) {
  const next = new Date(utcDate.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** 把 "HH:MM" / "HH:MM:SS" 解析成分钟数。 */
function parseTimeOfDay(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{1,2})[:：](\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 24 || minutes > 59 || seconds > 59) return null;
  if (hours === 24) {
    if (minutes || seconds) return null;
    return 24 * 60;
  }
  return hours * 60 + minutes;
}

function timeStringFromMinutes(minutes) {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}${pad(wrapped % 60)}00`;
}

/** `YYYYMMDDTHHMMSS`（本地时间，配合 TZID 使用）。 */
function localStamp(isoDate, timeOfDay) {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return '';
  const minutes = timeOfDay ?? 9 * 60;
  const dayShift = Math.floor(minutes / 1440);
  const date = addDaysUtc(parsed.date, dayShift);
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${timeStringFromMinutes(minutes)}`;
}

/** 解析周次描述，如 "1-16"、"1-16双周"、"1-16(单)"、"1,3,5"、"1-8,10-16"、"第1-16周"。 */
export function parseWeekNumbers(spec) {
  if (Array.isArray(spec)) {
    const nums = spec.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 1);
    return nums.length ? [...new Set(nums)].sort((a, b) => a - b) : null;
  }
  const text = String(spec ?? '').trim();
  if (!text) return null;
  const weeks = new Set();
  for (const part of text.split(/[,，、;；\s]+/)) {
    if (!part) continue;
    const parity = /双/.test(part) ? 'even' : /单/.test(part) ? 'odd' : '';
    const range = part.match(/(\d+)\s*(?:[-~–—至到]\s*(\d+))?/);
    if (!range) {
      if (parity) {
        for (let week = 1; week <= 16; week += 1) {
          if (parity === 'even' && week % 2 !== 0) continue;
          if (parity === 'odd' && week % 2 !== 1) continue;
          weeks.add(week);
        }
      }
      continue;
    }
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1) continue;
    const limit = Math.min(Math.max(start, end), start + 40);
    for (let week = start; week <= limit; week += 1) {
      if (parity === 'even' && week % 2 !== 0) continue;
      if (parity === 'odd' && week % 2 !== 1) continue;
      weeks.add(week);
    }
  }
  return weeks.size ? [...weeks].sort((a, b) => a - b) : null;
}

/* ---------------------------------- 事件收集 -------------------------------- */

function readJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function eventLines({ uid, stamp, start, end, allDay, summary, location, description, categories, alarm }) {
  const lines = ['BEGIN:VEVENT', `UID:${escapeIcsText(uid)}`, `DTSTAMP:${stamp}`];
  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${start}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
  } else {
    lines.push(`DTSTART;TZID=${TIMEZONE}:${start}`);
    lines.push(`DTEND;TZID=${TIMEZONE}:${end}`);
  }
  lines.push(`SUMMARY:${escapeIcsText(summary)}`);
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  if (categories) lines.push(`CATEGORIES:${escapeIcsText(categories)}`);
  lines.push('STATUS:CONFIRMED');
  lines.push('TRANSP:OPAQUE');
  if (alarm) {
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(alarm.description)}`);
    lines.push(`TRIGGER:${alarm.trigger}`);
    lines.push('END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}

/**
 * 导出 `.ics` 文本。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{
 *   courseIds?: string[],
 *   includeAssignments?: boolean,
 *   termStartDates?: Record<string, string>,
 *   calendarName?: string
 * }} options
 *   termStartDates 的 key 可以是课程 ID、`*`（所有课程兜底）或学期名；
 *   值是该学期第 1 周的周一日期（`YYYY-MM-DD`）。
 * @returns {string} RFC 5545 文本（CRLF + 75 octet 折行）
 */
const BELL_EVENING_PROFILES = Object.freeze({
  main: {
    11: ['18:50', '19:35'],
    12: ['19:40', '20:25'],
    13: ['20:30', '21:15'],
    14: ['21:20', '22:05']
  },
  engineer: {
    11: ['18:00', '18:45'],
    12: ['18:50', '19:35'],
    13: ['19:40', '20:25'],
    14: ['20:30', '21:15']
  }
});

const ASSIGNMENT_SOURCE_LABELS = Object.freeze({
  manual: '手动登记',
  asr: '课堂原话',
  courses: '学在浙大',
  local: '本地资料',
  zhiyun: '智云课堂'
});

function formatSourceLabel(source) {
  const key = String(source || '').trim().toLowerCase();
  return ASSIGNMENT_SOURCE_LABELS[key] || String(source || '').trim();
}

export function exportScheduleToIcs(
  db,
  { courseIds = [], includeAssignments = true, termStartDates = {}, calendarName = '求是学伴课表', bellProfile = 'auto' } = {}
) {
  if (!db || typeof db.prepare !== 'function') throw new Error('exportScheduleToIcs 需要一个已打开的 SQLite 连接');

  const courseFilter = Array.isArray(courseIds) ? courseIds.map(String).filter(Boolean) : [];
  const courses = courseFilter.length
    ? db.prepare(`SELECT * FROM courses WHERE id IN (${courseFilter.map(() => '?').join(',')}) ORDER BY name`).all(...courseFilter)
    : db.prepare('SELECT * FROM courses ORDER BY name').all();
  const courseById = new Map(courses.map((course) => [course.id, course]));

  const lessons = courseFilter.length
    ? db
        .prepare(
          `SELECT * FROM lessons WHERE course_id IN (${courseFilter.map(() => '?').join(',')})
           ORDER BY date, index_num`
        )
        .all(...courseFilter)
    : db.prepare('SELECT * FROM lessons ORDER BY date, index_num').all();

  const assignments = includeAssignments
    ? courseFilter.length
      ? db
          .prepare(
            `SELECT a.*, c.name AS course_name FROM assignments a LEFT JOIN courses c ON c.id = a.course_id
             WHERE a.course_id IN (${courseFilter.map(() => '?').join(',')})
             ORDER BY a.due_date, a.due_time`
          )
          .all(...courseFilter)
      : db
          .prepare(
            `SELECT a.*, c.name AS course_name FROM assignments a LEFT JOIN courses c ON c.id = a.course_id
             ORDER BY a.due_date, a.due_time`
          )
          .all()
    : [];

  const stamp = utcStamp();
  const events = [];
  const seen = new Set();

  function pushEvent(key, lines) {
    if (seen.has(key)) return;
    seen.add(key);
    events.push(lines);
  }

  const scheduledExpandedCourses = new Set();
  for (const course of courses) {
    const slots = readJson(course.schedule_json, []);
    if (!Array.isArray(slots) || !slots.length) continue;
    const termStartRaw =
      termStartDates[course.id] ?? termStartDates['*'] ?? termStartDates.all ?? termStartDates[course.semester] ?? '';
    if (parseIsoDate(termStartRaw)) {
      scheduledExpandedCourses.add(course.id);
    }
  }

  /* --- 1. 已同步的具体课次 --- */
  for (const lesson of lessons) {
    const course = courseById.get(lesson.course_id);
    if (!course) continue;
    const parsed = parseIsoDate(lesson.date);
    if (!parsed) continue;

    const startMinutes = parseTimeOfDay(lesson.start_time);
    const endMinutes = parseTimeOfDay(lesson.end_time);
    // 课程已按周课表展开固定排课时，不再把智云录播讲次、待发布占位或本地复习讲次
    // 额外导出为日历事件，保证 .ics 与网页周课表严格一致。
    if (scheduledExpandedCourses.has(lesson.course_id)) {
      continue;
    }
    const summary = `${course.name} · ${lesson.title || `第 ${lesson.index_num} 讲`}`;
    const descriptionParts = [
      `课程：${course.name}`,
      course.teacher ? `教师：${course.teacher}` : '',
      lesson.lecturer ? `主讲：${lesson.lecturer}` : '',
      lesson.summary ? `摘要：${lesson.summary}` : '',
      lesson.replay_url ? `回放：${lesson.replay_url}` : '',
      '由求是学伴导出'
    ].filter(Boolean);

    if (startMinutes === null) {
      // 无固定课表展开且只有日期没有时间：导出为全天事件，避免伪造上课时刻。
      const nextDay = addDaysUtc(parsed.date, 1);
      pushEvent(
        `lesson:${lesson.id}`,
        eventLines({
          uid: `lesson-${lesson.id}@${UID_DOMAIN}`,
          stamp,
          start: `${parsed.year}${pad(parsed.month)}${pad(parsed.day)}`,
          end: `${nextDay.getUTCFullYear()}${pad(nextDay.getUTCMonth() + 1)}${pad(nextDay.getUTCDate())}`,
          allDay: true,
          summary,
          location: lesson.location || course.location || '',
          description: descriptionParts.join('\n'),
          categories: '课程'
        })
      );
      continue;
    }

    const endResolved = endMinutes !== null && endMinutes > startMinutes ? endMinutes : startMinutes + DEFAULT_LESSON_MINUTES;
    const dedupeKey = `session:${course.id}:${lesson.date.slice(0, 10)}:${timeStringFromMinutes(startMinutes)}`;
    pushEvent(
      dedupeKey,
      eventLines({
        uid: `lesson-${lesson.id}@${UID_DOMAIN}`,
        stamp,
        start: localStamp(lesson.date, startMinutes),
        end: localStamp(lesson.date, endResolved),
        summary,
        location: lesson.location || course.location || '',
        description: descriptionParts.join('\n'),
        categories: '课程'
      })
    );
  }

  /* --- 2. 按学期起始周一展开固定上课时段 --- */
  for (const course of courses) {
    const slots = readJson(course.schedule_json, []);
    if (!Array.isArray(slots) || !slots.length) continue;
    const termStartRaw =
      termStartDates[course.id] ?? termStartDates['*'] ?? termStartDates.all ?? termStartDates[course.semester] ?? '';
    const termStart = parseIsoDate(termStartRaw);
    if (!termStart) continue;
    // 第 1 周的周一：即使传入的是学期中任意一天，也对齐到当周周一。
    const weekday = termStart.date.getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const week1Monday = addDaysUtc(termStart.date, mondayOffset);

    for (const slot of slots) {
      if (!slot || typeof slot !== 'object') continue;
      const dayOfWeek = Number(slot.dayOfWeek);
      if (!Number.isFinite(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) continue;
      const sp = Number(slot.startPeriod ?? slot.start_period);
      const ep = Number(slot.endPeriod ?? slot.end_period) || sp;
      const profileTimes =
        bellProfile === 'main' || bellProfile === 'engineer' ? BELL_EVENING_PROFILES[bellProfile] : null;
      const resolvedStartStr = profileTimes && profileTimes[sp] ? profileTimes[sp][0] : slot.startTime;
      const resolvedEndStr = profileTimes && profileTimes[ep] ? profileTimes[ep][1] : slot.endTime;
      const startMinutes = parseTimeOfDay(resolvedStartStr);
      if (startMinutes === null) continue;
      const endMinutes = parseTimeOfDay(resolvedEndStr);
      const endResolved = endMinutes !== null && endMinutes > startMinutes ? endMinutes : startMinutes + DEFAULT_LESSON_MINUTES;
      const weeks = parseWeekNumbers(slot.weeks) || Array.from({ length: 16 }, (_, index) => index + 1);

      for (const week of weeks) {
        const date = addDaysUtc(week1Monday, (week - 1) * 7 + (dayOfWeek - 1));
        const isoDate = isoDateOf(date);
        const start = localStamp(isoDate, startMinutes);
        if (!start) continue;
        const summary = `${course.name}${slot.termLabel ? ` · ${slot.termLabel}` : ''} · 第 ${week} 周`;
        const description = [
          `课程：${course.name}`,
          course.teacher ? `教师：${course.teacher}` : '',
          slot.room || course.location ? `地点：${slot.room || course.location}` : '',
          `第 ${week} 周（按学期起始日 ${isoDateOf(week1Monday)} 推算）`,
          '由求是学伴按固定课表展开，具体以教务系统为准'
        ]
          .filter(Boolean)
          .join('\n');
        pushEvent(
          `session:${course.id}:${isoDate}:${timeStringFromMinutes(startMinutes)}`,
          eventLines({
            uid: `session-${course.id}-${isoDate.replace(/-/g, '')}-${timeStringFromMinutes(startMinutes)}@${UID_DOMAIN}`,
            stamp,
            start,
            end: localStamp(isoDate, endResolved),
            summary,
            location: slot.room || course.location || '',
            description,
            categories: '课程'
          })
        );
      }
    }
  }

  /* --- 3. 作业截止时间（仅未完成项，带 24 小时提醒） --- */
  if (includeAssignments) {
    for (const assignment of assignments) {
      if (Number(assignment.completed)) continue;
      const parsed = parseIsoDate(assignment.due_date);
      if (!parsed) continue;
      let minutes = parseTimeOfDay(assignment.due_time);
      if (minutes === null) minutes = 23 * 60 + 59; // 具体时刻未注明 → 当日 23:59（原文 24:00 语义）
      if (minutes >= 1440) minutes = 23 * 60 + 59;

      const dueLabel = assignment.due_time
        ? `${assignment.due_date} ${assignment.due_time}`
        : `${assignment.due_date} 24:00（具体时刻未注明，按当日结束处理）`;
      const description = [
        `作业：${assignment.title}`,
        assignment.course_name ? `课程：${assignment.course_name}` : '',
        `截止：${dueLabel}`,
        assignment.submit_method ? `提交方式：${assignment.submit_method}` : '',
        assignment.description ? `要求：${assignment.description}` : '',
        assignment.source
          ? `来源：${formatSourceLabel(assignment.source)}${assignment.source_ref ? ` ${assignment.source_ref}` : ''}`
          : '',
        assignment.evidence ? `原文依据：${assignment.evidence}` : '',
        '由求是学伴导出'
      ]
        .filter(Boolean)
        .join('\n');

      pushEvent(
        `assignment:${assignment.id}`,
        eventLines({
          uid: `assignment-${assignment.id}@${UID_DOMAIN}`,
          stamp,
          start: localStamp(assignment.due_date, minutes),
          end: localStamp(assignment.due_date, minutes + ASSIGNMENT_EVENT_MINUTES),
          summary: `[作业截止] ${assignment.title}`,
          description,
          categories: '作业',
          alarm: { description: `作业即将截止：${assignment.title}`, trigger: '-PT24H' }
        })
      );
    }
  }

  events.sort((a, b) => {
    const startOf = (lines) => lines.find((line) => line.startsWith('DTSTART')) || '';
    return startOf(a).localeCompare(startOf(b));
  });

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    `X-WR-TIMEZONE:${TIMEZONE}`,
    'BEGIN:VTIMEZONE',
    `TZID:${TIMEZONE}`,
    'X-LIC-LOCATION:Asia/Shanghai',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
    ...events.flat(),
    'END:VCALENDAR'
  ];

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export default exportScheduleToIcs;
