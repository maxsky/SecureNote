// 锁屏（docs/07-auth.md 第 6.1 节）。
//
// 锁屏记在服务端的会话上：锁着时需要登录的接口一律返回 423 session_locked，刷新页面、在别的标签页打开都要先解锁。
// 解锁就是一次再次验证：输入主密码，或者用 Passkey（Windows Hello 的 PIN、指纹也走这条路）。
//
// 锁屏的几种来由：
//   - 这个标签页自己锁的（顶栏的按钮、快捷键、闲置太久）：先让私密笔记本上锁、把打开的笔记存上，再告诉服务端。
//     解锁之后接着用，页面上的东西都还在
//   - 别处锁的（另一个标签页、启动时会话就锁着、某个接口返回了 423）：来不及先存。解锁之后重新载入页面，
//     没存上的改动在本地草稿里，打开那篇笔记时会提示恢复
//   - 自己锁屏的途中、或者锁上之后，页面的某个请求得到了 423（服务端先锁了，或者锁屏前刚发出的请求）：
//     页面上可能留着没载入成的内容，和别处锁的一样，解锁之后重新载入
//
// 断网时（2026-12-01 定的）：要锁屏、但告诉服务端那一步连不上时，页面一直盖着，显示「没有网络，联网后继续」
// （offline），不露出内容；联网后由闲置计时重新判断（plugins/screen-lock.client.ts）：超时就锁，期间在别的标签页
// 里操作过、没超时就揭开。盖着的这段时间不算操作，所以联网后刷新页面也还是会锁。
//
// 盖一层（covered，2026-12-01 定的）：自己锁屏时要先存笔记、通知服务端，网络慢时要一两秒，这期间页面先盖住，
// 不露出内容；开着自动锁屏时标签页到了后台也先盖上，回来没超时立刻揭开（plugins/screen-lock.client.ts）
import { useBroadcastChannel } from '@vueuse/core';
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { reauthWithPassword } from '../../auth/core/current-auth';
import { useSessionStore } from '../../auth/core/session.store';
import { normalOpenNotes } from '../../notes/core/unsaved';
import { passkeysGateway } from '../../passkeys/core/passkeys.gateway';
import { reauthWithPasskey } from '../../passkeys/core/passkeys.service';
import { createCredential, getCredential } from '../../passkeys/core/webauthn';
import { api, CLIENT_ERROR, isApiError, unwrap } from '../../shell/core/api';
import { runBeforeScreenLock } from '../../shell/core/lock-signal';

/** 标签页之间的消息 */
type LockMessage = { type: 'lock' } | { type: 'unlock' };
const CHANNEL = 'securenote-screen-lock';

export type LockReason = 'manual' | 'idle' | 'elsewhere';

/** 告诉服务端锁屏。已经锁着算成功；断网时返回 false，其它错误原样抛出 */
async function sendLock(): Promise<boolean> {
    try {
        await unwrap(api.POST('/api/v1/auth/lock'));
    } catch (error) {
        if (isApiError(error) && error.code === CLIENT_ERROR.network) return false;
        // 已经在别处锁上了，结果一样；会话已经失效时由统一的处理回到登录页
        if (!isApiError(error) || error.code !== 'session_locked') throw error;
    }
    return true;
}

export const useScreenLockStore = defineStore('screenLock', () => {
    const session = useSessionStore();
    const locked = ref(false);
    const reason = ref<LockReason | null>(null);
    /**
     * 锁屏不是这个标签页自己做的，或者页面的请求得到过 423：解锁之后重新载入页面。这时页面上的内容已经没用了，
     * 外框直接把它卸掉，免得它在锁屏期间还发请求。标上之后只有登出、重新载入才清：
     * 锁屏途中清掉的话，页面会在锁屏背后重新挂上、再载入一次，得到的全是 423
     */
    const stale = ref(false);
    /** 页面先盖住（还没显示锁屏）：正在锁屏，或者开着自动锁屏时标签页在后台 */
    const covered = ref(false);
    /** 要锁屏、但连不上服务端：一直盖着，等联网后重新判断 */
    const offline = ref(false);
    let locking: Promise<void> | null = null;
    /** 解锁成功时先通知的（闲置计时把解锁记为一次操作，要在通知其它标签页、重新载入之前） */
    const unlockListeners = new Set<() => void>();

    const channel = useBroadcastChannel<LockMessage, LockMessage>({ name: CHANNEL });

    /** 这个标签页锁屏。已经锁着、或者没有登录时什么都不做。 */
    function lock(why: Exclude<LockReason, 'elsewhere'> = 'manual'): Promise<void> {
        if (locked.value || !session.isAuthenticated) return Promise.resolve();
        // 先盖住：下面要存笔记、通知服务端，这期间不露出内容
        covered.value = true;
        locking ??= (async () => {
            // 顺序固定：私密笔记本先上锁（它要趁会话还能用时把改动存上），再把普通区打开的笔记存上，最后才锁会话
            // 这两步断网时失败也不挡住锁屏（各自吞掉错误），没存上的改动留在本机草稿里
            await runBeforeScreenLock();
            await normalOpenNotes.flushAll();
            // 断网：一直盖着，联网后重新判断
            if (!(await sendLock())) {
                offline.value = true;
                return;
            }
            offline.value = false;
            locked.value = true;
            covered.value = false;
            reason.value = why;
            channel.post({ type: 'lock' });
        })().finally(() => {
            locking = null;
            // 没锁上（会话失效之类，断网除外）：揭开
            if (!locked.value && !offline.value) covered.value = false;
        });
        return locking;
    }

    /** 先盖住页面（开着自动锁屏时标签页到了后台）。已经锁着、没有登录时不用 */
    function cover(): void {
        if (!locked.value && session.isAuthenticated) covered.value = true;
    }

    /** 揭开（重新判断过，不用锁）。正在锁屏时不揭开，等锁屏界面换上来 */
    function uncover(): void {
        if (locking) return;
        covered.value = false;
        offline.value = false;
    }

    /** 别处锁的：服务端已经锁上了。私密笔记本照样上锁（这时存不上，没保存的留进草稿）。 */
    function markLocked(): void {
        if (locked.value) return;
        locked.value = true;
        covered.value = false;
        offline.value = false;
        reason.value = 'elsewhere';
        stale.value = true;
        void runBeforeScreenLock();
    }

    /** 页面的请求得到了 423 session_locked。已经自己锁上的，也改成解锁之后重新载入：这个请求要的内容没拿到 */
    function requestRefused(): void {
        if (locked.value) stale.value = true;
        else markLocked();
    }

    /** 解锁成功时调用 listener，返回取消登记的函数 */
    function onUnlock(listener: () => void): () => void {
        unlockListeners.add(listener);
        return () => unlockListeners.delete(listener);
    }

    function finishUnlock(): void {
        for (const listener of unlockListeners) listener();
        channel.post({ type: 'unlock' });
        if (stale.value) {
            window.location.reload();
            return;
        }
        locked.value = false;
        reason.value = null;
    }

    /** 用主密码解锁。密码不对时接口返回 401，试错太多时 423 locked_out，都原样抛出。 */
    async function unlockWithPassword(password: string): Promise<void> {
        await reauthWithPassword(password);
        finishUnlock();
    }

    /** 用 Passkey 解锁。用户在认证器那里取消时抛出 PasskeyCancelledError。 */
    async function unlockWithPasskey(): Promise<void> {
        await reauthWithPasskey({
            gateway: passkeysGateway,
            authenticator: { create: createCredential, get: getCredential },
        });
        finishUnlock();
    }

    /** 登出或者会话失效：锁屏随之结束 */
    function reset(): void {
        locked.value = false;
        covered.value = false;
        offline.value = false;
        reason.value = null;
        stale.value = false;
    }

    watch(channel.data, (message) => {
        if (!message || !session.isAuthenticated) return;
        if (message.type === 'lock') markLocked();
        // 别的标签页解开了：服务端那边已经没锁了，这里重新载入接着用
        else if (message.type === 'unlock' && locked.value) window.location.reload();
    });

    return {
        locked,
        reason,
        stale,
        covered,
        lock,
        cover,
        uncover,
        offline,
        onUnlock,
        markLocked,
        requestRefused,
        unlockWithPassword,
        unlockWithPasskey,
        reset,
    };
});
