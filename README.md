<div align="center">

# 求是学伴 · ZJU Study Copilot

**本地优先的个人 AI 学习工作台，为浙大学生做的。**

课表、课件、课堂录音转写、作业 DDL、复习笔记、考前自测 —— 全部收在一个只跑在你自己电脑上的小服务里。

[![Node](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen)](package.json)
[![Storage](https://img.shields.io/badge/data-100%25%20local-1D5BBF)](#隐私与安全)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

---

## 这是什么

一个 `npm start` 就能跑起来的本地 Web 应用。它登录学校系统、同步你的课表和课件、把 PPT 和课堂录音转写**逐页对齐**，再让你用自然语言问自己的课程：*「第 3 讲的动态规划讲了哪几个状态转移？」「概率论下次作业什么时候交？」「帮我用第 5 讲的 PPT 出一套自测题。」*

Architecture:

```text
┌──────────────────────────────────────────────────────────────┐
│  浏览器 (localhost:4176)                                      │
└───────────────┬──────────────────────────────────────────────┘
                │ HTTP + SSE
┌───────────────▼──────────────────────────────────────────────┐
│  Node 22 · 零 npm 依赖                                        │
│                                                              │
│  server/index.mjs        静态页 + JSON API + SSE              │
│  server/vault.mjs        AES-256-GCM 凭证保险箱               │
│  server/sync/*           ZJUAM 登录 · 课表 · 课件 · DDL        │
│  server/parsers/*        可插拔解析器 (PPTX / PDF / DOCX / OCR)│
│  server/llm/*            OpenAI + Anthropic 双协议客户端       │
│  server/copilot/*        FTS5 索引 + 工具调用 Agent            │
│  server/exporters/*      Obsidian Vault · .ics 日历            │
│                                                              │
│  data/study-copilot.sqlite   ← 全部数据（WAL）                 │
│  data/vault.key / vault.enc  ← 本机凭证（0600）               │
└──────────────────────────────────────────────────────────────┘
```

## 特性

| | 能力 | 说明 |
| --- | --- | --- |
| 🔐 | **ZJUAM 统一身份认证** | 账号密码只写进本机 AES-256-GCM 加密的 `vault.enc`，不经过任何第三方服务器。 |
| 📅 | **课表同步（`yjsy` / `zdbk`）** | 研究生 / 本科生两套课表接口，同步课程、时间、地点、教师。 |
| 🧠 | **智云 PPT × ASR 逐页对齐** | 把课堂回放里的幻灯片翻页时间点与语音转写对齐，生成「第 12 页讲了什么」级别的笔记。 |
| ⏰ | **`courses.zju.edu.cn` DDL 雷达** | 作业标题、原文要求、结构化截止时间、提交方式，一条不落。 |
| 💬 | **课程 Copilot（可溯源）** | 基于 SQLite FTS5 的本地检索 + 工具调用 Agent。每条结论都带 `cite://` 引用，点开能看原文。 |
| 🔌 | **双协议 LLM，按任务绑定模型** | 同一套代码支持 OpenAI 与 Anthropic；`align` / `copilot` / `vision` 可分别绑定不同模型与厂商。 |
| 📦 | **可插拔解析器** | PPTX / PDF / DOCX / 图片解析按优先级排队，换解析器不用改业务代码。 |
| 🗂️ | **Obsidian Vault 导出** | 一键生成 `<课程>/00-课程总览与作业.md`、`01-…md` 和 `_index.md`，全程 `[[wikilink]]`。 |
| 🗓️ | **`.ics` 日历导出** | RFC 5545 标准，含 `Asia/Shanghai` 时区、作业 24 小时提醒、75 octet 折行。 |
| 🧾 | **诚实的能力边界** | 遇到学校验证码就直说，需要你手动过一次；先缓存 Cookie 再继续同步。 |

## 快速开始

要求：**Node.js ≥ 22**（用到了内置的 `node:sqlite`）。不需要 `npm install` —— 这个项目没有运行时依赖。

```bash
git clone https://github.com/<you>/zju-study-copilot.git
cd zju-study-copilot

npm start          # 1 秒内起在 http://127.0.0.1:4176
```

首次打开会引导你完成三件事：

1. **填写统一身份认证账号**（加密后存本机，只用于登录学校系统）；
2. **绑定一个模型**（OpenAI 兼容接口或 Anthropic 接口，Base URL / Key / Model 自填）；
3. **同步课表**（可选开启「30 分钟后自动同步」或「每晚同步」）。

> 所有数据都落在 `./data/`。想搬家？备份这个目录，或者用设置里的导出功能。

### Docker

```bash
docker compose up -d --build
# 打开 http://127.0.0.1:4176
```

镜像基于 `node:22-bookworm-slim`，装了 `python3` 和 `python3-pypdf` 用于文本抽取（OCR 相关包默认注释掉，需要扫扫描件时自行打开）。容器以非 root 的 `node` 用户运行，数据通过 `./data:/data` 持久化，端口只绑定 `127.0.0.1`。

## 怎么用

### 1. 让它认识你的课

同步一次课表后，`courses` 表里就有课程、教师、学期和固定上课时段；再同步课件与回放，`lessons` 里会填上课次日期、幻灯片、语音转写与自动对齐的笔记。

### 2. 问它课程问题

Copilot 是**只读**的：它只能查你的资料，不能改任何东西。它暴露五个工具：

| 工具 | 用途 |
| --- | --- |
| `list_my_courses` | 这门学期有哪些课、教师是谁、还有几份作业没做 |
| `list_assignments` | 作业原文、结构化截止时间、提交方式、来源 |
| `get_lesson_notes` | 某次课的摘要、要点、考点提示、回放链接 |
| `search_study_materials` | 在 PPT 逐页内容、ASR 转写、笔记、作业、资料正文里全文检索 |
| `read_evidence` | 读取某条引用的完整原文 |

答案里的引用长这样：[数据结构与算法 第 2 讲 PPT P.12](cite://slide:l2:p12)。前端会把合法的 `cite://` 变成可点击的证据抽屉；**编造的引用会被自动剥掉**（只保留文字），不会污染你的笔记。

> 提示：模型的回答质量取决于你绑定的模型和资料完整度。资料没同步全时，它会明确说「当前课程资料中没有找到相关内容」，而不是编一段出来。

### 3. 导出到 Obsidian / 日历

设置页里有两个导出按钮：**导出 Obsidian 库**（选一个目录，例如 `~/Documents/StudyVault`）和 **导出 .ics**（导入系统日历）。

导出的笔记自带 YAML frontmatter（`course` / `teacher` / `semester` / `lesson` / `date` / `replay_url` / `tags`），逐页笔记里有 `[▶ 00:34:18](回放地址)` 这样的时间戳链接，作业是可勾选的 `- [ ]` 清单。整个库长这样：

```text
StudyVault/
├── _index.md                       # MOC，所有课程入口
└── 数据结构与算法/
    ├── _index.md                   # 本课程目录（[[wikilink]]）
    ├── 00-课程总览与作业.md
    ├── 01-第 1 讲 绪论与复杂度.md
    └── 02-第 2 讲 树与二叉树.md
```

导出逻辑也可以直接复用：`server/exporters/markdown.mjs` 的 `exportToObsidianVault(db, vaultDir, { courseIds })`，以及 `server/exporters/ics.mjs` 的 `exportScheduleToIcs(db, { courseIds, termStartDates })`。

## 隐私与安全

- **凭证加密**：`vault.key` 与 `vault.enc` 都在 `data/`，文件权限 `0600`，算法 AES-256-GCM。日志、API 响应和前端永远拿不到明文密码。
- **不出本机**：唯一的外部请求是*你配置的* LLM 接口和学校系统。没有遥测、没有统计、没有中转服务器。
- **只绑 localhost**：默认 `HOST=127.0.0.1`，容器里也只发布 `127.0.0.1:4176`。想给局域网用请自己加反向代理和鉴权。
- **数据可删**：删掉 `data/` 就是完全清空，没有云端副本。

## 项目结构

```text
zju-study-copilot/
├── server/
│   ├── index.mjs            HTTP 服务（静态页 + API + SSE）
│   ├── db.mjs               SQLite schema（courses / lessons / assignments /
│   │                        materials / knowledge_fts / copilot_messages）
│   ├── vault.mjs            AES-256-GCM 凭证保险箱
│   ├── copilot/
│   │   ├── index-store.mjs  FTS5 中文 bigram 索引
│   │   └── agent.mjs        工具调用 Agent + 引用校验
│   └── exporters/
│       ├── ics.mjs          RFC 5545 日历
│       └── markdown.mjs     Obsidian Vault
├── tests/                   node --test
├── Dockerfile
└── docker-compose.yml
```

## 开发与测试

```bash
node --test tests/                       # 全部测试
node --test tests/copilot-exporters.test.mjs
```

测试不联网、不碰真实凭证：LLM 层用注入的假 `streamFn`，数据库用临时目录里的 SQLite。

## 常见问题

**Q：登录时提示需要验证码？**
A：学校登录页有时会出现验证码。程序不会绕过它，而是把验证码截图给你、等你手动完成一次；之后会复用加密保存的 Cookie，直到它过期。

**Q：支持别的学校吗？**
A：同步层是按浙大的接口写的。解析器、LLM 客户端、Copilot 和导出器都是通用的，接别的教务系统只需替换 `server/sync/*`。

**Q：会不会把我抓下来的课件传到云端？**
A：不会。课件原文默认留在本地；只有你在聊天里提问时，被检索到的**文本片段**会作为上下文发给你自己配置的模型。

**Q：为什么不支持多人？**
A：这是个人工作台。没有账号体系、没有共享空间，一个人一份数据，简单且不容易出错。

## License

[MIT](LICENSE) © 2026 ZJU Study Copilot Contributors

本项目与浙江大学官方无关，仅用于个人学习资料管理。请遵守学校信息系统使用规定，不要用它批量抓取或分发他人课程资料。
