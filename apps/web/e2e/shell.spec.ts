// 应用外壳的端到端测试：认领 → 主界面 → 登出 → 重置主密码页 → 登录，桌面视口和移动视口各走一遍。
//
// 这是 shell 那条链（e2e/chains.mjs），用一个全新的实例（由 e2e/run.mjs 启动），和另外几条链同时跑。
// 链内的用例共用一个页面，按顺序构成一条完整的流程，所以是串行的：前面的失败了，后面的没有意义。
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Browser, type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { contentSecurityPolicy, inlineScriptHashes } from '../scripts/lib/headers.mjs';
import { registerAccountTests } from './account.steps';
import { finishFlow, inputOf, SETUP_TOKEN, startFlow } from './flow';
import { registerNotifyTests } from './notify.steps';
import { registerShareTests } from './share.steps';
import {
    apiHeaders,
    loadChunkReport,
    packagesIn,
    Recorder,
    resultPath,
    rewriteJson,
    runVariant,
    sizeOf,
    type LoadedResource,
    viewportActions,
    viewportOf,
    workerKindOf,
} from './support';

const resultsDir = resolve(import.meta.dirname, '.results');

// 这条链（e2e/chains.mjs 的 shell）：从全新的实例开始，在界面上认领、登出、登录；然后是分享、账号、邮件通知；
// 最后是响应头、伪造响应的几个界面和首屏体积
const flow = startFlow({ claim: false });
const PASSWORD = flow.password();
const recorder = flow.recorder;

let context: BrowserContext;
let page: Page;
let origin: string;
let isMobile: boolean;
/** 各个首屏加载的文件，最后汇总成体积报告。 */
const firstScreens: Record<string, LoadedResource[]> = {};

test.beforeAll(() => {
    context = flow.context();
    page = flow.page();
    origin = flow.origin();
    isMobile = flow.isMobile();
});

/** 输入框。桌面的 data-testid 落在输入组件的外层，移动的直接落在 input 上，两种都认。 */
const field = (testId: string): Locator => inputOf(page, testId);

const submitButton = (): Locator => page.getByTestId('submit');
const formError = (): Locator => page.getByTestId('form-error');
const homePage = (): Locator => page.getByTestId('home-page');

// 动画直接跳到结束：对话框、动作面板的淡入淡出和进度条的过渡不会截成半透明的样子
const screenshot = (name: string) => flow.screenshot(name);

/** 提交表单，并记下提交按钮在等待期间显示过的文字，用来确认界面给出了加载状态。 */
async function submitAndWatchButton(): Promise<() => Promise<string[]>> {
    await submitButton().evaluate((button) => {
        const seen = new Set<string>();
        const record = () => seen.add((button.textContent ?? '').trim());
        new MutationObserver(record).observe(button, { subtree: true, childList: true, characterData: true });
        (window as unknown as { __e2eButtonTexts: Set<string> }).__e2eButtonTexts = seen;
    });
    await submitButton().click();
    return () => page.evaluate(() => [...(window as unknown as { __e2eButtonTexts: Set<string> }).__e2eButtonTexts]);
}

/** 在一个没有缓存的新上下文里打开一个路径，返回它加载的文件。用来量首屏体积。 */
async function measureFirstScreen(browser: Browser, path: string, signedIn: boolean): Promise<LoadedResource[]> {
    const fresh = await browser.newContext(signedIn ? { storageState: await context.storageState() } : {});
    const freshRecorder = new Recorder();
    await freshRecorder.attach(fresh);
    try {
        const freshPage = await fresh.newPage();
        await freshPage.goto(path);
        await freshPage.waitForLoadState('networkidle');
        await expect(freshPage.getByTestId(signedIn ? 'home-page' : 'login-page')).toBeVisible();
    } finally {
        await fresh.close();
    }
    // 这些上下文里发生的事也并入全程记录，一起接受检查
    recorder.requests.push(...freshRecorder.requests);
    recorder.resources.push(...freshRecorder.resources);
    recorder.cspViolations.push(...freshRecorder.cspViolations);
    recorder.consoleErrors.push(...freshRecorder.consoleErrors);
    recorder.pageErrors.push(...freshRecorder.pageErrors);
    return freshRecorder.resources;
}

// ---------------------------------------------------------------- 流程

test('视口与设备判定符合预期', async () => {
    const viewport = page.viewportSize();
    if (isMobile) expect(viewport!.width).toBeLessThan(768);
    else expect(viewport!.width).toBeGreaterThanOrEqual(1024);
});

test('全新实例：打开 / 被带到认领页', async () => {
    const before = recorder.resources.length;
    await page.goto('/');
    await expect(page).toHaveURL(`${origin}/setup`);
    await expect(page.getByTestId('setup-page')).toBeVisible();
    await page.waitForLoadState('networkidle');
    firstScreens.setup = recorder.resources.slice(before);

    // 载入的是这个视口对应的那套界面
    await expect(page.locator('.van-nav-bar')).toHaveCount(isMobile ? 1 : 0);
    await expect(page.locator('.n-card')).toHaveCount(isMobile ? 0 : 1);
    await screenshot('1-setup');

    // 初次使用时在认领页上选语言：默认按浏览器的语言（这里是中文），换成英文后页面重新载入；再换回中文
    const languages = page.getByTestId('setup-language');
    await languages.getByText('English', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByTestId('setup-page')).toContainText('Claim instance');
    await screenshot('1b-setup-english');
    await page.getByTestId('setup-language').getByText('简体中文', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.getByTestId('setup-page')).toContainText('认领实例');
});

test('认领页：显示数据库和附件各在哪个区域，取不到时不显示；机密没配好时说明去哪里改（接口响应是伪造的）', async ({
    browser,
}) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        const regionsBlock = isolatedPage.getByTestId('setup-regions');
        // 本地的实例取不到区域：查询结果里没有，部署脚本也没有注入
        await isolatedPage.goto('/setup');
        await expect(isolatedPage.getByTestId('setup-page')).toBeVisible();
        await expect(regionsBlock).toHaveCount(0);

        let attachments = true;
        await rewriteJson<{ capabilities: string[] }>(isolatedPage, '**/api/v1/meta', (meta) => ({
            ...meta,
            capabilities: meta.capabilities.filter((name) => attachments || name !== 'attachments'),
            storage_regions: { database: 'APAC', attachments: attachments ? 'WEUR' : null },
        }));
        await isolatedPage.reload();
        await expect(isolatedPage.getByTestId('region-database')).toContainText('亚太');
        await expect(isolatedPage.getByTestId('region-attachments')).toContainText('西欧');

        attachments = false;
        await isolatedPage.reload();
        await expect(isolatedPage.getByTestId('region-attachments')).toContainText('未启用');

        // 帮助在新标签页里打开，停在换区域的那一节。不真的访问官网
        await isolated.route('https://securenote.maxsky.cc/**', (route) =>
            route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>help</title>' }),
        );
        const [help] = await Promise.all([isolated.waitForEvent('page'), regionsBlock.getByText('怎么换区域').click()]);
        await expect
            .poll(() => decodeURI(help.url()))
            .toBe('https://securenote.maxsky.cc/zh/help/deploy/#已经在用了想换区域');
        await help.close();

        await isolatedPage.route('**/api/v1/setup', (route) => route.fulfill(errorResponse(503, 'not_configured')));
        await fieldIn(isolatedPage, 'setup-token').fill(SETUP_TOKEN);
        await fieldIn(isolatedPage, 'password').fill(PASSWORD);
        await fieldIn(isolatedPage, 'password-confirm').fill(PASSWORD);
        await isolatedPage.getByTestId('submit').click();
        await expect(isolatedPage.getByTestId('form-error')).toContainText('设置 → 运行时变量和密钥');
        await expect(regionsBlock).toBeVisible();
    } finally {
        await isolated.close();
    }
});

test('认领：两次输入的主密码不一致时不提交', async () => {
    const before = recorder.requests.length;
    await field('setup-token').fill(SETUP_TOKEN);
    await field('password').fill(PASSWORD);
    await field('password-confirm').fill(`${PASSWORD}x`);
    await submitButton().click();
    await expect(page.getByText('两次输入的主密码不一致')).toBeVisible();
    expect(recorder.requests.slice(before).filter((url) => url.includes('/api/'))).toEqual([]);
});

test('认领：错误的认领密钥失败并看到提示', async () => {
    await field('setup-token').fill('这不是正确的认领密钥');
    await field('password').fill(PASSWORD);
    await field('password-confirm').fill(PASSWORD);
    const buttonTexts = await submitAndWatchButton();

    await expect(formError()).toContainText('认领密钥不正确');
    await expect(page).toHaveURL(`${origin}/setup`);
    // 派生期间界面显示了加载状态
    expect(await buttonTexts()).toContain('正在派生密钥…');
    // 口令派生是在本站的 Web Worker 里做的，没有占用主线程
    expect(recorder.workers.length).toBeGreaterThanOrEqual(1);
    for (const url of recorder.workers) {
        expect(new URL(url).origin).toBe(origin);
        expect(workerKindOf(url)).toBe('kdf.worker');
    }
    await screenshot('2-setup-error');
});

test('认领：正确的认领密钥成功，进入主界面，并提示删除 SETUP_TOKEN', async () => {
    await field('setup-token').fill(SETUP_TOKEN);
    await field('password').fill(PASSWORD);
    await field('password-confirm').fill(PASSWORD);
    await submitButton().click();

    await expect(page).toHaveURL(`${origin}/`);
    await expect(homePage()).toBeVisible();
    await expect(page.getByText('请到 Cloudflare 控制台删除 SETUP_TOKEN')).toBeVisible();
    await screenshot('3-home-reminder');
    await page.getByRole('button', { name: '知道了' }).click();
    await expect(page.getByText('请到 Cloudflare 控制台删除 SETUP_TOKEN')).toBeHidden();
    // 认领时选的语言存进了服务器上的偏好
    const preferences = (await (await page.request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
        language: string;
    };
    expect(preferences.language).toBe('zh-CN');
});

test('主界面：桌面的顶栏显示设备名，鼠标移上去才显示会话的到期时间；移动端不显示', async () => {
    if (isMobile) {
        await expect(page.getByTestId('session-device')).toHaveCount(0);
        await expect(page.getByTestId('session-expires')).toHaveCount(0);
    } else {
        await expect(page.getByTestId('session-device')).toContainText(
            /(Chrome|Chromium|Safari) · (Windows|macOS|Linux)/,
        );
        await expect(page.getByTestId('session-expires')).toHaveCount(0);
        await page.getByTestId('session-device').hover();
        await expect(page.getByTestId('session-expires')).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
        await page.mouse.move(0, 0);
    }

    // 会话令牌在 HttpOnly 的 cookie 里，页面脚本读不到
    const cookies = await context.cookies();
    const session = cookies.find((cookie) => cookie.name === '__Host-sn_session');
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(await page.evaluate(() => document.cookie)).not.toContain('sn_session');

    if (isMobile) {
        // 底部两个标签；搜索和私密笔记本不是标签，入口在首页的导航栏上
        await expect(page.getByTestId('tabbar').locator('.van-tabbar-item')).toHaveText(['笔记', '设置']);
        await expect(page.getByTestId('list-search')).toBeVisible();
        await expect(page.getByTestId('open-vault')).toBeVisible();
    } else {
        for (const pane of ['pane-folders', 'pane-notes', 'pane-editor']) {
            await expect(page.getByTestId(pane)).toBeVisible();
        }
    }
    await screenshot('4-home');
});

test('登出后回到登录页', async () => {
    await viewportActions(page, isMobile).logout();

    await expect(page).toHaveURL(`${origin}/login`);
    await expect(page.getByTestId('login-page')).toBeVisible();
    expect((await context.cookies()).find((cookie) => cookie.name === '__Host-sn_session')).toBeUndefined();

    // 登出之后主界面进不去了
    await page.goto('/');
    await expect(page).toHaveURL(`${origin}/login`);
    await expect(page.getByTestId('login-page')).toBeVisible();
    // 「访问地址」前面的图标和文字对齐：移动端是单元格左边的图标对齐标题的第一行，桌面是图标和文字垂直居中
    const originRow = page.getByTestId('login-origin');
    const originIcon = (await originRow.locator('.iconify').first().boundingBox())!;
    const originText = (await originRow
        .locator(isMobile ? '.van-cell__title > span' : 'span:not(.iconify)')
        .first()
        .boundingBox())!;
    expect(Math.abs(originIcon.y + originIcon.height / 2 - (originText.y + originText.height / 2))).toBeLessThanOrEqual(
        2,
    );
    await screenshot('5-login');
});

test('忘记主密码：从登录页进入重置页，表单有校验，可以返回', async () => {
    const before = recorder.requests.length;
    await page.getByTestId('forgot-password').click();
    await expect(page).toHaveURL(`${origin}/recover`);
    await expect(page.getByTestId('recover-page')).toBeVisible();

    // 什么都不填就提交：三个字段都有提示，没有发出任何接口请求
    await submitButton().click();
    await expect(page.getByText('请输入重置密钥')).toBeVisible();
    await expect(page.getByText('请输入主密码')).toBeVisible();
    await field('reset-token').fill('某个重置密钥');
    await field('password').fill(PASSWORD);
    await field('password-confirm').fill(`${PASSWORD}x`);
    await submitButton().click();
    await expect(page.getByText('两次输入的主密码不一致')).toBeVisible();
    expect(recorder.requests.slice(before).filter((url) => url.includes('/api/'))).toEqual([]);
    await screenshot('5b-recover');

    await page.getByText('返回登录', { exact: true }).click();
    await expect(page).toHaveURL(`${origin}/login`);
    await expect(page.getByTestId('login-page')).toBeVisible();
});

test('登录：错误的主密码看到提示', async () => {
    await field('password').fill(`${PASSWORD}-不对`);
    await submitButton().click();
    await expect(formError()).toContainText('主密码不正确');
    await expect(page).toHaveURL(`${origin}/login`);
    await screenshot('6-login-error');
});

test('登录：正确的主密码成功，刷新后仍然是登录状态', async () => {
    await field('password').fill(PASSWORD);
    const buttonTexts = await submitAndWatchButton();
    await expect(page).toHaveURL(`${origin}/`);
    await expect(homePage()).toBeVisible();
    expect(await buttonTexts()).toContain('正在派生密钥…');
    // 认领的提醒只在认领之后出现一次
    await expect(page.getByText('请到 Cloudflare 控制台删除 SETUP_TOKEN')).toHaveCount(0);

    await page.reload();
    await expect(page).toHaveURL(`${origin}/`);
    await expect(homePage()).toBeVisible();
    if (!isMobile) await expect(page.getByTestId('session-device')).toContainText('·');

    // 已登录时，登录页和认领页都回到主界面
    for (const path of ['/login', '/setup']) {
        await page.goto(path);
        await expect(page).toHaveURL(`${origin}/`);
        await expect(homePage()).toBeVisible();
    }
});

// ---------------------------------------------------------------- 分享

registerShareTests(flow);

// ---------------------------------------------------------------- Passkey、锁屏、快捷键、导出与导入

registerAccountTests(flow);

// ---------------------------------------------------------------- 邮件通知

registerNotifyTests(flow);

// ---------------------------------------------------------------- 全程检查

test('响应头：页面带内容安全策略，接口返回 JSON', async ({ request }) => {
    const index = await request.get('/');
    const html = await index.text();
    expect(index.status()).toBe(200);
    expect(index.headers()['content-type']).toContain('text/html');

    // 策略里的哈希必须正好是页面里那几段内联脚本的哈希
    const csp = index.headers()['content-security-policy'];
    const hashes = inlineScriptHashes(html);
    expect(hashes.length).toBeGreaterThanOrEqual(2);
    expect(csp).toBe(contentSecurityPolicy(hashes));
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval' 'sha256-");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(index.headers()['referrer-policy']).toBe('no-referrer');
    expect(index.headers()['x-content-type-options']).toBe('nosniff');
    expect(index.headers()['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(index.headers()['cache-control']).toBe('no-cache');

    // 启动占位写在页面里：脚本下载和启动流程完成之前显示它，而不是一片空白。只有转圈，和语言无关
    expect(html).toContain('sn-boot-spinner');

    // 页面路径回退到同一份 index.html，带同样的响应头
    const fallback = await request.get('/notes/some-note-id');
    expect(fallback.status()).toBe(200);
    expect(await fallback.text()).toBe(html);
    expect(fallback.headers()['content-security-policy']).toBe(csp);
    expect(fallback.headers()['cache-control']).toBe('no-cache');

    // 带哈希的脚本文件不设长缓存；不存在的脚本回退到页面，同样不能被长缓存（否则浏览器会把那份 HTML 当脚本记住）
    const entry = html.match(/<script type="module" src="(\/_nuxt\/[^"]+)"/)?.[1];
    expect(entry).toBeTruthy();
    const script = await request.get(entry!);
    expect(script.headers()['content-type']).toContain('javascript');
    expect(script.headers()['cache-control']).toBe('public, max-age=0, must-revalidate');
    expect(script.headers()['content-security-policy']).toBe(csp);
    const missing = await request.get('/_nuxt/no-such-chunk.js');
    expect(missing.headers()['cache-control']).toBe('public, max-age=0, must-revalidate');

    // 接口由 Worker 处理，返回 JSON；未知的接口路径是 JSON 的 404，不回退到页面
    const meta = await request.get('/api/v1/meta');
    expect(meta.status()).toBe(200);
    expect(meta.headers()['content-type']).toContain('application/json');
    expect(await meta.json()).toMatchObject({ claimed: true, canonical_origin: origin });
    const unknown = await request.get('/api/v1/no-such-endpoint');
    expect(unknown.status()).toBe(404);
    expect(unknown.headers()['content-type']).toContain('application/json');
    // 不存在的接口和「数据不存在」分开（docs/10-api.md 第 1.1 节）
    expect((await unknown.json()).error.code).toBe('unknown_endpoint');
});

// 下面几个用例在各自独立的上下文里拦截接口、伪造响应，用来检查真实流程里不容易触发的界面。
// 它们故意制造失败的请求，所以不并入全程记录。

/** 独立上下文里的输入框，定位方式与 field() 相同。 */
const fieldIn = (target: Page, testId: string): Locator =>
    target.locator(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`).first();

/** 伪造一个接口的失败响应，格式与服务端的统一错误格式相同。 */
const errorResponse = (status: number, code: string, details?: Record<string, unknown>) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code, message: 'forged', details } }),
});

test('重置主密码：成功后回到登录页并提示；重置密钥用过时说明原因（接口响应是伪造的）', async ({ browser }) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        const bodies: Record<string, unknown>[] = [];
        let outcome: 'used' | 'ok' = 'used';
        await isolatedPage.route('**/api/v1/recover', (route) => {
            bodies.push(route.request().postDataJSON() as Record<string, unknown>);
            return outcome === 'used' ? route.fulfill(errorResponse(409, 'conflict')) : route.fulfill({ status: 204 });
        });
        await isolatedPage.goto('/recover');
        const fill = async () => {
            await fieldIn(isolatedPage, 'reset-token').fill('  伪造的重置密钥-0123456789abcdef  ');
            await fieldIn(isolatedPage, 'password').fill(PASSWORD);
            await fieldIn(isolatedPage, 'password-confirm').fill(PASSWORD);
            await isolatedPage.getByTestId('submit').click();
        };

        await fill();
        await expect(isolatedPage.getByTestId('form-error')).toContainText('已用过');
        await expect(isolatedPage.getByTestId('form-error')).not.toContainText('forged');

        outcome = 'ok';
        await fill();
        await expect(isolatedPage).toHaveURL(`${origin}/login`);
        await expect(isolatedPage.getByText('主密码已重置')).toBeVisible();

        // 提交的是派生出来的认证值，不是主密码本身；重置密钥首尾的空白被去掉了
        expect(bodies).toHaveLength(2);
        for (const body of bodies) {
            expect(body.reset_token).toBe('伪造的重置密钥-0123456789abcdef');
            expect(JSON.stringify(body)).not.toContain(PASSWORD);
            expect(body.login_auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
        }
        // 每次重置都换新的盐
        expect(bodies[0]!.salt).not.toBe(bodies[1]!.salt);
    } finally {
        await isolated.close();
    }
});

test('服务端版本与页面不一致时提示刷新，点「稍后」后不再反复提示', async ({ browser }) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        await rewriteJson<Record<string, unknown>>(isolatedPage, '**/api/v1/meta', (meta) => ({
            ...meta,
            server_version: '99.0.0',
        }));
        await isolatedPage.goto('/login');
        await expect(isolatedPage.getByText('服务端已更新')).toBeVisible();
        await isolatedPage.screenshot({ path: resultPath('8-update.png') });
        await isolatedPage.getByRole('button', { name: '稍后' }).click();
        await expect(isolatedPage.getByText('服务端已更新')).toBeHidden();

        // 刷新之后仍然不一致（例如部署正进行到一半）：不再弹，避免「提示 → 刷新 → 又提示」
        await isolatedPage.reload();
        await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
        await expect(isolatedPage.getByText('服务端已更新')).toHaveCount(0);
    } finally {
        await isolated.close();
    }
});

test('写保护时主界面给出提示和恢复时间（实例状态是伪造的）', async ({ browser }) => {
    const isolated = await browser.newContext({ storageState: await context.storageState() });
    try {
        const isolatedPage = await isolated.newPage();
        await rewriteJson<Record<string, unknown>>(isolatedPage, '**/api/v1/meta', (meta) => ({
            ...meta,
            state: 'write_protected',
        }));
        await isolatedPage.goto('/');
        await expect(isolatedPage.getByTestId('home-page')).toBeVisible();
        // 每日预算在 UTC 零点重置，所以剩余时间不会超过一天
        await expect(isolatedPage.getByTestId('write-protection')).toContainText(/写保护中，.*(秒|分钟?|小时).*后恢复/);
        await isolatedPage.screenshot({ path: resultPath('9-write-protected.png') });
    } finally {
        await isolated.close();
    }
});

test('会话在服务端失效后，下一次接口失败时回到登录页', async ({ browser }) => {
    const isolated = await browser.newContext({ storageState: await context.storageState() });
    try {
        const isolatedPage = await isolated.newPage();
        await isolatedPage.goto('/');
        await expect(isolatedPage.getByTestId('home-page')).toBeVisible();
        // 之后的登出请求被告知「未登录」，就像会话已经在别处被吊销
        await isolatedPage.route('**/api/v1/auth/logout', (route) =>
            route.fulfill(errorResponse(401, 'unauthenticated')),
        );
        await viewportActions(isolatedPage, isMobile).logout();
        await expect(isolatedPage).toHaveURL(`${origin}/login`);
        await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
    } finally {
        await isolated.close();
    }
});

test('系统是深色模式时界面跟随', async ({ browser }) => {
    const brightness = async (target: Page, selector: string) =>
        target
            .locator(selector)
            .first()
            .evaluate((element) => {
                const [r, g, b] = (getComputedStyle(element).backgroundColor.match(/\d+/g) ?? []).map(Number);
                return (r ?? 255) + (g ?? 255) + (b ?? 255);
            });
    // 桌面的页面底色在 n-layout 上，移动的在 body 上
    const surface = isMobile ? 'body' : '.n-layout';
    for (const [scheme, expectDark] of [
        ['dark', true],
        ['light', false],
    ] as const) {
        const isolated = await browser.newContext({ colorScheme: scheme });
        try {
            const isolatedPage = await isolated.newPage();
            await isolatedPage.goto('/login');
            await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
            await expect(isolatedPage.locator('html')).toHaveAttribute('data-sn-theme', scheme);
            const sum = await brightness(isolatedPage, surface);
            // 三个通道之和：深色底在 150 以下，浅色底在 600 以上
            if (expectDark) expect(sum, `${scheme} 模式的底色`).toBeLessThan(150);
            else expect(sum, `${scheme} 模式的底色`).toBeGreaterThan(600);
            if (expectDark) {
                await isolatedPage.screenshot({ path: resultPath('10-dark.png') });
            }
        } finally {
            await isolated.close();
        }
    }
});

test('启动失败：读不到实例信息时显示错误和重试按钮', async ({ browser }) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        await isolatedPage.route('**/api/v1/meta', (route) => route.abort('connectionrefused'));
        await isolatedPage.goto('/');
        await expect(isolatedPage.getByTestId('boot-error')).toContainText('连接服务器失败');
        await isolatedPage.screenshot({ path: resultPath('7-boot-error.png') });

        // 网络恢复后点重试，回到正常流程
        await isolatedPage.unroute('**/api/v1/meta');
        await isolatedPage.getByRole('button', { name: '重试' }).click();
        await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
    } finally {
        await isolated.close();
    }
});

// loads：页面载入几次。入口脚本失败时应用没启动，只有一次；页面的脚本失败时 Nuxt 会自动刷新一次
for (const { what, loads, blocks } of [
    { what: '入口脚本', loads: 1, blocks: (path: string, entry: string) => path === entry },
    { what: '页面的脚本', loads: 2, blocks: (path: string, entry: string) => path !== entry },
]) {
    test(`打开页面时${what}没下载下来：说明没加载完，恢复后点重试能打开`, async ({ browser }) => {
        const isolated = await browser.newContext();
        try {
            const isolatedPage = await isolated.newPage();
            const html = await (await isolated.request.get('/')).text();
            const entry = html.match(/<script type="module" src="([^"]+)"/)?.[1] ?? '';
            expect(entry).not.toBe('');
            let loaded = 0;
            isolatedPage.on('domcontentloaded', () => (loaded += 1));
            await isolatedPage.route('**/_nuxt/*.js', (route) =>
                blocks(new URL(route.request().url()).pathname, entry)
                    ? route.abort('connectionrefused')
                    : route.continue(),
            );
            await isolatedPage.goto('/');
            // 等自动刷新用掉再放开网络，否则页面会自己恢复，没有重试可点
            await expect.poll(() => loaded).toBe(loads);
            const failed = isolatedPage.getByTestId('load-failed');
            await expect(failed).toContainText('页面没有加载完');

            await isolatedPage.unroute('**/_nuxt/*.js');
            await failed.getByRole('button', { name: '重试' }).click();
            await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
        } finally {
            await isolated.close();
        }
    });
}

// Cloudflare 开着 Web Analytics 时会往页面里插它的统计脚本（type="module"），内容安全策略拦下它；应用的脚本没有问题
test('插进页面的外来脚本被拦下时，不显示「页面没有加载完」', async ({ browser }) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        await isolatedPage.route('**/login', async (route) => {
            const response = await route.fetch();
            const injected =
                '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js"></script>';
            const body = (await response.text()).replace('</body>', `${injected}</body>`);
            expect(body).toContain(injected);
            await route.fulfill({ response, body });
        });
        // 外来脚本的 error 事件排在入口脚本执行之后：入口放行、压住接口，停在应用启动了、界面还没出来的时候看
        let release = (): void => {};
        const held = new Promise<void>((done) => (release = done));
        await isolatedPage.route('**/api/v1/**', async (route) => {
            await held;
            await route.continue();
        });
        const waiting = isolatedPage.waitForRequest('**/api/v1/**');
        await isolatedPage.goto('/login', { waitUntil: 'commit' });
        await waiting;
        await expect(isolatedPage.locator('.sn-boot')).toBeVisible();
        await isolatedPage.waitForTimeout(300);
        await expect(isolatedPage.getByTestId('load-failed')).toHaveCount(0);

        release();
        await expect(isolatedPage.getByTestId('login-page')).toBeVisible();
    } finally {
        await isolated.close();
    }
});

test('登录被锁定时提示还要等多久（接口响应是伪造的）', async ({ browser }) => {
    const isolated = await browser.newContext();
    try {
        const isolatedPage = await isolated.newPage();
        // 只伪造登录这一步；盐和参数仍然来自真实的服务端，口令派生照常进行
        await isolatedPage.route('**/api/v1/auth/login', (route) =>
            route.fulfill({
                status: 423,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: { code: 'locked_out', message: 'locked', details: { retry_after: 65 } },
                }),
            }),
        );
        await isolatedPage.goto('/login');
        await isolatedPage
            .locator('[data-testid="password"] input, input[data-testid="password"]')
            .first()
            .fill(PASSWORD);
        await isolatedPage.getByTestId('submit').click();
        await expect(isolatedPage.getByTestId('form-error')).toContainText('请1 分 5 秒后再试');
        await expect(isolatedPage.getByTestId('form-error')).not.toContainText('locked');
    } finally {
        await isolated.close();
    }
});

test('移动界面的图标字体来自本站', async ({ request }) => {
    test.skip(!isMobile, '只有移动界面用到 Vant');
    const styles = [...new Set(recorder.resources.filter((r) => r.type === 'stylesheet').map((r) => r.url))];
    const fontUrls: string[] = [];
    for (const url of styles) {
        const css = await (await request.get(url)).text();
        // Vant 默认把字体内嵌成 data: 地址，并带一个第三方 CDN 的备用地址，两者都会被 font-src 'self' 拦住
        expect(css, url).not.toContain('data:font');
        expect(css, url).not.toContain('alicdn');
        const reference = css.match(/font-family:\s*vant-icon[^}]*?src:\s*url\(([^)]+)\)/)?.[1];
        // 样式文件里的地址是相对于样式文件自己的
        if (reference) fontUrls.push(new URL(reference, url).href);
    }
    expect(fontUrls).toHaveLength(1);
    const fontUrl = new URL(fontUrls[0]!);
    expect(fontUrl.origin).toBe(origin);
    // 产物的文件名只有 hash
    expect(fontUrl.pathname).toMatch(/^\/fonts\/[0-9a-f]{8}\.woff2$/);
    const font = await request.get(fontUrl.href);
    expect(font.status()).toBe(200);
    expect(font.headers()['content-type']).toContain('font/woff2');
});

test('首屏体积', async ({ browser }) => {
    firstScreens.login = await measureFirstScreen(browser, '/login', false);
    firstScreens.home = await measureFirstScreen(browser, '/', true);

    const report: Record<string, unknown> = {};
    for (const [name, resources] of Object.entries(firstScreens)) {
        const urls = (type: LoadedResource['type']) => resources.filter((r) => r.type === type).map((r) => r.url);
        const summary = { js: sizeOf(urls('script')), css: sizeOf(urls('stylesheet')), font: sizeOf(urls('font')) };
        report[name] = summary;
        expect(summary.js.files, `${name} 至少加载了入口脚本`).toBeGreaterThan(0);
        const line = (label: string, s: typeof summary.js) => `${label} ${s.files} 个 ${s.raw} / gzip ${s.gzip}`;
        console.log(
            `[首屏] ${viewportOf()} ${name}：${line('JS', summary.js)}；${line('CSS', summary.css)}；${line('字体', summary.font)}`,
        );
    }
    writeFileSync(
        join(resultsDir, `first-screen-${viewportOf()}${runVariant()}.json`),
        JSON.stringify(report, null, 2),
    );

    // 编辑器、公式和图表的代码都是打开笔记之后才下载的，不应当出现在首屏里
    const chunkReport = loadChunkReport();
    for (const [name, resources] of Object.entries({ login: firstScreens.login!, home: firstScreens.home! })) {
        const scripts = resources.filter((r) => r.type === 'script').map((r) => r.url);
        const { packages } = packagesIn(scripts, chunkReport);
        const heavy = [...packages].filter((pkg) =>
            /^(@tiptap\/|@codemirror\/|prosemirror-|katex$|mermaid$|marked$|lowlight$|highlight\.js$)/.test(pkg),
        );
        expect(heavy, `${name} 的首屏不应当包含编辑器的代码`).toEqual([]);
    }
});

// ---------------------------------------------------------------- 链尾的核对

finishFlow(flow);
