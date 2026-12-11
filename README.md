<div align="center">

# 求是学伴 · ZJU Study Copilot

**本地优先的浙大研究生学习工作台：课表、智云课堂 PPT × ASR、课程资料，只跑在你自己的电脑上。**

[![Node](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen)](package.json)
[![Storage](https://img.shields.io/badge/data-100%25%20local-5e6ad2)](#隐私与安全)
[![Tests](https://img.shields.io/badge/tests-188%20passing-brightgreen)](tests)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

---

## 这是什么

一个 `npm start` 就能跑起来的本地 Web 应用（Node.js ≥ 22，零 npm 依赖）：

- 用浙大统一身份认证登录**研究生教务（yjsy）**，拉取课表、官方教学周历与教务备注；
- 自动绑定**智云课堂**，采集每一讲的 PPT 截图与原始 ASR 转写，逐页对齐、可回放定位；
- 把课次、课件、转写、作业与课程信息收在一个本机工作台里，支持 Markdown / Obsidian / `.ics` 导出。

数据默认保存在本机 SQLite 与加密文件里，不上传任何汇总服务器；只有在你主动配置了外部模型或远程解析器并触发相应功能时，相关片段才会发往你配置的接口地址。

## 截图

| 课表 | 课程详情与课程信息 |
| --- | --- |
| ![课表](docs/screenshot-timetable.png) | ![课程详情](docs/screenshot-course.png) |

| PPT × ASR 工作台 | 首次使用引导 |
| --- | --- |
| ![工作台](docs/screenshot-studio.png) | ![初始化引导](docs/screenshot-onboarding.png) |

## 功能

**课表与临期 DDL**
- 双模式导入：**课表快速模式**（零模型纯结构化读取教务排课与官方周历；不解析教务备注中的顺延/单双周/教室变更，导入后可在确认页核对）；**高级模式**（可选配模型对照官方周历校准教务备注）；
- 支持工程师学院 1–14 节作息、多节次跨行排课、单/双周排课（`1-16双周` 等）、1–18 周周条与 7×14 网格、`.ics` 日历导出（严格对齐周课表排课，仅导出未完成 DDL，不含已完成作业或非排课日的本地复习讲次）；
- 课表页集成「今日下一节」与「作业与 DDL 清单」（支持手动新增、**原地编辑改期/补充要求**、勾选完成、区分已逾期 / 3 天内、提交方式与原文依据溯源）；
- 支持跳过教务手动建课（建课时即可填写上课时间与单/双周，可在周条旁「校准起点」同步校准周日期与 `.ics` 导出）；
- 数据源说明：研究生教务（`yjsy`）是课表唯一基准，智云课堂负责每讲 PPT 与 ASR 采集；学在浙大（`courses.zju.edu.cn`）同步默认关闭，DDL 以手动登记与课堂原话提取为主。

**课程资料 & PPT × ASR 工作台**
- 智云课堂绑定与增量采集：唯一匹配课程自动绑定，遇到**同名平行班**时需在课程页点击一次「确认课堂」后开始后台增量采集；
- 本地离线闭环：支持手动「新建讲次」或拖拽上传 `.pptx` / `.pdf` / `.docx` / `.md` / `.txt` / `.srt` / `.vtt` 与录音 `.mp3` / `.wav` / `.m4a`；上传默认「自动新建一讲」避免误并——Markdown 自动按标题拆页、PDF 优先通过本机 PyMuPDF (`fitz`) 完整提取文字并渲染逐页版面图示、PPTX 仅提取文字与备注（工作台内提供原件下载，如需保留图形/公式版面建议先导出为 PDF 上传）、SRT / VTT 保留时间戳写入本讲转写并自动按关键词挂页（如需微调，可在整讲转写中点「调整对齐」），上传录音（或示例演示音轨）支持点击时间点直接页内跳转播放；删除单个本地附件会同步撤销其导入的课件页、字幕段与检索索引；
- 逐页 PPT 与带时间戳原始 ASR 对齐、通读整讲完整转写、回放定位、**逐页重点/考点/疑问标记与页边批注**（增量写入 SQLite 与 FTS5 索引）；
- 统一「导出」入口：支持单讲 Markdown 预览与下载，以及 **Obsidian 导出**（仅在主动选择 Obsidian 时填写本机库目录路径，将课程索引、逐讲笔记、个人批注与时间戳写入对应目录）。

**全库检索 & 可选 AI 溯源助教**
- **零模型全库检索（无需任何 API Key）**：顶栏 **⌘K 全局知识检索** 基于本地 SQLite FTS5 + 中文 bigram 索引，输入 2 字以上毫秒级命中全库 PPT、课堂转写、批注与作业，摘要居中高亮命中词，点击直达对应 PPT 页码与时间戳；
- **可选 AI 助教问答**：未配置外部模型时默认隐藏侧栏 AI 入口，保持界面极简；在「设置」中配置模型后自动启用，支持限定课程与知识源范围的 SSE 流式问答、引用核验与右侧原文溯源抽屉；
- 支持导出课程、课次、批注与作业结构化文本归档（JSON，不含原始附件文件、截图与账号密钥）。

**体验**
- 现代学术编辑风格（暖纸浅色 / 暖炭深色双主题）、⌘K 命令面板、全局首次使用引导；
- 三种首次入口：「连接浙大教务导入」「载入虚构示例体验」「手动建课 / 上传本地资料」。

## 快速开始

```bash
git clone <this repo> zju-study-copilot
cd zju-study-copilot

# Node.js >= 22
npm start
# → http://127.0.0.1:4176
```

首次打开浏览器进入初始化引导，支持三种方式上手：

- **方式 A · 连接浙大教务（推荐校内同学）**：使用统一身份认证登录研究生教务（yjsy）→ 选择快速模式（免模型）或高级模式（需先配模型）→ 在确认页核对后写入本地课表；若登录触发验证码，直接在页面中手动完成认证即可。
- **方式 B · 无账号 / 校外本地模式**：点击「手动建课 / 上传本地资料」直接创建课程并填写上课时间，上传 `.pptx` / `.pdf` / `.md` 与 `.srt` / `.vtt` 后自动导入讲次工作台，立即使用逐页批注、周课表、DDL 清单与 ⌘K 全文检索。
- **方式 C · 零配置示例体验**：点击「载入虚构示例体验」一键体验完整课表、DDL、PPT × ASR 批注、⌘K 检索与 Markdown / Obsidian 导出（注：示例数据为虚构文本，不包含真实 PPT 图片与真实课堂视频/人声回放；示例课次内置一段纯合成演示音轨，仅用于演示点击时间点跳转与播放体验，可在顶部提示条或「设置 → 数据」一键清除）。

> 校园网 / 本机代理环境下运行或请求 zjuam / yjsy / zhiyun 时，建议取消代理环境变量：
> `env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy npm start`

## 配置

复制 `.env.example` 为 `.env`（可选）：

```bash
HOST=127.0.0.1
PORT=4176
ZSC_DATA_DIR=./data
```

- 数据目录默认 `./data`（SQLite、加密凭据、附件）；
- 模型也可以在 Web 界面「设置 → 课表模型」里配置：OpenAI 兼容或 Anthropic 的 Base URL / 模型 / API Key，仅保存在本机；
- 高级模式需要模型；不配置模型时快速模式完全可用。

## 隐私与安全

- 账号密码使用本机 AES-256-GCM 加密（`vault.enc`），页面不保存学号/密码明文；
- 默认所有课程、课件、批注与转写保存在本机 SQLite；不连接任何汇总服务器；
- 模型 API Key 仅保存在本机数据库；只有当你主动配置并触发「高级课表校准」「AI 助教问答」或「远程解析器」时，对应文本/文件片段才会发往你配置的模型或解析接口；
- 运行日志与错误信息会做密钥脱敏。

## 项目结构

```text
server/index.mjs           HTTP 服务与静态资源
server/api.mjs             JSON API
server/db.mjs              SQLite schema 与迁移
server/zju/                ZJUAM / yjsy / 智云绑定与采集
server/llm/                课表备注校准与双协议模型调用
server/copilot/            SQLite FTS5 中文全文索引与可溯源 AI 助教
server/exporters/          Markdown / Obsidian / ICS 导出
web/index.html, app.js     前端（零构建）
web/styles.css             统一设计系统（深浅双主题）
tests/                     离线自动化测试（node:test）
timetable-lite/            早期独立课表原型（保留备查）
```

## 开发与测试

```bash
npm test        # 离线 mock 测试，不访问真实教务
node --check web/app.js
```

## 已知边界

- 自动化测试全部离线 mock；真实账号首次导入、确认固定课表、后台采集需在本机用真实账号跑一遍；
- 学校登录出现验证码时需在导入或「设置 → 账号」界面手动过一次，后台采集遇到登录失效会暂停并提示重新登录；
- 智云同名平行班需在课程页手动点击「确认课堂」选定班级后才会开始采集；
- ASR 为智云或本地字幕原始转写，识别错误会原样保留，不自动“修正”为教师原话；
- 不配置模型时，课表快速模式、本地上传工作台、逐页批注与 ⌘K / 零模型全库检索均完全可用；仅高级备注校准与 AI 助教流式问答需要配置模型。

## License

[MIT](LICENSE)
