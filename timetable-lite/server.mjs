/**
 * Standalone ZJU Graduate Timetable Importer (`timetable-lite/server.mjs`).
 *
 * Focused single-purpose mini web app:
 *   1. Input ZJU unified-auth student ID + password
 *   2. Choose import mode:
 *        - `fast`     : pure structured data from `yjsy` (zero regex, zero LLM)
 *        - `advanced` : structured data + built-in LLM calibration using official
 *                       teaching calendar (`getJxrlByXnxq`) and official course
 *                       remarks (`py/pyKcbj/queryById` -> `bz`)
 *   3. Render complete week timetable, course/calibration details, and `.ics` export.
 */

import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { CookieJar, redactSecrets } from '../server/zju/http-client.mjs';
import { loginZjuam } from '../server/zju/zjuam.mjs';
import {
  ZJU_PERIOD_TIMES,
  ENGINEER_EVENING_PERIOD_TIMES,
  authenticateYjsy,
  fetchYjsyCalendar,
  fetchYjsyTimetable
} from '../server/zju/yjsy.mjs';
import { reconcileCourseListWithLlm } from '../server/llm/schedule-reconciler.mjs';
import { exportScheduleToIcs } from '../server/exporters/ics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(__dirname, 'web');
const BODY_LIMIT = 2 * 1024 * 1024;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
});

export function parseEnvFile(filePath) {
  if (!filePath || !existsSync(filePath)) return {};
  try {
    const content = readFileSync(filePath, 'utf8');
    const out = {};
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      let val = line.slice(idx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key) out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

export function resolveBuiltinLlmModel({
  env = process.env,
  envFiles = [
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.data/assistant.env')
  ]
} = {}) {
  const merged = {};
  for (const file of envFiles) {
    Object.assign(merged, parseEnvFile(file));
  }
  for (const [k, v] of Object.entries(env || {})) {
    if (v !== undefined && v !== '') merged[k] = v;
  }

  const apiKey = String(
    merged.ZSC_LLM_API_KEY ||
      merged.DEEPSEEK_API_KEY ||
      merged.OPENAI_API_KEY ||
      ''
  ).trim();
  if (!apiKey) return null;

  const baseUrl = String(
    merged.ZSC_LLM_BASE_URL ||
      merged.DEEPSEEK_BASE_URL ||
      merged.OPENAI_BASE_URL ||
      'https://api.deepseek.com'
  ).trim();
  const model = String(
    merged.ZSC_LLM_MODEL ||
      merged.DEEPSEEK_MODEL ||
      merged.OPENAI_MODEL ||
      'deepseek-chat'
  ).trim();
  const protocol = String(merged.ZSC_LLM_PROTOCOL || 'openai').trim();

  return {
    id: 'builtin-default',
    name: model,
    protocol: protocol === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl,
    apiKey,
    model
  };
}

export function buildBellProfile(courses = []) {
  const isEngineer = (Array.isArray(courses) ? courses : []).some((c) => {
    const scope = `${c?.campus || ''} ${c?.location || ''} ${c?.meta?.schedulingDept || ''}`;
    return scope.includes('工程师学院');
  });

  const periods = [];
  for (let n = 1; n <= 14; n += 1) {
    const slot =
      isEngineer && ENGINEER_EVENING_PERIOD_TIMES[n]
        ? ENGINEER_EVENING_PERIOD_TIMES[n]
        : ZJU_PERIOD_TIMES[n];
    periods.push({ n, start: slot.start, end: slot.end });
  }

  return {
    profileId: isEngineer ? 'engineer' : 'standard',
    isEngineerCampus: isEngineer,
    profileLabel: isEngineer
      ? '工程师学院官方作息（1–14 节 · 晚间 18:00–21:15）'
      : '浙大标准作息（1–14 节 · 晚间 18:50–22:05）',
    periods
  };
}

function defaultAcademicYear(now = new Date()) {
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  return month >= 8 ? year : year - 1;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > BODY_LIMIT) {
      throw Object.assign(new Error('请求体过大'), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('JSON 顶层必须是对象');
    }
    return parsed;
  } catch {
    throw Object.assign(new Error('无效的 JSON 请求体'), { status: 400 });
  }
}

function resolveStaticFile(webDir, pathname) {
  let decoded = '/';
  try {
    decoded = decodeURIComponent(pathname || '/');
  } catch {
    return null;
  }
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  if (!rel || rel.split('/').some((seg) => !seg || seg === '..' || seg.startsWith('.'))) {
    return null;
  }
  const full = path.resolve(webDir, rel);
  const rootWithSep = webDir.endsWith(path.sep) ? webDir : webDir + path.sep;
  if (full !== webDir && !full.startsWith(rootWithSep)) return null;
  return full;
}

function buildStandaloneIcs({ courses = [], termStartDate = '', calendarName = '浙大研究生课表' } = {}) {
  const memDb = new DatabaseSync(':memory:');
  try {
    memDb.exec(`
      CREATE TABLE courses (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        teacher TEXT DEFAULT '',
        semester TEXT DEFAULT '',
        location TEXT DEFAULT '',
        schedule_json TEXT DEFAULT '[]'
      );
      CREATE TABLE lessons (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        index_num INTEGER DEFAULT 1,
        title TEXT DEFAULT '',
        date TEXT DEFAULT '',
        start_time TEXT DEFAULT '',
        end_time TEXT DEFAULT '',
        location TEXT DEFAULT '',
        lecturer TEXT DEFAULT '',
        replay_url TEXT DEFAULT '',
        summary TEXT DEFAULT ''
      );
      CREATE TABLE assignments (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        due_date TEXT DEFAULT '',
        due_time TEXT DEFAULT '',
        due_text TEXT DEFAULT '',
        submit_method TEXT DEFAULT '',
        completed INTEGER DEFAULT 0
      );
    `);

    const insert = memDb.prepare(
      'INSERT INTO courses(id, name, teacher, semester, location, schedule_json) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const c of Array.isArray(courses) ? courses : []) {
      if (!c || typeof c !== 'object') continue;
      const id = String(c.id || c.sourceId || randomUUID());
      const schedule = Array.isArray(c.schedule) ? c.schedule : [];
      insert.run(
        id,
        String(c.name || '未命名课程'),
        String(c.teacher || ''),
        String(c.semester || ''),
        String(c.location || ''),
        JSON.stringify(schedule)
      );
    }

    const termStartDates = /^\d{4}-\d{2}-\d{2}$/.test(String(termStartDate || '').trim())
      ? { '*': String(termStartDate).trim() }
      : {};

    return exportScheduleToIcs(memDb, {
      includeAssignments: false,
      termStartDates,
      calendarName: String(calendarName || '浙大研究生课表')
    });
  } finally {
    try {
      memDb.close();
    } catch {
      /* ignore */
    }
  }
}

export function createTimetableLiteApp({
  fetchImpl = fetch,
  builtinModel = undefined,
  webDir = WEB_DIR
} = {}) {
  const resolvedModel =
    builtinModel === undefined ? resolveBuiltinLlmModel() : builtinModel;

  // Ephemeral CookieJar store only for pending ZJUAM CAPTCHA challenges (never stores passwords).
  const challengeJars = new Map();

  function cleanupChallenges() {
    const now = Date.now();
    for (const [key, entry] of challengeJars.entries()) {
      if (now - entry.createdAt > CHALLENGE_TTL_MS) challengeJars.delete(key);
    }
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (url.pathname.startsWith('/api/')) {
        if ((method === 'POST' || method === 'PUT' || method === 'DELETE') && !isSameOrigin(req)) {
          sendJson(res, 403, { ok: false, error: '拒绝跨站写请求' });
          return;
        }

        if (method === 'GET' && url.pathname === '/api/config') {
          sendJson(res, 200, {
            ok: true,
            advancedAvailable: Boolean(resolvedModel),
            modelName: resolvedModel ? resolvedModel.name : '',
            defaultAcademicYear: defaultAcademicYear()
          });
          return;
        }

        if (method === 'POST' && url.pathname === '/api/timetable/import') {
          cleanupChallenges();
          const body = await readJsonBody(req);
          const username = String(body.username || '').trim();
          const password = String(body.password || '');
          const mode = body.mode === 'advanced' ? 'advanced' : 'fast';
          const academicYear = Number(body.academicYear) || defaultAcademicYear();
          const authcode = String(body.authcode || '').trim();
          const execution = String(body.execution || '').trim();
          const challengeToken = String(body.challengeToken || '').trim();

          if (!username || !password) {
            sendJson(res, 400, { ok: false, error: '请输入统一身份认证学号和密码。' });
            return;
          }

          if (mode === 'advanced' && !resolvedModel) {
            sendJson(res, 503, {
              ok: false,
              error: '服务端尚未配置内置模型密钥，请先切换为「快速模式」或配置服务端模型环境变量。'
            });
            return;
          }

          let jar = null;
          if (challengeToken && challengeJars.has(challengeToken)) {
            jar = challengeJars.get(challengeToken).jar;
            challengeJars.delete(challengeToken);
          } else {
            jar = new CookieJar();
          }

          const login = await loginZjuam(jar, {
            username,
            password,
            ...(authcode ? { authcode } : {}),
            ...(execution ? { execution } : {}),
            fetchImpl
          });

          if (!login.ok) {
            if (login.status === 'challenge_required') {
              const nextToken = randomUUID();
              challengeJars.set(nextToken, { jar, createdAt: Date.now() });
              sendJson(res, 200, {
                ok: false,
                status: 'challenge_required',
                challengeToken: nextToken,
                challengeType: login.challengeType || 'captcha',
                captchaImageBase64: login.captchaImageBase64 || '',
                execution: login.execution || '',
                message: login.message || '统一身份认证需要输入图形验证码。'
              });
              return;
            }
            sendJson(res, 401, {
              ok: false,
              status: login.status || 'auth_failed',
              error: redactSecrets(login.message || '统一身份认证登录失败，请检查学号或密码。')
            });
            return;
          }

          const yjsyAuth = await authenticateYjsy(jar, { fetchImpl });
          if (!yjsyAuth.ok) {
            sendJson(res, 502, {
              ok: false,
              error: redactSecrets(yjsyAuth.message || '研究生教务系统登录失败。')
            });
            return;
          }

          const [calendar, rawCourses] = await Promise.all([
            fetchYjsyCalendar(jar, {
              academicYear,
              token: yjsyAuth.token,
              fetchImpl
            }).catch(() => null),
            fetchYjsyTimetable(jar, {
              academicYear,
              token: yjsyAuth.token,
              fetchImpl
            })
          ]);

          const calendarTerm =
            calendar?.currentTerm ||
            (Array.isArray(calendar?.terms) ? calendar.terms[calendar.terms.length - 1] : null) ||
            null;
          const bellProfile = buildBellProfile(rawCourses);

          let proposalById = new Map();
          let usedModel = null;
          let reconcileWarning = '';

          if (mode === 'advanced') {
            try {
              const rec = await reconcileCourseListWithLlm({
                courses: rawCourses,
                model: resolvedModel,
                academicCalendar: calendar,
                fetchImpl
              });
              usedModel = rec.model || { name: resolvedModel.name, model: resolvedModel.model };
              proposalById = new Map((rec.proposals || []).map((p) => [p.courseId, p]));
            } catch (err) {
              reconcileWarning = `高级模式模型校准未完成（已回退展示教务原始结构化数据）：${redactSecrets(
                err?.message || String(err)
              )}`;
            }
          }

          const courses = rawCourses.map((c) => {
            const id = String(c.sourceId || c.code || c.name);
            const remark = String(c.rules?.notes || '').trim();
            const rawSchedule = Array.isArray(c.schedule) ? c.schedule : [];
            const prop = proposalById.get(id) || null;
            const calibrated = Boolean(prop && prop.changed);
            return {
              id,
              code: c.code || '',
              name: c.name || id,
              teacher: c.teacher || '',
              semester: c.semester || '',
              campus: c.campus || '',
              location: c.location || '',
              meta: c.meta || {},
              remark,
              rawSchedule,
              calibratedSchedule: prop ? prop.proposedSchedule : rawSchedule,
              useCalibrated: mode === 'advanced' && calibrated,
              calibration: prop
                ? {
                    changed: Boolean(prop.changed),
                    reason: prop.reason || '',
                    evidence: prop.evidence || remark,
                    warnings: Array.isArray(prop.warnings) ? prop.warnings : []
                  }
                : null
            };
          });

          const calibratedCourses = courses.filter((c) => c.calibration?.changed).length;
          const unscheduledCourses = courses.filter((c) => !c.rawSchedule.length && !c.calibratedSchedule.length).length;
          const warningCourses = courses.filter(
            (c) =>
              (c.calibration?.warnings && c.calibration.warnings.length > 0) ||
              c.meta?.scheduleStatus === '学院通知'
          ).length;

          sendJson(res, 200, {
            ok: true,
            mode,
            fetchedAt: new Date().toISOString(),
            academicYear,
            calendarTerm,
            bellProfile,
            model: usedModel,
            warning: reconcileWarning,
            summary: {
              totalCourses: courses.length,
              scheduledCourses: courses.length - unscheduledCourses,
              unscheduledCourses,
              remarkCourses: courses.filter((c) => Boolean(c.remark)).length,
              calibratedCourses,
              warningCourses
            },
            courses
          });
          return;
        }

        if (method === 'POST' && url.pathname === '/api/timetable/ics') {
          const body = await readJsonBody(req);
          const ics = buildStandaloneIcs({
            courses: body.courses || [],
            termStartDate: body.termStartDate || '',
            calendarName: body.calendarName || '浙大研究生课表'
          });
          res.writeHead(200, {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': 'attachment; filename="zju-timetable.ics"',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Length': Buffer.byteLength(ics)
          });
          res.end(ics);
          return;
        }

        sendJson(res, 404, { ok: false, error: '接口不存在' });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: '不支持的请求方法' });
        return;
      }

      const filePath = resolveStaticFile(webDir, url.pathname);
      if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const body = readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': body.length
      });
      if (method === 'HEAD') res.end();
      else res.end(body);
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, {
        ok: false,
        error: redactSecrets(err?.message || '服务器内部错误')
      });
    }
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 4176;
  const app = createTimetableLiteApp();
  const server = http.createServer(app);
  server.listen(port, host, () => {
    const model = resolveBuiltinLlmModel();
    console.log(
      `ZJU Timetable Lite running at http://${host}:${port} (advanced LLM: ${
        model ? model.model : 'not configured'
      })`
    );
  });
}
