// 邮件通知的端到端测试（docs/16-deployment.md 第 5.3 节），接在 Passkey、导出导入之后。
//
// 桌面的实例配了邮件通知，发信绑定是 wrangler 本地模拟的：邮件不真的发出去，HTML 和纯文本各存成一个文件，
// 路径打印在实例的日志里（e2e/run.mjs 把日志写到 E2E_DESKTOP_LOG）。这里从日志里找出发了哪些邮件。
// 移动的实例没有配，看「未配置」的样子。
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { type Browser, expect, type Locator, test } from '@playwright/test';
import type { LibraryContext } from './library.steps';
import { resultPath, submitLogin } from './support';

/** 和 e2e/run.mjs 里的 MAIL 相同 */
const MAIL = { from: 'securenote@example.com', to: 'owner@example.com' };
const repoRoot = resolve(import.meta.dirname, '../../..');

interface SentMail {
    subject: string;
    html: string;
    text: string;
}

/** 到现在为止实例发出的全部邮件，按发出的顺序 */
function sentMails(): SentMail[] {
    const logFile = process.env.E2E_DESKTOP_LOG;
    if (!logFile || !existsSync(logFile)) return [];
    const read = (path: string | undefined): string =>
        path ? readFileSync(isAbsolute(path) ? path : resolve(repoRoot, path), 'utf8') : '';
    return readFileSync(logFile, 'utf8')
        .split('send_email binding called with MessageBuilder:')
        .slice(1)
        .map((block) => ({
            subject: /Subject: (.*)/.exec(block)?.[1]?.trim() ?? '',
            text: read(/Text: (\S+)/.exec(block)?.[1]),
            html: read(/HTML: (\S+)/.exec(block)?.[1]),
        }));
}

/** 等到发出第 count 封，返回最后一封 */
async function mailNumber(count: number): Promise<SentMail> {
    await expect.poll(() => sentMails().length, { timeout: 15_000 }).toBe(count);
    return sentMails().at(-1)!;
}

export function registerNotifyTests(ctx: LibraryContext): void {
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

    async function saveSettings(): Promise<void> {
        await page().getByTestId('notify-save').click();
        await reauthIfAsked(page().locator('.n-message').getByText('已保存').last());
    }

    /**
     * 发一封测试邮件，等它出现在日志里。用作分界：在它之前该发的都已经发了，
     * 「这期间没有发别的」就是「下一封是它」
     */
    async function sendTestMail(): Promise<SentMail> {
        const before = sentMails().length;
        await page().getByTestId('notify-test').click();
        await expect(page().getByText(`已发出，去 ${MAIL.to} 查收。`).last()).toBeVisible();
        return mailNumber(before + 1);
    }

    /** 在一个全新的浏览器（没有设备 cookie）里用主密码登录；again 为真时登出后在同一个浏览器里再登录一次 */
    async function signInFromNewBrowser(browser: Browser, again = false): Promise<void> {
        const context = await browser.newContext({ baseURL: ctx.origin() });
        try {
            const visitor = await context.newPage();
            for (let round = 0; round < (again ? 2 : 1); round++) {
                if (round > 0) {
                    // 自己登出：设备 cookie 留着，这个浏览器还是认得的
                    await visitor.evaluate(() =>
                        fetch('/api/v1/auth/logout', {
                            method: 'POST',
                            headers: { 'X-Requested-With': 'XMLHttpRequest' },
                        }),
                    );
                }
                await visitor.goto('/login');
                await submitLogin(visitor, ctx.password());
            }
        } finally {
            await context.close();
        }
    }

    test('邮件通知：上限调到最大，发一封测试邮件，HTML 和纯文本两个版本都有', async ({ browser }) => {
        test.skip(ctx.isMobile(), '移动的实例没有配发信');
        await page().goto('/settings/notifications');
        const state = page().getByTestId('notify-state');
        await expect(state).toContainText('已配置');
        await expect(state).toContainText(`从 ${MAIL.from} 发到 ${MAIL.to}`);

        // 前面的流程里登录过很多次，每个新浏览器都发了一封：先把上限调到最大
        await page().locator('[data-testid="notify-daily-max"] input').fill('100');
        await saveSettings();
        await expect(page().getByTestId('notify-today')).toContainText('每天最多 100 封');

        const mail = await sendTestMail();
        expect(mail.subject).toBe('测试邮件 · SecureNote');
        expect(mail.html).toContain('<meta name="color-scheme" content="light dark">');
        expect(mail.html).toContain(`href="${ctx.origin()}/settings/notifications"`);
        expect(mail.text).toContain(new URL(ctx.origin()).host);
        await expect(page().getByTestId('notify-today')).toContainText('今天已发');
        await ctx.screenshot('78-settings-notifications');

        // 邮件本身的样子：在浏览器里打开存下来的 HTML，浅色和深色各一张
        for (const scheme of ['light', 'dark'] as const) {
            const viewer = await browser.newContext({ colorScheme: scheme, viewport: { width: 640, height: 640 } });
            try {
                const view = await viewer.newPage();
                await view.setContent(mail.html);
                await expect(view.getByRole('heading', { name: '测试邮件' })).toBeVisible();
                await view.screenshot({
                    path: resultPath(`79-notification-email-${scheme}.png`),
                    fullPage: true,
                });
            } finally {
                await viewer.close();
            }
        }
    });

    test('邮件通知：没登录过的浏览器登录发一封「新设备登录」；同一个浏览器登出再登录不发', async ({ browser }) => {
        test.skip(ctx.isMobile(), '移动的实例没有配发信');
        // 可能要等登录的限流过去（submitLogin）
        test.setTimeout(180_000);
        const before = sentMails().length;
        await signInFromNewBrowser(browser, true);
        const mail = await mailNumber(before + 1);
        expect(mail.subject).toBe('新设备登录 · SecureNote');
        expect(mail.text).toContain('主密码');
        expect(mail.text).toContain('IP 段');
        // 第二次登录没有发：下一封就是测试邮件
        await page().goto('/settings/notifications');
        expect((await sendTestMail()).subject).toBe('测试邮件 · SecureNote');
        expect(sentMails()).toHaveLength(before + 2);
    });

    test('邮件通知：关掉「新设备登录」之后不发，再打开', async ({ browser }) => {
        test.skip(ctx.isMobile(), '移动的实例没有配发信');
        // 可能要等登录的限流过去（submitLogin）
        test.setTimeout(180_000);
        await page().goto('/settings/notifications');
        const toggle = page().getByTestId('notify-event-new_device');
        await expect(toggle).toHaveClass(/n-switch--active/);
        await toggle.click();
        await saveSettings();

        const before = sentMails().length;
        await signInFromNewBrowser(browser);
        await page().goto('/settings/notifications');
        await expect(page().getByTestId('notify-event-new_device')).not.toHaveClass(/n-switch--active/);
        expect((await sendTestMail()).subject).toBe('测试邮件 · SecureNote');
        expect(sentMails()).toHaveLength(before + 1);

        await page().getByTestId('notify-event-new_device').click();
        await saveSettings();
        await expect(page().getByTestId('notify-event-new_device')).toHaveClass(/n-switch--active/);
    });

    test('邮件通知：部署里没配发信时显示「未配置」和配置步骤，开关和保存都是灰的', async () => {
        test.skip(!ctx.isMobile(), '桌面的实例配了发信');
        await page().goto('/settings/notifications');
        const state = page().getByTestId('notify-state');
        await expect(state).toContainText('未配置');
        await expect(state).toContainText('部署里还没有配置发信');
        await expect(page().getByText('在部署配置（参照 deploy/example.jsonc）里加上 send_email')).toBeVisible();
        await expect(page().getByTestId('notify-test')).toHaveCount(0);
        await expect(page().getByTestId('notify-event-budget')).toHaveClass(/van-switch--disabled/);
        await expect(page().getByTestId('notify-save')).toBeDisabled();
        await ctx.screenshot('78-settings-notifications');
    });
}
