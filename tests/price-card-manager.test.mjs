import test from "node:test";
import assert from "node:assert/strict";
import { PriceCardManager } from "../js/price-card-manager.js";
import { PRICE_CARD_RAW_URL, PRICE_CARD_STORAGE_KEY, encodePriceCardSnapshot, fetchRawPriceCard } from "../js/price-card.js";
import { buildSamplePriceCardCsv } from "./helpers/price-card-fixture.mjs";

/**
 * 创建内存版 localStorage，支持故障注入
 *
 * @param {string|null} initial 初始快照内容
 * @returns {object} 带内部 map、removedKeys 删除记录与 failWrites 开关的存储对象
 */
function memoryStorage(initial = null) {
  const map = new Map();
  if (initial !== null) map.set(PRICE_CARD_STORAGE_KEY, initial);
  return {
    map,
    removedKeys: [],
    failWrites: false,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) {
      if (this.failWrites) throw new Error("QuotaExceededError");
      map.set(key, value);
    },
    removeItem(key) {
      this.removedKeys.push(key);
      map.delete(key);
    }
  };
}

/**
 * 用真实下载链路生成指定 CSV 的合法持久化快照 JSON
 * 预置 localStorage 时使用，确保 CSV 哈希与快照字段本身合法、只在测试指定环节制造差异
 *
 * @param {string} csv 合法价卡 CSV 文本
 * @returns {Promise<string>} 可直接写入 memoryStorage 的快照 JSON 字符串
 */
async function validSnapshotRaw(csv) {
  const { snapshot } = await fetchRawPriceCard({
    fetchImpl: async () => new Response(csv, { status: 200 }),
    now: () => "2026-12-29T10:00:00.000Z"
  });
  return encodePriceCardSnapshot(snapshot);
}

/**
 * 临时拦截进程内第 1 次 Web Crypto 摘要调用直到手动放行
 * 用于确定性制造“缓存 sha256Hex 未完成，而网络刷新已完成”的交错时序
 *
 * @returns {{release: Function, restore: Function}} release 放行首次摘要（可重复调用）；restore 恢复原 crypto.subtle.digest 引用
 */
function gateFirstDigest() {
  const subtle = globalThis.crypto.subtle;
  const originalMethod = subtle.digest;
  let gateResolve;
  const gate = new Promise((resolve) => { gateResolve = resolve; });
  let callCount = 0;
  subtle.digest = async (...args) => {
    callCount += 1;
    if (callCount === 1) await gate;
    return originalMethod.apply(subtle, args);
  };
  return {
    release() { gateResolve(); },
    restore() { subtle.digest = originalMethod; }
  };
}

/**
 * 构造单请求序列的 mock fetch：每次调用即一轮完整刷新的唯一 raw 请求
 *
 * @param {object[]} steps 按刷新顺序消费的 { csv, status, error } 配置；用完后重复最后一步
 * @returns {{fetchImpl: Function, calls: string[]}} mock fetch 与请求 URL 记录
 */
function scriptedFetch(steps) {
  let cursor = 0;
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const step = steps[Math.min(cursor, steps.length - 1)];
    cursor += 1;
    if (step.error) throw step.error;
    if (step.status && step.status !== 200) return new Response("{}", { status: step.status });
    return new Response(Buffer.from(step.csv, "utf8"), { status: 200 });
  };
  return { fetchImpl, calls };
}

test("无缓存首次下载成功进入 latest 并写入快照", async () => {
  const csv = buildSamplePriceCardCsv("2026-12-28.1");
  const storage = memoryStorage();
  const { fetchImpl } = scriptedFetch([{ csv }]);
  const manager = new PriceCardManager({ storage, fetchImpl, now: () => "2026-12-29T10:00:00.000Z" });
  await manager.start();
  assert.equal(manager.getStatus().state, "latest");
  assert.equal(manager.getCatalog().cardRevision, "2026-12-28.1");
  assert.ok(storage.getItem(PRICE_CARD_STORAGE_KEY));
});

test("有缓存时网络失败进入 stale 并保留旧目录；无缓存失败进入 unavailable", async () => {
  const csv = buildSamplePriceCardCsv("2026-12-28.1");
  const savedRaw = await validSnapshotRaw(csv);

  const storage2 = memoryStorage(savedRaw);
  const seen = [];
  let networkGateResolve;
  const networkGate = new Promise((resolve) => { networkGateResolve = resolve; });
  const scripted = scriptedFetch([{ csv, error: new Error("offline") }]);
  const gatedFetch = async (url, init) => {
    await networkGate;
    return scripted.fetchImpl(url, init);
  };
  let cacheRestoredResolve;
  const cacheRestored = new Promise((resolve) => { cacheRestoredResolve = resolve; });
  const manager2 = new PriceCardManager({
    storage: storage2,
    fetchImpl: gatedFetch,
    onChange: (event) => {
      seen.push({ type: event.type, state: event.state, revision: event.catalog?.cardRevision });
      if (event.type === "catalog" && event.catalog?.cardRevision === "2026-12-28.1") cacheRestoredResolve();
    }
  });
  const startPromise = manager2.start();
  const timeoutPromise = new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error("缓存未在网络完成前立即恢复")), 500);
    if (timer.unref) timer.unref();
  });
  await Promise.race([cacheRestored, timeoutPromise]);
  assert.ok(manager2.getCatalog(), "网络尚未返回时有效缓存必须已经可用");
  assert.equal(manager2.getCatalog().cardRevision, "2026-12-28.1");
  assert.equal(manager2.getStatus().state, "checking");
  networkGateResolve();
  await startPromise;
  assert.equal(manager2.getStatus().state, "stale");
  assert.equal(manager2.getCatalog().cardRevision, "2026-12-28.1");
  assert.ok(seen.some((s) => s.state === "checking" && s.revision === "2026-12-28.1"), "应先恢复缓存并进入 checking");
  assert.equal((await manager2.waitForCatalog()).cardRevision, "2026-12-28.1");

  const third = scriptedFetch([{ csv, status: 403 }]);
  const manager3 = new PriceCardManager({ storage: memoryStorage(), fetchImpl: third.fetchImpl });
  await manager3.start();
  assert.equal(manager3.getStatus().state, "unavailable");
  assert.equal(manager3.getCatalog(), null);
  const callsBeforeWait = third.calls.length;
  await assert.rejects(manager3.waitForCatalog(), (err) => err.code === "rate-limited");
  assert.equal(third.calls.length, callsBeforeWait, "unavailable 下调用 waitForCatalog 不得多发网络请求");
});

test("同 revision 重复检查只更新状态不重建 catalog；新 revision 到达才替换并持久化", async () => {
  const csv1 = buildSamplePriceCardCsv("2026-12-28.1");
  const csv2 = buildSamplePriceCardCsv("2026-12-28.2");
  const storage = memoryStorage();
  const { fetchImpl } = scriptedFetch([{ csv: csv1 }, { csv: csv1 }, { csv: csv2 }]);
  const events = [];
  const manager = new PriceCardManager({ storage, fetchImpl, onChange: (e) => events.push(e) });
  await manager.start();
  const firstCatalog = manager.getCatalog();
  events.length = 0;

  await manager.refresh();
  assert.equal(manager.getCatalog(), firstCatalog, "同版本不得重建 catalog 对象");
  assert.equal(events.some((e) => e.type === "catalog"), false, "同版本不得发出 catalog 变更事件");
  assert.equal(manager.getStatus().state, "latest");

  await manager.refresh();
  assert.notEqual(manager.getCatalog(), firstCatalog, "新修订号必须替换 catalog");
  assert.equal(manager.getCatalog().cardRevision, "2026-12-28.2");
  assert.equal(events.some((e) => e.type === "catalog"), true);
});

test("远端 revision 早于本地缓存时拒绝降级并标 stale", async () => {
  const csvOld = buildSamplePriceCardCsv("2026-12-28.1");
  const csvNew = buildSamplePriceCardCsv("2026-12-28.5");
  const storage = memoryStorage();
  const first = new PriceCardManager({ storage, fetchImpl: scriptedFetch([{ csv: csvNew }]).fetchImpl });
  await first.start();

  const manager = new PriceCardManager({ storage, fetchImpl: scriptedFetch([{ csv: csvOld }]).fetchImpl });
  await manager.start();
  assert.equal(manager.getStatus().state, "stale");
  assert.equal(manager.getStatus().error.code, "remote-regression");
  assert.equal(manager.getCatalog().cardRevision, "2026-12-28.5");
});

test("并发 refresh 去重共享同一 Promise，坏缓存被清除且不阻断拉取", async () => {
  const csv = buildSamplePriceCardCsv();
  const first = scriptedFetch([{ csv }]);
  const dedupManager = new PriceCardManager({ storage: memoryStorage(), fetchImpl: first.fetchImpl });
  const p1 = dedupManager.refresh();
  const p2 = dedupManager.refresh();
  assert.equal(p1, p2, "在途刷新必须复用同一 Promise");
  await p1;
  assert.equal(first.calls.length, 1, "并发去重只应发起一次 raw CSV 请求");
  assert.ok(first.calls.every((u) => u === PRICE_CARD_RAW_URL || u.startsWith("https://raw.githubusercontent.com/")), "不得发起任何 API 请求");
  assert.equal(dedupManager.getStatus().state, "latest");

  const storage = memoryStorage("{broken-json");
  const { fetchImpl, calls } = scriptedFetch([{ csv }]);
  const manager = new PriceCardManager({ storage, fetchImpl });
  await manager.start();
  assert.equal(manager.getStatus().state, "latest");
  assert.ok(storage.removedKeys.includes(PRICE_CARD_STORAGE_KEY), "坏缓存必须经过 start 恢复路径触发 removeItem");
  assert.equal(calls.length, 1, "坏 JSON 缓存 + start 也只应发起一次 raw CSV 请求");
  assert.ok(calls.every((u) => u === PRICE_CARD_RAW_URL), "坏缓存恢复路径只能请求固定 raw CSV 地址");
});

test("存储写失败不阻断估算但标记 cacheSaveFailed；损坏缓存自动清理", async () => {
  const csv = buildSamplePriceCardCsv();
  const storage = memoryStorage("{\"schemaVersion\":1}");
  storage.failWrites = true;
  const manager = new PriceCardManager({ storage, fetchImpl: scriptedFetch([{ csv }]).fetchImpl });
  await manager.start();
  assert.equal(manager.getStatus().state, "latest");
  assert.equal(manager.getStatus().cacheSaveFailed, true);
  assert.ok(manager.getCatalog());
  assert.ok(storage.removedKeys.includes(PRICE_CARD_STORAGE_KEY), "损坏缓存必须被显式 removeItem");
  assert.equal(storage.getItem(PRICE_CARD_STORAGE_KEY), null, "新快照写入失败时存储中不得残留旧坏缓存");
});

test("destroy 后在途响应不再覆盖状态", async () => {
  const csv = buildSamplePriceCardCsv();
  let releaseGate;
  const gate = new Promise((resolve) => { releaseGate = resolve; });
  const { fetchImpl } = scriptedFetch([{ csv }]);
  const slowFetch = async (url, init) => {
    await gate;
    return fetchImpl(url, init);
  };
  const manager = new PriceCardManager({ storage: memoryStorage(), fetchImpl: slowFetch });
  const pending = manager.refresh();
  manager.destroy();
  releaseGate();
  await pending;
  assert.equal(manager.getStatus().state, "loading", "destroy 后不得把 loading 覆盖为 latest");
  assert.equal(manager.getCatalog(), null);
});

test("晚到的旧缓存解码不得覆盖已生效的新目录，后续网络失败也只按新目录进入 stale", async () => {
  const csvOld = buildSamplePriceCardCsv("2026-12-28.1");
  const csvNew = buildSamplePriceCardCsv("2026-12-29.1");
  const cachedRaw = await validSnapshotRaw(csvOld);
  const storage = memoryStorage(cachedRaw);
  const gate = gateFirstDigest();
  const { fetchImpl } = scriptedFetch([
    { csv: csvNew },
    { csv: csvNew, error: new Error("offline-after-latest") }
  ]);
  const events = [];
  const manager = new PriceCardManager({
    storage,
    fetchImpl,
    onChange: (event) => events.push({ type: event.type, state: event.state, revision: event.catalog?.cardRevision })
  });
  try {
    const startPromise = manager.start();
    await manager.refresh();
    assert.equal(manager.getStatus().state, "latest", "缓存摘要未完成时新价卡已先行生效");
    assert.equal(manager.getCatalog().cardRevision, "2026-12-29.1");
    gate.release();
    await startPromise;
    await manager.refresh();
  } finally {
    gate.release();
    gate.restore();
  }
  assert.equal(manager.getStatus().state, "stale");
  assert.equal(manager.getCatalog().cardRevision, "2026-12-29.1", "晚到旧缓存与后续失败均不得把目录退回 .28.1");
  assert.equal(JSON.parse(storage.getItem(PRICE_CARD_STORAGE_KEY)).cardRevision, "2026-12-29.1", "磁盘快照保持 .29.1");
  const firstLatestIndex = events.findIndex((e) => e.type === "catalog" && e.revision === "2026-12-29.1");
  assert.ok(firstLatestIndex >= 0, "应已发出过 .29.1 的 catalog 事件");
  assert.equal(events.slice(firstLatestIndex + 1).some((e) => e.type === "catalog" && e.revision === "2026-12-28.1"), false, ".29.1 生效后不得再发出 .28.1 的 catalog 事件");
});

test("坏缓存迟到报错不得清空已下载的新目录或删除新写入的快照", async () => {
  const csvNew = buildSamplePriceCardCsv("2026-12-29.1");
  const oldRaw = await validSnapshotRaw(buildSamplePriceCardCsv("2026-12-28.1"));
  const badSnapshot = JSON.parse(oldRaw);
  badSnapshot.sha256 = "0".repeat(64);
  const badRaw = JSON.stringify(badSnapshot);
  const storage = memoryStorage(badRaw);
  const gate = gateFirstDigest();
  const { fetchImpl } = scriptedFetch([{ csv: csvNew }]);
  const events = [];
  const manager = new PriceCardManager({
    storage,
    fetchImpl,
    onChange: (event) => events.push({ type: event.type, state: event.state, revision: event.catalog?.cardRevision })
  });
  try {
    const startPromise = manager.start();
    await manager.refresh();
    assert.equal(manager.getStatus().state, "latest");
    gate.release();
    await startPromise;
    await manager.refresh();
  } finally {
    gate.release();
    gate.restore();
  }
  assert.equal(manager.getStatus().state, "latest");
  assert.ok(manager.getCatalog(), "迟到坏缓存报错不得把已生效目录清成 null");
  assert.equal(manager.getCatalog().cardRevision, "2026-12-29.1");
  const diskRaw = storage.getItem(PRICE_CARD_STORAGE_KEY);
  assert.ok(diskRaw, "并发写入的新快照不得被迟到的坏缓存清理删除");
  assert.equal(JSON.parse(diskRaw).cardRevision, "2026-12-29.1");
  assert.equal(storage.removedKeys.includes(PRICE_CARD_STORAGE_KEY), false, "坏缓存原文已被新快照替换，不应触发 removeItem");
  /* 2026-12-30 补事件级断言，防止目录被迟到的坏缓存清空后又被后续刷新重拉自愈而掩盖 */
  const firstLatestIndex = events.findIndex((e) => e.type === "catalog" && e.revision === "2026-12-29.1");
  assert.ok(firstLatestIndex >= 0, "应已发出过 .29.1 的 catalog 事件");
  const afterFirstLatest = events.slice(firstLatestIndex + 1);
  assert.equal(afterFirstLatest.some((e) => e.state === "loading"), false, "新目录生效后不得因坏缓存迟到报错回到 loading（意味着目录曾被清空）");
  assert.equal(afterFirstLatest.some((e) => e.type === "catalog"), false, "后续同 revision 同内容刷新只应更新状态，不得再次重建目录");
});
