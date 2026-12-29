// 设置 · 备份的视图模型：备份的设置、列表、立即备份、浏览与恢复、下载、删除。
// 浏览时私密笔记本单独一组，逻辑在 useBackupVault.ts。
import type { BackupList } from '@securenote/api-contract';
import { DecryptError } from '@securenote/crypto/lite';
import { useIntervalFn } from '@vueuse/core';
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { attachmentsGateway } from '../../attachments/core/attachments.gateway';
import { foldersGateway } from '../../folders/core/folders.gateway';
import { useFoldersStore } from '../../folders/core/folders.store';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { notesGateway } from '../../notes/core/notes.gateway';
import { useNotesStore } from '../../notes/core/notes.store';
import { noteSync } from '../../notes/core/useSyncPoll';
import { ReauthCancelledError, useReauthGuard } from '../../settings/core/reauth';
import { settingsGateway } from '../../settings/core/settings.gateway';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import { formatBytes } from '../../settings/core/useSettingsSections';
import { isApiError } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { formatDateTime } from '../../../utils/helper/time';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import { type BackupIndex, loadBackupIndex, type ReadFile } from './backup-format';
import { backupsGateway } from './backups.gateway';
import { buildBackupZip } from './export-zip';
import { restoreFromBackup, type RestoreMode, type RestoreReport } from './restore';
import { BACKUP_TEXT } from './texts';
import { useBackupVault } from './useBackupVault';
import type { Tone } from '../../shell/core/tone';

const pad = (value: number): string => value.toString().padStart(2, '0');
/**
 * 界面上备份的时间：完整的日期和时间（备份可能是几周前的，只写「今天 10:00」这样的相对时间不够），
 * 跟着偏好按本地时间或 UTC 显示
 */
export const formatBackupTime = formatDateTime;

/**
 * 恢复验证码器的确认框：哪一份备份、备份时的恢复密钥是什么时候换的（换过的话）。写回的是备份时的两把公钥和恢复密钥槽，
 * 备份之后换过恢复密钥的话，旧的恢复密钥又能解锁、换过之后的反而不行（docs/16-deployment.md 第 8.5 节）。一句一行
 */
export function otpRestoreMessage(startedAt: number, rekeyedAt: number | null | undefined): string {
    const otpText = BACKUP_TEXT.browser.otp;
    const lines = [otpText.confirmMessage(formatBackupTime(startedAt))];
    if (rekeyedAt) lines.push(otpText.confirmRekeyed(formatBackupTime(rekeyedAt)));
    lines.push(otpText.confirmOldKeys);
    return lines.join('\n');
}

/** 下载的文件名里的时间：本地时间的「年月日时分」，写进文件名的内容不跟显示的偏好走 */
function fileStamp(timestamp: number): string {
    const date = new Date(timestamp);
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}`;
}

/** 有备份在进行时多久刷新一次列表 */
const POLL_MS = 3000;

export interface BrowserRow {
    id: string;
    title: string;
    folder: string;
    updated: string;
    trashed: boolean;
    /** 更新时间；在回收站里的后面注明 */
    updatedLabel: string;
}

/** 备份的状态用什么色调：完成是绿色，进行中是蓝色，失败是黄色 */
export const backupTone = (status: string): Tone =>
    status === 'complete' ? 'success' : status === 'running' ? 'info' : 'warning';

interface Progress {
    done: number;
    total: number;
}

export function useBackupsSection() {
    const text = BACKUP_TEXT;
    const notify = useNotify();
    const confirm = useConfirm();
    const guard = useReauthGuard();
    const instance = useInstanceStore();
    const notes = useNotesStore();
    const folders = useFoldersStore();

    const available = computed(() => instance.hasCapability('attachments'));
    const overview = ref<BackupList | null>(null);
    const ranges = ref<Record<string, { min: number; max: number }>>({});
    const loading = ref(false);
    const saving = ref(false);
    const starting = ref(false);
    const form = reactive({ enabled: true, intervalDays: 7 as number | null, keep: 3 as number | null, retain: true });

    /** 用户在再次验证时点了取消：不是错误，什么都不用提示 */
    const report = (error: unknown): void => {
        if (!(error instanceof ReauthCancelledError)) notify.error(describeCommonError(error));
    };

    function fill(next: BackupList): void {
        overview.value = next;
        form.enabled = next.settings.enabled;
        form.intervalDays = next.settings.interval_days;
        form.keep = next.settings.keep;
        form.retain = next.settings.retain_attachments;
    }

    /** 只更新列表，不动表单：用户可能正在改设置 */
    async function refresh(): Promise<void> {
        const next = await backupsGateway.list();
        if (overview.value) overview.value = next;
        else fill(next);
    }

    async function load(): Promise<void> {
        if (!available.value) return;
        loading.value = true;
        try {
            const [list, settings] = await Promise.all([backupsGateway.list(), settingsGateway.getSettings()]);
            fill(list);
            ranges.value = settings.ranges;
        } catch (error) {
            report(error);
        } finally {
            loading.value = false;
        }
    }
    onMounted(load);

    // 有备份在进行时定时刷新，做完了就不再请求。锁着屏时服务端一律拒绝，也不请求
    const screenLock = useScreenLockStore();
    const running = computed(() => overview.value?.backups.some((backup) => backup.status === 'running') ?? false);
    useIntervalFn(() => {
        if (running.value && !screenLock.locked) void refresh().catch(() => undefined);
    }, POLL_MS);

    async function saveSettings(): Promise<void> {
        const current = overview.value?.settings;
        if (saving.value || !current || form.intervalDays === null || form.keep === null) return;
        const backup: { enabled?: boolean; interval_days?: number; keep?: number; retain_attachments?: boolean } = {};
        if (form.enabled !== current.enabled) backup.enabled = form.enabled;
        if (form.intervalDays !== current.interval_days) backup.interval_days = form.intervalDays;
        if (form.keep !== current.keep) backup.keep = form.keep;
        if (form.retain !== current.retain_attachments) backup.retain_attachments = form.retain;
        if (Object.keys(backup).length === 0) {
            notify.info(SETTINGS_TEXT.limits.unchanged);
            return;
        }
        saving.value = true;
        try {
            await guard(() => settingsGateway.patchSettings({ backup }));
            fill(await backupsGateway.list());
            notify.success(SETTINGS_TEXT.saved);
        } catch (error) {
            report(error);
        } finally {
            saving.value = false;
        }
    }

    async function startNow(): Promise<void> {
        if (starting.value) return;
        starting.value = true;
        try {
            await backupsGateway.start();
            notify.success(text.started);
            await refresh();
        } catch (error) {
            notify.error(
                isApiError(error) && error.code === 'storage_full' ? text.storageFull : describeCommonError(error),
            );
        } finally {
            starting.value = false;
        }
    }

    async function remove(id: string, startedAt: number): Promise<void> {
        const ok = await confirm({
            title: text.removeTitle,
            message: text.removeMessage(formatBackupTime(startedAt)),
            confirmText: text.remove,
            danger: true,
        });
        if (!ok) return;
        try {
            await guard(() => backupsGateway.remove(id));
            notify.success(text.removed);
            await refresh();
        } catch (error) {
            report(error);
        }
    }

    async function removeAll(): Promise<void> {
        const ok = await confirm({
            title: text.removeAll,
            message: text.removeAllMessage,
            confirmText: text.remove,
            danger: true,
        });
        if (!ok) return;
        try {
            await guard(() => backupsGateway.removeAll());
            notify.success(text.removed);
            await refresh();
        } catch (error) {
            report(error);
        }
    }

    // ---------------------------------------------------------------- 浏览与恢复

    const browser = reactive({
        show: false,
        backupId: '',
        startedAt: 0,
        /** 正在读取备份：读到第几段 */
        loading: null as Progress | null,
        filter: '',
        checked: [] as string[],
        /** 正在恢复：恢复到第几篇 */
        restoring: null as Progress | null,
        report: null as RestoreReport | null,
        /** 正在让服务端写回验证码器：读到第几段 */
        otpRestoring: null as number | null,
    });
    const index = shallowRef<BackupIndex | null>(null);
    const vaultGroup = useBackupVault(index, { formatTime: formatBackupTime });
    // 对话框关掉：备份那把私密笔记本的钥匙清零，解开的标题丢掉
    watch(
        () => browser.show,
        (show) => {
            if (!show) vaultGroup.forget();
        },
    );
    /** 两组里一共选了几篇 */
    const checkedCount = computed(() => browser.checked.length + vaultGroup.checked.value.length);

    /** 读取备份的文件要再次验证；备份大的话读的时间可能超过验证的有效期，所以每次读都套一层 */
    const reader =
        (id: string): ReadFile =>
        (name) =>
            guard(() => backupsGateway.readFile(id, name));

    async function browse(id: string, startedAt: number): Promise<void> {
        Object.assign(browser, { show: true, backupId: id, startedAt, filter: '', checked: [], report: null });
        index.value = null;
        vaultGroup.forget();
        browser.loading = { done: 0, total: 1 };
        try {
            index.value = await loadBackupIndex(reader(id), (done, total) => (browser.loading = { done, total }));
            void vaultGroup.evaluate();
        } catch (error) {
            browser.show = false;
            report(error);
        } finally {
            browser.loading = null;
        }
    }

    const rows = computed<BrowserRow[]>(() => {
        const current = index.value;
        if (!current) return [];
        const folderNames = new Map(current.folders.map((folder) => [folder.id, folder.name ?? '']));
        const keyword = browser.filter.trim().toLowerCase();
        return current.notes
            .filter((note) => note.scope === 'normal')
            .filter((note) => keyword === '' || (note.title ?? '').toLowerCase().includes(keyword))
            .sort((a, b) => b.updated_at - a.updated_at)
            .map((note) => {
                const updated = formatBackupTime(note.updated_at);
                const trashed = note.deleted_at !== null;
                return {
                    id: note.id,
                    title: note.title || text.browser.untitled,
                    folder: note.folder_id ? (folderNames.get(note.folder_id) ?? text.browser.root) : text.browser.root,
                    updated,
                    trashed,
                    updatedLabel: trashed ? `${updated} · ${text.browser.trashed}` : updated,
                };
            });
    });

    const vaultRows = computed(() => vaultGroup.rows(browser.filter.trim().toLowerCase()));

    // ---------------------------------------------------------------- 验证码器（格式 3 起）

    /** 这份备份里验证码器的条数（账号和分组）；没有时为 0 */
    const otpItems = computed(() => index.value?.manifest.otp?.items ?? 0);

    /**
     * 恢复验证码器：网页碰不到它的内容，由服务端从备份里原样写回（POST /backups/{id}/otp-restore），一次一段。
     * 只在现在没有启用验证码器时可以；之后在 App 里用恢复密钥或旧手机解锁（docs/20-otp-authenticator-plan.md 第 4.4 节）
     */
    async function restoreOtp(): Promise<void> {
        if (browser.otpRestoring !== null || browser.restoring) return;
        const otpText = text.browser.otp;
        const ok = await confirm({
            title: otpText.confirmTitle,
            message: otpRestoreMessage(browser.startedAt, index.value?.manifest.otp?.rekeyed_at),
            confirmText: otpText.restore,
        });
        if (!ok) return;
        const id = browser.backupId;
        browser.otpRestoring = 0;
        try {
            let from: number | undefined;
            for (;;) {
                const progress = await guard(() => backupsGateway.restoreOtp(id, from));
                if (progress.done) break;
                from = progress.next_chunk;
                browser.otpRestoring += 1;
            }
            notify.success(otpText.done);
        } catch (error) {
            if (isApiError(error) && error.code === 'otp_exists') notify.error(otpText.exists);
            else report(error);
        } finally {
            browser.otpRestoring = null;
        }
    }

    async function restore(mode: RestoreMode, whole: boolean): Promise<void> {
        const current = index.value;
        if (!current || browser.restoring || browser.otpRestoring !== null) return;
        if (!whole && checkedCount.value === 0) return;
        if (whole || mode === 'overwrite') {
            // 整体恢复而私密笔记本没有解开：先说清楚这次不包括私密笔记
            const vaultLeft = whole && vaultGroup.state.value !== 'open' ? vaultGroup.count.value : 0;
            const ok = await confirm({
                title: whole ? text.browser.wholeTitle : text.browser.overwriteTitle,
                message: whole
                    ? [
                          text.browser.wholeMessage,
                          ...(vaultLeft ? [text.browser.vault.wholeLocked(vaultLeft)] : []),
                      ].join('')
                    : text.browser.overwriteMessage(checkedCount.value),
                confirmText: whole ? text.browser.whole : text.browser.overwrite,
                danger: true,
            });
            if (!ok) return;
        }
        browser.restoring = { done: 0, total: 0 };
        browser.report = null;
        const run = async () => {
            const vault = await vaultGroup.target();
            return restoreFromBackup(
                {
                    index: current,
                    read: reader(browser.backupId),
                    noteIds: whole ? 'all' : [...browser.checked, ...(vault ? vaultGroup.checked.value : [])],
                    mode: whole ? 'overwrite' : mode,
                    onProgress: (done, total) => (browser.restoring = { done, total }),
                },
                {
                    normal: {
                        notes: notesGateway,
                        folders: foldersGateway,
                        currentNote: (id) => notes.find(id),
                        folderAlive: (id) => folders.byId.has(id),
                    },
                    vault,
                    attachments: attachmentsGateway,
                    newId: () => uuidv7(),
                    newMutationId,
                    copySuffix: text.browser.copySuffix,
                    describeError: (error) =>
                        error instanceof DecryptError ? text.browser.vault.undecryptable : describeCommonError(error),
                },
            );
        };
        const withVault = vaultGroup.state.value === 'open' && (whole || vaultGroup.checked.value.length > 0);
        try {
            // 私密的那部分要用到钥匙：恢复期间不自动上锁
            browser.report = withVault ? await vaultGroup.keepUnlocked(run) : await run();
            browser.checked = [];
            vaultGroup.checked.value = [];
        } catch (error) {
            report(error);
        } finally {
            browser.restoring = null;
            // 恢复出来的内容是用普通的接口写进去的：把本地的文件夹和笔记列表更新一下
            await Promise.all([folders.load(), noteSync().poll()]).catch(() => undefined);
            if (withVault) await vaultGroup.refreshAfterRestore();
        }
    }

    // ---------------------------------------------------------------- 下载

    const downloading = ref<string | null>(null);

    async function download(id: string, startedAt: number): Promise<void> {
        if (downloading.value) return;
        downloading.value = id;
        try {
            const loaded = await loadBackupIndex(reader(id));
            const blob = await buildBackupZip(loaded, reader(id), {
                untitled: text.browser.untitled,
                trashName: text.browser.trashed,
            });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = text.zipName(fileStamp(startedAt));
            link.click();
            // 留一点时间让浏览器开始下载，再释放
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (error) {
            report(error);
        } finally {
            downloading.value = null;
        }
    }

    const range = (key: string) => ranges.value[key] ?? { min: 1, max: 365 };

    return {
        text,
        available,
        loading,
        loaded: computed(() => overview.value !== null),
        form,
        intervalRange: computed(() => range('backup_interval_days')),
        keepRange: computed(() => range('backup_keep')),
        saving,
        saveSettings,
        starting,
        running,
        startNow,
        nextLabel: computed(() => {
            const next = overview.value?.next_backup_at;
            return next === null || next === undefined ? text.nextDisabled : text.next(formatBackupTime(next));
        }),
        totalLabel: computed(() => text.total(formatBytes(overview.value?.total_bytes ?? 0))),
        backups: computed(() =>
            (overview.value?.backups ?? []).map((backup) => ({
                id: backup.id,
                startedAt: backup.started_at,
                time: formatBackupTime(backup.started_at),
                trigger: text.triggers[backup.triggered_by],
                status: backup.status,
                tone: backupTone(backup.status),
                statusLabel:
                    backup.status === 'failed' && backup.error
                        ? (text.errors[backup.error] ?? text.statuses.failed)
                        : text.statuses[backup.status],
                size: backup.status === 'failed' ? '' : formatBytes(backup.bytes),
                notes: backup.status === 'failed' ? '' : String(backup.note_count),
            })),
        ),
        remove,
        removeAll,
        browser,
        browserTitle: computed(() => text.browser.title(formatBackupTime(browser.startedAt))),
        rows,
        vaultGroup,
        vaultRows,
        checkedCount,
        browse,
        restore,
        otpItems,
        restoreOtp,
        downloading,
        download,
    };
}
