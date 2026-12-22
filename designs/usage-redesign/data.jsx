// Rich deterministic usage dataset & helpers for the redesign prototype.
// Unit prices mirror js/pricing.js so model math adds up to the cent.

function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function toISO(y, m, d) {
  return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

function addDays(iso, delta) {
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(start, end) {
  const a = parseISO(start);
  const b = parseISO(end);
  const t1 = Date.UTC(a.y, a.m - 1, a.d);
  const t2 = Date.UTC(b.y, b.m - 1, b.d);
  return Math.max(1, Math.round((t2 - t1) / 86400000) + 1);
}

function weekday(iso) {
  const { y, m, d } = parseISO(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function monthCells(y, m) {
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = daysInMonth(y, m);
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push(null);
  for (let d = 1; d <= count; d += 1) cells.push(toISO(y, m, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function randFloat(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

const MODEL_CATALOG = [
  {
    name: "Composer 2.5",
    provider: "Cursor",
    pool: "fp",
    price: { input: 0.5, cacheWrite: null, cacheRead: 0.2, output: 2.5 },
    ev: [6, 15],
    tokPerEv: [160000, 310000],
    maxProb: 0
  },
  {
    name: "Claude Opus 5.5",
    provider: "Anthropic",
    pool: "api",
    price: { input: 4.0, cacheWrite: 5.0, cacheRead: 0.2, output: 20.0 },
    ev: [1, 3],
    tokPerEv: [210000, 440000],
    maxProb: 0.52
  },
  {
    name: "Claude Sonnet 5.5",
    provider: "Anthropic",
    pool: "api",
    price: { input: 2.0, cacheWrite: 2.5, cacheRead: 0.1, output: 10.0 },
    ev: [1, 4],
    tokPerEv: [130000, 260000],
    maxProb: 0.14
  },
  {
    name: "Composer 2.5 Fast",
    provider: "Cursor",
    pool: "fp",
    price: { input: 3.0, cacheWrite: null, cacheRead: 0.5, output: 15.0 },
    ev: [1, 4],
    tokPerEv: [120000, 240000],
    maxProb: 0.35
  },
  {
    name: "Auto",
    provider: "Cursor",
    pool: "fp",
    price: { input: 1.25, cacheWrite: null, cacheRead: 0.25, output: 6.0, isAuto: true },
    ev: [3, 8],
    tokPerEv: [75000, 155000],
    maxProb: 0
  },
  {
    name: "Grok 4",
    provider: "xAI",
    pool: "fp",
    price: { input: 3.0, cacheWrite: null, cacheRead: 0.75, output: 15.0 },
    ev: [0, 3],
    tokPerEv: [85000, 195000],
    maxProb: 0.1
  },
  {
    name: "Gemini 3 Flash",
    provider: "Google",
    pool: "api",
    price: { input: 0.5, cacheWrite: null, cacheRead: 0.05, output: 3.0 },
    ev: [0, 3],
    tokPerEv: [110000, 240000],
    maxProb: 0
  }
];

function computeParts(tokens, price) {
  if (price.isAuto) {
    const input = ((tokens.input + tokens.cacheWrite) / 1e6) * price.input;
    const cacheRead = (tokens.cacheRead / 1e6) * price.cacheRead;
    const output = (tokens.output / 1e6) * price.output;
    return { input, cacheWrite: 0, cacheRead, output, total: input + cacheRead + output };
  }
  const cw = price.cacheWrite == null ? price.input : price.cacheWrite;
  const input = (tokens.input / 1e6) * price.input;
  const cacheWrite = (tokens.cacheWrite / 1e6) * cw;
  const cacheRead = (tokens.cacheRead / 1e6) * price.cacheRead;
  const output = (tokens.output / 1e6) * price.output;
  return { input, cacheWrite, cacheRead, output, total: input + cacheWrite + cacheRead + output };
}

function generateDays(start, end) {
  const rng = createRng(202611209);
  const days = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const wd = weekday(date);
    const isWeekend = wd === 0 || wd === 6;
    const off = rng() < 0.055;
    const isBigRefactorDay = date === "2026-11-12" || date === "2026-10-22";
    const rows = [];

    if (!off) {
      MODEL_CATALOG.forEach((spec) => {
        let events = randInt(rng, spec.ev[0], spec.ev[1]);
        if (isWeekend) events = Math.round(events * 0.38);
        if (isBigRefactorDay && spec.name === "Claude Opus 5.5") events = Math.max(events, 5);
        if (isBigRefactorDay && spec.name === "Composer 2.5") events = Math.max(events, 16);
        if (events <= 0) return;

        const avgTok = randFloat(rng, spec.tokPerEv[0], spec.tokPerEv[1]);
        const totalTokens = Math.round(events * avgTok * (isBigRefactorDay ? 1.32 : 1));
        const cacheReadShare = randFloat(rng, 0.72, 0.85);
        const cacheWriteShare = randFloat(rng, 0.05, 0.11);
        const outputShare = randFloat(rng, 0.032, 0.068);
        const inputShare = Math.max(0.03, 1 - cacheReadShare - cacheWriteShare - outputShare);
        const norm = cacheReadShare + cacheWriteShare + outputShare + inputShare;

        const tokens = {
          input: Math.round(totalTokens * (inputShare / norm)),
          cacheWrite: Math.round(totalTokens * (cacheWriteShare / norm)),
          cacheRead: Math.round(totalTokens * (cacheReadShare / norm)),
          output: Math.round(totalTokens * (outputShare / norm))
        };
        const parts = computeParts(tokens, spec.price);
        const maxRatio = spec.maxProb > 0 ? randFloat(rng, spec.maxProb * 0.6, Math.min(1, spec.maxProb * 1.2)) : 0;

        rows.push({
          name: spec.name,
          provider: spec.provider,
          pool: spec.pool,
          price: spec.price,
          events,
          tokens,
          totalTokens: tokens.input + tokens.cacheWrite + tokens.cacheRead + tokens.output,
          parts,
          cost: parts.total,
          maxCost: parts.total * maxRatio,
          matched: true
        });
      });

      if (rng() < 0.22) {
        const events = randInt(rng, 1, 2);
        const tot = events * randInt(rng, 45000, 150000);
        rows.push({
          name: "grok-4-1-experimental",
          provider: "—",
          pool: "unmatched",
          price: null,
          events,
          tokens: { input: Math.round(tot * 0.2), cacheWrite: 0, cacheRead: Math.round(tot * 0.7), output: Math.round(tot * 0.1) },
          totalTokens: tot,
          parts: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0 },
          cost: 0,
          maxCost: 0,
          matched: false
        });
      }
    }

    days.push({
      date,
      rows,
      excluded: !off && rng() < 0.12 ? randInt(rng, 1, 2) : 0
    });
  }
  return days;
}

function summarize(days, start, end, filterModelName) {
  const slice = days.filter((d) => d.date >= start && d.date <= end);
  const byModelAll = new Map();
  const unmatchedMap = new Map();

  let total = 0;
  let fp = 0;
  let api = 0;
  let matchedEvents = 0;
  let unmatchedEvents = 0;
  let excluded = 0;
  let maxCost = 0;
  let totalTokens = 0;
  const compCost = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  const compTokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };

  const daily = slice.map((day) => {
    const bucket = {
      date: day.date,
      cost: 0,
      fpCost: 0,
      apiCost: 0,
      events: 0,
      fpEvents: 0,
      apiEvents: 0,
      tokens: 0,
      fpTokens: 0,
      apiTokens: 0,
      filteredCost: 0,
      filteredEvents: 0,
      filteredTokens: 0,
      models: []
    };
    excluded += day.excluded;

    day.rows.forEach((row) => {
      if (!row.matched) {
        unmatchedEvents += row.events;
        const prevU = unmatchedMap.get(row.name) || { name: row.name, events: 0, totalTokens: 0 };
        prevU.events += row.events;
        prevU.totalTokens += row.totalTokens;
        unmatchedMap.set(row.name, prevU);
        return;
      }

      matchedEvents += row.events;
      total += row.cost;
      maxCost += row.maxCost;
      totalTokens += row.totalTokens;
      if (row.pool === "fp") fp += row.cost;
      else api += row.cost;

      compCost.input += row.parts.input;
      compCost.cacheWrite += row.parts.cacheWrite;
      compCost.cacheRead += row.parts.cacheRead;
      compCost.output += row.parts.output;

      compTokens.input += row.tokens.input;
      compTokens.cacheWrite += row.tokens.cacheWrite;
      compTokens.cacheRead += row.tokens.cacheRead;
      compTokens.output += row.tokens.output;

      const prev = byModelAll.get(row.name) || {
        name: row.name,
        provider: row.provider,
        pool: row.pool,
        price: row.price,
        events: 0,
        cost: 0,
        totalTokens: 0,
        tokens: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 },
        parts: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
      };
      prev.events += row.events;
      prev.cost += row.cost;
      prev.totalTokens += row.totalTokens;
      prev.tokens.input += row.tokens.input;
      prev.tokens.cacheWrite += row.tokens.cacheWrite;
      prev.tokens.cacheRead += row.tokens.cacheRead;
      prev.tokens.output += row.tokens.output;
      prev.parts.input += row.parts.input;
      prev.parts.cacheWrite += row.parts.cacheWrite;
      prev.parts.cacheRead += row.parts.cacheRead;
      prev.parts.output += row.parts.output;
      byModelAll.set(row.name, prev);

      bucket.cost += row.cost;
      bucket.events += row.events;
      bucket.tokens += row.totalTokens;
      if (row.pool === "fp") {
        bucket.fpCost += row.cost;
        bucket.fpEvents += row.events;
        bucket.fpTokens += row.totalTokens;
      } else {
        bucket.apiCost += row.cost;
        bucket.apiEvents += row.events;
        bucket.apiTokens += row.totalTokens;
      }
      if (!filterModelName || filterModelName === row.name) {
        bucket.filteredCost += row.cost;
        bucket.filteredEvents += row.events;
        bucket.filteredTokens += row.totalTokens;
      }
      bucket.models.push({
        name: row.name,
        pool: row.pool,
        events: row.events,
        cost: row.cost,
        totalTokens: row.totalTokens
      });
    });

    bucket.models.sort((a, b) => b.cost - a.cost);
    return bucket;
  });

  const models = Array.from(byModelAll.values())
    .sort((a, b) => b.cost - a.cost)
    .map((m) => ({
      ...m,
      costShare: total > 0 ? m.cost / total : 0,
      tokenShare: totalTokens > 0 ? m.totalTokens / totalTokens : 0,
      avgCost: m.events > 0 ? m.cost / m.events : 0
    }));

  const byTokens = models.slice().sort((a, b) => b.totalTokens - a.totalTokens);
  const topCostModel = models[0] || null;
  const topTokenModel = byTokens[0] || null;

  const activeDays = daily.filter((d) => d.events > 0).length || 1;
  let peakDay = null;
  daily.forEach((d) => {
    if (!peakDay || d.cost > peakDay.cost) peakDay = d;
  });

  const compKeys = ["cacheRead", "output", "input", "cacheWrite"];
  const composition = compKeys.map((key) => ({
    key,
    cost: compCost[key],
    tokens: compTokens[key],
    costShare: total > 0 ? compCost[key] / total : 0,
    tokenShare: totalTokens > 0 ? compTokens[key] / totalTokens : 0
  }));

  const cacheHitRate = (compTokens.input + compTokens.cacheWrite + compTokens.cacheRead) > 0
    ? compTokens.cacheRead / (compTokens.input + compTokens.cacheWrite + compTokens.cacheRead)
    : 0;

  return {
    empty: matchedEvents === 0 && unmatchedEvents === 0,
    start,
    end,
    dayCount: slice.length,
    activeDays,
    total,
    fp,
    api,
    fpShare: total > 0 ? fp / total : 0,
    apiShare: total > 0 ? api / total : 0,
    fpEvents: daily.reduce((s, d) => s + d.fpEvents, 0),
    apiEvents: daily.reduce((s, d) => s + d.apiEvents, 0),
    matchedEvents,
    unmatchedEvents,
    excluded,
    totalTokens,
    dailyAvg: total / activeDays,
    eventAvg: matchedEvents > 0 ? total / matchedEvents : 0,
    cacheReadShare: total > 0 ? compCost.cacheRead / total : 0,
    cacheHitRate,
    maxShare: total > 0 ? maxCost / total : 0,
    models,
    unmatched: Array.from(unmatchedMap.values()),
    composition,
    daily,
    topCostModel,
    topTokenModel,
    peakDay: peakDay && peakDay.cost > 0 ? peakDay : null
  };
}

function buildCursorExportUrl(startISO, endISO) {
  const s = parseISO(startISO);
  const e = parseISO(endISO);
  const startMs = Date.UTC(s.y, s.m - 1, s.d, 0, 0, 0, 0);
  const endMs = Date.UTC(e.y, e.m - 1, e.d, 23, 59, 59, 999);
  return "https://cursor.com/api/dashboard/export-usage-events-csv?startDate=" + startMs + "&endDate=" + endMs + "&strategy=tokens";
}

function presetRange(id, bounds, today) {
  if (id === "all") return { start: bounds.start, end: bounds.end };
  if (id === "d7") return { start: addDays(today, -6), end: today };
  if (id === "d30") return { start: addDays(today, -29), end: today };
  if (id === "d90") return { start: addDays(today, -89), end: today };
  return { start: today.slice(0, 8) + "01", end: today };
}

function matchPreset(range, ids, bounds, today) {
  for (let i = 0; i < ids.length; i += 1) {
    const r = presetRange(ids[i], bounds, today);
    if (r.start === range.start && r.end === range.end) return ids[i];
  }
  return null;
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDay(iso, lang) {
  const { m, d } = parseISO(iso);
  return lang === "en" ? MONTHS_EN[m - 1] + " " + d : m + "月" + d + "日";
}

function formatShortSlash(iso) {
  const { m, d } = parseISO(iso);
  return m + "/" + d;
}

function formatRange(start, end, lang) {
  if (start === end) return formatDay(start, lang);
  return lang === "en"
    ? formatDay(start, "en") + " – " + formatDay(end, "en")
    : formatDay(start, "zh") + " – " + formatDay(end, "zh");
}

function formatMonth(y, m, lang) {
  return lang === "en" ? MONTHS_EN[m - 1] + " " + y : y + "年" + m + "月";
}

function formatUsd(n) {
  const v = Number(n) || 0;
  return "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatUsdCompact(n) {
  const v = Number(n) || 0;
  if (v >= 100) return "$" + Math.round(v).toLocaleString("en-US");
  return "$" + v.toFixed(1).replace(/\.0$/, "");
}

function formatPct(share) {
  const p = (Number(share) || 0) * 100;
  return p.toFixed(1).replace(/\.0$/, "") + "%";
}

function formatInt(n) {
  return Math.round(Number(n) || 0).toLocaleString("en-US");
}

function formatTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return (v / 1e9).toFixed(2).replace(/\.?0+$/, "") + "B";
  if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (v >= 1e3) return (v / 1e3).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "K";
  return formatInt(v);
}

const COPY = {
  zh: {
    brand: "Cursor 用量估算",
    tagline: "Cursor 不告诉你套餐里烧了多少钱，拖入 CSV 本地算清。",
    disclaimer: "按官网价表本地估算 · 不上传数据 · 非官方账单",
    presets: { all: "全部", d7: "近 7 天", d30: "近 30 天", month: "本月", d90: "近 90 天" },
    weekdays: ["一", "二", "三", "四", "五", "六", "日"],
    pickStart: "点选起止日期",
    pickEnd: "再点一天作为结束日期",
    custom: "自定义",
    totalSpend: "估算总花费",
    fpPool: "第一方池",
    fpSub: "Composer · Auto · Grok",
    apiPool: "API 池",
    apiSub: "Claude · Gemini",
    dailyAvg: "活跃日均",
    perEvent: "单次均价",
    cacheRead: "缓存读占比",
    cacheHit: "缓存命中率",
    maxMode: "Max Mode",
    events: "次",
    days: "天",
    exportImg: "导出图片",
    replaceCsv: "更换 CSV",
    backToAnalysis: "返回分析",
    trySample: "载入示例数据查看效果",
    auditLink: "计费明细",
    unmatchedShort: "未匹配",
    models: "模型花费排行",
    modelsShort: "模型",
    trend: "花费走势",
    daily: "按日",
    cumulative: "累计",
    byCost: "按花费",
    byTokens: "按 Token",
    costMetric: "花费",
    tokenMetric: "Token",
    eventMetric: "次数",
    parts: { input: "输入", cacheWrite: "缓存写", cacheRead: "缓存读", output: "输出" },
    costAnatomy: "钱花在哪种 Token",
    billingMath: "计费拆解",
    clickInspect: "点击任意模型或日期柱查看明细",
    clearFilter: "返回全局",
    peakDay: "峰值日",
    emptyRange: "该时间段没有计费事件，换个区间试试。",
    step1Title: "1. 选好区间，直接从 Cursor 下载 CSV",
    step1Sub: "下载链接已按你选的日期自动拼好 UTC 时间范围",
    downloadBtn: "下载这段时间的 CSV",
    notLoggedIn: "还没登录 Cursor？去官网用量页手动导出",
    step2Title: "2. 把 CSV 拖进来，本地秒算",
    step2Sub: "纯浏览器计算，文件不会离开你的电脑",
    dropPrompt: "拖拽 usage-events.csv 到这里，或点击选择文件",
    auditTitle: "计费过程与未匹配事件",
    auditNote: "单位 $/1M tokens · 四项之和即模型总花费",
    unmatchedNote: "以下 CSV 模型未在官方公开价表中找到，计入事件数，花费记 $0。",
    showAllModels: "展开全部",
    collapseModels: "收起",
    policyNote: "第一方模型池与 API 池额度互不共用；团队方案第三方另收 $0.25/1M Cursor Token 费，本页未计入。"
  },
  en: {
    brand: "Cursor Spend Estimator",
    tagline: "Cursor hides what you burned inside your plan. Drop your CSV to estimate locally.",
    disclaimer: "Local price-table estimate · Nothing uploaded · Not an invoice",
    presets: { all: "All", d7: "7D", d30: "30D", month: "This month", d90: "90D" },
    weekdays: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
    pickStart: "Click start & end dates",
    pickEnd: "Click an end date",
    custom: "Custom",
    totalSpend: "Estimated spend",
    fpPool: "First-party pool",
    fpSub: "Composer · Auto · Grok",
    apiPool: "API pool",
    apiSub: "Claude · Gemini",
    dailyAvg: "Active day avg",
    perEvent: "Avg / event",
    cacheRead: "Cache read cost",
    cacheHit: "Cache hit rate",
    maxMode: "Max Mode",
    events: "calls",
    days: "days",
    exportImg: "Export PNG",
    replaceCsv: "Replace CSV",
    backToAnalysis: "Back to analysis",
    trySample: "Load sample CSV",
    auditLink: "Audit math",
    unmatchedShort: "unmatched",
    models: "Models by spend",
    modelsShort: "Models",
    trend: "Daily spend",
    daily: "Daily",
    cumulative: "Cumulative",
    byCost: "By spend",
    byTokens: "By tokens",
    costMetric: "Spend",
    tokenMetric: "Tokens",
    eventMetric: "Calls",
    parts: { input: "Input", cacheWrite: "Cache write", cacheRead: "Cache read", output: "Output" },
    costAnatomy: "Cost by token type",
    billingMath: "Billing breakdown",
    clickInspect: "Click any model or day bar to inspect",
    clearFilter: "All data",
    peakDay: "Peak",
    emptyRange: "No billable events in this range. Try another window.",
    step1Title: "1. Pick a date window & download from Cursor",
    step1Sub: "The download link automatically encodes your UTC range",
    downloadBtn: "Download CSV for this range",
    notLoggedIn: "Not signed in to Cursor? Open usage dashboard instead",
    step2Title: "2. Drop your CSV here to calculate locally",
    step2Sub: "100% in-browser — your file never leaves your machine",
    dropPrompt: "Drop usage-events.csv here, or click to choose a file",
    auditTitle: "Calculation audit & unmatched",
    auditNote: "Unit $/1M tokens · 4 line items sum to model spend",
    unmatchedNote: "These CSV models were not found in the public table; counted as events at $0.",
    showAllModels: "Show all",
    collapseModels: "Collapse",
    policyNote: "First-party and API pools draw from separate allowances. Team $0.25/1M token fee is excluded."
  }
};

function buildVerdict(summary, lang) {
  if (summary.empty) return COPY[lang].emptyRange;
  const topC = summary.topCostModel;
  const topT = summary.topTokenModel;
  const dom = summary.api >= summary.fp
    ? (lang === "zh" ? "API 池" : "API pool")
    : (lang === "zh" ? "第一方池" : "First-party pool");
  const domPct = formatPct(Math.max(summary.fpShare, summary.apiShare));
  if (topC && topT && topC.name !== topT.name) {
    return lang === "zh"
      ? `${topT.name} 跑了 ${formatPct(topT.tokenShare)} 的 Token，但 ${topC.name} 仅 ${formatInt(topC.events)} 次就吃掉 ${formatPct(topC.costShare)} 花费。`
      : `${topT.name} drove ${formatPct(topT.tokenShare)} of tokens, while ${topC.name} took ${formatPct(topC.costShare)} of spend in ${formatInt(topC.events)} calls.`;
  }
  if (topC) {
    return lang === "zh"
      ? `${dom}占 ${domPct}；${topC.name} 居首（${formatPct(topC.costShare)}），峰值在 ${formatDay(summary.peakDay.date, "zh")}。`
      : `${dom} makes up ${domPct}; ${topC.name} leads (${formatPct(topC.costShare)}), peaking on ${formatDay(summary.peakDay.date, "en")}.`;
  }
  return "";
}

const TODAY = "2026-11-20";
const CSV_BOUNDS = { start: "2026-09-28", end: TODAY };
const DOWNLOAD_BOUNDS = { start: "2026-06-01", end: TODAY };
const DAYS = generateDays(CSV_BOUNDS.start, CSV_BOUNDS.end);

window.RedesignData = {
  TODAY,
  CSV_BOUNDS,
  DOWNLOAD_BOUNDS,
  DAYS,
  FILE_NAME: "usage-events-2026-09-28.csv",
  summarize: (start, end, filterModelName) => summarize(DAYS, start, end, filterModelName),
  buildCursorExportUrl,
  presetRange,
  matchPreset,
  parseISO,
  addDays,
  diffDaysInclusive,
  monthCells,
  formatDay,
  formatShortSlash,
  formatRange,
  formatMonth,
  formatUsd,
  formatUsdCompact,
  formatPct,
  formatInt,
  formatTokens,
  buildVerdict,
  COPY
};
