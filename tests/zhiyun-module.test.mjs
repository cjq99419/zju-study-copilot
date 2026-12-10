import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createAppApi } from '../server/api.mjs';
import { openDatabase } from '../server/db.mjs';
import { createZhiyunCollector } from '../server/zju/zhiyun-collector.mjs';

const FAKE_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyMjUwMDAwMSJ9.abc123signature';

const LECTURE_SEEDS = [
  { subId: 'zs1', title: '第1讲 导论', date: '2026-09-22', start: '13:25', end: '16:00' },
  { subId: 'zs2', title: '第2讲 范围管理', date: '2026-09-29', start: '13:25', end: '16:00' },
  { subId: 'zs3', title: '第3讲 进度管理', date: '2026-10-13', start: '13:25', end: '16:00' },
  { subId: 'zs4', title: '第4讲 成本管理', date: '2026-10-20', start: '13:25', end: '16:00' },
  { subId: 'zs5', title: '第5讲 风险管理', date: '2026-11-03', start: '13:25', end: '16:00' }
];

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function makeMockFetch(state) {
  const llmCalls = [];
  async function fetchImpl(input, init = {}) {
    const url = String(input);
    if (url.includes('/index.php')) {
      const headers = new Headers();
      headers.append('set-cookie', `_token=${FAKE_JWT.replace(/\./g, '%2E')}; Path=/; Domain=.zju.edu.cn`);
      headers.append('set-cookie', 'tenant_code=112; Path=/');
      return new Response('ok', { status: 200, headers });
    }
    if (url.includes('/userapi/v1/infosimple')) {
      return jsonResponse({ data: { account: '22500001', userId: 'mock-user' } });
    }
    if (url.includes('/get-my-course-month')) {
      return jsonResponse(state.monthPayload);
    }
    if (url.includes('/get-course-detail')) {
      const courseId = new URL(url).searchParams.get('course_id') || '';
      const detail = state.details[courseId] || [];
      return jsonResponse({
        data: {
          sub_list: detail.map((lecture) => ({
            sub_id: lecture.subId,
            sub_title: lecture.title,
            course_begin: `${lecture.date} ${lecture.start}:00`,
            course_over: `${lecture.date} ${lecture.end}:00`,
            lecturer_name: lecture.lecturer || '林教授',
            room_name: lecture.room || '教九-305'
          }))
        }
      });
    }
    if (url.includes('/search-ppt')) {
      state.pptCalls = (state.pptCalls || 0) + 1;
      const subId = new URL(url).searchParams.get('sub_id') || '';
      if (state.noPpt.has(subId)) return jsonResponse({ list: [] });
      return jsonResponse({
        list: [
          {
            id: `f-${subId}-1`,
            created_sec: 0,
            content: { pptimgurl: `https://img.mock/${subId}-1.png`, pptthumb: '' }
          },
          {
            id: `f-${subId}-2`,
            created_sec: 300,
            content: { pptimgurl: `https://img.mock/${subId}-2.png`, pptthumb: '' }
          }
        ]
      });
    }
    if (url.includes('/search-trans-result')) {
      state.asrCalls = (state.asrCalls || 0) + 1;
      const subId = new URL(url).searchParams.get('sub_id') || '';
      if (state.noAsr.has(subId)) return new Response('', { status: 500 });
      return jsonResponse({
        list: [
          {
            all_content: [
              { bg: 10, ed: 80, onebest: `${subId} 老师强调项目管理不是只画甘特图。` },
              { bg: 310, ed: 380, onebest: `${subId} 这一页是考试重点：范围基准。` }
            ]
          }
        ]
      });
    }
    if (url.includes('api.mock-llm.local')) {
      const body = init.body ? JSON.parse(init.body) : {};
      llmCalls.push(body);
      const analysis = {
        summary: '本讲围绕项目管理的基本框架展开。',
        keyTakeaways: ['范围基准是考试重点'],
        notesByStyle: {
          detailed: '## 逐页精讲\n- 项目管理不是只画甘特图。',
          exam: '考点：范围基准。',
          outline: '1. 项目管理框架'
        },
        slideNotes: [
          {
            page: 1,
            title: '导论',
            pptBullets: ['项目管理'],
            teacherNote: '老师强调项目管理不是只画甘特图。',
            tags: ['重点'],
            timestampSec: 10
          },
          {
            page: 2,
            title: '范围基准',
            pptBullets: ['范围基准'],
            teacherNote: '这一页是考试重点。',
            tags: ['考点'],
            timestampSec: 310
          }
        ],
        extractedAssignments: [],
        ruleAlerts: [],
        warnings: []
      };
      return jsonResponse({
        id: 'mock-completion',
        choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(analysis) } }]
      });
    }
    if (url.includes('api.mock-llm.local')) {
      return jsonResponse({ error: 'unreachable' }, 500);
    }
    throw new Error(`unexpected fetch: ${url}`);
  }
  return { fetchImpl, llmCalls };
}

function buildMonthPayload() {
  const make = (courseId, teacher, code, room, titlePrefix) => ({
    course: LECTURE_SEEDS.map((lecture) => ({
      course_id: courseId,
      title: '工程管理导论',
      course_code: code,
      teachers: [{ realname: teacher }],
      term_name: '2026-2027 秋冬',
      room_name: room,
      sub_id: lecture.subId,
      sub_title: `${titlePrefix}${lecture.title}`,
      course_begin: `${lecture.date} ${lecture.start}:00`,
      course_over: `${lecture.date} ${lecture.end}:00`,
      lecturer_name: teacher
    }))
  });
  return {
    list: [
      {
        course: [
          ...make('zc-lin', '林教授', 'GM101', '教九-305', '').course,
          ...make('zc-zhou', '周教授', 'GM102', '工教二101', '平行班·').course
        ]
      }
    ]
  };
}

function buildDetails() {
  const make = (prefix) =>
    LECTURE_SEEDS.map((lecture) => ({
      ...lecture,
      title: `${prefix}${lecture.title}`,
      lecturer: prefix ? '周教授' : '林教授',
      room: prefix ? '工教二101' : '教九-305'
    }));
  return {
    'zc-lin': make(''),
    'zc-zhou': make('平行班·')
  };
}

async function startApp() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-zhiyun-test-'));
  const state = {
    monthPayload: buildMonthPayload(),
    details: buildDetails(),
    noPpt: new Set(),
    noAsr: new Set(),
    pptCalls: 0,
    asrCalls: 0
  };
  const { fetchImpl, llmCalls } = makeMockFetch(state);
  const api = createAppApi({
    dataDir: dir,
    fetchImpl,
    timetableBuiltinModel: {
      id: 'mock-llm',
      name: 'mock-llm',
      protocol: 'openai',
      baseUrl: 'https://api.mock-llm.local/v1',
      apiKey: 'sk-never-leak-zhiyun',
      model: 'mock-chat'
    }
  });
  api.vault.setCredentials({ username: '22500001', password: 'mock-password' });
  api.vault.setCookies([
    { name: 'iPlanetDirectoryPro', value: 'mock-session', domain: 'zjuam.zju.edu.cn', path: '/', hostOnly: true }
  ]);

  const server = http.createServer((req, res) => {
    api.handle(req, res).catch((error) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: String(error?.message || error) }));
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = async (pathname, { method = 'GET', body } = {}) => {
    const init = { method, headers: {} };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.headers.origin = base;
      init.body = JSON.stringify(body);
    }
    const response = await fetch(base + pathname, init);
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, text, json };
  };
  return {
    dir,
    api,
    state,
    llmCalls,
    request,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      try {
        api.close();
      } catch {
        /* ignore */
      }
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

async function createCourse(app, fields = {}) {
  const response = await app.request('/api/courses', {
    method: 'POST',
    body: {
      name: '工程管理导论',
      code: 'GM101',
      teacher: '林教授',
      semester: '2026-2027 秋冬',
      location: '教九-305',
      schedule: [
        {
          dayOfWeek: 2,
          startPeriod: 6,
          endPeriod: 9,
          startTime: '13:25',
          endTime: '16:00',
          weeks: Array.from({ length: 16 }, (_, index) => index + 1),
          room: '教九-305'
        }
      ],
      ...fields
    }
  });
  assert.equal(response.status, 200);
  return response.json.course;
}

async function waitJob(app, jobId, timeoutMs = 15000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    const response = await app.request(`/api/zhiyun/jobs/${encodeURIComponent(jobId)}`);
    assert.equal(response.status, 200);
    last = response.json;
    if (['success', 'partial', 'failed'].includes(last.job.status)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job timeout: ${JSON.stringify(last)}`);
}

describe('智云课堂绑定与单课采集（A1–A9 offline）', () => {
  it('发现平行班、手动绑定正确课堂且不改课表', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app);
      const before = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      const discovery = await app.request('/api/zhiyun/discover', {
        method: 'POST',
        body: { courseId: course.id }
      });
      assert.equal(discovery.status, 200);
      assert.equal(discovery.json.candidates.length, 2);
      const lin = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-lin');
      const zhou = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-zhou');
      assert.ok(lin);
      assert.ok(zhou);
      assert.ok(lin.score > zhou.score);
      assert.equal(discovery.json.autoBindable, true);
      assert.equal(zhou.teacherConflict, true);

      const bound = await app.request('/api/zhiyun/bind', {
        method: 'POST',
        body: {
          courseId: course.id,
          zhiyunCourseId: 'zc-lin',
          title: lin.title,
          teacher: lin.teacher,
          confidence: lin.score
        }
      });
      assert.equal(bound.status, 200);
      assert.equal(bound.json.binding.zhiyunCourseId, 'zc-lin');
      const active = await app.request(`/api/zhiyun/jobs?courseId=${encodeURIComponent(course.id)}`);
      assert.equal(active.status, 200);
      assert.equal(active.json.bindings[0].zhiyunCourseId, 'zc-lin');

      const after = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.deepEqual(after.json.course.schedule, before.json.course.schedule);
      assert.equal(after.json.course.name, before.json.course.name);
      assert.equal(after.json.lessons.length, 0);
    } finally {
      await app.close();
    }
  });

  it('同教师同教室但只有精确课节吻合的候选，自动绑定不再弹窗', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app);
      const makeCourse = (id, prefix, start, end) => ({
        course_id: id,
        title: '工程管理导论',
        course_code: 'GM101',
        teachers: [{ realname: '林教授' }],
        term_name: '2026-2027 秋冬',
        room_name: '教九-305',
        sub_id: `${id}-lesson`,
        sub_title: `${prefix}第1讲`,
        course_begin: `2026-09-22 ${start}:00`,
        course_over: `2026-09-22 ${end}:00`,
        lecturer_name: '林教授'
      });
      app.state.monthPayload = {
        list: [{ course: [
          makeCourse('zc-exact', '精确·', '13:25', '16:00'),
          makeCourse('zc-day', '星期·', '08:00', '11:35')
        ] }]
      };
      app.state.details = {
        'zc-exact': LECTURE_SEEDS.map((lecture) => ({
          ...lecture,
          title: `精确·${lecture.title}`,
          start: '13:25',
          end: '16:00',
          lecturer: '林教授',
          room: '教九-305'
        })),
        'zc-day': LECTURE_SEEDS.map((lecture) => ({
          ...lecture,
          title: `星期·${lecture.title}`,
          start: '08:00',
          end: '11:35',
          lecturer: '林教授',
          room: '教九-305'
        }))
      };
      const discovery = await app.request('/api/zhiyun/discover', {
        method: 'POST',
        body: { courseId: course.id }
      });
      assert.equal(discovery.status, 200);
      assert.equal(discovery.json.candidates.length, 2);
      const exact = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-exact');
      const day = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-day');
      assert.equal(exact.timePrecision, 'exact');
      assert.equal(day.timePrecision, 'day');
      assert.equal(discovery.json.autoBindable, true);

      const collect = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      assert.equal(collect.json.autoBound, true);
      assert.equal(collect.json.binding.zhiyunCourseId, 'zc-exact');
      const done = await waitJob(app, collect.json.job.id);
      assert.equal(done.job.status, 'success');
      const detail = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.ok(detail.json.lessons.length > 0);
      assert.ok(detail.json.lessons.every((item) => item.zhiyunCourseId === 'zc-exact'));
      assert.ok(detail.json.lessons.every((item) => !item.title.includes('星期·')));
    } finally {
      await app.close();
    }
  });

  it('同教师同课节但只有教室吻合的候选，自动绑定不再弹窗', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app);
      const makeCourse = (id, room) => ({
        course_id: id,
        title: '工程管理导论',
        course_code: 'GM101',
        teachers: [{ realname: '林教授' }],
        term_name: '2026-2027 秋冬',
        room_name: room,
        sub_id: `${id}-lesson`,
        sub_title: `${id} 第1讲`,
        course_begin: '2026-09-22 13:25:00',
        course_over: '2026-09-22 16:00:00',
        lecturer_name: '林教授'
      });
      app.state.monthPayload = {
        list: [{ course: [
          makeCourse('zc-room', '教九-305'),
          makeCourse('zc-other-room', '工教二101')
        ] }]
      };
      app.state.details = {
        'zc-room': LECTURE_SEEDS.map((lecture) => ({ ...lecture, lecturer: '林教授', room: '教九-305' })),
        'zc-other-room': LECTURE_SEEDS.map((lecture) => ({ ...lecture, lecturer: '林教授', room: '工教二101' }))
      };
      const discovery = await app.request('/api/zhiyun/discover', {
        method: 'POST',
        body: { courseId: course.id }
      });
      assert.equal(discovery.status, 200);
      const room = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-room');
      const other = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-other-room');
      assert.equal(room.roomMatch, true);
      assert.equal(other.roomMatch, false);
      assert.equal(discovery.json.autoBindable, true);
      const collect = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      assert.equal(collect.json.autoBound, true);
      assert.equal(collect.json.binding.zhiyunCourseId, 'zc-room');
    } finally {
      await app.close();
    }
  });

  it('只有一个候选且学期写作秋/秋冬时直接自动绑定，不弹窗', async () => {
    const app = await startApp();
    try {
      assert.equal(app.api.zhiyunBinding._private.sameSemester('2026-2027 秋', '2026-2027 秋冬'), true);
      assert.equal(app.api.zhiyunBinding._private.sameSemester('2026-2027 春', '2026-2027 春夏'), true);
      assert.equal(app.api.zhiyunBinding._private.sameSemester('2026-2027 秋', '2027-2028 秋冬'), false);
      const course = await createCourse(app, { semester: '2026-2027 秋冬' });
      app.state.monthPayload = {
        list: [{ course: [{
          course_id: 'zc-only',
          title: '工程管理导论',
          course_code: 'GM101',
          teachers: [{ realname: '林教授' }],
          term_name: '2026-2027 秋',
          room_name: '教九-305',
          sub_id: 'zc-only-lesson',
          sub_title: '唯一候选·第1讲',
          course_begin: '2026-09-22 13:25:00',
          course_over: '2026-09-22 16:00:00',
          lecturer_name: '林教授'
        }] }]
      };
      app.state.details = {
        'zc-only': LECTURE_SEEDS.map((lecture) => ({
          ...lecture,
          title: `唯一候选·${lecture.title}`,
          start: '13:25',
          end: '16:00',
          lecturer: '林教授',
          room: '教九-305'
        }))
      };
      const discovery = await app.request('/api/zhiyun/discover', {
        method: 'POST',
        body: { courseId: course.id }
      });
      assert.equal(discovery.status, 200);
      assert.equal(discovery.json.candidates.length, 1);
      assert.equal(discovery.json.candidates[0].semesterConflict, false);
      assert.equal(discovery.json.autoBindable, true);
      const collect = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      assert.equal(collect.status, 200);
      assert.equal(collect.json.autoBound, true);
      assert.equal(collect.json.binding.zhiyunCourseId, 'zc-only');
    } finally {
      await app.close();
    }
  });

  it('同名同教师同代码的平行班同分时返回候选，不自动绑定', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app);
      app.state.monthPayload.list[0].course.push(
        ...LECTURE_SEEDS.map((lecture) => ({
          course_id: 'zc-lin-2',
          title: '工程管理导论',
          course_code: 'GM101',
          teachers: [{ realname: '林教授' }],
          term_name: '2026-2027 秋冬',
          room_name: '教九-305',
          sub_id: lecture.subId,
          sub_title: `平行班二·${lecture.title}`,
          course_begin: `${lecture.date} ${lecture.start}:00`,
          course_over: `${lecture.date} ${lecture.end}:00`,
          lecturer_name: '林教授'
        }))
      );
      app.state.details['zc-lin-2'] = LECTURE_SEEDS.map((lecture) => ({
        ...lecture,
        title: `平行班二·${lecture.title}`,
        lecturer: '林教授',
        room: '教九-305'
      }));
      const discovery = await app.request('/api/zhiyun/discover', {
        method: 'POST',
        body: { courseId: course.id }
      });
      assert.equal(discovery.status, 200);
      assert.equal(discovery.json.autoBindable, false);
      assert.equal(discovery.json.candidates.filter((item) => item.zhiyunCourseId.startsWith('zc-lin')).length, 2);
      assert.equal(discovery.json.candidates[0].score, discovery.json.candidates[1].score);
      const selected = discovery.json.candidates.find((item) => item.zhiyunCourseId === 'zc-lin-2');
      const bound = await app.request('/api/zhiyun/bind', {
        method: 'POST',
        body: {
          courseId: course.id,
          zhiyunCourseId: selected.zhiyunCourseId,
          title: selected.title,
          teacher: selected.teacher,
          confidence: selected.score
        }
      });
      assert.equal(bound.status, 200);
      assert.equal(bound.json.binding.zhiyunCourseId, 'zc-lin-2');
      const after = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.equal(after.json.lessons.length, 0);
      assert.equal(after.json.course.name, '工程管理导论');
    } finally {
      await app.close();
    }
  });

  it('自动绑定、增量采集 5 讲、结构化落库、引用、搜索、批注与导出', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app);
      const collect = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      assert.equal(collect.status, 200);
      assert.equal(collect.json.ok, true);
      assert.equal(collect.json.autoBound, true);
      assert.equal(collect.json.binding.zhiyunCourseId, 'zc-lin');
      const done = await waitJob(app, collect.json.job.id);
      assert.equal(done.job.status, 'success');
      assert.equal(done.job.done, 5);

      const detail = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.equal(detail.json.lessons.length, 5);
      assert.equal(detail.json.course.name, '工程管理导论');
      assert.ok(detail.json.lessons.every((item) => item.zhiyunCourseId === 'zc-lin'));
      assert.ok(detail.json.lessons.every((item) => !String(item.title).includes('平行班')));
      const allCourses = await app.request('/api/courses');
      assert.equal(allCourses.json.courses.length, 1);
      const lesson = detail.json.lessons.find((item) => item.zhiyunSubId === 'zs2');
      assert.ok(lesson);
      assert.equal(lesson.slides.length, 2);
      assert.ok(lesson.asr.length >= 2);
      assert.equal(lesson.evidenceStatus, 'ready');
      assert.equal(lesson.noteStatus, 'none');
      assert.ok(lesson.slides[0].keyScore > 0);
      assert.equal(lesson.slides[0].aiNote, '');
      assert.ok(lesson.notes.evidence.requirements.length >= 1);
      assert.ok(lesson.notes.evidence.keyPages.length >= 1);
      assert.equal(app.llmCalls.length, 0);
      assert.match(lesson.asr[0].citationId, /^asr:/);
      assert.equal(lesson.asr[0].page, 1);

      const realign = await app.request(`/api/lessons/${encodeURIComponent(lesson.id)}/align`, {
        method: 'POST',
        body: {}
      });
      assert.equal(realign.status, 200);
      assert.equal(realign.json.lesson.noteStatus, 'ready');
      assert.ok(realign.json.lesson.notes.evidence.requirements.length >= 1);

      const evidence = await app.request(
        `/api/copilot/evidence/${encodeURIComponent(lesson.asr[0].citationId)}`
      );
      assert.equal(evidence.status, 200);
      assert.equal(evidence.json.evidence.page, 1);
      assert.equal(evidence.json.evidence.timestampSec, 10);
      assert.equal(evidence.json.evidence.source, 'zhiyun');

      const search = await app.request(
        `/api/zhiyun/search?courseId=${encodeURIComponent(course.id)}&q=${encodeURIComponent('范围基准')}`
      );
      assert.equal(search.status, 200);
      assert.ok(search.json.results.length >= 1);

      const annotation = await app.request(`/api/lessons/${encodeURIComponent(lesson.id)}/annotations`, {
        method: 'POST',
        body: { page: 2, text: '我的复习批注：范围基准要背下来。' }
      });
      assert.equal(annotation.status, 200);
      assert.equal(annotation.json.manual.pageNotes[0].text, '我的复习批注：范围基准要背下来。');

      const callsAfterFirst = { ppt: app.state.pptCalls, asr: app.state.asrCalls };
      // 再采集一次：无重复、manual 保留、未变化讲次不重抓媒体
      const collect2 = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      const done2 = await waitJob(app, collect2.json.job.id);
      assert.equal(done2.job.status, 'success');
      assert.equal(app.state.pptCalls, callsAfterFirst.ppt);
      assert.equal(app.state.asrCalls, callsAfterFirst.asr);
      const detail2 = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.equal(detail2.json.lessons.length, 5);
      const lesson2 = detail2.json.lessons.find((item) => item.zhiyunSubId === 'zs2');
      assert.equal(lesson2.notes.manual.pageNotes[0].text, '我的复习批注：范围基准要背下来。');

      // 新讲次增量：只新增 1 讲
      app.state.details['zc-lin'].push({
        subId: 'zs6',
        title: '第6讲 质量管理',
        date: '2026-11-10',
        start: '13:25',
        end: '16:00',
        lecturer: '林教授',
        room: '教九-305'
      });
      const collect3 = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      const done3 = await waitJob(app, collect3.json.job.id);
      assert.equal(done3.job.status, 'success');
      const detail3 = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      assert.equal(detail3.json.lessons.length, 6);
      assert.equal(app.state.pptCalls, callsAfterFirst.ppt + 1);
      assert.equal(app.state.asrCalls, callsAfterFirst.asr + 1);

      const markdown = await app.request(`/api/courses/${encodeURIComponent(course.id)}/markdown`);
      assert.equal(markdown.status, 200);
      assert.match(markdown.json.markdown, /工程管理导论/);
      assert.match(markdown.json.markdown, /范围基准/);
      assert.match(markdown.json.markdown, /我的批注/);
      assert.match(markdown.json.markdown, /范围基准要背下来/);

      const allJson = JSON.stringify([
        (await app.request('/api/bootstrap')).json,
        collect.json,
        done,
        detail.json
      ]);
      assert.ok(!allJson.includes('sk-never-leak-zhiyun'));
      assert.ok(!allJson.includes('mock-password'));
    } finally {
      await app.close();
    }
  });

  it('缺少媒体时保留讲次并标记 unavailable，导出 Obsidian 可用', async () => {
    const app = await startApp();
    try {
      const course = await createCourse(app, {
        name: '工程管理导论（媒体缺失）',
        code: 'GM101B',
        teacher: '林教授'
      });
      app.state.noPpt.add('zs5');
      app.state.noAsr.add('zs5');
      app.state.details['zc-lin'] = app.state.details['zc-lin'].map((lecture) =>
        lecture.subId === 'zs5' ? { ...lecture, title: '第5讲 无媒体' } : lecture
      );
      const collect = await app.request('/api/zhiyun/collect', {
        method: 'POST',
        body: { courseId: course.id, mode: 'update' }
      });
      const done = await waitJob(app, collect.json.job.id);
      assert.ok(['success', 'partial'].includes(done.job.status));
      const detail = await app.request(`/api/courses/${encodeURIComponent(course.id)}`);
      const lesson = detail.json.lessons.find((item) => item.zhiyunSubId === 'zs5');
      assert.equal(lesson.pptStatus, 'unavailable');
      assert.equal(lesson.asrStatus, 'unavailable');
      assert.equal(lesson.slides.length, 0);
      assert.equal(lesson.asr.length, 0);

      const vaultDir = path.join(app.dir, 'vault');
      const exported = await app.request('/api/export/obsidian', {
        method: 'POST',
        body: { vaultDir }
      });
      assert.equal(exported.status, 200);
      assert.ok(existsSync(vaultDir));
      const files = readFileSync(path.join(vaultDir, '_index.md'), 'utf8');
      assert.match(files, /课程/);
    } finally {
      await app.close();
    }
  });
});

describe('智云结构化媒体单元契约', () => {
  it('PPT 帧与 ASR 切片按时间对齐，并生成稳定 citationId', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-zhiyun-unit-'));
    const db = openDatabase(dir);
    try {
      const collector = createZhiyunCollector({
        db,
        vault: {},
        bindingService: {},
        fetchImpl: async () => {
          throw new Error('不应联网');
        }
      });
      const built = collector._private.buildStructuredMedia({
        lessonId: 'lesson-unit',
        frames: [
          { imgUrl: 'https://img/f1.png', createdSec: 0, isKey: false },
          { imgUrl: 'https://img/f2.png', createdSec: 300, isKey: true }
        ],
        segments: [
          { startSec: 10, endSec: 80, text: '第一页原话' },
          { startSec: 310, endSec: 380, text: '第二页原话' }
        ]
      });
      assert.equal(built.slides.length, 2);
      assert.equal(built.asr.length, 2);
      assert.equal(built.slides[0].page, 1);
      assert.equal(built.slides[1].page, 2);
      assert.equal(built.slides[0].asrSegments[0].text, '第一页原话');
      assert.equal(built.slides[1].asrSegments[0].text, '第二页原话');
      assert.equal(built.asr[0].page, 1);
      assert.equal(built.asr[1].page, 2);
      assert.equal(built.asr[0].citationId, 'asr:lesson-unit:10-80');
      assert.equal(built.asr[1].citationId, 'asr:lesson-unit:310-380');
      assert.equal(built.slides[0].alignmentConfidence, 1);
      assert.equal(built.slides[0].source, 'zhiyun');
      assert.ok(built.slides[0].frameHash);
    } finally {
      try {
        db.close();
      } catch {
        /* ignore */
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
