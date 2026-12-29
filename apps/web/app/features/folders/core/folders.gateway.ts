// 文件夹的接口（docs/10-api.md 第 2.4 节）。
import type { Folder, FolderPutRequest, FolderResult } from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

export interface FoldersGateway {
    list(): Promise<Folder[]>;
    put(id: string, body: FolderPutRequest): Promise<FolderResult>;
    trash(id: string): Promise<FolderResult>;
}

export const foldersGateway: FoldersGateway = {
    list: async () => (await unwrap(api.GET('/api/v1/folders'))).items,
    put: (id, body) => unwrap(api.PUT('/api/v1/folders/{id}', { params: { path: { id } }, body })),
    trash: (id) => unwrap(api.DELETE('/api/v1/folders/{id}', { params: { path: { id } } })),
};
