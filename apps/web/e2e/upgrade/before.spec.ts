// 升级测试的前半段（yarn e2e:upgrade）：旧版本跑完它自己的端到端流程之后，用旧版本的界面登录，
// 记下数据的快照和浏览器的登录状态。后半段（after.spec.ts）在升级之后拿它们来比。
import { expect, type Page, test } from '@playwright/test';
import { reauthenticate, requiredEnv, saveSnapshot, STATE_FILE, takeSnapshot } from './snapshot';

const PASSWORD = requiredEnv('E2E_UPGRADE_PASSWORD');

/**
 * 在登录页输入主密码登录。旧版本的流程刚刚登录过好几次，可能撞上每分钟 5 次的登录限流：
 * 出现错误提示时等一分钟再试（页面会清掉密码，要重新填）。
 */
async function signIn(page: Page): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
        await page.locator('[data-testid="password"] input').fill(PASSWORD);
        await page.getByTestId('submit').click();
        const error = page.getByTestId('form-error');
        await expect(page.getByTestId('home-page').or(error)).toBeVisible({ timeout: 60_000 });
        if (await page.getByTestId('home-page').isVisible()) return;
        await page.waitForTimeout(61_000);
    }
    throw new Error('could not sign in to the old version');
}

test('旧版本：登录，记下数据的快照和浏览器的登录状态', async ({ browser }) => {
    test.setTimeout(300_000);
    const context = await browser.newContext();
    try {
        const page = await context.newPage();
        await page.goto('/login');
        await expect(page.getByTestId('login-page')).toBeVisible();
        await signIn(page);
        // 等前端把元数据同步进本机的缓存
        await page.waitForLoadState('networkidle');

        // 再做一份备份，升级之后看它还在、文件还能下载。旧版本的流程最后可能留下了备份（从 v1.0.0 升级时就留着一份），
        // 所以只等到全部完成、至少有一份，不要求恰好一份
        await reauthenticate(page, PASSWORD);
        // 网页自己的请求头：带了它，从有这道检查的版本（2026-12-01 起）升级也能用
        const started = await page.request.post('/api/v1/backups', {
            headers: { origin: new URL(page.url()).origin, 'X-Requested-With': 'XMLHttpRequest' },
        });
        expect(started.status(), await started.text()).toBe(200);
        await expect
            .poll(
                async () => {
                    const listed = await page.request.get('/api/v1/backups', {
                        headers: { 'X-Requested-With': 'XMLHttpRequest' },
                    });
                    const list = (await listed.json()) as {
                        backups: { status: string }[];
                    };
                    const statuses = list.backups.map((backup) => backup.status);
                    return statuses.length > 0 && statuses.every((status) => status === 'complete');
                },
                { timeout: 60_000 },
            )
            .toBe(true);

        // library 那条链里没有分享，补建一个：升级之后它还打得开
        const headers = { origin: new URL(page.url()).origin, 'X-Requested-With': 'XMLHttpRequest' };
        const listed = (await takeSnapshot(page)).changes.notes as { id: string; deleted_at: number | null }[];
        const noteId = listed.find((note) => note.deleted_at === null)!.id;
        const shared = await page.request.post(`/api/v1/notes/${noteId}/shares`, {
            headers,
            data: { expires_in_hours: 24 },
        });
        expect(shared.ok(), await shared.text()).toBe(true);
        const { share, token } = (await shared.json()) as { share: { id: string }; token: string };

        const snapshot = await takeSnapshot(page);
        // 旧版本的流程留下了各种数据，快照才有意义
        const notes = (snapshot.changes.notes ?? []) as { format: string }[];
        expect(notes.filter((note) => note.format === 'rich').length, '富文本笔记').toBeGreaterThan(0);
        expect(notes.filter((note) => note.format === 'markdown').length, 'Markdown 笔记').toBeGreaterThan(0);
        expect((snapshot.changes.folders ?? []).length, '文件夹').toBeGreaterThan(0);
        expect(Object.keys(snapshot.files).length, '附件').toBeGreaterThan(0);
        const shares = (snapshot.shares.body as { items: { id: string }[] }).items;
        expect(
            shares.map((item) => item.id),
            '分享',
        ).toContain(share.id);
        expect(snapshot.capabilities).toContain('attachments');
        expect(Object.keys(snapshot.backupFiles).length, '备份的文件').toBeGreaterThan(1);
        for (const [name, file] of Object.entries(snapshot.backupFiles)) expect(file.status, name).toBe(200);
        for (const [id, file] of Object.entries(snapshot.files)) expect(file.status, `附件 ${id}`).toBe(200);
        saveSnapshot({ ...snapshot, sharedLink: { id: share.id, token, noteId } });
        test.info().annotations.push({
            type: 'snapshot',
            description:
                `${notes.length} notes, ${(snapshot.changes.folders ?? []).length} folders, ` +
                `${Object.keys(snapshot.files).length} attachments, ` +
                `${shares.length} shares, seq ${snapshot.head.seq}`,
        });

        await context.storageState({ path: STATE_FILE, indexedDB: true });
    } finally {
        await context.close();
    }
});
