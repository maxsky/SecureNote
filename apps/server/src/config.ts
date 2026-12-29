// 认证相关的固定取值。出处见 docs/07-auth.md 和 docs/19-decisions.md。
// 主人可以调整的限额不在这里，由可配置限额的框架管理（docs/03-quota-budget.md 第 7 节）。

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SESSION = {
    /**
     * Web 会话闲置多久后过期的上限，也是会话 cookie 的有效期。实际用的是偏好里的 web_session_idle（默认 1 天，
     * 最长就是这个值，docs/07-auth.md 第 4 节）
     */
    webIdleMs: 7 * DAY,
    /** App 会话闲置多久后过期 */
    appIdleMs: 90 * DAY,
    /** last_seen_at 和 expires_at 最多多久更新一次，避免每个请求都写库。闲置时长很短时按它的四分之一（见 touchInterval） */
    touchIntervalMs: HOUR,
    /** 再次验证的有效期 */
    reauthWindowMs: 5 * MINUTE,
    /**
     * 服务端判断闲置时多给的宽限（docs/07-auth.md 第 6.1 节，D39）：开着自动锁屏的网页会话，距最后一次操作超过
     * 锁屏时长再加这么久，服务端才把会话锁上。网页最多每 2 分钟报一次操作（2026-12-02 定的，报的时间最多晚 2 分钟），
     * 页面每 15 秒检查一次，再留出网络的余量。要比网页自己锁屏晚：网页自己锁时先存笔记、私密笔记本先上锁，
     * 服务端抢先锁就来不及了
     */
    activityGraceMs: 3 * MINUTE,
    /** Web 会话的 cookie 名。__Host- 前缀要求 Secure、Path=/、不带 Domain */
    cookieName: '__Host-sn_session',
} as const;

/**
 * 认得的设备（docs/07-auth.md 第 4.1 节）。每次登录都重新种一次 cookie，所以常用的设备一直认得。
 * 浏览器给 cookie 的有效期最长约 400 天；这么久没用它登录、也没有会话的设备记录由定时清理删掉。
 */
export const DEVICE = {
    cookieName: '__Host-sn_device',
    maxAgeMs: 400 * DAY,
} as const;

/** 失败锁定：连续失败达到阈值后开始锁定，之后每次失败锁定时间翻倍。 */
export const THROTTLE = {
    threshold: 5,
    baseLockMs: MINUTE,
    maxLockMs: HOUR,
} as const;

/** Argon2id 参数的下限。客户端内置同样的下限，服务端在认领和改密码时再校验一次。 */
export const KDF_FLOOR = {
    memoryKib: 32 * 1024,
    iterations: 2,
} as const;

/**
 * Argon2id 参数的上限，与客户端内置的上限相同（packages/crypto/src/params.ts）。
 * 超过它的参数客户端会拒绝计算，存进来的话主人就再也登录不了，所以服务端在入口处拒绝。
 * 并行度只接受 1：libsodium 的 crypto_pwhash 只支持这个值。
 */
export const KDF_CEILING = {
    memoryKib: 1024 * 1024,
    iterations: 64,
    parallelism: 1,
} as const;

/** 附件总容量的默认上限：5 GB（5120 MB），认领时写进实例，之后在设置里改 */
export const DEFAULT_R2_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;

/**
 * 正文与元数据的大小上限（docs/08-data-model.md 第 12 节）。
 * 正文的上限由 CPU 实测决定：一次保存要控制在 10 毫秒内。字节数按 UTF-8 计，字符数按 Unicode 字符计。
 */
export const CONTENT_LIMITS = {
    /** 富文本笔记的正文 JSON */
    richDocBytes: 512 * 1024,
    /** 富文本笔记的派生 Markdown */
    richMarkdownBytes: 256 * 1024,
    /** Markdown 笔记的源码 */
    markdownSourceBytes: 768 * 1024,
    titleChars: 500,
    excerptChars: 200,
    folderNameChars: 200,
    /** 文件夹层级的深度上限 */
    folderDepth: 16,
    /** 单个 JSON 请求体 */
    requestBodyBytes: Math.floor(1.5 * 1024 * 1024),
} as const;

/** 同步协议的固定限制（docs/10-api.md 第 3 节）。 */
export const SYNC = {
    /** 单次推送的变更数 */
    maxMutationsPerPush: 10,
    /** sync/contents 一次的 id 数 */
    maxContentIds: 50,
    /** sync/contents 的响应累计到这么多字节就停下，剩下的 id 让客户端继续请求 */
    contentsPageBytes: 1024 * 1024,
    /** 增量拉取每页的行数：默认值和上限 */
    changesPageSize: 500,
    /** 一个序号最多涉及这么多行。批量清理以此为界，拉取时据此保证不把同一个序号拆到两页 */
    maxRowsPerSeq: 200,
    /** 物理删除文件夹时，一次请求最多做几批。做不完的由客户端再请求一次 */
    purgeBatchesPerRequest: 8,
    /** 物理删除时每批的行数 */
    purgeBatchSize: 100,
} as const;

/** 墓碑保留多久。离线超过这个时间的设备再回来时要全量重同步（docs/09-sync-protocol.md 第 8.1 节）。 */
export const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * 处理过的变更保留多久（D44，2026-12-07 定的）。离线超过这个时间才重发的认不出，
 * 按行上的编号和比较正文处理（docs/09-sync-protocol.md 第 5.3 节）。
 */
export const APPLIED_MUTATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const MIB = 1024 * 1024;

/** 附件的固定限制（docs/11-attachments.md，docs/10-api.md 第 3 节）。主人可调的限额不在这里。 */
export const ATTACHMENTS = {
    /** 不超过这个大小的文件一次传完，更大的分片 */
    singleUploadMaxBytes: 16 * MIB,
    /** 分片的大小。R2 要求除最后一片外等长且不小于 5 MiB */
    partSize: 8 * MIB,
    /** 最多多少片。乘以分片大小就是单个附件在协议上的上限：5 GiB */
    maxParts: 640,
    /** 缩略图的大小上限。最长边 480 像素的图片远小于它 */
    thumbMaxBytes: MIB,
    /** 上传会话多久后过期。R2 自己也会在 7 天后中止没完成的分片上传 */
    uploadTtlMs: 7 * 24 * 60 * 60 * 1000,
    /** 引用数变为 0 之后多久才删除附件的记录：给撤销和多设备同步留时间 */
    unreferencedGraceMs: 24 * 60 * 60 * 1000,
    /** 记录删除之后文件再留多久：配合 D1 Time Travel 的 7 天恢复窗口 */
    objectGraceMs: 7 * 24 * 60 * 60 * 1000,
    /** 一篇笔记最多引用多少个附件 */
    maxRefsPerNote: 500,
    nameChars: 255,
    /** 浏览器本地缓存附件多久，秒 */
    cacheMaxAgeSec: 3600,
    /** 定时清理一次最多处理多少个 */
    sweepBatch: 100,
    /** 定时清理一次最多中止多少个过期的上传（每个都要调用 R2） */
    sweepUploads: 20,
    /** 走 S3 接口时少一些：每个过期的上传要两个对外请求，免费计划一次调用最多 50 个（见 SUBREQUESTS） */
    sweepUploadsS3: 10,
    /** 设置页列出最大的附件时，一次最多多少个 */
    largestPageSize: 50,
} as const;

/**
 * 可以在浏览器里直接打开的类型。其余的一律按下载处理。
 * 不含 SVG：它可以内嵌脚本。缩略图只接受前三种。
 */
export const INLINE_MIME_TYPES: ReadonlySet<string> = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/avif',
    'image/bmp',
    'video/mp4',
    'video/webm',
    'audio/mpeg',
    'audio/mp4',
    'audio/aac',
    'audio/ogg',
    'audio/wav',
    'audio/webm',
    'audio/flac',
    'application/pdf',
]);

export const THUMB_MIME_TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** 定期备份的固定参数（docs/16-deployment.md 第 8.5 节）。周期和保留份数是主人可调的，不在这里。 */
export const BACKUP = {
    /**
     * 一段大约多少字节。从 D1 读出 1 MB 文本要用约 16 毫秒 CPU，超过免费计划的 10 毫秒，
     * 所以每次只读四分之一。
     */
    chunkBytes: 256 * 1024,
    /** 一段里最多多少篇笔记、多少行别的记录 */
    notesPerChunk: 200,
    rowsPerChunk: 500,
    referencesPerChunk: 2000,
    /**
     * 一次定时触发最多推进多少段。每一段是对自己发起的一次调用（ctx.exports），有自己独立的 CPU 额度；
     * 一次调用最多能发 50 个子请求，这里留出余量给 R2 的操作。走 S3 接口时还要扣掉同一次调用里已经用掉的（见 SUBREQUESTS）。
     */
    stepsPerTick: 30,
    /** 调用不到自己时（只在自动化测试里），在当前的调用里直接做，只能做很少的几段 */
    inlineStepsPerTick: 2,
    /** 一份备份开始这么久还没完成：放弃，下一次重新来 */
    stallMs: 3 * 24 * 60 * 60 * 1000,
    /** 失败的记录留多久。它们只是给设置页看的提示 */
    failureRetentionMs: 30 * 24 * 60 * 60 * 1000,
    /** 一次定时触发最多删除多少份超出保留份数的备份 */
    removalsPerTick: 2,
    /**
     * 清单的格式版本。2：清单里带上私密笔记本的 vk_id、盐、KDF 参数和两个必备的密钥槽。
     * 3（M13）：验证码器的条目单独成段放在最后，清单里带上它的 id、两把公钥、恢复密钥槽和从第几段开始
     */
    format: 3,
    /** 验证码器的条目每次最多看几行；实际按这一段剩下的字节数截断（一条最大约 5.5 KB 的文本） */
    otpItemsPerRead: 400,
} as const;

/** 分享的固定参数（docs/12-sharing.md）。主人可调的限额不在这里。 */
export const SHARES = {
    /** 分享 id 的随机字节数。它出现在网址里，不是秘密，只要不重复 */
    idBytes: 12,
    /** 分享令牌的随机字节数。它才是链接里的秘密 */
    tokenBytes: 32,
    /** 访客带令牌用的请求头 */
    tokenHeader: 'X-Share-Token',
    /**
     * 分享访问 cookie。图片和视频由浏览器直接加载，带不了自定义请求头，令牌（和密码）校验通过后发它。
     * 作用路径限定在这一个分享的接口路径下，所以用 __Secure- 前缀（__Host- 要求路径是 /）
     */
    accessCookieName: '__Secure-sn_share',
    /** 分享访问 cookie 的有效期，同时不超过分享本身的到期时间 */
    accessTtlMs: HOUR,
    /**
     * 访问次数到达上限后，正文立刻不再提供；已经打开页面的访客还能在这段时间里加载图片和视频，
     * 之后这条分享按过期处理。和访问 cookie 的有效期一致
     */
    exhaustedGraceMs: HOUR,
    passwordMinChars: 4,
    passwordMaxChars: 128,
    /** 访问次数落库时，一次最多更新多少个分享 */
    viewFlushBatch: 20,
    /** 列表接口一次最多返回多少条。有效的分享数上限最大就是它 */
    listMax: 1000,
    /** 定时清理一次最多删除多少条过期的分享 */
    sweepBatch: 500,
} as const;

/** 私密笔记本的固定参数（docs/07-auth.md 第 7、8.2 节，docs/08-data-model.md 第 12 节）。 */
export const VAULT = {
    /** 解锁态的单次时长 */
    unlockTtlMs: 15 * MINUTE,
    /** 剩余时间不足这么多时，有私密笔记本的请求会把它顺延 */
    extendBelowMs: 5 * MINUTE,
    /** 自解锁起的绝对上限，到点必须重新解锁 */
    unlockMaxMs: 8 * HOUR,
    /** 所有会话合计连续失败这么多次之后，密码解锁全局锁定 */
    globalThreshold: 10,
    globalBaseLockMs: 15 * MINUTE,
    globalMaxLockMs: HOUR,
    /** 正文密文的上限是 768 KiB；这是它写成 Base64URL 之后的字符数 */
    contentEncChars: Math.ceil((768 * 1024 * 4) / 3),
    /** 笔记元数据（标题和摘要）的密文 */
    noteMetaEncChars: 8192,
    folderMetaEncChars: 4096,
    attachmentMetaEncChars: 4096,
    /** 被加密的密钥（DEK、Vault Key）：信封头 28 字节 + 32 字节 + 标签 16 字节，Base64URL 后是 102 个字符 */
    wrappedKeyChars: 102,
    /** 密文信封最短也有信封头加认证标签：44 字节，Base64URL 后是 59 个字符 */
    envelopeMinChars: 59,
    /** 附件分块加密的 nonce 前缀：19 字节，Base64URL 后是 26 个字符 */
    noncePrefixChars: 26,
    /** 私密附件的上传分片：8 个密文分块（docs/06-crypto-spec.md 第 5.3 节） */
    partSize: 8 * (1024 * 1024 + 16),
} as const;

/** 密文信封的种类编号（docs/06-crypto-spec.md 第 5.1 节）。服务端只用它核对「放进来的确实是这种密文」。 */
export const ENVELOPE_KIND = {
    keyslot: 1,
    wrappedDek: 2,
    noteMeta: 3,
    noteContent: 4,
    folderMeta: 5,
    attachmentMeta: 6,
    thumbnail: 7,
    /** 验证码器（docs/06-crypto-spec.md 第 9.4 节）：条目（账号和分组共用）、恢复密钥槽、换手机的中转 */
    otpItem: 8,
    otpRecovery: 9,
    otpTransfer: 10,
} as const;

/** 验证码器（M13，docs/07-auth.md 第 12 节、docs/09-sync-protocol.md 第 12 节、docs/10-api.md 第 2.9 节）。 */
export const OTP = {
    /** 签名消息、附加认证数据开头的 domain（docs/06-crypto-spec.md 第 9 节） */
    domain: 'securenote/v1',
    /** 现在唯一的签名算法 */
    signAlg: 'ed25519',
    /** 解锁态的单次时长 */
    unlockTtlMs: 10 * MINUTE,
    /** 剩余时间不足这么多时，有验证码器的请求会把它顺延 */
    extendBelowMs: 5 * MINUTE,
    /** 自解锁起的绝对上限 */
    unlockMaxMs: HOUR,
    /** 签名用的挑战的有效期 */
    challengeTtlMs: 2 * MINUTE,
    /** 换手机的中转的有效期 */
    transferTtlMs: 5 * MINUTE,
    /** 同时存在的中转最多几条（每个会话只留最新的一条，这里再兜一层底） */
    maxTransfers: 20,
    /** 换密钥的暂存的有效期 */
    rekeyTtlMs: 30 * MINUTE,
    /** 拉取每页最多几条（条目和墓碑合计） */
    changesPageSize: 100,
    /** 换密钥每批最多上传几条 */
    rekeyBatchSize: 100,
    /** 种类 8 的信封：头、nonce、标签共 44 字节，记录补齐到 256 的整数倍，最长 4096 字节 */
    itemOverheadBytes: 44,
    itemBlockBytes: 256,
    itemRecordMaxBytes: 4096,
    /** 恢复密钥槽：种类 9 的信封，明文是 32 字节的根密钥 */
    recoverySlotBytes: 76,
    /** 换手机的中转内容：旧手机的临时公钥 32 字节加种类 10 的信封（76 字节） */
    transferContentBytes: 108,
    publicKeyBytes: 32,
    signatureBytes: 64,
} as const;

/** Passkey 的固定参数（docs/07-auth.md 第 5 节）。 */
export const PASSKEYS = {
    /** 显示在系统的 Passkey 提示框里的名字 */
    rpName: 'SecureNote',
    /**
     * 接受的签名算法，按优先顺序：ES384（P-384）优先，ES256（P-256）兜底（docs/19-decisions.md 的 D30，
     * 2026-12-08 改的）。认证器挑第一个自己支持的：苹果、谷歌的 Passkey 只有 ES256，部分安全密钥支持 ES384
     */
    algorithms: [-35, -7],
    /** 最多登记多少个 */
    max: 20,
    nameChars: 100,
    /** 每个 Passkey 密钥槽的 PRF 输入 */
    prfSaltBytes: 32,
} as const;

/**
 * 一次调用里对外请求的上限：免费计划是 50 个，调用自己（ctx.exports）也算在内。
 * 只有走 S3 接口时存储的操作才算对外请求（R2 绑定的操作另有 1,000 个的上限），所以只在那时需要自己数。
 * reserve 留给轮换旧备份时的删除、分享熔断调用 Cloudflare 的接口。
 */
export const SUBREQUESTS = {
    limit: 50,
    reserve: 8,
} as const;
