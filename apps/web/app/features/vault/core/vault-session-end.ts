// 会话结束（登出，或者过期、被吊销）时私密笔记本要做的事：上锁，并清掉这台设备上的私密草稿。
//
// 这个文件由启动时的插件引用（plugins/note-cache.client.ts），所以它只依赖草稿的存放，
// 不引用私密笔记本别的代码：没进过私密笔记本的人，首屏不用为它多下载东西。
// 真正的上锁由 vault.store.ts 在它第一次被用到时登记进来。
import { createNotesLogoutGuard, OpenNotes } from '../../notes/core/unsaved';
import { LIBRARY_TEXT } from '../../notes/core/texts';
import type { LogoutGuard, SessionEnd } from '../../shell/core/logout-guard';
import { vaultDraftTable } from './vault-drafts';

/** 私密笔记本里打开着的笔记。 */
export const vaultOpenNotes = new OpenNotes();

let lockOnSessionEnd: (() => Promise<void>) | null = null;

/** 登记：会话结束时怎么上锁。 */
export function onVaultSessionEnd(handler: () => Promise<void>): void {
    lockOnSessionEnd = handler;
}

/**
 * 私密笔记本的登出守卫。和普通区的一样：登出之前把打开的私密笔记尽量存上，还有存不上的就说明有几篇；
 * 会话结束之后清掉全部私密草稿（它们是密文，但会话结束之后这台设备上不留私密笔记的内容），并上锁。
 * 会话自己失效时也清，不像普通区那样留着等重新登录（私密笔记本不能离线写，2026-12-12 定的，D46）
 */
export function createVaultLogoutGuard(): LogoutGuard {
    const drafts = createNotesLogoutGuard(vaultDraftTable, vaultOpenNotes, LIBRARY_TEXT.logout.unsavedVault);
    return {
        beforeLogout: () => drafts.beforeLogout(),
        async afterLogout(end: SessionEnd) {
            try {
                // 不给 keep：不管怎么结束的都清
                await drafts.afterLogout(end);
            } finally {
                // 草稿清不清得掉，都要上锁
                await lockOnSessionEnd?.();
            }
        },
    };
}
