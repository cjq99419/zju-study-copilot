/**
 * tests/copilot-exporters.test.mjs
 *
 * 覆盖三块新功能：
 *   1. FTS5 中文知识索引（tokenizeCjk / rebuild / search / getEvidence / stats）
 *   2. 多协议工具调用 Copilot（mock streamFn，不需要 Worker B 的 LLM 层）
 *   3. ICS 导出（RFC 5545）与 Obsidian Markdown 导出（含真实写盘）
 *
 * 全部离线：临时目录里的 SQLite + 注入的假模型，不联网、不读真实凭证。
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase } from '../server/db.mjs';
import { tokenizeCjk, buildIndexTerms, buildMatchQuery, createKnowledgeIndex } from '../server/copilot/index-store.mjs';
import { createStudyCopilot } from '../server/copilot/agent.mjs';
import { exportScheduleToIcs, escapeIcsText, foldIcsLine, parseWeekNumbers } from '../server/exporters/ics.mjs';
import {
  renderLessonMarkdown,
  renderCourseBundleMarkdown,
  exportToObsidianVault,
  formatReplayTimestamp
} from '../server/exporters/markdown.mjs';

/* ================================ 测试夹具 ================================= */

const CLEANUP = [];
after(() => {
  for (const entry of CLEANUP) {
    try {
      entry.db?.close?.();
    } catch {
      /* 已关闭 */
    }
    try {
      rmSync(entry.dir, { recursive: true, force: true });
    } catch {
      /* 忽略清理失败 */
    }
  }
});

const FIXED_TIME = '2026-09-01T00:00:00.000Z';

/**
 * 全虚构数据集：课程、教师、课件、作业都是编的，不含任何真实学生信息。
 */
function seed(db) {
  const insertCourse = db.prepare(`INSERT INTO courses(
    id,name,code,teacher,semester,campus,location,credits,color,source_ids,
    schedule_json,rules_json,source_locked,is_demo,last_synced_at,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  insertCourse.run(
    'c-ds', '数据结构与算法', 'CS101', '林教授', '2026-2027 秋冬', '紫金港', '东1-201', 3, '#1D5BBF', '{}',
    JSON.stringify([
      {
        dayOfWeek: 3,
        startPeriod: '6-7',
        endPeriod: '7',
        startTime: '14:00',
        endTime: '15:35',
        weeks: '1-3',
        room: '东1-201',
        termLabel: '秋冬'
      }
    ]),
    JSON.stringify({
      attendance: '随机点名，缺勤超过三次取消考试资格',
      assessment: '平时 30% + 期末 70%',
      submission: '作业通过学在浙大提交，PDF 格式',
      notes: '建议先修 C 语言',
      links: [{ title: '课程主页', url: 'https://example.edu/cs101' }]
    }),
    0, 0, FIXED_TIME, FIXED_TIME
  );

  insertCourse.run(
    'c-prob', '概率论与数理统计', 'MA201', '周教授', '2026-2027 秋冬', '紫金港', '西2-105', 2.5, '#1D5BBF', '{}',
    '[]',
    JSON.stringify({ assessment: '闭卷考试 70% + 平时 30%' }),
    0, 0, FIXED_TIME, FIXED_TIME
  );

  const insertLesson = db.prepare(`INSERT INTO lessons(
    id,course_id,index_num,title,date,start_time,end_time,location,lecturer,
    zhiyun_course_id,zhiyun_sub_id,replay_url,asr_status,ppt_status,note_status,
    summary,notes_json,slides_json,asr_json,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  insertLesson.run(
    'l-ds-1', 'c-ds', 1, '第 1 讲 绪论与复杂度', '2026-09-14', '08:00', '09:35', '东1-201', '林教授',
    '', '', 'https://classroom.example.edu/replay/ds-1', 'ready', 'ready', 'ready',
    '本讲介绍课程安排、算法与程序的区别，以及大 O 记号。',
    JSON.stringify({
      keyTakeaways: ['算法是解决问题的有限步骤序列', '大 O 记号描述渐进上界'],
      detailed: '复杂度分析关注输入规模趋于无穷时的增长率。',
      exam: '考点：给出代码判断时间复杂度。',
      outline: '1. 算法与程序\n2. 渐进记号'
    }),
    JSON.stringify([
      {
        page: 12,
        title: '复杂度记号',
        pptBullets: ['O 表示渐进上界', 'Ω 表示渐进下界'],
        teacherNote: '老师强调 O(1) 也要考虑常数项',
        createdSec: 2058,
        endSec: 2400
      }
    ]),
    JSON.stringify([
      { startSec: 0, endSec: 90, text: '我们先把课程安排讲清楚，作业用学在浙大提交。' },
      { startSec: 1200, endSec: 1260, text: '大 O 记号描述的是输入规模趋于无穷时的增长率。' }
    ]),
    FIXED_TIME
  );

  insertLesson.run(
    'l-ds-2', 'c-ds', 2, '第 2 讲 树与二叉树', '2026-09-21', '08:00', '09:35', '东1-201', '林教授',
    '', '', 'https://classroom.example.edu/replay/ds-2', 'ready', 'ready', 'ready',
    '本讲从树的定义讲到二叉树的性质与存储方式。',
    JSON.stringify({
      keyTakeaways: ['二叉树每个结点最多两棵子树', '完全二叉树只允许最后一层不满且靠左'],
      detailed: '树是 n 个结点的有限集合，有且仅有一个根。'
    }),
    JSON.stringify([
      {
        page: 12,
        title: '二叉树的性质',
        pptBullets: ['每个结点最多两棵子树', '第 i 层最多 2^{i-1} 个结点'],
        teacherNote: '满二叉树与完全二叉树不是一回事',
        asrExcerpt: '完全二叉树只允许最后一层不满且靠左。',
        createdSec: 1800,
        endSec: 2100
      }
    ]),
    JSON.stringify([
      { startSec: 0, endSec: 60, text: '今天我们讲树的基本概念。' },
      { startSec: 3540, endSec: 3600, text: '动态规划的核心前提之一是最优子结构。' }
    ]),
    FIXED_TIME
  );

  insertLesson.run(
    'l-ds-3', 'c-ds', 3, '第 3 讲 图与最短路径', '2026-10-05', '08:00', '09:35', '东1-201', '林教授',
    '', '', 'https://classroom.example.edu/replay/ds-3', 'none', 'none', 'none',
    '介绍图的表示、广度优先搜索与 Dijkstra 算法。',
    '{}', '[]', '[]', FIXED_TIME
  );

  insertLesson.run(
    'l-prob-1', 'c-prob', 1, '第 1 讲 概率空间与公理', '2026-09-15', '10:00', '11:35', '西2-105', '周教授',
    '', '', '', 'none', 'none', 'none',
    '样本空间、事件域与三条概率公理。',
    JSON.stringify({ keyTakeaways: ['概率是非负的', '样本空间概率为 1'] }),
    '[]', '[]', FIXED_TIME
  );

  const insertAssignment = db.prepare(`INSERT INTO assignments(
    id,course_id,lesson_id,title,description,due_date,due_time,due_text,submit_method,
    source,source_ref,evidence,confidence,completed,submitted_remote,attachments_json,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  insertAssignment.run(
    'a-ds-1', 'c-ds', 'l-ds-1', '作业 1：复杂度分析',
    '阅读教材第 1—2 章，完成习题 1.3 和 1.7，或选择其中一道写成完整推导。\n提交格式：PDF。',
    '2026-10-19', '', '10月19日 24:00', '学在浙大作业区',
    'courses', '[PPT P.12]', '课件第 12 页：作业 1 于 10 月 19 日 24:00 前提交',
    'high', 0, 0, '[]', FIXED_TIME
  );

  insertAssignment.run(
    'a-ds-2', 'c-ds', 'l-ds-2', '作业 2：树与二叉树, 含编程题; 需手写推导',
    '完成习题 2.1, 2.3; 提交 PDF。\n第二行：注意边界条件。',
    '2026-10-26', '23:59', '', '学在浙大作业区',
    'asr', '[回放 00:59:30]', '老师在第 2 讲结尾布置',
    'high', 0, 0, '[]', FIXED_TIME
  );

  insertAssignment.run(
    'a-prob-1', 'c-prob', '', '作业 1：概率公理与条件概率',
    '习题 1.2、1.5，建议手写后扫描。',
    '2026-10-22', '', '10月22日', '课程网站',
    'courses', '[PPT P.4]', '课件第 4 页',
    'high', 1, 1, '[]', FIXED_TIME
  );

  const insertMaterial = db.prepare(`INSERT INTO materials(
    id,course_id,lesson_id,name,mime_type,size,sha256,local_path,remote_url,
    source,parse_status,parser_id,parsed_parts_json,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  insertMaterial.run(
    'm-ds-1', 'c-ds', 'l-ds-1', '第1章-绪论.pdf', 'application/pdf', 245760, '', '', '',
    'courses', 'ready', 'pdf',
    JSON.stringify([
      { page: 3, title: '算法与程序', text: '算法是解决问题的有限步骤序列，程序是算法的实现。' },
      { page: 4, title: '时间复杂度', text: '时间复杂度记作 T(n)=O(f(n))，描述增长率上界。' }
    ]),
    FIXED_TIME
  );

  insertMaterial.run(
    'm-ds-2', 'c-ds', '', '参考书-算法导论.pdf', 'application/pdf', 10485760, '', '', '',
    'local', 'ready', 'pdf',
    JSON.stringify([{ page: 1, text: '动态规划通常要求最优子结构。' }]),
    FIXED_TIME
  );

  insertMaterial.run(
    'm-prob-1', 'c-prob', '', '概率论讲义.pdf', 'application/pdf', 512000, '', '', '',
    'courses', 'ready', 'pdf',
    JSON.stringify([{ page: 2, text: '概率公理包括非负性、规范性和可列可加性。' }]),
    FIXED_TIME
  );
}

function makeDatabase() {
  const dir = mkdtempSync(path.join(tmpdir(), 'zsc-copilot-'));
  const db = openDatabase(path.join(dir, 'data'));
  seed(db);
  CLEANUP.push({ db, dir });
  return { db, dir };
}

const shared = makeDatabase();
const index = createKnowledgeIndex(shared.db);
index.rebuild();

function makeVaultDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'zsc-vault-'));
  CLEANUP.push({ dir });
  return dir;
}

function collectEvents() {
  const events = [];
  const emit = (event) => events.push(event);
  return { events, emit };
}

function makeModel(overrides = {}) {
  return {
    id: 'mock-model-1',
    name: 'Mock 模型',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'test-key',
    model: 'mock-model',
    maxTokens: 1024,
    temperature: 0.2,
    timeoutMs: 5000,
    ...overrides
  };
}

/**
 * 造一个按脚本回放的假 streamFn。
 * 每一步：{deltas?: string[], content?: string, toolCalls?: any[], finishReason?: string}
 */
function makeStream(script, inspector = null) {
  let cursor = 0;
  return async function mockStream(model, options) {
    const step = script[Math.min(cursor, script.length - 1)];
    cursor += 1;
    if (inspector) inspector.push({ model, options, messages: options.messages.map((message) => ({ ...message })) });
    for (const delta of step.deltas || []) options.onTextDelta?.(delta);
    return {
      content: step.content ?? '',
      toolCalls: step.toolCalls ?? [],
      finishReason: step.finishReason ?? ((step.toolCalls || []).length ? 'tool_calls' : 'stop'),
      usage: { prompt_tokens: 128, completion_tokens: 64 }
    };
  };
}

/* ============================ 1. 中文分词 & 索引 =========================== */

describe('tokenizeCjk', () => {
  test('把中文切成重叠双字，拉丁字母与数字转小写', () => {
    const tokens = tokenizeCjk('数据结构与算法').split(' ');
    assert.deepEqual(tokens, ['数据', '据结', '结构', '构与', '与算', '算法']);
    assert.equal(tokenizeCjk('PPT v2 课件'), 'ppt v2 课件');
    assert.equal(tokenizeCjk(''), '');
    assert.equal(tokenizeCjk(null), '');
  });

  test('单字保留，标点被丢弃', () => {
    assert.equal(tokenizeCjk('栈'), '栈');
    assert.equal(tokenizeCjk('时间复杂度：O(n)——很好！'), '时间 间复 复杂 杂度 o n 很好');
  });

  test('全角字母数字先做 NFKC 归一化', () => {
    assert.equal(tokenizeCjk('Ｏ（ｎ）'), 'o n');
  });

  test('索引词条在 bigram 后追加单字，保证单字可召回', () => {
    const terms = buildIndexTerms('栈与队列').split(' ');
    assert.deepEqual(terms.slice(0, 3), ['栈与', '与队', '队列']);
    assert.ok(terms.includes('栈'));
    assert.ok(terms.includes('队'));
    assert.ok(terms.includes('列'));
  });

  test('MATCH 表达式把每个连续片段写成短语并用 AND 连接', () => {
    assert.equal(buildMatchQuery('数据结构 复杂度'), 'terms : ("数据 据结 结构" AND "复杂 杂度")');
    assert.equal(buildMatchQuery(''), '');
  });
});

describe('createKnowledgeIndex', () => {
  test('rebuild 索引课程 / 课次 / PPT / ASR / 作业 / 资料', () => {
    const stats = index.rebuild();
    assert.equal(stats.courses, 2);
    assert.equal(stats.lessons, 4);
    assert.equal(stats.slides, 2);
    assert.equal(stats.asrChunks, 4);
    assert.equal(stats.assignments, 3);
    assert.equal(stats.materials, 4);
    assert.equal(stats.totalDocs, 2 + 4 + 2 + 4 + 3 + 4);
    assert.deepEqual(index.stats(), stats);
  });

  test('中文全文检索命中 ASR 原文', () => {
    const { results } = index.search({ query: '最优子结构' });
    assert.ok(results.length >= 1);
    const asr = results.find((row) => row.id === 'asr:l-ds-2:1');
    assert.ok(asr, '应该能检索到第 2 讲第 2 段 ASR');
    assert.equal(asr.docType, 'asr');
    assert.equal(asr.courseId, 'c-ds');
    assert.equal(asr.courseName, '数据结构与算法');
    assert.equal(asr.lessonId, 'l-ds-2');
    assert.equal(asr.lessonTitle, '第 2 讲 树与二叉树');
    assert.equal(asr.timestampSec, 3540);
    assert.equal(asr.replayUrl, 'https://classroom.example.edu/replay/ds-2');
    assert.match(asr.body, /最优子结构/);
    assert.equal(typeof asr.score, 'number');
  });

  test('多字词用 bigram 短语做近似精确匹配', () => {
    const { results } = index.search({ query: '二叉树的性质' });
    assert.ok(results.length >= 1);
    assert.equal(results[0].id, 'slide:l-ds-2:p12');
  });

  test('按课程过滤', () => {
    const scoped = index.search({ query: '概率公理', courseIds: ['c-ds'] });
    assert.equal(scoped.results.length, 0);
    const prob = index.search({ query: '概率公理', courseIds: ['c-prob'] });
    assert.ok(prob.results.length >= 1);
    assert.ok(prob.results.every((row) => row.courseId === 'c-prob'));
  });

  test('按文档类型过滤', () => {
    const onlyAssignments = index.search({ query: '作业', docTypes: ['assignment'], limit: 20 });
    assert.ok(onlyAssignments.results.length >= 2);
    assert.ok(onlyAssignments.results.every((row) => row.docType === 'assignment'));
  });

  test('空查询返回空结果而不是报错', () => {
    assert.deepEqual(index.search({ query: '   ' }).results, []);
    assert.deepEqual(index.search({}).results, []);
  });

  test('limit 与 score 排序', () => {
    const { results } = index.search({ query: '动态规划', limit: 1 });
    assert.ok(results.length <= 1);
    const many = index.search({ query: '二叉树', limit: 20 }).results;
    for (let i = 1; i < many.length; i += 1) {
      assert.ok(many[i - 1].score >= many[i].score, '结果必须按 score 降序');
    }
  });

  test('getEvidence 取回完整原文与元信息', () => {
    const evidence = index.getEvidence('slide:l-ds-2:p12');
    assert.ok(evidence);
    assert.equal(evidence.docType, 'slide');
    assert.equal(evidence.page, 12);
    assert.equal(evidence.timestampSec, 1800);
    assert.equal(evidence.lessonId, 'l-ds-2');
    assert.match(evidence.body, /每个结点最多两棵子树/);
    assert.match(evidence.body, /满二叉树与完全二叉树不是一回事/);
    assert.equal(index.getEvidence('slide:不存在:p1'), null);
    assert.equal(index.getEvidence(''), null);
  });

  test('URL 编码过的 citation id 也能解析', () => {
    const evidence = index.getEvidence(encodeURIComponent('asr:l-ds-2:1'));
    assert.ok(evidence);
    assert.equal(evidence.id, 'asr:l-ds-2:1');
  });

  test('重建后旧内容消失、新内容可见', () => {
    const { db, dir } = makeDatabase();
    try {
      const freshIndex = createKnowledgeIndex(db);
      freshIndex.rebuild();
      assert.ok(freshIndex.search({ query: '事件域' }).results.length >= 1);

      db.prepare('UPDATE lessons SET summary = ? WHERE id = ?').run('这一讲改名成了测度论初步。', 'l-prob-1');
      freshIndex.rebuild();

      assert.equal(freshIndex.search({ query: '事件域' }).results.length, 0);
      assert.ok(freshIndex.search({ query: '测度论' }).results.length >= 1);
      assert.equal(freshIndex.stats().totalDocs, 19);
      assert.equal(dir.length > 0, true);
    } finally {
      db.close();
    }
  });

  test('rebuild 是幂等的，不会重复插入', () => {
    const before = index.stats().totalDocs;
    index.rebuild();
    index.rebuild();
    assert.equal(index.stats().totalDocs, before);
  });
});

/* ============================== 2. Copilot Agent =========================== */

describe('createStudyCopilot', () => {
  const llmStore = { resolveForRole: (role) => (role === 'copilot' ? makeModel() : null) };

  test('多步工具循环：调用工具、清掉前言、保留真实引用并持久化消息', async () => {
    const { events, emit } = collectEvents();
    const calls = [];
    const streamFn = makeStream(
      [
        {
          deltas: ['我先', '看看你的课程。'],
          toolCalls: [{ id: 'call_1', name: 'list_my_courses', arguments: {} }],
          finishReason: 'tool_calls'
        },
        {
          deltas: ['[数据结构与算法](cite://course:c-ds) 由林教授授课。'],
          finishReason: 'stop'
        }
      ],
      calls
    );

    const copilot = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmStore,
      streamFn
    });

    const result = await copilot.ask({
      messages: [{ role: 'user', content: '我这学期有哪些课？' }],
      sessionId: 'session-basic',
      emit
    });

    assert.equal(result.ok, true);
    assert.equal(result.steps, 2);
    assert.match(result.content, /\[数据结构与算法\]\(cite:\/\/course:c-ds\)/);
    assert.equal(result.citations.length, 1);
    assert.equal(result.citations[0].id, 'course:c-ds');
    assert.equal(result.citations[0].docType, 'course');
    assert.equal(result.citations[0].courseName, '数据结构与算法');

    const types = events.map((event) => event.type);
    assert.ok(types.includes('status'));
    assert.ok(types.includes('text'));
    assert.ok(types.includes('reset_text'), '工具调用前的前言需要被清掉');
    assert.ok(types.includes('citations'));
    assert.ok(types.includes('done'));

    const reset = events.find((event) => event.type === 'reset_text');
    assert.equal(reset.text, '');

    const streamed = events.filter((event) => event.type === 'text').map((event) => event.text).join('');
    assert.match(streamed, /我先看看你的课程。/);
    assert.match(streamed, /数据结构与算法/);

    // 第二轮请求里必须带上工具结果，模型才能据实作答。
    assert.equal(calls.length, 2);
    const toolMessage = calls[1].messages.find((message) => message.role === 'tool');
    assert.ok(toolMessage, '第二轮应包含 tool 消息');
    assert.equal(toolMessage.tool_call_id, 'call_1');
    assert.match(toolMessage.content, /数据结构与算法/);
    assert.match(toolMessage.content, /待完成|pendingAssignments/);

    // 两轮问答都要落库。
    const rows = shared.db
      .prepare('SELECT role, content, citations_json FROM copilot_messages WHERE session_id = ? ORDER BY rowid')
      .all('session-basic');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].role, 'user');
    assert.equal(rows[0].content, '我这学期有哪些课？');
    assert.equal(rows[1].role, 'assistant');
    assert.equal(rows[1].content, result.content);
    assert.equal(JSON.parse(rows[1].citations_json)[0].id, 'course:c-ds');
  });

  test('检索工具 + read_evidence：引用落到正确的 ASR 片段', async () => {
    const { events, emit } = collectEvents();
    const calls = [];
    const streamFn = makeStream(
      [
        {
          toolCalls: [
            {
              id: 'call_search',
              name: 'search_study_materials',
              arguments: { query: '最优子结构', docTypes: ['asr'], limit: 5 }
            }
          ]
        },
        {
          toolCalls: [{ id: 'call_read', name: 'read_evidence', arguments: { ids: ['asr:l-ds-2:1'] } }]
        },
        {
          deltas: ['第 2 讲提到动态规划的核心前提之一是最优子结构。[第 2 讲 ASR 00:59:00](cite://asr:l-ds-2:1)'],
          finishReason: 'stop'
        }
      ],
      calls
    );

    const copilot = createStudyCopilot({ db: shared.db, knowledgeIndex: index, llmStore, streamFn });
    const result = await copilot.ask({
      messages: [{ role: 'user', content: '最优子结构在第几讲出现过？' }],
      sessionId: 'session-search',
      emit
    });

    assert.equal(result.ok, true);
    assert.equal(result.steps, 3);
    assert.equal(result.citations.length, 1);
    assert.equal(result.citations[0].id, 'asr:l-ds-2:1');
    assert.equal(result.citations[0].docType, 'asr');
    assert.equal(result.citations[0].timestampSec, 3540);
    assert.equal(result.citations[0].replayUrl, 'https://classroom.example.edu/replay/ds-2');

    const searchToolMessage = calls[1].messages.find((message) => message.role === 'tool');
    assert.match(searchToolMessage.content, /asr:l-ds-2:1/);
    assert.match(searchToolMessage.content, /最优子结构/);

    const readToolMessage = calls[2].messages.filter((message) => message.role === 'tool').pop();
    assert.match(readToolMessage.content, /动态规划的核心前提之一是最优子结构/);

    const citationEvent = events.find((event) => event.type === 'citations');
    assert.equal(citationEvent.citations[0].id, 'asr:l-ds-2:1');
  });

  test('编造的 citation 会被剥成纯文本，并触发 reset_text 覆盖已输出内容', async () => {
    const { events, emit } = collectEvents();
    const streamFn = makeStream([
      {
        deltas: ['参考 [动态规划笔记](cite://slide:fake:p1) 和 [真实课件](cite://course:c-ds) 即可。'],
        finishReason: 'stop'
      }
    ]);
    const copilot = createStudyCopilot({ db: shared.db, knowledgeIndex: index, llmStore, streamFn });
    const result = await copilot.ask({
      messages: [{ role: 'user', content: '动态规划在哪？' }],
      sessionId: 'session-fake-cite',
      emit
    });

    assert.equal(result.ok, true);
    assert.equal(result.content, '参考 动态规划笔记 和 [真实课件](cite://course:c-ds) 即可。');
    assert.deepEqual(result.citations.map((row) => row.id), ['course:c-ds']);
    assert.deepEqual(result.unknownCitations, ['slide:fake:p1']);

    const reset = [...events].reverse().find((event) => event.type === 'reset_text');
    assert.ok(reset);
    assert.equal(reset.text, result.content);
  });

  test('scope 会限制课程范围，越权工具调用被拒绝', async () => {
    const calls = [];
    const streamFn = makeStream(
      [
        { toolCalls: [{ id: 'c1', name: 'list_assignments', arguments: { courseId: 'c-prob' } }] },
        { content: '没有更多了。', finishReason: 'stop' }
      ],
      calls
    );
    const copilot = createStudyCopilot({ db: shared.db, knowledgeIndex: index, llmStore, streamFn });
    const result = await copilot.ask({
      messages: [{ role: 'user', content: '概率论的作业？' }],
      scope: { courseIds: ['c-ds'] },
      sessionId: 'session-scope'
    });
    assert.equal(result.ok, true);
    const toolMessage = calls[1].messages.find((message) => message.role === 'tool');
    const payload = JSON.parse(toolMessage.content);
    assert.equal(payload.assignments.length, 0, 'c-prob 不在 scope 内');
  });

  test('未绑定模型时给出可读错误，不抛异常', async () => {
    const { events, emit } = collectEvents();
    const copilot = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmStore: { resolveForRole: () => null },
      streamFn: makeStream([{ content: '不应被调用' }])
    });
    const result = await copilot.ask({ messages: [{ role: 'user', content: '你好' }], emit });
    assert.equal(result.ok, false);
    assert.match(result.error, /尚未配置/);
    assert.ok(events.some((event) => event.type === 'error'));
  });

  test('空消息与模型异常都会走 error 分支', async () => {
    const copilot = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmModel: makeModel(),
      streamFn: makeStream([{ content: 'unused' }])
    });
    const empty = await copilot.ask({ messages: [] });
    assert.equal(empty.ok, false);

    const boom = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmModel: makeModel(),
      streamFn: async () => {
        throw new Error('上游 502');
      }
    });
    const { events, emit } = collectEvents();
    const failed = await boom.ask({ messages: [{ role: 'user', content: '讲一下二叉树' }], emit });
    assert.equal(failed.ok, false);
    assert.match(failed.error, /502/);
    assert.ok(events.some((event) => event.type === 'error'));
  });

  test('未注入 streamFn 时自动懒加载 ../llm/client.mjs 并透传 fetchImpl', async () => {
    const fetchImpl = async () => new Response('data: {"choices":[{"delta":{"content":"你好，我可以帮你梳理课程重点。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
      status: 200,
      headers: { 'content-type': 'text/event-stream' }
    });
    const copilot = createStudyCopilot({ db: shared.db, knowledgeIndex: index, llmModel: makeModel(), fetchImpl });
    const { events, emit } = collectEvents();
    const result = await copilot.ask({ messages: [{ role: 'user', content: '你好' }], emit });
    assert.equal(result.ok, true);
    assert.match(result.content, /课程重点/);
    assert.ok(events.some((event) => event.type === 'done'));
  });

  test('工具循环到上限会停下并给出可读提示', async () => {
    const calls = [];
    const streamFn = makeStream(
      new Array(8).fill(null).map(() => ({
        toolCalls: [{ id: 'call_loop', name: 'list_my_courses', arguments: {} }]
      })),
      calls
    );
    const copilot = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmModel: makeModel(),
      streamFn,
      maxSteps: 3
    });
    const result = await copilot.ask({ messages: [{ role: 'user', content: '一直查下去' }] });
    assert.equal(result.ok, true);
    assert.equal(result.steps, 3);
    assert.equal(calls.length, 3);
    assert.match(result.content, /上限/);
  });

  test('超时会中断流式回答并报错', async () => {
    const copilot = createStudyCopilot({
      db: shared.db,
      knowledgeIndex: index,
      llmModel: makeModel(),
      timeoutMs: 1000,
      streamFn: (model, options) =>
        new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        })
    });
    const { events, emit } = collectEvents();
    const result = await copilot.ask({ messages: [{ role: 'user', content: '很慢的问题' }], emit });
    assert.equal(result.ok, false);
    assert.match(result.error, /超时/);
    assert.ok(events.some((event) => event.type === 'error'));
  });

  test('工具 schema 是 OpenAI tool 格式，可被 Anthropic 客户端翻译', () => {
    const copilot = createStudyCopilot({ db: shared.db, knowledgeIndex: index, llmStore });
    const names = copilot.tools.map((tool) => tool.function.name);
    assert.deepEqual(names, [
      'list_my_courses',
      'list_assignments',
      'get_lesson_notes',
      'search_study_materials',
      'read_evidence'
    ]);
    for (const tool of copilot.tools) {
      assert.equal(tool.type, 'function');
      assert.equal(tool.function.parameters.type, 'object');
    }
  });
});

/* ================================ 3. ICS 导出 ============================== */

describe('exportScheduleToIcs', () => {
  function unfold(ics) {
    return ics.replace(/\r\n[ \t]/g, '');
  }

  test('RFC 5545 外壳、CRLF 与 Asia/Shanghai VTIMEZONE', () => {
    const ics = exportScheduleToIcs(shared.db);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.ok(ics.includes('VERSION:2.0'));
    assert.ok(ics.includes('BEGIN:VTIMEZONE'));
    assert.ok(ics.includes('TZID:Asia/Shanghai'));
    assert.ok(ics.includes('TZOFFSETTO:+0800'));
    assert.ok(!ics.replace(/\r\n/g, '').includes('\n'), '不允许出现裸 LF');
    assert.ok(!ics.replace(/\r\n/g, '').includes('\r'), '不允许出现裸 CR');
  });

  test('每一行都不超过 75 个 octet，且长行被正确折行', () => {
    const ics = exportScheduleToIcs(shared.db);
    const lines = ics.split('\r\n').filter((line) => line.length > 0);
    for (const line of lines) {
      assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `超长行：${line}`);
    }
    assert.ok(lines.some((line) => line.startsWith(' ')), '应存在续行');
  });

  test('课次事件带本地时区时间、地点和回放链接', () => {
    const ics = unfold(exportScheduleToIcs(shared.db));
    assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260914T080000'));
    assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20260914T093500'));
    assert.ok(ics.includes('SUMMARY:数据结构与算法 · 第 1 讲 绪论与复杂度'));
    assert.ok(ics.includes('LOCATION:东1-201'));
    assert.ok(ics.includes('回放：https://classroom.example.edu/replay/ds-1'));
    assert.ok(ics.includes('UID:lesson-l-ds-1@zju-study-copilot'));
  });

  test('作业事件使用结构化截止日期，未注明时刻按当日 24:00 处理，并带 24 小时提醒', () => {
    const ics = unfold(exportScheduleToIcs(shared.db));
    assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20261019T235900'));
    assert.ok(ics.includes('UID:assignment-a-ds-1@zju-study-copilot'));
    assert.ok(ics.includes('SUMMARY:[作业截止] 作业 1：复杂度分析'));
    assert.ok(ics.includes('BEGIN:VALARM'));
    assert.ok(ics.includes('TRIGGER:-PT24H'));
    assert.ok(ics.includes('ACTION:DISPLAY'));
    assert.match(ics, /截止：2026-10-19 24:00/);
  });

  test('文本转义：逗号、分号、换行', () => {
    assert.equal(escapeIcsText('a,b;c\nd'), 'a\\,b\\;c\\nd');
    const ics = unfold(exportScheduleToIcs(shared.db));
    assert.ok(ics.includes('\\,'), '逗号要转义');
    assert.ok(ics.includes('\\;'), '分号要转义');
    assert.match(ics, /第二行：注意边界条件/);
  });

  test('按课程过滤 + 可关闭作业事件', () => {
    const prob = unfold(exportScheduleToIcs(shared.db, { courseIds: ['c-prob'] }));
    assert.ok(prob.includes('概率论与数理统计'));
    assert.ok(!prob.includes('数据结构与算法'));

    const noHomework = unfold(exportScheduleToIcs(shared.db, { includeAssignments: false, courseIds: ['c-ds'] }));
    assert.ok(!noHomework.includes('VALARM'));
    assert.ok(!noHomework.includes('作业 1：复杂度分析'));
    assert.ok(noHomework.includes('第 1 讲 绪论与复杂度'));
  });

  test('按学期起始周一展开固定课表时段', () => {
    const withoutTerm = unfold(exportScheduleToIcs(shared.db, { courseIds: ['c-ds'] }));
    assert.ok(!withoutTerm.includes('UID:session-c-ds-'));

    const withTerm = unfold(
      exportScheduleToIcs(shared.db, { courseIds: ['c-ds'], termStartDates: { 'c-ds': '2026-09-14' } })
    );
    const sessionUids = new Set(withTerm.match(/UID:session-c-ds-[^@\r\n]+@zju-study-copilot/g) || []);
    assert.equal(sessionUids.size, 3, '第 1—3 周的周三各一次');
    assert.ok(withTerm.includes('DTSTART;TZID=Asia/Shanghai:20260916T140000'));
    assert.ok(withTerm.includes('DTSTART;TZID=Asia/Shanghai:20260923T140000'));
    assert.ok(withTerm.includes('DTSTART;TZID=Asia/Shanghai:20260930T140000'));
    assert.ok(withTerm.includes('第 3 周'));

    // UID 不能重复，否则日历会互相覆盖。
    const allUids = withTerm.match(/^UID:.+$/gm) || [];
    assert.equal(new Set(allUids).size, allUids.length);
  });

  test('parseWeekNumbers 支持区间、逗号与中文字样', () => {
    assert.deepEqual(parseWeekNumbers('1-3'), [1, 2, 3]);
    assert.deepEqual(parseWeekNumbers('1,3,5'), [1, 3, 5]);
    assert.deepEqual(parseWeekNumbers('第1-2周,4'), [1, 2, 4]);
    assert.equal(parseWeekNumbers(''), null);
  });

  test('foldIcsLine 在 UTF-8 边界折行，不切坏多字节字符', () => {
    const line = `DESCRIPTION:${'中文描述'.repeat(40)}`;
    const folded = foldIcsLine(line);
    const restored = folded.replace(/\r\n[ \t]/g, '');
    assert.equal(restored, line);
    for (const part of folded.split('\r\n')) {
      assert.ok(Buffer.byteLength(part, 'utf8') <= 75);
    }
  });

  test('空数据库也能产出合法空日历', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'zsc-empty-'));
    const db = openDatabase(path.join(dir, 'data'));
    CLEANUP.push({ db, dir });
    const ics = exportScheduleToIcs(db);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.includes('END:VCALENDAR'));
    assert.ok(!ics.includes('BEGIN:VEVENT'));
  });
});

/* ============================== 4. Markdown 导出 =========================== */

describe('renderLessonMarkdown', () => {
  const course = shared.db.prepare('SELECT * FROM courses WHERE id = ?').get('c-ds');
  const lesson = shared.db.prepare('SELECT * FROM lessons WHERE id = ?').get('l-ds-2');
  const assignment = shared.db.prepare('SELECT * FROM assignments WHERE id = ?').get('a-ds-2');
  const markdown = renderLessonMarkdown(course, lesson, [assignment]);

  test('YAML frontmatter 含课程、教师、学期、课次、日期、回放与标签', () => {
    assert.ok(markdown.startsWith('---\n'), '必须以 frontmatter 开头');
    assert.ok(markdown.includes('course: "数据结构与算法"'));
    assert.ok(markdown.includes('teacher: "林教授"'));
    assert.ok(markdown.includes('semester: "2026-2027 秋冬"'));
    assert.ok(markdown.includes('lesson: "第 2 讲 树与二叉树"'));
    assert.ok(markdown.includes('date: "2026-09-21"'));
    assert.ok(markdown.includes('replay_url: "https://classroom.example.edu/replay/ds-2"'));
    assert.ok(markdown.includes('tags:'));
    assert.ok(markdown.includes('  - "数据结构与算法"'));
    const frontmatter = markdown.split('---\n')[1];
    assert.equal(frontmatter.trim().split('\n').filter(Boolean).length, 10);
  });

  test('摘要、要点与逐页对齐笔记', () => {
    assert.ok(markdown.includes('## 课堂摘要'));
    assert.ok(markdown.includes('本讲从树的定义讲到二叉树的性质与存储方式。'));
    assert.ok(markdown.includes('## 本节要点'));
    assert.ok(markdown.includes('- 二叉树每个结点最多两棵子树'));
    assert.ok(markdown.includes('### P.12 二叉树的性质'));
    assert.ok(markdown.includes('- 第 i 层最多 2^{i-1} 个结点'));
    assert.ok(markdown.includes('- **老师口述补充**：满二叉树与完全二叉树不是一回事'));
    assert.ok(markdown.includes('- [▶ 00:30:00](https://classroom.example.edu/replay/ds-2#t=1800)'));
  });

  test('多页幻灯片的回放链接分别附带独立 #t=<秒> 定位锚点', () => {
    const multiSlideLesson = {
      ...lesson,
      slides_json: JSON.stringify([
        { page: 35, title: '文献综述', createdSec: 1445 },
        { page: 38, title: '研究缺口', createdSec: 1787 },
        { page: 40, title: '实证假设', createdSec: 1800 }
      ])
    };
    const rendered = renderLessonMarkdown(course, multiSlideLesson, []);
    assert.ok(rendered.includes('- [▶ 00:24:05](https://classroom.example.edu/replay/ds-2#t=1445)'));
    assert.ok(rendered.includes('- [▶ 00:29:47](https://classroom.example.edu/replay/ds-2#t=1787)'));
    assert.ok(rendered.includes('- [▶ 00:30:00](https://classroom.example.edu/replay/ds-2#t=1800)'));
  });

  test('作业清单是可勾选的 Markdown checkbox', () => {
    assert.ok(markdown.includes('## 作业清单'));
    assert.ok(markdown.includes('- [ ] **作业 2：树与二叉树, 含编程题; 需手写推导** ｜ 截止 2026-10-26 23:59'));
    assert.ok(markdown.includes('  - 提交方式：学在浙大作业区'));
  });

  test('已完成作业显示为已勾选；无截止时刻时保留 24:00 语义', () => {
    const probCourse = shared.db.prepare('SELECT * FROM courses WHERE id = ?').get('c-prob');
    const probLesson = shared.db.prepare('SELECT * FROM lessons WHERE id = ?').get('l-prob-1');
    const done = shared.db.prepare('SELECT * FROM assignments WHERE id = ?').get('a-prob-1');
    const rendered = renderLessonMarkdown(probCourse, probLesson, [done]);
    assert.ok(rendered.includes('- [x] **作业 1：概率公理与条件概率** ｜ 截止 2026-10-22（原文：10月22日）'));
  });

  test('没有幻灯片与作业时给出克制的占位提示，但仍保留已有摘要', () => {
    const bare = shared.db.prepare('SELECT * FROM lessons WHERE id = ?').get('l-ds-3');
    const rendered = renderLessonMarkdown(course, bare, []);
    assert.ok(rendered.includes('介绍图的表示、广度优先搜索与 Dijkstra 算法。'));
    assert.ok(rendered.includes('> 本次课还没有对齐过的幻灯片记录。'));
    assert.ok(rendered.includes('> 本次课暂无已记录的作业。'));
  });

  test('formatReplayTimestamp 输出 HH:MM:SS', () => {
    assert.equal(formatReplayTimestamp(2058), '00:34:18');
    assert.equal(formatReplayTimestamp(0), '00:00:00');
    assert.equal(formatReplayTimestamp(3725), '01:02:05');
    assert.equal(formatReplayTimestamp(undefined), '');
  });
});

describe('renderCourseBundleMarkdown', () => {
  const course = shared.db.prepare('SELECT * FROM courses WHERE id = ?').get('c-ds');
  const lessons = shared.db.prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY date, index_num').all('c-ds');
  const assignments = shared.db.prepare('SELECT * FROM assignments WHERE course_id = ?').all('c-ds');
  const materials = shared.db.prepare('SELECT * FROM materials WHERE course_id = ?').all('c-ds');
  const bundle = renderCourseBundleMarkdown(course, lessons, assignments, materials);

  test('包含课程元信息表、要求、课次、作业与资料', () => {
    assert.ok(bundle.startsWith('# 数据结构与算法 · 课程复习包'));
    assert.ok(bundle.includes('| 教师 | 林教授 |'));
    assert.ok(bundle.includes('| 学期 | 2026-2027 秋冬 |'));
    assert.ok(bundle.includes('## 课程要求'));
    assert.ok(bundle.includes('随机点名，缺勤超过三次取消考试资格'));
    assert.ok(bundle.includes('[课程主页](https://example.edu/cs101)'));
    assert.ok(bundle.includes('## 课次笔记'));
    assert.ok(bundle.includes('### 第 1 讲 · 绪论与复杂度'));
    assert.ok(bundle.includes('### 第 3 讲 · 图与最短路径'));
    assert.ok(bundle.includes('- **P.12 二叉树的性质**：每个结点最多两棵子树；第 i 层最多 2^{i-1} 个结点'));
    assert.ok(bundle.includes('## 作业清单'));
    assert.ok(bundle.includes('**作业 1：复杂度分析**'));
    assert.ok(bundle.includes('## 资料清单'));
    assert.ok(bundle.includes('- 第1章-绪论.pdf（240.0 KB，已解析 2 段）'));
  });

  test('空课程也能渲染而不抛异常', () => {
    const empty = renderCourseBundleMarkdown(
      { name: '空课程', teacher: '', semester: '' },
      [],
      [],
      []
    );
    assert.ok(empty.includes('# 空课程 · 课程复习包'));
    assert.ok(empty.includes('> 暂无已同步的课次。'));
  });
});

describe('exportToObsidianVault', () => {
  test('写出课程文件夹、总览、课次笔记与 MOC', () => {
    const vault = makeVaultDir();
    const result = exportToObsidianVault(shared.db, vault, { courseIds: ['c-ds'] });
    assert.equal(result.ok, true);
    assert.equal(result.vaultDir, path.resolve(vault));

    assert.ok(existsSync(path.join(result.vaultDir, '数据结构与算法')));
    assert.ok(!existsSync(path.join(result.vaultDir, '概率论与数理统计')), 'courseIds 过滤生效');

    const courseDir = path.join(result.vaultDir, '数据结构与算法');
    const files = readdirSync(courseDir).sort();
    assert.deepEqual(files, [
      '00-课程总览与作业.md',
      '01-第 1 讲 绪论与复杂度.md',
      '02-第 2 讲 树与二叉树.md',
      '03-第 3 讲 图与最短路径.md',
      '_index.md'
    ]);

    for (const file of files) {
      const target = path.join(courseDir, file);
      assert.ok(result.filesWritten.includes(target), `${target} 应出现在 filesWritten 中`);
    }

    const overview = readFileSync(path.join(courseDir, '00-课程总览与作业.md'), 'utf8');
    assert.ok(overview.startsWith('# 数据结构与算法 · 课程总览与作业'));
    assert.ok(overview.includes('- [ ] **作业 1：复杂度分析**'));
    assert.ok(overview.includes('[[01-第 1 讲 绪论与复杂度|第 1 讲 绪论与复杂度]]'));

    const moc = readFileSync(path.join(courseDir, '_index.md'), 'utf8');
    assert.ok(moc.includes('[[00-课程总览与作业|课程总览与作业]]'));
    assert.ok(moc.includes('[[02-第 2 讲 树与二叉树|第 2 讲 树与二叉树]]'));

    const lessonFile = readFileSync(path.join(courseDir, '02-第 2 讲 树与二叉树.md'), 'utf8');
    assert.ok(lessonFile.includes('course: "数据结构与算法"'));
    assert.ok(lessonFile.includes('### P.12 二叉树的性质'));
    assert.ok(lessonFile.includes('- [ ] **作业 2：树与二叉树, 含编程题; 需手写推导**'));

    const rootIndex = readFileSync(path.join(result.vaultDir, '_index.md'), 'utf8');
    assert.ok(rootIndex.includes('# 求是学伴 · 学习库'));
    assert.ok(rootIndex.includes('[[数据结构与算法/00-课程总览与作业|课程总览与作业]]'));
    assert.ok(result.filesWritten.includes(path.join(result.vaultDir, '_index.md')));
  });

  test('重复导出是幂等的（不会生成 (2) 副本）', () => {
    const vault = makeVaultDir();
    const first = exportToObsidianVault(shared.db, vault, { courseIds: ['c-ds'] });
    const second = exportToObsidianVault(shared.db, vault, { courseIds: ['c-ds'] });
    assert.equal(first.filesWritten.length, second.filesWritten.length);
    assert.deepEqual(readdirSync(path.join(vault, '数据结构与算法')).sort(), [
      '00-课程总览与作业.md',
      '01-第 1 讲 绪论与复杂度.md',
      '02-第 2 讲 树与二叉树.md',
      '03-第 3 讲 图与最短路径.md',
      '_index.md'
    ]);
  });

  test('导出全部课程时根索引列出每门课', () => {
    const vault = makeVaultDir();
    const result = exportToObsidianVault(shared.db, vault);
    const rootIndex = readFileSync(path.join(result.vaultDir, '_index.md'), 'utf8');
    assert.ok(rootIndex.includes('## 数据结构与算法'));
    assert.ok(rootIndex.includes('## 概率论与数理统计'));
    assert.ok(rootIndex.includes('[[概率论与数理统计/01-第 1 讲 概率空间与公理|第 1 讲 概率空间与公理]]'));
  });

  test('库根目录已有的用户 _index.md 不会被覆盖', () => {
    const vault = makeVaultDir();
    const userIndex = '这是我自己写的索引，求是学伴不要动它。\n';
    writeFileSync(path.join(vault, '_index.md'), userIndex, 'utf8');

    const result = exportToObsidianVault(shared.db, vault, { courseIds: ['c-ds'] });
    assert.equal(readFileSync(path.join(vault, '_index.md'), 'utf8'), userIndex);
    assert.ok(result.filesWritten.includes(path.join(result.vaultDir, '求是学伴库索引.md')));
    assert.ok(!result.filesWritten.includes(path.join(result.vaultDir, '_index.md')));

    // 第二遍导出应该继续复用我们自己那份，而不是再去碰用户的文件。
    const second = exportToObsidianVault(shared.db, vault, { courseIds: ['c-ds'] });
    assert.ok(second.filesWritten.includes(path.join(vault, '求是学伴库索引.md')));
    assert.equal(readFileSync(path.join(vault, '_index.md'), 'utf8'), userIndex);
    assert.ok(readFileSync(path.join(vault, '求是学伴库索引.md'), 'utf8').includes('求是学伴 · 学习库'));
  });

  test('危险路径直接拒绝', () => {
    assert.throws(() => exportToObsidianVault(shared.db, ''), /不能为空/);
    assert.throws(() => exportToObsidianVault(shared.db, '   '), /不能为空/);
    assert.throws(() => exportToObsidianVault(shared.db, '/tmp/bad\u0000dir'), /非法字符/);
    assert.throws(() => exportToObsidianVault(shared.db, null), /不能为空/);
  });

  test('文件名中的非法字符被替换，避免越权写盘', () => {
    const { db, dir } = makeDatabase();
    try {
      db.prepare('UPDATE lessons SET title = ? WHERE id = ?').run('第 2 讲 树/二叉:树*性质', 'l-ds-2');
      const vault = makeVaultDir();
      const result = exportToObsidianVault(db, vault, { courseIds: ['c-ds'] });
      const files = readdirSync(path.join(result.vaultDir, '数据结构与算法'));
      assert.ok(files.includes('02-第 2 讲 树-二叉-树-性质.md'));
      assert.ok(!files.some((file) => file.includes('/')));
      assert.equal(dir.length > 0, true);
    } finally {
      db.close();
    }
  });
});

describe('StudyCopilot 真实数据回退与工具回归', () => {
  test('list_my_courses 返回 recentLessons，get_lesson_notes 为未生成笔记课次返回 asrExcerpt，空工具触发收尾禁用思考直答', async () => {
    const { db } = makeDatabase();
    db.prepare(`INSERT INTO courses(
      id,name,code,teacher,semester,campus,location,credits,color,source_ids,
      schedule_json,rules_json,source_locked,is_demo,last_synced_at,updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'c-real', '现代软件工程', 'SE101', '张老师', '2026-2027 秋冬', '玉泉', '曹楼-101', 2, '#1D5BBF', '{}',
      '[]', '{}', 0, 0, FIXED_TIME, FIXED_TIME
    );
    db.prepare(`INSERT INTO lessons(
      id,course_id,index_num,title,date,start_time,end_time,location,lecturer,
      zhiyun_course_id,zhiyun_sub_id,replay_url,asr_status,ppt_status,note_status,
      summary,notes_json,slides_json,asr_json,updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'l-real-1', 'c-real', 1, '第 1 讲 需求分析', '2026-10-18', '18:30', '20:55', '曹楼-101', '张老师',
      'zc-real', 'zs-real', '', 'ready', 'none', 'none',
      '', '{}', '[]',
      JSON.stringify([
        { startSec: 120, endSec: 180, text: '今天主要讨论需求获取与用例建模，注意区分功能需求和非功能需求。' },
        { startSec: 600, endSec: 660, text: '下周请提交第一阶段需求规格说明书草案。' }
      ]),
      FIXED_TIME
    );

    const knowledgeIndex = createKnowledgeIndex(db);
    knowledgeIndex.rebuild();

    const calls = [];
    let step = 0;
    const streamFn = async (_model, options) => {
      calls.push({
        tools: options.tools,
        disableThinking: options.disableThinking,
        messages: options.messages
      });
      step += 1;
      if (step === 1) {
        return {
          content: '',
          toolCalls: [{ id: 'tc1', name: 'list_my_courses', arguments: '{}' }],
          finishReason: 'tool_calls',
          usage: { inputTokens: 10, outputTokens: 5 }
        };
      }
      if (step === 2) {
        return {
          content: '',
          toolCalls: [{ id: 'tc2', name: 'get_lesson_notes', arguments: JSON.stringify({ lessonId: 'l-real-1' }) }],
          finishReason: 'tool_calls',
          usage: { inputTokens: 20, outputTokens: 5 }
        };
      }
      if (step === 3) {
        return {
          content: '',
          toolCalls: [{ id: 'tc3', name: '', arguments: '{}' }],
          finishReason: 'stop',
          usage: { inputTokens: 10, outputTokens: 1 }
        };
      }
      const reply = '本讲主要围绕需求获取与用例建模展开。[需求分析字幕](cite://asr:l-real-1:0)';
      options?.onTextDelta?.(reply);
      return {
        content: reply,
        toolCalls: [],
        finishReason: 'stop',
        usage: { inputTokens: 30, outputTokens: 20 }
      };
    };

    const copilot = createStudyCopilot({
      db,
      llmModel: {
        id: 'm-test',
        name: 'Test',
        protocol: 'openai',
        baseUrl: 'https://llm.example.test',
        model: 'gpt-test',
        apiKey: 'sk-test',
        maxTokens: 4096,
        temperature: 0.2
      },
      knowledgeIndex,
      streamFn
    });

    const events = [];
    await copilot.ask({
      messages: [{ role: 'user', content: '现代软件工程最近一讲讲了什么？' }],
      sessionId: 'reg-real',
      emit: (ev) => events.push(ev)
    });

    const done = events.find((e) => e.type === 'done');
    assert.ok(done && done.ok, JSON.stringify(events));
    assert.match(done.content, /需求获取与用例建模/);
    assert.ok(done.citations.some((c) => c.id === 'asr:l-real-1:0'));

    const listToolMsg = calls[1].messages.find((m) => m.role === 'tool' && m.tool_call_id === 'tc1');
    const listData = JSON.parse(listToolMsg.content);
    const courseItem = listData.courses.find((c) => c.id === 'c-real');
    assert.ok(Array.isArray(courseItem.recentLessons) && courseItem.recentLessons.length === 1);
    assert.equal(courseItem.recentLessons[0].id, 'l-real-1');
    assert.equal(courseItem.recentLessons[0].asrCount, 2);

    const lessonToolMsg = calls[2].messages.find((m) => m.role === 'tool' && m.tool_call_id === 'tc2');
    const lessonData = JSON.parse(lessonToolMsg.content);
    assert.equal(lessonData.noteStatus, 'none');
    assert.equal(lessonData.asrCount, 2);
    assert.ok(Array.isArray(lessonData.asrExcerpt) && lessonData.asrExcerpt.length >= 2);
    assert.ok(lessonData.asrExcerpt.some((item) => item.citationId === 'asr:l-real-1:0'));

    // 空 tool_calls name 后触发收尾步：禁用思考 + 不带 tools 直答
    assert.equal(calls.length, 4);
    assert.equal(calls[3].tools, undefined);
    assert.equal(calls[3].disableThinking, true);
  });
});
