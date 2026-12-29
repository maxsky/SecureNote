// 设置 · 导出与导入（docs/16-deployment.md 第 8.1 节）。
//
// 普通区的内容走同步接口。私密笔记本的那一部分要用到手里的 Vault Key，所以只在它已经创建、
// 并且在这个标签页里解锁着的时候才能导出、导入；怎么接见 vault-transfer.ts。
import { InvalidRecoveryKeyError, parseRecoveryKey } from '@securenote/crypto/lite';
import { useFileDialog } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { uploadDirect, uploadSealedDirect } from '../../attachments/core/useUploader';
import { deriveVaultKeysInWorker } from '../../auth/core/kdf.client';
import { useFoldersStore } from '../../folders/core/folders.store';
import { noteSync } from '../../notes/core/useSyncPoll';
import { ReauthCancelledError, useReauthGuard } from '../../settings/core/reauth';
import { formatBytes } from '../../settings/core/useSettingsSections';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { describeVaultError } from '../../vault/core/texts';
import { currentVaultFiles, keepVaultUnlocked, vaultSealedUploads } from '../../vault/core/vault-session';
import { currentVaultLibrary, useVaultFoldersStore, vaultSpace } from '../../vault/core/vault-space';
import { vaultApi, vaultStreamApi } from '../../vault/core/vault.api';
import { useVaultStore } from '../../vault/core/vault.store';
import { saveBlob } from '../../../utils/helper/download';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import { ZipFormatError, ZipReader } from '../../../utils/helper/zip';
import { buildExport, type ExportProgress, type VaultExportMode } from './export';
import {
    ImportFormatError,
    importMarkdownFiles,
    importPackage,
    type ImportProgress,
    type ImportReport,
    isMarkdownFile,
    type PackageReader,
} from './import';
import { TRANSFER_TEXT } from './texts';
import { exportSource, pushMutation } from './transfer.gateway';
import type { VaultSecret } from './vault-package';
import { passwordKekWith, vaultExportOption, vaultImportDeps } from './vault-transfer';

/** 文件名里用的时间：20261127-0930 */
export function exportStamp(date: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return (
        `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
        `-${pad(date.getHours())}${pad(date.getMinutes())}`
    );
}

/** 包里私密笔记本的那一部分导入得怎么样。 */
export type VaultImportOutcome =
    | { status: 'imported'; report: ImportReport; undecryptable: number }
    /** 没有导入：私密笔记本没有解锁，或者用户没有给二级密码 */
    | { status: 'skipped'; reason: 'locked' | 'cancelled' }
    | { status: 'failed'; reason: string };

/**
 * 把导入的结果写成几行给人看的话。
 * @param vault 包里私密部分的结果。不给时只说明包里有、这里没有处理
 */
export function describeImportReport(
    report: ImportReport,
    attachmentsEnabled: boolean,
    vault?: VaultImportOutcome,
): string[] {
    const text = TRANSFER_TEXT;
    const lines = [text.imported(report.folders, report.notes, report.attachments)];
    if (report.skippedTrashed > 0) lines.push(text.skippedTrashed(report.skippedTrashed));
    if (report.skippedAttachments.length > 0) {
        lines.push(
            attachmentsEnabled
                ? text.skippedAttachments(report.skippedAttachments.length)
                : text.skippedAttachmentsNoStorage,
        );
    }
    if (report.failed.length > 0) lines.push(text.failed(report.failed.length));
    if (report.vault === 'none') return lines;
    if (report.vault === 'backup') return [...lines, text.vaultInBackup];
    if (!vault) return [...lines, text.vaultSkipped];

    if (vault.status === 'skipped') {
        lines.push(vault.reason === 'locked' ? text.vault.skippedLocked : text.vault.skippedCancelled);
    } else if (vault.status === 'failed') {
        lines.push(text.vault.failed(vault.reason));
    } else {
        const inner = vault.report;
        lines.push(text.vault.imported(inner.folders, inner.notes, inner.attachments));
        if (inner.skippedTrashed > 0) lines.push(text.vault.skippedTrashed(inner.skippedTrashed));
        if (inner.skippedAttachments.length > 0) {
            lines.push(text.vault.skippedAttachments(inner.skippedAttachments.length));
        }
        if (inner.failed.length > 0) lines.push(text.vault.failedItems(inner.failed.length));
        if (vault.undecryptable > 0) lines.push(text.vault.undecryptable(vault.undecryptable));
    }
    return lines;
}

export function describeTransferError(error: unknown): string {
    const text = TRANSFER_TEXT.errors;
    if (error instanceof ImportFormatError) return error.reason === 'newer_format' ? text.newerFormat : text.notExport;
    if (error instanceof ZipFormatError) return text.badZip;
    // 导入时单篇笔记失败的原因（文件太大、版本太新）是我们自己写好的话
    if (error instanceof Error && Object.values(text).includes(error.message as never)) return error.message;
    return describeCommonError(error);
}

/** 输入「导出时的二级密码或恢复密钥」的对话框。 */
interface SecretDialog {
    show: boolean;
    mode: 'password' | 'recovery';
    value: string;
    error: string | null;
    busy: boolean;
}

type VaultPackage = typeof import('./vault-package');

export function useTransferSection() {
    const text = TRANSFER_TEXT;
    const notify = useNotify();
    const confirm = useConfirm();
    const guard = useReauthGuard();
    const instance = useInstanceStore();
    const folders = useFoldersStore();
    const attachmentsEnabled = computed(() => instance.hasCapability('attachments'));

    // ---------------------------------------------------------------- 私密笔记本的状态

    // 实例没有私密笔记本这项能力时，下面这些都当它不存在
    const vault = instance.hasCapability('vault') ? useVaultStore() : null;
    const vaultPhase = vault ? storeToRefs(vault).phase : ref('absent' as const);
    /** 私密笔记本已经创建：导出里多一组选项 */
    const vaultExists = computed(() => vaultPhase.value === 'locked' || vaultPhase.value === 'unlocked');
    const vaultUnlocked = computed(() => vaultPhase.value === 'unlocked');
    /** 导出时私密笔记本怎么处理。上着锁时只能是「不导出」；解锁着时默认加密导出 */
    const vaultMode = ref<VaultExportMode>('none');
    watch(
        vaultUnlocked,
        (unlocked) => {
            vaultMode.value = unlocked ? 'encrypted' : 'none';
        },
        { immediate: true },
    );
    onMounted(() => {
        // 这个标签页还没进过私密笔记本：问一次服务端它有没有创建
        if (vault && vault.phase === 'unknown') void vault.refresh().catch(() => undefined);
    });

    /** 正在进行的那件事：导出、导入，或者空闲 */
    const busy = ref<'export' | 'import' | null>(null);
    const progress = ref('');
    const includeAttachments = ref(true);
    const exportSummary = ref<string[]>([]);
    /** 导入结果的对话框 */
    const result = reactive({
        show: false,
        lines: [] as string[],
        failed: [] as { title: string; reason: string }[],
        skippedAttachments: [] as string[],
    });

    const showProgress = (p: ExportProgress | ImportProgress): void => {
        progress.value = text.stages[p.stage](p.done, p.total);
    };
    const showVaultProgress = (p: ExportProgress | ImportProgress): void => {
        progress.value = text.vault.stage(text.stages[p.stage](p.done, p.total));
    };

    // ---------------------------------------------------------------- 导出

    async function exportAll(): Promise<void> {
        if (busy.value) return;
        const mode = vaultUnlocked.value ? vaultMode.value : 'none';
        // 明文导出要二次确认：解密后的内容会明文写进文件
        if (mode === 'plain') {
            const agreed = await confirm({
                title: text.vault.plainConfirmTitle,
                message: text.vault.plainConfirm,
                confirmText: text.vault.plainConfirmButton,
                danger: true,
            });
            if (!agreed) return;
        }
        busy.value = 'export';
        progress.value = text.exporting;
        exportSummary.value = [];
        try {
            // 加密导出要带走盐、参数和密钥槽：这个接口要求最近再次验证过身份
            const keys = mode === 'encrypted' ? await guard(() => vaultApi.keyExport()) : null;
            const { attachmentIdsFromDoc, attachmentIdsFromMarkdown } = await import('@securenote/editor/convert');
            const attachmentIds = (format: string, doc: unknown, markdown: string): string[] =>
                format === 'rich' && doc ? attachmentIdsFromDoc(doc as never) : attachmentIdsFromMarkdown(markdown);
            const now = new Date();
            const withAttachments = attachmentsEnabled.value && includeAttachments.value;
            const base = { untitled: text.untitled, trashName: text.trashName, attachmentIds };

            const library = currentVaultLibrary();
            const files = currentVaultFiles();
            const instanceId = instance.meta?.instance_id ?? null;
            const vaultPart =
                mode !== 'none' && library && files && instanceId
                    ? vaultExportOption(mode, {
                          library,
                          files,
                          stream: vaultStreamApi,
                          instanceId,
                          includeAttachments: withAttachments,
                          keys,
                          libraryOptions: base,
                          onProgress: showVaultProgress,
                      })
                    : null;
            // 开始之后才发现已经上锁了：不悄悄导出一个没有私密部分的包
            if (mode !== 'none' && !vaultPart) throw new Error(text.vault.locked);

            const build = () =>
                buildExport(exportSource, {
                    ...base,
                    instanceId,
                    now,
                    includeAttachments: withAttachments,
                    ...(vaultPart ? { vault: vaultPart.option } : {}),
                    onProgress: showProgress,
                });
            // 私密部分要用到钥匙，可能要很久（附件逐个下载）：期间不自动上锁
            const { blob, report } = vaultPart ? await keepVaultUnlocked(build) : await build();
            saveBlob(blob, text.zipName(exportStamp(now)));
            const vaultSummary = vaultPart?.summary() ?? null;
            const missing = report.missingAttachments.length + (vaultSummary?.missingAttachments ?? 0);
            exportSummary.value = [
                text.exported(report.notes, formatBytes(report.bytes)),
                ...(vaultSummary && mode !== 'none' ? [text.vault.exported(vaultSummary.notes, mode)] : []),
                ...(missing > 0 ? [text.exportMissing(missing)] : []),
            ];
        } catch (error) {
            if (error instanceof ReauthCancelledError) return;
            notify.error(
                error instanceof Error && error.message === text.vault.locked
                    ? error.message
                    : describeTransferError(error),
            );
        } finally {
            busy.value = null;
            progress.value = '';
        }
    }

    // ---------------------------------------------------------------- 导入

    /** 导入之后：把本地的文件夹和笔记列表更新一下，再把结果显示出来。 */
    async function finishImport(report: ImportReport, vaultOutcome?: VaultImportOutcome): Promise<void> {
        await Promise.all([folders.load(), noteSync().poll()]).catch(() => undefined);
        const inner = vaultOutcome?.status === 'imported' ? vaultOutcome.report : null;
        Object.assign(result, {
            show: true,
            lines: describeImportReport(report, attachmentsEnabled.value, vaultOutcome),
            failed: [...report.failed, ...(inner?.failed ?? [])].slice(0, 50),
            skippedAttachments: [...report.skippedAttachments, ...(inner?.skippedAttachments ?? [])].slice(0, 50),
        });
    }

    const importDeps = () => ({
        push: pushMutation,
        newId: uuidv7,
        newMutationId,
        describeError: describeTransferError,
    });

    const secretDialog = reactive<SecretDialog>({ show: false, mode: 'password', value: '', error: null, busy: false });
    /** 正在等用户输入二级密码的那一次导入 */
    let pendingSecret: {
        pkg: VaultPackage;
        reader: PackageReader;
        resolve(context: Awaited<ReturnType<VaultPackage['unlockVaultPackage']>> | null): void;
    } | null = null;

    /** 弹出对话框，直到用户给出对的二级密码或恢复密钥（返回解开的密钥），或者选择跳过（返回 null）。 */
    function askVaultSecret(pkg: VaultPackage, reader: PackageReader) {
        return new Promise<Awaited<ReturnType<VaultPackage['unlockVaultPackage']>> | null>((resolve) => {
            pendingSecret = { pkg, reader, resolve };
            Object.assign(secretDialog, { show: true, mode: 'password', value: '', error: null, busy: false });
        });
    }

    function switchSecretMode(): void {
        if (secretDialog.busy) return;
        Object.assign(secretDialog, {
            mode: secretDialog.mode === 'password' ? 'recovery' : 'password',
            value: '',
            error: null,
        });
    }

    async function submitSecret(): Promise<void> {
        const pending = pendingSecret;
        if (!pending || secretDialog.busy) return;
        // 口令原样使用，不裁剪空白；恢复密钥里的空白在解析时忽略
        const empty = secretDialog.mode === 'password' ? secretDialog.value === '' : secretDialog.value.trim() === '';
        secretDialog.error = empty ? text.vault.secretRequired : null;
        if (empty) return;
        secretDialog.busy = true;
        let secret: VaultSecret | null = null;
        try {
            secret =
                secretDialog.mode === 'password'
                    ? { password: secretDialog.value }
                    : { recoveryKey: await parseRecoveryKey(secretDialog.value) };
            const context = await pending.pkg.unlockVaultPackage(
                pending.reader,
                secret,
                passwordKekWith(deriveVaultKeysInWorker),
            );
            pendingSecret = null;
            Object.assign(secretDialog, { show: false, value: '', error: null });
            pending.resolve(context);
        } catch (error) {
            if (error instanceof pending.pkg.WrongVaultSecretError) secretDialog.error = text.vault.wrong;
            else if (error instanceof pending.pkg.VaultPackageError)
                secretDialog.error = text.vault.packageErrors[error.problem];
            else if (error instanceof InvalidRecoveryKeyError)
                secretDialog.error = describeVaultError(error, 'recovery');
            else secretDialog.error = describeVaultError(error);
            // 输错了就清掉，重新输入
            if (secretDialog.mode === 'password') secretDialog.value = '';
        } finally {
            if (secret && 'recoveryKey' in secret) secret.recoveryKey.fill(0);
            secretDialog.busy = false;
        }
    }

    function skipSecret(): void {
        const pending = pendingSecret;
        if (!pending || secretDialog.busy) return;
        pendingSecret = null;
        Object.assign(secretDialog, { show: false, value: '', error: null });
        pending.resolve(null);
    }

    /** 导入包里私密笔记本的那一部分：读成明文，再用现在这个私密笔记本的密钥重新加密写进去。 */
    async function importVaultPart(
        reader: PackageReader,
        base: Parameters<typeof vaultImportDeps>[0],
    ): Promise<VaultImportOutcome> {
        const pkg = await import('./vault-package');
        const kind = pkg.vaultPartOf(reader);
        if (kind === 'none') return { status: 'failed', reason: text.vault.missingPart };
        if (!currentVaultLibrary()) return { status: 'skipped', reason: 'locked' };

        let plain: PackageReader;
        let undecryptable = 0;
        let vaultKey: Uint8Array | null = null;
        if (kind === 'plain') {
            plain = pkg.plainVaultReader(reader);
        } else {
            progress.value = '';
            const context = await askVaultSecret(pkg, reader);
            if (!context) return { status: 'skipped', reason: 'cancelled' };
            vaultKey = context.vaultKey;
            const { attachmentIdsFromDoc, attachmentIdsFromMarkdown } = await import('@securenote/editor/convert');
            const decrypted = await pkg.decryptVaultPackage(reader, context, (format, doc, markdown) =>
                format === 'rich' && doc ? attachmentIdsFromDoc(doc as never) : attachmentIdsFromMarkdown(markdown),
            );
            plain = decrypted.reader;
            undecryptable = decrypted.undecryptable;
        }
        try {
            // 输入二级密码的这一会儿上锁了
            const library = currentVaultLibrary();
            if (!library) return { status: 'skipped', reason: 'locked' };
            const report = await keepVaultUnlocked(() =>
                importPackage(
                    plain,
                    vaultImportDeps(
                        base,
                        library,
                        attachmentsEnabled.value ? (file) => uploadSealedDirect(file, vaultSealedUploads(false)) : null,
                    ),
                    showVaultProgress,
                ),
            );
            // 私密空间的文件夹和笔记列表跟着更新
            await vaultSpace.sync
                .engine()
                .poll()
                .catch(() => undefined);
            await useVaultFoldersStore()
                .load()
                .catch(() => undefined);
            return { status: 'imported', report, undecryptable };
        } finally {
            // 包里那把 Vault Key（原来那个实例的）用完就清零
            vaultKey?.fill(0);
        }
    }

    async function importZip(file: File): Promise<void> {
        if (busy.value) return;
        busy.value = 'import';
        progress.value = text.importing;
        try {
            const { EDITOR_SCHEMA_VERSION } = await import('@securenote/editor');
            const reader = await ZipReader.open(file);
            // 包里有私密笔记本的内容而这里没有解锁：先问一句。导入不能撤销，而再导入一次普通区的内容会多出一份
            const hasVaultPart = reader.find('vault/vault.json') || reader.find('vault/folders.json');
            if (hasVaultPart && !vaultUnlocked.value) {
                const agreed = await confirm({
                    title: text.vault.importLockedTitle,
                    message: text.vault.importLocked,
                    confirmText: text.vault.importLockedContinue,
                });
                if (!agreed) return;
            }
            const base = {
                ...importDeps(),
                schemaVersion: EDITOR_SCHEMA_VERSION,
                text: { untitledFolder: text.untitledFolder, newerSchema: text.errors.newerSchema },
            };
            const report = await importPackage(
                reader,
                { ...base, upload: attachmentsEnabled.value ? uploadDirect : null },
                showProgress,
            );
            // 普通区导完了，再处理包里私密笔记本的那一部分
            let vaultOutcome: VaultImportOutcome | undefined;
            if (report.vault !== 'none' && report.vault !== 'backup') {
                vaultOutcome = await importVaultPart(reader, base).catch((error: unknown): VaultImportOutcome => ({
                    status: 'failed',
                    reason: describeTransferError(error),
                }));
            }
            await finishImport(report, vaultOutcome);
        } catch (error) {
            notify.error(describeTransferError(error));
        } finally {
            busy.value = null;
            progress.value = '';
        }
    }

    async function importMarkdown(files: File[]): Promise<void> {
        if (busy.value) return;
        // 选文件夹时浏览器给出相对路径；选单个文件时只有文件名
        const wanted = files
            .map((file) => ({ path: file.webkitRelativePath || file.name, size: file.size, text: () => file.text() }))
            .filter((file) => isMarkdownFile(file.path));
        if (wanted.length === 0) {
            notify.info(text.nothingToImport);
            return;
        }
        busy.value = 'import';
        progress.value = text.importing;
        try {
            const [{ markdownToExcerpt }, { SIZE_LIMITS }] = await Promise.all([
                import('@securenote/editor/convert'),
                import('@securenote/editor'),
            ]);
            const report = await importMarkdownFiles(
                wanted,
                {
                    ...importDeps(),
                    excerpt: (markdown) => markdownToExcerpt(markdown),
                    maxBytes: SIZE_LIMITS.markdownSource,
                    tooLarge: text.errors.tooLarge,
                },
                showProgress,
            );
            await finishImport(report);
        } catch (error) {
            notify.error(describeTransferError(error));
        } finally {
            busy.value = null;
            progress.value = '';
        }
    }

    // 三个选文件的入口。每次选完之后清空，这样同一个文件可以再选一次
    const zipDialog = useFileDialog({ accept: '.zip,application/zip', multiple: false, reset: true });
    zipDialog.onChange((files) => {
        const file = files?.[0];
        if (file) void importZip(file);
    });
    const filesDialog = useFileDialog({
        accept: '.md,.markdown,.mdown,.txt,text/markdown',
        multiple: true,
        reset: true,
    });
    filesDialog.onChange((files) => {
        if (files && files.length > 0) void importMarkdown([...files]);
    });
    const folderDialog = useFileDialog({ directory: true, reset: true });
    folderDialog.onChange((files) => {
        if (files && files.length > 0) void importMarkdown([...files]);
    });

    return {
        text,
        attachmentsEnabled,
        busy,
        progress,
        includeAttachments,
        exportSummary,
        result,
        exportAll,
        importZip,
        importMarkdown,
        pickZip: () => zipDialog.open(),
        pickFiles: () => filesDialog.open(),
        pickFolder: () => folderDialog.open(),
        closeResult: () => (result.show = false),
        vaultExists,
        vaultUnlocked,
        vaultMode,
        secretDialog,
        switchSecretMode,
        submitSecret,
        skipSecret,
    };
}
