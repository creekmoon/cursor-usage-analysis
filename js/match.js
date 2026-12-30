import { EFFORT_SUFFIXES, THINK_SUFFIXES } from "./pricing.js";

/**
 * 把模型名归一化为小写字母数字键
 * 供匹配索引和输入模型串使用同一口径比较
 *
 * @param {string} name 原始模型名或别名
 * @returns {string} 仅含小写字母与数字的归一化键
 */
export function normalizeKey(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * 计算去掉 cursor 前缀后的查找键
 * 用于 Cursor CSV 中带 cursor- 前缀的模型写法回退
 *
 * @param {string} key 已归一化的模型键
 * @returns {string|null} 去掉 cursor 后的键；无前缀时返回 null
 */
function cursorStrippedKey(key) {
  return key.startsWith("cursor") && key.length > 6 ? key.slice(6) : null;
}

/**
 * 去掉分段首位的 cursor 段
 * 与 normalizeKey 的 cursor 前缀处理保持同一语义
 *
 * @param {string[]} segments 按分隔符切分并转小写的模型段
 * @returns {string[]} 去掉首位 cursor 后的分段数组
 */
function segmentsWithoutCursor(segments) {
  return segments.length > 0 && segments[0] === "cursor" ? segments.slice(1) : segments;
}

/**
 * 按精确匹配键构建模型索引
 * 只登记上游 aliases（display_name 仅作展示不作键），跨 priceId 冲突直接拒绝
 *
 * @param {object[]} table 当前 catalog 的价卡条目数组
 * @returns {object} 以归一化键映射到价卡条目的索引对象
 */
export function buildPricingIndex(table) {
  /* 索引容器与登记动作 */
  const index = Object.create(null);
  function register(key, entry) {
    if (!key) return;
    const existing = index[key];
    if (!existing) {
      index[key] = entry;
      return;
    }
    if (existing.priceId === entry.priceId) return;
    throw new Error(`定价键归一化冲突：${key} 同时指向 ${existing.priceId} 与 ${entry.priceId}`);
  }

  /* 逐行登记 aliases；本地补充项的名称已包含在各自 aliases 中 */
  for (const entry of table) {
    const keys = Array.isArray(entry.aliases) ? entry.aliases : [];
    for (const alias of keys) {
      register(normalizeKey(alias), entry);
    }
  }
  return index;
}

/**
 * 将 Cursor CSV 中的模型写法匹配到价卡条目
 * 先精确别名，再按本地规则剥离 cursor 前缀与思考档位，fast 价档优先精确命中
 *
 * @param {string} csvModel 用户 usage CSV 中的 Model 字段值
 * @param {object} index 由 buildPricingIndex 构建的当前 catalog 索引
 * @returns {{entry: object|null, matchedKey: string, strength: string}} 匹配条目、命中键与强度
 */
export function matchModel(csvModel, index) {
  /* 归一化与精确命中 */
  const raw = String(csvModel || "").trim();
  const key = normalizeKey(raw);
  if (!key) {
    return { entry: null, matchedKey: "", strength: "unmatched" };
  }
  if (key === "auto" && index.auto) {
    return { entry: index.auto, matchedKey: "auto", strength: "exact" };
  }
  if (index[key]) {
    return { entry: index[key], matchedKey: key, strength: "exact" };
  }

  /* cursor 前缀剥离 */
  const strippedKey = cursorStrippedKey(key);
  if (strippedKey && index[strippedKey]) {
    return { entry: index[strippedKey], matchedKey: strippedKey, strength: "fuzzy" };
  }

  /* 先逐个剥末尾思考档位，避免把 GPT-5.1 Codex Max -high 里的 Max 型号一次剥掉 */
  const segments = raw.toLowerCase().split(/[-_./\s]+/).filter(Boolean);
  const modelSegments = segmentsWithoutCursor(segments);
  const effortSet = new Set(EFFORT_SUFFIXES);
  for (let end = modelSegments.length - 1; end >= 1 && effortSet.has(modelSegments[end]); end -= 1) {
    const candidate = normalizeKey(modelSegments.slice(0, end).join(""));
    if (candidate && index[candidate]) {
      return { entry: index[candidate], matchedKey: candidate, strength: "fuzzy" };
    }
  }

  /* 再剥掉中间的思考档位（保留 fast 价档），例如 gpt-5-high-fast → gpt-5-fast */
  const withoutEffort = modelSegments.filter((s) => !effortSet.has(s));
  if (withoutEffort.length !== modelSegments.length) {
    const candidate = normalizeKey(withoutEffort.join(""));
    if (candidate && index[candidate]) {
      return { entry: index[candidate], matchedKey: candidate, strength: "fuzzy" };
    }
  }

  /* 再逐步从末尾剥后缀（含 fast），每剥一层查一次 */
  const peelKeys = strippedKey ? [strippedKey, key] : [key];
  for (const startKey of peelKeys) {
    let current = startKey;
    let peeling = true;
    while (peeling) {
      peeling = false;
      for (const suffix of THINK_SUFFIXES) {
        if (current.length > suffix.length && current.endsWith(suffix)) {
          current = current.slice(0, -suffix.length);
          if (index[current]) {
            return { entry: index[current], matchedKey: current, strength: "fuzzy" };
          }
          peeling = true;
          break;
        }
      }
    }
  }

  /* 最后逐段截尾模糊匹配 */
  for (let drop = 1; drop < modelSegments.length; drop += 1) {
    const candidate = normalizeKey(modelSegments.slice(0, modelSegments.length - drop).join(""));
    if (candidate && index[candidate]) {
      return { entry: index[candidate], matchedKey: candidate, strength: "fuzzy" };
    }
  }
  return { entry: null, matchedKey: key, strength: "unmatched" };
}
