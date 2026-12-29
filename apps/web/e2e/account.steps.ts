// Passkey 和导出导入的端到端测试，接在分享的流程之后。这两处的界面目前只有桌面版。
//
// Passkey 用的是 Chrome 的虚拟认证器（通过开发者工具协议添加）：它走的是浏览器真实的 WebAuthn 实现，
// 服务端验证的是浏览器真的生成出来的数据，比单元测试里手写的认证器更接近实际。
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { PRESET_SWATCHES, textColorFor } from '@securenote/editor';
import { ZipReader } from '../app/utils/helper/zip';
import type { LibraryContext } from './library.steps';
import { apiHeaders, clockForwarder, defaultColorScheme, onWebKit, resultPath, rewriteJson } from './support';

interface SyncPage {
    notes: { id: string; title: string; deleted_at: number | null; folder_id: string | null }[];
    folders: { id: string; name: string; deleted_at: number | null }[];
    next_cursor: number;
    has_more: boolean;
}

/** 一张 1×1 的 PNG，拦下的外部图片请求用它应答 */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

export function registerAccountTests(ctx: LibraryContext): void {
    const page = () => ctx.page();

    /** 需要再次验证的操作：会话刚验证过的话不会问。问了就答 */
    async function reauthIfAsked(then: Locator): Promise<void> {
        const dialog = page().getByTestId('reauth-dialog');
        await expect(dialog.or(then).first()).toBeVisible();
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(then).toBeVisible();
    }

    /** 普通区此刻的全部文件夹和笔记（含回收站里的）。 */
    async function library(): Promise<{ notes: SyncPage['notes']; folders: SyncPage['folders'] }> {
        const notes = new Map<string, SyncPage['notes'][number]>();
        const folders = new Map<string, SyncPage['folders'][number]>();
        for (let cursor = 0, more = true; more;) {
            const res = await page().request.get(`/api/v1/sync/changes?scope=normal&cursor=${cursor}`, {
                headers: apiHeaders,
            });
            expect(res.status()).toBe(200);
            const body = (await res.json()) as SyncPage;
            for (const note of body.notes) notes.set(note.id, note);
            for (const folder of body.folders) folders.set(folder.id, folder);
            cursor = body.next_cursor;
            more = body.has_more;
        }
        return { notes: [...notes.values()], folders: [...folders.values()] };
    }

    /** 用接口建一篇 Markdown 笔记，返回它的 id */
    async function createNote(title: string, markdown: string): Promise<string> {
        const id = randomUUID();
        const created = await page().request.post('/api/v1/notes', {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                id,
                title,
                format: 'markdown',
                markdown,
                excerpt: markdown,
                schema_version: 0,
            },
        });
        expect(created.status(), await created.text()).toBe(200);
        return id;
    }

    /** 彻底删掉用例里建的笔记，不影响后面核对数量的用例 */
    async function purgeNote(id: string): Promise<void> {
        const headers = { origin: ctx.origin(), ...apiHeaders };
        expect((await page().request.delete(`/api/v1/notes/${id}`, { headers })).status()).toBe(200);
        expect((await page().request.delete(`/api/v1/trash/note/${id}`, { headers })).status()).toBe(200);
    }

    /** 扣住读取这篇笔记的请求。返回的函数放行它，并等到服务端说锁着屏（423） */
    async function holdNote(target: Page, id: string): Promise<() => Promise<void>> {
        const path = `**/api/v1/notes/${id}`;
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        await target.route(path, async (route) => {
            await gate;
            await route.continue();
        });
        return async () => {
            const refused = target.waitForResponse((res) => new URL(res.url()).pathname === `/api/v1/notes/${id}`);
            release();
            expect((await refused).status()).toBe(423);
            await target.unroute(path);
        };
    }

    // ---------------------------------------------------------------- Passkey

    test('Passkey：在设置里添加，改名，然后登出、用它登录，最后删除', async () => {
        test.skip(onWebKit(page()), '虚拟认证器要用 Chromium 的 CDP，WebKit 上没有');
        const client = await ctx.context().newCDPSession(page());
        await client.send('WebAuthn.enable');
        const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', {
            options: {
                protocol: 'ctap2',
                transport: 'internal',
                hasResidentKey: true,
                hasUserVerification: true,
                isUserVerified: true,
                automaticPresenceSimulation: true,
                hasPrf: true,
            },
        });

        await page().goto('/settings/passkeys');
        await expect(page().getByTestId('settings-passkeys')).toBeVisible();
        await expect(page().getByTestId('passkeys-empty')).toBeVisible();

        // 添加
        await page().getByTestId('passkey-add').click();
        await page().locator('[data-testid="passkey-name-input"] input').fill('测试用的认证器');
        await page().getByRole('button', { name: '继续', exact: true }).click();
        const item = page().getByTestId('passkey-item');
        await reauthIfAsked(item);
        await expect(item).toHaveCount(1);
        await expect(page().getByTestId('passkey-name')).toHaveText('测试用的认证器');
        // 认证器声明了支持 PRF：可以用来解锁私密笔记本
        await expect(page().getByTestId('passkey-ability')).toHaveText('可登录、可解锁私密笔记本');
        const { credentials } = await client.send('WebAuthn.getCredentials', { authenticatorId });
        expect(credentials.length).toBe(1);
        await ctx.screenshot('40-settings-passkeys');

        // 改名
        await page().getByTestId('passkey-rename').click();
        await page().locator('[data-testid="passkey-name-input"] input').fill('办公室的电脑');
        await page().getByRole('button', { name: '保存', exact: true }).click();
        await expect(page().getByTestId('passkey-name')).toHaveText('办公室的电脑');

        // 登出，再用 Passkey 登录：全程不输入主密码
        await page().goto('/');
        await ctx.ui().logout();
        await expect(page()).toHaveURL(`${ctx.origin()}/login`);
        const verify = page().waitForResponse((res) => res.url().endsWith('/api/v1/auth/passkey/verify'));
        await page().getByTestId('passkey-login').click();
        const response = await verify;
        expect(response.status()).toBe(200);
        // 发给服务端的断言里没有 PRF 的输出
        expect(response.request().postData()).not.toContain('"results"');
        await expect(page()).toHaveURL(`${ctx.origin()}/`);
        await expect(page().getByTestId('home-page')).toBeVisible();

        // 锁屏之后用 Passkey 解锁（Windows Hello 的 PIN、指纹都走这条路）
        await ctx.ui().lock();
        await expect(page().getByTestId('lock-screen')).toBeVisible();
        await expect(page().getByTestId('lock-passkey')).toBeVisible();
        await page().getByTestId('lock-passkey').click();
        await expect(page().getByTestId('lock-screen')).toHaveCount(0);
        await expect(page().getByTestId('home-page')).toBeVisible();
        expect((await page().request.get('/api/v1/folders', { headers: apiHeaders })).status()).toBe(200);

        // 锁屏之前发出的请求锁上之后才得到 423：用 Passkey 解锁之后笔记照样看得到
        const lateId = await createNote('锁屏时正在载入', '用 Passkey 解锁之后看得到');
        const release = await holdNote(page(), lateId);
        const loading = page().waitForRequest((req) => new URL(req.url()).pathname === `/api/v1/notes/${lateId}`);
        await page().goto(`/notes/${lateId}`);
        await loading;
        // 移动端的浏览器报告自己是 Android，Mod 是 Ctrl
        const mod = process.platform === 'darwin' && !ctx.isMobile() ? 'Meta' : 'Control';
        await page().keyboard.press(`${mod}+Shift+KeyL`);
        await expect(page().getByTestId('lock-screen')).toBeVisible();
        await release();
        await page().getByTestId('lock-passkey').click();
        await expect(page().getByTestId('note-title')).toBeVisible({ timeout: 60_000 });
        await expect(page().getByText('session_locked')).toHaveCount(0);
        await purgeNote(lateId);

        // 最近使用时间被记下了
        await page().goto('/settings/passkeys');
        await expect(page().getByTestId('passkey-item')).toContainText('最近使用');

        // 删除：之后登录页上点它，提示没有登记
        await page().getByTestId('passkey-remove').click();
        await page().getByRole('button', { name: '删除', exact: true }).last().click();
        await reauthIfAsked(page().getByTestId('passkeys-empty'));
        await client.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
        await client.detach();
    });

    // ---------------------------------------------------------------- 锁屏与快捷键

    test('锁屏：顶栏的按钮（移动端在首页的「更多」里）锁上；锁着时接口都是 423，刷新页面也要先解锁；主密码不对有提示，对了接着用', async () => {
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        await ctx.ui().lock();
        const lockScreen = page().getByTestId('lock-screen');
        await expect(lockScreen).toBeVisible();
        await expect(page().getByTestId('home-page')).toBeHidden();
        await expect(lockScreen).toContainText(ctx.origin());
        expect((await page().request.get('/api/v1/folders', { headers: apiHeaders })).status()).toBe(423);
        await ctx.screenshot('60-lock-screen');

        // 刷新页面：仍然是锁屏
        await page().reload();
        await expect(lockScreen).toBeVisible();
        await expect(page().getByTestId('lock-reason')).toContainText('已在别处锁屏');

        // 主密码不对
        await page().locator('[data-testid="lock-password"] input').fill('不对的主密码');
        await page().getByTestId('lock-unlock').click();
        await expect(page().getByTestId('lock-error')).toContainText('主密码不正确');
        await expect(lockScreen).toBeVisible();

        // 对了：解锁，页面重新载入后接着用
        await page().locator('[data-testid="lock-password"] input').fill(ctx.password());
        await page().getByTestId('lock-unlock').click();
        await expect(page().getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
        await expect(lockScreen).toHaveCount(0);
        expect((await page().request.get('/api/v1/folders', { headers: apiHeaders })).status()).toBe(200);
    });

    test('快捷键：帮助里列出全部；新建笔记、搜索、锁屏都能用键盘；锁屏的快捷键可以在设置里换', async () => {
        test.skip(ctx.isMobile(), '移动端没有快捷键');
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

        // 帮助：顶栏的按钮和快捷键都能打开
        await page().getByTestId('open-shortcuts').click();
        const help = page().getByTestId('shortcut-help');
        await expect(help).toBeVisible();
        await expect(help).toContainText('锁屏');
        await expect(help).toContainText('加粗');
        await ctx.screenshot('61-shortcut-help');
        await page().keyboard.press('Escape');
        await expect(help).toBeHidden();
        await page().keyboard.press(`${mod}+Slash`);
        await expect(help).toBeVisible();
        await page().keyboard.press('Escape');

        // 新建笔记
        const before = page().url();
        await page().keyboard.press('Alt+KeyN');
        await expect.poll(() => page().url()).not.toBe(before);
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);

        // 搜索：光标进到搜索框。新建的笔记打开时编辑器会把光标拿过去，等它打开好了再按
        //（新建、还没写过的笔记不显示保存状态，等标题框）
        await expect(page().getByTestId('note-title')).toBeVisible();
        await expect(async () => {
            await page().keyboard.press(`${mod}+Shift+KeyF`);
            await expect(page().locator('[data-testid="note-search"] input')).toBeFocused({ timeout: 1000 });
        }).toPass({ timeout: 15_000 });

        // 换锁屏的快捷键：录入 Alt+Shift+K
        await page().goto('/settings/preferences');
        await page().getByTestId('pref-lock-shortcut-record').click();
        // 没有修饰键的字母不能用
        await page().keyboard.press('KeyK');
        await expect(page().getByText('这个组合不能用')).toBeVisible();
        await page().keyboard.press('Alt+Shift+KeyK');
        await expect(page().locator('[data-testid="pref-lock-shortcut"] input')).toHaveValue(
            /Alt \+ Shift \+ K|⌥ \+ ⇧ \+ K/,
        );
        await expect
            .poll(
                async () =>
                    (
                        (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
                            lock_shortcut: string;
                        }
                    ).lock_shortcut,
            )
            .toBe('Alt+Shift+K');

        // 用新的快捷键锁屏
        await page().getByTestId('settings-back').click();
        await expect(page().getByTestId('home-page')).toBeVisible();
        await page().keyboard.press('Alt+Shift+KeyK');
        await expect(page().getByTestId('lock-screen')).toBeVisible();
        // 自己锁的：解锁之后不用重新载入，页面上的东西原样都在
        await page().locator('[data-testid="lock-password"] input').fill(ctx.password());
        await page().getByTestId('lock-unlock').click();
        await expect(page().getByTestId('home-page')).toBeVisible({ timeout: 60_000 });

        // 恢复默认，别影响后面的用例
        await page().goto('/settings/preferences');
        await page().getByTestId('pref-lock-shortcut-reset').click();
        await expect(page().locator('[data-testid="pref-lock-shortcut"] input')).toHaveValue(/L$/);
    });

    test('闲置自动锁屏：开着时有操作就告诉服务端（最多每 2 分钟一次）；两个标签页共用最后操作时间，一直在一个里操作，另一个不会把它锁上；离开很久回来（后台时定时器没跑）先锁，第一下操作、重新载入、新开标签页也一样；没超时就刷新不锁；到后台时先盖一层；回来时断网就盖着等联网', async ({
        browser,
    }) => {
        // 用模拟的时钟跑，放在单独的浏览器上下文里，不影响后面共用页面的用例。和主页面是同一个会话：
        // 这里锁了服务端的会话，每次都在这里解开，最后主页面重新载入一次
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        await context.clock.install();
        const fastForward = clockForwarder(context);
        const preferences = (target: Page, autoLock: string) =>
            target.evaluate(async (value) => {
                // 扮演网页自己的请求：带上网页的请求头（凭 cookie 的请求不带它时 cookie 不算数）
                const response = await fetch('/api/v1/preferences', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    body: JSON.stringify({ auto_lock: value }),
                });
                if (!response.ok) throw new Error(`preferences: ${response.status}`);
            }, autoLock);
        /** 本机记下的最后操作时间改成 10 分钟前：手机切走了 10 分钟 */
        const awayTenMinutes = (target: Page) =>
            target.evaluate(() => localStorage.setItem('securenote-last-active', String(Date.now() - 10 * 60_000)));
        /** 在 target 上输入主密码解锁，others 跟着回到首页 */
        const unlock = async (target: Page, others: Page[] = []) => {
            await target.locator('[data-testid="lock-password"] input').fill(ctx.password());
            await target.getByTestId('lock-unlock').click();
            await expect(target.getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
            for (const other of others)
                await expect(other.getByTestId('lock-screen')).toHaveCount(0, { timeout: 60_000 });
        };
        let current = await context.newPage();
        try {
            const first = current;
            // 开着自动锁屏时有操作就告诉服务端（D39），最多每 2 分钟一次；关着时不报
            let reports = 0;
            first.on('request', (request) => {
                if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/auth/activity')
                    reports++;
            });
            await first.goto('/');
            await expect(first.getByTestId('home-page')).toBeVisible();
            await first.mouse.move(100, 300);
            await first.waitForTimeout(500);
            expect(reports).toBe(0);
            await preferences(first, '1m');
            await first.reload();
            await expect(first.getByTestId('home-page')).toBeVisible();
            // 打开页面算一次操作，报一次
            await expect.poll(() => reports).toBe(1);
            const second = await context.newPage();
            await second.goto('/');
            await expect(second.getByTestId('home-page')).toBeVisible();
            const lockScreen = first.getByTestId('lock-screen');

            // 在第一个标签页里每半分钟动一下鼠标，共 3 分钟：第二个标签页一直没人碰，但不会锁屏
            for (let i = 0; i < 6; i++) {
                await first.mouse.move(200 + i * 10, 300);
                await fastForward(30_000);
            }
            await first.waitForTimeout(500);
            await expect(lockScreen).toHaveCount(0);
            await expect(second.getByTestId('lock-screen')).toHaveCount(0);
            // 3 分钟里动了 6 次：打开时报的那次之外，只在满 2 分钟时又报了一次
            await expect.poll(() => reports).toBe(2);

            // 两边都不动了：满 1 分钟后锁屏，两个标签页一起
            await fastForward(75_000);
            await expect(lockScreen).toBeVisible();
            await expect(second.getByTestId('lock-screen')).toBeVisible();
            await unlock(first, [second]);

            // 开着自动锁屏时标签页到后台：先盖上，看不到页面的内容；回来时没超时，立刻揭开
            const setVisibility = (target: Page, state: 'hidden' | 'visible') =>
                target.evaluate((value) => {
                    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
                    Object.defineProperty(document, 'hidden', { value: value === 'hidden', configurable: true });
                    document.dispatchEvent(new Event('visibilitychange'));
                }, state);
            await setVisibility(first, 'hidden');
            await expect(first.getByTestId('lock-cover')).toBeVisible();
            await expect(first.getByTestId('home-page')).toBeHidden();
            await setVisibility(first, 'visible');
            await expect(first.getByTestId('lock-cover')).toHaveCount(0);
            await expect(first.getByTestId('home-page')).toBeVisible();
            await expect(lockScreen).toHaveCount(0);

            // 页面在后台、定时器一直没跑（只拨时钟，不触发定时器）：回到前台的那一刻锁屏
            await context.clock.setSystemTime((await first.evaluate(() => Date.now())) + 10 * 60_000);
            await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            await expect(lockScreen).toBeVisible();
            await unlock(first, [second]);

            // 回来后的第一下操作也一样：先锁屏，不把计时清零
            await context.clock.setSystemTime((await first.evaluate(() => Date.now())) + 10 * 60_000);
            await first.mouse.move(400, 400);
            await expect(lockScreen).toBeVisible();
            await unlock(first, [second]);

            // 回来时正好断网：告诉不了服务端，一直盖着、提示没有网络，不露出内容也不显示用不了的锁屏；联网后重新判断，锁上
            await context.setOffline(true);
            await context.clock.setSystemTime((await first.evaluate(() => Date.now())) + 10 * 60_000);
            await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            await expect(first.getByTestId('lock-cover-offline')).toBeVisible();
            await expect(first.getByTestId('home-page')).toBeHidden();
            await expect(lockScreen).toHaveCount(0);
            await first.mouse.move(300, 300);
            await expect(first.getByTestId('lock-cover-offline')).toBeVisible();
            await context.setOffline(false);
            await expect(lockScreen).toBeVisible({ timeout: 30_000 });
            await unlock(first, [second]);
            await second.close();

            // 没超时就刷新：不锁，这次打开算一次操作。1 分钟的设置下每 40 秒刷新一次，累计超过 1 分钟也不锁
            for (let i = 0; i < 2; i++) {
                await context.clock.setSystemTime((await first.evaluate(() => Date.now())) + 40_000);
                await first.reload();
                await expect(first.getByTestId('home-page')).toBeVisible();
                await first.waitForTimeout(500);
                await expect(lockScreen).toHaveCount(0);
            }

            // 手机浏览器回收了标签页、离开 10 分钟后切回来时重新载入：先按记下的时间判断，超时就锁
            await awayTenMinutes(first);
            await first.reload();
            await expect(lockScreen).toBeVisible();
            await unlock(first);

            // 离开之后新开一个标签页也一样
            await awayTenMinutes(first);
            await first.close();
            current = await context.newPage();
            await current.goto('/');
            await expect(current.getByTestId('lock-screen')).toBeVisible();
            await unlock(current);
        } finally {
            await preferences(current, 'off').catch(() => undefined);
            await context.close();
        }
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
    });

    test('锁屏解锁之后笔记都在：离开很久、服务端已经先锁上的，不重新载入，也不发注定失败的请求；没存上的改动在草稿里；锁上时还在载入的那篇重新载入', async ({
        browser,
    }) => {
        // 和主页面是同一个会话，放在单独的浏览器上下文里，用模拟的时钟跑
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        await context.clock.install();
        const id = await createNote('锁屏之后还在', '原来的正文');
        const headers = { origin: ctx.origin(), ...apiHeaders };
        const autoLock = async (value: string) => {
            const res = await context.request.patch('/api/v1/preferences', { headers, data: { auto_lock: value } });
            expect(res.status()).toBe(200);
        };
        const tab = await context.newPage();
        const title = tab.getByTestId('note-title');
        const body = tab.locator('[data-testid="markdown-editor"] .cm-content');
        /** 服务端按自己的时间先锁上（真的等要 4 分钟，这里绕过页面直接锁） */
        const lockOnServer = async () =>
            expect((await context.request.post('/api/v1/auth/lock', { headers })).status()).toBe(204);
        /** 切到后台 10 分钟再回来：回到前台的那一刻锁屏 */
        const returnAfterTenMinutes = async () => {
            const setVisibility = (state: 'hidden' | 'visible') =>
                tab.evaluate((value) => {
                    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
                    Object.defineProperty(document, 'hidden', { value: value === 'hidden', configurable: true });
                    document.dispatchEvent(new Event('visibilitychange'));
                }, state);
            await setVisibility('hidden');
            await context.clock.setSystemTime((await tab.evaluate(() => Date.now())) + 10 * 60_000);
            await setVisibility('visible');
            await expect(tab.getByTestId('lock-screen')).toBeVisible();
        };
        const unlock = async () => {
            await tab.locator('[data-testid="lock-password"] input').fill(ctx.password());
            await tab.getByTestId('lock-unlock').click();
            await expect(tab.getByTestId('lock-screen')).toHaveCount(0, { timeout: 60_000 });
            await expect(title).toBeVisible({ timeout: 60_000 });
            await expect(tab.getByText('session_locked')).toHaveCount(0);
        };
        /** 页面上留的记号：重新载入就没有了 */
        const mark = () => tab.evaluate(() => void ((window as unknown as { __e2eKept: boolean }).__e2eKept = true));
        const kept = () => tab.evaluate(() => (window as unknown as { __e2eKept?: boolean }).__e2eKept === true);
        try {
            await autoLock('1m');
            // 告诉服务端锁屏慢一点：回来时别的请求要是一起发了，它们的 423 会先到
            await tab.route('**/api/v1/auth/lock', async (route) => {
                await new Promise((resolve) => setTimeout(resolve, 500));
                await route.continue();
            });
            const refused: string[] = [];
            tab.on('response', (res) => {
                if (res.status() === 423) refused.push(new URL(res.url()).pathname);
            });
            await tab.goto(`/notes/${id}`);
            await expect(body).toContainText('原来的正文');

            // 没有没存上的改动：页面一直留着
            await mark();
            await lockOnServer();
            await returnAfterTenMinutes();
            await unlock();
            expect(await kept()).toBe(true);
            expect(refused).toEqual([]);
            await expect(body).toContainText('原来的正文');

            // 有没存上的改动：存不进去，解锁之后重新载入，草稿里有
            await body.click();
            await tab.keyboard.press('ControlOrMeta+End');
            await lockOnServer();
            await tab.keyboard.type('。锁屏之前写的');
            await returnAfterTenMinutes();
            await unlock();
            expect(await kept()).toBe(false);
            await expect(tab.getByTestId('draft-prompt')).toBeVisible();
            await tab.getByRole('button', { name: '恢复草稿' }).click();
            await expect(body).toContainText('原来的正文。锁屏之前写的');
            await expect(tab.getByTestId('save-state')).toHaveAttribute('data-state', 'clean', { timeout: 30_000 });

            // 锁上时这篇还在载入：请求锁上之后才得到 423
            const release = await holdNote(tab, id);
            const loading = tab.waitForRequest((req) => new URL(req.url()).pathname === `/api/v1/notes/${id}`);
            await tab.reload();
            await loading;
            await returnAfterTenMinutes();
            await release();
            await unlock();
            await expect(body).toContainText('原来的正文。锁屏之前写的');
        } finally {
            // 中途失败时会话可能还锁着：解开，不连累后面的用例
            if (await tab.getByTestId('lock-screen').isVisible()) await unlock().catch(() => undefined);
            await autoLock('off').catch(() => undefined);
            await context.close();
        }
        await purgeNote(id);
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
    });

    test('地址栏直接打开接口读不到笔记（cookie 不带网页自己的请求头就不算数）；网页自己照常用；设置里改「闲置多久要重新登录」', async ({
        browser,
    }) => {
        // 新的浏览器上下文、同一个会话的 cookie：在地址栏里打开接口，和书签、别人发来的链接一样不带网页的请求头
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const tab = await context.newPage();
            for (const path of [
                '/api/v1/folders',
                '/api/v1/sync/changes?scope=normal&cursor=0',
                '/api/v1/preferences',
            ]) {
                const res = await tab.goto(path);
                expect(res?.status(), path).toBe(403);
                expect(await res?.text(), path).toContain('invalid_request');
            }
            // 网页自己发出的请求都带着请求头，照常用
            await tab.goto('/');
            await expect(tab.getByTestId('home-page')).toBeVisible();
        } finally {
            await context.close();
        }

        // 设置里改闲置时长，存到服务器；改回默认的 1 天
        await page().goto('/settings/preferences');
        await expect(page().getByTestId('pref-web-session-idle')).toContainText('1 天');
        const saved = async () =>
            (
                (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
                    web_session_idle: string;
                }
            ).web_session_idle;
        await ctx.ui().choose('pref-web-session-idle', '6 小时');
        await expect.poll(saved).toBe('6h');
        // 调长是放宽保护：服务端要求最近再次验证过（2026-12-08 安全自查），会话刚验证过时不问，问了就答
        await ctx.ui().choose('pref-web-session-idle', '1 天');
        const dialog = page().getByTestId('reauth-dialog');
        await expect.poll(async () => (await dialog.isVisible()) || (await saved()) === '1d').toBe(true);
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect.poll(saved).toBe('1d');
    });

    test('右键：页面上不弹浏览器的菜单，输入框里保留；笔记上自己的右键菜单照常', async () => {
        test.skip(ctx.isMobile(), '移动端没有右键菜单');
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        await expect(page().getByTestId('app-title')).toBeVisible();
        // 搜索框也渲染出来了再派发：机器忙时它比标题晚一点出现，取到的是 null
        await expect(page().locator('[data-testid="note-search"] input')).toBeVisible();
        const prevented = (selector: string) =>
            page().evaluate((target) => {
                const element = document.querySelector(target)!;
                const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
                element.dispatchEvent(event);
                return event.defaultPrevented;
            }, selector);
        expect(await prevented('[data-testid="app-title"]')).toBe(true);
        expect(await prevented('[data-testid="note-search"] input')).toBe(false);
    });

    // ---------------------------------------------------------------- 切换笔记、调试模式、加载进度条

    test('富文本里改了内容、不等自动保存就切到另一篇：不报错，切走时那次改动存上了', async () => {
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        const rich = () => page().locator('[data-testid="rich-editor"] .ProseMirror');
        const ids: string[] = [];
        for (const title of ['切换甲', '切换乙']) {
            const before = page().url();
            await ctx.ui().root();
            await ctx.ui().createNote('rich');
            await expect.poll(() => page().url()).not.toBe(before);
            await expect(rich()).toBeVisible();
            await page().locator('[data-testid="note-title"] input').fill(title);
            await rich().click();
            await page().keyboard.type(`${title}的正文`);
            await expect(page().getByTestId('save-state')).toHaveAttribute('data-state', 'clean');
            ids.push(new URL(page().url()).pathname.split('/').pop()!);
        }
        // 乙是打开着的：改一下，马上切到甲（移动端是返回列表再打开）
        await rich().click();
        await page().keyboard.press('End');
        await page().keyboard.type(' 切走前加的一句');
        await ctx.ui().openNote('切换甲');
        await expect(rich()).toContainText('切换甲的正文');
        // 没有报错的提示（移动端的提示都是轻提示）
        await expect(page().locator(ctx.isMobile() ? '.van-toast:visible' : '.n-message--error-type')).toHaveCount(0);
        await expect
            .poll(async () =>
                JSON.stringify(
                    await (await page().request.get(`/api/v1/notes/${ids[1]}`, { headers: apiHeaders })).json(),
                ),
            )
            .toContain('切走前加的一句');
    });

    test('富文本：点正文下方的空白处也能开始输入，光标落在文末', async () => {
        // 接上一个用例：「切换甲」打开着，只有一行正文
        const rich = page().locator('[data-testid="rich-editor"] .ProseMirror');
        await expect(rich).toContainText('切换甲的正文');
        const host = await page().getByTestId('rich-editor').boundingBox();
        expect(host!.height).toBeGreaterThan(300);
        await page().mouse.click(host!.x + host!.width / 2, host!.y + host!.height - 40);
        await expect(rich).toBeFocused();
        await page().keyboard.type('点空白处写的');
        await expect(rich).toContainText('切换甲的正文点空白处写的');
        await expect(page().getByTestId('save-state')).toHaveAttribute('data-state', 'clean', { timeout: 30_000 });
    });

    test('左栏折起来之后只剩图标：最新、文件夹、私密笔记本；点文件夹展开；刷新之后还是折着的', async () => {
        test.skip(ctx.isMobile(), '移动端没有左栏');
        await page().goto('/');
        const sider = page().getByTestId('pane-folders');
        await expect(sider).toHaveAttribute('data-collapsed', 'false');
        await sider.locator('.n-layout-toggle-button').click();
        await expect(sider).toHaveAttribute('data-collapsed', 'true');
        await expect(page().getByTestId('sider-recent')).toBeVisible();
        await expect(page().getByTestId('sider-folders')).toBeVisible();
        await expect(page().getByTestId('open-vault')).toBeVisible();
        await expect(page().getByTestId('folder-node')).toHaveCount(0);
        await ctx.screenshot('62-sider-collapsed');
        await page().reload();
        await expect(page().getByTestId('pane-folders')).toHaveAttribute('data-collapsed', 'true');
        await page().getByTestId('sider-folders').click();
        await expect(page().getByTestId('pane-folders')).toHaveAttribute('data-collapsed', 'false');
        await expect(page().getByTestId('recent-notes')).toBeVisible();
    });

    test('富文本：给文字设颜色，再一键清除格式；颜色存进了文档，Markdown 笔记里没有这两个按钮', async () => {
        // 最后要打开的那篇 Markdown 笔记，用接口先建好（打开主界面时就在列表里）
        const markdownTitle = '没有颜色按钮的 Markdown 笔记';
        const created = await page().request.post('/api/v1/notes', {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                id: randomUUID(),
                title: markdownTitle,
                format: 'markdown',
                markdown: '一行字',
                excerpt: '一行字',
                schema_version: 0,
            },
        });
        expect(created.status(), await created.text()).toBe(200);
        await page().goto('/');
        await ctx.ui().openNote('切换甲');
        const rich = page().locator('[data-testid="rich-editor"] .ProseMirror');
        await expect(rich).toContainText('切换甲的正文');
        const noteId = new URL(page().url()).pathname.split('/').pop()!;
        await rich.click();
        await page().keyboard.press(process.platform === 'darwin' ? 'Meta+KeyA' : 'Control+KeyA');
        await page().getByTestId('tool-bold').click();
        await page().getByTestId('tool-text-color').click();
        // 7 个预设排在同一行
        const presetTops = await page()
            .getByTestId('text-color-presets')
            .getByRole('button')
            .evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
        expect(presetTops).toHaveLength(7);
        expect(new Set(presetTops).size).toBe(1);
        await page().getByTestId('text-color-red').click();
        await expect(rich.locator('span[data-color="red"]')).toBeVisible();

        // 高亮：选一个预设的颜色
        await page().getByTestId('tool-highlight').click();
        await page().getByTestId('highlight-green').click();
        await expect(rich.locator('mark[data-color="green"]')).toBeVisible();

        // 文字颜色：自定义一个颜色（桌面是颜色选择器，选好点「确认」；移动端是系统的颜色选择，选好就生效）
        await page().getByTestId('tool-text-color').click();
        const panel = page().getByTestId('text-color-panel');
        if (ctx.isMobile()) {
            await panel.getByTestId('text-color-custom').fill('#336699');
        } else {
            await panel.getByTestId('text-color-custom').click();
            const hex = panel.locator('.n-color-picker-input input').first();
            await hex.fill('#336699');
            await hex.press('Enter');
            await panel.getByRole('button', { name: '确认' }).click();
        }
        await expect(rich.locator('span[data-color="#336699"]')).toBeVisible();
        await expect(rich.locator('span[data-color="red"]')).toHaveCount(0);

        await expect(page().getByTestId('save-state')).toHaveAttribute('data-state', 'clean', { timeout: 30_000 });
        const saved = (await (await page().request.get(`/api/v1/notes/${noteId}`, { headers: apiHeaders })).json()) as {
            note: { schema_version: number };
            doc: string;
            markdown: string;
        };
        expect(saved.doc).toContain('"type":"textColor","attrs":{"color":"#336699"}');
        expect(saved.doc).toContain('"type":"highlight","attrs":{"color":"green"}');
        // 用了自定义颜色、带颜色的高亮的文档是 schema v3；派生的 Markdown 里没有颜色
        expect(saved.note.schema_version).toBe(3);
        expect(saved.markdown).not.toContain('336699');
        await ctx.screenshot('63-text-color');

        // 深色主题：自定义的深蓝色调亮了（存的还是 #336699），面板的色块换成深色主题的那组
        const rgb = (hex: string) =>
            `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
        const customSpan = rich.locator('span[data-color="#336699"]');
        await page().emulateMedia({ colorScheme: 'dark' });
        try {
            // 页面切换的淡出淡入中间露出的是 body：深色时它也得是深色，不然会闪一下白
            await expect
                .poll(() =>
                    page().evaluate(() => {
                        // rgb(r, g, b) 或 rgba(r, g, b, a)；没写透明度的就是不透明
                        const n = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
                        const [r = 255, g = 255, b = 255] = n;
                        const a = n.length > 3 ? n[3] : 1;
                        return a === 0 ? 'transparent' : Math.max(r, g, b) < 64 ? 'dark' : `light ${r},${g},${b}`;
                    }),
                )
                .toBe('dark');
            await expect(customSpan).toHaveCSS('color', rgb(textColorFor('#336699', 'dark')));
            await page().getByTestId('tool-text-color').click();
            await expect(page().getByTestId('text-color-panel')).toBeVisible();
            // 移动端的面板从底部滑上来：等动画结束再截图
            if (ctx.isMobile()) {
                await expect(
                    page().locator('.van-popup', { has: page().getByTestId('text-color-panel') }),
                ).not.toHaveClass(/enter-active/);
            }
            await expect(page().getByTestId('text-color-red')).toHaveCSS(
                'background-color',
                rgb(PRESET_SWATCHES.text.dark.red!),
            );
            await ctx.screenshot('63-text-color-dark');
            // 关掉面板：桌面按 Esc，移动端点面板外面的遮罩
            if (ctx.isMobile())
                await page()
                    .locator('.van-overlay:visible')
                    .click({ position: { x: 20, y: 20 } });
            else await page().keyboard.press('Escape');
        } finally {
            await page().emulateMedia({ colorScheme: defaultColorScheme() });
        }
        await expect(customSpan).toHaveCSS('color', rgb(textColorFor('#336699', defaultColorScheme())));

        // 清除格式：颜色和加粗都没了，文字还在
        await rich.click();
        await page().keyboard.press(process.platform === 'darwin' ? 'Meta+KeyA' : 'Control+KeyA');
        await page().getByTestId('tool-clear-format').click();
        await expect(rich.locator('span[data-color]')).toHaveCount(0);
        await expect(rich.locator('mark')).toHaveCount(0);
        await expect(rich.locator('strong')).toHaveCount(0);
        await expect(rich).toContainText('切换甲的正文');

        // Markdown 笔记的工具栏里没有颜色和清除格式
        await ctx.ui().openNote(markdownTitle);
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        await expect(page().getByTestId('tool-text-color')).toHaveCount(0);
        await expect(page().getByTestId('tool-clear-format')).toHaveCount(0);
    });

    test('调试模式：打开前一定要验证（刚验证过也要）；打开后右键不再被拦，只对这次登录有效', async () => {
        await page().goto('/settings/preferences');
        const toggle = page().getByTestId('pref-debug-mode');
        await expect(toggle).toHaveAttribute('aria-checked', 'false');
        const prevented = () =>
            page().evaluate(() => {
                const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
                document.querySelector('[data-testid="settings-page"]')!.dispatchEvent(event);
                return event.defaultPrevented;
            });
        expect(await prevented()).toBe(true);

        // 取消验证：不打开
        await toggle.click();
        await expect(page().getByTestId('reauth-dialog')).toBeVisible();
        await page().getByRole('button', { name: '取消', exact: true }).last().click();
        await expect(toggle).toHaveAttribute('aria-checked', 'false');

        // 验证之后打开
        await toggle.click();
        await expect(page().getByTestId('reauth-dialog')).toBeVisible();
        await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
        await page().getByRole('button', { name: '验证', exact: true }).click();
        await expect(toggle).toHaveAttribute('aria-checked', 'true');
        await expect(page().getByText('调试模式已打开')).toBeVisible();
        expect(await prevented()).toBe(false);

        // 刷新之后（同一次登录）仍然开着；关掉不用验证
        await page().reload();
        await expect(page().getByTestId('pref-debug-mode')).toHaveAttribute('aria-checked', 'true');
        await page().getByTestId('pref-debug-mode').click();
        await expect(page().getByTestId('pref-debug-mode')).toHaveAttribute('aria-checked', 'false');
        expect(await prevented()).toBe(true);
    });

    // ---------------------------------------------------------------- 人机验证（Turnstile）
    // Cloudflare 的脚本换成一个假的小部件（点一下就算通过），接口的响应也是伪造的。
    // 放在单独的浏览器上下文里：真的会去请求 Cloudflare 的那些地址不算进全程的「没有第三方请求」

    /**
     * 假的 Turnstile：渲染成一个按钮，点了就把「fake-<action>」当作令牌交出去。
     * 和真的托管模式一样，重置之后会自己再通过一次、交出新令牌（以前设置页因此一直重复提交同一个失败）
     */
    const FAKE_TURNSTILE = `
        window.turnstile = {
            render(el, options) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = '通过人机验证';
                button.dataset.testid = 'fake-turnstile';
                button.onclick = () => options.callback('fake-' + options.action);
                el.append(button);
                this.options = options;
                this.button = button;
                return 'widget-1';
            },
            reset() {
                const options = this.options;
                if (options) setTimeout(() => options.callback('fake-' + options.action + '-again'), 50);
            },
            remove() {
                this.button?.remove();
                this.options = null;
            },
        };`;

    test('人机验证：设置里填密钥、当场验证之后才开启；核对没通过时说明原因（接口响应是伪造的）', async ({
        browser,
    }) => {
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const other = await context.newPage();
            await other.route('https://challenges.cloudflare.com/**', (route) =>
                route.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }),
            );
            const bodies: Record<string, unknown>[] = [];
            await other.route('**/api/v1/instance/turnstile', (route) => {
                if (route.request().method() !== 'PUT') return route.continue();
                bodies.push(route.request().postDataJSON() as Record<string, unknown>);
                // 第一次当作小部件的域名不对
                if (bodies.length === 1) {
                    return route.fulfill({
                        status: 400,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: { code: 'turnstile_failed', message: 'x', details: { reason: 'mismatch' } },
                        }),
                    });
                }
                return route.fulfill({ json: { enabled: true, site_key: '0x4AAAAAAAtest-site-key' } });
            });
            await other.goto('/settings/turnstile');
            await expect(other.getByTestId('turnstile-state')).toContainText('未开启');
            await other.getByTestId('turnstile-test').click();
            await expect(other.getByText('请填写站点密钥和机密')).toBeVisible();

            await other.locator('[data-testid="turnstile-site-key"] input').fill('0x4AAAAAAAtest-site-key');
            await other.locator('[data-testid="turnstile-secret-key"] input').fill('0x4AAAAAAAtest-secret');
            await other.getByTestId('turnstile-test').click();
            await other.getByTestId('fake-turnstile').click();
            await expect(other.getByTestId('turnstile-error')).toContainText('localhost');
            // 失败之后小部件收起来，不会自己再提交：要主人再点一次「验证并开启」
            await expect(other.getByTestId('turnstile-widget')).toBeHidden();
            await other.waitForTimeout(500);
            expect(bodies).toHaveLength(1);

            await other.getByTestId('turnstile-test').click();
            await other.getByTestId('fake-turnstile').click();
            await expect(other.getByText('人机验证已开启')).toBeVisible();
            await expect(other.getByTestId('turnstile-state')).toContainText('已开启');
            expect(bodies[1]).toEqual({
                site_key: '0x4AAAAAAAtest-site-key',
                secret_key: '0x4AAAAAAAtest-secret',
                turnstile_token: 'fake-settings',
            });
        } finally {
            await context.close();
        }
    });

    test('人机验证：开启之后登录页上有小部件，不通过不能提交；通过之后令牌随登录一起提交（实例信息是伪造的）', async ({
        browser,
    }) => {
        const context = await browser.newContext({ baseURL: ctx.origin() });
        try {
            const visitor = await context.newPage();
            await visitor.route('https://challenges.cloudflare.com/**', (route) =>
                route.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }),
            );
            await rewriteJson<Record<string, unknown>>(visitor, '**/api/v1/meta', (meta) => ({
                ...meta,
                turnstile_site_key: '0x4AAAAAAAtest-site-key',
            }));
            let sentToken: unknown;
            await visitor.route('**/api/v1/auth/login', (route) => {
                sentToken = (route.request().postDataJSON() as { turnstile_token?: string }).turnstile_token;
                return route.continue();
            });
            await visitor.goto('/login');
            await expect(visitor.getByTestId('turnstile')).toBeVisible();
            await visitor.locator('[data-testid="password"] input').fill(ctx.password());
            await visitor.getByTestId('submit').click();
            await expect(visitor.getByText('请先完成人机验证')).toBeVisible();

            await visitor.getByTestId('fake-turnstile').click();
            await visitor.getByTestId('submit').click();
            await expect(visitor.getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
            expect(sentToken).toBe('fake-login');
        } finally {
            await context.close();
        }
    });

    test('人机验证：App 登录用的小页面把令牌交给 App；没开启、脚本加载不了时也告诉 App；在浏览器里打开只有一句说明', async ({
        browser,
    }) => {
        const context = await browser.newContext({ baseURL: ctx.origin() });
        try {
            // 在浏览器里直接打开：没有 App 的通道，不渲染小部件，也不去读实例信息
            const plain = await context.newPage();
            await plain.goto('/app/turnstile');
            await expect(plain.getByTestId('app-turnstile-not-in-app')).toContainText('SecureNote App');
            await expect(plain.getByTestId('app-turnstile-widget')).toHaveCount(0);
            await plain.close();

            // 扮演 App：注入 JavaScript 通道，收到的消息记下来
            await context.addInitScript(() => {
                const messages: string[] = [];
                Object.assign(window, {
                    appMessages: messages,
                    SecureNoteTurnstile: { postMessage: (message: string) => messages.push(message) },
                });
            });
            const messagesOf = (page: Page) =>
                page.evaluate(() =>
                    (window as unknown as { appMessages: string[] }).appMessages.map((m) => JSON.parse(m) as unknown),
                );

            // 本地的实例没有开人机验证：直接告诉 App 不用令牌
            const disabled = await context.newPage();
            await disabled.goto('/app/turnstile');
            await expect.poll(() => messagesOf(disabled)).toEqual([{ type: 'disabled' }]);
            await disabled.close();

            // 开着：小部件按 App 给的明暗和语言渲染，通过之后交出令牌
            const app = await context.newPage();
            await app.route('https://challenges.cloudflare.com/**', (route) =>
                route.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }),
            );
            await rewriteJson<Record<string, unknown>>(app, '**/api/v1/meta', (meta) => ({
                ...meta,
                turnstile_site_key: '0x4AAAAAAAtest-site-key',
            }));
            await app.goto('/app/turnstile?theme=dark&lang=en');
            await app.getByTestId('fake-turnstile').click();
            await expect.poll(() => messagesOf(app)).toEqual([{ type: 'token', token: 'fake-login' }]);
            const options = await app.evaluate(() => {
                const { sitekey, action, theme, language } = (
                    window as unknown as { turnstile: { options: Record<string, unknown> } }
                ).turnstile.options;
                return { sitekey, action, theme, language };
            });
            expect(options).toEqual({
                sitekey: '0x4AAAAAAAtest-site-key',
                action: 'login',
                theme: 'dark',
                language: 'en',
            });
            await expect(app.getByTestId('app-turnstile')).toHaveCSS('background-color', 'rgb(28, 28, 30)');
            await app.close();

            // Cloudflare 的脚本加载不了
            const blocked = await context.newPage();
            await blocked.route('https://challenges.cloudflare.com/**', (route) => route.abort());
            await rewriteJson<Record<string, unknown>>(blocked, '**/api/v1/meta', (meta) => ({
                ...meta,
                turnstile_site_key: '0x4AAAAAAAtest-site-key',
            }));
            await blocked.goto('/app/turnstile');
            await expect(blocked.getByTestId('app-turnstile-failed')).toContainText('回到 App 重试');
            expect(await messagesOf(blocked)).toEqual([{ type: 'error', reason: 'script' }]);
        } finally {
            await context.close();
        }
    });

    test('访问地址：填自己的域名、确认之后改过去，并带到新地址的登录页（接口响应是伪造的）', async ({ browser }) => {
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const other = await context.newPage();
            let sent: unknown = null;
            await other.route('**/api/v1/instance/origin', (route) => {
                sent = route.request().postDataJSON();
                return route.fulfill({ json: { canonical_origin: 'https://note.example.com' } });
            });
            // 新地址在测试里不存在：拦下来就行
            await other.route('https://note.example.com/**', (route) => route.fulfill({ body: '新地址的登录页' }));
            await other.goto('/settings/origin');
            await expect(other.getByTestId('origin-current')).toHaveText(ctx.origin());
            await other.locator('[data-testid="origin-input"] input').fill('http://note.example.com');
            await other.getByTestId('origin-submit').click();
            await expect(other.getByTestId('origin-error')).toContainText('https');

            await other.locator('[data-testid="origin-input"] input').fill('note.example.com');
            await expect(other.getByText('将改为 https://note.example.com')).toBeVisible();
            await other.getByTestId('origin-submit').click();
            await expect(other.getByText('所有 Passkey 会被删除').last()).toBeVisible();
            await other.getByRole('button', { name: '改用这个地址' }).last().click();
            await other.waitForURL('https://note.example.com/login');
            expect(sent).toEqual({ origin: 'https://note.example.com' });
        } finally {
            await context.close();
        }
    });

    test('设置页的间距：每个分区里相邻的表单项之间都没有多出来的空隙（间距只来自表单项自己）', async () => {
        // 移动端只给每个分区截一张图（逐张检查）；间距的检查针对的是桌面 Naive UI 的表单
        // 「安全」下面的几项是 /settings/security/<项>，它的列表是 settings-security
        const sections = [
            'preferences',
            'security',
            'security/password',
            'security/passkeys',
            'security/sessions',
            'security/turnstile',
            'security/vault',
            'origin',
            'usage',
            'limits',
            'notifications',
            'shares',
            'storage',
            'backups',
            'transfer',
            'about',
        ];
        for (const [index, path] of sections.entries()) {
            await page().goto(`/settings/${path}`);
            const name = path.split('/').at(-1);
            const pane = page().getByTestId(`settings-${name}`);
            await expect(pane).toBeVisible();
            // 等加载完：转圈的遮罩没了
            await expect(pane.locator(ctx.isMobile() ? '.van-loading--circular' : '.n-spin-body')).toHaveCount(0);
            await ctx.screenshot(`7${String(index).padStart(2, '0')}-settings-${name}`);
            if (ctx.isMobile()) continue;
            const gaps = await pane.evaluate((root) => {
                const found: string[] = [];
                for (const item of root.querySelectorAll<HTMLElement>('.n-form-item')) {
                    const next = item.nextElementSibling;
                    if (!(next instanceof HTMLElement) || !next.classList.contains('n-form-item')) continue;
                    const gap = next.getBoundingClientRect().top - item.getBoundingClientRect().bottom;
                    if (Math.abs(gap) > 0.5) found.push(`${item.textContent?.trim().slice(0, 12)} → ${gap}px`);
                }
                return found;
            });
            expect(gaps, name).toEqual([]);
        }
        if (ctx.isMobile()) {
            // 深色模式下的说明文字、提示条和卡片（外观跟随系统）
            await page().emulateMedia({ colorScheme: 'dark' });
            try {
                for (const name of ['preferences', 'storage']) {
                    await page().goto(`/settings/${name}`);
                    const pane = page().getByTestId(`settings-${name}`);
                    await expect(pane).toBeVisible();
                    await expect(pane.locator('.van-loading--circular')).toHaveCount(0);
                    if (name === 'storage') await expect(page().getByTestId('storage-used')).toBeVisible();
                    await ctx.screenshot(`7${name === 'storage' ? '20' : '21'}-settings-${name}-dark`);
                }
            } finally {
                await page().emulateMedia({ colorScheme: defaultColorScheme() });
            }
        }
    });

    test('设置 · 关于：版本、协议和源代码的链接', async () => {
        await page().goto('/settings/about');
        const version = (
            JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
                version: string;
            }
        ).version;
        await expect(page().getByTestId('about-client-version')).toHaveText(version);
        await expect(page().getByTestId('about-server-version')).toHaveText(version);
        await expect(page().getByTestId('about-license')).toContainText('AGPL-3.0-or-later');
        await expect(page().getByTestId('about-help')).toBeVisible();
        if (!ctx.isMobile()) {
            // 每行的标签和右边第一行文字的中线对齐（单行的那几行），标签都不折行。量的是文字本身，不是单元格
            const rows = await page()
                .getByTestId('settings-about')
                .locator('tr')
                .evaluateAll((all) =>
                    all.map((tr) => {
                        const textOf = (cell: Element) => {
                            const range = document.createRange();
                            range.selectNodeContents(cell);
                            const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
                            const top = Math.min(...lines.map((rect) => rect.top));
                            const bottom = Math.max(...lines.map((rect) => rect.bottom));
                            return { middle: (top + bottom) / 2, height: bottom - top };
                        };
                        return { label: textOf(tr.querySelector('th')!), value: textOf(tr.querySelector('td')!) };
                    }),
                );
            const lineHeight = rows[0]!.label.height;
            for (const { label, value } of rows) {
                expect(label.height).toBeLessThan(lineHeight * 1.5);
                if (value.height < lineHeight * 1.5) expect(Math.abs(label.middle - value.middle)).toBeLessThan(2);
            }
            await ctx.screenshot('65-about');
        }
        await expect(page().getByTestId('about-source')).toHaveAttribute(
            'href',
            'https://github.com/maxsky/SecureNote',
        );
    });

    /** 设置 · 关于 · 开源许可：打开声明的弹窗（桌面是对话框，移动是底部弹层），等分组加载出来 */
    async function openLicenses(): Promise<Locator> {
        await page().goto('/settings/about');
        await page().getByTestId('about-licenses').click();
        const dialog = page().getByTestId('third-party-licenses');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByTestId('third-party-license-group').first()).toBeVisible();
        return dialog;
    }

    async function closeLicenses(dialog: Locator): Promise<void> {
        if (ctx.isMobile()) await page().getByTestId('third-party-licenses-close').click();
        else await page().keyboard.press('Escape');
        await expect(dialog).toBeHidden();
    }

    test('设置 · 关于 · 开源许可：先列分组和个数，组里同一前缀的包收成一行，点开一个包看许可全文；声明的文件名只有 hash', async () => {
        // 声明是打开时才下载的一个代码块
        const chunk = page().waitForResponse(
            async (response) =>
                /\.js$/.test(new URL(response.url()).pathname) &&
                (await response.text().catch(() => '')).includes('SIL Open Font License'),
        );
        const dialog = await openLicenses();
        expect(new URL((await chunk).url()).pathname).toMatch(/^\/_nuxt\/[\w-]{8}\.js$/);

        // 分组：名字在左、个数在右，默认都收起，里面的包没有渲染
        const groups = dialog.getByTestId('third-party-license-group');
        await expect(groups).toHaveText([
            /^代码编辑\s*\d+$/,
            /^富文本\s*\d+$/,
            /^图表和公式\s*\d+$/,
            /^界面和基础库\s*\d+$/,
        ]);
        const rows = dialog.getByTestId('third-party-license');
        const row = (name: string) => rows.filter({ has: page().getByText(name, { exact: true }) });
        await expect(rows).toHaveCount(0);
        await ctx.screenshot('66-about-licenses');

        // 展开一组：同一前缀的包收成一行，里面的包还没有渲染；别的一个包一行
        const title = (item: Locator) => item.getByRole('button').first();
        const settled = (item: Locator) =>
            // 等展开的动画播完再截图（Naive UI 的折叠面板淡入，截图时关掉动画也会截到半透明的）
            expect.poll(() => item.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
        const prefixes = dialog.getByTestId('third-party-license-prefix');
        const prefix = (name: string) => prefixes.filter({ has: page().getByText(name, { exact: true }) });
        const code = groups.nth(0);
        await title(code).click();
        await expect(prefix('@codemirror')).toHaveText(/^@codemirror\s*\d+$/);
        await expect(prefix('@lezer')).toHaveText(/^@lezer\s*\d+$/);
        await expect(row('crelt')).toBeVisible();
        await expect(row('@codemirror/view')).toHaveCount(0);
        await settled(code);
        await ctx.screenshot('66a-about-licenses-group');
        // 前缀组里是完整的包名，再点开一个包看全文
        await title(prefix('@codemirror')).click();
        await expect(row('@codemirror/autocomplete')).toBeVisible();
        await settled(code);
        await ctx.screenshot('66b-about-licenses-prefix');
        await title(row('@codemirror/autocomplete')).click();
        await expect(row('@codemirror/autocomplete')).toContainText('Marijn Haverbeke');
        await settled(code);
        await ctx.screenshot('66c-about-licenses-package');
        if (!ctx.isMobile()) {
            // 三层缩进后，不超过 80 个字符的行仍然不折行：显示的行数和文字里的一样
            const text = await row('@codemirror/autocomplete')
                .locator('pre')
                .evaluate((el) => ({
                    lines: el.textContent!.split('\n'),
                    shown: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
                }));
            expect(Math.max(...text.lines.map((line) => line.length))).toBeLessThanOrEqual(80);
            expect(Math.round(text.shown)).toBe(text.lines.length);
        }
        await title(row('@codemirror/autocomplete')).click();
        await title(prefix('@codemirror')).click();
        await title(code).click();

        // 键盘也能展开：焦点放到标题上按 Enter，再按空格收起
        await title(code).focus();
        await page().keyboard.press('Enter');
        await expect(prefix('@codemirror')).toBeVisible();
        await title(prefix('@codemirror')).focus();
        await page().keyboard.press('Enter');
        await expect(row('@codemirror/view')).toBeVisible();
        await page().keyboard.press('Space');
        await expect(row('@codemirror/view')).toBeHidden();
        await title(code).focus();
        await page().keyboard.press('Space');
        await expect(prefix('@codemirror')).toBeHidden();

        // 逐组、逐个前缀展开：行数和标题右边的个数一致。两个视口的界面库、Vue、公式和图表的库都在
        // （声明不分视口，是整个网页的）。按标题认行，点开之后也认得出
        const countOf = async (item: Locator) => Number(/\d+$/.exec((await item.innerText()).trim())![0]);
        const known = [
            ['@codemirror/view'],
            ['@tiptap/core'],
            ['katex', 'mermaid', 'elkjs'],
            ['naive-ui', 'vant', '@vue/runtime-core'],
        ];
        let total = 0;
        for (const [index, names] of known.entries()) {
            const group = groups.nth(index);
            const count = await countOf(group);
            await title(group).click();
            const inside = await group.getByTestId('third-party-license-prefix').all();
            expect(inside.length).toBeGreaterThan(0);
            for (const item of inside) {
                const members = await countOf(item);
                expect(members).toBeGreaterThanOrEqual(3);
                await title(item).click();
                await expect(item.getByTestId('third-party-license')).toHaveCount(members);
            }
            await expect(group.getByTestId('third-party-license')).toHaveCount(count);
            for (const name of names) await expect(row(name), name).toHaveCount(1);
            total += count;
            for (const item of inside) await title(item).click();
            // 只留图表和公式那一组开着，下面看它里面的包
            if (index !== 2) await title(group).click();
        }
        expect(total).toBeGreaterThan(100);
        await expect(row('katex')).toBeVisible();
        await expect(row('naive-ui')).toBeHidden();

        // 点开一行看到全文：KaTeX 本身是 MIT，它的字体另附 SIL OFL 1.1
        await row('katex').click();
        await expect(row('katex')).toContainText('Khan Academy');
        await expect(row('katex')).toContainText('SIL Open Font License');
        await settled(row('katex'));
        await ctx.screenshot('66d-about-licenses-katex');
        // elkjs 写明按 EPL-2.0 用
        await row('elkjs').click();
        await expect(row('elkjs')).toContainText('SecureNote 按 EPL-2.0 使用 elkjs');
        if (!ctx.isMobile()) {
            // 窗口又窄又矮时弹窗也不超出可视范围，列表在里面滚动
            const size = page().viewportSize()!;
            await page().setViewportSize({ width: 480, height: 420 });
            await expect
                .poll(async () => {
                    const box = (await dialog.boundingBox())!;
                    return box.x >= 0 && box.y >= 0 && box.x + box.width <= 480 && box.y + box.height <= 420;
                })
                .toBe(true);
            await ctx.screenshot('66e-about-licenses-small-window');
            await page().setViewportSize(size);
        }
        await closeLicenses(dialog);
    });

    test('加载进度条：等得久的请求期间顶部出现进度条，等完收起', async () => {
        test.skip(ctx.isMobile(), '移动端没有顶部的进度条');
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        // 让「用量」接口慢一秒
        // 慢机器（CI）上，进度条收起之后可能还有一个请求卡在这一秒里：下一条测试一跳页面它就被取消，
        // 这时再放行会报「Route is already handled」并算到下一条测试头上，所以放行失败就算了
        await page().route('**/api/v1/usage', async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            await route.continue().catch(() => undefined);
        });
        await page().getByTestId('open-settings').click();
        await page().locator('.n-tabs-tab', { hasText: '用量' }).click();
        await expect(page().locator('.n-loading-bar')).toBeVisible();
        await expect(page().locator('.n-loading-bar')).toBeHidden({ timeout: 10_000 });
        await page().unroute('**/api/v1/usage');
    });

    test('Cloudflare Access 的验证过期：请求被它拦下时提示刷新重新验证，不当成登录失效（Access 的响应是伪造的）', async ({
        browser,
    }) => {
        // 单独的上下文：故意造出来的 401 不算进全程的控制台记录
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const other = await context.newPage();
            // Access 拦下带 X-Requested-With 的请求时返回 401，响应体不是服务端约定的格式
            const requests: string[] = [];
            await other.route('**/api/v1/usage', (route) => {
                requests.push(route.request().headers()['x-requested-with'] ?? '');
                return route.fulfill({ status: 401, contentType: 'text/html', body: '<html>Unauthorized</html>' });
            });
            await other.goto('/settings/usage');
            const dialog = other.getByTestId('access-required');
            await expect(dialog).toBeVisible();
            await expect(dialog).toContainText('Cloudflare Access');
            expect(requests[0]).toBe('XMLHttpRequest');
            await other.screenshot({ path: resultPath('64-access-required.png'), animations: 'disabled' });
            // 不是登录失效：没有回登录页，会话还在
            await expect(other).not.toHaveURL(/\/login/);
            expect((await other.request.get('/api/v1/auth/session', { headers: apiHeaders })).status()).toBe(200);
            await dialog.getByRole('button', { name: '稍后' }).click();
            await expect(dialog).toBeHidden();
        } finally {
            await context.close();
        }
    });

    // ---------------------------------------------------------------- 标题与排序

    test('语言：设置里换成英文，存到服务器、页面重新载入成英文；切回中文。英文浏览器打开登录页直接是英文', async ({
        browser,
    }) => {
        const language = async () =>
            (
                (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
                    language: string;
                }
            ).language;
        await page().goto('/settings/preferences');
        await expect(page().getByTestId('settings-preferences')).toBeVisible();
        expect(await language()).toBe('zh-CN');

        // 选英文：保存到服务器之后页面重新载入，界面和 <html lang> 都是英文
        await ctx.ui().choose('pref-language', 'English');
        await expect(page().locator('html')).toHaveAttribute('lang', 'en');
        await expect(page().getByTestId('settings-preferences')).toContainText('Notebook title');
        expect(await language()).toBe('en');
        await ctx.screenshot('65-language-english');
        // 设置 · 关于 · 开源许可也是英文
        const licenses = await openLicenses();
        await expect(licenses).toContainText('Open-source licenses');
        await expect(licenses).toContainText('Open one to read its license.');
        for (const name of ['Code editing', 'Rich text', 'Diagrams and math', 'Interface and utilities']) {
            await expect(licenses.getByText(name, { exact: true })).toBeVisible();
        }
        await ctx.screenshot('65b-language-english-licenses');
        await closeLicenses(licenses);

        // 换回中文
        await page().goto('/settings/preferences');
        await expect(page().getByTestId('settings-preferences')).toBeVisible();
        await ctx.ui().choose('pref-language', '简体中文');
        await expect(page().locator('html')).toHaveAttribute('lang', 'zh-CN');
        await expect(page().getByTestId('settings-preferences')).toContainText('笔记本的标题');
        expect(await language()).toBe('zh-CN');

        // 登录之前：本机没有记下语言时按浏览器的语言。登录页上没有切换语言的地方
        const english = await browser.newContext({ baseURL: ctx.origin(), locale: 'en-US' });
        try {
            const visitor = await english.newPage();
            await visitor.goto('/login');
            await expect(visitor.getByTestId('login-page')).toContainText('Sign in');
            await expect(visitor.locator('html')).toHaveAttribute('lang', 'en');
            await expect(visitor.getByTestId('setup-language')).toHaveCount(0);
        } finally {
            await english.close();
        }
    });

    test('偏好还没读回来就改笔记本的标题：读回来之后，已经输入的字还在', async () => {
        const release: { now: () => void } = { now: () => undefined };
        const held = new Promise<void>((resolve) => (release.now = resolve));
        const pattern = '**/api/v1/preferences';
        await page().route(pattern, async (route) => {
            await held;
            await route.continue();
        });
        try {
            await page().goto('/settings/preferences');
            const input = page().locator('[data-testid="pref-app-title"] input');
            await input.fill('先写的标题');
            const loaded = page().waitForResponse((res) => res.url().endsWith('/api/v1/preferences'));
            release.now();
            await (await loaded).finished();
            // 盖掉发生在响应处理完之后，多看一会儿
            await page().waitForTimeout(300);
            await expect(input).toHaveValue('先写的标题');
        } finally {
            release.now();
            await page().unroute(pattern);
        }
    });

    test('偏好：改笔记本的标题，界面顶部、标签页和实例信息里都跟着变；登录页上一律是 SecureNote', async ({
        browser,
    }) => {
        await page().goto('/settings/preferences');
        const input = page().locator('[data-testid="pref-app-title"] input');
        await expect(input).toHaveValue('SecureNote');
        if (ctx.isMobile()) {
            // 右边带着「保存」按钮，标签和输入的文字仍然在一条线上
            const label = (await page().locator('[data-testid="pref-app-title"] .van-field__label').boundingBox())!;
            const field = (await input.boundingBox())!;
            expect(Math.abs(label.y + label.height / 2 - (field.y + field.height / 2))).toBeLessThanOrEqual(2);
        }
        await input.fill('  老王的笔记本  ');
        await page().getByTestId('pref-app-title-save').click();
        await expect(page().getByText('已保存', { exact: true }).last()).toBeVisible();
        await expect(input).toHaveValue('老王的笔记本');
        await expect(page()).toHaveTitle('老王的笔记本');

        await page().goto('/');
        await expect(page().getByTestId('app-title')).toHaveText('老王的笔记本');
        // 登录之后的实例信息里有
        const meta = (await (await page().request.get('/api/v1/meta', { headers: apiHeaders })).json()) as {
            title: string;
        };
        expect(meta.title).toBe('老王的笔记本');
        await ctx.screenshot('42-app-title');

        // 没登录的人看不到：登录页和标签页上是 SecureNote，下面写着正在访问的地址
        const stranger = await browser.newContext({ baseURL: ctx.origin() });
        try {
            const visitor = await stranger.newPage();
            await visitor.goto('/login');
            await expect(visitor.getByTestId('login-page')).toContainText('SecureNote · 登录');
            await expect(visitor.getByTestId('login-page')).not.toContainText('老王的笔记本');
            await expect(visitor.getByTestId('login-origin')).toContainText(ctx.origin());
            await expect(visitor).toHaveTitle('SecureNote');
            const anonymous = (await (await visitor.request.get('/api/v1/meta', { headers: apiHeaders })).json()) as {
                title: string;
            };
            expect(anonymous.title).toBe('SecureNote');
        } finally {
            await stranger.close();
        }

        // 清空恢复为默认。先等偏好读回来、输入框里是现在的标题：读回来之前就清空的话，读回来时又被写回去，「保存」一直是灰的
        // （CI 上碰到过）
        await page().goto('/settings/preferences');
        await expect(input).toHaveValue('老王的笔记本');
        await input.fill('');
        await page().getByTestId('pref-app-title-save').click();
        await expect(input).toHaveValue('SecureNote');
        await expect(page()).toHaveTitle('SecureNote');
    });

    test('排序：文件夹和笔记各按设置里选的方式排；列表里文件夹始终在笔记前面', async () => {
        const api = page().request;
        const headers = { origin: ctx.origin(), ...apiHeaders };
        const putFolder = async (name: string, parentId: string | null, sortKey: string): Promise<string> => {
            const id = randomUUID();
            const res = await api.put(`/api/v1/folders/${id}`, {
                headers,
                data: { mutation_id: randomUUID(), name, parent_id: parentId, sort_key: sortKey },
            });
            expect(res.status(), await res.text()).toBe(200);
            return id;
        };
        const postNote = async (title: string, folderId: string, updatedAt: number): Promise<void> => {
            const res = await api.post('/api/v1/notes', {
                headers,
                data: {
                    mutation_id: randomUUID(),
                    id: randomUUID(),
                    folder_id: folderId,
                    title,
                    format: 'markdown',
                    markdown: title,
                    excerpt: title,
                    schema_version: 0,
                    updated_at: updatedAt,
                },
            });
            expect(res.status(), await res.text()).toBe(200);
        };
        const setSort = async (patch: Record<string, string>) => {
            const res = await api.patch('/api/v1/preferences', { headers, data: patch });
            expect(res.status()).toBe(200);
        };

        // 一个文件夹，里面两个子文件夹（手动顺序是 beta、Alpha）和三篇笔记
        const parent = await putFolder('排序测试', null, 'zz1');
        await putFolder('beta 子', parent, 'a1');
        await putFolder('Alpha 子', parent, 'a2');
        const now = Date.now();
        await postNote('周报', parent, now - 3000);
        await postNote('apple', parent, now - 2000);
        await postNote('安排', parent, now - 1000);

        const subfolders = () => ctx.ui().subfolders();
        const notes = () => page().getByTestId('note-item');
        const titles = async (items: Locator): Promise<string[]> =>
            (await items.allInnerTexts()).map((text) => text.split('\n')[0]!.trim());

        // 默认：文件夹按手动的顺序，笔记最近编辑的在前；文件夹排在笔记前面
        await setSort({ folder_sort: 'manual', note_sort: 'updated_desc' });
        await page().goto(`/folders/${parent}`);
        await expect(subfolders()).toHaveCount(2);
        await expect(notes()).toHaveCount(3);
        expect(await titles(subfolders())).toEqual(['beta 子', 'Alpha 子']);
        expect(await titles(notes())).toEqual(['安排', 'apple', '周报']);
        const folderId = ctx.isMobile() ? 'folder-node' : 'subfolder-item';
        const rows = await page()
            .locator(`[data-testid="${folderId}"], [data-testid="note-item"]`)
            .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid')));
        expect(rows).toEqual([folderId, folderId, 'note-item', 'note-item', 'note-item']);
        await ctx.screenshot('43-folder-with-subfolders');

        // 点列表里的子文件夹进到那一层
        await subfolders().first().click();
        await expect(page().getByTestId('note-list-heading')).toHaveText('beta 子');
        await expect(page().getByTestId('note-list-empty')).toBeVisible();

        // 在设置里改成按名称排
        await page().goto('/settings/preferences');
        await ctx.ui().choose('pref-folder-sort', '名称 A → Z');
        await expect(page().getByText('已保存', { exact: true }).last()).toBeVisible();
        await ctx.ui().choose('pref-note-sort', '标题 Z → A');
        await expect(page().getByTestId('pref-note-sort')).toContainText('标题 Z → A');

        await page().goto(`/folders/${parent}`);
        await expect(notes()).toHaveCount(3);
        expect(await titles(subfolders())).toEqual(['Alpha 子', 'beta 子']);
        // 中文在英文后面，中文之间按拼音；倒过来就是 周报、安排、apple
        expect(await titles(notes())).toEqual(['周报', '安排', 'apple']);

        // 改回默认，后面的用例不受影响
        await setSort({ folder_sort: 'name_asc', note_sort: 'updated_desc' });
    });

    // ---------------------------------------------------------------- 导出与导入

    test('导出：下载到一个 ZIP，里面有清单、每篇笔记的 JSON 和 Markdown；再导入回来，内容多出一份', async () => {
        test.skip(
            onWebKit(page()),
            'WebKit 上 Playwright 收不到 Blob 的下载，拿不到导出的文件（见 support.ts 的 downloadVia）',
        );
        const before = await library();
        const alive = (items: { deleted_at: number | null }[]) => items.filter((item) => item.deleted_at === null);

        await page().goto('/settings/transfer');
        await expect(page().getByTestId('settings-transfer')).toBeVisible();
        const download = page().waitForEvent('download');
        await page().getByTestId('export-start').click();
        const file = await download;
        expect(file.suggestedFilename()).toMatch(/^securenote-export-\d{8}-\d{4}\.zip$/);
        await expect(page().getByTestId('export-summary')).toContainText(`已导出 ${before.notes.length} 篇笔记`);
        await ctx.screenshot('41-settings-transfer');

        const path = await file.path();
        const bytes = readFileSync(path);
        const reader = await ZipReader.open(new Blob([bytes]));
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as {
            kind: string;
            counts: { notes: number; folders: number };
            vault: string;
        };
        expect(manifest).toMatchObject({
            kind: 'securenote-export',
            counts: { notes: before.notes.length, folders: before.folders.length },
            vault: 'none',
        });
        expect(reader.entries.filter((entry) => /^notes\/.+\.json$/.test(entry.path)).length).toBe(before.notes.length);
        expect(reader.entries.filter((entry) => entry.path.endsWith('.md')).length).toBe(before.notes.length);

        // 导入刚才的包
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('import-zip').click();
        await (await chooser).setFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: bytes });
        const result = page().getByTestId('import-result');
        await expect(result).toBeVisible({ timeout: 60_000 });
        const line = await page().getByTestId('import-result-line').first().innerText();
        const imported = Number(/已导入 (\d+) 篇笔记/.exec(line)?.[1] ?? -1);
        expect(imported).toBeGreaterThan(0);
        await page().getByTestId('import-result-close').click();

        const after = await library();
        expect(after.notes.length).toBe(before.notes.length + imported);
        // 回收站里的不导入，别的每篇都多出一份；原来的条目一个没动
        expect(alive(after.notes).length).toBeGreaterThanOrEqual(alive(before.notes).length + imported);
        const beforeIds = new Set(before.notes.map((note) => note.id));
        expect(after.notes.filter((note) => beforeIds.has(note.id)).length).toBe(before.notes.length);
    });

    test('导入 Markdown 文件：每个文件成为一篇 Markdown 笔记，源码原样保留', async () => {
        const source = '#  导入的标题  \n\n*  保留两个空格\n\n<b>不执行的 HTML</b>\n';
        await page().goto('/settings/transfer');
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('import-files').click();
        await (
            await chooser
        ).setFiles([
            { name: '从别处导入.md', mimeType: 'text/markdown', buffer: Buffer.from(source, 'utf8') },
            { name: '另一篇.markdown', mimeType: 'text/markdown', buffer: Buffer.from('第二篇', 'utf8') },
        ]);
        await expect(page().getByTestId('import-result')).toBeVisible({ timeout: 60_000 });
        await expect(page().getByTestId('import-result-line').first()).toContainText('已导入 2 篇笔记');
        await page().getByTestId('import-result-close').click();

        const { notes } = await library();
        const imported = notes.find((note) => note.title === '从别处导入');
        expect(imported).toBeDefined();
        const detail = (await (
            await page().request.get(`/api/v1/notes/${imported!.id}`, { headers: apiHeaders })
        ).json()) as {
            note: { format: string };
            markdown: string;
        };
        expect(detail.note.format).toBe('markdown');
        expect(detail.markdown).toBe(source);
    });

    test('外部图片：导入带图床链接的 Markdown 文件，一键全部加载；设成「始终加载」后打开就加载', async ({
        browser,
    }) => {
        const images = [
            'https://img.example.com/a.png',
            'https://cdn.example.net/b.jpg',
            'https://pic.example.org/c.png',
        ];
        const source = ['# 图床里的图', '', ...images.map((url, index) => `![第 ${index + 1} 张](${url})\n`)].join(
            '\n',
        );
        await page().goto('/settings/transfer');
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('import-files').click();
        await (
            await chooser
        ).setFiles([{ name: '图床里的图.md', mimeType: 'text/markdown', buffer: Buffer.from(source, 'utf8') }]);
        await expect(page().getByTestId('import-result-line').first()).toContainText('已导入 1 篇笔记', {
            timeout: 60_000,
        });
        await page().getByTestId('import-result-close').click();
        const imported = (await library()).notes.find((note) => note.title === '图床里的图');
        expect(imported).toBeDefined();

        const setPolicy = async (value: 'always' | 'click') => {
            const res = await page().request.patch('/api/v1/preferences', {
                data: { external_media_normal: value },
                headers: { origin: ctx.origin(), ...apiHeaders },
            });
            expect(res.status()).toBe(200);
        };
        // 在单独的上下文里看，外部的请求拦在本机
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        const external: string[] = [];
        await context.route(
            (url) => url.origin !== ctx.origin(),
            (route) => {
                external.push(route.request().url());
                return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
            },
        );
        try {
            const other = await context.newPage();
            const preview = other.locator('[data-testid="markdown-editor"] .sn-md-preview');
            const open = async () => {
                await other.goto(`/notes/${imported!.id}`);
                await other.getByTestId('view-preview').click();
            };
            await open();
            // 默认点击后加载：三张都是占位，没有任何外部请求
            await expect(preview.locator('.sn-media-placeholder')).toHaveCount(3);
            await expect(other.getByTestId('external-media-notice')).toContainText('3 个外部媒体');
            expect(external).toEqual([]);
            // 一键全部加载。WebKit 可能把同一张请求两次，只看地址
            await other.getByTestId('external-media-load').click();
            await expect.poll(() => [...new Set(external)].sort()).toEqual([...images].sort());
            await expect(preview.locator('img')).toHaveCount(3);
            await expect(preview.locator('.sn-media-placeholder')).toHaveCount(0);
            await expect(other.getByTestId('external-media-notice')).toHaveCount(0);

            // 「始终加载」：打开就加载，没有占位和提示
            await setPolicy('always');
            external.length = 0;
            await open();
            await expect.poll(() => [...new Set(external)].sort()).toEqual([...images].sort());
            await expect(preview.locator('img')).toHaveCount(3);
            await expect(preview.locator('.sn-media-placeholder')).toHaveCount(0);
            await expect(other.getByTestId('external-media-notice')).toHaveCount(0);
        } finally {
            await context.close();
            await setPolicy('click');
        }
    });
}
