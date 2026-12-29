# 08 · 数据模型

## 1. 约定

| 项目 | 约定 |
|---|---|
| 主键 | 同步的条目（文件夹、笔记、附件）和私密笔记本的 `vk_id`、密钥槽：UUID 文本（建议 v7，小写），**由客户端生成**。这样离线创建的数据不用等服务端分配 id。其余的由服务端生成：会话、Passkey、备份是随机 UUID，分享是 12 字节随机数的 Base64URL |
| 时间 | 整数，Unix 毫秒，**一律 UTC**。详细规则见 1.1 |
| 作用域 | `scope` 列取值 `normal` 或 `vault` |
| 二进制 | 密文、哈希、盐、密钥槽等一律以 **Base64URL 文本**存放（列类型为 TEXT），服务端原样存取，不做编解码。不使用 BLOB 列：实测 1 MiB 的数据，写进二进制列要 36–65 毫秒 CPU，读出 14–17 毫秒，读出来还是逐字节的数字数组；存成文本写入 6–7 毫秒，读出不到 1 毫秒。代价是多占三分之一的空间 |
| 布尔 | 整数 0 / 1 |
| 外键 | **不用**。子表的行（正文、附件引用、分片上传、分享、Passkey 的密钥槽）由删除父行的那一批语句显式删掉，插入子行的那一批语句开头断言父行存在。服务端测试在每个测试结束时检查没有指向不存在的父行的行。原来的 6 个外键在迁移 `20261129094011_drop_foreign_keys` 里去掉 |
| 表结构变更 | 一个版本内只做加法（加表、加列、加索引）。删除和改名分到后续版本做。只去掉约束的重建（例如去掉外键）可以，列不变，旧版本的代码照样能用 |

### 1.1 时间一律用 UTC

数据库里所有与时间有关的数据都以 UTC 为准，没有例外。

| 规则 | 说明 |
|---|---|
| 时间点 | 存为整数，Unix 毫秒。它本身就是 UTC，不带时区 |
| 日期 | 需要按天统计时（例如 `usage_daily.day`），存为 UTC 的日期，格式 `YYYY-MM-DD` |
| 一天的边界 | 每日预算、同类通知每天一封、匿名写入日预算，都以 UTC 的 00:00 为界。这与 Cloudflare 免费额度的重置时间一致 |
| 时长 | 回收站保留 30 天、分享有效期、备份周期等，都按「时间点加上固定的毫秒数」计算，不按日历日计算。分享设 1 天，就是创建时刻之后的 24 小时整 |
| 谁来生成时间 | 服务端的当前时间取自 Worker 的时钟，本身就是 UTC。客户端提交的编辑时间（`updated_at`）也必须是 UTC 的 Unix 毫秒 |
| SQL 里的时间函数 | 不使用 `'localtime'` 修饰符，不使用 `CURRENT_TIMESTAMP` 这类返回字符串的写法。需要当前时间时由服务端代码算好后作为参数传入 |
| 不存时区 | 数据库里不保存任何时区信息。用户所在的时区只存在于客户端 |
| 显示 | 换算成「年-月-日 时:分」只在客户端显示时进行：默认按设备的本地时区，偏好 `time_display` 选了 UTC 时按 UTC（D47）。「今天」这类相对说法按同一个时区算 |
| 定时任务 | 触发表达式按 UTC 解释。「每 7 天备份一次」是距离上次备份满 7 × 24 小时，不是「每周一」 |
| 日志与导出 | 日志里的时间用 UTC。导出文件里的时间是 Unix 毫秒，另附一份 ISO 8601 的 UTC 字符串（以 `Z` 结尾）方便阅读 |

客户端提交的时间不可信：它只用于显示和排序。顺序和并发控制依靠服务端的同步序号和版本号，不依靠任何时间戳（见 [09-sync-protocol.md](09-sync-protocol.md) 第 3 节）。设备时钟不准不会破坏同步。

下面的 SQL 是设计说明，不是最终的迁移文件。最终的表由 Drizzle 的 schema 定义生成。

## 2. 实例与同步元数据

```sql
-- 只有一行，id 固定为 1
CREATE TABLE instance (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  instance_id       TEXT NOT NULL,          -- 认领时生成
  canonical_origin  TEXT NOT NULL,          -- 规范源
  claimed_at        INTEGER NOT NULL,
  login_salt        TEXT NOT NULL,
  login_kdf         TEXT NOT NULL,          -- JSON：算法与参数
  login_verifier    TEXT NOT NULL,          -- HMAC(pepper-login, login_auth)
  login_changed_at  INTEGER NOT NULL,
  reset_token_used  TEXT,                   -- 上一次用过的 RESET_TOKEN 的哈希
  sync_epoch        INTEGER NOT NULL DEFAULT 1,
  r2_bytes_used     INTEGER NOT NULL DEFAULT 0,
  r2_bytes_reserved INTEGER NOT NULL DEFAULT 0,
  r2_quota_bytes    INTEGER NOT NULL,       -- 附件总容量上限，默认 5 GB
  settings          TEXT NOT NULL           -- JSON：其余可配置的限额，见下
);

-- 每个作用域一行
CREATE TABLE sync_meta (
  scope          TEXT PRIMARY KEY,          -- 'normal' | 'vault' | 'otp'（验证码器，第 13 节）
  seq            INTEGER NOT NULL,          -- 当前最大的同步序号
  min_valid_seq  INTEGER NOT NULL DEFAULT 0 -- 低于此值的游标必须全量重同步
);

-- 并发控制用的断言表，永远是空的。用法见 09-sync-protocol.md
CREATE TABLE _cas_guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);

-- 每日用量的近似记录
CREATE TABLE usage_daily (
  day            TEXT PRIMARY KEY,          -- 'YYYY-MM-DD'，UTC
  requests       INTEGER NOT NULL DEFAULT 0,
  share_requests INTEGER NOT NULL DEFAULT 0, -- 其中来自分享页的请求
  rows_read      INTEGER NOT NULL DEFAULT 0,
  rows_written   INTEGER NOT NULL DEFAULT 0,
  anon_writes    INTEGER NOT NULL DEFAULT 0,
  emails_sent    INTEGER NOT NULL DEFAULT 0, -- 发出的通知邮件（16-deployment.md 第 5.3 节）
  lockout_emails INTEGER NOT NULL DEFAULT 0, -- 不再使用：锁定不发邮件了。迁移只加不改，列留着
  emails_skipped INTEGER NOT NULL DEFAULT 0  -- 到了每日上限、没有发出的
);

-- 邮件通知记下的标记
CREATE TABLE notify_marks (
  key        TEXT PRIMARY KEY,  -- 'state:write_protected' 之类：正处在这个状态里，回到正常时删掉，再进入才再发
                                -- 'backup_failures'：value 是「备份 id:出错次数」，到第三次发一封
                                -- 'send_failure'：value 是最近一次发信失败的 JSON，之后发成功就删掉
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### 2.1 可配置的限额

`instance.settings` 是一个 JSON 对象，保存主人设置的各项限额、偏好，以及备份、邮件通知、人机验证、附件存储等功能的配置（各占一个键）。限额每一项的含义、默认值、可设范围和到达后的行为见 [03-quota-budget.md](03-quota-budget.md) 第 7 节；取值和校验以 `apps/server/src/settings.ts` 为准。

```jsonc
{
  "limits": {
    "attachment_max_bytes": 2147483648,     // 单个附件大小
    "allow_video_upload": true,
    "db_warn_bytes": 400000000,             // 数据库容量预警，400 MB（这里的 MB 是 1000 × 1000 字节）
    "db_max_bytes": 480000000,              // 数据库容量上限，480 MB
    "daily_requests": 80000,
    "daily_rows_written": 80000,
    "daily_rows_read": 4000000,
    "daily_anon_writes": 2000,
    "daily_share_requests": 5000,
    "daily_requests_per_share": 500,
    "share_breaker_threshold": 0,           // 分享熔断阈值。0 表示等于 daily_share_requests；未配置 API 令牌时不生效
    "max_active_shares": 50,
    "share_max_ttl_hours": 2160,            // 90 天
    "share_allow_media": true,
    "autosave_max_interval_sec": 30,
    "sync_poll_interval_sec": 60,
    "trash_retention_days": 30,
    "max_otp_items": 500                    // 验证码器的条目数上限，账号和分组合计，「最近删除」里的也算（M13）
  },
  "backup": {
    "enabled": true,                        // 仅在启用了 R2 时生效
    "interval_days": 7,
    "keep": 3,
    "retain_attachments": true              // 已删除的附件推迟到最旧的备份被轮换后才真正删除
  },
  "share_breaker": {                        // 分享熔断的状态。由服务端自己维护，不是主人填的设置；没有初始化时不存在
    "zone_id": "…", "ruleset_id": "…", "rule_id": "…",   // 封禁规则建在哪里
    "host": "note.example.com",             // 规则是给哪个主机名建的
    "active": false,                        // 封禁规则此刻是否启用
    "tripped_at": null,                     // 最近一次触发的时间
    "hold_day": null,                       // 主人手动解除的那一天（UTC 日期），这一天之内不再自动触发
    "last_error": null, "last_error_at": null  // 最近一次调用 Cloudflare 接口失败的原因和时间
  },
  "preferences": {                          // 偏好（使用习惯），登录后随时可改，不需要再次验证。没改过的项不存，取默认
    "default_note_format": "rich",          // 新建笔记的默认类型：'rich' | 'markdown'
    "external_media_normal": "click",       // 普通笔记里的外部图片和音视频：'always' | 'click' | 'proxy' | 'never'
    "external_media_vault": "click",        // 私密笔记本里的，与普通笔记分别设置，没有 'proxy'
    "folder_sort": "name_asc",              // 文件夹怎么排：'manual' 或按名称、创建时间、修改时间
    "note_sort": "updated_desc",            // 笔记怎么排：按修改时间、创建时间、标题
    "auto_lock": "off",                     // 闲置多久自动锁屏：'off' | '1m' … '1h'
    "web_session_idle": "1d",               // 网页的会话闲置多久要重新登录：'1h' … '7d'（07-auth.md 第 3.3 节）
    "language": "zh-CN",                    // 界面和邮件通知的语言：'zh-CN' | 'en'
    "app_title": "…",                       // 笔记本的标题，默认 SecureNote 时不存
    "lock_shortcut": "Mod+Shift+L",         // 锁屏的快捷键，默认值不存
    "editor_end_space_enabled": true,       // 编辑区底部留白的开关（14-web-client.md 第 4.1 节），默认开
    "editor_end_space": 50,                 // 底部留白占可见高度的百分之几：10 … 90，按 10 调；关掉时留着
    "time_display": "local"                 // 界面上的具体时间按哪里的时间显示：'local'（设备的时区）| 'utc'（D47）
  },
  "notifications": {                        // 邮件通知，部署里配好了发信才生效。没改过时不存在，全部取默认
    "events": {                             // 每类事件可单独关闭，默认全开
      "budget": true,                       // 写保护、请求预算用完
      "storage": true,                      // 数据库、附件存储到预警线
      "backup": true,                       // 定期备份出错、被放弃、因空间不足被跳过
      "share_breaker": true,                // 分享熔断被触发
      "new_device": true,                   // 新设备登录
      "security": true                      // 主密码被修改或重置
    },
    "daily_max": 20                         // 所有通知合计每天最多几封，1–100
  },
  "turnstile": {                            // 人机验证，开启时才有。机密不会从接口返回
    "site_key": "…", "secret_key": "…"
  },
  "attachments": { "enabled": false },      // 附件总开关，只在关掉时存在；没有这个键就是开着
  "storage": {                              // 在设置里填的 R2 访问密钥，没填时不存在。部署配置里有 R2 绑定时不会用到
    "account_id": "…",                      // 32 位十六进制
    "bucket": "…",
    "access_key_id": "…",
    "sealed_secret": "…",                   // 加密后的 Secret Access Key，见 06-crypto-spec.md 第 3 节（storage-credentials）
    "enabled_at": 1795877756258             // 「测试并开启」成功的时间
  }
}
```

说明：

- 附件总容量单独放在 `r2_quota_bytes` 列上，因为预留配额的 SQL 要直接用它做比较。
- 读取设置时，缺失的键取默认值。新版本增加限额项时不需要迁移。
- 写入设置时，服务端按「可设范围」和部署级封顶值校验，超出的拒绝。
- `usage_daily` 保留最近 90 天，更早的由 Cron 清除。

## 3. 认证

```sql
CREATE TABLE sessions (
  id                     TEXT PRIMARY KEY,
  token_hash             TEXT NOT NULL UNIQUE,   -- SHA-256(令牌)
  kind                   TEXT NOT NULL,          -- 'web' | 'app'
  device_name            TEXT NOT NULL,
  created_at             INTEGER NOT NULL,
  last_seen_at           INTEGER NOT NULL,       -- 最多每小时更新一次（闲置时长很短时按它的四分之一）
  expires_at             INTEGER NOT NULL,
  reauth_at              INTEGER,                -- 最近一次再次验证的时间
  vault_unlocked_until   INTEGER,                -- 空表示未解锁
  vault_unlock_started   INTEGER,                -- 用于计算 8 小时绝对上限
  device_unlock_verifier TEXT,                   -- App 的设备解锁凭据的 HMAC
  locked_at              INTEGER,                -- 锁屏的时间，空表示没有锁屏
  device_id              TEXT,                   -- 从哪台设备登录的：known_devices.id
  active_at              INTEGER,                -- 最后一次真有操作的时间（07-auth.md 第 6.1 节）：登录、解锁时记下，
                                                 -- 网页最多每 2 分钟报一次；开着自动锁屏时服务端按它判断闲置。
                                                 -- 空表示这一列加上之前登录的，按 last_seen_at 算
  otp_unlocked_until     INTEGER,                -- 验证码器的解锁态，空表示未解锁（07-auth.md 第 12 节）
  otp_unlock_started     INTEGER                 -- 用于计算 1 小时的绝对上限
);
CREATE INDEX sessions_expires ON sessions (expires_at);

-- 登录过的设备，「新设备登录」的邮件通知用（07-auth.md 第 4.1 节）
CREATE TABLE known_devices (
  id           TEXT PRIMARY KEY,                 -- SHA-256(设备令牌)：Web 的在设备 cookie 里，App 的是请求体里的 device_token
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL                  -- 最近一次用它登录的时间
);

CREATE TABLE passkeys (
  id             TEXT PRIMARY KEY,
  credential_id  TEXT NOT NULL UNIQUE,
  public_key     TEXT NOT NULL,
  sign_count     INTEGER NOT NULL,
  transports     TEXT,
  name           TEXT NOT NULL,
  prf_capable    INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  last_used_at   INTEGER
);

-- 失败锁定的计数
CREATE TABLE auth_throttle (
  bucket        TEXT PRIMARY KEY,   -- 例如 'login:203.0.113.0/24'、'reauth:<会话 id>'、'unlock:<会话 id>'、'unlock:global'、'otp:<会话 id>'
  fail_count    INTEGER NOT NULL,
  locked_until  INTEGER,
  updated_at    INTEGER NOT NULL
);
```

吊销会话就是删除那一行。过期的会话行和陈旧的 `auth_throttle` 行由 Cron 清理。

## 4. 私密笔记本

```sql
-- 只有一行，启用私密笔记本时创建
CREATE TABLE vault (
  id                 INTEGER PRIMARY KEY CHECK (id = 1),
  vk_id              TEXT NOT NULL,       -- 当前 Vault Key 的 id
  kdf_salt           TEXT NOT NULL,
  kdf_params         TEXT NOT NULL,
  password_verifier  TEXT NOT NULL,       -- HMAC(pepper-vault, 密码认证值)
  recovery_verifier  TEXT NOT NULL,       -- HMAC(pepper-vault, 恢复认证值)
  created_at         INTEGER NOT NULL,
  password_changed_at INTEGER NOT NULL
);

CREATE TABLE vault_keyslots (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,              -- 'password' | 'recovery' | 'passkey'
  passkey_id  TEXT,                       -- 仅 passkey 槽：对应的 Passkey
  prf_salt    TEXT,                       -- 仅 passkey 槽
  wrapped_vk  TEXT NOT NULL,              -- 密文信封，种类 1
  created_at  INTEGER NOT NULL
);
CREATE INDEX vault_keyslots_passkey ON vault_keyslots (passkey_id);
```

`password` 和 `recovery` 各恰好一行。Android 的设备槽不在服务端，只有会话行上的 `device_unlock_verifier`。

`vk_id` 和各个密钥槽的 `id` 由客户端生成（UUID），因为它们是密文的附加认证数据的一部分，加密的时候就要知道。

私密附件在 `attachments` 表里的 `kind` 一律是 `file`，`name`、`mime`、`width`、`height`、`duration_ms` 都是空的：这些信息加密在 `meta_enc` 里，服务端只知道密文有多大。

## 5. 文件夹与笔记

普通区和私密笔记本共用同一组表，用 `scope` 区分。两者是**两棵互不相连的树**：`parent_id` 和 `folder_id` 只能指向同一作用域内的文件夹。

```sql
CREATE TABLE folders (
  id           TEXT PRIMARY KEY,
  scope        TEXT NOT NULL,
  parent_id    TEXT,                -- 空表示在根下
  name         TEXT,                -- 仅 normal
  meta_enc     TEXT,                -- 仅 vault：密文信封，种类 5
  wrapped_dek  TEXT,                -- 仅 vault：密文信封，种类 2
  sort_key     TEXT NOT NULL,       -- 同级排序
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  deleted_at   INTEGER,             -- 非空表示在回收站
  change_seq   INTEGER NOT NULL,
  mutation_id  TEXT                 -- 最近一次写入的变更 id，用于幂等
);
CREATE INDEX folders_sync   ON folders (scope, change_seq, id);
CREATE INDEX folders_parent ON folders (parent_id);

CREATE TABLE notes (
  id               TEXT PRIMARY KEY,
  scope            TEXT NOT NULL,
  folder_id        TEXT,
  title            TEXT,              -- 仅 normal
  excerpt          TEXT,              -- 仅 normal：列表里显示的摘要，客户端生成，最长 200 字符
  meta_enc         TEXT,              -- 仅 vault：密文信封，种类 3
  wrapped_dek      TEXT,              -- 仅 vault
  format           TEXT NOT NULL,     -- 笔记类型：'rich'（富文本）| 'markdown'
  pinned           INTEGER NOT NULL DEFAULT 0,
  schema_version   INTEGER NOT NULL,  -- 编辑器 schema 版本。Markdown 笔记固定为 0，不参与版本判断
  content_version  INTEGER NOT NULL,  -- 正文每保存一次加 1
  content_size     INTEGER NOT NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,  -- 客户端的编辑时间，用于显示和排序
  deleted_at       INTEGER,
  change_seq       INTEGER NOT NULL,
  mutation_id      TEXT
);
CREATE INDEX notes_sync ON notes (scope, change_seq, id);
CREATE INDEX notes_list ON notes (scope, folder_id, deleted_at, pinned DESC, updated_at DESC, id);
-- notes_list 以文件夹开头，不分文件夹按时间列（「最新」）用不上它，要把笔记表扫一遍。
-- 没有为它另建索引：每次保存要多写 1 行，而 Web 和 App 的列表都从本地的元数据来

-- 正文与元数据分开存：列表查询不会读到大字段
CREATE TABLE note_contents (
  note_id      TEXT PRIMARY KEY,
  doc          TEXT,   -- 仅 normal 的富文本笔记：Tiptap JSON，最大 512 KiB。Markdown 笔记为空
  markdown     TEXT,   -- 仅 normal：富文本笔记是派生的 Markdown（最大 256 KiB）；Markdown 笔记是源码本身（最大 768 KiB）
  content_enc  TEXT    -- 仅 vault：密文信封，种类 4。密文最大 768 KiB，Base64 后约 1 MiB
);
```

说明：

- 笔记有两种类型，由 `notes.format` 区分（见 [13-editor-spec.md](13-editor-spec.md) 第 0 节）：

  | 类型 | `doc` | `markdown` | 以哪个为准 |
  |---|---|---|---|
  | 富文本 `rich` | Tiptap JSON | 从 JSON 派生 | `doc` |
  | Markdown | 空 | 你写的源码，原样保存 | `markdown` |

- 两种类型的 `markdown` 列都有内容，所以搜索和导出直接用这一列，不需要区分类型。不另存纯文本。App 的阅读视图不用它，和编辑器一样显示文档（[15](15-mobile-client.md) 第 5 节）。
- `folders.sort_key` 由客户端生成，规则见 [19](19-decisions.md) 的 D27（末尾追加用计数器，插到两个之间取中点）。App 把 Web 的算法（`apps/web/app/utils/helper/sort-key.ts`）照搬到 Dart。两端用同一份测试向量 `packages/shared/vectors/sort-key.json` 核对：340 组「前后两个键 → 新键」，以及报错和排序的用例。向量由 `apps/web/scripts/generate-sort-key-vectors.ts` 用 Web 的实现生成（`node apps/web/scripts/generate-sort-key-vectors.ts`）。
- 私密笔记的内容整体加密在 `content_enc` 里，`format` 列仍是明文（服务端知道笔记的类型，不知道内容）。
- 服务端不解析 `doc` 和 `markdown`，只检查长度，并检查与 `format` 是否相符（Markdown 笔记不应带 `doc`）。`excerpt` 由客户端生成后提交。
- 类型转换是一次普通的正文保存：同时改写 `format`、`doc`、`markdown`，走同样的并发控制，笔记 id 不变。

### 5.1 字段的更新规则

| 字段 | 规则 |
|---|---|
| 正文（`doc`、`markdown`、`content_enc`） | 乐观并发：提交时带基准 `content_version`，不匹配则拒绝 |
| 标题、所在文件夹、置顶、排序、文件夹名称 | 后写覆盖：按到达服务端的先后，后到的生效 |

这样分开的原因：一台设备改正文、另一台设备把笔记移到别的文件夹，不应该被当成冲突。

## 6. 附件

```sql
CREATE TABLE attachments (
  id            TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,
  status        TEXT NOT NULL,       -- 'pending' | 'committed'
  kind          TEXT NOT NULL,       -- 'image' | 'video' | 'audio' | 'file'
  r2_key        TEXT NOT NULL,
  thumb_r2_key  TEXT,
  size          INTEGER NOT NULL,    -- R2 对象的字节数
  thumb_size    INTEGER NOT NULL DEFAULT 0,  -- 缩略图的字节数，初始化上传时声明，同样计入配额
  name          TEXT,                -- 仅 normal
  mime          TEXT,                -- 仅 normal
  width         INTEGER,             -- 仅 normal
  height        INTEGER,
  duration_ms   INTEGER,
  sha256        TEXT,                -- 客户端计算，针对 R2 对象的字节
  meta_enc      TEXT,                -- 仅 vault：密文信封，种类 6
  wrapped_dek   TEXT,                -- 仅 vault
  nonce_prefix  TEXT,                -- 仅 vault：分块加密的 nonce 前缀
  created_at    INTEGER NOT NULL,
  committed_at  INTEGER,
  unreferenced_at INTEGER,           -- 引用数变为 0 的时间。刚上传完、还没有被引用时也有值
  change_seq    INTEGER NOT NULL     -- pending 时为 0，不进同步流
);
CREATE INDEX attachments_sync  ON attachments (scope, change_seq, id);
CREATE INDEX attachments_sweep ON attachments (status, unreferenced_at);

-- 笔记与附件是多对多关系
CREATE TABLE note_attachments (
  note_id        TEXT NOT NULL,
  attachment_id  TEXT NOT NULL,
  PRIMARY KEY (note_id, attachment_id)
);
CREATE INDEX note_attachments_rev ON note_attachments (attachment_id);

-- 进行中的分片上传
CREATE TABLE uploads (
  attachment_id  TEXT PRIMARY KEY,
  r2_upload_id   TEXT NOT NULL,
  part_size      INTEGER NOT NULL,
  total_parts    INTEGER NOT NULL,
  parts          TEXT NOT NULL,     -- JSON 对象：已完成分片的序号 → etag
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL
);

-- 等着从 R2 删除的对象
CREATE TABLE r2_garbage (
  key         TEXT PRIMARY KEY,     -- R2 里的 key
  size        INTEGER NOT NULL,     -- 占用的字节数；真正删除时从已用空间里扣减
  deleted_at  INTEGER NOT NULL      -- 附件的记录被删除的时间
);
CREATE INDEX r2_garbage_due ON r2_garbage (deleted_at);
```

几点说明：

- `uploads.parts` 用 `json_set()` 在一条语句里修改。客户端会同时上传几个分片，读出来改完再写回去的话，后写的会盖掉先写的。
- 小文件单次上传没有 `uploads` 行。过期与否看 `attachments.created_at`。
- `r2_garbage` 是「记录已删、文件还在」这段时间的账。文件要晚于记录删除（见第 10 节），这期间得有地方记着该删哪些 key、它们占多少空间。

引用关系由客户端在每次保存正文时声明（提交这篇笔记用到的附件 id 列表），服务端不从正文里解析。原因有二：私密笔记的正文服务端看不懂；冲突副本需要和原笔记共用附件。

## 7. 分享

```sql
CREATE TABLE shares (
  id                 TEXT PRIMARY KEY,     -- 出现在分享网址里，不是秘密
  note_id            TEXT NOT NULL,
  token_hash         TEXT NOT NULL,        -- SHA-256(分享令牌)
  password_verifier  TEXT,                 -- HMAC(pepper-share, id ‖ 密码)，空表示无密码
  expires_at         INTEGER NOT NULL,
  max_views          INTEGER,              -- 访问次数上限，空表示不限
  view_count         INTEGER NOT NULL DEFAULT 0,  -- 近似值，最多每分钟更新一次
  created_at         INTEGER NOT NULL
);
CREATE INDEX shares_note    ON shares (note_id);
CREATE INDEX shares_expires ON shares (expires_at);
```

撤销分享就是删除那一行。只有 `scope = 'normal'` 的笔记可以被分享，由服务端在创建时检查。

`view_count` 在 Worker 内存里累计，随用量统计一起落库（一次落库最多更新 20 个分享的计数）。到达 `max_views` 后正文不再提供，同时把 `expires_at` 提前到一小时之后（已经打开页面的访客在这段时间里还能加载图片和视频），到期后由定时任务删除。单个分享当天的请求数只在内存里统计，不落库。

分享熔断的状态（规则建在哪里、是否已启用、启用时间）记在 `instance.settings` 的 `share_breaker` 键里（见第 2.1 节）。它用「只改这一个键」的语句写入；保存别的设置时，这个键以数据库里此刻的值为准，不会被旧值盖掉。

## 8. 备份

仅在启用了 R2 时使用。设计见 [16-deployment.md](16-deployment.md) 第 8.5 节。

```sql
CREATE TABLE backups (
  id            TEXT PRIMARY KEY,
  status        TEXT NOT NULL,       -- 'running' | 'complete' | 'failed'
  triggered_by  TEXT NOT NULL,       -- 'schedule' | 'manual'（trigger 是 SQL 的保留字，不用它做列名）
  started_at    INTEGER NOT NULL,
  completed_at  INTEGER,
  normal_seq    INTEGER NOT NULL,    -- 开始时各条同步流的序号
  vault_seq     INTEGER NOT NULL,
  otp_seq       INTEGER NOT NULL DEFAULT 0, -- 验证码器的流（M13 加的）
  cursor        TEXT,                -- 进行到哪张表的哪一行，供下一次定时任务接着做
  chunk_count   INTEGER NOT NULL DEFAULT 0,
  bytes         INTEGER NOT NULL DEFAULT 0,
  note_count    INTEGER NOT NULL DEFAULT 0,
  error         TEXT                 -- 失败或被跳过的原因：'storage_full' | 'stalled'
);
CREATE INDEX backups_started ON backups (started_at);
```

- 定时任务每次只推进若干段，进度记在 `cursor` 里（一个 JSON：进行到哪张表的哪一行，各表已经写了多少行）。
- 判断「数据有没有变化」：比较三条流当前的序号和上一份完成的备份记录的序号，都相同就跳过。
- 删除一份备份：删除它在存储桶里的全部文件，再删这一行。

## 9. 墓碑

软删除（进回收站）不需要墓碑，它就是一次普通的字段更新。只有**物理删除**才需要：

```sql
CREATE TABLE tombstones (
  scope        TEXT NOT NULL,
  entity_type  TEXT NOT NULL,   -- 'folder' | 'note' | 'attachment' | 'otp_item'
  id           TEXT NOT NULL,
  change_seq   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL DEFAULT 0,  -- 物理删除发生的时间，回收时靠它判断是否满 90 天
  PRIMARY KEY (entity_type, id)
);
CREATE INDEX tombstones_sync ON tombstones (scope, change_seq, id);
```

墓碑只有 id、序号和删除时间，不含标题等任何内容。保留 90 天后由 Cron 清除，同时把 `sync_meta.min_valid_seq` 推进到被清除的最大序号。两件事在同一个批次里完成。

### 9.1 处理过的变更

推送的响应丢了、重发之前别处又改过这一条时，靠它认出重发的变更上一回已经生效（[09](09-sync-protocol.md) 第 5.3 节，D44）：

```sql
CREATE TABLE applied_mutations (
  mutation_id      TEXT PRIMARY KEY,
  scope            TEXT NOT NULL,
  entity_type      TEXT NOT NULL,   -- 'folder' | 'note' | 'otp_item'
  entity_id        TEXT NOT NULL,
  status           TEXT NOT NULL,   -- 'ok' | 'adjusted'
  change_seq       INTEGER NOT NULL, -- 这次写入的序号
  content_version  INTEGER,          -- 保存正文：写入后的正文版本
  created_at       INTEGER NOT NULL
) WITHOUT ROWID;
```

只有编号、条目的 id、状态和版本号，不含任何内容。和写入在同一批里插入；什么都没变的变更、新建笔记、物理删除不记。`WITHOUT ROWID`（迁移里手工加的）让主键就是表本身：插入、删除各算 1 行写入。没有按时间的索引，Cron 每天 UTC 3 点扫一遍整张表，删掉满 30 天的（一次最多 2 万条）。

## 10. 删除语义

| 动作 | 效果 |
|---|---|
| 删除笔记 | 设 `deleted_at`，进回收站；同时撤销它的所有分享 |
| 删除文件夹 | 只设这个文件夹的 `deleted_at`。它下面的子文件夹和笔记**不逐条修改**，是否「已删除」由祖先推导 |
| 恢复 | 清空 `deleted_at`。若原来所在的文件夹已不存在，恢复到根下 |
| 回收站到期（默认 30 天） | Cron 物理删除，写墓碑，附件引用随之减少。每 6 小时检查一次，一次最多删 1,000 行，删不完的留到下一次 |
| 移入私密笔记本 | 原条目**立即物理删除**并写墓碑，不进回收站。见 [09-sync-protocol.md](09-sync-protocol.md) 第 9 节 |
| 附件引用数变为 0 | 记下 `unreferenced_at`，24 小时后才可回收 |
| 附件回收 | D1 行删除并写墓碑，对象的 key 记进 `r2_garbage`；R2 对象再延后 7 天才真正删除（配合 Time Travel 的恢复窗口）。开启了「附件随备份保留」时，延后到最旧的一份备份被轮换掉之后 |

删除文件夹不级联的原因：一个文件夹下可能有上千条笔记，逐条写会消耗大量写入行额度。代价是查询时要排除「祖先已删除」的条目，用递归查询算出已删除的子树即可。文件夹层级深度上限为 16。

## 11. R2 对象的 key

| 前缀 | 内容 |
|---|---|
| `a/<附件 id>` | 普通区附件 |
| `at/<附件 id>` | 普通区缩略图 |
| `v/<附件 id>` | 私密附件（分块密文） |
| `vt/<附件 id>` | 私密缩略图（密文） |
| `b/<备份 id>/<序号>.ndjson` | 一份备份的各个分段，每行一条记录 |
| `b/<备份 id>/manifest.json` | 备份的清单，最后写入。没有它的备份视为未完成。格式 2 起带着私密笔记本的 `vk_id`、盐、KDF 参数和两个必备的密钥槽（D42）；格式 3 起带着验证码器的 id、两把公钥、恢复密钥槽和槽的签名（第 13 节） |

key 里不包含文件名和任何可读信息。

## 12. 大小限制

| 项目 | 上限 | 依据 |
|---|---|---|
| 富文本笔记的正文 JSON | 512 KiB | 一次保存的 CPU 要控制在 10 毫秒内，实测见表后 |
| 富文本笔记的派生 Markdown | 256 KiB | 同上 |
| Markdown 笔记的源码 | 768 KiB | 同上 |
| 单篇私密正文密文 | 768 KiB（Base64 后约 1 MiB） | 同上 |
| 标题 | 500 字符 | |
| 文件夹名称 | 200 字符 | |
| 文件夹深度 | 16 层 | |
| 单个附件 | 5 GiB | 分片 8 MiB × 最多 640 片；另受剩余配额限制 |
| 单次推送的变更数 | 10 | D1 每次调用 50 条查询 |
| 验证码器的一条（种类 8 的信封） | 4,140 字节（记录最长 4,096 字节） | [06](06-crypto-spec.md) 第 9.5、9.6 节 |
| 验证码器的条目数 | 默认 500，主人可调 | [03](03-quota-budget.md) 第 7.1 节 |

正文上限的依据：一次保存（解析请求体，加上写入批次）的 CPU 随正文大小线性增长，2026-11-26 在真实环境里量的：

| 正文大小 | CPU（毫秒） |
|---|---|
| 165 KB（约 10 万字） | 2 |
| 410 KB（约 25 万字） | 4–7 |
| 825 KB（约 50 万字） | 8–10 |
| 1.65 MB（约 100 万字） | 18–19 |

从 D1 读出正文的开销相近。要放宽上限，先按 [17](17-testing.md) 第 2.1 节的办法重新量。

## 13. 验证码器（M13）

验证码器（[20](20-otp-authenticator-plan.md)）在服务端只有密文、公钥、id、版本号和时间，解不开，也分不出哪条是账号、哪条是分组。格式见 [06](06-crypto-spec.md) 第 9 节，同步见 [09](09-sync-protocol.md) 第 12 节，接口见 [10](10-api.md) 第 2.9 节。

```sql
-- 只有一行，启用时创建，停用、重置时删除
CREATE TABLE otp (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  otp_id              TEXT NOT NULL,     -- 验证码器的 id，App 启用时生成；在附加认证数据和签名消息里
  sign_alg            TEXT NOT NULL,     -- 签名算法，现在只有 'ed25519'
  root_public_key     TEXT NOT NULL,     -- 根签名公钥，base64url（32 字节）
  recovery_public_key TEXT NOT NULL,     -- 恢复签名公钥
  recovery_slot       TEXT NOT NULL,     -- 恢复密钥槽：种类 9 的信封，base64url
  recovery_slot_signature TEXT,          -- 根签名私钥对槽的签名（06 第 9.8 节的 otp-slot），base64url；还没补上的是空
  created_at          INTEGER NOT NULL,
  rekeyed_at          INTEGER            -- 最近一次换密钥的时间，没换过是空
);

-- 账号和分组共用一张表
CREATE TABLE otp_items (
  id           TEXT PRIMARY KEY,         -- App 生成的 UUID
  version      INTEGER NOT NULL,         -- 新建时是 1，每写一次加 1；也在附加认证数据里
  data         TEXT NOT NULL,            -- 种类 8 的信封，base64url
  size         INTEGER NOT NULL,         -- 信封的字节数
  change_seq   INTEGER NOT NULL,
  mutation_id  TEXT,                     -- 最后一次写入的变更编号（09 第 5.3 节）；从备份写回途中是 restore:<备份 id>
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX otp_items_sync ON otp_items (change_seq, id);

-- 换手机的中转（06 第 9.9 节）：5 分钟过期，取走即删
CREATE TABLE otp_transfers (
  id          TEXT PRIMARY KEY,          -- 服务端生成的 UUID，在二维码和附加认证数据里
  session_id  TEXT NOT NULL,             -- 发起的会话（新手机）
  content     TEXT,                      -- 旧手机放进来的中转内容，base64url；放进来之前是空
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- 换密钥时分批上传的新密文（06 第 9.10 节）：提交时一次换上，放弃或 30 分钟过期后删除
CREATE TABLE otp_rekeys (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE TABLE otp_rekey_items (
  rekey_id   TEXT NOT NULL,
  id         TEXT NOT NULL,              -- 条目的 id
  version    INTEGER NOT NULL,           -- 换上之后的版本号，必须是现在的加 1
  data       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  digest     TEXT NOT NULL,              -- 信封的 SHA-256（十六进制），提交时算签名的内容用，不用再读一遍密文
  PRIMARY KEY (rekey_id, id)
);
```

- 「最近删除」里的条目也是 `otp_items` 里的普通一行，删除时间在密文里。彻底删除时才删掉这一行、写墓碑（`scope` 是 `otp`，`entity_type` 是 `otp_item`）。
- 种类 8 的信封 300 到 4,140 字节，去掉 44 字节的头、nonce 和标签之后必须是 256 的整数倍（记录补齐到 256 字节的整数倍，最长 4,096 字节）。服务端只核对这些和信封头，解不开内容。
- 停用和重置：删掉这五张表的全部行和这条流的墓碑，清掉所有会话的验证码器解锁态，把 `sync_meta` 里 `otp` 一行的 `min_valid_seq` 推到当前序号：旧游标一律失效，重新启用后从 0 拉起。序号本身不归零。
- 换密钥只改 `otp` 一行和全部条目，`otp_id` 不变；同时作废其它会话的解锁态和没取走的中转。
- 恢复密钥槽的签名：启用、换密钥时 App 一起上传，服务端用（新的）根签名公钥核对过才存；启用得早、没有签名的，由解锁后的 App 补上（`POST /otp/recovery-slot-signature`）。换密钥时跟着槽一起换，停用、重置时跟着那一行删掉。扫码换过来的手机写加密备份前用它核对向服务端要来的槽（06 第 9.10 节）。
- 过期的中转和换密钥的暂存由 Cron 清理。
