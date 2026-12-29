// 私密笔记本相关测试共用的小工具。
//
// 服务端不解密，所以测试里的「密文」只是形状合法的信封：魔数、版本、种类编号，后面跟着任意字节。
// 真正的加解密在 packages/crypto 里测。
import { ENVELOPE_KIND } from '../src/config';
import { toBase64Url } from '../src/infra/crypto';
import { authValue, KDF, SALT } from './helpers';
import {
    type Claimed,
    type FolderJson,
    get,
    id,
    type MutationBody,
    type NoteJson,
    pushRaw,
    type ResultJson,
} from './notes-helpers';

/** 一个形状合法的密文信封："SN"、版本 1、种类编号、24 字节 nonce、payload 字节的「密文」、16 字节标签。 */
export function envelope(kind: number, payload = 8, seed = 1): string {
    const bytes = new Uint8Array(4 + 24 + payload + 16).fill(seed);
    bytes.set([0x53, 0x4e, 1, kind]);
    return toBase64Url(bytes);
}

/** 被加密的 32 字节密钥：Vault Key（种类 1）或 DEK（种类 2）。 */
export const wrappedKey = (kind: number, seed = 1): string => envelope(kind, 32, seed);

export const VAULT_PASSWORD = authValue(21);
export const VAULT_RECOVERY = authValue(22);
export const WRONG_VAULT_PASSWORD = authValue(99);

export const VK_ID = id(0xa001);
export const PASSWORD_SLOT = { id: id(0xb001), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 1) };
export const RECOVERY_SLOT = { id: id(0xb002), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 2) };

export const vaultBody = (fields: Record<string, unknown> = {}) => ({
    vk_id: VK_ID,
    kdf_salt: SALT,
    kdf: KDF,
    password_auth: VAULT_PASSWORD,
    recovery_auth: VAULT_RECOVERY,
    password_slot: PASSWORD_SLOT,
    recovery_slot: RECOVERY_SLOT,
    ...fields,
});

/** 创建私密笔记本。创建它的会话随即处于解锁态。 */
export async function createVault(t: Claimed, fields: Record<string, unknown> = {}): Promise<void> {
    const res = await t.post('/api/v1/vault', vaultBody(fields), { cookie: t.cookie });
    if (res.status !== 200) throw new Error(`创建私密笔记本失败：${res.status} ${await res.text()}`);
}

export const unlock = (t: Claimed, auth: string = VAULT_PASSWORD, method = 'password'): Promise<Response> =>
    t.post('/api/v1/vault/unlock', { method, auth }, { cookie: t.cookie });

export const lock = (t: Claimed): Promise<Response> => t.post('/api/v1/vault/lock', {}, { cookie: t.cookie });

export interface VaultStatusJson {
    exists: boolean;
    unlocked: boolean;
    unlocked_until: number | null;
    params?: { vk_id: string; kdf_salt: string; kdf: unknown; created_at: number; password_changed_at: number };
    passkey_unlock: boolean;
    device_unlock: boolean;
}

export const status = async (t: Claimed): Promise<VaultStatusJson> =>
    (await (await get(t, '/api/v1/vault')).json()) as VaultStatusJson;

export interface VaultFolderJson extends Omit<FolderJson, 'name'> {
    meta_enc: string;
    wrapped_dek: string;
}

export interface VaultNoteJson extends Omit<NoteJson, 'title' | 'excerpt'> {
    meta_enc: string;
    wrapped_dek: string;
}

export interface VaultResultJson extends ResultJson {
    vault_folder?: VaultFolderJson;
    vault_note?: VaultNoteJson;
}

export interface VaultChangesJson {
    epoch: number;
    seq: number;
    folders: unknown[];
    notes: unknown[];
    attachments: unknown[];
    vault_folders: VaultFolderJson[];
    vault_notes: VaultNoteJson[];
    vault_attachments: { id: string; size: number; meta_enc: string; wrapped_dek: string; nonce_prefix: string }[];
    deleted: { type: string; id: string }[];
    next_cursor: number;
    has_more: boolean;
}

/** 向私密流推送一组变更，返回各自的结果。 */
export async function vaultPush(t: Claimed, ...mutations: MutationBody[]): Promise<VaultResultJson[]> {
    const res = await pushRaw(t, mutations, 'vault');
    if (res.status !== 200) throw new Error(`推送失败：${res.status} ${await res.text()}`);
    return ((await res.json()) as { results: VaultResultJson[] }).results;
}

export const vaultApply = async (t: Claimed, mutation: MutationBody): Promise<VaultResultJson> =>
    (await vaultPush(t, mutation))[0]!;

export async function vaultChanges(t: Claimed, cursor = 0): Promise<VaultChangesJson> {
    const res = await get(t, `/api/v1/sync/changes?scope=vault&cursor=${cursor}`);
    if (res.status !== 200) throw new Error(`拉取失败：${res.status} ${await res.text()}`);
    return (await res.json()) as VaultChangesJson;
}

/** 新建私密文件夹的变更。 */
export const vaultFolderPut = (n: number, fields: Record<string, unknown> = {}): MutationBody => ({
    type: 'folder.put',
    id: id(n),
    meta_enc: envelope(ENVELOPE_KIND.folderMeta, 12, n),
    wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, n),
    sort_key: `a${n}`,
    ...fields,
});

/** 新建一篇私密笔记的变更。 */
export const vaultNoteCreate = (n: number, fields: Record<string, unknown> = {}): MutationBody => ({
    type: 'note.create',
    id: id(n),
    meta_enc: envelope(ENVELOPE_KIND.noteMeta, 20, n),
    wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, n),
    content_enc: envelope(ENVELOPE_KIND.noteContent, 100, n),
    format: 'markdown',
    schema_version: 0,
    ...fields,
});

export const vaultContentPut = (
    n: number,
    base: number,
    seed: number,
    fields: Record<string, unknown> = {},
): MutationBody => ({
    type: 'note.put_content',
    id: id(n),
    base_content_version: base,
    content_enc: envelope(ENVELOPE_KIND.noteContent, 100, seed),
    format: 'markdown',
    schema_version: 0,
    ...fields,
});
