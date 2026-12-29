// 普通区的读取：文件夹树、笔记列表、单篇笔记、回收站、搜索（docs/10-api.md 第 2.4 节）。
// 写入都在 MutationService 里，这里只读。
import { AppError } from '../errors';
import { fromBase64Url, toBase64Url, utf8 } from '../infra/crypto';
import type { FolderRepository, FolderRow } from '../repositories/folder.repository';
import type {
    NoteListCursor,
    NoteListTarget,
    NoteRepository,
    NoteRow,
    TimeCursor,
} from '../repositories/note.repository';
import type { Scope } from '../repositories/sync.repository';

export interface Page<T> {
    items: T[];
    /** 不透明的游标，客户端原样传回。没有下一页时为 null */
    nextCursor: string | null;
}

export interface NoteDetail {
    note: NoteRow;
    doc: string | null;
    markdown: string;
}

/** 游标是「排序键的 JSON」再做 Base64URL。对客户端来说它是不透明的字符串。 */
const encodeCursor = (value: unknown[]): string => toBase64Url(utf8(JSON.stringify(value)));

function decodeCursor(cursor: string): unknown[] {
    try {
        const bytes = fromBase64Url(cursor);
        const parsed: unknown = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
        if (Array.isArray(parsed)) return parsed;
    } catch {
        // 落到下面统一报错
    }
    throw new AppError(400, 'invalid_request', 'Invalid cursor');
}

function parseListCursor(cursor: string | undefined): NoteListCursor | null {
    if (cursor === undefined) return null;
    const [pinned, updatedAt, id] = decodeCursor(cursor);
    if (typeof pinned !== 'number' || typeof updatedAt !== 'number' || typeof id !== 'string') {
        throw new AppError(400, 'invalid_request', 'Invalid cursor');
    }
    return { pinned, updatedAt, id };
}

function parseTimeCursor(cursor: string | undefined): TimeCursor | null {
    if (cursor === undefined) return null;
    const [at, id] = decodeCursor(cursor);
    if (typeof at !== 'number' || typeof id !== 'string') throw new AppError(400, 'invalid_request', 'Invalid cursor');
    return { at, id };
}

/** 查询多取了一行：有这一行说明还有下一页，用上一行的排序键做游标。 */
function toPage(rows: NoteRow[], limit: number, cursorOf: (last: NoteRow) => unknown[]): Page<NoteRow> {
    if (rows.length <= limit) return { items: rows, nextCursor: null };
    const items = rows.slice(0, limit);
    return { items, nextCursor: encodeCursor(cursorOf(items[items.length - 1]!)) };
}

export class LibraryService {
    constructor(
        private readonly folders: FolderRepository,
        private readonly notes: NoteRepository,
    ) {}

    /**
     * 整棵文件夹树，不含回收站里的。
     * 删除文件夹只改它自己那一行，所以这里要把「上级在回收站里」的也一并排除。
     */
    async listFolders(scope: Scope): Promise<FolderRow[]> {
        const all = await this.folders.listAll(scope);
        const byId = new Map(all.map((folder) => [folder.id, folder]));
        const alive = new Map<string, boolean>();
        const isAlive = (folder: FolderRow, depth = 0): boolean => {
            const known = alive.get(folder.id);
            if (known !== undefined) return known;
            let result = folder.deleted_at === null;
            if (result && folder.parent_id !== null) {
                const parent = byId.get(folder.parent_id);
                // 上级不存在（正在被物理删除），或者层数异常，都按不可见处理
                result = parent !== undefined && depth < 64 && isAlive(parent, depth + 1);
            }
            alive.set(folder.id, result);
            return result;
        };
        return all.filter((folder) => isAlive(folder));
    }

    /** 列出笔记的元数据。folder 是文件夹 id、'root'（根下），或者不传（全部）。 */
    async listNotes(
        scope: Scope,
        folder: string | undefined,
        cursor: string | undefined,
        limit: number,
    ): Promise<Page<NoteRow>> {
        let target: NoteListTarget;
        if (folder === undefined) target = { kind: 'all' };
        else if (folder === 'root') target = { kind: 'root' };
        else {
            const chain = await this.folders.ancestry(scope, folder);
            if (chain.length === 0 || chain.some((link) => link.deleted_at !== null)) {
                throw new AppError(404, 'not_found', 'Folder not found');
            }
            target = { kind: 'folder', folderId: folder };
        }
        const rows = await this.notes.list(scope, target, parseListCursor(cursor), limit);
        return toPage(rows, limit, (last) => [last.pinned, last.updated_at, last.id]);
    }

    /** 元数据和正文。回收站里的笔记也能打开。 */
    async getNote(scope: Scope, id: string): Promise<NoteDetail> {
        const row = await this.notes.findWithContent(scope, id);
        if (!row) throw new AppError(404, 'not_found', 'Note not found');
        const { doc, markdown, ...note } = row;
        return { note, doc, markdown: markdown ?? '' };
    }

    /**
     * 回收站：直接被删除的文件夹和笔记，最近删除的在前。
     * 文件夹一次给全（只在第一页），笔记分页。被删除的文件夹里面的内容不单独列出，恢复文件夹时它们一起回来。
     */
    async listTrash(
        scope: Scope,
        cursor: string | undefined,
        limit: number,
    ): Promise<{ folders: FolderRow[]; notes: Page<NoteRow> }> {
        const folders = cursor === undefined ? await this.folders.listTrashed(scope) : [];
        const rows = await this.notes.listTrashed(scope, parseTimeCursor(cursor), limit);
        return { folders, notes: toPage(rows, limit, (last) => [last.deleted_at ?? 0, last.id]) };
    }

    /** 搜索标题和正文。回收站里的搜不到。 */
    async search(
        scope: Scope,
        keyword: string,
        cursor: string | undefined,
        limit: number,
        bodyOnly = false,
    ): Promise<Page<NoteRow>> {
        const rows = await this.notes.search(scope, keyword, parseTimeCursor(cursor), limit, bodyOnly);
        return toPage(rows, limit, (last) => [last.updated_at, last.id]);
    }

    /** 确认条目直接在回收站里。从回收站彻底删除之前检查，防止误删还在用的条目。 */
    async requireTrashed(scope: Scope, type: 'folder' | 'note', id: string): Promise<void> {
        const row = type === 'folder' ? await this.folders.find(scope, id) : await this.notes.find(scope, id);
        // 不存在的交给后面的删除去判断（它能区分「已经删过」和「从未存在」）
        if (row && row.deleted_at === null) {
            throw new AppError(409, 'conflict', 'This item is not in the trash; delete it first');
        }
    }
}
