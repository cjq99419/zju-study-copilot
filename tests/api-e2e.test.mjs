/**
 * tests/api-e2e.test.mjs
 *
 * 端到端验收 Wave 4 的完整 HTTP + SSE API：
 *  - 真正的 `http.createServer` 监听 127.0.0.1:0，临时 dataDir；
 *  - LLM / 统一身份认证 / 同步全部注入 mock，不联网、不读真实凭证；
 *  - 覆盖演示数据、vault、双协议模型、解析器、作业、课程、
 *    本地上传 → 对齐 → Markdown、Copilot SSE → 引用、ICS / Obsidian 导出、
 *    设置与跨站防护。
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createAppApi } from '../server/api.mjs';
import {
  createStaticHandler,
  loadEnvFile,
  parseCliArgs,
  resolveConfig,
  resolveStaticPath
} from '../server/index.mjs';

const THIS_YEAR = new Date().getFullYear();

const ALIGN_ANALYSIS = Object.freeze({
  summary: '本次课介绍算法复杂度的基本概念，并演示链表插入操作。',
  notesByStyle: Object.freeze({
    detailed: '## 复杂度\n- 时间复杂度描述增长趋势。\n- 均摊分析用于摊还单次操作。',
    exam: '考点：大 O 记号、均摊分析、链表插入的复杂度。',
    outline: '1. 复杂度\n2. 均摊分析\n3. 链表'
  }),
  keyTakeaways: Object.freeze(['大 O 描述增长上界', '链表头插是 O(1)']),
  slideNotes: Object.freeze([
    {
      page: 1,
      title: '算法复杂度',
      pptBullets: ['时间复杂度', '空间复杂度'],
      teacherNote: '老师强调均摊分析',
      tags: ['复杂度'],
      timestampSec: 120
    }
  ]),
  extractedAssignments: Object.freeze([
    {
      title: '实验一：链表实现',
      description: '用 C 语言实现单链表并撰写实验报告。',
      dueDate: `${THIS_YEAR}-11-01`,
      dueTime: '23:59',
      dueText: '11 月 1 日 23:59 前提交',
      submitMethod: '学在浙大 · PDF',
      sourceRef: '[回放 00:42:10]',
      evidence: '第 1 讲课堂原话（00:42:10）：11 月 1 日 23:59 前把实验报告交到学在浙大。',
      confidence: 'high'
    }
  ]),
  ruleAlerts: Object.freeze(['实验报告需附运行截图']),
  warnings: Object.freeze([])
});

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function makeLlmFetch() {
  const calls = [];
  async function fetchImpl(url, init = {}) {
    const raw = String(url);
    let body = {};
    try {
      body = init.body ? JSON.parse(init.body) : {};
    } catch {
      body = {};
    }
    calls.push({ url: raw, body, headers: init.headers || {} });

    if (raw.includes('/v1/messages')) {
      return jsonResponse({
        id: 'msg_demo',
        type: 'message',
        role: 'assistant',
        model: 'claude-demo',
        content: [{ type: 'text', text: 'OK' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 8, output_tokens: 2 }
      });
    }

    const prompt = JSON.stringify(body.messages || []);
    if (prompt.includes('weekReference')) {
      const userMsg = (body.messages || []).find((m) => m.role === 'user');
      let parsed = {};
      try {
        const rawUser = String(userMsg?.content || '');
        const jsonStart = rawUser.indexOf('{');
        parsed = jsonStart >= 0 ? JSON.parse(rawUser.slice(jsonStart)) : {};
      } catch {
        parsed = {};
      }
      const courses = Array.isArray(parsed.courses) ? parsed.courses : [];
      const proposals = courses.map((c) => {
        const firstSlot = (c.currentSchedule && c.currentSchedule[0]) || {
          dayOfWeek: 6,
          startPeriod: 2,
          endPeriod: 5,
          startTime: '08:50',
          endTime: '12:25',
          weeks: [5, 7, 9, 11, 13, 15],
          room: '西1-101'
        };
        return {
          courseId: c.courseId,
          action: 'update',
          reason: '官方备注补充了第 17、18 周课次',
          evidence: c.officialRemark,
          warnings: ['请留意期末周教室通知'],
          proposedSchedule: [
            {
              ...firstSlot,
              weeks: [...(firstSlot.weeks || []), 17, 18]
            }
          ]
        };
      });
      return jsonResponse({
        id: 'chatcmpl-reconcile',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify({ proposals }) },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 80, completion_tokens: 120 }
      });
    }
    if (prompt.includes('素材开始') || prompt.includes('笔记风格')) {
      return jsonResponse({
        id: 'chatcmpl-align',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify(ALIGN_ANALYSIS) },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 100, completion_tokens: 200 }
      });
    }

    return jsonResponse({
      id: 'chatcmpl-ok',
      object: 'chat.completion',
      choices: [
        { index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }
      ],
      usage: { prompt_tokens: 5, completion_tokens: 1 }
    });
  }
  return { fetchImpl, calls };
}

async function startServer() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-api-e2e-'));
  const { fetchImpl, calls } = makeLlmFetch();
  const streamState = { content: '默认回答', calls: [] };
  const streamFn = async (model, options) => {
    streamState.calls.push({ model, options });
    const content = streamState.content;
    if (content && typeof options?.onTextDelta === 'function') options.onTextDelta(content);
    return {
      content,
      toolCalls: [],
      finishReason: 'stop',
      usage: { prompt_tokens: 10, completion_tokens: 5 }
    };
  };

  const api = createAppApi({ dataDir: dir, fetchImpl, streamFn });
  const server = http.createServer((req, res) => {
    api.handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const ctx = { dir, api, server, base, fetchImpl, fetchCalls: calls, streamState };
  ctx.request = async (pathname, { method = 'GET', body, headers = {}, raw = false } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetch(base + pathname, init);
    if (raw) return response;
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, headers: response.headers, text, json };
  };
  ctx.close = async () => {
    await new Promise((resolve) => server.close(resolve));
    try {
      api.close();
    } catch {
      /* 已关闭 */
    }
    rmSync(dir, { recursive: true, force: true });
  };
  return ctx;
}

function parseSse(text) {
  const events = [];
  for (const block of String(text || '').split(/\n\n/)) {
    const lines = block.split('\n').filter((line) => line.startsWith('data: '));
    if (!lines.length) continue;
    const payload = lines.map((line) => line.slice(6)).join('\n');
    try {
      events.push(JSON.parse(payload));
    } catch {
      /* 忽略非 JSON 事件 */
    }
  }
  return events;
}

describe('ZJU Study Copilot HTTP + SSE API', () => {
  let ctx;

  beforeEach(async () => {
    ctx = await startServer();
  });

  afterEach(async () => {
    if (ctx) await ctx.close();
    ctx = null;
  });

  async function seedDemo() {
    const response = await ctx.request('/api/demo/seed', { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal(response.json.ok, true);
    return response.json;
  }

  async function createCourse(overrides = {}) {
    const response = await ctx.request('/api/courses', {
      method: 'POST',
      body: { name: '测试课程', teacher: '演示教师', ...overrides }
    });
    assert.equal(response.status, 200);
    return response.json.course;
  }

  async function createLesson(courseId, body) {
    const response = await ctx.request(`/api/courses/${courseId}/lessons`, {
      method: 'POST',
      body
    });
    assert.equal(response.status, 200);
    return response.json.lesson;
  }

  async function createModel(overrides = {}) {
    const response = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        name: '演示模型',
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-demo-secret-key',
        model: 'gpt-4o-mini',
        ...overrides
      }
    });
    assert.equal(response.status, 200);
    return response.json.model;
  }

  /* ------------------------------------------------------------------ */

  test('空库 bootstrap → demo seed → 课程 / 课次 / 作业 / 材料 → clear 仅清演示数据', async () => {
    const empty = await ctx.request('/api/bootstrap');
    assert.equal(empty.status, 200);
    assert.equal(empty.headers.get('cache-control'), 'no-store');
    assert.equal(empty.json.counts.courses, 0);
    assert.equal(empty.json.counts.lessons, 0);
    assert.equal(empty.json.settings.demoMode, false);
    assert.equal(empty.json.settings.onboardingCompleted, false);
    assert.equal(empty.json.vault.configured, false);
    assert.equal(empty.json.indexStats.totalDocs, 0);
    assert.ok(Array.isArray(empty.json.models));
    assert.ok(Array.isArray(empty.json.parsers));

    const first = await seedDemo();
    assert.deepEqual(
      {
        courses: first.counts.courses,
        lessons: first.counts.lessons,
        totalAssignments: first.counts.totalAssignments,
        materials: first.counts.materials
      },
      { courses: 3, lessons: 5, totalAssignments: 6, materials: 3 }
    );

    // 幂等：重复 seed 不产生重复行。
    const second = await seedDemo();
    assert.deepEqual(second.counts, first.counts);

    const courses = await ctx.request('/api/courses');
    assert.equal(courses.json.courses.length, 3);
    assert.deepEqual(
      courses.json.courses.map((course) => course.name).sort(),
      ['数据结构与算法', '概率论与数理统计', '计算机网络'].sort()
    );

    const ds = courses.json.courses.find((course) => course.name === '数据结构与算法');
    assert.equal(ds.isDemo, true);
    assert.equal(ds.lessonCount, 2);
    assert.equal(ds.alignedLessonCount, 2);
    assert.equal(ds.materialCount, 1);
    assert.ok(Array.isArray(ds.schedule) && ds.schedule.length >= 2);
    assert.ok(ds.rules && typeof ds.rules === 'object' && ds.rules.assessment);

    const detail = await ctx.request(`/api/courses/${ds.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.lessons.length, 2);
    assert.equal(detail.json.assignments.length, 2);
    assert.equal(detail.json.materials.length, 1);
    const readyLesson = detail.json.lessons.find((lesson) => lesson.id === 'demo-lesson-ds-1');
    assert.equal(readyLesson.noteStatus, 'ready');
    assert.equal(readyLesson.pptStatus, 'ready');
    assert.equal(readyLesson.asrStatus, 'ready');
    assert.ok(readyLesson.notes.detailed.includes('复杂度'));
    assert.ok(readyLesson.notes.exam.includes('考点'));
    assert.ok(readyLesson.notes.outline.includes('复杂度'));
    assert.ok(Array.isArray(readyLesson.slides) && readyLesson.slides.length >= 2);
    assert.ok(Array.isArray(readyLesson.asr) && readyLesson.asr.length >= 2);

    const assignments = await ctx.request('/api/assignments');
    assert.equal(assignments.json.assignments.length, 6);
    assert.ok(assignments.json.assignments.some((item) => item.source === 'courses'));
    assert.ok(assignments.json.assignments.some((item) => item.source === 'asr'));
    assert.ok(assignments.json.assignments.every((item) => item.evidence.length > 0));
    assert.ok(assignments.json.assignments.every((item) => item.courseName));

    // 用户自建数据必须在 clear 后保留。
    const manual = await createCourse({ name: '用户自建课程', teacher: '用户老师' });
    const cleared = await ctx.request('/api/demo/clear', { method: 'POST' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.ok, true);

    const after = await ctx.request('/api/bootstrap');
    assert.equal(after.json.counts.courses, 1);
    assert.equal(after.json.settings.demoMode, false);
    assert.equal(after.json.counts.lessons, 0);

    const remaining = await ctx.request('/api/courses');
    assert.deepEqual(
      remaining.json.courses.map((course) => course.name),
      ['用户自建课程']
    );
    assert.equal(remaining.json.courses[0].id, manual.id);

    // 再次 clear 仍然安全。
    assert.equal((await ctx.request('/api/demo/clear', { method: 'POST' })).status, 200);
  });

  test('vault 凭据保存 / 脱敏 / 清除，响应绝不泄露原始密码', async () => {
    const password = 'demo-secret-pass-123';
    const saved = await ctx.request('/api/zju/credentials', {
      method: 'PUT',
      body: { username: '22660123', password, identityType: 'zdbk' }
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.vault.configured, true);
    assert.equal(saved.json.vault.hasSessionCookies, false);
    assert.ok(saved.json.vault.usernameMasked.includes('*'));
    assert.equal(saved.json.settings.identityType, 'zdbk');
    assert.ok(!saved.text.includes(password));

    const boot = await ctx.request('/api/bootstrap');
    assert.equal(boot.json.vault.configured, true);
    assert.ok(!boot.text.includes(password));
    assert.ok(!JSON.stringify(boot.json.models).includes(password));

    // 只更新用户名时保留原密码。
    const updated = await ctx.request('/api/zju/credentials', {
      method: 'PUT',
      body: { username: '22660124' }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.vault.configured, true);
    assert.ok(!updated.text.includes(password));

    // 非法 identityType 在写库前拒绝。
    const badType = await ctx.request('/api/zju/credentials', {
      method: 'PUT',
      body: { username: '22660125', password: 'another-secret', identityType: 'nope' }
    });
    assert.equal(badType.status, 400);

    const cleared = await ctx.request('/api/zju/credentials', { method: 'DELETE' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.vault.configured, false);

    const noCredentials = await ctx.request('/api/zju/test', { method: 'POST', body: {} });
    assert.equal(noCredentials.status, 200);
    assert.equal(noCredentials.json.ok, false);
    assert.equal(noCredentials.json.status, 'no_credentials');
  });

  test('双协议多模型 CRUD、编辑保留密钥、按角色绑定与连接测试', async () => {
    const baseline = (await ctx.request('/api/models')).json.models.length;

    const openai = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        name: 'OpenAI 演示',
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-openai-secret-123456',
        model: 'gpt-4o-mini'
      }
    });
    assert.equal(openai.status, 200);
    const openaiId = openai.json.model.id;
    assert.equal(openai.json.model.hasApiKey, true);
    assert.equal(openai.json.model.apiKey, undefined);
    assert.ok(!openai.text.includes('sk-openai-secret-123456'));

    const anthropic = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        name: 'Anthropic 演示',
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-ant-secret-987654',
        model: 'claude-3-5-sonnet-latest',
        supportsVision: true
      }
    });
    assert.equal(anthropic.status, 200);
    const anthropicId = anthropic.json.model.id;
    assert.equal(anthropic.json.models.length, baseline + 2);
    assert.ok(!anthropic.text.includes('sk-ant-secret-987654'));

    // 编辑时不再提交 apiKey，旧密钥必须保留。
    const edited = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        id: openaiId,
        name: 'OpenAI 改名',
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        maxTokens: 2048
      }
    });
    const editedModel = edited.json.models.find((model) => model.id === openaiId);
    assert.equal(editedModel.name, 'OpenAI 改名');
    assert.equal(editedModel.hasApiKey, true);
    assert.equal(editedModel.maxTokens, 2048);
    assert.equal(editedModel.apiKey, undefined);

    const bound = await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { align: anthropicId, copilot: openaiId, vision: anthropicId }
    });
    assert.equal(bound.status, 200);
    assert.deepEqual(bound.json.bindings, {
      align: anthropicId,
      copilot: openaiId,
      vision: anthropicId
    });

    const listed = await ctx.request('/api/models');
    assert.equal(listed.json.models.length, baseline + 2);
    assert.ok(listed.json.models.every((model) => model.apiKey === undefined));
    assert.deepEqual(listed.json.bindings, bound.json.bindings);

    const inlineOpenai = await ctx.request('/api/models/test', {
      method: 'POST',
      body: {
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-inline-openai',
        model: 'gpt-4o-mini'
      }
    });
    assert.equal(inlineOpenai.status, 200);
    assert.equal(inlineOpenai.json.ok, true);
    assert.equal(inlineOpenai.json.reply, 'OK');
    assert.equal(inlineOpenai.json.protocol, 'openai');
    assert.equal(typeof inlineOpenai.json.latencyMs, 'number');

    const inlineAnthropic = await ctx.request('/api/models/test', {
      method: 'POST',
      body: {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-inline-anthropic',
        model: 'claude-demo'
      }
    });
    assert.equal(inlineAnthropic.status, 200);
    assert.equal(inlineAnthropic.json.ok, true);
    assert.equal(inlineAnthropic.json.protocol, 'anthropic');

    const byId = await ctx.request('/api/models/test', {
      method: 'POST',
      body: { modelId: openaiId }
    });
    assert.equal(byId.status, 200);
    assert.equal(byId.json.ok, true);
    const afterTest = await ctx.request('/api/models');
    assert.match(afterTest.json.models.find((model) => model.id === openaiId).lastStatus, /ok/);

    const deleted = await ctx.request(`/api/models/${anthropicId}`, { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.ok, true);
    assert.equal(deleted.json.models.length, baseline + 1);
    assert.equal(deleted.json.bindings.align, openaiId);
    assert.equal(deleted.json.bindings.copilot, openaiId);

    const badProtocol = await ctx.request('/api/models', {
      method: 'POST',
      body: { name: '坏模型', protocol: 'grpc', model: 'x' }
    });
    assert.equal(badProtocol.status, 400);
  });

  test('解析器 CRUD 与内置解析器保护', async () => {
    const initial = await ctx.request('/api/parsers');
    assert.equal(initial.status, 200);
    assert.ok(initial.json.parsers.length >= 6);
    assert.ok(initial.json.parsers.some((parser) => parser.id === 'builtin-asr'));

    const created = await ctx.request('/api/parsers', {
      method: 'POST',
      body: {
        type: 'http-webhook',
        name: '演示 Webhook',
        extensions: ['.foo'],
        priority: 5,
        enabled: true,
        config: { url: 'https://example.edu/parse', authHeader: 'Bearer demo-token' }
      }
    });
    assert.equal(created.status, 200);
    const parserId = created.json.parser.id;
    assert.ok(parserId.startsWith('parser_'));
    assert.equal(created.json.parser.hasAuthHeader, true);
    assert.equal(created.json.parser.config.authHeader, '');
    assert.equal(created.json.parsers.length, initial.json.parsers.length + 1);

    const updated = await ctx.request('/api/parsers', {
      method: 'POST',
      body: {
        id: parserId,
        type: 'http-webhook',
        name: '演示 Webhook 改名',
        extensions: ['.foo', '.bar'],
        priority: 7,
        config: { url: 'https://example.edu/parse2' }
      }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.parser.name, '演示 Webhook 改名');
    assert.deepEqual(updated.json.parser.extensions, ['.foo', '.bar']);

    const builtin = await ctx.request('/api/parsers/builtin-asr', { method: 'DELETE' });
    assert.equal(builtin.status, 400);
    assert.match(builtin.json.error, /内置/);

    const removed = await ctx.request(`/api/parsers/${parserId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.ok, true);
    assert.equal(removed.json.parsers.length, initial.json.parsers.length);

    const badType = await ctx.request('/api/parsers', {
      method: 'POST',
      body: { type: 'nope', name: 'x', extensions: ['.x'] }
    });
    assert.equal(badType.status, 400);
    const noExtensions = await ctx.request('/api/parsers', {
      method: 'POST',
      body: { type: 'http-webhook', name: '无扩展名', extensions: [] }
    });
    assert.equal(noExtensions.status, 400);
  });

  test('作业完成状态切换、手动创建与删除', async () => {
    await seedDemo();
    const initial = await ctx.request('/api/assignments');
    assert.equal(initial.json.assignments.length, 6);
    const first = initial.json.assignments[0];
    assert.equal(first.completed, false);

    const toggled = await ctx.request(`/api/assignments/${first.id}`, {
      method: 'PATCH',
      body: { completed: true }
    });
    assert.equal(toggled.status, 200);
    assert.equal(toggled.json.assignment.completed, true);

    const reordered = await ctx.request('/api/assignments');
    assert.equal(reordered.json.assignments.at(-1).id, first.id);
    assert.equal(reordered.json.assignments.at(-1).completed, true);
    assert.equal(
      reordered.json.assignments.filter((assignment) => assignment.completed).length,
      1
    );

    const patched = await ctx.request(`/api/assignments/${first.id}`, {
      method: 'PATCH',
      body: {
        title: '改名后的作业',
        dueDate: '2099-01-01',
        dueTime: '23:59',
        submitMethod: '演示提交方式'
      }
    });
    assert.equal(patched.json.assignment.title, '改名后的作业');
    assert.equal(patched.json.assignment.dueDate, '2099-01-01');
    assert.equal(patched.json.assignment.submitMethod, '演示提交方式');

    const course = (await ctx.request('/api/courses')).json.courses[0];
    const manual = await ctx.request('/api/assignments', {
      method: 'POST',
      body: {
        courseId: course.id,
        title: '手动新增作业',
        description: '演示描述',
        dueDate: '2099-02-02',
        dueTime: '12:00',
        submitMethod: '课堂提交'
      }
    });
    assert.equal(manual.status, 200);
    assert.equal(manual.json.assignment.source, 'manual');
    assert.equal(manual.json.assignment.completed, false);
    assert.equal(manual.json.assignment.courseName, course.name);

    const counted = await ctx.request('/api/assignments');
    assert.equal(counted.json.assignments.length, 7);

    const removed = await ctx.request(`/api/assignments/${manual.json.assignment.id}`, {
      method: 'DELETE'
    });
    assert.equal(removed.status, 200);
    assert.equal((await ctx.request('/api/assignments')).json.assignments.length, 6);

    const missingTitle = await ctx.request('/api/assignments', {
      method: 'POST',
      body: { courseId: course.id }
    });
    assert.equal(missingTitle.status, 400);
    const missingCourse = await ctx.request('/api/assignments', {
      method: 'POST',
      body: { title: '没有课程' }
    });
    assert.equal(missingCourse.status, 400);
    const notFound = await ctx.request('/api/assignments/does-not-exist', {
      method: 'PATCH',
      body: { completed: true }
    });
    assert.equal(notFound.status, 404);
  });

  test('手动课程与课次 CRUD，删除课程级联清理课次', async () => {
    const course = await createCourse({
      name: '虚构课程：软件测试',
      teacher: '吴教授',
      code: 'SE301',
      semester: '2026-2027 秋冬',
      location: '东2-301',
      color: '#8B5CF6',
      credits: 2
    });
    assert.equal(course.teacher, '吴教授');
    assert.equal(course.credits, 2);
    assert.equal(course.lessonCount, 0);

    const patched = await ctx.request(`/api/courses/${course.id}`, {
      method: 'PATCH',
      body: { teacher: '郑教授', rules: { attendance: '演示点名规则' } }
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.course.teacher, '郑教授');
    assert.equal(patched.json.course.rules.attendance, '演示点名规则');

    const lesson = await createLesson(course.id, {
      title: '第 1 讲 测试基础',
      date: '2099-03-01',
      startTime: '08:00',
      endTime: '09:35',
      location: '东2-301'
    });
    assert.equal(lesson.indexNum, 1);
    assert.equal(lesson.courseId, course.id);

    const lessonDetail = await ctx.request(`/api/lessons/${lesson.id}`);
    assert.equal(lessonDetail.status, 200);
    assert.equal(lessonDetail.json.course.id, course.id);
    assert.deepEqual(lessonDetail.json.assignments, []);
    assert.deepEqual(lessonDetail.json.materials, []);
    assert.equal(lessonDetail.json.lesson.noteStatus, 'none');

    const detail = await ctx.request(`/api/courses/${course.id}`);
    assert.equal(detail.json.lessons.length, 1);

    const missingCourse = await ctx.request('/api/courses/no-such-course/lessons', {
      method: 'POST',
      body: { title: 'x' }
    });
    assert.equal(missingCourse.status, 404);

    const removed = await ctx.request(`/api/courses/${course.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.ok, true);
    assert.equal((await ctx.request(`/api/courses/${course.id}`)).status, 404);
    assert.equal((await ctx.request(`/api/lessons/${lesson.id}`)).status, 404);
    assert.equal((await ctx.request(`/api/courses/${course.id}`, { method: 'DELETE' })).status, 404);

    const unnamed = await ctx.request('/api/courses', {
      method: 'POST',
      body: { teacher: '只有老师没有课程名' }
    });
    assert.equal(unnamed.status, 400);
  });

  test('设置更新、JSON 校验与跨站写请求拒绝', async () => {
    const updated = await ctx.request('/api/settings', {
      method: 'PUT',
      body: {
        autoAlignNotes: false,
        defaultNoteStyle: 'exam',
        obsidianSync: true,
        obsidianDir: path.join(ctx.dir, 'obsidian-settings')
      }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.settings.autoAlignNotes, false);
    assert.equal(updated.json.settings.defaultNoteStyle, 'exam');
    assert.equal(updated.json.settings.obsidianSync, true);

    const boot = await ctx.request('/api/bootstrap');
    assert.equal(boot.json.settings.autoAlignNotes, false);
    assert.equal(boot.json.settings.obsidianDir, path.join(ctx.dir, 'obsidian-settings'));

    const arrayBody = await ctx.request('/api/settings', { method: 'PUT', body: [] });
    assert.equal(arrayBody.status, 400);

    const crossSite = await ctx.request('/api/settings', {
      method: 'PUT',
      body: { autoAlignNotes: true },
      headers: { origin: 'http://evil.example' }
    });
    assert.equal(crossSite.status, 403);
    assert.match(crossSite.json.error, /跨站/);

    const sameOrigin = await ctx.request('/api/settings', {
      method: 'PUT',
      body: { autoAlignNotes: true },
      headers: { origin: ctx.base }
    });
    assert.equal(sameOrigin.status, 200);
    assert.equal(sameOrigin.json.settings.autoAlignNotes, true);

    const unknown = await ctx.request('/api/nope');
    assert.equal(unknown.status, 404);
    assert.ok(unknown.json.error);
  });

  test('本地上传 .srt / base64 → 文本解析 → 对齐 → 口头作业 → Markdown', async () => {
    const course = await createCourse({ name: '对齐测试课程', teacher: '演示教师' });
    const lesson = await createLesson(course.id, {
      title: '第 1 讲 复杂度',
      date: '2026-09-08'
    });

    // 未配置对齐模型时给出清晰的 503。
    const noModel = await ctx.request(`/api/lessons/${lesson.id}/align`, {
      method: 'POST',
      body: {}
    });
    assert.equal(noModel.status, 503);
    assert.match(noModel.json.error, /模型/);

    const alignModel = await createModel({
      name: '对齐模型',
      apiKey: 'sk-align-secret',
      model: 'gpt-4o-mini'
    });
    await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { align: alignModel.id }
    });

    const srt = [
      '1',
      '00:00:10,000 --> 00:00:20,000',
      '今天我们讲算法复杂度，重点是渐进分析。',
      '',
      '2',
      '00:42:10,000 --> 00:42:30,000',
      '实验报告在 11 月 1 日 23:59 前交到学在浙大。'
    ].join('\n');

    const uploaded = await ctx.request(`/api/courses/${course.id}/materials`, {
      method: 'POST',
      body: {
        lessonId: lesson.id,
        name: '课堂字幕.srt',
        mimeType: 'text/plain',
        textContent: srt
      }
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.json.ok, true);
    assert.equal(uploaded.json.material.parseStatus, 'ready');
    assert.ok(uploaded.json.material.parts.length >= 1);
    assert.equal(uploaded.json.material.sha256.length, 64);

    const base64 = Buffer.from('这是一段纯文本讲义，用于测试 base64 上传路径。', 'utf8').toString(
      'base64'
    );
    const uploadedBase64 = await ctx.request(`/api/courses/${course.id}/materials`, {
      method: 'POST',
      body: {
        lessonId: lesson.id,
        name: '讲义.txt',
        contentBase64: base64
      }
    });
    assert.equal(uploadedBase64.status, 200);
    assert.equal(uploadedBase64.json.material.parseStatus, 'ready');
    assert.ok(uploadedBase64.json.material.parts.length >= 1);

    // 下载必须原样返回字节并带正确的文件名 / nosniff。
    const download = await ctx.request(
      `/api/materials/${uploaded.json.material.id}/download`,
      { raw: true }
    );
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /filename\*=UTF-8''/);
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await download.text(), srt);

    const aligned = await ctx.request(`/api/lessons/${lesson.id}/align`, {
      method: 'POST',
      body: { style: 'detailed' }
    });
    assert.equal(aligned.status, 200);
    assert.equal(aligned.json.ok, true);
    assert.equal(aligned.json.lesson.noteStatus, 'ready');
    assert.ok(aligned.json.lesson.notes.detailed.length > 0);
    assert.equal(aligned.json.analysis.summary, ALIGN_ANALYSIS.summary);

    const verbal = aligned.json.assignments.find(
      (assignment) => assignment.title === '实验一：链表实现'
    );
    assert.ok(verbal);
    assert.equal(verbal.source, 'asr');
    assert.equal(verbal.dueDate, `${THIS_YEAR}-11-01`);
    assert.equal(verbal.dueTime, '23:59');
    assert.equal(verbal.evidence, ALIGN_ANALYSIS.extractedAssignments[0].evidence);

    const detail = await ctx.request(`/api/lessons/${lesson.id}`);
    assert.equal(detail.json.lesson.noteStatus, 'ready');
    assert.ok(detail.json.lesson.notes.exam.includes('考点'));
    assert.equal(detail.json.materials.length, 2);

    const markdown = await ctx.request(`/api/lessons/${lesson.id}/markdown`);
    assert.equal(markdown.status, 200);
    assert.ok(markdown.json.filename.endsWith('.md'));
    assert.ok(markdown.json.markdown.includes('## 详细笔记'));
    assert.ok(markdown.json.markdown.includes('实验一：链表实现'));
    assert.ok(markdown.json.markdown.includes('本次课介绍算法复杂度'));

    const bundle = await ctx.request(`/api/courses/${course.id}/markdown`);
    assert.equal(bundle.status, 200);
    assert.ok(bundle.json.filename.endsWith('课程包.md'));
    assert.ok(bundle.json.markdown.includes('对齐测试课程'));
  });

  test('上传时 autoAlign 自动对齐，且模型失败 / 缺失都不影响上传', async () => {
    const course = await createCourse({ name: '自动对齐课程', teacher: '演示教师' });

    // 未配置模型时 autoAlign 仍然上传成功，只是不生成笔记。
    const withoutModel = await ctx.request(`/api/courses/${course.id}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 自动对齐',
        lessonDate: '2026-09-15',
        name: '讲义.txt',
        textContent: '这一讲介绍顺序表与链表的基本操作。',
        autoAlign: true
      }
    });
    assert.equal(withoutModel.status, 200);
    assert.equal(withoutModel.json.material.parseStatus, 'ready');
    assert.ok(withoutModel.json.lesson && withoutModel.json.lesson.id);
    assert.equal(withoutModel.json.lesson.noteStatus, 'none');

    const model = await createModel({ name: '自动对齐模型', apiKey: 'sk-auto-align' });
    await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { align: model.id }
    });

    const withModel = await ctx.request(`/api/courses/${course.id}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 2 讲 自动对齐',
        lessonDate: '2026-09-17',
        name: '课堂字幕.srt',
        textContent: [
          '1',
          '00:00:05,000 --> 00:00:12,000',
          '这一讲我们继续讨论链表插入与删除。'
        ].join('\n'),
        autoAlign: true
      }
    });
    assert.equal(withModel.status, 200);
    assert.equal(withModel.json.lesson.id && withModel.json.lesson.id.length > 0, true);
    assert.equal(withModel.json.lesson.noteStatus, 'ready');
    assert.ok(withModel.json.lesson.notes.detailed.length > 0);

    const detail = await ctx.request(`/api/lessons/${withModel.json.lesson.id}`);
    assert.equal(detail.json.lesson.noteStatus, 'ready');
    assert.equal(detail.json.materials.length, 1);
  });

  test('Copilot SSE 流式回答、引用校验、证据读取与历史清理', async () => {
    await seedDemo();
    const copilotModel = await createModel({
      name: 'Copilot 模型',
      apiKey: 'sk-copilot-secret'
    });
    await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { copilot: copilotModel.id }
    });

    const courses = (await ctx.request('/api/courses')).json.courses;
    const course = courses.find((item) => item.name === '数据结构与算法');
    assert.ok(course);
    const detail = await ctx.request(`/api/courses/${course.id}`);
    const lesson = detail.json.lessons[0];
    const citationId = `lesson:${lesson.id}`;
    ctx.streamState.content = `栈是后进先出（LIFO）。[第 1 讲](cite://${citationId})`;

    const response = await ctx.request('/api/copilot/chat', {
      method: 'POST',
      body: {
        messages: [{ role: 'user', content: '栈和队列有什么区别？' }],
        scope: { courseIds: [course.id] },
        sessionId: 'e2e-session'
      }
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    assert.match(response.headers.get('cache-control'), /no-store/);

    const events = parseSse(response.text);
    assert.ok(events.some((event) => event.type === 'status'));
    assert.ok(events.some((event) => event.type === 'text'));
    const done = events.find((event) => event.type === 'done');
    assert.ok(done);
    assert.equal(done.ok, true);
    assert.ok(done.content.includes('后进先出'));
    assert.equal(done.citations.length, 1);
    assert.equal(done.citations[0].id, citationId);
    assert.equal(done.citations[0].courseId, course.id);

    const evidence = await ctx.request(
      `/api/copilot/evidence/${encodeURIComponent(citationId)}`
    );
    assert.equal(evidence.status, 200);
    assert.equal(evidence.json.evidence.id, citationId);
    assert.ok(evidence.json.evidence.body.length > 0);
    assert.equal(evidence.json.evidence.courseId, course.id);

    const missing = await ctx.request('/api/copilot/evidence/does-not-exist');
    assert.equal(missing.status, 404);
    assert.match(missing.json.error, /引用/);

    const history = await ctx.request('/api/copilot/history');
    assert.equal(history.json.messages.length, 2);
    assert.equal(history.json.messages[0].role, 'user');
    assert.equal(history.json.messages[0].content, '栈和队列有什么区别？');
    assert.equal(history.json.messages[1].role, 'assistant');
    assert.equal(history.json.messages[1].citations.length, 1);
    assert.equal(history.json.messages[1].sessionId, 'e2e-session');

    const cleared = await ctx.request('/api/copilot/history', { method: 'DELETE' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.ok, true);
    assert.equal((await ctx.request('/api/copilot/history')).json.messages.length, 0);
  });

  test('ICS 导出与 Obsidian 导出真实写盘', async () => {
    await seedDemo();

    const missingVault = await ctx.request('/api/export/obsidian', {
      method: 'POST',
      body: {}
    });
    assert.equal(missingVault.status, 400);
    assert.match(missingVault.json.error, /Obsidian/);

    const ics = await ctx.request('/api/export/ics?includeAssignments=1');
    assert.equal(ics.status, 200);
    assert.match(ics.headers.get('content-type'), /^text\/calendar/);
    assert.ok(ics.text.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.text.includes('END:VCALENDAR'));
    assert.ok(ics.text.includes('数据结构与算法'));

    const courses = (await ctx.request('/api/courses')).json.courses;
    const ds = courses.find((course) => course.name === '数据结构与算法');
    const filtered = await ctx.request(`/api/export/ics?courseId=${ds.id}`);
    assert.equal(filtered.status, 200);
    assert.ok(filtered.text.includes('数据结构与算法'));
    assert.ok(!filtered.text.includes('计算机网络'));

    const vaultDir = path.join(ctx.dir, 'obsidian-vault');
    const exported = await ctx.request('/api/export/obsidian', {
      method: 'POST',
      body: { vaultDir }
    });
    assert.equal(exported.status, 200);
    assert.equal(exported.json.ok, true);
    assert.ok(exported.json.filesWritten.length > 0);
    for (const file of exported.json.filesWritten) {
      assert.ok(existsSync(file), `缺少导出文件：${file}`);
    }
    const rootIndex = path.join(vaultDir, '_index.md');
    assert.ok(existsSync(rootIndex));
    const rootMarkdown = readFileSync(rootIndex, 'utf8');
    assert.ok(rootMarkdown.includes('求是学伴'));
    assert.ok(rootMarkdown.includes('数据结构与算法'));

    // 未显式传 vaultDir 时回落到设置里的目录。
    const settingsDir = path.join(ctx.dir, 'obsidian-from-settings');
    await ctx.request('/api/settings', {
      method: 'PUT',
      body: { obsidianSync: true, obsidianDir: settingsDir }
    });
    const fallback = await ctx.request('/api/export/obsidian', { method: 'POST', body: {} });
    assert.equal(fallback.status, 200);
    assert.equal(fallback.json.vaultDir, path.resolve(settingsDir));
    assert.ok(existsSync(path.join(settingsDir, '_index.md')));
  });

  test('index.mjs 环境变量 / CLI / 静态路径解析与 MIME 服务', async () => {
    const envFile = path.join(ctx.dir, '.env');
    assert.deepEqual(loadEnvFile(envFile, {}), {});
    writeFileSync(
      envFile,
      ['# demo env', 'HOST=0.0.0.0', 'PORT=5000', 'ZSC_DATA_DIR="./demo-data"', ''].join('\n'),
      'utf8'
    );
    const env = { PORT: '9000' };
    const loaded = loadEnvFile(envFile, env);
    assert.equal(loaded.HOST, '0.0.0.0');
    assert.equal(env.HOST, '0.0.0.0');
    assert.equal(env.PORT, '9000');
    assert.equal(env.ZSC_DATA_DIR, './demo-data');

    const cli = parseCliArgs([
      '--port',
      '1234',
      '--host=0.0.0.0',
      '--data-dir',
      './tmp-data'
    ]);
    assert.deepEqual(cli, { port: '1234', host: '0.0.0.0', dataDir: './tmp-data' });
    assert.throws(() => parseCliArgs(['--port']), /缺少参数值/);

    const config = resolveConfig({
      argv: ['--port', '4321'],
      env: { ZSC_DATA_DIR: './demo' },
      root: ctx.dir
    });
    assert.equal(config.port, 4321);
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.dataDir, path.resolve(process.cwd(), './demo'));
    assert.throws(() => resolveConfig({ argv: ['--port', 'abc'], env: {}, root: ctx.dir }), /端口/);

    const webRoot = path.join(ctx.dir, 'web');
    assert.equal(
      resolveStaticPath(webRoot, '/index.html'),
      path.join(webRoot, 'index.html')
    );
    assert.equal(resolveStaticPath(webRoot, '/../secret.txt'), null);
    assert.equal(resolveStaticPath(webRoot, '/%2e%2e/secret.txt'), null);
    assert.equal(resolveStaticPath(webRoot, '/nested/../../secret.txt'), null);
    assert.equal(resolveStaticPath(webRoot, '/.env'), null);

    mkdirSync(webRoot, { recursive: true });
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><h1>demo home</h1>', 'utf8');
    writeFileSync(path.join(webRoot, 'app.js'), 'export const ok = 1;\n', 'utf8');
    writeFileSync(path.join(ctx.dir, 'secret.txt'), 'TOP SECRET\n', 'utf8');

    const staticHandler = createStaticHandler({ webDir: webRoot });
    const staticServer = http.createServer((req, res) =>
      staticHandler(req, res, new URL(req.url, 'http://localhost'))
    );
    await new Promise((resolve) => staticServer.listen(0, '127.0.0.1', resolve));
    const staticBase = `http://127.0.0.1:${staticServer.address().port}`;
    try {
      const html = await fetch(`${staticBase}/`);
      assert.equal(html.status, 200);
      assert.match(html.headers.get('content-type'), /^text\/html/);
      assert.ok((await html.text()).includes('demo home'));

      const js = await fetch(`${staticBase}/app.js`);
      assert.equal(js.status, 200);
      assert.match(js.headers.get('content-type'), /^text\/javascript/);

      const traversal = await fetch(`${staticBase}/%2e%2e/secret.txt`);
      assert.equal(traversal.status, 404);
    } finally {
      await new Promise((resolve) => staticServer.close(resolve));
    }
  });

  test('按教务备注校对课表：预览不落库，确认应用后写入课表并锁定防同步覆盖', async () => {
    const modelRes = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        name: 'Reconcile LLM',
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-reconcile-demo',
        model: 'gpt-4o-mini'
      }
    });
    assert.equal(modelRes.status, 200);
    await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { align: modelRes.json.model.id }
    });

    await ctx.request('/api/settings', {
      method: 'PUT',
      body: {
        academicCalendar: {
          currentTerm: {
            year: '2026',
            termCode: '12',
            startDate: '2026-09-14',
            endDate: '2027-01-15',
            totalWeeks: 18
          }
        }
      }
    });

    const created = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '数值优化',
        teacher: '林教授',
        semester: '2026-12',
        schedule: [
          {
            dayOfWeek: 6,
            startPeriod: 2,
            endPeriod: 5,
            startTime: '08:50',
            endTime: '12:25',
            weeks: [5, 7, 9, 11, 13, 15],
            room: '西1-101'
          }
        ],
        rules: { notes: '第7、8次课在1月9日、1月16日' }
      }
    });
    assert.equal(created.status, 200);
    const courseId = created.json.course.id;

    // 1. Preview must be read-only
    const preview = await ctx.request('/api/schedule/reconcile/preview', {
      method: 'POST',
      body: {}
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.ok, true);
    assert.equal(preview.json.proposals.length, 1);
    assert.equal(preview.json.proposals[0].courseId, courseId);
    assert.equal(preview.json.proposals[0].changed, true);
    assert.deepEqual(
      preview.json.proposals[0].proposedSchedule[0].weeks,
      [5, 7, 9, 11, 13, 15, 17, 18]
    );

    const beforeApply = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}`);
    assert.deepEqual(beforeApply.json.course.schedule[0].weeks, [5, 7, 9, 11, 13, 15]);

    // 2. Apply updates schedule_json and locks course against future sync overwrite
    const applied = await ctx.request('/api/schedule/reconcile/apply', {
      method: 'POST',
      body: {
        lock: true,
        updates: [
          {
            courseId,
            schedule: preview.json.proposals[0].proposedSchedule
          }
        ]
      }
    });
    assert.equal(applied.status, 200);
    assert.equal(applied.json.ok, true);
    assert.equal(applied.json.updatedCount, 1);

    const afterApply = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}`);
    assert.deepEqual(afterApply.json.course.schedule[0].weeks, [5, 7, 9, 11, 13, 15, 17, 18]);
    assert.equal(afterApply.json.course.sourceLocked, true);
  });
});
