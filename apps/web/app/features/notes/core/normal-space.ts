// 普通区这个空间（见 space.ts）：数据源是服务端的普通区接口，元数据在 IndexedDB 里有一份缓存，
// 草稿明文存在 IndexedDB 里，界面状态记在 localStorage 里。
import { useLocalStorage } from '@vueuse/core';
import type { Ref } from 'vue';
import { useNormalAttachments } from '../../attachments/core/useNormalAttachments';
import { useFoldersStore } from '../../folders/core/folders.store';
import { useInstanceStore } from '../../shell/core/instance.store';
import { ROUTE } from '../../shell/core/navigation';
import { SHELL_TEXT } from '../../shell/core/texts';
import { indexedDbDrafts } from './drafts';
import { createLibrarySync } from './library-sync';
import { useLibraryStore } from './library.store';
import { indexedDbMetaCache } from './meta-cache';
import { notesGateway } from './notes.gateway';
import { useNotesStore } from './notes.store';
import { LIBRARY_TEXT } from './texts';
import type { LibrarySpace } from './space';
import { normalOpenNotes } from './unsaved';
import { inwardCrossing } from './zone-crossing';

export const normalSpace: LibrarySpace = {
    id: 'normal',
    routes: {
        home: ROUTE.home,
        recent: ROUTE.recent,
        folder: ROUTE.folder,
        note: ROUTE.note,
        search: ROUTE.search,
        trash: ROUTE.trash,
    },
    homeParent: null,
    searchLocation: (keyword) => ({ name: ROUTE.search, query: keyword === '' ? {} : { q: keyword } }),
    searchKeywordOf: (route) => (typeof route.query.q === 'string' ? route.query.q : null),
    gateway: notesGateway,
    drafts: indexedDbDrafts,
    openNotes: normalOpenNotes,
    sync: createLibrarySync({
        gateway: notesGateway,
        cache: indexedDbMetaCache,
        useNotes: () => useNotesStore(),
        useFolders: () => useFoldersStore(),
    }),
    useNotes: () => useNotesStore(),
    useFolders: () => useFoldersStore(),
    useLibrary: () => useLibraryStore(),
    useAttachments: () => useNormalAttachments(),
    // 移入私密笔记本。实例没有私密笔记本这项能力时没有这个入口
    crossing: inwardCrossing(() => useInstanceStore().hasCapability('vault')),
    remember: <T>(key: string, initial: T): Ref<T> => useLocalStorage<T>(key, initial),
    features: { share: true, attachments: true, offlineWrites: true },
    externalMedia: {
        preference: 'external_media_normal',
        proxiedImageUrl: (src) => `/api/v1/external-images?url=${encodeURIComponent(src)}`,
    },
    text: {
        searchPlaceholder: LIBRARY_TEXT.search.placeholder,
        trashTitle: LIBRARY_TEXT.trashPage.title,
        homeTitle: null,
        attachmentsDisabled: LIBRARY_TEXT.editor.notice['attachments-disabled'],
        changeOffline: SHELL_TEXT.errors.network,
    },
};
