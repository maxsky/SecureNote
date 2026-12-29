// 「返回先关掉盖在上面的那一层」接到页面上（D49，只有手机界面用）：流程在 layer-history.ts，这里接浏览器的历史和路由。
//
// 压记录用路由的 push（force，同一个地址；标记放在历史记录的 state 里），路由自己的记账（第几条、前后是谁）
// 跟着对，导航栏的「返回」（useLibraryNav().up）照旧能判断上一条是不是上一级。地址不变，页面不重新创建，
// 列表的滚动位置也不受影响。
import { onBeforeUnmount, type Ref, watch } from 'vue';
import { type Router, useRouter } from 'vue-router';
import { createLayerHistory, type LayerHistory, type LayerTicket } from './layer-history';

/** 历史记录的 state 里放标记的键 */
const STATE_KEY = 'snLayer';
/** 后退之后最多等这么久的 popstate，等不到就算没退 */
const BACK_TIMEOUT_MS = 1000;

interface StoredMark {
    mark: string;
    /** 压的时候的地址：路由的 replace 会把 state 原样带到新地址上，地址对不上的不算 */
    path: string;
}

const currentPath = () => window.location.pathname + window.location.search + window.location.hash;

function readMark(): string | null {
    const state: unknown = window.history.state;
    if (typeof state !== 'object' || state === null) return null;
    const stored = (state as Record<string, unknown>)[STATE_KEY] as Partial<StoredMark> | undefined;
    if (typeof stored?.mark !== 'string' || stored.path !== currentPath()) return null;
    return stored.mark;
}

let shared: LayerHistory | null = null;

/** 整个页面共用一份：几层可以叠着开（全屏阅读里再开目录），返回时一层层关 */
function layerHistory(router: Router): LayerHistory {
    if (shared) return shared;
    // 标记要和刷新之前留下的分开：每次打开页面换一个前缀
    const session = Math.random().toString(36).slice(2, 10);
    let count = 0;
    const history = createLayerHistory(
        {
            currentMark: readMark,
            async push(mark) {
                const route = router.currentRoute.value;
                const state = { [STATE_KEY]: { mark, path: currentPath() } satisfies StoredMark };
                try {
                    const failure = await router.push({
                        path: route.path,
                        query: route.query,
                        hash: route.hash,
                        force: true,
                        state,
                    });
                    return !failure;
                } catch (error) {
                    console.warn('Could not add a history entry for the open layer', error);
                    return false;
                }
            },
            back(steps) {
                return new Promise((resolve) => {
                    const done = (moved: boolean) => {
                        window.clearTimeout(timer);
                        window.removeEventListener('popstate', onPop);
                        resolve(moved);
                    };
                    const onPop = () => done(true);
                    const timer = window.setTimeout(() => done(false), BACK_TIMEOUT_MS);
                    window.addEventListener('popstate', onPop);
                    router.go(-steps);
                });
            },
        },
        () => `${session}-${++count}`,
    );
    // 先于上面后退时临时挂的监听：等后退的那边收到 popstate 时，这里已经把退掉的层关好了
    window.addEventListener('popstate', () => history.popped());
    history.recover();
    shared = history;
    return history;
}

/**
 * open 变成 true 时往历史里压一条，返回（浏览器的后退）时调 close 关掉；别的原因关掉（open 变回 false、
 * 组件卸载）时把那条退掉。要在组件的 setup 里调用
 */
export function useCloseOnBack(open: Readonly<Ref<boolean>>, close: () => void): void {
    const history = layerHistory(useRouter());
    let ticket: LayerTicket | null = null;
    const release = () => {
        if (ticket) history.closed(ticket);
        ticket = null;
    };
    watch(
        open,
        (now) => {
            if (now && !ticket) ticket = history.opened(close);
            else if (!now) release();
        },
        { immediate: true, flush: 'sync' },
    );
    onBeforeUnmount(release);
}
