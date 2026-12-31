# SecureNote 设计文档

> 状态：M1–M13 已完成，当前版本是 `v1.1.1`（[releases/v1.1.1.md](releases/v1.1.1.md)），Web 版和 Android App 用同一个版本号。生产从 `release` 分支部署（[19-decisions.md](19-decisions.md) 的 C24）。之后的计划见 18 第 3 节，还在等外部条件的项见第 5 节。

**要部署自己的一份**，看官网的[帮助](https://securenote.maxsky.cc/zh/help/)，那是写给部署者和使用者的分步说明（文章在 `apps/site/content/help/`）；这里其余的文档是设计和实现记录。

SecureNote 是一个跑在 Cloudflare 免费计划上的自部署笔记系统：单用户、无注册、无团队，任何人都可以部署一份属于自己的实例。客户端有两条线：Web（Nuxt 4），和 Flutter 写的 App（现在只有 Android，iOS 暂缓）。桌面版另用系统原生界面加 Rust 核心，开发中。

## 阅读顺序

1. [01-overview.md](01-overview.md)：范围、非目标、术语。
2. [04-architecture.md](04-architecture.md)：整体长什么样、用了哪些组件。
3. [05-threat-model.md](05-threat-model.md)：端到端加密到底防谁、不防谁。
4. [18-roadmap.md](18-roadmap.md)：做到了哪里，之后做什么。
5. [19-decisions.md](19-decisions.md)：为什么这样做。
6. 其余按需查阅。

## 文档索引

| 文件 | 内容 |
|---|---|
| [01-overview.md](01-overview.md) | 定位、功能范围、非目标、平台优先级、术语表 |
| [02-cloudflare-resources.md](02-cloudflare-resources.md) | 各项免费额度、每项资源的用途、近期变化、调研来源 |
| [03-quota-budget.md](03-quota-budget.md) | 每种操作的额度消耗、典型一天测算、容量预算、**主人可配置的各项限额**、耗尽后的降级行为 |
| [04-architecture.md](04-architecture.md) | 总体架构、请求流、技术选型表、仓库结构 |
| [05-threat-model.md](05-threat-model.md) | 信任边界、加密的防护范围、服务端可见的元数据、明文残留 |
| [06-crypto-spec.md](06-crypto-spec.md) | 密钥层级、KDF、密钥槽、密文格式、测试向量 |
| [07-auth.md](07-auth.md) | 认领、登录、会话、Passkey、解锁与上锁、重置、限流 |
| [08-data-model.md](08-data-model.md) | D1 表结构、索引、删除语义、R2 key 布局 |
| [09-sync-protocol.md](09-sync-protocol.md) | 同步流、游标、并发控制、冲突处理、全量重同步 |
| [10-api.md](10-api.md) | 路由分组、错误码、分页、版本与能力协商、限制 |
| [11-attachments.md](11-attachments.md) | 上传、续传、Range、缩略图、配额、回收、私密附件 |
| [12-sharing.md](12-sharing.md) | 分享模型、有效期、访问密码、撤销、分享页 |
| [13-editor-spec.md](13-editor-spec.md) | 节点白名单、schema 版本、Markdown 映射、宿主接口 |
| [14-web-client.md](14-web-client.md) | Nuxt 4 SPA 结构、双 UI 组织约定、本地缓存、安全响应头 |
| [15-mobile-client.md](15-mobile-client.md) | Flutter 架构、本地库、WebView 桥协议、生物识别、上锁策略 |
| [16-deployment.md](16-deployment.md) | 一键部署、机密配置、域名、升级、备份与恢复、日志、项目官网的部署、发布 App |
| [17-testing.md](17-testing.md) | 测试策略、手工测试、持续集成、新旧版本兼容 |
| [18-roadmap.md](18-roadmap.md) | 现状、已完成的里程碑、之后要做的、遗留 |
| [19-decisions.md](19-decisions.md) | 决策记录：已确认的决策、各项取舍的理由、还没验证的项 |
| [20-otp-authenticator-plan.md](20-otp-authenticator-plan.md) | 验证码器（M13）的总体设计：可同步的两步验证码器，只在 App 里可用 |
| [22-security-review.md](22-security-review.md) | 两次安全自查（M8，1.0.0-rc.1 之前；1.0.0 之前，加上 Android App）：对照威胁模型和测试策略逐条写证据和结论，发现并处理的问题；附录是写设计文档时架构评审的严重问题（S1–S11） |
| [25-desktop-client.md](25-desktop-client.md) | 桌面版：范围、内存上限、结构、核心的做法、测试 |
| [releases/](releases/) | 每个版本的发布说明 |

## 文档中的标记

- **待实测**：调研时没能从官方文档确认，或只有实际跑一遍才能知道结果的事项。还没验证的汇总在 [18](18-roadmap.md) 第 5 节。
- **核实日期**：设计文档里的额度数字和版本号在 2026-11-26 对照 Cloudflare 官方文档、npm、pub.dev 核实过，之后会变。依赖按 [19](19-decisions.md) 的 D34、D35 定期检查和升级，版本以各个 `package.json`、`pubspec.yaml` 为准。
