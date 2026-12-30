import test from "node:test";
import assert from "node:assert/strict";
import { aggregate } from "../js/aggregate.js";
import { renderBento } from "../js/bento.js";
import { setLocale, t } from "../js/i18n.js";
import { buildPriceCatalog, parsePriceCardCsv } from "../js/price-card.js";
import { makePriceRow, serializePriceRows } from "./helpers/price-card-fixture.mjs";

/**
 * 构造 renderBento 与 setLocale 所需的最小 DOM 元素桩
 * 只承载 innerHTML/hidden/style/attributes/子节点等本模块用到的字段，不模拟完整 DOM 解析
 *
 * @param {string} tag 元素标签名
 * @returns {object} 可供 bento.js 与 i18n.js 写入的内存元素桩
 */
function createElementStub(tag) {
  return {
    tagName: tag,
    innerHTML: "",
    textContent: "",
    className: "",
    hidden: false,
    style: {},
    attributes: {},
    children: [],
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute() { return null; },
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener() {},
    querySelectorAll() { return []; }
  };
}

/**
 * 安装可卸载的全局 document 桩并在测试结束时恢复原状
 * 测试文件内用完必须在 finally 调用 restore，避免污染同进程后续断言
 *
 * @returns {{element: Function, restore: Function}} element(id) 读取或创建指定 id 的桩节点；restore() 还原 globalThis.document
 */
function installDocumentStub() {
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, "document");
  const previousDocument = globalThis.document;
  const elements = new Map();
  globalThis.document = {
    documentElement: { lang: "" },
    title: "",
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, createElementStub("div"));
      return elements.get(id);
    },
    createElement(tag) { return createElementStub(tag); },
    createElementNS(_ns, tag) { return createElementStub(tag); },
    querySelectorAll() { return []; }
  };
  return {
    element(id) { return globalThis.document.getElementById(id); },
    restore() {
      if (hadDocument) globalThis.document = previousDocument;
      else delete globalThis.document;
    }
  };
}

/**
 * 构造含可定价、含未定价 cache_write 与缺失模型的测试目录
 * 未定价模型与正常模型不同 model，避免模糊匹配互相遮蔽
 *
 * @returns {object} 可用于 aggregate 的 PriceCatalog
 */
function bentoCatalog() {
  const rows = [
    makePriceRow({ model: "normal-m", display_name: "正常模型", aliases: ["normal-m"] }),
    makePriceRow({
      model: "unpriced-m",
      display_name: "未定价模型",
      aliases: ["unpriced-m"],
      cache_write_mode: "unpriced",
      cache_write_usd_per_million: ""
    })
  ];
  const parsed = parsePriceCardCsv(serializePriceRows(rows));
  return buildPriceCatalog(parsed.rows, {
    downloadedAt: "2026-12-29T10:00:00.000Z"
  });
}

/**
 * 生成一条标准 usage CSV 记录
 *
 * @param {string} model CSV 中的 Model 字段
 * @param {object} tokens 四类 Token 用量
 * @returns {object} aggregate 可直接消费的记录对象
 */
function usageRecord(model, tokens) {
  return {
    Model: model,
    Kind: "Included",
    Date: "2026-12-28T08:00:00",
    "Input (w/ Cache Write)": String(tokens.cacheWrite || 0),
    "Input (w/o Cache Write)": String(tokens.input || 0),
    "Cache Read": String(tokens.cacheRead || 0),
    "Output Tokens": String(tokens.output || 0)
  };
}

/**
 * 调用 renderBento 渲染到右侧页签并返回本次用到的 DOM 桩句柄与 HTML 读取器
 *
 * @param {object} summary aggregate 产出的汇总
 * @param {object} overrides state 覆盖字段（如 tab、selectedPriceId）
 * @param {object} dom installDocumentStub 返回的句柄
 * @returns {{sideHtml: string, heroHtml: string, chartHeadHtml: string}} 渲染后的关键区块 HTML
 */
function renderSide(summary, overrides, dom) {
  renderBento(summary, {
    selectedPriceId: null,
    selectedDate: null,
    chartMode: "daily",
    metric: "cost",
    tab: "unmatched",
    range: summary.dateRange,
    onSelectDate() {},
    ...overrides
  });
  return {
    sideHtml: dom.element("sideBlock").innerHTML,
    heroHtml: dom.element("heroBlock").innerHTML,
    chartHeadHtml: dom.element("chartHead").innerHTML
  };
}

/**
 * 提取右侧 HTML 中全部未匹配/未定价行的外层 div 片段，隔离页签与说明段落便于精确断言
 *
 * @param {string} html sideBlock 的 innerHTML 字符串
 * @returns {string[]} 每个 dx-unmatched 行 div 的完整字符串
 */
function unmatchedRowDivs(html) {
  return html.match(/<div class="dx-unmatched">[\s\S]*?<\/div>/g) || [];
}

test("纯未定价时不出现未匹配 (0) 与空 $0 说明，未定价行显示 — / 未定价且无 $0.00，主卡有覆盖提示", () => {
  setLocale("zh");
  const dom = installDocumentStub();
  try {
    const catalog = bentoCatalog();
    const summary = aggregate([
      usageRecord("normal-m", { input: 1e6 }),
      usageRecord("unpriced-m", { input: 1e6, cacheWrite: 5000 })
    ], catalog);
    assert.equal(summary.unmatchedEvents, 0);
    assert.equal(summary.unpricedEvents, 1);

    const { sideHtml, heroHtml } = renderSide(summary, {}, dom);
    const rowDivs = unmatchedRowDivs(sideHtml);
    assert.equal(sideHtml.includes("未匹配 (0)"), false, "未匹配数为 0 时页签不得显示 未匹配 (0)");
    assert.equal(rowDivs.length, 1, "纯未定价时只渲染 1 行未定价行");
    assert.ok(rowDivs[0].includes("— / 未定价"), "未定价行尾显示 — / 未定价");
    assert.equal(rowDivs[0].includes("$0.00"), false, "未定价行不得显示 $0.00");
    assert.equal(sideHtml.includes(t("bento.unmatchedNote")), false, "无未匹配模型时不渲染记为 $0 的未匹配说明");
    assert.ok(sideHtml.includes(t("policy.body")), "页签底部 policy 说明保留");
    assert.ok(heroHtml.includes("dx-coverage-note"), "主费用卡展示未定价覆盖不完整提示");
  } finally {
    dom.restore();
    setLocale("zh");
  }
});

test("未匹配对照仍显示 $0.00，混合分开展示，英文 — / Unpriced 与保留选中态渲染正常", () => {
  setLocale("zh");
  const dom = installDocumentStub();
  try {
    const catalog = bentoCatalog();
    const onlyUnmatched = aggregate([usageRecord("ghost-model-xyz", { input: 1e6 })], catalog);
    assert.equal(onlyUnmatched.unmatchedEvents, 1);
    assert.equal(onlyUnmatched.unpricedEvents, 0);
    const unmatchedOnlyRender = renderSide(onlyUnmatched, {}, dom);
    assert.ok(unmatchedOnlyRender.sideHtml.includes("未匹配 (1)"), "有未匹配事件时保留未匹配计数");
    assert.ok(unmatchedOnlyRender.sideHtml.includes("$0.00"), "计划允许未匹配模型估算 $0");
    assert.equal(unmatchedOnlyRender.sideHtml.includes("— / 未定价"), false);

    const mixed = aggregate([
      usageRecord("normal-m", { input: 1e6 }),
      usageRecord("unpriced-m", { input: 1e6, cacheWrite: 5000 }),
      usageRecord("ghost-model-xyz", { input: 1e6 })
    ], catalog);
    const mixedRender = renderSide(mixed, {}, dom);
    const mixedRows = unmatchedRowDivs(mixedRender.sideHtml);
    assert.equal(mixedRows.length, 2);
    const unpricedRow = mixedRows.find((r) => r.includes("— / 未定价"));
    const unmatchedRow = mixedRows.find((r) => r.includes("$0.00"));
    assert.ok(unpricedRow && unmatchedRow, "未匹配与未定价两行各自按规则展示");
    assert.equal(unpricedRow.includes("$0.00"), false);
    assert.ok(mixedRender.sideHtml.includes(t("bento.unmatchedNote")), "存在未匹配时正常显示未匹配说明");

    setLocale("en");
    const enRender = renderSide(mixed, {}, dom);
    const enRows = unmatchedRowDivs(enRender.sideHtml);
    const enUnpriced = enRows.find((r) => r.includes("— / Unpriced"));
    assert.ok(enUnpriced, "英文未定价行显示 — / Unpriced");
    assert.equal(enUnpriced.includes("$0.00"), false);
    assert.ok(enRender.sideHtml.includes("Unmatched (1)"));

    setLocale("zh");
    const keptPriceId = "cursor/openai/global/unpriced-m/standard";
    assert.ok(catalog.byPriceId.has(keptPriceId), "所选 priceId 仍在 catalog.byPriceId 中（如变为未定价进入 unpriced 桶）");
    const retainedRender = renderSide(mixed, { selectedPriceId: keptPriceId, tab: "models" }, dom);
    assert.ok(retainedRender.chartHeadHtml.includes(`<span class="dx-k">${t("bento.trend")}</span>`), "所选模型不在 summary.models 时标题精确回退为纯整体趋势 span");
    assert.equal(retainedRender.chartHeadHtml.includes("data-clear-model"), false, "当前区间/桶不存在时不渲染清除选中 chip");
    const svgRoot = dom.element("chartHost").children.find((node) => node.tagName === "svg");
    assert.ok(svgRoot, "图表容器已挂载 SVG 节点");
    const stack = [svgRoot];
    let costBarCount = 0;
    while (stack.length) {
      const node = stack.pop();
      if (node.tagName === "rect" && (node.attributes.fill === "#14161A" || node.attributes.fill === "#DC4A25")) costBarCount += 1;
      if (node.children && node.children.length) stack.push(...node.children);
    }
    assert.ok(costBarCount > 0, `drawChart 防全零柱守卫生效：未选中桶不在当前汇总时仍绘制非零成本柱（实际 ${costBarCount} 根）`);
    assert.ok(retainedRender.sideHtml.includes("dx-models"), "模型页签正常渲染不抛错");

    const activePriceId = "cursor/openai/global/normal-m/standard";
    assert.ok(mixed.models.some((m) => m.priceId === activePriceId), "正对照模型在当前 summary.models 内");
    const activeRender = renderSide(mixed, { selectedPriceId: activePriceId, tab: "models" }, dom);
    assert.equal(activeRender.chartHeadHtml.includes(`<span class="dx-k">${t("bento.trend")}</span>`), false, "正对照选中有效桶时标题含模型名，不是纯整体趋势 span");
    assert.ok(activeRender.chartHeadHtml.includes("data-clear-model"), "正对照选中有效桶时正常显示清除选中 chip");
  } finally {
    dom.restore();
    setLocale("zh");
  }
});
