export const EFFORT_SUFFIXES = ["xhigh", "high", "medium", "low", "max", "thinking", "minimal"];
/* fast 是价档（如 Composer/Grok Fast），不是思考档位；匹配时单独处理 */
export const THINK_SUFFIXES = [...EFFORT_SUFFIXES, "fast"];

export const REQUIRED_COLUMNS = [
  "Model",
  "Kind",
  "Input (w/ Cache Write)",
  "Input (w/o Cache Write)",
  "Cache Read",
  "Output Tokens"
];

export const COMPOSITION_META = [
  { key: "input", tone: "" },
  { key: "cacheWrite", tone: "t2" },
  { key: "cacheRead", tone: "t3" },
  { key: "output", tone: "t4" }
];

/* 上游公共 CSV 明确不收的路由伪模型与历史 SKU，按产品口径保留在消费侧 */
export const LOCAL_PRICE_SUPPLEMENTS = Object.freeze([
  Object.freeze({
    priceId: "local/auto",
    provider: "Cursor",
    name: "Auto",
    model: "auto",
    tier: "standard",
    lifecycle: "legacy",
    checkedAt: "2026-12-28",
    sourceUrl: "https://github.com/creekmoon/cursor-usage-analysis",
    input: 1.25,
    inputMode: "fixed",
    cacheWrite: null,
    cacheWriteMode: "same_as_input",
    cacheRead: 0.25,
    cacheReadMode: "fixed",
    output: 6,
    outputMode: "fixed",
    isAuto: true,
    pool: "firstParty",
    aliases: Object.freeze(["auto", "auto-smart"])
  }),
  Object.freeze({
    priceId: "local/composer-1",
    provider: "Cursor",
    name: "Composer 1",
    model: "composer-1",
    tier: "standard",
    lifecycle: "legacy",
    checkedAt: "2026-12-28",
    sourceUrl: "https://github.com/creekmoon/cursor-usage-analysis",
    input: 1.25,
    inputMode: "fixed",
    cacheWrite: null,
    cacheWriteMode: "same_as_input",
    cacheRead: 0.125,
    cacheReadMode: "fixed",
    output: 10,
    outputMode: "fixed",
    isAuto: false,
    pool: "api",
    aliases: Object.freeze(["composer-1", "Composer 1"])
  })
]);

/* Cursor 第一方/Included 用量池只按明确登记的型号族判定，不解析 note 自由文本 */
export const FIRST_PARTY_MODELS = new Set(["composer-2.5", "grok-4.5", "grok-4.6", "grok-4.7"]);

export const PROVIDER_BY_VENDOR = Object.freeze({
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  xai: "Cursor",
  deepseek: "DeepSeek",
  moonshot: "Moonshot",
  minimax: "MiniMax",
  zai: "Z.ai",
  meta: "Meta",
  amazon: "Amazon"
});

/**
 * 按当前价卡的长上下文规则计算实际计费行
 * 输入长度等于门槛仍留原档，严格大于才换到同一 catalog 的目标 priceId 行
 *
 * @param {object} entry 当前命中的价卡条目
 * @param {object} tokens 单次事件的四类 Token 数（含 input/cacheWrite/cacheRead/output）
 * @param {Map<string, object>} byPriceId 当前活动 catalog 的 priceId 索引，禁止传入其他版本
 * @returns {object} 实际计费使用的条目；未触发换档时返回原 entry
 */
export function applyLongContext(entry, tokens, byPriceId) {
  /* 规则与门槛判断 */
  const rule = entry && entry.longContext;
  if (!rule) return entry;

  /* 输入长度超门槛后按 priceId 换档 */
  const inputLength = tokens.input + tokens.cacheWrite + tokens.cacheRead;
  if (inputLength <= rule.above) return entry;
  return byPriceId.get(rule.toPriceId);
}
