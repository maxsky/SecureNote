// 锁屏的状态（features/lock/core/screen-lock.store.ts，docs/07-auth.md 第 6.1 节）：
// 解锁之后什么时候接着用、什么时候要重新载入页面。
import type { Session } from '@securenote/api-contract';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useSessionStore } from '../app/features/auth/core/session.store';
import { useScreenLockStore } from '../app/features/lock/core/screen-lock.store';
import { trackOpenNote } from '../app/features/notes/core/unsaved';
import { api, observeApiErrors, unwrap } from '../app/features/shell/core/api';
import { createApiGuard } from '../app/features/shell/core/api-guard';

/** 标签页之间的消息：data 是收到的，post 记下发出的 */
const tabs = vi.hoisted(() => ({ data: null as unknown as { value: unknown }, post: vi.fn() }));

vi.mock('@vueuse/core', async (original) => ({
    ...(await original<typeof import('@vueuse/core')>()),
    useBroadcastChannel: () => tabs,
}));
// 解锁的两条路：验证本身有各自的测试，这里都当作通过
vi.mock('../app/features/auth/core/current-auth', () => ({ reauthWithPassword: vi.fn(async () => undefined) }));
vi.mock('../app/features/passkeys/core/passkeys.service', () => ({ reauthWithPasskey: vi.fn(async () => undefined) }));

const reload = vi.fn();
const stopTracking: (() => void)[] = [];

/** 一次得到 423 session_locked 的接口调用，和真的一样先经过统一的错误处理 */
async function refused(): Promise<void> {
    await unwrap(
        Promise.resolve({
            error: { error: { code: 'session_locked', message: 'The screen is locked; unlock it first' } },
            response: new Response(null, { status: 423 }),
        }),
    );
}

/** 替换「告诉服务端锁屏」的那个请求。服务端锁着时它也照常成功（204） */
function onSendLock(respond: () => Promise<unknown>): void {
    vi.spyOn(api, 'POST').mockImplementation((async () => {
        await respond();
        return { response: new Response(null, { status: 204 }) };
    }) as unknown as typeof api.POST);
}

function setup() {
    setActivePinia(createPinia());
    useSessionStore().set({ id: 's1', locked: false } as unknown as Session);
    const store = useScreenLockStore();
    // 接线和 plugins/api-guard.client.ts 一样
    observeApiErrors(
        createApiGuard({
            isAuthenticated: () => true,
            clearSession: () => undefined,
            currentRoute: () => ({ fullPath: '/', isPublic: false }),
            redirect: () => undefined,
            markWriteProtected: () => undefined,
            markQuotaExhausted: () => undefined,
            sessionLocked: () => store.requestRefused(),
        }),
    );
    return store;
}

beforeEach(() => {
    tabs.data = ref(null);
    vi.stubGlobal('window', { location: { reload } });
});

afterEach(() => {
    for (const stop of stopTracking.splice(0)) stop();
    observeApiErrors(null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    reload.mockClear();
    tabs.post.mockClear();
});

type Store = ReturnType<typeof useScreenLockStore>;
const WAYS: [string, (store: Store) => Promise<void>][] = [
    ['主密码', (store) => store.unlockWithPassword('主密码')],
    ['Passkey', (store) => store.unlockWithPasskey()],
];

describe.each(WAYS)('锁屏之后用%s解锁', (_way, unlock) => {
    it('这个标签页自己锁的：页面一直留着，解锁之后不重新载入', async () => {
        const store = setup();
        onSendLock(async () => undefined);
        await store.lock('manual');
        expect(store.locked).toBe(true);
        expect(store.stale).toBe(false);
        expect(tabs.post).toHaveBeenCalledWith({ type: 'lock' });

        await unlock(store);
        expect(store.locked).toBe(false);
        expect(reload).not.toHaveBeenCalled();
    });

    it('服务端已经先锁了，锁屏之前存笔记得到 423：页面卸掉之后不再挂回来，解锁之后重新载入', async () => {
        const store = setup();
        onSendLock(async () => undefined);
        stopTracking.push(trackOpenNote({ flush: refused, abandon: vi.fn() }));
        await store.lock('idle');
        expect(store.locked).toBe(true);
        expect(store.stale).toBe(true);
        // 是这个标签页闲置锁的，锁屏上照实说
        expect(store.reason).toBe('idle');

        await unlock(store);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('告诉服务端锁屏的时候，另一个请求先得到 423：解锁之后重新载入', async () => {
        const store = setup();
        onSendLock(() => refused().catch(() => undefined));
        await store.lock('idle');
        expect(store.stale).toBe(true);

        await unlock(store);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('锁屏之前发出的请求锁上之后才得到 423：解锁之后重新载入', async () => {
        const store = setup();
        onSendLock(async () => undefined);
        await store.lock('manual');
        await refused().catch(() => undefined);
        expect(store.reason).toBe('manual');

        await unlock(store);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('别处锁的（接口返回 423）：解锁之后重新载入', async () => {
        const store = setup();
        await refused().catch(() => undefined);
        expect(store.locked).toBe(true);
        expect(store.stale).toBe(true);
        expect(store.reason).toBe('elsewhere');

        await unlock(store);
        expect(reload).toHaveBeenCalledOnce();
    });
});

describe('多个标签页、断网', () => {
    it('自己锁上之后收到别的标签页也锁了的消息：页面留着；别的标签页解锁时重新载入', async () => {
        const store = setup();
        onSendLock(async () => undefined);
        await store.lock('idle');
        tabs.data.value = { type: 'lock' };
        await nextTick();
        expect(store.stale).toBe(false);
        expect(store.reason).toBe('idle');

        tabs.data.value = { type: 'unlock' };
        await nextTick();
        expect(reload).toHaveBeenCalledOnce();
    });

    it('正在锁屏时收到别的标签页锁了的消息：页面卸掉之后不再挂回来', async () => {
        const store = setup();
        onSendLock(async () => {
            tabs.data.value = { type: 'lock' };
            await nextTick();
        });
        await store.lock('idle');
        expect(store).toMatchObject({ locked: true, stale: true });
    });

    it('别的标签页锁了：跟着锁上，页面卸掉', async () => {
        const store = setup();
        tabs.data.value = { type: 'lock' };
        await nextTick();
        expect(store.locked).toBe(true);
        expect(store.stale).toBe(true);
    });

    it('连不上服务端：一直盖着，不算锁上，页面留着', async () => {
        const store = setup();
        onSendLock(() => Promise.reject(new TypeError('Failed to fetch')));
        await store.lock('idle');
        expect(store).toMatchObject({ locked: false, stale: false, covered: true, offline: true });
        store.uncover();
        expect(store).toMatchObject({ covered: false, offline: false });
    });

    it('登出：锁屏随之结束，下一次自己锁不重新载入', async () => {
        const store = setup();
        await refused().catch(() => undefined);
        store.reset();
        expect(store).toMatchObject({ locked: false, stale: false, reason: null });
        onSendLock(async () => undefined);
        await store.lock('manual');
        await store.unlockWithPassword('主密码');
        expect(reload).not.toHaveBeenCalled();
    });
});
