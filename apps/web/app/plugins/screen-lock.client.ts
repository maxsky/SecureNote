// 锁屏：启动时会话就锁着的、别处锁的，在这里接上；锁屏和帮助的快捷键、闲置自动锁屏也在这里（docs/07-auth.md 第 6.1 节）。
import { defineNuxtPlugin } from '#app';
import { useEventListener, useIntervalFn, useThrottleFn } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { watch } from 'vue';
import { useSessionStore } from '../features/auth/core/session.store';
import { AUTO_LOCK_LIMIT_KEY, IdleLock, LAST_ACTIVE_KEY } from '../features/lock/core/idle-lock';
import { useScreenLockStore } from '../features/lock/core/screen-lock.store';
import { usePreferencesStore } from '../features/settings/core/preferences.store';
import { api, CLIENT_ERROR, isApiError, unwrap } from '../features/shell/core/api';
import { recordingShortcut, SHORTCUTS, showShortcutHelp } from '../features/shell/core/shortcuts';
import { matchesShortcut } from '../utils/helper/shortcut';

/** 偏好里的取值换成毫秒。off 是不自动锁 */
const AUTO_LOCK_MS: Record<string, number> = {
    off: 0,
    '1m': 60_000,
    '5m': 5 * 60_000,
    '10m': 10 * 60_000,
    '15m': 15 * 60_000,
    '30m': 30 * 60_000,
    '1h': 60 * 60_000,
};

export default defineNuxtPlugin(() => {
    const sessionStore = useSessionStore();
    const { session } = storeToRefs(sessionStore);
    const screenLock = useScreenLockStore();
    const preferences = usePreferencesStore();
    const active = () => session.value !== null && !screenLock.locked;

    // 启动时会话就锁着（刷新了页面、在新标签页打开）；登出或会话失效时锁屏随之结束
    watch(
        () => [session.value?.id ?? null, session.value?.locked ?? false] as const,
        ([id, locked]) => {
            if (id === null) {
                screenLock.reset();
            } else if (locked) {
                screenLock.markLocked();
            } else {
                void preferences.ensureLoaded();
            }
        },
        { immediate: true },
    );

    useEventListener(
        window,
        'keydown',
        (event: KeyboardEvent) => {
            if (!active() || recordingShortcut.value) return;
            if (matchesShortcut(event, preferences.preferences.lock_shortcut)) {
                event.preventDefault();
                void screenLock.lock('manual');
            } else if (matchesShortcut(event, SHORTCUTS.help)) {
                event.preventDefault();
                void showShortcutHelp.trigger();
            }
        },
        { capture: true },
    );

    // 闲置自动锁屏（规则见 features/lock/core/idle-lock.ts）。最后操作时间同一个浏览器的标签页共用；
    // 打开页面、回到前台、回来后的第一下操作都先按实际过去了多久判断，超时就锁。前台时每 15 秒查一次。
    // 闲置时长的设置也记在本机：重新载入的页面不用等读到偏好，会话一确认就能判断，页面画出来之前就盖上
    const storage = {
        read(key: string): number | null {
            try {
                const value = Number(window.localStorage.getItem(key));
                return Number.isFinite(value) && value > 0 ? value : null;
            } catch {
                return null;
            }
        },
        write(key: string, value: number): void {
            try {
                window.localStorage.setItem(key, String(value));
            } catch {
                // 存不了（隐私模式的空间满了之类）：只按这个标签页自己知道的算
            }
        },
    };
    let rememberedLimit = storage.read(AUTO_LOCK_LIMIT_KEY);
    const limit = () =>
        preferences.loaded ? (AUTO_LOCK_MS[preferences.preferences.auto_lock] ?? 0) : (rememberedLimit ?? 0);
    const idle = new IdleLock({
        now: () => Date.now(),
        limit,
        active,
        lock: () => void screenLock.lock('idle'),
        readShared: () => storage.read(LAST_ACTIVE_KEY),
        writeShared: (at) => storage.write(LAST_ACTIVE_KEY, at),
        // 告诉服务端有操作（D39）。服务端已经因闲置锁上时返回 423，由统一的处理换成锁屏。
        // 只有断网算没送到（下一下操作再报）；服务端回了错误的不重报，免得出故障时每下操作都发
        report: async () => {
            try {
                await unwrap(api.POST('/api/v1/auth/activity'));
                return true;
            } catch (error) {
                return !(isApiError(error) && error.code === CLIENT_ERROR.network);
            }
        },
    });
    // 回来了、或者断网时没锁成：重新判断，没超时就揭开
    const returned = () => {
        if (!idle.check()) screenLock.uncover();
    };
    // 操作很密时一秒算一次就够；第一下立刻算（离开很久后回来的第一下要先判断要不要锁）
    // 断网时没锁成、一直盖着的：有操作、定时检查时都重新判断（联网了就锁上，期间别的标签页里有过操作就揭开）
    const onActivity = useThrottleFn(() => (screenLock.offline ? returned() : idle.activity()), 1000, false, true);
    for (const event of ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'] as const) {
        useEventListener(window, event, onActivity, { passive: true, capture: true });
    }
    // 开着自动锁屏时，标签页到后台就先盖上（下面）；回来时没超时立刻揭开，超时就一直盖着直到锁屏界面换上来
    useEventListener(document, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') returned();
        else if (limit() > 0 && active()) screenLock.cover();
    });
    // 从往返缓存里恢复的页面（手机浏览器的返回）不会触发 visibilitychange
    useEventListener(window, 'pageshow', (event: PageTransitionEvent) => {
        if (event.persisted) returned();
    });
    useIntervalFn(() => (screenLock.offline ? returned() : idle.check()), 15_000);
    // 解锁算一次操作（要在通知其它标签页、重新载入之前记下）
    screenLock.onUnlock(() => idle.unlocked());
    // 联网了：断网时没锁成、一直盖着的，重新判断（超时就锁，没超时就揭开）。没收到这个事件时，定时检查也会重试
    useEventListener(window, 'online', () => {
        if (screenLock.offline) returned();
    });
    // 读到的设置记在本机，下次打开页面时用
    watch(
        () => [preferences.loaded, preferences.preferences.auto_lock] as const,
        ([loaded, value]) => {
            if (!loaded) return;
            rememberedLimit = AUTO_LOCK_MS[value] ?? 0;
            storage.write(AUTO_LOCK_LIMIT_KEY, rememberedLimit);
        },
        { immediate: true },
    );
    // 打开页面算一次「进入」：登录着没锁、知道闲置多久锁（读到了偏好，或者本机记着开了自动锁屏）时，
    // 距记下的最后操作时间超时就锁，没超时算一次操作。手机浏览器把回收了的标签页重新载入时，离开得太久就在这里锁上。
    // 会话一确认就判断，页面还没画出来；之后闲置时长改了、登录或解锁了，再按记下的时间判断一次
    let opened = false;
    watch(
        () => [preferences.loaded, preferences.preferences.auto_lock, active()] as const,
        ([loaded, , isActive]) => {
            if (!isActive || (!loaded && !(rememberedLimit ?? 0))) return;
            if (opened) {
                idle.check();
            } else {
                opened = true;
                idle.opened();
            }
        },
        { immediate: true },
    );
});
