/**
 * 零模型证据层：从已对齐的 PPT 帧 + ASR 原文中，确定性提取
 *  - 口头要求/作业/考核线索
 *  - 重点候选页（停留时长、原话密度、强调词、要求线索）
 *
 * 不调用任何模型；所有结果都带讲次/页码/时间戳/原话引用。
 */

import { createHash } from 'node:crypto';

const REQUIREMENT_RULES = [
  { kind: '作业', words: ['作业', '报告', '论文', '实验', '提交', '截止', 'ddl', 'deadline'] },
  { kind: '考试', words: ['考试', '考核', '测验', '期中', '期末', '范围', '不考', '必考', '考点'] },
  { kind: '考勤', words: ['点名', '签到', '考勤', '请假'] },
  { kind: '展示', words: ['展示', '汇报', '小组', '分组', 'pre'] },
  { kind: '课程安排', words: ['调课', '补课', '停课', '下节课', '下周上课'] }
];

const EMPHASIS_WORDS = [
  '重点', '考点', '必考', '考试', '注意', '记住', '关键', '核心', '必看', '不考',
  '范围', '作业', '提交', '截止', '易错', '公式', '定义', '结论'
];

const DEADLINE_PATTERN = /(本周|下周|下下周|周[一二三四五六日天]|明天|后天|今天|月底|期末|课前|课后|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[:：]\d{2})/;

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function hashOf(value) {
  return createHash('sha1').update(String(value || '')).digest('hex').slice(0, 12);
}

function normalize(value) {
  return text(value).normalize('NFKC').replace(/[\s，。；：、,.!?！？;:“”"'（）()【】\[\]]+/g, '').toLowerCase();
}

function pageForSegment(segment, slides) {
  const direct = Number(segment.page);
  if (Number.isFinite(direct)) return direct;
  const start = Number(segment.startSec);
  for (const slide of slides) {
    const slideStart = Number(slide.createdSec) || 0;
    const rawEnd = slide.endSec;
    const slideEnd = rawEnd === null || rawEnd === undefined || !Number.isFinite(Number(rawEnd))
      ? Number.POSITIVE_INFINITY
      : Number(rawEnd);
    if (start >= slideStart && start <= slideEnd) return Number(slide.page) || 0;
  }
  return null;
}

function citationFor(lesson, segment, startSec, endSec) {
  if (segment.citationId) return segment.citationId;
  return `asr:${lesson.id}:${startSec}-${endSec}`;
}

function requirementKind(segmentText) {
  const lower = segmentText.toLowerCase();
  for (const rule of REQUIREMENT_RULES) {
    if (rule.words.some((word) => lower.includes(word))) return rule.kind;
  }
  return '';
}

function extractRequirements({ lesson, slides, asr }) {
  const requirements = [];
  for (let index = 0; index < asr.length; index += 1) {
    const segment = asr[index];
    const currentText = text(segment.text);
    if (!currentText) continue;
    const kind = requirementKind(currentText);
    if (!kind) continue;

    const startSec = Number(segment.startSec) || 0;
    const next = asr[index + 1];
    const nextText = next && Number(next.startSec) - (Number(segment.endSec) || startSec) <= 10
      ? text(next.text)
      : '';
    const quote = text(`${currentText}${nextText ? ` ${nextText}` : ''}`);
    const endSec = nextText ? Number(next.endSec) || Number(segment.endSec) || startSec : Number(segment.endSec) || startSec;
    const page = pageForSegment(segment, slides);
    const citationId = citationFor(lesson, segment, startSec, endSec);
    const deadline = quote.match(DEADLINE_PATTERN);
    const high = /必须|截止|之前|前交|不考|必考|范围|提交|ddl|deadline/i.test(quote);
    requirements.push({
      id: hashOf(`${lesson.id}|${citationId}|${normalize(quote)}`),
      kind,
      quote,
      deadlineText: deadline ? deadline[1] : '',
      lessonId: lesson.id,
      lessonTitle: text(lesson.title),
      lessonDate: text(lesson.date),
      page,
      startSec,
      endSec,
      citationId,
      confidence: high ? 'high' : 'medium',
      source: 'asr'
    });
  }

  const deduped = [];
  const seen = new Set();
  for (const item of requirements) {
    const key = `${item.kind}|${normalize(item.quote)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  deduped.sort((a, b) => {
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    return a.startSec - b.startSec;
  });
  return deduped.slice(0, 12);
}

function emphasisFor(value) {
  const source = text(value);
  return EMPHASIS_WORDS.filter((word) => source.includes(word));
}

function scoreSlides({ slides, asr, requirements }) {
  const reqPages = new Map();
  for (const requirement of requirements) {
    if (requirement.page === null || requirement.page === undefined) continue;
    reqPages.set(Number(requirement.page), (reqPages.get(Number(requirement.page)) || 0) + 1);
  }

  const maxAsrEnd = asr.reduce((max, segment) => Math.max(max, Number(segment.endSec) || 0), 0);
  const enriched = slides.map((slide) => {
    const page = Number(slide.page) || 0;
    const start = Number(slide.createdSec) || 0;
    const rawEnd = slide.endSec;
    const explicitEnd = rawEnd === null || rawEnd === undefined || !Number.isFinite(Number(rawEnd))
      ? null
      : Number(rawEnd);
    const pageSegments = asr.filter((segment) => Number(segment.page) === page);
    const asrChars = pageSegments.reduce((sum, segment) => sum + text(segment.text).length, 0);
    const end = explicitEnd || pageSegments.reduce((max, segment) => Math.max(max, Number(segment.endSec) || 0), 0) || maxAsrEnd;
    const dwellSec = Math.max(0, end - start);
    const emphasisWords = [...new Set([
      ...emphasisFor(slide.title),
      ...emphasisFor(slide.aiNote),
      ...emphasisFor(slide.teacherNote),
      ...(Array.isArray(slide.pptBullets) ? emphasisFor(slide.pptBullets.join(' ')) : []),
      ...pageSegments.flatMap((segment) => emphasisFor(segment.text))
    ])];
    const reqCount = reqPages.get(page) || 0;
    let score = 0;
    score += Math.min(30, Math.round((dwellSec / 600) * 30));
    score += Math.min(30, Math.round((asrChars / 600) * 30));
    score += Math.min(25, emphasisWords.length * 8);
    score += Math.min(15, reqCount * 8);
    score = Math.min(100, score);
    const reasons = [];
    if (dwellSec >= 60) reasons.push(`停留 ${Math.round(dwellSec / 60)} 分钟`);
    if (asrChars >= 120) reasons.push(`原话 ${asrChars} 字`);
    if (emphasisWords.length) reasons.push(`强调词 ${emphasisWords.slice(0, 3).join('、')}`);
    if (reqCount) reasons.push(`${reqCount} 条要求线索`);
    return {
      ...slide,
      dwellSec,
      asrChars,
      emphasisWords,
      evidenceReqCount: reqCount,
      keyScore: score,
      keyReasons: reasons,
      citationId: `slide:${slide.__lessonId || ''}:p${page}`
    };
  });

  const ranked = enriched
    .filter((slide) => slide.keyScore > 0)
    .sort((a, b) => b.keyScore - a.keyScore || Number(a.page) - Number(b.page));
  const keyCount = Math.min(3, Math.max(1, Math.ceil(enriched.length * 0.2)));
  const keyThreshold = ranked.length ? ranked[Math.min(keyCount, ranked.length) - 1].keyScore : 100;
  const keyPagesSet = new Set(
    ranked.slice(0, keyCount).filter((slide) => slide.keyScore >= 20).map((slide) => Number(slide.page))
  );
  for (const slide of enriched) {
    slide.evidenceKey = keyPagesSet.has(Number(slide.page));
  }
  return enriched;
}

export function extractEvidence({ course, lesson, slides = [], asr = [] } = {}) {
  const safeSlides = Array.isArray(slides) ? slides : [];
  const safeAsr = Array.isArray(asr) ? asr : [];
  const requirements = extractRequirements({ lesson, slides: safeSlides, asr: safeAsr });
  const enriched = scoreSlides({ slides: safeSlides, asr: safeAsr, requirements }).map((slide) => ({
    ...slide,
    citationId: `slide:${lesson.id}:p${Number(slide.page) || 0}`
  }));
  const keyPages = enriched
    .filter((slide) => slide.evidenceKey)
    .sort((a, b) => b.keyScore - a.keyScore || Number(a.page) - Number(b.page))
    .slice(0, 5)
    .map((slide) => ({
      page: Number(slide.page) || 0,
      title: text(slide.title),
      score: Number(slide.keyScore) || 0,
      reasons: Array.isArray(slide.keyReasons) ? slide.keyReasons : [],
      startSec: Number(slide.createdSec) || 0,
      citationId: slide.citationId
    }));

  return {
    slides: enriched,
    evidence: {
      version: 'v1',
      source: 'deterministic',
      generatedAt: new Date().toISOString(),
      courseId: course && course.id ? course.id : '',
      lessonId: lesson && lesson.id ? lesson.id : '',
      requirements,
      keyPages,
      stats: {
        slideCount: enriched.length,
        asrCount: safeAsr.length,
        requirementCount: requirements.length,
        keyPageCount: keyPages.length
      }
    }
  };
}

export default { extractEvidence };
