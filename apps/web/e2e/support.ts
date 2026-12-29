// 端到端测试的辅助：全程记录页面的行为，以及把加载的文件对应回构建产物。
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
    type BrowserContext,
    type Download,
    expect,
    type Locator,
    type Page,
    type Request as PageRequest,
    test,
} from '@playwright/test';

const webDir = resolve(import.meta.dirname, '..');

/** 是不是在 WebKit 上跑（yarn e2e --iphone、--safari）。Chromium 才有的能力（CDP 的虚拟认证器、生成 PDF）在 WebKit 上跳过 */
/**
 * 网页自己发出的请求都带这个头。服务端凭 cookie 认的接口要求带它，地址栏、书签直接打开接口时不带，就读不到
 * （附件的文件和缩略图除外，docs/07-auth.md 第 4 节）。测试里直接调接口时带上它，扮演网页自己的请求
 */
export const apiHeaders = { 'X-Requested-With': 'XMLHttpRequest' } as const;

/**
 * 用模拟时钟的用例快进时间：先等页面发出的接口请求都回来，再快进。接口请求有 30 秒的超时（api.ts 的 withTimeout），
 * 一次快进 30 秒以上时，还在路上的请求会被判成超时、照断网处理；真实的时间里，请求不会卡在这几十秒的中间。
 * 要在 context.clock.install() 之后、打开页面之前调用，才记得到所有请求
 */
export function clockForwarder(context: BrowserContext): (ms: number) => Promise<void> {
    const inFlight = new Set<PageRequest>();
    context.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api/')) inFlight.add(request);
    });
    context.on('requestfinished', (request) => inFlight.delete(request));
    context.on('requestfailed', (request) => inFlight.delete(request));
    return async (ms) => {
        // 和每个页面来回一次：刚由操作触发的请求，这时 Playwright 都已经收到
        await Promise.all(context.pages().map((page) => page.evaluate(() => undefined)));
        await expect
            .poll(() => [...inFlight].map((request) => new URL(request.url()).pathname), {
                message: 'API requests in flight before fast-forwarding the clock',
            })
            .toEqual([]);
        await context.clock.fastForward(ms);
    };
}

export function onWebKit(page: Page): boolean {
    return page.context().browser()?.browserType().name() === 'webkit';
}

/**
 * 点一下 trigger，等它触发的下载。WebKit 上 Playwright 收不到 `<a download>` 触发的下载
 *（Blob 的地址在 http 上也收不到，服务端的地址在自签证书的 https 上收不到；没有 download 属性的普通链接收得到），
 * 这时只点、不等，返回 null，由调用的地方跳过对文件内容的检查。真机上的下载要在 iPhone 上看。
 */
export async function downloadVia(page: Page, trigger: () => Promise<void>): Promise<Download | null> {
    if (onWebKit(page)) {
        await trigger();
        return null;
    }
    const [file] = await Promise.all([page.waitForEvent('download'), trigger()]);
    return file;
}

/**
 * 拦下一个 JSON 接口，把服务端真实的响应改一改再交给页面（标题里写着「……是伪造的」的那些用例）。
 *
 * 请求还在半路时用例关掉了上下文、或者页面跳走了，Playwright 会作废这个请求和取回的响应，
 * 再读它就抛错（Response has been disposed、Target page, context or browser has been closed），
 * 而拦截函数里的错误会让整条用例失败。这时页面已经不要这个结果了，不算失败。CI 的机器慢，更容易碰上。
 */
export async function rewriteJson<T>(
    target: Page | BrowserContext,
    url: string,
    change: (body: T) => Record<string, unknown>,
): Promise<void> {
    await target.route(url, async (route) => {
        try {
            const response = await route.fetch();
            const body = (await response.json()) as T;
            await route.fulfill({ response, json: change(body) });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (/has been disposed|has been closed/.test(message)) return;
            throw error;
        }
    });
}

/**
 * 在私密笔记本的创建向导里建一个：页面要已经停在创建向导上（还没有私密笔记本时的 /vault）。
 * 填二级密码、勾「已经保存好了」、照着恢复密钥抄写确认，提交前要再次验证主密码时输入它。
 * 给只需要「有一个私密笔记本」的用例用（升级之后、全新实例上的恢复演练）；向导本身的检查在 vault.steps.ts。
 */
export async function createVaultInWizard(page: Page, vaultPassword: string, masterPassword: string): Promise<void> {
    const field = (testId: string) => page.locator(`[data-testid="${testId}"] input`).first();
    await expect(page.getByTestId('vault-create')).toBeVisible();
    await field('vault-new-password').fill(vaultPassword);
    await field('vault-new-password-confirm').fill(vaultPassword);
    await page.getByTestId('vault-create-next').click();
    await expect(page.getByTestId('recovery-key')).toBeVisible({ timeout: 60_000 });
    const groups = (await page.getByTestId('recovery-group').allTextContents()).map((group) => group.trim());
    await page.getByTestId('recovery-saved').click();
    await page.getByTestId('vault-create-to-confirm').click();
    const confirms = page.getByTestId('recovery-confirm-input');
    await expect(confirms).toHaveCount(3);
    for (const confirm of await confirms.all()) {
        await confirm.locator('input').fill(groups[Number(await confirm.getAttribute('data-group'))]!);
    }
    await page.getByTestId('vault-create-finish').click();
    const reauth = page.getByTestId('reauth-dialog');
    const created = page.getByText('私密笔记本已创建');
    await expect(reauth.or(created).first()).toBeVisible({ timeout: 60_000 });
    if (await reauth.isVisible()) {
        await page.locator('[data-testid="reauth-password"] input').fill(masterPassword);
        await page.getByRole('button', { name: '验证', exact: true }).click();
    }
    await expect(created).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('vault-badge')).toBeVisible();
}

/** 恢复密钥的几部分：整块、各个序号、各组的字符（顺序一致） */
export interface RecoveryKeyParts {
    container: Locator;
    numbers: Locator;
    groups: Locator;
}

/** 页面上显示的恢复密钥（创建向导、重新生成恢复密钥，桌面和移动同一套 data-testid） */
export const recoveryKeyOnPage = (page: Page): RecoveryKeyParts => ({
    container: page.getByTestId('recovery-key'),
    numbers: page.getByTestId('recovery-no'),
    groups: page.getByTestId('recovery-group'),
});

/**
 * 量一遍恢复密钥的排法（docs/14-web-client.md 第 6 节）：11 组按顺序排成 columns 列（3 列是 3、3、3、2 四行，
 * 2 列是六行），带序号 1–11，不带短横线；第一行正好 columns 格，同一行的各组上下对齐，同一列的各组左边对齐，
 * 序号在这一组的左边、同一行（一格不换行），各列铺满整块的宽度：每格（序号 + 这一组）的中心落在自己那一列的中心，
 * 右边不留一大块白，也不超出。屏幕上和打印的「恢复密钥单」都用它。
 */
export async function expectRecoveryKeyLayout(parts: RecoveryKeyParts, key: string, columns: 2 | 3): Promise<void> {
    const groups = key.split('-');
    await expect(parts.groups).toHaveText(groups);
    await expect(parts.numbers).toHaveText(groups.map((_, index) => String(index + 1)));
    const rects = (locator: Locator) =>
        locator.evaluateAll((elements) =>
            elements.map((element) => {
                const { left, right, top, bottom } = element.getBoundingClientRect();
                return { left, right, top, bottom };
            }),
        );
    const [box] = await rects(parts.container.first());
    const numbers = await rects(parts.numbers);
    const cells = await rects(parts.groups);
    const width = box!.right - box!.left;
    const near = (a: number, b: number, within = 1) => Math.abs(a - b) <= within;
    const height = (rect: { top: number; bottom: number }) => rect.bottom - rect.top;
    // 实际排成了几列：第一行有几格
    expect(cells.filter((rect) => near(rect.top, cells[0]!.top)).length, '列数').toBe(columns);
    cells.forEach((group, index) => {
        const no = numbers[index]!;
        const column = index % columns;
        const label = `第 ${index + 1} 组`;
        // 序号在左边、同一行；一组只占一行
        expect(no.right, label).toBeLessThanOrEqual(group.left + 1);
        expect(no.bottom > group.top && no.top < group.bottom, `${label}：序号和这一组不在同一行`).toBe(true);
        expect(near(height(group), height(cells[0]!)), `${label}：换行了`).toBe(true);
        // 按顺序从左到右、从上到下
        if (column > 0) {
            expect(near(group.top, cells[index - 1]!.top), `${label}：和左边那组不在同一行`).toBe(true);
            expect(no.left, `${label}：和左边那组挨着了`).toBeGreaterThan(cells[index - 1]!.right);
        }
        if (index >= columns) {
            const above = cells[index - columns]!;
            expect(group.top, `${label}：没有排在上一行的下面`).toBeGreaterThanOrEqual(above.bottom - 1);
            expect(near(group.left, cells[column]!.left), `${label}：和同一列的左边没对齐`).toBe(true);
            expect(near(no.right, numbers[column]!.right), `${label}：序号的右边没对齐`).toBe(true);
        }
        // 铺满：中心在自己那一列的中心（列之间的间距让它偏几个像素）
        const center = (no.left + group.right) / 2;
        const expected = box!.left + (width * (column * 2 + 1)) / (columns * 2);
        expect(Math.abs(center - expected), `${label}：没有在自己那一列里居中`).toBeLessThanOrEqual(8);
        expect(no.left, `${label}：超出了左边`).toBeGreaterThanOrEqual(box!.left - 1);
        expect(group.right, `${label}：超出了右边`).toBeLessThanOrEqual(box!.right + 1);
    });
}

/**
 * 模拟浏览器调大了字号（设置里的字号、无障碍的大字体）：改根元素的字号，恢复密钥的字号是 rem，跟着变大。
 * 返回恢复原样的函数
 */
export async function enlargeRootFont(page: Page, px: number): Promise<() => Promise<void>> {
    await page.evaluate((size) => document.documentElement.style.setProperty('font-size', `${size}px`), px);
    return () =>
        page.evaluate(() => {
            document.documentElement.style.removeProperty('font-size');
        });
}

/** 这一轮的变体：iPhone、桌面 Safari（yarn e2e --iphone、--safari，WebKit）、深色（yarn e2e --dark）。用在结果文件名里，不覆盖默认的那一份 */
export const runVariant = (): string =>
    `${process.env.E2E_WEBKIT ? `-${process.env.E2E_WEBKIT}` : ''}${process.env.E2E_DARK ? '-dark' : ''}`;

/** 这一轮浏览器默认报告的配色（yarn e2e --dark 时是深色）。用例临时切换过之后要恢复成它，不能写死浅色 */
export const defaultColorScheme = (): 'dark' | 'light' => (process.env.E2E_DARK ? 'dark' : 'light');

/** 这个项目的视口（playwright.config.ts 里每个项目的 metadata，项目名是「视口-链」） */
export function viewportOf(project: { metadata: unknown } = test.info().project): 'desktop' | 'mobile' {
    const { viewport } = project.metadata as { viewport?: 'desktop' | 'mobile' };
    if (!viewport) throw new Error('项目的 metadata 里没有 viewport（见 playwright.config.ts）');
    return viewport;
}

/** 截图和 PDF 存到 e2e/.results 下的路径：文件名前面是视口的名字和这一轮的变体 */
export function resultPath(name: string): string {
    return join(webDir, 'e2e/.results', `${viewportOf()}${runVariant()}-${name}`);
}
const publicDir = join(webDir, '.output/public');

// ---------------------------------------------------------------- 全程记录

export interface CspViolation {
    directive: string;
    blockedUri: string;
    documentUri: string;
}

export interface ConsoleError {
    text: string;
    /** 产生这条消息的地址。「资源加载失败」的消息里是那个资源的地址 */
    url: string;
}

export interface LoadedResource {
    url: string;
    type: 'script' | 'stylesheet' | 'font' | 'other';
}

/** 一个浏览器上下文里发生过的事。 */
export class Recorder {
    readonly requests: string[] = [];
    readonly resources: LoadedResource[] = [];
    readonly cspViolations: CspViolation[] = [];
    readonly consoleErrors: ConsoleError[] = [];
    readonly pageErrors: string[] = [];
    readonly workers: string[] = [];

    /** 开始记录。要在打开第一个页面之前调用。 */
    async attach(context: BrowserContext): Promise<void> {
        // 「需要再次验证」的 403：界面接着弹出输入主密码的对话框，是正常的流程。浏览器照样把它记成一条控制台错误，
        // 这里记下是哪些请求，isExpectedConsoleError 放过它们。会不会被要求再次验证取决于离上次验证过了多久，
        // 机器慢的时候（CI 上）流程走得久，同一条用例有时会遇到、有时不会
        context.on('response', (response) => {
            if (response.status() !== 403 || !new URL(response.url()).pathname.startsWith('/api/v1/')) return;
            response
                .json()
                .then((body: { error?: { code?: string } }) => {
                    if (body.error?.code === 'reauth_required') reauthRequestedUrls.add(response.url());
                })
                .catch(() => undefined);
        });
        context.on('request', (request) => {
            this.requests.push(request.url());
            const type = request.resourceType();
            this.resources.push({
                url: request.url(),
                type: type === 'script' || type === 'stylesheet' || type === 'font' ? type : 'other',
            });
        });
        // 页面里的违规事件通过这个函数报回来。它跨导航保留，刷新页面也不会丢
        await context.exposeBinding('__e2eReportCsp', (_source, violation: CspViolation) => {
            this.cspViolations.push(violation);
        });
        await context.addInitScript(() => {
            document.addEventListener('securitypolicyviolation', (event) => {
                const report = (window as unknown as { __e2eReportCsp: (v: unknown) => void }).__e2eReportCsp;
                report({
                    directive: event.effectiveDirective,
                    blockedUri: event.blockedURI,
                    documentUri: event.documentURI,
                });
            });
        });
        // WebKit 里测试会在对话框的放大动画刚开始时就点按钮：按下时在按钮上，抬起时按钮已经移开，不算点击。
        // 人等看见了才点，碰不到；这里不播这个动画
        if (process.env.E2E_WEBKIT) {
            await context.addInitScript(() => {
                document.addEventListener('DOMContentLoaded', () => {
                    const style = document.createElement('style');
                    style.textContent = '.fade-in-scale-up-transition-enter-active { transition: none !important; }';
                    document.head.append(style);
                });
            });
        }
        context.on('page', (page) => this.watch(page));
        for (const page of context.pages()) this.watch(page);
    }

    private watch(page: Page): void {
        page.on('console', (message) => {
            if (message.type() === 'error') {
                this.consoleErrors.push({ text: message.text(), url: message.location().url });
            }
        });
        page.on('pageerror', (error) => {
            // 布局没在一帧里收敛，下一帧接着算：WebKit 把它报成页面错误，不影响使用
            if (error.message === 'ResizeObserver loop completed with undelivered notifications.') return;
            this.pageErrors.push(error.message);
        });
        page.on('worker', (worker) => this.workers.push(worker.url()));
    }
}

/**
 * 浏览器会把每个失败的请求记成一条控制台错误，不管页面有没有处理它。
 * 下面这些是流程里预期会出现的：没登录时查询会话、故意用错的认领密钥和密码，
 * 保存正文时故意制造的冲突、断网和写保护，以及私密笔记本里故意输错的密码和服务端先上的锁。
 * 除此之外的任何控制台错误都算测试失败。
 */
const SAVE_CONTENT = /^\/api\/v1\/notes\/[0-9a-f-]{36}\/content$/;
/**
 * 测试里切断网络（context.setOffline）之后的请求失败。Chromium 和 WebKit 的说法不同，
 * WebKit 只说「内部错误」，所以只在下面登记过断网的接口上认它。
 */
const OFFLINE = 'offline';
const OFFLINE_ERRORS = [
    'Failed to load resource: net::ERR_INTERNET_DISCONNECTED',
    'Failed to load resource: WebKit encountered an internal error',
];
const EXPECTED_FAILED_REQUESTS: ReadonlyArray<{ path: string | RegExp; reason: number | string }> = [
    { path: '/api/v1/auth/session', reason: 401 },
    { path: '/api/v1/setup', reason: 401 },
    { path: '/api/v1/auth/login', reason: 401 },
    // 两处同时编辑同一篇：后到的保存被告知基准版本过期
    { path: SAVE_CONTENT, reason: 409 },
    // 测试里把保存请求掐断，模拟断网
    { path: SAVE_CONTENT, reason: 'net::ERR_CONNECTION_REFUSED' },
    // 两个区之间移动到一半断网（私密流的新建被掐断），之后接着做
    { path: '/api/v1/sync/push', reason: OFFLINE },
    // 断网时新建：建的请求连不上，这一篇先存在本机（普通区）
    { path: '/api/v1/notes', reason: OFFLINE },
    // 断网时在私密笔记本里新建：先探测服务器，连不上就不打开编辑页；断网期间的同步探测同样连不上
    { path: '/api/v1/sync/head', reason: OFFLINE },
    // 测试里伪造的写保护、D1 额度用完的响应
    { path: SAVE_CONTENT, reason: 503 },
    // 私密笔记本：故意输错的二级密码和恢复密钥（解锁、重新生成恢复密钥之前的核对），换密码时输错的当前密码
    { path: '/api/v1/vault/unlock', reason: 401 },
    { path: '/api/v1/vault/password', reason: 401 },
    // 测试里绕过页面让服务端上锁，页面的下一个请求被告知「未解锁」
    { path: '/api/v1/sync/contents', reason: 423 },
    // 锁屏之前发出、锁上之后才到服务端的读取：解锁之后重新载入页面
    { path: /^\/api\/v1\/notes\/[0-9a-f-]{36}$/, reason: 423 },
    // 删除还有内容的私密笔记本：服务端拒绝，界面说明还剩多少
    { path: '/api/v1/vault', reason: 409 },
    // 从备份恢复验证码器时验证码器正在使用（测试伪造的 409 otp_exists），界面说明要先在 App 里停用或重置
    { path: /^\/api\/v1\/backups\/[^/]+\/otp-restore$/, reason: 409 },
    // 锁屏界面上故意输错的主密码
    { path: '/api/v1/auth/reauth', reason: 401 },
    // 移动端打开一篇不存在的笔记（用例里写死的 id），页面说明找不到
    { path: '/api/v1/notes/00000000-0000-7000-8000-000000000001', reason: 404 },
];

/**
 * 测试故意去加载的、已经失效的 Blob URL（私密笔记本上锁之后，确认解密出来的地址真的不能用了）。
 * 只放过登记过的这几个地址：页面自己去加载一个失效的地址仍然算错误。
 */
const deadBlobUrls = new Set<string>();

/** 被告知「需要再次验证」（403 reauth_required）的请求，由 Recorder 记下 */
const reauthRequestedUrls = new Set<string>();

const DEAD_BLOB_ERRORS = [
    'Failed to load resource: net::ERR_FILE_NOT_FOUND',
    'Failed to load resource: The operation couldn’t be completed. (WebKitBlobResource error 1.)',
];

export function expectDeadBlobUrl(url: string): void {
    deadBlobUrls.add(url);
}

/** 测试伪造成 404 的接口地址（例如扮演文件已经不在的附件）。只放过登记过的路径，页面自己碰上的 404 仍然算错误 */
const fakedNotFoundPaths = new Set<string>();

export function expectFakedNotFound(path: string): void {
    fakedNotFoundPaths.add(path);
}

export function isExpectedConsoleError(error: ConsoleError): boolean {
    // 读一个已经释放的 Blob 地址：Chromium 和 WebKit 的说法不同
    if (deadBlobUrls.has(error.url)) return DEAD_BLOB_ERRORS.includes(error.text);
    // 需要再次验证：界面接着要主密码（不管是哪个接口，见 Recorder）
    if (
        reauthRequestedUrls.has(error.url) &&
        error.text.startsWith('Failed to load resource: the server responded with a status of 403 (')
    ) {
        return true;
    }
    let path: string;
    try {
        path = new URL(error.url).pathname;
    } catch {
        return false;
    }
    if (
        fakedNotFoundPaths.has(path) &&
        error.text.startsWith('Failed to load resource: the server responded with a status of 404 (')
    ) {
        return true;
    }
    return EXPECTED_FAILED_REQUESTS.some((expected) => {
        const samePath = typeof expected.path === 'string' ? expected.path === path : expected.path.test(path);
        if (!samePath) return false;
        if (expected.reason === OFFLINE) return OFFLINE_ERRORS.includes(error.text);
        if (typeof expected.reason === 'string') return error.text === `Failed to load resource: ${expected.reason}`;
        // 结尾的括号里是状态说明（例如 Unauthorized），有的环境下是空的
        return error.text.startsWith(
            `Failed to load resource: the server responded with a status of ${expected.reason} (`,
        );
    });
}

/** 实例代取外部图片的接口（设置里的「安全加载」） */
export const EXTERNAL_IMAGES_PATH = '/api/v1/external-images';

/** 本机的小图床（e2e/image-host.mjs）收到过的原地址里，属于 host 这个域名的 */
export async function fetchedByInstance(host: string): Promise<string[]> {
    const imageHost = process.env.E2E_IMAGE_HOST;
    if (!imageHost) throw new Error('缺少小图床的地址（E2E_IMAGE_HOST），请用 yarn e2e 运行');
    const urls = (await (await fetch(`${imageHost}/requests`)).json()) as string[];
    return urls.filter((url) => new URL(url).hostname === host);
}

/** 不属于本站的请求。data: 和 blob: 不经过网络，不算。 */
export function thirdPartyRequests(requests: readonly string[], origin: string): string[] {
    return requests.filter((url) => {
        if (url.startsWith('data:') || url.startsWith('blob:')) return false;
        return new URL(url).origin !== origin;
    });
}

// ---------------------------------------------------------------- 对应回构建产物

type ChunkReport = Record<string, { packages: Record<string, number> }>;

/** 构建时由 build/chunk-report.ts 写出的清单：每个脚本文件里有哪些包的代码。 */
export function loadChunkReport(): ChunkReport {
    const file = join(webDir, 'node_modules/.cache/securenote/chunk-report.json');
    if (!existsSync(file)) throw new Error(`找不到 ${file}，请先构建前端`);
    return JSON.parse(readFileSync(file, 'utf8')) as ChunkReport;
}

/**
 * 构建时由 build/worker-report.ts 写出的清单：每个 Web Worker 的产物文件名对应哪个源文件。
 * 产物的文件名只有 hash，靠它才分得出哪个是口令派生的 Worker（kdf.worker）、哪个是 Markdown 预览的（preview-worker）。
 */
export function workerKindOf(url: string): string | null {
    const file = join(webDir, 'node_modules/.cache/securenote/worker-report.json');
    if (!existsSync(file)) throw new Error(`找不到 ${file}，请先构建前端`);
    const report = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    return report[new URL(url).pathname.replace(/^\//, '')] ?? null;
}

/** 一组脚本地址里一共包含哪些包。清单里找不到的文件放进 unknown。 */
export function packagesIn(
    scriptUrls: readonly string[],
    report: ChunkReport,
): { packages: Set<string>; unknown: string[] } {
    const packages = new Set<string>();
    const unknown: string[] = [];
    for (const url of scriptUrls) {
        const key = new URL(url).pathname.replace(/^\//, '');
        const entry = report[key];
        if (!entry) {
            unknown.push(key);
            continue;
        }
        for (const name of Object.keys(entry.packages)) packages.add(name);
    }
    return { packages, unknown };
}

export interface SizeSummary {
    files: number;
    raw: number;
    gzip: number;
}

/** 一组本站文件在磁盘上的大小：原始字节数，以及 gzip（9 级）之后的字节数。 */
export function sizeOf(urls: readonly string[]): SizeSummary {
    const summary: SizeSummary = { files: 0, raw: 0, gzip: 0 };
    for (const url of new Set(urls)) {
        const file = join(publicDir, decodeURIComponent(new URL(url).pathname));
        const content = readFileSync(file);
        summary.files += 1;
        summary.raw += content.length;
        summary.gzip += gzipSync(content, { level: 9 }).length;
    }
    return summary;
}

// ---------------------------------------------------------------- 按视口区分的操作

/** 主界面的两个去处：移动端底部的两个标签，桌面上对应的入口 */
export type MainTab = 'notes' | 'settings';

/**
 * 两套界面上做同一件事的办法不一样：桌面右键弹出菜单，移动端点条目上的「更多」弹出动作面板；
 * 桌面三栏同时可见，移动端逐级进入、底部切换标签。用例写「做什么」，这里按视口决定「怎么做」。
 *
 * 两套界面共用的 data-testid 保持一致（note-item、folder-node、save-state、tool-*、settings-*……），
 * 所以找条目的写法相同。移动端另外约定：条目上「更多」按钮是 item-actions，导航栏上的「更多」是 list-actions，
 * 导航栏的返回是 nav-back，搜索是 list-search，搜索框旁边的「取消」是 search-cancel，底部标签是 tab-notes、tab-settings；
 * 私密笔记本的入口和桌面一样是 open-vault，是笔记首页导航栏左边的盾牌。
 */
export interface ViewportActions {
    /** 打开一个条目（文件夹、笔记）的菜单，点其中一项 */
    menu(item: Locator, label: string): Promise<void>;
    /** 去「我的文件夹」：最外层的文件夹和没放进文件夹的笔记（移动端是笔记标签的首页；在私密笔记本里是它的首页） */
    root(): Promise<void>;
    /** 去「最新」：所有文件夹里的笔记。私密笔记本里没有 */
    recent(): Promise<void>;
    /** 进入一个文件夹（桌面是在左栏的树里点它，它的上级要已经展开；移动端要已经在它的上一级） */
    openFolder(name: string): Promise<void>;
    openNote(title: string): Promise<void>;
    /** 回到上一级 */
    back(): Promise<void>;
    tab(name: MainTab): Promise<void>;
    /** 到搜索框那里去：桌面的一直在列表上方，移动端点正在看的那一屏列表导航栏上的搜索 */
    openSearch(): Promise<void>;
    /** 进私密笔记本（桌面是左栏下方的入口，移动端先回到笔记首页，再点「文件夹」那一组最后的入口） */
    openVault(): Promise<void>;
    /** 登出（桌面在顶栏上，移动端在首页导航栏的「更多」里） */
    logout(): Promise<void>;
    /**
     * 在当前所在的地方新建一篇笔记（桌面是列表上方的按钮和它旁边的下拉，移动端是导航栏的「更多」）。
     * 移动端正在编辑页时先回到列表
     */
    createNote(format: 'rich' | 'markdown'): Promise<void>;
    /**
     * 「移动到…」的对话框已经打开时，选一个去处并确定。null 是最外层。
     * 桌面是树形的下拉选择，移动端是平铺的列表
     */
    pickMoveTarget(dialog: Locator, folderName: string | null): Promise<void>;
    /** 列表里一个文件夹的子文件夹（桌面是中间一栏的 subfolder-item，移动端就是这一屏的文件夹） */
    subfolders(): Locator;
    /** 去回收站（桌面在左栏，移动端在首页导航栏的「更多」里）。在私密笔记本里去的是它的回收站 */
    openTrash(): Promise<void>;
    /** 正在看一篇笔记时回到列表（桌面的列表一直在旁边，什么都不用做） */
    showList(): Promise<void>;
    /** 已经在设置页时进到一个分区（桌面点左边的标签，移动端先一层层回到分区列表再点它） */
    settingsSection(label: string): Promise<void>;
    /** 已经在设置页时进到「安全」下面的一项：先到「安全」的列表（正在某一项里时先回到列表），再点这一项 */
    securityPart(label: string): Promise<void>;
    /** 从设置页回到主界面 */
    leaveSettings(): Promise<void>;
    /**
     * 设置里「几个选项选一个」的一项选成 label（桌面是单选按钮组或下拉，移动端点这一行、从底部弹出的面板里选）。
     * testId 是这一项的测试标识
     */
    choose(testId: string, label: string): Promise<void>;
    /** 锁屏（桌面在顶栏上，移动端在首页导航栏的「更多」里） */
    lock(): Promise<void>;
    /**
     * 从私密笔记本（主界面或解锁界面）回到普通区。桌面是左栏或顶栏的「返回」；
     * 移动端在私密笔记本的首页、解锁界面、创建向导上是导航栏的「返回」，在更深的几层是底部的「笔记」标签
     */
    leaveVault(): Promise<void>;
}

const DESKTOP_TABS: Record<MainTab, string> = {
    notes: 'folder-root',
    settings: 'open-settings',
};

/**
 * 在登录页上填主密码、提交，等到进了主界面。登录接口每个 IP 每分钟最多 5 次（RL_AUTH），本地的测试浏览器都是同一个 IP，
 * 前面的用例刚登录过几次时会被告知「操作太频繁」：等这一分钟过去再提交一次。调用的用例要留出这一分钟
 */
export async function submitLogin(page: Page, password: string): Promise<void> {
    const home = page.getByTestId('home-page');
    const limited = page.getByText('操作太频繁');
    const input = page.locator('[data-testid="password"] input, input[data-testid="password"]').first();
    await input.fill(password);
    await page.getByTestId('submit').click();
    await expect(home.or(limited).first()).toBeVisible({ timeout: 60_000 });
    if (await home.isVisible()) return;
    await page.waitForTimeout(61_000);
    // 出错之后页面清空了输入框
    await input.fill(password);
    await page.getByTestId('submit').click();
    await expect(home).toBeVisible({ timeout: 60_000 });
}

export function viewportActions(page: Page, mobile: boolean): ViewportActions {
    const openNote = async (title: string) => {
        await page.getByTestId('note-item').filter({ hasText: title }).first().click();
    };
    const openFolder = async (name: string) => {
        await page.getByTestId('folder-node').filter({ hasText: name }).first().click();
    };
    if (mobile) {
        const tab = async (name: MainTab) => {
            await page.getByTestId(`tab-${name}`).click();
        };
        // 页面上可能有好几个动作面板（设置里每一行的选择各有一个，按行的顺序排着）：取开着的那个
        const sheetItem = (label: string) =>
            page.locator('.van-action-sheet:visible').last().getByText(label, { exact: true }).click();
        const back = async () => {
            await page.getByTestId('nav-back').click();
        };
        const pathname = () => new URL(page.url()).pathname;
        // 列表的几屏（首页、文件夹、搜索）下面都有标签栏，编辑页没有
        const showList = async () => {
            // 看地址而不是看编辑页在不在：刚点开笔记时地址已经变了，编辑页可能还没画出来
            if (/\/notes\/[^/]+$/.test(new URL(page.url()).pathname)) {
                await page.getByTestId('pane-editor').waitFor();
                await back();
            }
            await page.getByTestId('tabbar').waitFor();
        };
        /** 设置页里一层层回到分区列表（地址是 /settings/<分区>，「安全」下面的一项是 /settings/security/<项>） */
        const backToSettingsList = async () => {
            while (/^\/settings\/.+/.test(new URL(page.url()).pathname)) {
                const before = page.url();
                await page.getByTestId('settings-back').click();
                await expect(page).not.toHaveURL(before);
            }
        };
        const openVault = async () => {
            await showList();
            await tab('notes');
            await page.getByTestId('open-vault').click();
            await expect(page).toHaveURL((url) => url.pathname === '/vault');
        };
        /**
         * 回到这个空间的首页（「最新」和回收站的入口在那里）：普通区点「笔记」标签；
         * 私密笔记本的首页从笔记首页的入口进去，已经在那里就不动
         */
        const spaceHome = async () => {
            await showList();
            if (!pathname().startsWith('/vault')) await tab('notes');
            else if (pathname() !== '/vault') await openVault();
        };
        // 点了之后等地址变过去：导航要经过启动的中间件，是异步的，下一步再看地址时可能还是旧的
        const mobileSettingsSection = async (label: string) => {
            await backToSettingsList();
            await page.getByTestId('settings-sections').getByText(label, { exact: true }).click();
            await expect(page).toHaveURL(/\/settings\/[^/]+$/);
        };
        return {
            async menu(item, label) {
                await item.getByTestId('item-actions').click();
                await sheetItem(label);
            },
            root: spaceHome,
            async recent() {
                await spaceHome();
                await page.getByTestId('recent-notes').click();
                await expect(page).toHaveURL(/\/recent$/);
            },
            openFolder,
            async openNote(title) {
                // 正在看另一篇时先回到列表
                await showList();
                await openNote(title);
                await page.getByTestId('pane-editor').waitFor();
            },
            back,
            tab,
            async openSearch() {
                await showList();
                await page.getByTestId('list-search').click();
                await page.locator('[data-testid="note-search"] input').waitFor();
            },
            openVault,
            async logout() {
                // 登出在首页的「更多」里
                await showList();
                await tab('notes');
                await page.getByTestId('list-actions').click();
                await sheetItem('登出');
            },
            async createNote(format) {
                await showList();
                await page.getByTestId('list-actions').click();
                await sheetItem(format === 'rich' ? '新建富文本笔记' : '新建 Markdown 笔记');
                await page.getByTestId('pane-editor').waitFor();
            },
            async pickMoveTarget(dialog, folderName) {
                const targets = dialog.getByTestId('move-target');
                await (
                    folderName === null
                        ? targets.first()
                        : targets.filter({ has: page.getByText(folderName, { exact: true }) })
                ).click();
                await dialog.getByTestId('move-confirm').click();
            },
            subfolders: () => page.getByTestId('folder-node'),
            async openTrash() {
                await spaceHome();
                await page.getByTestId('list-actions').click();
                await sheetItem('回收站');
            },
            showList,
            settingsSection: mobileSettingsSection,
            async securityPart(label) {
                await mobileSettingsSection('安全');
                await page.getByTestId('settings-security').getByText(label, { exact: true }).click();
                await expect(page).toHaveURL(/\/settings\/security\/[^/]+$/);
            },
            async leaveSettings() {
                await backToSettingsList();
                await tab('notes');
            },
            async choose(testId, label) {
                await page.getByTestId(testId).click();
                await sheetItem(label);
                // 等面板收起来，免得挡住后面要点的东西、出现在截图里
                await expect(page.locator('.van-action-sheet:visible')).toHaveCount(0);
            },
            async lock() {
                await showList();
                await tab('notes');
                await page.getByTestId('list-actions').click();
                await sheetItem('锁屏');
            },
            async leaveVault() {
                await showList();
                if (pathname() === '/vault') {
                    await page.getByTestId('nav-back').or(page.getByTestId('vault-gate-back')).first().click();
                } else {
                    await tab('notes');
                }
                await expect(page).toHaveURL((url) => url.pathname === '/');
            },
        };
    }
    return {
        async menu(item, label) {
            await item.click({ button: 'right' });
            // 紧接着上一个菜单再打开时，上一个可能还在消失的动画里：点最后弹出的那个
            await page.locator('.n-dropdown-menu').last().getByText(label, { exact: true }).click();
        },
        async root() {
            await page.getByTestId('folder-root').click();
        },
        async recent() {
            await page.getByTestId('recent-notes').click();
        },
        openFolder,
        openNote,
        async back() {
            await page.goBack();
        },
        async tab(name) {
            await page.getByTestId(DESKTOP_TABS[name]).click();
        },
        async openSearch() {
            await page.getByTestId('note-search').click();
        },
        async openVault() {
            await page.getByTestId('open-vault').click();
        },
        async logout() {
            await page.getByTestId('logout').click();
        },
        async createNote(format) {
            // 不用「新建笔记」按钮本身：它建的是设置里的默认类型
            await page.getByTestId('note-create-menu').click();
            const label = format === 'rich' ? '富文本笔记' : 'Markdown 笔记';
            await page.locator(`.n-dropdown-option-body__label:text-is("${label}")`).click();
        },
        async pickMoveTarget(dialog, folderName) {
            const select = dialog.getByTestId('note-move-target');
            if (folderName === null) {
                // 清除按钮在鼠标移上去之后才出现
                await select.hover();
                await dialog.locator('.n-base-clear').click();
            } else {
                await select.click();
                await page.locator('.n-tree-select-menu').getByText(folderName, { exact: true }).click();
            }
            await page.getByRole('button', { name: '确定' }).click();
        },
        subfolders: () => page.getByTestId('subfolder-item'),
        async openTrash() {
            await page.getByTestId('open-trash').click();
        },
        async showList() {},
        async settingsSection(label) {
            await page.locator('.n-tabs-tab', { hasText: label }).click();
        },
        async securityPart(label) {
            // 在「安全」下面的一项里时，点左边的「安全」回到列表
            await page.locator('.n-tabs-tab', { hasText: '安全' }).click();
            await page.getByTestId('settings-security').getByText(label, { exact: true }).click();
            await expect(page).toHaveURL(/\/settings\/security\/[^/]+$/);
        },
        async leaveSettings() {
            await page.getByTestId('settings-back').click();
        },
        async choose(testId, label) {
            const target = page.getByTestId(testId);
            // 下拉：点开之后在弹出的菜单里选；单选按钮组：直接点那个选项
            if (
                (await target.locator('.n-base-selection').count()) > 0 ||
                (await target.getAttribute('class'))?.includes('n-select')
            ) {
                await target.click();
                await page.locator('.n-base-select-menu').getByText(label, { exact: true }).click();
            } else {
                await target.getByText(label, { exact: true }).click();
            }
        },
        async lock() {
            await page.getByTestId('lock-now').click();
        },
        async leaveVault() {
            // 主界面的左栏里是「返回」，解锁界面和创建向导在顶栏上
            await page.getByTestId('vault-leave').or(page.getByTestId('vault-gate-back')).first().click();
        },
    };
}
