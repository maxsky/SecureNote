// 数据库表结构。设计说明见 docs/08-data-model.md。
//
// 约定：
// - 时间一律是 UTC 的 Unix 毫秒（整数）。
// - 二进制数据（哈希、盐、密文）一律存 Base64URL 文本，不用 BLOB 列。
// - 文本主键额外加一条 `IS NOT NULL` 的约束：SQLite 的非整数主键默认允许 NULL，
//   而当前的 Drizzle 候选版生成的建表语句不带 NOT NULL。
// - 不用外键（docs/08-data-model.md 第 1 节）。子表的行（正文、附件引用、分片上传、分享、Passkey 的密钥槽）
//   由删除父行的那一批语句显式删掉，插入子行的那一批语句开头断言父行存在。
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** 实例信息。只有一行，id 固定为 1。认领时写入。 */
export const instance = sqliteTable(
    'instance',
    {
        id: integer('id').primaryKey(),
        instanceId: text('instance_id').notNull(),
        canonicalOrigin: text('canonical_origin').notNull(),
        claimedAt: integer('claimed_at').notNull(),
        loginSalt: text('login_salt').notNull(),
        /** JSON：算法与参数 */
        loginKdf: text('login_kdf').notNull(),
        /** HMAC(pepper-login, login_auth) */
        loginVerifier: text('login_verifier').notNull(),
        loginChangedAt: integer('login_changed_at').notNull(),
        /** 上一次用过的 RESET_TOKEN 的哈希 */
        resetTokenUsed: text('reset_token_used'),
        syncEpoch: integer('sync_epoch').notNull().default(1),
        r2BytesUsed: integer('r2_bytes_used').notNull().default(0),
        r2BytesReserved: integer('r2_bytes_reserved').notNull().default(0),
        r2QuotaBytes: integer('r2_quota_bytes').notNull(),
        /** JSON：其余可配置的限额。缺失的键取默认值 */
        settings: text('settings').notNull().default('{}'),
    },
    (t) => [check('instance_singleton', sql`${t.id} = 1`)],
);

/** 每个同步流一行。 */
export const syncMeta = sqliteTable(
    'sync_meta',
    {
        /** normal、vault，以及验证码器的 otp（M13，docs/09-sync-protocol.md 第 12 节） */
        scope: text('scope', { enum: ['normal', 'vault', 'otp'] }).primaryKey(),
        seq: integer('seq').notNull(),
        minValidSeq: integer('min_valid_seq').notNull().default(0),
    },
    (t) => [check('sync_meta_scope', sql`${t.scope} IS NOT NULL AND ${t.scope} IN ('normal', 'vault', 'otp')`)],
);

/**
 * 并发控制用的断言表，永远是空的。
 * 断言成立时不插入任何行；不成立时试图插入 0，违反约束，整批回滚。
 * 用法见 docs/09-sync-protocol.md 第 6 节。
 */
export const casGuard = sqliteTable('_cas_guard', { ok: integer('ok').notNull() }, (t) => [
    check('cas_guard', sql`${t.ok} = 1`),
]);

/** 每日用量的近似记录。day 是 UTC 日期。 */
export const usageDaily = sqliteTable(
    'usage_daily',
    {
        day: text('day').primaryKey(),
        requests: integer('requests').notNull().default(0),
        shareRequests: integer('share_requests').notNull().default(0),
        rowsRead: integer('rows_read').notNull().default(0),
        rowsWritten: integer('rows_written').notNull().default(0),
        anonWrites: integer('anon_writes').notNull().default(0),
        /** 当天发出的通知邮件（docs/16-deployment.md 第 5.3 节） */
        emailsSent: integer('emails_sent').notNull().default(0),
        /** 不再使用：起初是「登录被锁定」的封数，后来锁定不发邮件了。迁移只加不改，列留着 */
        lockoutEmails: integer('lockout_emails').notNull().default(0),
        /** 因为到了每日上限而没有发出的 */
        emailsSkipped: integer('emails_skipped').notNull().default(0),
    },
    (t) => [check('usage_daily_day', sql`${t.day} IS NOT NULL`)],
);

/**
 * 邮件通知记下的标记（docs/16-deployment.md 第 5.3 节）。
 * - 状态类的事件（写保护、存储到预警线等）：进入时写一行、发一封，回到正常时删掉，再进入才会再发；
 * - 一份备份出错了几次：value 是「备份 id:次数」，到第三次发一封；
 * - 最近一次发信失败：value 是 JSON。
 */
export const notifyMarks = sqliteTable(
    'notify_marks',
    {
        key: text('key').primaryKey(),
        value: text('value').notNull(),
        updatedAt: integer('updated_at').notNull(),
    },
    (t) => [check('notify_marks_key', sql`${t.key} IS NOT NULL`)],
);

/** 登录会话。吊销就是删除这一行。 */
export const sessions = sqliteTable(
    'sessions',
    {
        id: text('id').primaryKey(),
        /** SHA-256(令牌) */
        tokenHash: text('token_hash').notNull().unique(),
        kind: text('kind', { enum: ['web', 'app'] }).notNull(),
        deviceName: text('device_name').notNull(),
        createdAt: integer('created_at').notNull(),
        /** 最多每小时更新一次 */
        lastSeenAt: integer('last_seen_at').notNull(),
        expiresAt: integer('expires_at').notNull(),
        /** 最近一次再次验证的时间 */
        reauthAt: integer('reauth_at'),
        /** 空表示私密笔记本未解锁 */
        vaultUnlockedUntil: integer('vault_unlocked_until'),
        vaultUnlockStarted: integer('vault_unlock_started'),
        /** App 的设备解锁凭据的 HMAC */
        deviceUnlockVerifier: text('device_unlock_verifier'),
        /** 锁屏的时间。空表示没有锁屏；锁屏期间只能解锁（再次验证）或登出（docs/07-auth.md 第 6.1 节） */
        lockedAt: integer('locked_at'),
        /** 从哪台设备登录的：known_devices.id。在「登录的设备」里移除这个会话时，这台设备一并忘掉 */
        deviceId: text('device_id'),
        /**
         * 最后一次真有操作（键盘、鼠标、触摸）的时间：登录、解锁时记下，之后网页最多每 2 分钟报一次（POST /auth/activity），
         * 后台同步不算。开着自动锁屏时服务端按它判断网页会话闲置了多久（docs/07-auth.md 第 6.1 节，D39）。
         * 空表示这一列加上之前登录的会话，按 last_seen_at 算
         */
        activeAt: integer('active_at'),
        /** 验证码器的解锁态，空表示未解锁（docs/07-auth.md 第 12 节） */
        otpUnlockedUntil: integer('otp_unlocked_until'),
        /** 用于计算 1 小时的绝对上限 */
        otpUnlockStarted: integer('otp_unlock_started'),
    },
    (t) => [check('sessions_id', sql`${t.id} IS NOT NULL`), index('sessions_expires').on(t.expiresAt)],
);

/**
 * 登录过的设备（docs/07-auth.md 第 4.1 节）。浏览器第一次登录时种下一个长期的设备 cookie，这里只存它的 SHA-256。
 * 登录时带着认得的设备 cookie 就不是新设备，不发「新设备登录」的邮件。
 */
export const knownDevices = sqliteTable(
    'known_devices',
    {
        /** SHA-256(设备令牌) */
        id: text('id').primaryKey(),
        createdAt: integer('created_at').notNull(),
        /** 最近一次用它登录的时间 */
        lastSeenAt: integer('last_seen_at').notNull(),
    },
    (t) => [check('known_devices_id', sql`${t.id} IS NOT NULL`)],
);

/** 失败锁定的计数。bucket 形如 `login:203.0.113.0/24`、`unlock:<会话 id>`。 */
export const authThrottle = sqliteTable(
    'auth_throttle',
    {
        bucket: text('bucket').primaryKey(),
        failCount: integer('fail_count').notNull(),
        lockedUntil: integer('locked_until'),
        updatedAt: integer('updated_at').notNull(),
    },
    (t) => [check('auth_throttle_bucket', sql`${t.bucket} IS NOT NULL`)],
);

/**
 * 文件夹。普通区和私密笔记本共用这张表，用 scope 区分，是两棵互不相连的树。
 * 删除文件夹只改这一行；它下面的内容是否「已删除」由祖先推导（docs/08-data-model.md 第 10 节）。
 */
export const folders = sqliteTable(
    'folders',
    {
        id: text('id').primaryKey(),
        scope: text('scope', { enum: ['normal', 'vault'] }).notNull(),
        /** 空表示在根下 */
        parentId: text('parent_id'),
        /** 仅 normal */
        name: text('name'),
        /** 仅 vault：密文信封 */
        metaEnc: text('meta_enc'),
        /** 仅 vault：密文信封 */
        wrappedDek: text('wrapped_dek'),
        /** 同级排序 */
        sortKey: text('sort_key').notNull(),
        createdAt: integer('created_at').notNull(),
        updatedAt: integer('updated_at').notNull(),
        /** 非空表示在回收站 */
        deletedAt: integer('deleted_at'),
        changeSeq: integer('change_seq').notNull(),
        /** 最近一次写入的变更 id，用于幂等 */
        mutationId: text('mutation_id'),
    },
    (t) => [
        check('folders_id', sql`${t.id} IS NOT NULL`),
        index('folders_sync').on(t.scope, t.changeSeq, t.id),
        index('folders_parent').on(t.parentId),
    ],
);

/** 笔记的元数据。正文在 note_contents 里，列表查询不会读到大字段。 */
export const notes = sqliteTable(
    'notes',
    {
        id: text('id').primaryKey(),
        scope: text('scope', { enum: ['normal', 'vault'] }).notNull(),
        folderId: text('folder_id'),
        /** 仅 normal */
        title: text('title'),
        /** 仅 normal：列表里显示的摘要，客户端生成 */
        excerpt: text('excerpt'),
        /** 仅 vault：密文信封 */
        metaEnc: text('meta_enc'),
        /** 仅 vault */
        wrappedDek: text('wrapped_dek'),
        /** 笔记类型：rich（富文本）或 markdown */
        format: text('format').notNull(),
        pinned: integer('pinned').notNull().default(0),
        /** 编辑器 schema 版本。Markdown 笔记固定为 0 */
        schemaVersion: integer('schema_version').notNull(),
        /** 正文每保存一次加 1 */
        contentVersion: integer('content_version').notNull(),
        contentSize: integer('content_size').notNull(),
        createdAt: integer('created_at').notNull(),
        /** 客户端的编辑时间，只用于显示和排序 */
        updatedAt: integer('updated_at').notNull(),
        deletedAt: integer('deleted_at'),
        changeSeq: integer('change_seq').notNull(),
        mutationId: text('mutation_id'),
    },
    (t) => [
        check('notes_id', sql`${t.id} IS NOT NULL`),
        index('notes_sync').on(t.scope, t.changeSeq, t.id),
        index('notes_list').on(t.scope, t.folderId, t.deletedAt, sql`${t.pinned} DESC`, sql`${t.updatedAt} DESC`, t.id),
    ],
);

/** 笔记的正文，与元数据分开存。 */
export const noteContents = sqliteTable(
    'note_contents',
    {
        noteId: text('note_id').primaryKey(),
        /** 仅 normal 的富文本笔记：Tiptap JSON。Markdown 笔记为空 */
        doc: text('doc'),
        /** 仅 normal：富文本笔记是派生的 Markdown，Markdown 笔记是源码本身 */
        markdown: text('markdown'),
        /** 仅 vault：密文信封 */
        contentEnc: text('content_enc'),
    },
    (t) => [check('note_contents_note_id', sql`${t.noteId} IS NOT NULL`)],
);

/**
 * 墓碑：物理删除的记录。只有 id、序号和删除时间，不含任何内容。
 * 进回收站不需要墓碑，那只是一次普通的字段更新。
 */
export const tombstones = sqliteTable(
    'tombstones',
    {
        scope: text('scope', { enum: ['normal', 'vault', 'otp'] }).notNull(),
        /** folder、note、attachment，验证码器的 otp_item */
        entityType: text('entity_type').notNull(),
        id: text('id').notNull(),
        changeSeq: integer('change_seq').notNull(),
        /** 物理删除发生的时间。墓碑保留 90 天后由定时任务回收，靠它判断 */
        createdAt: integer('created_at').notNull().default(0),
    },
    (t) => [primaryKey({ columns: [t.entityType, t.id] }), index('tombstones_sync').on(t.scope, t.changeSeq, t.id)],
);

/**
 * 处理过的变更（D44，2026-12-07 定的）：推送的响应丢了、客户端重发之前别处又改过这一条时，
 * 靠它认出这次重发上一回已经生效，不再写，返回当时的结果（docs/09-sync-protocol.md 第 5.3 节）。
 * 只记真的写了的变更：文件夹、笔记，M13 起还有验证码器的条目（新建笔记靠 id 认、物理删除靠墓碑认，不记）。
 * 保留 30 天，定时任务回收。
 *
 * 迁移里手工加了 WITHOUT ROWID（Drizzle 写不出来）：主键就是表本身，插入、删除各算 1 行写入；
 * 普通的表主键另有一个索引，插入要算 2 行（实测）。test/schema.test.ts 守着这一点。
 */
export const appliedMutations = sqliteTable(
    'applied_mutations',
    {
        mutationId: text('mutation_id').primaryKey(),
        scope: text('scope', { enum: ['normal', 'vault', 'otp'] }).notNull(),
        /** folder、note，验证码器的 otp_item */
        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        /** ok 或 adjusted */
        status: text('status').notNull(),
        /** 这次写入的同步序号 */
        changeSeq: integer('change_seq').notNull(),
        /** 保存正文：这次写入后的正文版本。别的变更为空 */
        contentVersion: integer('content_version'),
        createdAt: integer('created_at').notNull(),
    },
    (t) => [check('applied_mutations_mutation_id', sql`${t.mutationId} IS NOT NULL`)],
);

/**
 * 附件的元数据。文件本身在 R2 里（docs/11-attachments.md）。
 * 上传完成之前是 pending，不进同步流；完成后是 committed。
 * 引用数变为 0 时记下 unreferenced_at，过了宽限期由定时任务删除这一行并写墓碑。
 */
export const attachments = sqliteTable(
    'attachments',
    {
        id: text('id').primaryKey(),
        scope: text('scope', { enum: ['normal', 'vault'] }).notNull(),
        /** pending、committed */
        status: text('status').notNull(),
        /** image、video、audio、file */
        kind: text('kind').notNull(),
        r2Key: text('r2_key').notNull(),
        /** 上传了缩略图才有 */
        thumbR2Key: text('thumb_r2_key'),
        /** R2 对象的字节数 */
        size: integer('size').notNull(),
        /** 缩略图的字节数，初始化上传时声明。它同样计入配额 */
        thumbSize: integer('thumb_size').notNull().default(0),
        /** 仅 normal */
        name: text('name'),
        /** 仅 normal */
        mime: text('mime'),
        /** 仅 normal */
        width: integer('width'),
        height: integer('height'),
        durationMs: integer('duration_ms'),
        /** 客户端计算，针对 R2 对象的字节 */
        sha256: text('sha256'),
        /** 仅 vault：密文信封 */
        metaEnc: text('meta_enc'),
        /** 仅 vault */
        wrappedDek: text('wrapped_dek'),
        /** 仅 vault：分块加密的 nonce 前缀 */
        noncePrefix: text('nonce_prefix'),
        createdAt: integer('created_at').notNull(),
        committedAt: integer('committed_at'),
        /** 引用数变为 0 的时间。刚上传完、还没有被任何笔记引用时也有值 */
        unreferencedAt: integer('unreferenced_at'),
        /** pending 时为 0 */
        changeSeq: integer('change_seq').notNull(),
    },
    (t) => [
        check('attachments_id', sql`${t.id} IS NOT NULL`),
        index('attachments_sync').on(t.scope, t.changeSeq, t.id),
        index('attachments_sweep').on(t.status, t.unreferencedAt),
    ],
);

/** 笔记与附件的引用关系，多对多。由客户端在保存正文时声明，服务端不解析正文。 */
export const noteAttachments = sqliteTable(
    'note_attachments',
    {
        noteId: text('note_id').notNull(),
        attachmentId: text('attachment_id').notNull(),
    },
    (t) => [primaryKey({ columns: [t.noteId, t.attachmentId] }), index('note_attachments_rev').on(t.attachmentId)],
);

/** 进行中的分片上传。小文件单次上传不用它。 */
export const uploads = sqliteTable(
    'uploads',
    {
        attachmentId: text('attachment_id').primaryKey(),
        r2UploadId: text('r2_upload_id').notNull(),
        partSize: integer('part_size').notNull(),
        totalParts: integer('total_parts').notNull(),
        /** JSON 对象：已完成分片的序号 → etag */
        parts: text('parts').notNull().default('{}'),
        createdAt: integer('created_at').notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (t) => [check('uploads_attachment_id', sql`${t.attachmentId} IS NOT NULL`)],
);

/**
 * 等着从 R2 删除的对象。附件的数据库行删除之后，文件还要留一段时间：
 * D1 的 Time Travel 能把数据库恢复到 7 天内的任意时刻，文件先删了的话恢复出来的笔记里图片就打不开了。
 * 这段时间里它仍然占着配额，真正删除时才扣减。
 */
export const r2Garbage = sqliteTable(
    'r2_garbage',
    {
        key: text('key').primaryKey(),
        size: integer('size').notNull(),
        /** 附件行被删除的时间 */
        deletedAt: integer('deleted_at').notNull(),
    },
    (t) => [check('r2_garbage_key', sql`${t.key} IS NOT NULL`), index('r2_garbage_due').on(t.deletedAt)],
);

/**
 * 定期备份（docs/16-deployment.md 第 8.5 节）。文件在 R2 的 b/<id>/ 下：若干个分段和一个清单。
 * 定时任务每次只推进几段，进度记在 cursor 里；清单最后写，没有清单的备份视为未完成。
 */
export const backups = sqliteTable(
    'backups',
    {
        id: text('id').primaryKey(),
        /** running、complete、failed */
        status: text('status').notNull(),
        /** schedule、manual */
        triggeredBy: text('triggered_by').notNull(),
        startedAt: integer('started_at').notNull(),
        completedAt: integer('completed_at'),
        /** 开始时各条同步流的序号。下一次据此判断数据有没有变化 */
        normalSeq: integer('normal_seq').notNull(),
        vaultSeq: integer('vault_seq').notNull(),
        /** 验证码器的流（M13 加的） */
        otpSeq: integer('otp_seq').notNull().default(0),
        /** JSON：进行到哪张表的哪一行，以及各表已经写了多少行 */
        cursor: text('cursor'),
        chunkCount: integer('chunk_count').notNull().default(0),
        bytes: integer('bytes').notNull().default(0),
        noteCount: integer('note_count').notNull().default(0),
        /** 失败或被跳过的原因，一个简短的代码 */
        error: text('error'),
    },
    (t) => [check('backups_id', sql`${t.id} IS NOT NULL`), index('backups_started').on(t.startedAt)],
);

/**
 * 分享（docs/12-sharing.md）。一行是一条分享链接；撤销就是删除这一行。
 * 链接里的令牌只存它的 SHA-256，访问密码只存带密钥的哈希，数据库泄露也还原不出链接和密码。
 */
export const shares = sqliteTable(
    'shares',
    {
        /** 出现在分享网址里，不是秘密 */
        id: text('id').primaryKey(),
        noteId: text('note_id').notNull(),
        /** SHA-256(分享令牌)，Base64URL */
        tokenHash: text('token_hash').notNull(),
        /** HMAC(pepper-share, id ‖ 密码)，空表示无密码 */
        passwordVerifier: text('password_verifier'),
        expiresAt: integer('expires_at').notNull(),
        /** 访问次数上限，空表示不限 */
        maxViews: integer('max_views'),
        /** 近似值：在内存里累计，最多每分钟落库一次 */
        viewCount: integer('view_count').notNull().default(0),
        createdAt: integer('created_at').notNull(),
    },
    (t) => [
        check('shares_id', sql`${t.id} IS NOT NULL`),
        index('shares_note').on(t.noteId),
        index('shares_expires').on(t.expiresAt),
    ],
);

/**
 * Passkey（docs/07-auth.md 第 5 节）。只在 Web 端使用：免密登录，以及在支持 PRF 的环境里解锁私密笔记本。
 * 更换规范源之后全部失效。
 */
export const passkeys = sqliteTable(
    'passkeys',
    {
        id: text('id').primaryKey(),
        /** 认证器给出的凭据 id，Base64URL */
        credentialId: text('credential_id').notNull().unique(),
        /** COSE 公钥，Base64URL */
        publicKey: text('public_key').notNull(),
        signCount: integer('sign_count').notNull(),
        /** JSON 数组：认证器支持的传输方式 */
        transports: text('transports'),
        name: text('name').notNull(),
        /** 注册之后确认过能给出 PRF 输出：可以用来解锁私密笔记本 */
        prfCapable: integer('prf_capable').notNull().default(0),
        createdAt: integer('created_at').notNull(),
        lastUsedAt: integer('last_used_at'),
    },
    (t) => [check('passkeys_id', sql`${t.id} IS NOT NULL`)],
);

/**
 * 私密笔记本（docs/08-data-model.md 第 4 节）。只有一行，创建私密笔记本时写入。
 * 服务端只存两个认证值的 HMAC：它能判断「来的人知不知道二级密码（或恢复密钥）」，但推不出加密用的密钥。
 */
export const vault = sqliteTable(
    'vault',
    {
        id: integer('id').primaryKey(),
        /** 当前 Vault Key 的 id。它出现在每条密文的附加认证数据里 */
        vkId: text('vk_id').notNull(),
        kdfSalt: text('kdf_salt').notNull(),
        /** JSON：算法与参数 */
        kdfParams: text('kdf_params').notNull(),
        /** HMAC(pepper-vault, 密码认证值) */
        passwordVerifier: text('password_verifier').notNull(),
        /** HMAC(pepper-vault, 恢复认证值) */
        recoveryVerifier: text('recovery_verifier').notNull(),
        createdAt: integer('created_at').notNull(),
        passwordChangedAt: integer('password_changed_at').notNull(),
    },
    (t) => [check('vault_singleton', sql`${t.id} = 1`)],
);

/**
 * 密钥槽：被某一种解锁手段的密钥加密过的 Vault Key（docs/06-crypto-spec.md 第 4 节）。
 * password 和 recovery 各恰好一行；每个支持 PRF 的 Passkey 可以有一行。
 * 密文只在通过认证之后才返回给客户端。
 */
export const vaultKeyslots = sqliteTable(
    'vault_keyslots',
    {
        id: text('id').primaryKey(),
        /** password、recovery、passkey */
        kind: text('kind').notNull(),
        passkeyId: text('passkey_id'),
        /** 仅 passkey 槽：PRF 扩展的输入 */
        prfSalt: text('prf_salt'),
        /** 密文信封，种类 1 */
        wrappedVk: text('wrapped_vk').notNull(),
        createdAt: integer('created_at').notNull(),
    },
    (t) => [check('vault_keyslots_id', sql`${t.id} IS NOT NULL`), index('vault_keyslots_passkey').on(t.passkeyId)],
);

// ---------------------------------------------------------------- 验证码器（M13，docs/08-data-model.md 第 13 节）

/**
 * 验证码器。只有一行，启用时写入，停用、重置时删除。
 * 服务端只存两把签名公钥和恢复密钥槽（密文），解不开任何内容。
 */
export const otp = sqliteTable(
    'otp',
    {
        id: integer('id').primaryKey(),
        /** 验证码器的 id，App 启用时生成。它在每条密文的附加认证数据和每个签名的消息里 */
        otpId: text('otp_id').notNull(),
        /** 签名算法，现在只有 ed25519 */
        signAlg: text('sign_alg').notNull(),
        /** 根签名公钥，Base64URL（32 字节）。解锁、停用、换密钥用它核对 */
        rootPublicKey: text('root_public_key').notNull(),
        /** 恢复签名公钥。只能取回恢复密钥槽 */
        recoveryPublicKey: text('recovery_public_key').notNull(),
        /** 恢复密钥槽：种类 9 的信封 */
        recoverySlot: text('recovery_slot').notNull(),
        /**
         * 根签名私钥对恢复密钥槽的签名（docs/06-crypto-spec.md 第 9.8 节的 otp-slot），Base64URL。
         * 有根密钥的手机写加密备份前用它核对向服务端要来的槽。启用得早、还没补上的是空
         */
        recoverySlotSignature: text('recovery_slot_signature'),
        createdAt: integer('created_at').notNull(),
        /** 最近一次换密钥的时间，没换过是空 */
        rekeyedAt: integer('rekeyed_at'),
    },
    (t) => [check('otp_singleton', sql`${t.id} = 1`)],
);

/** 验证码器的条目：账号和分组共用，服务端分不出来。「最近删除」里的也在这里，删除时间在密文里。 */
export const otpItems = sqliteTable(
    'otp_items',
    {
        id: text('id').primaryKey(),
        /** 新建时是 1，每写一次加 1。它也在附加认证数据里 */
        version: integer('version').notNull(),
        /** 种类 8 的信封 */
        data: text('data').notNull(),
        /** 信封的字节数 */
        size: integer('size').notNull(),
        changeSeq: integer('change_seq').notNull(),
        /**
         * 最后一次写入的变更编号（docs/09-sync-protocol.md 第 5.3 节）。从备份写回途中是 restore:<备份 id>，
         * 最后一步清掉（otp.repository.ts 的 restoreItems）
         */
        mutationId: text('mutation_id'),
        createdAt: integer('created_at').notNull(),
        updatedAt: integer('updated_at').notNull(),
    },
    (t) => [check('otp_items_id', sql`${t.id} IS NOT NULL`), index('otp_items_sync').on(t.changeSeq, t.id)],
);

/** 换手机的中转（docs/06-crypto-spec.md 第 9.9 节）。5 分钟过期，取走即删。 */
export const otpTransfers = sqliteTable(
    'otp_transfers',
    {
        id: text('id').primaryKey(),
        /** 发起的会话（新手机）。只有它能取走、取消 */
        sessionId: text('session_id').notNull(),
        /** 旧手机放进来的中转内容，放进来之前是空 */
        content: text('content'),
        createdAt: integer('created_at').notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (t) => [check('otp_transfers_id', sql`${t.id} IS NOT NULL`)],
);

/** 换密钥的暂存（docs/09-sync-protocol.md 第 12.3 节）。提交时一次换上，放弃或过期后删除。 */
export const otpRekeys = sqliteTable(
    'otp_rekeys',
    {
        id: text('id').primaryKey(),
        sessionId: text('session_id').notNull(),
        createdAt: integer('created_at').notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (t) => [check('otp_rekeys_id', sql`${t.id} IS NOT NULL`)],
);

/** 换密钥时分批上传的新密文。digest 是信封的 SHA-256，提交时用它算签名的内容，不用再读一遍密文。 */
export const otpRekeyItems = sqliteTable(
    'otp_rekey_items',
    {
        rekeyId: text('rekey_id').notNull(),
        id: text('id').notNull(),
        /** 换上之后的版本号：必须是现在的加 1 */
        version: integer('version').notNull(),
        data: text('data').notNull(),
        size: integer('size').notNull(),
        digest: text('digest').notNull(),
    },
    (t) => [primaryKey({ columns: [t.rekeyId, t.id] })],
);
