export const FIXTURE_HEADER = Object.freeze([
  "format_version", "card_revision", "price_id", "vendor", "product", "region", "model", "tier",
  "lifecycle", "display_name", "aliases", "input_mode", "input_usd_per_million", "output_mode",
  "output_usd_per_million", "cache_read_mode", "cache_read_usd_per_million", "cache_write_mode",
  "cache_write_usd_per_million", "long_context_above", "long_context_target_price_id", "source_url",
  "source_kind", "source_page_role", "checked_at", "valid_from", "valid_to", "note"
]);

/**
 * 构造一条满足 28 列契约的价卡行，便于按场景覆盖单字段
 * 默认生成 Cursor 全球 Standard 档，price_id 与 aliases 可按 product/vendor/region/model/tier 自动推导
 *
 * @param {object} overrides 待覆盖的列字段对象，由测试用例直接传入
 * @returns {object} 字段齐全、aliases 已规范化的价卡行对象
 */
export function makePriceRow(overrides = {}) {
  const row = {
    format_version: "1",
    card_revision: "2026-12-28.1",
    vendor: "openai",
    product: "cursor",
    region: "global",
    model: "gpt-5.6-sol",
    tier: "standard",
    lifecycle: "current",
    display_name: "",
    aliases: "",
    input_mode: "fixed",
    input_usd_per_million: "5",
    output_mode: "fixed",
    output_usd_per_million: "30",
    cache_read_mode: "fixed",
    cache_read_usd_per_million: "0.5",
    cache_write_mode: "fixed",
    cache_write_usd_per_million: "6.25",
    long_context_above: "",
    long_context_target_price_id: "",
    source_url: "https://example.com/pricing",
    source_kind: "official",
    source_page_role: "summary",
    checked_at: "2026-12-28",
    valid_from: "",
    valid_to: "",
    note: "测试夹具",
    ...overrides
  };
  row.display_name = row.display_name || row.model;
  if (Array.isArray(row.aliases)) {
    row.aliases = [...new Set(row.aliases)].sort().join("|");
  }
  if (!overrides.price_id) {
    row.price_id = `${row.product}/${row.vendor}/${row.region}/${row.model}/${row.tier}`;
  }
  if (!Object.prototype.hasOwnProperty.call(overrides, "aliases") || overrides.aliases === "") {
    row.aliases = row.model;
  }
  return row;
}

/**
 * 按公共契约序列化价卡行：aliases 排序、price_id 升序、CRLF 行尾与末尾换行
 * 仅做 CSV 转义与排序，不自动修复业务字段错误，便于测试构造非法输入
 *
 * @param {object[]} rows 完整 28 字段的价卡行数组，由 makePriceRow 生成或测试直接构造
 * @returns {string} 可直接交给解析器的 CSV 文本
 */
export function serializePriceRows(rows) {
  const sorted = [...rows].sort((a, b) => (a.price_id < b.price_id ? -1 : a.price_id > b.price_id ? 1 : 0));
  const escape = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [FIXTURE_HEADER.join(",")];
  for (const row of sorted) {
    lines.push(FIXTURE_HEADER.map((key) => escape(row[key])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

/**
 * 生成覆盖常见模型、档位、用量池和干扰行的标准测试价卡 CSV
 * 含 4 档 GPT-5.6 Sol、Opus 5/5.6、Sonnet 5.6、Sonnet 4/1M、GPT-5、GPT-5 Codex、Grok 4.5/4.6/4.7 和 Composer 2.5，另附非 Cursor 干扰行
 *
 * @param {string} revision 整表 card_revision，默认使用夹具基线修订号
 * @returns {string} 合法序列化的 CSV 文本
 */
export function buildSamplePriceCardCsv(revision = "2026-12-28.1") {
  const common = { card_revision: revision };
  const rows = [
    makePriceRow({
      ...common,
      vendor: "anthropic",
      model: "claude-opus-5",
      display_name: "Claude Opus 5",
      aliases: ["Claude Opus 5", "claude-opus-5"],
      input_usd_per_million: "5",
      output_usd_per_million: "25",
      cache_read_usd_per_million: "0.5",
      cache_write_usd_per_million: "6.25"
    }),
    makePriceRow({
      ...common,
      vendor: "anthropic",
      model: "claude-opus-5-6",
      display_name: "Claude Opus 5.6",
      aliases: ["Claude Opus 5.6", "claude-opus-5-6"],
      input_usd_per_million: "4",
      output_usd_per_million: "20",
      cache_read_usd_per_million: "0.2",
      cache_write_usd_per_million: "5"
    }),
    makePriceRow({
      ...common,
      vendor: "anthropic",
      model: "claude-sonnet-5-6",
      display_name: "Claude Sonnet 5.6",
      aliases: ["Claude Sonnet 5.6", "claude-sonnet-5-6"],
      input_usd_per_million: "2",
      output_usd_per_million: "10",
      cache_read_usd_per_million: "0.1",
      cache_write_usd_per_million: "2.5"
    }),
    makePriceRow({
      ...common,
      vendor: "anthropic",
      model: "claude-sonnet-4",
      tier: "standard",
      display_name: "Claude 4 Sonnet",
      aliases: ["Claude 4 Sonnet", "claude-sonnet-4"],
      input_usd_per_million: "3",
      output_usd_per_million: "15",
      cache_read_usd_per_million: "0.3",
      cache_write_usd_per_million: "3.75"
    }),
    makePriceRow({
      ...common,
      vendor: "anthropic",
      model: "claude-sonnet-4",
      tier: "1m-context",
      display_name: "Claude 4 Sonnet 1M",
      aliases: ["Claude 4 Sonnet 1M", "claude-4-sonnet-1m", "claude-sonnet-4-1m"],
      input_usd_per_million: "6",
      output_usd_per_million: "22.5",
      cache_read_usd_per_million: "0.6",
      cache_write_usd_per_million: "7.5"
    }),
    makePriceRow({
      ...common,
      model: "gpt-5.6-sol",
      tier: "standard",
      display_name: "GPT-5.6 Sol",
      aliases: ["GPT-5.6 Sol", "gpt-5-6-sol", "gpt-5.6-sol"],
      long_context_above: "272000",
      long_context_target_price_id: "cursor/openai/global/gpt-5.6-sol/long-context"
    }),
    makePriceRow({
      ...common,
      model: "gpt-5.6-sol",
      tier: "long-context",
      display_name: "GPT-5.6 Sol (Long Context (>272k))",
      aliases: [],
      input_usd_per_million: "10",
      output_usd_per_million: "45",
      cache_read_usd_per_million: "1",
      cache_write_usd_per_million: "12.5"
    }),
    makePriceRow({
      ...common,
      model: "gpt-5.6-sol",
      tier: "fast",
      display_name: "GPT-5.6 Sol Fast",
      aliases: ["GPT-5.6 Sol Fast", "gpt-5-6-sol-fast", "gpt-5.6-sol-fast"],
      input_usd_per_million: "10",
      output_usd_per_million: "60",
      cache_read_usd_per_million: "1",
      cache_write_usd_per_million: "12.5",
      long_context_above: "272000",
      long_context_target_price_id: "cursor/openai/global/gpt-5.6-sol/fast-long-context"
    }),
    makePriceRow({
      ...common,
      model: "gpt-5.6-sol",
      tier: "fast-long-context",
      display_name: "GPT-5.6 Sol Fast (Long Context (>272k))",
      aliases: ["gpt-5.6-sol-fast-272k"],
      input_usd_per_million: "20",
      output_usd_per_million: "90",
      cache_read_usd_per_million: "2",
      cache_write_usd_per_million: "25"
    }),
    makePriceRow({
      ...common,
      model: "gpt-5",
      display_name: "GPT-5",
      aliases: ["gpt-5"],
      input_usd_per_million: "1.25",
      output_usd_per_million: "10",
      cache_read_usd_per_million: "0.125",
      cache_write_mode: "same_as_input",
      cache_write_usd_per_million: "",
      note: "历史牌价参考 LiteLLM 第一方行 openai:gpt-5，不是第一方用量池"
    }),
    makePriceRow({
      ...common,
      vendor: "xai",
      model: "composer-2.5",
      display_name: "Composer 2.5",
      aliases: ["Composer 2.5", "composer-2-5", "composer-2.5"],
      input_usd_per_million: "0.5",
      output_usd_per_million: "2.5",
      cache_read_usd_per_million: "0.2",
      cache_write_mode: "same_as_input",
      cache_write_usd_per_million: ""
    }),
    makePriceRow({
      ...common,
      model: "gpt-5-codex",
      display_name: "GPT-5 Codex",
      aliases: ["gpt-5-codex"],
      input_usd_per_million: "1.25",
      output_usd_per_million: "10",
      cache_read_usd_per_million: "0.125",
      cache_write_mode: "same_as_input",
      cache_write_usd_per_million: "",
      note: "LiteLLM 第一方参考，非 Cursor 第一方用量池"
    }),
    makePriceRow({
      ...common,
      vendor: "xai",
      model: "grok-4.5",
      display_name: "Grok 4.5",
      aliases: ["grok-4.5"]
    }),
    makePriceRow({
      ...common,
      vendor: "xai",
      model: "grok-4.6",
      tier: "standard",
      display_name: "Grok 4.6",
      aliases: ["grok-4.6"]
    }),
    makePriceRow({
      ...common,
      vendor: "xai",
      model: "grok-4.6",
      tier: "fast",
      display_name: "Grok 4.6 Fast",
      aliases: ["grok-4.6-fast"]
    }),
    makePriceRow({
      ...common,
      vendor: "xai",
      model: "grok-4.7",
      display_name: "Grok 4.7",
      aliases: ["grok-4.7"]
    }),
    makePriceRow({
      ...common,
      product: "openai-api",
      model: "gpt-5.6-sol",
      tier: "standard",
      input_usd_per_million: "99",
      aliases: ["gpt-5.6-sol"]
    }),
    makePriceRow({
      ...common,
      product: "cursor",
      region: "us",
      model: "gpt-5.6-sol",
      tier: "standard",
      input_usd_per_million: "88",
      aliases: ["gpt-5.6-sol"]
    })
  ];
  return serializePriceRows(rows);
}
