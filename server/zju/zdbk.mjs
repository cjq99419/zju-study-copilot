/**
 * 本科生教务系统 (zdbk.zju.edu.cn) adapter.
 *
 * The CAS handshake mints a zdbk session; the timetable then comes from
 * `xskbcx_cxXsKb.html` as `{kbList: [...]}`. An empty `kbList` is common during
 * course-selection maintenance windows, so it is reported explicitly through
 * `emptyResponse` and the sync engine must never treat it as "no courses".
 */

import {fetchWithJar} from './http-client.mjs';
import {ZJU_PERIOD_TIMES} from './yjsy.mjs';

const ZDBK_BASE = 'https://zdbk.zju.edu.cn';
const CAS_LOGIN =
  'https://zjuam.zju.edu.cn/cas/login?service=https%3A%2F%2Fzdbk.zju.edu.cn%2Fjwglxt%2Fxtgl%2Flogin_ssologin.html';
const INDEX_URL = `${ZDBK_BASE}/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151`;
const QUERY_URL = `${ZDBK_BASE}/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151`;

const TERM_LABELS = {1: '秋', 2: '春', 3: '夏'};

async function readText(res) {
  if (!res || typeof res.text !== 'function') return '';
  try {
    return String(await res.text());
  } catch {
    return '';
  }
}

async function readJson(res) {
  if (!res) return null;
  try {
    if (typeof res.json === 'function') return await res.json();
  } catch {
    /* fall through */
  }
  const text = await readText(res);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function pickFirst(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return value;
    }
  }
  return '';
}

/**
 * Extract the selected `<option>` value of a `<select name="...">` block, with
 * hidden-input and first-option fallbacks.
 */
export function parseSelectedOption(html, name) {
  const text = String(html || '');
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const selectPattern = new RegExp(
    `<select[^>]*name=["']${escaped}["'][^>]*>([\\s\\S]*?)</select>`,
    'i',
  );
  const block = text.match(selectPattern);
  if (block) {
    const optionPattern = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let fallback = '';
    let match;
    while ((match = optionPattern.exec(block[1]))) {
      const attrs = match[1] || '';
      const valueMatch = attrs.match(/value=["']([^"']*)["']/i);
      const value = valueMatch ? valueMatch[1] : String(match[2] || '').trim();
      if (!fallback) fallback = value;
      if (/\bselected\b/i.test(attrs)) return value;
    }
    if (fallback) return fallback;
  }
  const hidden = text.match(
    new RegExp(
      `<input[^>]*name=["']${escaped}["'][^>]*value=["']([^"']*)["']`,
      'i',
    ),
  );
  if (hidden) return hidden[1];
  return '';
}

function guessCurrentXqm(now = new Date()) {
  const month = Number(
    new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', month: '2-digit'}).format(now),
  );
  if (month >= 9 || month <= 1) return '1';
  if (month >= 2 && month <= 6) return '2';
  return '3';
}

function resolveTerm(academicYear, semesterCode) {
  const code = String(semesterCode || '').trim();
  if (!code) return {xnm: '', xqm: ''};
  const fullYear = code.match(/^(\d{4})\D(\d{4})\D?([123])$/);
  if (fullYear) return {xnm: fullYear[1], xqm: fullYear[3]};
  const yearOnly = code.match(/^(\d{4})\D?([123])$/);
  if (yearOnly) return {xnm: yearOnly[1], xqm: yearOnly[2]};
  if (/^[123]$/.test(code)) return {xnm: String(academicYear), xqm: code};
  if (/^\d{4}$/.test(code)) return {xnm: code, xqm: '3'};
  return {xnm: '', xqm: ''};
}

function parseWeeks(item) {
  const raw = String(pickFirst(item.zcd, item.zc, item.weeks)).trim();
  const weeks = new Set();
  const ranges = raw.matchAll(/(\d+)\s*[-~至]\s*(\d+)/g);
  for (const match of ranges) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start > 0 && end >= start && end <= 60) {
      for (let week = start; week <= end; week += 1) weeks.add(week);
    }
  }
  for (const single of raw.match(/\d+/g) || []) {
    const value = Number(single);
    if (value > 0 && value <= 60) weeks.add(value);
  }
  return [...weeks].sort((a, b) => a - b);
}

function parsePeriods(djj, skcd) {
  const numbers = String(djj ?? '')
    .match(/\d+/g)
    ?.map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0) || [];
  const length = Number(skcd) || 0;
  let startPeriod = numbers[0] || 0;
  let endPeriod = numbers[1] || (startPeriod && length > 0 ? startPeriod + length - 1 : startPeriod);
  if (endPeriod < startPeriod) endPeriod = startPeriod;
  return {startPeriod, endPeriod};
}

function oddEvenLabel(dsz) {
  const value = String(dsz ?? '').trim();
  if (value === '1') return '单周';
  if (value === '2') return '双周';
  return '';
}

/**
 * Fetch and normalize an undergraduate timetable.
 *
 * @returns `{courses, emptyResponse, xnm, xqm}` — `emptyResponse` is true when
 *   the server answered successfully but returned no class rows.
 */
export async function fetchZdbkTimetable(
  jar,
  {
    academicYear = new Date().getFullYear(),
    semesterCode = '',
    fetchImpl = fetch,
  } = {},
) {
  // Re-run the CAS handshake so a zdbk session cookie is (re)minted even when
  // the jar already holds a valid `iPlanetDirectoryPro` ticket.
  await fetchWithJar(jar, CAS_LOGIN, {fetchImpl});

  const resolved = resolveTerm(academicYear, semesterCode);
  let xnm = resolved.xnm;
  let xqm = resolved.xqm;

  let indexHtml = '';
  if (!xnm || !xqm) {
    const {res: indexRes} = await fetchWithJar(jar, INDEX_URL, {fetchImpl});
    indexHtml = await readText(indexRes);
    xnm = xnm || parseSelectedOption(indexHtml, 'xnm');
    xqm = xqm || parseSelectedOption(indexHtml, 'xqm');
  }
  if (!xnm) xnm = String(academicYear);
  if (!xqm) xqm = guessCurrentXqm();

  const body = new URLSearchParams({xnm: String(xnm), xqm: String(xqm)}).toString();
  const {res} = await fetchWithJar(jar, QUERY_URL, {
    fetchImpl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: INDEX_URL,
    },
    body,
  });

  const payload = await readJson(res);
  const kbList = Array.isArray(payload?.kbList)
    ? payload.kbList
    : Array.isArray(payload)
      ? payload
      : [];

  const courses = new Map();
  const seenSlots = new Set();
  const termLabel = `${xnm}${TERM_LABELS[xqm] ? ` ${TERM_LABELS[xqm]}` : ''}`;

  for (const item of kbList) {
    if (!item || typeof item !== 'object') continue;

    const name = String(item.kcmc ?? item.kcmcVo ?? '').trim();
    const courseCode = String(pickFirst(item.kcb, item.kcbh, item.kch)).trim();
    const classKey = String(
      pickFirst(item.xkkh, item.kcb, item.kcmc, ''),
    ).trim();
    if (!classKey) continue;

    const {startPeriod, endPeriod} = parsePeriods(item.djj, item.skcd);
    const dayOfWeek = Number(pickFirst(item.xqj, item.xingqijishi)) || 0;
    const room = String(pickFirst(item.jsmc, item.cdmc, item.jxdd)).trim();
    const campus = String(item.xxq ?? '').trim();
    const teacher = String(pickFirst(item.xm, item.jsxm, item.teacher)).trim();

    const slotKey = `${classKey}|${dayOfWeek}|${startPeriod}|${endPeriod}|${termLabel}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);

    const startTime = ZJU_PERIOD_TIMES[startPeriod]?.start || '';
    const endTime = ZJU_PERIOD_TIMES[endPeriod]?.end || '';
    const weeks = parseWeeks(item);
    const label = String(
      pickFirst(item.xqmMc, item.xqmc, TERM_LABELS[xqm] || ''),
    ).trim();

    let course = courses.get(classKey);
    if (!course) {
      course = {
        source: 'zdbk',
        sourceId: classKey,
        code: courseCode,
        name: name || classKey,
        teacher,
        semester: label ? `${xnm} ${label}` : String(xnm),
        campus,
        location: room,
        schedule: [],
      };
      courses.set(classKey, course);
    } else {
      if (!course.teacher && teacher) course.teacher = teacher;
      if (!course.campus && campus) course.campus = campus;
      if (!course.location && room) course.location = room;
    }

    course.schedule.push({
      dayOfWeek,
      startPeriod,
      endPeriod,
      startTime,
      endTime,
      weeks,
      oddEven: oddEvenLabel(item.dsz),
      room,
      termLabel: label,
      rawText: String(pickFirst(item.jxdd, item.sjdd, room)),
    });
  }

  return {
    courses: [...courses.values()],
    emptyResponse: kbList.length === 0,
    xnm: String(xnm),
    xqm: String(xqm),
  };
}
