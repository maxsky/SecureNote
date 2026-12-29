// 普通区在「移动」里要做的事（见 zone-sides.ts）：读出明文、取附件的文件、新建、彻底删除。
//
// 写入走同步的推送接口：它能带上原来的创建时间和编辑时间，物理删除也能带「安全清除」
// （docs/09-sync-protocol.md 第 9.1 节）：只被这篇笔记引用的明文附件连同文件立刻删除，它的分享一并撤销。
// 每一步做完都把普通区的状态跟着改好，界面不用等下一次同步。
import type { Mutation, MutationResult } from '@securenote/api-contract';
import { attachmentsGateway, downloadFile } from '../../attachments/core/attachments.gateway';
import { uploadDirect } from '../../attachments/core/useUploader';
import { exportSource, pushMutation } from '../../backups/core/transfer.gateway';
import { useFoldersStore } from '../../folders/core/folders.store';
import { ApiError, isApiError } from '../../shell/core/api';
import { useInstanceStore } from '../../shell/core/instance.store';
import { newMutationId } from '../../../utils/helper/id';
import { indexedDbDrafts } from './drafts';
import { notesGateway } from './notes.gateway';
import { useNotesStore } from './notes.store';
import type { ZoneSide } from './zone-sides';

const isMissing = (error: unknown): boolean => isApiError(error) && error.status === 404;

/** 推送一个变更；没有被接受时抛出原因。已经不存在（gone）由调用方决定算不算失败。 */
export async function applyMutation(
    push: (mutation: Mutation) => Promise<MutationResult>,
    mutation: Mutation,
    tolerateGone = false,
): Promise<MutationResult> {
    const result = await push(mutation);
    if (result.status === 'ok' || result.status === 'adjusted') return result;
    if (result.status === 'gone' && tolerateGone) return result;
    throw new ApiError(
        result.error?.code ?? result.status,
        result.status === 'gone' ? 410 : 400,
        result.error?.message ?? result.status,
        result.error?.details ?? {},
    );
}

export function createNormalSide(): ZoneSide {
    const instance = useInstanceStore();
    const notes = useNotesStore();
    const folders = useFoldersStore();
    const apply = (mutation: Mutation, tolerateGone = false) => applyMutation(pushMutation, mutation, tolerateGone);

    return {
        async read(id) {
            try {
                return await notesGateway.get(id);
            } catch (error) {
                if (isMissing(error)) return null;
                throw error;
            }
        },
        snapshot: () => exportSource.pull(),
        async fetchAttachment(id) {
            try {
                // 文件名和类型在附件的记录里；文件本身单独取
                const { attachment } = await attachmentsGateway.getUpload(id);
                const blob = await downloadFile(id);
                return new File([blob], attachment.name || 'file', { type: attachment.mime });
            } catch (error) {
                if (isMissing(error)) return null;
                throw error;
            }
        },
        upload: instance.hasCapability('attachments') ? uploadDirect : null,
        async createNote(body) {
            const result = await apply({ ...body, type: 'note.create' });
            if (!result.note) throw new ApiError('unexpected_response', 0, 'The mutation result has no note');
            notes.apply(result.note);
            return result.note;
        },
        async createFolder(id, body) {
            const result = await apply({ ...body, id, type: 'folder.put' });
            if (!result.folder) throw new ApiError('unexpected_response', 0, 'The mutation result has no folder');
            folders.upsert(result.folder);
            return result.folder;
        },
        async trashNote(id) {
            notes.apply(await notesGateway.trash(id));
        },
        trashFolder: (id) => folders.trash(id),
        async purgeNote(id) {
            await apply({ mutation_id: newMutationId(), type: 'note.purge', id, secure: true }, true);
            notes.remove(id);
            await indexedDbDrafts.remove(id).catch(() => undefined);
        },
        async purgeFolder(id) {
            // 里面的内容太多时一次删不完：用同一个变更接着发
            const mutationId = newMutationId();
            for (;;) {
                const result = await apply({ mutation_id: mutationId, type: 'folder.purge', id }, true);
                if (!result.has_more) break;
            }
            folders.remove(id);
        },
    };
}
