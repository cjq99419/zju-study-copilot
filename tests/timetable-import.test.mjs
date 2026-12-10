import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createAppApi } from '../server/api.mjs';

function makeMockFetch() {
  const llmCalls = [];
  async function fetchImpl(input, init = {}) {
    const url = String(input);

    // 1. Built-in LLM endpoint
    if (url.includes('api.mock-llm.local')) {
      const body = init.body ? JSON.parse(init.body) : {};
      llmCalls.push(body);
      const userMsg = (body.messages || []).find((m) => m.role === 'user');
      const raw = String(userMsg?.content || '');
      const payload = JSON.parse(raw.slice(raw.indexOf('{')));
      const proposals = (payload.courses || []).map((c) => {
        if (c.courseId === 'KCBJ_ONLINE') {
          return {
            courseId: c.courseId,
            action: 'keep',
            reason: '线上群通知课程，无固定排课日期',
            evidence: c.officialRemark,
            warnings: ['请关注学院群通知'],
            proposedSchedule: []
          };
        }
        return {
          courseId: c.courseId,
          action: 'update',
          reason: '根据官方备注校准上课周次为第5,7,9,11,13,15,17,18周',
          evidence: c.officialRemark,
          warnings: c.officialRemark.includes('实践') ? ['含实践调研周，不在教室授课'] : [],
          proposedSchedule: [
            {
              dayOfWeek: 7,
              startPeriod: 6,
              endPeriod: 9,
              startTime: '13:25',
              endTime: '17:00',
              weeks: [5, 7, 9, 11, 13, 15, 17, 18],
              room: '工教二101'
            }
          ]
        };
      });
      return new Response(
        JSON.stringify({
          id: 'cmpl-1',
          choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ proposals }) } }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    // 2. ZJUAM login handshake
    if (url.startsWith('https://zjuam.zju.edu.cn/cas/login') && (!init.method || init.method === 'GET')) {
      if (url.includes('service=')) {
        return new Response('', {
          status: 302,
          headers: { location: 'https://yjsy.zju.edu.cn/dashboard/analysis?ticket=ST-MOCK-1' }
        });
      }
      return new Response(
        '<form id="fm1"><input type="hidden" name="execution" value="e1s1" /></form>',
        { status: 200, headers: { 'set-cookie': 'JSESSIONID=am1; Path=/; Domain=zjuam.zju.edu.cn' } }
      );
    }
    if (url.includes('/cas/v2/getPubKey')) {
      return new Response(
        JSON.stringify({
          modulus: 'c1'.repeat(64),
          exponent: '010001'
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }
      );
    }
    if (url.startsWith('https://zjuam.zju.edu.cn/cas/login') && init.method === 'POST') {
      return new Response('', {
        status: 302,
        headers: {
          location: 'https://zjuam.zju.edu.cn/cas/index',
          'set-cookie': 'iPlanetDirectoryPro=sso-ok; Path=/; Domain=zju.edu.cn'
        }
      });
    }
    if (url.endsWith('/cas/index')) {
      return new Response('logged in', { status: 200 });
    }

    // 3. yjsy validateLogin + calendar + timetable + queryById
    if (url.includes('/sys/cas/client/validateLogin')) {
      return new Response(JSON.stringify({ success: true, result: { token: 'tok-yjsy' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.includes('/system/sysJxrlXqsj/getJxrlByXnxq')) {
      if (url.includes('xq=12')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              xn: '2026',
              xq: '12',
              kssj: '2026-09-14',
              jssj: '2027-01-15',
              xdkssj: '2026-11-09',
              zcs: 18,
              pkzcs: 16,
              kszs: 2,
              xdxjKszc: 9,
              sysJxrlSjdList: []
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, result: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.includes('/py/pyKcbj/queryXskbByLoginUser')) {
      if (url.includes('pkxq=13')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              kcbMap: {
                '2': {
                  '6': [
                    {
                      kcbjId: 'KCBJ_MOD',
                      kcmc: '理论与实践专题',
                      xm: '林教授',
                      xqmc: '工程师学院',
                      jxl: '工教二',
                      cdmc: '工教二101',
                      xqj: '2',
                      ksjc: '6',
                      jsjc: '9',
                      pkxq: '13',
                      pkxqMc: '秋',
                      zc: '4'
                    }
                  ]
                },
                '7': {
                  '6': [
                    {
                      kcbjId: 'KCBJ_MOD',
                      kcmc: '理论与实践专题',
                      xm: '林教授',
                      xqmc: '工程师学院',
                      jxl: '工教二',
                      cdmc: '工教二101',
                      xqj: '7',
                      ksjc: '6',
                      jsjc: '9',
                      pkxq: '13',
                      pkxqMc: '秋',
                      zc: '2,3,4,5,6,7,8'
                    }
                  ]
                }
              },
              sjddList: [
                {
                  id: 'KCBJ_ONLINE',
                  kcmc: '专业外语实训',
                  zjjsXm: '周教授',
                  pkxq: '秋冬',
                  skxq: '工程师学院',
                  qrfqr: '2',
                  sjddBz: '上课时间地点待学院通知',
                  bz: '线上群通知'
                }
              ]
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, result: { kcbMap: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.includes('/py/pyKcbj/queryById')) {
      if (url.includes('id=KCBJ_MOD')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              id: 'KCBJ_MOD',
              bz: '上课时间：10.18、11.1、11.15、11.29、12.13、12.27、1.10、1.17。含实践调研活动。',
              skxq_dictText: '工程师学院',
              qrfqr_dictText: '非全日制',
              pkyx_dictText: '公共教学部',
              pkppzt_dictText: '学院通知',
              ypxs: 32
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, result: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }

    throw new Error(`Unexpected mock URL: ${url}`);
  }

  return { fetchImpl, llmCalls };
}

async function startApp() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-import-test-'));
  const { fetchImpl, llmCalls } = makeMockFetch();
  const api = createAppApi({
    dataDir: dir,
    fetchImpl,
    timetableBuiltinModel: {
      id: 'mock-deepseek',
      name: 'mock-deepseek',
      protocol: 'openai',
      baseUrl: 'https://api.mock-llm.local/v1',
      apiKey: 'sk-never-leak-this',
      model: 'mock-chat'
    }
  });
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
    return { status: response.status, headers: response.headers, text, json };
  };
  return {
    dir,
    api,
    server,
    base,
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

describe('主项目一键导入 API（fast / advanced）', () => {
  it('写入 courses + academicCalendar，保留原始排课与校准依据，并清理本地数据', async () => {
    const app = await startApp();
    try {
      const boot = await app.request('/api/bootstrap');
      assert.equal(boot.status, 200);
      assert.equal(boot.json.timetable.imported, false);
      assert.equal(boot.json.timetable.advancedAvailable, true);
      assert.ok(!JSON.stringify(boot.json).includes('sk-never-leak-this'));

      const fast = await app.request('/api/timetable/import', {
        method: 'POST',
        body: { username: '22500001', password: 'demo-password', mode: 'fast', academicYear: 2026 }
      });
      assert.equal(fast.status, 200);
      assert.equal(fast.json.ok, true);
      assert.equal(fast.json.mode, 'fast');
      assert.equal(app.llmCalls.length, 0);
      assert.equal(fast.json.bellProfile.isEngineerCampus, true);
      assert.equal(fast.json.summary.totalCourses, 2);
      assert.equal(fast.json.summary.unscheduledCourses, 1);

      const fastCourses = await app.request('/api/courses');
      assert.equal(fastCourses.json.courses.length, 2);
      const fastMod = fastCourses.json.courses.find((course) => course.name === '理论与实践专题');
      assert.ok(fastMod.sourceIds.yjsy);
      assert.equal(fastMod.schedule.length, 2);
      assert.equal(fastMod.rules.yjsy.rawSchedule.length, 2);
      assert.equal(fastMod.rules.yjsy.changed, false);
      assert.match(fastMod.rules.notes, /含实践调研活动/);
      const online = fastCourses.json.courses.find((course) => course.name === '专业外语实训');
      assert.equal(online.schedule.length, 0);
      assert.equal(online.rules.yjsy.unscheduled, true);

      const advanced = await app.request('/api/timetable/import', {
        method: 'POST',
        body: { username: '22500001', password: 'demo-password', mode: 'advanced', academicYear: 2026 }
      });
      assert.equal(advanced.status, 200);
      assert.equal(advanced.json.mode, 'advanced');
      assert.equal(app.llmCalls.length, 1);
      assert.equal(advanced.json.summary.calibratedCourses, 1);
      assert.ok(!JSON.stringify(advanced.json).includes('sk-never-leak-this'));

      const advancedCourses = await app.request('/api/courses');
      const mod = advancedCourses.json.courses.find((course) => course.name === '理论与实践专题');
      assert.equal(mod.schedule.length, 1);
      assert.deepEqual(mod.schedule[0].weeks, [5, 7, 9, 11, 13, 15, 17, 18]);
      assert.equal(mod.rules.yjsy.rawSchedule.length, 2);
      assert.equal(mod.rules.yjsy.changed, true);
      assert.ok(mod.rules.yjsy.reason.length > 0);

      const bootAfter = await app.request('/api/bootstrap');
      assert.equal(bootAfter.json.timetable.imported, true);
      assert.equal(bootAfter.json.timetable.mode, 'advanced');
      assert.ok(bootAfter.json.settings.academicCalendar.currentTerm.startDate);
      assert.ok(!JSON.stringify(bootAfter.json).includes('sk-never-leak-this'));

      const customSaved = await app.request('/api/timetable/model', {
        method: 'PUT',
        body: {
          mode: 'custom',
          name: '测试覆盖',
          protocol: 'openai',
          baseUrl: 'https://api.mock-llm.local/v1',
          model: 'mock-chat',
          apiKey: 'sk-custom-never-return'
        }
      });
      assert.equal(customSaved.status, 200);
      assert.equal(customSaved.json.timetable.modelMode, 'custom');
      assert.equal(customSaved.json.timetable.custom.usable, true);
      assert.ok(!JSON.stringify(customSaved.json).includes('sk-custom-never-return'));

      const cleared = await app.request('/api/local-data/clear', { method: 'POST', body: {} });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.json.counts.courses, 0);
      const bootCleared = await app.request('/api/bootstrap');
      assert.equal(bootCleared.json.timetable.imported, false);
      assert.equal(bootCleared.json.settings.academicCalendar, null);
      assert.equal(bootCleared.json.settings.timetableImport, null);
    } finally {
      await app.close();
    }
  });

  it('预览只返回候选，确认后才落库；确认页可取消单门校准', async () => {
    const app = await startApp();
    try {
      const preview = await app.request('/api/timetable/import', {
        method: 'POST',
        body: {
          username: '22500001',
          password: 'demo-password',
          mode: 'advanced',
          academicYear: 2026,
          preview: true
        }
      });
      assert.equal(preview.status, 200);
      assert.equal(preview.json.ok, true);
      assert.equal(preview.json.preview, true);
      assert.equal(preview.json.stored, false);
      assert.ok(preview.json.confirmationToken);
      assert.equal(preview.json.summary.calibratedCourses, 1);
      assert.equal(app.llmCalls.length, 1);

      const before = await app.request('/api/courses');
      assert.equal(before.json.courses.length, 0);
      const bootBefore = await app.request('/api/bootstrap');
      assert.equal(bootBefore.json.timetable.imported, false);

      const confirmed = await app.request('/api/timetable/import/confirm', {
        method: 'POST',
        body: {
          confirmationToken: preview.json.confirmationToken,
          selections: { KCBJ_MOD: false }
        }
      });
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.json.ok, true);
      assert.equal(confirmed.json.stored, true);
      assert.equal(confirmed.json.summary.calibratedCourses, 0);

      const after = await app.request('/api/courses');
      assert.equal(after.json.courses.length, 2);
      const mod = after.json.courses.find((course) => course.name === '理论与实践专题');
      assert.equal(mod.schedule.length, 2, '取消勾选后保留教务原始两段排课');
      assert.equal(mod.rules.yjsy.changed, false, '取消勾选后最终课表不采用校准');
      assert.equal(mod.rules.yjsy.calibratedSchedule.length, 1);
      const bootAfter = await app.request('/api/bootstrap');
      assert.equal(bootAfter.json.timetable.imported, true);
      assert.equal(bootAfter.json.timetable.mode, 'advanced');
      assert.equal(bootAfter.json.settings.timetableImport.summary.calibratedCourses, 0);

      const reused = await app.request('/api/timetable/import/confirm', {
        method: 'POST',
        body: { confirmationToken: preview.json.confirmationToken, selections: {} }
      });
      assert.equal(reused.status, 409);
    } finally {
      await app.close();
    }
  });
});
