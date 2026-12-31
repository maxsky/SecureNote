// 设置页各个分区的视图模型：偏好、登录的设备、主密码、用量、限额、存储。
import type {
    Preferences,
    TimeDisplay,
    AttachmentUsage,
    BackupSettings,
    InstanceSettings,
    InstanceSettingsPatch,
    Session,
    Usage,
} from '@securenote/api-contract';
import { DEFAULT_KDF_PARAMS, generateSalt } from '@securenote/crypto/lite';
import { tryOnScopeDispose, useDebounceFn } from '@vueuse/core';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { attachmentsGateway } from '../../attachments/core/attachments.gateway';
import { deriveCurrentLoginAuth } from '../../auth/core/current-auth';
import { deriveLoginAuthInWorker } from '../../auth/core/kdf.client';
import { rememberMasterPassword } from '../../auth/core/master-password-check';
import { AUTH_TEXT, describeAuthError, MIN_PASSWORD_LENGTH } from '../../auth/core/texts';
import {
    END_SPACE_MAX,
    END_SPACE_MIN,
    END_SPACE_STEP,
    normalizeEndSpace,
    useEndSpace,
} from '../../notes/core/end-space';
import { useLibraryNav } from '../../notes/core/useLibraryNav';
import { isApiError, isWrongSecret } from '../../shell/core/api';
import { useAppColorMode } from '../../shell/core/color-mode';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useConfirm } from '../../shell/core/confirm';
import { useNotify } from '../../shell/core/notify';
import { regionName } from '../../shell/core/region';
import { describeCommonError } from '../../shell/core/texts';
import { useUiMode } from '../../../utils/helper/device';
import { formatListTime } from '../../../utils/helper/time';
import { formatShortcut, shortcutFromEvent } from '../../../utils/helper/shortcut';
import { recordingShortcut } from '../../shell/core/shortcuts';
import { useDebugMode } from '../../shell/core/devtools-guard';
import { usePreferencesStore } from './preferences.store';
import { ReauthCancelledError, useReauthAsk, useReauthGuard } from './reauth';
import { settingsGateway } from './settings.gateway';
import { SETTINGS_TEXT } from './texts';
import { currentLocale, type Locale, LOCALE_NAMES, LOCALES } from '../../../utils/helper/locale';

/** 用户在再次验证时点了取消：不是错误，什么都不用提示。 */
const cancelled = (error: unknown): boolean => error instanceof ReauthCancelledError;

// ---------------------------------------------------------------- 偏好

/** 笔记本标题的长度上限，与服务端一致 */
const APP_TITLE_MAX = 40;

export function usePreferencesSection() {
    const text = SETTINGS_TEXT.preferences;
    const notify = useNotify();
    const store = usePreferencesStore();
    const { preference: colorMode } = useAppColorMode();
    const uiMode = useUiMode();
    const endSpace = useEndSpace();
    /** 界面类型改了之后要重新加载才生效 */
    const uiModeChanged = ref(false);

    const instance = useInstanceStore();
    /** 标题输入框里的文字。按保存（或回车）才提交 */
    const titleInput = ref(store.preferences.app_title);
    const titleBeforeLoad = titleInput.value;
    // 偏好读回来之前已经在输入框里写了的，不盖掉
    void store.ensureLoaded().then(() => {
        if (titleInput.value === titleBeforeLoad) titleInput.value = store.preferences.app_title;
    });

    /**
     * 底部留白的百分比：界面上先变，停手 0.5 秒再存（手机上连点几下步进器，只发一次请求）。
     * 服务端的值变了（存好了，或者别的设备改了）时跟着变
     */
    const endSpacePercent = ref(endSpace.percent.value);
    watch(endSpace.percent, (value) => {
        endSpacePercent.value = value;
    });
    const saveEndSpacePercent = useDebounceFn(() => {
        if (endSpacePercent.value !== endSpace.percent.value) {
            void update({ editor_end_space: endSpacePercent.value });
        }
    }, 500);
    function setEndSpacePercent(value: number | null): void {
        endSpacePercent.value = normalizeEndSpace(value);
        void saveEndSpacePercent();
    }

    async function update(patch: Parameters<typeof store.update>[0]): Promise<void> {
        try {
            await store.update(patch);
            notify.success(SETTINGS_TEXT.saved);
        } catch (error) {
            notify.error(describeCommonError(error));
        }
    }

    // 关掉或调长自动锁屏、调长网页会话的闲置时长：服务端要求最近再次验证过（2026-12-08 安全自查），
    // 被要求时弹出再次验证的对话框，验证后重做；取消时设置保持原样
    const guard = useReauthGuard();
    async function updateGuarded(patch: Parameters<typeof store.update>[0]): Promise<void> {
        try {
            await guard(() => store.update(patch));
            notify.success(SETTINGS_TEXT.saved);
        } catch (error) {
            if (!cancelled(error)) notify.error(describeCommonError(error));
        }
    }

    /** 保存笔记本的标题。服务端会去掉首尾空白、截到上限；留空就是恢复默认 */
    async function saveTitle(): Promise<void> {
        await update({ app_title: titleInput.value });
        titleInput.value = store.preferences.app_title;
        instance.setTitle(store.preferences.app_title);
    }

    // 锁屏的快捷键：点「录入」之后按下的第一个完整组合就是它
    const shortcutError = ref<string | null>(null);
    function onRecordKey(event: KeyboardEvent): void {
        event.preventDefault();
        event.stopPropagation();
        if (event.code === 'Escape') {
            stopRecording();
            return;
        }
        const shortcut = shortcutFromEvent(event);
        if (shortcut === null) return;
        if (shortcut === 'invalid') {
            shortcutError.value = text.lockShortcutInvalid;
            return;
        }
        stopRecording();
        void update({ lock_shortcut: shortcut });
    }
    function startRecording(): void {
        shortcutError.value = null;
        recordingShortcut.value = true;
        window.addEventListener('keydown', onRecordKey, { capture: true });
    }
    function stopRecording(): void {
        recordingShortcut.value = false;
        window.removeEventListener('keydown', onRecordKey, { capture: true });
    }
    tryOnScopeDispose(stopRecording);

    // 调试模式：打开前一定要验证一次（不看最近有没有验证过）；关掉不用
    const debug = useDebugMode();
    const askReauth = useReauthAsk();
    const debugBusy = ref(false);
    async function setDebugMode(on: boolean): Promise<void> {
        if (!on) {
            debug.disable();
            notify.success(text.debugModeOff);
            return;
        }
        if (debugBusy.value) return;
        debugBusy.value = true;
        try {
            await askReauth();
            debug.enable();
            notify.success(text.debugModeOn);
        } catch (error) {
            if (!cancelled(error)) notify.error(describeCommonError(error));
        } finally {
            debugBusy.value = false;
        }
    }

    return {
        text,
        preferences: computed(() => store.preferences),
        debugEnabled: debug.enabled,
        debugBusy,
        setDebugMode,
        autoLockOptions: Object.entries(text.autoLocks).map(([value, label]) => ({ value, label })),
        setAutoLock: (value: Preferences['auto_lock']) => updateGuarded({ auto_lock: value }),
        webSessionIdleOptions: Object.entries(text.webSessionIdles).map(([value, label]) => ({ value, label })),
        setWebSessionIdle: (value: Preferences['web_session_idle']) => updateGuarded({ web_session_idle: value }),
        lockShortcutLabel: computed(() => formatShortcut(store.preferences.lock_shortcut).join(' + ')),
        recordingShortcut,
        shortcutError,
        startRecording,
        stopRecording,
        resetLockShortcut: () => update({ lock_shortcut: '' }),
        titleInput,
        titleChanged: computed(() => titleInput.value.trim() !== store.preferences.app_title),
        titleMax: APP_TITLE_MAX,
        saveTitle,
        folderSortOptions: Object.entries(text.folderSorts).map(([value, label]) => ({ value, label })),
        noteSortOptions: Object.entries(text.noteSorts).map(([value, label]) => ({ value, label })),
        setFolderSort: (value: Preferences['folder_sort']) => update({ folder_sort: value }),
        setNoteSort: (value: Preferences['note_sort']) => update({ note_sort: value }),
        setNoteFormat: (value: 'rich' | 'markdown') => update({ default_note_format: value }),
        /** 界面和邮件通知的语言：存到服务器，所有设备共用；保存之后页面重新载入（preferences.store 的 followLanguage） */
        languageOptions: LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] })),
        setLanguage: (value: Locale) => update({ language: value }),
        /** 界面上的具体时间按本地时间还是 UTC 显示（2026-12-14 定的，默认本地）：存到服务器，所有设备共用 */
        timeDisplayOptions: Object.entries(text.timeDisplays).map(([value, label]) => ({ value, label })),
        setTimeDisplay: (value: TimeDisplay) => update({ time_display: value }),
        setExternalMedia: (value: 'always' | 'click' | 'proxy' | 'never') => update({ external_media_normal: value }),
        /** 私密笔记本里的外部媒体单独设置（docs/13-editor-spec.md 第 4.4.1 节）。实例没有私密笔记本时不显示 */
        showVaultMedia: computed(() => instance.hasCapability('vault')),
        setExternalMediaVault: (value: 'always' | 'click' | 'never') => update({ external_media_vault: value }),
        colorMode,
        uiMode,
        uiModeChanged,
        setUiMode: (value: 'auto' | 'desktop' | 'mobile') => {
            uiMode.value = value;
            uiModeChanged.value = true;
        },
        reload: () => window.location.reload(),
        /** 编辑区的底部留白：开关和可见高度的百分比，存在服务端、所有设备共用（notes/core/end-space.ts） */
        endSpaceEnabled: endSpace.enabled,
        setEndSpaceEnabled: (value: boolean) => update({ editor_end_space_enabled: value }),
        endSpacePercent,
        setEndSpacePercent,
        endSpaceRange: { min: END_SPACE_MIN, max: END_SPACE_MAX, step: END_SPACE_STEP },
    };
}

// ---------------------------------------------------------------- 登录的设备

export function useSessionsSection() {
    const text = SETTINGS_TEXT.sessions;
    const notify = useNotify();
    const confirm = useConfirm();
    const guard = useReauthGuard();

    const sessions = ref<Session[]>([]);
    const loading = ref(false);
    const busyId = ref<string | null>(null);

    async function load(): Promise<void> {
        loading.value = true;
        try {
            const items = await settingsGateway.listSessions();
            // 当前设备排在最前，其余按最近活动的时间
            sessions.value = items.sort(
                (a, b) => Number(b.current) - Number(a.current) || b.last_seen_at - a.last_seen_at,
            );
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }

    async function revoke(session: Session): Promise<void> {
        if (busyId.value) return;
        const agreed = await confirm({
            title: text.revokeTitle,
            message: text.revokeMessage(session.device_name),
            confirmText: text.revoke,
            danger: true,
        });
        if (!agreed) return;
        busyId.value = session.id;
        try {
            await guard(() => settingsGateway.revokeSession(session.id));
            notify.success(text.revoked);
            await load();
        } catch (error) {
            if (!cancelled(error)) notify.error(describeCommonError(error));
        } finally {
            busyId.value = null;
        }
    }

    onMounted(load);

    return {
        text,
        sessions,
        loading,
        busyId,
        revoke,
        kindLabel: (session: Session) => (session.kind === 'app' ? text.app : text.web),
        lastSeen: (session: Session) => text.lastSeen(formatListTime(session.last_seen_at)),
        expires: (session: Session) => text.expires(formatListTime(session.expires_at)),
    };
}

// ---------------------------------------------------------------- 主密码

export function usePasswordSection() {
    const text = SETTINGS_TEXT.password;
    const notify = useNotify();

    const form = reactive({ current: '', password: '', passwordConfirm: '' });
    const submitted = ref(false);
    const submitting = ref(false);
    const errorMessage = ref<string | null>(null);

    const validate = () => {
        const errors: { current?: string; password?: string; passwordConfirm?: string } = {};
        const rules = AUTH_TEXT.validation;
        if (form.current === '') errors.current = text.currentRequired;
        if (form.password === '') errors.password = rules.passwordRequired;
        else if ([...form.password].length < MIN_PASSWORD_LENGTH) errors.password = rules.passwordTooShort;
        if (form.passwordConfirm === '') errors.passwordConfirm = rules.passwordConfirmRequired;
        else if (form.passwordConfirm !== form.password) errors.passwordConfirm = rules.passwordMismatch;
        return errors;
    };
    const fieldErrors = computed(() => (submitted.value ? validate() : {}));

    async function submit(): Promise<void> {
        if (submitting.value) return;
        submitted.value = true;
        errorMessage.value = null;
        if (Object.keys(validate()).length > 0) return;
        submitting.value = true;
        try {
            // 每次都要当前的主密码，只有登录态不够。它和新密码一样只在本机派生，发出去的只有认证值
            const currentAuth = await deriveCurrentLoginAuth(form.current);
            // 换新的盐，在本机派生新的认证值；主密码本身不离开这台设备
            const salt = generateSalt();
            const kdf = { ...DEFAULT_KDF_PARAMS };
            const loginAuth = await deriveLoginAuthInWorker(form.password, salt, kdf);
            await settingsGateway.changePassword({ current_login_auth: currentAuth, salt, kdf, login_auth: loginAuth });
            await rememberMasterPassword(loginAuth, salt, kdf);
            notify.success(text.done);
            Object.assign(form, { current: '', password: '', passwordConfirm: '' });
            submitted.value = false;
        } catch (error) {
            const wrongCurrent = isApiError(error) && error.code === 'invalid_credentials';
            errorMessage.value = wrongCurrent ? text.currentWrong : describeAuthError(error, 'login');
            if (isWrongSecret(error)) form.current = '';
        } finally {
            submitting.value = false;
        }
    }

    return {
        text,
        placeholder: AUTH_TEXT.setup.passwordPlaceholder,
        form,
        fieldErrors,
        errorMessage,
        submitting,
        submit,
    };
}

// ---------------------------------------------------------------- 用量

const number = new Intl.NumberFormat(currentLocale);
/** 字节数写成给人看的大小。 */
export function formatBytes(bytes: number): string {
    if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(bytes < 10_000 ? 1 : 0)} KB`;
    if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
    return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

/** 附件的大小：按 1024 进位，和上传的限制、App 一样（5 GB 就是 5120 MB）。数据库照 Cloudflare 的算法按 1000 进位 */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export interface UsageMeter {
    key: string;
    label: string;
    /** 相对于预算的百分比，最大 100 */
    percentage: number;
    status: 'success' | 'warning' | 'error';
    detail: string;
}

/** 把用量和预算变成一组进度条。达到预算的 80% 是警告，100% 是用完。 */
export function usageMeters(usage: Usage): UsageMeter[] {
    const text = SETTINGS_TEXT.usage;
    const meter = (key: string, label: string, used: number, budget: number, limit: number): UsageMeter => {
        const ratio = budget > 0 ? used / budget : 0;
        return {
            key,
            label,
            percentage: Math.min(100, Math.round(ratio * 100)),
            status: ratio >= 1 ? 'error' : ratio >= 0.8 ? 'warning' : 'success',
            detail: text.of(number.format(used), number.format(budget), number.format(limit)),
        };
    };
    const { today, budgets, cloudflare_limits: limits } = usage;
    return [
        meter('requests', text.requests, today.requests, budgets.daily_requests, limits.requests),
        meter('rows_written', text.rowsWritten, today.rows_written, budgets.daily_rows_written, limits.rows_written),
        meter('rows_read', text.rowsRead, today.rows_read, budgets.daily_rows_read, limits.rows_read),
    ];
}

export function useUsageSection() {
    const text = SETTINGS_TEXT.usage;
    const notify = useNotify();
    const usage = ref<Usage | null>(null);
    const loading = ref(false);

    async function load(): Promise<void> {
        loading.value = true;
        try {
            usage.value = await settingsGateway.getUsage();
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }
    onMounted(load);

    return {
        text,
        usage,
        loading,
        refresh: load,
        meters: computed(() => (usage.value ? usageMeters(usage.value) : [])),
        stateLabel: computed(() => (usage.value ? text.state[usage.value.state] : '')),
        stateHint: computed(() => (usage.value ? text.stateHint[usage.value.state] : '')),
        resets: computed(() => (usage.value ? text.resets(formatListTime(usage.value.resets_at)) : '')),
        database: computed(() => {
            const db = usage.value?.database;
            if (!db) return '';
            return db.bytes === null
                ? text.databaseUnknown
                : text.databaseOf(formatBytes(db.bytes), formatBytes(db.max_bytes));
        }),
        /** 数据库所在的区域；不知道时是空的，不显示 */
        databaseRegion: computed(() => (usage.value?.database.region ? regionName(usage.value.database.region) : '')),
        shares: computed(() => {
            const current = usage.value;
            if (!current) return '';
            return text.sharesSummary(
                number.format(current.today.share_requests),
                number.format(current.budgets.daily_share_requests),
                current.shares.active,
                current.shares.max_active,
            );
        }),
        history: computed(() =>
            (usage.value?.history ?? []).map((row) => ({
                day: row.day,
                requests: number.format(row.requests),
                rows_written: number.format(row.rows_written),
                rows_read: number.format(row.rows_read),
            })),
        ),
    };
}

// ---------------------------------------------------------------- 限额

/** 设置页里显示的限额。附件和分享的限额等这些功能实现之后再加进来。 */
const LIMIT_GROUPS = [
    { group: 'budget', keys: ['daily_requests', 'daily_rows_written', 'daily_rows_read', 'daily_anon_writes'] },
    { group: 'pace', keys: ['autosave_max_interval_sec', 'sync_poll_interval_sec'] },
    { group: 'retention', keys: ['trash_retention_days'] },
    { group: 'database', keys: ['db_warn_bytes', 'db_max_bytes'] },
] as const;

type LimitKey = (typeof LIMIT_GROUPS)[number]['keys'][number];
/** 以字节为单位的限额在界面上按 MB 显示和输入 */
const BYTE_KEYS: ReadonlySet<string> = new Set(['db_warn_bytes', 'db_max_bytes']);
const MB = 1_000_000;

export interface LimitField {
    key: LimitKey;
    label: string;
    hint: string;
    min: number;
    max: number;
}

export function useLimitsSection() {
    const text = SETTINGS_TEXT.limits;
    const notify = useNotify();
    const guard = useReauthGuard();

    const settings = ref<InstanceSettings | null>(null);
    /** 表单里的值，已经换算成界面上的单位 */
    const values = reactive<Record<string, number | null>>({});
    const saving = ref(false);

    const scale = (key: string): number => (BYTE_KEYS.has(key) ? MB : 1);
    const stored = (key: string): number => Number(settings.value?.limits[key as LimitKey] ?? 0) / scale(key);

    function fill(next: InstanceSettings): void {
        settings.value = next;
        for (const { keys } of LIMIT_GROUPS) for (const key of keys) values[key] = stored(key);
    }

    async function load(): Promise<void> {
        try {
            fill(await settingsGateway.getSettings());
        } catch (error) {
            notify.error(describeCommonError(error));
        }
    }
    onMounted(load);

    const groups = computed(() =>
        LIMIT_GROUPS.map(({ group, keys }) => ({
            title: text.groups[group],
            fields: keys.map((key): LimitField => {
                const range = settings.value?.ranges[key];
                const min = (range?.min ?? 0) / scale(key);
                const max = (range?.max ?? 0) / scale(key);
                const format = new Intl.NumberFormat(currentLocale);
                return {
                    key,
                    label: text.labels[key],
                    hint: [text.hints[key], text.range(format.format(min), format.format(max))]
                        .filter(Boolean)
                        .join(' '),
                    min,
                    max,
                };
            }),
        })),
    );

    async function save(): Promise<void> {
        if (saving.value || !settings.value) return;
        // 只提交改过的项
        const limits: Record<string, number> = {};
        for (const { keys } of LIMIT_GROUPS) {
            for (const key of keys) {
                const value = values[key];
                if (value === null || value === undefined) continue;
                if (value !== stored(key)) limits[key] = Math.round(value * scale(key));
            }
        }
        if (Object.keys(limits).length === 0) {
            notify.info(text.unchanged);
            return;
        }
        saving.value = true;
        try {
            fill(await guard(() => settingsGateway.patchSettings({ limits })));
            notify.success(SETTINGS_TEXT.saved);
        } catch (error) {
            if (cancelled(error)) return;
            const outOfRange =
                error instanceof Error && 'details' in error && 'violations' in (error.details as object);
            notify.error(outOfRange ? text.invalid : describeCommonError(error));
        } finally {
            saving.value = false;
        }
    }

    return { text, loaded: computed(() => settings.value !== null), groups, values, saving, save };
}

// ---------------------------------------------------------------- 存储（附件）

export interface StorageItem {
    id: string;
    name: string;
    kind: string;
    size: string;
    /** 引用它的笔记。为空表示已经没有笔记在用，过了宽限期会被回收 */
    notes: { id: string; title: string }[];
}

/**
 * 从笔记里删掉的附件，多久之后才真正腾出空间（docs/11-attachments.md 第 4 节）。
 * 没有笔记引用满 1 天后删除记录，文件再留 7 天；开启了「附件随备份保留」时，
 * 还要等删除时已有的备份都被轮换掉：最近的那一份要再做「保留份数」次备份才轮到它，也就是最长「周期 × 份数」天。
 */
export function attachmentReleaseDays(backup: Pick<BackupSettings, 'interval_days' | 'keep' | 'retain_attachments'>): {
    days: number;
    retained: boolean;
} {
    const base = 1 + 7;
    if (!backup.retain_attachments) return { days: base, retained: false };
    return { days: Math.max(base, backup.interval_days * backup.keep), retained: true };
}

/** 以字节为单位的两项在界面上按 MB 输入，按 1024 进位 */
const FILE_MB = 1024 * 1024;
const toMb = (bytes: number): number => Math.round(bytes / FILE_MB);

export function useStorageSection() {
    const text = SETTINGS_TEXT.storage;
    const notify = useNotify();
    const guard = useReauthGuard();
    const nav = useLibraryNav();

    const usage = ref<Usage | null>(null);
    const settings = ref<InstanceSettings | null>(null);
    const largest = ref<AttachmentUsage[]>([]);
    const loading = ref(false);
    const saving = ref(false);
    const form = reactive<{ quotaMb: number | null; maxMb: number | null; allowVideo: boolean }>({
        quotaMb: null,
        maxMb: null,
        allowVideo: true,
    });

    const enabled = computed(() => usage.value?.storage.enabled ?? false);

    function fill(next: InstanceSettings): void {
        settings.value = next;
        form.quotaMb = toMb(next.storage_quota_bytes);
        form.maxMb = toMb(next.limits.attachment_max_bytes);
        form.allowVideo = next.limits.allow_video_upload;
    }

    async function load(): Promise<void> {
        loading.value = true;
        try {
            usage.value = await settingsGateway.getUsage();
            if (!usage.value.storage.enabled) return;
            const [nextSettings, items] = await Promise.all([
                settingsGateway.getSettings(),
                attachmentsGateway.listLargest(20),
            ]);
            fill(nextSettings);
            largest.value = items;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }
    onMounted(load);

    async function save(): Promise<void> {
        const current = settings.value;
        if (saving.value || !current || form.quotaMb === null || form.maxMb === null) return;
        const patch: InstanceSettingsPatch = {};
        if (form.quotaMb !== toMb(current.storage_quota_bytes)) patch.storage_quota_bytes = form.quotaMb * FILE_MB;
        const limits: NonNullable<InstanceSettingsPatch['limits']> = {};
        if (form.maxMb !== toMb(current.limits.attachment_max_bytes))
            limits.attachment_max_bytes = form.maxMb * FILE_MB;
        if (form.allowVideo !== current.limits.allow_video_upload) limits.allow_video_upload = form.allowVideo;
        if (Object.keys(limits).length > 0) patch.limits = limits;
        if (Object.keys(patch).length === 0) {
            notify.info(SETTINGS_TEXT.limits.unchanged);
            return;
        }
        saving.value = true;
        try {
            fill(await guard(() => settingsGateway.patchSettings(patch)));
            usage.value = await settingsGateway.getUsage();
            notify.success(SETTINGS_TEXT.saved);
        } catch (error) {
            if (cancelled(error)) return;
            const outOfRange =
                error instanceof Error && 'details' in error && 'violations' in (error.details as object);
            notify.error(outOfRange ? SETTINGS_TEXT.limits.invalid : describeCommonError(error));
        } finally {
            saving.value = false;
        }
    }

    const range = (key: string, scale: number) => {
        const found = settings.value?.ranges[key];
        return { min: Math.ceil((found?.min ?? 0) / scale), max: Math.floor((found?.max ?? 0) / scale) };
    };

    return {
        text,
        loading,
        loaded: computed(() => usage.value !== null),
        enabled,
        refresh: load,
        meter: computed(() => {
            const storage = usage.value?.storage;
            if (!storage) return null;
            const ratio =
                storage.quota_bytes > 0 ? (storage.used_bytes + storage.reserved_bytes) / storage.quota_bytes : 0;
            return {
                percentage: Math.min(100, Math.round(ratio * 100)),
                status: (ratio >= 1 ? 'error' : ratio >= 0.8 ? 'warning' : 'success') as
                    'success' | 'warning' | 'error',
                detail: text.of(formatFileSize(storage.used_bytes), formatFileSize(storage.quota_bytes)),
                reserved: storage.reserved_bytes > 0 ? text.reserved(formatFileSize(storage.reserved_bytes)) : '',
            };
        }),
        items: computed<StorageItem[]>(() =>
            largest.value.map(({ attachment, notes }) => ({
                id: attachment.id,
                name: attachment.name || text.unnamed,
                kind: text.kinds[attachment.kind],
                size: formatFileSize(attachment.size),
                notes: notes.map((note) => ({ id: note.id, title: note.title || text.untitledNote })),
            })),
        ),
        releaseHint: computed(() => {
            const backup = settings.value?.backup;
            if (!backup) return '';
            const { days, retained } = attachmentReleaseDays(backup);
            return retained ? text.releaseRetained(days) : text.releasePlain(days);
        }),
        form,
        quotaRange: computed(() => range('storage_quota_bytes', MB)),
        maxRange: computed(() => range('attachment_max_bytes', MB)),
        saving,
        save,
        openNote: (id: string) => nav.openNote(id),
    };
}
