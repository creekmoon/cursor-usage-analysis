import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as pricingModule from "../js/pricing.js";
import {
  PRICE_CARD_HEADER,
  PRICE_CARD_RAW_URL,
  PriceCardError,
  buildPriceCatalog,
  compareCardRevisions,
  decodePriceCardSnapshot,
  encodePriceCardSnapshot,
  fetchRawPriceCard,
  parsePriceCardCsv,
  sha256Hex
} from "../js/price-card.js";
import { matchModel, normalizeKey } from "../js/match.js";
import { aggregate, calcCostParts, hasUnresolvedPricedTokens, summarizeTokenUsage } from "../js/aggregate.js";
import { buildSamplePriceCardCsv, makePriceRow, serializePriceRows } from "./helpers/price-card-fixture.mjs";

/**
 * 用 Node 原生 crypto 独立计算 CSV 的 SHA-256，避免测试与被测代码共用同一摘要函数造成循环验证
 *
 * @param {string|Uint8Array} data CSV 文本或原始字节
 * @returns {string} 小写十六进制 SHA-256
 */
function nodeSha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * 构造标准夹具的 PriceCatalog
 *
 * @param {string} revision 可选修订号
 * @returns {object} 可直接传给 matchModel/aggregate 的 catalog
 */
function sampleCatalog(revision = "2026-12-28.1") {
  const text = buildSamplePriceCardCsv(revision);
  const { rows } = parsePriceCardCsv(text);
  return buildPriceCatalog(rows, {
    sha256: nodeSha256(text),
    downloadedAt: "2026-12-29T08:00:00.000Z"
  });
}

/**
 * 构造一条 usage CSV 记录
 *
 * @param {string} model 模型名
 * @param {object} tokens 四类 Token 数量
 * @returns {object} 符合 REQUIRED_COLUMNS 的记录
 */
function usageRow(model, tokens = {}) {
  return {
    Model: model,
    Kind: "Included",
    Date: "2026-12-28T12:00:00",
    "Input (w/ Cache Write)": String(tokens.cacheWrite ?? 0),
    "Input (w/o Cache Write)": String(tokens.input ?? 0),
    "Cache Read": String(tokens.cacheRead ?? 0),
    "Output Tokens": String(tokens.output ?? 0),
    "Max Mode": "No"
  };
}

test("固定 28 列表头逐字节符合契约，完整静态 PRICING_TABLE 已移除", () => {
  assert.equal(
    PRICE_CARD_HEADER.join(","),
    "format_version,card_revision,price_id,vendor,product,region,model,tier,lifecycle,display_name,aliases,input_mode,input_usd_per_million,output_mode,output_usd_per_million,cache_read_mode,cache_read_usd_per_million,cache_write_mode,cache_write_usd_per_million,long_context_above,long_context_target_price_id,source_url,source_kind,source_page_role,checked_at,valid_from,valid_to,note"
  );
  assert.equal(pricingModule.PRICING_TABLE, undefined);
  assert.equal(pricingModule.LOCAL_PRICE_SUPPLEMENTS.length, 2);
});

test("严格解析拒绝 BOM、孤立 LF、缺少末尾 CRLF、未闭合引号、字段内换行、列数与重复表头", () => {
  const good = buildSamplePriceCardCsv();
  assert.equal(parsePriceCardCsv(good).rows.length > 10, true);
  const badInputs = [
    "\ufeff" + good,
    good.replace(/\r\n/g, "\n"),
    good.slice(0, -2),
    good.replace("测试夹具", "\"未闭合"),
    good.replace("测试夹具", "\"换\n行\""),
    good.replace("\r\n", "\r\na,b\r\n", 1),
    good + "\r\n"
  ];
  for (const bad of badInputs) {
    assert.throws(() => parsePriceCardCsv(bad), PriceCardError, `应当拒绝非法 CSV`);
  }
});

test("契约校验拒绝 revision 不一致、重复 price_id、未排序、非升序 revision、非法 fixed 与裸 model 多归属", () => {
  const base = buildSamplePriceCardCsv();
  assert.throws(() => parsePriceCardCsv(base.replaceAll("2026-12-28.1", "2026-12-28.0")), /card_revision/);

  const dup = [makePriceRow(), makePriceRow()];
  assert.throws(() => parsePriceCardCsv(serializePriceRows(dup)), /price_id 重复/);

  const unsortedManual = serializePriceRows([
    makePriceRow({ model: "z-model", price_id: "cursor/openai/global/z-model/standard" }),
    makePriceRow({ model: "a-model", price_id: "cursor/openai/global/a-model/standard" })
  ]).split("\r\n");
  const manualHeader = unsortedManual[0];
  const manualRows = [unsortedManual[2], unsortedManual[1]].join("\r\n") + "\r\n";
  assert.throws(() => parsePriceCardCsv(manualHeader + "\r\n" + manualRows), /未按升序/);

  assert.throws(() => parsePriceCardCsv(serializePriceRows([
    makePriceRow({ input_mode: "fixed", input_usd_per_million: "-1" })
  ])), /fixed 数值非法/);
  assert.throws(() => parsePriceCardCsv(serializePriceRows([
    makePriceRow({ cache_write_mode: "unpriced", cache_write_usd_per_million: "0.2" })
  ])), /必须留空/);
  assert.throws(() => parsePriceCardCsv(serializePriceRows([
    makePriceRow({ tier: "standard", aliases: ["custom-alias"] }),
    makePriceRow({ tier: "fast", aliases: ["fast-custom"] })
  ])), /裸 model/);
});

test("catalog 只取 cursor/global，model 多档不合并，display_name 不作身份键，归一化冲突拒绝", () => {
  const catalog = sampleCatalog();
  assert.equal(catalog.cardRevision, "2026-12-28.1");
  assert.equal(catalog.entries.some((e) => e.input === 99 || e.input === 88), false, "非 cursor/global 干扰行不得进入");
  const solRows = catalog.entries.filter((e) => e.model === "gpt-5.6-sol");
  assert.equal(solRows.length, 4, "standard/fast/long-context/fast-long-context 应各自独立");

  const custom = [
    makePriceRow({ model: "foo-model", display_name: "展示专用标签", aliases: ["foo-model", "real-slug"] }),
    makePriceRow({ model: "other-model", display_name: "Other", aliases: ["other-model", "other-slug"], input_usd_per_million: "2" })
  ];
  const parsed = parsePriceCardCsv(serializePriceRows(custom));
  const catalog2 = buildPriceCatalog(parsed.rows, {});
  assert.equal(catalog2.index[normalizeKey("展示专用标签")], undefined);
  assert.equal(matchModel("real-slug", catalog2.index).entry.name, "展示专用标签");

  assert.throws(() => buildPriceCatalog(parsePriceCardCsv(serializePriceRows([
    makePriceRow({ model: "foo-a", aliases: ["foo-a", "foo-bar"] }),
    makePriceRow({ model: "foo-b", aliases: ["foo-b", "foo.bar"] })
  ])).rows, {}), (err) => err instanceof PriceCardError && err.code === "alias-conflict");
});

test("本地匹配规则覆盖新版模型、思考后缀、1M SKU、Fast 优先与 cursor 前缀", () => {
  const catalog = sampleCatalog();
  assert.equal(matchModel("claude-opus-5-6", catalog.index).entry.input, 4);
  assert.equal(matchModel("claude-sonnet-5-6-high", catalog.index).entry.input, 2);
  assert.equal(matchModel("claude-sonnet-4-1m", catalog.index).entry.input, 6);
  assert.equal(matchModel("gpt-5.6-sol-fast", catalog.index).entry.output, 60);
  assert.equal(matchModel("gpt-5.6-sol-fast-high", catalog.index).entry.output, 60);
  assert.equal(matchModel("cursor-gpt-5.6-sol", catalog.index).entry.input, 5);
  assert.equal(matchModel("gpt-5.6-sol", catalog.index).strength, "exact");
});

test("Auto、auto-smart、cursor-auto、Composer 1 与用量池本地规则保留且不被 note 干扰", () => {
  const catalog = sampleCatalog();
  for (const name of ["Auto", "auto", "auto-smart", "cursor-auto"]) {
    const m = matchModel(name, catalog.index);
    assert.equal(m.entry.priceId, "local/auto", `${name} 应命中本地 Auto`);
    assert.equal(m.entry.pool, "firstParty");
  }
  assert.equal(matchModel("Composer 1", catalog.index).entry.priceId, "local/composer-1");
  assert.equal(matchModel("composer-1", catalog.index).entry.pool, "api");
  assert.equal(matchModel("composer-2.5", catalog.index).entry.pool, "firstParty");
  assert.equal(matchModel("gpt-5", catalog.index).entry.pool, "api", "note 含第一方字样也不能把 GPT-5 划进第一方池");
  for (const name of ["grok-4.5", "grok-4.6", "grok-4.6-fast", "grok-4.7"]) {
    const m = matchModel(name, catalog.index);
    assert.equal(m.entry.pool, "firstParty", `${name} 应归第一方池`);
    assert.equal(m.entry.provider, "Cursor", `${name} 应沿用 Cursor 提供商标签`);
  }
  assert.equal(matchModel("gpt-5-codex", catalog.index).entry.pool, "api", "GPT-5 Codex 不被 note 第一方字样误判");
});

test("长上下文按 priceId 换档：等于门槛不换、多 1 换、缓存计入、输出不计入", () => {
  const catalog = sampleCatalog();
  const equal = aggregate([usageRow("gpt-5.6-sol", { input: 272000 })], catalog);
  assert.equal(equal.models[0].price.tier, "standard");
  assert.ok(Math.abs(equal.models[0].cost - 272000 / 1e6 * 5) < 1e-12);

  const aboveOne = aggregate([usageRow("gpt-5.6-sol", { input: 272001 })], catalog);
  assert.equal(aboveOne.models[0].price.priceId, "cursor/openai/global/gpt-5.6-sol/long-context");
  assert.ok(Math.abs(aboveOne.models[0].cost - 272001 / 1e6 * 10) < 1e-12);

  const cacheDriven = aggregate([usageRow("gpt-5.6-sol", { input: 100000, cacheWrite: 90000, cacheRead: 90000 })], catalog);
  assert.equal(cacheDriven.models[0].price.priceId, "cursor/openai/global/gpt-5.6-sol/long-context");

  const outputOnly = aggregate([usageRow("gpt-5.6-sol", { input: 100, output: 500000 })], catalog);
  assert.equal(outputOnly.models[0].price.tier, "standard");

  const fastLong = aggregate([usageRow("gpt-5.6-sol-fast", { input: 300000 })], catalog);
  assert.equal(fastLong.models[0].price.priceId, "cursor/openai/global/gpt-5.6-sol/fast-long-context");
});

test("费用金样：GPT-5.6 Sol、长上下文、Auto 与 Composer 2.5 same_as_input", () => {
  const catalog = sampleCatalog();
  const unitTokens = { input: 1e6, cacheWrite: 1e6, cacheRead: 1e6, output: 1e6 };
  const solBase = matchModel("gpt-5.6-sol", catalog.index).entry;
  assert.ok(Math.abs(calcCostParts(unitTokens, solBase).total - 41.75) < 1e-12, "基础档四类各 1M 应为 41.75");

  const solLongAggregate = aggregate([usageRow("gpt-5.6-sol", unitTokens)], catalog);
  assert.equal(solLongAggregate.models[0].price.tier, "long-context");
  assert.ok(Math.abs(solLongAggregate.models[0].cost - 68.5) < 1e-12, "四类各 1M 触发长上下文后应为 68.50");

  const auto = aggregate([usageRow("auto", unitTokens)], catalog);
  assert.ok(Math.abs(auto.models[0].cost - 8.75) < 1e-12);
  const autoParts = calcCostParts(unitTokens, matchModel("auto", catalog.index).entry);
  assert.ok(Math.abs(autoParts.input - 2.5) < 1e-12, "Auto Input 与 Cache Write 合并按输入价计为 2.5");
  assert.equal(autoParts.cacheWrite, 0, "Auto Cache Write 不单独重复计费");
  assert.ok(Math.abs(autoParts.cacheRead - 0.25) < 1e-12);
  assert.ok(Math.abs(autoParts.output - 6) < 1e-12);

  const cw = aggregate([usageRow("composer-2.5", { input: 1e6, cacheWrite: 1e6 })], catalog);
  assert.equal(cw.firstPartyCost, cw.totalCost);
  assert.ok(Math.abs(cw.models[0].cost - (0.5 + 0.5)) < 1e-12);
});

test("价格模式 fixed=0、same_as_input、unpriced 严格区分且未定价不显示为 $0", () => {
  const rows = [
    makePriceRow({ model: "free-model", input_usd_per_million: "0", output_usd_per_million: "0", cache_read_usd_per_million: "0", cache_write_usd_per_million: "0" }),
    makePriceRow({ model: "unpriced-cw", cache_write_mode: "unpriced", cache_write_usd_per_million: "", input_usd_per_million: "2", output_usd_per_million: "4" })
  ];
  const parsed = parsePriceCardCsv(serializePriceRows(rows));
  const catalog = buildPriceCatalog(parsed.rows, {});
  const result = aggregate([
    usageRow("free-model", { input: 1e6, cacheWrite: 1e6 }),
    usageRow("unpriced-cw", { input: 1e6, output: 1e6, cacheWrite: 0 }),
    usageRow("unpriced-cw", { input: 1e6, output: 1e6, cacheWrite: 5000 })
  ], catalog);
  assert.equal(result.models.length, 2, "免费模型和可定价部分都应进入 models");
  assert.equal(result.models.find((m) => m.priceId === "cursor/openai/global/free-model/standard").cost, 0);
  assert.equal(result.unpricedEvents, 1);
  assert.equal(result.unpricedTokens, 2005e3);
  assert.equal(result.unpriced.length, 1);
  assert.equal(result.unmatchedEvents, 0);
  assert.ok(Math.abs(result.totalCost - 6) < 1e-12, "未定价那 5000 cacheWrite 不得按 input 价混入总费用");

  const unpricedEntry = matchModel("unpriced-cw", catalog.index).entry;
  assert.equal(hasUnresolvedPricedTokens(unpricedEntry, { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 }), false);
  assert.equal(hasUnresolvedPricedTokens(unpricedEntry, { input: 1, cacheWrite: 1, cacheRead: 0, output: 1 }), true);
  const legacyPlain = { input: 2, cacheWrite: null, inputMode: "fixed", cacheWriteMode: "same_as_input", cacheRead: 0.1, cacheReadMode: "fixed", output: 4, outputMode: "fixed" };
  assert.deepEqual(calcCostParts({ input: 0, cacheWrite: 1e6, cacheRead: 0, output: 0 }, legacyPlain).total, 2);
});

test("aggregate 拒绝空 catalog，summarizeTokenUsage 独立提供纯 Token 汇总", () => {
  assert.throws(() => aggregate([usageRow("gpt-5.6-sol")], null), /PriceCatalog/);
  const records = [usageRow("gpt-5.6-sol", { input: 100, cacheWrite: 50, cacheRead: 20, output: 10 }), { ...usageRow("x"), Kind: "Errored" }];
  const summary = summarizeTokenUsage(records);
  assert.deepEqual(summary, { billableEvents: 1, excludedEvents: 1, input: 100, cacheWrite: 50, cacheRead: 20, output: 10, totalTokens: 180 });
});

test("compareCardRevisions 正确处理同日序号进位", () => {
  assert.ok(compareCardRevisions("2026-12-28.10", "2026-12-28.2") > 0);
  assert.ok(compareCardRevisions("2026-12-28.1", "2026-12-29.1") < 0);
  assert.equal(compareCardRevisions("2026-12-28.1", "2026-12-28.1"), 0);
});

test("fetchRawPriceCard 只请求固定 raw main CSV 且返回自洽快照与目录", async () => {
  const csv = buildSamplePriceCardCsv("2026-12-28.1");
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(Buffer.from(csv, "utf8"), { status: 200 });
  };
  const { snapshot, catalog } = await fetchRawPriceCard({ fetchImpl });
  assert.equal(PRICE_CARD_RAW_URL, "https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv");
  assert.equal(calls.length, 1, "一次下载只允许发起一个 HTTP 请求");
  assert.equal(calls[0].url, PRICE_CARD_RAW_URL);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.cache, "no-cache");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.headers, undefined, "不携带自定义 headers 以保持 CORS 简单请求");
  assert.equal(calls.some((c) => String(c.url).includes("api.github.com") || String(c.url).includes("releases")), false);
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.cardRevision, "2026-12-28.1");
  assert.equal(snapshot.sha256, nodeSha256(csv));
  assert.equal(Number.isNaN(Date.parse(snapshot.downloadedAt)), false, "downloadedAt 必须是合法时间字符串");
  assert.equal(snapshot.csvText, csv);
  assert.equal("release" in snapshot, false, "纯 raw 快照不得伪造 release 字段");
  assert.equal("release" in catalog, false, "纯 raw 目录不得伪造 release 字段");
  assert.equal(catalog.cardRevision, "2026-12-28.1");
  assert.equal(catalog.sha256, snapshot.sha256);
  assert.equal(catalog.downloadedAt, snapshot.downloadedAt);
  assert.equal(await sha256Hex(csv), nodeSha256(csv), "sha256Hex 应与 Node crypto 一致");
});

test("fetchRawPriceCard 对 403/429、404/500、网络断开、超时、非法下载时间与 BOM 字节按契约拒绝", async () => {
  const csv = buildSamplePriceCardCsv();
  const bomBytes = Buffer.concat([Buffer.from("\uFEFF", "utf8"), Buffer.from(csv, "utf8")]);
  const cases = [
    { name: "HTTP 403", code: "rate-limited", fetchImpl: async () => new Response("rate limited", { status: 403 }) },
    { name: "HTTP 429", code: "rate-limited", fetchImpl: async () => new Response("rate limited", { status: 429 }) },
    { name: "HTTP 404", code: "http-error", fetchImpl: async () => new Response("not found", { status: 404 }) },
    { name: "HTTP 500", code: "http-error", fetchImpl: async () => new Response("error", { status: 500 }) },
    { name: "网络断开", code: "network", fetchImpl: async () => { throw new TypeError("fetch failed"); } },
    {
      name: "请求超时",
      code: "timeout",
      options: { timeoutMs: 20 },
      fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      })
    },
    { name: "downloadedAt 为空", code: "meta-invalid", options: { now: () => "" }, fetchImpl: async () => new Response(csv, { status: 200 }) },
    { name: "downloadedAt 非法", code: "meta-invalid", options: { now: () => "bad-time" }, fetchImpl: async () => new Response(csv, { status: 200 }) },
    { name: "UTF-8 BOM 字节", code: "csv-syntax", fetchImpl: async () => new Response(bomBytes, { status: 200 }) }
  ];
  for (const item of cases) {
    let callCount = 0;
    const wrapped = (url, init) => {
      callCount += 1;
      assert.equal(url, PRICE_CARD_RAW_URL, `${item.name} 不得请求固定 raw 以外的地址`);
      return item.fetchImpl(url, init);
    };
    await assert.rejects(fetchRawPriceCard({ fetchImpl: wrapped, ...item.options }), (err) => {
      return err instanceof PriceCardError && err.code === item.code;
    });
    assert.equal(callCount, 1, `${item.name} 失败路径也只允许 1 次请求，不得存在隐藏 API 请求`);
  }
});

test("快照编码解码自校验且兼容旧 v1 含 release 字段缓存", async () => {
  const csv = buildSamplePriceCardCsv();
  const { snapshot } = await fetchRawPriceCard({
    fetchImpl: async () => new Response(Buffer.from(csv, "utf8"), { status: 200 }),
    now: () => "2026-12-29T09:00:00.000Z"
  });
  const restored = await decodePriceCardSnapshot(encodePriceCardSnapshot(snapshot));
  assert.equal(restored.csvText, snapshot.csvText);
  assert.equal(restored.sha256, snapshot.sha256);
  assert.equal(restored.cardRevision, snapshot.cardRevision);
  assert.equal(restored.downloadedAt, snapshot.downloadedAt);
  assert.equal("release" in restored, false);
  assert.equal(nodeSha256(restored.csvText), restored.sha256, "快照字符串重编码哈希必须与字节摘要自洽");

  const missingTime = { ...snapshot };
  delete missingTime.downloadedAt;
  const badCorruptions = [
    { ...snapshot, csvText: snapshot.csvText.replace("测试夹具", "被篡改") },
    { ...snapshot, downloadedAt: "" },
    missingTime,
    { ...snapshot, downloadedAt: "not-a-time" },
    { ...snapshot, cardRevision: "2026-12-29.9" }
  ];
  for (const corrupt of badCorruptions) {
    await assert.rejects(decodePriceCardSnapshot(JSON.stringify(corrupt)), (err) => err instanceof PriceCardError && err.code === "cache-corrupt");
  }
  await assert.rejects(decodePriceCardSnapshot("{broken"), (err) => err instanceof PriceCardError && err.code === "cache-corrupt");

  /* 2026-12-29 模拟第二轮已写入 localStorage 的旧 v1 缓存：多带 release 字段但核心字段自洽 */
  const legacyV1 = {
    schemaVersion: 1,
    cardRevision: snapshot.cardRevision,
    downloadedAt: snapshot.downloadedAt,
    sha256: snapshot.sha256,
    csvText: snapshot.csvText,
    release: {
      id: 502013503,
      tag: "card-2026-12-28.1",
      targetCommitish: "d4f216bf",
      createdAt: "2026-12-29T07:23:51Z",
      publishedAt: "2026-12-29T07:24:13Z",
      url: "https://github.com/creekmoon/llm-rate-card/releases/tag/card-2026-12-28.1"
    }
  };
  const legacyRestored = await decodePriceCardSnapshot(JSON.stringify(legacyV1));
  assert.equal("release" in legacyRestored, false, "解码白名单必须剥离旧缓存的 release 字段");
  assert.equal(legacyRestored.csvText, snapshot.csvText);
  assert.equal(legacyRestored.sha256, snapshot.sha256);
  assert.equal(legacyRestored.cardRevision, snapshot.cardRevision);
  assert.equal(legacyRestored.downloadedAt, snapshot.downloadedAt);
  const legacyCatalog = buildPriceCatalog(parsePriceCardCsv(legacyRestored.csvText).rows, legacyRestored);
  assert.equal(legacyCatalog.cardRevision, snapshot.cardRevision, "旧缓存解码后可直接构建可用目录");
});

test("buildPriceCatalog 直接调用时拒绝缺失、跨型号或链式长上下文目标与非法门槛", () => {
  const meta = {};
  const targetPid = "cursor/openai/global/m-x/long-context";
  const baseRow = makePriceRow({
    model: "m-x",
    tier: "standard",
    long_context_above: "272000",
    long_context_target_price_id: targetPid
  });
  const targetRow = makePriceRow({
    model: "m-x",
    tier: "long-context",
    aliases: [],
    input_usd_per_million: "10",
    output_usd_per_million: "60"
  });
  const badRowSets = [
    [baseRow],
    [baseRow, makePriceRow({ model: "m-other", price_id: targetPid })],
    [baseRow, { ...targetRow, long_context_above: "300000", long_context_target_price_id: targetPid }],
    [baseRow, makePriceRow({ model: "m-x", tier: "long-context", region: "us", price_id: targetPid, aliases: [] })],
    [{ ...baseRow, long_context_above: "0" }, targetRow],
    [{ ...baseRow, long_context_above: "-5" }, targetRow]
  ];
  for (const rows of badRowSets) {
    assert.throws(() => buildPriceCatalog(rows, meta), (err) => err instanceof PriceCardError && err.code === "csv-contract");
  }

  const { rows: validRows } = parsePriceCardCsv(serializePriceRows([baseRow, targetRow]));
  const catalog = buildPriceCatalog(validRows, meta);
  const result = aggregate([usageRow("m-x", { input: 300000 })], catalog);
  assert.equal(result.unmatchedEvents, 0);
  assert.equal(result.models[0].priceId, targetPid);
  assert.ok(Math.abs(result.totalCost - 3) < 1e-12, "300k 输入超 272k 门槛后应按目标 10/1M 计为 3 美元");
});

test("fetchRawPriceCard 拒绝空内容、超 2 MiB 声明或实际字节与非法 UTF-8/契约内容", async () => {
  const csv = buildSamplePriceCardCsv();
  const bigLimit = 2 * 1024 * 1024;
  const cases = [
    {
      name: "content-length 超限",
      code: "csv-too-large",
      response: () => new Response(csv, { status: 200, headers: { "content-length": String(bigLimit + 1) } })
    },
    {
      name: "实际字节超限",
      code: "csv-too-large",
      response: () => new Response(Buffer.alloc(bigLimit + 1, 65), { status: 200 })
    },
    {
      name: "空响应体",
      code: "csv-too-large",
      response: () => new Response(new Uint8Array(0), { status: 200 })
    },
    {
      name: "非法 UTF-8 字节",
      code: "csv-syntax",
      response: () => new Response(Buffer.from([0xff, 0xfe, 0xfd, 0x80]), { status: 200 })
    },
    {
      name: "表头不符契约",
      code: "csv-contract",
      response: () => new Response(csv.replace("card_revision", "bad_revision_col"), { status: 200 })
    }
  ];
  for (const item of cases) {
    let callCount = 0;
    const fetchImpl = async (url) => {
      callCount += 1;
      assert.equal(url, PRICE_CARD_RAW_URL);
      return item.response();
    };
    await assert.rejects(fetchRawPriceCard({ fetchImpl }), (err) => err instanceof PriceCardError && err.code === item.code);
    assert.equal(callCount, 1, `${item.name} 只应发起 1 次请求`);
  }
});

test("fetchRawPriceCard 单请求超时预算覆盖响应体读取阶段", async () => {
  let callCount = 0;
  const fetchImpl = async (_url, init) => {
    callCount += 1;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: () => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      })
    };
  };
  await assert.rejects(fetchRawPriceCard({ fetchImpl, timeoutMs: 30 }), (err) => err instanceof PriceCardError && err.code === "timeout");
  assert.equal(callCount, 1);
});
