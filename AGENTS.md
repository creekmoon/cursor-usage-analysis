# AGENTS.md

本仓是本地的 Cursor 用量花费估算器（GitHub Pages 静态站，无构建步骤）。页面入口在 `js/main.js`，价卡下载与校验在 `js/price-card.js` 与 `js/price-card-manager.js`，匹配在 `js/match.js`，汇总在 `js/aggregate.js`，纯浏览器 ES Module。

## 任务开始前

列出 `rules/` 下的规则文件，按文件名和文首 `description` / `triggers` 对照当前任务。对上了就先读完那份规则，再改代码。

核对官网价格、价卡来源、本地补充价或计算公式时，先读 `rules/官网价表核对_rule.md`。

## 价卡边界（重要）

- **不在本仓维护完整内部价表**：价格事实来自上游 [`creekmoon/llm-rate-card`](https://github.com/creekmoon/llm-rate-card) `main` 分支的公开 `price-card.csv`（`product=cursor`、`region=global` 行），不要重新把完整静态 `PRICING_TABLE` 写回 `js/pricing.js`。
- **只从 `raw.githubusercontent.com` 取价**：页面只请求固定地址 `https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv`（`cache: "no-cache"`），不请求 `api.github.com`，也不用 `releases/download` 或 HTML 页面地址做下载。接受上游 `main` 与 CDN 分钟级缓存延迟；版本新旧按 CSV 自带 `card_revision` 判断并拒绝回退。
- **本地只保留消费方规则**：`LOCAL_PRICE_SUPPLEMENTS` 仅放上游契约排除的 `Auto` 和 `Composer 1`；`FIRST_PARTY_MODELS` 与本地模糊匹配规则留在本仓。不要把这些策略塞回公共 CSV。
- **不冒充 `$0`**：`unpriced`（未定价）与 `same_as_input`（按输入价）严格分开；无价卡（`pendingPrice` / `unavailable`）只显示 Token，不显示美元估算。
- **用户数据不出本机**：用户的 usage CSV 只在 `FileReader` 本地解析；外发请求只能包含对上游公开 raw CSV 的下载。

## 模块职责

- `js/pricing.js`：共享常量、本地补充价格 `LOCAL_PRICE_SUPPLEMENTS`、用量池映射 `FIRST_PARTY_MODELS`、基于 `priceId` 的 `applyLongContext(entry, tokens, byPriceId)`。
- `js/price-card.js`：严格 28 列 CSV 解析与契约校验、`buildPriceCatalog`、固定 raw CSV 下载与本地快照编解码。
- `js/price-card-manager.js`：`PriceCardManager` 状态机（`idle/loading/checking/latest/stale/unavailable`）、`localStorage` 缓存、刷新去重和 revision 防回退。
- `js/match.js`：按 `aliases` 建索引（`display_name` 不作身份键）及本地思考档位/Fast/cursor 前缀匹配。
- `js/aggregate.js`：按 `priceId` 聚合、长上下文换档、`unpriced` 归集与无价的 `summarizeTokenUsage`。
- `js/main.js` / `js/bento.js` / `js/export-report.js` / `js/i18n.js`：页面状态、视图渲染、带价卡版本落款的导出与中英文文案（zh/en 必须成对修改）。

## 规则文件清单

- `rules/官网价表核对_rule.md`：上游价卡维护边界、本地补充价与长上下文/计费语义核对规则。

## 验证

```bash
npm test          # 离线单元测试，改 js/ 后必跑
npm run test:live # 真实上游 main raw CSV 只读验收（联网，仅访问 raw.githubusercontent.com）
```

代码风格遵循 `creekmoon-code-style`：方法按 0–4 分区组织、阶段注释用 `/* ... */`、每个函数写中文 JSDoc、主流程优先且不过度抽取单行私有方法。
