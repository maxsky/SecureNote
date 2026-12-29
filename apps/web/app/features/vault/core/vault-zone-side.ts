// 私密笔记本在「移动」里要做的事（见 notes/core/zone-sides.ts），以及把两个方向接起来。
//
// 读出来的是解密后的明文，附件是解密后的文件；新建时在这里加密，附件先加密再上传。
// 移出之后清除密文用私密流的 note.purge 带「安全清除」（docs/09-sync-protocol.md 第 9.2 节）。
// 每一步做完都把私密空间的状态跟着改好，界面不用等下一次同步。
import { uploadSealedDirect } from '../../attachments/core/useUploader';
import { normalSpace } from '../../notes/core/normal-space';
import type { PendingMove, ZoneCrossing, ZonePort } from '../../notes/core/zone-crossing';
import { notesLeft } from '../../notes/core/zone-move';
import { indexedDbMoveJob, withMoveLock } from '../../notes/core/zone-move-job';
import { createNormalSide } from '../../notes/core/zone-normal-side';
import {
    moveFolderAcross,
    moveNoteAcross,
    resumeAcross,
    type ZoneMoveEnv,
    type ZoneSide,
} from '../../notes/core/zone-sides';
import { ApiError, CLIENT_ERROR, isApiError } from '../../shell/core/api';
import { useInstanceStore } from '../../shell/core/instance.store';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import type { VaultFiles } from './vault-files';
import type { VaultLibrary } from './vault-library';
import { currentVaultFiles, keepVaultUnlocked, vaultSealedUploads } from './vault-session';
import { currentVaultLibrary, useVaultFoldersStore, useVaultNotesStore, vaultSpace } from './vault-space';

const lockedError = (): ApiError => new ApiError('vault_locked', 423, 'The vault is locked');
const isMissing = (error: unknown): boolean => isApiError(error) && error.status === 404;

export interface VaultSideDeps {
    /** 此刻的数据源和附件。上着锁时为 null */
    library(): VaultLibrary | null;
    files(): Pick<VaultFiles, 'file'> | null;
    /** 实例启用了附件时：加密并上传一个文件 */
    upload: ((file: File) => Promise<{ id: string }>) | null;
    /** 私密空间的状态跟着改 */
    notes: Pick<ReturnType<typeof useVaultNotesStore>, 'apply' | 'remove'>;
    folders: Pick<ReturnType<typeof useVaultFoldersStore>, 'upsert' | 'remove'>;
    /** 这篇笔记留在本机的草稿不要了 */
    forgetDraft(id: string): Promise<void>;
}

export function createVaultSide(deps: VaultSideDeps): ZoneSide {
    const library = (): VaultLibrary => {
        const current = deps.library();
        if (!current) throw lockedError();
        return current;
    };
    return {
        async read(id) {
            try {
                return await library().notes.get(id);
            } catch (error) {
                if (isMissing(error)) return null;
                throw error;
            }
        },
        snapshot: async () => library().snapshot(),
        async fetchAttachment(id) {
            const files = deps.files();
            if (!files) throw lockedError();
            try {
                return await files.file(id);
            } catch (error) {
                if (isMissing(error)) return null;
                throw error;
            }
        },
        upload: deps.upload,
        async createNote(body) {
            const note = await library().importNote(body);
            deps.notes.apply(note);
            return note;
        },
        async createFolder(id, body) {
            const folder = await library().importFolder(id, body);
            deps.folders.upsert(folder);
            return folder;
        },
        async trashNote(id) {
            deps.notes.apply(await library().notes.trash(id));
        },
        async trashFolder(id) {
            await library().folderTree.trash(id);
            deps.folders.remove(id);
        },
        async purgeNote(id) {
            try {
                await library().purgeMoved('note', id);
            } catch (error) {
                // 已经不在了也算删掉了
                if (!isApiError(error) || error.code !== 'gone') throw error;
            }
            deps.notes.remove(id);
            await deps.forgetDraft(id).catch(() => undefined);
        },
        async purgeFolder(id) {
            try {
                await library().purgeMoved('folder', id);
            } catch (error) {
                if (!isApiError(error) || error.code !== 'gone') throw error;
            }
            deps.folders.remove(id);
        },
    };
}

/** 从正文里找出引用的附件 id。转换器带着 Markdown 解析器，用到时才加载 */
async function loadEnv(): Promise<ZoneMoveEnv> {
    const { attachmentIdsFromDoc, attachmentIdsFromMarkdown } = await import('@securenote/editor/convert');
    return {
        attachmentIds: (format, doc, markdown) =>
            format === 'rich' && doc ? attachmentIdsFromDoc(doc as never) : attachmentIdsFromMarkdown(markdown),
        newId: uuidv7,
        newMutationId,
        now: () => Date.now(),
        // 断网、私密笔记本被上锁：停下来，记录留着，下次解锁后问要不要接着做
        interrupted: (error) =>
            isApiError(error) && (error.code === 'vault_locked' || error.code === CLIENT_ERROR.network),
    };
}

/** 正式的两侧。要在能用 Pinia 的地方调用（组件的 setup，或者 store 里）。 */
function sides(): { normal: ZoneSide; vault: ZoneSide } {
    const attachments = useInstanceStore().hasCapability('attachments');
    return {
        normal: createNormalSide(),
        vault: createVaultSide({
            library: currentVaultLibrary,
            files: currentVaultFiles,
            upload: attachments ? (file) => uploadSealedDirect(file, vaultSealedUploads(false)) : null,
            notes: useVaultNotesStore(),
            folders: useVaultFoldersStore(),
            forgetDraft: (id) => vaultSpace.drafts.remove(id),
        }),
    };
}

/** 移完之后各自同步一次：别的设备此刻的改动、被一并删除的附件，都靠它带回来 */
async function settle(): Promise<void> {
    await Promise.all([
        normalSpace.sync
            .engine()
            .poll()
            .catch(() => undefined),
        vaultSpace.sync
            .engine()
            .poll()
            .catch(() => undefined),
    ]);
}

type Mover = Pick<ZoneCrossing, 'moveNote' | 'moveFolder'>;

/** 按方向排好来源和目标：in 是普通区 → 私密笔记本 */
function ordered(direction: 'in' | 'out'): [from: ZoneSide, to: ZoneSide] {
    const { normal, vault } = sides();
    return direction === 'in' ? [normal, vault] : [vault, normal];
}

/**
 * 一次移动：同一时间只有一个标签页在移动（别的标签页正在移动时抛出 ZoneMoveBusyError）；
 * 要用到钥匙的时间可能很长（附件要逐个下载、加密、上传），期间不自动上锁；做完各自同步一次
 */
function guarded<T>(work: () => Promise<T>): Promise<T> {
    return withMoveLock(() =>
        keepVaultUnlocked(async () => {
            try {
                return await work();
            } finally {
                await settle();
            }
        }),
    );
}

function mover(direction: 'in' | 'out'): Mover {
    const target = { direction, store: indexedDbMoveJob };
    return {
        moveNote: (id, onProgress) =>
            guarded(async () => {
                const [from, to] = ordered(direction);
                return moveNoteAcross(from, to, await loadEnv(), target, id, onProgress);
            }),
        moveFolder: (id, onProgress) =>
            guarded(async () => {
                const [from, to] = ordered(direction);
                return moveFolderAcross(from, to, await loadEnv(), target, id, onProgress);
            }),
    };
}

/** 上次没做完的移动：移的是什么（名称在用时从两侧读，记录里没有）、还剩几篇。没有时为 null */
async function pendingMove(): Promise<PendingMove | null> {
    const job = await indexedDbMoveJob.load();
    if (!job) return null;
    const [from, to] = ordered(job.direction);
    const root = job.kind === 'note' ? job.notes[0] : job.folders[0];
    let name = '';
    try {
        if (job.kind === 'note') {
            name = (await from.read(job.rootId))?.note.title ?? (await to.read(root?.newId ?? ''))?.note.title ?? '';
        } else {
            const [source, target] = await Promise.all([from.snapshot(), to.snapshot()]);
            name =
                source.folders.find((folder) => folder.id === job.rootId)?.name ??
                target.folders.find((folder) => folder.id === root?.newId)?.name ??
                '';
        }
    } catch {
        // 名称只是给人看的：读不到也照样问
    }
    return { direction: job.direction, kind: job.kind, name, left: notesLeft(job) };
}

/** 接着做上次没做完的移动。没有记录时返回 null */
function resumeMove(onProgress: Parameters<ZonePort['resume']>[0]) {
    return guarded(async () => {
        const job = await indexedDbMoveJob.load();
        if (!job) return null;
        const [from, to] = ordered(job.direction);
        const outcome = await resumeAcross(from, to, await loadEnv(), indexedDbMoveJob, job, onProgress);
        return { direction: job.direction, ...outcome };
    });
}

/** 移入私密笔记本：普通区 → 私密笔记本。登记给普通区用（notes/core/zone-crossing.ts）。 */
export function createZonePort(isUnlocked: () => boolean): ZonePort {
    return {
        ready: isUnlocked,
        ...mover('in'),
        pending: pendingMove,
        resume: resumeMove,
        discard: () => withMoveLock(() => indexedDbMoveJob.clear()),
    };
}

/** 移出到普通区：私密笔记本 → 普通区。私密空间的 crossing 用到时才加载这个文件（见 vault-space.ts）。 */
export const outwardMover: Mover = mover('out');
