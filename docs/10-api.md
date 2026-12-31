# 10 · 接口约定

本文定义接口的通用约定和路由分组。每个接口的请求和响应字段以代码里的 zod schema 和由它生成的 OpenAPI 文档为准，本文不逐字段罗列。

## 1. 通用约定

| 项目 | 约定 |
|---|---|
| 前缀 | `/api/v1` |
| 格式 | 请求和响应都是 JSON（附件内容除外） |
| 字段命名 | `snake_case` |
| 时间 | 整数，Unix 毫秒，UTC。接口里不出现带时区的时间字符串，也不出现「本地时间」。换算成用户所在时区只在客户端显示时进行 |
| 二进制字段 | Base64URL 字符串（密文、盐等）。服务端原样存入文本列、原样返回，不做编解码 |
| 认证 | Web 用 cookie，App 用 `Authorization: Bearer` |
| 未知路径 | `/api/*` 下的未知路径返回 JSON 格式的 404，错误码 `unknown_endpoint`，不回退到前端页面 |

### 1.1 版本与兼容

Web 前端和服务端一起部署，版本总是一致的。App 则是独立发布的，一定会出现「新服务端 + 旧 App」和「旧服务端 + 新 App」。

规则：

- `/api/v1` 之内只做加法：可以加接口、加可选的请求字段、加可选的响应字段、加枚举值。不删、不改含义。新加的响应字段在契约里不能标成必填：新 App 连较旧的实例时拿不到它（rc.1 之后出过这样的问题，D44）。1.0 起由 CI 拿当前契约和上一个正式版的快照比较（[17-testing.md](17-testing.md) 第 9 节）。
- 客户端必须容忍未知的响应字段和未知的枚举值。
- 不存在的接口返回 404 `unknown_endpoint`，和「要找的数据不存在」的 `not_found` 分开。客户端遇到它说明实例的版本比自己旧，按「实例版本太旧」处理，不当成数据被删了（1.0 起；rc.1 返回的是 `not_found`）。
- 需要破坏兼容的修改放到 `/api/v2`，`v1` 至少并存两个 App 小版本的时间。

能力协商通过 `GET /api/v1/meta` 完成：

```json
{
  "claimed": true,
  "title": "SecureNote",
  "instance_id": "...",
  "canonical_origin": "https://note.example.com",
  "server_version": "1.2.0",
  "min_client_version": "1.0.0",
  "editor_schema_version": 3,
  "capabilities": ["attachments", "vault", "shares", "passkey", "email", "otp", "app_update", "external_image_proxy", "vault_password_reset"],
  "state": "normal",
  "turnstile_site_key": null,
  "client_hints": { "autosave_max_interval_sec": 30, "sync_poll_interval_sec": 60 }
}
```

- `state` 取 `normal`、`throttled`（节流）或 `write_protected`（写保护）。
- `storage_regions` 只在实例还没认领时返回，例如 `{ "database": "APAC", "attachments": "APAC" }`：数据库和附件的存储桶各在哪个区域，认领页上显示（区域建好以后改不了，[16-deployment.md](16-deployment.md) 第 2.4 节）。值是 Cloudflare 的区域代码，客户端要容忍不认识的；取不到、没有启用附件时是 `null`。数据库的区域取自 D1 查询结果里的 `served_by_region`；存储桶的 Worker 里问不到，由部署脚本核对之后注入。
- `turnstile_site_key` 是人机验证的站点密钥，没有开启时为 `null`（[07-auth.md](07-auth.md) 第 8.5 节）。`title` 见第 2.1 节。
- `client_hints` 是客户端应当采用的保存和探测间隔。它来自主人的设置，节流时服务端会给出更长的值。客户端每次探测同步时顺带刷新。

- App 启动同步之前先读它。自己的版本低于 `min_client_version`（1.0 起是 1.0.0：1.0 之前的 App 都没有正式发布过；以后只在新版本服务端去掉了旧 App 要用的东西时才提高），或者自己内置的编辑器 schema 版本低于服务端的，就停止同步并提示升级，**不允许带着旧 schema 写入**（原因见 [13-editor-spec.md](13-editor-spec.md) 第 3 节）。同步中每隔一段时间（1 小时）读 meta 时再查一遍。
- App 也有自己要求的最低服务端版本（1.0 起是 1.0.0；M12 开发期间是 `1.0.0-rc.2`，和 rc.1 区分）。同一次提交里的 App 和服务端一定能一起用，App 的测试核对这两个最低版本都不高于对方当前的版本。`server_version` 比它低就不登录、不同步，提示先更新实例。连接时和同步中都查。
- `capabilities` 列出当前实例启用的功能。**没有可用的附件存储（部署配置里的 R2 绑定，或者设置里填的 R2 访问密钥），或者附件的总开关关着时，不含 `attachments`**。默认部署两者都没有。客户端据此隐藏所有上传入口（见 [11-attachments.md](11-attachments.md) 第 0 节）。`otp` 说明服务端有验证码器的接口（M13 起，第 2.9 节），旧的服务端没有它，App 据此决定显不显示入口。`app_update` 说明实例能替 App 查更新、下载安装包（第 2.10 节），没有它时 App 提示先升级实例。`external_image_proxy` 说明偏好里有「安全加载」（第 2.11 节），没有它时 App 不给这一项。`vault_password_reset` 说明忘了二级密码时能凭恢复密钥设新的（第 2.7 节的 `PUT /vault/password`），没有它时 App 不给这个入口。客户端不能假设任何一项能力一定存在。
- `server_version` 是版本号，部署时可能带构建号（`1.0.0+a1b2c3d`，[16](16-deployment.md) 第 6.1 节）；比较高低时去掉 `+` 后面的部分。
- 每个 API 响应带 `X-App-Version` 响应头，和 `server_version` 一样。Web 前端发现 `server_version` 与自己构建时的版本不同（构建号也比），提示刷新页面。

### 1.2 错误格式

```json
{ "error": { "code": "conflict", "message": "…", "details": { } } }
```

`code` 是稳定的机器可读标识，客户端按它分支。`message` 只用于调试，不直接显示给用户。

| HTTP 状态 | `code` | 含义 |
|---|---|---|
| 400 | `invalid_request` | 参数校验失败。也用在：凭 cookie 的写请求跨站、凭 cookie 的请求没带网页的请求头（地址栏直接打开接口）时的 `403`（[07-auth.md](07-auth.md) 第 3.4 节）；附件的请求范围超出文件大小时的 `416`，安装包的续传范围同样 |
| 401 | `unauthenticated` | 没有会话或会话已失效 |
| 401 | `invalid_credentials` | 密码或认证值不对 |
| 403 | `reauth_required` | 需要再次验证身份 |
| 423 | `vault_locked` | 需要先解锁私密笔记本 |
| 423 | `session_locked` | 这个会话锁着屏，需要先解锁（再次验证） |
| 423 | `otp_locked` | 需要先解锁验证码器（第 2.9 节） |
| 403 | `app_only` | 只有 App 的会话能用这个接口（验证码器、检查更新） |
| 400 | `invalid_challenge` | 签名用的挑战过期了、用途不对，或者不是这个会话的 |
| 401 | `invalid_signature` | 签名对不上：公钥换过（别的手机换了密钥），或者签错了 |
| 403 | `transfer_own_session` | 换手机的中转是这个会话自己发起的，不能由它放入（第 2.9 节） |
| 409 | `otp_exists` | 验证码器已经启用了 |
| 409 | `too_many_items` | 验证码器的条目数到了上限（推送结果里的错误码） |
| 502 | `icon_pack_unavailable` | 实例从上游取不到验证码器的图标包，或者长度不对（第 2.9 节） |
| 502 | `app_update_unavailable` | 实例从官方的发布页取不到 App 的更新，或者内容不合格（第 2.10 节） |
| 502 | `external_image_unavailable` | 实例从图床取不到外部图片，或者内容不合格（第 2.11 节） |
| 403 | `turnstile_failed` | 人机验证没有通过（`details.reason`：`missing`、`rejected`、`mismatch`） |
| 503 | `turnstile_unavailable` | 暂时问不到 Cloudflare，没法完成人机验证 |
| 404 | `not_found` | 要找的数据不存在 |
| 404 | `unknown_endpoint` | 没有这个接口（路径或方法不对）。客户端遇到它说明实例的版本比自己旧 |
| 404 | `attachments_disabled` | 实例没有启用附件功能：没有可用的附件存储（R2 绑定或设置里的访问密钥），或者总开关关着 |
| 409 | `conflict` | 正文的基准版本过期 |
| 409 | `already_claimed` | 实例已被认领 |
| 410 | `gone` | 目标已被物理删除 |
| 410 | `cursor_expired` | 同步游标过旧，需要全量重同步 |
| 410 | `share_expired` | 分享已过期、已撤销，或已达到访问次数上限 |
| 429 | `share_limit_reached` | 这个分享今天的请求数已达上限 |
| 413 | `too_large` | 超出大小限制 |
| 421 | `wrong_origin` | 请求的主机名不是规范源 |
| 423 | `locked_out` | 失败次数过多，暂时锁定。`details.retry_after` 给出秒数 |
| 429 | `rate_limited` | 触发限流 |
| 403 | `attachment_type_disabled` | 主人关闭了这类附件的上传（例如视频） |
| 503 | `quota_exhausted` | Cloudflare 免费计划的 D1 当日额度用完（2026-09-01 起强制）。`details.limit` 说明是哪一项：`rows_read`（读取行，所有查询都失败）或 `rows_written`（写入行，读取照常）；`details.retry_after` 是到下一个 00:00 UTC 的秒数 |
| 503 | `budget_exhausted` | 主人设置的每日预算用完，非核心接口暂停。搜索、同步探测、缩略图上的 `details.budget` 说明是哪一项：`requests`（请求预算）或 `rows_read`（读取行预算，只有搜索） |
| 503 | `write_protected` | 主人设置的每日写入行预算用完，暂停写入 |
| 503 | `login_disabled` | 当日匿名写入预算用完，密码登录暂停 |
| 503 | `not_configured` | 部署机密没有配置或不合格（例如 `SETUP_TOKEN` 缺失、过短或仍是占位值） |
| 500 | `internal_error` | 服务器内部错误 |
| 507 | `storage_full` | 附件存储达到配额上限 |
| 507 | `database_full` | 数据库达到主人设置的容量上限 |
| 403 | `shares_disabled` | 分享已停用（分享页每日请求预算为 0） |
| 409 | `too_many_shares` | 同时有效的分享数已达上限 |
| 502 | `edge_api_failed` | 调用 Cloudflare 接口失败（分享熔断的初始化和手动解除）。`details` 里有对方的状态码和错误说明 |
| 400 | `storage_check_failed` | 设置里填的 R2 访问密钥没通过当场的读写测试。`details.reason` 是 `credentials`、`bucket`、`permission`、`other` |
| 503 | `storage_unreachable` | 连不上 R2，没法测试设置里填的访问密钥 |
| 502 | `email_failed` | 测试邮件发不出去，错误信息里是 Cloudflare 给的原因 |
| 429 | `email_limit_reached` | 邮件通知今天已经发到了每日上限 |

所有 `503` 都带 `Retry-After`。各项预算的含义见 [03-quota-budget.md](03-quota-budget.md) 第 7 节。

### 1.3 分页

列表接口用游标分页，不用页码：

```
GET /api/v1/notes?folder_id=…&limit=50&cursor=…
→ { "items": [...], "next_cursor": "…" }   // 没有下一页时 next_cursor 为 null
```

游标是不透明字符串，客户端原样传回。服务端不提供总数。

### 1.4 服务端对正文的处理

服务端把 `doc` 和 `markdown` 当作字符串，只检查长度，不解析、不校验内部结构。原因是每个请求只有 10 ms CPU。结构的正确性由客户端的编辑器保证。

### 1.5 笔记类型

笔记对象带 `format` 字段，取 `rich`（富文本）或 `markdown`。

| `format` | 读取时返回 | 保存时提交 |
|---|---|---|
| `rich` | `doc`（JSON 字符串）和 `markdown`（派生） | 两者都要 |
| `markdown` | `markdown`（源码），`doc` 为 `null` | 只要 `markdown` |

- `doc` 在接口里是一个可为空的字符串，不用联合类型表达两种笔记。
- 提交的字段与 `format` 不符时返回 `400 invalid_request`。
- 保存正文时可以带一个与当前不同的 `format`，表示类型转换。
- 客户端遇到不认识的 `format` 值时，把这篇笔记显示为只读并提示升级，不要尝试编辑。

## 2. 路由分组

「认证」一列：`无` = 匿名可访问；`会话` = 需要登录；`再验证` = 需要最近 5 分钟内再次验证过；`解锁` = 需要私密笔记本处于解锁态。

### 2.1 实例

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/meta` | 无 | 实例信息与能力。其中的 `title` 是笔记本的标题：只有带着有效会话（没有锁屏）的请求才拿到自定义的标题，匿名请求一律是 SecureNote |
| POST | `/setup` | 无 | 认领实例 |
| POST | `/recover` | 无 | 用 `RESET_TOKEN` 重置主密码。开启了人机验证时要带 `turnstile_token`（`action` 为 `recover`） |
| GET | `/instance/turnstile` | 会话 | 人机验证开没开、站点密钥。机密不返回 |
| PUT | `/instance/turnstile` | 再验证 | 开启人机验证（或换一套密钥）：站点密钥、机密，以及用这个站点密钥当场通过的挑战的令牌（`action` 为 `settings`）。核对通过才保存 |
| DELETE | `/instance/turnstile` | 再验证 | 关闭人机验证，密钥一并删除 |
| GET | `/instance/storage` | 会话 | 附件存储的状态：来源（`binding`、`s3`、`none`）、总开关、现在能不能用、设置里填的那套密钥（账号 ID、存储桶名、Access Key ID，不含机密）、存储桶所在的区域（`region`，只有部署时绑定的桶知道，别的是 `null`）、机密是不是解不开了（换过 `INSTANCE_SECRET`） |
| PATCH | `/instance/storage` | 再验证 | 附件总开关 `enabled`。关掉后附件和定期备份暂停，文件和记录都留着 |
| PUT | `/instance/storage/s3` | 再验证 | 填一套 R2 的访问密钥（或换一套）：当场写入、读回、删除一个测试文件，都成功才保存，并打开总开关。失败时 `400 storage_check_failed`，`details.reason` 是 `credentials`、`bucket`、`permission`、`other`；连不上 R2 时 `503 storage_unreachable`；部署配置里已经有 R2 绑定时 `409 conflict` |
| DELETE | `/instance/storage/s3` | 再验证 | 删掉设置里的密钥。文件和记录都留着 |
| GET | `/usage` | 会话 | 当日用量与各项预算、数据库和存储占用、数据库所在的区域（`database.region`，取不到时是 `null`）、近 30 天趋势、当前状态（正常 / 节流 / 写保护） |
| GET | `/instance/settings` | 会话 | 当前的各项限额，以及每项的可设范围（已考虑部署级封顶） |
| PATCH | `/instance/settings` | 再验证 | 修改限额。超出可设范围的值被拒绝 |
| PUT | `/instance/origin` | 再验证 | 修改规范源。必须从旧地址发起；修改后所有 Passkey 失效 |
| GET | `/instance/notifications` | 会话 | 邮件通知：部署里配好了没有、发件和收件地址、六类事件的开关、每日上限和可设范围、今天发了几封、没发出几封、最近一次发信失败 |
| PATCH | `/instance/notifications` | 再验证 | 修改开关和每日上限，只需提交要改的项 |
| POST | `/instance/notifications/test` | 会话 | 发一封测试邮件，计入每日上限。没配好发信时 `503 not_configured`；到了上限 `429 email_limit_reached`；发不出去 `502 email_failed`，错误信息里是 Cloudflare 给的原因（邮箱地址隐去） |
| GET | `/preferences` | 会话 | 使用偏好：新建笔记的默认类型、普通笔记和私密笔记本各自的外部媒体加载策略、文件夹和笔记各自的排序方式（`folder_sort`、`note_sort`）、笔记本的标题（`app_title`，最多 40 个字符，提交空串恢复为默认的 SecureNote）、闲置自动锁屏（`auto_lock`：`off`、`1m`、`5m`、`10m`、`15m`、`30m`、`1h`）、锁屏的快捷键（`lock_shortcut`，例如 `Mod+Shift+L`，提交空串恢复默认）、网页的会话闲置多久要重新登录（`web_session_idle`：`1h`、`6h`、`12h`、`1d`、`3d`、`7d`，[07-auth.md](07-auth.md) 第 3.3 节）、界面和邮件通知的语言（`language`：`zh-CN`、`en`）、编辑区的底部留白（`editor_end_space_enabled` 开关，默认开；`editor_end_space` 占可见高度的百分之几，10 到 90、按 10 调，默认 50。1.1 起才有，契约里是可选的）、界面上的时间按本地还是 UTC 显示（`time_display`：`local`、`utc`，默认 `local`；只管显示，接口里的时间照旧是 Unix 毫秒。2026-12-14 起有，契约里是可选的，D47）。所有设备共用 |
| PATCH | `/preferences` | 会话 | 修改偏好，只需提交要改的项。不需要再次验证，例外是放宽保护：关掉或调长 `auto_lock`、调长 `web_session_idle` 时要求最近再次验证过，否则 `403 reauth_required`（[07-auth.md](07-auth.md) 第 6 节） |

### 2.2 登录与会话

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/auth/params` | 无 | 主密码的盐和 KDF 参数 |
| POST | `/auth/login` | 无 | 主密码登录。开启了人机验证时要带 `turnstile_token`（`action` 为 `login`），没通过时不核对密码。Web 登录成功时同时种下（或续上）设备 cookie，用来判断是不是新设备（[07-auth.md](07-auth.md) 第 4.1 节） |
| GET | `/auth/session` | 会话 | 当前会话的信息。前端启动时用它判断是否已登录 |
| POST | `/auth/logout` | 会话 | 吊销当前会话 |
| POST | `/auth/reauth` | 会话 | 再次验证。锁着屏时，验证通过即解锁 |
| POST | `/auth/lock` | 会话 | 锁屏（[07-auth.md](07-auth.md) 第 6.1 节）。之后除了查看当前会话、解锁、登出，需要登录的接口都返回 `423 session_locked` |
| POST | `/auth/activity` | 会话 | 报告一次操作（键盘、鼠标、触摸），网页开着自动锁屏时最多每 2 分钟调一次，后台同步不调。网页会话距最后一次操作超过锁屏时长再加 3 分钟，服务端把会话锁上（[07-auth.md](07-auth.md) 第 6.1 节）。App 不用调 |
| PUT | `/auth/password` | 会话 | 修改主密码。请求里要带 `current_login_auth`（由当前主密码派生的认证值），每次都要，不看是否最近再次验证过 |
| GET | `/sessions` | 会话 | 列出所有会话 |
| DELETE | `/sessions/{id}` | 再验证 | 吊销指定会话。这个会话是从哪台设备登录的，那台设备一并忘掉，再登录时算新设备 |

### 2.3 Passkey

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| POST | `/auth/passkey/options` | 无 | 生成登录用的 challenge |
| POST | `/auth/passkey/verify` | 无 | 验证断言并创建会话 |
| POST | `/auth/passkey/reauth` | 会话 | 用 Passkey 再次验证身份，效果与重新输入主密码相同。challenge 用登录的那一个 |
| POST | `/passkeys/options` | 再验证 | 生成注册参数 |
| POST | `/passkeys` | 再验证 | 完成注册 |
| GET | `/passkeys` | 会话 | 列出 |
| PATCH | `/passkeys/{id}` | 会话 | 改名；客户端确认认证器支持 PRF 之后，用它把 `prf_capable` 标上 |
| DELETE | `/passkeys/{id}` | 再验证 | 删除，连同它的密钥槽 |

每个流程都是两步：先取参数，浏览器调用认证器，再把认证器的回应提交回来。参数和回应是 WebAuthn 规定的 JSON 形式（`PublicKeyCredential.parseCreationOptionsFromJSON` / `parseRequestOptionsFromJSON` 和 `toJSON()`），接口里原样传递。取参数时服务端种下一个签了名的 challenge cookie（`__Host-sn_wa`，两分钟有效，带着用途：登记、登录、解锁各不相同），提交时核对并清掉它。

最多登记 20 个。登录用的参数里列出已登记的凭据 id，这样不带可发现凭据的安全密钥也能用。

### 2.4 普通区

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/folders` | 会话 | 整棵文件夹树，不含回收站里的 |
| PUT | `/folders/{id}` | 会话 | 创建或更新。更新时只改出现的字段 |
| DELETE | `/folders/{id}` | 会话 | 进回收站 |
| GET | `/notes` | 会话 | 列出笔记的元数据。`folder_id` 是文件夹 id、`root`（根下），不传表示全部。置顶的在前，再按编辑时间倒序 |
| GET | `/notes/{id}` | 会话 | 元数据 + 正文 |
| POST | `/notes` | 会话 | 创建 |
| PATCH | `/notes/{id}` | 会话 | 改标题、移动、置顶 |
| PUT | `/notes/{id}/content` | 会话 | 保存正文，带基准版本 |
| DELETE | `/notes/{id}` | 会话 | 进回收站 |
| GET | `/trash` | 会话 | 回收站列表 |
| POST | `/trash/{type}/{id}/restore` | 会话 | 恢复 |
| DELETE | `/trash/{type}/{id}` | 会话 | 物理删除。只能删回收站里的条目。文件夹里内容很多时响应里 `has_more` 为真，再请求一次 |
| GET | `/search` | 会话 | 搜索标题和正文，最近编辑的在前，游标分页。`in=body` 时只搜正文：给本地有全部标题的客户端用，它自己搜标题，服务端少扫一遍笔记表 |

这些写接口与同步推送走的是同一段代码（[09-sync-protocol.md](09-sync-protocol.md) 第 5 节），区别只是结果的表达方式：

| 变更的结果 | 接口的响应 |
|---|---|
| `ok` | `200`，带条目当前的状态 |
| `adjusted` | `200`，响应里 `adjusted: true` |
| `conflict` | `409 conflict`，错误详情的 `note` 是服务端当前的元数据 |
| `gone` | `410 gone` |
| `rejected` | 按错误码：`400 invalid_request`、`413 too_large`、`507 database_full` |

- 创建和修改的请求体里带 `mutation_id`，由客户端生成，重试时保持不变。保存正文的重试连内容也原样不变（私密笔记连密文也不变）：服务端认不出编号时，靠比较正文认出它已经存上（[09](09-sync-protocol.md) 第 5.3 节）。删除和恢复不需要，服务端自己生成。
- 回收站只列出**直接被删除的**文件夹和笔记。被删除的文件夹里面的内容不单独列出，恢复文件夹时它们一起回来。
- 不分文件夹的列表和搜索都要扫一遍笔记表，读取行数随笔记总数增长（列表约等于笔记数，搜索约为笔记数的两倍）。某个文件夹的列表走索引，不受影响。

### 2.5 私密笔记本

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/vault` | 会话 | 是否已创建、当前是否解锁及到期时间、`params`（Vault Key 的 id、盐和 KDF 参数）、有没有能解锁的 Passkey（`passkey_unlock`）、这个会话登记过设备解锁凭据没有（`device_unlock`） |
| POST | `/vault` | 再验证 | 创建：提交校验值和两个必备的密钥槽 |
| DELETE | `/vault` | 再验证 | 删除私密笔记本。只能删除空的：里面还有文件夹或笔记（回收站里的也算）时返回 `409`，`details` 里的 `notes`、`folders` 是还剩多少。不要求解锁态 |
| POST | `/vault/reset` | 再验证 | 重建：把私密的文件夹、笔记、附件全部清掉，再删掉私密笔记本本身。给「二级密码和恢复密钥都丢了」用，不要求里面是空的，也不要求解锁态。内容多时响应里 `done` 为假，再请求一次。不可撤销 |
| POST | `/vault/unlock` | 会话 | 解锁，返回对应的密钥槽 |
| POST | `/vault/lock` | 会话 | 上锁 |
| PUT | `/vault/password` | 解锁 | 修改二级密码。`current_method` 说明 `current_auth` 是哪一样派生的：`password`（不填时）或 `recovery`（忘了二级密码，凭恢复密钥设新的）。Vault Key 和恢复密钥不变 |
| PUT | `/vault/recovery` | 解锁 | 重新生成恢复密钥 |
| POST | `/vault/keyslots` | 解锁 | 为某个 Passkey 建立密钥槽：提交 PRF 的输入（`prf_salt`，32 字节）和用 PRF 输出派生的密钥包好的 Vault Key。这个 Passkey 要先标记过 `prf_capable`。已有的密钥槽会被换掉 |
| GET | `/vault/keyslots` | 解锁 + 再验证 | 加密导出用：盐、KDF 参数、Vault Key 的 id，和二级密码、恢复密钥两个密钥槽。平时密钥槽只在解锁的那一刻交出对应的一个，这里是唯一一次两个都给。Passkey 的密钥槽不在其中 |
| POST | `/vault/unlock/passkey/options` | 会话 | 生成用 Passkey 解锁的 challenge。只列有密钥槽的凭据，并给出各自的 `prf_salt` |
| POST | `/vault/unlock/passkey` | 会话 | 验证断言，通过后进入解锁态并返回这个 Passkey 的密钥槽。不计入二级密码的失败计数，也不受它的锁定影响 |
| PUT | `/vault/device` | 解锁、再验证 | App 打开指纹解锁时登记设备解锁凭据（32 字节随机数，服务端在会话行上只存它的 HMAC）。只有 App 的会话能登记，已有的被换掉。除了解锁态还要求最近再次验证过（2026-12-08 起） |
| DELETE | `/vault/device` | 会话 | App 关掉指纹解锁：作废当前会话的凭据 |
| POST | `/vault/unlock/device` | 会话 | 用设备解锁凭据进入解锁态。Vault Key 在手机上由指纹解开，所以只返回 `unlocked_until` 和 `vk_id`，不返回密钥槽；`vk_id` 和手机上的对不上，说明私密笔记本在别处重建过。不计入二级密码的失败计数，也不受它的锁定影响 |

修改二级密码和重新生成恢复密钥除了要求解锁态，请求里还要带上当前的二级密码派生的认证值（修改二级密码时也可以是恢复密钥派生的）；它不对时返回 `401`，并计入解锁的失败锁定。

**私密的文件夹、笔记、回收站没有单独的接口**，全部走同步接口的私密流（第 2.8 节，`scope=vault`）：拉取变更得到元数据，批量取正文得到密文，推送变更完成所有写入。理由：客户端解锁后本来就要把私密流的全部元数据拉到内存里解密（列表、搜索、回收站都在本地算），再做一组列表接口是重复的；写入走同一个推送接口，服务端也只有一段代码。见 [19-decisions.md](19-decisions.md) 的 D30。

普通区和私密笔记本的条目字段完全不同（一边是 `title`、`doc`，另一边是 `meta_enc`、`content_enc`）。同步接口里它们放在各自的数组里（`folders` 和 `vault_folders`、`notes` 和 `vault_notes`……），每个数组里的结构是确定的，不需要「二选一」的联合类型。

设备解锁凭据（M11 加的）记在会话上：吊销会话（包括登出）时随之没有；删除、重建私密笔记本时所有会话的凭据都作废；修改二级密码、重新生成恢复密钥不影响它（Vault Key 没变）。

私密笔记本没有服务端搜索接口。

### 2.6 附件

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| POST | `/attachments` | 会话 | 初始化上传，预留配额。同一个 id 再次调用返回当前进度，不重复预留 |
| GET | `/attachments` | 会话 | 最大的若干个附件，以及引用它们的笔记。设置页用来帮主人腾空间 |
| PUT | `/attachments/{id}/body` | 会话 | 小文件单次上传 |
| PUT | `/attachments/{id}/parts/{n}` | 会话 | 上传一个分片 |
| GET | `/attachments/{id}/upload` | 会话 | 查询已完成的分片（续传用） |
| POST | `/attachments/{id}/complete` | 会话 | 完成上传 |
| DELETE | `/attachments/{id}/upload` | 会话 | 取消上传 |
| PUT | `/attachments/{id}/thumb` | 会话 | 上传缩略图 |
| POST | `/attachments/{id}/restore` | 会话 | 把一个已经被回收、文件还在的附件放回来。从备份恢复笔记时用 |
| GET | `/files/{id}` | 会话 | 下载或播放，支持 Range |
| GET | `/files/{id}/thumb` | 会话 | 缩略图 |

上传的三个 `PUT` 接口的请求体是文件本身（不是 JSON），必须带 `Content-Length`，并且等于初始化时声明的大小（分片则等于分片大小，最后一片是余下的部分）。它们不受 JSON 请求体 1.5 MiB 上限的约束。

初始化时提交的字段：`id`、`kind`（`image` / `video` / `audio` / `file`）、`size`、`thumb_size`（没有缩略图为 0）、`name`、`mime`、`width`、`height`、`duration_ms`、`sha256`（Base64URL）。小文件单次上传时，声明了 `sha256` 的由 R2 校验内容，不符返回 `400`；分片上传没有整体校验，由下载方自行核对。

私密附件用同一组接口，初始化时指明 `scope: "vault"`，此后该附件的所有操作（包括下载）都要求解锁态，否则返回 `423 vault_locked`。私密附件初始化时提交的是 `size`（密文的字节数）、`thumb_size`、`sha256`（针对密文）和三个密文字段：`meta_enc`（文件名、类型、尺寸、时长）、`wrapped_dek`、`nonce_prefix`；`name`、`mime` 等明文字段不填，服务端也不保存，种类一律记为 `file`。下载得到的是分块密文，类型固定为 `application/octet-stream`。

`POST /attachments/{id}/restore` 的请求体是备份里这个附件的元数据。私密附件同样指明 `scope: "vault"`，要求解锁态，并带上三个密文字段：备份之后重建过私密笔记本时，`wrapped_dek` 和 `meta_enc` 是客户端用现在的 Vault Key 重新包过、重新加密过的（文件的分块不绑定 Vault Key，不用动），同时传 `keep_thumb: false`：缩略图绑定着当时的 Vault Key，解不开了，它的文件留在待删除的清单里照常清掉。附件本来就在时原样返回；文件不在了、大小对不上、作用域对不上都返回 `404`。

### 2.6.1 备份

仅在实例启用了附件存储时可用（R2 绑定或设置里的访问密钥，总开关开着），否则返回 `404 attachments_disabled`。

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/backups` | 会话 | 备份列表、占用空间、下次备份时间 |
| POST | `/backups` | 会话 | 立即开始一次备份。备份分多次完成，这个接口只是开始它；已经有一份在进行时返回那一份 |
| GET | `/backups/{id}/files/{name}` | 再验证 | 读取备份的一个分段或清单。恢复和下载都通过它在浏览器里完成。`name` 是 `manifest.json`，或者清单里列出的分段文件名（`00000.ndjson`……）。只有完成的备份才能读 |
| POST | `/backups/{id}/otp-restore` | 再验证 | 从这份备份原样写回验证码器（M13，格式 3 起）。只在现在没有启用验证码器时可以，否则 `409 otp_exists`。一次读一段：`done` 为假时把 `next_chunk` 作为 `from_chunk` 再请求一次；最后一步才写回验证码器本身，没做完之前 App 看不到它。几次请求要是同一份备份：中途换了一份、有人启用了验证码器、两次写回撞在一起，都是 `409 conflict`，不带 `from_chunk` 从头再来。网页和 App 的会话都能用 |
| DELETE | `/backups/{id}` | 再验证 | 删除一份备份 |
| DELETE | `/backups` | 再验证 | 删除全部备份 |

备份的周期、保留份数等设置通过 `/instance/settings` 读写（`backup` 这个键，可设范围在 `ranges` 的 `backup_interval_days`、`backup_keep` 里）。笔记的恢复没有专门的接口：浏览器读取备份内容后，用普通的写接口把数据写回；私密条目先在浏览器里解开，再加密推送到私密流（`POST /sync/push`，`scope: "vault"`）。验证码器例外：网页碰不到它的接口，由服务端原样写回（上表的 `otp-restore`）。

清单的格式是 3。格式 2 比格式 1 多了 `vault`（`params` 里是 `vk_id`、`kdf_salt`、`kdf`，`keyslots` 是二级密码和恢复密钥的两个密钥槽，和 `GET /vault/keyslots` 给的相同；没有私密笔记本时为 `null`）。格式 3 又多了 `otp`：验证码器的 `otp_id`、签名算法、两把公钥、恢复密钥槽和槽的签名 `recovery_slot_signature`（没有时为 `null`；写回时服务端用清单里的根签名公钥核对，对不上就写 `null`，App 解锁后再补）、启用和换密钥的时间、条数 `items`，以及它的条目从第几段开始（`first_chunk`，条目单独成段放在最后，每行 `{"type":"otp_item","id","version","data"}`）；没有启用时为 `null`。`counts` 多了 `otp_items`，`seq` 多了 `otp_start`、`otp_end`。网页读得懂格式 1 到 3，读目录时跳过验证码器的条目。

### 2.7 分享

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| POST | `/notes/{id}/shares` | 会话 | 创建分享：有效期（小时）、可选的访问密码和访问次数上限。返回的令牌和完整链接只出现这一次 |
| GET | `/shares` | 会话 | 我创建的所有分享（没到期的），快到期的在前。`note_id` 参数可以只看某一篇笔记的 |
| DELETE | `/shares/{id}` | 会话 | 撤销。写保护期间也可以 |
| GET | `/public/shares/{id}` | 无 | 读取分享内容。令牌放在 `X-Share-Token` 请求头。有访问密码而还没通过校验时，只返回 `password_required: true` |
| POST | `/public/shares/{id}/verify` | 无 | 提交访问密码。同样要带令牌 |
| GET | `/public/shares/{id}/files/{attachment_id}` | 无 | 分享笔记里的附件。凭分享访问 cookie，支持 Range |
| GET | `/public/shares/{id}/files/{attachment_id}/thumb` | 无 | 上面那个附件的缩略图 |
| GET | `/instance/share-breaker` | 会话 | 分享熔断的状态：有没有配置、规则是否就绪、此刻是否在封禁中、最近一次失败的原因 |
| POST | `/instance/share-breaker/init` | 再验证 | 在实例的域名上创建一条停用状态的封禁规则 |
| POST | `/instance/share-breaker/lift` | 再验证 | 手动解除封禁 |

访客用的三个 `/public/` 接口不需要登录，也不读取主人的会话。它们各自可能返回 `404`（令牌不对）、`410 share_expired`、`429 share_limit_reached`、`503 budget_exhausted`；读附件时没有有效的分享访问 cookie 返回 `401`。详见 [12-sharing.md](12-sharing.md)。

### 2.8 同步

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/sync/head` | 会话 | 各流的当前序号 |
| GET | `/sync/changes` | 会话（私密流需解锁） | 增量拉取元数据 |
| POST | `/sync/contents` | 同上 | 批量取正文 |
| POST | `/sync/push` | 同上 | 批量推送变更 |

导出功能不单设接口，由客户端通过同步接口拉取全量数据后在本地打包。

### 2.9 验证码器（M13）

验证码器（[20](20-otp-authenticator-plan.md)）的接口**只认 App 的会话**，网页的会话一律 `403 app_only`。认证一栏：「App」是 App 的会话；「解锁」是 App 的会话，并且验证码器处于解锁态（[07](07-auth.md) 第 12 节，否则 `423 otp_locked`）；「再验证」另外要求最近再次验证过身份（主密码或 Passkey，[07](07-auth.md) 第 6 节）。没有启用时，除了 `GET /otp`、`GET /otp/challenge`、`POST /otp/enable`、`POST /otp/lock`、`POST /otp/reset` 和取消中转（`DELETE /otp/transfers/{id}`），都返回 `404 not_found`。图标包的两个接口和启没启用无关。

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/otp` | App | 状态：是否启用；启用了的有 `otp_id`、签名算法、两把公钥、启用和换密钥的时间；当前会话是否解锁、到什么时候；解锁时还有这条流的序号 `seq`、恢复密钥槽 `recovery_slot` 和槽的签名 `recovery_slot_signature`（契约可选。扫码换过来的手机本机没有核对过的槽，写加密备份时用这一份：先用自己的根公钥核对签名，对不上或为 `null` 就不写。启用得早、还没补上签名的为 `null`） |
| GET | `/otp/challenge?purpose=` | App | 签名用的挑战（`enable`、`unlock`、`recovery`、`rekey`、`disable`），2 分钟有效。无状态，不写库。带着服务端的时间 `server_time`（2026-12-14 起，契约可选），App 启用、解锁时用它对时 |
| POST | `/otp/enable` | App | 启用：`otp_id`、两把公钥、恢复密钥槽、槽的签名 `recovery_slot_signature`（根签名私钥签，06 第 9.8 节的 `otp-slot`），加挑战和两个签名（`enable`）。已经启用了的返回 `409 otp_exists` |
| POST | `/otp/unlock` | App | 用根签名（`unlock`）解锁。返回 `unlocked_until` |
| POST | `/otp/lock` | App | 上锁 |
| POST | `/otp/recovery` | App | 用恢复签名（`recovery`）取回恢复密钥槽和 `otp_id`。不解锁 |
| POST | `/otp/recovery-slot-signature` | 解锁 | 补上槽的签名 `{ "recovery_slot_signature": "…" }`，已有时覆盖：用现在的根签名公钥核对现在的槽，对了才存，返回 `{ "ok": true }`。给启用得早、还没有签名的用；App 只签设备槽里自己核对过、和服务端逐字节相同的槽。核对之后别处换过密钥是 `409 conflict`（`details.reason` 是 `key_changed`） |
| POST | `/otp/disable` | App、再验证 | 用根签名（`disable`）停用：删掉验证码器的全部数据 |
| POST | `/otp/reset` | App、再验证 | 所有手机都丢了、恢复密钥也丢了时重置：效果同停用，不要签名（20 第 4.4 节） |
| GET | `/otp/changes` | 解锁 | 拉取（[09](09-sync-protocol.md) 第 12.1 节）；带着服务端的时间 `server_time`，App 估算时钟偏差 |
| POST | `/otp/push` | 解锁 | 推送（09 第 12.2 节） |
| POST | `/otp/rekeys` | 解锁 | 开始换密钥，返回暂存的 id；这个会话之前没提交的作废（09 第 12.3 节） |
| POST | `/otp/rekeys/{id}/items` | 解锁 | 上传一批新的密文，每批最多 100 条，同一条再传覆盖前一次。一份暂存的条数不能超过条数上限（`max_otp_items`）和现在的条数里大的那个，超了 `409 too_many_items`、这一批不写；数据库满了时 `507 database_full` |
| POST | `/otp/rekeys/{id}/commit` | 解锁 | 三个签名（`rekey`）加新的两把公钥、恢复密钥槽和槽的签名（新的根签名私钥签），一次换上。暂存的条目和现在的对不上时 `409 conflict`，`details.reason` 是 `items_changed`，`details.missing`、`details.stale`、`details.extra` 是对不上的条数；别处换过密钥或重置过是 `key_changed` |
| DELETE | `/otp/rekeys/{id}` | 解锁 | 放弃换密钥 |
| POST | `/otp/transfers` | App | 新手机发起换手机的中转（06 第 9.9 节），返回中转 id 和过期时间（5 分钟）。这个会话之前的作废 |
| GET | `/otp/transfers/{id}` | 解锁 | 旧手机确认之前看：发起的设备名、登录时间、过期时间、是否已经放入，以及 `own`：是不是当前这个会话自己发起的（契约可选，服务端总是给） |
| PUT | `/otp/transfers/{id}` | 解锁 | 旧手机放入中转内容（108 字节），只能放一次，再放是 `409 conflict`。中转是当前这个会话自己发起的返回 `403 transfer_own_session`：正常换手机是旧手机授权新手机发起的，自己发起又自己放入，只能是有人拿着这台手机的会话令牌、把他生成的码经别的途径送了过来 |
| POST | `/otp/transfers/{id}/take` | App，只限发起的会话 | 新手机取：还没放入时 `ready` 为假；放入了就返回内容，同时删掉这条中转 |
| DELETE | `/otp/transfers/{id}` | App，只限发起的会话 | 取消 |
| GET | `/otp/icons` | App | 这个实例钉住的图标包（2026-12-15 起）：`id`、`name`、`version`、`format`（`aegis` 是带 `pack.json` 的 zip，`simple-icons` 是 npm 的 tgz）、`size`、`sha256`，按匹配的先后排。版本和哈希写在服务端的代码里（`apps/server/src/otp-icon-packs.ts`），随发布更新 |
| GET | `/otp/icons/{id}` | App | 下载一个图标包：实例从钉住的上游地址取来，原样流给 App，不改内容。实例不算哈希（免费计划每次请求只有 10 毫秒 CPU），App 按上一个接口给的 SHA-256 核对。上游失败、带的长度不对时 `502 icon_pack_unavailable`；上游没带长度的，按钉住的大小卡死，多了、少了这次下载都会中途出错。只下整包、从不按网站取，上游和实例都不知道主人用了哪些网站（20 第 7 节） |

- 签名、挑战、内容的拼法见 [06](06-crypto-spec.md) 第 9.8 节。签名不对（包括槽的签名）返回 `401 invalid_signature`，计入失败锁定；挑战过期、用途不对、不是这个会话的返回 `400 invalid_challenge`，不计入。
- 公钥、恢复密钥槽、密文都是 base64url（不带 `=`）。服务端核对长度、信封头和种类编号，核对签名公钥不是小阶点、签名的 S 小于 L，解不开任何内容。
- 实例的写保护期间，解锁、上锁、取回恢复密钥槽照常；推送、换密钥、换手机、启用、停用暂停。
- 主人在 App 里换密钥时可以选「同时删除现有的实例备份」，用的是第 2.6.1 节的 `DELETE /backups`（再验证），App 的会话也能用。

### 2.10 App 检查更新

实例替 App 看官方仓库在 GitHub 上的发布页，并把安装包流给它，App 只连自己的实例。两个接口只认 App 的会话，网页的会话一律 `403 app_only`。

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/app-update?channel=` | App | 渠道里最高的版本：`stable` 只看正式版，`beta` 连同 beta 和 rc 一起看。`release` 里有标签、版本号、`versionCode`、日期、最低系统、大小、SHA-256 和中英文说明；一个都没有时是 `null`。是不是比手上的新由 App 比 |
| GET | `/app-update/{tag}/apk` | App | 下载这个版本的安装包（arm64-v8a），原样流出，实例不算哈希。支持 `Range: bytes=N-`（回 `206`），别的写法当没有；范围超出文件是 `416`。标签不合格 `400`，没有这个版本 `404 not_found` |

- 版本取自发布列表 `releases.atom`（GitHub 只给最近 10 个发布）和各版本的 `android.json`。按语义化版本从高到低看，标签有了、清单还没传上去的跳过，最多看 3 个。
- 上游连不上、出错（包括仓库没公开时的 404），清单不合格，或者安装包的长度、范围和清单对不上，都是 `502 app_update_unavailable`。
- 查到的结果和清单在 Cloudflare 的缓存里放 1 小时，两个渠道分开；失败不缓存。
- 上游的地址写在代码里。`APP_UPDATE_UPSTREAM` 只给测试用：换成别的源，要 `https`，`http` 只收 `localhost` 和 `127.0.0.1`。

### 2.11 代取外部图片

普通笔记的外部图片设成「安全加载」时（偏好 `external_media_normal` 是 `proxy`，[13](13-editor-spec.md) 第 4.4.1 节），图片由实例替主人向图床取（D50）。

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/external-images?url=` | 会话 | 代取一张图片，流式转出。每日请求预算用完后暂停（`503 budget_exhausted`） |

- 地址要 `https`，不收 IP、`localhost`、`.local`、`.internal`、带账号的和实例自己的域名，不合格是 `400 invalid_request`。跳转最多 5 次，每一跳都重新核对。
- 类型按文件头认，不信图床说的：PNG、JPEG、GIF、WebP、AVIF、BMP、ICO，以及图床说是 SVG、内容也是的 SVG。最大 20 MB，等图床回应最多 10 秒，传的时候图床 20 秒没有动静就断开。
- 图床连不上、出错、内容不合格都是 `502 external_image_unavailable`。传到一半才发现太大的，连接中途断开。
- 向图床的请求只带 `Accept` 和 `User-Agent: SecureNote`，Cloudflare 会再加上 `CF-Worker: <实例的域名>`。
- 响应带 `sandbox` 的内容安全策略、`nosniff` 和 `Cache-Control: private, max-age=604800`。
- 取到的在 Cloudflare 的缓存里放 7 天左右（过期时间错开），失败的记 5 分钟。只在当前机房有效，可能提前被清掉。命中缓存也算一次请求。
- `EXTERNAL_IMAGE_STUB` 只给测试用：本机的一个源，全部图片改向 `<源>/?url=<原地址>` 要，不是本机的不认。

## 3. 限制一览

下表是协议层面的固定限制。主人可以调整的限额（存储、每日预算、分享等）不在此列，见 [03-quota-budget.md](03-quota-budget.md) 第 7 节。

| 项目 | 上限 |
|---|---|
| 单个 JSON 请求体 | 1.5 MiB |
| 富文本笔记的 `doc` | 512 KiB |
| 富文本笔记的 `markdown`（派生） | 256 KiB |
| Markdown 笔记的 `markdown`（源码） | 768 KiB |
| 私密正文密文 | 768 KiB（Base64 后约 1 MiB） |
| 上传分片 | 8 MiB（私密附件为 8,388,736 字节） |
| 小文件单次上传 | 16 MiB |
| 单次推送的变更数 | 10 |
| 验证码器的一条（种类 8 的信封） | 4,140 字节 |
| 验证码器拉取每页 | 100 条 |
| 换密钥每批上传 | 100 条 |
| `sync/contents` 一次的 id 数 | 50 |
| 列表每页 | 默认 50，最大 200 |
| 搜索关键词 | 1–100 字符。服务端用 `instr()` 匹配，没有 `LIKE` 那样的 50 字节限制 |

## 4. 接口客户端的生成

**只维护一份契约：OpenAPI 文档。** Web 和 App 的接口客户端都从它生成，谁也不直接依赖服务端的源码类型。

```mermaid
flowchart LR
  Z[服务端路由定义<br/>zod schema] -->|@hono/zod-openapi 导出| O[openapi.json<br/>提交到仓库]
  O -->|openapi-typescript| W[Web 的类型<br/>+ openapi-fetch]
  O -->|swagger_parser| A[App 的 dio 客户端]
```

| 环节 | 做法 |
|---|---|
| 契约的来源 | 服务端的路由用 `@hono/zod-openapi` 定义，一条命令导出 OpenAPI 3.1 文档。导出的内容跟着路由的注册顺序走，不要随意调换，否则契约文件会无意义地变动 |
| 契约的存放 | 导出的 `openapi.json` 放在 `packages/api-contract/`，**提交到仓库** |
| 防止漂移 | 持续集成里重新导出一次并与仓库里的文件比较，不一致则失败。改了接口却忘了更新契约的提交过不了检查 |
| Web | `openapi-typescript`（7.13）从契约生成类型；`openapi-fetch`（0.17）是一个很小的请求封装，直接使用这些类型 |
| App | `swagger_parser`（2.5）从同一份契约生成 dio 客户端：`serializer: plain`，不用 build_runner；`unknown_enum_values: preserve`，服务端新增的枚举值不报错。契约里没有声明认证方式，App 在外面包一层，用拦截器加 `Authorization: Bearer` 和 Access 服务令牌的请求头（M9 实测） |
| 变更可见性 | 契约文件的差异在代码评审里一目了然。破坏兼容的改动（删字段、改类型）能在这里被看出来 |

不使用 Hono 的 `hc` 客户端。它的好处是不需要生成步骤，但会让 Web 依赖服务端的 TypeScript 类型，变成第二条契约通道：Web 能编译通过不代表 App 生成的客户端也对。统一从 OpenAPI 生成之后，两端看到的接口必然一致。

为了让两个生成器都好处理，接口设计上避免：联合类型、可空的数组、同一字段在不同情况下类型不同。

契约里有几处写法是为了让 `swagger_parser` 认得（都是 M9 实测出来的）：

- `GET /notes` 的 `folder_id` 是带 pattern 的字符串 `^(root|<UUID>)$`，不用 `anyOf`。
- `PUT /attachments/{id}/thumb` 的请求类型列出 `image/jpeg`、`image/png`、`image/webp`，不用通配的 `image/*`。`image/jpeg` 放第一个：类型有多个时，生成的客户端固定发第一个，App 的缩略图统一生成 JPEG。
- `GET /sync/changes` 的 `cursor` 是必填的非负整数，和服务端的校验一致。
- 错误类型叫 `ApiError`：叫 `Error` 会和 Dart 自带的类重名。

契约的测试（`packages/api-contract/test/contract.test.ts`）有三条规则，防止再出现生成器认不出的写法：参数不用 `anyOf`、`oneOf`；请求体的类型不用通配符；没有「可为空的对象引用」，这样的字段做成可选的（[09](09-sync-protocol.md) 第 5 节）。
