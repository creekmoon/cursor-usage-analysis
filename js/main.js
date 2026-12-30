import { aggregate, eventDateKey, summarizeTokenUsage } from "./aggregate.js";
import { renderBento, slashDate } from "./bento.js";
import { closeCalendar, downloadBounds, inclusiveDays, openCalendar, presetWithin, sameRange } from "./calendar.js";
import { parseCsv } from "./csv.js";
import { buildExportUsageEventsCsvUrlForRange } from "./export-usage-events-csv.js";
import { exportReportImage } from "./export-report.js";
import { getLocale, initI18n, onLocaleChange, setLocale, t } from "./i18n.js";
import { PriceCardManager } from "./price-card-manager.js";
import { PRICE_CARD_SOURCE_URL } from "./price-card.js";
import { REQUIRED_COLUMNS } from "./pricing.js";

const VIEW_PRESETS = ["d7", "d30", "month", "all"];
const DOWNLOAD_PRESETS = ["d7", "d30", "month", "d90"];

const PRICE_ERROR_KEYS = {
  "rate-limited": "price.error.rateLimited",
  "http-error": "price.error.http",
  timeout: "price.error.timeout",
  network: "price.error.network",
  "sha256-mismatch": "price.error.integrity",
  "alias-conflict": "price.error.format",
  "remote-regression": "price.error.regression",
  "meta-invalid": "price.error.unknown",
  "csv-syntax": "price.error.format",
  "csv-contract": "price.error.format",
  "csv-too-large": "price.error.format",
  "invalid-revision": "price.error.format"
};

let records = null;
let viewRange = null;
let fileBounds = null;
let downloadRange = presetWithin("d30", downloadBounds());
let selectedPriceId = null;
let selectedDate = null;
let chartMode = "daily";
let metric = "cost";
let tab = "models";
let mode = "entry";
let busy = false;
let lastLoggedError = null;

/**
 * 把 PriceCardError 映射为用户可读、不泄漏内部细节的中英文提示
 *
 * @param {Error|null} error manager 记录的最近一次失败原因
 * @returns {string} 本地化错误原因文案
 */
function priceErrorText(error) {
  const key = PRICE_ERROR_KEYS[error && error.code] || "price.error.unknown";
  return t(key);
}

/**
 * 生成当前价卡状态条的纯文本（不写 DOM）
 * 区分首次加载、缓存核验中、最新、旧版兜底和无价卡不可用五种状态
 *
 * @param {object} status PriceCardManager.getStatus() 返回的状态对象
 * @param {object|null} catalog 当前活动 PriceCatalog（可为 null）
 * @returns {string} 价卡状态说明文本
 */
function priceStatusText(status, catalog) {
  /* 按当前活动目录下载时间与加载状态拼说明 */
  const downloadedText = catalog && catalog.downloadedAt ? String(catalog.downloadedAt).replace("T", " ").slice(0, 16) : "—";
  switch (status.state) {
    case "checking":
      return catalog
        ? t("price.status.checkingCached", { revision: catalog.cardRevision, time: downloadedText })
        : t("price.status.loading");
    case "latest":
      return catalog
        ? t("price.status.latest", { revision: catalog.cardRevision, time: downloadedText })
        : t("price.status.loading");
    case "stale":
      return catalog
        ? t("price.status.stale", { revision: catalog.cardRevision, time: downloadedText, reason: priceErrorText(status.error) })
        : t("price.status.unavailable", { reason: priceErrorText(status.error) });
    case "unavailable":
      return t("price.status.unavailable", { reason: priceErrorText(status.error) });
    default:
      return t("price.status.loading");
  }
}

/**
 * 构造绑定到本次汇总的价卡元数据
 * 导出图片直接读取这份快照，防止导出前又发生后台价卡切换导致版本串号
 *
 * @param {object} catalog 本次计算使用的已加载 PriceCatalog（含 cardRevision、downloadedAt、sha256）
 * @returns {object} 含 cardRevision、sha256、downloadedAt、url、status 的版本快照
 */
function buildPricingMeta(catalog) {
  return {
    cardRevision: catalog.cardRevision,
    sha256: catalog.sha256,
    downloadedAt: catalog.downloadedAt,
    url: PRICE_CARD_SOURCE_URL,
    status: priceManager.getStatus().state
  };
}

/**
 * 渲染顶部的全局价卡状态条、上游价卡来源链接和重试按钮
 */
function renderPriceStatusBar() {
  /* 读取状态与节点 */
  const bar = document.getElementById("priceStatusBar");
  const statusEl = document.getElementById("priceStatus");
  const sourceLink = document.getElementById("priceSourceLink");
  const retryBtn = document.getElementById("priceRetry");
  if (!bar || !statusEl) return;
  const status = priceManager.getStatus();
  const catalog = priceManager.getCatalog();

  /* 渲染状态文案与可操作入口 */
  bar.dataset.state = status.state;
  statusEl.textContent = priceStatusText(status, catalog) + (status.cacheSaveFailed ? t("price.cacheSaveFailed") : "");
  sourceLink.hidden = !catalog;
  if (catalog) {
    sourceLink.href = PRICE_CARD_SOURCE_URL;
    sourceLink.textContent = t("price.sourceLink");
  }
  retryBtn.hidden = status.state !== "stale" && status.state !== "unavailable";
  retryBtn.textContent = t("price.retry");
}

/**
 * 渲染无价卡等待视图，仅展示 Token 数，绝不显示估算美元费用
 */
function renderPendingPrice() {
  const tokenSummaryEl = document.getElementById("pendingTokenSummary");
  const errorEl = document.getElementById("pendingPriceError");
  if (!tokenSummaryEl || !errorEl) return;

  const summary = summarizeTokenUsage(filteredRecords());
  tokenSummaryEl.textContent = t("price.tokenSummary", {
    total: summary.totalTokens.toLocaleString("en-US"),
    input: summary.input.toLocaleString("en-US"),
    cacheWrite: summary.cacheWrite.toLocaleString("en-US"),
    cacheRead: summary.cacheRead.toLocaleString("en-US"),
    output: summary.output.toLocaleString("en-US"),
    events: summary.billableEvents
  });
  const status = priceManager.getStatus();
  const failed = status.state === "unavailable";
  errorEl.hidden = !failed;
  errorEl.textContent = failed ? t("price.status.unavailable", { reason: priceErrorText(status.error) }) : "";
}

/**
 * 价卡管理器回调：目录替换才整页重算，单纯状态变化只刷新状态展示
 * 未加载完成时用户已拖入的 pendingPrice 会在有效目录到达后自动进入 analysis
 *
 * @param {object} event manager 发出的 { type, state, catalog, error } 事件
 */
function handlePriceChange(event) {
  if (event.error && event.error !== lastLoggedError) {
    console.error("[price-card]", event.error.code || "unknown", event.error.message || event.error);
    lastLoggedError = event.error;
  }
  if (event.type === "catalog") {
    if (mode === "pendingPrice" && event.catalog) mode = "analysis";
    paint();
    return;
  }
  renderPriceStatusBar();
  if (mode === "pendingPrice") renderPendingPrice();
  if (mode === "analysis") syncChrome();
}

const priceManager = new PriceCardManager({ onChange: handlePriceChange });

/**
 * 显示或隐藏 usage CSV 解析错误条
 *
 * @param {string} message 错误信息；空串表示清除
 */
function showError(message) {
  const bar = document.getElementById("errorBar");
  bar.hidden = !message;
  bar.textContent = message || "";
}

/**
 * 计算 usage 记录的本地日期起止边界
 *
 * @param {object[]} rows usage CSV 记录
 * @returns {{start: string, end: string}|null} 日期边界或 null
 */
function fileBoundsOf(rows) {
  let start = null;
  let end = null;
  rows.forEach((row) => {
    const key = eventDateKey(row.Date);
    if (!key) return;
    if (!start || key < start) start = key;
    if (!end || key > end) end = key;
  });
  return start && end ? { start, end } : null;
}

/**
 * 按当前查看时间范围过滤已读取的 usage 记录
 *
 * @returns {object[]} 当前 viewRange 内的记录
 */
function filteredRecords() {
  if (!records || !viewRange) return [];
  return records.filter((row) => {
    const key = eventDateKey(row.Date);
    return key && key >= viewRange.start && key <= viewRange.end;
  });
}

/**
 * 按当前活动 PriceCatalog 计算所选时间范围的汇总
 * 无活动价卡时返回 null，绝不返回伪 $0 汇总
 *
 * @returns {object|null} 带 pricing 版本快照的汇总结果
 */
function currentSummary() {
  const catalog = priceManager.getCatalog();
  if (!records || !viewRange || !catalog) return null;

  const filtered = filteredRecords();
  if (!filtered.length) {
    return {
      empty: true,
      totalCost: 0,
      firstPartyCost: 0,
      apiCost: 0,
      firstPartyShare: 0,
      apiShare: 0,
      billableEvents: 0,
      unmatchedEvents: 0,
      unpricedEvents: 0,
      unpricedTokens: 0,
      unpricedShare: 0,
      unpriced: [],
      unmatched: [],
      maxModeCostShare: 0,
      cacheHitRate: 0,
      avgDailyCost: 0,
      avgCostPerEvent: 0,
      dateRange: { ...viewRange },
      daily: [],
      models: [],
      composition: [],
      favorites: { byCost: {}, byTokens: {}, costTokenMismatch: false },
      peakDay: null,
      dominantPoolKey: "firstParty",
      dominantPoolShare: 0,
      pricing: buildPricingMeta(catalog)
    };
  }
  const summary = aggregate(filtered, catalog);
  summary.pricing = buildPricingMeta(catalog);
  return summary;
}

/**
 * 按当前模式重绘页面：entry、pendingPrice 或 analysis
 */
function paint() {
  /* 2026-12-29 同步模式与选中态：priceId 仍在当前目录即保留选择，不随区间无事件或未定价清空 */
  if (mode === "analysis" && !priceManager.getCatalog()) {
    mode = records ? "pendingPrice" : "entry";
  }
  const summary = mode === "analysis" ? currentSummary() : null;
  const activeCatalog = priceManager.getCatalog();
  if (selectedPriceId && (!activeCatalog || !activeCatalog.byPriceId.has(selectedPriceId))) {
    selectedPriceId = null;
  }
  if (summary && selectedDate && !(summary.daily || []).some((day) => day.date === selectedDate)) {
    selectedDate = null;
  }

  /* 切换容器可见性 */
  const entry = document.getElementById("entry");
  const pending = document.getElementById("pricePending");
  const bento = document.getElementById("bento");
  const picker = document.getElementById("viewPicker");
  entry.hidden = mode !== "entry";
  pending.hidden = mode !== "pendingPrice";
  bento.hidden = mode !== "analysis";
  picker.hidden = mode !== "analysis" && mode !== "pendingPrice";

  /* 渲染当前视图与全局价卡状态 */
  if (summary) {
    renderBento(summary, {
      selectedPriceId,
      selectedDate,
      chartMode,
      metric,
      tab,
      range: viewRange,
      onSelectDate: (date) => {
        selectedPriceId = null;
        selectedDate = selectedDate === date ? null : date;
        paint();
      }
    });
  }
  if (mode === "pendingPrice") renderPendingPrice();
  renderPriceStatusBar();
  syncChrome();
}

/**
 * 同步顶部按钮、时间预设、下载区间文案与禁用状态
 */
function syncChrome() {
  document.querySelectorAll("#viewPicker [data-preset]").forEach((button) => {
    const id = button.getAttribute("data-preset");
    button.textContent = t("bento.preset." + id);
    button.classList.toggle("is-on", Boolean(fileBounds && sameRange(viewRange, presetWithin(id, fileBounds))));
  });
  document.querySelectorAll("#downloadPicker [data-preset]").forEach((button) => {
    const id = button.getAttribute("data-preset");
    button.textContent = t("bento.preset." + id);
    button.classList.toggle("is-on", sameRange(downloadRange, presetWithin(id, downloadBounds())));
  });
  const viewLabel = document.getElementById("viewRangeLabel");
  if (viewRange) viewLabel.textContent = slashDate(viewRange.start) + " – " + slashDate(viewRange.end);
  const downloadLabel = document.getElementById("downloadRangeLabel");
  downloadLabel.textContent = slashDate(downloadRange.start) + " – " + slashDate(downloadRange.end);
  document.getElementById("downloadDays").textContent = t("range.days", { n: inclusiveDays(downloadRange.start, downloadRange.end) });
  document.getElementById("langBtn").textContent = getLocale() === "zh" ? "EN" : "中";

  const replaceBtn = document.getElementById("replaceBtn");
  const exportBtn = document.getElementById("exportBtn");
  const backBtn = document.getElementById("backBtn");
  replaceBtn.hidden = mode === "entry";
  exportBtn.hidden = mode !== "analysis";
  backBtn.hidden = mode !== "entry" || !records;
  replaceBtn.textContent = busy ? t("action.parsing") : t("action.replaceCsv");
  exportBtn.textContent = busy ? t("action.exporting") : t("action.exportReport");
  replaceBtn.disabled = busy;
  exportBtn.disabled = busy || !priceManager.getCatalog();

  document.querySelectorAll("[data-chart-mode]").forEach((button) => {
    button.classList.toggle("is-on", button.getAttribute("data-chart-mode") === chartMode);
  });
  document.querySelectorAll("#bento [data-metric]").forEach((button) => {
    button.classList.toggle("is-on", button.getAttribute("data-metric") === metric);
  });
  const download = document.getElementById("downloadCsv");
  download.href = buildExportUsageEventsCsvUrlForRange(downloadRange.start, downloadRange.end);
}

/**
 * 设置新的查看时间范围并重绘
 *
 * @param {{start: string, end: string}} next 新的起止日期
 */
function setViewRange(next) {
  viewRange = next;
  selectedDate = null;
  closeCalendar();
  paint();
}

/**
 * 本地读取并解析用户拖入的 usage CSV，不向外发送文件内容
 * 有活动价卡直接进入估算；无价卡进入 pendingPrice 并仅展示 Token，价卡到达后自动估算
 *
 * @param {File} file 用户选择的 CSV 文件
 */
function handleFile(file) {
  if (!file || busy) return;
  showError("");
  if (!file.size) {
    showError(t("error.emptyFile"));
    return;
  }
  busy = true;
  syncChrome();
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = String(reader.result || "");
      if (!text.trim()) throw new Error(t("error.emptyContent"));
      const parsed = parseCsv(text);
      if (!parsed.records || !parsed.records.length) throw new Error(t("error.noRows"));
      const missing = REQUIRED_COLUMNS.filter((col) => !parsed.headers.includes(col));
      if (missing.length) throw new Error(t("error.missingCols", { cols: missing.join(", ") }));
      const bounds = fileBoundsOf(parsed.records);
      if (!bounds) throw new Error(t("error.parseFailed"));

      records = parsed.records;
      fileBounds = bounds;
      viewRange = { ...bounds };
      selectedPriceId = null;
      selectedDate = null;
      tab = "models";
      mode = priceManager.getCatalog() ? "analysis" : "pendingPrice";
      paint();
      /* 2026-12-29 仅尚未发起检查时补刷价卡；unavailable 保持失败与重试入口，不在拖入时静默重刷闪烁 */
      if (priceManager.getStatus().state === "idle") void priceManager.refresh();
    } catch (err) {
      showError(err.message || t("error.parseFailed"));
    } finally {
      busy = false;
      syncChrome();
    }
  };
  reader.onerror = () => {
    busy = false;
    showError(t("error.readFailed"));
    syncChrome();
  };
  reader.readAsText(file, "UTF-8");
}

/**
 * 绑定拖拽、上传、时间筛选、图表切换、导出与语言切换事件
 */
function bindUi() {
  const input = document.getElementById("fileInput");
  const drop = document.getElementById("dropZone");
  const viewPicker = document.getElementById("viewPicker");
  const downloadPicker = document.getElementById("downloadPicker");

  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    input.click();
  });
  input.addEventListener("change", () => {
    handleFile(input.files && input.files[0]);
    input.value = "";
  });
  ["dragenter", "dragover"].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add("is-over");
    });
  });
  ["dragleave", "drop"].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      if (name === "dragleave") drop.classList.remove("is-over");
    });
  });
  drop.addEventListener("drop", (event) => {
    drop.classList.remove("is-over");
    handleFile(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]);
  });

  document.getElementById("priceRetry").addEventListener("click", () => {
    void priceManager.refresh();
  });
  document.getElementById("replaceBtn").addEventListener("click", () => {
    mode = "entry";
    closeCalendar();
    paint();
  });
  document.getElementById("backBtn").addEventListener("click", () => {
    if (!records) return;
    mode = priceManager.getCatalog() ? "analysis" : "pendingPrice";
    closeCalendar();
    paint();
  });
  document.getElementById("exportBtn").addEventListener("click", async () => {
    const summary = currentSummary();
    if (!summary || summary.empty || busy || !summary.pricing) return;
    busy = true;
    syncChrome();
    try {
      await exportReportImage({ summary });
    } catch (err) {
      showError(err.message || t("export.error.failed"));
    } finally {
      busy = false;
      syncChrome();
    }
  });
  document.getElementById("langBtn").addEventListener("click", () => {
    setLocale(getLocale() === "zh" ? "en" : "zh");
  });

  viewPicker.addEventListener("click", (event) => {
    const preset = event.target.closest("[data-preset]");
    if (preset && fileBounds) {
      setViewRange(presetWithin(preset.getAttribute("data-preset"), fileBounds));
      return;
    }
    if (event.target.closest("#viewCalBtn") && fileBounds) {
      openCalendar({
        anchor: viewPicker,
        range: viewRange,
        bounds: fileBounds,
        presetIds: VIEW_PRESETS,
        onChange: setViewRange
      });
    }
  });

  downloadPicker.addEventListener("click", (event) => {
    const preset = event.target.closest("[data-preset]");
    if (preset) {
      downloadRange = presetWithin(preset.getAttribute("data-preset"), downloadBounds());
      closeCalendar();
      paint();
      return;
    }
    if (event.target.closest("#downloadCalBtn")) {
      openCalendar({
        anchor: downloadPicker,
        range: downloadRange,
        bounds: downloadBounds(),
        presetIds: DOWNLOAD_PRESETS,
        onChange: (next) => {
          downloadRange = next;
          paint();
        }
      });
    }
  });

  document.getElementById("bento").addEventListener("click", (event) => {
    const tabBtn = event.target.closest("[data-tab]");
    if (tabBtn) {
      tab = tabBtn.getAttribute("data-tab");
      paint();
      return;
    }
    if (event.target.closest("[data-clear-model]")) {
      selectedPriceId = null;
      paint();
      return;
    }
    if (event.target.closest("[data-clear-day]")) {
      selectedDate = null;
      paint();
      return;
    }
    const modeBtn = event.target.closest("[data-chart-mode]");
    if (modeBtn) {
      chartMode = modeBtn.getAttribute("data-chart-mode");
      paint();
      return;
    }
    const metricBtn = event.target.closest("[data-metric]");
    if (metricBtn) {
      metric = metricBtn.getAttribute("data-metric");
      paint();
      return;
    }
    const modelBtn = event.target.closest("[data-model]");
    if (modelBtn) {
      const priceId = modelBtn.getAttribute("data-model");
      selectedDate = null;
      selectedPriceId = selectedPriceId === priceId ? null : priceId;
      paint();
    }
  });

  onLocaleChange(() => paint());
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void priceManager.refresh();
  });
}

initI18n();
bindUi();
paint();
void priceManager.start();
