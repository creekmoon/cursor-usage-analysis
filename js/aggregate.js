import { COMPOSITION_META, applyLongContext } from "./pricing.js";
import { matchModel } from "./match.js";

export function isMaxMode(row) {
  const v = String(row["Max Mode"] || "").trim().toLowerCase();
  return v === "yes" || v === "true" || v === "1" || v === "y";
}

export function toNumber(value) {
  if (value == null) return 0;
  const s = String(value).trim();
  if (!s || s === "-" || s.toLowerCase() === "free") return 0;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function isBillable(row) {
  const kind = String(row.Kind || "");
  if (/errored/i.test(kind)) return false;
  if (/no\s*charge/i.test(kind)) return false;
  return true;
}

/**
 * 解析某一价格分项的实际单价
 * 区分 fixed（含 0）、same_as_input（跟随输入价）和 unpriced（返回 null 表示未定价）
 *
 * @param {object} price 带 *_Mode 模式字段的价卡条目或 priceSnapshot
 * @param {string} part 驼峰分项名：input、cacheWrite、cacheRead、output
 * @returns {number|null} 每百万 Token 单价；未定价时返回 null
 */
export function resolvePartRate(price, part) {
  const mode = price[`${part}Mode`];
  if (mode === "same_as_input") return price.inputMode === "unpriced" ? null : price.input;
  if (mode === "unpriced") return null;
  return price[part];
}

/**
 * 判断一条已匹配事件是否含有未定价分项的实际 Token 用量
 * 只有用量大于 0 的未定价分项才阻止整条事件完整估价；fixed=0 和 same_as_input 都不算未定价
 *
 * @param {object} entry 长上下文换档后的价卡条目
 * @param {object} tokens 事件四类 Token 用量
 * @returns {boolean} 存在未定价用量返回 true，可完整估价返回 false
 */
export function hasUnresolvedPricedTokens(entry, tokens) {
  if (!entry) return false;
  /* unpriced 是计费业务状态；input 未定价时 Auto 的合并输入也无法计价 */
  const inputUnresolved = (entry.isAuto ? tokens.input + tokens.cacheWrite : tokens.input) > 0 && resolvePartRate(entry, "input") == null;
  const cacheWriteUnresolved = !entry.isAuto && tokens.cacheWrite > 0 && resolvePartRate(entry, "cacheWrite") == null;
  const cacheReadUnresolved = tokens.cacheRead > 0 && resolvePartRate(entry, "cacheRead") == null;
  const outputUnresolved = tokens.output > 0 && resolvePartRate(entry, "output") == null;
  return inputUnresolved || cacheWriteUnresolved || cacheReadUnresolved || outputUnresolved;
}

/**
 * 计算四类 Token 的分项费用与合计
 * 调用方需先用 hasUnresolvedPricedTokens 排除含未定价用量的事件，避免把未定价算成免费
 *
 * @param {object} tokens 四类 Token 用量
 * @param {object} price 价卡条目或 priceSnapshot
 * @returns {{input: number, cacheWrite: number, cacheRead: number, output: number, total: number}} 分项与合计费用
 */
export function calcCostParts(tokens, price) {
  const zero = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0 };
  if (!price) return zero;
  const { input, cacheWrite, cacheRead, output } = tokens;
  const inputRate = resolvePartRate(price, "input") ?? 0;
  const cacheReadRate = resolvePartRate(price, "cacheRead") ?? 0;
  const outputRate = resolvePartRate(price, "output") ?? 0;
  let parts;
  if (price.isAuto) {
    parts = {
      input: ((cacheWrite + input) / 1e6) * inputRate,
      cacheWrite: 0,
      cacheRead: (cacheRead / 1e6) * cacheReadRate,
      output: (output / 1e6) * outputRate
    };
  } else {
    const cacheWriteRate = resolvePartRate(price, "cacheWrite") ?? 0;
    parts = {
      input: (input / 1e6) * inputRate,
      cacheWrite: (cacheWrite / 1e6) * cacheWriteRate,
      cacheRead: (cacheRead / 1e6) * cacheReadRate,
      output: (output / 1e6) * outputRate
    };
  }
  parts.total = parts.input + parts.cacheWrite + parts.cacheRead + parts.output;
  return parts;
}

/**
 * 计算单个价格条目的总费用
 *
 * @param {object} tokens 四类 Token 用量
 * @param {object} price 价卡条目或 priceSnapshot
 * @returns {number} 估算费用合计
 */
export function calcCost(tokens, price) {
  return calcCostParts(tokens, price).total;
}

/**
 * 生成用于审计展示的价格快照，保留全部价格模式字段
 * 同时提供 priceModes 汇总对象与扁平 *Mode 字段，可直接传给 calcCostParts 保证审计行与事件计费一致
 *
 * @param {object} entry 已完成计费或聚合命中的价卡条目（含四项价格、模式与来源字段）
 * @returns {object} 含 priceId、tier、priceModes、扁平 *Mode、sourceUrl、checkedAt 的快照对象
 */
function priceSnapshot(entry) {
  return {
    priceId: entry.priceId,
    tier: entry.tier,
    priceModes: {
      input: entry.inputMode,
      cacheWrite: entry.cacheWriteMode,
      cacheRead: entry.cacheReadMode,
      output: entry.outputMode
    },
    input: entry.input,
    inputMode: entry.inputMode,
    cacheWrite: entry.cacheWrite,
    cacheWriteMode: entry.cacheWriteMode,
    cacheRead: entry.cacheRead,
    cacheReadMode: entry.cacheReadMode,
    output: entry.output,
    outputMode: entry.outputMode,
    isAuto: Boolean(entry.isAuto),
    sourceUrl: entry.sourceUrl,
    checkedAt: entry.checkedAt
  };
}

/**
 * 初始化一个模型汇总桶，身份使用 priceId
 *
 * @param {object} seed 桶种子字段（priceId、name、pool、price 等）
 * @returns {object} 初始计数为零的汇总桶
 */
function emptyBucket(seed) {
  return {
    priceId: seed.priceId || "",
    provider: seed.provider || "—",
    name: seed.name,
    tier: seed.tier || "",
    sourceUrl: seed.sourceUrl || "",
    checkedAt: seed.checkedAt || "",
    sampleCsv: seed.sampleCsv || "",
    strength: seed.strength || "unmatched",
    pool: seed.pool || "unknown",
    price: seed.price || null,
    events: 0,
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
    cost: 0,
    matched: Boolean(seed.matched)
  };
}

/**
 * 不依赖价卡地汇总 usage 记录的 Token 与事件数
 * 用于价卡尚未就绪时展示纯 Token 结果，绝不产出误导性的 $0 费用
 *
 * @param {object[]} records 已按时间范围过滤的 usage CSV 记录数组
 * @returns {{billableEvents: number, excludedEvents: number, input: number, cacheWrite: number, cacheRead: number, output: number, totalTokens: number}} Token 汇总
 */
export function summarizeTokenUsage(records) {
  const summary = { billableEvents: 0, excludedEvents: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, totalTokens: 0 };
  for (const row of records) {
    if (!isBillable(row)) {
      summary.excludedEvents += 1;
      continue;
    }
    const input = toNumber(row["Input (w/o Cache Write)"]);
    const cacheWrite = toNumber(row["Input (w/ Cache Write)"]);
    const cacheRead = toNumber(row["Cache Read"]);
    const output = toNumber(row["Output Tokens"]);
    summary.billableEvents += 1;
    summary.input += input;
    summary.cacheWrite += cacheWrite;
    summary.cacheRead += cacheRead;
    summary.output += output;
    summary.totalTokens += input + cacheWrite + cacheRead + output;
  }
  return summary;
}

export function eventDateKey(dateStr) {
  return localDateKey(dateStr);
}

function localDateKey(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

function eachDateInclusive(startKey, endKey) {
  const out = [];
  if (!startKey || !endKey) return out;
  const cur = new Date(startKey + "T00:00:00");
  const end = new Date(endKey + "T00:00:00");
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const day = String(cur.getDate()).padStart(2, "0");
    out.push(y + "-" + m + "-" + day);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function emptyComposition() {
  return { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
}

/**
 * 初始化单日汇总桶
 *
 * @param {string} date 本地日期键 YYYY-MM-DD
 * @returns {object} 当日起始汇总对象（含模型 Map）
 */
function emptyDay(date) {
  return {
    date,
    cost: 0,
    firstPartyCost: 0,
    apiCost: 0,
    events: 0,
    unpricedEvents: 0,
    tokens: 0,
    composition: emptyComposition(),
    modelsMap: new Map()
  };
}

function buildCompositionRows(composition, totalCost) {
  return COMPOSITION_META.map((meta) => {
    const cost = composition[meta.key];
    return {
      key: meta.key,
      tone: meta.tone,
      cost,
      share: totalCost > 0 ? cost / totalCost : 0
    };
  });
}

function finalizeDayModels(modelsMap, dayCost) {
  const models = Array.from(modelsMap.values()).sort((a, b) => b.cost - a.cost);
  for (const m of models) {
    m.costShare = dayCost > 0 ? m.cost / dayCost : 0;
    m.avgCost = m.events > 0 ? m.cost / m.events : 0;
  }
  return models;
}

function bucketTokenAll(bucket) {
  return bucket.input + bucket.cacheWrite + bucket.cacheRead + bucket.output;
}

/**
 * 将汇总桶转换为 favorites 统计行
 * 用 priceId 作为比较身份，避免不同档同名或文案变化干扰结论
 *
 * @param {object} bucket 模型汇总桶
 * @returns {{priceId: string, name: string, tokens: number, events: number, pool: string}} 统计行
 */
function toUsageModelRow(bucket) {
  const tokens = bucketTokenAll(bucket);
  return {
    priceId: bucket.priceId || `unmatched:${bucket.name}`,
    name: bucket.name,
    tokens,
    events: bucket.events,
    pool: bucket.pool || "unknown"
  };
}

/**
 * 按指定数值字段取排名第一的模型
 *
 * @param {object[]} rows toUsageModelRow 产出的统计行
 * @param {string} field 排序字段（cost、tokens、events）
 * @param {number} total 占比分母
 * @returns {object} 第一名摘要；无数据时返回空对象结构
 */
function topByField(rows, field, total) {
  if (rows.length === 0 || total <= 0) {
    return { priceId: null, name: null, share: 0, pool: null };
  }
  const sorted = rows.slice().sort((a, b) => b[field] - a[field]);
  const top = sorted[0];
  return {
    priceId: top.priceId,
    name: top.name,
    share: top[field] / total,
    pool: top.pool
  };
}

function buildTokenCompositionRows(totals, totalTokens) {
  const tokenMap = {
    input: totals.input,
    cacheWrite: totals.cacheWrite,
    cacheRead: totals.cacheRead,
    output: totals.output
  };
  return COMPOSITION_META.map((meta) => {
    const tokens = tokenMap[meta.key];
    return {
      key: meta.key,
      tone: meta.tone,
      tokens,
      share: totalTokens > 0 ? tokens / totalTokens : 0
    };
  });
}

/**
 * 按统一 PriceCatalog 汇总费用、Token、用量池与未定价情况
 * 长上下文按当前 catalog 的 priceId 换档；含未定价 Token 的事件只计入未定价集合，不计入美元费用
 *
 * @param {object[]} records 已过滤的 usage CSV 记录
 * @param {object} catalog 由 buildPriceCatalog 构建的完整价卡目录
 * @returns {object} 页面与导出共用的汇总结果
 */
export function aggregate(records, catalog) {
  /* 目录 fast-fail */
  if (!catalog || !catalog.index || !catalog.byPriceId) {
    throw new Error("aggregate 需要有效的 PriceCatalog，禁止在无价卡时计算 $0 费用");
  }

  /* 汇总容器初始化 */
  const matchedMap = new Map();
  const unmatchedMap = new Map();
  const unpricedMap = new Map();
  const dailyMap = new Map();
  const csvSamples = new Map();

  let billableEvents = 0;
  let excludedEvents = 0;
  let unmatchedEvents = 0;
  let unpricedEvents = 0;
  let unpricedTokens = 0;
  let exactEvents = 0;
  let fuzzyEvents = 0;
  let fuzzyCost = 0;
  let totalCost = 0;
  let firstPartyCost = 0;
  let apiCost = 0;
  let maxModeCost = 0;
  let maxModeEvents = 0;
  let totalInput = 0;
  let totalCacheWrite = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  const composition = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };

  /* 逐条事件计费与归桶 */
  for (const row of records) {
    if (!isBillable(row)) {
      excludedEvents += 1;
      continue;
    }
    billableEvents += 1;
    const tokens = {
      cacheWrite: toNumber(row["Input (w/ Cache Write)"]),
      input: toNumber(row["Input (w/o Cache Write)"]),
      cacheRead: toNumber(row["Cache Read"]),
      output: toNumber(row["Output Tokens"])
    };
    const tokenSum = tokens.input + tokens.cacheWrite + tokens.cacheRead + tokens.output;
    totalInput += tokens.input;
    totalCacheWrite += tokens.cacheWrite;
    totalCacheRead += tokens.cacheRead;
    totalOutput += tokens.output;

    const csvModel = row.Model || "";
    const match = matchModel(csvModel, catalog.index);
    let entry = match.entry;
    let strength = match.strength;
    if (entry) {
      const billed = applyLongContext(entry, tokens, catalog.byPriceId);
      if (billed !== entry) {
        entry = billed;
        strength = "fuzzy";
      }
    }
    const unresolved = entry ? hasUnresolvedPricedTokens(entry, tokens) : false;
    const dayKey = localDateKey(row.Date);
    const pool = entry ? (entry.pool === "firstParty" ? "firstParty" : "api") : "unknown";
    const maxMode = isMaxMode(row);

    if (dayKey) {
      if (!dailyMap.has(dayKey)) dailyMap.set(dayKey, emptyDay(dayKey));
      const day = dailyMap.get(dayKey);
      day.events += 1;
      day.tokens += tokenSum;
      if (unresolved) day.unpricedEvents += 1;
      if (entry && !unresolved) {
        const parts = calcCostParts(tokens, entry);
        const cost = parts.total;
        day.cost += cost;
        if (pool === "firstParty") day.firstPartyCost += cost;
        else if (pool === "api") day.apiCost += cost;
        day.composition.input += parts.input;
        day.composition.cacheWrite += parts.cacheWrite;
        day.composition.cacheRead += parts.cacheRead;
        day.composition.output += parts.output;

        const key = entry.priceId;
        if (!day.modelsMap.has(key)) {
          day.modelsMap.set(key, emptyBucket({
            priceId: entry.priceId,
            provider: entry.provider,
            name: entry.name,
            tier: entry.tier,
            sourceUrl: entry.sourceUrl,
            checkedAt: entry.checkedAt,
            sampleCsv: csvModel,
            strength,
            pool,
            price: priceSnapshot(entry),
            matched: true
          }));
        }
        const dayBucket = day.modelsMap.get(key);
        dayBucket.events += 1;
        dayBucket.input += tokens.input;
        dayBucket.cacheWrite += tokens.cacheWrite;
        dayBucket.cacheRead += tokens.cacheRead;
        dayBucket.output += tokens.output;
        dayBucket.cost += cost;
        if (strength === "exact") dayBucket.strength = "exact";
      }
    }

    if (!entry) {
      unmatchedEvents += 1;
      if (!unmatchedMap.has(csvModel)) {
        unmatchedMap.set(csvModel, emptyBucket({
          name: csvModel,
          sampleCsv: csvModel,
          strength: "unmatched",
          pool: "unknown",
          matched: false
        }));
      }
      const bucket = unmatchedMap.get(csvModel);
      bucket.events += 1;
      bucket.input += tokens.input;
      bucket.cacheWrite += tokens.cacheWrite;
      bucket.cacheRead += tokens.cacheRead;
      bucket.output += tokens.output;
      continue;
    }

    if (unresolved) {
      unpricedEvents += 1;
      unpricedTokens += tokenSum;
      if (!unpricedMap.has(entry.priceId)) {
        unpricedMap.set(entry.priceId, emptyBucket({
          priceId: entry.priceId,
          provider: entry.provider,
          name: entry.name,
          tier: entry.tier,
          sourceUrl: entry.sourceUrl,
          checkedAt: entry.checkedAt,
          sampleCsv: csvModel,
          strength,
          pool,
          price: priceSnapshot(entry),
          matched: true
        }));
      }
      const bucket = unpricedMap.get(entry.priceId);
      bucket.events += 1;
      bucket.input += tokens.input;
      bucket.cacheWrite += tokens.cacheWrite;
      bucket.cacheRead += tokens.cacheRead;
      bucket.output += tokens.output;
      continue;
    }

    const parts = calcCostParts(tokens, entry);
    const cost = parts.total;
    if (strength === "exact") exactEvents += 1;
    else {
      fuzzyEvents += 1;
      fuzzyCost += cost;
    }
    if (maxMode) {
      maxModeEvents += 1;
      maxModeCost += cost;
    }
    composition.input += parts.input;
    composition.cacheWrite += parts.cacheWrite;
    composition.cacheRead += parts.cacheRead;
    composition.output += parts.output;
    totalCost += cost;
    if (pool === "firstParty") firstPartyCost += cost;
    else apiCost += cost;

    if (!matchedMap.has(entry.priceId)) {
      matchedMap.set(entry.priceId, emptyBucket({
        priceId: entry.priceId,
        provider: entry.provider,
        name: entry.name,
        tier: entry.tier,
        sourceUrl: entry.sourceUrl,
        checkedAt: entry.checkedAt,
        sampleCsv: csvModel,
        strength,
        pool,
        price: priceSnapshot(entry),
        matched: true
      }));
    }
    const bucket = matchedMap.get(entry.priceId);
    bucket.events += 1;
    bucket.input += tokens.input;
    bucket.cacheWrite += tokens.cacheWrite;
    bucket.cacheRead += tokens.cacheRead;
    bucket.output += tokens.output;
    bucket.cost += cost;
    if (strength === "exact") bucket.strength = "exact";
    if (!csvSamples.has(entry.priceId)) csvSamples.set(entry.priceId, new Set());
    csvSamples.get(entry.priceId).add(csvModel);
  }

  /* 汇总桶派生指标 */
  for (const [priceId, bucket] of matchedMap) {
    const set = csvSamples.get(priceId);
    if (set) bucket.sampleCsv = Array.from(set).join(", ");
    const tokenAll = bucket.input + bucket.cacheWrite + bucket.cacheRead + bucket.output;
    bucket.tokens = tokenAll;
    bucket.costShare = totalCost > 0 ? bucket.cost / totalCost : 0;
    bucket.avgCost = bucket.events > 0 ? bucket.cost / bucket.events : 0;
    bucket.cacheRatio = tokenAll > 0 ? bucket.cacheRead / tokenAll : 0;
    bucket.outputRatio = tokenAll > 0 ? bucket.output / tokenAll : 0;
  }
  for (const bucket of unpricedMap.values()) {
    bucket.tokens = bucketTokenAll(bucket);
  }

  const models = Array.from(matchedMap.values()).sort((a, b) => b.cost - a.cost);
  const unmatched = Array.from(unmatchedMap.values()).sort((a, b) => b.events - a.events);
  const unpriced = Array.from(unpricedMap.values()).sort((a, b) => b.events - a.events);

  /* 日期轴补齐 */
  const dayKeys = Array.from(dailyMap.keys()).sort();
  const start = dayKeys[0] || null;
  const end = dayKeys[dayKeys.length - 1] || null;
  const filledDays = eachDateInclusive(start, end).map((date) => {
    const raw = dailyMap.get(date);
    if (!raw) {
      const compositionEmpty = emptyComposition();
      return {
        date,
        cost: 0,
        firstPartyCost: 0,
        apiCost: 0,
        events: 0,
        unpricedEvents: 0,
        tokens: 0,
        composition: compositionEmpty,
        compositionRows: buildCompositionRows(compositionEmpty, 0),
        models: []
      };
    }
    const models = finalizeDayModels(raw.modelsMap, raw.cost);
    return {
      date: raw.date,
      cost: raw.cost,
      firstPartyCost: raw.firstPartyCost,
      apiCost: raw.apiCost,
      events: raw.events,
      unpricedEvents: raw.unpricedEvents,
      tokens: raw.tokens,
      composition: raw.composition,
      compositionRows: buildCompositionRows(raw.composition, raw.cost),
      models
    };
  });
  const activeDayCount = filledDays.filter((d) => d.events > 0).length || 1;

  let peakDay = { date: null, cost: 0 };
  for (const d of filledDays) {
    if (d.cost > peakDay.cost) peakDay = { date: d.date, cost: d.cost };
  }

  const topModel = models[0]
    ? { priceId: models[0].priceId, name: models[0].name, share: models[0].costShare, pool: models[0].pool }
    : { priceId: null, name: null, share: 0, pool: null };

  const firstPartyShare = totalCost > 0 ? firstPartyCost / totalCost : 0;
  const apiShare = totalCost > 0 ? apiCost / totalCost : 0;
  const cacheReadCostShare = totalCost > 0 ? composition.cacheRead / totalCost : 0;
  const maxModeCostShare = totalCost > 0 ? maxModeCost / totalCost : 0;
  const matchedEvents = exactEvents + fuzzyEvents;
  const exactMatchRate = matchedEvents > 0 ? exactEvents / matchedEvents : 0;
  const avgDailyCost = totalCost / activeDayCount;
  const avgCostPerEvent = billableEvents > 0 ? totalCost / billableEvents : 0;
  const unpricedShare = billableEvents > 0 ? unpricedEvents / billableEvents : 0;

  const compositionRows = COMPOSITION_META.map((meta) => {
    const cost = composition[meta.key];
    return {
      key: meta.key,
      tone: meta.tone,
      cost,
      share: totalCost > 0 ? cost / totalCost : 0
    };
  });
  const topComposition = compositionRows.slice().sort((a, b) => b.cost - a.cost)[0];
  const dominantPoolKey = apiCost >= firstPartyCost ? "api" : "firstParty";
  const dominantPoolShare = dominantPoolKey === "api" ? apiShare : firstPartyShare;

  /* Token 指标与 favorites */
  const totalTokens = totalInput + totalCacheWrite + totalCacheRead + totalOutput;
  const tokenTotals = {
    input: totalInput,
    cacheWrite: totalCacheWrite,
    cacheRead: totalCacheRead,
    output: totalOutput
  };
  const cacheHitRate = (totalInput + totalCacheWrite + totalCacheRead) > 0
    ? totalCacheRead / (totalInput + totalCacheWrite + totalCacheRead)
    : 0;
  const avgTokensPerEvent = billableEvents > 0 ? totalTokens / billableEvents : 0;
  const avgCostPerMillionTokens = totalTokens > 0 ? totalCost / (totalTokens / 1e6) : 0;
  for (const m of models) {
    m.tokenShare = totalTokens > 0 ? m.tokens / totalTokens : 0;
  }
  let peakTokenDay = { date: null, tokens: 0 };
  for (const d of filledDays) {
    if (d.tokens > peakTokenDay.tokens) peakTokenDay = { date: d.date, tokens: d.tokens };
  }

  const allUsageRows = Array.from(matchedMap.values())
    .concat(Array.from(unmatchedMap.values()))
    .map(toUsageModelRow);
  const favorites = {
    byCost: topModel.priceId
      ? { priceId: topModel.priceId, name: topModel.name, share: topModel.share, pool: topModel.pool }
      : { priceId: null, name: null, share: 0, pool: null },
    byEvents: topByField(allUsageRows, "events", billableEvents),
    byTokens: topByField(allUsageRows, "tokens", totalTokens),
    mismatch: false
  };
  favorites.mismatch = Boolean(
    favorites.byEvents.priceId
    && favorites.byTokens.priceId
    && favorites.byEvents.priceId !== favorites.byTokens.priceId
  );
  favorites.costTokenMismatch = Boolean(
    favorites.byCost.priceId
    && favorites.byTokens.priceId
    && favorites.byCost.priceId !== favorites.byTokens.priceId
  );

  const tokenComposition = buildTokenCompositionRows(tokenTotals, totalTokens);
  const topTokenComposition = tokenComposition.slice().sort((a, b) => b.tokens - a.tokens)[0];

  /* 输出汇总 */
  return {
    totalCost,
    firstPartyCost,
    apiCost,
    firstPartyShare,
    apiShare,
    billableEvents,
    excludedEvents,
    unmatchedEvents,
    unpricedEvents,
    unpricedTokens,
    unpricedShare,
    exactEvents,
    fuzzyEvents,
    fuzzyCost,
    exactMatchRate,
    maxModeEvents,
    maxModeCost,
    maxModeCostShare,
    dateRange: { start, end },
    avgDailyCost,
    avgCostPerEvent,
    avgCostPerMillionTokens,
    cacheReadCostShare,
    peakDay,
    topModel,
    dominantPoolKey,
    dominantPoolShare,
    topComposition,
    topTokenComposition,
    daily: filledDays,
    composition: compositionRows,
    models,
    unmatched,
    unpriced,
    totalTokens,
    avgTokensPerEvent,
    cacheHitRate,
    peakTokenDay,
    favorites,
    tokenComposition
  };
}
