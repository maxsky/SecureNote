// 主人可以调整的限额：默认值、可设范围、读取与校验。
// 每一项的含义和到达后的行为见 docs/03-quota-budget.md 第 7 节。
//
// 本文件只管「值是什么、能设成什么」。各项限额的执行分散在对应的功能里。
import type { Env } from './env';

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;
const MB = 1000 * 1000;

interface NumericSpec {
    default: number;
    min: number;
    max: number;
}

/** 数值型限额的默认值和可设范围。 */
export const NUMERIC_LIMITS = {
    // 存储
    attachment_max_bytes: { default: 2 * GIB, min: MIB, max: 5 * GIB },
    db_warn_bytes: { default: 400 * MB, min: 50 * MB, max: 480 * MB },
    db_max_bytes: { default: 480 * MB, min: 50 * MB, max: 490 * MB },
    // 每日用量。上限是 Cloudflare 免费计划的硬上限，默认值留 20% 余量
    daily_requests: { default: 80_000, min: 1_000, max: 100_000 },
    daily_rows_written: { default: 80_000, min: 1_000, max: 100_000 },
    daily_rows_read: { default: 4_000_000, min: 100_000, max: 5_000_000 },
    daily_anon_writes: { default: 2_000, min: 0, max: 20_000 },
    // 分享
    daily_share_requests: { default: 5_000, min: 0, max: 50_000 },
    daily_requests_per_share: { default: 500, min: 10, max: 50_000 },
    // 0 表示与「分享页每日请求预算」相同。实际生效的阈值不会低于那个预算，见 shareBreakerThreshold()
    share_breaker_threshold: { default: 0, min: 0, max: 100_000 },
    max_active_shares: { default: 50, min: 0, max: 1_000 },
    share_max_ttl_hours: { default: 90 * 24, min: 1, max: 365 * 24 },
    // 节奏
    autosave_max_interval_sec: { default: 30, min: 10, max: 300 },
    sync_poll_interval_sec: { default: 60, min: 30, max: 600 },
    // 保留期
    trash_retention_days: { default: 30, min: 1, max: 365 },
    // 验证码器（M13）：条目数上限，账号和分组合计，「最近删除」里的也算（docs/03-quota-budget.md 第 7.1 节）
    max_otp_items: { default: 500, min: 10, max: 2_000 },
} as const satisfies Record<string, NumericSpec>;

/** 开关型限额的默认值。 */
export const BOOLEAN_LIMITS = {
    allow_video_upload: true,
    share_allow_media: true,
} as const;

export type NumericLimitKey = keyof typeof NUMERIC_LIMITS;
export type BooleanLimitKey = keyof typeof BOOLEAN_LIMITS;
export type Limits = Record<NumericLimitKey, number> & Record<BooleanLimitKey, boolean>;

export const NUMERIC_LIMIT_KEYS = Object.keys(NUMERIC_LIMITS) as NumericLimitKey[];
export const BOOLEAN_LIMIT_KEYS = Object.keys(BOOLEAN_LIMITS) as BooleanLimitKey[];

/** 附件总容量单独存在 instance 行的一列上，范围也单独定义。 */
export const STORAGE_QUOTA = { min: 100 * MB, max: 1024 * GIB } as const;

/** Cloudflare 免费计划的每日硬上限，用量面板里拿来对照。 */
export const CLOUDFLARE_DAILY_LIMITS = { requests: 100_000, rows_read: 5_000_000, rows_written: 100_000 } as const;

export interface Range {
    min: number;
    max: number;
    default: number;
}

function parseCeiling(value: string | undefined): number | undefined {
    if (value === undefined || value.trim() === '') return undefined;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
}

/**
 * 每项数值限额实际可设的范围。
 * 部署配置里的 LIMIT_MAX_* 给其中三项加了封顶：即使有人偷到会话并通过了再次验证，
 * 也不能把这几项调到封顶值之上（docs/03-quota-budget.md 第 7.2 节）。
 */
export function limitRanges(env: Env): Record<NumericLimitKey, Range> {
    const ceilings: Partial<Record<NumericLimitKey, number | undefined>> = {
        daily_requests: parseCeiling(env.LIMIT_MAX_DAILY_REQUESTS),
        daily_rows_written: parseCeiling(env.LIMIT_MAX_DAILY_ROWS_WRITTEN),
    };
    const out = {} as Record<NumericLimitKey, Range>;
    for (const key of NUMERIC_LIMIT_KEYS) {
        const spec: NumericSpec = NUMERIC_LIMITS[key];
        const ceiling = ceilings[key];
        // 封顶值低于下限时，以封顶值为准
        const max = ceiling === undefined ? spec.max : Math.min(spec.max, ceiling);
        const min = Math.min(spec.min, max);
        out[key] = { min, max, default: Math.min(Math.max(spec.default, min), max) };
    }
    return out;
}

export function storageQuotaRange(env: Env, defaultBytes: number): Range {
    const ceiling = parseCeiling(env.LIMIT_MAX_STORAGE_BYTES);
    const max = ceiling === undefined ? STORAGE_QUOTA.max : Math.min(STORAGE_QUOTA.max, ceiling);
    const min = Math.min(STORAGE_QUOTA.min, max);
    return { min, max, default: Math.min(Math.max(defaultBytes, min), max) };
}

/** 把数据库里存的设置解析成一份完整的限额：缺失或不合法的项取默认值，超出范围的收回到范围内。 */
export function resolveLimits(settingsJson: string | null | undefined, env: Env): Limits {
    let stored: Record<string, unknown> = {};
    try {
        const parsed: unknown = settingsJson ? JSON.parse(settingsJson) : {};
        const limits = (parsed as { limits?: unknown } | null)?.limits;
        if (limits && typeof limits === 'object') stored = limits as Record<string, unknown>;
    } catch {
        // 设置损坏时全部回到默认值，不让实例因此不可用
    }
    const ranges = limitRanges(env);
    const out = {} as Limits;
    for (const key of NUMERIC_LIMIT_KEYS) {
        const range = ranges[key];
        const value = stored[key];
        out[key] =
            typeof value === 'number' && Number.isFinite(value)
                ? Math.min(Math.max(Math.floor(value), range.min), range.max)
                : range.default;
    }
    for (const key of BOOLEAN_LIMIT_KEYS) {
        const value = stored[key];
        out[key] = typeof value === 'boolean' ? value : BOOLEAN_LIMITS[key];
    }
    return out;
}

export interface LimitViolation {
    key: string;
    min: number;
    max: number;
}

/**
 * 校验一份局部修改。返回超出可设范围的项；全部合法时返回空数组。
 * 与读取时不同，写入时超出范围不会被悄悄收回，而是整个请求被拒绝。
 */
export function validateLimitPatch(patch: Partial<Limits>, env: Env): LimitViolation[] {
    const ranges = limitRanges(env);
    const violations: LimitViolation[] = [];
    for (const key of NUMERIC_LIMIT_KEYS) {
        const value = patch[key];
        if (value === undefined) continue;
        const range = ranges[key];
        if (!Number.isInteger(value) || value < range.min || value > range.max) {
            violations.push({ key, min: range.min, max: range.max });
        }
    }
    return violations;
}

/** 把局部修改合并进已有的设置 JSON，只保存与默认值不同的项之外的全部显式值。 */
export function mergeLimitPatch(settingsJson: string | null | undefined, patch: Partial<Limits>): string {
    let settings: Record<string, unknown> = {};
    try {
        const parsed: unknown = settingsJson ? JSON.parse(settingsJson) : {};
        if (parsed && typeof parsed === 'object') settings = parsed as Record<string, unknown>;
    } catch {
        // 原设置损坏时从空对象开始
    }
    const limits = { ...((settings.limits as Record<string, unknown> | undefined) ?? {}) };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) limits[key] = value;
    }
    return JSON.stringify({ ...settings, limits });
}

// ---------------------------------------------------------------- 偏好
//
// 偏好与限额存在同一个设置 JSON 里（各占一个键），但性质不同：
// 限额关系到额度和安全，修改需要再次验证；偏好只是使用习惯，登录后随时可改。
// 它们存在服务端是因为要在所有设备上保持一致。只和某一台设备有关的选择（明暗模式等）存在设备本地。

/** 偏好的可选值和默认值。每一项的第一个值不一定是默认值，默认值单独写明。 */
export const PREFERENCES = {
    /** 新建笔记时默认用哪种类型（docs/13-editor-spec.md 第 0 节） */
    default_note_format: { values: ['rich', 'markdown'], default: 'rich' },
    /** 普通笔记里的外部图片和媒体：始终加载、点击后加载、安全加载（图片由实例代取）、不加载（docs/13-editor-spec.md 第 4.4.1 节） */
    external_media_normal: { values: ['always', 'click', 'proxy', 'never'], default: 'click' },
    /** 私密笔记本里的外部图片和媒体，与普通笔记分别设置。没有安全加载：代取会让服务端知道私密笔记引用了哪些地址 */
    external_media_vault: { values: ['always', 'click', 'never'], default: 'click' },
    /**
     * 文件夹怎么排。manual 是手动拖出来的顺序（文件夹的 sort_key），其余按名称、创建时间、修改时间。
     * 排序在客户端做：私密笔记本里的名称服务端看不到。默认按名称 A → Z（2026-11-27 定的）
     */
    folder_sort: {
        values: ['manual', 'name_asc', 'name_desc', 'created_desc', 'created_asc', 'updated_desc', 'updated_asc'],
        default: 'name_asc',
    },
    /** 笔记怎么排。置顶的始终在前面；在一个列表里文件夹始终排在笔记前面 */
    note_sort: {
        values: ['updated_desc', 'updated_asc', 'created_desc', 'created_asc', 'title_asc', 'title_desc'],
        default: 'updated_desc',
    },
    /** 闲置多久自动锁屏（docs/07-auth.md 第 6.1 节）。off 是不自动锁，只能手动锁 */
    auto_lock: { values: ['off', '1m', '5m', '10m', '15m', '30m', '1h'], default: 'off' },
    /**
     * 网页的会话闲置多久要重新登录（docs/07-auth.md 第 4 节，2026-12-01 定的）。按服务端看到的这个会话最后一次请求算，
     * 锁屏期间的请求不算；App 的会话不受它管（90 天，靠应用锁）。最长就是原来固定的 7 天
     */
    web_session_idle: { values: ['1h', '6h', '12h', '1d', '3d', '7d'], default: '1d' },
    /**
     * 界面和邮件通知的语言（docs/14-web-client.md 第 9 节）。认领时选好，之后在设置里改。
     * 认领时没有带上它的实例（这一项加上之前认领的）按中文，和原来一样
     */
    language: { values: ['zh-CN', 'en'], default: 'zh-CN' },
    /**
     * 界面上的具体时间按哪里的时间显示：local 是这台设备的时区，utc 是协调世界时（2026-12-14 定的，默认本地）。
     * 只管显示；接口、数据里的时间一律是 Unix 毫秒，和时区无关。Web 和 App 共用
     */
    time_display: { values: ['local', 'utc'], default: 'local' },
} as const;

/**
 * 锁屏的快捷键。写法是若干个修饰键加一个键，用加号连起来，修饰键按 Mod、Alt、Shift 的顺序，
 * 例如 Mod+Shift+L。Mod 在 macOS 上是 Command，在别的系统上是 Ctrl。键是一个大写字母、一个数字，或者 F1–F12；
 * F1–F12 可以不带修饰键。
 */
export const LOCK_SHORTCUT = { default: 'Mod+Shift+L', maxChars: 20 } as const;
const SHORTCUT_PATTERN = /^(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/;

/** 快捷键的写法是否合法：顺序对、至少一个修饰键（F1–F12 除外）。 */
export function isValidShortcut(value: string): boolean {
    if (!SHORTCUT_PATTERN.test(value)) return false;
    const key = value.split('+').pop()!;
    return value.includes('+') || /^F\d+$/.test(key);
}

/** 笔记本的标题：显示在界面顶部、登录页和浏览器的标签页上。主人可以改。 */
export const APP_TITLE = { default: 'SecureNote', maxChars: 40 } as const;

/**
 * 编辑区的底部留白（docs/14-web-client.md 第 4.1 节，2026-12-12 定的）：写到最后时，最后一行可以往上滚，
 * 不必贴着底边。开关默认开；留可见高度的百分之几，10 到 90 按 10 调，默认 50。关掉时记着原来的数值，再打开还是它
 */
export const EDITOR_END_SPACE = { default: 50, min: 10, max: 90, step: 10, enabled: true } as const;

/** 底部留白的数值合不合法：10 到 90 之间、10 的倍数 */
export const isValidEndSpace = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= EDITOR_END_SPACE.min &&
    value <= EDITOR_END_SPACE.max &&
    value % EDITOR_END_SPACE.step === 0;

export type PreferenceKey = keyof typeof PREFERENCES;
export type Preferences = { [K in PreferenceKey]: (typeof PREFERENCES)[K]['values'][number] } & {
    app_title: string;
    lock_shortcut: string;
    editor_end_space_enabled: boolean;
    editor_end_space: number;
};

export const PREFERENCE_KEYS = Object.keys(PREFERENCES) as PreferenceKey[];

/** 闲置多久自动锁屏（偏好 auto_lock）换成毫秒，0 是不自动锁。和网页的 plugins/screen-lock.client.ts 一致 */
export const AUTO_LOCK_MS: Record<Preferences['auto_lock'], number> = {
    off: 0,
    '1m': 60_000,
    '5m': 5 * 60_000,
    '10m': 10 * 60_000,
    '15m': 15 * 60_000,
    '30m': 30 * 60_000,
    '1h': 3_600_000,
};

/** 网页的会话闲置时长（偏好 web_session_idle）换成毫秒 */
export const WEB_SESSION_IDLE_MS: Record<Preferences['web_session_idle'], number> = {
    '1h': 3_600_000,
    '6h': 6 * 3_600_000,
    '12h': 12 * 3_600_000,
    '1d': 24 * 3_600_000,
    '3d': 3 * 24 * 3_600_000,
    '7d': 7 * 24 * 3_600_000,
};

/** 把提交上来的标题收拾一下：去掉控制字符和首尾空白。结果是空的表示「用默认的」。 */
export function normalizeAppTitle(value: unknown): string {
    if (typeof value !== 'string') return '';
    // eslint-disable-next-line no-control-regex
    const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    return [...cleaned].slice(0, APP_TITLE.maxChars).join('');
}

function parseSettings(settingsJson: string | null | undefined): Record<string, unknown> {
    try {
        const parsed: unknown = settingsJson ? JSON.parse(settingsJson) : {};
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
        // 设置损坏时从空对象开始，不让实例因此不可用
        return {};
    }
}

/** 把数据库里存的设置解析成一份完整的偏好：缺失或不认识的值取默认值。 */
export function resolvePreferences(settingsJson: string | null | undefined): Preferences {
    const stored = (parseSettings(settingsJson).preferences ?? {}) as Record<string, unknown>;
    const out: Record<string, string | number | boolean> = {};
    for (const key of PREFERENCE_KEYS) {
        const spec = PREFERENCES[key];
        const value = stored[key];
        out[key] = (spec.values as readonly unknown[]).includes(value) ? (value as string) : spec.default;
    }
    out.app_title = normalizeAppTitle(stored.app_title) || APP_TITLE.default;
    out.lock_shortcut =
        typeof stored.lock_shortcut === 'string' && isValidShortcut(stored.lock_shortcut)
            ? stored.lock_shortcut
            : LOCK_SHORTCUT.default;
    out.editor_end_space_enabled =
        typeof stored.editor_end_space_enabled === 'boolean'
            ? stored.editor_end_space_enabled
            : EDITOR_END_SPACE.enabled;
    out.editor_end_space = isValidEndSpace(stored.editor_end_space)
        ? stored.editor_end_space
        : EDITOR_END_SPACE.default;
    return out as Preferences;
}

/** 把局部修改合并进已有的设置 JSON。调用方保证值都在可选范围内（接口层用枚举校验）。 */
export function mergePreferencePatch(settingsJson: string | null | undefined, patch: Partial<Preferences>): string {
    const settings = parseSettings(settingsJson);
    const preferences = { ...((settings.preferences as Record<string, unknown> | undefined) ?? {}) };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) preferences[key] = value;
    }
    if (patch.app_title !== undefined) {
        const title = normalizeAppTitle(patch.app_title);
        // 清空，或者改回默认的名字：不存，这样以后默认值变了它跟着变
        if (title === '' || title === APP_TITLE.default) delete preferences.app_title;
        else preferences.app_title = title;
    }
    if (patch.lock_shortcut !== undefined) {
        // 接口层已经校验过写法；空串或默认值不存
        if (patch.lock_shortcut === '' || patch.lock_shortcut === LOCK_SHORTCUT.default)
            delete preferences.lock_shortcut;
        else preferences.lock_shortcut = patch.lock_shortcut;
    }
    return JSON.stringify({ ...settings, preferences });
}

// ---------------------------------------------------------------- 人机验证（Turnstile）
//
// 主人在设置里填 Cloudflare Turnstile 的站点密钥和机密、并且当场通过一次挑战之后才启用（docs/07-auth.md 第 8.5 节）。
// 存在设置 JSON 的 turnstile 键里；有这个键就是启用了。机密只存在这里，接口不会把它返回去。
// 不用 INSTANCE_SECRET 加密它：更换 INSTANCE_SECRET 之后解不开，密码登录就进不去了；
// 而这个机密能做的只是替这一个小部件核对令牌。

export interface TurnstileConfig {
    site_key: string;
    secret_key: string;
}

/** 站点密钥和机密的写法：Cloudflare 给的是字母、数字、下划线和短横线 */
export const TURNSTILE_KEY_PATTERN = /^[0-9A-Za-z_-]{10,200}$/;

export function resolveTurnstile(settingsJson: string | null | undefined): TurnstileConfig | null {
    const value = parseSettings(settingsJson).turnstile as Partial<TurnstileConfig> | undefined;
    if (!value || typeof value !== 'object') return null;
    const { site_key: siteKey, secret_key: secretKey } = value;
    if (typeof siteKey !== 'string' || typeof secretKey !== 'string') return null;
    if (!TURNSTILE_KEY_PATTERN.test(siteKey) || !TURNSTILE_KEY_PATTERN.test(secretKey)) return null;
    return { site_key: siteKey, secret_key: secretKey };
}

/** 启用（给出配置）或关闭（null）人机验证，返回新的设置 JSON */
export function mergeTurnstile(settingsJson: string | null | undefined, config: TurnstileConfig | null): string {
    const settings = parseSettings(settingsJson);
    if (config) settings.turnstile = config;
    else delete settings.turnstile;
    return JSON.stringify(settings);
}

// ---------------------------------------------------------------- 附件存储（R2 的 S3 接口）
//
// 部署配置里没有 R2 绑定时，主人可以在设置里填一对 R2 的访问密钥来启用附件和定期备份（docs/11-attachments.md 第 0 节）。
// 存在设置 JSON 的 storage 键里。机密（Secret Access Key）用 INSTANCE_SECRET 派生的密钥加密后才存：
// 它能读写整个存储桶，比人机验证的机密要紧得多。更换 INSTANCE_SECRET 之后解不开，附件暂时不可用，重新填一次即可。

export interface StoredStorageConfig {
    account_id: string;
    bucket: string;
    access_key_id: string;
    /** 加密后的 Secret Access Key，见 infra/secrets.ts 的 sealCredential */
    sealed_secret: string;
    enabled_at: number;
}

/** Cloudflare 的账号 ID：32 位十六进制 */
export const ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/;
/** R2 存储桶的名字：3 到 63 个小写字母、数字和短横线，不以短横线开头或结尾 */
export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
/** R2 的 Access Key ID 是 32 位十六进制，Secret Access Key 是 64 位。这里放宽一些，只挡明显填错的 */
export const ACCESS_KEY_PATTERN = /^[0-9A-Za-z]{16,128}$/;

export function resolveStorageConfig(settingsJson: string | null | undefined): StoredStorageConfig | null {
    const value = parseSettings(settingsJson).storage as Partial<StoredStorageConfig> | undefined;
    if (!value || typeof value !== 'object') return null;
    const { account_id: accountId, bucket, access_key_id: accessKeyId, sealed_secret: sealed, enabled_at: at } = value;
    if (typeof accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(accountId)) return null;
    if (typeof bucket !== 'string' || !BUCKET_NAME_PATTERN.test(bucket)) return null;
    if (typeof accessKeyId !== 'string' || !ACCESS_KEY_PATTERN.test(accessKeyId)) return null;
    if (typeof sealed !== 'string' || sealed.length === 0) return null;
    return {
        account_id: accountId,
        bucket,
        access_key_id: accessKeyId,
        sealed_secret: sealed,
        enabled_at: typeof at === 'number' ? at : 0,
    };
}

/**
 * 附件的总开关，对两种来源（绑定、设置里的密钥）都生效。默认开：有存储就能用，和加开关之前一样。
 * 关掉之后文件和记录都留着，附件和定期备份暂停，重新打开后一切照旧。
 */
export function resolveAttachmentsEnabled(settingsJson: string | null | undefined): boolean {
    const value = parseSettings(settingsJson).attachments as { enabled?: unknown } | undefined;
    return !(value && typeof value === 'object' && value.enabled === false);
}

export function mergeAttachmentsEnabled(settingsJson: string | null | undefined, enabled: boolean): string {
    const settings = parseSettings(settingsJson);
    if (enabled) delete settings.attachments;
    else settings.attachments = { enabled: false };
    return JSON.stringify(settings);
}

/** 启用（给出配置）或关闭（null）设置里的附件存储，返回新的设置 JSON */
export function mergeStorageConfig(
    settingsJson: string | null | undefined,
    config: StoredStorageConfig | null,
): string {
    const settings = parseSettings(settingsJson);
    if (config) settings.storage = config;
    else delete settings.storage;
    return JSON.stringify(settings);
}

// ---------------------------------------------------------------- 定期备份
//
// 只在实例启用了 R2 时生效（docs/16-deployment.md 第 8.5 节）。和限额存在同一个设置 JSON 里，占 backup 这个键，
// 修改同样需要再次验证：关掉备份或者把保留份数调成 1，等于放弃了误删之后的退路。

export const BACKUP_RANGES = {
    interval_days: { default: 7, min: 1, max: 90 },
    keep: { default: 3, min: 1, max: 30 },
} as const satisfies Record<string, NumericSpec>;

export interface BackupSettings {
    /** 是否定期备份 */
    enabled: boolean;
    /** 每隔几天备份一次 */
    interval_days: number;
    /** 保留几份，超出后删除最旧的 */
    keep: number;
    /** 已删除的附件推迟到最旧的一份备份被轮换掉之后才真正删除 */
    retain_attachments: boolean;
}

const BACKUP_DEFAULTS: BackupSettings = {
    enabled: true,
    interval_days: BACKUP_RANGES.interval_days.default,
    keep: BACKUP_RANGES.keep.default,
    retain_attachments: true,
};

export function resolveBackupSettings(settingsJson: string | null | undefined): BackupSettings {
    const stored = (parseSettings(settingsJson).backup ?? {}) as Record<string, unknown>;
    const numeric = (key: keyof typeof BACKUP_RANGES): number => {
        const range = BACKUP_RANGES[key];
        const value = stored[key];
        return typeof value === 'number' && Number.isFinite(value)
            ? Math.min(Math.max(Math.floor(value), range.min), range.max)
            : range.default;
    };
    return {
        enabled: typeof stored.enabled === 'boolean' ? stored.enabled : BACKUP_DEFAULTS.enabled,
        interval_days: numeric('interval_days'),
        keep: numeric('keep'),
        retain_attachments:
            typeof stored.retain_attachments === 'boolean'
                ? stored.retain_attachments
                : BACKUP_DEFAULTS.retain_attachments,
    };
}

/** 校验一份局部修改，返回超出范围的项。键名带上 backup_ 前缀，与接口里 ranges 的键一致。 */
export function validateBackupPatch(patch: Partial<BackupSettings>): LimitViolation[] {
    const violations: LimitViolation[] = [];
    for (const key of ['interval_days', 'keep'] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        const range = BACKUP_RANGES[key];
        if (!Number.isInteger(value) || value < range.min || value > range.max) {
            violations.push({ key: `backup_${key}`, min: range.min, max: range.max });
        }
    }
    return violations;
}

export function mergeBackupPatch(settingsJson: string | null | undefined, patch: Partial<BackupSettings>): string {
    const settings = parseSettings(settingsJson);
    const backup = { ...((settings.backup as Record<string, unknown> | undefined) ?? {}) };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) backup[key] = value;
    }
    return JSON.stringify({ ...settings, backup });
}

// ---------------------------------------------------------------- 分享熔断
//
// 熔断的状态和限额存在同一个设置 JSON 里，占 share_breaker 这个键（docs/08-data-model.md 第 7 节）。
// 它不是主人填的设置，而是服务端自己记的：规则建在哪里、现在是否处于封禁中。

export interface ShareBreakerState {
    /** 规则所在的区域、规则集，和规则自己的 id */
    zone_id: string;
    ruleset_id: string;
    rule_id: string;
    /** 规则是给哪个主机名建的。规范源换过之后要重新初始化 */
    host: string;
    /** 封禁规则此刻是否启用 */
    active: boolean;
    /** 最近一次触发的时间 */
    tripped_at: number | null;
    /** 主人手动解除的那一天（UTC 日期）。这一天之内不再自动触发，否则刚解除就又被封上 */
    hold_day: string | null;
    /** 最近一次调用 Cloudflare 接口失败的原因和时间。成功之后清空 */
    last_error: string | null;
    last_error_at: number | null;
}

/** 读出熔断的状态。还没有初始化、或者存的内容不完整时返回 null。 */
export function resolveShareBreaker(settingsJson: string | null | undefined): ShareBreakerState | null {
    const stored = parseSettings(settingsJson).share_breaker as Partial<ShareBreakerState> | null | undefined;
    if (!stored || typeof stored !== 'object') return null;
    const { zone_id, ruleset_id, rule_id, host } = stored;
    if (![zone_id, ruleset_id, rule_id, host].every((value) => typeof value === 'string' && value !== '')) return null;
    return {
        zone_id: zone_id!,
        ruleset_id: ruleset_id!,
        rule_id: rule_id!,
        host: host!,
        active: stored.active === true,
        tripped_at: typeof stored.tripped_at === 'number' ? stored.tripped_at : null,
        hold_day: typeof stored.hold_day === 'string' ? stored.hold_day : null,
        last_error: typeof stored.last_error === 'string' ? stored.last_error : null,
        last_error_at: typeof stored.last_error_at === 'number' ? stored.last_error_at : null,
    };
}

/**
 * 熔断实际生效的阈值：不低于「分享页每日请求预算」。
 * 设置里的值是 0（默认）时就等于预算；设得比预算高，则应用内的限额先生效，熔断作为最后一道。
 */
export const shareBreakerThreshold = (limits: Limits): number =>
    Math.max(limits.share_breaker_threshold, limits.daily_share_requests);

// ---------------------------------------------------------------- 邮件通知
//
// 部署里配好了发信绑定和收发地址才生效（docs/16-deployment.md 第 5.3 节）。存在设置 JSON 的 notifications 键里。
// 修改同样需要再次验证：偷到会话的人不能悄悄关掉安全提醒。

/** 六类事件，各自可以关掉 */
export const NOTIFY_CATEGORIES = ['budget', 'storage', 'backup', 'share_breaker', 'new_device', 'security'] as const;
export type NotifyCategory = (typeof NOTIFY_CATEGORIES)[number];

export const NOTIFY_RANGES = {
    /** 所有通知合计每天最多几封 */
    daily_max: { default: 20, min: 1, max: 100 },
} as const satisfies Record<string, NumericSpec>;

export interface NotificationSettings {
    events: Record<NotifyCategory, boolean>;
    daily_max: number;
}

export interface NotificationPatch {
    events?: Partial<Record<NotifyCategory, boolean>>;
    daily_max?: number;
}

export function resolveNotifications(settingsJson: string | null | undefined): NotificationSettings {
    const stored = (parseSettings(settingsJson).notifications ?? {}) as Record<string, unknown>;
    const events = (stored.events ?? {}) as Record<string, unknown>;
    const numeric = (key: keyof typeof NOTIFY_RANGES): number => {
        const range = NOTIFY_RANGES[key];
        const value = stored[key];
        return typeof value === 'number' && Number.isFinite(value)
            ? Math.min(Math.max(Math.floor(value), range.min), range.max)
            : range.default;
    };
    return {
        // 默认全开：配好了发信就是想收
        events: Object.fromEntries(NOTIFY_CATEGORIES.map((key) => [key, events[key] !== false])) as Record<
            NotifyCategory,
            boolean
        >,
        daily_max: numeric('daily_max'),
    };
}

/** 校验一份局部修改，返回超出范围的项。 */
export function validateNotificationPatch(patch: NotificationPatch): LimitViolation[] {
    const violations: LimitViolation[] = [];
    for (const key of ['daily_max'] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        const range = NOTIFY_RANGES[key];
        if (!Number.isInteger(value) || value < range.min || value > range.max) {
            violations.push({ key, min: range.min, max: range.max });
        }
    }
    return violations;
}

export function mergeNotificationPatch(settingsJson: string | null | undefined, patch: NotificationPatch): string {
    const settings = parseSettings(settingsJson);
    const current = resolveNotifications(settingsJson);
    settings.notifications = {
        events: { ...current.events, ...patch.events },
        daily_max: patch.daily_max ?? current.daily_max,
    };
    return JSON.stringify(settings);
}
