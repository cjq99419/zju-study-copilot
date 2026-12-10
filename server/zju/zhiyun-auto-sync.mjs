/**
 * 智云后台自动同步调度器（零模型）。
 *
 * 职责：
 * - 课表导入后，为所有 yjsy 课程立即安排一次后台检查/采集；
 * - 高置信课堂自动绑定；歧义课堂只标记待确认，不拉讲次；
 * - 按配置间隔做增量检查；认证过期暂停，不反复失败；
 * - 所有采集都复用 zhiyun-collector，绝不调用模型。
 */

import { redactSecrets } from './http-client.mjs';

const DEFAULT_POLICY = Object.freeze({
  enabled: true,
  intervalMinutes: 60,
  quietHours: { enabled: true, start: '23:00', end: '07:00' }
});

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function nowIso(now) {
  return new Date(now()).toISOString();
}

function plusMinutes(now, minutes) {
  return new Date(now().getTime() + Math.max(1, Number(minutes) || 60) * 60000).toISOString();
}

function errorMessage(error) {
  return redactSecrets(error && error.message ? error.message : String(error ?? '未知错误'));
}

function isAuthError(error) {
  const status = Number(error && error.status);
  if (status === 401 || status === 403) return true;
  return /登录|认证|验证码|challenge|session|未获取访问令牌/i.test(errorMessage(error));
}

function sanitizePolicy(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const quiet = base.quietHours && typeof base.quietHours === 'object' ? base.quietHours : {};
  const time = (value, fallback) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
    if (!match) return fallback;
    return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
  };
  return {
    enabled: base.enabled !== false,
    intervalMinutes: Math.min(1440, Math.max(5, Number(base.intervalMinutes) || 60)),
    quietHours: {
      enabled: quiet.enabled !== false,
      start: time(quiet.start, '23:00'),
      end: time(quiet.end, '07:00')
    }
  };
}

function shanghaiNow(now) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now());
  const values = {};
  for (const part of parts) if (part.type !== 'literal') values[part.type] = part.value;
  return `${values.hour || '00'}:${values.minute || '00'}`;
}

function inQuietHours(policy, now) {
  if (!policy.quietHours.enabled) return false;
  const current = shanghaiNow(now);
  const start = policy.quietHours.start;
  const end = policy.quietHours.end;
  if (start === end) return false;
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}

function publicState(row) {
  if (!row) return null;
  return {
    courseId: row.course_id,
    status: row.status || 'idle',
    bindingId: row.binding_id || '',
    jobId: row.job_id || '',
    reason: row.reason || '',
    attempts: Number(row.attempts) || 0,
    lastCheckedAt: row.last_checked_at || '',
    nextCheckAt: row.next_check_at || '',
    updatedAt: row.updated_at || ''
  };
}

export function createZhiyunAutoSync({
  db,
  settingsStore,
  bindingService,
  collector,
  now = () => new Date(),
  timerMs = 60000,
  autoStart = true
} = {}) {
  if (!db) throw new Error('createZhiyunAutoSync 需要数据库');
  if (!settingsStore) throw new Error('createZhiyunAutoSync 需要 settingsStore');
  if (!bindingService) throw new Error('createZhiyunAutoSync 需要 bindingService');
  if (!collector) throw new Error('createZhiyunAutoSync 需要 collector');

  let timer = null;
  let running = false;
  let stopped = false;
  let lastTickAt = '';

  function policy() {
    return sanitizePolicy(settingsStore.getAll().zhiyunAutoSync);
  }

  function getState(courseId) {
    return publicState(
      db.prepare('SELECT * FROM zhiyun_sync_state WHERE course_id = ?').get(String(courseId || ''))
    );
  }

  function listStates(courseIds = []) {
    const ids = (Array.isArray(courseIds) ? courseIds : []).map(String).filter(Boolean);
    const rows = ids.length
      ? db.prepare(`SELECT * FROM zhiyun_sync_state WHERE course_id IN (${ids.map(() => '?').join(',')}) ORDER BY updated_at DESC`).all(...ids)
      : db.prepare('SELECT * FROM zhiyun_sync_state ORDER BY updated_at DESC').all();
    return rows.map(publicState);
  }

  function setState(courseId, patch = {}) {
    const ts = nowIso(now);
    const existing = db.prepare('SELECT course_id FROM zhiyun_sync_state WHERE course_id = ?').get(String(courseId));
    if (!existing) {
      db.prepare(
        `INSERT INTO zhiyun_sync_state
         (course_id, status, binding_id, job_id, reason, attempts, last_checked_at, next_check_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        String(courseId),
        text(patch.status) || 'idle',
        text(patch.bindingId),
        text(patch.jobId),
        text(patch.reason),
        Number(patch.attempts) || 0,
        text(patch.lastCheckedAt),
        text(patch.nextCheckAt),
        ts
      );
      return getState(courseId);
    }
    const fields = [];
    const params = [];
    for (const [key, column] of [
      ['status', 'status'],
      ['bindingId', 'binding_id'],
      ['jobId', 'job_id'],
      ['reason', 'reason'],
      ['attempts', 'attempts'],
      ['lastCheckedAt', 'last_checked_at'],
      ['nextCheckAt', 'next_check_at']
    ]) {
      if (patch[key] === undefined) continue;
      fields.push(`${column} = ?`);
      params.push(key === 'attempts' ? Number(patch[key]) || 0 : text(patch[key]));
    }
    fields.push('updated_at = ?');
    params.push(ts, String(courseId));
    db.prepare(`UPDATE zhiyun_sync_state SET ${fields.join(', ')} WHERE course_id = ?`).run(...params);
    return getState(courseId);
  }

  function importedCourses(courseIds = []) {
    const ids = (Array.isArray(courseIds) ? courseIds : []).map(String).filter(Boolean);
    if (ids.length) {
      return db
        .prepare(
          `SELECT id, name, source_ids FROM courses
           WHERE is_demo = 0 AND source_ids LIKE '%yjsy%'
             AND id IN (${ids.map(() => '?').join(',')})`
        )
        .all(...ids);
    }
    return db
      .prepare("SELECT id, name, source_ids FROM courses WHERE is_demo = 0 AND source_ids LIKE '%yjsy%' ORDER BY name")
      .all();
  }

  function activeJob(courseId) {
    return db
      .prepare("SELECT * FROM collection_jobs WHERE course_id = ? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1")
      .get(String(courseId));
  }

  function reconcile() {
    const states = db.prepare("SELECT * FROM zhiyun_sync_state WHERE job_id <> ''").all();
    for (const state of states) {
      const job = db.prepare('SELECT * FROM collection_jobs WHERE id = ?').get(state.job_id);
      if (!job) {
        setState(state.course_id, {
          status: 'failed',
          reason: '采集任务不存在，等待下一次检查',
          jobId: '',
          nextCheckAt: plusMinutes(now, policy().intervalMinutes)
        });
        continue;
      }
      if (['queued', 'running'].includes(job.status)) {
        setState(state.course_id, {
          status: job.status === 'running' ? 'running' : 'queued',
          jobId: job.id,
          reason: '',
          lastCheckedAt: nowIso(now)
        });
        continue;
      }
      if (job.status === 'failed' && isAuthError(job.error)) {
        setState(state.course_id, {
          status: 'auth_required',
          jobId: '',
          reason: job.error || '需要重新登录',
          nextCheckAt: ''
        });
      } else if (job.status === 'failed') {
        const attempts = (Number(state.attempts) || 0) + 1;
        setState(state.course_id, {
          status: 'failed',
          jobId: '',
          reason: job.error || '采集失败',
          attempts,
          lastCheckedAt: nowIso(now),
          nextCheckAt: plusMinutes(now, Math.min(360, policy().intervalMinutes * 2 ** Math.min(attempts, 4)))
        });
      } else {
        setState(state.course_id, {
          status: job.status === 'partial' ? 'partial' : 'ready',
          jobId: '',
          reason: job.status === 'partial' ? (job.warnings || []).slice(0, 2).join('；') : '',
          attempts: 0,
          lastCheckedAt: nowIso(now),
          nextCheckAt: plusMinutes(now, policy().intervalMinutes)
        });
      }
    }
  }

  async function enqueueCourse(course, { force = false } = {}) {
    if (stopped) return;
    const current = getState(course.id);
    const active = activeJob(course.id);
    if (active) {
      setState(course.id, {
        status: active.status === 'running' ? 'running' : 'queued',
        jobId: active.id,
        reason: '',
        lastCheckedAt: nowIso(now)
      });
      return;
    }
    if (!force && current && current.nextCheckAt) {
      const next = Date.parse(current.nextCheckAt);
      if (Number.isFinite(next) && next > now().getTime()) return;
    }
    if (!force && current && current.status === 'auth_required') return;

    let binding = bindingService.getActiveBinding(course.id);
    if (!binding) {
      let discovery;
      try {
        discovery = await bindingService.discover(course.id);
      } catch (error) {
        if (isAuthError(error)) {
          setState(course.id, {
            status: 'auth_required',
            reason: errorMessage(error),
            nextCheckAt: ''
          });
        } else {
          const attempts = (Number(current && current.attempts) || 0) + 1;
          setState(course.id, {
            status: 'failed',
            reason: errorMessage(error),
            attempts,
            lastCheckedAt: nowIso(now),
            nextCheckAt: plusMinutes(now, Math.min(360, policy().intervalMinutes * 2 ** Math.min(attempts, 3)))
          });
        }
        return;
      }
      if (!discovery || !discovery.autoBindable || !discovery.candidates || !discovery.candidates.length) {
        const hasCandidates = Boolean(discovery && discovery.candidates && discovery.candidates.length);
        setState(course.id, {
          status: hasCandidates ? 'needs_binding' : 'needs_search',
          reason: hasCandidates ? '存在同名平行班，需要确认课堂' : '没有找到匹配的智云课堂',
          lastCheckedAt: nowIso(now),
          nextCheckAt: plusMinutes(now, 360)
        });
        return;
      }
      const top = discovery.candidates[0];
      try {
        const bound = bindingService.bind(course.id, {
          zhiyunCourseId: top.zhiyunCourseId,
          title: top.title,
          teacher: top.teacher,
          confidence: top.score,
          source: 'auto'
        });
        binding = bound.binding;
        setState(course.id, { bindingId: binding.id, reason: '已自动匹配课堂' });
      } catch (error) {
        setState(course.id, {
          status: 'failed',
          reason: errorMessage(error),
          nextCheckAt: plusMinutes(now, policy().intervalMinutes)
        });
        return;
      }
    }

    try {
      const result = await collector.startCollection(course.id, { mode: 'update' });
      if (!result || !result.ok) {
        setState(course.id, {
          status: 'needs_binding',
          bindingId: binding.id,
          reason: result && result.status === 'binding_required' ? '课堂绑定需要确认' : '暂时无法采集',
          lastCheckedAt: nowIso(now),
          nextCheckAt: plusMinutes(now, 360)
        });
        return;
      }
      setState(course.id, {
        status: 'queued',
        bindingId: binding.id,
        jobId: result.job && result.job.id ? result.job.id : '',
        reason: '',
        attempts: 0,
        lastCheckedAt: nowIso(now),
        nextCheckAt: ''
      });
    } catch (error) {
      if (isAuthError(error)) {
        setState(course.id, {
          status: 'auth_required',
          bindingId: binding.id,
          reason: errorMessage(error),
          nextCheckAt: ''
        });
      } else {
        const attempts = (Number(current && current.attempts) || 0) + 1;
        setState(course.id, {
          status: 'failed',
          bindingId: binding.id,
          reason: errorMessage(error),
          attempts,
          lastCheckedAt: nowIso(now),
          nextCheckAt: plusMinutes(now, Math.min(360, policy().intervalMinutes * 2 ** Math.min(attempts, 3)))
        });
      }
    }
  }

  async function runOnce({ force = false, courseIds = [] } = {}) {
    if (stopped || running) return getStatus();
    running = true;
    try {
      reconcile();
      const currentPolicy = policy();
      if (!currentPolicy.enabled && !force) return getStatus();
      if (inQuietHours(currentPolicy, now) && !force) return getStatus();
      const courses = importedCourses(courseIds);
      for (const course of courses) {
        if (stopped) break;
        await enqueueCourse(course, { force });
      }
      reconcile();
      lastTickAt = nowIso(now);
      return getStatus();
    } finally {
      running = false;
    }
  }

  function onCoursesImported(courseIds = []) {
    const ids = (Array.isArray(courseIds) ? courseIds : []).map(String).filter(Boolean);
    if (stopped) return;
    if (!policy().enabled) {
      for (const id of ids) setState(id, { status: 'disabled', reason: '后台自动采集已关闭', nextCheckAt: '' });
      return;
    }
    for (const id of ids) setState(id, { status: 'pending', nextCheckAt: nowIso(now) });
    setImmediate(() => {
      if (stopped) return;
      runOnce({ force: true, courseIds: ids }).catch(() => {
        /* 单次后台失败已写入 state，不阻塞导入 */
      });
    });
  }

  function wake(courseId = '') {
    if (stopped) return;
    if (!policy().enabled) return;
    const ids = courseId ? [courseId] : importedCourses().map((course) => course.id);
    for (const id of ids) {
      const state = getState(id);
      if (!state) continue;
      if (state.status === 'auth_required') setState(id, { status: 'pending', reason: '' });
      setState(id, { nextCheckAt: nowIso(now) });
    }
    setImmediate(() => {
      if (stopped) return;
      runOnce({ force: true, courseIds: courseId ? [courseId] : [] }).catch(() => {});
    });
  }

  function noteManualJob(courseId, jobId) {
    if (!courseId || !jobId) return;
    setState(courseId, {
      status: 'queued',
      jobId,
      reason: '',
      lastCheckedAt: nowIso(now),
      nextCheckAt: ''
    });
  }

  function getStatus(courseIds = []) {
    return {
      policy: policy(),
      running,
      lastTickAt,
      states: listStates(courseIds)
    };
  }

  function start() {
    if (timer || stopped || !autoStart) return;
    timer = setInterval(() => {
      runOnce().catch(() => {});
    }, Math.max(15000, Number(timerMs) || 60000));
    if (typeof timer.unref === 'function') timer.unref();
    runOnce().catch(() => {});
  }

  function stop() {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    start,
    stop,
    runOnce,
    onCoursesImported,
    wake,
    noteManualJob,
    getStatus,
    getState,
    policy,
    _private: { sanitizePolicy, inQuietHours }
  };
}

export default { createZhiyunAutoSync };
