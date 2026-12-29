// 导出导入用到的接口：全部走同步接口和附件接口（docs/10-api.md 第 2.8 节）。
// 导出不单设服务端接口，由浏览器拉取全量数据后在本地打包。
import type { Attachment, Folder, Mutation, MutationResult, Note, NoteContent } from '@securenote/api-contract';
import { fileUrl } from '../../attachments/core/attachments.gateway';
import { api, ApiError, CLIENT_ERROR, fetchBinary, isApiError, unwrap } from '../../shell/core/api';
import type { ExportSource } from './export';

/** 一次拉取最多翻多少页（每页约 500 行）。防止意外的死循环 */
const MAX_PAGES = 2000;

/** 普通区的全部元数据：从游标 0 拉到底。同一条数据被拉到两次时留后一次的。 */
async function pull(): Promise<{ folders: Folder[]; notes: Note[]; attachments: Attachment[] }> {
    const folders = new Map<string, Folder>();
    const notes = new Map<string, Note>();
    const attachments = new Map<string, Attachment>();
    let cursor = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
        const changes = await unwrap(
            api.GET('/api/v1/sync/changes', { params: { query: { scope: 'normal', cursor } } }),
        );
        for (const item of changes.folders) folders.set(item.id, item);
        for (const item of changes.notes) notes.set(item.id, item);
        for (const item of changes.attachments) attachments.set(item.id, item);
        // 翻页的过程中被彻底删除的
        for (const gone of changes.deleted) {
            if (gone.type === 'folder') folders.delete(gone.id);
            else if (gone.type === 'note') notes.delete(gone.id);
            else attachments.delete(gone.id);
        }
        cursor = changes.next_cursor;
        if (!changes.has_more) break;
    }
    return { folders: [...folders.values()], notes: [...notes.values()], attachments: [...attachments.values()] };
}

/** 一批笔记的正文。服务端按大小分页，没给全的接着要。 */
async function contents(ids: string[]): Promise<NoteContent[]> {
    const out: NoteContent[] = [];
    let remaining = ids;
    while (remaining.length > 0) {
        const page = await unwrap(api.POST('/api/v1/sync/contents', { body: { scope: 'normal', ids: remaining } }));
        out.push(...page.contents);
        // 一篇都没给还说有剩下的：不应该发生，避免死循环
        if (page.contents.length === 0) break;
        remaining = page.remaining_ids;
    }
    return out;
}

/**
 * 一个附件的文件。浏览器把大的 Blob 放在磁盘上，不占内存。
 * 文件已经不在了（404）就跳过，列进导出的结果；别的失败（断网、登录失效、Access 的验证过期）让导出停下，
 * 不然导出包里会悄悄少掉一批附件。
 */
async function file(id: string): Promise<Blob | null> {
    try {
        return await fetchBinary(fileUrl(id));
    } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
    }
}

export const exportSource: ExportSource = { pull, contents, file };

/** 向普通流推送一个变更，返回它的结果。 */
export async function pushMutation(mutation: Mutation): Promise<MutationResult> {
    const { results } = await unwrap(
        api.POST('/api/v1/sync/push', { body: { scope: 'normal', mutations: [mutation] } }),
    );
    const result = results[0];
    if (!result) throw new ApiError(CLIENT_ERROR.unexpected, 0, 'The server returned no mutation result');
    return result;
}
