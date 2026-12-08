/**
 * 智云课堂 (classroom.zju.edu.cn) adapter.
 *
 * Covers authentication, monthly lesson discovery, course detail flattening,
 * per-lesson slide (`search-ppt`) and transcript (`search-trans-result`) fetch,
 * plus the deterministic PPT x ASR time alignment used for AI notes.
 */

import {fetchWithJar} from './http-client.mjs';
import {cleanTeacherNames, normalizeSemesterLabel} from './matcher.mjs';

const AUTH_URL =
  'https://tgmedia.cmc.zju.edu.cn/index.php?r=auth/login&auType=cmc&tenant_code=112&forward=https%3A%2F%2Fclassroom.zju.edu.cn%2F';
const YJAPI = 'https://yjapi.cmc.zju.edu.cn';
const CLASSROOM = 'https://classroom.zju.edu.cn';
const ASR_FALLBACK_HOST = 'https://interactivemeta.cmc.zju.edu.cn';
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

const ASR_TOLERANCE_SEC = 2;
const ASR_EXCERPT_MAX = 300;
const PPT_MAX_PAGES = 5;
const PPT_PAGE_SIZE = 100;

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

function firstArray(...candidates) {
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

function decodeMaybe(value) {
  let text = String(value ?? '');
  for (let i = 0; i < 3; i += 1) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) break;
      text = decoded;
    } catch {
      break;
    }
  }
  return text;
}

/** Extract the JWT from a (possibly URL-encoded) `_token` cookie value. */
export function extractJwt(value) {
  const match = decodeMaybe(value).match(JWT_PATTERN);
  return match ? match[0] : '';
}

/** Convert an epoch second/ms value or local datetime string to epoch ms. */
function parseTimestamp(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? Math.trunc(value * 1000) : Math.trunc(value);
  }
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{10}$/.test(text)) return Number(text) * 1000;
  if (/^\d{13}$/.test(text)) return Number(text);
  let iso = text.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(iso)) iso += '+08:00';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

const shanghaiFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** `{date: 'YYYY-MM-DD', time: 'HH:mm'}` in Asia/Shanghai, or empty strings. */
export function toShanghaiParts(value) {
  const ms = parseTimestamp(value);
  if (ms === null) return {date: '', time: ''};
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return {date: '', time: ''};
  const parts = {};
  for (const part of shanghaiFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${parts.minute}`,
  };
}

function shanghaiYearMonth(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  });
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return {year: Number(parts.year), month: Number(parts.month)};
}

/** Last `count` calendar months (Asia/Shanghai), oldest first, `YYYY-MM`. */
export function lastCalendarMonths(count = 4, now = new Date()) {
  const {year, month} = shanghaiYearMonth(now);
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const cursor = new Date(Date.UTC(year, month - 1 - offset, 1));
    const label = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push(label);
  }
  return months;
}

function teacherNames(entry) {
  return cleanTeacherNames([
    entry.teachers,
    entry.teacher,
    entry.lecturer_name,
    entry.realname,
    entry.lecturer,
  ]);
}

function cleanLessonTitle(rawTitle, date) {
  let title = String(rawTitle || '').trim();
  if (!title) return '';
  if (date && title.startsWith(date)) {
    const rest = title.slice(date.length).trim();
    if (rest) return rest;
  }
  return title;
}

function normalizeZhiyunCourse(entry) {
  const sourceId = String(
    pickFirst(entry.course_id, entry.courseId, entry.id, entry.cid),
  ).trim();
  if (!sourceId) return null;
  return {
    source: 'zhiyun',
    sourceId,
    code: String(pickFirst(entry.course_code, entry.courseCode, entry.code)).trim(),
    name: String(
      pickFirst(entry.title, entry.course_name, entry.courseName, entry.sub_title),
    ).trim(),
    teacher: teacherNames(entry),
    semester: normalizeSemesterLabel(
      pickFirst(entry.term_name, entry.termName, entry.term),
    ),
    campus: '',
    location: String(pickFirst(entry.room_name, entry.roomName)).trim(),
    schedule: [],
  };
}

function normalizeZhiyunLesson(entry, courseId) {
  const courseSourceId = String(
    pickFirst(courseId, entry.course_id, entry.courseId, entry.id, entry.cid),
  ).trim();
  const subId = String(
    pickFirst(entry.sub_id, entry.subId, entry.lesson_id, entry.lessonId),
  ).trim();
  if (!courseSourceId) return null;
  const begin = pickFirst(
    entry.course_begin,
    entry.courseBegin,
    entry.begin_time,
    entry.start_time,
  );
  const end = pickFirst(
    entry.course_over,
    entry.courseOver,
    entry.end_time,
    entry.finish_time,
  );
  const start = toShanghaiParts(begin);
  const finish = toShanghaiParts(end);
  if (!subId && !start.date) return null;
  const rawTitle = String(
    pickFirst(entry.sub_title, entry.subTitle, entry.title, entry.course_name),
  ).trim();
  return {
    zhiyunCourseId: courseSourceId,
    zhiyunSubId: subId,
    title: cleanLessonTitle(rawTitle, start.date) || rawTitle,
    date: start.date,
    startTime: start.time,
    endTime: finish.time,
    location: String(pickFirst(entry.room_name, entry.roomName, entry.location)).trim(),
    lecturer: cleanTeacherNames(
      pickFirst(entry.lecturer_name, entry.lecturerName, entry.realname, entry.teacher),
    ),
    replayUrl: subId
      ? `${CLASSROOM}/livingroom?course_id=${encodeURIComponent(courseSourceId)}&sub_id=${encodeURIComponent(subId)}`
      : '',
    raw: entry,
  };
}

/**
 * Authenticate against Zhiyun through the CMC SSO bridge and read the basic
 * profile (`account` is the student number; it stays local only).
 */
export async function authenticateZhiyun(jar, {fetchImpl = fetch} = {}) {
  await fetchWithJar(jar, AUTH_URL, {fetchImpl});

  const bearer = extractJwt(jar.get('_token'));
  if (!bearer) {
    return {
      ok: false,
      status: 'auth_failed',
      bearer: '',
      account: '',
      userId: '',
      tenantCode: jar.get('tenant_code') || '112',
      message: '智云课堂登录失败：未获取访问令牌。',
    };
  }

  let account = '';
  let userId = '';
  try {
    const {res} = await fetchWithJar(jar, `${YJAPI}/userapi/v1/infosimple`, {
      fetchImpl,
      headers: {Authorization: `Bearer ${bearer}`},
    });
    const payload = await readJson(res);
    const info = payload?.data ?? payload?.result ?? payload ?? {};
    account = String(
      pickFirst(info.account, info.user_name, info.username, payload?.account),
    ).trim();
    userId = String(
      pickFirst(info.userId, info.user_id, info.id, payload?.userId),
    ).trim();
  } catch {
    /* profile is best-effort; the bearer is still usable */
  }

  return {
    ok: true,
    status: 'authenticated',
    bearer,
    account,
    userId,
    tenantCode: String(jar.get('tenant_code') || '112'),
  };
}

/**
 * Fetch the lessons of the last months from `get-my-course-month`.
 *
 * @returns `{courses, lessons}`
 */
export async function fetchZhiyunMonthLessons(
  jar,
  {bearer, months = [], fetchImpl = fetch} = {},
) {
  const monthList = Array.isArray(months) && months.length
    ? months.map(String)
    : lastCalendarMonths(4);

  const courses = new Map();
  const lessons = new Map();

  const monthPayloads = await Promise.all(
    monthList.map(async (month) => {
      const url = `${YJAPI}/courseapi/v2/course-live/get-my-course-month?month=${encodeURIComponent(month)}`;
      try {
        const {res} = await fetchWithJar(jar, url, {
          fetchImpl,
          timeoutMs: 12000,
          headers: bearer ? {Authorization: `Bearer ${bearer}`} : {},
        });
        if (!res || !res.ok) return null;
        return await readJson(res);
      } catch {
        return null;
      }
    }),
  );

  for (const payload of monthPayloads) {
    if (!payload) continue;

    const days = firstArray(
      payload?.list,
      payload?.data?.list,
      payload?.data?.data?.list,
      payload?.data,
    );

    for (const day of days) {
      if (!day || typeof day !== 'object') continue;
      const entries = firstArray(day.course, day.courses, day.list);
      const batch = entries.length
        ? entries
        : day.sub_id || day.course_id || day.courseId
          ? [day]
          : [];

      for (const entry of batch) {
        if (!entry || typeof entry !== 'object') continue;
        const course = normalizeZhiyunCourse(entry);
        if (course && !courses.has(course.sourceId)) courses.set(course.sourceId, course);
        const lesson = normalizeZhiyunLesson(
          entry,
          course ? course.sourceId : undefined,
        );
        if (!lesson) continue;
        const key = `${lesson.zhiyunCourseId}|${lesson.zhiyunSubId || `${lesson.date}|${lesson.title}`}`;
        if (!lessons.has(key)) lessons.set(key, lesson);
      }
    }
  }

  return {courses: [...courses.values()], lessons: [...lessons.values()]};
}

function collectSubLessons(node, out, depth = 0) {
  if (!node || depth > 12) return;
  if (Array.isArray(node)) {
    for (const item of node) collectSubLessons(item, out, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;

  const subId = node.sub_id ?? node.subId;
  const looksLikeLesson =
    subId !== undefined &&
    (node.sub_title || node.course_begin || node.title || node.course_over);
  if (looksLikeLesson) {
    out.push(node);
    return;
  }

  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') collectSubLessons(value, out, depth + 1);
  }
}

/**
 * Flatten the `data.sub_list` Year -> Month -> Week -> sub[] tree into ordered
 * lessons (chronological when timestamps are available).
 */
export async function fetchZhiyunCourseDetail(
  jar,
  {bearer, courseId, account, fetchImpl = fetch} = {},
) {
  const cid = String(courseId || '').trim();
  if (!cid) return [];
  const url = `${YJAPI}/courseapi/v3/multi-search/get-course-detail?course_id=${encodeURIComponent(cid)}&student=${encodeURIComponent(account ?? '')}`;

  let payload = null;
  try {
    const {res} = await fetchWithJar(jar, url, {
      fetchImpl,
      headers: bearer ? {Authorization: `Bearer ${bearer}`} : {},
    });
    if (!res || !res.ok) return [];
    payload = await readJson(res);
  } catch {
    return [];
  }

  const data = payload?.data ?? payload?.result ?? payload ?? {};
  const subList = data.sub_list ?? data.subList ?? data;
  const nodes = [];
  collectSubLessons(subList, nodes);

  const seen = new Set();
  const lessons = [];
  for (const node of nodes) {
    const lesson = normalizeZhiyunLesson(node, cid);
    if (!lesson) continue;
    const key = lesson.zhiyunSubId || `${lesson.date}|${lesson.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lessons.push(lesson);
  }

  const stamp = (lesson) => {
    const ms = parseTimestamp(
      lesson.raw?.course_begin ?? lesson.raw?.courseBegin ?? lesson.raw?.begin_time,
    );
    return ms === null ? Number.POSITIVE_INFINITY : ms;
  };
  return lessons
    .map((lesson, index) => ({lesson, index, ms: stamp(lesson)}))
    .sort((a, b) => (a.ms === b.ms ? a.index - b.index : a.ms - b.ms))
    .map((entry) => entry.lesson);
}

/**
 * Fetch and normalize the PPT frames of one lesson.
 *
 * Slides are ordered by the server's `created_sec`; consecutive duplicate
 * frames are collapsed and each slide's play interval runs until the next
 * distinct slide (`endSec` is `Infinity` for the final slide, serialized as
 * `null` and treated as unbounded when read back).
 */
export async function fetchZhiyunLessonPpt(
  jar,
  {bearer, courseId, subId, fetchImpl = fetch} = {},
) {
  const cid = String(courseId || '').trim();
  const sid = String(subId || '').trim();
  if (!cid || !sid) return [];

  const frames = [];
  const seenFrameKeys = new Set();
  for (let page = 1; page <= PPT_MAX_PAGES; page += 1) {
    const url = `${CLASSROOM}/pptnote/v1/schedule/search-ppt?course_id=${encodeURIComponent(cid)}&sub_id=${encodeURIComponent(sid)}&page=${page}&per_page=${PPT_PAGE_SIZE}`;
    let payload = null;
    try {
      const {res} = await fetchWithJar(jar, url, {
        fetchImpl,
        headers: bearer ? {Authorization: `Bearer ${bearer}`} : {},
      });
      if (!res || !res.ok) break;
      payload = await readJson(res);
    } catch {
      break;
    }
    const list = firstArray(
      payload?.list,
      payload?.data?.list,
      payload?.data?.data?.list,
      payload?.data,
    );
    if (!list.length) break;

    let addedInPage = 0;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      let content = item.content;
      if (typeof content === 'string') {
        try {
          content = JSON.parse(content);
        } catch {
          continue;
        }
      }
      if (!content || typeof content !== 'object') continue;

      const imgUrl = String(
        pickFirst(content.pptimgurl, content.pptImgUrl, content.imgurl),
      ).trim();
      if (!imgUrl) continue;
      const createdSec =
        Number(pickFirst(item.created_sec, item.createdSec, content.created, 0)) || 0;
      const itemId = item.id !== undefined && item.id !== null ? String(item.id) : '';
      const timeImgKey = `${createdSec}|${imgUrl}`;
      const idKey = itemId ? `id:${itemId}` : '';
      if (seenFrameKeys.has(timeImgKey) || (idKey && seenFrameKeys.has(idKey))) {
        continue;
      }
      seenFrameKeys.add(timeImgKey);
      if (idKey) seenFrameKeys.add(idKey);

      addedInPage += 1;
      frames.push({
        imgUrl,
        thumbUrl: String(pickFirst(content.pptthumb, content.pptThumb)).trim(),
        createdSec,
        isKey: Boolean(content.is_key ?? content.isKey),
      });
    }

    // Some Zhiyun endpoints ignore `page` and return the same deck repeatedly;
    // stop as soon as a page yields zero unseen frames.
    if (addedInPage === 0) break;
    if (list.length < PPT_PAGE_SIZE) break;
    if (frames.length >= PPT_MAX_PAGES * PPT_PAGE_SIZE) break;
  }

  frames.sort((a, b) => a.createdSec - b.createdSec);

  const distinct = [];
  for (const frame of frames) {
    const last = distinct[distinct.length - 1];
    if (last && last.imgUrl === frame.imgUrl) continue;
    distinct.push(frame);
  }

  return distinct.map((frame, index) => {
    const next = distinct[index + 1];
    const endSec = next
      ? Math.max(next.createdSec, frame.createdSec)
      : Number.POSITIVE_INFINITY;
    return {
      page: index + 1,
      imgUrl: frame.imgUrl,
      thumbUrl: frame.thumbUrl,
      createdSec: frame.createdSec,
      endSec,
      intervals: [{startSec: frame.createdSec, endSec}],
      isKey: frame.isKey,
    };
  });
}

function toSeconds(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value ?? '').trim();
  if (!text) return Number.NaN;
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text);
  const clock = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/);
  if (clock) {
    const hours = Number(clock[1]);
    const minutes = Number(clock[2]);
    const seconds = Number(clock[3] ?? 0);
    const fraction = clock[4] ? Number(`0.${clock[4]}`) : 0;
    return hours * 3600 + minutes * 60 + seconds + fraction;
  }
  return Number.NaN;
}

function roundSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

function normalizeAsrSegment(segment) {
  if (!segment || typeof segment !== 'object') return null;
  const text = String(
    pickFirst(segment.Text, segment.text, segment.onebest, segment.content, segment.word),
  ).trim();
  if (!text) return null;

  let startSec = toSeconds(
    pickFirst(
      segment.BeginSec,
      segment.beginSec,
      segment.bg,
      segment.startSec,
      segment.start,
      segment.BeginTime,
      segment.begin_time,
    ),
  );
  let endSec = toSeconds(
    pickFirst(
      segment.EndSec,
      segment.endSec,
      segment.ed,
      segment.end,
      segment.EndTime,
      segment.end_time,
    ),
  );

  if (!Number.isFinite(startSec)) {
    if (!Number.isFinite(endSec)) return null;
    startSec = endSec;
  }
  if (!Number.isFinite(endSec) || endSec < startSec) endSec = startSec;

  return {
    startSec: roundSeconds(startSec),
    endSec: roundSeconds(endSec),
    text,
  };
}

function normalizeSegmentArray(array) {
  const segments = [];
  if (!Array.isArray(array)) return segments;
  for (const item of array) {
    const normalized = normalizeAsrSegment(item);
    if (normalized) segments.push(normalized);
  }
  return segments;
}

function extractAsrSegments(payload) {
  const lists = firstArray(
    payload?.list,
    payload?.data?.list,
    payload?.data?.data?.list,
    payload?.data,
  );
  const candidates = [];
  for (const item of lists) {
    if (!item || typeof item !== 'object') continue;
    candidates.push(
      item.all_content,
      item.allContent,
      item.trans_content,
      item.transContent,
      item.content,
    );
  }
  candidates.push(lists);

  let best = [];
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue;
    let array = candidate;
    if (typeof candidate === 'string') {
      const text = candidate.trim();
      if (!text) continue;
      try {
        array = JSON.parse(text);
      } catch {
        continue;
      }
    }
    const segments = normalizeSegmentArray(array);
    if (segments.length > best.length) best = segments;
  }

  const deduped = new Map();
  for (const segment of best) {
    deduped.set(`${segment.startSec}|${segment.endSec}|${segment.text}`, segment);
  }
  return [...deduped.values()].sort(
    (a, b) => a.startSec - b.startSec || a.endSec - b.endSec,
  );
}

/**
 * Fetch the transcript of one lesson.
 *
 * @returns `{status: 'ready'|'unavailable', segments}`
 */
export async function fetchZhiyunLessonAsr(
  jar,
  {bearer, subId, fetchImpl = fetch} = {},
) {
  const sid = String(subId || '').trim();
  if (!sid) return {status: 'unavailable', segments: []};

  const urls = [
    `${YJAPI}/courseapi/v3/web-socket/search-trans-result?sub_id=${encodeURIComponent(sid)}&format=json`,
    `${ASR_FALLBACK_HOST}/courseapi/v3/web-socket/search-trans-result?sub_id=${encodeURIComponent(sid)}&format=json`,
  ];

  for (let i = 0; i < urls.length; i += 1) {
    const url = urls[i];
    try {
      const {res} = await fetchWithJar(jar, url, {
        fetchImpl,
        timeoutMs: i === 0 ? 12000 : 4000,
        headers: bearer ? {Authorization: `Bearer ${bearer}`} : {},
      });
      if (!res || !res.ok) continue;
      const payload = await readJson(res);
      const segments = extractAsrSegments(payload);
      if (segments.length) return {status: 'ready', segments};
    } catch {
      /* try the fallback host */
    }
  }

  return {status: 'unavailable', segments: []};
}

function excerptOf(segments) {
  const text = segments
    .map((segment) => segment.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= ASR_EXCERPT_MAX) return text;
  return `${text.slice(0, ASR_EXCERPT_MAX)}…`;
}

function slideStart(slide) {
  const value = Number(slide?.createdSec);
  return Number.isFinite(value) ? value : 0;
}

function slideEnd(slide) {
  const raw = slide?.endSec;
  if (raw === null || raw === undefined) return Number.POSITIVE_INFINITY;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

/**
 * Deterministically bucket transcript segments into PPT slides by timestamp.
 *
 * Each segment is assigned by its midpoint. Segments that occur before the
 * first slide (beyond the +/-2s tolerance) become the synthetic slide 0
 * `课前导入` when they carry text.
 */
export function bucketAsrToSlides(slides = [], segments = []) {
  const slidesIn = (Array.isArray(slides) ? slides : [])
    .filter((slide) => slide && typeof slide === 'object')
    .map((slide) => ({...slide, asrSegments: [], asrExcerpt: ''}));
  if (!slidesIn.length) return [];

  const ordered = slidesIn
    .map((slide, index) => ({slide, index, start: slideStart(slide)}))
    .sort((a, b) => a.start - b.start || a.index - b.index);

  const cleanSegments = (Array.isArray(segments) ? segments : [])
    .map((segment) => normalizeAsrSegment(segment))
    .filter(Boolean)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const firstStart = ordered[0].start;
  const preClass = [];
  const buckets = new Map();

  for (const segment of cleanSegments) {
    const midpoint = (segment.startSec + segment.endSec) / 2;
    if (midpoint < firstStart - ASR_TOLERANCE_SEC) {
      preClass.push(segment);
      continue;
    }

    let bucketIndex = -1;
    const candidates = [];
    for (let i = 0; i < ordered.length; i += 1) {
      const {slide} = ordered[i];
      const start = slideStart(slide);
      const end = slideEnd(slide);
      if (midpoint >= start - ASR_TOLERANCE_SEC && midpoint <= end + ASR_TOLERANCE_SEC) {
        candidates.push(i);
      }
    }
    if (candidates.length) {
      // Contiguous intervals overlap inside the tolerance window: the slide that
      // starts at/before the segment wins, so a boundary segment belongs to the
      // *new* slide rather than the previous one's tolerance tail.
      const started = candidates.filter(
        (index) => slideStart(ordered[index].slide) <= midpoint,
      );
      bucketIndex = started.length ? started[started.length - 1] : candidates[0];
    } else {
      // Gap between slides: fall back to the latest slide that starts before it.
      for (let i = 0; i < ordered.length; i += 1) {
        if (slideStart(ordered[i].slide) <= midpoint) bucketIndex = i;
      }
      if (bucketIndex < 0) bucketIndex = 0;
    }
    if (!buckets.has(bucketIndex)) buckets.set(bucketIndex, []);
    buckets.get(bucketIndex).push(segment);
  }

  const enriched = ordered.map(({slide}, index) => {
    const bucket = buckets.get(index) || [];
    return {...slide, asrSegments: bucket, asrExcerpt: excerptOf(bucket)};
  });

  if (!preClass.length) return enriched;

  const preStart = Math.max(0, Math.min(...preClass.map((segment) => segment.startSec)));
  const slideZero = {
    page: 0,
    title: '课前导入',
    imgUrl: '',
    thumbUrl: '',
    createdSec: preStart,
    endSec: firstStart,
    intervals: [{startSec: preStart, endSec: firstStart}],
    isKey: false,
    asrSegments: preClass,
    asrExcerpt: excerptOf(preClass),
  };
  return [slideZero, ...enriched];
}
