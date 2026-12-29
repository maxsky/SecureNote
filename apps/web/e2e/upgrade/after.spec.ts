// 升级测试的后半段（yarn e2e:upgrade）：同一个数据目录执行完当前的迁移、换成当前版本之后，
// 用升级前登录的浏览器状态打开（旧的会话 cookie、旧版本前端留在本机的缓存），核对：
// - 不用重新登录；
// - 数据和升级前的快照一致（before.spec.ts）；
// - 旧笔记打得开，图片、公式、图表显示出来，搜得到；
// - 能新建、保存；升级后才有的功能（私密笔记本、邮件通知的设置）能用；
// - 全程没有控制台错误、内容安全策略违规、第三方请求。
// 桌面（after-desktop）走全部；移动（after-mobile）在桌面之后跑，看旧笔记在移动界面上打得开。
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { createVaultInWizard, isExpectedConsoleError, Recorder, thirdPartyRequests, viewportActions } from '../support';
import {
    differences,
    loadSnapshot,
    reauthenticate,
    requiredEnv,
    type Snapshot,
    STATE_FILE,
    takeSnapshot,
} from './snapshot';

test.describe.configure({ mode: 'serial' });

const PASSWORD = requiredEnv('E2E_UPGRADE_PASSWORD');

interface NoteMeta {
    id: string;
    title: string;
    format: string;
    excerpt: string;
    deleted_at: number | null;
}

interface NoteDetail {
    doc: string | null;
    markdown: string | null;
}

let context: BrowserContext;
let page: Page;
let isMobile: boolean;
let origin: string;
let before: Snapshot;
const recorder = new Recorder();

const ui = () => viewportActions(page, isMobile);
const richBody = (): Locator => page.locator('[data-testid="rich-editor"] .ProseMirror');
const preview = (): Locator => page.locator('[data-testid="markdown-editor"] .sn-md-preview');
const expectSaved = () => expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'clean');

/** 升级前不在回收站里的笔记 */
const liveNotes = (): NoteMeta[] =>
    ((before.changes.notes ?? []) as NoteMeta[]).filter((note) => note.deleted_at === null);
const detailOf = (id: string): NoteDetail => before.notes[id]?.body as NoteDetail;

test.beforeAll(async ({ browser }, testInfo) => {
    isMobile = testInfo.project.name === 'after-mobile';
    origin = new URL(testInfo.project.use.baseURL!).origin;
    before = loadSnapshot();
    context = await browser.newContext({ storageState: STATE_FILE });
    await recorder.attach(context);
    page = await context.newPage();
});

test.afterAll(async () => {
    await context?.close();
});

test('旧的会话仍然有效：不用登录，直接进入主界面', async () => {
    await page.goto('/');
    await expect(page).toHaveURL(`${origin}/`);
    await expect(page.getByTestId('home-page')).toBeVisible();
    await page.waitForLoadState('networkidle');
});

test('数据和升级前一致：同步流、正文、附件的文件、回收站、分享、备份、设置、偏好、会话', async () => {
    test.skip(isMobile, '桌面那一轮已经比过，之后桌面新建了笔记和私密笔记本');
    // 下载备份文件要求最近验证过主密码；能验证过去，也说明主密码的校验值升级后还对
    await reauthenticate(page, PASSWORD);
    const after = await takeSnapshot(page);
    // 能力只会多：升级后多了私密笔记本这类，旧的都还在。sharedLink 只在旧版本的快照里有，下一条用它
    expect(before.capabilities.filter((name) => !after.capabilities.includes(name))).toEqual([]);
    const withoutCapabilities = (snapshot: Snapshot) =>
        Object.fromEntries(Object.entries(snapshot).filter(([key]) => key !== 'capabilities' && key !== 'sharedLink'));
    expect(differences(withoutCapabilities(before), withoutCapabilities(after))).toEqual([]);
});

test('旧版本里建的分享还打得开，内容和笔记一致', async ({ request }) => {
    test.skip(isMobile, '桌面那一轮已经核对过');
    const { id, token, noteId } = before.sharedLink!;
    // 匿名读取：不带主人的会话
    const reply = await request.get(`/api/v1/public/shares/${id}`, { headers: { 'X-Share-Token': token } });
    expect(reply.status(), await reply.text()).toBe(200);
    const { note } = (await reply.json()) as { note: NoteDetail & { title: string; format: string } };
    const old = detailOf(noteId);
    expect(note.title).toBe(liveNotes().find((item) => item.id === noteId)!.title);
    if (note.format === 'rich') expect(note.doc).toBe(old.doc);
    else expect(note.markdown).toBe(old.markdown);
});

test('打开旧笔记：富文本的正文和图片、Markdown 的公式和图表都显示出来', async () => {
    const images = new Set(
        ((before.changes.attachments ?? []) as { id: string; kind: string }[])
            .filter((attachment) => attachment.kind === 'image')
            .map((attachment) => attachment.id),
    );
    const rich = liveNotes().filter((note) => note.format === 'rich');
    const withImage = rich.find((note) => [...images].some((id) => detailOf(note.id)?.doc?.includes(id)));
    expect(withImage, '升级前有一篇带图片的富文本笔记').toBeDefined();
    await page.goto(`/notes/${withImage!.id}`);
    await expect(richBody()).toBeVisible();
    const image = richBody().locator('img').first();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    for (const note of rich.filter((item) => item.excerpt.trim().length > 0).slice(0, 3)) {
        await page.goto(`/notes/${note.id}`);
        // 摘要里的第一段文字：只有附件卡片的笔记，摘要是用空格隔开的文件名，卡片上还显示着大小，整段对不上
        await expect(richBody()).toContainText(note.excerpt.trim().split(/\s+/)[0]!.slice(0, 10));
    }

    const markdown = liveNotes().find(
        (note) => note.format === 'markdown' && /```mermaid/.test(detailOf(note.id)?.markdown ?? ''),
    );
    expect(markdown, '升级前有一篇带 Mermaid 图表的 Markdown 笔记').toBeDefined();
    await page.goto(`/notes/${markdown!.id}`);
    await page.getByTestId('view-preview').click();
    await expect(preview()).toBeVisible();
    await expect(preview().locator('svg').first()).toBeVisible();
    if (/\$[^$\n]+\$/.test(detailOf(markdown!.id)?.markdown ?? '')) {
        await expect(preview().locator('.katex').first()).toBeVisible();
    }
});

test('搜索：搜得到旧笔记', async () => {
    const target = liveNotes().find((note) => note.title.trim().length >= 2);
    expect(target).toBeDefined();
    await ui().root();
    await ui().openSearch();
    const search = page.locator('[data-testid="note-search"] input');
    await search.fill(target!.title.trim());
    await search.press('Enter');
    await expect(page.getByTestId('note-item').filter({ hasText: target!.title.trim() }).first()).toBeVisible();
});

test('新建一篇笔记并保存，刷新之后还在', async () => {
    test.skip(isMobile, '新建在桌面那一轮做');
    await ui().root();
    await ui().createNote('rich');
    await page.locator('[data-testid="note-title"] input').fill('升级之后新建的笔记');
    await richBody().click();
    await page.keyboard.type('升级之后写的正文');
    await expectSaved();
    await page.reload();
    await expect(richBody()).toContainText('升级之后写的正文');
});

test('升级后才有的功能：创建私密笔记本', async () => {
    test.skip(isMobile, '在桌面那一轮创建');
    await ui().openVault();
    await createVaultInWizard(page, `升级测试的二级密码-${Math.random().toString(36).slice(2, 10)}-Kx7!`, PASSWORD);
});

test('设置的每个分区都打得开，包括升级后才有的', async () => {
    const sections = isMobile
        ? ['preferences', 'sessions', 'vault', 'notifications', 'storage', 'backups']
        : [
              'preferences',
              'sessions',
              'password',
              'passkeys',
              'vault',
              'usage',
              'limits',
              'notifications',
              'shares',
              'storage',
              'backups',
              'transfer',
          ];
    for (const name of sections) {
        await page.goto(`/settings/${name}`);
        const pane = page.getByTestId(`settings-${name}`);
        await expect(pane, name).toBeVisible();
        await expect(pane.locator(isMobile ? '.van-loading--circular' : '.n-spin-body')).toHaveCount(0);
    }
});

test('全程没有内容安全策略违规，没有控制台错误，没有发往第三方的请求', async () => {
    expect(recorder.cspViolations).toEqual([]);
    expect(recorder.pageErrors).toEqual([]);
    expect(recorder.consoleErrors.filter((error) => !isExpectedConsoleError(error))).toEqual([]);
    expect(recorder.requests.some((url) => url.startsWith(`${origin}/api/v1/`))).toBe(true);
    expect(thirdPartyRequests(recorder.requests, origin)).toEqual([]);
});
