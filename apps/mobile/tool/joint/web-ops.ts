// 双端联合测试里 Web 一侧的各项操作（docs/17-testing.md、D44）。都调 Web 自己的代码：store 的增改删、拉取（library-sync）、
// 保存正文（NoteSession）、冲突和「笔记已被彻底删除」时的处理（note-conflict.ts，和编辑页同一份）、私密笔记本的创建和解锁
// （vault.store，Argon2id 走 Web 的 Worker 文件）。用的是 Web 的会话（cookie）。
// 只能在 installWebEnvironment（web-env.ts）之后导入。
import type { Folder, Note } from '@securenote/api-contract';
import { deriveLoginAuth, type KdfParams } from '@securenote/crypto';
import { authGateway } from '../../../web/app/features/auth/core/auth.gateway';
import { loginWithPassword } from '../../../web/app/features/auth/core/auth.service';
import { planMoveInto } from '../../../web/app/features/folders/core/folder-tree';
import { useFoldersStore } from '../../../web/app/features/folders/core/folders.store';
import { createLibrarySync, type LibrarySync } from '../../../web/app/features/notes/core/library-sync';
import type { MetaCache } from '../../../web/app/features/notes/core/meta-cache';
import {
    adoptServerVersion,
    type ConflictChoice,
    copyStamp,
    createNoteCopy,
    type NoteConflictDeps,
    overwriteConflict,
} from '../../../web/app/features/notes/core/note-conflict';
import { type DraftStore, type NoteDocument, NoteSession } from '../../../web/app/features/notes/core/note-session';
import { NoteTitle } from '../../../web/app/features/notes/core/note-title';
import { type NotesGateway, notesGateway, type TrashItemType } from '../../../web/app/features/notes/core/notes.gateway';
import { useNotesStore } from '../../../web/app/features/notes/core/notes.store';
import { LIBRARY_TEXT } from '../../../web/app/features/notes/core/texts';
import { isApiError } from '../../../web/app/features/shell/core/api';
import { useInstanceStore } from '../../../web/app/features/shell/core/instance.store';
import {
    useVaultFoldersStore,
    useVaultNotesStore,
    vaultNotesGateway,
    vaultSpace,
} from '../../../web/app/features/vault/core/vault-space';
import { useVaultStore } from '../../../web/app/features/vault/core/vault.store';
import { newMutationId, uuidv7 } from '../../../web/app/utils/helper/id';
import { TEST_PASSWORD } from '../test-password';

export type SpaceId = 'normal' | 'vault';

/** 失败的原因：接口的错误码；程序自己出错时是 internal */
export const errorCode = (error: unknown): string => (isApiError(error) ? error.code : 'internal');

type NotesStore = ReturnType<typeof useNotesStore>;
type FoldersStore = ReturnType<typeof useFoldersStore>;

interface Space {
    gateway: NotesGateway;
    sync: LibrarySync;
    notes(): NotesStore;
    folders(): FoldersStore;
}

/** 普通区的元数据在浏览器里还存一份在 IndexedDB 里，下次打开先用它；这里每次都从服务端拉 */
const memoryCache: MetaCache = {
    load: async () => ({ state: null, notes: [] }),
    apply: async () => undefined,
    clear: async () => undefined,
};

/** 草稿是浏览器里留给下次打开时恢复用的；这里的保存要么成功、要么报出来，用不着 */
const noDrafts: DraftStore = { get: async () => null, set: async () => undefined, remove: async () => undefined };

const spaces: Record<SpaceId, Space> = {
    normal: {
        gateway: notesGateway,
        sync: createLibrarySync({
            gateway: notesGateway,
            cache: memoryCache,
            useNotes: () => useNotesStore(),
            useFolders: () => useFoldersStore(),
        }),
        notes: () => useNotesStore(),
        folders: () => useFoldersStore(),
    },
    vault: {
        gateway: vaultNotesGateway,
        sync: vaultSpace.sync,
        // 两个空间的 store 由同一个工厂建出来，只是 id 不同
        notes: () => useVaultNotesStore() as unknown as NotesStore,
        folders: () => useVaultFoldersStore() as unknown as FoldersStore,
    },
};

/** 打开着的笔记：Web 的编辑页以打开时的正文版本为基准保存 */
interface Opened {
    note: Note;
    version: number;
}

export type EditResult =
    | { outcome: 'saved'; contentVersion: number }
    | { outcome: 'conflict'; resolved: ConflictChoice; copyId?: string }
    | { outcome: 'gone'; copyId?: string }
    | { outcome: 'rejected'; code: string };

export interface WebSnapshot {
    folders: Record<string, { name: string; parent_id: string | null; trashed: boolean }>;
    notes: Record<
        string,
        {
            title: string;
            folder_id: string | null;
            pinned: boolean;
            trashed: boolean;
            content_version: number;
            markdown: string | null;
        }
    >;
}

export class WebSide {
    private readonly opened = new Map<string, Opened>();

    async login(): Promise<{ instanceId: string }> {
        await loginWithPassword(
            { gateway: authGateway, deriveLoginAuth: (password, salt, kdf) => deriveLoginAuth(password, salt, kdf) },
            { password: TEST_PASSWORD, deviceName: 'joint test (web)' },
        );
        const meta = await useInstanceStore().load();
        return { instanceId: meta.instance_id! };
    }

    /** 建私密笔记本（先再次验证主密码，和设置页一样），之后处于解锁态。实例上已经有的（上一次跑留下的）先重建清空 */
    async vaultCreate(password: string): Promise<void> {
        const params = await authGateway.getParams();
        await authGateway.reauth(await deriveLoginAuth(TEST_PASSWORD, params.salt, params.kdf as KdfParams));
        const vault = useVaultStore();
        await vault.refresh();
        if (vault.phase !== 'absent') await vault.reset();
        await vault.commitCreation(await vault.prepareCreation(password));
    }

    async vaultUnlock(password: string): Promise<void> {
        const vault = useVaultStore();
        await vault.refresh();
        if (vault.phase !== 'unlocked') await vault.unlockWithPassword(password);
    }

    async vaultLock(): Promise<void> {
        await useVaultStore().lock();
    }

    /**
     * 和页面上的定期探测一样：序号变了就拉取。打开着的笔记（这里的保存都是当场做完的，没有没保存的改动）
     * 跟着换成新的版本，和编辑页一样（useNoteEditorPane 的 onRemoteNoteChange）；被彻底删除的不再算打开着
     */
    async pull(space: SpaceId): Promise<void> {
        const engine = spaces[space].sync.engine();
        await engine.start();
        await engine.poll();
        for (const [key, opened] of this.opened) {
            if (!key.startsWith(`${space}:`)) continue;
            const current = spaces[space].notes().find(opened.note.id);
            if (!current) this.opened.delete(key);
            else this.opened.set(key, { note: current, version: current.content_version });
        }
    }

    async createFolder(space: SpaceId, name: string, parentId: string | null): Promise<{ id: string }> {
        return { id: (await spaces[space].folders().create(name, parentId)).id };
    }

    async renameFolder(space: SpaceId, id: string, name: string): Promise<void> {
        await spaces[space].folders().rename(id, name);
    }

    /** 和文件夹页的「移动到」一样：先在本地检查不会成环、不会太深，排在新上级的最后 */
    async moveFolder(space: SpaceId, id: string, parentId: string | null): Promise<{ adjusted?: boolean; refused?: string }> {
        const store = spaces[space].folders();
        const plan = planMoveInto(store.folders as readonly Folder[], id, parentId);
        if (!plan.ok) return { refused: plan.reason };
        return { adjusted: (await store.move(id, plan.parentId, plan.sortKey)).adjusted };
    }

    async trashFolder(space: SpaceId, id: string): Promise<void> {
        await spaces[space].folders().trash(id);
    }

    /** 新建一篇 Markdown 笔记，再像在编辑页里一样填标题、写正文 */
    async createNote(space: SpaceId, folderId: string | null, title: string, markdown: string): Promise<{ id: string }> {
        const store = spaces[space].notes();
        // Markdown 笔记没有 schema 版本的问题，固定为 0（服务端只认 0，docs/13-editor-spec.md）。
        // 和编辑页一样：点「新建」只在本机准备，有了输入才在服务端建（docs/14-web-client.md 第 5.2 节）
        const prepared = store.prepare('markdown', 0, folderId);
        const note = (await store.materialize(prepared.id)) ?? prepared;
        if (title) await store.patch(note.id, { title });
        if (markdown) {
            const saved = await this.editContent(space, note.id, markdown, 'overwrite');
            if (saved.outcome !== 'saved') throw new Error(`saving the new note failed: ${JSON.stringify(saved)}`);
        }
        return { id: note.id };
    }

    /** 打开一篇笔记：记下这时的正文版本，之后的修改以它为基准（这期间别处改了的，保存时就是冲突） */
    async open(space: SpaceId, id: string): Promise<{ contentVersion: number; markdown: string | null }> {
        const detail = await spaces[space].gateway.get(id);
        this.opened.set(`${space}:${id}`, { note: detail.note, version: detail.note.content_version });
        return { contentVersion: detail.note.content_version, markdown: detail.markdown };
    }

    /**
     * 在打开着的这篇里改正文并保存（没打开过的先打开）。冲突时按 choice 处理，和编辑页的三选一一样；
     * 笔记已被彻底删除时和编辑页一样把内容另存为新笔记
     */
    async editContent(space: SpaceId, id: string, markdown: string, choice: ConflictChoice): Promise<EditResult> {
        const target = spaces[space];
        const key = `${space}:${id}`;
        if (!this.opened.has(key)) await this.open(space, id);
        const opened = this.opened.get(key)!;
        const document: NoteDocument = {
            format: 'markdown',
            doc: null,
            markdown,
            excerpt: markdown.slice(0, 200),
            schemaVersion: 0,
        };
        let result: EditResult = { outcome: 'rejected', code: 'not_saved' };
        let latest: Note | null = null;
        const session = new NoteSession(id, opened.version, {
            gateway: target.gateway,
            drafts: noDrafts,
            read: () => document,
            now: () => Date.now(),
            newMutationId,
            maxIntervalMs: () => 30_000,
            writesPaused: () => null,
            onState: () => undefined,
            onSaved: ({ contentVersion }) => {
                opened.version = contentVersion;
                result = { outcome: 'saved', contentVersion };
            },
            onConflict: (current) => {
                latest = current;
                result = { outcome: 'conflict', resolved: choice };
            },
            onGone: () => {
                result = { outcome: 'gone' };
            },
            onRejected: (error) => {
                result = { outcome: 'rejected', code: isApiError(error) ? error.code : String(error) };
            },
        });
        const deps: NoteConflictDeps = {
            gateway: target.gateway,
            session,
            note: () => opened.note,
            title: () => opened.note.title,
            readDocument: async () => document,
            newMutationId,
            newId: uuidv7,
            untitled: LIBRARY_TEXT.notes.untitled,
        };
        try {
            session.markDirty();
            await session.flush();
            const first = result as EditResult;
            if (first.outcome === 'conflict') {
                if (choice === 'overwrite') {
                    await overwriteConflict(deps, latest);
                    return { outcome: 'conflict', resolved: 'overwrite' };
                }
                let copyId: string | undefined;
                if (choice === 'copy') {
                    const suffix = LIBRARY_TEXT.editor.conflict.copySuffix(copyStamp(Date.now()));
                    copyId = (await createNoteCopy(deps, suffix))?.id;
                }
                const detail = await adoptServerVersion(deps);
                if (detail) opened.version = detail.note.content_version;
                return { outcome: 'conflict', resolved: choice, ...(copyId ? { copyId } : {}) };
            }
            if (first.outcome === 'gone') {
                // 编辑页的 saveAsNewNote：原笔记没了，把内容另存为一篇新笔记
                const copy = await createNoteCopy(deps, '');
                await session.adopt(opened.version);
                this.opened.delete(key);
                return { outcome: 'gone', ...(copy ? { copyId: copy.id } : {}) };
            }
            return first;
        } finally {
            await session.dispose();
        }
    }

    /**
     * 和编辑页一样改标题（note-title.ts）：在标题框里输入、存上；存的途中拉到的行（私密笔记本存之前先拉一次）照编辑页的
     * 监听处理。存完之后标题框必须还是刚输入的：2026-12-06 查出拉到的回声把它写回了旧标题，用户接着输入就把服务端的
     * 标题存成残缺的（D44）
     */
    async setTitle(space: SpaceId, id: string, title: string): Promise<void> {
        const target = spaces[space];
        const key = `${space}:${id}`;
        let current: Note = this.opened.get(key)?.note ?? target.notes().find(id) ?? (await target.gateway.get(id)).note;
        let box = current.title;
        let failure: unknown = null;
        const titles = new NoteTitle({
            note: () => current,
            read: () => box,
            write: (value) => {
                box = value;
            },
            save: async (noteId, value) => (await target.notes().patch(noteId, { title: value })).note,
            saved: (result) => {
                current = { ...current, ...result };
            },
            failed: (error) => {
                failure = error;
            },
        });
        const stop = target.sync.onRemoteNoteChange((event) => {
            if (event.type !== 'changed' || !titles.isNewer(event.note)) return;
            current = { ...current, ...event.note };
            titles.takeRemote(event.note);
        });
        try {
            titles.input(title);
            await titles.flush();
        } finally {
            stop();
        }
        if (failure) throw failure;
        if (box !== title) throw new Error(`the title box went back to ${JSON.stringify(box)} after saving ${JSON.stringify(title)}`);
        const opened = this.opened.get(key);
        if (opened) opened.note = { ...opened.note, title };
    }

    async moveNote(space: SpaceId, id: string, folderId: string | null): Promise<{ adjusted: boolean }> {
        return { adjusted: (await spaces[space].notes().patch(id, { folder_id: folderId })).adjusted };
    }

    async pinNote(space: SpaceId, id: string, pinned: boolean): Promise<void> {
        await spaces[space].notes().patch(id, { pinned });
    }

    async trashNote(space: SpaceId, id: string): Promise<void> {
        await spaces[space].notes().trash(id);
    }

    async restore(space: SpaceId, type: TrashItemType, id: string): Promise<{ adjusted: boolean }> {
        return { adjusted: (await spaces[space].gateway.restore(type, id)).adjusted };
    }

    /** 彻底删除。文件夹里东西多时服务端分批删，和回收站页一样一直删到完 */
    async purge(space: SpaceId, type: TrashItemType, id: string): Promise<void> {
        for (let round = 0; round < 100; round++) {
            if (!(await spaces[space].gateway.purge(type, id)).has_more) return;
        }
        throw new Error('purge did not finish');
    }

    /** Web 一侧看到的全部内容：从头拉一遍元数据（私密笔记本的已经解密），每篇的正文逐个读 */
    async snapshot(space: SpaceId): Promise<WebSnapshot> {
        const gateway = spaces[space].gateway;
        const folders = new Map<string, Folder>();
        const notes = new Map<string, Note>();
        let cursor = 0;
        for (let page = 0; page < 1000; page++) {
            const changes = await gateway.syncChanges(cursor);
            for (const folder of changes.folders) folders.set(folder.id, folder);
            for (const note of changes.notes) notes.set(note.id, note);
            for (const gone of changes.deleted) (gone.type === 'folder' ? folders : notes).delete(gone.id);
            cursor = changes.next_cursor;
            if (!changes.has_more) break;
        }
        const snapshot: WebSnapshot = { folders: {}, notes: {} };
        for (const [id, folder] of folders) {
            snapshot.folders[id] = { name: folder.name, parent_id: folder.parent_id, trashed: folder.deleted_at !== null };
        }
        for (const [id, note] of notes) {
            const detail = await gateway.get(id);
            snapshot.notes[id] = {
                title: note.title,
                folder_id: note.folder_id,
                pinned: note.pinned,
                trashed: note.deleted_at !== null,
                content_version: detail.note.content_version,
                markdown: detail.markdown,
            };
        }
        return snapshot;
    }
}
