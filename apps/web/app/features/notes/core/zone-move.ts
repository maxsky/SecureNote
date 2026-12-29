// 普通区与私密笔记本之间的移动（docs/09-sync-protocol.md 第 9 节，docs/05-threat-model.md 第 6 节）。
//
// 两边的数据形态不同（一边明文、一边密文），所以「移动」不是改一个字段，而是：
// 在另一侧用新的 id 重建，确认成功之后，再把原来的彻底删除。不沿用原来的 id：
// 沿用的话，服务端可以把新的密文和它见过的明文标题对应起来。
//
// 顺序保证了不丢数据：任何一步失败，原来的那篇都还在；最坏的情况是两边各有一份。
//
// 中途关掉页面后能接着做（M12，D44）：开始之前把要移的条目和预先生成的新 id 写成一份记录（MoveJob），
// 每做完一步存一次。记录里只有 id、所在的文件夹、在不在回收站、做到了哪一步，没有标题、正文这些明文。
// 接着做时：转存过的附件不再传；新的那篇可能建好了还没来得及记下，按 id 查一下，有了就不再建；
// 删原来的那篇之前核对它的序号，读出来之后在别处改过就不删（两边各留一份，告诉用户）；
// 删原来的文件夹之前核对里面的东西，中断期间别处放进去了新的就不删。
//
// 这里不依赖具体的接口和加密，两个方向（移入、移出）只是传入的依赖不同（zone-sides.ts）。
import { replaceIds } from '../../backups/core/import';

/** 一篇笔记的全部内容（明文）。 */
export interface MovableNote {
    title: string;
    excerpt: string;
    format: string;
    schema_version: number;
    pinned: boolean;
    created_at: number;
    updated_at: number;
    /** 富文本笔记的 JSON（字符串）。Markdown 笔记为 null */
    doc: string | null;
    markdown: string;
    /** 正文引用的附件 */
    attachment_ids: string[];
    /** 来源一侧这篇此刻的序号：删除原来的之前再核对一次，变了说明在别处改过 */
    change_seq: number;
}

export interface ZoneMoveDeps {
    /** 从来源一侧读出这篇笔记。已经不存在时返回 null */
    read(id: string): Promise<MovableNote | null>;
    /** 来源一侧这篇此刻的序号，已经不存在时为 null。删除原来的之前核对用 */
    version(id: string): Promise<number | null>;
    /** 从来源一侧取一个附件的文件（已经解密）。文件已经不在时返回 null */
    fetchAttachment(id: string): Promise<File | null>;
    /** 把附件传到目标一侧，返回它的新 id。目标一侧不能放附件（实例没有启用附件）时为 null */
    upload: ((file: File) => Promise<{ id: string }>) | null;
    /** 在目标一侧用给定的 id 新建笔记，放在 folderId 里（null 是最外层） */
    create(note: MovableNote, folderId: string | null, id: string): Promise<void>;
    /** 目标一侧有没有这一篇：上次可能建好了，还没来得及记下就中断了 */
    exists(id: string): Promise<boolean>;
    /** 把目标一侧的这一篇放进回收站（原来就在回收站里的） */
    trash(id: string): Promise<void>;
    /**
     * 把来源一侧的那篇彻底删除。移入私密笔记本时这是「安全清除」：
     * 明文的正文和只被它引用的附件立刻删除，不进回收站。
     */
    purge(id: string): Promise<void>;
    /** 这个错误是不是「中断」（断网、私密笔记本被上锁）：停下来，记录留着，下次接着做 */
    interrupted(error: unknown): boolean;
}

export interface FolderMoveDeps extends ZoneMoveDeps {
    /** 来源一侧这个文件夹的名称，已经不存在时为 null。名称是明文，不进记录，用时再读 */
    folderName(id: string): Promise<string | null>;
    /** 在目标一侧用记录里的 id、排序键和时间新建文件夹 */
    createFolder(folder: JobFolder, name: string, parentId: string | null): Promise<void>;
    trashFolder(id: string): Promise<void>;
    /** 来源一侧这个文件夹下面现在有的文件夹和笔记（含回收站里的），删除之前核对用 */
    tree(rootId: string): Promise<{ folders: string[]; notes: string[] }>;
    /** 把来源一侧的文件夹彻底删除（里面的笔记此时都已经移走了） */
    purgeFolder(id: string): Promise<void>;
}

/**
 * 一篇笔记做到了哪一步。
 * - pending：还没建（转存过的附件记在 attachments 里）
 * - creating：新建的请求发出去了，结果不知道
 * - created：另一侧建好了，还没删原来的
 * - done：原来的删掉了（或者已经不在了）
 * - gone：开始时来源一侧就没有它了
 * - kept：读出来之后在别处改过，原来的没删，两边各一份
 * - remains：原来的没删掉（删除被拒绝），两边各一份
 * - failed：没建成（不是中断的错误），原来的原封未动
 */
export type NoteStage = 'pending' | 'creating' | 'created' | 'done' | 'gone' | 'kept' | 'remains' | 'failed';

export interface JobNote {
    id: string;
    /** 来源一侧所在的文件夹（移动整个文件夹时）。单篇移动时为 null */
    folderId: string | null;
    /** 原来在回收站里：到了另一侧也放进回收站 */
    trashed: boolean;
    newId: string;
    stage: NoteStage;
    /** 读出来时的序号 */
    sourceSeq: number | null;
    /** 已经转存的附件：原来的 id → 新的 id */
    attachments: Record<string, string>;
    /** 没能带过去的附件个数 */
    lost: number;
}

export interface JobFolder {
    id: string;
    parentId: string | null;
    newId: string;
    trashed: boolean;
    /** 在另一侧的排序键：最上面那个排在另一侧最外层的最后，下面的保持原来的 */
    sortKey: string;
    createdAt: number;
    updatedAt: number;
    created: boolean;
}

export interface MoveJob {
    v: 1;
    /** in：移入私密笔记本。out：移出到普通区 */
    direction: 'in' | 'out';
    kind: 'note' | 'folder';
    /** 移的那一篇，或者最上面的那个文件夹 */
    rootId: string;
    /** 上级排在前面，第一个是 rootId。单篇移动时为空 */
    folders: JobFolder[];
    notes: JobNote[];
    startedAt: number;
}

/** 记录存在哪里（zone-move-job.ts）。存不进去时抛错，这次移动就不开始 */
export interface MoveJobStore {
    save(job: MoveJob): Promise<void>;
    clear(): Promise<void>;
}

export type MoveStage = 'reading' | 'attachments' | 'creating' | 'purging';

export interface MoveProgress {
    stage: MoveStage;
    done: number;
    total: number;
}

export interface MoveResult {
    /** 目标一侧新笔记的 id */
    id: string;
    /** 没能带过去的附件个数（文件已经不在，或者目标一侧不能放附件）。它们在正文里显示为占位 */
    lostAttachments: number;
    /**
     * 新的那篇已经建好，但原来的没能删掉：现在两边各有一份。
     * 移入私密笔记本时这意味着明文还在，要让用户知道并重试删除。
     */
    sourceRemains: boolean;
    /** 中断之后接着做时发现原来的那篇在别处改过：没删，两边各一份 */
    changedElsewhere: boolean;
}

export interface FolderMoveResult {
    moved: number;
    lostAttachments: number;
    /** 没能移过去的笔记的 id。它们还在原来的地方 */
    failed: string[];
    /** 中断之后接着做时发现在别处改过、原来的没删的笔记篇数 */
    changedElsewhere: number;
    /** 有笔记没移走、有原件没删掉，或者原来的文件夹里多了东西：来源一侧的文件夹留着 */
    sourceRemains: boolean;
}

/** 来源一侧已经没有这篇笔记了。 */
export class MoveSourceGoneError extends Error {
    constructor() {
        super('The note to move no longer exists');
        this.name = 'MoveSourceGoneError';
    }
}

/** 断网或者私密笔记本被上锁，停下来了。记录还在，下次解锁后可以接着做。 */
export class MoveInterruptedError extends Error {
    constructor(readonly reason: unknown) {
        super('The move was interrupted; it can be continued later');
        this.name = 'MoveInterruptedError';
    }
}

/** 一篇笔记的这一步结束了（不再需要做什么）。 */
const SETTLED: ReadonlySet<NoteStage> = new Set(['done', 'gone', 'kept', 'remains', 'failed']);

/** 还没做完的有几篇。 */
export const notesLeft = (job: MoveJob): number => job.notes.filter((note) => !SETTLED.has(note.stage)).length;

/**
 * 把一篇笔记往前推，直到这一篇结束。中断的错误原样抛出（记录留在中断前的那一步）；
 * 别的错误：还没建成的记成 failed 并抛出，删原来的时候出的记成 remains。
 */
async function advance(
    deps: ZoneMoveDeps,
    record: JobNote,
    folderId: string | null,
    save: () => Promise<void>,
    onProgress?: (progress: MoveProgress) => void,
): Promise<void> {
    if (record.stage === 'creating') {
        // 上次发出了新建，不知道到没到：有了就当建好了，没有就从头来（转存过的附件照样用）
        try {
            record.stage = (await deps.exists(record.newId)) ? 'created' : 'pending';
        } catch (error) {
            const stop = interruption(deps, error);
            if (stop) throw stop;
            record.stage = 'failed';
            await save();
            throw error;
        }
        await save();
    }

    if (record.stage === 'pending') {
        try {
            onProgress?.({ stage: 'reading', done: 0, total: 1 });
            const source = await deps.read(record.id);
            if (!source) {
                record.stage = 'gone';
                await save();
                return;
            }
            record.sourceSeq = source.change_seq;

            // ---- 附件：逐个取出来、传到另一侧，记下新旧 id 的对应。传过的不再传
            const wanted = [...new Set(source.attachment_ids)];
            let lost = 0;
            onProgress?.({ stage: 'attachments', done: 0, total: wanted.length });
            for (const [index, attachmentId] of wanted.entries()) {
                if (record.attachments[attachmentId] === undefined) {
                    const file = deps.upload ? await deps.fetchAttachment(attachmentId) : null;
                    if (file && deps.upload) {
                        record.attachments[attachmentId] = (await deps.upload(file)).id;
                        await save();
                    } else {
                        lost++;
                    }
                }
                onProgress?.({ stage: 'attachments', done: index + 1, total: wanted.length });
            }
            record.lost = lost;

            // ---- 在目标一侧新建。正文里的附件 id 换成新的；没带过去的不声明引用
            onProgress?.({ stage: 'creating', done: 0, total: 1 });
            record.stage = 'creating';
            await save();
            const ids = new Map(Object.entries(record.attachments));
            await deps.create(
                {
                    ...source,
                    doc: source.doc === null ? null : replaceIds(source.doc, ids),
                    markdown: replaceIds(source.markdown, ids),
                    attachment_ids: wanted.flatMap((attachmentId) => ids.get(attachmentId) ?? []),
                },
                folderId,
                record.newId,
            );
            record.stage = 'created';
            await save();
        } catch (error) {
            const stop = interruption(deps, error);
            if (stop) throw stop;
            // 新建可能其实成功了（响应出错）：查一下，有了就接着往下走，没有才算没移过去
            if (record.stage === 'creating' && (await deps.exists(record.newId).catch(() => false))) {
                record.stage = 'created';
            } else {
                record.stage = 'failed';
                await save();
                throw error;
            }
        }
    }

    if (record.stage === 'created') {
        onProgress?.({ stage: 'purging', done: 0, total: 1 });
        try {
            // 原来在回收站里的，到了这一侧也在回收站里。放不进去不算移动失败：它只是多露了一会儿面
            if (record.trashed) await deps.trash(record.newId).catch(rethrowInterruption(deps));
            // ---- 删除原来的之前核对：读出来之后在别处改过，就不删，两边各留一份
            const now = await deps.version(record.id);
            if (now === null) {
                record.stage = 'done';
            } else if (record.sourceSeq !== null && now !== record.sourceSeq) {
                record.stage = 'kept';
            } else {
                await deps.purge(record.id);
                record.stage = 'done';
            }
        } catch (error) {
            const stop = interruption(deps, error);
            if (stop) throw stop;
            record.stage = 'remains';
        }
        await save();
    }
}

/** 中断的错误包成 MoveInterruptedError（已经包过的原样返回），别的返回 null */
function interruption(deps: ZoneMoveDeps, error: unknown): MoveInterruptedError | null {
    if (error instanceof MoveInterruptedError) return error;
    return deps.interrupted(error) ? new MoveInterruptedError(error) : null;
}

/** 给「失败了也不要紧」的那几步用：中断照样往外抛，别的错误吞掉 */
const rethrowInterruption =
    (deps: ZoneMoveDeps) =>
    (error: unknown): void => {
        const stop = interruption(deps, error);
        if (stop) throw stop;
    };

/** 新建一份移动一篇笔记的记录（还没存）。 */
export function noteJob(direction: 'in' | 'out', id: string, newId: string, now: number): MoveJob {
    return {
        v: 1,
        direction,
        kind: 'note',
        rootId: id,
        folders: [],
        notes: [
            {
                id,
                folderId: null,
                trashed: false,
                newId,
                stage: 'pending',
                sourceSeq: null,
                attachments: {},
                lost: 0,
            },
        ],
        startedAt: now,
    };
}

/**
 * 移动一篇笔记，或者接着做上次没做完的那一篇。在目标一侧建好之前出的任何错都原样抛出，此时来源一侧原封未动；
 * 中断时抛出 MoveInterruptedError，记录留着。结束（成功或失败）时删掉记录。
 */
export async function runNoteJob(
    deps: ZoneMoveDeps,
    job: MoveJob,
    store: MoveJobStore,
    onProgress?: (progress: MoveProgress) => void,
): Promise<MoveResult> {
    const record = job.notes[0]!;
    const save = () => store.save(job);
    try {
        await advance(deps, record, null, save, onProgress);
    } catch (error) {
        if (error instanceof MoveInterruptedError) throw error;
        await store.clear().catch(() => undefined);
        throw error;
    }
    await store.clear().catch(() => undefined);
    if (record.stage === 'gone') throw new MoveSourceGoneError();
    return {
        id: record.newId,
        lostAttachments: record.lost,
        sourceRemains: record.stage === 'remains' || record.stage === 'kept',
        changedElsewhere: record.stage === 'kept',
    };
}

/**
 * 移动整个文件夹，或者接着做上次没做完的：先在目标一侧把文件夹结构建出来，再逐篇移动笔记，
 * 把原来在回收站里的文件夹放进回收站，最后删除来源一侧的文件夹。
 * 有笔记没移过去、原件没删掉，或者文件夹里多了记录里没有的东西时不删文件夹。
 * 中断时抛出 MoveInterruptedError，记录留着；结束时删掉记录。
 */
export async function runFolderJob(
    deps: FolderMoveDeps,
    job: MoveJob,
    store: MoveJobStore,
    onProgress?: (done: number, total: number) => void,
): Promise<FolderMoveResult> {
    const save = () => store.save(job);
    const result: FolderMoveResult = {
        moved: 0,
        lostAttachments: 0,
        failed: [],
        changedElsewhere: 0,
        sourceRemains: false,
    };
    const root = job.folders[0];
    if (!root) {
        await store.clear().catch(() => undefined);
        return result;
    }

    const interruptible = async <T>(work: () => Promise<T>): Promise<T> => {
        try {
            return await work();
        } catch (error) {
            throw interruption(deps, error) ?? error;
        }
    };

    // ---- 文件夹结构。来源一侧已经没有的（中断期间在别处删了）不建，里面的笔记放到最上面那个里
    const targets = new Map<string, string>();
    for (const folder of job.folders) {
        const parent = folder.parentId === null ? null : (targets.get(folder.parentId) ?? root.newId);
        if (!folder.created) {
            const name = await interruptible(() => deps.folderName(folder.id));
            if (name === null && folder.id !== root.id) continue;
            await interruptible(() => deps.createFolder(folder, name ?? '', folder.id === root.id ? null : parent));
            folder.created = true;
            await save();
        }
        targets.set(folder.id, folder.newId);
    }

    // ---- 逐篇移动笔记
    const total = job.notes.length;
    let done = job.notes.filter((note) => SETTLED.has(note.stage)).length;
    onProgress?.(done, total);
    for (const record of job.notes) {
        if (!SETTLED.has(record.stage)) {
            const folderId = record.folderId === null ? null : (targets.get(record.folderId) ?? root.newId);
            try {
                await advance(deps, record, folderId, save);
            } catch (error) {
                if (error instanceof MoveInterruptedError) throw error;
                // 其它错误：这一篇记成 failed（advance 已经记了），接着移别的
            }
            done++;
            onProgress?.(done, total);
        }
    }
    for (const record of job.notes) {
        if (record.stage === 'done' || record.stage === 'kept' || record.stage === 'remains') {
            result.moved++;
            result.lostAttachments += record.lost;
        }
        if (record.stage === 'failed' || !SETTLED.has(record.stage)) result.failed.push(record.id);
        if (record.stage === 'kept') result.changedElsewhere++;
        if (record.stage === 'kept' || record.stage === 'remains') result.sourceRemains = true;
    }

    // ---- 原来在回收站里的文件夹：里面的笔记都放好之后，再把它放进这一侧的回收站
    for (const folder of job.folders) {
        if (folder.trashed && folder.created) {
            await deps.trashFolder(folder.newId).catch(rethrowInterruption(deps));
        }
    }

    // ---- 最后删除原来的文件夹：笔记都移走了（每一篇都是 done 或 gone），里面也没有记录之外的东西
    const allMoved = job.notes.every((note) => note.stage === 'done' || note.stage === 'gone');
    if (!allMoved) {
        result.sourceRemains = true;
    } else {
        try {
            const tree = await deps.tree(root.id);
            const known = new Set([...job.folders.map((folder) => folder.id), ...job.notes.map((note) => note.id)]);
            const extra = [...tree.folders, ...tree.notes].some((id) => !known.has(id));
            if (extra) result.sourceRemains = true;
            else await deps.purgeFolder(root.id);
        } catch (error) {
            const stop = interruption(deps, error);
            if (stop) throw stop;
            result.sourceRemains = true;
        }
    }
    await store.clear().catch(() => undefined);
    return result;
}
