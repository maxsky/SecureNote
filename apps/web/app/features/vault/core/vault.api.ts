// 私密笔记本用到的接口（docs/10-api.md 第 2.5、2.8 节）。
//
// 两组：「门」是状态、创建、解锁、上锁、换二级密码、换恢复密钥；
// 「私密流」是同步接口里 scope=vault 的那一半，私密的文件夹、笔记、回收站全部走它（docs/19-decisions.md 的 D30）。
// 这里只负责收发，加解密在 vault-library.ts 里。
import type { components, Mutation, MutationResult, SyncChanges, SyncHead } from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

type Schemas = components['schemas'];

export type VaultStatus = Schemas['VaultStatus'];
export type VaultParams = Schemas['VaultParams'];
export type VaultCreateRequest = Schemas['VaultCreateRequest'];
export type VaultUnlockRequest = Schemas['VaultUnlockRequest'];
export type VaultUnlock = Schemas['VaultUnlock'];
export type VaultPasswordRequest = Schemas['VaultPasswordRequest'];
export type VaultRecoveryRequest = Schemas['VaultRecoveryRequest'];
export type VaultFolder = Schemas['VaultFolder'];
export type VaultNote = Schemas['VaultNote'];
export type VaultNoteContent = Schemas['VaultNoteContent'];
export type SyncContents = Schemas['SyncContents'];
export type VaultAttachment = Schemas['VaultAttachment'];
export type VaultKeyExport = Schemas['VaultKeyExport'];
export type VaultPasskeySlotRequest = Schemas['VaultPasskeySlotRequest'];
export type PasskeyUnlockOptions = Schemas['PasskeyUnlockOptions'];
export type VaultResetProgress = Schemas['VaultResetProgress'];

/** 门。 */
export interface VaultApi {
    status(): Promise<VaultStatus>;
    /** 要求最近再次验证过身份 */
    create(body: VaultCreateRequest): Promise<VaultStatus>;
    unlock(body: VaultUnlockRequest): Promise<VaultUnlock>;
    lock(): Promise<void>;
    changePassword(body: VaultPasswordRequest): Promise<void>;
    regenerateRecovery(body: VaultRecoveryRequest): Promise<void>;
    /** 加密导出要带走的盐、参数和两个必备的密钥槽。要求解锁态，并且最近再次验证过身份 */
    keyExport(): Promise<VaultKeyExport>;
    /** 为一个 Passkey 建立密钥槽。要求解锁态 */
    addPasskeySlot(body: VaultPasskeySlotRequest): Promise<void>;
    /** 用 Passkey 解锁的 challenge，以及每个可用的凭据的 PRF 输入 */
    passkeyUnlockOptions(): Promise<PasskeyUnlockOptions>;
    /** 用 Passkey 的断言解锁，返回这个 Passkey 的密钥槽。发过去的只有断言，没有 PRF 的输出 */
    unlockWithPasskey(response: Record<string, unknown> & { id: string }): Promise<VaultUnlock>;
    /** 删除私密笔记本。只能删除空的，否则 409（details 里是还剩多少）。要求最近再次验证过身份 */
    remove(): Promise<void>;
    /** 重建：清空里面的全部内容，最后删掉私密笔记本本身。一次清一段，done 之前要接着调用。要求最近再次验证过身份 */
    reset(): Promise<VaultResetProgress>;
}

/** 私密流。全部要求解锁态，没有时服务端返回 423 vault_locked。 */
export interface VaultStreamApi {
    /** 探测同步序号。解锁着的会话调用它，服务端的解锁态也会顺延 */
    head(): Promise<SyncHead>;
    changes(cursor: number): Promise<SyncChanges>;
    contents(ids: string[]): Promise<SyncContents>;
    /** 推送一个变更，返回它的结果 */
    push(mutation: Mutation): Promise<MutationResult>;
}

export const vaultApi: VaultApi = {
    status: () => unwrap(api.GET('/api/v1/vault')),
    create: (body) => unwrap(api.POST('/api/v1/vault', { body })),
    unlock: (body) => unwrap(api.POST('/api/v1/vault/unlock', { body })),
    lock: async () => {
        await unwrap(api.POST('/api/v1/vault/lock'));
    },
    changePassword: async (body) => {
        await unwrap(api.PUT('/api/v1/vault/password', { body }));
    },
    regenerateRecovery: async (body) => {
        await unwrap(api.PUT('/api/v1/vault/recovery', { body }));
    },
    keyExport: () => unwrap(api.GET('/api/v1/vault/keyslots')),
    addPasskeySlot: async (body) => {
        await unwrap(api.POST('/api/v1/vault/keyslots', { body }));
    },
    passkeyUnlockOptions: () => unwrap(api.POST('/api/v1/vault/unlock/passkey/options')),
    unlockWithPasskey: (response) => unwrap(api.POST('/api/v1/vault/unlock/passkey', { body: { response } })),
    remove: async () => {
        await unwrap(api.DELETE('/api/v1/vault'));
    },
    reset: () => unwrap(api.POST('/api/v1/vault/reset')),
};

export const vaultStreamApi: VaultStreamApi = {
    head: () => unwrap(api.GET('/api/v1/sync/head')),
    changes: (cursor) => unwrap(api.GET('/api/v1/sync/changes', { params: { query: { scope: 'vault', cursor } } })),
    contents: (ids) => unwrap(api.POST('/api/v1/sync/contents', { body: { scope: 'vault', ids } })),
    push: async (mutation) => {
        const { results } = await unwrap(
            api.POST('/api/v1/sync/push', { body: { scope: 'vault', mutations: [mutation] } }),
        );
        const result = results[0];
        // 一个变更对应一个结果，顺序与请求一致
        if (!result || result.mutation_id !== mutation.mutation_id)
            throw new Error('The push result does not match the request');
        return result;
    },
};
