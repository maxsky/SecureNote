// 笔记和同步的接口（docs/10-api.md 第 2.4、2.8 节）。
// 笔记的列表不在这里：全部笔记的元数据都同步到了本地，列表是在本地筛出来的（见 note-sync.ts）。
import type {
    Note,
    NoteContentPutRequest,
    NoteContentSaved,
    NoteCreateRequest,
    NoteDetail,
    NoteList,
    NotePatchRequest,
    NoteResult,
    Purged,
    Restored,
    SyncChanges,
    SyncHead,
    Trash,
} from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

/** 列表的范围：「最新」（所有文件夹里的）、某个文件夹（null 是最外层），或者一次搜索的结果。 */
export type NoteListTarget =
    { kind: 'recent' } | { kind: 'folder'; folderId: string | null } | { kind: 'search'; keyword: string };

export type TrashItemType = 'folder' | 'note';

/**
 * 正文超过了大小上限，不能保存。编辑器量出来超限时由视图模型抛出；
 * 数据源自己也可以抛（私密笔记本加密之后才知道密文有多大），这时不发请求。
 */
export class ContentTooLargeError extends Error {
    constructor() {
        super('The content exceeds the size limit');
        this.name = 'ContentTooLargeError';
    }
}

/**
 * 一个空间（普通区，或者私密笔记本）的笔记从哪里来、写到哪里去。
 * 普通区直接对应服务端的接口；私密笔记本的实现在 features/vault/core 里：同样的方法，中间多了加解密。
 */
export interface NotesGateway {
    /** 只搜正文。标题和摘要在本地搜，见 note-list.ts。没有服务端搜索的空间返回空结果 */
    searchBody(keyword: string, cursor: string | null, limit: number): Promise<NoteList>;
    get(id: string): Promise<NoteDetail>;
    create(body: NoteCreateRequest): Promise<NoteResult>;
    patch(id: string, body: NotePatchRequest): Promise<NoteResult>;
    saveContent(id: string, body: NoteContentPutRequest): Promise<NoteContentSaved>;
    trash(id: string): Promise<Note>;
    listTrash(cursor: string | null, limit: number): Promise<Trash>;
    restore(type: TrashItemType, id: string): Promise<Restored>;
    purge(type: TrashItemType, id: string): Promise<Purged>;
    syncHead(): Promise<SyncHead>;
    syncChanges(cursor: number): Promise<SyncChanges>;
}

export const notesGateway: NotesGateway = {
    searchBody: (keyword, cursor, limit) =>
        unwrap(
            api.GET('/api/v1/search', {
                params: { query: { q: keyword, in: 'body', ...(cursor ? { cursor } : {}), limit } },
            }),
        ),
    get: (id) => unwrap(api.GET('/api/v1/notes/{id}', { params: { path: { id } } })),
    create: (body) => unwrap(api.POST('/api/v1/notes', { body })),
    patch: (id, body) => unwrap(api.PATCH('/api/v1/notes/{id}', { params: { path: { id } }, body })),
    saveContent: (id, body) => unwrap(api.PUT('/api/v1/notes/{id}/content', { params: { path: { id } }, body })),
    trash: async (id) => (await unwrap(api.DELETE('/api/v1/notes/{id}', { params: { path: { id } } }))).note,
    listTrash: (cursor, limit) =>
        unwrap(api.GET('/api/v1/trash', { params: { query: { ...(cursor ? { cursor } : {}), limit } } })),
    restore: (type, id) => unwrap(api.POST('/api/v1/trash/{type}/{id}/restore', { params: { path: { type, id } } })),
    purge: (type, id) => unwrap(api.DELETE('/api/v1/trash/{type}/{id}', { params: { path: { type, id } } })),
    syncHead: () => unwrap(api.GET('/api/v1/sync/head')),
    syncChanges: (cursor) =>
        unwrap(api.GET('/api/v1/sync/changes', { params: { query: { scope: 'normal', cursor } } })),
};
