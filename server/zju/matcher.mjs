/**
 * Cross-system course matcher.
 *
 * The same course can appear in the graduate timetable (`yjsy`), the
 * undergraduate timetable (`zdbk`), 学在浙大 (`courses`) and 智云课堂
 * (`zhiyun`). Matching is deliberately conservative:
 *
 * 1. exact `source_ids.<source>` or identical `code` + `semester`;
 * 2. normalized name + overlapping teacher, or identical normalized name in
 *    the same semester;
 * 3. rows the user locked (`source_locked = 1`) are linked but never changed.
 */

import {randomUUID} from 'node:crypto';

const LABEL_LIKE = /^[A-Za-z0-9\u4e00-\u9fa5\s./-]{0,18}$/;

function pickSemesterText(raw) {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'object') {
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const picked = pickSemesterText(item);
        if (picked) return picked;
      }
      return '';
    }
    return String(
      raw.name ?? raw.real_name ?? raw.title ?? raw.label ?? raw.code ?? '',
    ).trim();
  }
  return String(raw).trim();
}

/**
 * Normalize semester values across ZJU sources:
 * - unwraps objects so `[object Object]` never reaches the UI;
 * - converts `2026-20271` / `2026-2027-1` -> `2026-2027 秋冬` (`2` -> `春夏`, `3` -> `短学期`);
 * - inserts a space between `YYYY-YYYY` and term suffix;
 * - prefixes bare short terms (`秋`/`冬`/`秋冬`/`春`/`夏`/`春夏`) with `${y}-${y+1} `.
 */
export function normalizeSemesterLabel(raw, fallbackYear = '') {
  let text = pickSemesterText(raw);
  if (!text || /^\[object\s+[^\]]+\]$/i.test(text)) return '';

  const compact = text.match(/^(\d{4})-(\d{4})-?([123])$/);
  if (compact) {
    const suffix =
      compact[3] === '1' ? '秋冬' : compact[3] === '2' ? '春夏' : '短学期';
    return `${compact[1]}-${compact[2]} ${suffix}`;
  }

  const attached = text.match(/^(\d{4}-\d{4})(春夏|秋冬|短学期|春|夏|秋|冬)$/);
  if (attached) {
    return `${attached[1]} ${attached[2]}`;
  }

  const bareShort = text.match(/^(春夏|秋冬|短学期|春|夏|秋|冬)$/);
  const yearNum = Number(fallbackYear);
  if (bareShort && Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100) {
    return `${yearNum}-${yearNum + 1} ${bareShort[1]}`;
  }

  return text;
}

/**
 * Clean teacher names across ZJU sources: strips raw staff numbers such as
 * `张三(0099123)`, `张三、0099123`, `0099123`, and deduplicates cleanly.
 */
export function cleanTeacherNames(raw) {
  const names = [];
  const pushText = (input) => {
    const str = String(input ?? '').trim();
    if (!str || /^\[object\s+[^\]]+\]$/i.test(str)) return;
    for (const part of str.split(/[,，、/;；|\t]+/)) {
      const trimmed = part.trim();
      if (!trimmed || /^[A-Za-z]{0,4}\d{4,}$/.test(trimmed)) continue;
      let clean = trimmed
        .replace(/[（(]\s*[A-Za-z]{0,4}\d{4,}\s*[）)]/g, '')
        .replace(/\s+[A-Za-z]{0,4}\d{4,}$/g, '')
        .replace(/([\u4e00-\u9fa5])\d{4,}$/g, '$1')
        .trim();
      if (
        !clean ||
        /^\d{4,}$/.test(clean) ||
        /^[A-Za-z]{0,4}\d{4,}$/.test(clean) ||
        /^\[object\s+[^\]]+\]$/i.test(clean)
      ) {
        continue;
      }
      if (!names.includes(clean)) names.push(clean);
    }
  };
  const visit = (value) => {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (typeof value === 'object') {
      visit(
        value.name ??
          value.realname ??
          value.real_name ??
          value.teacher_name ??
          value.display_name,
      );
      return;
    }
    pushText(value);
  };
  visit(raw);
  const hasCjk = names.some((n) => /[\u4e00-\u9fa5]/.test(n));
  const filtered = hasCjk ? names.filter((n) => !/^[a-z]{1,2}$/.test(n)) : names;
  return filtered.join('、');
}

/**
 * Join campus, building, and room cleanly without repeating overlapping prefixes.
 */
export function cleanLocation(...parts) {
  const tokens = parts.map((p) => String(p ?? '').trim()).filter(Boolean);
  const compact = (s) => s.replace(/[\s\-_]+/g, '').toLowerCase();
  const kept = [];
  for (const part of tokens) {
    const c = compact(part);
    if (!c) continue;
    const prevIdx = kept.length - 1;
    if (prevIdx >= 0) {
      const prevC = compact(kept[prevIdx]);
      if (prevC === c || prevC.endsWith(c)) continue;
      if (c.startsWith(prevC)) {
        kept[prevIdx] = part;
        continue;
      }
    }
    if (kept.some((k) => compact(k) === c)) continue;
    kept.push(part);
  }
  return kept.join(' ');
}

/** Strip spacing/parenthetical suffixes and normalize Roman numerals. */
export function normalizeCourseName(name) {
  if (name === undefined || name === null) return '';
  let text = String(name);
  try {
    text = text.normalize('NFKC');
  } catch {
    /* keep the original string on old runtimes */
  }
  text = text
    .replace(/[\s\u3000\u00a0]+/g, '')
    .replace(/[（(]\s*[）)]/g, '');

  // Drop trailing label parentheses such as (A), （研）, （2026秋）, (全英文).
  let previous;
  do {
    previous = text;
    const match = text.match(/\(([^()]{1,20})\)$/);
    if (!match) break;
    const inner = match[1];
    if (!LABEL_LIKE.test(inner)) break;
    if (/^\d{4}/.test(inner) || /^[A-Za-z]{1,4}$/.test(inner)) {
      text = text.slice(0, -match[0].length);
      continue;
    }
    if (/^(研|本|硕|博|专|学硕|专硕|全英文|双语|国际|实验|理论|上|下)$/.test(inner)) {
      text = text.slice(0, -match[0].length);
      continue;
    }
    break;
  } while (text && text !== previous);

  return text.toUpperCase();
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

function teacherTokens(teacher) {
  const tokens = String(teacher || '')
    .split(/[,，、/;；|\s]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
  return [...new Set(tokens.map((token) => token.toUpperCase()))];
}

function teacherOverlap(a, b) {
  const left = new Set(teacherTokens(a));
  if (!left.size) return false;
  return teacherTokens(b).some((token) => left.has(token));
}

function sameSemester(a, b) {
  return String(a || '').trim() === String(b || '').trim();
}

function textOr(existing, incoming) {
  const value = String(incoming ?? '').trim();
  return value || String(existing ?? '');
}

function scheduleKey(entry) {
  return [
    Number(entry.dayOfWeek) || 0,
    Number(entry.startPeriod) || 0,
    Number(entry.endPeriod) || 0,
    String(entry.termLabel || ''),
    String(entry.room || ''),
  ].join('|');
}

function mergeSchedule(existing, incoming) {
  const base = Array.isArray(existing) ? existing.filter((item) => item && typeof item === 'object') : [];
  const next = Array.isArray(incoming) ? incoming.filter((item) => item && typeof item === 'object') : [];
  const merged = base.map((item) => ({...item}));
  const index = new Map(merged.map((item, position) => [scheduleKey(item), position]));

  for (const entry of next) {
    const key = scheduleKey(entry);
    if (index.has(key)) {
      merged[index.get(key)] = {...entry};
      continue;
    }
    index.set(key, merged.length);
    merged.push({...entry});
  }

  merged.sort(
    (a, b) =>
      (Number(a.dayOfWeek) || 0) - (Number(b.dayOfWeek) || 0) ||
      (Number(a.startPeriod) || 0) - (Number(b.startPeriod) || 0),
  );
  return merged;
}

function hydrateRow(row) {
  return {
    ...row,
    source_ids: parseJsonColumn(row.source_ids, {}),
    schedule_json: parseJsonColumn(row.schedule_json, []),
    rules_json: parseJsonColumn(row.rules_json, {}),
  };
}

function findByNameAndTeacher(rows, incoming) {
  const targetName = normalizeCourseName(incoming.name);
  if (!targetName) return null;

  for (const row of rows) {
    if (normalizeCourseName(row.name) !== targetName) continue;
    if (teacherOverlap(row.teacher, incoming.teacher)) return row;
  }
  for (const row of rows) {
    if (normalizeCourseName(row.name) !== targetName) continue;
    if (sameSemester(row.semester, incoming.semester)) return row;
  }
  return null;
}

function createCourse(db, incoming, {now, source, sourceId}) {
  const id = randomUUID();
  const normalizedName =
    String(incoming.name ?? '').trim() ||
    String(incoming.code ?? '').trim() ||
    '未知课程';
  const normalizedTeacher = cleanTeacherNames(incoming.teacher);
  const normalizedSemester = normalizeSemesterLabel(incoming.semester);
  db.prepare(
    `INSERT INTO courses(
       id, name, code, teacher, semester, campus, location, credits, color,
       source_ids, schedule_json, rules_json, source_locked, is_demo,
       last_synced_at, updated_at
     ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)`,
  ).run(
    id,
    normalizedName,
    String(incoming.code ?? '').trim(),
    normalizedTeacher,
    normalizedSemester,
    String(incoming.campus ?? '').trim(),
    String(incoming.location ?? '').trim(),
    incoming.credits === undefined || incoming.credits === null || incoming.credits === ''
      ? null
      : Number(incoming.credits),
    String(incoming.color ?? '').trim() || '#1D5BBF',
    JSON.stringify({[source]: sourceId}),
    JSON.stringify(Array.isArray(incoming.schedule) ? incoming.schedule : []),
    JSON.stringify(
      incoming.rules && typeof incoming.rules === 'object' ? incoming.rules : {},
    ),
    now,
    now,
  );
  return hydrateRow(
    db.prepare('SELECT * FROM courses WHERE id = ?').get(id),
  );
}

function mergeCourse(db, row, incoming, {now, source, sourceId}) {
  const sourceIds = {...row.source_ids, [source]: sourceId};

  if (Number(row.source_locked) === 1) {
    // The student's own edits win; only record the new source link.
    db.prepare('UPDATE courses SET source_ids = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(sourceIds),
      now,
      row.id,
    );
    row.source_ids = sourceIds;
    return row;
  }

  // Academic timetable (yjsy/zdbk) is authoritative for course metadata and schedule;
  // Zhiyun only links its sourceId and fills missing fields, never overwriting timetable data.
  const hasAuthoritativeJw = Boolean(row.source_ids?.yjsy || row.source_ids?.zdbk);
  const isNonAuthoritativeZhiyun = source === 'zhiyun' && hasAuthoritativeJw;

  const schedule = isNonAuthoritativeZhiyun
    ? row.schedule_json
    : mergeSchedule(row.schedule_json, incoming.schedule);
  const rules = {
    ...row.rules_json,
    ...(incoming.rules && typeof incoming.rules === 'object' ? incoming.rules : {}),
  };
  const credits =
    incoming.credits === undefined || incoming.credits === null || incoming.credits === ''
      ? row.credits
      : Number(incoming.credits);

  const nextName = textOr(row.name, incoming.name);
  const nextCode = textOr(row.code, incoming.code);
  const nextTeacher = isNonAuthoritativeZhiyun
    ? cleanTeacherNames(row.teacher) || cleanTeacherNames(incoming.teacher)
    : cleanTeacherNames(cleanTeacherNames(incoming.teacher) || row.teacher);
  const incomingSemester = normalizeSemesterLabel(incoming.semester);
  const existingSemester = normalizeSemesterLabel(row.semester);
  const nextSemester = isNonAuthoritativeZhiyun
    ? existingSemester || incomingSemester
    : incomingSemester || existingSemester;
  const nextCampus = isNonAuthoritativeZhiyun
    ? String(row.campus || '').trim() || String(incoming.campus || '').trim()
    : textOr(row.campus, incoming.campus);
  const nextLocation = isNonAuthoritativeZhiyun
    ? String(row.location || '').trim() || String(incoming.location || '').trim()
    : textOr(row.location, incoming.location);

  db.prepare(
    `UPDATE courses SET
       name = ?, code = ?, teacher = ?, semester = ?, campus = ?, location = ?,
       credits = ?, source_ids = ?, schedule_json = ?, rules_json = ?,
       last_synced_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    nextName,
    nextCode,
    nextTeacher,
    nextSemester,
    nextCampus,
    nextLocation,
    credits ?? null,
    JSON.stringify(sourceIds),
    JSON.stringify(schedule),
    JSON.stringify(rules),
    now,
    now,
    row.id,
  );

  Object.assign(row, {
    name: nextName,
    code: nextCode,
    teacher: nextTeacher,
    semester: nextSemester,
    campus: nextCampus,
    location: nextLocation,
    credits: credits ?? null,
    source_ids: sourceIds,
    schedule_json: schedule,
    rules_json: rules,
    last_synced_at: now,
    updated_at: now,
  });
  return row;
}

/**
 * Match and upsert incoming normalized courses.
 *
 * @returns `Record<string, string>` mapping `"<source>:<sourceId>"` to the
 *   canonical `courses.id`.
 */
export function matchAndMergeCourses(db, incomingCourses) {
  const now = new Date().toISOString();
  const rows = new Map(
    db
      .prepare('SELECT * FROM courses')
      .all()
      .map((row) => hydrateRow(row))
      .map((row) => [row.id, row]),
  );
  const mapping = {};

  for (const incoming of Array.isArray(incomingCourses) ? incomingCourses : []) {
    if (!incoming || typeof incoming !== 'object') continue;
    const source = String(incoming.source ?? '').trim();
    const sourceId = String(incoming.sourceId ?? incoming.source_id ?? '').trim();
    if (!source || !sourceId) continue;
    const sourceKey = `${source}:${sourceId}`;

    let target = null;
    for (const row of rows.values()) {
      if (row.source_ids[source] === sourceId) {
        target = row;
        break;
      }
    }

    if (!target && incoming.code) {
      const code = String(incoming.code).trim();
      for (const row of rows.values()) {
        if (!row.code || row.code !== code) continue;
        if (sameSemester(row.semester, incoming.semester)) {
          target = row;
          break;
        }
      }
    }

    if (!target) target = findByNameAndTeacher([...rows.values()], incoming);

    if (target) {
      mergeCourse(db, target, incoming, {now, source, sourceId});
    } else {
      target = createCourse(db, incoming, {now, source, sourceId});
      rows.set(target.id, target);
    }

    mapping[sourceKey] = target.id;
  }

  return mapping;
}
