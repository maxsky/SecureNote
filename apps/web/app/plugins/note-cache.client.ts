// 会话结束时清掉这台设备上留着的笔记内容：笔记的元数据（标题、摘要等）、本地草稿和断网时新建还没上传的笔记，私密笔记本随之上锁；
// 没做完的移动的记录（只有 id）也删掉，下次不再问要不要接着做。例外：移入私密笔记本时新的已经建好、原来的还没删的
// 记录留着（原来那份的明文和分享链接还在普通区，删了记录就没人再提醒；2026-12-08 安全自查），下次登录、解锁后照样问。
// 「会话结束」包括登出、会话失效（过期、在别的设备上被登出），以及打开页面时发现已经没有登录。
// 主动登出时会先提示有几篇没存上（features/shell/core/useHomePage.ts），确认后清掉。会话自己失效时来不及问：
// 普通区的草稿和没上传的新笔记留着，最多 7 天，重新登录后存上（2026-12-12 定的，notes/core/kept-unsaved.ts）；
// 别的照样清。
// 存放和同步的逻辑在 features/notes/core 里，这里只负责在合适的时机调用。
import { defineNuxtPlugin } from '#app';
import { watch } from 'vue';
import { forgetMasterPassword } from '../features/auth/core/master-password-check';
import { useSessionStore } from '../features/auth/core/session.store';
import { normalUnsaved } from '../features/notes/core/drafts';
import { keptUnsaved } from '../features/notes/core/kept-unsaved';
import { useNotesStore } from '../features/notes/core/notes.store';
import { createNotesLogoutGuard, normalOpenNotes } from '../features/notes/core/unsaved';
import { LIBRARY_TEXT } from '../features/notes/core/texts';
import { backupsPurgeMark, indexedDbMoveJob, keepMoveJobAfterLogout } from '../features/notes/core/zone-move-job';
import { clearNoteCache } from '../features/notes/core/useSyncPoll';
import { registerLogoutGuard, runLogoutCleanup, type SessionEnd } from '../features/shell/core/logout-guard';
import { createVaultLogoutGuard } from '../features/vault/core/vault-session-end';

export default defineNuxtPlugin(() => {
    const session = useSessionStore();
    // 普通区：草稿和断网时新建、还没上传的笔记。会话自己失效时它们留着，重新登录后存上（kept-unsaved.ts）
    registerLogoutGuard(
        createNotesLogoutGuard(normalUnsaved, normalOpenNotes, LIBRARY_TEXT.logout.unsaved, keptUnsaved),
    );
    // 私密笔记本：草稿（密文）同样清掉，并上锁
    registerLogoutGuard(createVaultLogoutGuard());
    registerLogoutGuard({
        beforeLogout: async () => null,
        afterLogout: async () => {
            // 两个区之间移动的记录：登出和会话失效一样处理
            const job = await indexedDbMoveJob.load().catch(() => null);
            if (job && keepMoveJobAfterLogout(job)) return;
            await indexedDbMoveJob.clear();
            await backupsPurgeMark.clear();
        },
    });
    const sessionEnded = (): void => {
        // 用户自己登出的，还是会话自己失效（过期、被吊销、打开页面时已经没有登录）
        const end: SessionEnd = session.endedByUser ? 'logout' : 'lapsed';
        void clearNoteCache();
        forgetMasterPassword();
        // 内存里那几篇还没上传的也忘掉（本机的记录由上面的守卫清掉）
        useNotesStore().reset();
        void runLogoutCleanup(end);
    };
    // 登出，或者接口返回「未登录」之后会话被清掉。
    // 立刻执行而不是等到下一轮更新：正在失败的那次保存紧接着就要写草稿，必须赶在它前面让笔记停手
    watch(
        () => session.isAuthenticated,
        (now, before) => {
            if (before && !now) sessionEnded();
        },
        { flush: 'sync' },
    );
    // 打开页面时查询会话，发现没有登录（上次的会话过期了，或者在别的设备上被登出了）
    session.$onAction(({ name, after }) => {
        if (name === 'load') {
            after((current) => {
                if (current === null) sessionEnded();
            });
        }
    });
});
