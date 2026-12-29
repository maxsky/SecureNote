// 把同步引擎接到一个空间的状态上：拉下来的变更合并进文件夹和笔记的状态，再通知正在编辑的界面。
//
// 一个空间一个引擎（见 space.ts），整个应用期间都在：从主界面去回收站、设置页再回来，不用重新载入。
import type { SyncHead } from '@securenote/api-contract';
import type { FoldersStore } from '../../folders/core/folders.store';
import { useInstanceStore } from '../../shell/core/instance.store';
import type { MetaCache } from './meta-cache';
import { type NoteChangeListener, NoteSync } from './note-sync';
import type { NotesGateway } from './notes.gateway';
import type { NotesStore } from './notes.store';

export interface LibrarySync {
    /** 这个空间的同步引擎。第一次用到时创建 */
    engine(): NoteSync;
    /** 订阅笔记的远端变化。返回取消订阅的函数 */
    onRemoteNoteChange(listener: NoteChangeListener): () => void;
}

export interface LibrarySyncOptions {
    gateway: Pick<NotesGateway, 'syncHead' | 'syncChanges'>;
    /** 元数据在本机的存放。不落盘的空间给一个什么都不存的 */
    cache: MetaCache;
    /** 探测结果里属于这个空间的序号。不给时是普通流 */
    seqOf?: (head: SyncHead) => number | null;
    useNotes(): Pick<NotesStore, 'replaceAll' | 'setReady' | 'applyChanges'>;
    useFolders(): Pick<FoldersStore, 'byId' | 'loaded' | 'load' | 'upsert' | 'remove'>;
}

export function createLibrarySync(options: LibrarySyncOptions): LibrarySync {
    const listeners = new Set<NoteChangeListener>();
    let engine: NoteSync | null = null;

    function create(): NoteSync {
        const instance = useInstanceStore();
        const folders = options.useFolders();
        const notes = options.useNotes();
        return new NoteSync(
            options.gateway,
            options.cache,
            {
                instanceId: () => instance.meta?.instance_id ?? null,
                replaceNotes: (items) => notes.replaceAll(items),
                setReady: (ready) => notes.setReady(ready),
                reloadFolders: () => folders.load(),
                apply(changes) {
                    // 一个文件夹从回收站里被恢复时，变更里只有它自己那一行，它下面的文件夹要重新读取才知道
                    const revived = changes.folders.some(
                        (item) => item.deleted_at === null && !folders.byId.has(item.id),
                    );
                    for (const folder of changes.folders) folders.upsert(folder);
                    const purged: string[] = [];
                    for (const gone of changes.deleted) {
                        if (gone.type === 'folder') folders.remove(gone.id);
                        else if (gone.type === 'note') purged.push(gone.id);
                    }
                    notes.applyChanges(changes.notes, purged);
                    for (const note of changes.notes) {
                        for (const listener of listeners) listener({ type: 'changed', note });
                    }
                    for (const id of purged) for (const listener of listeners) listener({ type: 'purged', id });
                    if (revived && folders.loaded) void folders.load().catch(() => undefined);
                },
            },
            options.seqOf,
        );
    }

    return {
        engine: () => (engine ??= create()),
        onRemoteNoteChange(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}
