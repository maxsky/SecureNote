// 浏览备份时私密笔记本的那一组（docs/16-deployment.md 第 8.5 节）：
// 锁着时只显示篇数和「解锁」；解锁后用现在的 Vault Key 解开标题；备份之后重建过的，输入备份时的二级密码或恢复密钥；
// 恢复时给出私密笔记本那一边的写入（restore.ts 的 VaultRestoreTarget）。
//
// 备份那把 Vault Key（用当时的密码解开的）只在这个对话框打开期间留在闭包里，不放进响应式状态；
// 对话框关掉、私密笔记本上锁时清零。和现在的是同一把时用的就是私密笔记本自己的那一份，不另外留。
import { InvalidRecoveryKeyError, parseRecoveryKey } from '@securenote/crypto/lite';
import { storeToRefs } from 'pinia';
import { computed, onScopeDispose, reactive, ref, type ShallowRef, shallowRef, watch } from 'vue';
import type { VaultContext } from '../../attachments/core/vault-attachments';
import { deriveVaultKeysInWorker } from '../../auth/core/kdf.client';
import { useInstanceStore } from '../../shell/core/instance.store';
import { describeVaultError, VAULT_TEXT } from '../../vault/core/texts';
import { keepVaultUnlocked } from '../../vault/core/vault-session';
import {
    currentVaultLibrary,
    useVaultFoldersStore,
    useVaultNotesStore,
    vaultFoldersGateway,
    vaultNotesGateway,
    vaultSpace,
} from '../../vault/core/vault-space';
import { useVaultStore } from '../../vault/core/vault.store';
import { type BackupIndex, scopeOf } from './backup-format';
import type { VaultRestoreTarget } from './restore';
import { BACKUP_TEXT } from './texts';
import type { BrowserRow } from './useBackupsSection';
import type { BackupVaultTitles } from './vault-backup';
import { passwordKekWith } from './vault-transfer';

/**
 * 私密笔记本那一组现在是什么状态。
 * none：备份里没有私密笔记。absent：现在没有私密笔记本。locked：没有解锁。opening：正在解开。
 * needs_secret：重建过，要备份时的密码。unavailable：重建过，格式 1 的备份解不开。open：标题都解开了
 */
export type BackupVaultState = 'none' | 'absent' | 'locked' | 'opening' | 'needs_secret' | 'unavailable' | 'open';

export interface BackupVaultRow extends BrowserRow {
    /** 解不开：不能选 */
    broken: boolean;
}

/** 输入「备份时的二级密码或恢复密钥」的对话框。 */
interface SecretDialog {
    show: boolean;
    mode: 'password' | 'recovery';
    value: string;
    error: string | null;
    busy: boolean;
}

type Codec = typeof import('./vault-backup');
const loadCodec = (): Promise<Codec> => import('./vault-backup');

export function useBackupVault(
    index: ShallowRef<BackupIndex | null>,
    options: { formatTime(timestamp: number): string },
) {
    const text = BACKUP_TEXT.browser.vault;
    const browserText = BACKUP_TEXT.browser;
    const instance = useInstanceStore();
    const vault = instance.hasCapability('vault') ? useVaultStore() : null;
    const phase = vault ? storeToRefs(vault).phase : ref('absent' as const);

    const state = ref<BackupVaultState>('none');
    const titles = shallowRef<BackupVaultTitles | null>(null);
    /** 用备份时的密码解开的：备份之后重建过私密笔记本 */
    const rebuilt = ref(false);
    const checked = ref<string[]>([]);
    const unlockDialog = ref(false);
    const secretDialog = reactive<SecretDialog>({ show: false, mode: 'password', value: '', error: null, busy: false });
    /** 解开备份里私密条目用的上下文。own：用备份时的密码解开的，用完要清零；否则是私密笔记本自己的那一份 */
    let backup: { context: VaultContext; own: boolean } | null = null;

    /** 备份里的私密笔记有几篇（含回收站里的） */
    const count = computed(() => index.value?.notes.filter((note) => scopeOf(note) === 'vault').length ?? 0);

    function forget(): void {
        if (backup?.own) backup.context.vaultKey.fill(0);
        backup = null;
        titles.value = null;
        rebuilt.value = false;
        checked.value = [];
    }

    /** 根据备份和私密笔记本现在的状态，决定这一组显示什么；能解开时解开标题。 */
    async function evaluate(): Promise<void> {
        const current = index.value;
        forget();
        if (!current || count.value === 0) {
            state.value = 'none';
            return;
        }
        const library = currentVaultLibrary();
        if (phase.value !== 'unlocked' || !library) {
            state.value = phase.value === 'locked' || phase.value === 'unknown' ? 'locked' : 'absent';
            return;
        }
        state.value = 'opening';
        try {
            const codec = await loadCodec();
            const access = await codec.backupVaultAccess(current, library.context);
            if (index.value !== current) return;
            if (access.status === 'open') await open(codec, access.context, false);
            else state.value = access.status;
        } catch {
            // 解开的过程中上锁了，或者备份有问题：按没有解锁处理，可以再试
            if (index.value === current) state.value = currentVaultLibrary() ? 'unavailable' : 'locked';
        }
    }

    async function open(codec: Codec, context: VaultContext, own: boolean): Promise<void> {
        const current = index.value;
        if (!current) return;
        state.value = 'opening';
        const opened = await codec.openBackupTitles(current, context);
        backup = { context, own };
        titles.value = opened;
        rebuilt.value = own;
        state.value = 'open';
    }

    // 私密笔记本解锁、上锁时跟着变：上锁时丢掉解开的标题和备份那把钥匙
    watch(phase, (next, previous) => {
        if (!index.value || next === previous) return;
        if (next === 'unlocked') unlockDialog.value = false;
        void evaluate();
    });
    // 这个标签页还没进过私密笔记本：问一次服务端它有没有创建
    if (vault && vault.phase === 'unknown') void vault.refresh().catch(() => undefined);
    onScopeDispose(forget);

    const rows = (keyword: string): BackupVaultRow[] => {
        const current = index.value;
        const opened = titles.value;
        if (!current || !opened || state.value !== 'open') return [];
        return current.notes
            .filter((note) => scopeOf(note) === 'vault')
            .map((note) => ({ note, title: opened.notes.get(note.id)?.title ?? null }))
            .filter(({ title }) => keyword === '' || (title ?? '').toLowerCase().includes(keyword))
            .sort((a, b) => b.note.updated_at - a.note.updated_at)
            .map(({ note, title }) => {
                const updated = options.formatTime(note.updated_at);
                const trashed = note.deleted_at !== null;
                const broken = title === null;
                return {
                    id: note.id,
                    title: broken ? text.broken : title || browserText.untitled,
                    folder: note.folder_id
                        ? (opened.folders.get(note.folder_id) ?? browserText.root)
                        : browserText.root,
                    updated,
                    trashed,
                    updatedLabel: trashed ? `${updated} · ${browserText.trashed}` : updated,
                    broken,
                };
            });
    };

    // ---------------------------------------------------------------- 备份时的二级密码或恢复密钥

    function askSecret(): void {
        Object.assign(secretDialog, { show: true, mode: 'password', value: '', error: null, busy: false });
    }

    function switchSecretMode(): void {
        if (secretDialog.busy) return;
        Object.assign(secretDialog, {
            mode: secretDialog.mode === 'password' ? 'recovery' : 'password',
            value: '',
            error: null,
        });
    }

    function cancelSecret(): void {
        if (secretDialog.busy) return;
        Object.assign(secretDialog, { show: false, value: '', error: null });
    }

    async function submitSecret(): Promise<void> {
        const current = index.value;
        if (!current || secretDialog.busy) return;
        // 口令原样使用，不裁剪空白；恢复密钥里的空白在解析时忽略
        const empty = secretDialog.mode === 'password' ? secretDialog.value === '' : secretDialog.value.trim() === '';
        secretDialog.error = empty ? text.secretRequired : null;
        if (empty) return;
        secretDialog.busy = true;
        let recoveryKey: Uint8Array | null = null;
        try {
            const codec = await loadCodec();
            const { WrongVaultSecretError, VaultPackageError } = await import('./vault-package');
            try {
                if (secretDialog.mode === 'recovery') recoveryKey = await parseRecoveryKey(secretDialog.value);
                const context = await codec.unlockBackupVault(
                    current,
                    recoveryKey ? { recoveryKey } : { password: secretDialog.value },
                    passwordKekWith(deriveVaultKeysInWorker),
                );
                Object.assign(secretDialog, { show: false, value: '', error: null });
                await open(codec, context, true);
            } catch (error) {
                if (error instanceof WrongVaultSecretError) secretDialog.error = text.wrong;
                else if (error instanceof VaultPackageError) secretDialog.error = text.noSlot;
                else if (error instanceof InvalidRecoveryKeyError)
                    secretDialog.error = describeVaultError(error, 'recovery');
                else secretDialog.error = describeVaultError(error);
                // 输错了就清掉，重新输入
                if (secretDialog.mode === 'password') secretDialog.value = '';
            }
        } finally {
            recoveryKey?.fill(0);
            secretDialog.busy = false;
        }
    }

    // ---------------------------------------------------------------- 恢复

    /**
     * 恢复时私密笔记本那一边的写入。解不开（没有解锁、上锁了）时为 null，私密条目跳过。
     * 先把私密笔记本的文件夹和笔记拉到最新：覆盖要以服务端现在的版本为基准。
     */
    async function target(): Promise<VaultRestoreTarget | null> {
        const library = currentVaultLibrary();
        const opened = titles.value;
        if (!library || !backup || !opened || state.value !== 'open') return null;
        const from = backup.context;
        await vaultSpace.sync.engine().poll();
        await useVaultFoldersStore().load();
        const codec = await loadCodec();
        const notes = useVaultNotesStore();
        const folders = useVaultFoldersStore();
        return {
            notes: vaultNotesGateway,
            folders: vaultFoldersGateway,
            currentNote: (id) => notes.find(id),
            folderAlive: (id) => folders.byId.has(id),
            openNote: (note) => codec.openBackupNote(note, from),
            folderName: (folder) => opened.folders.get(folder.id) ?? VAULT_TEXT.broken.folderName,
            sealAttachment: (attachment) => codec.resealBackupAttachment(attachment, from, library.context),
            attachmentName: (attachment) => codec.openBackupAttachmentName(attachment, from),
        };
    }

    /** 恢复完：私密空间的列表跟着更新 */
    async function refreshAfterRestore(): Promise<void> {
        if (!currentVaultLibrary()) return;
        await vaultSpace.sync
            .engine()
            .poll()
            .catch(() => undefined);
        await useVaultFoldersStore()
            .load()
            .catch(() => undefined);
    }

    return {
        text,
        state,
        count,
        rebuilt,
        checked,
        rows,
        evaluate,
        forget,
        unlockDialog,
        secretDialog,
        askSecret,
        switchSecretMode,
        cancelSecret,
        submitSecret,
        target,
        refreshAfterRestore,
        keepUnlocked: keepVaultUnlocked,
    };
}
