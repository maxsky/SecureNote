# 02 · Cloudflare 免费资源盘点

> 核实日期：2026-11-26，以 developers.cloudflare.com 当前页面为准。官方文档没有明说、在真实账号上测过的标「实测」；还没测的标「待实测」，汇总在 [18-roadmap.md](18-roadmap.md) 第 5 节。

## 1. 用到的资源一览

| 资源 | 在本项目中的用途 | 是否必需 |
|---|---|---|
| Workers | 运行后端 API（Hono） | 必需 |
| Workers Static Assets | 托管 Web 前端的静态文件，与 API 同一个 Worker、同一个域名 | 必需 |
| D1 | 元数据、普通笔记正文、私密笔记密文、会话、分享 | 必需 |
| R2 | 附件（图片、视频、文件）及缩略图；笔记数据的定期备份 | **可选**。配置文件里不写，由部署脚本决定带不带：`yarn deploy` 检测到账号开通了 R2 就带上；Workers Builds 里默认不带。也可以部署之后在设置里填 R2 的访问密钥（见第 5 节） |
| Rate Limiting binding | 接口粗粒度限流 | 必需。免费计划可用（实测） |
| Cron Triggers | 清理过期分享、回收站、孤儿附件；启用 R2 后还负责定期备份 | 必需，只用 1 个，每 10 分钟触发一次 |
| WAF 限流规则 | 对 `/api/*` 按 IP 限流，挡在 Worker 之前 | 推荐，免费计划有 1 条 |
| Universal SSL / Custom Domain | HTTPS 证书 | 自动提供 |
| Workers Builds | 推送代码后自动构建部署 | 推荐 |
| Workers Logs | 排查问题 | 推荐 |
| Cloudflare Access | 在实例前加一层身份验证，把匿名流量挡在 Worker 之外 | 可选，推荐给担心额度被刷的部署者 |
| Email Service（发信） | 运行通知：额度告警、备份失败、新设备登录等，发到主人的邮箱 | 可选。需要一个能发信的自定义域名（开通 Email Sending，或者开启 Email Routing），见第 6.2 节 |

明确**不用**的资源：

| 资源 | 不用的原因 |
|---|---|
| KV | 免费计划每天只能写 1,000 次，而且是最终一致，存不了会话和笔记 |
| Durable Objects | 首版不需要。留给以后做多端实时推送 |
| Queues、Workflows | 首版没有异步任务需求，Cron 足够 |
| Images | 免费只有每月 5,000 次变换。缩略图改由客户端生成 |
| Stream | 没有免费额度。视频直接存 R2 |
| Pages | 官方已建议新项目改用 Workers Static Assets |

## 2. Workers

来源：<https://developers.cloudflare.com/workers/platform/limits/>

| 项目 | 免费计划限额 | 对本项目的影响 |
|---|---|---|
| 请求数 | 100,000 / 天 | 未登录的请求返回 401 也计数，所以要防匿名刷量，见 [03-quota-budget.md](03-quota-budget.md) |
| CPU 时间 | 10 ms / 次请求 | **最紧的约束**。密码慢哈希、Markdown 渲染、大 JSON 解析、文件哈希都不能放在服务端 |
| 子请求 | 50 / 次请求 | Cron 任务要分批。实测是硬限制，Worker 调用自己也算；D1 查询不算在内 |
| 内存 | 128 MB | 上传下载必须流式转发，不能整体读入内存 |
| 入站请求体 | 100 MB（由域名所在 zone 的套餐决定） | 大文件必须分片上传 |
| 脚本体积 | 64 MiB 未压缩（2026-09 起取消了原来 3 MB 压缩后的限制） | 不构成约束 |
| 环境变量 | 64 个，每个 5 KB | 不构成约束 |
| Cron Triggers | 每账户 5 个 | 只用 1 个，每 10 分钟触发，在处理器内部按时间分派任务。实测部署后要过几分钟才开始触发，关掉后也还会再触发几分钟 |

等待 D1、R2 的时间不算 CPU 时间。10 ms 只计 JavaScript 实际执行的时间。实测偶尔超过不会被掐断（单个请求用到 218 毫秒也成功），但官方没有承诺，设计仍按 10 ms 以内做。多条查询合成一个批次发：60 次独立查询要 22 毫秒 CPU，120 条语句的一个批次不超过 1 毫秒。

## 3. Workers Static Assets

来源：<https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/>、<https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/>

| 项目 | 说明 |
|---|---|
| 计费 | 静态资源请求免费且不限量，不计入每天 10 万请求 |
| 例外 | 命中 `run_worker_first` 的路径会执行 Worker 并计数 |
| 单文件大小 | 25 MiB |
| 文件数 | 每个版本 20,000 个 |
| Range 请求 | **不支持**，只返回完整文件。所以视频不能当静态资源放，必须走 Worker 从 R2 读 |
| SPA 回退 | `not_found_handling: "single-page-application"`，未匹配的路径返回 `index.html` |

本项目的配置方式：

```jsonc
"assets": {
  "directory": "./apps/web/.output/public",
  "not_found_handling": "single-page-application",
  "run_worker_first": ["/api/*"]
}
```

效果是：`/api/*` 交给 Hono 处理并计入请求数，其余路径全部是免费的静态资源。

## 4. D1

来源：<https://developers.cloudflare.com/d1/platform/limits/>、<https://developers.cloudflare.com/d1/platform/pricing/>

| 项目 | 免费计划限额 | 对本项目的影响 |
|---|---|---|
| 单库大小 | 500 MB | 决定能存多少篇笔记，见 [03-quota-budget.md](03-quota-budget.md) |
| 账户总存储 | 5 GB | 不构成约束 |
| 读取行数 | 500 万行 / 天 | 搜索是全表扫描，要控制频率 |
| 写入行数 | 100,000 行 / 天 | 自动保存频率要限制 |
| **超额后果** | 当天所有查询直接报错，00:00 UTC 重置 | 必须有降级方案 |
| 每次 Worker 调用的查询数 | 50 条 | 批量操作要限制单次数量。实测超过了也没有报错（一次调用 60 次独立查询、一个批次 120 条语句都成功），设计不依赖这一点 |
| 单行 / 字符串 / BLOB | 2 MB | 单篇正文的上限按 CPU 实测定得更低：富文本 JSON 512 KiB、派生 Markdown 256 KiB、Markdown 源码 768 KiB（[03-quota-budget.md](03-quota-budget.md) 第 5.1 节） |
| 绑定参数 | 每条语句 100 个 | 批量 `IN (...)` 查询要分批 |
| SQL 语句长度 | 100 KB | 不构成约束 |
| Time Travel | 保留 7 天，精确到分钟 | 可用于误操作恢复，也意味着删除的数据 7 天内仍可被恢复出来 |
| FTS5 | 支持 | 首版不用，原因见 [19-decisions.md](19-decisions.md) |
| 事务 | 没有交互式事务，只有 `batch()`（整批原子） | 决定了并发控制的写法，见 [09-sync-protocol.md](09-sync-protocol.md) |

## 5. R2

来源：<https://developers.cloudflare.com/r2/pricing/>、<https://developers.cloudflare.com/r2/platform/limits/>

| 项目 | 免费额度 | 对本项目的影响 |
|---|---|---|
| 存储 | 10 GB-月 | 应用层设硬上限，默认 5 GB |
| Class A 操作（写、列举） | 100 万次 / 月 | 上传 1 GB 视频约 130 次，不构成约束 |
| Class B 操作（读） | 1,000 万次 / 月 | 不构成约束 |
| 出口流量 | 免费 | 看视频不产生流量费 |
| 单次 PUT | 最大 5 GiB | 但经 Worker 上传受 100 MB 请求体限制 |
| Multipart | 每片 5 MiB 到 5 GiB，除最后一片外各片必须等长，最多 10,000 片 | 分片大小固定为 8 MiB |
| 未完成的 multipart | 默认 7 天后自动中止 | 兜底清理 |
| 生命周期规则 | 按前缀 + 天数过期 | 只能做兜底，不能替代 Cron |

**开通门槛**：R2 需要在账号里完成订阅流程，实际上要绑定支付方式。免费额度内不扣费，但**超出 10 GB 会产生费用**。因此：

- **配置文件里不写 R2 绑定，没开通 R2 也能部署**：`yarn deploy` 先检查账号，开通了 R2 才加上绑定；一键部署按钮和导入仓库的自动部署默认按没开通处理。没开通时得到一个不带附件功能的纯文字笔记实例。
- 部署之后才开通 R2 的人，可以重新部署一次，也可以不重新部署、在「设置 · 附件存储」里填 R2 的访问密钥，见 [16-deployment.md](16-deployment.md) 第 2.2 节。
- 启用后，应用层自己记账并设硬上限，到达上限后拒绝新上传。

**访问方式**：

- 有 R2 绑定时通过绑定读写，存储操作不算对外请求。
- 在设置里填了访问密钥时，通过 R2 的 S3 兼容接口读写（请求在 Worker 里签名），每个存储操作算一次对外请求，免费计划每次调用最多 50 个。
- 两种方式都不用预签名 URL：浏览器不直接访问存储桶，所有读写都经过 Worker。
- 不使用 `r2.dev` 公开域名，也不给桶绑定公开的自定义域名。所有附件访问都经过 Worker 鉴权。

## 6. 限流与访问控制

| 手段 | 说明 | 来源 |
|---|---|---|
| Workers Rate Limiting binding | 2025-09 正式发布。`period` 只能是 10 秒或 60 秒；计数按机房分别统计，是近似值 | <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/> |
| WAF 限流规则 | 免费计划 1 条。计数周期 10 秒，只能按 IP | <https://developers.cloudflare.com/waf/rate-limiting-rules/> |

Rate Limiting binding 在免费计划上能否使用，官方文档没有写；部署到免费账号实测可用。各接口的限额见 [07-auth.md](07-auth.md) 第 8.1 节。

### 6.1 Cloudflare Access

Access 是 Cloudflare Zero Trust 的一部分，在请求到达 Worker 之前先验证访问者的身份。

| 项目 | 说明 |
|---|---|
| 能保护什么 | 自定义域名，以及 `workers.dev` 子域（来源：<https://developers.cloudflare.com/workers/configuration/routing/workers-dev/>） |
| 身份怎么验证 | 按策略放行指定的身份。最简单的是「邮箱 + 一次性验证码」，不需要接入第三方登录 |
| 免费额度 | 官方定价页写的是 50 个用户以内免费。开通 Zero Trust 要绑定支付方式，Free 计划也要，不扣费；开通 R2 时绑过的不用再绑（实测） |
| 被拦下的请求是否计入 Worker 额度 | 不计入：被拦下的请求不出现在 Worker 的调用统计里（实测） |
| 非浏览器客户端 | 用服务令牌：请求里带 `CF-Access-Client-Id` 和 `CF-Access-Client-Secret` 两个请求头 |
| 按路径区分策略 | 可以为不同的路径建不同的应用和策略，例如对分享页的路径设置为放行 |

本项目把它作为可选的加固手段，不是默认配置。原因是开通和配置需要若干手工步骤，无法随一键部署自动完成。

### 6.2 发信

来源：<https://developers.cloudflare.com/email-service/platform/pricing/>、<https://developers.cloudflare.com/email-service/configuration/send-bindings/>

| 项目 | 说明 |
|---|---|
| 向账号内已验证的邮箱发信 | 免费，免费计划可用。需要一个能发信的域名：开通 Email Sending，或者（Cloudflare 称为旧做法）开启 Email Routing |
| 写法 | `send({ from, to, subject, html, text })`，不用自己拼 MIME。绑定里写了 `destination_address` 也要写 `to` |
| 每日数量 | 新账号有一个保守的每日配额，之后逐步提高；文档没有给出具体数字，**待实测** |
| 向任意收件人发信 | 需要 Workers 付费计划。本项目不需要 |
| 验证 | 添加目标邮箱后 Cloudflare 会发一封验证邮件，点击链接后才能使用 |
| 绑定 | `send_email` 绑定可以把收件地址固定为某一个邮箱 |

本项目只用它给主人自己发运行通知（见 [16-deployment.md](16-deployment.md) 第 5.3 节）。**不用它发送恢复密钥**，那会让服务端接触到密钥，见 [06-crypto-spec.md](06-crypto-spec.md) 第 4.1 节。

## 7. 域名与证书

| 入口 | 证书 | 说明 |
|---|---|---|
| `<name>.<subdomain>.workers.dev` | 自带 | 部署后立刻可用 |
| 自定义域名（Custom Domain） | 自动签发 | 需要域名托管在同一个 Cloudflare 账号下 |

来源：<https://developers.cloudflare.com/workers/configuration/routing/custom-domains/>

Universal SSL 只覆盖根域名和一级子域名。`note.example.com` 可以，`a.b.example.com` 不行。

## 8. 一键部署

来源：<https://developers.cloudflare.com/workers/platform/deploy-buttons/>

| 能力 | 说明 |
|---|---|
| 自动创建资源 | 根据 `wrangler.jsonc` 自动创建并绑定配置里声明的资源。配置里只声明 D1：账号没开通 R2 时按钮建 R2 可能失败，而按钮没有让人选择的地方（官方文档只有改名字、填机密、改构建命令），所以 R2 由部署脚本决定，Workers Builds 里默认不带（[16-deployment.md](16-deployment.md) 第 2.2 节） |
| D1 迁移 | **不会**自动执行，要写进 `package.json` 的 `deploy` 脚本 |
| 构建和部署命令 | 按 `package.json` 里的 `build` 和 `deploy` 脚本预填，可以改；没有 `deploy` 脚本时部署命令是 `npx wrangler deploy`。本项目根目录没有 `build` 脚本，见 [16-deployment.md](16-deployment.md) 第 2 节 |
| 构建时的环境变量 | Workers Builds 会设置 `CI=true`、`WORKERS_CI=1` 等；自己加的「构建变量」只在构建时可见 |
| 机密 | 在 `.dev.vars.example` 里声明，部署时提示填写 |
| 仓库要求 | 必须是 GitHub 或 GitLab 上的公开仓库 |
| monorepo | 支持有限，所以 `wrangler.jsonc` 放在仓库根目录 |
| Workers Builds | 免费 3,000 分钟 / 月，同时 1 个构建，单次最长 20 分钟 |

Wrangler 当前主版本是 v4（具体版本以根目录 `package.json` 为准），官方推荐新项目用 `wrangler.jsonc`。

## 9. 日志

| 项目 | 免费额度 | 来源 |
|---|---|---|
| 日志、Traces、Issues 共用的额度（2026-12-01 起） | 每个账号每天写入 0.5 GB，保留 7 天。用完当天停止收录，UTC 0 点恢复；免费账号不能另买 | <https://developers.cloudflare.com/observability/pricing/> |
| Issues | 公测期间免费。只在控制台打开、配置文件里没写的话，下一次部署会把它关掉 | <https://developers.cloudflare.com/workers/observability/issues/> |
| Workers Traces | 早期测试版，`observability.enabled` 不会打开它。默认每个请求都记，每次 D1、R2 调用各一个 span | <https://developers.cloudflare.com/workers/observability/traces/> |

## 10. 近期变化（与旧资料不一致的地方）

- Worker 脚本体积上限改为 64 MiB 未压缩（2026-09）。
- Pages 首页明确建议新项目使用 Workers。
- Rate Limiting binding 已正式发布，配置写在顶层 `ratelimits`。
- 2026-11-13 起可以为 Workers 设置支出上限。
- Workers 历史版本只保留 30 天（2026-11-19 起）。
- Browser Rendering 改名为 Browser Run。本项目不使用。
- 2026-12-01 起日志、Traces、Issues 改为按容量计：免费账号每天 0.5 GB，三者共用，用完当天停止收录。

## 11. 调研来源

原在 [19-decisions.md](19-decisions.md) 第 5 节，2026-12-03 挪到这里。主要的版本和额度数据来源，核实日期 2026-11-26：

- Cloudflare 官方文档：<https://developers.cloudflare.com/>（各项的具体页面见本文各节）
- npm 包版本：<https://registry.npmjs.org/>
- Flutter 包版本：<https://pub.dev/>
- WebAuthn PRF 支持矩阵：<https://www.corbado.com/blog/passkeys-prf-webauthn>
- 参考的同类项目：
  - noteflare（Workers + D1 + R2，端到端加密）：<https://github.com/homielab/noteflare>
  - FlareMo（一键部署与认领流程）：<https://github.com/realchendahuang/FlareMo>
  - Notesnook（移动端用 WebView 加载 Tiptap）：<https://github.com/streetwriters/notesnook>
- 参考的加密设计：Standard Notes、Ente、Bitwarden（Passkey PRF 解锁）的公开文档。
