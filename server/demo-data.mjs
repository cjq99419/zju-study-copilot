/**
 * server/demo-data.mjs
 *
 * 100% 虚构的演示数据：只在本地开发 / 首次体验时使用，方便在没有真实
 * 统一身份认证账号的情况下完整体验同步、对齐、Copilot 与导出功能。
 *
 * 严格零 PII：课程、教师、课件、作业、材料全部是编造的通用大学课程，
 * 不包含任何真实学号、姓名、密码或真实个人课表。
 *
 * 数据约定：
 *  - 三门课程都写入 `courses.is_demo = 1`；
 *  - `clearDemoData` 只删除 `is_demo = 1` 的课程，依赖外键级联清理
 *    课次 / 作业 / 材料，绝不碰用户自己创建或同步的真实数据；
 *  - 两个函数都是幂等的：重复 seed 不会产生重复行，重复 clear 也不会报错。
 */

import { createSettingsStore } from './db.mjs';

const DEMO_YEAR = new Date().getFullYear();
const SEMESTER = `${DEMO_YEAR}-${DEMO_YEAR + 1} 秋冬`;
const NOW = new Date().toISOString();
const DEMO_WEEKS = Array.from({ length: 16 }, (_, idx) => idx + 1);

function demoDateFromOffset(daysOffset) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + daysOffset);
  return d;
}

function isoDateOf(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function cnMonthDay(date) {
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function nextWeekdayFromToday(targetIsoDay, minOffset = 3) {
  for (let offset = minOffset; offset <= minOffset + 7; offset += 1) {
    const candidate = demoDateFromOffset(offset);
    const isoDay = candidate.getDay() === 0 ? 7 : candidate.getDay();
    if (isoDay === targetIsoDay) return candidate;
  }
  return demoDateFromOffset(minOffset);
}

const DEMO_DUE_DS1 = demoDateFromOffset(2);
const DEMO_DUE_DS2_WED = nextWeekdayFromToday(3, 4);
const DEMO_DUE_MA1 = demoDateFromOffset(4);
const DEMO_DUE_MA2 = demoDateFromOffset(7);
const DEMO_DUE_CN1 = demoDateFromOffset(5);

function json(value) {
  return JSON.stringify(value);
}

/* ------------------------------------------------------------------ */
/* 虚构课程                                                             */
/* ------------------------------------------------------------------ */

const DEMO_COURSES = [
  {
    id: 'demo-course-ds',
    name: '数据结构与算法',
    code: 'CS201',
    teacher: '林教授',
    semester: SEMESTER,
    campus: '紫金港',
    location: '东1-201',
    credits: 3,
    color: '#1D5BBF',
    schedule: [
      {
        dayOfWeek: 2,
        startPeriod: 1,
        endPeriod: 2,
        startTime: '08:00',
        endTime: '09:35',
        weeks: DEMO_WEEKS,
        room: '东1-201',
        termLabel: '秋冬'
      },
      {
        dayOfWeek: 4,
        startPeriod: 1,
        endPeriod: 2,
        startTime: '08:00',
        endTime: '09:35',
        weeks: DEMO_WEEKS,
        room: '东1-201',
        termLabel: '秋冬'
      }
    ],
    rules: {
      attendance: '每节课开始用课程平台扫码签到；缺勤超过三次需要在期末前提交书面说明。',
      assessment: '平时成绩 30%（作业 + 实验 + 课堂参与），期末考试 70%，闭卷。',
      submission: '作业统一在学在浙大提交 PDF；实验报告需要附运行截图与测试数据。',
      notes: '课件与课堂回放都会在课后两天内上传；复习时优先看对齐后的详细笔记。',
      links: [
        { title: '课程主页（演示链接）', url: 'https://example.edu/demo/cs201' },
        { title: '课程讨论区（演示链接）', url: 'https://example.edu/demo/cs201/forum' }
      ]
    }
  },
  {
    id: 'demo-course-ma',
    name: '概率论与数理统计',
    code: 'MA204',
    teacher: '周教授',
    semester: SEMESTER,
    campus: '紫金港',
    location: '西2-105',
    credits: 3,
    color: '#0F766E',
    schedule: [
      {
        dayOfWeek: 1,
        startPeriod: 3,
        endPeriod: 4,
        startTime: '10:00',
        endTime: '11:35',
        weeks: DEMO_WEEKS,
        room: '西2-105',
        termLabel: '秋冬'
      },
      {
        dayOfWeek: 3,
        startPeriod: 3,
        endPeriod: 4,
        startTime: '10:00',
        endTime: '11:35',
        weeks: DEMO_WEEKS,
        room: '西2-105',
        termLabel: '秋冬'
      }
    ],
    rules: {
      attendance: '随机点名，缺勤按比例扣平时分。',
      assessment: '平时作业 20% + 两次小测 20% + 期末考试 60%。',
      submission: '习题写在作业纸上，拍照后合并为一个 PDF 上传。',
      notes: '考试允许携带一张 A4 手写公式纸，不接受打印稿。',
      links: [{ title: '习题课安排（演示链接）', url: 'https://example.edu/demo/ma204' }]
    }
  },
  {
    id: 'demo-course-cn',
    name: '计算机网络',
    code: 'CS305',
    teacher: '陈教授',
    semester: SEMESTER,
    campus: '玉泉',
    location: '曹光彪 302',
    credits: 3,
    color: '#B45309',
    schedule: [
      {
        dayOfWeek: 5,
        startPeriod: 6,
        endPeriod: 8,
        startTime: '13:25',
        endTime: '15:50',
        weeks: DEMO_WEEKS,
        room: '曹光彪 302',
        termLabel: '秋冬'
      }
    ],
    rules: {
      attendance: '不强制点名，但实验课必须到场完成。',
      assessment: '实验 40% + 平时作业 20% + 期末考试 40%。',
      submission: '实验报告以团队为单位提交，每个团队最多三人。',
      notes: '抓包实验使用 Wireshark，报告里必须包含关键报文字段截图。',
      links: [
        { title: '实验环境说明（演示链接）', url: 'https://example.edu/demo/cs305/lab' }
      ]
    }
  }
];

/* ------------------------------------------------------------------ */
/* 虚构课次（5 节，其中 3 节带完整课件 / 字幕 / 三风格笔记）             */
/* ------------------------------------------------------------------ */

function demoNotes({ detailed, exam, outline, takeaways, alerts = [], warnings = [] }) {
  return {
    detailed,
    exam,
    outline,
    keyTakeaways: takeaways,
    ruleAlerts: alerts,
    warnings,
    modelUsed: 'demo-fictional-model',
    updatedAt: NOW
  };
}

function demoSlide({ page, title, createdSec, endSec, tags, bullets, teacherNote, asrExcerpt }) {
  return {
    page,
    title,
    // 演示数据不携带真实图片，避免浏览器去请求虚构域名。
    imgUrl: '',
    localPath: '',
    createdSec,
    endSec,
    intervals: [[createdSec, endSec]],
    tags,
    pptBullets: bullets,
    teacherNote,
    asrExcerpt
  };
}

const DEMO_LESSONS = [
  {
    id: 'demo-lesson-ds-1',
    courseId: 'demo-course-ds',
    indexNum: 1,
    title: '第 1 讲 算法复杂度与渐进分析',
    date: `${DEMO_YEAR}-09-08`,
    startTime: '08:00',
    endTime: '09:35',
    location: '东1-201',
    lecturer: '林教授',
    zhiyunCourseId: 'demo-zhiyun-cs201',
    zhiyunSubId: 'demo-sub-ds-1',
    replayUrl: 'https://example.edu/demo/replay/ds-1',
    asrStatus: 'ready',
    pptStatus: 'ready',
    noteStatus: 'ready',
    summary: '介绍大 O、大 Ω、大 Θ 记号，并用顺序查找与二分查找对比增长趋势。',
    notes: demoNotes({
      detailed:
        '## 一、为什么需要复杂度\n算法分析关心输入规模 n 增长时，运行时间与额外内存如何增长。常数因子与低阶项在 n 足够大时可以被忽略。\n\n## 二、三种渐进记号\n- 大 O：上界，f(n) = O(g(n)) 表示存在常数 c 与 n0，使得 n ≥ n0 时 f(n) ≤ c·g(n)。\n- 大 Ω：下界。\n- 大 Θ：紧确界，上下界同阶。\n\n## 三、例子\n顺序查找最坏 O(n)，二分查找最坏 O(log n)，但二分查找要求数据有序。',
      exam: '考点：\n1. 给出代码写出最坏时间复杂度；\n2. 区分大 O 与大 Θ；\n3. 二分查找的适用前提。\n易错点：把大 O 当作精确运行时间，或忽略 log 的底数在渐进意义下不影响阶。',
      outline: '1. 复杂度动机\n2. O / Ω / Θ\n3. 顺序查找 vs 二分查找\n4. 常见复杂度排序',
      takeaways: ['大 O 描述增长上界，不等于实际耗时', '二分查找 O(log n) 但要求有序'],
      alerts: ['实验一需要提交复杂度对比表']
    }),
    slides: [
      demoSlide({
        page: 1,
        title: '算法复杂度',
        createdSec: 0,
        endSec: 300,
        tags: ['复杂度', '渐进分析'],
        bullets: ['时间复杂度描述增长趋势', '空间复杂度衡量额外内存'],
        teacherNote: '老师强调：大 O 只描述上界，不要把常数因子当成重点。',
        asrExcerpt: '今天我们先把复杂度这件事讲清楚。'
      }),
      demoSlide({
        page: 2,
        title: '二分查找',
        createdSec: 300,
        endSec: 720,
        tags: ['二分查找', '有序数组'],
        bullets: ['每次比较排除一半区间', '最坏 O(log n)', '要求数组有序'],
        teacherNote: '老师提醒：面试里写二分要说明区间闭合方式。',
        asrExcerpt: '二分查找的前提是数组已经有序。'
      })
    ],
    asr: [
      { startSec: 0, endSec: 120, text: '今天这一讲我们讨论算法复杂度，先复习一下什么是渐进分析。' },
      { startSec: 300, endSec: 420, text: '二分查找每次把搜索范围缩小一半，所以最坏情况是对数级别。' },
      { startSec: 660, endSec: 720, text: '实验一的要求是写一个复杂度对比表，下次课之前完成。' }
    ]
  },
  {
    id: 'demo-lesson-ds-2',
    courseId: 'demo-course-ds',
    indexNum: 2,
    title: '第 2 讲 线性表：栈与队列',
    date: `${DEMO_YEAR}-09-10`,
    startTime: '08:00',
    endTime: '09:35',
    location: '东1-201',
    lecturer: '林教授',
    zhiyunCourseId: 'demo-zhiyun-cs201',
    zhiyunSubId: 'demo-sub-ds-2',
    replayUrl: 'https://example.edu/demo/replay/ds-2',
    asrStatus: 'ready',
    pptStatus: 'ready',
    noteStatus: 'ready',
    summary: '用数组与链表分别实现栈和队列，比较各操作的时间复杂度。',
    notes: demoNotes({
      detailed:
        '## 一、栈\n后进先出（LIFO）。数组实现时 push / pop 均为 O(1)，但需要处理扩容。\n\n## 二、队列\n先进先出（FIFO）。用循环数组可以避免整体搬移，入队出队 O(1)。\n\n## 三、链表实现\n单链表头插头删 O(1)，但访问第 k 个元素需要 O(k)。',
      exam: '考点：用两个栈实现队列、循环队列的判空判满条件、链表反转。',
      outline: '1. 栈\n2. 队列\n3. 循环数组\n4. 链表实现对比',
      takeaways: ['栈是 LIFO，队列是 FIFO', '循环队列用取模避免搬移'],
      alerts: ['实验报告需要附运行截图']
    }),
    slides: [
      demoSlide({
        page: 1,
        title: '栈与队列',
        createdSec: 0,
        endSec: 480,
        tags: ['栈', '队列'],
        bullets: ['栈：后进先出', '队列：先进先出', '均可用数组或链表实现'],
        teacherNote: '老师提醒：循环队列的判满要留一个空位。',
        asrExcerpt: '栈和队列都是线性表，区别只在操作的次序。'
      })
    ],
    asr: [
      { startSec: 0, endSec: 90, text: '栈是后进先出，队列是先进先出。' },
      {
        startSec: 600,
        endSec: 700,
        text: `周三（${cnMonthDay(DEMO_DUE_DS2_WED)}）上课前把实验报告交到学在浙大，记得附运行截图和测试数据。`
      }
    ]
  },
  {
    id: 'demo-lesson-ma-1',
    courseId: 'demo-course-ma',
    indexNum: 1,
    title: '第 1 讲 随机事件与概率',
    date: `${DEMO_YEAR}-09-07`,
    startTime: '10:00',
    endTime: '11:35',
    location: '西2-105',
    lecturer: '周教授',
    zhiyunCourseId: 'demo-zhiyun-ma204',
    zhiyunSubId: 'demo-sub-ma-1',
    replayUrl: 'https://example.edu/demo/replay/ma-1',
    asrStatus: 'ready',
    pptStatus: 'ready',
    noteStatus: 'ready',
    summary: '回顾样本空间、事件运算与古典概型，强调互斥与独立的区别。',
    notes: demoNotes({
      detailed:
        '## 一、样本空间与事件\n随机试验所有可能结果构成样本空间 Ω，事件是 Ω 的子集。\n\n## 二、概率的公理化定义\n非负性、规范性、可列可加性。\n\n## 三、古典概型\n当样本点等可能时，P(A) = |A| / |Ω|。',
      exam: '考点：事件运算、古典概型计数、互斥与独立的判断。',
      outline: '1. 样本空间\n2. 事件运算\n3. 公理化定义\n4. 古典概型',
      takeaways: ['互斥不等于独立', '古典概型要求样本点等可能'],
      alerts: []
    }),
    slides: [
      demoSlide({
        page: 1,
        title: '随机事件',
        createdSec: 0,
        endSec: 360,
        tags: ['样本空间', '事件'],
        bullets: ['样本空间是全部可能结果', '事件是样本空间的子集'],
        teacherNote: '老师强调：写事件时先说清楚样本空间。',
        asrExcerpt: '先定义样本空间，再谈事件。'
      })
    ],
    asr: [
      { startSec: 0, endSec: 120, text: '概率论研究的对象是随机现象，先定义样本空间。' },
      { startSec: 400, endSec: 520, text: '互斥和独立是两个不同的概念，考试里经常放在一起考。' }
    ]
  },
  {
    id: 'demo-lesson-ma-2',
    courseId: 'demo-course-ma',
    indexNum: 2,
    title: '第 2 讲 条件概率与全概率公式',
    date: `${DEMO_YEAR}-09-09`,
    startTime: '10:00',
    endTime: '11:35',
    location: '西2-105',
    lecturer: '周教授',
    zhiyunCourseId: 'demo-zhiyun-ma204',
    zhiyunSubId: 'demo-sub-ma-2',
    replayUrl: 'https://example.edu/demo/replay/ma-2',
    asrStatus: 'none',
    pptStatus: 'ready',
    noteStatus: 'none',
    summary: '',
    notes: {},
    slides: [
      demoSlide({
        page: 1,
        title: '条件概率',
        createdSec: 0,
        endSec: 0,
        tags: ['条件概率'],
        bullets: ['P(A|B) = P(AB) / P(B)', '全概率公式按完备事件组分解'],
        teacherNote: '',
        asrExcerpt: ''
      })
    ],
    asr: []
  },
  {
    id: 'demo-lesson-cn-1',
    courseId: 'demo-course-cn',
    indexNum: 1,
    title: '第 1 讲 网络体系结构',
    date: `${DEMO_YEAR}-09-11`,
    startTime: '13:25',
    endTime: '15:50',
    location: '曹光彪 302',
    lecturer: '陈教授',
    zhiyunCourseId: 'demo-zhiyun-cs305',
    zhiyunSubId: 'demo-sub-cn-1',
    replayUrl: 'https://example.edu/demo/replay/cn-1',
    asrStatus: 'unavailable',
    pptStatus: 'ready',
    noteStatus: 'none',
    summary: '',
    notes: {},
    slides: [
      demoSlide({
        page: 1,
        title: '分层模型',
        createdSec: 0,
        endSec: 0,
        tags: ['OSI', 'TCP/IP'],
        bullets: ['OSI 七层', 'TCP/IP 四层', '分层带来解耦与复用'],
        teacherNote: '',
        asrExcerpt: ''
      })
    ],
    asr: []
  }
];

/* ------------------------------------------------------------------ */
/* 虚构作业：courses 与 asr 双来源                                       */
/* ------------------------------------------------------------------ */

const DEMO_ASSIGNMENTS = [
  {
    id: 'demo-assignment-ds-1',
    courseId: 'demo-course-ds',
    lessonId: 'demo-lesson-ds-1',
    title: '作业 1：复杂度对比表',
    description: '对顺序查找、二分查找、冒泡排序分别写出最好 / 最坏 / 平均时间复杂度，并说明推导过程。',
    dueDate: isoDateOf(DEMO_DUE_DS1),
    dueTime: '23:59',
    dueText: `${cnMonthDay(DEMO_DUE_DS1)} 23:59 前提交`,
    submitMethod: '学在浙大 · PDF',
    source: 'courses',
    sourceRef: 'demo-courses-hw-1',
    evidence: `学在浙大课程页 · 作业 1 原文：提交一份复杂度对比表，${cnMonthDay(DEMO_DUE_DS1)} 23:59 截止。`,
    confidence: 'high'
  },
  {
    id: 'demo-assignment-ds-2',
    courseId: 'demo-course-ds',
    lessonId: 'demo-lesson-ds-2',
    title: '实验报告：栈的应用',
    description: '实现括号匹配与表达式求值两个小程序，附运行截图、测试数据与复杂度分析。',
    dueDate: isoDateOf(DEMO_DUE_DS2_WED),
    dueTime: '08:00',
    dueText: `周三（${cnMonthDay(DEMO_DUE_DS2_WED)}）上课前提交实验报告`,
    submitMethod: '学在浙大 · PDF',
    source: 'asr',
    sourceRef: '[回放 00:10:00]',
    evidence: `第 2 讲课堂原话（00:10:00）：周三（${cnMonthDay(DEMO_DUE_DS2_WED)}）上课前把实验报告交到学在浙大，记得附运行截图和测试数据。`,
    confidence: 'high'
  },
  {
    id: 'demo-assignment-ma-1',
    courseId: 'demo-course-ma',
    lessonId: 'demo-lesson-ma-1',
    title: '习题二：条件概率与全概率公式',
    description: '教材第 2 章习题 5、7、9、12 题，要求写出完整推导步骤。',
    dueDate: isoDateOf(DEMO_DUE_MA1),
    dueTime: '23:59',
    dueText: `${cnMonthDay(DEMO_DUE_MA1)} 23:59 前提交`,
    submitMethod: '作业纸拍照合并 PDF',
    source: 'courses',
    sourceRef: 'demo-courses-hw-ma-1',
    evidence: `学在浙大课程页 · 习题二：${cnMonthDay(DEMO_DUE_MA1)} 23:59 前提交，需写完整推导。`,
    confidence: 'high'
  },
  {
    id: 'demo-assignment-ma-2',
    courseId: 'demo-course-ma',
    lessonId: 'demo-lesson-ma-1',
    title: '补充练习：贝叶斯公式',
    description: '用贝叶斯公式解释一次医学检测的阳性预测值，并讨论先验概率的影响。',
    dueDate: isoDateOf(DEMO_DUE_MA2),
    dueTime: '',
    dueText: `${cnMonthDay(DEMO_DUE_MA2)} 下次习题课带来`,
    submitMethod: '课堂纸质提交',
    source: 'asr',
    sourceRef: '[回放 01:05:30]',
    evidence: '第 1 讲课堂原话（01:05:30）：下次习题课把贝叶斯公式那道补充练习带来。',
    confidence: 'medium'
  },
  {
    id: 'demo-assignment-cn-1',
    courseId: 'demo-course-cn',
    lessonId: 'demo-lesson-cn-1',
    title: '作业 1：抓包分析报告',
    description: '用 Wireshark 抓取一次 HTTP 请求，分析 TCP 三次握手与 HTTP 报文首部字段。',
    dueDate: isoDateOf(DEMO_DUE_CN1),
    dueTime: '23:59',
    dueText: `${cnMonthDay(DEMO_DUE_CN1)} 23:59 前提交`,
    submitMethod: '学在浙大 · PDF',
    source: 'courses',
    sourceRef: 'demo-courses-hw-cn-1',
    evidence: `学在浙大课程页 · 作业 1：抓包分析报告，${cnMonthDay(DEMO_DUE_CN1)} 23:59 截止。`,
    confidence: 'high'
  },
  {
    id: 'demo-assignment-cn-2',
    courseId: 'demo-course-cn',
    lessonId: 'demo-lesson-cn-1',
    title: '课堂提问：TCP 三次握手',
    description: '准备一段两分钟的口头说明：为什么两次握手不够，第三次握手解决了什么问题。',
    dueDate: '',
    dueTime: '',
    dueText: '下节课随机抽人回答',
    submitMethod: '课堂口头',
    source: 'asr',
    sourceRef: '[回放 01:12:30]',
    evidence: '第 1 讲课堂原话（01:12:30）：下节课我会随机抽人讲讲为什么需要三次握手。',
    confidence: 'medium'
  }
];

/* ------------------------------------------------------------------ */
/* 虚构材料（已带解析文本，便于直接体验检索）                             */
/* ------------------------------------------------------------------ */

const DEMO_MATERIALS = [
  {
    id: 'demo-material-ds-1',
    courseId: 'demo-course-ds',
    lessonId: 'demo-lesson-ds-1',
    name: '数据结构与算法 · 第 1 讲课件.txt',
    mimeType: 'text/plain',
    size: 2048,
    source: 'local',
    parts: [
      {
        location: 'P.1',
        text: '算法复杂度：时间复杂度描述算法随输入规模增长的趋势，空间复杂度衡量额外内存占用。'
      },
      {
        location: 'P.2',
        text: '二分查找要求数据有序，每次比较排除一半区间，最坏时间复杂度为 O(log n)。'
      }
    ]
  },
  {
    id: 'demo-material-ma-1',
    courseId: 'demo-course-ma',
    lessonId: 'demo-lesson-ma-1',
    name: '概率论公式手册（演示）.md',
    mimeType: 'text/markdown',
    size: 1536,
    source: 'local',
    parts: [
      {
        location: '第一节',
        text: '古典概型：当样本空间中的样本点等可能时，P(A) 等于 A 包含的样本点数除以样本点总数。'
      },
      {
        location: '第二节',
        text: '条件概率：P(A|B) = P(AB) / P(B)，其中 P(B) > 0。'
      }
    ]
  },
  {
    id: 'demo-material-cn-1',
    courseId: 'demo-course-cn',
    lessonId: 'demo-lesson-cn-1',
    name: '计算机网络实验指导.txt',
    mimeType: 'text/plain',
    size: 1024,
    source: 'local',
    parts: [
      {
        location: '实验一',
        text: '使用 Wireshark 抓取一次 HTTP 请求，导出 TCP 三次握手的关键报文并标注 SYN、SYN-ACK、ACK。'
      }
    ]
  }
];

/* ------------------------------------------------------------------ */
/* 写入 / 清理                                                          */
/* ------------------------------------------------------------------ */

function countRows(db) {
  const count = (sql) => Number(db.prepare(sql).get()?.c) || 0;
  return {
    courses: count('SELECT COUNT(*) AS c FROM courses'),
    lessons: count('SELECT COUNT(*) AS c FROM lessons'),
    assignments: count('SELECT COUNT(*) AS c FROM assignments'),
    materials: count('SELECT COUNT(*) AS c FROM materials')
  };
}

/**
 * 幂等地写入虚构演示数据。
 * 重复调用不会产生重复行，也不会覆盖用户已经修改过的演示课程内容。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{courses: number, lessons: number, assignments: number, materials: number}}
 */
export function seedDemoData(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw Object.assign(new Error('seedDemoData 需要一个已打开的数据库连接'), { status: 500 });
  }

  const insertCourse = db.prepare(`
    INSERT INTO courses(
      id, name, code, teacher, semester, campus, location, credits, color,
      source_ids, schedule_json, rules_json, source_locked, is_demo,
      last_synced_at, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,1,?,?)
    ON CONFLICT(id) DO NOTHING
  `);

  for (const course of DEMO_COURSES) {
    insertCourse.run(
      course.id,
      course.name,
      course.code || '',
      course.teacher || '',
      course.semester || '',
      course.campus || '',
      course.location || '',
      Number.isFinite(course.credits) ? course.credits : null,
      course.color || '#1D5BBF',
      json({ demo: course.id }),
      json(course.schedule || []),
      json(course.rules || {}),
      NOW,
      NOW
    );
  }

  const insertLesson = db.prepare(`
    INSERT INTO lessons(
      id, course_id, index_num, title, date, start_time, end_time, location,
      lecturer, zhiyun_course_id, zhiyun_sub_id, replay_url, asr_status,
      ppt_status, note_status, summary, notes_json, slides_json, asr_json,
      updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO NOTHING
  `);

  for (const lesson of DEMO_LESSONS) {
    insertLesson.run(
      lesson.id,
      lesson.courseId,
      lesson.indexNum,
      lesson.title,
      lesson.date || '',
      lesson.startTime || '',
      lesson.endTime || '',
      lesson.location || '',
      lesson.lecturer || '',
      lesson.zhiyunCourseId || '',
      lesson.zhiyunSubId || '',
      lesson.replayUrl || '',
      lesson.asrStatus || 'none',
      lesson.pptStatus || 'none',
      lesson.noteStatus || 'none',
      lesson.summary || '',
      json(lesson.notes || {}),
      json(lesson.slides || []),
      json(lesson.asr || []),
      NOW
    );
  }

  const insertAssignment = db.prepare(`
    INSERT INTO assignments(
      id, course_id, lesson_id, title, description, due_date, due_time,
      due_text, submit_method, source, source_ref, evidence, confidence,
      completed, submitted_remote, attachments_json, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,'[]',?)
    ON CONFLICT(id) DO NOTHING
  `);

  for (const assignment of DEMO_ASSIGNMENTS) {
    insertAssignment.run(
      assignment.id,
      assignment.courseId,
      assignment.lessonId || '',
      assignment.title,
      assignment.description || '',
      assignment.dueDate || '',
      assignment.dueTime || '',
      assignment.dueText || '',
      assignment.submitMethod || '',
      assignment.source,
      assignment.sourceRef || '',
      assignment.evidence || '',
      assignment.confidence || 'high',
      NOW
    );
  }

  const insertMaterial = db.prepare(`
    INSERT INTO materials(
      id, course_id, lesson_id, name, mime_type, size, sha256, local_path,
      remote_url, source, parse_status, parser_id, parsed_parts_json, created_at
    ) VALUES(?,?,?,?,?,?,'','',?,?,'ready','builtin-asr',?,?)
    ON CONFLICT(id) DO NOTHING
  `);

  for (const material of DEMO_MATERIALS) {
    insertMaterial.run(
      material.id,
      material.courseId,
      material.lessonId || '',
      material.name,
      material.mimeType || 'application/octet-stream',
      Number(material.size) || 0,
      '',
      material.source || 'local',
      json(material.parts || []),
      NOW
    );
  }

  const settings = createSettingsStore(db);
  settings.update({ demoMode: true, onboardingCompleted: true });

  return countRows(db);
}

/**
 * 删除全部演示数据（仅 `is_demo = 1` 的课程及其级联的课次 / 作业 / 材料），
 * 并把 `demoMode` 关掉。用户自己的真实课程与笔记不受影响。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{deletedCourses: number}}
 */
export function clearDemoData(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw Object.assign(new Error('clearDemoData 需要一个已打开的数据库连接'), { status: 500 });
  }

  const ids = db
    .prepare('SELECT id FROM courses WHERE is_demo = 1')
    .all()
    .map((row) => String(row.id))
    .filter(Boolean);

  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    // 显式清理，避免依赖调用方是否开启了 PRAGMA foreign_keys。
    for (const table of ['materials', 'assignments', 'lessons']) {
      db.prepare(`DELETE FROM ${table} WHERE course_id IN (${placeholders})`).run(...ids);
    }
    db.prepare(`DELETE FROM courses WHERE id IN (${placeholders})`).run(...ids);
  }

  const settings = createSettingsStore(db);
  settings.update({ demoMode: false });

  return { deletedCourses: ids.length };
}

export const DEMO_COURSE_IDS = Object.freeze(DEMO_COURSES.map((course) => course.id));
export const DEMO_LESSON_IDS = Object.freeze(DEMO_LESSONS.map((lesson) => lesson.id));
export const DEMO_ASSIGNMENT_IDS = Object.freeze(DEMO_ASSIGNMENTS.map((assignment) => assignment.id));
export const DEMO_MATERIAL_IDS = Object.freeze(DEMO_MATERIALS.map((material) => material.id));
