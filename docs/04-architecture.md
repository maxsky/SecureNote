# 04 · 总体架构

## 1. 部署形态

整个实例只有**一个 Worker**。它同时做两件事：

- 托管 Web 前端的静态文件（Workers Static Assets，免费且不计请求数）。
- 运行后端 API（Hono），挂在 `/api/*` 下。

前端和 API 同源，所以不需要 CORS，会话可以用最严格的 cookie 设置。

```mermaid
flowchart LR
  subgraph 客户端
    W[Web 浏览器<br/>Nuxt 4 SPA]
    A[Android App<br/>Flutter]
    S[分享页访客]
  end

  subgraph CF[Cloudflare 账号（主人自己的）]
    WAF[WAF 限流规则]
    subgraph Worker
      SA[Static Assets<br/>前端静态文件]
      API[Hono API<br/>/api/v1/*]
      CRON[Cron 处理器]
    end
    RL[Rate Limiting binding]
    D1[(D1<br/>元数据 / 正文 / 密文)]
    R2[(R2<br/>附件，可选)]
  end

  W -->|页面与脚本| SA
  W -->|cookie| WAF
  A -->|Bearer| WAF
  S --> WAF
  WAF --> API
  API --> RL
  API --> D1
  API --> R2
  CRON --> D1
  CRON --> R2
```

## 2. 请求是怎么走的

| 路径 | 处理者 | 计入请求额度 |
|---|---|---|
| `/_nuxt/*`、`/favicon.ico` 等静态文件 | Static Assets | 否 |
| `/`、`/notes/...`、`/s/...` 等页面路径 | Static Assets 回退到 `index.html`，由前端路由接管 | 否 |
| `/api/v1/*` | Hono | 是 |
| `/api/*` 下的未知路径 | Hono 返回 JSON 格式的 404 | 是 |

## 3. 后端分层

```
routes        路由定义、参数校验（zod）、OpenAPI 描述。不含业务逻辑
  ↓
services      业务规则：权限、并发控制、配额、同步序号
  ↓
repositories  数据访问：SQL 查询、D1 batch 的组装
  ↓
infra         D1、R2、Rate Limiting、时钟、随机数、HMAC 等的薄封装
```

约定：

- 上层只依赖相邻的下一层。`routes` 不直接碰数据库。
- 中间件（会话、解锁态、限流、安全响应头）放在 `routes` 层之上，统一挂载。
- 所有会用到当前时间和随机数的地方都从 `infra` 注入，测试时可以替换。
- 服务端**不解析笔记正文**。Tiptap JSON 对服务端来说是一个字符串，只检查长度。这是为了守住 10 ms CPU 的限制。

## 4. 数据放在哪里

| 数据 | 位置 | 形态 |
|---|---|---|
| 文件夹、笔记元数据 | D1 | 普通区明文；私密笔记本的名称和标题是密文 |
| 普通笔记正文 | D1 | 明文。富文本笔记存 Tiptap JSON 和派生的 Markdown；Markdown 笔记只存源码 |
| 私密笔记正文 | D1 | 密文 |
| 附件（可选功能） | R2 | 普通区明文；私密笔记本是分块密文。读写走 R2 绑定，或者设置里填的访问密钥（S3 兼容接口），两者都抽象成 `infra/object-store.ts` 的 `ObjectStore`。两种都没有、或者设置里的总开关关着时，整个附件功能关闭 |
| 会话、Passkey、分享、密钥槽 | D1 | 令牌和密码只存哈希 |
| 部署机密 | Worker Secrets | `SETUP_TOKEN`、`INSTANCE_SECRET`、`RESET_TOKEN`，以及可选的 `CF_API_TOKEN` |
| 主人设置的各项限额 | D1 | `instance` 行上的 JSON，见 [03-quota-budget.md](03-quota-budget.md) 第 7 节 |

表结构见 [08-data-model.md](08-data-model.md)。

## 5. 技术选型

「版本」列只写主版本（0.x 的写到次版本，Flutter 和 Dart 写到次版本），确切的版本以各 `package.json`、`apps/mobile/pubspec.yaml` 和锁文件为准。依赖锁定精确版本，按「适当激进」的规矩定期升级。

### 5.1 服务端

| 用途 | 选型 | 版本 | 选它的理由 | 备选 |
|---|---|---|---|---|
| Web 框架 | Hono | 4 | Workers 上的事实标准，自带 cors、csrf、secure-headers 等中间件 | — |
| 接口契约 | @hono/zod-openapi | 1 | 路由定义即 OpenAPI 3.1 文档。Web 和 App 的接口客户端都从这份文档生成，只维护一份契约 | chanfana 3.7 |
| 表结构与迁移 | Drizzle ORM + drizzle-kit | 1.0 候选版 | 表结构用它的 schema 定义；生成的迁移文件是纯 SQL，可交给 `wrangler d1 migrations` 执行 | Kysely 0.29 |
| 限流 | hono-rate-limiter | 0.5 | 支持直接接 Workers Rate Limiting binding | 自写中间件 |
| Passkey | @simplewebauthn/server | 14 | 最主流的 WebAuthn 库。在 Workers 运行时上跑通 | @passwordless-id/webauthn 2.4（明确支持 Workers） |
| 部署工具 | Wrangler | 4 | 官方工具 | — |
| S3 签名 | aws4fetch | 1 | 设置里填 R2 访问密钥时，在 Worker 里给 S3 兼容接口的请求签名（D33） | — |
| 测试 | Vitest + @cloudflare/vitest-plugin | 5 / 1 | 在真实的 Workers 运行时里跑测试，带本地 D1 和 R2。原来的 `@cloudflare/vitest-pool-workers` 已弃用，这是它改名后的包 | — |

Drizzle 的版本：采用 1.0 候选版（1.0.0-rc.6）并锁定精确版本，理由见 [19-decisions.md](19-decisions.md) 的 D25。

查询和写入都是带参数的 SQL，经 `infra/database.ts` 交给原生的 D1 接口执行，写入一律走 `env.DB.batch()`。不用 Drizzle 执行：它的批次接口不返回读写行数，而用量统计需要它。

Passkey 库 `@simplewebauthn/server` 已在 Workers 运行时里跑通，不需要 `nodejs_compat` 兼容标志。

**不使用 JWT**。登录会话用不透明的随机令牌，理由见 [07-auth.md](07-auth.md) 第 3 节。

### 5.2 Web

| 用途 | 选型 | 版本 | 说明 |
|---|---|---|---|
| 框架 | Nuxt（`ssr: false`） | 4 | 用 `nuxt generate` 输出纯静态文件 |
| 状态管理 | Pinia + @pinia/nuxt | 4 / 1 | |
| 工具函数 | @vueuse/nuxt | 15 | 优先用现成的组合式函数 |
| 图标 | @nuxt/icon | 2 | 必须用本地打包模式，不能运行时联网取图标 |
| 桌面 UI | Naive UI | 2 | 用一个十几行的本地 Nuxt 模块把组件登记给自动导入。不用社区模块（实测结论） |
| 移动 UI | Vant | 4 | 通过 `unplugin-vue-components` 加 `@vant/auto-import-resolver` 接入。`@vant/nuxt` 在 Nuxt 4.7 下样式全部丢失，不能用（实测结论） |
| 富文本编辑器 | Tiptap | 3 | 核心与所用扩展均为 MIT 许可 |
| Markdown 源码编辑器 | CodeMirror + @codemirror/lang-markdown | 6 | MIT。用于 Markdown 笔记 |
| Markdown 转换 | @tiptap/markdown | 3 | MIT，双向转换。富文本笔记用它派生 Markdown，Markdown 笔记用它生成预览 |
| 数学公式 | KaTeX | 0.19 | MIT。按需加载。公式节点自己写，不用 Tiptap 官方的数学扩展（实测有四处不合用）。Mermaid 依赖的是 0.18，根目录 `package.json` 的 `resolutions` 让它也用 0.19.4，产物里只有一份（[13-editor-spec.md](13-editor-spec.md) 第 4.5 节，[17-testing.md](17-testing.md) 第 9 节） |
| 流程图等图表 | Mermaid | 12 | MIT。体积大，按需加载。布局引擎用 `dagre`，关闭 HTML 标签 |
| Passkey | 不用库 | — | 浏览器的 WebAuthn 接口直接用；服务端给的 JSON 参数和认证器回应之间的转换自己写（十几行，`features/passkeys/core/webauthn.ts`），各家浏览器自带的转换函数支持的版本不一 |
| 接口客户端 | openapi-typescript + openapi-fetch | 7 / 0.17 | 从 OpenAPI 文档生成类型。不用 Hono 的 `hc`。`openapi-typescript` 声明的 peer 依赖还是 TypeScript 5.x，实际配 6.0 生成照常 |
| 加密 | libsodium-wrappers-sumo | 0.8 | Argon2id、XChaCha20-Poly1305 |
| 私密搜索 | 不用库 | — | 解锁后在本机按标题、摘要和正文做子串匹配（正文取密文回来解开）。没用设计时写的 MiniSearch：它默认的分词不适合中文（[19](19-decisions.md) D30） |

### 5.3 Flutter（第二阶段）

| 用途 | 选型 | 版本 | 说明 |
|---|---|---|---|
| SDK | Flutter / Dart | 3.50 / 3.14 | 开发机用 fvm 管理版本 |
| 界面 | cupertino_ui | 1 | 官方的 Cupertino 组件库（2026-08 起从框架里拆出来的独立包）。选它而不是 Material 的理由见 [19](19-decisions.md) 的 D35 |
| 图标 | lucide_icons_flutter | 4 | 和 Web 同一套图标 |
| 左滑操作 | flutter_slidable | 5 | Cupertino 没有，按钮自己画 |
| 跟随手机配色 | 自写的平台通道 | — | Android 12 起读系统调色板，设置里的开关打开才用。不用 `dynamic_color`：它只在启动时读一次，还会带进 `material_ui`（D35） |
| 状态管理 | flutter_riverpod | 3 | |
| 路由 | go_router | 18 | |
| 网络 | dio | 5 | |
| 接口客户端生成 | swagger_parser | 2 | 从 OpenAPI 生成 dio + plain 的客户端（不用 build_runner）；契约没有声明认证方式，外面一层加 Bearer 和 Access 的请求头。契约里为它定的写法见 [10](10-api.md) 第 4 节 |
| 本地数据库 | drift + sqlite3 | 2 / 3 | 用 SQLite3MultipleCiphers 做整库加密（`sqlite3` 的 `sqlite3mc` 构建，在 App 的 pubspec 里选，M10 实测是 SQLite 3.54.1、Multiple Ciphers 2.7.1）；两种构建都带 FTS5。表和同步引擎在本地包 `apps/mobile/packages/sn_store`，表的代码由 drift_dev 生成 |
| 安全存储 | flutter_secure_storage | 11 | 只存不要求验证的数据（会话令牌等）。它的生物识别选项在 11.2.0 有两个缺陷（见 [15](15-mobile-client.md) 第 6.1 节），私密笔记本的指纹解锁不用它 |
| 指纹解锁的密钥 | 自写的平台通道 | — | Android：Keystore 的 AES-256-GCM 密钥加 `BiometricPrompt` 的 `CryptoObject`，每次使用都验证；iOS 在 1.0 之后用钥匙串实现同一个 Dart 接口（D35） |
| 加密 | sodium | 4 | 与 Web 端的 libsodium 是同一套算法；HKDF 也用 libsodium 自带的 |
| 应用锁 | local_auth（Android 端 local_auth_android 2） | 3 | 只是界面门；`MainActivity` 继承 `FlutterFragmentActivity`。指纹框上的文字用 local_auth_android 的 `AndroidAuthMessages` 给，所以它也写进依赖 |
| 编辑器容器 | webview_flutter | 4 | 用系统自带的 WebView，编辑页要求 Chromium 126 起（D35）。编辑器页面和附件由本地回环服务提供。阅读视图也在这个 WebView 里。flutter_inappwebview 2024-10 起没有更新，不用 |
| 阅读渲染 | 编辑器包的只读渲染器 | — | 在编辑页的 WebView 里显示，和编辑器、Web 一致（2026-11-30 定的）。不用 flutter_markdown_plus：它只能读派生的 Markdown，下划线、高亮、上下标显示成标签原文，颜色和图片宽度丢失 |
| 后台传输 | 不用库 | — | 附件由 App 用 dio 自己传，被系统回收后由 workmanager 的周期任务和下次启动续传。不用 background_downloader：它把请求头（会话令牌）明文存在任务记录里（D37） |
| 定时同步 | workmanager | 0.10 | 还是 0.x，M10 开始时维护者定了用它（D37）：周期任务 15 分钟，只同步普通流 |
| 媒体 | image_picker、file_picker | 1 / 13 | 相册和拍照、系统的文件选择。视频、音频在 WebView 里播放，不用 video_player；类型、尺寸、时长、缩略图走自写的平台通道（[15](15-mobile-client.md) 第 5.8 节） |
| 哈希 | crypto | 3 | 附件的 SHA-256（不超过 16 MiB 的文件） |
| 发出分享链接 | share_plus | 13 | 只用来把分享链接交给系统的分享面板（「发送给…」，D37）。接收别的应用分享来的内容不用库，是自写的 `ShareReceiverActivity` 和平台通道（M12 阶段 6，[15](15-mobile-client.md) 第 5.10 节） |
| 设备名 | device_info_plus | 13 | 登录时报给服务端的设备名（厂商加型号，比如「Google Pixel 9」），显示在 Web 的会话列表里 |
| 打开链接 | url_launcher | 6 | 笔记里的链接、人机验证小部件里的「隐私」「帮助」交给系统浏览器 |
| 应用目录 | path_provider | 2 | 实例目录（本地库、附件缓存）和缓存目录的位置 |
| 可快进的时钟 | clock | 1 | 编辑页的保存计时、应用锁的离开时长读它，部件测试里用假时钟快进 |
| 验证码器碰密钥的部分 | OTPWard（自己写的 Rust 模块，独立仓库） | 0.1 | M13 起。pub 的 git 依赖钉提交；构建 App 时由它的构建钩子（`native_toolchain_rust` 1.1）调 Cargo 编成 `libotpward_ffi.so`，Rust 的版本由它的 `rust-toolchain.toml` 钉死（现在 1.100.1）。Dart 经 FFI、Kotlin 经 JNI 用同一个库（[20](20-otp-authenticator-plan.md) 第 5.1 节，[15](15-mobile-client.md) 第 2.2 节） |

确切的版本见 `apps/mobile/pubspec.lock`；`webview_flutter_android`、`local_auth_android` 是上面两个包的 Android 实现，要用它们的 Android 专有接口（WebView 的设置、指纹框的文字）才直接写进依赖。依赖照「适当激进」的规矩升级，发布不满 1 天的不装；`test`、`test_api`、`material_color_utilities` 被 Flutter 锁着（现在是 3.50.4，2026-12-27 起），等 Flutter 的新版本。

## 6. 仓库结构

Yarn 4 workspaces。

```
/
├─ wrangler.jsonc          Worker 配置（放根目录以适配一键部署按钮）
├─ package.json            workspaces 与 deploy 脚本
├─ .dev.vars.example       部署时需要填写的机密清单
├─ CHANGELOG.md            每个版本改了什么
├─ deploy/                 部署配置的示例（example.jsonc）。部署者自己的设置写在这里的另一份文件里，部署时叠加到 wrangler.jsonc 上（16 第 2.3 节）
├─ scripts/                部署（deploy.mjs 及其配置叠加、区域、R2 绑定）、本地开发、契约检查、文档检查、本机照 CI 跑一遍（ci-local.sh）、App 依赖的漏洞查询的脚本
├─ .github/workflows/      持续集成（按应用分开，17 第 9 节），以及给部署者用的「同步上游版本」（16 第 6.1 节）
├─ apps/
│  ├─ server/              Hono API（Worker 入口）
│  ├─ web/                 Nuxt 4 SPA
│  ├─ mobile/              Flutter 工程（M10 起，目前只有 Android），结构见 15 第 2.2 节
│  └─ site/                项目官网（Nuxt，Worker `securenote-site`，D36）
├─ packages/
│  ├─ editor/              编辑器包：富文本编辑（Tiptap）、Markdown 源码编辑（CodeMirror）、只读渲染、格式转换。Web 直接引用；另有一个独立构建产物供 Flutter WebView 加载
│  ├─ api-contract/        从服务端导出的 openapi.json（提交到仓库），以及由它生成的 Web 端类型
│  ├─ crypto/              私密笔记本的加解密实现（TypeScript）
│  └─ shared/              共用的测试向量（vectors/，JSON：加密、排序键、验证码器、接收分享拼正文），TypeScript 和 Dart 的测试读同一份；官网和 Web 版的标志（brand/）
└─ docs/
```

`apps/mobile` 不是 Yarn workspace 的成员，它有自己的 `pubspec.yaml`（App 和 `packages/` 下的四个本地包是一个 pub 工作区）。Workers Builds 的构建监视路径要排除它，避免改 App 代码时触发 Worker 重新部署；实例的 Worker 同样排除 `apps/site/`、`docs/` 和各处的 Markdown。

## 7. 各份文档的对应关系

| 想了解 | 看哪里 |
|---|---|
| 登录、会话、Passkey、私密笔记本的解锁 | [07-auth.md](07-auth.md) |
| 私密笔记本的密钥和密文格式 | [06-crypto-spec.md](06-crypto-spec.md) |
| 多设备怎么同步、冲突怎么办 | [09-sync-protocol.md](09-sync-protocol.md) |
| 图片视频怎么上传和播放 | [11-attachments.md](11-attachments.md) |
| 编辑器支持哪些内容 | [13-editor-spec.md](13-editor-spec.md) |
| 怎么部署、升级、备份 | [16-deployment.md](16-deployment.md) |
| 怎么保证不超出免费额度、哪些限额可以自己设 | [03-quota-budget.md](03-quota-budget.md) |
