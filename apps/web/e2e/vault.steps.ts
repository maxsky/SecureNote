// 私密笔记本的端到端测试：创建（含恢复密钥的保存和确认）→ 私密文件夹和笔记 → 刷新后要求解锁 →
// 上锁、多标签页联动 → 恢复密钥解锁 → 搜索 → 回收站 → 修改二级密码、重新生成恢复密钥。
// 接在分享的流程之后。用的是真实的 KDF 参数（64 MiB、3 次），没有给测试开后门。
//
// 贯穿全程的一条断言：页面发出的任何请求，地址和请求体里都没有二级密码、恢复密钥、
// 私密文件夹的名称、私密笔记的标题和正文。
//
// 两个视口走同一份步骤：移动端是逐级进入的，看列表之前要先从编辑页回去（ctx.ui().showList()），
// 私密笔记本从笔记首页「文件夹」那一组最后的入口进去，搜索从它首页的导航栏进去，
// 回到普通区用导航栏的「返回」（更深的几层用底部的「笔记」标签）。
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type Browser, expect, type Locator, type Page, type Request, test } from '@playwright/test';
import type { LibraryContext } from './library.steps';
import {
    apiHeaders,
    defaultColorScheme,
    downloadVia,
    enlargeRootFont,
    expectRecoveryKeyLayout,
    loadChunkReport,
    onWebKit,
    packagesIn,
    Recorder,
    recoveryKeyOnPage,
    resultPath,
    rewriteJson,
    workerKindOf,
} from './support';

const random = (): string => Math.random().toString(36).slice(2, 10);

// 这些是测试自己定的，每次运行不同。它们（以及恢复密钥）不应当出现在任何请求里
const VAULT_PASSWORD = `二级密码-${random()}-Kx7!mq`;
const NEW_VAULT_PASSWORD = `新的二级密码-${random()}-Zp4#wn`;
const FOLDER = `保险柜${random()}`;
const TITLE = `绝密计划书${random()}`;
const BODY = `代号夜莺在周五行动${random()}`;
const SECOND_TITLE = `旅行预算表${random()}`;
/** 只在正文里、摘要里没有的词：前面的文字把它挤出了摘要 */
const DEEP_WORD = `登机口${random()}`;
const SECOND_BODY = `机票三千住宿两千${random()}${'，随手记几笔'.repeat(50)}，${DEEP_WORD}`;

interface WireRequest {
    method: string;
    url: string;
    body: string;
}

/**
 * 这里的流程走完之后私密笔记本的样子，后面的用例（vault-more.steps.ts）接着用：
 * 现在的二级密码、留在里面的那个文件夹和那篇笔记。
 */
export const vaultFixture = {
    password: NEW_VAULT_PASSWORD,
    folder: FOLDER,
    title: TITLE,
    body: BODY,
} as const;

/** 现在有效的恢复密钥（设置里重新生成的那一把）。后面导入加密的包时用它解开 */
export const vaultRecovery = { key: '' };

export function registerVaultTests(ctx: LibraryContext): void {
    const page = () => ctx.page();
    const input = (testId: string, target: Page = page()): Locator =>
        target.locator(`[data-testid="${testId}"] input, [data-testid="${testId}"] textarea`).first();
    const noteItems = (target: Page = page()): Locator => target.getByTestId('note-item');
    const saveState = (target: Page = page()): Locator => target.getByTestId('save-state');
    const richBody = (target: Page = page()): Locator => target.locator('[data-testid="rich-editor"] .ProseMirror');
    const titleInput = (target: Page = page()): Locator => target.locator('[data-testid="note-title"] input');
    /** 已解锁的主界面。移动端一屏一层：列表上方有私密笔记本的标识，编辑页占满整屏 */
    const library = (target: Page = page()): Locator =>
        ctx.isMobile()
            ? target.locator('[data-testid="vault-banner"], [data-testid="pane-editor"]').first()
            : target.getByTestId('vault-library');
    const unlockPanel = (target: Page = page()): Locator => target.getByTestId('vault-unlock');
    const currentId = (): string => new URL(page().url()).pathname.split('/').pop()!;
    const headers = () => ({ origin: ctx.origin(), ...apiHeaders });

    /** 私密流程期间页面发出的每一个请求 */
    const wire: WireRequest[] = [];
    const capture = (request: Request): void => {
        wire.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' });
    };
    const apiCalls = (from = 0): string[] =>
        wire
            .slice(from)
            .filter((request) => request.url.startsWith(`${ctx.origin()}/api/`))
            .map((request) => `${request.method} ${new URL(request.url).pathname}`);

    /** 显示过的恢复密钥：创建时的，和重新生成的 */
    const recoveryKeys: string[] = [];
    const ids = { folder: '', note: '', second: '' };

    async function readRecoveryKey(): Promise<string> {
        const groups = await page().getByTestId('recovery-group').allTextContents();
        const key = groups.map((group) => group.trim()).join('-');
        expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
        return key;
    }

    /** 抄写确认：照着恢复密钥填上要求的那几组。 */
    async function fillConfirmGroups(key: string, transform: (group: string) => string = (group) => group) {
        const inputs = page().getByTestId('recovery-confirm-input');
        await expect(inputs).toHaveCount(3);
        const groups = key.split('-');
        for (const field of await inputs.all()) {
            const index = Number(await field.getAttribute('data-group'));
            await field.locator('input').fill(transform(groups[index]!));
        }
    }

    async function unlockWithPassword(password: string, target: Page = page()): Promise<void> {
        await input('vault-password', target).fill(password);
        await target.getByTestId('vault-unlock-submit').click();
    }

    async function unlockWithRecoveryKey(key: string, target: Page = page()): Promise<void> {
        if ((await input('vault-recovery-key', target).count()) === 0) {
            await target.getByTestId('vault-unlock-switch').click();
        }
        await input('vault-recovery-key', target).fill(key);
        await target.getByTestId('vault-unlock-submit').click();
    }

    /** 用恢复密钥解锁之后问一次要不要设新的二级密码：这里选「以后再说」 */
    async function skipNewPassword(target: Page = page()): Promise<void> {
        await expect(target.getByText('设置新的二级密码？')).toBeVisible({ timeout: 60_000 });
        await target.getByRole('button', { name: '以后再说' }).click();
        await expect(target.getByText('设置新的二级密码？')).toBeHidden();
    }

    /** 服务端此刻存着的私密流，原样（密文）。 */
    async function serverVaultStream(): Promise<{ text: string; notes: { id: string }[]; deleted: { id: string }[] }> {
        const response = await page().request.get('/api/v1/sync/changes?scope=vault&cursor=0', { headers: apiHeaders });
        expect(response.status(), await response.text()).toBe(200);
        const text = await response.text();
        const json = JSON.parse(text) as { vault_notes: { id: string }[]; deleted: { id: string }[] };
        return { text, notes: json.vault_notes, deleted: json.deleted };
    }

    test('移动端：底部是笔记、设置；私密笔记本的入口是笔记首页导航栏左边的盾牌，进去之后导航栏的返回回到首页', async () => {
        test.skip(!ctx.isMobile(), '桌面的入口在左栏下方，没有底部标签');
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        await expect(page().getByTestId('tabbar').locator('.van-tabbar-item')).toHaveText(['笔记', '设置']);
        // 导航栏左边的一个盾牌，读屏读作「私密笔记本」；「文件夹」那一组里不再有这一行
        const entry = page().getByTestId('open-vault');
        await expect(page().locator('.van-nav-bar__left').getByTestId('open-vault')).toBeVisible();
        await expect(entry).toHaveAttribute('aria-label', '私密笔记本');
        await expect(page().getByRole('button', { name: '私密笔记本' })).toBeVisible();
        const folders = page()
            .locator('.van-cell-group')
            .filter({ has: page().getByTestId('folder-create') });
        await expect(folders.getByTestId('open-vault')).toHaveCount(0);

        // 进去：还没创建，是创建向导；底部亮着的还是「笔记」，导航栏左边是返回
        await entry.click();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault`);
        await expect(page().getByTestId('vault-create')).toBeVisible();
        await expect(page().getByTestId('tab-notes')).toHaveClass(/van-tabbar-item--active/);
        await page().getByTestId('vault-gate-back').click();
        await expect(page()).toHaveURL(`${ctx.origin()}/`);
        await expect(page().getByTestId('home-page')).toBeVisible();
        // 是后退回来的：浏览器再前进一步又是私密笔记本
        await page().goForward();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault`);
        await expect(page().getByTestId('vault-create')).toBeVisible();

        // 直接打开的地址没有上一页：返回换成首页的地址
        await page().goto('/vault');
        await expect(page().getByTestId('vault-create')).toBeVisible();
        await page().getByTestId('vault-gate-back').click();
        await expect(page()).toHaveURL(`${ctx.origin()}/`);
        await expect(entry).toBeVisible();
    });

    test('私密笔记本：从入口进入（桌面在左栏下方，移动端是笔记首页导航栏左边的盾牌）；没有创建时是创建向导，二级密码有校验和强度提示', async () => {
        ctx.context().on('request', capture);
        await page().goto('/');
        // 锁屏再用主密码解开：这样页面记着主密码的摘要，下面查得出二级密码和它相同
        await ctx.ui().lock();
        await page().locator('[data-testid="lock-password"] input').fill(ctx.password());
        await page().getByTestId('lock-unlock').click();
        await expect(page().getByTestId('lock-screen')).toHaveCount(0, { timeout: 60_000 });
        await ctx.ui().openVault();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault`);
        await expect(page().getByTestId('vault-create')).toBeVisible();
        await expect(page().getByTestId('vault-create')).toContainText('服务端（包括 Cloudflare 账号）只能看到密文');

        const next = page().getByTestId('vault-create-next');
        // 至少 8 个字符
        await input('vault-new-password').fill('1234567');
        await input('vault-new-password-confirm').fill('1234567');
        await next.click();
        await expect(page().getByText('二级密码至少 8 个字符')).toBeVisible();
        // 两次输入要一致
        await input('vault-new-password').fill(VAULT_PASSWORD);
        await input('vault-new-password-confirm').fill(`${VAULT_PASSWORD}x`);
        await next.click();
        await expect(page().getByText('两次输入的二级密码不一致')).toBeVisible();
        // 不能和主密码相同
        await input('vault-new-password').fill(ctx.password());
        await input('vault-new-password-confirm').fill(ctx.password());
        await next.click();
        await expect(page().getByText('不能和主密码相同')).toBeVisible({ timeout: 60_000 });
        await expect(page().getByTestId('recovery-key')).toHaveCount(0);
        // 偏弱的密码：有强度提示，继续之前要二次确认
        await input('vault-new-password').fill('12345678');
        await input('vault-new-password-confirm').fill('12345678');
        await expect(page().getByTestId('vault-strength')).toContainText('偏弱');
        await next.click();
        await expect(page().getByText('二级密码偏弱')).toBeVisible();
        await page().getByRole('button', { name: '换一个', exact: true }).click();
        await expect(page().getByTestId('recovery-key')).toHaveCount(0);
        await input('vault-new-password').fill(VAULT_PASSWORD);
        await expect(page().getByTestId('vault-strength')).toContainText('强');
        await ctx.screenshot('30-vault-create');

        // 到这里什么都没有提交
        expect(apiCalls().filter((call) => call.startsWith('POST /api/v1/vault'))).toEqual([]);
    });

    test('创建：恢复密钥只显示一次，四种保存方式都在浏览器里完成；确认抄对了才提交', async () => {
        const workers: string[] = [];
        page().on('worker', (worker) => workers.push(worker.url()));
        await input('vault-new-password').fill(VAULT_PASSWORD);
        await input('vault-new-password-confirm').fill(VAULT_PASSWORD);
        await page()
            .getByTestId('vault-create-next')
            .evaluate((button) => {
                const seen = new Set<string>();
                new MutationObserver(() => seen.add((button.textContent ?? '').trim())).observe(button, {
                    subtree: true,
                    childList: true,
                    characterData: true,
                });
                (window as unknown as { __e2eVaultTexts: Set<string> }).__e2eVaultTexts = seen;
            });
        await page().getByTestId('vault-create-next').click();
        await expect(page().getByTestId('recovery-key')).toBeVisible({ timeout: 60_000 });
        // Argon2id 在 Web Worker 里算，期间按钮上显示进度
        expect(
            await page().evaluate(() => [...(window as unknown as { __e2eVaultTexts: Set<string> }).__e2eVaultTexts]),
        ).toContain('正在派生密钥…');
        expect(workers.some((url) => url.startsWith(ctx.origin()) && workerKindOf(url) === 'kdf.worker')).toBe(true);

        const key = await readRecoveryKey();
        recoveryKeys.push(key);
        // 带序号，铺满：桌面和手机（Pixel 7 的 412 宽、iPhone 15 的 393 宽）正常字号都是 3 列；手机另外量 360、320 宽
        await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 3);
        // 调大字号（根元素 28px，相当于浏览器设置里的「特大」再大一点）：3 列放不下，退回 2 列
        const restoreFont = await enlargeRootFont(page(), 28);
        try {
            await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 2);
            await page()
                .getByTestId('recovery-key')
                .evaluate((element) => element.scrollIntoView({ block: 'center' }));
            await ctx.screenshot('31b-vault-recovery-key-large-font');
        } finally {
            await restoreFont();
            // 移动端是整页滚动，滚回顶上，后面的截图和原来一样从页头拍起（桌面这一页放得下，没有滚）
            await page().evaluate(() => window.scrollTo(0, 0));
        }
        if (ctx.isMobile()) {
            // 常见的 360 宽还是 3 列；最窄的 320 宽是 2 列；再调大字号，2 列也放不下时整体等比缩小，还是 2 列、不换行、不超出
            const size = page().viewportSize()!;
            try {
                await page().setViewportSize({ width: 360, height: size.height });
                await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 3);
                await ctx.screenshot('31c-vault-recovery-key-360');
                await page().setViewportSize({ width: 320, height: size.height });
                await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 2);
                await ctx.screenshot('31a-vault-recovery-key-320');
                const restore = await enlargeRootFont(page(), 28);
                try {
                    await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 2);
                } finally {
                    await restore();
                }
            } finally {
                await page().setViewportSize(size);
            }
        }
        const before = wire.length;

        // 下载为文件：内容里有恢复密钥、实例地址、生成日期和用途说明
        const download = await downloadVia(page(), () => page().getByTestId('recovery-download').click());
        if (download) {
            expect(download.suggestedFilename()).toMatch(/^securenote-recovery-key-\d{8}\.txt$/);
            const file = readFileSync((await download.path())!, 'utf8');
            expect(file).toContain(`恢复密钥：${key}`);
            expect(file).toContain(`实例地址：${ctx.origin()}`);
            expect(file).toMatch(/生成日期：\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
            expect(file).toContain('用恢复密钥解锁');
        }

        // 打印：「恢复密钥单」放在一个看不见的 iframe 里，调用的是那个 iframe 的打印，页面本身不打印。
        // iframe 一加进页面就把它的打印换掉，记下打印那一刻 iframe 里的整页
        await page().evaluate(() => {
            const state = window as unknown as { __e2ePrints: string[] };
            state.__e2ePrints = [];
            window.print = () => state.__e2ePrints.push('page');
            new MutationObserver((records) => {
                for (const node of records.flatMap((record) => [...record.addedNodes])) {
                    if (!(node instanceof HTMLIFrameElement) || !node.contentWindow) continue;
                    const frame = node.contentWindow;
                    frame.print = () => state.__e2ePrints.push(frame.document.documentElement.outerHTML);
                }
            }).observe(document.body, { childList: true });
        });
        await page().getByTestId('recovery-print').click();
        const printed = () => page().evaluate(() => (window as unknown as { __e2ePrints: string[] }).__e2ePrints);
        await expect.poll(async () => (await printed()).length).toBe(1);
        const [sheetHtml] = await printed();
        expect(sheetHtml).toMatch(/^<html/);
        await expect(page().getByTestId('vault-create')).toBeVisible();

        // 实际印出来的样子：把那一页原样打开，按打印的样式生成 PDF（和浏览器「打印 → 存为 PDF」同一条渲染路径）。
        // 内容齐全，只有一页；PDF 留在 e2e/.results 里，可以打开看纸面效果
        const sheetPage = await ctx.context().newPage();
        try {
            await sheetPage.setContent(sheetHtml!);
            await sheetPage.emulateMedia({ media: 'print' });
            const sheet = await sheetPage.locator('body').innerText();
            expect(sheet).toContain('SecureNote 私密笔记本恢复密钥');
            expect(sheet).toContain(ctx.origin());
            expect(sheet).toContain('用恢复密钥解锁');
            // 恢复密钥和屏幕上一样两列、带序号；按 A4 的宽度量，截一张看纸面
            await sheetPage.setViewportSize({ width: 794, height: 1123 });
            await expectRecoveryKeyLayout(
                {
                    container: sheetPage.locator('.sn-rk'),
                    numbers: sheetPage.locator('.sn-rk-no'),
                    groups: sheetPage.locator('.sn-rk-group'),
                },
                key,
                3,
            );
            await sheetPage.screenshot({ path: resultPath('recovery-sheet.png') });
            // 生成 PDF 只有 Chromium 能做
            if (!onWebKit(page())) {
                const pdf = await sheetPage.pdf({
                    format: 'A4',
                    path: resultPath('recovery-sheet.pdf'),
                });
                expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
                expect(pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).toHaveLength(1);
            }
        } finally {
            await sheetPage.close();
        }

        // 复制
        // WebKit 不能授予读剪贴板的权限：只看提示
        if (!onWebKit(page())) {
            await ctx.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ctx.origin() });
        }
        await page().getByTestId('recovery-copy').click();
        await expect(page().getByText('已复制到剪贴板')).toBeVisible();
        if (!onWebKit(page())) expect(await page().evaluate(() => navigator.clipboard.readText())).toBe(key);

        // 发到自己的邮箱：只是一个 mailto: 链接，旁边提示邮件是明文存放的
        const mailto = (await page().getByTestId('recovery-mail').getAttribute('href'))!;
        expect(mailto.startsWith('mailto:?subject=')).toBe(true);
        expect(new URLSearchParams(mailto.slice('mailto:?'.length)).get('body')).toContain(key);
        await expect(page().getByTestId('recovery-mail-hint')).toContainText('邮件是明文存放的');
        // 等「已复制到剪贴板」的提示消失再截图：移动端的提示在屏幕正中，会盖住恢复密钥
        await expect(page().getByText('已复制到剪贴板')).toBeHidden();
        await ctx.screenshot('31-vault-recovery-key');

        // 四种方式都没有发出任何接口请求
        expect(apiCalls(before)).toEqual([]);

        // 没有勾「已经保存好了」不能继续
        await expect(page().getByTestId('vault-create-to-confirm')).toBeDisabled();
        await page().getByTestId('recovery-saved').click();
        await page().getByTestId('vault-create-to-confirm').click();

        // 抄错了：不提交
        await fillConfirmGroups(key, () => 'ZZZZZ');
        await page().getByTestId('vault-create-finish').click();
        await expect(page().getByText('和恢复密钥对不上').first()).toBeVisible();
        expect(apiCalls(before)).toEqual([]);

        // 抄对了（小写也认）才提交。提交要求最近再次验证过身份，登录太久了会先问一次主密码
        await fillConfirmGroups(key, (group) => group.toLowerCase());
        await page().getByTestId('vault-create-finish').click();
        const reauth = page().getByTestId('reauth-dialog');
        await expect(reauth.or(library())).toBeVisible({ timeout: 60_000 });
        if (await reauth.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(library()).toBeVisible({ timeout: 60_000 });
        await expect(page().getByText('私密笔记本已创建')).toBeVisible();

        // 一眼看得出现在是在私密笔记本里；有上锁按钮和回到普通区的入口
        await expect(page().getByTestId('vault-badge')).toHaveText('私密笔记本');
        await expect(page().getByTestId('vault-lock')).toBeVisible();
        if (ctx.isMobile()) {
            // 私密笔记本在「笔记」下面：底部亮着「笔记」，导航栏左边是回到普通区的返回
            await expect(page().getByTestId('tab-notes')).toHaveClass(/van-tabbar-item--active/);
            await expect(page().getByTestId('nav-back')).toBeVisible();
            await expect(page().getByTestId('home-title')).toHaveText('私密笔记本');
        } else {
            await expect(page().getByTestId('vault-leave')).toBeVisible();
            await expect(page().getByTestId('folder-root')).toBeVisible();
        }
        // 私密笔记本里只按文件夹看，没有「最新」
        await expect(page().getByTestId('recent-notes')).toHaveCount(0);
        await ctx.screenshot('32-vault-empty');

        // 提交的是认证值和密钥槽
        const created = wire.find((request) => request.method === 'POST' && request.url.endsWith('/api/v1/vault'));
        const body = JSON.parse(created!.body) as Record<string, unknown>;
        expect(Object.keys(body).sort()).toEqual(
            ['kdf', 'kdf_salt', 'password_auth', 'password_slot', 'recovery_auth', 'recovery_slot', 'vk_id'].sort(),
        );
        // 正式的参数，没有为了测试调低
        expect(body.kdf).toEqual({ alg: 'argon2id', memory_kib: 65536, iterations: 3, parallelism: 1 });
        const status = (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()) as Record<
            string,
            unknown
        >;
        expect(status).toMatchObject({ exists: true, unlocked: true });
    });

    /**
     * 私密笔记本首页的导航栏东西最多（左边返回，右边搜索、新建、更多）。标题在中间，
     * 左边的返回和右边第一个按钮都不能碰到它；放不下时省略，整句还在（读屏照样读得到）
     */
    async function expectNavTitleClear(target: Page, title: string): Promise<void> {
        const navBar = target.locator('.van-nav-bar').filter({ has: target.getByTestId('nav-back') });
        await expect(navBar.locator('.van-nav-bar__title')).toHaveText(title);
        const box = async (selector: string) => (await navBar.locator(selector).first().boundingBox())!;
        const left = await box('.van-nav-bar__left > *');
        const middle = await box('.van-nav-bar__title');
        const right = await box('.van-nav-bar__right > *');
        expect(left.x + left.width, '左边的返回压着标题').toBeLessThanOrEqual(middle.x);
        expect(middle.x + middle.width, '标题碰到了右边的按钮').toBeLessThanOrEqual(right.x);
    }

    test('移动端：私密笔记本首页导航栏的标题是「私密笔记本」；最窄的 320 宽，中文和英文的标题都不碰两边的按钮', async () => {
        test.skip(!ctx.isMobile(), '桌面没有这一层导航栏');
        const size = page().viewportSize()!;
        try {
            await page().setViewportSize({ width: 320, height: size.height });
            await expectNavTitleClear(page(), '私密笔记本');
            await ctx.screenshot('32a-vault-empty-320');
        } finally {
            await page().setViewportSize(size);
        }

        // 英文：另开一个标签页（同一个会话），界面语言是英文，在那边解锁。语言记在本机，看完改回来
        const savedLocale = await page().evaluate(() => localStorage.getItem('securenote-locale'));
        const other = await ctx.context().newPage();
        try {
            await other.setViewportSize({ width: 320, height: size.height });
            await other.addInitScript(() => localStorage.setItem('securenote-locale', 'en'));
            await rewriteJson<Record<string, unknown>>(other, '**/api/v1/preferences', (body) => ({
                ...body,
                language: 'en',
            }));
            await other.goto('/vault');
            await expect(unlockPanel(other)).toBeVisible();
            await unlockWithPassword(VAULT_PASSWORD, other);
            await expect(library(other)).toBeVisible({ timeout: 60_000 });
            await expectNavTitleClear(other, 'Vault');
            await other.screenshot({ path: resultPath('32b-vault-empty-320-en.png'), animations: 'disabled' });
        } finally {
            await other.close();
            await page().evaluate((locale) => {
                if (locale === null) localStorage.removeItem('securenote-locale');
                else localStorage.setItem('securenote-locale', locale);
            }, savedLocale);
        }
        await expect(library()).toBeVisible();
    });

    test('私密文件夹和笔记：新建、编辑、自动保存；服务端只有密文；没有分享和上传的入口', async () => {
        // 文件夹
        await page().getByTestId('folder-create').click();
        await page().locator('[data-testid="folder-name"] input').fill(FOLDER);
        await page().locator('[data-testid="folder-name"] input').press('Enter');
        const folder = page().getByTestId('folder-node').filter({ hasText: FOLDER });
        await expect(folder).toBeVisible();
        await folder.click();
        await expect(page()).toHaveURL(/\/vault\/folders\/[0-9a-f-]{36}$/);
        ids.folder = currentId();
        await expect(page().getByTestId('note-list-heading')).toHaveText(FOLDER);

        // 笔记：建在这个文件夹里
        await page().getByTestId('note-create').click();
        await expect(page()).toHaveURL(/\/vault\/notes\/[0-9a-f-]{36}$/);
        ids.note = currentId();
        await expect(richBody()).toBeVisible();
        await titleInput().fill(TITLE);
        await richBody().click();
        await page().keyboard.type(BODY);
        await expect(saveState()).toHaveAttribute('data-state', 'dirty');
        // 停止输入几秒后自动保存
        await expect(saveState()).toHaveAttribute('data-state', 'clean');

        // 私密笔记不能分享。这个实例启用了附件，私密笔记里同样可以上传（上传的是密文，见 vault-more.steps.ts）
        await expect(page().getByTestId('editor-toolbar')).toBeVisible();
        await expect(page().getByTestId('note-share')).toHaveCount(0);
        await expect(page().getByTestId('tool-upload')).toHaveCount(1);
        // 移动端的编辑页占满整屏，导航栏上标出这是私密笔记本里的笔记
        if (ctx.isMobile()) await expect(page().getByTestId('vault-editor-badge')).toHaveText('私密笔记本');

        // 列表里显示解密后的标题和摘要
        await ctx.ui().showList();
        const item = noteItems().filter({ hasText: TITLE });
        await expect(item).toContainText(BODY);

        // 第二篇：建在最外层
        await ctx.ui().root();
        await page().getByTestId('note-create').click();
        await expect.poll(() => currentId()).not.toBe(ids.note);
        await expect(page()).toHaveURL(/\/vault\/notes\/[0-9a-f-]{36}$/);
        ids.second = currentId();
        await titleInput().fill(SECOND_TITLE);
        await richBody().click();
        await page().keyboard.type(SECOND_BODY);
        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        await ctx.ui().showList();
        // 最外层只列没放进文件夹的这一篇，第一篇在文件夹里
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText(SECOND_TITLE);
        await expect(page().getByTestId('folder-node').filter({ hasText: FOLDER })).toBeVisible();
        await ctx.screenshot('33-vault-notes');
        if (ctx.isMobile()) {
            // 深色模式下私密笔记本的那一条标识（外观跟随系统，不用刷新：刷新就上锁了）
            await page().emulateMedia({ colorScheme: 'dark' });
            try {
                await ctx.screenshot('33b-vault-notes-dark');
            } finally {
                await page().emulateMedia({ colorScheme: defaultColorScheme() });
            }
        }
        // 断网时私密笔记本里不能新建：先确认连得上服务器，连不上就说明，不打开编辑页
        await ctx.context().setOffline(true);
        try {
            const where = page().url();
            await page().getByTestId('note-create').click();
            await expect(page().getByText('连接服务器失败，不能新建私密笔记').first()).toBeVisible();
            expect(page().url()).toBe(where);
            // 整理（置顶、移动等）也不行：说的是私密笔记本暂时只读，和 App 同一句（不是通用的「请检查网络」）
            await ctx.ui().menu(noteItems().filter({ hasText: SECOND_TITLE }), '置顶');
            await expect(page().getByText('连接服务器失败，私密笔记本暂时只读。').first()).toBeVisible();
            if (!ctx.isMobile()) {
                // 桌面的提示条是展开高度进来的，叠在上一条下面：等它展开了再截
                const message = page().locator('.n-message-wrapper', { hasText: '私密笔记本暂时只读' });
                await expect.poll(async () => (await message.boundingBox())?.height ?? 0).toBeGreaterThan(30);
            }
            await ctx.screenshot('33d-vault-change-offline');
        } finally {
            await ctx.context().setOffline(false);
        }

        // 下一个用例接着编辑第二篇
        await ctx.ui().openNote(SECOND_TITLE);

        // 断网之前打开着的私密笔记：断网后只读，说明为什么改不了；连上后恢复编辑
        await expect(richBody()).toHaveAttribute('contenteditable', 'true');
        await ctx.context().setOffline(true);
        try {
            await expect(page().getByTestId('vault-offline-notice')).toContainText('私密笔记暂时只读');
            await expect(richBody()).toHaveAttribute('contenteditable', 'false');
            await expect(titleInput()).toHaveAttribute('readonly', '');
            // 格式按钮没了。手机的底部工具栏只读时还留着右端的「目录」「全屏阅读」（D49），桌面整条都不显示
            await expect(page().getByTestId(ctx.isMobile() ? 'format-buttons' : 'editor-toolbar')).toHaveCount(0);
            await ctx.screenshot('33c-vault-offline');
        } finally {
            await ctx.context().setOffline(false);
        }
        await expect(page().getByTestId('vault-offline-notice')).toHaveCount(0);
        await expect(richBody()).toHaveAttribute('contenteditable', 'true');
        await expect(titleInput()).not.toHaveAttribute('readonly', '');

        // 服务端手里只有密文：元数据和正文里都找不到明文
        const stream = await serverVaultStream();
        expect(stream.notes.map((note) => note.id).sort()).toEqual([ids.note, ids.second].sort());
        const contents = await page().request.post('/api/v1/sync/contents', {
            headers: headers(),
            data: { scope: 'vault', ids: [ids.note, ids.second] },
        });
        const stored = `${stream.text}\n${await contents.text()}`;
        for (const plain of [FOLDER, TITLE, BODY, SECOND_TITLE, SECOND_BODY]) expect(stored).not.toContain(plain);
        expect(stored).toContain('"meta_enc":"U04B');
        expect(stored).toContain('"content_enc":"U04B');
        // 修订号是保存之后的版本号：新建是 1，保存一次之后是 2
        expect(JSON.parse(await contents.text()).vault_contents[0].content_version).toBeGreaterThanOrEqual(2);

        // 普通区的接口看不到私密条目
        const normalNotes = await (await page().request.get('/api/v1/notes', { headers: apiHeaders })).text();
        expect(normalNotes).not.toContain(ids.note);
        const normalStream = await (
            await page().request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
        ).text();
        expect(normalStream).not.toContain(ids.note);
        expect(normalStream).not.toContain(ids.folder);
    });

    test('改标题：停下来时标题框不被拉取到的旧标题盖回去，存上的是完整的标题', async () => {
        // 2026-12-06 查出的（D44）：私密笔记本改标题前先拉一次，拉到的是自己上一次写入的回声；编辑页把它当成别处的修改，
        // 标题框退回保存前的标题，接着输入就把服务端的标题存成残缺的（列表却是新标题）
        const first = `${SECOND_TITLE}·改`;
        const full = `${first}完`;
        const pushed = () => page().waitForResponse((response) => response.url().endsWith('/api/v1/sync/push'));
        // 光标放到末尾（移动端点一下标题框，光标落在点到的位置，End 键不一定挪得过去）
        await titleInput().focus();
        await titleInput().evaluate((element: HTMLInputElement) =>
            element.setSelectionRange(element.value.length, element.value.length),
        );
        // 打一半停下来：保存标题（之前先拉一次）之后，标题框还是刚打的
        let saved = pushed();
        await page().keyboard.type('·改');
        await saved;
        await expect(titleInput()).toHaveValue(first);
        // 接着打
        saved = pushed();
        await page().keyboard.type('完');
        await saved;
        await expect(titleInput()).toHaveValue(full);
        // 列表和标题框一致；离开再回来，载入的也是完整的标题
        await ctx.ui().showList();
        await expect(noteItems().filter({ hasText: full })).toHaveCount(1);
        await ctx.ui().openNote(full);
        await expect(titleInput()).toHaveValue(full);
        // 改回原来的标题，后面的用例接着编辑这一篇
        saved = pushed();
        await titleInput().fill(SECOND_TITLE);
        await saved;
        await expect(titleInput()).toHaveValue(SECOND_TITLE);
        await ctx.ui().showList();
        await expect(noteItems().filter({ hasText: full })).toHaveCount(0);
        await ctx.ui().openNote(SECOND_TITLE);
        await expect(titleInput()).toHaveValue(SECOND_TITLE);
    });

    test('草稿加密之后才写进本机；保存成功后删掉', async () => {
        const draftText = `还没保存的秘密${random()}`;
        await richBody().click();
        await page().keyboard.press('End');
        await page().keyboard.type(draftText);
        // 内容变化后不到一秒就写草稿，几秒后才自动保存
        await expect.poll(() => storedValues(page(), 'securenote-drafts-vault', 'vault')).toHaveLength(1);
        const [draft] = (await storedValues(page(), 'securenote-drafts-vault', 'vault')) as {
            v: number;
            enc: string;
        }[];
        expect(draft!.v).toBe(1);
        expect(draft!.enc.startsWith('U04B')).toBe(true);
        expect(JSON.stringify(draft)).not.toContain(draftText);
        expect(JSON.stringify(draft)).not.toContain(SECOND_BODY);
        // 普通区的草稿库里没有它
        expect(JSON.stringify(await storedValues(page(), 'securenote-drafts', 'normal'))).not.toContain(ids.second);

        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        await expect.poll(() => storedValues(page(), 'securenote-drafts-vault', 'vault')).toHaveLength(0);
        // 草稿里的文字随正文一起保存了；它同样不应当出现在任何请求里
        expect(wire.some((request) => request.body.includes(draftText))).toBe(false);
    });

    test('刷新页面等于上锁；密码不对有提示；二级密码解锁后内容还在', async () => {
        await page().goto(`/vault/notes/${ids.note}`);
        // 这是一次整页加载：内存里的钥匙没有了
        await expect(unlockPanel()).toBeVisible();
        await expect(library()).toHaveCount(0);
        await expect(page().getByText(TITLE)).toHaveCount(0);
        // 服务端的解锁态可能还在，但这不算解锁
        expect(
            ((await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()) as { exists: boolean })
                .exists,
        ).toBe(true);

        // 这台设备上没有留下任何私密内容：浏览器的存储里找不到名称、标题、正文、二级密码和恢复密钥
        const [local, session] = await page().evaluate(() => [
            JSON.stringify(Object.entries(localStorage)),
            JSON.stringify(Object.entries(sessionStorage)),
        ]);
        const cachedMeta = JSON.stringify(await storedValues(page(), 'securenote-note-meta', 'notes'));
        const stored = await everythingStored(page());
        for (const secret of [TITLE, BODY, SECOND_TITLE, SECOND_BODY, FOLDER, VAULT_PASSWORD, recoveryKeys[0]!]) {
            expect(local).not.toContain(secret);
            expect(session).not.toContain(secret);
            expect(cachedMeta).not.toContain(secret);
            // 不只是上面几处：每个 IndexedDB 库、Cache Storage 里都没有
            expect(stored).not.toContain(secret);
        }
        // 私密条目的 id 也不进 localStorage（展开了哪些文件夹、每篇笔记用的视图，普通区是记在那里的）和元数据缓存。
        // sessionStorage 里路由记着各个地址的滚动位置，地址里本来就有 id，这一项不算
        for (const id of [ids.note, ids.second, ids.folder]) {
            expect(local).not.toContain(id);
            expect(cachedMeta).not.toContain(id);
        }

        // 密码不对
        await unlockWithPassword(`${VAULT_PASSWORD}-不对`);
        await expect(page().getByTestId('vault-unlock-error')).toContainText('二级密码不正确', { timeout: 60_000 });
        await expect(unlockPanel()).toBeVisible();
        await ctx.screenshot('34-vault-unlock-error');

        // 正确的密码：派生、验证、解密，按钮上依次显示进行到哪一步
        await page()
            .getByTestId('vault-unlock-submit')
            .evaluate((button) => {
                const seen = new Set<string>();
                new MutationObserver(() => seen.add((button.textContent ?? '').trim())).observe(button, {
                    subtree: true,
                    childList: true,
                    characterData: true,
                });
                (window as unknown as { __e2eVaultTexts: Set<string> }).__e2eVaultTexts = seen;
            });
        await unlockWithPassword(VAULT_PASSWORD);
        await expect(library()).toBeVisible({ timeout: 60_000 });
        expect(
            await page().evaluate(() => [...(window as unknown as { __e2eVaultTexts: Set<string> }).__e2eVaultTexts]),
        ).toContain('正在派生密钥…');

        // 地址没变，打开的还是那篇笔记，内容都在
        await expect(page()).toHaveURL(`${ctx.origin()}/vault/notes/${ids.note}`);
        await expect(titleInput()).toHaveValue(TITLE);
        await expect(richBody()).toContainText(BODY);
        // 只是打开，没有改动，不触发保存
        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        await ctx.ui().showList();
        await expect(noteItems()).toHaveCount(1);
        await expect(page().getByTestId('folder-node').filter({ hasText: FOLDER })).toBeVisible();
    });

    test('上锁：回到解锁界面，服务端的解锁态一并清掉；另一个标签页同时上锁；恢复密钥可以解锁', async () => {
        // 另一个标签页（同一个会话）各自解锁
        const other = await ctx.context().newPage();
        try {
            await other.goto('/vault');
            await expect(unlockPanel(other)).toBeVisible();
            await unlockWithRecoveryKey(recoveryKeys[0]!.toLowerCase().replaceAll('-', ' '), other);
            await skipNewPassword(other);
            await expect(library(other)).toBeVisible({ timeout: 60_000 });
            await expect(noteItems(other)).toHaveCount(1);

            // 这个标签页上锁
            await page().getByTestId('vault-lock').click();
            await expect(unlockPanel()).toBeVisible();
            await expect(page().getByTestId('vault-lock-reason')).toContainText('已上锁');
            await expect(page().getByText(TITLE)).toHaveCount(0);
            await expect
                .poll(
                    async () =>
                        (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()).unlocked,
                )
                .toBe(false);
            // 另一个标签页跟着上锁
            await expect(unlockPanel(other)).toBeVisible();
            await expect(other.getByTestId('vault-lock-reason')).toContainText('已在另一个标签页上锁');
            await expect(other.getByText(TITLE)).toHaveCount(0);
            // 解锁、浏览过之后上锁（不刷新页面）：本机的任何存储里都没有私密内容
            const stored = await everythingStored(page());
            for (const secret of [TITLE, BODY, SECOND_TITLE, SECOND_BODY, FOLDER, VAULT_PASSWORD, recoveryKeys[0]!]) {
                expect(stored).not.toContain(secret);
            }
        } finally {
            await other.close();
        }
        await ctx.screenshot('35-vault-locked');

        // 恢复密钥写错了：本地就能发现，不发请求
        const before = wire.length;
        const key = recoveryKeys[0]!;
        await unlockWithRecoveryKey(`${key.slice(0, -1)}${key.endsWith('0') ? '8' : '0'}`);
        await expect(page().getByTestId('vault-unlock-error')).toContainText('没有通过校验');
        expect(apiCalls(before).filter((call) => call.includes('/unlock'))).toEqual([]);

        // 用恢复密钥解锁：带空格和小写也认
        await unlockWithRecoveryKey(key.toLowerCase().replaceAll('-', '  '));
        await expect(page().getByText('设置新的二级密码？')).toBeVisible({ timeout: 60_000 });
        await ctx.screenshot('35b-vault-new-password-prompt');
        await skipNewPassword();
        await expect(library()).toBeVisible({ timeout: 60_000 });
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().filter({ hasText: SECOND_TITLE })).toBeVisible();
    });

    test('解锁态在服务端过期（423 vault_locked）时回到解锁界面', async () => {
        // 绕过页面，直接让服务端上锁：对页面来说就是解锁态过期了
        const locked = await page().request.post('/api/v1/vault/lock', { headers: headers() });
        expect(locked.status()).toBe(204);
        await noteItems().filter({ hasText: SECOND_TITLE }).click();
        await expect(unlockPanel()).toBeVisible();
        await expect(page().getByTestId('vault-lock-reason')).toContainText('解锁已过期');
        await unlockWithRecoveryKey(recoveryKeys[0]!);
        await skipNewPassword();
        await expect(library()).toBeVisible({ timeout: 60_000 });
        // 解锁之后打开的是刚才点的那一篇
        await expect(titleInput()).toHaveValue(SECOND_TITLE);
    });

    test('搜索：标题和正文都在本机搜，关键词不出现在请求里', async () => {
        const before = wire.length;
        const search = page().locator('[data-testid="note-search"] input');
        // 移动端的搜索框在单独的一屏，从导航栏进去，首页和文件夹里都有；从文件夹里进去，「取消」和后退都回到文件夹
        if (ctx.isMobile()) {
            await ctx.ui().root();
            await ctx.ui().openFolder(FOLDER);
            await expect(page()).toHaveURL(/\/vault\/folders\/[^/]+$/);
            const folderUrl = page().url();
            await ctx.ui().openSearch();
            await expect(page()).toHaveURL(`${ctx.origin()}/vault/search`);
            await expect(search).toBeFocused();
            await expect(page().getByTestId('tab-notes')).toHaveClass(/van-tabbar-item--active/);
            // 别的地方的笔记也搜得到：这一篇在最外层
            await search.fill('夜莺');
            await search.press('Enter');
            await expect(noteItems().filter({ hasText: TITLE })).toHaveCount(1);
            await page().getByTestId('search-cancel').click();
            await expect(page()).toHaveURL(folderUrl);
            await expect(page().getByTestId('note-list-heading')).toHaveText(FOLDER);
            // 再进去是空的，不留上一次的关键词
            await ctx.ui().openSearch();
            await expect(search).toHaveValue('');
            await expect(page().getByTestId('search-hint')).toBeVisible();
            await page().goBack();
            await expect(page()).toHaveURL(folderUrl);
            await ctx.ui().root();
            await ctx.ui().openSearch();
        }
        await expect(search).toHaveAttribute('placeholder', '搜索标题和正文，按回车');
        // 标题
        await search.fill('预算表');
        await search.press('Enter');
        // 关键词只在内存里，地址里没有它（也就不进浏览器的历史记录）
        await expect(page()).toHaveURL(`${ctx.origin()}/vault/search`);
        await expect(page().getByTestId('note-list-heading')).toHaveText('搜索：预算表');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText(SECOND_TITLE);
        // 摘要（正文的开头）
        await search.fill('夜莺');
        await search.press('Enter');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText(TITLE);
        // 只在正文后面、摘要里没有的词
        await search.fill(DEEP_WORD);
        await search.press('Enter');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText(SECOND_TITLE);
        await expect(noteItems().first()).not.toContainText(DEEP_WORD);
        await search.fill('夜莺');
        await search.press('Enter');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText(TITLE);
        // 点开结果里的笔记，列表还停在搜索结果上
        await noteItems().first().click();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault/notes/${ids.note}`);
        await expect(richBody()).toContainText(BODY);
        await ctx.ui().showList();
        await expect(page().getByTestId('note-list-heading')).toHaveText('搜索：夜莺');
        await search.fill('这个词哪里都没有');
        await search.press('Enter');
        await expect(page().getByTestId('note-list-empty')).toContainText('没有找到匹配的笔记');
        await search.fill('');
        await search.press('Enter');
        // 移动端清空之后留在搜索这一屏，「取消」回到私密笔记本的首页；桌面直接回到搜索之前的列表
        if (ctx.isMobile()) {
            await expect(page().getByTestId('search-hint')).toBeVisible();
            await page().getByTestId('search-cancel').click();
        }
        if (ctx.isMobile()) await expect(page().getByTestId('home-title')).toHaveText('私密笔记本');
        else await expect(page().getByTestId('note-list-heading')).toHaveText('我的文件夹');
        // 最外层只有一篇，另一篇在文件夹里（上面搜的时候都搜得到）
        await expect(noteItems()).toHaveCount(1);

        // 没有调用搜索接口；关键词也没有出现在任何请求里
        expect(apiCalls(before).filter((call) => call.includes('/search'))).toEqual([]);
        for (const request of wire.slice(before)) {
            const url = decodeURIComponent(request.url);
            expect(url).not.toContain('预算表');
            expect(url).not.toContain('夜莺');
            expect(url + request.body).not.toContain(DEEP_WORD);
        }
    });

    test('回收站：从内存里的元数据算出来；恢复、彻底删除', async () => {
        const before = wire.length;
        await ctx.ui().menu(noteItems().filter({ hasText: SECOND_TITLE }), '删除');
        await expect(page().getByText('已移入回收站')).toBeVisible();
        await expect(noteItems()).toHaveCount(0);

        await ctx.ui().openTrash();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault/trash`);
        await expect(page().getByTestId('trash-title')).toHaveText('私密笔记本的回收站');
        const trashed = page().getByTestId('trash-note');
        await expect(trashed).toHaveCount(1);
        await expect(trashed).toContainText(SECOND_TITLE);
        await ctx.screenshot('36-vault-trash');

        // 恢复
        await trashed.getByTestId('trash-restore').click();
        await expect(page().getByText('已恢复', { exact: true })).toBeVisible();
        await expect(page().getByTestId('trash-empty')).toBeVisible();
        await page().getByTestId('trash-back').click();
        await expect(library()).toBeVisible();
        await expect(noteItems()).toHaveCount(1);

        // 再删一次，这次彻底删除
        await ctx.ui().menu(noteItems().filter({ hasText: SECOND_TITLE }), '删除');
        await expect(noteItems()).toHaveCount(0);
        await ctx.ui().openTrash();
        await page().getByTestId('trash-note').getByTestId('trash-purge').click();
        await expect(page().getByText('将被彻底删除，无法恢复')).toBeVisible();
        await page().getByRole('button', { name: '彻底删除', exact: true }).last().click();
        await expect(page().getByTestId('trash-empty')).toBeVisible();

        // 服务端真的没有了：只剩一篇，另一篇留下的是墓碑
        const stream = await serverVaultStream();
        expect(stream.notes.map((note) => note.id)).toEqual([ids.note]);
        expect(stream.deleted.map((item) => item.id)).toContain(ids.second);
        // 回收站没有问过服务端的回收站接口，写入全部走推送
        const calls = apiCalls(before);
        expect(calls.filter((call) => call.includes('/api/v1/trash'))).toEqual([]);
        expect(calls.filter((call) => call === 'POST /api/v1/sync/push').length).toBeGreaterThanOrEqual(4);
        await page().getByTestId('trash-back').click();
        await expect(noteItems()).toHaveCount(0);
    });

    test('设置 · 安全 · 私密笔记本：修改二级密码之后旧密码不能解锁；重新生成恢复密钥之后旧的作废', async () => {
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('安全');
        await expect(page()).toHaveURL(/\/settings\/security$/);
        // 「安全」先是几项的列表，点一项才进到它（D48：2026-12-14 合成一页，12-15 改成二级菜单）
        const parts = page().getByTestId('settings-security').locator('[data-testid^="settings-part-"]');
        await expect(parts).toHaveCount(5);
        await expect(parts).toContainText(['主密码', 'Passkey', '登录的设备', '人机验证', '私密笔记本']);
        // 等上一条用例留下的提示消失，免得盖在截图上
        await expect(page().locator(ctx.isMobile() ? '.van-toast:visible' : '.n-message')).toHaveCount(0, {
            timeout: 10_000,
        });
        await ctx.screenshot('settings-security');
        await ctx.ui().securityPart('私密笔记本');
        await expect(page()).toHaveURL(/\/settings\/security\/vault$/);
        const section = page().getByTestId('settings-vault');
        await expect(section.getByTestId('vault-section-state')).toContainText('已解锁');
        await expect(section).toContainText('创建于');
        await ctx.screenshot('settings-security-vault');

        // 当前的二级密码不对
        await input('vault-current-password').fill('不是当前的二级密码');
        await input('vault-new-password').fill(NEW_VAULT_PASSWORD);
        await input('vault-new-password-confirm').fill(NEW_VAULT_PASSWORD);
        await page().getByTestId('vault-change-submit').click();
        await expect(page().getByText('当前的二级密码不正确')).toBeVisible({ timeout: 60_000 });
        // 这一次填对
        await input('vault-current-password').fill(VAULT_PASSWORD);
        await input('vault-new-password').fill(NEW_VAULT_PASSWORD);
        await input('vault-new-password-confirm').fill(NEW_VAULT_PASSWORD);
        await page().getByTestId('vault-change-submit').click();
        await expect(page().getByText('二级密码已修改')).toBeVisible({ timeout: 60_000 });
        await ctx.screenshot('37-vault-settings');

        // 忘了二级密码：换成用恢复密钥（这里设成同一个新密码，后面的用例接着用）
        await expect(page().getByText('二级密码已修改')).toBeHidden({ timeout: 10_000 });
        await page().getByTestId('vault-change-switch').click();
        await expect(input('vault-current-password')).toHaveCount(0);
        const oldKey = recoveryKeys[0]!;
        await input('vault-change-recovery-key').fill(`${oldKey.slice(0, -1)}${oldKey.endsWith('0') ? '8' : '0'}`);
        await input('vault-new-password').fill(NEW_VAULT_PASSWORD);
        await input('vault-new-password-confirm').fill(NEW_VAULT_PASSWORD);
        await page().getByTestId('vault-change-submit').click();
        await expect(section).toContainText('没有通过校验');
        // 错误说明是淡入的，等它完全显示再截
        await expect(section.getByText('没有通过校验')).toHaveCSS('opacity', '1');
        if (!ctx.isMobile()) await expect(section.locator('.n-form-item-feedback')).toHaveCSS('opacity', '1');
        await ctx.screenshot('37b-vault-change-with-recovery');
        await input('vault-change-recovery-key').fill(oldKey);
        await page().getByTestId('vault-change-submit').click();
        await expect(page().getByText('二级密码已修改')).toBeVisible({ timeout: 60_000 });
        // 改完回到默认的那种
        await expect(input('vault-current-password')).toBeVisible();

        // 重新生成恢复密钥：先输入当前的二级密码，显示新的，确认之后才提交
        await page().getByTestId('vault-regenerate-start').click();
        await input('vault-regenerate-password').fill(NEW_VAULT_PASSWORD);
        await page().getByTestId('vault-regenerate-verify').click();
        await expect(page().getByTestId('recovery-key')).toBeVisible({ timeout: 60_000 });
        const key = await readRecoveryKey();
        expect(key).not.toBe(recoveryKeys[0]);
        await expectRecoveryKeyLayout(recoveryKeyOnPage(page()), key, 3);
        // 在设置页的下面：滚到正中再截图；等上一步「二级密码已修改」的提示消失，免得盖住它
        await expect(page().getByText('二级密码已修改')).toBeHidden();
        await page()
            .getByTestId('recovery-key')
            .evaluate((element) => element.scrollIntoView({ block: 'center' }));
        await ctx.screenshot('37a-vault-recovery-key-regenerate');
        recoveryKeys.push(key);
        vaultRecovery.key = key;
        await page().getByTestId('recovery-saved').click();
        await page().getByTestId('vault-regenerate-to-confirm').click();
        await fillConfirmGroups(key);
        await page().getByTestId('vault-regenerate-finish').click();
        await expect(page().getByText('恢复密钥已更换')).toBeVisible();

        // 回到私密笔记本：还解锁着（没有刷新页面）
        await page().getByTestId('vault-section-open').click();
        await expect(library()).toBeVisible();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();

        // 旧密码不行，新密码可以
        await unlockWithPassword(VAULT_PASSWORD);
        await expect(page().getByTestId('vault-unlock-error')).toContainText('二级密码不正确', { timeout: 60_000 });
        await unlockWithPassword(NEW_VAULT_PASSWORD);
        await expect(library()).toBeVisible({ timeout: 60_000 });
        await expect(page().getByTestId('folder-node').filter({ hasText: FOLDER })).toBeVisible();

        // 旧的恢复密钥不行，新的可以
        await page().getByTestId('vault-lock').click();
        await unlockWithRecoveryKey(recoveryKeys[0]!);
        await expect(page().getByTestId('vault-unlock-error')).toContainText('恢复密钥不正确');
        await unlockWithRecoveryKey(key);
        // 这次选「去设置」：到修改二级密码的表单，一开始就是用恢复密钥，恢复密钥不带过去
        await expect(page().getByText('设置新的二级密码？')).toBeVisible({ timeout: 60_000 });
        await page().getByRole('button', { name: '去设置' }).click();
        await expect(page()).toHaveURL(/\/settings\/security\/vault$/);
        await expect(input('vault-change-recovery-key')).toHaveValue('');
        await page().getByTestId('vault-section-open').click();
        await expect(library()).toBeVisible({ timeout: 60_000 });
        await expect(page().getByTestId('folder-node').filter({ hasText: FOLDER })).toBeVisible();
    });

    test('普通区看不到私密内容；全程没有任何请求带着二级密码、恢复密钥、标题或正文', async ({ browser }) => {
        // 普通区里放一篇笔记（这条链的实例是新的，普通区原本是空的），对照着看列表里只有它
        const normalTitle = `普通区的笔记${random()}`;
        const created = await page().request.post('/api/v1/notes', {
            headers: headers(),
            data: {
                mutation_id: randomUUID(),
                id: randomUUID(),
                title: normalTitle,
                format: 'markdown',
                markdown: '普通区的正文',
                excerpt: '普通区的正文',
                schema_version: 0,
            },
        });
        expect(created.status(), await created.text()).toBe(200);

        // 回到普通区
        await ctx.ui().leaveVault();
        await expect(page()).toHaveURL(`${ctx.origin()}/`);
        await expect(page().getByTestId('home-page')).toBeVisible();
        await expect(page().getByTestId('vault-badge')).toHaveCount(0);
        if (!ctx.isMobile()) await expect(page().getByTestId('note-list-heading')).toHaveText('我的文件夹');
        await expect(noteItems().filter({ hasText: normalTitle })).toHaveCount(1);
        const normalCount = await noteItems().count();
        expect(normalCount).toBeGreaterThan(0);
        await expect(noteItems().filter({ hasText: TITLE })).toHaveCount(0);
        await expect(page().getByTestId('folder-node').filter({ hasText: FOLDER })).toHaveCount(0);

        // 普通区的搜索（本地的标题、摘要，加上服务端的正文）搜不到私密笔记。移动端的搜索从首页的导航栏进去
        await ctx.ui().openSearch();
        const search = page().locator('[data-testid="note-search"] input');
        await search.fill('夜莺');
        await search.press('Enter');
        await expect(page().getByTestId('note-list-empty')).toContainText('没有找到匹配的笔记');
        await search.fill('');
        await search.press('Enter');
        if (ctx.isMobile()) await page().getByTestId('search-cancel').click();
        await expect(noteItems()).toHaveCount(normalCount);
        // 普通区的元数据缓存里也没有
        const cachedMeta = JSON.stringify(await storedValues(page(), 'securenote-note-meta', 'notes'));
        expect(cachedMeta).not.toContain(ids.note);
        expect(cachedMeta).not.toContain(TITLE);

        // 回去上锁，免得影响后面的检查
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(page().getByTestId('home-page')).toBeVisible();
        ctx.context().off('request', capture);

        // 确认记录确实在工作：私密流程里有过创建、解锁、推送
        const calls = apiCalls();
        for (const call of ['POST /api/v1/vault', 'POST /api/v1/vault/unlock', 'POST /api/v1/sync/push']) {
            expect(calls, call).toContain(call);
        }
        // 任何请求的地址和请求体里都没有这些东西
        const secrets = [
            VAULT_PASSWORD,
            NEW_VAULT_PASSWORD,
            FOLDER,
            TITLE,
            BODY,
            SECOND_TITLE,
            SECOND_BODY,
            ...recoveryKeys.flatMap((key) => [key, key.replaceAll('-', ''), key.toLowerCase()]),
        ];
        expect(recoveryKeys).toHaveLength(2);
        for (const request of wire) {
            const haystack = `${request.url}\n${decodeURIComponent(request.url)}\n${request.body}`;
            for (const secret of secrets) {
                expect(haystack.includes(secret), `${request.method} ${request.url} 里出现了 ${secret}`).toBe(false);
            }
        }

        // 加密包（libsodium）只在用到私密笔记本时才加载：全新的上下文里打开普通区首页，加载的脚本里没有它
        const report = loadChunkReport();
        const isSodium = (name: string) => name.startsWith('libsodium');
        const fresh = await browser.newContext({ storageState: await ctx.context().storageState() });
        const freshRecorder = new Recorder();
        await freshRecorder.attach(fresh);
        try {
            const freshPage = await fresh.newPage();
            await freshPage.goto('/');
            await expect(freshPage.getByTestId('home-page')).toBeVisible();
            await expect(freshPage.getByTestId('note-item').first()).toBeVisible();
            await freshPage.waitForLoadState('networkidle');
            const scripts = freshRecorder.resources.filter((r) => r.type === 'script').map((r) => r.url);
            expect(scripts.length).toBeGreaterThan(3);
            expect([...packagesIn(scripts, report).packages].filter(isSodium)).toEqual([]);

            // 进了私密笔记本、还没解锁时也不加载；它是解锁（或创建）的那一刻才下载的
            await ctx.ui(freshPage).openVault();
            await expect(freshPage.getByTestId('vault-unlock')).toBeVisible();
            await freshPage.waitForLoadState('networkidle');
            const withGate = freshRecorder.resources.filter((r) => r.type === 'script').map((r) => r.url);
            expect([...packagesIn(withGate, report).packages].filter(isSodium)).toEqual([]);
        } finally {
            await fresh.close();
        }
        // 先确认检查方法有效：主流程里解锁过，那时确实加载了它
        const loaded = wire.filter((request) => /\/_nuxt\/[^/]+\.js$/.test(request.url)).map((request) => request.url);
        expect([...packagesIn(loaded, report).packages].filter(isSodium).length).toBeGreaterThan(0);
    });

    test('实例没有私密笔记本这项能力时，入口、页面和设置里的分区都不出现（实例信息是伪造的）', async ({ browser }) => {
        const other = await openWithoutVault(browser, ctx);
        try {
            await other.page.goto('/');
            await expect(other.page.getByTestId('home-page')).toBeVisible();
            // 移动端：笔记首页「文件夹」那一组里没有这一行；桌面：左栏下方没有入口
            await expect(other.page.getByTestId(ctx.isMobile() ? 'folder-create' : 'folder-root')).toBeVisible();
            await expect(other.page.getByTestId('open-vault')).toHaveCount(0);
            // 直接打开地址：回到普通区
            await other.page.goto('/vault');
            await expect(other.page).toHaveURL(`${ctx.origin()}/`);
            await expect(other.page.getByTestId('home-page')).toBeVisible();
            // 旧地址转到「安全」下面的私密笔记本；这个实例上没有它，显示的是「安全」的列表，里面也没有它
            await other.page.goto('/settings/vault');
            await expect(other.page).toHaveURL(/\/settings\/security\/vault$/);
            await expect(other.page.getByTestId('settings-part-password')).toBeVisible();
            await expect(other.page.getByTestId('settings-part-vault')).toHaveCount(0);
        } finally {
            await other.close();
        }
    });
}

/** 用同一个登录状态再开一个浏览器上下文，实例信息里去掉 vault 这项能力。 */
async function openWithoutVault(browser: Browser, ctx: LibraryContext) {
    const context = await browser.newContext({ storageState: await ctx.context().storageState() });
    const page = await context.newPage();
    await rewriteJson<{ capabilities: string[] }>(page, '**/api/v1/meta', (meta) => ({
        ...meta,
        capabilities: meta.capabilities.filter((name) => name !== 'vault'),
    }));
    return { context, page, close: () => context.close() };
}

/**
 * 这个页面能看到的全部本机存储，拼成一段文本：localStorage、sessionStorage、每个 IndexedDB 库的每张表、
 * Cache Storage 里的每个地址。二进制和 Blob 按 UTF-8 转成文字一起查。
 * 用来确认私密内容没有落地（docs/05-threat-model.md 第 6 节、docs/17-testing.md 第 7 节）。
 */
function everythingStored(page: Page): Promise<string> {
    return page.evaluate(async () => {
        const decoder = new TextDecoder();
        async function plain(value: unknown): Promise<unknown> {
            if (value instanceof Blob) return decoder.decode(await value.arrayBuffer());
            if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return decoder.decode(value);
            if (Array.isArray(value)) return Promise.all(value.map(plain));
            if (value && typeof value === 'object') {
                const entries = await Promise.all(
                    Object.entries(value).map(async ([key, inner]) => [key, await plain(inner)] as const),
                );
                return Object.fromEntries(entries);
            }
            return value;
        }
        const request = <T>(req: IDBRequest<T>) =>
            new Promise<T>((resolve, reject) => {
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        const parts: unknown[] = [Object.entries(localStorage), Object.entries(sessionStorage)];
        for (const info of await indexedDB.databases()) {
            if (!info.name) continue;
            const db = await request(indexedDB.open(info.name));
            for (const store of Array.from(db.objectStoreNames)) {
                parts.push([
                    info.name,
                    store,
                    await plain(await request(db.transaction(store).objectStore(store).getAll())),
                ]);
            }
            db.close();
        }
        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            parts.push([name, (await cache.keys()).map((entry) => entry.url)]);
        }
        return JSON.stringify(parts);
    });
}

/** 浏览器的 IndexedDB 里某个库的某张表里的全部值。数据库还不存在时是空的（也不会把它建出来）。 */
function storedValues(page: Page, database: string, table: string): Promise<unknown[]> {
    return page.evaluate(
        async ([database, table]) => {
            const known = await indexedDB.databases();
            if (!known.some((db) => db.name === database)) return [];
            return new Promise<unknown[]>((resolve, reject) => {
                const open = indexedDB.open(database);
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const db = open.result;
                    if (!db.objectStoreNames.contains(table)) {
                        db.close();
                        resolve([]);
                        return;
                    }
                    const all = db.transaction(table).objectStore(table).getAll();
                    all.onsuccess = () => {
                        db.close();
                        resolve(all.result as unknown[]);
                    };
                    all.onerror = () => reject(all.error);
                };
            });
        },
        [database, table] as const,
    );
}
