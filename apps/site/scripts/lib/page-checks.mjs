// 浏览器检查脚本共用的（scripts/screenshots.mjs、scripts/lightbox.mjs）：盯着一个标签页，把问题记下来。
// - 控制台的报错（被内容安全策略拦下的资源会在这里报出来）和页面里没接住的异常；
// - 发往站外的请求：除了 GitHub 的接口（页头的星标数）和 Cloudflare Web Analytics（线上才有，Cloudflare 插入的）；
// - 站内资源 400 以上的响应（页面本身不算：404 页面的 404 是预期的，由脚本自己核对）。

/** 允许的站外请求（docs/19-decisions.md 的 D36）：页头的星标数，仓库没公开时它返回 404、限流时 403，页面照常，不算问题 */
const GITHUB_API = 'https://api.github.com';
/** Cloudflare Web Analytics：线上 Cloudflare 往页面里插入的统计脚本和它上报的地址 */
const ANALYTICS = ['https://static.cloudflareinsights.com', 'https://cloudflareinsights.com'];

/**
 * @param {import('@playwright/test').Page} tab
 * @param {string} label 问题前面的标记，例如 en-phone-dark
 * @param {string} base 站点的地址
 * @param {string[]} problems 发现的问题追加到这里
 */
export function watchPage(tab, label, base, problems) {
    const origin = new URL(base).origin;
    tab.on('console', (message) => {
        // 「Failed to load resource」由下面的 response 逐个检查：404 页面本身的 404 是预期的
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
            problems.push(`${label}: console error: ${message.text()}`);
        }
    });
    tab.on('pageerror', (error) => problems.push(`${label}: page error: ${error.message}`));
    tab.on('request', (request) => {
        const url = new URL(request.url());
        const allowed = url.origin === GITHUB_API || ANALYTICS.includes(url.origin);
        if (url.origin !== origin && !allowed && url.protocol !== 'data:') {
            problems.push(`${label}: request to another origin: ${request.url()}`);
        }
    });
    tab.on('response', (response) => {
        const isPage = response.request().isNavigationRequest();
        if (!isPage && response.status() >= 400 && new URL(response.url()).origin !== GITHUB_API) {
            problems.push(`${label}: ${response.status()} for ${response.url()}`);
        }
    });
}

/**
 * 懒加载的图片要滚到才加载：一路滚到底再回到顶上，等网络停下来。直接跳（behavior: 'instant'）：页面开着平滑滚动，
 * 每 50 毫秒发一次 scrollTo 时实际位置一路落后，滚不到底，App 截图的第二排没加载，整页截图里是空白的。
 * 每跳一屏再等这一屏里的图片加载完（最多 3 秒）
 * @param {import('@playwright/test').Page} tab
 */
export async function scrollThrough(tab) {
    await tab.evaluate(async () => {
        const pause = () => new Promise((done) => setTimeout(done, 50));
        const loading = () =>
            [...document.images].some((img) => {
                const box = img.getBoundingClientRect();
                const visible = box.bottom > 0 && box.top < window.innerHeight && box.width > 0;
                return visible && !(img.complete && img.naturalWidth > 0);
            });
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo({ top: y, behavior: 'instant' });
            await pause();
            for (const until = Date.now() + 3000; loading() && Date.now() < until;) await pause();
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await tab.waitForLoadState('networkidle');
}
