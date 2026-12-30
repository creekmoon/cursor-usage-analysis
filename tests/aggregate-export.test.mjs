import test from "node:test";
import assert from "node:assert/strict";
import { aggregate, calcCostParts } from "../js/aggregate.js";
import { buildPriceCatalog, parsePriceCardCsv } from "../js/price-card.js";
import { buildPricingMetaLines, exportReportImage } from "../js/export-report.js";
import { setLocale } from "../js/i18n.js";
import { makePriceRow, serializePriceRows } from "./helpers/price-card-fixture.mjs";

/**
 * 从行对象构造最小合法测试目录
 *
 * @param {object[]} rows 测试 CSV 行（含 display_name 与 price_id）
 * @returns {object} PriceCatalog
 */
function catalogOf(rows) {
  const text = serializePriceRows(rows);
  const parsed = parsePriceCardCsv(text);
  return buildPriceCatalog(parsed.rows, {
    downloadedAt: "2026-12-29T10:00:00.000Z",
    sha256: "0".repeat(64)
  });
}

/**
 * 生成指定模型的标准 usage 记录
 *
 * @param {string} model Model 字段
 * @param {number} input 输入 Token
 * @returns {object} usage 行
 */
function row(model, input = 1e6) {
  return {
    Model: model,
    Kind: "Included",
    Date: "2026-12-28T08:00:00",
    "Input (w/ Cache Write)": "0",
    "Input (w/o Cache Write)": String(input),
    "Cache Read": "0",
    "Output Tokens": "0"
  };
}

test("同 model 不同 priceId（不同价档）分桶；priceModes 自洽且 display_name 改变不影响 priceId 身份", () => {
  const rowsA = [
    makePriceRow({
      model: "shared-model",
      tier: "standard",
      display_name: "同名标签",
      aliases: ["shared-model"],
      input_usd_per_million: "1",
      cache_write_mode: "same_as_input",
      cache_write_usd_per_million: ""
    }),
    makePriceRow({
      model: "shared-model",
      tier: "fast",
      display_name: "同名标签",
      aliases: ["shared-model-fast"],
      input_usd_per_million: "2"
    })
  ];
  const resultA = aggregate([row("shared-model"), row("shared-model-fast")], catalogOf(rowsA));
  assert.equal(resultA.models.length, 2, "同一 model 不同价档即使 display_name 相同也必须按 priceId 分成两桶");
  const standardBucket = resultA.models.find((m) => m.priceId === rowsA[0].price_id);
  const fastBucket = resultA.models.find((m) => m.priceId === rowsA[1].price_id);
  assert.ok(standardBucket && fastBucket, "两个 priceId 各自独立成桶");
  assert.equal(standardBucket.cost, 1);
  assert.equal(fastBucket.cost, 2);
  assert.deepEqual(standardBucket.price.priceModes, { input: "fixed", cacheWrite: "same_as_input", cacheRead: "fixed", output: "fixed" });
  const auditedCost = calcCostParts({ input: standardBucket.input, cacheWrite: standardBucket.cacheWrite, cacheRead: standardBucket.cacheRead, output: standardBucket.output }, standardBucket.price).total;
  assert.ok(Math.abs(auditedCost - standardBucket.cost) < 1e-12, "审计用 model.price（含 priceModes）直算结果与桶成本一致");

  const rowsB = [
    { ...rowsA[0], display_name: "改版后的新名字" },
    { ...rowsA[1], display_name: "另一个新名字" }
  ];
  const resultB = aggregate([row("shared-model"), row("shared-model-fast")], catalogOf(rowsB));
  assert.deepEqual(resultB.models.map((m) => m.priceId).sort(), resultA.models.map((m) => m.priceId).sort());
  const renamed = resultB.models.find((m) => m.priceId === rowsA[0].price_id);
  assert.equal(renamed.name, "改版后的新名字");
  assert.equal(renamed.cost, resultA.models.find((m) => m.priceId === renamed.priceId).cost);
});

test("导出落款行包含 revision、latest/stale 状态和未定价提示，缺 pricing/cardRevision/url 时拒绝导出", async () => {
  setLocale("zh");
  const basePricing = {
    cardRevision: "2026-12-28.1",
    sha256: "a".repeat(64),
    downloadedAt: "2026-12-28T12:30:00.000Z",
    url: "https://github.com/creekmoon/llm-rate-card",
    status: "stale"
  };
  const summary = {
    totalCost: 12.3,
    unpricedEvents: 2,
    pricing: basePricing
  };
  const { pricingLine, sourceLine } = buildPricingMetaLines(summary);
  assert.ok(pricingLine.includes("价卡修订 2026-12-28.1"));
  assert.equal(pricingLine.includes("card-2026-12-28.1"), false, "落款行不得出现旧 Release tag");
  assert.ok(pricingLine.includes("非本次最新"));
  assert.ok(pricingLine.includes("2026-12-28 12:30"), "落款行包含本次下载时间");
  assert.equal(pricingLine.includes("Release"), false);
  assert.ok(sourceLine.includes(basePricing.url), "来源行读取 summary.pricing.url");
  assert.ok(sourceLine.includes("2 条未定价"));
  const latestLines = buildPricingMetaLines({ ...summary, pricing: { ...basePricing, status: "latest" } });
  assert.ok(latestLines.pricingLine.includes("上游当前最新"));
  assert.equal(latestLines.pricingLine.includes("非本次最新"), false);
  assert.equal(latestLines.pricingLine.includes("Release"), false);

  const missingRevision = { ...basePricing };
  delete missingRevision.cardRevision;
  const missingUrl = { ...basePricing };
  delete missingUrl.url;
  assert.throws(() => buildPricingMetaLines({ totalCost: 0 }), /价卡/);
  assert.throws(() => buildPricingMetaLines({ pricing: missingRevision }), /价卡/);
  assert.throws(() => buildPricingMetaLines({ pricing: missingUrl }), /价卡/);
  assert.throws(() => buildPricingMetaLines({ pricing: { ...basePricing, cardRevision: "" } }), /价卡/);
  assert.throws(() => buildPricingMetaLines({ pricing: { ...basePricing, url: "" } }), /价卡/);
  await assert.rejects(exportReportImage({ summary: { totalCost: 0 } }), /价卡/);
  await assert.rejects(exportReportImage({ summary: null }), /价卡/);
});
