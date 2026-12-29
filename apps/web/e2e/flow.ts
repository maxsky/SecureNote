// 一条链（e2e/chains.mjs）的公共部分：共用的浏览器上下文和全程记录、--until、开始前认领好的实例，以及链尾的核对。
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import type { LibraryContext } from './library.steps';
import {
    apiHeaders,
    isExpectedConsoleError,
    loadChunkReport,
    packagesIn,
    Recorder,
    resultPath,
    thirdPartyRequests,
    viewportActions,
    viewportOf,
    workerKindOf,
} from './support';

/** 认领密钥：e2e/run.mjs 从仓库根目录的 .dev.vars 读出来，通过环境变量传进来 */
export const SETUP_TOKEN = process.env.E2E_SETUP_TOKEN ?? '';

const resultsDir = resolve(import.meta.dirname, '.results');

/** 一条链：按视口区分的操作、主密码、截图（LibraryContext），加上这条链的全程记录 */
export interface Flow extends LibraryContext {
    readonly recorder: Recorder;
}

/** 输入框。桌面的 data-testid 落在输入组件的外层，移动的直接落在 input 上，两种都认。 */
export const inputOf = (page: Page, testId: string): Locator =>
    page.locator(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`).first();

/**
 * 开始一条链：这个文件里的用例按顺序跑，共用一个浏览器上下文和页面，全程记录请求、控制台错误和内容安全策略违规。
 * claim 为真时，第一条用例之前先在界面上认领实例（随即登录）；shell 那条链自己在用例里走认领和登录。
 * 要在 spec 文件的最外层、注册用例之前调用
 */
export function startFlow({ claim }: { claim: boolean }): Flow {
    test.describe.configure({ mode: 'serial' });

    const password = process.env.E2E_PASSWORD || `端到端测试-${Math.random().toString(36).slice(2, 12)}`;
    const recorder = new Recorder();
    let context: BrowserContext | null = null;
    let page: Page | null = null;
    let origin = '';
    let isMobile = false;

    test.beforeAll(async ({ browser }, testInfo) => {
        expect(SETUP_TOKEN.length, '认领密钥由 e2e/run.mjs 通过环境变量传入').toBeGreaterThanOrEqual(24);
        mkdirSync(resultsDir, { recursive: true });
        isMobile = viewportOf(testInfo.project) === 'mobile';
        origin = new URL(testInfo.project.use.baseURL!).origin;
        context = await browser.newContext();
        await recorder.attach(context);
        page = await context.newPage();
        if (claim) await claimInstance(page, password);
    });

    test.afterAll(async () => {
        await context?.close();
    });

    // yarn e2e --until <文字>：标题里含这段文字的那条跑完之后，这条链后面的全部跳过（e2e/run.mjs 只起含有它的链）。
    // 链里后面的用例要用前面留下的数据，所以不能单跑中间的一条；前面的照常跑，给它准备数据
    const until = process.env.E2E_UNTIL ?? '';
    let reachedUntil = false;
    // Playwright 要求钩子的第一个参数写成解构的形式，这里用不到任何夹具
    // eslint-disable-next-line no-empty-pattern
    test.beforeEach(({}, testInfo) => {
        test.skip(reachedUntil, `--until：已经跑完「${until}」`);
        if (until !== '' && testInfo.title.includes(until)) reachedUntil = true;
    });

    const currentPage = (): Page => {
        if (!page) throw new Error('这条链的页面还没打开（beforeAll 之后才有）');
        return page;
    };
    return {
        recorder,
        page: currentPage,
        context: () => {
            if (!context) throw new Error('这条链的浏览器上下文还没建（beforeAll 之后才有）');
            return context;
        },
        origin: () => origin,
        isMobile: () => isMobile,
        ui: (target: Page = currentPage()) => viewportActions(target, isMobile),
        password: () => password,
        screenshot: (name: string) =>
            currentPage().screenshot({ path: resultPath(`${name}.png`), animations: 'disabled' }),
    };
}

/** 在界面上认领一个全新的实例：认领之后直接进了主界面（已登录），关掉删除 SETUP_TOKEN 的提醒 */
async function claimInstance(page: Page, password: string): Promise<void> {
    await page.goto('/setup');
    await expect(page.getByTestId('setup-page')).toBeVisible();
    await inputOf(page, 'setup-token').fill(SETUP_TOKEN);
    await inputOf(page, 'password').fill(password);
    await inputOf(page, 'password-confirm').fill(password);
    await page.getByTestId('submit').click();
    await expect(page.getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
    const reminder = page.getByText('请到 Cloudflare 控制台删除 SETUP_TOKEN');
    await expect(reminder).toBeVisible();
    await page.getByRole('button', { name: '知道了' }).click();
    await expect(reminder).toBeHidden();
}

/** 链尾的核对：这条链加载过的脚本和样式只有这个视口自己的界面库；全程没有违规、错误和第三方请求 */
export function finishFlow(flow: Flow): void {
    const { recorder } = flow;

    test('桌面加载的脚本里不含 Vant，移动加载的脚本里不含 Naive UI', async () => {
        const isMobile = flow.isMobile();
        const report = loadChunkReport();
        const scripts = [...new Set(recorder.resources.filter((r) => r.type === 'script').map((r) => r.url))];
        // Worker（口令派生、Markdown 预览的解析）是单独打包的，不在清单里；它们不含任何界面库
        const pageScripts = scripts.filter((url) => workerKindOf(url) === null);
        const { packages, unknown } = packagesIn(pageScripts, report);

        expect(pageScripts.length).toBeGreaterThan(3);
        expect(unknown, '加载的每个脚本都应当能在构建清单里找到').toEqual([]);

        const hasVant = [...packages].some((name) => name === 'vant' || name.startsWith('@vant/'));
        const hasNaive = packages.has('naive-ui');
        // 先确认检查方法有效：自己那套界面库确实在清单里被认出来了
        expect(isMobile ? hasVant : hasNaive, '应当加载了这个视口自己的界面库').toBe(true);
        expect(isMobile ? hasNaive : hasVant, '不应当加载另一套界面库').toBe(false);

        // 样式和页面上的元素也核对一遍
        const styles = [...new Set(recorder.resources.filter((r) => r.type === 'stylesheet').map((r) => r.url))];
        if (!isMobile) {
            for (const url of styles)
                expect(await (await flow.page().request.get(url, { headers: apiHeaders })).text(), url).not.toContain(
                    '.van-',
                );
        }
        await expect(
            flow.page().locator(isMobile ? '[class^="n-"], [class*=" n-"]' : '[class^="van-"], [class*=" van-"]'),
        ).toHaveCount(0);
    });

    test('全程没有内容安全策略违规，没有控制台错误，没有发往第三方的请求', async () => {
        const origin = flow.origin();
        expect(recorder.cspViolations).toEqual([]);
        expect(recorder.pageErrors).toEqual([]);
        expect(recorder.consoleErrors.filter((error) => !isExpectedConsoleError(error))).toEqual([]);

        // 确认记录确实在工作：流程里至少有过接口请求和脚本请求
        expect(recorder.requests.some((url) => url.startsWith(`${origin}/api/v1/`))).toBe(true);
        expect(recorder.requests.some((url) => url.startsWith(`${origin}/_nuxt/`))).toBe(true);
        expect(thirdPartyRequests(recorder.requests, origin)).toEqual([]);

        // 最后故意制造一次违规，确认上面的「零违规」不是因为记录没有生效：
        // 策略只放行哈希对得上的内联脚本，往页面里插一段别的内联脚本应当被拦下，并被记录到
        const executed = await flow.page().evaluate(() => {
            const script = document.createElement('script');
            script.textContent = 'window.__e2eInlineScriptRan = true;';
            document.head.append(script);
            script.remove();
            return (window as unknown as { __e2eInlineScriptRan?: boolean }).__e2eInlineScriptRan === true;
        });
        expect(executed, '没有被放行的内联脚本不应当执行').toBe(false);
        await expect.poll(() => recorder.cspViolations.length).toBe(1);
        expect(recorder.cspViolations[0]).toMatchObject({ directive: 'script-src-elem', blockedUri: 'inline' });
    });
}
