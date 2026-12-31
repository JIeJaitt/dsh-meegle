// dsh-meegle —— 浏览器半区(client 插件)
//
// 左侧栏注册「需求单列表」面板入口(sidebar.panellist),主面板(main)渲染需求列表:
//   - 数据来自 Host 半区注册的 GET /api/dsh-meegle/list(内部调用本机 meegle CLI)
//   - 搜索 / 需求类型 / 业务线 / 阶段筛选 / 优先级与更新时间排序
//   - 点「开始」调用 uiWorkspace.startSession,新建 DSH 会话并预填需求标题与飞书项目链接
//
// 这是 DSH client 插件的打包产物格式:window.__ModuleLoader__.load({ id, factory }).
// 不使用 JSX,统一用 react.createElement,无需构建步骤;只 require("react")。

window.__ModuleLoader__.load({
  id: "dsh-meegle",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useMemo, useCallback } = React;

    const NS = "dsh-meegle";
    const PANEL_ID = "meegle-requirements";
    const FALLBACK_LOCALE = "zh";
    const DEFAULT_PROMPT =
      "请阅读并处理这个飞书项目需求：\n标题：{title}\n链接：{url}\n当前阶段：{stage} · 业务线：{businessLine} · 优先级：{priority}\n\n请先读取需求详情，梳理需求内容并给出实现计划，等我确认后再开始改代码。";

    const DICTS = {
      zh: {
        panel: "需求单列表",
        subtitle: "来自飞书项目 · {project}",
        refresh: "刷新",
        refreshing: "刷新中…",
        reading: "读取中…",
        updatedAt: "读取于 {time}",
        searchPlaceholder: "搜索需求名或 ID",
        allTypes: "需求类型",
        allLines: "业务线",
        allStages: "阶段",
        clearFilters: "清除筛选",
        sortLabel: "排序方式",
        sortPriority: "优先级",
        sortUpdated: "更新时间",
        availableHeading: "可以开始的需求",
        countSummary: "可开始 {available} · 当前视图 {total}",
        filteredCount: "筛选后 {count} 条",
        loading: "正在读取飞书项目需求…",
        empty: "没有符合条件的需求",
        emptyAll: "当前视图暂无需求",
        loadFailed: "读取需求失败：{message}",
        retry: "重试",
        start: "开始",
        starting: "正在打开…",
        startHint: "新建会话并预填需求信息（不会自动发送）",
        startAria: "开始处理「{title}」",
        startFailed: "无法开始需求：{message}",
        workspaceUnavailable: "当前环境无法新建会话",
        updatedTip: "更新时间：{time}",
        openTip: "在飞书项目打开",
        close: "关闭",
        setupTitle: "还差一步：配置飞书项目空间",
        setupHint: "请在 DSH 插件页打开 dsh-meegle 的配置，填写 projectKey（飞书项目空间 key 或 simpleName），保存后回到这里点刷新。也可以在 profile 的 cordis.patch.yml 中配置。",
        setupAuthHint: "使用前请确认本机 meegle CLI 已登录：meegle auth login --host project.feishu.cn",
      },
      en: {
        panel: "Requirements",
        subtitle: "From Feishu Project · {project}",
        refresh: "Refresh",
        refreshing: "Refreshing…",
        reading: "Loading…",
        updatedAt: "Fetched {time}",
        searchPlaceholder: "Search requirement name or ID",
        allTypes: "Type",
        allLines: "Business line",
        allStages: "Stage",
        clearFilters: "Clear filters",
        sortLabel: "Sort by",
        sortPriority: "Priority",
        sortUpdated: "Updated",
        availableHeading: "Ready to start",
        countSummary: "{available} ready · {total} in view",
        filteredCount: "{count} shown",
        loading: "Loading Feishu Project requirements…",
        empty: "No matching requirements",
        emptyAll: "No requirements in this view",
        loadFailed: "Failed to load requirements: {message}",
        retry: "Retry",
        start: "Start",
        starting: "Opening…",
        startHint: "Opens a session with the requirement details prefilled in the composer (not sent automatically)",
        startAria: "Start requirement “{title}”",
        startFailed: "Cannot start requirement: {message}",
        workspaceUnavailable: "This environment cannot create sessions",
        updatedTip: "Updated: {time}",
        openTip: "Open in Feishu Project",
        close: "Close",
        setupTitle: "One more step: configure your Feishu Project space",
        setupHint: "Open the dsh-meegle settings on the DSH Plugins page and fill in projectKey (the space key or simpleName), then come back and refresh. You can also set it in the profile's cordis.patch.yml.",
        setupAuthHint: "Make sure the local meegle CLI is logged in: meegle auth login --host project.feishu.cn",
      },
    };

    // ---- locale 辅助(与 dsh-session-delete 相同的兼容写法:服务缺席时回退 zh) ----
    function formatText(template, params) {
      if (params === undefined || params === null) return template;
      return String(template).replace(/\{(\w+)\}/g, (match, name) => (
        params[name] === undefined || params[name] === null ? match : String(params[name])
      ));
    }

    function localeService(ctx) {
      try {
        const service = ctx.get("locale");
        return service && typeof service.bind === "function" ? service : undefined;
      } catch {
        return undefined;
      }
    }

    function registerLocaleDicts(ctx, locale) {
      if (locale === undefined || typeof locale.register !== "function") return;
      ctx.effect(() => {
        const disposers = [];
        for (const [id, dict] of Object.entries(DICTS)) {
          try {
            const dispose = locale.register(NS, id, dict);
            if (typeof dispose === "function") disposers.push(dispose);
          } catch (error) {
            console.warn(`${NS}: locale dictionary "${id}" not registered`, error);
          }
        }
        return () => {
          for (const dispose of disposers) {
            try { dispose(); } catch { /* noop */ }
          }
        };
      }, `${NS}: locale dictionaries`);
    }

    function createTranslator(locale) {
      const fallback = (key, params) => formatText(DICTS[FALLBACK_LOCALE][key] ?? key, params);
      if (locale === undefined || typeof locale.bind !== "function") return fallback;
      let bound;
      try {
        bound = locale.bind(NS);
      } catch (error) {
        console.warn(`${NS}: locale.bind failed`, error);
        return fallback;
      }
      return (key, params) => {
        try {
          const value = bound(key);
          const text = value === undefined || value === null || value === key
            ? (DICTS[FALLBACK_LOCALE][key] ?? key)
            : value;
          return formatText(text, params);
        } catch {
          return fallback(key, params);
        }
      };
    }

    // ---- 小工具 ----
    function pad2(n) { return n < 10 ? "0" + n : String(n); }

    function formatMonthDay(ms) {
      if (ms === null || ms === undefined || ms === "") return "—";
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return "—";
      return pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function formatFullTime(ms) {
      if (ms === null || ms === undefined || ms === "") return "—";
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return "—";
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    function formatClock(value) {
      if (!value) return "";
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return "";
      return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
    }

    function priorityRank(priority) {
      const p = String(priority || "").toLowerCase();
      if (p === "top" || p === "最高" || p === "紧急") return 0;
      if (p === "high" || p === "高") return 1;
      if (p === "middle" || p === "medium" || p === "中") return 2;
      if (p === "low" || p === "低") return 3;
      return 4;
    }

    function priorityTone(priority) {
      const rank = priorityRank(priority);
      if (rank === 0) return "error";
      if (rank === 1) return "warn";
      if (rank === 2) return "neutral";
      return "idle";
    }

    function stageTone(stage) {
      const s = String(stage || "");
      if (/实现中|开发中/.test(s)) return "success";
      if (/技术方案评审|评审|计划|Plan/.test(s)) return "brand";
      if (/UI|设计/.test(s)) return "warn";
      if (/UAT验收|待上线/.test(s)) return "warn";
      if (/需求池|待排期|规划中|待评审/.test(s)) return "idle";
      return "neutral";
    }

    const STAGE_ORDER = ["需求池", "待排期", "规划中", "技术方案评审", "UI设计", "实现中", "开发测试支持", "待评审", "UAT验收", "待上线"];
    const LINE_ORDER = ["财富1", "财富2", "财富3", "账户", "票据", "公募基金", "港美股期权", "APP基础能力", "AI", "其他", "虚拟共享"];
    const TYPE_ORDER = ["产品需求", "技术需求"];

    function orderedUnique(items, key, preferred) {
      const seen = new Set();
      const values = [];
      for (const item of items) {
        const v = item[key];
        if (typeof v === "string" && v !== "" && !seen.has(v)) { seen.add(v); values.push(v); }
      }
      values.sort((a, b) => {
        const ia = preferred.indexOf(a);
        const ib = preferred.indexOf(b);
        if (ia >= 0 && ib >= 0) return ia - ib;
        if (ia >= 0) return -1;
        if (ib >= 0) return 1;
        return a.localeCompare(b, "zh-Hans-CN");
      });
      return values;
    }

    function matchesQuery(item, query) {
      const q = String(query || "").trim().toLowerCase();
      if (q === "") return true;
      const haystack = [item.title, item.id, item.stage, item.businessLine, item.type, item.priority]
        .filter(v => v !== undefined && v !== null)
        .join("\n")
        .toLowerCase();
      return q.split(/\s+/).every(term => haystack.includes(term));
    }

    function buildPrompt(template, item) {
      const tpl = typeof template === "string" && template.trim() !== "" ? template : DEFAULT_PROMPT;
      const vars = {
        title: item.title || "",
        url: item.url || "",
        stage: item.stage || "",
        businessLine: item.businessLine || "",
        priority: item.priority || "",
        id: item.id || "",
      };
      return tpl.replace(/\{(\w+)\}/g, (match, key) => (
        Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
      ));
    }

    // ---- 图标 ----
    function RequirementsIcon({ size, active }) {
      return h("svg", {
        width: size || 18,
        height: size || 18,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
        style: { display: "block", opacity: active ? 1 : 0.92 },
      },
      h("path", { d: "M7 3.8h10a2.2 2.2 0 0 1 2.2 2.2v12a2.2 2.2 0 0 1-2.2 2.2H7A2.2 2.2 0 0 1 4.8 18V6A2.2 2.2 0 0 1 7 3.8Z" }),
      h("path", { d: "M8.6 8.8h6.8M8.6 12.2h6.8M8.6 15.6h4" }));
    }

    function SearchIcon() {
      return h("svg", {
        width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
        strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
      },
      h("circle", { cx: 11, cy: 11, r: 7 }),
      h("path", { d: "M20 20l-3.6-3.6" }));
    }

    // ---- 主面板 ----
    function RequirementsPage(props) {
      const t = props.t;
      const onStart = props.onStart;

      const [data, setData] = useState(null);
      const [loading, setLoading] = useState(true);
      const [refreshing, setRefreshing] = useState(false);
      const [error, setError] = useState(null);
      const [query, setQuery] = useState("");
      const [typeFilter, setTypeFilter] = useState("");
      const [lineFilter, setLineFilter] = useState("");
      const [stageFilter, setStageFilter] = useState("");
      const [sort, setSort] = useState("priority");
      const [startingId, setStartingId] = useState(null);
      const [notice, setNotice] = useState(null);

      const load = useCallback(async (force) => {
        if (force) setRefreshing(true);
        else setLoading(true);
        setError(null);
        try {
          const response = await fetch("/api/dsh-meegle/list" + (force ? "?refresh=1" : ""), {
            headers: { accept: "application/json" },
            cache: "no-store",
          });
          let payload;
          try {
            payload = await response.json();
          } catch {
            throw new Error("HTTP " + response.status);
          }
          if (!response.ok || !payload || payload.ok !== true) {
            throw new Error((payload && payload.error) || ("HTTP " + response.status));
          }
          setData(payload);
        } catch (err) {
          setError(String((err && err.message) || err));
        } finally {
          setLoading(false);
          setRefreshing(false);
        }
      }, []);

      useEffect(() => { void load(false); }, [load]);

      useEffect(() => {
        if (!notice) return undefined;
        const timer = window.setTimeout(() => setNotice(null), 6000);
        return () => window.clearTimeout(timer);
      }, [notice]);

      const items = (data && Array.isArray(data.items)) ? data.items : [];
      const availableItems = useMemo(() => items.filter(item => item.available !== false), [items]);

      const types = useMemo(() => orderedUnique(availableItems, "type", TYPE_ORDER), [availableItems]);
      const lines = useMemo(() => orderedUnique(availableItems, "businessLine", LINE_ORDER), [availableItems]);
      const stages = useMemo(() => orderedUnique(availableItems, "stage", STAGE_ORDER), [availableItems]);

      // 刷新后选项可能变化:显示与过滤都使用当前有效的筛选值,避免隐藏的失效筛选。
      const effectiveType = types.includes(typeFilter) ? typeFilter : "";
      const effectiveLine = lines.includes(lineFilter) ? lineFilter : "";
      const effectiveStage = stages.includes(stageFilter) ? stageFilter : "";
      const hasFilters = query.trim() !== "" || effectiveType !== "" || effectiveLine !== "" || effectiveStage !== "";

      const filtered = useMemo(() => {
        const list = availableItems.filter(item => (
          matchesQuery(item, query)
          && (effectiveType === "" || item.type === effectiveType)
          && (effectiveLine === "" || item.businessLine === effectiveLine)
          && (effectiveStage === "" || item.stage === effectiveStage)
        ));
        list.sort((a, b) => {
          if (sort === "priority") {
            const pa = priorityRank(a.priority);
            const pb = priorityRank(b.priority);
            if (pa !== pb) return pa - pb;
          }
          const ta = Number(a.updatedAt) || 0;
          const tb = Number(b.updatedAt) || 0;
          if (ta !== tb) return tb - ta;
          return String(a.title || "").localeCompare(String(b.title || ""), "zh-Hans-CN");
        });
        return list;
      }, [availableItems, query, effectiveType, effectiveLine, effectiveStage, sort]);

      const clearFilters = () => {
        setQuery("");
        setTypeFilter("");
        setLineFilter("");
        setStageFilter("");
      };

      const handleStart = async (item) => {
        if (startingId !== null) return;
        setStartingId(item.id);
        setNotice(null);
        try {
          const outcome = await onStart(item, data && data.startPrompt);
          if (outcome && outcome.ok === false) {
            setNotice(t("startFailed", { message: outcome.error || "" }));
          }
        } catch (err) {
          setNotice(t("startFailed", { message: String((err && err.message) || err) }));
        } finally {
          setStartingId(null);
        }
      };

      const projectName = (data && data.projectName) || "飞书项目";
      const counts = (data && data.counts) || { total: items.length, available: availableItems.length };

      const select = (value, onChange, allLabel, options) => h("select", {
        className: "dsh-req-select",
        value: options.includes(value) ? value : "",
        "aria-label": allLabel,
        onChange: (event) => onChange(event.target.value),
      },
      h("option", { value: "" }, allLabel),
      options.map(option => h("option", { key: option, value: option }, option)));

      const row = (item) => {
        const isStarting = startingId === item.id;
        return h("li", { className: "dsh-req-row", key: item.id || item.title },
          h("div", { className: "dsh-req-row-main" },
            h("div", { className: "dsh-req-title-line" },
              h("a", {
                className: "dsh-req-title",
                href: item.url || "#",
                target: "_blank",
                rel: "noreferrer",
                title: item.title + (item.url ? " · " + t("openTip") : ""),
                onClick: (event) => { if (!item.url) event.preventDefault(); },
              }, item.title || "(无标题)", h("span", { className: "dsh-req-ext", "aria-hidden": true }, "↗"))
            ),
            h("div", { className: "dsh-req-meta" },
              h("span", { className: "dsh-req-stage" },
                h("span", { className: "dsh-req-dot", "data-tone": stageTone(item.stage), "aria-hidden": true }),
                item.stage || "—"),
              item.businessLine ? h("span", { className: "dsh-req-chip" }, item.businessLine) : null,
              item.type ? h("span", { className: "dsh-req-chip" }, item.type) : null
            )
          ),
          h("div", { className: "dsh-req-row-side" },
            h("span", { className: "dsh-req-priority", "data-tone": priorityTone(item.priority) }, item.priority || "—"),
            h("span", { className: "dsh-req-date", title: t("updatedTip", { time: formatFullTime(item.updatedAt) }) }, formatMonthDay(item.updatedAt)),
            h("button", {
              className: "dsh-req-start",
              type: "button",
              disabled: startingId !== null,
              title: t("startHint"),
              "aria-label": t("startAria", { title: item.title }),
              onClick: () => { void handleStart(item); },
            }, isStarting ? t("starting") : t("start"))
          )
        );
      };

      const listBody = () => {
        if (loading && !data) {
          return h("div", { className: "dsh-req-state", role: "status", "aria-live": "polite" }, t("loading"));
        }
        if (error && !data) return null;
        if (filtered.length === 0) {
          return h("div", { className: "dsh-req-state", role: "status", "aria-live": "polite" }, hasFilters ? t("empty") : t("emptyAll"));
        }
        return h("ul", { className: "dsh-req-list" }, filtered.map(row));
      };

      const initialLoading = loading && !data;
      return h("div", { className: "dsh-req-root", "aria-busy": loading || refreshing ? "true" : "false" },
        h("div", { className: "dsh-req-inner" },
          h("div", { className: "dsh-req-head" },
            h("div", null,
              h("h1", { className: "dsh-req-heading" }, t("panel")),
              h("div", { className: "dsh-req-sub" }, t("subtitle", { project: projectName }))
            ),
            h("div", { className: "dsh-req-head-actions" },
              data && data.fetchedAt ? h("span", { className: "dsh-req-updated" }, t("updatedAt", { time: formatClock(data.fetchedAt) })) : null,
              h("button", {
                className: "dsh-req-btn",
                type: "button",
                disabled: loading || refreshing,
                onClick: () => { void load(true); },
              }, initialLoading ? t("reading") : refreshing ? t("refreshing") : t("refresh"))
            )
          ),
          error ? h("div", { className: "dsh-req-banner dsh-req-banner-error", role: "alert" },
            h("span", null, t("loadFailed", { message: error })),
            h("button", { className: "dsh-req-linkbtn", type: "button", onClick: () => { void load(Boolean(data)); } }, t("retry"))
          ) : null,
          data && data.warning ? h("div", { className: "dsh-req-banner", role: "status" }, String(data.warning)) : null,
          notice ? h("div", { className: "dsh-req-banner dsh-req-banner-error", role: "alert" },
            h("span", null, notice),
            h("button", { className: "dsh-req-linkbtn", type: "button", onClick: () => setNotice(null) }, t("close"))
          ) : null,
          data && data.setupRequired
            ? h("div", { className: "dsh-req-state dsh-req-setup", role: "status" },
                h("div", { className: "dsh-req-setup-title" }, t("setupTitle")),
                h("div", { className: "dsh-req-setup-text" }, t("setupHint")),
                h("div", { className: "dsh-req-setup-text" }, t("setupAuthHint")))
            : h(React.Fragment, null,
                h("div", { className: "dsh-req-toolbar" },
            h("div", { className: "dsh-req-search-wrap" },
              h(SearchIcon),
              h("input", {
                className: "dsh-req-search",
                type: "search",
                value: query,
                placeholder: t("searchPlaceholder"),
                "aria-label": t("searchPlaceholder"),
                onChange: (event) => setQuery(event.target.value),
              })
            ),
            h("div", { className: "dsh-req-filters" },
              select(effectiveType, setTypeFilter, t("allTypes"), types),
              select(effectiveLine, setLineFilter, t("allLines"), lines),
              select(effectiveStage, setStageFilter, t("allStages"), stages),
              hasFilters ? h("button", { className: "dsh-req-linkbtn", type: "button", onClick: clearFilters }, t("clearFilters")) : null
            ),
            h("div", { className: "dsh-req-sort", role: "group", "aria-label": t("sortLabel") },
              h("button", {
                className: "dsh-req-sortbtn" + (sort === "priority" ? " is-active" : ""),
                type: "button",
                "aria-pressed": sort === "priority",
                onClick: () => setSort("priority"),
              }, t("sortPriority")),
              h("button", {
                className: "dsh-req-sortbtn" + (sort === "updated" ? " is-active" : ""),
                type: "button",
                "aria-pressed": sort === "updated",
                onClick: () => setSort("updated"),
              }, t("sortUpdated"))
            )
          ),
          data ? h("div", { className: "dsh-req-section-head" },
            h("h2", { className: "dsh-req-section-title" }, t("availableHeading")),
            h("span", { className: "dsh-req-count", "aria-live": "polite" }, t("countSummary", { available: counts.available, total: counts.total })),
            hasFilters ? h("span", { className: "dsh-req-filtered", "aria-live": "polite" }, t("filteredCount", { count: filtered.length })) : null
          ) : null,
                listBody()
              )
        )
      );
    }

    // ---- 样式(只使用 DSH 主题 token,浅色/深色自动适配) ----
    const STYLES = [
      ".dsh-req-root{height:100%;overflow:auto;container-type:inline-size;scrollbar-gutter:stable;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);}",
      ".dsh-req-inner{max-width:960px;margin:0 auto;padding:24px clamp(24px,4vw,48px) 56px;box-sizing:border-box;}",
      ".dsh-req-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;}",
      ".dsh-req-heading{font-size:20px;font-weight:500;line-height:1.4;margin:0;letter-spacing:0;}",
      ".dsh-req-sub{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:4px;min-width:0;}",
      ".dsh-req-head-actions{display:flex;align-items:center;gap:10px;flex-shrink:0;margin-left:auto;}",
      ".dsh-req-updated{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap;}",
      ".dsh-req-btn,.dsh-req-linkbtn,.dsh-req-sortbtn,.dsh-req-start{font:inherit;cursor:pointer;color:var(--dsw-alias-label-primary);}",
      ".dsh-req-btn{height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);font-size:12px;font-weight:500;}",
      "@media (hover:hover){.dsh-req-btn:hover:not([disabled]){background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);}}",
      ".dsh-req-btn[disabled]{opacity:.55;cursor:default;}",
      ".dsh-req-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;margin-bottom:12px;border-radius:10px;font-size:13px;line-height:1.5;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-label-primary);border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,transparent);}",
      ".dsh-req-banner-error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);}",
      ".dsh-req-linkbtn{border:0;background:transparent;padding:2px 4px;border-radius:4px;font-size:12px;color:var(--dsw-alias-brand-primary);white-space:nowrap;}",
      "@media (hover:hover){.dsh-req-linkbtn:hover{text-decoration:underline;}}",
      ".dsh-req-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);margin-bottom:16px;}",
      ".dsh-req-search-wrap{display:flex;align-items:center;gap:6px;flex:1 1 220px;min-width:180px;height:30px;padding:0 9px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-search-wrap:focus-within{border-color:var(--dsw-alias-brand-primary);}",
      ".dsh-req-search{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}",
      ".dsh-req-search::placeholder{color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;}",
      ".dsh-req-select{height:30px;max-width:160px;padding:0 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;}",
      ".dsh-req-select:focus-visible,.dsh-req-btn:focus-visible,.dsh-req-linkbtn:focus-visible,.dsh-req-sortbtn:focus-visible,.dsh-req-start:focus-visible,.dsh-req-title:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}",
      ".dsh-req-sort{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);}",
      ".dsh-req-sortbtn{height:24px;padding:0 10px;border:0;border-radius:7px;background:transparent;font-size:12px;color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-sortbtn.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-weight:500;}",
      ".dsh-req-section-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin:0 2px 8px;}",
      ".dsh-req-section-title{font-size:14px;font-weight:500;margin:0;}",
      ".dsh-req-count{font-size:12px;color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-filtered{font-size:12px;color:var(--dsw-alias-label-secondary);margin-left:auto;}",
      ".dsh-req-list{list-style:none;margin:0;padding:0;border-radius:12px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);overflow:hidden;}",
      ".dsh-req-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
      ".dsh-req-row:last-child{border-bottom:0;}",
      "@media (hover:hover){.dsh-req-row:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);}}",
      ".dsh-req-row-main{min-width:0;flex:1;}",
      ".dsh-req-title-line{display:flex;align-items:center;gap:8px;min-width:0;}",
      ".dsh-req-title{font-size:14px;font-weight:500;line-height:1.45;color:var(--dsw-alias-label-primary);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      "@media (hover:hover){.dsh-req-title:hover{color:var(--dsw-alias-brand-primary);text-decoration:underline;}}",
      ".dsh-req-ext{display:inline-block;margin-left:4px;font-size:11px;color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary);}",
      ".dsh-req-stage{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;}",
      ".dsh-req-dot{width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-secondary);flex-shrink:0;}",
      ".dsh-req-dot[data-tone=success]{background:var(--dsw-alias-state-success-primary);}",
      ".dsh-req-dot[data-tone=brand]{background:var(--dsw-alias-brand-primary);}",
      ".dsh-req-dot[data-tone=warn]{background:var(--dsw-alias-state-warn-primary);}",
      ".dsh-req-dot[data-tone=idle]{background:var(--dsw-alias-state-idle-primary);}",
      ".dsh-req-chip{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap;}",
      ".dsh-req-row-side{display:flex;align-items:center;gap:12px;flex-shrink:0;}",
      ".dsh-req-priority{min-width:44px;text-align:center;font-size:11px;font-weight:500;padding:2px 7px;border-radius:999px;corner-shape:round;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);white-space:nowrap;}",
      ".dsh-req-priority[data-tone=error]{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);}",
      ".dsh-req-priority[data-tone=warn]{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);}",
      ".dsh-req-priority[data-tone=idle]{color:var(--dsw-alias-state-idle-primary);}",
      ".dsh-req-date{font-size:12px;color:var(--dsw-alias-label-secondary);min-width:38px;text-align:right;white-space:nowrap;}",
      ".dsh-req-start{height:28px;padding:0 14px;border-radius:999px;corner-shape:round;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary);font-size:12px;font-weight:500;white-space:nowrap;}",
      "@media (hover:hover){.dsh-req-start:hover:not([disabled]){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,transparent);}}",
      ".dsh-req-start[disabled]{opacity:.55;cursor:default;}",
      ".dsh-req-state{padding:40px 16px;text-align:center;font-size:13px;color:var(--dsw-alias-label-secondary);border-radius:12px;border:1px dashed var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);}",
      ".dsh-req-setup{text-align:left;padding:22px 24px;line-height:1.7;}",
      ".dsh-req-setup-title{font-size:15px;font-weight:500;color:var(--dsw-alias-label-primary);margin-bottom:6px;}",
      ".dsh-req-setup-text{font-size:13px;color:var(--dsw-alias-label-secondary);margin-top:4px;word-break:break-word;}",
      "@container (max-width:760px){.dsh-req-inner{padding:16px 16px 48px;}.dsh-req-row{flex-wrap:wrap;gap:10px;}.dsh-req-row-side{width:100%;justify-content:flex-end;}.dsh-req-title{white-space:normal;}.dsh-req-head-actions{width:100%;justify-content:flex-end;}}",
    ].join("");

    function apply(ctx) {
      const locale = localeService(ctx);
      registerLocaleDicts(ctx, locale);
      const t = createTranslator(locale);

      // 点「开始」：新建/复用当前工作区的空白会话，并把需求上下文预填到输入框。
      // 与官方 Schedule 页的「新任务」同一路径：ctx.uiWorkspace.startSession(undefined, { prompt }).
      const onStart = (item, template) => {
        let uiWorkspace;
        try { uiWorkspace = ctx.get("uiWorkspace"); } catch { uiWorkspace = undefined; }
        if (!uiWorkspace || typeof uiWorkspace.startSession !== "function") {
          return { ok: false, error: t("workspaceUnavailable") };
        }
        try {
          const prompt = buildPrompt(template, item);
          // replace: 复用的空白会话里若已有未发送草稿,用本次需求信息替换它,
          // 避免连续点多个需求时把提示词混在一起或重复追加。
          uiWorkspace.startSession(undefined, { prompt, whenDraftExists: "replace" });
          return { ok: true };
        } catch (err) {
          return { ok: false, error: String((err && err.message) || err) };
        }
      };

      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-plugin", NS);
        style.textContent = STYLES;
        document.head.appendChild(style);
        return () => style.remove();
      }, `${NS}: styles`);

      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 46,
        locale: NS,
        label: () => t("panel"),
      }, RequirementsIcon));

      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ onStart }),
      }, RequirementsPage));
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    return module.exports;
  },
});
