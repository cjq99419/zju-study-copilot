import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTimetableLiteApp } from '../timetable-lite/server.mjs';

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

describe('Timetable Lite standalone app (Fast vs Advanced mode)', () => {
  it('supports Fast Mode (pure structured, zero LLM) and Advanced Mode (built-in LLM bz calibration) plus ICS export', async () => {
    const { fetchImpl, llmCalls } = makeMockFetch();
    const app = createTimetableLiteApp({
      fetchImpl,
      builtinModel: {
        id: 'mock-deepseek',
        name: 'mock-deepseek',
        protocol: 'openai',
        baseUrl: 'https://api.mock-llm.local/v1',
        apiKey: 'sk-never-leak-this',
        model: 'mock-chat'
      }
    });

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
      // 1. Static HTML & /api/config never leak API key
      const htmlRes = await fetch(`${base}/`);
      assert.equal(htmlRes.status, 200);
      assert.ok((await htmlRes.text()).includes('浙大研究生课表生成'));

      const cfgRes = await fetch(`${base}/api/config`);
      const cfg = await cfgRes.json();
      assert.equal(cfg.advancedAvailable, true);
      assert.equal(cfg.modelName, 'mock-deepseek');
      assert.ok(!JSON.stringify(cfg).includes('sk-never-leak-this'));

      // 2. Fast Mode: zero LLM calls, pure structured schedule + sjddList unscheduled course
      const fastRes = await fetch(`${base}/api/timetable/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({
          username: '22500001',
          password: 'demo-password',
          mode: 'fast',
          academicYear: 2026
        })
      });
      assert.equal(fastRes.status, 200);
      const fastJson = await fastRes.json();
      assert.equal(fastJson.ok, true);
      assert.equal(fastJson.mode, 'fast');
      assert.equal(llmCalls.length, 0);
      assert.equal(fastJson.bellProfile.profileId, 'engineer');
      assert.equal(fastJson.bellProfile.periods[5].end, '14:10'); // Period 6 exact Engineer College time
      assert.equal(fastJson.bellProfile.periods[10].start, '18:00'); // Period 11 exact Engineer College time
      assert.equal(fastJson.courses.length, 2);

      const fastMod = fastJson.courses.find((c) => c.id === 'KCBJ_MOD');
      assert.equal(fastMod.useCalibrated, false);
      assert.equal(fastMod.rawSchedule.length, 2); // Untouched Tuesday + Sunday raw slots
      assert.equal(fastMod.meta.scheduleStatus, '学院通知');

      const fastOnline = fastJson.courses.find((c) => c.id === 'KCBJ_ONLINE');
      assert.deepEqual(fastOnline.rawSchedule, []);
      assert.ok(fastOnline.remark.includes('上课时间地点待学院通知'));

      // 3. Advanced Mode: calls built-in LLM once, calibrates schedule while preserving rawSchedule
      const advRes = await fetch(`${base}/api/timetable/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({
          username: '22500001',
          password: 'demo-password',
          mode: 'advanced',
          academicYear: 2026
        })
      });
      assert.equal(advRes.status, 200);
      const advJson = await advRes.json();
      assert.equal(advJson.ok, true);
      assert.equal(advJson.mode, 'advanced');
      assert.equal(llmCalls.length, 1);
      assert.equal(advJson.summary.calibratedCourses, 1);

      const advMod = advJson.courses.find((c) => c.id === 'KCBJ_MOD');
      assert.equal(advMod.useCalibrated, true);
      assert.equal(advMod.rawSchedule.length, 2);
      assert.equal(advMod.calibratedSchedule.length, 1);
      assert.deepEqual(advMod.calibratedSchedule[0].weeks, [5, 7, 9, 11, 13, 15, 17, 18]);
      assert.equal(advMod.calibration.warnings.length, 1);

      // 4. ICS export works directly from active courses
      const icsRes = await fetch(`${base}/api/timetable/ics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({
          termStartDate: advJson.calendarTerm.startDate,
          courses: advJson.courses.map((c) => ({
            id: c.id,
            name: c.name,
            teacher: c.teacher,
            location: c.location,
            schedule: c.useCalibrated ? c.calibratedSchedule : c.rawSchedule
          }))
        })
      });
      assert.equal(icsRes.status, 200);
      const icsText = await icsRes.text();
      assert.ok(icsText.includes('BEGIN:VCALENDAR'));
      assert.ok(icsText.includes('理论与实践专题'));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
