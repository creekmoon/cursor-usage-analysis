import {
  PRICE_CARD_STORAGE_KEY,
  PriceCardError,
  buildPriceCatalog,
  compareCardRevisions,
  decodePriceCardSnapshot,
  encodePriceCardSnapshot,
  fetchRawPriceCard,
  parsePriceCardCsv
} from "./price-card.js";

/**
 * 价卡加载、持久化快照与最新版本刷新协调器
 * 只在完整校验通过后替换活动 PriceCatalog；失败保留旧版并切换为 stale/unavailable
 */
export class PriceCardManager {
  /**
   * 创建价卡管理器
   *
   * @param {object} options 依赖注入项：storage（默认 localStorage）、fetchImpl、timeoutMs、now、onChange 回调
   */
  constructor({ storage, fetchImpl, timeoutMs, now, onChange } = {}) {
    if (storage !== undefined) {
      this.storage = storage;
    } else {
      try {
        this.storage = globalThis.localStorage || null;
      } catch {
        this.storage = null;
      }
    }
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.now = typeof now === "function" ? now : () => new Date().toISOString();
    this.onChange = typeof onChange === "function" ? onChange : null;
    this.state = "idle";
    this.catalog = null;
    this.generation = 0;
    this.lastError = null;
    this.cacheSaveFailed = false;
    this.lastCheckedAt = "";
    this.inFlight = null;
    this.startPromise = null;
    this.destroyed = false;
  }

  /**
   * 启动价卡恢复与后台刷新
   * 多次调用共享同一启动 Promise，不会重复读取或并发下载
   *
   * @returns {Promise<void>} 首轮缓存恢复与刷新检查完成后 resolve
   */
  start() {
    if (this.destroyed) return Promise.resolve();
    if (this.startPromise) return this.startPromise;
    this.startPromise = (async () => {
      await this.restoreCachedSnapshot();
      if (this.destroyed) return;
      await this.refresh();
    })();
    return this.startPromise;
  }

  /**
   * 触发一次上游价卡更新检查
   * 在途刷新未完成时直接复用同一 Promise，避免并发刷新乱序覆盖
   *
   * @returns {Promise<void>} 本轮检查结束（无论成功或进入兜底）后 resolve
   */
  refresh() {
    if (this.destroyed) return Promise.resolve();
    if (this.inFlight) return this.inFlight;

    /* 先登记在途 Promise 再发通知，防止回调内重入 refresh 绕过幂等 */
    const task = Promise.resolve().then(() => this.runRefreshCycle()).finally(() => {
      if (this.inFlight === task) this.inFlight = null;
    });
    this.inFlight = task;
    this.state = this.catalog ? "checking" : "loading";
    this.lastError = null;
    this.emitChange("status");
    return task;
  }

  /**
   * 获取当前可用的活动价卡目录
   *
   * @returns {object|null} 当前 PriceCatalog；从未成功加载时为 null
   */
  getCatalog() {
    return this.catalog;
  }

  /**
   * 获取当前价卡加载状态快照
   *
   * @returns {{state: string, error: Error|null, cacheSaveFailed: boolean, lastCheckedAt: string}} 状态、错误与检查时间
   */
  getStatus() {
    return {
      state: this.state,
      error: this.lastError,
      cacheSaveFailed: this.cacheSaveFailed,
      lastCheckedAt: this.lastCheckedAt
    };
  }

  /**
   * 等待直到存在可用于估价的价卡目录
   * unavailable 立即抛带 code 错误；loading/checking 等待在途刷新后按结果返回或抛错；stale/latest 有目录立即返回；idle 补刷一次
   *
   * @returns {Promise<object>} 可继续用于 aggregate 的 PriceCatalog
   */
  async waitForCatalog() {
    /* 2026-12-29 已判定不可用时立即抛出原错误，不在等待接口内隐式重发请求 */
    if (this.state === "unavailable") {
      throw this.lastError || new PriceCardError("unavailable", "价卡当前不可用");
    }

    /* 等待在途刷新并按可用性返回或抛错 */
    if (this.inFlight) await this.inFlight;
    if (this.catalog && (this.state === "latest" || this.state === "stale" || this.state === "checking")) return this.catalog;
    if (this.state === "idle" && !this.destroyed) await this.refresh();
    if (this.catalog) return this.catalog;
    throw this.lastError || new PriceCardError("unavailable", "价卡当前不可用");
  }

  /**
   * 停止后续状态提交
   * 在途请求完成后不再覆盖状态或触发回调
   */
  destroy() {
    this.destroyed = true;
  }

  /**
   * 从 localStorage 恢复上一次完整校验通过的快照
   * 快照损坏时仅在存储原文未变时清理该 key；解码期间已有更新目录提交时，晚到缓存不再覆盖内存
   *
   * @returns {Promise<void>} 缓存恢复尝试结束后 resolve，内部异常不外抛
   */
  async restoreCachedSnapshot() {
    if (!this.storage) return;
    let raw = null;
    try {
      raw = this.storage.getItem(PRICE_CARD_STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    const genAtStart = this.generation;

    try {
      const snapshot = await decodePriceCardSnapshot(raw);
      /* 2026-12-29 仅当解码期间无更新目录提交时才应用缓存，避免晚到旧缓存覆盖新价卡 */
      if (this.destroyed || this.generation !== genAtStart) return;
      const { rows } = parsePriceCardCsv(snapshot.csvText);
      const catalog = buildPriceCatalog(rows, snapshot);
      this.catalog = catalog;
      this.generation += 1;
      this.state = "checking";
      this.lastError = null;
      this.emitChange("catalog");
    } catch (error) {
      if (this.destroyed) return;
      /* 2026-12-29 只删除与读取原文一致的坏缓存，避免误删并发写入的新快照 */
      try {
        if (this.storage.getItem(PRICE_CARD_STORAGE_KEY) === raw) this.storage.removeItem(PRICE_CARD_STORAGE_KEY);
      } catch {
        /* 存储不可写时只放弃坏缓存，不影响内存流程 */
      }
      if (this.generation === genAtStart) this.catalog = null;
    }
  }

  /**
   * 将新验证通过的价卡快照写入持久化存储
   * 配额满、隐私模式或序列化失败都在内部兜住，仅通过返回值告知调用方
   *
   * @param {object} snapshot 由 fetchRawPriceCard 校验产出的完整快照
   * @returns {boolean} 写入成功返回 true；未保存离线副本返回 false
   */
  persistSnapshot(snapshot) {
    if (!this.storage) return false;
    try {
      this.storage.setItem(PRICE_CARD_STORAGE_KEY, encodePriceCardSnapshot(snapshot));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 执行一轮“拉取上游 raw CSV → 校验 → 原子替换或保留旧版”的刷新流程
   * 所有失败在内部归一化为 PriceCardError 并驱动状态机，不向外抛出未处理拒绝
   */
  async runRefreshCycle() {
    try {
      const { snapshot, catalog } = await fetchRawPriceCard({
        fetchImpl: this.fetchImpl,
        timeoutMs: this.timeoutMs,
        now: this.now
      });
      if (this.destroyed) return;

      /* 与当前活动目录比较修订号，禁止静默降级或同号不同内容 */
      if (this.catalog) {
        const cmp = compareCardRevisions(snapshot.cardRevision, this.catalog.cardRevision);
        if (cmp < 0) {
          throw new PriceCardError("remote-regression", `远端修订号 ${snapshot.cardRevision} 早于当前 ${this.catalog.cardRevision}`);
        }
        if (cmp === 0) {
          if (snapshot.sha256 !== this.catalog.sha256) {
            throw new PriceCardError("sha256-mismatch", `同一修订号 ${snapshot.cardRevision} 的内容摘要发生变化`);
          }
          this.state = "latest";
          this.lastError = null;
          this.lastCheckedAt = this.now();
          this.emitChange("status");
          return;
        }
      }

      /* 新版本完整有效后才原子替换并持久化 */
      this.cacheSaveFailed = !this.persistSnapshot(snapshot);
      this.catalog = catalog;
      this.generation += 1;
      this.state = "latest";
      this.lastError = null;
      this.lastCheckedAt = this.now();
      this.emitChange("catalog");
    } catch (error) {
      if (this.destroyed) return;
      this.lastError = error instanceof PriceCardError
        ? error
        : new PriceCardError("network", error && error.message ? error.message : "价卡刷新失败", { cause: error });
      this.state = this.catalog ? "stale" : "unavailable";
      this.lastCheckedAt = this.now();
      this.emitChange("status");
    }
  }

  /**
   * 向页面发送状态或目录变更通知
   * 回调异常不反噬状态机，目录字段在事件中一并提供便于调用方重算
   *
   * @param {string} type 变更类型：catalog 表示活动目录已替换，status 表示仅状态变化
   */
  emitChange(type) {
    if (!this.onChange || this.destroyed) return;
    const event = {
      type,
      state: this.state,
      catalog: this.catalog,
      error: this.lastError,
      cacheSaveFailed: this.cacheSaveFailed,
      lastCheckedAt: this.lastCheckedAt
    };
    try {
      this.onChange(event);
    } catch (error) {
      console.error("[price-card] 状态订阅回调执行异常", error);
    }
  }
}
