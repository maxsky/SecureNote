// 一次解锁期间除了数据源（vault-space.ts 里的那一份）之外还有的两样东西：
// 私密附件的解密副本，和「现在有一件要做完的事，先别自动上锁」。
//
// 单独放一个文件，是因为用到它们的地方（私密附件的显示和上传、移动、导出导入）和私密空间互相都要引用。
import { ref } from 'vue';
import type { SealedUploads } from '../../attachments/core/useUploader';
import { ApiError } from '../../shell/core/api';
import type { VaultFiles } from './vault-files';
import { currentVaultLibrary } from './vault-space';

// ---------------------------------------------------------------- 私密附件

let files: VaultFiles | null = null;

/** 此刻的私密附件。上着锁时为 null。 */
export const currentVaultFiles = (): VaultFiles | null => files;

/** 解锁之后放进来，上锁时拿走。只由 vault.store.ts 调用。 */
export function setVaultFiles(next: VaultFiles | null): void {
    files = next;
}

type AttachmentCodec = typeof import('../../attachments/core/vault-attachments');

/**
 * 私密附件的加解密。它带着 libsodium，只在这里用动态 import() 加载：
 * 到这一步时已经解锁过，加密包本来就下载了。
 */
export const loadVaultFileCodec = (): Promise<AttachmentCodec> => import('../../attachments/core/vault-attachments');

const lockedError = (): ApiError => new ApiError('vault_locked', 423, 'The vault is locked');

/**
 * 私密附件怎么上传：用此刻的 Vault Key 加密。
 * @param adopt 传完之后把原文件留给显示用（编辑器里刚插入的图片不用再下载解密一遍）。
 *              移入和导入一次传很多个，不留
 */
export function vaultSealedUploads(adopt: boolean): SealedUploads {
    return {
        async sealer(onProgress) {
            const library = currentVaultLibrary();
            if (!library) throw lockedError();
            const context = library.context;
            const { createSealer } = await loadVaultFileCodec();
            return createSealer(context, onProgress);
        },
        ...(adopt
            ? {
                  uploaded(id, sealed, file) {
                      files?.adopt(
                          {
                              id,
                              meta_enc: sealed.metaEnc,
                              wrapped_dek: sealed.wrappedDek,
                              nonce_prefix: sealed.noncePrefix,
                          },
                          file,
                      );
                  },
              }
            : {}),
    };
}

// ---------------------------------------------------------------- 先别自动上锁

/** 正在进行的、中途上锁就会失败的事有几件：上传私密附件、移动、导出、导入 */
const holds = ref(0);

export const vaultSessionBusy = (): boolean => holds.value > 0;

/** 给 vault.store.ts 监听用 */
export const vaultSessionHolds = holds;

/**
 * 做一件要花时间的事，期间不因为闲置或者页面在后台而自动上锁：传一个大文件、移动一整个文件夹
 * 都可能超过 5 分钟，而人这时候往往正好不在碰键盘。手动上锁、别的标签页上锁、会话结束照常生效。
 * 做完之后如果还闲置着，由 vault.store.ts 补上这一次上锁。
 */
export async function keepVaultUnlocked<T>(task: () => Promise<T>): Promise<T> {
    holds.value += 1;
    try {
        return await task();
    } finally {
        holds.value -= 1;
    }
}
