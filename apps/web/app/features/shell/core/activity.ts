// 「页面正在等东西」：顶部的加载进度条据此显示（docs/14-web-client.md 第 4.1 节）。
//
// 算进来的：换页面（包括按需下载页面的代码）、用户等着看结果的接口请求（打开笔记、读列表、提交表单……）。
// 不算的：后台的同步和探测、自动保存、附件的上传下载（它们各有自己的进度或状态）。
// 很快就完成的不显示：超过 SHOW_AFTER_MS 还没完才出现，免得每次点击都闪一下。
import { computed, ref } from 'vue';

export const SHOW_AFTER_MS = 150;

const pending = ref(0);

/** 有没有正在等的东西 */
export const busy = computed(() => pending.value > 0);

/** 开始等一件事，返回「等完了」。重复调用返回的函数只算一次。 */
export function beginActivity(): () => void {
    pending.value++;
    let ended = false;
    return () => {
        if (ended) return;
        ended = true;
        pending.value--;
    };
}

/** 后台的请求：不让进度条出现 */
const BACKGROUND: { method?: string; path: RegExp }[] = [
    // 同步：探测、拉取变化、取正文、推送（私密笔记本的保存也走它）
    { path: /^\/api\/v1\/sync\// },
    // 自动保存：正文和标题
    { method: 'PUT', path: /^\/api\/v1\/notes\/[^/]+\/content$/ },
    { method: 'PATCH', path: /^\/api\/v1\/notes\/[^/]+$/ },
    // 附件的分片上传有自己的进度
    { method: 'PUT', path: /^\/api\/v1\/attachments\// },
];

/** 这个请求要不要让进度条出现。 */
export function isForegroundRequest(method: string, path: string): boolean {
    const upper = method.toUpperCase();
    return !BACKGROUND.some((rule) => rule.path.test(path) && (!rule.method || rule.method === upper));
}

/** 给接口客户端用的 fetch：前台的请求进行期间算作「正在等」。 */
export const trackedFetch = (input: Request): Promise<Response> => {
    if (!isForegroundRequest(input.method, new URL(input.url, 'http://x').pathname)) return fetch(input);
    const end = beginActivity();
    return fetch(input).finally(end);
};

/** 进度条本身：桌面是 Naive UI 的 useLoadingBar() */
export interface ProgressBar {
    start(): void;
    finish(): void;
}

/** 把「正在等」接到进度条上：等的时间超过 SHOW_AFTER_MS 才出现，等完就收起。 */
export function bindProgressBar(bar: ProgressBar, watchBusy: (callback: (now: boolean) => void) => void): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shown = false;
    watchBusy((now) => {
        if (now) {
            timer ??= setTimeout(() => {
                timer = null;
                shown = true;
                bar.start();
            }, SHOW_AFTER_MS);
            return;
        }
        if (timer) clearTimeout(timer);
        timer = null;
        if (shown) bar.finish();
        shown = false;
    });
}
