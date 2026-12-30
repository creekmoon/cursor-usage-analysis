# Cursor Usage Cost Estimator

Cursor stopped telling you how much you spent inside your plan.

Export the CSV, drop it in, get an estimate from the public price list. Runs locally in your browser, and your usage CSV is never uploaded.

It's an estimate, not a bill. Don't overthink it.

## Price card

- Price facts come from the public `price-card.csv` (`main` branch, `product=cursor` and `region=global` rows) in [`llm-rate-card`](https://github.com/creekmoon/llm-rate-card). This repository does not keep a full copy of the price table.
- Every page load downloads only that CSV from `https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv` (`cache: "no-cache"`). It never calls GitHub's API (`api.github.com`) and accepts a few minutes of CDN cache delay. Versions are identified by the CSV's `card_revision`, and an older revision never overwrites a newer local copy.
- The last fully verified price card is cached in `localStorage` (self-checked by its SHA-256 checksum). On later visits it is used immediately while the upstream CSV is checked.
- If the download fails (offline, GitHub unreachable, rate limit), estimates continue with the previously downloaded version and clearly mark it as **not confirmed latest**. If there is no cached copy yet, the page shows token totals only and does **not** show `$0` as an estimated cost.
- A few consumer-side rules stay local on purpose: `Auto` and `Composer 1` supplements, first-party vs API pool mapping, and model-name matching rules.

## Development & tests

No build step or runtime dependencies. Serve the folder with any static HTTP server.

```bash
npm test          # offline unit tests (no network)
npm run test:live # read-only checks against the real upstream raw CSV on main
```

---

# Cursor 用量花费估算

Cursor 现在不告诉你套餐里花了多少钱了。

导出 CSV 拖进来，按公开价卡估一下。全程在浏览器本地计算，你的用量 CSV 不会上传到任何地方。

估的，不是账单。别较真。

## 价卡说明

- 价格事实来自上游 [`llm-rate-card`](https://github.com/creekmoon/llm-rate-card) 的公开 `price-card.csv`（`main` 分支，取 `product=cursor`、`region=global` 的行）。本仓不再维护一份完整内部价表。
- 每次打开页面只向 `raw.githubusercontent.com` 请求该固定 CSV（`https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv`），不调用 GitHub API（`api.github.com`），接受分钟级 CDN 缓存延迟；按 CSV 自带的 `card_revision` 识别版本并防止旧版回退覆盖。
- 最后一次完整校验通过的价卡会保存在浏览器 `localStorage` 中（本地按 SHA-256 自校验），下次进入页面先按它估算，同时后台检查更新。
- 如果下载失败（断网、GitHub 不可达、触发限流），会继续按此前下载的版本估算，并明确标注**非本次最新**。如果首次访问没有缓存且下载失败，页面只展示 Token 数，**不会**用 `$0` 冒充估算费用。
- 少数消费方规则留在本地：`Auto` 和 `Composer 1` 补充价、第一方/API 用量池归类，以及模型名匹配规则。

## 开发与验证

纯静态页面，无构建步骤、无运行时依赖。用任意静态 HTTP 服务托管本目录即可。

```bash
npm test          # 离线单元测试（不访问网络）
npm run test:live # 对真实上游 main 分支 raw CSV 做只读核验
```
