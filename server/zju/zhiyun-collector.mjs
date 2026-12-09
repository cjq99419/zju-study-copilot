/**
 * 单课智云采集器：绑定课堂 → 增量拉取讲次 → PPT/ASR → 逐页对齐 → AI 要点。
 *
 * 设计原则见 zhiyun-module-plan.md v2：
 * - 每次只采集用户指定的一门课，任务可离开、可恢复；
 * - 只读取/写入该课已有 lessons，绝不修改 courses 或创建课表课程；
 * - 重复采集幂等，manual 批注永不覆盖；
 * - 新数据的 ASR 片段带稳定 citationId，供后续问答/溯源使用。
 */

import { createHash, randomUUID } from 'node:crypto';
import { redactSecrets } from './http-client.mjs';
import {
  bucketAsrToSlides,
  fetchZhiyunCourseDetail,
  fetchZhiyunLessonAsr,
  fetchZhiyunMonthLessons,
  fetchZhiyunLessonPpt,
} from './zhiyun.mjs';
import {
  generateAlignedLessonNotes,
  persistAlignedLessonResult,
} from '../parsers/align-engine.mjs';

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

function hashOf(value) {
  return createHash('sha256').update(String(value || '')).digest('hex').slice(0, 24);
}

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function errorMessage(error) {
  return redactSecrets(error && error.message ? error.message : String(error ?? '未知错误'));
}

function todayShanghai() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function segmentKey(segment) {
  return `${Number(segment.startSec) || 0}|${Number(segment.endSec) || 0}|${text(segment.text)}`;
}

function publicJob(row) {
  if (!row) return null;
  const details = parseJson(row.details_json, {});
  return {
    id: row.id,
    courseId: row.course_id,
    bindingId: row.binding_id,
    mode: row.mode,
    status: row.status,
    stage: row.stage,
    total: Number(row.total) || 0,
    done: Number(row.done) || 0,
    error: row.error || '',
    warnings: Array.isArray(details.warnings) ? details.warnings : [],
    failed: Array.isArray(details.failed) ? details.failed : [],
    collected: Number(details.collected) || 0,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    updatedAt: row.updated_at,
  };
}

export function createZhiyunCollector({
  db,
  vault,
  bindingService,
  fetchImpl = fetch,
  resolveModel = () => null,
  onAfterChange = null,
  settingsStore = null,
} = {}) {
  if (!db) throw new Error('createZhiyunCollector 需要数据库实例');
  if (!vault) throw new Error('createZhiyunCollector 需要 vault');
  if (!bindingService) throw new Error('createZhiyunCollector 需要 bindingService');

  function getCourse(courseId) {
    const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(String(courseId || ''));
    if (!row) throw httpError('课程不存在', 404);
    return row;
  }

  // 服务重启后，上次未结束的任务不会继续执行；标记失败而不是让前端无限轮询。
  try {
    db.prepare(
      `UPDATE collection_jobs
       SET status = 'failed', stage = '失败', error = '本地服务重启，任务已中断，请重试。',
           finished_at = ?, updated_at = ?
       WHERE status IN ('queued', 'running')`
    ).run(new Date().toISOString(), new Date().toISOString());
  } catch {
    /* 旧库迁移期间表可能尚未就绪 */
  }

  function setJob(id, patch = {}) {
    const now = new Date().toISOString();
    const allowed = ['status', 'stage', 'total', 'done', 'cursor', 'details_json', 'error', 'started_at', 'finished_at'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
      if (!(key in patch)) continue;
      sets.push(`${key} = ?`);
      params.push(patch[key]);
    }
    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);
    db.prepare(`UPDATE collection_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  }

  function getJob(id) {
    const row = db.prepare('SELECT * FROM collection_jobs WHERE id = ?').get(String(id || ''));
    return publicJob(row);
  }

  function listJobs(courseId = '') {
    const rows = courseId
      ? db
          .prepare('SELECT * FROM collection_jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 20')
          .all(String(courseId))
      : db.prepare('SELECT * FROM collection_jobs ORDER BY created_at DESC LIMIT 50').all();
    return rows.map(publicJob);
  }

  function findLesson(courseId, subId) {
    if (!subId) return null;
    return db
      .prepare('SELECT * FROM lessons WHERE course_id = ? AND zhiyun_sub_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(String(courseId), String(subId));
  }

  function upsertLessonBase({ course, binding, lecture, index }) {
    const now = new Date().toISOString();
    const subId =
      text(lecture.zhiyunSubId) ||
      `fallback:${text(lecture.date)}:${text(lecture.startTime)}:${hashOf(lecture.title)}`;
    const existing = findLesson(course.id, subId);
    const payload = {
      title: text(lecture.title) || `第 ${index + 1} 讲`,
      date: text(lecture.date),
      startTime: text(lecture.startTime),
      endTime: text(lecture.endTime),
      location: text(lecture.location),
      lecturer: text(lecture.lecturer),
      replayUrl: text(lecture.replayUrl),
    };
    if (existing) {
      db.prepare(
        `UPDATE lessons SET title = ?, date = ?, start_time = ?, end_time = ?, location = ?,
         lecturer = ?, zhiyun_course_id = ?, zhiyun_sub_id = ?, zhiyun_binding_id = ?,
         replay_url = ?, updated_at = ? WHERE id = ?`
      ).run(
        payload.title,
        payload.date,
        payload.startTime,
        payload.endTime,
        payload.location,
        payload.lecturer,
        text(binding.zhiyunCourseId),
        subId,
        binding.id,
        payload.replayUrl,
        now,
        existing.id
      );
      return { ...existing, ...payload, zhiyun_sub_id: subId, zhiyun_binding_id: binding.id };
    }

    const id = randomUUID();
    const indexNum = Number(existing?.index_num) || index + 1;
    db.prepare(
      `INSERT INTO lessons
       (id, course_id, index_num, title, date, start_time, end_time, location, lecturer,
        zhiyun_course_id, zhiyun_sub_id, zhiyun_binding_id, replay_url,
        asr_status, ppt_status, note_status, summary, notes_json, slides_json, asr_json,
        media_hash, collected_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', 'none', 'none', '', '{}', '[]', '[]', '', '', ?)`
    ).run(
      id,
      course.id,
      indexNum,
      payload.title,
      payload.date,
      payload.startTime,
      payload.endTime,
      payload.location,
      payload.lecturer,
      text(binding.zhiyunCourseId),
      subId,
      binding.id,
      payload.replayUrl,
      now
    );
    return db.prepare('SELECT * FROM lessons WHERE id = ?').get(id);
  }

  function buildStructuredMedia({ lessonId, frames, segments }) {
    const cleanFrames = (Array.isArray(frames) ? frames : [])
      .filter((frame) => frame && (frame.imgUrl || frame.thumbUrl))
      .map((frame) => ({
        ...frame,
        endSec:
          frame.endSec === null || !Number.isFinite(Number(frame.endSec))
            ? null
            : Number(frame.endSec),
      }));
    const cleanSegments = (Array.isArray(segments) ? segments : [])
      .map((segment) => ({
        startSec: Number(segment.startSec),
        endSec: Number(segment.endSec),
        text: text(segment.text),
        confidence: Number.isFinite(Number(segment.confidence)) ? Number(segment.confidence) : null,
        source: 'zhiyun',
      }))
      .filter((segment) => Number.isFinite(segment.startSec) && Number.isFinite(segment.endSec) && segment.text);

    const bucketed = bucketAsrToSlides(cleanFrames, cleanSegments);
    const slides = bucketed.length
      ? bucketed
      : cleanSegments.length
        ? [
            {
              page: 0,
              title: '课堂转写',
              imgUrl: '',
              thumbUrl: '',
              createdSec: cleanSegments[0].startSec,
              endSec: null,
              intervals: [{ startSec: cleanSegments[0].startSec, endSec: null }],
              isKey: false,
              asrSegments: cleanSegments,
              asrExcerpt: cleanSegments.map((segment) => segment.text).join('').slice(0, 300),
            },
          ]
        : [];

    const pageBySegment = new Map();
    slides.forEach((slide, index) => {
      const page = Number.isFinite(Number(slide.page)) ? Number(slide.page) : index + 1;
      for (const segment of Array.isArray(slide.asrSegments) ? slide.asrSegments : []) {
        pageBySegment.set(segmentKey(segment), page);
      }
    });

    const asr = cleanSegments.map((segment, index) => {
      const page = pageBySegment.has(segmentKey(segment)) ? pageBySegment.get(segmentKey(segment)) : null;
      const citationId = `asr:${lessonId}:${segment.startSec}-${segment.endSec}${
        cleanSegments.filter((item) => item.startSec === segment.startSec && item.endSec === segment.endSec).length > 1
          ? `-${index}`
          : ''
      }`;
      return {
        ...segment,
        segmentId: hashOf(`${segment.startSec}|${segment.endSec}|${segment.text}`),
        citationId,
        page,
        rawHash: hashOf(segment.text),
      };
    });

    const asrByKey = new Map(asr.map((segment) => [segmentKey(segment), segment]));
    const structuredSlides = slides.map((slide, index) => {
      const page = Number.isFinite(Number(slide.page)) ? Number(slide.page) : index + 1;
      const pageSegments = (Array.isArray(slide.asrSegments) ? slide.asrSegments : [])
        .map((segment) => asrByKey.get(segmentKey(segment)))
        .filter(Boolean);
      return {
        page,
        frameHash: hashOf(`${slide.imgUrl || ''}|${slide.createdSec || 0}`),
        imgUrl: text(slide.imgUrl),
        thumbUrl: text(slide.thumbUrl),
        localPath: '',
        createdSec: Number(slide.createdSec) || 0,
        endSec:
          slide.endSec === null || !Number.isFinite(Number(slide.endSec))
            ? null
            : Number(slide.endSec),
        intervals: Array.isArray(slide.intervals)
          ? slide.intervals.map((interval) => ({
              startSec: Number(interval.startSec) || 0,
              endSec:
                interval.endSec === null || !Number.isFinite(Number(interval.endSec))
                  ? null
                  : Number(interval.endSec),
            }))
          : [],
        title: text(slide.title),
        pptBullets: [],
        aiNote: '',
        aiCitations: [],
        aiNoteGrounded: false,
        tags: [],
        asrExcerpt: text(slide.asrExcerpt),
        asrSegments: pageSegments,
        alignmentConfidence: 1,
        alignSource: 'time',
        source: 'zhiyun',
        isKey: Boolean(slide.isKey),
      };
    });

    return { slides: structuredSlides, asr };
  }

  async function collectLecture({ course, binding, lecture, index, mode, model, jobId, session }) {
    const warnings = [];
    const today = todayShanghai();
    let row = upsertLessonBase({ course, binding, lecture, index });
    const isFuture = Boolean(lecture.date && /^\d{4}-\d{2}-\d{2}$/.test(lecture.date) && lecture.date > today);
    if (isFuture) {
      db.prepare("UPDATE lessons SET asr_status = 'none', ppt_status = 'none', note_status = 'none', collected_at = ?, updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        new Date().toISOString(),
        row.id
      );
      return { status: 'unpublished', warnings, lessonId: row.id };
    }

    if (!session) throw httpError('采集会话已失效，请重试', 401);

    // 增量：已有完整媒体且笔记已完成时，不再重复抓取 PPT/ASR。
    // 需要强制刷新媒体时传 mode='full'。
    if (
      mode !== 'full' &&
      row.media_hash &&
      row.ppt_status === 'ready' &&
      row.asr_status === 'ready' &&
      (row.note_status === 'ready' || !model)
    ) {
      db.prepare(
        'UPDATE lessons SET zhiyun_binding_id = ?, collected_at = ?, updated_at = ? WHERE id = ?'
      ).run(binding.id, new Date().toISOString(), new Date().toISOString(), row.id);
      return { status: 'unchanged', warnings, lessonId: row.id };
    }

    let frames = [];
    let segments = [];
    let pptStatus = 'unavailable';
    let asrStatus = 'unavailable';
    try {
      frames = await fetchZhiyunLessonPpt(session.jar, {
        bearer: session.bearer,
        courseId: binding.zhiyunCourseId,
        subId: lecture.zhiyunSubId,
        fetchImpl,
      });
      pptStatus = frames.length ? 'ready' : 'unavailable';
    } catch (error) {
      warnings.push(`第 ${index + 1} 讲 PPT 获取失败：${errorMessage(error)}`);
    }
    try {
      const result = await fetchZhiyunLessonAsr(session.jar, {
        bearer: session.bearer,
        subId: lecture.zhiyunSubId,
        fetchImpl,
      });
      segments = Array.isArray(result.segments) ? result.segments : [];
      asrStatus = result.status === 'ready' && segments.length ? 'ready' : 'unavailable';
    } catch (error) {
      warnings.push(`第 ${index + 1} 讲 ASR 获取失败：${errorMessage(error)}`);
    }

    const { slides, asr } = buildStructuredMedia({
      lessonId: row.id,
      frames,
      segments,
    });
    const mediaHash = hashOf(
      JSON.stringify({
        frames: frames.map((frame) => [frame.imgUrl, frame.createdSec, frame.endSec]),
        segments: segments.map((segment) => [segment.startSec, segment.endSec, segment.text]),
      })
    );
    const existingNotes = parseJson(row.notes_json, {});
    const manual = existingNotes && typeof existingNotes.manual === 'object' ? existingNotes.manual : null;
    const unchanged =
      mode !== 'full' &&
      row.media_hash &&
      row.media_hash === mediaHash &&
      row.ppt_status === pptStatus &&
      row.asr_status === asrStatus &&
      (row.note_status === 'ready' || !model);
    if (unchanged) {
      db.prepare(
        'UPDATE lessons SET zhiyun_binding_id = ?, collected_at = ?, updated_at = ? WHERE id = ?'
      ).run(binding.id, new Date().toISOString(), new Date().toISOString(), row.id);
      return { status: 'unchanged', warnings, lessonId: row.id };
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE lessons SET slides_json = ?, asr_json = ?, ppt_status = ?, asr_status = ?,
       media_hash = ?, collected_at = ?, updated_at = ? WHERE id = ?`
    ).run(JSON.stringify(slides), JSON.stringify(asr), pptStatus, asrStatus, mediaHash, now, now, row.id);
    row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(row.id);

    let noteStatus = 'none';
    if (model && (slides.length || asr.length)) {
      setJob(jobId, { stage: `第 ${index + 1} 讲：生成 AI 要点` });
      try {
        const analysis = await generateAlignedLessonNotes({
          course,
          lesson: row,
          slides,
          asrSegments: asr,
          materials: [],
          style: (settingsStore && settingsStore.getAll().defaultNoteStyle) || 'detailed',
          llmModel: model,
          fetchImpl,
        });
        persistAlignedLessonResult(db, row.id, course.id, analysis, {
          modelUsed: model.model || model.name || '',
        });
        const after = db.prepare('SELECT * FROM lessons WHERE id = ?').get(row.id);
        const notes = parseJson(after.notes_json, {});
        if (manual) notes.manual = manual;
        notes.modelUsed = model.model || model.name || '';
        notes.updatedAt = new Date().toISOString();
        notes.generated = true;
        notes.degraded = Boolean(analysis.meta && analysis.meta.degraded);
        notes.warnings = Array.isArray(analysis.warnings) ? analysis.warnings : [];
        notes.citations = (Array.isArray(asr) ? asr : []).map((segment) => segment.citationId);
        const updatedSlides = parseJson(after.slides_json, []);
        const notesByPage = new Map(
          (Array.isArray(analysis.slideNotes) ? analysis.slideNotes : []).map((note) => [Number(note.page), note])
        );
        for (const slide of updatedSlides) {
          const note = notesByPage.get(Number(slide.page));
          if (!note) continue;
          const aiNote = text(note.teacherNote) || (Array.isArray(note.pptBullets) ? note.pptBullets.join('；') : '');
          slide.aiNote = aiNote;
          slide.teacherNote = aiNote;
          slide.aiCitations = [
            `slide:${after.id}:p${Number(slide.page)}`,
            ...(Array.isArray(slide.asrSegments) ? slide.asrSegments.map((segment) => segment.citationId) : []),
          ].filter(Boolean);
          slide.aiNoteGrounded = Boolean(aiNote && slide.aiCitations.length);
          slide.source = slide.source || 'zhiyun';
          slide.alignmentConfidence = Number(slide.alignmentConfidence) || 1;
        }
        db.prepare('UPDATE lessons SET notes_json = ?, slides_json = ?, note_status = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(notes),
          JSON.stringify(updatedSlides),
          'ready',
          new Date().toISOString(),
          row.id
        );
        noteStatus = 'ready';
        if (Array.isArray(analysis.warnings)) warnings.push(...analysis.warnings);
      } catch (error) {
        noteStatus = 'failed';
        warnings.push(`第 ${index + 1} 讲 AI 要点生成失败：${errorMessage(error)}`);
        const fallbackNotes = {
          ...(manual ? { manual } : {}),
          warnings: [errorMessage(error)],
          updatedAt: new Date().toISOString(),
          generated: false,
        };
        db.prepare('UPDATE lessons SET notes_json = ?, note_status = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(fallbackNotes),
          'failed',
          new Date().toISOString(),
          row.id
        );
      }
    } else {
      const notes = {
        ...(manual ? { manual } : {}),
        warnings: model ? [] : ['尚未配置 AI 模型，已保存 PPT 与 ASR，可稍后生成要点。'],
        updatedAt: new Date().toISOString(),
        generated: false,
      };
      db.prepare('UPDATE lessons SET notes_json = ?, note_status = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(notes),
        'none',
        new Date().toISOString(),
        row.id
      );
    }

    return { status: noteStatus === 'ready' ? 'ready' : 'partial', warnings, lessonId: row.id };
  }

  async function runJob(jobId) {
    const job = db.prepare('SELECT * FROM collection_jobs WHERE id = ?').get(jobId);
    if (!job) return;
    const course = getCourse(job.course_id);
    const binding = bindingService.getActiveBinding(course.id);
    if (!binding || binding.id !== job.binding_id) {
      setJob(jobId, {
        status: 'failed',
        stage: 'failed',
        error: '课堂绑定已变化，请重新开始采集。',
        finished_at: new Date().toISOString(),
      });
      return;
    }

    const details = { warnings: [], failed: [], collected: 0 };
    try {
      setJob(jobId, { status: 'running', stage: '登录智云', started_at: new Date().toISOString() });
      const session = await bindingService.openSession();
      setJob(jobId, { stage: '读取讲次' });
      let lectures = await fetchZhiyunCourseDetail(session.jar, {
        bearer: session.bearer,
        courseId: binding.zhiyunCourseId,
        account: session.account,
        fetchImpl,
      });
      if (!lectures.length) {
        const monthly = await fetchZhiyunMonthLessons(session.jar, {
          bearer: session.bearer,
          fetchImpl
        });
        lectures = (monthly.lessons || []).filter(
          (lesson) => lesson.zhiyunCourseId === binding.zhiyunCourseId
        );
      }
      lectures = bindingService.filterLecturesBySection(lectures, binding);
      lectures = lectures
        .slice()
        .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
      if (!lectures.length) throw new Error('没有找到该课堂的讲次');
      setJob(jobId, { stage: '准备采集', total: lectures.length, done: 0 });

      let model = null;
      try {
        model = resolveModel();
      } catch {
        model = null;
      }

      for (let index = 0; index < lectures.length; index += 1) {
        const lecture = lectures[index];
        setJob(jobId, {
          stage: `第 ${index + 1}/${lectures.length} 讲`,
          cursor: lecture.zhiyunSubId || lecture.date || '',
          done: index,
        });
        try {
          const result = await collectLecture({
            course,
            binding,
            lecture,
            index,
            mode: job.mode,
            model,
            jobId,
            session,
          });
          details.collected += 1;
          details.warnings.push(...(result.warnings || []));
        } catch (error) {
          details.failed.push({
            lecture: lecture.title || lecture.date || `第 ${index + 1} 讲`,
            error: errorMessage(error),
          });
        }
        setJob(jobId, {
          done: index + 1,
          details_json: JSON.stringify(details),
        });
      }

      bindingService.markCollected(binding.id);
      const status = details.failed.length ? 'partial' : 'success';
      setJob(jobId, {
        status,
        stage: status === 'success' ? '已完成' : '部分完成',
        done: lectures.length,
        details_json: JSON.stringify(details),
        finished_at: new Date().toISOString(),
      });
      if (typeof onAfterChange === 'function') {
        try {
          onAfterChange(course.id, jobId);
        } catch {
          /* 索引重建失败不覆盖采集结果 */
        }
      }
    } catch (error) {
      details.failed.push({ lecture: '任务', error: errorMessage(error) });
      setJob(jobId, {
        status: 'failed',
        stage: '失败',
        error: errorMessage(error),
        details_json: JSON.stringify(details),
        finished_at: new Date().toISOString(),
      });
      if (details.collected > 0 && typeof onAfterChange === 'function') {
        try {
          onAfterChange(course.id, jobId);
        } catch {
          /* 索引重建失败不覆盖采集结果 */
        }
      }
    }
  }

  async function startCollection(courseId, { mode = 'update' } = {}) {
    const course = getCourse(courseId);
    let binding = bindingService.getActiveBinding(course.id);
    let autoBound = false;
    if (!binding) {
      const discovery = await bindingService.discover(course.id);
      if (!discovery.autoBindable || !discovery.candidates.length) {
        return {
          ok: false,
          status: 'binding_required',
          course: discovery.course,
          candidates: discovery.candidates,
          autoBindable: false,
          warnings: discovery.warnings,
        };
      }
      const top = discovery.candidates[0];
      const bound = bindingService.bind(course.id, {
        zhiyunCourseId: top.zhiyunCourseId,
        title: top.title,
        teacher: top.teacher,
        confidence: top.score,
        source: 'auto',
      });
      binding = bound.binding;
      autoBound = true;
    }

    const current = db
      .prepare("SELECT * FROM collection_jobs WHERE course_id = ? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1")
      .get(course.id);
    if (current) return { ok: true, job: publicJob(current), reused: true, binding };

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO collection_jobs
       (id, course_id, binding_id, mode, status, stage, total, done, details_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'queued', '等待开始', 0, 0, '{}', ?, ?)`
    ).run(id, course.id, binding.id, mode === 'full' ? 'full' : mode === 'new' ? 'new' : 'update', now, now);
    setImmediate(() => {
      runJob(id).catch((error) => {
        setJob(id, {
          status: 'failed',
          stage: '失败',
          error: errorMessage(error),
          finished_at: new Date().toISOString(),
        });
      });
    });
    return { ok: true, job: getJob(id), autoBound, binding };
  }

  return {
    startCollection,
    getJob,
    listJobs,
    _private: { buildStructuredMedia, collectLecture, runJob },
  };
}
