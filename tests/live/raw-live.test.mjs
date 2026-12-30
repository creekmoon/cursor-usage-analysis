import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  PRICE_CARD_RAW_URL,
  buildPriceCatalog,
  decodePriceCardSnapshot,
  encodePriceCardSnapshot,
  fetchRawPriceCard,
  parsePriceCardCsv
} from "../../js/price-card.js";
import { calcCostParts } from "../../js/aggregate.js";
import { matchModel } from "../../js/match.js";

let sharedRawPromise = null;

/**
 * 在本文件两次测试间共享同一次纯 raw 下载结果
 * 记录被测代码实际发出的全部请求 URL 并透传到真实 fetch，避免重复消耗外网下载
 *
 * @returns {Promise<{snapshot: object, catalog: object, calls: string[]}>} 上游 main raw CSV 快照、目录与请求记录 Promise
 */
function fetchSharedRaw() {
  if (!sharedRawPromise) {
    sharedRawPromise = (async () => {
      const calls = [];
      const fetchImpl = (url, init) => {
        calls.push(String(url));
        return globalThis.fetch(url, init);
      };
      const { snapshot, catalog } = await fetchRawPriceCard({ fetchImpl });
      return { snapshot, catalog, calls };
    })();
  }
  return sharedRawPromise;
}

/**
 * 按条目价格模式读取分项期望费率（fixed 取自身值，same_as_input 取输入价）
 *
 * @param {object} entry 来自真实 catalog 的价卡条目
 * @param {string} part 驼峰分项名（input、cacheWrite、cacheRead、output）
 * @returns {number} 每百万 Token 的期望单价，未定价分项返回 0 与 calcCostParts 对齐
 */
function expectedRate(entry, part) {
  const rate = entry[`${part}Mode`] === "same_as_input" ? entry.input : entry[part];
  return rate ?? 0;
}

test("真实上游 main raw CSV：仅请求 raw 固定地址、字节摘要与 28 列契约自洽", async () => {
  const { snapshot, catalog, calls } = await fetchSharedRaw();
  assert.deepEqual(calls, [PRICE_CARD_RAW_URL], "被测代码只允许请求一次固定 raw main CSV 地址，绝不访问 api.github.com");
  assert.equal("release" in snapshot, false, "纯 raw 快照不得含 release 字段");
  assert.equal("release" in catalog, false, "纯 raw 目录不得含 release 字段");
  assert.match(snapshot.cardRevision, /^\d{4}-\d{2}-\d{2}\.[1-9]\d*$/);
  assert.match(snapshot.sha256, /^[0-9a-f]{64}$/);
  const selfSha = createHash("sha256").update(Buffer.from(snapshot.csvText, "utf8")).digest("hex");
  assert.equal(snapshot.sha256, selfSha, "快照 csvText 重编码哈希必须与 sha256 自洽");
  assert.equal(Number.isNaN(Date.parse(snapshot.downloadedAt)), false, "downloadedAt 必须为合法时间");

  const { rows, cardRevision } = parsePriceCardCsv(snapshot.csvText);
  assert.equal(cardRevision, snapshot.cardRevision);
  assert.ok(rows.filter((row) => row.product === "cursor" && row.region === "global").length >= 50, "真实 cursor/global 行应充足");

  const restored = await decodePriceCardSnapshot(encodePriceCardSnapshot(snapshot));
  assert.equal(restored.csvText, snapshot.csvText);
  assert.equal(restored.sha256, snapshot.sha256);
  assert.equal(restored.cardRevision, snapshot.cardRevision);
  assert.equal(restored.downloadedAt, snapshot.downloadedAt);
  assert.equal("release" in restored, false);

  const rebuilt = buildPriceCatalog(parsePriceCardCsv(restored.csvText).rows, restored);
  assert.equal(rebuilt.entries.length, catalog.entries.length);
  assert.ok(rebuilt.entries.filter((entry) => entry.priceId.startsWith("cursor/")).length >= 50, "catalog 中 cursor 价格行应充足");
});

test("真实 main 目录的长上下文引用与计费公式一致性", async () => {
  const { catalog, calls } = await fetchSharedRaw();
  assert.ok(calls.every((url) => url === PRICE_CARD_RAW_URL), "不得产生任何 api.github.com 或其它非 raw 请求");
  for (const entry of catalog.entries) {
    if (entry.longContext) {
      const target = catalog.byPriceId.get(entry.longContext.toPriceId);
      assert.ok(target, `长上下文目标必须在同一 catalog 内：${entry.longContext.toPriceId}`);
      assert.equal(target.longContext, undefined, "目标行不得再挂换档");
    }
  }

  const solMatch = matchModel("gpt-5.6-sol", catalog.index);
  const autoMatch = matchModel("auto", catalog.index);
  assert.ok(solMatch && solMatch.entry, "真实目录必须能匹配 gpt-5.6-sol");
  assert.ok(autoMatch && autoMatch.entry, "真实目录必须能匹配本地 auto 补充价");

  const unitTokens = { input: 1e6, cacheWrite: 1e6, cacheRead: 1e6, output: 1e6 };
  const solBase = solMatch.entry;
  const solParts = calcCostParts(unitTokens, solBase);
  const expectedTotal = expectedRate(solBase, "input")
    + expectedRate(solBase, "cacheWrite")
    + expectedRate(solBase, "cacheRead")
    + expectedRate(solBase, "output");
  assert.ok(Math.abs(solParts.total - expectedTotal) < 1e-9, "GPT-5.6 Sol 四项各 1M 合计须等于真实条目四项费率之和");
  assert.ok(Math.abs(solParts.input - expectedRate(solBase, "input")) < 1e-9, "input 分项须与真实条目 input 费率一致");

  const inputTokens = 700000;
  const cacheWriteTokens = 500000;
  const auto = autoMatch.entry;
  const autoParts = calcCostParts({ input: inputTokens, cacheWrite: cacheWriteTokens, cacheRead: 0, output: 0 }, auto);
  assert.equal(autoParts.cacheWrite, 0, "Auto Cache Write 不单独重复计费");
  assert.ok(
    Math.abs(autoParts.input - (inputTokens + cacheWriteTokens) / 1e6 * auto.input) < 1e-9,
    "Auto input 分项须等于合并输入 Token 乘本地输入价"
  );
});
