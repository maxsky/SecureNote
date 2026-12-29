// 主人管理分享用的接口（docs/10-api.md 第 2.7 节）。访客用的接口在 share-page 里，不在这里。
import type { CreatedShare, CreateShareRequest, ShareBreaker, ShareList } from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

export interface SharesGateway {
    /** 给一篇笔记创建分享。返回的令牌和完整链接只出现这一次 */
    create(noteId: string, body: CreateShareRequest): Promise<CreatedShare>;
    /** 还没到期的分享，快到期的在前。给了 noteId 就只看那一篇的 */
    list(noteId?: string): Promise<ShareList>;
    revoke(id: string): Promise<void>;
    getBreaker(): Promise<ShareBreaker>;
    initBreaker(): Promise<ShareBreaker>;
    liftBreaker(): Promise<ShareBreaker>;
}

export const sharesGateway: SharesGateway = {
    create: (noteId, body) => unwrap(api.POST('/api/v1/notes/{id}/shares', { params: { path: { id: noteId } }, body })),
    list: (noteId) => unwrap(api.GET('/api/v1/shares', { params: { query: noteId ? { note_id: noteId } : {} } })),
    revoke: async (id) => {
        await unwrap(api.DELETE('/api/v1/shares/{id}', { params: { path: { id } } }));
    },
    getBreaker: () => unwrap(api.GET('/api/v1/instance/share-breaker')),
    initBreaker: () => unwrap(api.POST('/api/v1/instance/share-breaker/init')),
    liftBreaker: () => unwrap(api.POST('/api/v1/instance/share-breaker/lift')),
};
