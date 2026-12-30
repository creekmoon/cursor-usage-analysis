---
description: 核对 Cursor 官网价格来源、上游 llm-rate-card 公开 CSV 价卡与本仓本地补充价/计费规则
triggers: 核对价格, 更新价表, 更新价卡, 更新计算公式, models-and-pricing, price-card, 本地补充价, 长上下文, Fast
---

# 官网价表核对

本仓不再维护完整静态 `PRICING_TABLE`。Cursor 价格事实仍取自上游公共仓库 [`creekmoon/llm-rate-card`](https://github.com/creekmoon/llm-rate-card) 的 `price-card.csv`（取 `product=cursor`、`region=global` 行），本仓页面每次进入直接读取 `raw.githubusercontent.com` 上的 `main` 版本（上游 Release 自动发布流程与本仓运行解耦，本仓不再要求先发布 Release）。

本文件规定两件事：如何核对上游价卡在本仓被正确使用，以及如何核对仅存的本地补充价与消费方规则。文中的示例数字只用于说明结构，当前价格一律以实际拉取的上游 CSV 与官网为准。

## 一、价格来源与维护边界

1. **官网价格改动必须进上游，不要复制回本仓**：发现 Cursor/Grok Build 官网调价或新型号时，到 `llm-rate-card` 仓库按其 `AGENTS.md`、`rules/价卡更新_rule.md` 和 `rules/价卡格式_rule.md` 核查并更新 `price-card.csv`、递增 `card_revision`、写 `CHANGELOG.md`，经用户确认推送到 `main`。递增 `card_revision` 对本仓的防回退与同号防串改是必需的：本仓靠它识别新旧并拒绝同修订号不同内容覆盖；推送 `main` 后页面在 CDN 缓存窗口后即可读取，上游是否另发 Release 不影响本仓读取。
2. **只从 `raw.githubusercontent.com` 取价**：浏览器只 `GET` `https://raw.githubusercontent.com/creekmoon/llm-rate-card/main/price-card.csv`（`cache: "no-cache"`、`credentials: "omit"`、单请求 10 秒超时、最大 2 MiB），不请求 `api.github.com`、不请求 `releases/download` 跳转地址或 HTML 页面做 `fetch`；接受 `raw` CDN 分钟级缓存延迟。`github.com/.../blob/...` 只允许作为人看的网页，绝不作 `fetch` 数据源。
3. **本地只保留两类补充价**（`js/pricing.js` 的 `LOCAL_PRICE_SUPPLEMENTS`）：
   - `Auto`：上游契约明确不收路由伪模型单价。本地沿用固定估算价，`isAuto: true` 表示 Input 与 Cache Write 合并按 input 价计，归第一方池（`pool: "firstParty"`）。
   - `Composer 1`：上游未收录的历史 SKU。本地保留历史估算价与 `same_as_input` 缓存写口径，归 API 池（`pool: "api"`）。
   - 若未来上游开始收录并官方核证了这两个条目，应先移除本地同名补充再切换，避免重复归属。除这两条外，不得向 `LOCAL_PRICE_SUPPLEMENTS` 添加第三个常规模型价格。

## 二、官网核对要点（供上游维护与本地复核共用）

核对官网时记住这些已验证的坑（数字会过期，规则不过期）：

- 总表 Markdown（`https://docs.grok.com/build/agents-window/models-and-pricing.md`）包含默认折叠行；页面 HTML 默认只展开前几行。`llms.txt` 列出模型专页索引。
- 备注出现 Fast、long context、higher rates、introductory、promotional 而总表没单列时，必须打开模型专页的 **HTML** `<table>` 抽取行；`.md` 常把价表丢掉只剩 "rates below"。
- HTML 价格常被拆成 `$<!-- -->12.5`，解析前去掉标签。
- 不把不规则公布价强行收成统一倍率（例如 GPT-5.5 Fast 专页是 2.5 倍而不是猜的 2 倍；Fast 长上下文只有官方明确列出时才建目标行，不自行乘）。
- 不要按日期在消费方代码里自动切换促销价；当前生效价格由上游 CSV 行的牌价和 `checked_at` 维护。`lifecycle` / `valid_to` 混含模型关停/退役日，消费方不按它们自动过滤或换价。

## 三、本仓计费与匹配语义

- **单位**：美元 / 百万 token。四个分项：`input`、`cacheWrite`、`cacheRead`、`output`。
- **三种价格模式严格区分**：
  - `fixed`（含 `0`）：固定单价；`0` 只有官方明确免费才是免费。
  - `same_as_input`：按该行输入价计费（上游 `product=cursor` 对官网 Cache write `-` 的映射），适配为 `cacheWriteMode: "same_as_input"`、`cacheWrite: null`。
  - `unpriced`：官方未单列价格。对应分项用量 `> 0` 时整条事件计入 `unpricedEvents` / `unpriced`，**既不按输入价算，也不显示 `$0`**。用量为 `0` 的未定价分项不影响该事件其它分项正常计价。
- **用量池**：`FIRST_PARTY_MODELS`（当前为 `composer-2.5`、`grok-4.5`、`grok-4.6`、`grok-4.7`）归 `firstParty`，其余远程行归 `api`，本地 Auto 归 `firstParty`、Composer 1 归 `api`。不要解析 `note` 里的“第一方”字样猜池（LiteLLM“第一方行”会造成误判）。
- **匹配**：`display_name` 仅作展示，不进索引；`aliases` 精确匹配优先，保留本地思考后缀剥离（`high`、`xhigh`、`max` 等）、`fast` 精确价档优先、`cursor` 前缀剥离与逐段截尾。跨 `priceId` 的归一化键冲突必须整份拒绝。
- **长上下文**：`applyLongContext(entry, tokens, byPriceId)` 只查当前 catalog 的 `byPriceId`，`longContext.toPriceId` 指向目标 `price_id`。
  - 输入长度 = 未缓存输入 + 缓存写入 + 缓存读取（输出不算）。
  - `inputLength <= above` 留原档，`> above` 整请求四个分项全部换成目标行。
  - 目标行必须在同一 catalog 内，同 `product/region/model` 且自身不再带长上下文（构建 catalog 前已校验，缺目标不得静默退回基础档）。
- **不补进公式的费用**：团队 Cursor Token Rate（$0.25/1M）、旧请求制 Max Mode +20%、区域 +10%、图像输出单独费率。未匹配到任何条目的 CSV 模型沿用本地规则：计事件、估算 `$0` 并放入 `unmatched`（与“未定价 `unpriced`”区分）。

## 四、版本、缓存与展示核对

- 同 revision、同 SHA-256 的重复检查只更新状态为 `latest`，不重建索引、不清除用户的模型/日期筛选。
- 远端 revision 早于本地缓存时拒绝降级（`stale` + `remote-regression`）；上游修正错误必须递增并推送更高 `card_revision`。
- 下载失败且有缓存时继续估算，状态条与导出图片都必须标明此前版本的 `card_revision` 且写明**非本次最新**；首次无缓存失败只显示 Token，不出现 `$0` 总费用。
- 导出图片 footer 必须携带本次计算 `summary.pricing` 中的 `cardRevision`、来源链接 `url`、下载时间 `downloadedAt` 和 `latest`/`stale` 状态；中英文文案在 `js/i18n.js` 成对修改。

## 五、改完要跑的检查

在本仓根目录执行：

```bash
npm test
npm run test:live
```

- `npm test` 必须全离线通过，覆盖：严格 28 列解析、产品过滤、aliases/思考后缀/Fast 匹配、长上下文等于门槛与多 1 Token、缓存计入而输出不计入、`fixed`/`same_as_input`/`unpriced` 区分、金样费用、仅请求固定 raw 地址、CSV 契约与本地快照 SHA256 自校验、缓存与状态机竞态。
- `npm run test:live` 只读核对真实 `raw.githubusercontent.com` 上 `main` CSV 的 28 列契约、cursor/global 行、长上下文引用与计费公式一致性，且不访问 `api.github.com`。不要为了让测试变绿而放宽契约或编造价格。
