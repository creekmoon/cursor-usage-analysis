import { t } from "./i18n.js";

export const PROJECT_URL = "https://github.com/creekmoon/cursor-usage-analysis";

const HTML2CANVAS_SRC = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js";
const CAPTURE_WIDTH = 1180;

let html2canvasPromise = null;

function loadHtml2Canvas() {
  if (typeof window.html2canvas === "function") {
    return Promise.resolve(window.html2canvas);
  }
  if (html2canvasPromise) return html2canvasPromise;

  html2canvasPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${HTML2CANVAS_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => {
        if (typeof window.html2canvas === "function") resolve(window.html2canvas);
        else reject(new Error(t("export.error.failed")));
      });
      existing.addEventListener("error", () => reject(new Error(t("export.error.failed"))));
      return;
    }
    const script = document.createElement("script");
    script.src = HTML2CANVAS_SRC;
    script.async = true;
    script.onload = () => {
      if (typeof window.html2canvas === "function") resolve(window.html2canvas);
      else reject(new Error(t("export.error.failed")));
    };
    script.onerror = () => {
      html2canvasPromise = null;
      reject(new Error(t("export.error.failed")));
    };
    document.head.appendChild(script);
  });

  return html2canvasPromise;
}

/**
 * 组装导出图片底部用于说明价卡版本的纯文本行
 * 只读取本次计算附带的 summary.pricing，保证导出快照与实际计费版本一致
 *
 * @param {object} summary 含 pricing 元数据的汇总结果（由 currentSummary 产生）
 * @returns {{pricingLine: string, sourceLine: string}} 价卡版本状态行与来源链接行
 */
export function buildPricingMetaLines(summary) {
  const pricing = summary?.pricing;
  if (!pricing || !pricing.cardRevision || !pricing.url) {
    throw new Error(t("export.error.noPricing"));
  }
  const stateLabel = pricing.status === "latest" ? t("export.footer.pricingLatest") : t("export.footer.pricingStale");
  const downloadedText = pricing.downloadedAt ? String(pricing.downloadedAt).replace("T", " ").slice(0, 16) : "—";
  const pricingLine = [
    t("export.footer.pricing", { revision: pricing.cardRevision }),
    stateLabel,
    t("export.footer.downloadedAt", { time: downloadedText })
  ].join(" · ");
  const sourceLine = summary.unpricedEvents > 0
    ? `${pricing.url} · ${t("export.footer.unpricedNote", { n: summary.unpricedEvents })}`
    : String(pricing.url || "");
  return { pricingLine, sourceLine };
}

/**
 * 构建导出图片的页脚 DOM，包含免责说明、价卡版本来源与项目链接
 *
 * @param {object} summary 已通过 pricing 校验的汇总结果
 * @returns {HTMLElement} 页脚节点
 */
function buildFooter(summary) {
  const footer = document.createElement("footer");
  footer.className = "export-footer";

  const title = document.createElement("p");
  title.className = "export-footer-title";
  title.textContent = t("export.footer.title");

  const meta = document.createElement("p");
  meta.className = "export-footer-meta";
  const range = summary?.dateRange;
  const rangeText = range?.start && range?.end
    ? `${range.start} → ${range.end}`
    : "";
  const parts = [t("export.footer.disclaimer")];
  if (rangeText) parts.push(rangeText);
  meta.textContent = parts.join(" · ");

  const { pricingLine, sourceLine } = buildPricingMetaLines(summary);
  const versionMeta = document.createElement("p");
  versionMeta.className = "export-footer-meta";
  versionMeta.textContent = pricingLine;

  const sourceMeta = document.createElement("p");
  sourceMeta.className = "export-footer-meta";
  sourceMeta.textContent = sourceLine;

  const link = document.createElement("a");
  link.className = "export-footer-link";
  link.href = PROJECT_URL;
  link.textContent = t("export.footer.linkLabel");
  link.setAttribute("rel", "noopener noreferrer");

  footer.appendChild(title);
  footer.appendChild(meta);
  footer.appendChild(versionMeta);
  footer.appendChild(sourceMeta);
  footer.appendChild(link);
  return footer;
}

function prepareExportClone(root) {
  root.querySelectorAll("[data-export-hide]").forEach((el) => {
    el.remove();
  });
  root.querySelectorAll(".dx-tip, .dx-pop").forEach((el) => el.remove());
}

function createCaptureRoot(resultsEl, summary) {
  const root = document.createElement("div");
  root.id = "exportCaptureRoot";
  root.className = "export-capture-root";
  root.setAttribute("aria-hidden", "true");

  const panel = document.createElement("div");
  panel.className = "export-capture-panel";

  const clone = resultsEl.cloneNode(true);
  prepareExportClone(clone);
  panel.appendChild(clone);
  panel.appendChild(buildFooter(summary));
  root.appendChild(panel);
  document.body.appendChild(root);
  return root;
}

function buildFileName(summary) {
  const range = summary?.dateRange;
  if (range?.start && range?.end) {
    return `cursor-usage-report_${range.start}_${range.end}.png`;
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `cursor-usage-report_${stamp}.png`;
}

function downloadCanvas(canvas, fileName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error(t("export.error.failed")));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      resolve();
    }, "image/png");
  });
}

async function renderToCanvas(html2canvas, target, scale) {
  const width = Math.max(CAPTURE_WIDTH, Math.ceil(target.scrollWidth || CAPTURE_WIDTH));
  return html2canvas(target, {
    backgroundColor: "#F1F3F6",
    scale,
    useCORS: true,
    logging: false,
    width,
    windowWidth: width,
    scrollX: 0,
    scrollY: 0,
    x: 0,
    y: 0,
    // html2canvas 会再克隆一层 DOM，须在这里再次放开 overflow
    onclone(_doc, cloned) {
      prepareExportClone(cloned);
    }
  });
}

/**
 * 导出当前估算结果为图片报告
 * 没有活动价卡版本信息时直接拒绝导出，避免生成无法追溯价格的账单截图
 *
 * @param {object} options 包含本次计算的 summary（必须带 pricing）
 * @returns {Promise<void>} 导出完成
 */
export async function exportReportImage({ summary }) {
  if (!summary || !summary.pricing) {
    throw new Error(t("export.error.noPricing"));
  }
  const resultsEl = document.getElementById("bento");
  if (!resultsEl) {
    throw new Error(t("export.error.failed"));
  }

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* ignore font readiness failures */
    }
  }

  const html2canvas = await loadHtml2Canvas();
  const root = createCaptureRoot(resultsEl, summary);
  const target = root.querySelector(".export-capture-panel");

  try {
    // 给浏览器一帧布局时间，避免克隆后尺寸为 0
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    let canvas;
    try {
      canvas = await renderToCanvas(html2canvas, target, 2);
    } catch (err) {
      const msg = String(err?.message || err || "");
      if (/canvas|size|memory|height|width/i.test(msg)) {
        try {
          canvas = await renderToCanvas(html2canvas, target, 1);
        } catch {
          throw new Error(t("export.error.tooLarge"));
        }
      } else {
        throw new Error(t("export.error.failed"));
      }
    }

    await downloadCanvas(canvas, buildFileName(summary));
  } finally {
    root.remove();
  }
}
