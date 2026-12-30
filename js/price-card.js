import { buildPricingIndex } from "./match.js";
import {
  FIRST_PARTY_MODELS,
  LOCAL_PRICE_SUPPLEMENTS,
  PROVIDER_BY_VENDOR
} from "./pricing.js";

export const PRICE_CARD_HEADER = Object.freeze([
  "format_version", "card_revision", "price_id", "vendor", "product", "region", "model", "tier",
  "lifecycle", "display_name", "aliases", "input_mode", "input_usd_per_million", "output_mode",
  "output_usd_per_million", "cache_read_mode", "cache_read_usd_per_million", "cache_write_mode",
  "cache_write_usd_per_million", "long_context_above", "long_context_target_price_id", "source_url",
  "source_kind", "source_page_role", "checked_at", "valid_from", "valid_to", "note"
]);

export const PRICE_CARD_STORAGE_KEY = "cursor-usage.price-card.v1";
export const PRICE_CARD_RAW_URL = "https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv";
export const PRICE_CARD_SOURCE_URL = "https://github.com/creekmoon/llm-rate-card";

const PRICE_PARTS = Object.freeze(["input", "output", "cache_read", "cache_write"]);
const PRICE_MODES = new Set(["fixed", "same_as_input", "unpriced"]);
const SOURCE_KINDS = new Set(["official", "official-secondary", "historical-first-party"]);
const SOURCE_ROLES = new Set(["vendor-pricing", "model-html-table", "model-text", "summary", "reference-first-party"]);
const REVISION_PATTERN = /^(\d{4}-\d{2}-\d{2})\.([1-9]\d*)$/;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DECIMAL_PATTERN = /^(0|[1-9]\d*)(\.\d+)?$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const MAX_CSV_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 10000;

/**
 * 价卡下载、解析或校验失败时抛出的领域错误
 * code 供界面映射为本地化文案，message 仅用于控制台排障
 */
export class PriceCardError extends Error {
  /**
   * 构造带稳定错误码的价卡异常
   *
   * @param {string} code 稳定的错误分类码，如 network/timeout/sha256-mismatch
   * @param {string} message 面向控制台的排障说明
   * @param {object} details 可选附加信息，如 HTTP status 或原始 cause
   */
  constructor(code, message, details = {}) {
    super(message, details.cause ? { cause: details.cause } : undefined);
    this.name = "PriceCardError";
    this.code = code;
    if (details.status !== undefined) this.status = details.status;
  }
}

/**
 * 判断字符串是否为真实的 YYYY-MM-DD 公历日期
 * 同时用于修订号日期段和行级日期字段校验
 *
 * @param {string} value 待校验的日期文本
 * @returns {boolean} 是合法公历日期返回 true，否则 false
 */
function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * 比较两个 card_revision 的新旧顺序
 * 先比日期段，再比同日的正整数序号，不按字符串比较序号（避免 .10 小于 .2）
 *
 * @param {string} a 左侧修订号，格式 YYYY-MM-DD.n
 * @param {string} b 右侧修订号，格式 YYYY-MM-DD.n
 * @returns {number} a 较旧返回负数，相同返回 0，a 较新返回正数
 */
export function compareCardRevisions(a, b) {
  /* 格式 fast-fail */
  const matchA = REVISION_PATTERN.exec(String(a || ""));
  const matchB = REVISION_PATTERN.exec(String(b || ""));
  if (!matchA || !matchB || !isIsoDate(matchA[1]) || !isIsoDate(matchB[1])) {
    throw new PriceCardError("invalid-revision", `非法 card_revision：${a} / ${b}`);
  }

  /* 按日期与序号数值比较 */
  if (matchA[1] !== matchB[1]) return matchA[1] < matchB[1] ? -1 : 1;
  const seqA = Number(matchA[2]);
  const seqB = Number(matchB[2]);
  return seqA === seqB ? 0 : seqA < seqB ? -1 : 1;
}

/**
 * 计算文本或二进制内容的 SHA-256 十六进制摘要
 * 浏览器与 Node 22 均走 Web Crypto 标准接口
 *
 * @param {string|ArrayBuffer|Uint8Array} data 原始 CSV 文本或响应字节
 * @returns {Promise<string>} 64 位小写十六进制 SHA-256
 */
export async function sha256Hex(data) {
  /* 运行环境 fast-fail */
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new PriceCardError("crypto-unavailable", "当前环境不支持 Web Crypto SHA-256");
  }

  /* 编码并计算摘要 */
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * 按公共契约严格切分 CSV 记录
 * 拒绝 BOM、孤立 LF/CR、字段内换行、未转义引号、缺失末尾 CRLF；空行交给列数校验拦截
 *
 * @param {string} text 解码后的 CSV 全文
 * @returns {string[][]} 按行列出的原始字段二维数组（首行为表头）
 */
function readCsvRecords(text) {
  /* 文本级 fast-fail */
  if (typeof text !== "string" || text.length === 0) {
    throw new PriceCardError("csv-syntax", "价卡 CSV 为空");
  }
  if (text.charCodeAt(0) === 0xfeff) {
    throw new PriceCardError("csv-syntax", "价卡 CSV 不得包含 UTF-8 BOM");
  }
  if (!text.endsWith("\r\n")) {
    throw new PriceCardError("csv-syntax", "价卡 CSV 必须以 CRLF 换行结束");
  }

  /* 逐字符状态机切分 */
  const records = [];
  const len = text.length;
  let i = 0;
  while (i < len) {
    const fields = [];
    while (true) {
      let field = "";
      if (text[i] === '"') {
        i += 1;
        let closed = false;
        while (i < len) {
          const ch = text[i];
          if (ch === '"') {
            if (text[i + 1] === '"') {
              field += '"';
              i += 2;
            } else {
              i += 1;
              closed = true;
              break;
            }
          } else if (ch === "\r" || ch === "\n") {
            throw new PriceCardError("csv-syntax", "价卡 CSV 字段内不允许内嵌换行");
          } else {
            field += ch;
            i += 1;
          }
        }
        if (!closed) throw new PriceCardError("csv-syntax", "价卡 CSV 引号字段未闭合");
        if (i < len && text[i] !== "," && !(text[i] === "\r" && text[i + 1] === "\n")) {
          throw new PriceCardError("csv-syntax", "价卡 CSV 闭合引号后出现非法字符");
        }
      } else {
        while (i < len && text[i] !== "," && text[i] !== "\r") {
          const ch = text[i];
          if (ch === '"') throw new PriceCardError("csv-syntax", "价卡 CSV 非引号字段内出现双引号");
          if (ch === "\n") throw new PriceCardError("csv-syntax", "价卡 CSV 出现孤立 LF，必须使用 CRLF");
          field += ch;
          i += 1;
        }
        if (i < len && text[i] === "\r" && text[i + 1] !== "\n") {
          throw new PriceCardError("csv-syntax", "价卡 CSV 出现孤立 CR，必须使用 CRLF");
        }
      }
      fields.push(field);

      if (i >= len) throw new PriceCardError("csv-syntax", "价卡 CSV 记录意外中断");
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      i += 2;
      records.push(fields);
      break;
    }
  }
  return records;
}

/**
 * 校验表头、行字段与跨行引用契约并组装行对象
 * 只校验影响计费与契约正确的字段，不重复上游发布期的 30 天新鲜度限制，保证历史不可变版本长期可用
 *
 * @param {string[]} headerRow CSV 首行字段
 * @param {string[][]} bodyRows 除表头外的全部数据行字段
 * @returns {{rows: object[], cardRevision: string}} 通过校验的行对象与全表修订号
 */
function validatePriceCardRows(headerRow, bodyRows) {
  /* 表头与非空 fast-fail */
  if (headerRow.length !== PRICE_CARD_HEADER.length || !PRICE_CARD_HEADER.every((key, i) => headerRow[i] === key)) {
    throw new PriceCardError("csv-contract", "CSV 表头不符合固定 28 列契约");
  }
  if (!bodyRows.length) throw new PriceCardError("csv-contract", "价卡 CSV 没有数据行");

  /* 逐行字段与局部跨行校验 */
  const rows = [];
  const seenPriceIds = new Set();
  const seenTuples = new Set();
  const aliasOwnerByCtx = new Map();
  const modelGroups = new Map();
  let cardRevision = "";

  for (let index = 0; index < bodyRows.length; index += 1) {
    const cells = bodyRows[index];
    const line = index + 2;
    if (cells.length !== PRICE_CARD_HEADER.length) {
      throw new PriceCardError("csv-syntax", `第 ${line} 行字段数为 ${cells.length}，预期 28 列`);
    }
    const obj = {};
    for (let c = 0; c < PRICE_CARD_HEADER.length; c += 1) {
      obj[PRICE_CARD_HEADER[c]] = cells[c];
    }

    /* 修订号、行身份与排序 */
    if (obj.format_version !== "1") throw new PriceCardError("csv-contract", `第 ${line} 行 format_version 必须为 1`);
    const revMatch = REVISION_PATTERN.exec(obj.card_revision);
    if (!revMatch || !isIsoDate(revMatch[1])) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 card_revision 格式非法：${obj.card_revision}`);
    }
    if (index === 0) cardRevision = obj.card_revision;
    if (obj.card_revision !== cardRevision) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 card_revision 与首行不一致`);
    }
    const pid = obj.price_id;
    if (!pid || !/^[\x21-\x7e]+$/.test(pid) || /[ ,|]/.test(pid)) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 price_id 非法：${pid}`);
    }
    const pidParts = pid.split("/");
    if (pidParts.length < 5 || pidParts.some((s) => !s)) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 price_id 分段不足：${pid}`);
    }
    if (pidParts[0] !== obj.product || pidParts[1] !== obj.vendor || pidParts[2] !== obj.region) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 price_id 前缀与 product/vendor/region 不一致`);
    }
    if (seenPriceIds.has(pid)) throw new PriceCardError("csv-contract", `price_id 重复：${pid}`);
    if (rows.length > 0 && rows[rows.length - 1].price_id > pid) {
      throw new PriceCardError("csv-contract", `price_id 未按升序排列：${pid}`);
    }
    seenPriceIds.add(pid);

    /* 命名、档位与生命周期 */
    if (!SLUG_PATTERN.test(obj.vendor) || !SLUG_PATTERN.test(obj.product) || !SLUG_PATTERN.test(obj.region) || !SLUG_PATTERN.test(obj.tier)) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 vendor/product/region/tier 不是合法小写 slug`);
    }
    if (!MODEL_PATTERN.test(obj.model)) throw new PriceCardError("csv-contract", `第 ${line} 行 model 非法：${obj.model}`);
    const tupleKey = `${obj.product}|${obj.region}|${obj.model.toLowerCase()}|${obj.tier}`;
    if (seenTuples.has(tupleKey)) throw new PriceCardError("csv-contract", `同一型号档位重复：${tupleKey}`);
    seenTuples.add(tupleKey);
    if (obj.lifecycle !== "current" && obj.lifecycle !== "legacy") {
      throw new PriceCardError("csv-contract", `第 ${line} 行 lifecycle 非法：${obj.lifecycle}`);
    }
    if (obj.display_name !== obj.display_name.trim()) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 display_name 含首尾空白`);
    }

    /* aliases 格式、唯一归属与裸 model 归属 */
    const aliasList = obj.aliases === "" ? [] : obj.aliases.split("|");
    const lowerAliases = new Set();
    for (const alias of aliasList) {
      const lower = alias.trim().toLowerCase();
      if (!alias || alias !== alias.trim() || lowerAliases.has(lower)) {
        throw new PriceCardError("csv-contract", `第 ${line} 行 aliases 含空白项或重复项`);
      }
      lowerAliases.add(lower);
      const ctxKey = `${obj.product}|${obj.region}|${lower}`;
      const owner = aliasOwnerByCtx.get(ctxKey);
      if (owner && owner !== pid) throw new PriceCardError("csv-contract", `匹配键 ${alias} 跨行冲突：${owner} 与 ${pid}`);
      aliasOwnerByCtx.set(ctxKey, pid);
    }
    if ([...aliasList].sort().join("|") !== aliasList.join("|")) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 aliases 未按代码点升序排列`);
    }
    const groupKey = `${obj.product}|${obj.region}|${obj.model.toLowerCase()}`;
    if (!modelGroups.has(groupKey)) modelGroups.set(groupKey, { bareOwners: [], model: obj.model });
    if (lowerAliases.has(obj.model.toLowerCase())) modelGroups.get(groupKey).bareOwners.push(pid);

    /* 四类价格模式与数值 */
    for (const part of PRICE_PARTS) {
      const mode = obj[`${part}_mode`];
      const rawValue = obj[`${part}_usd_per_million`];
      if (!PRICE_MODES.has(mode)) throw new PriceCardError("csv-contract", `第 ${line} 行 ${part}_mode 非法：${mode}`);
      if (part === "input" && mode === "same_as_input") {
        throw new PriceCardError("csv-contract", `第 ${line} 行 input_mode 不能为 same_as_input`);
      }
      if (mode === "fixed") {
        if (!DECIMAL_PATTERN.test(rawValue) || !Number.isFinite(Number(rawValue))) {
          throw new PriceCardError("csv-contract", `第 ${line} 行 ${part} fixed 数值非法：${rawValue}`);
        }
      } else if (rawValue !== "") {
        throw new PriceCardError("csv-contract", `第 ${line} 行 ${part} 非 fixed 模式时数值列必须留空`);
      }
    }

    /* 长上下文与证据日期字段 */
    const hasAbove = obj.long_context_above !== "";
    const hasTarget = obj.long_context_target_price_id !== "";
    if (hasAbove !== hasTarget) throw new PriceCardError("csv-contract", `第 ${line} 行长上下文门槛与目标必须同时填写`);
    if (hasAbove && (!/^[1-9]\d*$/.test(obj.long_context_above) || !Number.isSafeInteger(Number(obj.long_context_above)))) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 long_context_above 不是正整数`);
    }
    let urlOk = false;
    try {
      const url = new URL(obj.source_url);
      urlOk = url.protocol === "https:" && Boolean(url.hostname) && !/\s/.test(obj.source_url);
    } catch {
      urlOk = false;
    }
    if (!urlOk) throw new PriceCardError("csv-contract", `第 ${line} 行 source_url 必须是 https 地址`);
    if (!SOURCE_KINDS.has(obj.source_kind) || !SOURCE_ROLES.has(obj.source_page_role)) {
      throw new PriceCardError("csv-contract", `第 ${line} 行来源类别或页面角色非法`);
    }
    if (!isIsoDate(obj.checked_at)) throw new PriceCardError("csv-contract", `第 ${line} 行 checked_at 不是合法日期`);
    for (const field of ["valid_from", "valid_to"]) {
      if (obj[field] !== "" && !isIsoDate(obj[field])) throw new PriceCardError("csv-contract", `第 ${line} 行 ${field} 不是合法日期`);
    }
    if (obj.valid_from && obj.valid_to && obj.valid_to < obj.valid_from) {
      throw new PriceCardError("csv-contract", `第 ${line} 行 valid_to 早于 valid_from`);
    }
    rows.push(obj);
  }

  /* 跨行引用、遮蔽与消费产品覆盖校验 */
  const byPriceId = new Map(rows.map((row) => [row.price_id, row]));
  const modelsByCtx = new Map();
  for (const row of rows) {
    const ctxKey = `${row.product}|${row.region}`;
    if (!modelsByCtx.has(ctxKey)) modelsByCtx.set(ctxKey, new Set());
    modelsByCtx.get(ctxKey).add(row.model.toLowerCase());
  }
  for (const row of rows) {
    const knownModels = modelsByCtx.get(`${row.product}|${row.region}`);
    for (const alias of (row.aliases ? row.aliases.split("|") : [])) {
      const lower = alias.toLowerCase();
      if (lower !== row.model.toLowerCase() && knownModels.has(lower)) {
        throw new PriceCardError("csv-contract", `匹配键 ${alias} 遮蔽了另一型号的规范 model`);
      }
    }
  }
  for (const [groupKey, group] of modelGroups) {
    if (group.bareOwners.length !== 1) {
      throw new PriceCardError("csv-contract", `型号组 ${groupKey} 必须恰好一行在 aliases 中包含裸 model`);
    }
  }
  for (const row of rows) {
    if (!row.long_context_target_price_id) continue;
    const target = byPriceId.get(row.long_context_target_price_id);
    if (!target) throw new PriceCardError("csv-contract", `长上下文目标不存在：${row.long_context_target_price_id}`);
    if (target.product !== row.product || target.region !== row.region || target.model !== row.model) {
      throw new PriceCardError("csv-contract", `长上下文目标与基础行的 product/region/model 不一致：${row.price_id}`);
    }
    if (target.long_context_above || target.long_context_target_price_id) {
      throw new PriceCardError("csv-contract", `长上下文目标行不得再挂换档规则：${target.price_id}`);
    }
  }
  if (!rows.some((row) => row.product === "cursor" && row.region === "global")) {
    throw new PriceCardError("csv-contract", "价卡中缺少 product=cursor 全球价格行");
  }
  return { rows, cardRevision };
}

/**
 * 严格解析公共价卡 CSV 并完成固定 28 列契约校验
 * 解析与校验都失败时不返回任何半成品数据
 *
 * @param {string} text UTF-8 解码后的 CSV 全文（无 BOM、CRLF）
 * @returns {{rows: object[], cardRevision: string}} 全部数据行与统一 card_revision
 */
export function parsePriceCardCsv(text) {
  const records = readCsvRecords(text);
  return validatePriceCardRows(records[0], records.slice(1));
}

/**
 * 读取某一价格分项在 fixed 模式下的数值
 * 非 fixed 模式返回 null，具体语义由对应的 *_mode 字段决定
 *
 * @param {object} row 已通过契约校验的 CSV 行对象
 * @param {string} part 下划线命名的价格分项，如 input、cache_write
 * @returns {number|null} fixed 单价数值，或非 fixed 时的 null
 */
function readFixedPrice(row, part) {
  return row[`${part}_mode`] === "fixed" ? Number(row[`${part}_usd_per_million`]) : null;
}

/**
 * 从已校验行构建 Cursor 消费侧的统一价卡目录
 * 合并本地 Auto/Composer 1 补充与用量池规则，建立 priceId 和长上下文索引，不做跨版本查找
 *
 * @param {object[]} rows 由 parsePriceCardCsv 返回的全部 CSV 行对象
 * @param {object} metadata 可选来源信息（含 downloadedAt/sha256），来自本次下载或本地缓存快照，缺省为空对象
 * @returns {object} 可直接供 aggregate 和 matchModel 使用的 PriceCatalog
 */
export function buildPriceCatalog(rows, metadata = {}) {
  /* 入参校验与默认值兜底 */
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new PriceCardError("csv-contract", "构建价卡目录需要非空行数组");
  }
  metadata = metadata || {};

  /* 行适配与本地补充合并 */
  const cardRevision = rows[0].card_revision;
  const cursorRows = rows.filter((row) => row.product === "cursor" && row.region === "global");
  const remoteEntries = cursorRows
    .map((row) => ({
      priceId: row.price_id,
      provider: PROVIDER_BY_VENDOR[row.vendor] || row.vendor,
      name: row.display_name || row.model,
      model: row.model,
      tier: row.tier,
      lifecycle: row.lifecycle,
      checkedAt: row.checked_at,
      sourceUrl: row.source_url,
      input: readFixedPrice(row, "input"),
      inputMode: row.input_mode,
      output: readFixedPrice(row, "output"),
      outputMode: row.output_mode,
      cacheRead: readFixedPrice(row, "cache_read"),
      cacheReadMode: row.cache_read_mode,
      cacheWrite: readFixedPrice(row, "cache_write"),
      cacheWriteMode: row.cache_write_mode,
      isAuto: false,
      pool: FIRST_PARTY_MODELS.has(row.model.toLowerCase()) ? "firstParty" : "api",
      aliases: row.aliases ? row.aliases.split("|") : [],
      longContext: row.long_context_above
        ? { above: Number(row.long_context_above), toPriceId: row.long_context_target_price_id }
        : undefined
    }));
  const entries = [...remoteEntries, ...LOCAL_PRICE_SUPPLEMENTS.map((item) => ({ ...item, aliases: [...item.aliases] }))];

  /* 2026-12-29 索引、长上下文目标自洽与冲突校验：直调构建也必须在建目录阶段拒绝坏引用 */
  const byPriceId = new Map(entries.map((entry) => [entry.priceId, entry]));
  if (byPriceId.size !== entries.length) throw new PriceCardError("csv-contract", "catalog 存在重复 priceId");
  const rawByPriceId = new Map(rows.map((row) => [row.price_id, row]));
  for (const row of cursorRows) {
    if (!row.long_context_target_price_id) continue;
    const target = byPriceId.get(row.long_context_target_price_id);
    if (!target) throw new PriceCardError("csv-contract", `长上下文目标不在当前目录中：${row.long_context_target_price_id}`);
    if (target.longContext) throw new PriceCardError("csv-contract", `长上下文目标行不得再挂换档规则：${target.priceId}`);
    const targetRow = rawByPriceId.get(row.long_context_target_price_id);
    if (!targetRow || targetRow.product !== row.product || targetRow.region !== row.region || targetRow.model !== row.model) {
      throw new PriceCardError("csv-contract", `长上下文目标与基础行的 product/region/model 不一致：${row.price_id}`);
    }
    if (!Number.isSafeInteger(Number(row.long_context_above)) || Number(row.long_context_above) <= 0) {
      throw new PriceCardError("csv-contract", `长上下文门槛必须为正整数：${row.price_id}`);
    }
  }
  let index;
  try {
    index = buildPricingIndex(entries);
  } catch (error) {
    throw new PriceCardError("alias-conflict", error.message || "匹配键归一化冲突", { cause: error });
  }
  if (!remoteEntries.length) throw new PriceCardError("csv-contract", "catalog 没有 Cursor 全球价格行");

  /* 组装不可变目录 */
  return {
    entries,
    index,
    byPriceId,
    cardRevision,
    downloadedAt: metadata.downloadedAt || "",
    sha256: metadata.sha256 || ""
  };
}

/**
 * 从上游 main 分支固定 raw 地址下载公共价卡 CSV 并构建目录
 * <p>
 * 只向 raw.githubusercontent.com 发一次 GET 请求，不访问 GitHub API，接受 CDN 分钟级缓存延迟。
 * 全程共用一个单请求超时计时器；SHA-256 由本地字节自算供缓存回读自校验，BOM 保留后由 CSV 解析器统一拒绝。
 *
 * @param {object} options 调用配置，可传 fetchImpl（测试注入的 fetch 函数）、timeoutMs（单请求超时毫秒，默认 10000）和 now（返回 ISO 时间的时钟函数）
 * @returns {Promise<{snapshot: object, catalog: object}>} 完整可持久化快照（schemaVersion/cardRevision/downloadedAt/sha256/csvText）与对应内存目录
 */
export async function fetchRawPriceCard({ fetchImpl, timeoutMs, now } = {}) {
  /* 依赖与超时准备 */
  const request = fetchImpl ? (url, init) => fetchImpl(url, init) : (url, init) => globalThis.fetch(url, init);
  const clock = typeof now === "function" ? now : () => new Date().toISOString();
  const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);

  try {
    /* 下载固定 raw CSV 并核对字节大小 */
    const response = await request(PRICE_CARD_RAW_URL, {
      method: "GET",
      cache: "no-cache",
      credentials: "omit",
      signal: controller.signal
    });
    if (!response || !response.ok) {
      const status = response ? response.status : 0;
      const code = status === 403 || status === 429 ? "rate-limited" : "http-error";
      throw new PriceCardError(code, `下载上游 CSV 失败，HTTP ${status}`, { status });
    }
    const declaredLength = Number(response.headers && response.headers.get ? response.headers.get("content-length") : 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_CSV_BYTES) {
      throw new PriceCardError("csv-too-large", `CSV 声明大小超过 ${MAX_CSV_BYTES} 字节`);
    }
    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_CSV_BYTES) {
      throw new PriceCardError("csv-too-large", "CSV 内容为空或超过大小上限");
    }

    /* 解码解析、哈希自算与目录快照构建 */
    const sha256 = await sha256Hex(buffer);
    let csvText;
    try {
      csvText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
    } catch (error) {
      throw new PriceCardError("csv-syntax", "CSV 不是合法 UTF-8 文本", { cause: error });
    }
    const { rows, cardRevision } = parsePriceCardCsv(csvText);
    const downloadedAt = clock();
    if (typeof downloadedAt !== "string" || !downloadedAt || Number.isNaN(Date.parse(downloadedAt))) {
      throw new PriceCardError("meta-invalid", `下载完成时间不是合法时间字符串：${downloadedAt}`);
    }
    const catalog = buildPriceCatalog(rows, { downloadedAt, sha256 });
    const snapshot = { schemaVersion: 1, cardRevision, downloadedAt, sha256, csvText };
    return { snapshot, catalog };
  } catch (error) {
    if (error instanceof PriceCardError) throw error;
    if (error && error.name === "AbortError") throw new PriceCardError("timeout", "获取价卡超时", { cause: error });
    throw new PriceCardError("network", error && error.message ? error.message : "网络请求失败", { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 将已通过校验的价卡快照序列化为可写入 localStorage 的 JSON
 * 仅接受 schemaVersion=1 且带 csvText 的完整快照
 *
 * @param {object} snapshot 由 fetchRawPriceCard 或 decodePriceCardSnapshot 产出的完整快照
 * @returns {string} JSON 字符串
 */
export function encodePriceCardSnapshot(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 1 || typeof snapshot.csvText !== "string") {
    throw new PriceCardError("cache-corrupt", "不能序列化非法的价卡快照");
  }
  return JSON.stringify(snapshot);
}

/**
 * 解析并完整校验 localStorage 中的价卡快照
 * 重新核对 SHA-256、CSV 契约与 card_revision 一致性并白名单重建规范字段；自动剥离旧版缓存多出的 release 字段
 *
 * @param {string} raw localStorage 中读取的原始 JSON 字符串
 * @returns {Promise<object>} 校验通过的规范快照对象（schemaVersion/cardRevision/downloadedAt/sha256/csvText），可直接传给 buildPriceCatalog
 */
export async function decodePriceCardSnapshot(raw) {
  /* JSON 结构与元数据 fast-fail */
  let parsed;
  try {
    parsed = typeof raw === "string" && raw ? JSON.parse(raw) : null;
  } catch (error) {
    throw new PriceCardError("cache-corrupt", "缓存快照不是合法 JSON", { cause: error });
  }
  if (!parsed || typeof parsed !== "object" || parsed.schemaVersion !== 1 || typeof parsed.csvText !== "string") {
    throw new PriceCardError("cache-corrupt", "缓存快照缺少必要字段");
  }
  if (typeof parsed.sha256 !== "string" || !SHA256_PATTERN.test(parsed.sha256)) {
    throw new PriceCardError("cache-corrupt", "缓存快照缺少合法 SHA256");
  }
  if (typeof parsed.downloadedAt !== "string" || !parsed.downloadedAt || Number.isNaN(Date.parse(parsed.downloadedAt))) {
    throw new PriceCardError("cache-corrupt", "缓存快照缺少合法下载时间");
  }

  /* 内容摘要与契约复核 */
  const actualSha = await sha256Hex(parsed.csvText);
  if (actualSha.toLowerCase() !== parsed.sha256.toLowerCase()) {
    throw new PriceCardError("cache-corrupt", "缓存快照的 SHA256 与内容不符");
  }
  const { cardRevision } = parsePriceCardCsv(parsed.csvText);
  if (parsed.cardRevision !== cardRevision) {
    throw new PriceCardError("cache-corrupt", "缓存快照的 revision 与 CSV 内容不一致");
  }

  /* 仅保留白名单字段（剥离旧缓存多余的 release 字段） */
  return {
    schemaVersion: 1,
    cardRevision,
    downloadedAt: parsed.downloadedAt,
    sha256: actualSha,
    csvText: parsed.csvText
  };
}
