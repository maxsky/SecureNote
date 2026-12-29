// 私密笔记的本地草稿：先加密，再写进 IndexedDB（docs/14-web-client.md 第 5.3 节）。
//
// 与普通区的草稿分开存放（另一个数据库）。写进去的只有密文：用这篇笔记自己的密钥封装草稿对象
// （种类 4，修订号 0，见 vault-library.ts）。所以上锁之后草稿读不出来，下次解锁打开这篇笔记时才提示恢复；
// 登出和会话失效时和普通草稿一样整个清掉。
import { createDraftTable, type DraftArchive, type DraftTable } from '../../notes/core/drafts';
import type { VaultLibrary } from './vault-library';

/** 草稿在数据库里的样子。 */
export interface StoredVaultDraft {
    /** 存放格式的版本 */
    v: 1;
    /** 草稿对象的密文信封，Base64URL */
    enc: string;
}

/** 数草稿、清草稿不需要密钥，上锁着也能做（登出时用）。 */
export const vaultDraftTable: DraftTable<StoredVaultDraft> = createDraftTable<StoredVaultDraft>(
    'securenote-drafts-vault',
    'vault',
);

/**
 * 私密笔记本的草稿存放。
 * @param library 此刻的数据源；上锁着时返回 null
 */
export function createVaultDrafts(
    table: DraftTable<StoredVaultDraft>,
    library: () => Pick<VaultLibrary, 'sealDraft' | 'openDraft'> | null,
): DraftArchive {
    return {
        async get(noteId) {
            const current = library();
            if (!current) return null;
            const stored = await table.get(noteId);
            if (!stored || stored.v !== 1 || typeof stored.enc !== 'string') return null;
            try {
                return await current.openDraft(noteId, stored.enc);
            } catch {
                // 解不开（密文坏了，或者这篇笔记的密钥已经不是当初那一把）：当作没有草稿
                return null;
            }
        },
        async set(noteId, draft) {
            const current = library();
            // 上锁之后不再写：没有密钥，而明文不能落盘
            if (!current) throw new Error('The vault is locked; the draft was not written');
            await table.set(noteId, { v: 1, enc: await current.sealDraft(noteId, draft) });
        },
        remove: (noteId) => table.remove(noteId),
        count: () => table.count(),
        keys: () => table.keys(),
        clear: () => table.clear(),
    };
}
