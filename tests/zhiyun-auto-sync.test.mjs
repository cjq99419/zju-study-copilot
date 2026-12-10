import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { openDatabase, createSettingsStore } from '../server/db.mjs';
import { createZhiyunAutoSync } from '../server/zju/zhiyun-auto-sync.mjs';
import { createAppApi } from '../server/api.mjs';

function insertCourse(db, { name = '工程管理导论', yjsy = true } = {}) {
  const id = `course_${randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO courses(id,name,code,teacher,semester,campus,location,credits,color,source_ids,schedule_json,rules_json,source_locked,is_demo,last_synced_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)`
  ).run(
    id,
    name,
    'GM101',
    '林教授',
    '2026-2027 秋冬',
    '紫金港',
    '教九-305',
    2,
    '#1D5BBF',
    JSON.stringify(yjsy ? { yjsy: 'mock' } : {}),
    '[]',
    '{}',
    '',
    now
  );
  return id;
}

function fakeBinding() {
  const calls = { discover: 0, bind: 0 };
  return {
    calls,
    service: {
      getActiveBinding: () => null,
      discover: async () => {
        calls.discover += 1;
        return {
          ok: true,
          autoBindable: true,
          candidates: [
            {
              zhiyunCourseId: 'zc-auto',
              title: '工程管理导论',
              teacher: '林教授',
              score: 105,
              autoBindable: true
            }
          ]
        };
      },
      bind: (_courseId, payload) => {
        calls.bind += 1;
        return {
          ok: true,
          binding: {
            id: 'binding-auto',
            courseId: payload.courseId || '',
            zhiyunCourseId: payload.zhiyunCourseId,
            title: payload.title,
            teacher: payload.teacher,
            source: 'auto',
            status: 'active'
          }
        };
      }
    }
  };
}

function fakeCollector(db) {
  const calls = [];
  return {
    calls,
    service: {
      startCollection: async (courseId) => {
        calls.push(courseId);
        putJob(db, 'job-auto', courseId, 'queued');
        return {
          ok: true,
          job: { id: 'job-auto', status: 'queued' },
          binding: { id: 'binding-auto' }
        };
      }
    }
  };
}

function wait(ms = 30) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function putJob(db, id, courseId, status = 'queued') {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO collection_jobs(id,course_id,binding_id,mode,status,stage,total,done,details_json,error,created_at,started_at,finished_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, stage=excluded.stage, done=excluded.done, error=excluded.error, updated_at=excluded.updated_at`
  ).run(id, courseId, 'binding-auto', 'update', status, status === 'queued' ? '等待开始' : '已完成', 5, status === 'queued' ? 0 : 5, '{}', '', now, now, status === 'queued' ? '' : now, now);
}

describe('智云零模型后台自动同步', () => {
  it('导入后自动绑定并入队；任务完成后安排下一次增量检查', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-auto-'));
    const db = openDatabase(dir);
    const settingsStore = createSettingsStore(db);
    settingsStore.update({ zhiyunAutoSync: { enabled: true, intervalMinutes: 45, quietHours: { enabled: false, start: '23:00', end: '07:00' } } });
    const courseId = insertCourse(db);
    const binding = fakeBinding();
    const collector = fakeCollector(db);
    let clock = new Date('2026-12-10T12:00:00+08:00');
    const sync = createZhiyunAutoSync({
      db,
      settingsStore,
      bindingService: binding.service,
      collector: collector.service,
      autoStart: false,
      now: () => clock
    });
    try {
      sync.onCoursesImported([courseId]);
      await wait(50);
      assert.equal(binding.calls.discover, 1);
      assert.equal(binding.calls.bind, 1);
      assert.equal(collector.calls.length, 1);
      assert.equal(sync.getState(courseId).status, 'queued');
      assert.equal(sync.getState(courseId).jobId, 'job-auto');

      putJob(db, 'job-auto', courseId, 'success');
      await sync.runOnce({ force: false });
      const state = sync.getState(courseId);
      assert.equal(state.status, 'ready');
      assert.ok(state.nextCheckAt);
      assert.ok(new Date(state.nextCheckAt).getTime() > new Date('2026-12-10T12:00:00+08:00').getTime());

      // 未到下一次检查时间：不重复采集。
      await sync.runOnce({ force: false });
      assert.equal(collector.calls.length, 1);

      // 到点后自动增量：再次入队。
      clock = new Date('2026-12-10T12:46:00+08:00');
      await sync.runOnce({ force: false });
      assert.equal(collector.calls.length, 2);
    } finally {
      sync.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('歧义平行班只标记待确认，不自动绑定、不入队', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-auto-bind-'));
    const db = openDatabase(dir);
    const settingsStore = createSettingsStore(db);
    const courseId = insertCourse(db);
    const binding = fakeBinding();
    binding.service.discover = async () => {
      binding.calls.discover += 1;
      return {
        ok: true,
        autoBindable: false,
        candidates: [
          { zhiyunCourseId: 'a', title: '工程管理导论', teacher: '林教授', score: 90 },
          { zhiyunCourseId: 'b', title: '工程管理导论', teacher: '林教授', score: 90 }
        ]
      };
    };
    const collector = fakeCollector(db);
    const sync = createZhiyunAutoSync({
      db,
      settingsStore,
      bindingService: binding.service,
      collector: collector.service,
      autoStart: false
    });
    try {
      sync.onCoursesImported([courseId]);
      await wait(50);
      assert.equal(sync.getState(courseId).status, 'needs_binding');
      assert.equal(binding.calls.bind, 0);
      assert.equal(collector.calls.length, 0);
    } finally {
      sync.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('后台关闭时不采集；认证失败时暂停且不反复启动', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-auto-off-'));
    const db = openDatabase(dir);
    const settingsStore = createSettingsStore(db);
    settingsStore.update({ zhiyunAutoSync: { enabled: false, intervalMinutes: 60, quietHours: { enabled: false, start: '23:00', end: '07:00' } } });
    const courseId = insertCourse(db);
    const binding = fakeBinding();
    const collector = fakeCollector(db);
    const sync = createZhiyunAutoSync({
      db,
      settingsStore,
      bindingService: binding.service,
      collector: collector.service,
      autoStart: false
    });
    try {
      await sync.runOnce({ force: false });
      assert.equal(collector.calls.length, 0);
      sync.onCoursesImported([courseId]);
      await wait(50);
      assert.equal(sync.getState(courseId).status, 'disabled');
      assert.equal(collector.calls.length, 0);

      settingsStore.update({ zhiyunAutoSync: { enabled: true, intervalMinutes: 60, quietHours: { enabled: false, start: '23:00', end: '07:00' } } });
      binding.service.discover = async () => {
        throw Object.assign(new Error('智云课堂登录失败：需要重新登录'), { status: 401 });
      };
      await sync.runOnce({ force: true });
      const state = sync.getState(courseId);
      assert.equal(state.status, 'auth_required');
      assert.equal(collector.calls.length, 0);
    } finally {
      sync.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('课表导入触发自动入队（HTTP E2E）', () => {
  it('导入成功后自动调用智云队列，不等待用户逐门点击', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zsc-auto-api-'));
    const api = createAppApi({ dataDir: dir });
    const courseId = insertCourse(api.db, { name: '自动入队测试课' });
    const discovery = [];
    const collections = [];
    api.zhiyunBinding.discover = async (id) => {
      discovery.push(id);
      return {
        ok: true,
        autoBindable: true,
        candidates: [{ zhiyunCourseId: 'zc-auto', title: '自动入队测试课', teacher: '林教授', score: 100 }]
      };
    };
    api.zhiyunBinding.bind = (id, payload) => {
      return { ok: true, binding: { id: 'binding-auto', courseId: id, zhiyunCourseId: payload.zhiyunCourseId, title: payload.title, teacher: payload.teacher, status: 'active' } };
    };
    api.zhiyunCollector.startCollection = async (id) => {
      collections.push(id);
      putJob(api.db, 'job-import', id, 'queued');
      return { ok: true, job: { id: 'job-import', status: 'queued' }, binding: { id: 'binding-auto' } };
    };
    api.timetableImporter.importTimetable = async () => ({ ok: true, stored: true, courses: [] });

    const server = http.createServer((req, res) => {
      api.handle(req, res).catch((error) => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: error.message }));
      });
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const response = await fetch(`${base}/api/timetable/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: '{}'
      });
      assert.equal(response.status, 200);
      let state = null;
      for (let i = 0; i < 40; i += 1) {
        await wait(25);
        const status = await fetch(`${base}/api/zhiyun/sync/status?courseId=${encodeURIComponent(courseId)}`);
        const body = await status.json();
        state = (body.states || []).find((item) => item.courseId === courseId) || null;
        if (state && state.jobId) break;
      }
      assert.ok(discovery.length >= 1);
      assert.ok(collections.includes(courseId));
      assert.equal(state.status, 'queued');
      assert.equal(state.jobId, 'job-import');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      api.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
