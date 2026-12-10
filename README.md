<div align="center">

# 求是学伴 · ZJU Study Copilot

**本地优先的浙大研究生学习工作台：课表、智云课堂 PPT × ASR、课程资料，只跑在你自己的电脑上。**

[![Node](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen)](package.json)
[![Storage](https://img.shields.io/badge/data-100%25%20local-5e6ad2)](#隐私与安全)
[![Tests](https://img.shields.io/badge/tests-173%20passing-brightgreen)](tests)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

---

## 这是什么

一个 `npm start` 就能跑起来的本地 Web 应用（Node.js ≥ 22，零 npm 依赖）：

- 用浙大统一身份认证登录**研究生教务（yjsy）**，拉取课表、官方教学周历与教务备注；
- 自动绑定**智云课堂**，采集每一讲的 PPT 截图与原始 ASR 转写，逐页对齐、可回放定位；
- 把课次、课件、转写、作业与课程信息收在一个本机工作台里，支持 Markdown / Obsidian / `.ics` 导出。

所有账号、课表、课件、转写和模型密钥都只保存在本机 SQLite / 加密文件里，不上传任何第三方服务器。

## 截图

| 课表 | 课程详情与课程信息 |
| --- | --- |
| ![课表](docs/screenshot-timetable.png) | ![课程详情](docs/screenshot-course.png) |

| PPT × ASR 工作台 | 首次使用引导 |
| --- | --- |
| ![工作台](docs/screenshot-studio.png) | ![初始化引导](docs/screenshot-onboarding.png) |

## 功能

**课表**
- 双模式导入：`fast` 纯结构化（不调用模型）；`advanced` 可选择用模型对照官方周历校准教务 `bz` 备注；
- 工程师学院 1–14 节作息、多节次跨行排课、1–18 周周条与 7×14 网格、`.ics` 导出；
- 课表确认页直接展示最终网格，逐门切换「采用校准 / 保留教务原始」。

**课程资料**
- 智云课堂自动绑定（唯一候选静默绑定，多候选时确认一次）与增量采集；
- 每讲逐页 PPT、对应时间戳的原始 ASR、回放定位、FTS5 原话检索；
- 课程列表 / 课次列表；课次按「课表星期 × 周次」生成，未采集课次单独分组，不会缺失尾周；
- **课程编辑**：名称、代码、教师、学期、校区、教室、学分、课程描述，以及多个上课时间段。

**体验**
- Stripe 风格浅色界面（深色可切换）、⌘K 命令面板、全局首次使用引导；
- 全局初始化模式：无课表时不显示侧栏与设置，只保留「连接教务 → 确认课表 → 进入工作台」；
- 没有账号时可以「载入虚构示例」体验完整流程。

## 快速开始

```bash
git clone <this repo> zju-study-copilot
cd zju-study-copilot

# Node.js >= 22
npm start
# → http://127.0.0.1:4176
```

首次打开会进入初始化引导：

1. 登录研究生教务（统一身份认证）；
2. **可选**：配置自己的模型（开源版默认不带任何密钥，不配置就只用快速模式）；
3. 拉取并确认课表 → 进入工作台；之后智云资料会在后台自动采集。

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
- 所有课程、课件与转写保存在本机 SQLite；不连接任何汇总服务器；
- 模型 API Key 仅保存在本机数据库，随请求直接发送到你填写的模型服务商；
- 运行日志与错误信息会做密钥脱敏。

## 项目结构

```text
server/index.mjs           HTTP 服务与静态资源
server/api.mjs             JSON API
server/db.mjs              SQLite schema 与迁移
server/zju/                ZJUAM / yjsy / 智云绑定与采集
server/llm/                课表备注校准的模型调用
web/index.html, app.js     前端（零构建）
web/styles.css             基础样式
web/redesign.css           设计系统（Stripe 风格、深浅主题）
tests/                     173 个离线测试（node:test）
timetable-lite/            早期独立课表原型（保留备查）
```

## 开发与测试

```bash
npm test        # 173 passing，离线 mock，不访问真实教务
node --check web/app.js
```

## 已知边界

- 自动化测试全部离线 mock；真实账号首次导入、确认固定课表、后台采集需在本机用真实账号跑一遍；
- 学校登录出现验证码时需要手动过一次，后台采集遇到登录失效会暂停并提示重新登录；
- ASR 为智云原始转写，识别错误会原样保留，不自动“修正”为教师原话；
- 未配置模型时只能使用快速模式；高级模式需要你在本机配置模型。

## License

[MIT](LICENSE)
