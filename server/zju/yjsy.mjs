/**
 * 研究生教务系统 (yjsy.zju.edu.cn) adapter.
 *
 * Flow: CAS ticket -> `validateLogin` token -> per-term `queryXskbByLoginUser`.
 * The timetable payload nests classes under `result.kcbMap[day][period]`; a
 * two-period class therefore shows up in two buckets and must be de-duplicated.
 */

import {fetchWithJar} from './http-client.mjs';
import {
  cleanLocation,
  cleanTeacherNames,
  normalizeSemesterLabel,
} from './matcher.mjs';

const CAS_SERVICE = 'https://yjsy.zju.edu.cn/dashboard/analysis';
const YJSY_BASE = 'https://yjsy.zju.edu.cn';

/** ZJU class periods 1..15 (minutes are wall-clock, Asia/Shanghai). */
export const ZJU_PERIOD_TIMES = Object.freeze({
  1: {start: '08:00', end: '08:45'},
  2: {start: '08:50', end: '09:35'},
  3: {start: '10:00', end: '10:45'},
  4: {start: '10:50', end: '11:35'},
  5: {start: '11:40', end: '12:25'},
  6: {start: '13:25', end: '14:10'},
  7: {start: '14:15', end: '15:00'},
  8: {start: '15:05', end: '15:50'},
  9: {start: '16:15', end: '17:00'},
  10: {start: '17:05', end: '17:50'},
  11: {start: '18:50', end: '19:35'},
  12: {start: '19:40', end: '20:25'},
  13: {start: '20:30', end: '21:15'},
  14: {start: '21:20', end: '22:05'},
  15: {start: '22:10', end: '22:55'},
});

/** ZJU Polytechnic Institute (工程师学院) evening bell schedule (periods 11..15). */
export const ENGINEER_EVENING_PERIOD_TIMES = Object.freeze({
  11: {start: '18:00', end: '18:45'},
  12: {start: '18:50', end: '19:35'},
  13: {start: '19:40', end: '20:25'},
  14: {start: '20:30', end: '21:15'},
  15: {start: '21:20', end: '22:05'},
});

/** 学期代码: 13=秋, 14=冬, 11=春, 12=夏. */
export const YJSY_TERMS = Object.freeze({
  13: '秋季学期',
  14: '冬季学期',
  11: '春季学期',
  12: '夏季学期',
});

export async function readJson(res) {
  if (!res) return null;
  try {
    if (typeof res.json === 'function') return await res.json();
  } catch {
    /* fall through to text parsing */
  }
  try {
    if (typeof res.text === 'function') {
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function readText(res) {
  if (!res || typeof res.text !== 'function') return '';
  try {
    return String(await res.text());
  } catch {
    return '';
  }
}

function extractTicket(text) {
  const match = String(text || '').match(/[?&]ticket=([^&"'#\s]+)/);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export async function authenticateYjsy(jar, {fetchImpl = fetch} = {}) {
  const loginUrl = `https://zjuam.zju.edu.cn/cas/login?service=${encodeURIComponent(CAS_SERVICE)}`;
  const {res, nextUrl} = await fetchWithJar(jar, loginUrl, {
    fetchImpl,
    stopAt: (next) => next.includes('ticket='),
  });

  let ticket = extractTicket(nextUrl);
  if (!ticket) {
    // The redirect was followed (or the ticket lives in a 200 body link).
    ticket = extractTicket(await readText(res));
  }
  if (!ticket) {
    return {
      ok: false,
      status: 'auth_failed',
      message: '统一身份认证未返回登录票据，请重新登录。',
    };
  }

  const validateUrl = `${YJSY_BASE}/dataapi/sys/cas/client/validateLogin?ticket=${encodeURIComponent(ticket)}&service=${encodeURIComponent(CAS_SERVICE)}`;
  const {res: validateRes} = await fetchWithJar(jar, validateUrl, {fetchImpl});
  const payload = await readJson(validateRes);
  const result = payload?.result ?? payload?.data ?? payload ?? {};
  const token = result?.token ?? payload?.token ?? '';
  if (!token) {
    return {
      ok: false,
      status: 'auth_failed',
      message: '研究生教务系统登录失败：未获取访问令牌。',
    };
  }

  return {
    ok: true,
    status: 'authenticated',
    token: String(token),
    userInfo: result?.userInfo ?? result?.user ?? result?.user_info ?? null,
  };
}

function pickFirst(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return value;
    }
  }
  return '';
}

function parseWeeks(rawWeeks, rawList) {
  if (Array.isArray(rawList)) {
    const fromList = rawList
      .map((item) => Number(item))
      .filter((item) => Number.isFinite(item) && item > 0);
    if (fromList.length) {
      return [...new Set(fromList)].sort((a, b) => a - b);
    }
  }
  const text = String(rawWeeks ?? '').trim();
  if (!text) return [];
  const weeks = new Set();
  const rangePattern = /(\d+)\s*[-~至]\s*(\d+)/g;
  let match;
  while ((match = rangePattern.exec(text))) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start > 0 && end >= start && end <= 60) {
      for (let week = start; week <= end; week += 1) weeks.add(week);
    }
  }
  for (const single of text.match(/\d+/g) || []) {
    const value = Number(single);
    if (value > 0 && value <= 60) weeks.add(value);
  }
  return [...weeks].sort((a, b) => a - b);
}

function periodTime(period, campusOrLocation = '') {
  const num = Number(period);
  if (
    String(campusOrLocation || '').includes('工程师学院') &&
    ENGINEER_EVENING_PERIOD_TIMES[num]
  ) {
    return ENGINEER_EVENING_PERIOD_TIMES[num];
  }
  const entry = ZJU_PERIOD_TIMES[num];
  return entry ? entry : {start: '', end: ''};
}

function formatNumericClock(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  const hh = Math.floor(num / 100);
  const mm = num % 100;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Fetch the official ZJU graduate teaching calendar (`getJxrlByXnxq`), which
 * provides the authoritative Week 1 start date (`kssj`), term end date (`jssj`),
 * second half-term start (`xdkssj` / `xdxjKszc`), total weeks (`zcs`), and
 * official period clock (`sysJxrlSjdList`).
 */
export async function fetchYjsyCalendar(
  jar,
  {academicYear = new Date().getFullYear(), token, fetchImpl = fetch} = {},
) {
  const year = Number(academicYear) || new Date().getFullYear();
  const pairs = [
    [year, '12'],
    [year, '11'],
    [year - 1, '11'],
  ];
  const terms = [];
  const seen = new Set();

  for (const [xn, xq] of pairs) {
    const key = `${xn}-${xq}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const url = `${YJSY_BASE}/dataapi/system/sysJxrlXqsj/getJxrlByXnxq?xn=${encodeURIComponent(xn)}&xq=${encodeURIComponent(xq)}`;
    let res;
    try {
      ({res} = await fetchWithJar(jar, url, {
        fetchImpl,
        headers: token ? {'X-Access-Token': String(token)} : {},
      }));
    } catch {
      continue;
    }
    if (!res || !res.ok) continue;

    const payload = await readJson(res);
    const row = payload?.result;
    const startDate = String(row?.kssj || '').trim().slice(0, 10);
    if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue;

    const endDate = String(row.jssj || '').trim().slice(0, 10);
    const secondHalfStartDate = String(row.xdkssj || '').trim().slice(0, 10);
    const periods = Array.isArray(row.sysJxrlSjdList)
      ? row.sysJxrlSjdList
          .map((item) => ({
            n: Number(item?.jc),
            start: formatNumericClock(item?.kssj),
            end: formatNumericClock(item?.jssj),
          }))
          .filter((p) => Number.isInteger(p.n) && p.n >= 1 && p.n <= 15 && p.start && p.end)
          .sort((a, b) => a.n - b.n)
      : [];

    const rowYear = Number(row.xn) || xn;
    const semCode = String(row.xq || xq);
    terms.push({
      academicYear: rowYear,
      semesterCode: semCode,
      semesterLabel:
        semCode === '12'
          ? `${rowYear}-${rowYear + 1} 秋冬`
          : `${rowYear}-${rowYear + 1} 春夏`,
      startDate,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '',
      secondHalfStartDate: /^\d{4}-\d{2}-\d{2}$/.test(secondHalfStartDate)
        ? secondHalfStartDate
        : '',
      secondHalfStartWeek: Number(row.xdxjKszc) || 9,
      totalWeeks: Number(row.zcs) || 18,
      teachingWeeks: Number(row.pkzcs) || 16,
      examWeeks: Number(row.kszs) || 2,
      periods,
    });
  }

  terms.sort((a, b) => a.startDate.localeCompare(b.startDate));
  const todayShanghai = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const currentTerm =
    terms.find(
      (t) => t.startDate <= todayShanghai && (!t.endDate || todayShanghai <= t.endDate),
    ) ||
    terms[terms.length - 1] ||
    null;

  return {
    source: 'yjsy',
    fetchedAt: new Date().toISOString(),
    terms,
    currentTerm,
  };
}

function oddEvenLabel(dsz, dszMc) {
  const label = String(dszMc || '').trim();
  if (label) return label;
  const value = String(dsz ?? '').trim();
  if (value === '1') return '单周';
  if (value === '2') return '双周';
  return '';
}

function formatLocation(...parts) {
  const text = parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return text;
}

function cellItems(cell) {
  if (!cell) return [];
  if (Array.isArray(cell)) return cell;
  if (Array.isArray(cell.pyKcbjSjddVOList)) return cell.pyKcbjSjddVOList;
  if (Array.isArray(cell.list)) return cell.list;
  return [];
}

/**
 * Fetch and normalize a graduate timetable.
 *
 * Preserves verbatim official class remarks (`bz`) from `py/pyKcbj/queryById`
 * in `course.rules.notes` without silently mutating structured `schedule` rows.
 *
 * @returns `Array<{source, sourceId, code, name, teacher, semester, campus,
 *   location, schedule, rules?}>`
 */
export async function fetchYjsyTimetable(
  jar,
  {
    academicYear = new Date().getFullYear(),
    semesters = ['13', '14', '11', '12'],
    token,
    fetchImpl = fetch,
  } = {},
) {
  const courses = new Map();
  const seenSlots = new Set();

  for (const pkxq of semesters) {
    const url = `${YJSY_BASE}/dataapi/py/pyKcbj/queryXskbByLoginUser?xn=${encodeURIComponent(academicYear)}&pkxq=${encodeURIComponent(pkxq)}`;
    const {res} = await fetchWithJar(jar, url, {
      fetchImpl,
      headers: token ? {'X-Access-Token': String(token)} : {},
    });
    if (!res || !res.ok) continue;

    const payload = await readJson(res);
    const resultObj = payload?.result ?? payload?.data ?? payload ?? {};
    const kcbMap = resultObj?.kcbMap;
    if (kcbMap && typeof kcbMap === 'object') {
      for (const dayKey of Object.keys(kcbMap)) {
        const dayBucket = kcbMap[dayKey];
        if (!dayBucket || typeof dayBucket !== 'object') continue;
        for (const periodKey of Object.keys(dayBucket)) {
          for (const item of cellItems(dayBucket[periodKey])) {
            addYjsyItem(courses, seenSlots, item, {
              pkxq,
              dayKey,
              defaultPeriod: periodKey,
              academicYear,
            });
          }
        }
      }
    }

    // Also include official unscheduled / pending-notification courses (`sjddList`)
    // returned alongside `kcbMap` on the student's yjsy timetable page.
    const sjddList = Array.isArray(resultObj?.sjddList) ? resultObj.sjddList : [];
    for (const item of sjddList) {
      if (!item || typeof item !== 'object') continue;
      const name = String(item.kcmc ?? item.kcmcVo ?? '').trim();
      const courseId = String(
        pickFirst(item.id, item.kcbjId, item.kcbj_id, item.kckId, item.bjbh, name),
      ).trim();
      if (!courseId || courses.has(courseId)) continue;
      const termCode = String(pickFirst(item.pkxq, pkxq));
      const termLabel = String(pickFirst(item.pkxqMc, YJSY_TERMS[termCode] || termCode));
      const semester = normalizeSemesterLabel(termLabel, academicYear) || String(academicYear);
      const teacher = cleanTeacherNames(pickFirst(item.zjjsXm, item.xm, item.jsxm, item.teacher));
      const campus = String(pickFirst(item.skxq_dictText, item.skxq, item.xqmc, item.kkxyMc)).trim();
      const noteParts = [
        String(item.sjddBz || '').trim(),
        String(item.bz || '').trim(),
      ].filter(Boolean);
      const course = {
        source: 'yjsy',
        sourceId: courseId,
        code: String(pickFirst(item.kckId, item.bjbh, courseId)).trim(),
        name: name || courseId,
        teacher,
        semester,
        campus: /^\d+$/.test(campus) ? '' : campus,
        location: '',
        schedule: [],
        meta: {
          unscheduled: true,
          scheduleNotice: String(item.sjddBz || '').trim(),
          studyMode: item.qrfqr === '2' ? '非全日制' : item.qrfqr === '1' ? '全日制' : '',
        },
      };
      if (noteParts.length) {
        course.rules = {notes: [...new Set(noteParts)].join('；')};
      }
      courses.set(courseId, course);
    }
  }

  // Fetch verbatim official class remarks (`bz`) and structured metadata from
  // `py/pyKcbj/queryById` so Fast Mode shows structured badges/remarks and
  // Advanced Mode can reconcile schedules accurately.
  const courseList = [...courses.values()];
  await Promise.all(
    courseList.map(async (course) => {
      if (!course.sourceId) return;
      try {
        const detailUrl = `${YJSY_BASE}/dataapi/py/pyKcbj/queryById?id=${encodeURIComponent(course.sourceId)}`;
        const {res} = await fetchWithJar(jar, detailUrl, {
          fetchImpl,
          headers: token ? {'X-Access-Token': String(token)} : {},
        });
        if (!res || !res.ok) return;
        const payload = await readJson(res);
        const det = payload?.result;
        if (!det || typeof det !== 'object') return;
        const bz = String(det.bz || '').trim();
        if (bz && !course.meta?.unscheduled) {
          course.rules = {...(course.rules || {}), notes: bz};
        } else if (bz && course.meta?.unscheduled && !course.rules?.notes) {
          course.rules = {...(course.rules || {}), notes: bz};
        }
        const dictCampus = String(det.skxq_dictText || '').trim();
        if (!course.campus && dictCampus) {
          course.campus = dictCampus;
        }
        const meta = {...(course.meta || {})};
        if (det.qrfqr_dictText) meta.studyMode = String(det.qrfqr_dictText).trim();
        if (det.pkyx_dictText) meta.schedulingDept = String(det.pkyx_dictText).trim();
        if (det.pkppzt_dictText) meta.scheduleStatus = String(det.pkppzt_dictText).trim();
        if (typeof det.ypxs === 'number') meta.scheduledHours = det.ypxs;
        if (det.bjbh) meta.classCode = String(det.bjbh).trim();
        if (Object.keys(meta).length) course.meta = meta;
      } catch {
        /* best-effort remark fetch */
      }
    }),
  );

  return courseList;
}

function addYjsyItem(
  courses,
  seenSlots,
  item,
  {pkxq, dayKey, defaultPeriod, academicYear},
) {
  if (!item || typeof item !== 'object') return;

  const name = String(item.kcmc ?? item.kcmcVo ?? '').trim();
  const courseId = String(
    pickFirst(item.kcbjId, item.kcbj_id, item.kckId, item.bjbh, name),
  ).trim();
  if (!courseId) return;

  const dayOfWeek = Number(pickFirst(item.xqj, dayKey)) || 0;
  const startPeriod = Number(pickFirst(item.ksjc, defaultPeriod)) || 0;
  let endPeriod = Number(item.jsjc) || startPeriod;
  if (endPeriod < startPeriod) endPeriod = startPeriod;

  const termCode = String(pickFirst(item.pkxq, pkxq));
  const termLabel = String(pickFirst(item.pkxqMc, YJSY_TERMS[termCode] || termCode));
  const slotKey = `${courseId}|${dayOfWeek}|${startPeriod}|${endPeriod}|${termCode}`;
  if (seenSlots.has(slotKey)) return;
  seenSlots.add(slotKey);

  const teacher = cleanTeacherNames(pickFirst(item.xm, item.jsxm, item.teacher));
  const campus = String(item.xqmc ?? '').trim();
  const building = String(pickFirst(item.jxl, item.jxlmc)).trim();
  const room = String(pickFirst(item.cdmc, item.room)).trim();
  const location = cleanLocation(campus, building, room);
  const bellScope = `${campus} ${location}`;
  const startTime = periodTime(startPeriod, bellScope).start;
  const endTime = periodTime(endPeriod, bellScope).end;
  const weeks = parseWeeks(pickFirst(item.zc, item.zcd), item.zcList);
  const semester = normalizeSemesterLabel(termLabel, academicYear) || String(academicYear);

  let course = courses.get(courseId);
  if (!course) {
    course = {
      source: 'yjsy',
      sourceId: courseId,
      code: String(pickFirst(item.kckId, item.kcbjId, item.bjbh)).trim(),
      name: name || courseId,
      teacher,
      semester,
      campus,
      location,
      schedule: [],
    };
    courses.set(courseId, course);
  } else {
    if (!course.teacher && teacher) course.teacher = teacher;
    if (!course.campus && campus) course.campus = campus;
    if (!course.location && location) course.location = location;
  }

  course.schedule.push({
    dayOfWeek,
    startPeriod,
    endPeriod,
    startTime,
    endTime,
    weeks,
    oddEven: oddEvenLabel(item.dsz, item.dszMc),
    room: cleanLocation('', building, room),
    termLabel,
    rawText: String(item.sjdd ?? ''),
  });
}
