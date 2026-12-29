// 把「移动」（zone-move.ts）接到两个具体的空间上。
//
// zone-move.ts 管顺序和记录：读出 → 附件逐个转存 → 在另一侧新建 → 核对过才删除原来的。
// 这里给它配上依赖：每个空间提供一个 ZoneSide（怎么读、怎么取附件、怎么新建、怎么彻底删除），
// 移入和移出只是把两个 ZoneSide 换个位置。普通区的那一个在 zone-normal-side.ts，
// 私密笔记本的在 features/vault/core/vault-zone-side.ts。
//
// 移动整个文件夹时，它下面已经在回收站里的文件夹和笔记也跟着过去（记录里标着 trashed），到了另一侧仍然在
// 回收站里。不这样做的话，最后删除原文件夹时它们会被一并彻底删除。开始之前先把记录存好（MoveTarget.store），
// 中途关掉页面后能接着做（resumeAcross）。
import type { Folder, FolderPutRequest, Note, NoteCreateRequest, NoteDetail } from '@securenote/api-contract';
import { sortKeyAtEnd } from '../../folders/core/folder-tree';
import {
    type FolderMoveDeps,
    type FolderMoveResult,
    type JobFolder,
    type JobNote,
    type MovableNote,
    type MoveJob,
    type MoveJobStore,
    type MoveProgress,
    type MoveResult,
    noteJob,
    runFolderJob,
    runNoteJob,
} from './zone-move';

/** 一个空间在移动里要做的事。 */
export interface ZoneSide {
    /** 读出一篇笔记的全部内容（明文），回收站里的也能读。已经不存在时返回 null */
    read(id: string): Promise<NoteDetail | null>;
    /** 这一侧的全部文件夹和笔记，含回收站里的 */
    snapshot(): Promise<{ folders: Folder[]; notes: Note[] }>;
    /** 取一个附件的文件（明文）。文件已经不在时返回 null；取的过程出错则抛出，这篇笔记就先不移 */
    fetchAttachment(id: string): Promise<File | null>;
    /** 把一个附件传到这一侧。这一侧不能放附件（实例没有启用附件）时为 null */
    upload: ((file: File) => Promise<{ id: string }>) | null;
    /** 新建一篇笔记，带着原来的创建时间和编辑时间 */
    createNote(body: NoteCreateRequest & { created_at?: number }): Promise<Note>;
    createFolder(id: string, body: FolderPutRequest & { created_at?: number; updated_at?: number }): Promise<Folder>;
    /** 移入回收站 */
    trashNote(id: string): Promise<void>;
    trashFolder(id: string): Promise<void>;
    /**
     * 把已经移走的笔记彻底删除，不进回收站。带「安全清除」：只被它引用的附件连同文件立刻删除，
     * 它的分享一并撤销。已经不存在的不算失败
     */
    purgeNote(id: string): Promise<void>;
    /** 把已经移空的文件夹彻底删除 */
    purgeFolder(id: string): Promise<void>;
}

export interface ZoneMoveEnv {
    /** 从正文里找出引用的附件 id */
    attachmentIds(format: string, doc: unknown, markdown: string): string[];
    newId(): string;
    newMutationId(): string;
    now(): number;
    /** 断网、私密笔记本被上锁：停下来，记录留着，下次接着做 */
    interrupted(error: unknown): boolean;
}

function toMovable(detail: NoteDetail, env: ZoneMoveEnv): MovableNote {
    const { note } = detail;
    let doc: unknown = null;
    try {
        doc = detail.doc === null ? null : JSON.parse(detail.doc);
    } catch {
        // 富文本的 JSON 坏了：按没有附件处理，正文原样搬过去
    }
    return {
        title: note.title,
        excerpt: note.excerpt,
        format: note.format,
        schema_version: note.schema_version,
        pinned: note.pinned,
        created_at: note.created_at,
        updated_at: note.updated_at,
        doc: detail.doc,
        markdown: detail.markdown,
        attachment_ids: env.attachmentIds(note.format, doc, detail.markdown),
        change_seq: note.change_seq,
    };
}

/** 要移动的文件夹（rootId 和它下面的全部文件夹）和里面的笔记，回收站里的也算。 */
export interface FolderMovePlan {
    /** 上级排在前面，第一个是 rootId 自己 */
    folders: (Folder & { trashed: boolean })[];
    notes: { id: string; folder_id: string; trashed: boolean }[];
}

export function planFolderMove(snapshot: { folders: Folder[]; notes: Note[] }, rootId: string): FolderMovePlan {
    const root = snapshot.folders.find((folder) => folder.id === rootId);
    if (!root) return { folders: [], notes: [] };
    const folders: FolderMovePlan['folders'] = [{ ...root, trashed: false }];
    const inside = new Set([rootId]);
    // 一层一层往下找：先加进来的是上级
    for (let at = 0; at < folders.length; at++) {
        const parent = folders[at]!;
        for (const folder of snapshot.folders) {
            if (folder.parent_id !== parent.id || inside.has(folder.id)) continue;
            inside.add(folder.id);
            folders.push({ ...folder, trashed: folder.deleted_at !== null });
        }
    }
    const notes = snapshot.notes
        .filter((note) => note.folder_id !== null && inside.has(note.folder_id))
        .map((note) => ({ id: note.id, folder_id: note.folder_id!, trashed: note.deleted_at !== null }));
    return { folders, notes };
}

/** 移动用的依赖：把两个空间接到 zone-move.ts 上。每次移动（或接着做）新建一个。 */
function crossingDeps(from: ZoneSide, to: ZoneSide, env: ZoneMoveEnv): FolderMoveDeps {
    /** 文件夹的名称从开始时的快照里取：名称是明文，不进记录 */
    let snapshot: ReturnType<ZoneSide['snapshot']> | null = null;
    const names = () => (snapshot ??= from.snapshot());
    return {
        async read(id) {
            const detail = await from.read(id);
            return detail ? toMovable(detail, env) : null;
        },
        version: async (id) => (await from.read(id))?.note.change_seq ?? null,
        fetchAttachment: (id) => from.fetchAttachment(id),
        upload: to.upload,
        async create(note, folderId, id) {
            await to.createNote({
                mutation_id: env.newMutationId(),
                id,
                folder_id: folderId,
                title: note.title,
                pinned: note.pinned,
                format: note.format,
                doc: note.doc,
                markdown: note.markdown,
                excerpt: note.excerpt,
                schema_version: note.schema_version,
                attachment_ids: note.attachment_ids,
                created_at: note.created_at,
                updated_at: note.updated_at,
            });
        },
        exists: async (id) => (await to.read(id)) !== null,
        trash: (id) => to.trashNote(id),
        purge: (id) => from.purgeNote(id),
        interrupted: (error) => env.interrupted(error),
        folderName: async (id) => (await names()).folders.find((folder) => folder.id === id)?.name ?? null,
        async createFolder(folder, name, parentId) {
            await to.createFolder(folder.newId, {
                mutation_id: env.newMutationId(),
                name,
                parent_id: parentId,
                sort_key: folder.sortKey,
                created_at: folder.createdAt,
                updated_at: folder.updatedAt,
            });
        },
        trashFolder: (id) => to.trashFolder(id),
        // 删除之前重新取一次：中断期间别处放进去的东西要算上
        async tree(rootId) {
            const plan = planFolderMove(await from.snapshot(), rootId);
            return { folders: plan.folders.map((folder) => folder.id), notes: plan.notes.map((note) => note.id) };
        },
        purgeFolder: (id) => from.purgeFolder(id),
    };
}

/** 一次移动在哪个方向、记录存在哪里。 */
export interface MoveTarget {
    direction: 'in' | 'out';
    store: MoveJobStore;
}

/** 把一篇笔记从一侧移到另一侧，放在最外层。先存好记录再开始，中途关掉页面后能接着做。 */
export async function moveNoteAcross(
    from: ZoneSide,
    to: ZoneSide,
    env: ZoneMoveEnv,
    target: MoveTarget,
    id: string,
    onProgress?: (progress: MoveProgress) => void,
): Promise<MoveResult> {
    const job = noteJob(target.direction, id, env.newId(), env.now());
    await target.store.save(job);
    return runNoteJob(crossingDeps(from, to, env), job, target.store, onProgress);
}

/** 移动整个文件夹的记录：结构原样建到另一侧的最外层，排在最后；回收站里的也跟着过去。 */
export function folderJob(
    direction: 'in' | 'out',
    source: { folders: Folder[]; notes: Note[] },
    target: { folders: Folder[] },
    rootId: string,
    env: Pick<ZoneMoveEnv, 'newId' | 'now'>,
): MoveJob {
    const plan = planFolderMove(source, rootId);
    const alive = target.folders.filter((folder) => folder.deleted_at === null);
    const folders: JobFolder[] = plan.folders.map((folder, index) => ({
        id: folder.id,
        parentId: index === 0 ? null : folder.parent_id,
        newId: env.newId(),
        trashed: folder.trashed,
        // 最上面的那个排在另一侧最外层的最后；下面的保持原来的相对顺序
        sortKey: index === 0 ? sortKeyAtEnd(alive, null) : folder.sort_key,
        createdAt: folder.created_at,
        updatedAt: folder.updated_at,
        created: false,
    }));
    const notes: JobNote[] = plan.notes.map((note) => ({
        id: note.id,
        folderId: note.folder_id,
        trashed: note.trashed,
        newId: env.newId(),
        stage: 'pending',
        sourceSeq: null,
        attachments: {},
        lost: 0,
    }));
    return { v: 1, direction, kind: 'folder', rootId, folders, notes, startedAt: env.now() };
}

/** 把一个文件夹连同它下面的文件夹和笔记从一侧移到另一侧，放在最外层。 */
export async function moveFolderAcross(
    from: ZoneSide,
    to: ZoneSide,
    env: ZoneMoveEnv,
    target: MoveTarget,
    folderId: string,
    onProgress?: (done: number, total: number) => void,
): Promise<FolderMoveResult> {
    const [source, other] = await Promise.all([from.snapshot(), to.snapshot()]);
    const job = folderJob(target.direction, source, other, folderId, env);
    await target.store.save(job);
    return runFolderJob(crossingDeps(from, to, env), job, target.store, onProgress);
}

/** 接着做上次没做完的那一次移动。from、to 要按记录里的方向给。 */
export function resumeAcross(
    from: ZoneSide,
    to: ZoneSide,
    env: ZoneMoveEnv,
    store: MoveJobStore,
    job: MoveJob,
    onProgress: { note?: (progress: MoveProgress) => void; folder?: (done: number, total: number) => void } = {},
): Promise<{ note: MoveResult } | { folder: FolderMoveResult }> {
    const deps = crossingDeps(from, to, env);
    return job.kind === 'note'
        ? runNoteJob(deps, job, store, onProgress.note).then((note) => ({ note }))
        : runFolderJob(deps, job, store, onProgress.folder).then((folder) => ({ folder }));
}
