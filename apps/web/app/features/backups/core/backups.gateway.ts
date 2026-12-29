// 定期备份的接口（docs/10-api.md 第 2.6.1 节）。读取备份的文件需要再次验证，由调用方套上再次验证的流程。
import type { Backup, BackupList, OtpRestoreProgress } from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

export interface BackupsGateway {
    list(): Promise<BackupList>;
    start(): Promise<Backup>;
    /** 读取备份的一个文件的文本：manifest.json，或者清单里列出的分段 */
    readFile(id: string, name: string): Promise<string>;
    remove(id: string): Promise<void>;
    removeAll(): Promise<void>;
    /** 让服务端从这份备份原样写回验证码器（网页碰不到它的内容）。一次一段，done 为假时带上 next_chunk 再来 */
    restoreOtp(id: string, fromChunk?: number): Promise<OtpRestoreProgress>;
}

export const backupsGateway: BackupsGateway = {
    list: () => unwrap(api.GET('/api/v1/backups')),
    start: () => unwrap(api.POST('/api/v1/backups')),
    readFile: (id, name) =>
        unwrap(
            api.GET('/api/v1/backups/{id}/files/{name}', { params: { path: { id, name } }, parseAs: 'text' }),
        ) as Promise<string>,
    remove: async (id) => {
        await unwrap(api.DELETE('/api/v1/backups/{id}', { params: { path: { id } } }));
    },
    removeAll: async () => {
        await unwrap(api.DELETE('/api/v1/backups'));
    },
    restoreOtp: (id, fromChunk) =>
        unwrap(
            api.POST('/api/v1/backups/{id}/otp-restore', {
                params: { path: { id } },
                body: fromChunk === undefined ? {} : { from_chunk: fromChunk },
            }),
        ),
};
