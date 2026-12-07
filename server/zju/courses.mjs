/**
 * 学在浙大 (courses.zju.edu.cn, TronClass) adapter.
 *
 * Pulls the signed-in student's course list, to-dos, per-course assignments,
 * course activities, bulletins and attachment references. Every sub-endpoint is
 * best-effort: a 404/403 on `bulletins` (common when a course disables them)
 * must never fail the sync.
 */

import {fetchWithJar} from './http-client.mjs';
import {toShanghaiParts} from './zhiyun.mjs';

const BASE = 'https://courses.zju.edu.cn';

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

/** Strip HTML to clean readable text (descriptions are stored as plain text). */
export function stripHtml(value) {
  return String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const value = Number(code);
      return Number.isFinite(value) ? String.fromCodePoint(value) : '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function teacherNames(raw) {
  const names = [];
  const push = (value) => {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) push(item);
      return;
    }
    if (typeof value === 'object') {
      push(value.name ?? value.realname ?? value.display_name);
      return;
    }
    const text = String(value).trim();
    if (text) names.push(text);
  };
  push(raw.teachers);
  push(raw.teacher);
  push(raw.instructors);
  push(raw.instructor_name);
  return [...new Set(names)].join('、');
}

function normalizeCourse(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sourceId = String(pickFirst(raw.id, raw.course_id, raw.courseId)).trim();
  if (!sourceId) return null;
  return {
    source: 'courses',
    sourceId,
    code: String(pickFirst(raw.course_code, raw.code, raw.courseCode)).trim(),
    name: String(pickFirst(raw.name, raw.title, raw.course_name)).trim(),
    teacher: teacherNames(raw),
    semester: String(
      pickFirst(raw.semester, raw.term_name, raw.term, raw.semester_name),
    ).trim(),
    campus: String(pickFirst(raw.campus, raw.campus_name)).trim(),
    location: String(pickFirst(raw.location, raw.classroom, raw.room_name)).trim(),
    schedule: [],
  };
}

function dueParts(raw) {
  const value = pickFirst(
    raw.deadline,
    raw.due_date,
    raw.dueDate,
    raw.end_time,
    raw.end_at,
    raw.endTime,
    '',
  );
  return value ? toShanghaiParts(value) : {date: '', time: ''};
}

function attachmentList(raw) {
  const list = firstArray(
    raw.uploads,
    raw.attachments,
    raw.files,
    raw.attachment_list,
    raw.attachments_list,
  );
  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const id = pickFirst(item.id, item.upload_id, item.file_id);
      const name = String(pickFirst(item.name, item.filename, item.file_name, '')).trim();
      const remoteUrl = id
        ? `${BASE}/api/uploads/${encodeURIComponent(String(id))}/blob`
        : String(pickFirst(item.url, item.download_url, item.remote_url, '')).trim();
      return {
        uploadId: id ? String(id) : '',
        name,
        size: Number(pickFirst(item.size, item.file_size, 0)) || 0,
        mimeType: String(
          pickFirst(item.mime_type, item.content_type, item.type, 'application/octet-stream'),
        ).trim(),
        remoteUrl,
      };
    })
    .filter(Boolean);
}

function normalizeAssignment(raw, courseId, fallbackType = 'homework') {
  if (!raw || typeof raw !== 'object') return null;
  const sourceRef = String(
    pickFirst(raw.id, raw.activity_id, raw.homework_id, raw.assignment_id),
  ).trim();
  if (!sourceRef) return null;
  const {date, time} = dueParts(raw);
  const type = String(pickFirst(raw.type, fallbackType)).trim();
  return {
    sourceRef,
    courseSourceId: courseId,
    type,
    title: String(pickFirst(raw.title, raw.name, raw.homework_name, '')).trim(),
    description: stripHtml(
      pickFirst(raw.description, raw.content, raw.detail, raw.body, ''),
    ),
    dueDate: date,
    dueTime: time,
    dueText: date ? `${date}${time ? ` ${time}` : ''}` : '',
    submitMethod: stripHtml(
      pickFirst(raw.submit_method, raw.submission_method, raw.upload_method, ''),
    ),
    attachments: attachmentList(raw),
    raw,
  };
}

function normalizeBulletin(raw, courseId) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(pickFirst(raw.id, raw.bulletin_id, raw.announcement_id)).trim();
  if (!id) return null;
  return {
    sourceId: id,
    courseSourceId: courseId,
    title: String(pickFirst(raw.title, raw.name, '')).trim(),
    content: stripHtml(pickFirst(raw.content, raw.body, raw.description, '')),
    createdAt: String(pickFirst(raw.created_at, raw.published_at, raw.create_time, '')).trim(),
    link: `${BASE}/course/${encodeURIComponent(courseId)}`,
  };
}

function normalizeTodo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(pickFirst(raw.id, raw.todo_id)).trim();
  if (!id) return null;
  const {date, time} = dueParts(raw);
  return {
    sourceId: id,
    title: String(pickFirst(raw.title, raw.name, '')).trim(),
    type: String(pickFirst(raw.type, '')).trim(),
    courseSourceId: String(
      pickFirst(raw.course_id, raw.courseId, raw.course?.id),
    ).trim(),
    courseName: String(pickFirst(raw.course_name, raw.course?.name, '')).trim(),
    dueDate: date,
    dueTime: time,
    done: Boolean(raw.is_completed ?? raw.completed ?? raw.done),
    link: String(pickFirst(raw.link, raw.url, '')).trim(),
  };
}

async function getJson(jar, url, fetchImpl) {
  const {res} = await fetchWithJar(jar, url, {
    fetchImpl,
    headers: {Accept: 'application/json, text/plain, */*'},
  });
  if (!res) return {ok: false, status: 0, payload: null};
  if (!res.ok) return {ok: false, status: Number(res.status) || 0, payload: null};
  return {ok: true, status: Number(res.status) || 200, payload: await readJson(res)};
}

/**
 * Fetch the TronClass data needed by the sync engine.
 *
 * @returns `{courses, assignments, materials, bulletins, todos}`
 */
export async function fetchCoursesData(jar, {fetchImpl = fetch} = {}) {
  // Warm-up: establishes/refreshes the TronClass session cookies.
  await fetchWithJar(jar, `${BASE}/user/courses`, {fetchImpl});

  const coursesResult = await getJson(
    jar,
    `${BASE}/api/my-courses?page=1&page_size=100`,
    fetchImpl,
  );
  const rawCourses = firstArray(
    coursesResult.payload?.courses,
    coursesResult.payload?.course_list,
    coursesResult.payload?.list,
    coursesResult.payload?.data?.courses,
    coursesResult.payload?.data,
  );

  const todoResult = await getJson(jar, `${BASE}/api/todos`, fetchImpl);
  const rawTodos = firstArray(
    todoResult.payload?.todo_list,
    todoResult.payload?.todos,
    todoResult.payload?.list,
    todoResult.payload?.data?.todo_list,
    todoResult.payload?.data,
  );

  const courses = [];
  const assignments = [];
  const materials = [];
  const bulletins = [];
  const seenAssignments = new Set();
  const seenMaterials = new Set();

  for (const raw of rawCourses) {
    const course = normalizeCourse(raw);
    if (!course) continue;
    courses.push(course);
    const courseId = course.sourceId;

    const [homework, activities, bulletinsResult] = await Promise.all([
      getJson(
        jar,
        `${BASE}/api/courses/${encodeURIComponent(courseId)}/homework-activities?page=1&page_size=50`,
        fetchImpl,
      ),
      getJson(
        jar,
        `${BASE}/api/courses/${encodeURIComponent(courseId)}/activities`,
        fetchImpl,
      ),
      getJson(
        jar,
        `${BASE}/api/courses/${encodeURIComponent(courseId)}/bulletins`,
        fetchImpl,
      ),
    ]);

    const homeworkList = firstArray(
      homework.payload?.homework_activities,
      homework.payload?.activities,
      homework.payload?.list,
      homework.payload?.data?.homework_activities,
      homework.payload?.data?.activities,
      homework.payload?.data,
    );
    for (const item of homeworkList) {
      const normalized = normalizeAssignment(item, courseId, 'homework');
      if (!normalized || seenAssignments.has(`${courseId}|${normalized.sourceRef}`)) continue;
      seenAssignments.add(`${courseId}|${normalized.sourceRef}`);
      assignments.push(normalized);
      for (const attachment of normalized.attachments) {
        addMaterial(materials, seenMaterials, normalized.raw, attachment, courseId, '');
      }
    }

    const activityList = firstArray(
      activities.payload?.activities,
      activities.payload?.list,
      activities.payload?.data?.activities,
      activities.payload?.data,
    );
    for (const item of activityList) {
      if (!item || typeof item !== 'object') continue;
      const type = String(item.type ?? '').trim();
      if (['homework', 'assignment', 'quiz', 'exam'].includes(type)) {
        const normalized = normalizeAssignment(item, courseId, type);
        if (!normalized || seenAssignments.has(`${courseId}|${normalized.sourceRef}`)) continue;
        seenAssignments.add(`${courseId}|${normalized.sourceRef}`);
        assignments.push(normalized);
      }
      for (const attachment of attachmentList(item)) {
        addMaterial(materials, seenMaterials, item, attachment, courseId, '');
      }
    }

    const bulletinList = firstArray(
      bulletinsResult.payload?.bulletins,
      bulletinsResult.payload?.list,
      bulletinsResult.payload?.data?.bulletins,
      bulletinsResult.payload?.data,
    );
    for (const item of bulletinList) {
      const normalized = normalizeBulletin(item, courseId);
      if (!normalized) continue;
      bulletins.push(normalized);
      for (const attachment of attachmentList(item)) {
        addMaterial(materials, seenMaterials, item, attachment, courseId, '');
      }
    }
  }

  const todos = rawTodos.map(normalizeTodo).filter(Boolean);

  return {courses, assignments, materials, bulletins, todos};
}

function addMaterial(materials, seen, raw, attachment, courseId, lessonId) {
  if (!attachment) return;
  const key = `${courseId}|${attachment.remoteUrl || attachment.name}`;
  if (seen.has(key)) return;
  seen.add(key);
  materials.push({
    courseSourceId: courseId,
    lessonId,
    name: attachment.name || '未命名附件',
    mimeType: attachment.mimeType || 'application/octet-stream',
    size: attachment.size || 0,
    remoteUrl: attachment.remoteUrl || '',
    source: 'courses',
    sourceRef: String(
      pickFirst(raw?.id, raw?.activity_id, attachment.uploadId, ''),
    ),
  });
}
