/**
 * Sync engine: one transactional-ish run across ZJUAM, the academic system,
 * 学在浙大 and 智云课堂.
 *
 * Rules that matter:
 * - a run is never allowed to overlap itself (`isRunning` / `getProgress`);
 * - every step is logged and a failing optional source degrades to `partial`
 *   instead of losing already-merged data;
 * - student-owned state (`assignments.completed`, lesson notes) is preserved on
 *   re-sync;
 * - an empty `kbList` during course-selection maintenance never wipes courses;
 * - CAPTCHA/MFA is surfaced, never solved.
 */

import {randomUUID} from 'node:crypto';
import {CookieJar, redactSecrets} from './http-client.mjs';
import {ensureZjuamSession, loginZjuam} from './zjuam.mjs';
import {authenticateYjsy, fetchYjsyCalendar, fetchYjsyTimetable} from './yjsy.mjs';
import {fetchZdbkTimetable} from './zdbk.mjs';
import {
  authenticateZhiyun,
  bucketAsrToSlides,
  fetchZhiyunCourseDetail,
  fetchZhiyunLessonAsr,
  fetchZhiyunLessonPpt,
  fetchZhiyunMonthLessons,
} from './zhiyun.mjs';
import {fetchCoursesData} from './courses.mjs';
import {cleanTeacherNames, matchAndMergeCourses} from './matcher.mjs';
import {createSettingsStore} from '../db.mjs';

function hhmmToMinutes(hhmm) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isoWeekday(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = d.getUTCDay();
  return day === 0 ? 7 : day;
}

function compactRoom(value) {
  return String(value || '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s\-_]+/g, '')
    .replace(/(紫金港|玉泉|西溪|华家池|之江|舟山|海宁|工程师学院|校区)/g, '')
    .toLowerCase();
}

function roomsOverlap(a, b) {
  const left = compactRoom(a);
  const right = compactRoom(b);
  if (left.length < 2 || right.length < 2) return false;
  return left.includes(right) || right.includes(left);
}

function teacherSetsOverlap(a, b) {
  const tokensOf = (v) =>
    cleanTeacherNames(v)
      .split('、')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
  const left = new Set(tokensOf(a));
  if (!left.size) return false;
  return tokensOf(b).some((t) => left.has(t));
}

function hasOverlappingDates(candidateEntries) {
  const seenDates = new Set();
  for (const {detail} of candidateEntries) {
    const courseDates = new Set(
      detail.map((l) => String(l.date || '').trim()).filter(Boolean),
    );
    for (const d of courseDates) {
      if (seenDates.has(d)) return true;
    }
    for (const d of courseDates) seenDates.add(d);
  }
  return false;
}

function scoreZhiyunCandidate(candidate, detail, canonicalRow) {
  if (!detail.length) return 0;
  const schedule = parseJsonColumn(canonicalRow?.schedule_json, []);
  const canonicalRooms = [
    canonicalRow?.location,
    ...(Array.isArray(schedule) ? schedule.map((s) => s?.room) : []),
  ].filter(Boolean);
  const canonicalTeacher = canonicalRow?.teacher || '';

  let total = 0;
  for (const lesson of detail) {
    let score = 0;
    const dow = isoWeekday(lesson.date);
    const lMin = hhmmToMinutes(lesson.startTime);

    if (Array.isArray(schedule) && schedule.length) {
      if (dow && schedule.some((s) => Number(s?.dayOfWeek) === dow)) {
        score += 2;
      }
      if (
        lMin !== null &&
        schedule.some((s) => {
          const sMin = hhmmToMinutes(s?.startTime);
          return sMin !== null && Math.abs(lMin - sMin) <= 65;
        })
      ) {
        score += 4;
      }
    }

    const lessonLoc = lesson.location || candidate.location || '';
    if (lessonLoc && canonicalRooms.some((room) => roomsOverlap(lessonLoc, room))) {
      score += 4;
    }

    const lessonLecturer = lesson.lecturer || candidate.teacher || '';
    if (canonicalTeacher && teacherSetsOverlap(lessonLecturer, canonicalTeacher)) {
      score += 4;
    }

    total += score;
  }

  return total / detail.length;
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

function errorMessage(err) {
  const message = err && err.message ? err.message : String(err ?? '');
  return redactSecrets(message || '未知错误');
}

export function createSyncEngine({
  db,
  vault,
  dataDir = '',
  onAfterLessonSynced,
  fetchImpl = fetch,
} = {}) {
  if (!db) throw new Error('createSyncEngine 需要数据库实例');
  if (!vault) throw new Error('createSyncEngine 需要本地凭据 vault');

  const settingsStore = createSettingsStore(db);
  const state = {running: false, stage: 'idle', percent: 0, detail: '', logId: ''};

  function isRunning() {
    return state.running;
  }

  function getProgress() {
    return {
      running: state.running,
      stage: state.stage,
      percent: state.percent,
      detail: state.detail,
      logId: state.logId,
    };
  }

  function progress(stage, percent, detail = '') {
    state.stage = stage;
    state.percent = percent;
    if (detail) state.detail = detail;
  }

  function updateLog(logId, patch = {}) {
    const current = db.prepare('SELECT * FROM sync_logs WHERE id = ?').get(logId);
    if (!current) return;
    db.prepare(
      `UPDATE sync_logs SET
         finished_at = ?, status = ?, summary = ?, details_json = ?, error = ?
       WHERE id = ?`,
    ).run(
      patch.finished_at ?? current.finished_at,
      patch.status ?? current.status,
      patch.summary ?? current.summary,
      JSON.stringify(patch.details ?? parseJsonColumn(current.details_json, {})),
      patch.error ?? current.error,
      logId,
    );
  }

  function failLog(logId, status, {message = '', details = {}, summary = ''} = {}) {
    updateLog(logId, {
      finished_at: new Date().toISOString(),
      status,
      summary,
      details,
      error: redactSecrets(message || ''),
    });
  }

  function resetProgress() {
    state.running = false;
    state.stage = 'idle';
    state.percent = 0;
    state.detail = '';
  }

  function lookupCourseId(source, sourceId) {
    if (!source || !sourceId) return '';
    const rows = db
      .prepare('SELECT id, source_ids FROM courses WHERE source_ids LIKE ?')
      .all(`%"${source}"%`);
    for (const row of rows) {
      const ids = parseJsonColumn(row.source_ids, {});
      if (ids[source] === sourceId) return row.id;
    }
    return '';
  }

  function ensureCourseAlias(aliases, incoming, mapping) {
    if (!incoming) return '';
    const key = `${incoming.source}:${incoming.sourceId}`;
    const id =
      mapping[key] || lookupCourseId(incoming.source, String(incoming.sourceId));
    if (id) aliases.set(key, id);
    return id || '';
  }

  function upsertAssignment(assignment, courseId) {
    const now = new Date().toISOString();
    const attachments = JSON.stringify(assignment.attachments || []);
    const existing = db
      .prepare(
        `SELECT id FROM assignments
         WHERE course_id = ? AND source = 'courses' AND source_ref = ?`,
      )
      .get(courseId, assignment.sourceRef);

    if (existing) {
      db.prepare(
        `UPDATE assignments SET
           title = ?, description = ?, due_date = ?, due_time = ?, due_text = ?,
           submit_method = ?, attachments_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        assignment.title || '未命名作业',
        assignment.description || '',
        assignment.dueDate || '',
        assignment.dueTime || '',
        assignment.dueText || '',
        assignment.submitMethod || '',
        attachments,
        now,
        existing.id,
      );
      return {id: existing.id, created: false};
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO assignments(
         id, course_id, lesson_id, title, description, due_date, due_time,
         due_text, submit_method, source, source_ref, evidence, confidence,
         completed, submitted_remote, attachments_json, updated_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)`,
    ).run(
      id,
      courseId,
      '',
      assignment.title || '未命名作业',
      assignment.description || '',
      assignment.dueDate || '',
      assignment.dueTime || '',
      assignment.dueText || '',
      assignment.submitMethod || '',
      'courses',
      assignment.sourceRef,
      '',
      'high',
      attachments,
      now,
    );
    return {id, created: true};
  }

  function upsertMaterial(material, courseId) {
    const now = new Date().toISOString();
    const remoteUrl = material.remoteUrl || '';
    const existing = remoteUrl
      ? db
          .prepare(
            `SELECT id FROM materials
             WHERE course_id = ? AND remote_url = ? AND source = 'courses'`,
          )
          .get(courseId, remoteUrl)
      : db
          .prepare(
            `SELECT id FROM materials
             WHERE course_id = ? AND name = ? AND source = 'courses'`,
          )
          .get(courseId, material.name);

    if (existing) {
      db.prepare(
        `UPDATE materials SET name = ?, mime_type = ?, size = ?, remote_url = ?
         WHERE id = ?`,
      ).run(
        material.name || '未命名附件',
        material.mimeType || 'application/octet-stream',
        Number(material.size) || 0,
        remoteUrl,
        existing.id,
      );
      return {id: existing.id, created: false};
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO materials(
         id, course_id, lesson_id, name, mime_type, size, sha256, local_path,
         remote_url, source, parse_status, parser_id, parsed_parts_json, created_at
       ) VALUES(?,?,?,?,?,?,'','',?, 'courses','pending','','[]',?)`,
    ).run(
      id,
      courseId,
      material.lessonId || '',
      material.name || '未命名附件',
      material.mimeType || 'application/octet-stream',
      Number(material.size) || 0,
      remoteUrl,
      now,
    );
    return {id, created: true};
  }

  function nextLessonIndex(courseId) {
    const row = db
      .prepare(
        'SELECT COALESCE(MAX(index_num), 0) AS max_index FROM lessons WHERE course_id = ?',
      )
      .get(courseId);
    return (Number(row?.max_index) || 0) + 1;
  }

  function findLesson(courseId, lesson) {
    if (lesson.zhiyunSubId) {
      return db
        .prepare(
          'SELECT * FROM lessons WHERE course_id = ? AND zhiyun_sub_id = ?',
        )
        .get(courseId, lesson.zhiyunSubId);
    }
    return db
      .prepare(
        'SELECT * FROM lessons WHERE course_id = ? AND date = ? AND title = ?',
      )
      .get(courseId, lesson.date || '', lesson.title || '');
  }

  function upsertLesson(courseId, lesson) {
    const now = new Date().toISOString();
    const existing = findLesson(courseId, lesson);
    if (existing) {
      db.prepare(
        `UPDATE lessons SET
           title = ?, date = ?, start_time = ?, end_time = ?, location = ?,
           lecturer = ?, zhiyun_course_id = ?, replay_url = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        lesson.title || existing.title,
        lesson.date || existing.date,
        lesson.startTime || existing.start_time,
        lesson.endTime || existing.end_time,
        lesson.location || existing.location,
        lesson.lecturer || existing.lecturer,
        lesson.zhiyunCourseId || existing.zhiyun_course_id,
        lesson.replayUrl || existing.replay_url,
        now,
        existing.id,
      );
      return {id: existing.id, created: false, row: existing};
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO lessons(
         id, course_id, index_num, title, date, start_time, end_time, location,
         lecturer, zhiyun_course_id, zhiyun_sub_id, replay_url, asr_status,
         ppt_status, note_status, summary, notes_json, slides_json, asr_json,
         updated_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?, 'none','none','none','','{}','[]','[]',?)`,
    ).run(
      id,
      courseId,
      nextLessonIndex(courseId),
      lesson.title || lesson.date || '未命名课次',
      lesson.date || '',
      lesson.startTime || '',
      lesson.endTime || '',
      lesson.location || '',
      lesson.lecturer || '',
      lesson.zhiyunCourseId || '',
      lesson.zhiyunSubId || '',
      lesson.replayUrl || '',
      now,
    );
    return {
      id,
      created: true,
      row: db.prepare('SELECT * FROM lessons WHERE id = ?').get(id),
    };
  }

  async function syncLessonMedia({
    jar,
    bearer,
    lessonId,
    courseId,
    lesson,
    autoAlign,
    stats,
  }) {
    const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
    if (!row) return false;

    const existingSlides = parseJsonColumn(row.slides_json, []);
    const existingSegments = parseJsonColumn(row.asr_json, []);
    if (
      Array.isArray(existingSlides) &&
      existingSlides.length &&
      Array.isArray(existingSegments) &&
      existingSegments.length
    ) {
      return false;
    }

    let slides = existingSlides;
    let segments = existingSegments;

    const needSlides = !Array.isArray(slides) || !slides.length;
    const needSegments = !Array.isArray(segments) || !segments.length;
    const [fetchedSlides, fetchedAsr] = await Promise.all([
      needSlides
        ? fetchZhiyunLessonPpt(jar, {
            bearer,
            courseId: lesson.zhiyunCourseId || courseId,
            subId: lesson.zhiyunSubId,
            fetchImpl,
          })
        : Promise.resolve(slides),
      needSegments
        ? fetchZhiyunLessonAsr(jar, {
            bearer,
            subId: lesson.zhiyunSubId,
            fetchImpl,
          })
        : Promise.resolve({status: 'ready', segments}),
    ]);

    if (needSlides) {
      slides = fetchedSlides;
      if (slides.length) {
        stats.slides += 1;
        stats.slideFrames += slides.length;
      }
    }
    if (needSegments) {
      segments = fetchedAsr.segments;
      if (fetchedAsr.status === 'ready' && segments.length) stats.asr += 1;
    }

    let alignedSlides = slides;
    if (autoAlign && Array.isArray(slides) && slides.length && segments.length) {
      alignedSlides = bucketAsrToSlides(slides, segments);
      stats.aligned += 1;
    }

    const asrStatus = segments.length
      ? 'ready'
      : String(row.asr_status) === 'ready'
        ? 'ready'
        : 'unavailable';
    const pptStatus = slides.length
      ? 'ready'
      : String(row.ppt_status) === 'ready'
        ? 'ready'
        : 'unavailable';

    db.prepare(
      `UPDATE lessons SET
         slides_json = ?, asr_json = ?, ppt_status = ?, asr_status = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      JSON.stringify(alignedSlides || []),
      JSON.stringify(segments || []),
      pptStatus,
      asrStatus,
      new Date().toISOString(),
      lessonId,
    );
    return true;
  }

  async function afterLessonSynced(lessonId) {
    if (typeof onAfterLessonSynced !== 'function') return;
    try {
      await onAfterLessonSynced(lessonId);
    } catch {
      /* note generation / FTS re-index failures must not fail the sync */
    }
  }

  async function testConnection({
    username,
    password,
    identityType,
    authcode = '',
    execution = '',
  } = {}) {
    void identityType;
    // A captive-resume attempt needs the CAS cookies captured for that
    // challenge; a plain credential test must start clean so a stale session
    // cookie can never produce a false "success".
    const resuming = Boolean(authcode && execution);
    const jar = new CookieJar(resuming ? vault.getCookies() : []);
    const stored = vault.getCredentials();
    const finalUser = String(username || stored?.username || '').trim();
    const finalPass = String(password || stored?.password || '');
    if (!finalUser || !finalPass) {
      return {
        ok: false,
        status: 'no_credentials',
        message: '请填写统一身份认证学号与密码。',
      };
    }

    const result = await loginZjuam(jar, {
      username: finalUser,
      password: finalPass,
      authcode,
      execution,
      fetchImpl,
    });

    if (result.ok || result.status === 'challenge_required') {
      try {
        vault.setCookies(jar.toJSON());
      } catch {
        /* vault write failures are non-fatal */
      }
    }

    return {
      ok: result.ok === true,
      status: result.status,
      challengeType: result.challengeType,
      captchaImageBase64: result.captchaImageBase64,
      execution: result.execution,
      message: result.message || (result.ok ? '统一身份认证成功。' : '统一身份认证失败。'),
    };
  }

  async function runSync({sources, authcode = '', execution = '', autoAlign = true} = {}) {
    if (state.running) {
      return {
        ok: false,
        status: 'already_running',
        message: '同步正在进行中，请稍后再试。',
      };
    }

    const settings = settingsStore.getAll();
    const mergedSources = {
      ...(settings.sources && typeof settings.sources === 'object' ? settings.sources : {}),
      ...(sources && typeof sources === 'object' ? sources : {}),
    };
    const logId = randomUUID();
    const startedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO sync_logs(id, started_at, status, sources_json, details_json)
       VALUES(?,?,?,?,?)`,
    ).run(
      logId,
      startedAt,
      'running',
      JSON.stringify(mergedSources),
      '{}',
    );

    state.running = true;
    state.logId = logId;
    progress('starting', 0, '准备同步');

    const stats = {
      jwCourses: 0,
      courses: 0,
      zhiyunCourses: 0,
      assignments: 0,
      materials: 0,
      bulletins: 0,
      lessons: 0,
      slides: 0,
      slideFrames: 0,
      asr: 0,
      aligned: 0,
    };
    const warnings = [];
    const aliases = new Map();

    try {
      const jar = new CookieJar(vault.getCookies());
      progress('authenticating', 5, '统一身份认证');
      let session;
      if (authcode && execution) {
        // Resuming a `challenge_required` run: the caller typed the CAPTCHA/SMS
        // code, so post it together with the newest execution token.
        const credentials = vault.getCredentials();
        if (!credentials) {
          session = {
            ok: false,
            status: 'no_credentials',
            message: '尚未配置统一身份认证账号，请先在设置中填写。',
          };
        } else {
          session = await loginZjuam(jar, {
            username: credentials.username,
            password: credentials.password,
            authcode,
            execution,
            fetchImpl,
          });
          try {
            vault.setCookies(jar.toJSON());
          } catch {
            /* non-fatal */
          }
        }
      } else {
        session = await ensureZjuamSession(jar, {vault, fetchImpl});
      }
      if (!session.ok) {
        const logStatus =
          session.status === 'challenge_required' ? 'challenge_required' : 'failed';
        failLog(logId, logStatus, {
          message: session.message || '',
          details: {
            status: session.status,
            challengeType: session.challengeType,
            execution: session.execution,
            stats,
          },
        });
        resetProgress();
        return {
          ok: false,
          status: session.status,
          challengeType: session.challengeType,
          captchaImageBase64: session.captchaImageBase64,
          execution: session.execution,
          message: session.message,
          logId,
        };
      }

      // Step 2: academic system timetable.
      if (mergedSources.jw) {
        progress('timetable', 20, '同步教务课表');
        try {
          const identityType = settings.identityType === 'zdbk' ? 'zdbk' : 'yjsy';
          let incoming = [];
          if (identityType === 'zdbk') {
            const timetable = await fetchZdbkTimetable(jar, {
              academicYear: settings.academicYear,
              fetchImpl,
            });
            incoming = timetable.courses || [];
            if (timetable.emptyResponse && !incoming.length) {
              warnings.push('教务课表返回空列表（可能正在选课维护），未覆盖本地课程。');
            }
          } else {
            const auth = await authenticateYjsy(jar, {fetchImpl});
            if (!auth.ok) throw new Error(auth.message || '研究生教务登录失败');
            const calendar = await fetchYjsyCalendar(jar, {
              academicYear: settings.academicYear,
              token: auth.token,
              fetchImpl,
            }).catch(() => null);
            if (calendar && Array.isArray(calendar.terms) && calendar.terms.length) {
              settingsStore.update({academicCalendar: calendar});
            }
            const timetable = await fetchYjsyTimetable(jar, {
              academicYear: settings.academicYear,
              token: auth.token,
              calendarTerm: calendar?.currentTerm || settings.academicCalendar?.currentTerm || null,
              fetchImpl,
            });
            incoming = Array.isArray(timetable)
              ? timetable
              : timetable.courses || [];
          }

          if (incoming.length) {
            const mapping = matchAndMergeCourses(db, incoming);
            for (const course of incoming) ensureCourseAlias(aliases, course, mapping);
            stats.jwCourses = incoming.length;
          }
        } catch (err) {
          warnings.push(`教务课表同步失败：${errorMessage(err)}`);
        }
      }

      // Step 3: 学在浙大 courses, assignments and materials.
      if (mergedSources.courses) {
        progress('courses', 40, '同步学在浙大课程与作业');
        try {
          const data = await fetchCoursesData(jar, {fetchImpl});
          const mapping = matchAndMergeCourses(db, data.courses || []);
          for (const course of data.courses || []) {
            ensureCourseAlias(aliases, course, mapping);
          }
          stats.courses = (data.courses || []).length;

          for (const assignment of data.assignments || []) {
            const courseId =
              aliases.get(`courses:${assignment.courseSourceId}`) ||
              lookupCourseId('courses', String(assignment.courseSourceId));
            if (!courseId) continue;
            upsertAssignment(assignment, courseId);
            stats.assignments += 1;
          }

          for (const material of data.materials || []) {
            const courseId =
              aliases.get(`courses:${material.courseSourceId}`) ||
              lookupCourseId('courses', String(material.courseSourceId));
            if (!courseId) continue;
            upsertMaterial(material, courseId);
            stats.materials += 1;
          }

          stats.bulletins = (data.bulletins || []).length;
        } catch (err) {
          warnings.push(`学在浙大同步失败：${errorMessage(err)}`);
        }
      }

      // Step 4: 智云课堂 lessons, slides and transcripts.
      if (mergedSources.zhiyun) {
        progress('zhiyun', 60, '同步智云课堂');
        try {
          const auth = await authenticateZhiyun(jar, {fetchImpl});
          if (!auth.ok || !auth.bearer) {
            warnings.push(auth.message || '智云课堂未登录，跳过课次同步。');
          } else {
            const monthly = await fetchZhiyunMonthLessons(jar, {
              bearer: auth.bearer,
              fetchImpl,
            });
            // Snapshot pre-Zhiyun course rows (from yjsy/zdbk/courses) BEFORE
            // matchAndMergeCourses runs, so a later parallel Zhiyun section in
            // monthly.courses cannot overwrite the student's real teacher/room
            // before parallel-section disambiguation scores candidates.
            const preZhiyunById = new Map(
              db
                .prepare('SELECT * FROM courses')
                .all()
                .map((row) => [row.id, row]),
            );
            const monthlyMapping = matchAndMergeCourses(db, monthly.courses || []);
            for (const course of monthly.courses || []) {
              ensureCourseAlias(aliases, course, monthlyMapping);
            }
            stats.zhiyunCourses = (monthly.courses || []).length;

            const byCanonical = new Map();
            const unmappedCourses = [];
            for (const course of monthly.courses || []) {
              const canonicalId =
                aliases.get(`zhiyun:${course.sourceId}`) ||
                lookupCourseId('zhiyun', String(course.sourceId));
              if (!canonicalId) {
                unmappedCourses.push(course);
                continue;
              }
              if (!byCanonical.has(canonicalId)) byCanonical.set(canonicalId, []);
              byCanonical.get(canonicalId).push(course);
            }

            const lessonKeys = new Set();
            const totalGroups = Math.max(1, byCanonical.size);
            let groupIndex = 0;
            const todayShanghai = new Intl.DateTimeFormat('en-CA', {
              timeZone: 'Asia/Shanghai',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date());

            for (const [canonicalId, groupCourses] of byCanonical.entries()) {
              groupIndex += 1;
              const labelCourse = groupCourses[0];
              const percent = Math.min(92, 60 + Math.round((groupIndex / totalGroups) * 30));
              progress('zhiyun', percent, `同步课次：${labelCourse.name || labelCourse.sourceId}`);

              const candidateEntries = [];
              for (const course of groupCourses) {
                let detail = [];
                try {
                  detail = await fetchZhiyunCourseDetail(jar, {
                    bearer: auth.bearer,
                    courseId: course.sourceId,
                    account: auth.account,
                    fetchImpl,
                  });
                } catch {
                  detail = [];
                }
                if (!detail.length) {
                  detail = (monthly.lessons || []).filter(
                    (lesson) => lesson.zhiyunCourseId === course.sourceId,
                  );
                }
                candidateEntries.push({course, detail});
              }

              let selectedEntries = candidateEntries;
              if (candidateEntries.length > 1 && hasOverlappingDates(candidateEntries)) {
                const canonicalRow = db
                  .prepare('SELECT * FROM courses WHERE id = ?')
                  .get(canonicalId);
                const referenceRow = preZhiyunById.get(canonicalId) || canonicalRow;
                let best = candidateEntries[0];
                let bestScore = -1;
                for (const entry of candidateEntries) {
                  const score = scoreZhiyunCandidate(entry.course, entry.detail, referenceRow);
                  if (score > bestScore) {
                    bestScore = score;
                    best = entry;
                  }
                }
                selectedEntries = [best];

                // Record the winning Zhiyun section on the course, restore its
                // teacher/location (undoing any overwrite by a later losing
                // parallel section), and prune non-ready orphan lessons.
                const winningZcid = String(best.course.sourceId || '');
                if (canonicalRow && winningZcid) {
                  const ids = parseJsonColumn(canonicalRow.source_ids, {});
                  ids.zhiyun = winningZcid;
                  const unlocked = Number(canonicalRow.source_locked) !== 1;
                  const nextTeacher = unlocked
                    ? cleanTeacherNames(best.course.teacher) ||
                      cleanTeacherNames(referenceRow?.teacher) ||
                      canonicalRow.teacher
                    : canonicalRow.teacher;
                  const nextLocation = unlocked
                    ? best.course.location || referenceRow?.location || canonicalRow.location
                    : canonicalRow.location;
                  db.prepare(
                    'UPDATE courses SET source_ids = ?, teacher = ?, location = ?, updated_at = ? WHERE id = ?',
                  ).run(
                    JSON.stringify(ids),
                    nextTeacher,
                    nextLocation,
                    new Date().toISOString(),
                    canonicalId,
                  );
                  const removed = db
                    .prepare(
                      `DELETE FROM lessons
                       WHERE course_id = ? AND zhiyun_course_id != '' AND zhiyun_course_id != ?
                         AND COALESCE(note_status, 'none') != 'ready'`,
                    )
                    .run(canonicalId, winningZcid);
                  if (removed?.changes > 0) {
                    const remaining = db
                      .prepare(
                        `SELECT id FROM lessons WHERE course_id = ?
                         ORDER BY CASE WHEN date = '' THEN 1 ELSE 0 END, date, start_time, index_num`,
                      )
                      .all(canonicalId);
                    remaining.forEach((row, idx) => {
                      db.prepare('UPDATE lessons SET index_num = ? WHERE id = ?').run(idx + 1, row.id);
                    });
                  }
                }
              }

              // Calibrate campus-specific bell times on schedule_json from
              // actual Zhiyun lesson start/end times (e.g. 18:50 -> 18:00).
              const selectedLessons = selectedEntries.flatMap((entry) => entry.detail || []);
              if (selectedLessons.length) {
                const courseRow = db.prepare('SELECT * FROM courses WHERE id = ?').get(canonicalId);
                if (courseRow && Number(courseRow.source_locked) !== 1) {
                  const schedule = parseJsonColumn(courseRow.schedule_json, []);
                  if (Array.isArray(schedule) && schedule.length) {
                    let scheduleChanged = false;
                    for (const slot of schedule) {
                      const slotDow = Number(slot?.dayOfWeek) || 0;
                      const slotStartMin = hhmmToMinutes(slot?.startTime);
                      if (!slotDow || slotStartMin === null) continue;
                      const match = selectedLessons.find((lesson) => {
                        if (isoWeekday(lesson.date) !== slotDow) return false;
                        const lMin = hhmmToMinutes(lesson.startTime);
                        return lMin !== null && Math.abs(lMin - slotStartMin) <= 65;
                      });
                      if (match && match.startTime) {
                        if (
                          slot.startTime !== match.startTime ||
                          (match.endTime && slot.endTime !== match.endTime)
                        ) {
                          slot.startTime = match.startTime;
                          if (match.endTime) slot.endTime = match.endTime;
                          scheduleChanged = true;
                        }
                      }
                    }
                    if (scheduleChanged) {
                      db.prepare(
                        'UPDATE courses SET schedule_json = ?, updated_at = ? WHERE id = ?',
                      ).run(JSON.stringify(schedule), new Date().toISOString(), canonicalId);
                    }
                  }
                }
              }

              const mediaQueue = [];
              for (const {detail} of selectedEntries) {
                for (const lesson of detail) {
                  const key = `${canonicalId}|${lesson.zhiyunSubId || `${lesson.date}|${lesson.title}`}`;
                  if (lessonKeys.has(key)) continue;
                  lessonKeys.add(key);

                  const saved = upsertLesson(canonicalId, lesson);
                  stats.lessons += 1;

                  const isFuture =
                    Boolean(lesson.date) && /^\d{4}-\d{2}-\d{2}$/.test(lesson.date) && lesson.date > todayShanghai;
                  if (lesson.zhiyunSubId && !isFuture) {
                    mediaQueue.push({lessonId: saved.id, lesson});
                  } else {
                    await afterLessonSynced(saved.id);
                  }
                }
              }

              // Fetch PPT + ASR with bounded concurrency (4 lessons at a time)
              // so syncing a whole semester finishes in seconds instead of minutes.
              const CONCURRENCY = 4;
              for (let i = 0; i < mediaQueue.length; i += CONCURRENCY) {
                const batch = mediaQueue.slice(i, i + CONCURRENCY);
                await Promise.all(
                  batch.map(async ({lessonId, lesson}) => {
                    await syncLessonMedia({
                      jar,
                      bearer: auth.bearer,
                      lessonId,
                      courseId: canonicalId,
                      lesson,
                      autoAlign: autoAlign !== false && settings.autoAlignNotes !== false,
                      stats,
                    });
                    await afterLessonSynced(lessonId);
                  }),
                );
              }
            }
            void unmappedCourses;
          }
        } catch (err) {
          warnings.push(`智云课堂同步失败：${errorMessage(err)}`);
        }
      }

      progress('finalizing', 96, '整理同步结果');
      const parts = [];
      if (stats.jwCourses) parts.push(`教务课程 ${stats.jwCourses} 门`);
      if (stats.courses) parts.push(`学在浙大课程 ${stats.courses} 门`);
      if (stats.courses || stats.assignments) parts.push(`作业 ${stats.assignments} 项`);
      if (stats.materials) parts.push(`资料 ${stats.materials} 份`);
      if (stats.lessons) parts.push(`课次 ${stats.lessons} 节`);
      if (stats.slides || stats.asr) {
        parts.push(`课件 ${stats.slides} 节、语音 ${stats.asr} 节`);
      }
      const summary = parts.length
        ? `同步完成：${parts.join('，')}。`
        : '同步完成：没有发现新的课程数据。';

      updateLog(logId, {
        finished_at: new Date().toISOString(),
        status: warnings.length ? 'partial' : 'success',
        summary,
        details: {stats, warnings},
        error: warnings.join(' '),
      });
      resetProgress();
      return {
        ok: true,
        logId,
        summary,
        stats,
        warnings,
      };
    } catch (err) {
      const message = errorMessage(err);
      failLog(logId, 'failed', {message, details: {stats, warnings}});
      resetProgress();
      return {ok: false, status: 'failed', message, logId, stats, warnings};
    }
  }

  return {
    testConnection,
    runSync,
    isRunning,
    getProgress,
    dataDir,
  };
}
