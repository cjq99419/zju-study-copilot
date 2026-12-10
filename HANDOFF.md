# 求是学伴（`zju-study-copilot`）工程交接文档

> **分支**：`feat/zju-study-copilot`  
> **目录**：`zju-study-copilot/`（零外部 npm 依赖，Node.js >= 22 原生运行）  
> **测试状态**：`npm test` **173 / 173** 全绿（29 suites，离线全 mock，零个人隐私/密钥硬编码）

---

## 1. 当前产品定位与核心架构

系统聚焦**浙大研究生（含工程师学院非全日制）**的两件核心事：

1. **我的课表（教务系统 `yjsy.zju.edu.cn` 为唯一课表数据源）**
   - **完整导入流程**：`填单（学号/密码/模式）→ 拉取与校准 → 导入确认（过程页）→ 确认并固定课表`。
   - **双模式**：
     - `fast`（快速模式）：纯结构化直取（`yjsy` `kcbMap` + `sjddList` + 官方教学周历 `getJxrlByXnxq` + 校区/培养类型字典），0 正则、0 模型调用。
     - `advanced`（高级模式）：在结构化数据基础上，调用内置/配置的模型对照官方周历 7 天对照表解析教务 `bz` 备注（解决跨 17/18 周顺延及外院占位排课）。
   - **作息适配**：识别到「工程师学院」自动启用工院 1–14 节官方作息（第 6 节 `13:25–14:10`，晚间 11–14 节 `18:00–21:15`）。
   - **确认即固定**：确认落库后主课表只展示最终固定课表（1–18 周圆点条、7×14 网格、`.ics` 导出、重新导入），无多余过程性对比按钮。

2. **课程资料（智云课堂 `classroom.zju.edu.cn` 纯工程后台采集）**
   - **零模型自动入队**：课表导入确认后，后台自动触发智云绑定与采集（0 大模型调用），并支持课后时间窗/定时自动增量补采与认证过期暂停。
   - **精确绑定防串班**：按**精确起止课节时间（±5/10/15 分钟）+ 教室 + 教师**自动评分绑定；唯一候选（且同一大学期：`秋`/`冬` 兼容 `秋冬`，`春`/`夏` 兼容 `春夏`）直接静默绑定，绝不弹窗；仅在多候选完全打平时才弹窗。
   - **纯 PPT × 原始 ASR 工作台**：只保留讲次列表、逐页 PPT 图片、对应时间戳的原始 ASR 转写、回放定位、原话关键词检索（SQLite FTS5）与 Markdown / Obsidian 导出；已移除未讨论过的 AI 笔记生成/风格切换/AI 作业提取等杂乱前端面板。

---

## 2. 关键文件地图

| 模块 | 文件路径 | 职责 |
| --- | --- | --- |
| 服务入口 | `server/index.mjs` | HTTP 服务、静态资源托管、CLI/环境变量解析 |
| HTTP API | `server/api.mjs` | `/api/bootstrap`、`/api/timetable/import*`、`/api/zhiyun/*`、`/api/courses*`、`/api/export/ics` 等 |
| 数据库 | `server/db.mjs` | SQLite（`node:sqlite`）Schema：`courses`、`lessons`、`zhiyun_bindings`、`zhiyun_jobs`、`settings` 等 |
| 课表导入 | `server/zju/timetable-import.mjs` | `fast`/`advanced` 双模式导入、预览缓存、确认落库、内置模型兜底（读 `.env` / `../.data/assistant.env`） |
| 研究生教务 | `server/zju/yjsy.mjs` | CAS 登录、`getJxrlByXnxq` 周历、`queryXskbByLoginUser`（`kcbMap` + `sjddList`）、`queryById` 备注 |
| 备注校准 | `server/llm/schedule-reconciler.mjs` | 通用年份无关的 `weekReference` 7 天对照表与 LLM JSON 校准 |
| 智云绑定 | `server/zju/zhiyun-binding.mjs` | 候选课堂发现、精确时间/教室/教师评分、单候选静默绑定 |
| 智云采集 | `server/zju/zhiyun-collector.mjs` | 异步增量采集讲次、PPT 帧、ASR 转写、时间戳对齐与 FTS5 索引更新 |
| 自动调度 | `server/zju/zhiyun-auto-sync.mjs` | 课表确认后自动入队、课后时间窗轮询、认证过期暂停 |
| 全文检索 | `server/copilot/index-store.mjs` | 中文 bigram FTS5 索引（`slide` / `asr` 原文溯源） |
| 前端界面 | `web/index.html`, `web/app.js`, `web/styles.css` | 双主视图（「我的课表」「课程资料」）+ 右上角「设置」弹窗 |

---

## 3. 已知边界与下一步建议

1. **真实账号在线验收**：所有自动化测试均为离线 mock；真实浙大账号首次在线导入 → 确认固定课表 → 后台自动采集智云 PPT/ASR 需在本地服务（`http://127.0.0.1:4176`）用真实账号走一遍。
2. **网络环境**：在校园网/本机代理环境下运行服务或请求 `zjuam`/`yjsy`/`zhiyun`/DeepSeek 时，需取消代理环境变量（`env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY ...`）。
3. **后续可扩展方向（按需）**：
   - 基于已沉淀的结构化 `PPT + ASR` 底座，按用户明确需求再逐步加回**可信的原话问答 / 考前速览**（目前后端 `server/copilot/` 与 `server/zju/zhiyun-evidence.mjs` 仍保留并有单测覆盖，前端暂未暴露）。
   - `timetable-lite/` 目录为早期独立验证原型，逻辑已合入主项目，后续可按需清理。

---

## 4. 常用命令

```bash
# 运行全量测试（173 项）
cd zju-study-copilot && npm test

# 启动主服务（建议指定独立 dataDir 并清除代理）
env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy \
  ZSC_DATA_DIR=/tmp/zsc-data HOST=127.0.0.1 PORT=4176 \
  node zju-study-copilot/server/index.mjs
```
