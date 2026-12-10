/**
 * 智云课堂 × 教务课表的绑定层。
 *
 * 关键约束：
 * - 智云只读：发现/绑定阶段绝不创建、改名、移动、合并 `courses`；
 * - 课表课程是唯一事实源；一个课程最多一个 active binding；
 * - 同名平行班由候选评分和用户确认解决，不再复用 `matchAndMergeCourses`。
 */

import { randomUUID } from 'node:crypto';
import { CookieJar } from './http-client.mjs';
import { ensureZjuamSession } from './zjuam.mjs';
import {
  authenticateZhiyun,
  fetchZhiyunCourseDetail,
  fetchZhiyunMonthLessons,
} from './zhiyun.mjs';
import {
  cleanLocation,
  cleanTeacherNames,
  normalizeCourseName,
  normalizeSemesterLabel,
} from './matcher.mjs';

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function parseJson(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function httpError(message, status = 400, extra = {}) {
  return Object.assign(new Error(message), { status }, extra);
}

function uniqueStrings(values) {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    const cleaned = text(value);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function splitTeachers(value) {
  const cleaned = cleanTeacherNames(value);
  if (!cleaned) return [];
  return uniqueStrings(
    String(cleaned)
      .split(/[,，、/;；|]+/)
      .map((item) => item.replace(/\s+/g, ''))
      .filter(Boolean)
  );
}

function teacherNamesFromCourse(course, detail = []) {
  const values = [
    ...splitTeachers(course?.teacher),
    ...detail.map((lesson) => cleanTeacherNames(lesson?.lecturer)),
  ];
  return uniqueStrings(values);
}

function normalizePerson(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function semesterIdentity(raw) {
  const normalized = normalizeSemesterLabel(raw);
  if (!normalized) return null;
  const match = /^(\d{4})(?:-(\d{4}))?\s*(.*)$/.exec(normalized);
  const yearStart = match ? match[1] : '';
  const seasonText = match ? match[3] : normalized;
  let season = '';
  if (/秋冬|秋|冬/.test(seasonText)) season = '秋冬';
  else if (/春夏|春|夏/.test(seasonText)) season = '春夏';
  else if (/短学期/.test(seasonText)) season = '短学期';
  return { normalized, yearStart, season };
}

function sameSemester(left, right) {
  const a = semesterIdentity(left);
  const b = semesterIdentity(right);
  if (!a || !b) return null;
  if (a.normalized === b.normalized) return true;
  if (!a.season || !b.season || a.season !== b.season) return false;
  if (a.yearStart && b.yearStart && a.yearStart !== b.yearStart) return false;
  return true;
}

function weekdayOf(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!match) return 0;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
  return day === 0 ? 7 : day;
}

function minutes(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function scheduleScore(course, detail) {
  const slots = parseJson(course?.schedule_json, []);
  const dates = detail.filter((lesson) => lesson.date && lesson.startTime);
  if (!Array.isArray(slots) || !slots.length || !dates.length) {
    return { score: 0, matched: false, exact: false, dayOnly: false, timePrecision: 'none', exactRatio: 0, dayRatio: 0 };
  }
  let exactMatched = 0;
  let windowMatched = 0;
  let dayMatched = 0;
  for (const lesson of dates) {
    const day = weekdayOf(lesson.date);
    const start = minutes(lesson.startTime);
    const end = minutes(lesson.endTime);
    let dayHit = false;
    let exactHit = false;
    let windowHit = false;
    for (const slot of slots) {
      if (Number(slot.dayOfWeek) !== day) continue;
      dayHit = true;
      const slotStart = minutes(slot.startTime);
      const slotEnd = minutes(slot.endTime);
      if (start === null) continue;
      if (slotStart !== null) {
        const startDiff = Math.abs(start - slotStart);
        const endDiff = slotEnd !== null && end !== null ? Math.abs(end - slotEnd) : null;
        if (startDiff <= 5 && (endDiff === null || endDiff <= 10)) {
          exactHit = true;
        } else if (start >= slotStart - 15 && start <= slotEnd + 15) {
          windowHit = true;
        }
      } else {
        // 没有具体起止时刻时，只能用课节编号作为弱匹配，不能算精确。
        const startPeriod = Number(slot.startPeriod);
        const endPeriod = Number(slot.endPeriod);
        if (Number.isFinite(startPeriod) && start >= startPeriod * 60 && start <= (endPeriod + 1) * 60) {
          windowHit = true;
        }
      }
    }
    if (dayHit) dayMatched += 1;
    if (exactHit) exactMatched += 1;
    else if (windowHit) windowMatched += 1;
  }
  const total = dates.length;
  const exactRatio = exactMatched / total;
  const timeRatio = (exactMatched + windowMatched) / total;
  const dayRatio = dayMatched / total;
  const timePrecision = exactRatio >= 0.5 ? 'exact' : timeRatio >= 0.5 ? 'window' : dayRatio >= 0.5 ? 'day' : 'none';
  const score = timePrecision === 'exact' ? 10 : timePrecision === 'window' ? 7 : timePrecision === 'day' ? 5 : 0;
  return {
    score,
    matched: timePrecision !== 'none',
    exact: timePrecision === 'exact',
    dayOnly: timePrecision === 'day',
    timePrecision,
    exactRatio,
    dayRatio
  };
}

function candidateFromCourse(course, detail, target) {
  const teachers = teacherNamesFromCourse(course, detail);
  const targetTeachers = splitTeachers(target.teacher);
  const targetSet = new Set(targetTeachers.map(normalizePerson));
  const candidateSet = new Set(teachers.map(normalizePerson));
  const teacherOverlap = [...candidateSet].some((name) => targetSet.has(name));
  const teacherConflict =
    targetTeachers.length > 0 &&
    teachers.length > 0 &&
    !teacherOverlap;
  const nameA = normalizeCourseName(course?.name || '');
  const nameB = normalizeCourseName(target?.name || '');
  const nameExact = Boolean(nameA && nameA === nameB);
  const namePartial = Boolean(nameA && nameB && (nameA.includes(nameB) || nameB.includes(nameA)));
  const semester = normalizeSemesterLabel(course?.semester || '');
  const semesterMatch = sameSemester(semester, target?.semester);
  const codeA = text(course?.code);
  const codeB = text(target?.code);
  const codeMatch = Boolean(codeA && codeB && codeA === codeB);
  const time = scheduleScore(target, detail);
  const targetRoom = cleanLocation(target?.location || '', target?.campus || '');
  const candidateRoom = cleanLocation(course?.location || '', detail[0]?.location || '');
  const roomMatch = Boolean(
    targetRoom &&
      candidateRoom &&
      (targetRoom.includes(candidateRoom) || candidateRoom.includes(targetRoom))
  );

  let score = 0;
  const reasons = [];
  if (teacherOverlap) {
    score += 35;
    reasons.push('教师一致');
  } else if (teachers.length && targetTeachers.length) {
    reasons.push('教师不一致');
  }
  if (nameExact) {
    score += 25;
    reasons.push('课程名一致');
  } else if (namePartial) {
    score += 18;
    reasons.push('课程名相近');
  }
  if (semesterMatch === true) {
    score += 15;
    reasons.push('学期一致');
  } else if (semesterMatch === false) {
    reasons.push('学期不一致');
  }
  if (codeMatch) {
    score += 15;
    reasons.push('课程代码一致');
  }
  if (time.score) {
    score += time.score;
    reasons.push(
      time.timePrecision === 'exact'
        ? '上课时间精确吻合'
        : time.timePrecision === 'window'
          ? '上课时段吻合'
          : '仅上课星期吻合'
    );
  }
  if (roomMatch) {
    score += 5;
    reasons.push('教室吻合');
  }
  if (teacherConflict) score = Math.min(score, 40);
  const coreMatch = Boolean(
    !teacherConflict &&
      semesterMatch !== false &&
      (teacherOverlap || !targetTeachers.length) &&
      (nameExact || namePartial)
  );

  const dates = detail
    .map((lesson) => lesson.date)
    .filter(Boolean)
    .sort();
  return {
    zhiyunCourseId: text(course?.sourceId),
    title: text(course?.name) || text(course?.sourceId),
    teacher: teachers.join('、'),
    teachers,
    code: codeA,
    semester,
    room: candidateRoom,
    lectureCount: detail.length,
    firstDate: dates[0] || '',
    lastDate: dates[dates.length - 1] || '',
    score,
    reasons,
    teacherConflict,
    semesterConflict: semesterMatch === false,
    teacherKey: teachers.map(normalizePerson).sort().join('|'),
    teacherOverlap,
    nameExact,
    namePartial,
    roomKey: normalizePerson(candidateRoom),
    roomMatch,
    timePrecision: time.timePrecision,
    timeSignature: detail
      .filter((lesson) => lesson.date && lesson.startTime)
      .map((lesson) => `${lesson.date}|${lesson.startTime || ''}-${lesson.endTime || ''}`)
      .sort()
      .join(';'),
    exactTime: time.exact,
    dayOnly: time.dayOnly,
    exactRatio: time.exactRatio,
    dayRatio: time.dayRatio,
    coreMatch,
    autoBindable: false,
  };
}

function publicBinding(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    zhiyunCourseId: row.zhiyun_course_id,
    sectionKey: row.section_key || '',
    teacherSignature: row.teacher_signature || '',
    title: row.title || '',
    teacher: row.teacher || '',
    confidence: Number(row.confidence) || 0,
    source: row.source || 'manual',
    status: row.status || 'active',
    lastCollectedAt: row.last_collected_at || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}

export function createZhiyunBindingService({ db, vault, fetchImpl = fetch } = {}) {
  if (!db) throw new Error('createZhiyunBindingService 需要数据库实例');
  if (!vault) throw new Error('createZhiyunBindingService 需要 vault');

  function getCourse(courseId) {
    const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(String(courseId || ''));
    if (!row) throw httpError('课程不存在', 404);
    return row;
  }

  function getActiveBinding(courseId) {
    const row = db
      .prepare("SELECT * FROM zhiyun_bindings WHERE course_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1")
      .get(String(courseId || ''));
    return publicBinding(row);
  }

  function listBindings(courseIds = []) {
    const ids = (Array.isArray(courseIds) ? courseIds : []).map(String).filter(Boolean);
    const rows = ids.length
      ? db
          .prepare(
            `SELECT * FROM zhiyun_bindings WHERE status = 'active' AND course_id IN (${ids
              .map(() => '?')
              .join(',')})`
          )
          .all(...ids)
      : db.prepare("SELECT * FROM zhiyun_bindings WHERE status = 'active'").all();
    return rows.map(publicBinding);
  }

  async function openSession() {
    const jar = new CookieJar(vault.getCookies());
    const session = await ensureZjuamSession(jar, { vault, fetchImpl });
    if (!session.ok) {
      throw httpError(session.message || '浙大统一身份认证失败，请先在设置中绑定账号', 401, {
        status: session.status || 'auth_failed',
        challengeType: session.challengeType || '',
        execution: session.execution || '',
        captchaImageBase64: session.captchaImageBase64 || '',
      });
    }
    const auth = await authenticateZhiyun(jar, { fetchImpl });
    if (!auth.ok || !auth.bearer) {
      throw httpError(auth.message || '智云课堂登录失败，请稍后重试', 401, {
        status: auth.status || 'auth_failed',
      });
    }
    try {
      vault.setCookies(jar.toJSON());
    } catch {
      /* cookies 持久化失败不影响本次采集 */
    }
    return { jar, bearer: auth.bearer, account: auth.account || '' };
  }

  async function discover(courseId) {
    const course = getCourse(courseId);
    const session = await openSession();
    const monthly = await fetchZhiyunMonthLessons(session.jar, {
      bearer: session.bearer,
      fetchImpl,
    });
    const targetName = normalizeCourseName(course.name);
    const targetSource = parseJson(course.source_ids, {});
    const linkedIds = new Set(
      [targetSource?.zhiyun, targetSource?.zhiyunId, targetSource?.zhiyun_id]
        .flat()
        .map((item) => text(item))
        .filter(Boolean)
    );

    const relevant = (monthly.courses || []).filter((candidate) => {
      if (linkedIds.has(text(candidate.sourceId))) return true;
      const name = normalizeCourseName(candidate.name);
      if (!name || !targetName) return false;
      return name === targetName || name.includes(targetName) || targetName.includes(name);
    });

    const candidates = [];
    for (const candidate of relevant) {
      let detail = [];
      try {
        detail = await fetchZhiyunCourseDetail(session.jar, {
          bearer: session.bearer,
          courseId: candidate.sourceId,
          account: session.account,
          fetchImpl,
        });
      } catch {
        detail = [];
      }
      if (!detail.length) {
        detail = (monthly.lessons || []).filter(
          (lesson) => lesson.zhiyunCourseId === candidate.sourceId
        );
      }
      const item = candidateFromCourse(candidate, detail, course);
      if (!item.zhiyunCourseId) continue;
      candidates.push(item);
    }

    candidates.sort((a, b) => b.score - a.score || a.firstDate.localeCompare(b.firstDate));
    const top = candidates[0];
    const second = candidates[1];
    const margin = top && second ? top.score - second.score : top ? top.score : 0;

    /**
     * 自动绑定不只看总分：同一门课的同老师/同教室平行班，必须用具体课节
     * 起止时刻或教室来决胜。最高分候选在精确时间或教室上领先一个维度，
     * 就足够自动选中；只有教师、教室、精确课节完全打平才让人选。
     */
    const tiedOnDiscriminators =
      Boolean(top && second) &&
      top.coreMatch &&
      second.coreMatch &&
      top.teacherKey === second.teacherKey &&
      top.roomKey === second.roomKey &&
      top.roomMatch === second.roomMatch &&
      top.timePrecision === second.timePrecision &&
      top.timeSignature === second.timeSignature &&
      top.exactTime === second.exactTime;
    const timeLeads = Boolean(
      top && second && top.exactTime && !second.exactTime
    );
    const roomLeads = Boolean(
      top && second && top.roomMatch && !second.roomMatch
    );
    const uniquePrecise =
      Boolean(top) &&
      !tiedOnDiscriminators &&
      (candidates.length === 1
        ? (top.exactTime || top.roomMatch)
        : (timeLeads || roomLeads));
    // 只有一个候选时不再让用户从 1 个里选 1 个：教师或课程名任一对上
    // 就直接绑定。学期写法差异（秋/秋冬、春/春夏）已在 sameSemester 归一。
    const singleCandidate =
      Boolean(top) &&
      candidates.length === 1 &&
      (top.teacherOverlap || top.nameExact || top.namePartial);
    const autoBindable = Boolean(
      singleCandidate ||
      (top &&
        top.coreMatch &&
        !top.teacherConflict &&
        !top.semesterConflict &&
        !tiedOnDiscriminators &&
        (
          uniquePrecise ||
          (top.score >= 75 && (candidates.length === 1 || margin >= 15))
        ))
    );
    if (top) top.autoBindable = autoBindable;

    return {
      ok: true,
      course: {
        id: course.id,
        name: course.name,
        teacher: course.teacher || '',
        semester: course.semester || '',
        code: course.code || '',
      },
      candidates,
      recommendedId: autoBindable && top ? top.zhiyunCourseId : top ? top.zhiyunCourseId : '',
      autoBindable,
      warnings: candidates.length ? [] : ['没有找到与课表匹配的智云课堂，请确认课程名/教师或稍后重试。'],
    };
  }

  function bind(courseId, payload = {}) {
    const course = getCourse(courseId);
    const zhiyunCourseId = text(payload.zhiyunCourseId || payload.zhiyun_course_id);
    if (!zhiyunCourseId) throw httpError('缺少智云课堂标识', 400);
    const sectionKey = text(payload.sectionKey || payload.section_key);
    const now = new Date().toISOString();
    const existing = db
      .prepare("SELECT * FROM zhiyun_bindings WHERE course_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1")
      .get(course.id);

    let bindingId = '';
    if (existing && text(existing.zhiyun_course_id) === zhiyunCourseId && text(existing.section_key) === sectionKey) {
      bindingId = existing.id;
      db.prepare(
        `UPDATE zhiyun_bindings
         SET confidence = ?, source = ?, title = ?, teacher = ?, teacher_signature = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        Number(payload.confidence) || 0,
        payload.source === 'auto' ? 'auto' : 'manual',
        text(payload.title),
        text(payload.teacher),
        text(payload.teacherSignature || payload.teacher_signature),
        now,
        bindingId
      );
    } else {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare("UPDATE zhiyun_bindings SET status = 'replaced', updated_at = ? WHERE course_id = ? AND status = 'active'").run(
          now,
          course.id
        );
        bindingId = randomUUID();
        db.prepare(
          `INSERT INTO zhiyun_bindings
           (id, course_id, zhiyun_course_id, section_key, teacher_signature, title, teacher,
            confidence, source, status, last_collected_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', '', ?, ?)`
        ).run(
          bindingId,
          course.id,
          zhiyunCourseId,
          sectionKey,
          text(payload.teacherSignature || payload.teacher_signature),
          text(payload.title),
          text(payload.teacher),
          Number(payload.confidence) || 0,
          payload.source === 'auto' ? 'auto' : 'manual',
          now,
          now
        );
        db.exec('COMMIT');
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          /* 保留原始异常 */
        }
        throw error;
      }
    }

    const row = db.prepare('SELECT * FROM zhiyun_bindings WHERE id = ?').get(bindingId);
    return { ok: true, binding: publicBinding(row) };
  }

  function unbind(courseId) {
    const course = getCourse(courseId);
    const now = new Date().toISOString();
    const result = db
      .prepare("UPDATE zhiyun_bindings SET status = 'inactive', updated_at = ? WHERE course_id = ? AND status = 'active'")
      .run(now, course.id);
    return { ok: true, removed: Number(result.changes) > 0, binding: null };
  }

  function markCollected(bindingId, at = new Date().toISOString()) {
    if (!bindingId) return;
    db.prepare('UPDATE zhiyun_bindings SET last_collected_at = ?, updated_at = ? WHERE id = ?').run(at, at, bindingId);
  }

  function filterLecturesBySection(lectures, binding) {
    const sectionKey = text(binding?.sectionKey);
    if (!sectionKey.startsWith('teacher:')) return lectures;
    const wanted = normalizePerson(sectionKey.slice('teacher:'.length));
    if (!wanted) return lectures;
    return lectures.filter((lesson) => normalizePerson(lesson.lecturer) === wanted);
  }

  return {
    discover,
    bind,
    unbind,
    getActiveBinding,
    listBindings,
    markCollected,
    filterLecturesBySection,
    openSession,
    _private: { candidateFromCourse, scheduleScore, sameSemester },
  };
}
