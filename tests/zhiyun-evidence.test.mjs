import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { extractEvidence } from '../server/zju/zhiyun-evidence.mjs';

const lesson = {
  id: 'lesson-evidence',
  title: '第 3 讲 范围管理',
  date: '2026-10-13'
};

const slides = [
  {
    page: 1,
    title: '范围基准',
    createdSec: 0,
    endSec: 300,
    pptBullets: ['范围说明书', 'WBS'],
    asrSegments: []
  },
  {
    page: 2,
    title: '考试范围',
    createdSec: 300,
    endSec: 720,
    pptBullets: ['范围基准', '变更控制'],
    asrSegments: []
  }
];

const asr = [
  { startSec: 10, endSec: 80, text: '下周交课程报告，截止周五。', page: 1, citationId: 'asr:lesson-evidence:10-80' },
  { startSec: 90, endSec: 150, text: '这里注意范围基准，考试重点。', page: 1, citationId: 'asr:lesson-evidence:90-150' },
  { startSec: 310, endSec: 390, text: '考试范围只考前两章，不考第三章。', page: 2, citationId: 'asr:lesson-evidence:310-390' }
];

describe('零模型证据提取', () => {
  it('按原话提取要求/作业/考试线索，保留讲次页码与时间戳', () => {
    const result = extractEvidence({ lesson, slides, asr });
    assert.equal(result.evidence.source, 'deterministic');
    assert.equal(result.evidence.requirements.length, 3);
    const report = result.evidence.requirements.find((item) => item.quote.includes('课程报告'));
    assert.ok(report);
    assert.equal(report.kind, '作业');
    assert.equal(report.page, 1);
    assert.equal(report.startSec, 10);
    assert.equal(report.citationId, 'asr:lesson-evidence:10-80');
    assert.equal(report.confidence, 'high');
    const exam = result.evidence.requirements.find((item) => item.quote.includes('考试范围'));
    assert.ok(exam);
    assert.equal(exam.kind, '考试');
    assert.equal(exam.page, 2);
    assert.ok(result.slides[0].keyScore >= 0);
    assert.ok(result.slides[1].keyScore > 0);
    assert.ok(result.evidence.keyPages.length >= 1);
    assert.equal(result.evidence.keyPages[0].citationId.startsWith('slide:'), true);
  });

  it('不把普通内容误报成要求；空输入不抛异常', () => {
    const quiet = extractEvidence({
      lesson,
      slides: [{ page: 1, title: '普通页', createdSec: 0, endSec: 100 }],
      asr: [{ startSec: 0, endSec: 10, text: '今天我们开始上课。', page: 1 }]
    });
    assert.equal(quiet.evidence.requirements.length, 0);
    const empty = extractEvidence({ course: {}, lesson, slides: [], asr: [] });
    assert.equal(empty.evidence.requirements.length, 0);
    assert.equal(empty.evidence.keyPages.length, 0);
  });
});
