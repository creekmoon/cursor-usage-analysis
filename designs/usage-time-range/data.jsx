// Sample usage for the layout prototype. Not a real CSV.

function mulberry32(seed) {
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

function addDays(iso, n) {
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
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

function randBetween(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

function splitCost(cost, rng) {
  const cacheRead = cost * randBetween(rng, 0.36, 0.52);
  const output = cost * randBetween(rng, 0.2, 0.32);
  const input = cost * randBetween(rng, 0.12, 0.22);
  const cacheWrite = Math.max(0, cost - cacheRead - output - input);
  return { input, cacheWrite, cacheRead, output };
}

const MODEL_SPECS = [
  { name: "Composer 2.5", pool: "fp", ev: [6, 14], unit: [0.16, 0.38], max: false },
  { name: "Auto", pool: "fp", ev: [3, 8], unit: [0.05, 0.14], max: false },
  { name: "Composer 2.5 Fast", pool: "fp", ev: [1, 4], unit: [0.42, 0.96], max: true },
  { name: "Grok 4", pool: "fp", ev: [0, 3], unit: [0.18, 0.46], max: false },
  { name: "Claude Sonnet 5.5", pool: "api", ev: [1, 4], unit: [0.48, 1.16], max: false },
  { name: "Claude Opus 5.5", pool: "api", ev: [0, 2], unit: [1.35, 3.1], max: true },
  { name: "Gemini 3 Flash", pool: "api", ev: [0, 3], unit: [0.07, 0.19], max: false }
];

function buildDays(start, end) {
  const rng = mulberry32(20261120);
  const days = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const weekend = weekday(date) === 0 || weekday(date) === 6;
    const off = rng() < 0.06;
    const rows = [];
    if (!off) {
      MODEL_SPECS.forEach((spec) => {
        let events = randInt(rng, spec.ev[0], spec.ev[1]);
        if (weekend) events = Math.round(events * 0.4);
        if (date === "2026-11-12" && spec.name.indexOf("Claude") === 0) {
          events = Math.max(events, spec.name.indexOf("Opus") >= 0 ? 4 : 3);
        }
        if (!events) return;
        let cost = events * randBetween(rng, spec.unit[0], spec.unit[1]);
        if (date === "2026-11-12" && spec.name.indexOf("Opus") >= 0) cost *= 1.85;
        const parts = splitCost(cost, rng);
        const perDollar = spec.pool === "fp" ? 860000 : 155000;
        rows.push({
          name: spec.name,
          pool: spec.pool,
          events,
          cost,
          tokens: Math.round(cost * perDollar * randBetween(rng, 0.72, 1.28)),
          cacheCost: parts.cacheRead,
          maxCost: spec.max ? cost * randBetween(rng, 0.24, 0.5) : 0,
          parts,
          matched: true
        });
      });
    }
    if (!off && rng() < 0.2) {
      const events = randInt(rng, 1, 2);
      rows.push({
        name: "grok-4-1-experimental",
        pool: "unmatched",
        events,
        cost: 0,
        tokens: events * randInt(rng, 42000, 160000),
        cacheCost: 0,
        maxCost: 0,
        parts: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 },
        matched: false
      });
    }
    days.push({
      date,
      rows,
      excluded: !off && rng() < 0.1 ? 1 : 0
    });
  }
  return days;
}

function emptySummary(start, end) {
  return {
    empty: true,
    start,
    end,
    dayCount: 0,
    total: 0,
    fp: 0,
    api: 0,
    fpShare: 0,
    apiShare: 0,
    events: 0,
    matchedEvents: 0,
    unmatchedEvents: 0,
    excluded: 0,
    dailyAvg: 0,
    eventAvg: 0,
    cacheShare: 0,
    maxShare: 0,
    exactRate: 1,
    models: [],
    composition: [],
    tokenMix: [],
    daily: [],
    peak: null,
    topModel: null,
    topComposition: null
  };
}

function summarize(days, start, end) {
  const slice = days.filter((day) => day.date >= start && day.date <= end);
  if (!slice.length) return emptySummary(start, end);

  const byName = new Map();
  const composition = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  const tokenMix = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let total = 0;
  let fp = 0;
  let api = 0;
  let matchedEvents = 0;
  let unmatchedEvents = 0;
  let excluded = 0;
  let cacheCost = 0;
  let maxCost = 0;
  let totalTokens = 0;

  const daily = slice.map((day) => {
    const bucket = {
      date: day.date,
      cost: 0,
      events: 0,
      tokens: 0,
      fpCost: 0,
      apiCost: 0,
      fpEvents: 0,
      apiEvents: 0,
      fpTokens: 0,
      apiTokens: 0
    };
    excluded += day.excluded;
    day.rows.forEach((row) => {
      if (!row.matched) {
        unmatchedEvents += row.events;
        bucket.events += row.events;
        bucket.tokens += row.tokens;
        return;
      }
      matchedEvents += row.events;
      total += row.cost;
      cacheCost += row.cacheCost;
      maxCost += row.maxCost;
      totalTokens += row.tokens;
      if (row.pool === "fp") fp += row.cost;
      else api += row.cost;
      const prev = byName.get(row.name) || {
        name: row.name,
        pool: row.pool,
        events: 0,
        cost: 0,
        tokens: 0,
        parts: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
      };
      prev.events += row.events;
      prev.cost += row.cost;
      prev.tokens += row.tokens;
      prev.parts.input += row.parts.input;
      prev.parts.cacheWrite += row.parts.cacheWrite;
      prev.parts.cacheRead += row.parts.cacheRead;
      prev.parts.output += row.parts.output;
      byName.set(row.name, prev);
      composition.input += row.parts.input;
      composition.cacheWrite += row.parts.cacheWrite;
      composition.cacheRead += row.parts.cacheRead;
      composition.output += row.parts.output;
      const tokenWeight = row.tokens || 0;
      const partSum = row.parts.input + row.parts.cacheWrite + row.parts.cacheRead + row.parts.output || 1;
      tokenMix.input += tokenWeight * (row.parts.input / partSum);
      tokenMix.cacheWrite += tokenWeight * (row.parts.cacheWrite / partSum);
      tokenMix.cacheRead += tokenWeight * (row.parts.cacheRead / partSum);
      tokenMix.output += tokenWeight * (row.parts.output / partSum);
      bucket.cost += row.cost;
      bucket.events += row.events;
      bucket.tokens += row.tokens;
      if (row.pool === "fp") {
        bucket.fpCost += row.cost;
        bucket.fpEvents += row.events;
        bucket.fpTokens += row.tokens;
      } else {
        bucket.apiCost += row.cost;
        bucket.apiEvents += row.events;
        bucket.apiTokens += row.tokens;
      }
    });
    return bucket;
  });

  const models = Array.from(byName.values()).sort((a, b) => b.cost - a.cost);
  const compKeys = ["input", "cacheWrite", "cacheRead", "output"];
  const compositionRows = compKeys.map((key) => ({
    key,
    cost: composition[key],
    share: total > 0 ? composition[key] / total : 0
  }));
  const mixTotal = tokenMix.input + tokenMix.cacheWrite + tokenMix.cacheRead + tokenMix.output;
  const tokenRows = compKeys.map((key) => ({
    key,
    tokens: tokenMix[key],
    share: mixTotal > 0 ? tokenMix[key] / mixTotal : 0
  }));
  let peak = null;
  daily.forEach((day) => {
    if (!peak || day.cost > peak.cost) peak = { date: day.date, cost: day.cost };
  });
  const topModel = models[0]
    ? { name: models[0].name, share: total > 0 ? models[0].cost / total : 0 }
    : null;
  const topComposition = compositionRows.slice().sort((a, b) => b.share - a.share)[0] || null;
  const dominant = fp >= api ? "fp" : "api";

  return {
    empty: matchedEvents === 0 && unmatchedEvents === 0,
    start,
    end,
    dayCount: slice.length,
    total,
    fp,
    api,
    fpShare: total > 0 ? fp / total : 0,
    apiShare: total > 0 ? api / total : 0,
    dominant,
    events: matchedEvents + unmatchedEvents,
    matchedEvents,
    unmatchedEvents,
    excluded,
    dailyAvg: slice.length ? total / slice.length : 0,
    eventAvg: matchedEvents ? total / matchedEvents : 0,
    cacheShare: total > 0 ? cacheCost / total : 0,
    maxShare: total > 0 ? maxCost / total : 0,
    exactRate: matchedEvents + unmatchedEvents > 0 ? matchedEvents / (matchedEvents + unmatchedEvents) : 1,
    totalTokens,
    models,
    composition: compositionRows,
    tokenMix: tokenRows,
    daily,
    peak: peak && peak.cost > 0 ? peak : null,
    topModel,
    topComposition
  };
}

function presetRange(id, bounds, today) {
  if (id === "all") return { start: bounds.start, end: bounds.end };
  if (id === "d7") return { start: addDays(today, -6), end: today };
  if (id === "d30") return { start: addDays(today, -29), end: today };
  return { start: today.slice(0, 8) + "01", end: today };
}

function matchPreset(range, bounds, today) {
  const ids = ["all", "d7", "d30", "month"];
  for (let i = 0; i < ids.length; i += 1) {
    const next = presetRange(ids[i], bounds, today);
    if (next.start === range.start && next.end === range.end) return ids[i];
  }
  return null;
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_EN_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function formatDay(iso, lang) {
  const { m, d } = parseISO(iso);
  if (lang === "en") return MONTHS_EN[m - 1] + " " + d;
  return m + "月" + d + "日";
}

function formatRange(start, end, lang) {
  const a = parseISO(start);
  const b = parseISO(end);
  if (lang === "en") {
    const left = formatDay(start, "en") + (a.y !== b.y ? ", " + a.y : "");
    return left + " – " + formatDay(end, "en") + ", " + b.y;
  }
  if (a.y === b.y) return formatDay(start, "zh") + " 至 " + formatDay(end, "zh");
  return a.y + "年" + formatDay(start, "zh") + " 至 " + b.y + "年" + formatDay(end, "zh");
}

function formatMonth(y, m, lang) {
  if (lang === "en") return MONTHS_EN_LONG[m - 1] + " " + y;
  return y + "年" + m + "月";
}

function formatUsd(n) {
  const abs = Math.abs(Number(n) || 0);
  const body = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 ? "-$" : "$") + body;
}

function formatPct(share) {
  const pct = (Number(share) || 0) * 100;
  const text = pct >= 10 ? pct.toFixed(1) : pct.toFixed(1);
  return text.replace(/\.0$/, "") + "%";
}

function formatInt(n) {
  return Math.round(Number(n) || 0).toLocaleString("en-US");
}

function formatTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "K";
  return formatInt(v);
}

function formatAxis(n, metric) {
  if (metric === "cost") {
    if (n >= 100) return "$" + Math.round(n).toLocaleString("en-US");
    return "$" + (Math.round(n * 10) / 10);
  }
  if (metric === "events") return formatInt(n);
  return formatTokens(n);
}

const STR = {
  zh: {
    title: "Cursor 用量花费估算",
    subtitle: "解析 usage-events CSV，按官方价表估算理论花费。",
    policy: "计费说明",
    policyBody: "用量分「第一方模型」与「API」两个用量池，额度互不共用。本页是价表估算，不是官方账单。",
    policyLink: "模型与价格",
    export: "导出图片报告",
    replace: "更换 CSV",
    file: "usage-events-2026-09-28.csv",
    total: "估算总花费",
    range: "时间范围",
    fp: "第一方模型",
    api: "API",
    daily: "日均",
    each: "单次",
    cache: "缓存读取",
    max: "Max Mode",
    billable: "次可计费",
    excluded: "已排除",
    exact: "精确匹配",
    unmatched: "未匹配",
    presets: { all: "全部", d7: "近 7 天", d30: "近 30 天", month: "本月" },
    presetOrder: ["all", "d7", "d30", "month"],
    weekdays: ["一", "二", "三", "四", "五", "六", "日"],
    prevMonth: "上个月",
    nextMonth: "下个月",
    pickHint: "先点开始日期，再点结束日期",
    pickEnd: "再点结束日期",
    empty: "这个范围里没有用量。换一段日期，或选全部。",
    model: "模型用量与花费",
    modelLegend: ["价表模型", "花费份额", "Token 份额", "事件 · 均价 · 池"],
    mix: "Token 类型构成",
    trend: "花费趋势",
    metrics: { cost: "花费", events: "事件", tokens: "Token 数" },
    cumulative: "累计",
    byDay: "按日",
    comp: "花费构成",
    calc: "计算过程",
    calcNote: "分项之和等于该模型估算花费",
    kind: "类型",
    parts: { input: "输入", cacheWrite: "缓存写入", cacheRead: "缓存读取", output: "输出" },
    restModels: "其余模型用同一算法",
    unmatchedTitle: "未匹配模型",
    unmatchedNote: "已计入事件，估算花费记为 $0",
    cols: { model: "CSV 模型", events: "事件", input: "输入", cacheWrite: "缓存写入", cacheRead: "缓存读取", output: "输出" },
    times: "次",
    poolFp: "第一方",
    poolApi: "API",
    insightPool: "占",
    insightModel: "主因模型",
    insightPeak: "峰值日",
    openModel: "个模型",
    highest: "最高"
  },
  en: {
    title: "Cursor usage estimate",
    subtitle: "Parse a usage-events CSV and estimate spend from the public price table.",
    policy: "Billing notes",
    policyBody: "First-party models and API usage draw from separate pools. This page is a price-table estimate, not an official invoice.",
    policyLink: "Models and pricing",
    export: "Export image",
    replace: "Replace CSV",
    file: "usage-events-2026-09-28.csv",
    total: "Estimated spend",
    range: "Range",
    fp: "First-party",
    api: "API",
    daily: "Daily avg",
    each: "Per event",
    cache: "Cache read",
    max: "Max Mode",
    billable: "billable",
    excluded: "excluded",
    exact: "exact match",
    unmatched: "unmatched",
    presets: { all: "All", d7: "Last 7 days", d30: "Last 30 days", month: "This month" },
    presetOrder: ["all", "d7", "d30", "month"],
    weekdays: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
    prevMonth: "Previous month",
    nextMonth: "Next month",
    pickHint: "Click a start date, then an end date",
    pickEnd: "Now click the end date",
    empty: "No usage in this range. Pick another range, or All.",
    model: "Models",
    modelLegend: ["Model", "Spend share", "Token share", "Events · avg · pool"],
    mix: "Token mix",
    trend: "Trend",
    metrics: { cost: "Spend", events: "Events", tokens: "Tokens" },
    cumulative: "Cumulative",
    byDay: "By day",
    comp: "Spend mix",
    calc: "Calculation",
    calcNote: "Part costs add up to the model total",
    kind: "Type",
    parts: { input: "Input", cacheWrite: "Cache write", cacheRead: "Cache read", output: "Output" },
    restModels: "Remaining models use the same formula",
    unmatchedTitle: "Unmatched models",
    unmatchedNote: "Counted as events, estimated at $0",
    cols: { model: "CSV model", events: "Events", input: "Input", cacheWrite: "Cache write", cacheRead: "Cache read", output: "Output" },
    times: "events",
    poolFp: "First-party",
    poolApi: "API",
    insightPool: "is",
    insightModel: "Top model",
    insightPeak: "Peak",
    openModel: "models",
    highest: "highest"
  }
};

const TODAY = "2026-11-20";
const BOUNDS = { start: "2026-09-28", end: TODAY };
const DAYS = buildDays(BOUNDS.start, BOUNDS.end);

const UsageData = {
  days: DAYS,
  bounds: BOUNDS,
  today: TODAY,
  summarize: (start, end) => summarize(DAYS, start, end),
  presetRange: (id) => presetRange(id, BOUNDS, TODAY),
  matchPreset: (range) => matchPreset(range, BOUNDS, TODAY),
  parseISO,
  addDays,
  monthCells,
  formatDay,
  formatRange,
  formatMonth,
  formatUsd,
  formatPct,
  formatInt,
  formatTokens,
  formatAxis,
  STR
};

Object.assign(window, { UsageData });
