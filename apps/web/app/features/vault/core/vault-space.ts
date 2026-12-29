// 私密笔记本这个空间（见 notes/core/space.ts）。
//
// 和普通区的区别全在这个文件里：
//   - 数据源是加密的那一份（vault-library.ts），只在解锁期间存在；上着锁时任何读写都按「未解锁」失败
//   - 元数据只在内存里，不进 IndexedDB 的元数据缓存
//   - 草稿加密之后才写进 IndexedDB（vault-drafts.ts）
//   - 界面状态（展开了哪些文件夹等）只记到上锁为止，不往 localStorage 里写
//   - 路由是 /vault 下面的那几个，首页在笔记首页下面（移动端导航栏的返回回到那里）；搜索的关键词只在内存里，不出现在地址里
//   - 不能分享；附件在浏览器里加密之后才上传，显示的是解密后的 Blob URL（useVaultAttachments.ts）；
//     外部媒体的策略用偏好里私密笔记本的那一项
//   - 可以把笔记和文件夹移出到普通区（vault-zone-side.ts）
import { ref, type Ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import type { FoldersGateway } from '../../folders/core/folders.gateway';
import { defineFoldersStore } from '../../folders/core/folders.store';
import { createLibrarySync } from '../../notes/core/library-sync';
import { defineLibraryStore } from '../../notes/core/library.store';
import type { MetaCache } from '../../notes/core/meta-cache';
import type { NotesGateway } from '../../notes/core/notes.gateway';
import { defineNotesStore } from '../../notes/core/notes.store';
import type { LibrarySpace } from '../../notes/core/space';
import { ApiError } from '../../shell/core/api';
import { ROUTE } from '../../shell/core/navigation';
import { VAULT_TEXT } from './texts';
import { useVaultAttachments } from './useVaultAttachments';
import { createVaultDrafts, vaultDraftTable } from './vault-drafts';
import type { VaultLibrary } from './vault-library';
import { vaultOpenNotes } from './vault-session-end';

// ---------------------------------------------------------------- 此刻的数据源

let library: VaultLibrary | null = null;

/** 此刻的数据源。上着锁时为 null。 */
export const currentVaultLibrary = (): VaultLibrary | null => library;

/** 解锁之后放进来，上锁时拿走。只由 vault.store.ts 调用。 */
export function setVaultLibrary(next: VaultLibrary | null): void {
    library = next;
}

function unlocked(): VaultLibrary {
    // 这不是服务端返回的错误，所以不经过接口错误的统一处理：本机已经是上锁状态了
    if (!library) throw new ApiError('vault_locked', 423, 'The vault is locked');
    return library;
}

/**
 * 私密笔记的标题和摘要加密在同一段密文里：存正文（摘要跟着变）、改标题时，另一样要用此刻的值一起重新加密。
 * 先拉一次（和定期探测一样，序号没变时只多一次探测请求），免得用旧的标题或摘要盖掉别的设备刚改的
 * （D44，M12 阶段 2 的双端联合测试发现的）
 */
async function refreshBeforeMetaWrite(): Promise<void> {
    await vaultSpace.sync.engine().poll();
}

/** 笔记的数据源：转给此刻的那一份。空间和状态在整个应用期间只创建一次，而数据源每次解锁都是新的。 */
export const vaultNotesGateway: NotesGateway = {
    searchBody: async (keyword, cursor, limit) => unlocked().notes.searchBody(keyword, cursor, limit),
    get: async (id) => unlocked().notes.get(id),
    create: async (body) => unlocked().notes.create(body),
    patch: async (id, body) => {
        if (body.title !== undefined) await refreshBeforeMetaWrite();
        return unlocked().notes.patch(id, body);
    },
    saveContent: async (id, body) => {
        await refreshBeforeMetaWrite();
        return unlocked().notes.saveContent(id, body);
    },
    trash: async (id) => unlocked().notes.trash(id),
    listTrash: async (cursor, limit) => unlocked().notes.listTrash(cursor, limit),
    restore: async (type, id) => unlocked().notes.restore(type, id),
    purge: async (type, id) => unlocked().notes.purge(type, id),
    syncHead: async () => unlocked().notes.syncHead(),
    syncChanges: async (cursor) => unlocked().notes.syncChanges(cursor),
};

export const vaultFoldersGateway: FoldersGateway = {
    list: async () => unlocked().folderTree.list(),
    put: async (id, body) => unlocked().folderTree.put(id, body),
    trash: async (id) => unlocked().folderTree.trash(id),
};

// ---------------------------------------------------------------- 状态

export const useVaultFoldersStore = defineFoldersStore('vault-folders', vaultFoldersGateway);
export const useVaultNotesStore = defineNotesStore('vault-notes', {
    gateway: vaultNotesGateway,
    useFolders: () => useVaultFoldersStore(),
});
export const useVaultLibraryStore = defineLibraryStore('vault-library');

/** 元数据不落盘：「缓存」永远是空的。同步引擎要求全部重来时，把内存里的那一份也清掉 */
const memoryOnly: MetaCache = {
    load: async () => ({ state: null, notes: [] }),
    apply: async () => undefined,
    clear: async () => library?.clear(),
};

/** 界面状态只记在内存里，上锁时忘掉 */
const remembered = new Map<string, Ref<unknown>>();
/** 正在看的搜索结果的关键词。同样只在内存里 */
const searchKeyword = ref<string | null>(null);

export function forgetVaultUiState(): void {
    remembered.clear();
    searchKeyword.value = null;
}

// ---------------------------------------------------------------- 空间

/**
 * 私密笔记本在哪一页下面：移动端从笔记首页「文件夹」那一组最后的入口进来（D53），
 * 它的首页、解锁界面和创建向导，导航栏上的「返回」都回到笔记首页
 */
export const vaultParent: RouteLocationRaw = { name: ROUTE.home };

export const vaultSpace: LibrarySpace = {
    id: 'vault',
    routes: {
        home: ROUTE.vault,
        // 私密笔记本里不放「最新」，只按文件夹看（2026-12-29 定的）
        recent: null,
        folder: ROUTE.vaultFolder,
        note: ROUTE.vaultNote,
        search: ROUTE.vaultSearch,
        trash: ROUTE.vaultTrash,
    },
    homeParent: vaultParent,
    // 关键词是用户针对私密内容输入的：不进地址，也就不进浏览器的历史记录，刷新页面时更不会发给服务端
    searchLocation(keyword) {
        searchKeyword.value = keyword;
        return { name: ROUTE.vaultSearch };
    },
    searchKeywordOf: () => searchKeyword.value,
    gateway: vaultNotesGateway,
    drafts: createVaultDrafts(vaultDraftTable, currentVaultLibrary),
    openNotes: vaultOpenNotes,
    sync: createLibrarySync({
        gateway: vaultNotesGateway,
        cache: memoryOnly,
        // 私密流有自己的序号。服务端的解锁态没有了时它是 null
        seqOf: (head) => head.vault,
        useNotes: () => useVaultNotesStore(),
        useFolders: () => useVaultFoldersStore(),
    }),
    useNotes: () => useVaultNotesStore(),
    useFolders: () => useVaultFoldersStore(),
    useLibrary: () => useVaultLibraryStore(),
    useAttachments: () => useVaultAttachments(),
    // 移出到普通区。两侧的接线带着普通区的上传和同步，用到时才加载
    crossing: {
        direction: 'out',
        available: () => true,
        // 能看到这个入口就是在私密笔记本里面，已经解锁了；普通区一直都在
        ready: () => library !== null,
        moveNote: async (id, onProgress) => (await import('./vault-zone-side')).outwardMover.moveNote(id, onProgress),
        moveFolder: async (id, onProgress) =>
            (await import('./vault-zone-side')).outwardMover.moveFolder(id, onProgress),
    },
    remember<T>(key: string, initial: T): Ref<T> {
        let state = remembered.get(key);
        if (!state) {
            state = ref(initial);
            remembered.set(key, state);
        }
        return state as Ref<T>;
    },
    // 私密笔记不能分享。附件和普通区一样，实例启用了才有
    features: { share: false, attachments: true, offlineWrites: false },
    // 没有代取地址：私密笔记引用了哪些图片不能让服务端知道（D50）
    externalMedia: { preference: 'external_media_vault' },
    text: {
        searchPlaceholder: VAULT_TEXT.searchPlaceholder,
        searchingBody: VAULT_TEXT.searchingBody,
        trashTitle: VAULT_TEXT.trashTitle,
        homeTitle: VAULT_TEXT.name,
        attachmentsDisabled: VAULT_TEXT.attachmentsDisabled,
        changeOffline: VAULT_TEXT.changeOffline,
    },
};
