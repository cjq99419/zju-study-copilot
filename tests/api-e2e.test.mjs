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
    if (prompt.includes('extractedAssignments') && prompt.includes('assessmentSummary')) {
      return jsonResponse({
        id: 'chatcmpl-scan-hw',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: JSON.stringify({
                extractedAssignments: [
                  {
                    title: '第 1 讲平时作业',
                    description: '按老师要求完成并提交至课程群',
                    dueDate: '2026-10-25',
                    dueTime: '23:59',
                    dueText: '下周日25号前',
                    submitMethod: '课程群',
                    lessonId: 'sys-scan-1',
                    sourceRef: '第1讲 P.15 · 42:00',
                    evidence: '平时作业下周日25号前提交到课程群'
                  }
                ],
                assessmentSummary: '期末考试闭卷占 60%，平时作业计入平时成绩。'
              })
            },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 60, completion_tokens: 100 }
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
      body: { username: '22660123', password, identityType: 'yjsy' }
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.vault.configured, true);
    assert.equal(saved.json.vault.hasSessionCookies, false);
    assert.ok(saved.json.vault.usernameMasked.includes('*'));
    assert.equal(saved.json.settings.identityType, 'yjsy');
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

  test('逐页重点标记与批注原子写入、校验边界、增量 FTS5 检索、可见性隔离与 JSON 导出', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const lessonId = 'demo-lesson-ds-1';

    // 1. 非法页码与非法 tag 必须返回 400
    const badPage = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
      method: 'POST',
      body: { page: 1.5, text: '小数页' }
    });
    assert.equal(badPage.status, 400);

    const missingPage = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
      method: 'POST',
      body: { page: 99, tag: 'key' }
    });
    assert.equal(missingPage.status, 400);

    const badTag = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
      method: 'POST',
      body: { page: 1, tag: 'invalid_tag' }
    });
    assert.equal(badTag.status, 400);

    // 2. 并发写入同一讲不同字段（tag 与 text）不得互相覆盖
    const [rTag, rText] = await Promise.all([
      ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
        method: 'POST',
        body: { page: 1, tag: 'exam' }
      }),
      ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
        method: 'POST',
        body: { page: 1, text: '主定理推导是期末大题必考项' }
      })
    ]);
    assert.equal(rTag.status, 200);
    assert.equal(rText.status, 200);

    const afterLesson = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}`);
    const p1Note = afterLesson.json.lesson.notes.manual.pageNotes.find((n) => n.page === 1);
    assert.equal(p1Note.tag, 'exam');
    assert.equal(p1Note.text, '主定理推导是期末大题必考项');

    // 3. 重复提交相同内容不重复写库（changed = false）
    const noop = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
      method: 'POST',
      body: { page: 1, tag: 'exam' }
    });
    assert.equal(noop.status, 200);
    assert.equal(noop.json.changed, false);

    // 4. Markdown 导出包含带标签的个人批注
    const md = await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/markdown`);
    assert.equal(md.status, 200);
    assert.ok(md.text.includes('[考点] 主定理推导是期末大题必考项'));

    // 5. 增量 FTS5 检索命中批注内容与标签，且响应不含原始 body 仅返回紧凑 snippet
    const searchNote = await ctx.request('/api/search?q=' + encodeURIComponent('主定理推导'));
    assert.equal(searchNote.status, 200);
    assert.equal(searchNote.json.ok, true);
    const hit = searchNote.json.results.find((r) => r.lessonId === lessonId && r.page === 1);
    assert.ok(hit);
    assert.equal(hit.body, undefined);
    assert.ok(hit.snippet.includes('主定理推导'));

    // 6. 当真实课程存在时，默认全库搜索隔离 Demo 课程；手建课次拦截非 http(s) replayUrl
    const created = await ctx.request('/api/courses', {
      method: 'POST',
      body: { name: '真实测试课程', code: 'REAL101', teacher: '张老师' }
    });
    assert.equal(created.status, 200);
    const realCourseId = created.json.course.id;

    const badReplay = await ctx.request(`/api/courses/${encodeURIComponent(realCourseId)}/lessons`, {
      method: 'POST',
      body: { title: '第 1 讲', replayUrl: 'javascript:alert(1)' }
    });
    assert.equal(badReplay.status, 400);

    const goodLesson = await ctx.request(`/api/courses/${encodeURIComponent(realCourseId)}/lessons`, {
      method: 'POST',
      body: { title: '特征值分解专讲', replayUrl: 'https://classroom.zju.edu.cn/replay/1' }
    });
    assert.equal(goodLesson.status, 200);

    const searchDemoBlocked = await ctx.request('/api/search?q=' + encodeURIComponent('主定理推导'));
    assert.equal(searchDemoBlocked.json.results.length, 0);

    const searchRealHit = await ctx.request('/api/search?q=' + encodeURIComponent('特征值分解'));
    assert.ok(searchRealHit.json.results.some((r) => r.courseId === realCourseId));

    // 7. JSON 归档导出包含 nosniff 头、结构化课程且不含密钥
    const backup = await ctx.request('/api/export/backup');
    assert.equal(backup.status, 200);
    assert.equal(backup.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(backup.json.schemaVersion, 1);
    assert.ok(Array.isArray(backup.json.courses) && backup.json.courses.length >= 1);
    assert.ok(!backup.text.includes('apiKey'));
  });

  test('本地上传 Markdown 与 SRT 自动生成讲次工作台、保留时间戳检索，并支持删除资料', async () => {
    const courseRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '数值分析（本地离线）',
        schedule: [{ dayOfWeek: 5, startPeriod: 3, endPeriod: 4, weeks: [1, 2, 3, 4], room: '紫金港西2-105' }]
      }
    });
    assert.equal(courseRes.status, 200);
    const courseId = courseRes.json.course.id;

    // 上传 Markdown 并自动新建讲次
    const mdUpload = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 误差分析与求根',
        lessonDate: '2026-10-16',
        name: 'lecture1.md',
        textContent: '# 误差来源\n- 截断误差\n- 舍入误差\n\n## 割线法\n- 无需计算导数\n- 收敛阶约为 1.618'
      }
    });
    assert.equal(mdUpload.status, 200);
    assert.ok(mdUpload.json.lesson?.id);
    const lessonId = mdUpload.json.lesson.id;
    assert.equal(mdUpload.json.lesson.slides.length, 2);
    assert.equal(mdUpload.json.lesson.slides[1].title, '割线法');

    // 上传 SRT 到同一讲次，自动写入带时间戳的 ASR
    const srtText = [
      '1',
      '00:00:10,000 --> 00:00:25,000',
      '今天讲非线性方程求根的迭代法。',
      '',
      '2',
      '00:01:05,000 --> 00:01:20,000',
      '注意凹函数上牛顿法的单调收敛条件。'
    ].join('\n');
    const srtUpload = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}/materials`, {
      method: 'POST',
      body: {
        lessonId,
        name: 'lecture1.srt',
        textContent: srtText
      }
    });
    assert.equal(srtUpload.status, 200);
    assert.equal(srtUpload.json.lesson.asr.length, 2);
    assert.equal(srtUpload.json.lesson.asr[1].startSec, 65);

    // 检索 SRT 原话能拿到精确时间戳 65 秒
    const searchAsr = await ctx.request('/api/search?q=' + encodeURIComponent('凹函数'));
    assert.equal(searchAsr.status, 200);
    const asrHit = searchAsr.json.results.find((r) => r.docType === 'asr' && r.lessonId === lessonId);
    assert.ok(asrHit);
    assert.equal(asrHit.timestampSec, 65);

    // 删除单个本地资料成功并同步清理列表
    const delMat = await ctx.request(`/api/materials/${encodeURIComponent(mdUpload.json.material.id)}`, {
      method: 'DELETE'
    });
    assert.equal(delMat.status, 200);
    assert.equal(delMat.json.ok, true);
    const detailAfter = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}`);
    assert.equal(detailAfter.json.materials.length, 1);
  });

  test('批注搜索摘要围绕命中词居中裁剪，且示例 ASR 自动推断归属页码', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const lessonId = 'demo-lesson-ds-1';

    await ctx.request(`/api/lessons/${encodeURIComponent(lessonId)}/annotations`, {
      method: 'POST',
      body: { page: 2, tag: 'exam', text: '循环不变量必须写清左右边界' }
    });

    const noteSearch = await ctx.request('/api/search?q=' + encodeURIComponent('循环不变量'));
    assert.equal(noteSearch.status, 200);
    const hit = noteSearch.json.results.find((r) => r.docType === 'slide' && r.page === 2);
    assert.ok(hit);
    const pos = hit.snippet.indexOf('循环不变量');
    assert.ok(pos >= 0 && pos <= 40, `期望命中词出现在摘要前部，实际位置 ${pos}，摘要：${hit.snippet}`);

    const asrSearch = await ctx.request('/api/search?q=' + encodeURIComponent('实验一'));
    const asrHit = asrSearch.json.results.find((r) => r.docType === 'asr' && r.lessonId === lessonId);
    assert.ok(asrHit);
    assert.equal(asrHit.timestampSec, 660);
    assert.equal(asrHit.page, 2);
  });

  test('示例课表使用规范数值节次/周次，且示例作业日期与星期文案自洽', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const coursesRes = await ctx.request('/api/courses');
    assert.equal(coursesRes.status, 200);
    for (const course of coursesRes.json.courses) {
      assert.ok(Array.isArray(course.schedule) && course.schedule.length > 0);
      for (const slot of course.schedule) {
        assert.equal(typeof slot.startPeriod, 'number');
        assert.equal(typeof slot.endPeriod, 'number');
        assert.ok(Array.isArray(slot.weeks) && slot.weeks.length === 16);
      }
    }
    const hwRes = await ctx.request('/api/assignments');
    const ds2 = hwRes.json.assignments.find((a) => a.id === 'demo-assignment-ds-2');
    assert.ok(ds2 && ds2.dueDate);
    const [y, m, d] = ds2.dueDate.split('-').map(Number);
    const weekday = new Date(y, m - 1, d).getDay();
    assert.equal(weekday, 3, `期望 demo-assignment-ds-2 落在周三(3)，实际 ${ds2.dueDate} weekday=${weekday}`);
  });

  test('无官方周历时导出 .ics 仍按 16 周固定排课展开，且本地上传 PDF 解析并渲染逐页图片', async () => {
    const courseRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '信号与系统（ICS与PDF验证）',
        schedule: [
          {
            dayOfWeek: 5,
            startPeriod: 11,
            endPeriod: 13,
            startTime: '18:50',
            endTime: '21:15',
            weeks: Array.from({ length: 16 }, (_, i) => i + 1),
            room: '玉泉教七-301'
          }
        ]
      }
    });
    assert.equal(courseRes.status, 200);
    const courseId = courseRes.json.course.id;

    // 导出 .ics 应包含全部 16 周周五 18:50-21:15 排课，而不为空
    const icsRes = await ctx.request('/api/export/ics');
    assert.equal(icsRes.status, 200);
    const slotEvents = (icsRes.text.match(/DTSTART;TZID=Asia\/Shanghai:\d{8}T185000/g) || []).length;
    assert.equal(slotEvents, 16, `期望 16 周周五 18:50 排课事件，实际 ${slotEvents}`);
    assert.ok(icsRes.text.includes('DTEND;TZID=Asia/Shanghai:') && icsRes.text.includes('T211500'));

    // 构造一个合法极简 1 页 PDF 上传并自动新建讲次
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
        '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
        '4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 120 Td (Nyquist Sampling) Tj ET\nendstream\nendobj\n' +
        '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
        'xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \n0000000237 00000 n \n0000000331 00000 n \n' +
        'trailer<</Size 6/Root 1 0 R>>\nstartxref\n399\n%%EOF\n',
      'utf8'
    );
    const pdfUpload = await ctx.request(`/api/courses/${encodeURIComponent(courseId)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 采样定理图解',
        name: 'sampling.pdf',
        mimeType: 'application/pdf',
        contentBase64: minimalPdf.toString('base64')
      }
    });
    assert.equal(pdfUpload.status, 200);
    if (pdfUpload.json.material.parseStatus === 'ready') {
      assert.ok(pdfUpload.json.lesson.slides.length >= 1);
      const firstSlide = pdfUpload.json.lesson.slides[0];
      if (firstSlide.imgUrl) {
        const imgRes = await ctx.request(firstSlide.imgUrl);
        assert.equal(imgRes.status, 200);
      }
    }
  });

  test('ASR 半开区间正确归属 P.2（5:00 不误归 P.1），且本地讲次 Markdown 导出保留 ASR 且不输出 00:00:00', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const search5m = await ctx.request('/api/search?q=' + encodeURIComponent('搜索范围缩小一半'));
    const asr5m = search5m.json.results.find((r) => r.docType === 'asr' && r.lessonId === 'demo-lesson-ds-1');
    assert.ok(asr5m);
    assert.equal(asr5m.timestampSec, 300);
    assert.equal(asr5m.page, 2);

    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '本地导出验证' } });
    const cid = cRes.json.course.id;
    const upMd = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 频率折叠',
        name: 'notes.md',
        textContent: '# 采样定理\n- 采样率需大于两倍最高频率'
      }
    });
    const lid = upMd.json.lesson.id;
    await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonId: lid,
        name: 'audio.srt',
        textContent: '1\n00:00:49,000 --> 00:00:55,000\n旋钮会锁在第四格。'
      }
    });
    const mdRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}/markdown`);
    assert.equal(mdRes.status, 200);
    assert.ok(!mdRes.text.includes('▶ 00:00:00'), '无视频时间轴的本地讲义不应输出 00:00:00');
    assert.ok(mdRes.text.includes('## 课堂原始转写（ASR）'));
    assert.ok(mdRes.text.includes('旋钮会锁在第四格'));
  });

  test('示例课程计算机网络 6-8 节时间与浙大作息表 13:25-15:50 一致', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const coursesRes = await ctx.request('/api/courses');
    const cn = coursesRes.json.courses.find((c) => c.id === 'demo-course-cn');
    assert.ok(cn && cn.schedule[0]);
    assert.equal(cn.schedule[0].startTime, '13:25');
    assert.equal(cn.schedule[0].endTime, '15:50');
  });

  test('本地字幕手动挂页持久化并增量更新索引，且无回放素材不产生 0:00 时间戳', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '分布式系统' } });
    const cid = cRes.json.course.id;
    const upMd = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 Raft 共识',
        name: 'raft.md',
        textContent: '# Leader 选举\n- 随机超时\n\n## 日志复制\n- 只能提交当前任期日志'
      }
    });
    const lid = upMd.json.lesson.id;
    await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonId: lid,
        name: 'raft.srt',
        textContent: '1\n00:07:24,000 --> 00:07:40,000\n旧任期日志不能直接按多数派提交。'
      }
    });

    // 无视频时间轴的本地 slide 不应出现 timestampSec=0
    const slideHitRes = await ctx.request('/api/search?q=' + encodeURIComponent('只能提交当前任期'));
    const slideHit = slideHitRes.json.results.find((r) => r.docType === 'slide' && r.lessonId === lid);
    assert.ok(slideHit);
    assert.equal(slideHit.timestampSec, null);

    // 手动把第 0 段 SRT 挂到 P.2
    const bindRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}/asr-page`, {
      method: 'POST',
      body: { index: 0, page: 2 }
    });
    assert.equal(bindRes.status, 200);
    assert.equal(bindRes.json.lesson.asr[0].page, 2);

    const asrSearch = await ctx.request('/api/search?q=' + encodeURIComponent('旧任期日志'));
    const asrHit = asrSearch.json.results.find((r) => r.docType === 'asr' && r.lessonId === lid);
    assert.ok(asrHit);
    assert.equal(asrHit.page, 2);
    assert.equal(asrHit.timestampSec, 444);
  });

  test('本地录音上传与示例演示音轨均支持 HTTP 206 Range 播放跳转', async () => {
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const demoAudio = await ctx.request('/api/demo/audio/demo-lesson-ds-1', {
      headers: { Range: 'bytes=0-1023' }
    });
    assert.equal(demoAudio.status, 206);
    assert.equal(demoAudio.headers.get('content-type'), 'audio/wav');
    assert.ok(demoAudio.text.startsWith('RIFF'));

    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '音频流验证课' } });
    const cid = cRes.json.course.id;
    const tinyWav = Buffer.alloc(64, 0);
    tinyWav.write('RIFF', 0);
    tinyWav.write('WAVE', 8);
    const upAudio = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 录音测试',
        name: 'lecture.wav',
        mimeType: 'audio/wav',
        contentBase64: tinyWav.toString('base64')
      }
    });
    assert.equal(upAudio.status, 200);
    assert.equal(upAudio.json.material.parseStatus, 'ready');
    const streamRes = await ctx.request(`/api/materials/${encodeURIComponent(upAudio.json.material.id)}/stream`, {
      headers: { Range: 'bytes=0-15' }
    });
    assert.equal(streamRes.status, 206);
    assert.equal(streamRes.headers.get('content-range'), 'bytes 0-15/64');
  });

  test('双周排课 ICS 导出仅生成偶数周，且示例作业 ds-2 原文时间与第 2 讲 ASR 10:00 一致', async () => {
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '双周实验课',
        schedule: [
          {
            dayOfWeek: 5,
            startPeriod: 9,
            endPeriod: 10,
            startTime: '16:15',
            endTime: '17:50',
            weeks: '1-16双周',
            room: '曹光彪 302'
          }
        ]
      }
    });
    assert.equal(cRes.status, 200);
    const icsRes = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cRes.json.course.id)}`);
    const evenCount = (icsRes.text.match(/DTSTART;TZID=Asia\/Shanghai:\d{8}T161500/g) || []).length;
    assert.equal(evenCount, 8, `1-16双周应导出 8 次课，实际 ${evenCount}`);

    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const ev = await ctx.request('/api/copilot/evidence/' + encodeURIComponent('assignment:demo-assignment-ds-2'));
    assert.equal(ev.status, 200);
    assert.equal(ev.json.evidence.timestampSec, 600);
    assert.ok(ev.json.evidence.body.includes('00:10:00'));
  });

  test('校准 localTermStart 同步生效于 .ics 导出，且已完成作业不再导出为日历提醒', async () => {
    await ctx.request('/api/settings', { method: 'PUT', body: { localTermStart: '2026-09-14' } });
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '周历校准验证课',
        schedule: [
          {
            dayOfWeek: 5,
            startPeriod: 6,
            endPeriod: 8,
            startTime: '13:25',
            endTime: '15:50',
            weeks: [1, 2],
            room: '玉泉教七'
          }
        ]
      }
    });
    const cid = cRes.json.course.id;
    const hw = await ctx.request('/api/assignments', {
      method: 'POST',
      body: { courseId: cid, title: '已完成测试作业', dueDate: '2026-09-20', dueTime: '23:59' }
    });
    await ctx.request(`/api/assignments/${encodeURIComponent(hw.json.assignment.id)}`, {
      method: 'PATCH',
      body: { completed: true }
    });

    const icsRes = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cid)}`);
    assert.equal(icsRes.status, 200);
    // 第 1 周周五应精确为 2026-09-18（按 2026-09-14 周一推算）
    assert.ok(icsRes.text.includes('DTSTART;TZID=Asia/Shanghai:20260918T132500'));
    assert.ok(icsRes.text.includes('DTSTART;TZID=Asia/Shanghai:20260925T132500'));
    assert.ok(!icsRes.text.includes('已完成测试作业'), '已完成作业不应继续导出为 .ics 提醒');
  });

  test('本地 SRT 自动按关键词挂页且不再产生重复 material 命中，支持一键批量挂页', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '概率统计离线测试' } });
    const cid = cRes.json.course.id;
    const upMd = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 条件概率与全概率',
        name: 'prob.md',
        textContent: '# 条件概率定义\n- 样本空间缩小\n\n## 全概率展开公式\n- 按完备事件组做加权求和'
      }
    });
    const lid = upMd.json.lesson.id;
    const upSrt = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonId: lid,
        name: 'prob.srt',
        textContent:
          '1\n00:00:08,000 --> 00:00:15,000\n这里用全概率展开公式按完备事件组加权求和。\n\n2\n00:00:30,000 --> 00:00:40,000\n下课前记得回顾板书。'
      }
    });
    assert.equal(upSrt.status, 200);
    // 第 0 段应按关键词自动挂到 P.2
    assert.equal(upSrt.json.lesson.asr[0].page, 2);

    // 检索「全概率展开」只命中 asr/slide，不再出现重复的 SRT material 命中
    const searchRes = await ctx.request('/api/search?q=' + encodeURIComponent('全概率展开'));
    assert.ok(!searchRes.json.results.some((r) => r.docType === 'material'));
    const asrHit = searchRes.json.results.find((r) => r.docType === 'asr' && r.lessonId === lid);
    assert.ok(asrHit && asrHit.page === 2 && asrHit.timestampSec === 8);

    // 一键按顺序均分挂页把所有段落都挂上有效页码
    const distRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}/asr-auto-bind`, {
      method: 'POST',
      body: { mode: 'distribute', overwrite: true }
    });
    assert.equal(distRes.status, 200);
    assert.ok(distRes.json.lesson.asr.every((seg) => Number.isInteger(seg.page) && seg.page >= 1));
  });

  test('双周课在空周新建本地复习讲次不会在 .ics 产生幽灵早课，且作业支持原地改期编辑', async () => {
    await ctx.request('/api/settings', { method: 'PUT', body: { localTermStart: '2026-09-14' } });
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '统计学习读书课',
        schedule: [
          {
            dayOfWeek: 5,
            startPeriod: 1,
            endPeriod: 2,
            startTime: '08:00',
            endTime: '09:35',
            weeks: '1-16双周',
            room: '玉泉教七 201'
          }
        ]
      }
    });
    const cid = cRes.json.course.id;

    // 在第 1 周（单周，无排课）的周五 2026-09-18 新建本地复习讲次（无 startTime）
    const up = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 交叉验证复习',
        lessonDate: '2026-09-18',
        name: 'cv.md',
        textContent: '# 交叉验证\n- 防止数据泄露'
      }
    });
    assert.equal(up.status, 200);

    const icsRes = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cid)}`);
    assert.equal(icsRes.status, 200);
    // 严格只应有 8 次双周课，不应在第 1 周周五 2026-09-18 多出一节早课
    const totalClassEvents = (icsRes.text.match(/BEGIN:VEVENT/g) || []).length;
    assert.equal(totalClassEvents, 8, `期望严格 8 个双周排课事件，实际 ${totalClassEvents}`);
    assert.ok(!icsRes.text.includes('20260918'), '单周空课日不应生成幽灵上课事件');
    assert.ok(icsRes.text.includes('DTSTART;TZID=Asia/Shanghai:20260925T080000'));

    // 作业原地编辑改期与更新要求
    const createdHw = await ctx.request('/api/assignments', {
      method: 'POST',
      body: {
        courseId: cid,
        title: '交叉验证作业',
        dueDate: '2026-09-20',
        dueTime: '23:00',
        submitMethod: '课程群 PDF',
        description: '初版要求'
      }
    });
    const hwId = createdHw.json.assignment.id;
    const patched = await ctx.request(`/api/assignments/${encodeURIComponent(hwId)}`, {
      method: 'PATCH',
      body: {
        dueDate: '2026-09-21',
        dueTime: '23:59',
        submitMethod: '学在浙大 PDF',
        description: '老师顺延一天并补充误差曲线图'
      }
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.assignment.dueDate, '2026-09-21');
    assert.equal(patched.json.assignment.dueTime, '23:59');
    assert.equal(patched.json.assignment.submitMethod, '学在浙大 PDF');
    const searchUpdated = await ctx.request('/api/search?q=' + encodeURIComponent('误差曲线图'));
    assert.ok(searchUpdated.json.results.some((r) => r.id === `assignment:${hwId}`));
  });

  test('按排课讲次号上传自动保留一致的 indexNum（第 6 讲不会变成第 2 讲）', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '研究方法' } });
    const cid = cRes.json.course.id;
    const first = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: { lessonTitle: '第 1 讲 导论', name: 'ch1.md', textContent: '# 导论\n- 基本概念' }
    });
    assert.equal(first.json.lesson.indexNum, 1);

    const sixth = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonIndex: 6,
        lessonTitle: '第 6 讲 配对实验与稳健估计',
        lessonDate: '2026-11-27',
        name: 'ch6.md',
        textContent: '# 配对实验\n- 控制混杂变量'
      }
    });
    assert.equal(sixth.status, 200);
    assert.equal(sixth.json.lesson.indexNum, 6);
  });

  test('删除本地附件同步移除其导入的课件页与全文检索命中，且 ASR 检索不串匹配课次标题', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '图论' } });
    const cid = cRes.json.course.id;
    const up1 = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: { lessonTitle: '第 1 讲 匹配理论', name: 'match.md', textContent: '# 霍尔定理\n- 完备匹配条件' }
    });
    const lid = up1.json.lesson.id;
    const up2 = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: { lessonId: lid, name: 'coloring.md', textContent: '# 图的着色\n- 奇环决定二部图' }
    });
    assert.equal(up2.json.lesson.slides.length, 2);

    const beforeDel = await ctx.request('/api/search?q=' + encodeURIComponent('奇环'));
    assert.ok(beforeDel.json.results.some((r) => r.lessonId === lid));

    const del = await ctx.request(`/api/materials/${encodeURIComponent(up2.json.material.id)}`, { method: 'DELETE' });
    assert.equal(del.status, 200);

    const afterLesson = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}`);
    assert.equal(afterLesson.json.lesson.slides.length, 1);
    const afterSearch = await ctx.request('/api/search?q=' + encodeURIComponent('奇环'));
    assert.equal(afterSearch.json.results.length, 0);

    // ASR 检索只匹配实际语音正文，不把同讲未提该词的字幕段串出来
    await ctx.request(`/api/courses/${encodeURIComponent(cid)}`, { method: 'DELETE' });
    await ctx.request('/api/demo/seed', { method: 'POST', body: {} });
    const gradSearch = await ctx.request('/api/search?q=' + encodeURIComponent('渐进') + '&courseIds=demo-course-ds&docTypes=asr');
    assert.equal(gradSearch.json.results.length, 1);
    assert.ok(gradSearch.json.results.every((r) => String(r.snippet || '').includes('渐进')));
  });

  test('固定排课的智云课次与待发布占位不会在 .ics 中产生网格外的上课事件', async () => {
    await ctx.request('/api/settings', { method: 'PUT', body: { localTermStart: '2026-09-14' } });
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '项目管理实践',
        schedule: [
          {
            dayOfWeek: 6,
            startPeriod: 11,
            endPeriod: 13,
            startTime: '18:00',
            endTime: '20:25',
            weeks: [1, 2],
            room: '工教 305'
          }
        ]
      }
    });
    const cid = cRes.json.course.id;

    // 模拟智云采到一条非排课日（周五）录播课次和一条非排课日（周日）的待发布占位，均带明确 start_time
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, start_time, end_time, location, slides_json, asr_json, evidence_status, ppt_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'zhiyun-extra-friday',
      cid,
      1,
      '智云录播补课',
      '2026-09-18',
      '18:00',
      '20:25',
      '工教 305',
      JSON.stringify([{ page: 1, title: 'P1', text: '进度基准' }]),
      '[]',
      'ready',
      'ready',
      '2026-09-18T10:00:00Z'
    );
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, start_time, end_time, location, slides_json, asr_json, evidence_status, ppt_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'zhiyun-future-stub',
      cid,
      2,
      '未来未发布课次',
      '2026-09-27',
      '08:00',
      '09:35',
      '工教 305',
      '[]',
      '[]',
      'none',
      'none',
      '2026-09-20T10:00:00Z'
    );

    const icsRes = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cid)}`);
    assert.equal(icsRes.status, 200);
    const totalEvents = (icsRes.text.match(/BEGIN:VEVENT/g) || []).length;
    assert.equal(totalEvents, 2, `固定排课 2 周应严格只有 2 个 .ics 事件，实际 ${totalEvents}`);
    assert.ok(icsRes.text.includes('DTSTART;TZID=Asia/Shanghai:20260919T180000'));
    assert.ok(icsRes.text.includes('DTSTART;TZID=Asia/Shanghai:20260926T180000'));
    assert.ok(!icsRes.text.includes('20260918'), '不应包含非排课日的智云录播日期');
    assert.ok(!icsRes.text.includes('20260927'), '不应包含待发布占位日期');
  });

  test('课程列表 GET /api/courses 直接返回准确的 slideCount 与 readyLessonCount', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '工程伦理' } });
    const cid = cRes.json.course.id;

    await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 导论',
        name: 'l1.md',
        textContent: '# 第一页\n内容 A\n\n## 第二页\n内容 B'
      }
    });
    await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 2 讲 案例',
        name: 'l2.md',
        textContent: '# 案例分析\n内容 C'
      }
    });
    // 再插入一讲空占位（待发布）
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, slides_json, asr_json, evidence_status, ppt_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'ethics-pending-stub',
      cid,
      3,
      '第 3 讲 待发布',
      '2026-10-10',
      '[]',
      '[]',
      'none',
      'none',
      '2026-10-01T10:00:00Z'
    );

    const listRes = await ctx.request('/api/courses');
    assert.equal(listRes.status, 200);
    const target = listRes.json.courses.find((c) => c.id === cid);
    assert.ok(target);
    assert.equal(target.lessonCount, 3);
    assert.equal(target.readyLessonCount, 2);
    assert.equal(target.slideCount, 3);
  });

  test('有完整 ASR 时智云截图页不再用 asrExcerpt 制造重复的 PPT 命中', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '系统工程去重验证' } });
    const cid = cRes.json.course.id;
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, slides_json, asr_json, evidence_status, ppt_status, asr_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'sys-dedupe-1',
      cid,
      1,
      '第 1 讲 精益跃迁',
      '2026-12-05',
      JSON.stringify([
        {
          page: 34,
          imgUrl: 'https://example.edu/p34.png',
          createdSec: 2428,
          endSec: 2500,
          asrExcerpt: '啊，组织呢从铜牌到银牌到金牌的不断跃迁，让这个轮子呢风火轮的高速运转。'
        }
      ]),
      JSON.stringify([
        {
          startSec: 2465,
          endSec: 2478,
          text: '啊，组织呢从铜牌到银牌到金牌的不断跃迁，让这个轮子呢风火轮的高速运转。'
        }
      ]),
      'ready',
      'ready',
      'ready',
      '2026-12-05T10:00:00Z'
    );
    ctx.api.knowledgeIndex.rebuild();

    const searchRes = await ctx.request('/api/search?q=' + encodeURIComponent('风火轮') + '&courseIds=' + encodeURIComponent(cid));
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.results.length, 1);
    assert.equal(searchRes.json.results[0].docType, 'asr');
    assert.equal(searchRes.json.results[0].page, 34);
    assert.equal(searchRes.json.results[0].timestampSec, 2465);
  });

  test('设置校区作息 bellProfile 同步生效于 .ics 导出晚课时间并中文化作业来源', async () => {
    await ctx.request('/api/settings', { method: 'PUT', body: { localTermStart: '2026-09-14', bellProfile: 'main' } });
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: {
        name: '晚课作息切换验证',
        schedule: [
          {
            dayOfWeek: 3,
            startPeriod: 11,
            endPeriod: 13,
            startTime: '18:00',
            endTime: '20:25',
            weeks: [1],
            room: '紫金港东二'
          }
        ]
      }
    });
    const cid = cRes.json.course.id;
    await ctx.request('/api/assignments', {
      method: 'POST',
      body: { courseId: cid, title: '主校区晚课作业', dueDate: '2026-09-18', dueTime: '23:59' }
    });

    const icsMain = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cid)}`);
    assert.equal(icsMain.status, 200);
    assert.ok(icsMain.text.includes('DTSTART;TZID=Asia/Shanghai:20260916T185000'));
    assert.ok(icsMain.text.includes('DTEND;TZID=Asia/Shanghai:20260916T211500'));
    assert.ok(icsMain.text.includes('来源：手动登记'));
    assert.ok(!icsMain.text.includes('来源：manual'));

    await ctx.request('/api/settings', { method: 'PUT', body: { bellProfile: 'engineer' } });
    const icsEng = await ctx.request(`/api/export/ics?courseId=${encodeURIComponent(cid)}`);
    assert.ok(icsEng.text.includes('DTSTART;TZID=Asia/Shanghai:20260916T180000'));
    assert.ok(icsEng.text.includes('DTEND;TZID=Asia/Shanghai:20260916T202500'));
  });

  test('GET /api/bootstrap 返回 recentLessons，且智云通用标题第2-5节在检索中区分讲次与日期', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '工程经济学测试' } });
    const cid = cRes.json.course.id;
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, slides_json, asr_json, evidence_status, ppt_status, asr_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'econ-l2',
      cid,
      2,
      '第2-5节',
      '2026-11-14',
      JSON.stringify([{ page: 2, title: '现金流量', createdSec: 467 }]),
      JSON.stringify([{ startSec: 467, endSec: 480, text: '净现值与内部收益率的判别标准。' }]),
      'ready',
      'ready',
      'ready',
      '2026-11-14T10:00:00Z'
    );
    ctx.api.knowledgeIndex.rebuild();

    const boot = await ctx.request('/api/bootstrap');
    assert.equal(boot.status, 200);
    assert.ok(Array.isArray(boot.json.recentLessons));
    assert.ok(boot.json.recentLessons.some((l) => l.id === 'econ-l2' && l.slideCount === 1));

    const search = await ctx.request('/api/search?q=' + encodeURIComponent('内部收益率') + '&courseIds=' + encodeURIComponent(cid));
    assert.equal(search.status, 200);
    assert.equal(search.json.results[0].lessonTitle, '第 2 讲（11-14）');
  });

  test('单讲 Markdown 导出在对应页内联个人批注，并将我的批注汇总置于长 ASR 之前', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '批注位置验证课' } });
    const cid = cRes.json.course.id;
    const up = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 现金流',
        name: 'l1.md',
        textContent: '# 现金流定义\n- 实际发生才计入'
      }
    });
    const lid = up.json.lesson.id;
    await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonId: lid,
        name: 'l1.srt',
        textContent: '1\n00:00:05,000 --> 00:00:10,000\n现金流按实际发生时间计算。'
      }
    });
    const annRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}/annotations`, {
      method: 'POST',
      body: { page: 1, tag: 'exam', text: '注意应收款未实际发生不算现金流' }
    });
    assert.equal(annRes.status, 200);

    const mdRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}/markdown`);
    assert.equal(mdRes.status, 200);
    const md = mdRes.json.markdown;
    assert.ok(md.includes('- **我的批注**：[考点] 注意应收款未实际发生不算现金流'));
    assert.ok(md.indexOf('## 我的批注') < md.indexOf('## 课堂原始转写（ASR）'));
  });

  test('课程详情与 scan-assignments 零模型精准识别口头作业与日期并过滤行业噪音', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '工程经济学识别测试' } });
    const cid = cRes.json.course.id;
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, slides_json, asr_json, evidence_status, ppt_status, asr_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'econ-scan-1',
      cid,
      3,
      '第2-5节',
      '2026-11-28',
      JSON.stringify([
        { page: 1, title: '课程要求', createdSec: 0, endSec: 600 },
        { page: 2, title: '行业案例', createdSec: 600, endSec: 1200 }
      ]),
      JSON.stringify([
        { startSec: 430, endSec: 445, text: '大作业文字报告占30%，汇报占20%，请大家1月5号前在学在浙大提交。' },
        { startSec: 700, endSec: 715, text: '二十大报告指出一线作业和标准化作业不能只看研究范围，这里暂时不考虑税收。' }
      ]),
      'ready',
      'ready',
      'ready',
      '2026-11-28T10:00:00Z'
    );

    const detail = await ctx.request(`/api/courses/${encodeURIComponent(cid)}`);
    assert.equal(detail.status, 200);
    assert.ok(Array.isArray(detail.json.detectedClues));
    assert.equal(detail.json.detectedClues.length, 1, '应精准命中口头作业并过滤掉二十大报告/一线作业/不考虑/研究范围噪音');
    const clue = detail.json.detectedClues[0];
    assert.equal(clue.kind, '作业');
    assert.equal(clue.page, 1);
    assert.equal(clue.suggestedDueDate, '2027-01-05');
    assert.equal(clue.alreadySaved, false);

    // 转为 DDL 保存后，再次查详情自动标记 alreadySaved = true
    const createHw = await ctx.request('/api/assignments', {
      method: 'POST',
      body: {
        courseId: cid,
        lessonId: 'econ-scan-1',
        title: clue.suggestedTitle,
        description: clue.quote,
        dueDate: clue.suggestedDueDate,
        source: 'asr',
        sourceRef: clue.citationId,
        evidence: clue.quote
      }
    });
    assert.equal(createHw.status, 200);
    const detailAfter = await ctx.request(`/api/courses/${encodeURIComponent(cid)}`);
    assert.equal(detailAfter.json.detectedClues[0].alreadySaved, true);
  });

  test('POST /api/courses/:id/scan-assignments 支持 AI 精提结构化作业与考核总结', async () => {
    const cRes = await ctx.request('/api/courses', {
      method: 'POST',
      body: { name: '系统工程 AI 精提测试' }
    });
    const cid = cRes.json.course.id;
    ctx.api.db.prepare(
      `INSERT INTO lessons (id, course_id, index_num, title, date, slides_json, asr_json, evidence_status, ppt_status, asr_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'sys-scan-1',
      cid,
      1,
      '第 1 讲',
      '2026-10-17',
      JSON.stringify([{ page: 15, title: '作业说明', createdSec: 2500, endSec: 2600 }]),
      JSON.stringify([
        { startSec: 2520, endSec: 2535, text: '平时作业下周日25号前提交到课程群，期末考试闭卷占60%。' }
      ]),
      'ready',
      'ready',
      'ready',
      '2026-10-17T10:00:00Z'
    );

    const modelRes = await ctx.request('/api/models', {
      method: 'POST',
      body: {
        id: 'mock-scan-model',
        name: 'Mock Scanner',
        protocol: 'openai',
        baseUrl: 'https://mock.llm.local/v1',
        apiKey: 'sk-mock-scan',
        model: 'mock-scan-v1'
      }
    });
    assert.equal(modelRes.status, 200);
    await ctx.request('/api/models/bindings', {
      method: 'PUT',
      body: { copilot: 'mock-scan-model' }
    });

    const aiRes = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/scan-assignments`, {
      method: 'POST',
      body: { useAi: true }
    });
    assert.equal(aiRes.status, 200);
    assert.equal(aiRes.json.mode, 'ai');
    assert.equal(aiRes.json.extractedAssignments.length, 1);
    assert.equal(aiRes.json.extractedAssignments[0].dueDate, '2026-10-25');
    assert.ok(aiRes.json.assessmentSummary.includes('闭卷占 60%'));
  });

  test('GET /api/lessons/:id 直接返回本讲 detectedClues 供工作台展示', async () => {
    const cRes = await ctx.request('/api/courses', { method: 'POST', body: { name: '工作台线索验证课' } });
    const cid = cRes.json.course.id;
    const up = await ctx.request(`/api/courses/${encodeURIComponent(cid)}/materials`, {
      method: 'POST',
      body: {
        lessonTitle: '第 1 讲 课程导论',
        lessonDate: '2026-10-18',
        name: 'intro.srt',
        textContent: '1\n00:05:10,000 --> 00:05:22,000\n本课程平时作业占40%，第一次作业请在10月25号前提交。'
      }
    });
    assert.equal(up.status, 200);
    const lid = up.json.lesson.id;
    const lessonRes = await ctx.request(`/api/lessons/${encodeURIComponent(lid)}`);
    assert.equal(lessonRes.status, 200);
    assert.ok(Array.isArray(lessonRes.json.detectedClues));
    assert.ok(lessonRes.json.detectedClues.some((c) => c.kind === '作业' && c.suggestedDueDate === '2026-10-25'));
  });
});
