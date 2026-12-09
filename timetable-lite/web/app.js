(() => {
  const DAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  const state = {
    config: { advancedAvailable: true, modelName: "", defaultAcademicYear: new Date().getFullYear() },
    form: {
      username: "",
      password: "",
      showPassword: false,
      mode: "advanced"
    },
    loading: false,
    error: "",
    showImportPanel: true,
    challenge: null, // { challengeToken, captchaImageBase64, execution, message, authcode }
    result: null, // response from /api/timetable/import
    activeTab: "grid", // 'grid' | 'courses'
    activeWeek: 1,
    viewRawComparison: false
  };

  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const pad2 = (n) => String(n).padStart(2, "0");

  const parseIsoDate = (s) => {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };

  const addDays = (d, days) => {
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    next.setDate(next.getDate() + days);
    return next;
  };

  const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  const weekdayIndex = (d) => {
    const day = d.getDay();
    return day === 0 ? 6 : day - 1; // Monday=0 .. Sunday=6
  };

  const todayIso = () => {
    const d = new Date();
    return isoOf(d);
  };

  const toast = (msg) => {
    const host = document.getElementById("toast-host");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  };

  const effectiveScheduleOf = (course) => {
    if (!course) return [];
    if (state.viewRawComparison) return course.rawSchedule || [];
    return course.useCalibrated ? course.calibratedSchedule || [] : course.rawSchedule || [];
  };

  const getTermMonday = (term) => {
    if (!term || !term.startDate) return null;
    const raw = parseIsoDate(term.startDate);
    if (!raw) return null;
    return addDays(raw, -weekdayIndex(raw));
  };

  const computeCurrentWeek = (term) => {
    const monday = getTermMonday(term);
    if (!monday) return null;
    const now = parseIsoDate(todayIso());
    const nowMonday = addDays(now, -weekdayIndex(now));
    return Math.round((nowMonday.getTime() - monday.getTime()) / (7 * 86400000)) + 1;
  };

  const collectWeeksWithClasses = (courses, totalWeeks) => {
    const set = new Set();
    for (const c of courses || []) {
      for (const slot of effectiveScheduleOf(c)) {
        const weeks = Array.isArray(slot.weeks) ? slot.weeks : [];
        if (!weeks.length) {
          for (let w = 1; w <= totalWeeks; w += 1) set.add(w);
        } else {
          for (const w of weeks) {
            const num = Number(w);
            if (num >= 1 && num <= 30) set.add(num);
          }
        }
      }
    }
    return set;
  };

  const formatSlotLines = (slots, term) => {
    const list = Array.isArray(slots) ? slots : [];
    if (!list.length) return `<span style="color:var(--ink-muted)">无固定排课网格</span>`;
    const monday = getTermMonday(term);
    return list
      .map((slot) => {
        const day = DAY_NAMES[Number(slot.dayOfWeek)] || `周${slot.dayOfWeek || "?"}`;
        const period =
          slot.startPeriod && slot.endPeriod
            ? slot.startPeriod === slot.endPeriod
              ? `第 ${slot.startPeriod} 节`
              : `第 ${slot.startPeriod}-${slot.endPeriod} 节`
            : "";
        const time = slot.startTime && slot.endTime ? `${slot.startTime}–${slot.endTime}` : "";
        const weeks = Array.isArray(slot.weeks) && slot.weeks.length ? `第 ${slot.weeks.join(", ")} 周` : "全学期周次";
        const room = slot.room || "";
        const line = [day, period, time ? `(${time})` : "", weeks, room].filter(Boolean).join(" · ");

        let chips = "";
        if (monday && Array.isArray(slot.weeks) && slot.weeks.length && slot.dayOfWeek >= 1 && slot.dayOfWeek <= 7) {
          const dates = slot.weeks.map((w) => {
            const d = addDays(monday, (Number(w) - 1) * 7 + (Number(slot.dayOfWeek) - 1));
            return `<span class="date-chip mono">W${w} ${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}</span>`;
          });
          chips = `<div class="date-chips">${dates.join("")}</div>`;
        }
        return `<div style="margin-bottom:4px"><div>${esc(line)}</div>${chips}</div>`;
      })
      .join("");
  };

  const renderTopbarActions = () => {
    const box = document.getElementById("topbar-actions");
    if (!box) return;
    if (!state.result) {
      box.innerHTML = state.config.advancedAvailable
        ? `<span class="badge badge-emerald">内置 AI 校准已就绪 (${esc(state.config.modelName || "默认模型")})</span>`
        : `<span class="badge badge-neutral">仅快速结构化模式可用</span>`;
      return;
    }

    box.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" data-toggle-import>
        ${state.showImportPanel ? "收起导入面板" : "重新导入 / 切换模式"}
      </button>
      <button type="button" class="btn btn-primary btn-sm" data-download-ics>导出 .ics 日历</button>
    `;
  };

  const renderImportCard = () => {
    const advOk = state.config.advancedAvailable;
    const isFast = state.form.mode === "fast";
    const isAdv = state.form.mode === "advanced";

    return `
      <div class="${state.result ? "" : "import-shell"}" style="${state.result ? "margin-bottom:16px" : ""}">
        <form class="card" data-import-form>
          <h1 class="card-title">导入浙大研究生课表</h1>
          <p class="card-desc">直接连接浙大统一身份认证与研究生教务系统 (yjsy)，账号密码仅用于本次拉取，不落盘保存。</p>

          ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ""}

          <div class="form-grid">
            <div class="field">
              <label class="field-label" for="zju-username">统一身份认证学号</label>
              <input
                id="zju-username"
                name="username"
                class="input mono"
                autocomplete="username"
                placeholder="请输入学号"
                value="${esc(state.form.username)}"
                ${state.loading ? "disabled" : ""}
                required
              />
            </div>
            <div class="field">
              <label class="field-label" for="zju-password">统一身份认证密码</label>
              <div class="input-wrap">
                <input
                  id="zju-password"
                  name="password"
                  type="${state.form.showPassword ? "text" : "password"}"
                  class="input mono"
                  autocomplete="current-password"
                  placeholder="请输入统一认证密码"
                  value="${esc(state.form.password)}"
                  ${state.loading ? "disabled" : ""}
                  required
                />
                <button type="button" class="btn btn-secondary" data-toggle-pwd style="padding:0 12px;height:40px;flex-shrink:0">
                  ${state.form.showPassword ? "隐藏" : "显示"}
                </button>
              </div>
            </div>
          </div>

          <div class="field">
            <div class="field-label">选择导入模式</div>
            <div class="mode-grid">
              <button
                type="button"
                class="mode-card ${isFast ? "is-selected" : ""}"
                data-select-mode="fast"
                ${state.loading ? "disabled" : ""}
              >
                <div class="mode-card-head">
                  <span class="mode-card-title">快速模式</span>
                  <span class="badge badge-neutral">纯结构化直取</span>
                </div>
                <div class="mode-card-desc">
                  直接读取教务原始排课网格、官方周历与校区字典（自动适配工程师学院作息），不调模型、不做正则提取，正常排课秒出结果。
                </div>
              </button>

              <button
                type="button"
                class="mode-card ${isAdv ? "is-selected" : ""}"
                data-select-mode="advanced"
                ${state.loading || !advOk ? "disabled" : ""}
              >
                <div class="mode-card-head">
                  <span class="mode-card-title">高级模式</span>
                  <span class="badge badge-emerald">${advOk ? "内置 AI 备注校准" : "未配置模型"}</span>
                </div>
                <div class="mode-card-desc">
                  在结构化数据基础上，使用内置模型对照官方教学周历解析教务 <code>bz</code> 备注（自动校准 17/18 周顺延、外院占位排课及实践周提醒，无需填 API Key）。
                </div>
              </button>
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-lg" ${state.loading ? "disabled" : ""}>
            ${
              state.loading
                ? `<span class="spinner"></span> ${
                    isAdv ? "正在拉取教务数据并执行 AI 备注校准…" : "正在从研究生教务系统拉取结构化课表…"
                  }`
                : `生成完整课表（${isAdv ? "高级模式 · AI 备注校准" : "快速模式 · 原始结构化"}）`
            }
          </button>
        </form>
      </div>
    `;
  };

  const renderWeekGrid = (res) => {
    const term = res.calendarTerm;
    const totalWeeks = Number(term && term.totalWeeks) || 18;
    const periods = (res.bellProfile && res.bellProfile.periods) || [];
    const currentWeek = computeCurrentWeek(term);
    const week = state.activeWeek;
    const termMonday = getTermMonday(term);
    const weekMonday = termMonday
      ? addDays(termMonday, (week - 1) * 7)
      : (() => {
          const now = parseIsoDate(todayIso());
          return addDays(now, -weekdayIndex(now));
        })();
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekMonday, i));
    const today = todayIso();

    const activeWeeks = collectWeeksWithClasses(res.courses, totalWeeks);
    const cells = new Map();
    const pushCell = (dayIdx, startP, item) => {
      const k = `${dayIdx}|${startP}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(item);
    };

    for (const course of res.courses || []) {
      const slots = effectiveScheduleOf(course);
      const isCalibrated = !state.viewRawComparison && course.useCalibrated && course.calibration?.changed;
      const warnings =
        !state.viewRawComparison && course.calibration?.warnings?.length
          ? course.calibration.warnings
          : course.meta?.scheduleStatus === "学院通知" && !isCalibrated
            ? ["教务标注「学院通知」，原始网格可能为占位排课"]
            : [];

      for (const slot of slots) {
        const dow = Number(slot.dayOfWeek);
        if (!dow || dow < 1 || dow > 7) continue;
        const slotWeeks = Array.isArray(slot.weeks) ? slot.weeks.map(Number) : [];
        if (slotWeeks.length > 0 && !slotWeeks.includes(week)) continue;
        const sp = Math.max(1, Math.min(periods.length || 14, Number(slot.startPeriod) || 1));
        const ep = Math.max(sp, Math.min(periods.length || 14, Number(slot.endPeriod) || sp));
        const st = slot.startTime || (periods[sp - 1] && periods[sp - 1].start) || "";
        const et = slot.endTime || (periods[ep - 1] && periods[ep - 1].end) || "";

        pushCell(dow - 1, sp, {
          courseId: course.id,
          name: course.name,
          periodLabel: sp === ep ? `第 ${sp} 节` : `第 ${sp}-${ep} 节`,
          time: st && et ? `${st}–${et}` : "",
          room: slot.room || course.location || "",
          teacher: course.teacher || "",
          span: ep - sp + 1,
          isCalibrated,
          warning: warnings[0] || ""
        });
      }
    }

    const occupied = new Set();
    const rowsHtml = periods
      .map((p) => {
        const tds = [];
        for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
          const key = `${dayIdx}|${p.n}`;
          if (occupied.has(key)) continue;
          const items = cells.get(key) || [];
          let rowSpan = 1;
          if (items.length) {
            const desired = Math.max(...items.map((it) => Math.min(it.span, periods.length - p.n + 1)));
            rowSpan = desired;
            for (let off = 1; off < desired; off += 1) {
              const nk = `${dayIdx}|${p.n + off}`;
              if ((cells.get(nk) || []).length > 0 || occupied.has(nk)) {
                rowSpan = off;
                break;
              }
            }
            for (let off = 1; off < rowSpan; off += 1) {
              occupied.add(`${dayIdx}|${p.n + off}`);
            }
          }
          const spanAttr = rowSpan > 1 ? ` rowspan="${rowSpan}" class="span-cell" style="--span:${rowSpan}"` : "";
          tds.push(`
            <td${spanAttr}>
              ${items
                .map(
                  (it) => `
                <div class="class-block ${it.isCalibrated ? "is-calibrated" : ""}">
                  <div class="class-block-title">${esc(it.name)}</div>
                  <div class="class-block-meta">${esc([it.periodLabel, it.time].filter(Boolean).join(" · "))}</div>
                  ${it.room ? `<div class="class-block-meta">${esc(it.room)}${it.teacher ? ` · ${esc(it.teacher)}` : ""}</div>` : ""}
                  ${it.warning ? `<div class="class-block-warn">⚠ ${esc(it.warning)}</div>` : ""}
                </div>`
                )
                .join("")}
            </td>
          `);
        }

        return `
          <tr>
            <td class="period-cell">
              <div class="period-num">第 ${p.n} 节</div>
              <div class="period-time mono">${esc(p.start)}–${esc(p.end)}</div>
            </td>
            ${tds.join("")}
          </tr>
        `;
      })
      .join("");

    const unscheduled = (res.courses || []).filter((c) => effectiveScheduleOf(c).length === 0);

    return `
      <div class="week-strip">
        <span class="week-strip-label">教学周（圆点=该周有课）：</span>
        ${Array.from({ length: totalWeeks }, (_, idx) => {
          const w = idx + 1;
          const cls = [
            "week-pill",
            activeWeeks.has(w) ? "has-class" : "",
            currentWeek === w ? "is-current" : "",
            week === w ? "is-active" : ""
          ]
            .filter(Boolean)
            .join(" ");
          return `<button type="button" class="${cls}" data-select-week="${w}" title="第 ${w} 周${
            currentWeek === w ? "（当前自然周）" : ""
          }">${w}</button>`;
        }).join("")}
      </div>

      <div class="timetable-wrap">
        <table class="timetable">
          <thead>
            <tr>
              <th class="col-period">
                第 ${week} 周
                <div class="th-date">${currentWeek === week ? "当前周" : `共 ${totalWeeks} 周`}</div>
              </th>
              ${days
                .map((d, idx) => {
                  const iso = isoOf(d);
                  return `
                    <th class="${iso === today ? "is-today" : ""}">
                      ${DAY_NAMES[idx + 1]}
                      <div class="th-date mono">${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}${
                    iso === today ? " · 今天" : ""
                  }</div>
                    </th>
                  `;
                })
                .join("")}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>

      ${
        unscheduled.length
          ? `<div class="unscheduled-bar">
              <span class="badge badge-neutral">无固定周网格课程 (${unscheduled.length})</span>
              ${unscheduled
                .map(
                  (c) =>
                    `<span><strong>${esc(c.name)}</strong>${c.teacher ? `（${esc(c.teacher)}）` : ""}${
                      c.remark ? `：${esc(c.remark)}` : ""
                    }</span>`
                )
                .join(" · ")}
            </div>`
          : ""
      }
    `;
  };

  const renderCourseDetails = (res) => {
    const term = res.calendarTerm;
    return `
      <div class="course-list">
        ${(res.courses || [])
          .map((c) => {
            const cal = c.calibration;
            const changed = Boolean(cal && cal.changed);
            const meta = c.meta || {};
            return `
              <div class="card course-card">
                <div class="course-head">
                  <div class="course-title-row">
                    <span class="course-name">${esc(c.name)}</span>
                    ${c.teacher ? `<span class="course-sub">${esc(c.teacher)}</span>` : ""}
                    ${c.campus ? `<span class="badge badge-neutral">${esc(c.campus)}</span>` : ""}
                    ${meta.studyMode ? `<span class="badge badge-neutral">${esc(meta.studyMode)}</span>` : ""}
                    ${meta.schedulingDept ? `<span class="badge badge-neutral">排课：${esc(meta.schedulingDept)}</span>` : ""}
                    ${meta.scheduleStatus === "学院通知" ? `<span class="badge badge-amber">教务状态：学院通知</span>` : ""}
                    ${
                      res.mode === "advanced" && changed
                        ? `<span class="badge badge-emerald">${c.useCalibrated ? "已应用 AI 备注校准" : "已切回原始排课"}</span>`
                        : ""
                    }
                  </div>
                  ${
                    res.mode === "advanced" && changed
                      ? `<label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer">
                          <input type="checkbox" data-toggle-course-cal="${esc(c.id)}" ${c.useCalibrated ? "checked" : ""} />
                          采用校准结果
                        </label>`
                      : ""
                  }
                </div>

                ${
                  res.mode === "advanced" && changed
                    ? `
                      ${cal.reason ? `<div style="font-size:13px;color:var(--emerald);margin-bottom:6px"><strong>校准说明：</strong>${esc(cal.reason)}</div>` : ""}
                      <div class="diff-grid">
                        <div class="diff-box">
                          <div class="diff-label">教务原始结构化排课</div>
                          ${formatSlotLines(c.rawSchedule, term)}
                        </div>
                        <div class="diff-box is-after">
                          <div class="diff-label">AI 结合官方周历与 bz 备注校准后</div>
                          ${formatSlotLines(c.calibratedSchedule, term)}
                        </div>
                      </div>
                    `
                    : `
                      <div class="diff-box">
                        <div class="diff-label">当前结构化排课</div>
                        ${formatSlotLines(c.rawSchedule, term)}
                      </div>
                    `
                }

                ${
                  c.remark
                    ? `<div class="remark-box"><strong>教务官方备注 (bz)：</strong>${esc(c.remark)}</div>`
                    : ""
                }

                ${
                  cal && Array.isArray(cal.warnings) && cal.warnings.length
                    ? `<div class="alert alert-amber" style="margin-top:10px;margin-bottom:0">
                        <strong>特殊教学提醒：</strong>${cal.warnings.map(esc).join("；")}
                      </div>`
                    : ""
                }
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  };

  const renderWorkspace = () => {
    const res = state.result;
    if (!res) return "";
    const term = res.calendarTerm;
    const bell = res.bellProfile;
    const calCount = (res.courses || []).filter((c) => c.calibration?.changed).length;

    return `
      ${res.warning ? `<div class="alert alert-amber">${esc(res.warning)}</div>` : ""}

      <div class="card summary-card">
        <div class="summary-meta">
          <span class="summary-title">${esc((term && term.semesterLabel) || `${res.academicYear} 学年`)}</span>
          <span class="badge ${res.mode === "advanced" ? "badge-emerald" : "badge-accent"}">
            ${res.mode === "advanced" ? `高级模式 · AI 校准 (${calCount} 门调整)` : "快速模式 · 纯结构化直取"}
          </span>
          ${
            term && term.startDate
              ? `<span class="badge badge-neutral">官方第 1 周起自 ${esc(term.startDate)} · 共 ${esc(term.totalWeeks || 18)} 周</span>`
              : ""
          }
          ${bell ? `<span class="badge badge-neutral">${esc(bell.profileLabel)}</span>` : ""}
          <span class="badge badge-neutral">共 ${res.courses.length} 门课程</span>
        </div>

        ${
          res.mode === "advanced" && calCount > 0
            ? `<button type="button" class="btn btn-secondary btn-sm" data-toggle-raw-compare>
                ${state.viewRawComparison ? "切回查看：AI 校准后课表" : "一键对比：查看教务原始排课"}
              </button>`
            : ""
        }
      </div>

      <div class="toolbar-row">
        <div class="seg-tabs">
          <button type="button" class="seg-tab ${state.activeTab === "grid" ? "is-active" : ""}" data-tab="grid">
            周课表网格
          </button>
          <button type="button" class="seg-tab ${state.activeTab === "courses" ? "is-active" : ""}" data-tab="courses">
            课程清单与校准明细 (${res.courses.length})
          </button>
        </div>

        ${
          state.activeTab === "grid"
            ? `<div style="display:flex;gap:6px;align-items:center">
                <button type="button" class="btn btn-secondary btn-sm" data-shift-week="-1">← 上一周</button>
                <button type="button" class="btn btn-secondary btn-sm" data-shift-week="0">当前周</button>
                <button type="button" class="btn btn-secondary btn-sm" data-shift-week="1">下一周 →</button>
              </div>`
            : ""
        }
      </div>

      ${state.activeTab === "grid" ? renderWeekGrid(res) : renderCourseDetails(res)}
    `;
  };

  const renderCaptchaModal = () => {
    const modal = document.getElementById("captcha-modal");
    if (!modal) return;
    if (!state.challenge) {
      modal.hidden = true;
      modal.innerHTML = "";
      return;
    }
    const ch = state.challenge;
    modal.hidden = false;
    modal.innerHTML = `
      <form class="modal-box" data-captcha-form>
        <h3 style="margin:0 0 6px;font-size:16px">需要输入统一身份认证验证码</h3>
        <p style="margin:0 0 12px;font-size:12.5px;color:var(--ink-muted)">${esc(ch.message || "请输入下方图形验证码继续导入课表。")}</p>
        ${
          ch.captchaImageBase64
            ? `<img src="data:image/jpeg;base64,${esc(ch.captchaImageBase64)}" alt="验证码" style="display:block;height:46px;border-radius:6px;border:1px solid var(--border);margin-bottom:12px" />`
            : ""
        }
        <input
          id="captcha-input"
          class="input mono"
          placeholder="请输入验证码"
          autocomplete="off"
          required
          style="margin-bottom:14px"
        />
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-secondary btn-sm" data-cancel-captcha>取消</button>
          <button type="submit" class="btn btn-primary btn-sm" ${state.loading ? "disabled" : ""}>确认并继续</button>
        </div>
      </form>
    `;
    const inp = document.getElementById("captcha-input");
    if (inp) inp.focus();
  };

  const render = () => {
    renderTopbarActions();
    const root = document.getElementById("app-root");
    if (!root) return;
    root.innerHTML = `
      ${!state.result || state.showImportPanel ? renderImportCard() : ""}
      ${state.result ? renderWorkspace() : ""}
    `;
    renderCaptchaModal();
  };

  const pickInitialWeek = (res) => {
    const term = res.calendarTerm;
    const totalWeeks = Number(term && term.totalWeeks) || 18;
    const activeWeeks = collectWeeksWithClasses(res.courses, totalWeeks);
    const cur = computeCurrentWeek(term);
    if (cur && cur >= 1 && cur <= totalWeeks && activeWeeks.has(cur)) return cur;
    if (cur && cur >= 1 && cur <= totalWeeks) {
      const upcoming = [...activeWeeks].sort((a, b) => a - b).find((w) => w >= cur);
      if (upcoming) return upcoming;
      return cur;
    }
    const firstActive = [...activeWeeks].sort((a, b) => a - b)[0];
    return firstActive || 1;
  };

  const submitImport = async (extra = {}) => {
    if (state.loading) return;
    const username = state.form.username.trim();
    const password = state.form.password;
    if (!username || !password) {
      state.error = "请填写学号和统一身份认证密码。";
      render();
      return;
    }

    state.loading = true;
    state.error = "";
    render();

    try {
      const resp = await fetch("/api/timetable/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          mode: state.form.mode,
          ...extra
        })
      });
      const data = await resp.json();

      if (data.status === "challenge_required") {
        state.loading = false;
        state.challenge = data;
        render();
        return;
      }

      if (!resp.ok || !data.ok) {
        throw new Error(data.error || data.message || "课表导入失败");
      }

      state.challenge = null;
      state.result = data;
      state.viewRawComparison = false;
      state.showImportPanel = false;
      state.activeWeek = pickInitialWeek(data);
      state.loading = false;
      render();
      toast(
        data.mode === "advanced"
          ? `导入完成：共 ${data.courses.length} 门课，AI 已校准 ${data.summary?.calibratedCourses || 0} 门`
          : `快速导入完成：共 ${data.courses.length} 门课`
      );
    } catch (err) {
      state.loading = false;
      state.challenge = null;
      state.error = err.message || "请求失败";
      render();
    }
  };

  const downloadIcs = async () => {
    if (!state.result) return;
    try {
      const courses = (state.result.courses || []).map((c) => ({
        id: c.id,
        name: c.name,
        teacher: c.teacher,
        semester: c.semester,
        location: c.location,
        schedule: effectiveScheduleOf(c)
      }));
      const termStartDate = state.result.calendarTerm?.startDate || "";
      const resp = await fetch("/api/timetable/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courses,
          termStartDate,
          calendarName: `浙大研究生课表 (${state.result.mode === "advanced" && !state.viewRawComparison ? "AI校准" : "教务原始"})`
        })
      });
      if (!resp.ok) throw new Error("导出 .ics 失败");
      const text = await resp.text();
      const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "zju-timetable.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("已导出 .ics 日历文件");
    } catch (err) {
      toast(err.message || "导出失败");
    }
  };

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "zju-username") state.form.username = t.value;
    if (t.id === "zju-password") state.form.password = t.value;
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-toggle-course-cal]")) {
      const id = t.getAttribute("data-toggle-course-cal");
      const course = (state.result?.courses || []).find((c) => c.id === id);
      if (course) {
        course.useCalibrated = Boolean(t.checked);
        render();
      }
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.matches("[data-import-form]")) {
      e.preventDefault();
      await submitImport();
      return;
    }
    if (e.target.matches("[data-captcha-form]")) {
      e.preventDefault();
      const inp = document.getElementById("captcha-input");
      const code = inp ? inp.value.trim() : "";
      if (!code || !state.challenge) return;
      const ch = state.challenge;
      await submitImport({
        challengeToken: ch.challengeToken,
        authcode: code,
        execution: ch.execution
      });
    }
  });

  document.addEventListener("click", async (e) => {
    const btn = (sel) => e.target.closest(sel);

    const modeBtn = btn("[data-select-mode]");
    if (modeBtn && !modeBtn.disabled) {
      state.form.mode = modeBtn.getAttribute("data-select-mode");
      render();
      return;
    }

    if (btn("[data-toggle-pwd]")) {
      state.form.showPassword = !state.form.showPassword;
      render();
      return;
    }

    if (btn("[data-toggle-import]")) {
      state.showImportPanel = !state.showImportPanel;
      render();
      return;
    }

    if (btn("[data-download-ics]")) {
      await downloadIcs();
      return;
    }

    if (btn("[data-toggle-raw-compare]")) {
      state.viewRawComparison = !state.viewRawComparison;
      render();
      return;
    }

    const tabBtn = btn("[data-tab]");
    if (tabBtn) {
      state.activeTab = tabBtn.getAttribute("data-tab");
      render();
      return;
    }

    const weekBtn = btn("[data-select-week]");
    if (weekBtn) {
      state.activeWeek = Number(weekBtn.getAttribute("data-select-week")) || 1;
      render();
      return;
    }

    const shiftBtn = btn("[data-shift-week]");
    if (shiftBtn && state.result) {
      const total = Number(state.result.calendarTerm?.totalWeeks) || 18;
      const delta = Number(shiftBtn.getAttribute("data-shift-week"));
      if (delta === 0) {
        const cur = computeCurrentWeek(state.result.calendarTerm);
        state.activeWeek = cur && cur >= 1 && cur <= total ? cur : 1;
      } else {
        state.activeWeek = Math.max(1, Math.min(total, state.activeWeek + delta));
      }
      render();
      return;
    }

    if (btn("[data-cancel-captcha]")) {
      state.challenge = null;
      render();
    }
  });

  (async () => {
    render();
    try {
      const r = await fetch("/api/config");
      if (r.ok) {
        const cfg = await r.json();
        state.config = cfg;
        if (!cfg.advancedAvailable) state.form.mode = "fast";
        render();
      }
    } catch {
      /* keep default */
    }
  })();
})();
