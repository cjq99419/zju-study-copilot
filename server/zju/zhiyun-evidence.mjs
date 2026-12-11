/**
 * 零模型证据层：从已对齐的 PPT 帧 + ASR 原文中，确定性提取
 *  - 口头要求/作业/考核线索
 *  - 重点候选页（停留时长、原话密度、强调词、要求线索）
 *
 * 不调用任何模型；所有结果都带讲次/页码/时间戳/原话引用。
 */

import { createHash } from 'node:crypto';

const NOISE_STRIP_PATTERNS = [
  /(?:一线|现场|施工|生产|流水|高空|安全|特种|夜间|户外|车间|矿井|港口|农业|海上|水下|机械|人工|并行|批处理|标准化|标准|有效|工序|焊接|搬运|装配|吊装|仓储|物流|维修|检修|巡检)作业/g,
  /作业(?:时间|内容|流程|标准|指导书|环境|人员|面|区|量|成本|法|效率|率)/g,
  /(?:二十大|十九大|十八大|党代会|政府工作|工作|年度|财务|审计|调研|评估|体检|检测|咨询|行业|市场|分析|研究|统计|财务审计|领导在做)报告/g,
  /(?:研究|系统|应用|适用|业务|合同|工程|服务|影响|控制|经营|管理|地理|空间|时间|误差|取值|数值|定义)范围/g,
  /(?:绩效|员工|企业|干部|部门|三级|检查|内部|质量|安全|岗位|年度|季度|KPI|指标|组织)考核/gi,
  /(?:博士|硕士|毕业|学位|发表|期刊|SCI|SSCI|学术)论文/gi,
  /不考虑/g,
  /(?:交付|交易|交流|交通|交叉|交接|交涉|交货|交期)/g
];

const HOMEWORK_PATTERNS = [
  /(?:平时|课后|课程|本[次讲周]|第[一二三四五六七八九十\d]+[次讲周章]?|大|小)作业/,
  /(?:留|布置|交|提交|上交|发[到在给]|传[到在]|完成|写).{0,10}(?:作业|小论文|课程论文|实验报告|读书报告|案例分析|思考题|习题|大作业)/,
  /(?:作业|实验报告|课程报告|课程论文|大作业|思考题).{0,16}(?:提交|上交|截止|前交|之前|交[到给上]|发[到给]|占[比分]|算分|分数|字数|要求|学在浙大|钉钉|邮箱|群里|下周|本周|\d{1,2}[日号])/i,
  /(?:下[个]?周|本周|星期[一二三四五六日天]|礼拜[一二三四五六日天]|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{1,2}\s*[日号]\s*(?:之?前|以前|前|之间)).{0,14}(?:提交|上交|前交|交作业|交报告|交论文|截止|传[到上])/i,
  /\b(?:ddl|deadline)\b/i
];

const EXAM_PATTERNS = [
  /(?:期末|期中|结课|随堂|课程)(?:考试|考核|测试|测验|成绩|闭卷|开卷|答卷)/,
  /(?:平时成绩|期末成绩|总评|总成绩|成绩构成|考核方式|评分标准|评分占比|闭卷|开卷|必考|不考(?!虑)|考试范围|考试形式|考试重点)/,
  /(?:作业|平时|期末|汇报|报告|考勤).{0,10}占\s*\d{1,2}\s*[%分]/
];

const PRESENTATION_PATTERNS = [
  /(?:小组|分组|课堂|期末)(?:展示|汇报|答辩|pre|presentation)/i,
  /(?:上台|轮流|每组).{0,6}(?:汇报|展示|发言|答辩)/
];

const SCHEDULE_PATTERNS = [
  /(?:调课|补课|停课|换教室|改教室|顺延到|改到下周)/
];

const EMPHASIS_WORDS = [
  '重点', '考点', '必考', '考试', '注意', '记住', '关键', '核心', '必看', '不考',
  '范围', '作业', '提交', '截止', '易错', '公式', '定义', '结论'
];

const DEADLINE_PATTERN = /((?:下[个]?(?:星期|礼拜|周)[一二三四五六日天]?|本周[一二三四五六日天]?|周[一二三四五六日天]|明天|后天|月底|期末|课前|课后|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{1,2}\s*[日号]\s*(?:之?前|以前|前|之间)?)(?:\s*\d{1,2}[:：]\d{2})?)/;

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function hashOf(value) {
  return createHash('sha1').update(String(value || '')).digest('hex').slice(0, 12);
}

function normalize(value) {
  return text(value).normalize('NFKC').replace(/[\s，。；：、,.!?！？;:“”"'（）()【】\[\]]+/g, '').toLowerCase();
}

function stripDomainNoise(raw) {
  let out = text(raw);
  for (const re of NOISE_STRIP_PATTERNS) {
    out = out.replace(re, '');
  }
  return out;
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function inferDueDate(deadlineText, lessonDate) {
  const raw = text(deadlineText);
  if (!raw) return '';
  const iso = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
  const baseMatch = text(lessonDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const baseYear = baseMatch ? Number(baseMatch[1]) : new Date().getFullYear();
  const baseMonth = baseMatch ? Number(baseMatch[2]) : new Date().getMonth() + 1;
  const baseDay = baseMatch ? Number(baseMatch[3]) : new Date().getDate();
  const md = raw.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (md) {
    const m = Number(md[1]);
    const d = Number(md[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const year = m < baseMonth - 3 ? baseYear + 1 : baseYear;
      return `${year}-${pad2(m)}-${pad2(d)}`;
    }
  }
  const dayOnly = raw.match(/^(\d{1,2})\s*[日号]/);
  if (dayOnly && baseMatch) {
    const d = Number(dayOnly[1]);
    if (d >= 1 && d <= 31) {
      let y = baseYear;
      let m = baseMonth;
      if (d < baseDay) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }
  return '';
}

function pageForSegment(segment, slides) {
  const direct = Number(segment.page);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const start = Number(segment.startSec);
  for (const slide of slides) {
    const slideStart = Number(slide.createdSec) || 0;
    const rawEnd = slide.endSec;
    const slideEnd = rawEnd === null || rawEnd === undefined || !Number.isFinite(Number(rawEnd))
      ? Number.POSITIVE_INFINITY
      : Number(rawEnd);
    if (start >= slideStart && start < slideEnd) return Number(slide.page) || 0;
  }
  const last = slides[slides.length - 1];
  if (last && start >= (Number(last.createdSec) || 0)) return Number(last.page) || 0;
  return null;
}

function citationFor(lesson, segment, index, startSec, endSec) {
  if (segment.citationId) return segment.citationId;
  if (Number.isInteger(index) && index >= 0) return `asr:${lesson.id}:${index}`;
  return `asr:${lesson.id}:${startSec}-${endSec}`;
}

function requirementKind(segmentText) {
  const cleaned = stripDomainNoise(segmentText);
  if (!cleaned) return '';
  if (HOMEWORK_PATTERNS.some((re) => re.test(cleaned))) return '作业';
  if (EXAM_PATTERNS.some((re) => re.test(cleaned))) return '考试';
  if (PRESENTATION_PATTERNS.some((re) => re.test(cleaned))) return '展示';
  if (SCHEDULE_PATTERNS.some((re) => re.test(cleaned))) return '课程安排';
  return '';
}

function buildSuggestedTitle({ kind, quote, deadlineText, lessonIndex }) {
  const prefix = Number(lessonIndex) > 0 ? `第 ${lessonIndex} 讲` : '课堂';
  const topicMatch = text(quote).match(/(大作业|平时作业|课后作业|课程论文|实验报告|案例分析|复习思考题|思考题|小组汇报|小组展示|期末考试|期中考试|结课报告)/);
  const base = topicMatch
    ? `${prefix}${topicMatch[1]}`
    : kind === '作业'
      ? `${prefix}口头作业`
      : kind === '展示'
        ? `${prefix}小组展示/汇报`
        : kind === '考试'
          ? `${prefix}考核/考试要求`
          : `${prefix}排课变动提醒`;
  return deadlineText && !base.includes(deadlineText) ? `${base}（${deadlineText}）` : base;
}

function extractRequirements({ lesson, slides, asr }) {
  const requirements = [];
  const lessonIndex = Number(lesson.index_num ?? lesson.indexNum) || 0;
  for (let index = 0; index < asr.length; index += 1) {
    const segment = asr[index];
    const currentText = text(segment.text);
    if (!currentText) continue;

    const startSec = Number(segment.startSec) || 0;
    const next = asr[index + 1];
    const nextText = next && Number(next.startSec) - (Number(segment.endSec) || startSec) <= 12
      ? text(next.text)
      : '';
    const windowText = text(`${currentText}${nextText ? ` ${nextText}` : ''}`);
    const kind = requirementKind(currentText) || requirementKind(windowText);
    if (!kind) continue;

    const prev = index > 0 ? asr[index - 1] : null;
    const prevText =
      prev && startSec - (Number(prev.endSec) || Number(prev.startSec) || 0) <= 8
        ? text(prev.text)
        : '';
    const quote = text(
      `${prevText && currentText.length < 24 ? `${prevText} ` : ''}${windowText}`
    );
    const endSec = nextText
      ? Number(next.endSec) || Number(segment.endSec) || startSec
      : Number(segment.endSec) || startSec;
    const page = pageForSegment(segment, slides);
    const citationId = citationFor(lesson, segment, index, startSec, endSec);
    const deadlineMatch = quote.match(DEADLINE_PATTERN);
    const deadlineText = deadlineMatch ? text(deadlineMatch[1]) : '';
    const suggestedDueDate = inferDueDate(deadlineText, lesson.date);
    const high =
      Boolean(deadlineText) ||
      /必须|截止|前交|之前|提交|上交|占\s*\d+|闭卷|开卷|必考|不考|评分|平时成绩|期末成绩|学在浙大|ddl|deadline/i.test(
        stripDomainNoise(quote)
      );
    requirements.push({
      id: hashOf(`${lesson.id}|${citationId}|${normalize(quote)}`),
      kind,
      quote,
      deadlineText,
      suggestedDueDate,
      suggestedTitle: buildSuggestedTitle({ kind, quote, deadlineText, lessonIndex }),
      lessonId: lesson.id,
      lessonIndex,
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

  // 合并相邻 35 秒内的同类重复线索，保留信息更完整、置信度更高的一条。
  const deduped = [];
  const seen = new Set();
  for (const item of requirements) {
    const key = `${item.kind}|${normalize(item.quote).slice(0, 48)}`;
    if (seen.has(key)) continue;
    const near = deduped.find(
      (prev) => prev.kind === item.kind && Math.abs(prev.startSec - item.startSec) <= 35
    );
    if (near) {
      const scoreOf = (x) => (x.confidence === 'high' ? 4 : 0) + (x.suggestedDueDate ? 3 : 0) + (x.deadlineText ? 2 : 0) + Math.min(2, x.quote.length / 80);
      if (scoreOf(item) > scoreOf(near)) {
        Object.assign(near, item);
      }
      continue;
    }
    seen.add(key);
    deduped.push(item);
  }
  deduped.sort((a, b) => {
    const rank = { 作业: 0, 考试: 1, 展示: 2, 课程安排: 3 };
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    if ((rank[a.kind] ?? 9) !== (rank[b.kind] ?? 9)) return (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9);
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
      version: 'v2',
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

function parseJsonSafe(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * 确定性扫描整门课程所有课次的 ASR / 幻灯片，提取高置信度作业、考核、展示与调课线索。
 * 纯本地零模型，结果均带精确讲次、页码、时间戳与原话引用。
 */
export function scanCourseClues({ course, lessons = [], existingAssignments = [], limit = 24 } = {}) {
  const safeLessons = Array.isArray(lessons) ? lessons : [];
  const savedKeys = new Set();
  for (const hw of Array.isArray(existingAssignments) ? existingAssignments : []) {
    const ev = normalize(hw?.evidence || hw?.description || '');
    const ref = text(hw?.source_ref || hw?.sourceRef || '');
    if (ev.length >= 12) savedKeys.add(ev.slice(0, 32));
    if (ref) savedKeys.add(ref);
  }

  const all = [];
  for (const lesson of safeLessons) {
    if (!lesson) continue;
    const slides = parseJsonSafe(lesson.slides_json ?? lesson.slides, []);
    const asr = parseJsonSafe(lesson.asr_json ?? lesson.asr, []);
    if (!Array.isArray(asr) || !asr.length) continue;
    const reqs = extractRequirements({
      lesson,
      slides: Array.isArray(slides) ? slides : [],
      asr
    });
    for (const req of reqs) {
      const evNorm = normalize(req.quote).slice(0, 32);
      const alreadySaved =
        (evNorm.length >= 12 && savedKeys.has(evNorm)) ||
        (req.citationId && savedKeys.has(req.citationId));
      all.push({
        ...req,
        courseId: course && course.id ? course.id : text(lesson.course_id || lesson.courseId),
        courseName: course && course.name ? course.name : '',
        alreadySaved: Boolean(alreadySaved)
      });
    }
  }

  all.sort((a, b) => {
    const rank = { 作业: 0, 考试: 1, 展示: 2, 课程安排: 3 };
    if (a.alreadySaved !== b.alreadySaved) return a.alreadySaved ? 1 : -1;
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    if ((rank[a.kind] ?? 9) !== (rank[b.kind] ?? 9)) return (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9);
    const da = text(a.lessonDate);
    const dbDate = text(b.lessonDate);
    if (da !== dbDate) return dbDate.localeCompare(da);
    return a.startSec - b.startSec;
  });

  return all.slice(0, Math.max(1, Number(limit) || 24));
}

export default { extractEvidence, scanCourseClues };
