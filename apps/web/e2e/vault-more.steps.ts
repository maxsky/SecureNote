// 私密笔记本后面几个阶段的端到端测试，接在 Passkey 和导出导入的流程之后：
// 私密附件 → 移入私密笔记本、移出到普通区 → 用 Passkey 解锁 → 加密导出再导入 → 清空回收站、删除与重建私密笔记本。
// 两个视口走同一份步骤（移动端看列表之前先从编辑页回去，见 vault.steps.ts）；两个实例都启用了附件（本地模拟的 R2）。
//
// 页面一旦整页加载，内存里的钥匙就没有了。所以除了专门测「刷新等于上锁」的那一步，
// 这里在普通区、私密笔记本、设置页之间都是点界面上的入口走站内跳转。
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Locator, type Request, test, type Worker } from '@playwright/test';
import { ZipReader } from '../app/utils/helper/zip';
import type { LibraryContext } from './library.steps';
import {
    apiHeaders,
    clockForwarder,
    createVaultInWizard,
    expectDeadBlobUrl,
    expectFakedNotFound,
    EXTERNAL_IMAGES_PATH,
    fetchedByInstance,
    isExpectedConsoleError,
    onWebKit,
    Recorder,
    resultPath,
    submitLogin,
    viewportActions,
    workerKindOf,
} from './support';
import { vaultFixture, vaultRecovery } from './vault.steps';

const random = (): string => Math.random().toString(36).slice(2, 10);

// 每次运行不同。私密的那几个不应当以明文出现在任何请求里
const ATTACH_TITLE = `带附件的私密笔记${random()}`;
const ATTACH_BODY = `保险单的照片在下面${random()}`;
const ATTACH_FILE = `保险单${random()}.png`;
const SUBFOLDER = `子保险柜${random()}`;
const MOVE_TITLE = `要搬家的笔记${random()}`;
const MOVE_BODY = `这段话先是明文后来是密文${random()}`;
const MOVE_FILE = `搬家的图${random()}.png`;
const BACKUP_TITLE = `从备份恢复的私密笔记${random()}`;
const BACKUP_BODY = `备份里的私密正文${random()}`;
const BACKUP_FILE = `备份里的图${random()}.png`;

/** 一张 1×1 的 PNG */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

interface WireRequest {
    method: string;
    url: string;
    body: string;
    /** 请求体的原始字节。浏览器不给（例如文件的内容）时为 null */
    bytes: Buffer | null;
}

export function registerVaultMoreTests(ctx: LibraryContext): void {
    const page = () => ctx.page();
    const input = (testId: string): Locator =>
        page().locator(`[data-testid="${testId}"] input, [data-testid="${testId}"] textarea`).first();
    const noteItems = (): Locator => page().getByTestId('note-item');
    const saveState = (): Locator => page().getByTestId('save-state');
    const richBody = (): Locator => page().locator('[data-testid="rich-editor"] .ProseMirror');
    const titleInput = (): Locator => page().locator('[data-testid="note-title"] input');
    /** 已解锁的主界面。移动端一屏一层：列表上方有私密笔记本的标识，编辑页占满整屏 */
    const library = (): Locator =>
        ctx.isMobile()
            ? page().locator('[data-testid="vault-banner"], [data-testid="pane-editor"]').first()
            : page().getByTestId('vault-library');
    const unlockPanel = (): Locator => page().getByTestId('vault-unlock');
    const homePage = (): Locator => page().getByTestId('home-page');
    const currentId = (): string => new URL(page().url()).pathname.split('/').pop()!;
    const headers = () => ({ origin: ctx.origin(), ...apiHeaders });
    const expectSaved = () => expect(saveState()).toHaveAttribute('data-state', 'clean');
    /** 「移入私密笔记本」「移出到普通区」对话框的确定和取消。移动端是 Vant 对话框自己的按钮 */
    const zoneMoveButton = (action: 'confirm' | 'cancel'): Locator =>
        ctx.isMobile()
            ? page().getByTestId('zone-move-dialog').locator(`.van-dialog__${action}`)
            : page().getByTestId(`zone-move-${action}`);
    /** 单选的一项选中了没有、能不能选（桌面是 Naive 的单选按钮，移动端是 Vant 的） */
    async function expectRadio(testId: string, state: 'checked' | 'disabled'): Promise<void> {
        if (ctx.isMobile()) {
            // Vant 的单选设了 aria-checked，不能选时只有类名
            const radio = page().getByTestId(testId).getByRole('radio');
            if (state === 'checked') await expect(radio).toHaveAttribute('aria-checked', 'true');
            else await expect(radio).toHaveClass(/van-radio--disabled/);
        } else {
            await expect(page().getByTestId(testId)).toHaveClass(
                state === 'checked' ? /n-radio--checked/ : /n-radio--disabled/,
            );
        }
    }

    /** 这几个用例期间页面发出的每一个请求 */
    const wire: WireRequest[] = [];
    const capture = (request: Request): void => {
        wire.push({
            method: request.method(),
            url: request.url(),
            body: request.postData() ?? '',
            bytes: request.postDataBuffer(),
        });
    };
    const pathOf = (request: WireRequest): string => new URL(request.url).pathname;
    const calls = (from = 0): string[] =>
        wire
            .slice(from)
            .filter((request) => request.url.startsWith(`${ctx.origin()}/api/`))
            .map((request) => `${request.method} ${pathOf(request)}`);
    /** 从某个时刻起的请求里，地址和请求体都没有这些文字 */
    function expectAbsentFromWire(secrets: string[], from = 0): void {
        for (const request of wire.slice(from)) {
            const haystack = `${request.url}\n${decodeURIComponent(request.url)}\n${request.body}`;
            for (const secret of secrets) {
                expect(haystack.includes(secret), `${request.method} ${request.url} 里出现了 ${secret}`).toBe(false);
            }
        }
    }

    async function unlockWithPassword(): Promise<void> {
        await input('vault-password').fill(vaultFixture.password);
        await page().getByTestId('vault-unlock-submit').click();
        await expect(library()).toBeVisible({ timeout: 60_000 });
    }

    /** 需要再次验证的操作：会话刚验证过的话不会问。问了就答 */
    async function reauthIfAsked(then: Locator, timeout = 60_000): Promise<void> {
        const dialog = page().getByTestId('reauth-dialog');
        await expect(dialog.or(then).first()).toBeVisible({ timeout });
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(then).toBeVisible({ timeout });
    }

    /** 最外层里名字是 folder 的文件夹（导入之后有几个同名的），里面标题是 title 的笔记一共几篇。数完停在最外层 */
    async function countInFolders(folder: string, title: string): Promise<number> {
        await ctx.ui().root();
        const nodes = page().getByTestId('folder-node').filter({ hasText: folder });
        await expect(nodes.first()).toBeVisible();
        let total = 0;
        for (let index = 0; index < (await nodes.count()); index++) {
            await nodes.nth(index).click();
            await expect(page()).toHaveURL(/\/folders\/[0-9a-f-]{36}$/);
            await expect(page().getByTestId('note-list-heading')).toHaveText(folder);
            // 本地的元数据都在，列表立刻就是这个文件夹的
            total += await noteItems().filter({ hasText: title }).count();
            await ctx.ui().root();
        }
        return total;
    }

    /** 新建一篇富文本笔记（不依赖「新建笔记的默认类型」这个偏好当前是什么），填上标题和正文。 */
    async function createRichNote(title: string, body: string): Promise<string> {
        const before = page().url();
        await ctx.ui().root();
        await ctx.ui().createNote('rich');
        await expect.poll(() => page().url()).not.toBe(before);
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        await expect(richBody()).toBeVisible();
        await titleInput().fill(title);
        await richBody().click();
        await page().keyboard.type(body);
        return currentId();
    }

    async function uploadViaToolbar(name: string): Promise<void> {
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('tool-upload').click();
        await (await chooser).setFiles([{ name, mimeType: 'image/png', buffer: PNG }]);
    }

    /** 编辑器里那张图片真的显示出来了 */
    async function expectImageShown(src: RegExp): Promise<string> {
        const image = richBody().locator('img');
        await expect(image).toHaveAttribute('src', src);
        await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
        return (await image.getAttribute('src'))!;
    }

    /** 在页面里试着加载一个地址当图片，看加载得出来还是加载不出来 */
    const loadsAsImage = (url: string): Promise<boolean> =>
        page().evaluate(
            (address) =>
                new Promise<boolean>((resolve) => {
                    const probe = new Image();
                    probe.onload = () => resolve(true);
                    probe.onerror = () => resolve(false);
                    probe.src = address;
                }),
            url,
        );

    interface VaultStream {
        text: string;
        vault_notes: { id: string }[];
        vault_folders: { id: string }[];
        vault_attachments: { id: string; size: number; meta_enc: string }[];
        deleted: { type: string; id: string }[];
    }
    /** 服务端此刻存着的私密流，原样（密文）。 */
    async function vaultStream(): Promise<VaultStream> {
        const response = await page().request.get('/api/v1/sync/changes?scope=vault&cursor=0', { headers: apiHeaders });
        expect(response.status(), await response.text()).toBe(200);
        const text = await response.text();
        return { text, ...(JSON.parse(text) as Omit<VaultStream, 'text'>) };
    }

    const ids = { attachNote: '', attachment: '', movedIn: '' };
    /**
     * 加密导出的包（WebKit 上收不到下载时为 null），后面导入时再用；明文导出那个用例结束时私密笔记有几篇
     *（上着锁时读不到私密流，后面的用例拿它核对）
     */
    const exportedPackage: { encrypted: Buffer<ArrayBuffer> | null; vaultNotes: number } = {
        encrypted: null,
        vaultNotes: -1,
    };

    // ---------------------------------------------------------------- 私密附件

    test('私密附件：上传的是密文，请求里没有文件名；刷新、解锁之后还能显示；上锁之后解密出来的地址失效', async () => {
        ctx.context().on('request', capture);
        // 分块加解密在 Web Worker 里做（vault-file-worker.ts），上锁时结束
        const fileWorkers: { closed: boolean }[] = [];
        const onWorker = (worker: Worker) => {
            if (workerKindOf(worker.url()) !== 'vault-file-crypto.worker') return;
            const entry = { closed: false };
            fileWorkers.push(entry);
            worker.on('close', () => {
                entry.closed = true;
            });
        };
        page().on('worker', onWorker);
        await page().goto('/vault');
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();

        ids.attachNote = await createRichNote(ATTACH_TITLE, ATTACH_BODY);
        await uploadViaToolbar(ATTACH_FILE);
        // 刚传上去的图片：显示的是本机的 Blob URL，不是接口的地址
        const firstUrl = await expectImageShown(/^blob:/);
        await expect(page().getByTestId('uploading')).toHaveCount(0);
        await expectSaved();
        await ctx.screenshot('50-vault-attachment');
        expect(fileWorkers, '加密是在 Worker 里做的').toHaveLength(1);

        // 初始化上传时提交的：作用域是 vault，种类一律是 file，文件名和类型是空的，真正的值在密文里
        const init = wire.find((request) => request.method === 'POST' && pathOf(request) === '/api/v1/attachments');
        const initBody = JSON.parse(init!.body) as Record<string, unknown>;
        expect(initBody).toMatchObject({ scope: 'vault', kind: 'file', name: '', mime: 'application/octet-stream' });
        expect(initBody.sha256).toBeNull();
        expect(String(initBody.meta_enc).startsWith('U04B')).toBe(true);
        // 密文比原文件多一个认证标签
        expect(initBody.size).toBe(PNG.length + 16);
        ids.attachment = String(initBody.id);

        // 文件名、标题、正文都没有以明文出现在任何请求里；传上去的内容也不是原文件
        expectAbsentFromWire([ATTACH_FILE, ATTACH_FILE.replace('.png', ''), ATTACH_TITLE, ATTACH_BODY]);
        const sent = wire.find((request) => pathOf(request) === `/api/v1/attachments/${ids.attachment}/body`);
        expect(sent?.method).toBe('PUT');
        if (sent?.bytes) expect(sent.bytes.includes(PNG.subarray(0, 24))).toBe(false);

        // 服务端存着的就是密文：下载下来不是那张图，类型是 octet-stream
        const stored = await page().request.get(`/api/v1/files/${ids.attachment}`, { headers: apiHeaders });
        expect(stored.status()).toBe(200);
        expect(stored.headers()['content-type']).toBe('application/octet-stream');
        const cipher = await stored.body();
        expect(cipher.length).toBe(PNG.length + 16);
        expect(cipher.includes(PNG.subarray(0, 8))).toBe(false);
        // 它在私密流里，带着密文的元数据；不在普通区的附件列表里
        const stream = await vaultStream();
        expect(stream.vault_attachments.map((item) => item.id)).toContain(ids.attachment);
        expect(stream.text).not.toContain(ATTACH_FILE.replace('.png', ''));
        const normal = await (await page().request.get('/api/v1/attachments?limit=50', { headers: apiHeaders })).text();
        expect(normal).not.toContain(ids.attachment);

        // 刷新页面：钥匙没有了。解锁之后这张图片要下载密文、解密才能显示
        const beforeReload = wire.length;
        await page().reload();
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        await expect(page()).toHaveURL(`${ctx.origin()}/vault/notes/${ids.attachNote}`);
        await expect(titleInput()).toHaveValue(ATTACH_TITLE);
        const blobUrl = await expectImageShown(/^blob:/);
        expect(blobUrl).not.toBe(firstUrl);
        expect(calls(beforeReload)).toContain(`GET /api/v1/files/${ids.attachment}`);
        // 刷新之后解密又起了一个 Worker（刷新前的那个随页面没了）
        expect(fileWorkers, '解密是在 Worker 里做的').toHaveLength(2);
        expect(fileWorkers[1]!.closed).toBe(false);
        // 只是打开，没有改动
        await expectSaved();

        // 上锁：解密出来的地址失效
        expect(await loadsAsImage(blobUrl)).toBe(true);
        await ctx.ui().showList();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        // 下面这一次加载注定失败，浏览器会为它记一条控制台错误：只放过这一个地址
        expectDeadBlobUrl(blobUrl);
        expect(await loadsAsImage(blobUrl)).toBe(false);
        // 上锁时 Worker 也结束了，复制过去的密钥跟着没了
        await expect.poll(() => fileWorkers.every((entry) => entry.closed)).toBe(true);
        page().off('worker', onWorker);
    });

    test('私密笔记本里选中文件夹时，中间一栏同样先列子文件夹', async () => {
        await unlockWithPassword();
        const folder = page().getByTestId('folder-node').filter({ hasText: vaultFixture.folder });
        await ctx.ui().menu(folder, '新建子文件夹');
        await page().locator('[data-testid="folder-name"] input').fill(SUBFOLDER);
        await page().locator('[data-testid="folder-name"] input').press('Enter');
        // 桌面的树里能看到新的子文件夹；移动端的首页只列最外层的
        if (!ctx.isMobile())
            await expect(page().getByTestId('folder-node').filter({ hasText: SUBFOLDER })).toBeVisible();
        await folder.click();
        await expect(page().getByTestId('note-list-heading')).toHaveText(vaultFixture.folder);
        await expect(ctx.ui().subfolders()).toHaveText([SUBFOLDER]);
        await expect(noteItems().filter({ hasText: vaultFixture.title })).toHaveCount(1);
        const subfolderId = ctx.isMobile() ? 'folder-node' : 'subfolder-item';
        const rows = await page()
            .locator(`[data-testid="${subfolderId}"], [data-testid="note-item"]`)
            .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid')));
        expect(rows).toEqual([subfolderId, 'note-item']);
        // 子文件夹的名称同样没有以明文发出去
        expectAbsentFromWire([SUBFOLDER]);
    });

    // ---------------------------------------------------------------- 移入、移出

    test('移入私密笔记本：确认框写明明文还会留在哪里；普通区的笔记和附件随即没有了，私密笔记本里有，图片能显示；可以顺带删除全部备份', async () => {
        test.setTimeout(240_000);
        // 回到普通区。这是站内跳转，私密笔记本还解锁着
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();

        const normalId = await createRichNote(MOVE_TITLE, MOVE_BODY);
        await uploadViaToolbar(MOVE_FILE);
        const src = await expectImageShown(/^\/api\/v1\/files\/[0-9a-f-]{36}$/);
        const normalAttachment = src.split('/').pop()!;
        await expectSaved();
        // 给它建一个分享：移入之后应当被撤销
        const share = await page().request.post(`/api/v1/notes/${normalId}/shares`, {
            headers: headers(),
            data: { expires_in_hours: 24 },
        });
        expect(share.status(), await share.text()).toBe(200);
        // 做一份备份：里面有这篇笔记的明文
        const backup = await page().request.post('/api/v1/backups', { headers: headers() });
        expect(backup.status(), await backup.text()).toBe(200);
        const backups = async () =>
            (
                (await (await page().request.get('/api/v1/backups', { headers: apiHeaders })).json()) as {
                    backups: { status: string }[];
                }
            ).backups;
        await expect
            .poll(async () => (await backups()).map((item) => item.status), { timeout: 60_000 })
            .toEqual(['complete']);

        const before = wire.length;
        await ctx.ui().showList();
        await ctx.ui().menu(noteItems().filter({ hasText: MOVE_TITLE }), '移入私密笔记本');
        const dialog = page().getByTestId('zone-move-dialog');
        await expect(dialog).toBeVisible();
        // 威胁模型里要求的那句原话，以及分享会被撤销
        await expect(dialog).toContainText(
            '之前的明文还会留在备份里：Cloudflare 的历史备份最长 7 天，定期备份到轮换为止，导出的文件里一直都在。',
        );
        await expect(dialog).toContainText('这篇笔记的分享会被撤销');
        // 有备份，所以多一个勾选项
        const purgeBackups = page().getByTestId('zone-move-purge-backups');
        await expect(purgeBackups).toBeVisible();
        await purgeBackups.click();
        await ctx.screenshot('51-zone-move-in');
        await zoneMoveButton('confirm').click();
        // 删除全部备份要求最近再次验证过身份
        await reauthIfAsked(page().getByText('已移入私密笔记本；现有的备份已全部删除'), 120_000);
        await expect(dialog).toBeHidden();

        // 普通区里没有了：列表、笔记、它的附件、它的分享
        await expect(noteItems().filter({ hasText: MOVE_TITLE })).toHaveCount(0);
        expect((await page().request.get(`/api/v1/notes/${normalId}`, { headers: apiHeaders })).status()).toBe(404);
        expect((await page().request.get(`/api/v1/files/${normalAttachment}`, { headers: apiHeaders })).status()).toBe(
            404,
        );
        const shares = await (await page().request.get('/api/v1/shares', { headers: apiHeaders })).text();
        expect(shares).not.toContain(normalId);
        expect(await backups()).toEqual([]);
        // 清除原件用的是普通流的 note.purge，带着「安全清除」
        const purge = wire
            .slice(before)
            .filter((request) => pathOf(request) === '/api/v1/sync/push')
            .map((request) => JSON.parse(request.body) as { scope: string; mutations: Record<string, unknown>[] })
            .find((push) => push.mutations.some((mutation) => mutation.type === 'note.purge'));
        expect(purge).toMatchObject({ scope: 'normal', mutations: [{ id: normalId, secure: true }] });
        // 移动的过程里，明文没有再发出去过：新建那一步推送的是密文，附件传上去的也是密文
        expectAbsentFromWire([MOVE_TITLE, MOVE_BODY, MOVE_FILE.replace('.png', '')], before);
        expect(calls(before)).toContain('DELETE /api/v1/backups');

        // 私密笔记本里有，是一个新的 id；图片是解密出来的
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        // 移过来的笔记放在最外层
        await ctx.ui().root();
        const moved = noteItems().filter({ hasText: MOVE_TITLE });
        await expect(moved).toHaveCount(1);
        await moved.click();
        await expect(page()).toHaveURL(/\/vault\/notes\/[0-9a-f-]{36}$/);
        ids.movedIn = currentId();
        expect(ids.movedIn).not.toBe(normalId);
        await expect(titleInput()).toHaveValue(MOVE_TITLE);
        await expect(richBody()).toContainText(MOVE_BODY);
        await expectImageShown(/^blob:/);
        const stream = await vaultStream();
        expect(stream.vault_notes.map((note) => note.id)).toContain(ids.movedIn);
        expect(stream.text).not.toContain(MOVE_TITLE);
        await ctx.screenshot('52-zone-moved-in');
    });

    test('移出到普通区：要二次确认；私密笔记本里的那一份和它的密文附件随即没有了，普通区里是明文', async () => {
        test.setTimeout(180_000);
        const beforeStream = await vaultStream();
        const before = wire.length;
        await ctx.ui().showList();
        await ctx.ui().menu(noteItems().filter({ hasText: MOVE_TITLE }), '移出到普通区');
        const dialog = page().getByTestId('zone-move-dialog');
        await expect(dialog).toContainText('移出后服务端');
        // 取消就什么都不做
        await zoneMoveButton('cancel').click();
        await expect(dialog).toBeHidden();
        expect(calls(before).filter((call) => call.startsWith('POST'))).toEqual([]);

        await ctx.ui().menu(noteItems().filter({ hasText: MOVE_TITLE }), '移出到普通区');
        await ctx.screenshot('53-zone-move-out');
        await zoneMoveButton('confirm').click();
        await expect(page().getByText('已移出到普通区')).toBeVisible({ timeout: 120_000 });

        // 私密笔记本里没有了：列表里、私密流里，它的密文附件也立刻删掉了
        await expect(noteItems().filter({ hasText: MOVE_TITLE })).toHaveCount(0);
        const stream = await vaultStream();
        expect(stream.vault_notes.map((note) => note.id)).not.toContain(ids.movedIn);
        expect(stream.deleted).toContainEqual({ type: 'note', id: ids.movedIn });
        const gone = beforeStream.vault_attachments
            .map((item) => item.id)
            .filter((id) => !stream.vault_attachments.some((item) => item.id === id));
        expect(gone).toHaveLength(1);
        expect((await page().request.get(`/api/v1/files/${gone[0]}`, { headers: apiHeaders })).status()).toBe(404);
        // 别的私密附件不受影响
        expect(stream.vault_attachments.map((item) => item.id)).toContain(ids.attachment);
        const purge = wire
            .slice(before)
            .filter((request) => pathOf(request) === '/api/v1/sync/push')
            .map((request) => JSON.parse(request.body) as { scope: string; mutations: Record<string, unknown>[] })
            .find((push) => push.mutations.some((mutation) => mutation.type === 'note.purge'));
        expect(purge).toMatchObject({ scope: 'vault', mutations: [{ id: ids.movedIn, secure: true }] });

        // 普通区里有，服务端读得到明文；图片是接口的地址
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        const back = noteItems().filter({ hasText: MOVE_TITLE });
        await expect(back).toHaveCount(1);
        await back.click();
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        const normalId = currentId();
        expect(normalId).not.toBe(ids.movedIn);
        await expect(richBody()).toContainText(MOVE_BODY);
        await expectImageShown(/^\/api\/v1\/files\/[0-9a-f-]{36}$/);
        // 普通区的编辑页上没有私密笔记本的标识
        await expect(page().getByTestId('vault-editor-badge')).toHaveCount(0);
        const detail = (await (
            await page().request.get(`/api/v1/notes/${normalId}`, { headers: apiHeaders })
        ).json()) as {
            note: { title: string };
            markdown: string;
        };
        expect(detail.note.title).toBe(MOVE_TITLE);
        expect(detail.markdown).toContain(MOVE_BODY);
        // 附件的文件名也还原了
        const attachments = await (
            await page().request.get('/api/v1/attachments?limit=50', { headers: apiHeaders })
        ).text();
        expect(attachments).toContain(MOVE_FILE);
    });

    test('移入私密笔记本要先解锁：没解锁时提示先去解锁，不打开确认框', async ({ browser }) => {
        // 另开一个上下文：同一个登录状态，但这个标签页没有进过私密笔记本
        const other = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const otherPage = await other.newPage();
            await otherPage.goto('/');
            await expect(otherPage.getByTestId('home-page')).toBeVisible();
            await ctx
                .ui(otherPage)
                .menu(otherPage.getByTestId('note-item').filter({ hasText: MOVE_TITLE }), '移入私密笔记本');
            await expect(otherPage.getByText('要先创建私密笔记本，并在这个标签页里解锁')).toBeVisible();
            await expect(otherPage.getByTestId('zone-move-dialog')).toHaveCount(0);
            await otherPage.getByRole('button', { name: '去私密笔记本', exact: true }).click();
            await expect(otherPage).toHaveURL(`${ctx.origin()}/vault`);
            await expect(otherPage.getByTestId('vault-unlock')).toBeVisible();
        } finally {
            await other.close();
        }
    });

    test('移动中途断网：记录留在本机、里面没有明文；刷新页面、解锁私密笔记本之后问要不要接着做，继续之后移完（D44）；选了删除全部备份的，中断时不删、接着做完时再删', async () => {
        test.setTimeout(180_000);
        // 普通区里一个文件夹、两篇笔记（直接调接口建）
        const folderId = randomUUID();
        const noteIds = [randomUUID(), randomUUID()];
        const folderName = `移到一半的文件夹${random()}`;
        const titles = [`中断前移过去的${random()}`, `中断后接着移的${random()}`];
        const create = await page().request.post('/api/v1/sync/push', {
            headers: headers(),
            data: {
                scope: 'normal',
                mutations: [
                    { mutation_id: randomUUID(), type: 'folder.put', id: folderId, name: folderName, sort_key: 'zz' },
                    ...noteIds.map((id, index) => ({
                        mutation_id: randomUUID(),
                        type: 'note.create',
                        id,
                        folder_id: folderId,
                        title: titles[index],
                        format: 'markdown',
                        markdown: `正文${index}`,
                        excerpt: `正文${index}`,
                        schema_version: 0,
                        pinned: false,
                    })),
                ],
            },
        });
        expect(create.status(), await create.text()).toBe(200);
        // 做一份备份：里面有这两篇的明文。移入时勾上「同时删除现有的全部备份」（2026-12-08 安全自查：原来中断后这个选择就丢了）
        const backup = await page().request.post('/api/v1/backups', { headers: headers() });
        expect(backup.status(), await backup.text()).toBe(200);
        const backupStatuses = async () =>
            (
                (await (await page().request.get('/api/v1/backups', { headers: apiHeaders })).json()) as {
                    backups: { status: string }[];
                }
            ).backups.map((item) => item.status);
        await expect.poll(backupStatuses, { timeout: 60_000 }).toEqual(['complete']);
        // 刷新之后私密笔记本上着锁：先去解锁，再回到普通区（站内跳转，保持解锁）
        await page().goto('/vault');
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        const folderNode = page().getByTestId('folder-node').filter({ hasText: folderName });
        await expect(folderNode).toBeVisible();

        // 第二篇往私密流里新建时断网
        let vaultCreates = 0;
        await page().route('**/api/v1/sync/push', async (route) => {
            const body = route.request().postDataJSON() as { scope: string; mutations: { type: string }[] };
            if (body.scope === 'vault' && body.mutations.some((mutation) => mutation.type === 'note.create')) {
                vaultCreates++;
                if (vaultCreates === 2) return route.abort('internetdisconnected');
            }
            return route.continue();
        });
        await ctx.ui().menu(folderNode, '移入私密笔记本');
        const dialog = page().getByTestId('zone-move-dialog');
        await page().getByTestId('zone-move-purge-backups').click();
        await zoneMoveButton('confirm').click();
        await expect(dialog).toHaveAttribute('data-phase', 'done', { timeout: 120_000 });
        await expect(dialog).toContainText('移动中断了');
        // 写明原来的明文和分享链接还在普通区、备份还没删
        await expect(dialog).toContainText('原来的那份（含分享链接）还在普通区');
        await expect(dialog).toContainText('还没有删，接着做完时再删');
        expect(await backupStatuses()).toEqual(['complete']);
        await page().unroute('**/api/v1/sync/push');
        // 结果框的「知道了」：桌面是自己的按钮，移动端是 Vant 对话框的确认按钮
        await (ctx.isMobile() ? zoneMoveButton('confirm') : page().getByTestId('zone-move-close')).click();
        await expect(dialog).toBeHidden();

        // 本机的记录：只有 id 和做到了哪一步，没有文件夹的名称、笔记的标题和正文
        const job = await page().evaluate(
            () =>
                new Promise<string>((resolve, reject) => {
                    const open = indexedDB.open('securenote-zone-move');
                    open.onerror = () => reject(open.error);
                    open.onsuccess = () => {
                        const read = open.result.transaction('jobs').objectStore('jobs').get('current');
                        read.onsuccess = () => resolve(JSON.stringify(read.result ?? null));
                        read.onerror = () => reject(read.error);
                    };
                }),
        );
        expect(job).toContain(folderId);
        for (const id of noteIds) expect(job).toContain(id);
        for (const secret of [folderName, ...titles, '正文0', '正文1']) expect(job).not.toContain(secret);
        // 第一篇已经移过去了，第二篇还在普通区
        expect((await page().request.get(`/api/v1/notes/${noteIds[0]}`, { headers: apiHeaders })).status()).toBe(404);
        expect((await page().request.get(`/api/v1/notes/${noteIds[1]}`, { headers: apiHeaders })).status()).toBe(200);

        // 关掉页面再打开：解锁私密笔记本之后问要不要接着做
        await page().reload();
        await ctx.ui().openVault();
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        await expect(dialog).toHaveAttribute('data-phase', 'resume');
        await expect(dialog).toContainText(`上次把文件夹「${folderName}」移入私密笔记本时中断了。还剩 1 篇没处理。`);
        await expect(dialog).toContainText('做完之后会删除现有的全部备份');
        await expect(dialog).toContainText('放弃后不再提示');
        await ctx.screenshot('53b-zone-move-resume');
        await zoneMoveButton('confirm').click();
        // 做完了才删备份（要求最近再次验证过身份）
        await reauthIfAsked(page().getByText('已把 2 篇笔记移入私密笔记本；现有的备份已全部删除'), 120_000);
        await expect(dialog).toBeHidden();
        expect(await backupStatuses()).toEqual([]);

        // 普通区里都没有了，私密笔记本里两篇都在那个文件夹里；记录删掉了
        expect((await page().request.get(`/api/v1/notes/${noteIds[1]}`, { headers: apiHeaders })).status()).toBe(404);
        const folders = (await (await page().request.get('/api/v1/folders', { headers: apiHeaders })).json()) as {
            items: { id: string }[];
        };
        expect(folders.items.map((item) => item.id)).not.toContain(folderId);
        for (const title of titles) expect(await countInFolders(folderName, title)).toBe(1);
        const stream = await vaultStream();
        expect(stream.text).not.toContain(folderName);
        const cleared = await page().evaluate(
            () =>
                new Promise<boolean>((resolve) => {
                    const open = indexedDB.open('securenote-zone-move');
                    open.onsuccess = () => {
                        const read = open.result.transaction('jobs').objectStore('jobs').get('current');
                        read.onsuccess = () => resolve(read.result === undefined);
                    };
                }),
        );
        expect(cleared).toBe(true);
    });

    test('移动整个文件夹：带子文件夹的文件夹移入私密笔记本，有一个附件取不到时结果里说明、正文里是占位；再整个移出到普通区，层级不变（取不到的那个附件，404 是伪造的）', async () => {
        test.setTimeout(240_000);
        const folderName = `整个搬走的文件夹${random()}`;
        const subName = `里面的子文件夹${random()}`;
        const keptTitle = `子文件夹里带图的${random()}`;
        const lostTitle = `图取不到的${random()}`;
        // 普通区里两篇带图的笔记（先建在最外层，再挪进文件夹）
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        const keptId = await createRichNote(keptTitle, '这张图会带过去');
        await uploadViaToolbar(`带过去的图${random()}.png`);
        await expectImageShown(/^\/api\/v1\/files\/[0-9a-f-]{36}$/);
        await expectSaved();
        const lostId = await createRichNote(lostTitle, '这张图取不到');
        await uploadViaToolbar(`取不到的图${random()}.png`);
        const lostAttachment = (await expectImageShown(/^\/api\/v1\/files\/[0-9a-f-]{36}$/)).split('/').pop()!;
        await expectSaved();
        // 文件夹、它的子文件夹；带过去的那篇放进子文件夹，取不到的那篇放在外层
        const folderId = randomUUID();
        const subId = randomUUID();
        const arrange = await page().request.post('/api/v1/sync/push', {
            headers: headers(),
            data: {
                scope: 'normal',
                mutations: [
                    { mutation_id: randomUUID(), type: 'folder.put', id: folderId, name: folderName, sort_key: 'zy' },
                    {
                        mutation_id: randomUUID(),
                        type: 'folder.put',
                        id: subId,
                        name: subName,
                        parent_id: folderId,
                        sort_key: 'a',
                    },
                    { mutation_id: randomUUID(), type: 'note.put_meta', id: keptId, folder_id: subId },
                    { mutation_id: randomUUID(), type: 'note.put_meta', id: lostId, folder_id: folderId },
                ],
            },
        });
        expect(arrange.status(), await arrange.text()).toBe(200);
        // 重新载入（私密笔记本随之上锁）：先去解锁，再回到普通区
        await page().goto('/vault');
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        const beforeStream = await vaultStream();

        // 取不到的那个附件：读它的记录、下载它都是 404，和文件已经不在了一样
        const missing = (url: URL) => url.pathname.includes(lostAttachment);
        expectFakedNotFound(`/api/v1/attachments/${lostAttachment}/upload`);
        expectFakedNotFound(`/api/v1/files/${lostAttachment}`);
        await page().route(missing, (route) =>
            route.request().method() === 'GET'
                ? route.fulfill({
                      status: 404,
                      contentType: 'application/json',
                      body: JSON.stringify({ error: { code: 'not_found', message: 'Attachment not found' } }),
                  })
                : route.continue(),
        );
        const dialog = page().getByTestId('zone-move-dialog');
        try {
            await ctx.ui().menu(page().getByTestId('folder-node').filter({ hasText: folderName }), '移入私密笔记本');
            await expect(dialog).toContainText(`文件夹「${folderName}」`);
            await zoneMoveButton('confirm').click();
            // 有没带过去的附件：结果留在对话框里，要用户看过
            await expect(dialog).toHaveAttribute('data-phase', 'done', { timeout: 120_000 });
            await expect(dialog).toContainText('已把 2 篇笔记移入私密笔记本');
            await expect(dialog).toContainText('有 1 个附件没带过去，在正文里显示为占位。');
            await ctx.screenshot('53c-zone-move-lost-attachment');
        } finally {
            await page().unroute(missing);
        }
        await (ctx.isMobile() ? zoneMoveButton('confirm') : page().getByTestId('zone-move-close')).click();
        await expect(dialog).toBeHidden();

        // 普通区里文件夹、子文件夹、两篇笔记都没有了
        const normalFolders = async () =>
            (
                (await (await page().request.get('/api/v1/folders', { headers: apiHeaders })).json()) as {
                    items: { id: string; name: string; parent_id: string | null }[];
                }
            ).items;
        expect((await normalFolders()).map((item) => item.id)).not.toEqual(expect.arrayContaining([folderId]));
        expect((await normalFolders()).map((item) => item.id)).not.toEqual(expect.arrayContaining([subId]));
        for (const id of [keptId, lostId])
            expect((await page().request.get(`/api/v1/notes/${id}`, { headers: apiHeaders })).status()).toBe(404);
        // 私密笔记本里多了两个文件夹、两篇笔记、一个附件（取不到的那个没有）
        const inStream = await vaultStream();
        expect(inStream.vault_folders.length).toBe(beforeStream.vault_folders.length + 2);
        expect(inStream.vault_notes.length).toBe(beforeStream.vault_notes.length + 2);
        expect(inStream.vault_attachments.length).toBe(beforeStream.vault_attachments.length + 1);
        expect(inStream.text).not.toContain(folderName);

        // 私密笔记本里：文件夹下先是子文件夹，再是取不到图的那篇，图的位置是占位；子文件夹里那篇的图解密出来了
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await ctx.ui().root();
        const vaultFolder = page().getByTestId('folder-node').filter({ hasText: folderName });
        await vaultFolder.click();
        await expect(page().getByTestId('note-list-heading')).toHaveText(folderName);
        await expect(ctx.ui().subfolders()).toHaveText([subName]);
        await noteItems().filter({ hasText: lostTitle }).click();
        await expect(richBody()).toContainText('这张图取不到');
        // 私密笔记本里没有这个附件：图的位置是加载失败的占位
        await expect(richBody()).toContainText('附件加载失败');
        await expect(richBody().locator('img')).toHaveCount(0);
        await ctx.ui().showList();
        // 这一篇在子文件夹里
        await ctx.ui().subfolders().filter({ hasText: subName }).click();
        await noteItems().filter({ hasText: keptTitle }).click();
        await expect(richBody()).toContainText('这张图会带过去');
        await expectImageShown(/^blob:/);

        // 再整个移出到普通区。那篇正文里还留着取不到的图，这次同样带不过去，结果里照样说明
        await ctx.ui().showList();
        await ctx.ui().root();
        await ctx.ui().menu(page().getByTestId('folder-node').filter({ hasText: folderName }), '移出到普通区');
        await expect(dialog).toContainText(`文件夹「${folderName}」里的全部内容会解密`);
        await zoneMoveButton('confirm').click();
        await expect(dialog).toHaveAttribute('data-phase', 'done', { timeout: 120_000 });
        await expect(dialog).toContainText('已把 2 篇笔记移出到普通区');
        await expect(dialog).toContainText('有 1 个附件没带过去');
        await (ctx.isMobile() ? zoneMoveButton('confirm') : page().getByTestId('zone-move-close')).click();
        await expect(dialog).toBeHidden();
        const outStream = await vaultStream();
        expect(outStream.vault_folders.length).toBe(beforeStream.vault_folders.length);
        expect(outStream.vault_notes.length).toBe(beforeStream.vault_notes.length);
        expect(outStream.vault_attachments.length).toBe(beforeStream.vault_attachments.length);

        // 普通区：外层是那个文件夹，子文件夹在它下面，两篇笔记各在原来的文件夹里；图跟着回来了
        const after = await normalFolders();
        const outer = after.find((item) => item.name === folderName);
        const inner = after.find((item) => item.name === subName);
        expect(outer?.parent_id ?? null).toBeNull();
        expect(inner?.parent_id).toBe(outer?.id);
        const normal = (await (
            await page().request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
        ).json()) as { notes: { id: string; title: string; folder_id: string | null; attachment_ids?: string[] }[] };
        const byTitle = (title: string) => normal.notes.find((note) => note.title === title);
        expect(byTitle(keptTitle)?.folder_id).toBe(inner?.id);
        expect(byTitle(lostTitle)?.folder_id).toBe(outer?.id);
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        await page().getByTestId('folder-node').filter({ hasText: folderName }).click();
        await expect(ctx.ui().subfolders()).toHaveText([subName]);
        // 这一篇在子文件夹里
        await ctx.ui().subfolders().filter({ hasText: subName }).click();
        await noteItems().filter({ hasText: keptTitle }).click();
        await expectImageShown(/^\/api\/v1\/files\/[0-9a-f-]{36}$/);
        // 图取不到的那篇彻底删掉：正文里引用着不存在的附件，留着的话后面的导出再导入会多出一行「没有导入」
        const lostNow = byTitle(lostTitle)!.id;
        const purge = await page().request.post('/api/v1/sync/push', {
            headers: headers(),
            data: {
                scope: 'normal',
                mutations: [
                    { mutation_id: randomUUID(), type: 'note.delete', id: lostNow },
                    { mutation_id: randomUUID(), type: 'note.purge', id: lostNow },
                ],
            },
        });
        expect(purge.status(), await purge.text()).toBe(200);
        expect((await page().request.get(`/api/v1/notes/${lostNow}`, { headers: apiHeaders })).status()).toBe(404);

        // 回到私密笔记本，和前一个用例结束时一样（解锁着）
        await ctx.ui().showList();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
    });

    // ---------------------------------------------------------------- 用 Passkey 解锁

    test('Passkey：登记之后用于解锁私密笔记本；上锁后用它解锁，不输入二级密码；PRF 的输出不发给服务端', async () => {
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
        // 记下认证器每一次给出的 PRF 输出，最后确认它们没有出现在任何请求里
        await page().evaluate(() => {
            const state = window as unknown as { __e2ePrf: string[] };
            state.__e2ePrf = [];
            const original = navigator.credentials.get.bind(navigator.credentials);
            navigator.credentials.get = async (options) => {
                const credential = await original(options);
                const results = (credential as PublicKeyCredential | null)?.getClientExtensionResults() as
                    { prf?: { results?: { first?: ArrayBuffer | ArrayBufferView } } } | undefined;
                const first = results?.prf?.results?.first;
                if (first) {
                    const bytes =
                        first instanceof ArrayBuffer
                            ? new Uint8Array(first)
                            : new Uint8Array(first.buffer, first.byteOffset, first.byteLength);
                    state.__e2ePrf.push(Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''));
                }
                return credential;
            };
        });
        const prfOutputs = () => page().evaluate(() => (window as unknown as { __e2ePrf: string[] }).__e2ePrf);

        // 去设置里登记一个 Passkey。私密笔记本在这个标签页里还解锁着
        const before = wire.length;
        await ctx.ui().showList();
        await ctx.ui().tab('settings');
        await ctx.ui().securityPart('Passkey');
        await expect(page().getByTestId('settings-passkeys')).toBeVisible();
        await expect(page().getByTestId('passkeys-empty')).toBeVisible();
        await page().getByTestId('passkey-add').click();
        await page().locator('[data-testid="passkey-name-input"] input').fill('能解锁的认证器');
        await page().getByRole('button', { name: '继续', exact: true }).click();
        const item = page().getByTestId('passkey-item');
        await reauthIfAsked(item);
        await expect(page().getByTestId('passkey-ability')).toHaveText('可登录、可解锁私密笔记本');

        // 用于解锁私密笔记本：认证器再确认一次，建立密钥槽
        await page().getByTestId('passkey-use-for-vault').click();
        await expect(page().getByText('以后可以用这个 Passkey 解锁私密笔记本了')).toBeVisible();
        await expect(page().getByTestId('passkey-ability')).toHaveText('已用于解锁私密笔记本');
        await expect(page().getByTestId('passkey-use-for-vault')).toHaveCount(0);
        await ctx.screenshot('54-passkey-for-vault');
        const slot = wire.find((request) => request.method === 'POST' && pathOf(request) === '/api/v1/vault/keyslots');
        expect(Object.keys(JSON.parse(slot!.body) as object).sort()).toEqual(
            ['id', 'passkey_id', 'prf_salt', 'wrapped_vk'].sort(),
        );
        // 那一次断言没有发给服务端：没有登录，也没有再次验证
        expect(calls(before).filter((call) => /\/auth\/passkey\/(verify|reauth)$/.test(call))).toEqual([]);
        expect((await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()).passkey_unlock).toBe(
            true,
        );

        // 回到私密笔记本，上锁
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await expect
            .poll(
                async () =>
                    (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()).unlocked,
            )
            .toBe(false);

        // 用 Passkey 解锁：不输入二级密码，不派生密钥
        const beforeUnlock = wire.length;
        const workers: string[] = [];
        page().on('worker', (worker) => workers.push(worker.url()));
        await expect(page().getByTestId('vault-unlock-passkey')).toBeVisible();
        await ctx.screenshot('55-vault-unlock-passkey');
        await page().getByTestId('vault-unlock-passkey').click();
        await expect(library()).toBeVisible({ timeout: 60_000 });
        await expect(input('vault-password')).toHaveCount(0);
        const unlockCalls = calls(beforeUnlock);
        expect(unlockCalls).toContain('POST /api/v1/vault/unlock/passkey/options');
        expect(unlockCalls).toContain('POST /api/v1/vault/unlock/passkey');
        expect(unlockCalls).not.toContain('POST /api/v1/vault/unlock');
        expect(workers.filter((url) => workerKindOf(url) === 'kdf.worker')).toEqual([]);
        // 内容还在
        expect(await countInFolders(vaultFixture.folder, vaultFixture.title)).toBe(1);
        await expect(noteItems().filter({ hasText: ATTACH_TITLE })).toHaveCount(1);
        await noteItems().filter({ hasText: ATTACH_TITLE }).click();
        await expect(richBody()).toContainText(ATTACH_BODY);
        await expectImageShown(/^blob:/);

        // 两次断言（建立密钥槽、解锁）给出的是同一段 PRF 输出；它没有出现在任何请求里
        const outputs = await prfOutputs();
        expect(outputs).toHaveLength(2);
        expect(outputs[0]).toMatch(/^[0-9a-f]{64}$/);
        expect(outputs[1]).toBe(outputs[0]);
        const output = Buffer.from(outputs[0]!, 'hex');
        expectAbsentFromWire(
            [
                outputs[0]!,
                output.toString('base64'),
                output.toString('base64url'),
                output.toString('base64').replace(/=+$/, ''),
            ],
            before,
        );
        // 发给服务端的断言里没有扩展的结果
        const assertion = wire.find((request) => pathOf(request) === '/api/v1/vault/unlock/passkey');
        expect(assertion!.body).not.toContain('"results"');
        expect(
            (JSON.parse(assertion!.body) as { response: { clientExtensionResults: unknown } }).response,
        ).toMatchObject({ clientExtensionResults: {} });

        await client.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
        await client.detach();
    });

    test('Passkey 登记时说支持 PRF、用于解锁时却给不出：提示只能用来登录，改标成「仅可登录」，不建立密钥槽', async () => {
        test.skip(onWebKit(page()), '虚拟认证器要用 Chromium 的 CDP，WebKit 上没有');
        const client = await ctx.context().newCDPSession(page());
        await client.send('WebAuthn.enable');
        // 登记时认证器声明支持 PRF（hasPrf），之后的断言里把 PRF 的结果拿掉：扮演说支持、实际给不出的认证器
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
        await page().evaluate(() => {
            const state = window as unknown as { __e2eGet?: CredentialsContainer['get'] };
            state.__e2eGet = navigator.credentials.get.bind(navigator.credentials);
            const original = state.__e2eGet;
            navigator.credentials.get = async (options) => {
                const credential = await original(options);
                if (credential && 'getClientExtensionResults' in credential) {
                    const results = (credential as PublicKeyCredential).getClientExtensionResults() as Record<
                        string,
                        unknown
                    >;
                    delete results.prf;
                    Object.defineProperty(credential, 'getClientExtensionResults', { value: () => results });
                }
                return credential;
            };
        });
        try {
            const name = `给不出 PRF 的认证器${random()}`;
            const before = wire.length;
            await ctx.ui().showList();
            await ctx.ui().tab('settings');
            await ctx.ui().securityPart('Passkey');
            await page().getByTestId('passkey-add').click();
            await page().locator('[data-testid="passkey-name-input"] input').fill(name);
            await page().getByRole('button', { name: '继续', exact: true }).click();
            const item = page().getByTestId('passkey-item').filter({ hasText: name });
            await reauthIfAsked(item);
            await expect(item.getByTestId('passkey-ability')).toHaveText('可登录、可解锁私密笔记本');

            await item.getByTestId('passkey-use-for-vault').click();
            await expect(page().getByText('这个 Passkey 不支持解锁私密笔记本，只能用来登录。')).toBeVisible();
            await expect(item.getByTestId('passkey-ability')).toHaveText('仅可登录');
            await expect(item.getByTestId('passkey-use-for-vault')).toHaveCount(0);
            await ctx.screenshot('55b-passkey-login-only');
            // 服务端记下了它不支持，没有为它建立密钥槽
            const passkeys = (await (await page().request.get('/api/v1/passkeys', { headers: apiHeaders })).json()) as {
                items: { name: string; prf_capable: boolean; has_keyslot: boolean }[];
            };
            expect(passkeys.items.find((passkey) => passkey.name === name)).toMatchObject({
                prf_capable: false,
                has_keyslot: false,
            });
            expect(calls(before).filter((call) => call === 'POST /api/v1/vault/keyslots')).toEqual([]);
            await ctx.ui().leaveSettings();
            await ctx.ui().openVault();
            await expect(library()).toBeVisible();
        } finally {
            await page().evaluate(() => {
                const state = window as unknown as { __e2eGet?: CredentialsContainer['get'] };
                if (state.__e2eGet) navigator.credentials.get = state.__e2eGet;
            });
            await client.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
            await client.detach();
        }
    });

    // ---------------------------------------------------------------- 导出与导入

    test('加密导出：包里没有私密笔记的明文；导入回来要输入导出时的二级密码，私密笔记本里多出一份', async () => {
        test.setTimeout(300_000);
        const beforeStream = await vaultStream();

        // 私密笔记本解锁着：导出里多一组选项，默认是加密导出
        await ctx.ui().showList();
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('导出与导入');
        await expect(page().getByTestId('settings-transfer')).toBeVisible();
        await expect(page().getByTestId('export-vault')).toBeVisible();
        await expectRadio('export-vault-encrypted', 'checked');
        await expect(page().getByTestId('export-vault-hint')).toContainText('密文和密钥槽原样写进包里');
        // 这里只看私密笔记本的那一部分：不带附件的文件，包小一些
        await page().getByTestId('export-attachments').click();
        await ctx.screenshot('56-transfer-vault');

        const before = wire.length;
        const download = page().waitForEvent('download', { timeout: 120_000 });
        await page().getByTestId('export-start').click();
        // 加密导出要带走密钥槽：这个接口要求最近再次验证过身份
        await reauthIfAsked(page().getByTestId('export-summary'), 120_000);
        const file = await download;
        await expect(page().getByTestId('export-summary')).toContainText(
            `私密笔记本：${beforeStream.vault_notes.length} 篇笔记（加密）`,
        );
        expect(calls(before)).toContain('GET /api/v1/vault/keyslots');

        const bytes = readFileSync((await file.path())!);
        exportedPackage.encrypted = bytes;
        const reader = await ZipReader.open(new Blob([bytes]));
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as { vault: string };
        expect(manifest.vault).toBe('encrypted');
        const keys = JSON.parse(await reader.text(reader.find('vault/vault.json')!)) as {
            keyslots: { kind: string }[];
        };
        expect(keys.keyslots.map((slot) => slot.kind).sort()).toEqual(['password', 'recovery']);
        expect(reader.entries.filter((entry) => /^vault\/notes\/.+\.json$/.test(entry.path))).toHaveLength(
            beforeStream.vault_notes.length,
        );
        // 包里找不到私密笔记本里任何一处明文：文件夹名、标题、正文、附件的文件名、二级密码
        for (const secret of [
            vaultFixture.folder,
            vaultFixture.title,
            vaultFixture.body,
            vaultFixture.password,
            SUBFOLDER,
            ATTACH_TITLE,
            ATTACH_BODY,
            ATTACH_FILE.replace('.png', ''),
        ]) {
            expect(bytes.includes(Buffer.from(secret, 'utf8')), secret).toBe(false);
        }
        // 普通区的内容是明文，照常在包里
        expect(bytes.includes(Buffer.from(MOVE_TITLE, 'utf8'))).toBe(true);

        // 导入这个包：普通区的导完之后，要输入导出时的二级密码
        const beforeImport = wire.length;
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('import-zip').click();
        await (await chooser).setFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: bytes });
        const secret = page().getByTestId('import-vault-secret');
        await expect(secret).toBeVisible({ timeout: 180_000 });
        // 不对的密码：提示重输
        await input('import-vault-password').fill('不是导出时的二级密码');
        await page().getByRole('button', { name: '解开并导入', exact: true }).click();
        await expect(secret).toContainText('二级密码或恢复密钥不正确', { timeout: 60_000 });
        await ctx.screenshot('57-import-vault-secret');
        await input('import-vault-password').fill(vaultFixture.password);
        await page().getByRole('button', { name: '解开并导入', exact: true }).click();

        const result = page().getByTestId('import-result');
        await expect(result).toBeVisible({ timeout: 180_000 });
        // 私密部分的数量单独列出来。包里没有附件的文件，引用它的那篇笔记照常导入，附件被跳过
        const lines = await page().getByTestId('import-result-line').allInnerTexts();
        const vaultLine = lines.find((line) => line.startsWith('私密笔记本：已导入'))!;
        expect(vaultLine).toBe(
            `私密笔记本：已导入 ${beforeStream.vault_notes.length} 篇笔记、${beforeStream.vault_folders.length} 个文件夹、0 个附件`,
        );
        expect(lines).toContain('私密笔记本里有 1 个附件没有导入');
        await ctx.screenshot('58-import-vault-result');
        await page().getByTestId('import-result-close').click();

        // 私密流里多出了一份，仍然只有密文；二级密码和明文都没有发出去过
        const afterStream = await vaultStream();
        expect(afterStream.vault_notes.length).toBe(beforeStream.vault_notes.length * 2);
        for (const plain of [vaultFixture.title, vaultFixture.body, ATTACH_TITLE]) {
            expect(afterStream.text).not.toContain(plain);
        }
        expectAbsentFromWire(
            [
                vaultFixture.password,
                vaultFixture.title,
                vaultFixture.body,
                vaultFixture.folder,
                ATTACH_TITLE,
                ATTACH_BODY,
            ],
            beforeImport,
        );

        // 私密笔记本里看得到两份
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        expect(await countInFolders(vaultFixture.folder, vaultFixture.title)).toBe(2);
        await expect(noteItems().filter({ hasText: ATTACH_TITLE })).toHaveCount(2);
        await expect(page().getByTestId('folder-node').filter({ hasText: vaultFixture.folder })).toHaveCount(2);

        // 上锁、回到普通区，免得影响后面的检查
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
    });

    test('明文导出：要二次确认；包里私密笔记本的那一部分是明文，布局和普通区一样；导入回来不用输入二级密码，私密笔记本里多出一份，服务端仍然只有密文', async () => {
        test.skip(
            onWebKit(page()),
            'WebKit 上 Playwright 收不到 Blob 的下载，拿不到导出的文件（见 support.ts 的 downloadVia）',
        );
        test.setTimeout(300_000);
        await ctx.ui().openVault();
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        const beforeStream = await vaultStream();
        await ctx.ui().showList();
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('导出与导入');
        await page().getByTestId('export-vault-plain').click();
        await expectRadio('export-vault-plain', 'checked');
        await expect(page().getByTestId('export-vault-hint')).toContainText('拿到这个文件的人都能读到内容');
        await page().getByTestId('export-attachments').click();

        // 二次确认：取消就不导出
        const confirmText = '私密笔记本的内容会以明文写进导出文件，拿到文件的人都能读到。确定导出吗？';
        await page().getByTestId('export-start').click();
        await expect(page().getByText(confirmText)).toBeVisible();
        await ctx.screenshot('58b-export-plain-confirm');
        await page().getByRole('button', { name: '取消', exact: true }).last().click();
        await expect(page().getByText(confirmText)).toBeHidden();
        await expect(page().getByTestId('export-summary')).toHaveCount(0);

        // 确认之后导出。明文导出不带密钥槽，不用再次验证
        const before = wire.length;
        const download = page().waitForEvent('download', { timeout: 120_000 });
        await page().getByTestId('export-start').click();
        await page().getByRole('button', { name: '明文导出', exact: true }).last().click();
        const bytes = readFileSync((await (await download).path())!);
        await expect(page().getByTestId('export-summary')).toContainText(
            `私密笔记本：${beforeStream.vault_notes.length} 篇笔记（明文）`,
        );
        expect(calls(before)).not.toContain('GET /api/v1/vault/keyslots');
        const reader = await ZipReader.open(new Blob([bytes]));
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as { vault: string };
        expect(manifest.vault).toBe('plain');
        expect(reader.find('vault/vault.json')).toBeFalsy();
        expect(reader.find('vault/folders.json')).toBeTruthy();
        const vaultNotes = reader.entries.filter((entry) => /^vault\/notes\/[^/]+\.json$/.test(entry.path));
        expect(vaultNotes).toHaveLength(beforeStream.vault_notes.length);
        const texts = await Promise.all(vaultNotes.map((entry) => reader.text(entry)));
        expect(texts.some((text) => text.includes(vaultFixture.title) && text.includes(vaultFixture.body))).toBe(true);
        expect(await reader.text(reader.find('vault/folders.json')!)).toContain(vaultFixture.folder);

        // 导回来：包里的私密部分是明文，不问二级密码；写进去时用现在的密钥重新加密
        const beforeImport = wire.length;
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('import-zip').click();
        await (await chooser).setFiles({ name: 'export-plain.zip', mimeType: 'application/zip', buffer: bytes });
        const result = page().getByTestId('import-result');
        await expect(result).toBeVisible({ timeout: 180_000 });
        await expect(page().getByTestId('import-vault-secret')).toHaveCount(0);
        const lines = await page().getByTestId('import-result-line').allInnerTexts();
        expect(lines).toContain(
            `私密笔记本：已导入 ${beforeStream.vault_notes.length} 篇笔记、${beforeStream.vault_folders.length} 个文件夹、0 个附件`,
        );
        await page().getByTestId('import-result-close').click();
        const afterStream = await vaultStream();
        expect(afterStream.vault_notes.length).toBe(beforeStream.vault_notes.length * 2);
        exportedPackage.vaultNotes = afterStream.vault_notes.length;
        for (const plain of [vaultFixture.title, vaultFixture.body, vaultFixture.folder, ATTACH_TITLE]) {
            expect(afterStream.text).not.toContain(plain);
        }
        expectAbsentFromWire(
            [vaultFixture.title, vaultFixture.body, vaultFixture.folder, ATTACH_TITLE, ATTACH_BODY],
            beforeImport,
        );

        // 私密笔记本里那篇笔记的份数翻倍
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        const copies = await countInFolders(vaultFixture.folder, vaultFixture.title);
        expect(copies).toBeGreaterThanOrEqual(4);
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
    });

    test('包里有私密笔记本、这个标签页没解锁时，导入先问一句：取消就什么都不导入；「只导入普通区」时私密的部分不导入并说明；解锁之后用恢复密钥解开导入包', async () => {
        test.skip(exportedPackage.encrypted === null, '前面的加密导出没有拿到文件（WebKit 上收不到下载）');
        test.setTimeout(360_000);
        const pkg = exportedPackage.encrypted!;
        const reader = await ZipReader.open(new Blob([pkg]));
        const pkgNotes = reader.entries.filter((entry) => /^vault\/notes\/[^/]+\.json$/.test(entry.path)).length;
        const lockedText = '私密笔记本没在这个标签页里解锁（或还没创建）。要一起导入，请先取消，去创建并解锁。';
        const pickPackage = async () => {
            const chooser = page().waitForEvent('filechooser');
            await page().getByTestId('import-zip').click();
            await (await chooser).setFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: pkg });
        };
        // 整页打开设置：私密笔记本上着锁
        await page().goto('/settings/transfer');
        await expect(page().getByTestId('settings-transfer')).toBeVisible();

        // 取消：什么都没导入
        const before = wire.length;
        await pickPackage();
        await expect(page().getByText(lockedText)).toBeVisible();
        await ctx.screenshot('58c-import-vault-locked');
        await page().getByRole('button', { name: '取消', exact: true }).last().click();
        await expect(page().getByText(lockedText)).toBeHidden();
        await page().waitForTimeout(500);
        expect(calls(before).filter((call) => call === 'POST /api/v1/sync/push')).toEqual([]);
        await expect(page().getByTestId('import-result')).toHaveCount(0);

        // 只导入普通区：结果里说明私密的部分没有导入
        await pickPackage();
        await page().getByRole('button', { name: '只导入普通区', exact: true }).click();
        await expect(page().getByTestId('import-result')).toBeVisible({ timeout: 180_000 });
        const lines = await page().getByTestId('import-result-line').allInnerTexts();
        expect(lines[0]).toMatch(/^已导入 \d+ 篇笔记/);
        expect(lines).toContain('包里的私密笔记本没有导入：私密笔记本没在这个标签页里解锁。');
        await page().getByTestId('import-result-close').click();

        // 解锁之后再导入，改用恢复密钥解开包
        expect(vaultRecovery.key).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        await ctx.ui().showList();
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('导出与导入');
        // 上锁时的那两次导入没有往私密笔记本里写东西
        const vaultBefore = await vaultStream();
        if (exportedPackage.vaultNotes >= 0) expect(vaultBefore.vault_notes.length).toBe(exportedPackage.vaultNotes);
        const beforeRecovery = wire.length;
        await pickPackage();
        const secret = page().getByTestId('import-vault-secret');
        await expect(secret).toBeVisible({ timeout: 180_000 });
        await page().getByTestId('import-vault-switch').click();
        // 写成小写、用空格分组也认
        await input('import-vault-recovery-key').fill(vaultRecovery.key.toLowerCase().replaceAll('-', ' '));
        await ctx.screenshot('58d-import-vault-recovery');
        await page().getByRole('button', { name: '解开并导入', exact: true }).click();
        await expect(page().getByTestId('import-result')).toBeVisible({ timeout: 180_000 });
        const recovered = await page().getByTestId('import-result-line').allInnerTexts();
        const vaultLine = recovered.find((line) => line.startsWith('私密笔记本：已导入'));
        expect(vaultLine, recovered.join('\n')).toMatch(new RegExp(`^私密笔记本：已导入 ${pkgNotes} 篇笔记`));
        await page().getByTestId('import-result-close').click();
        expect((await vaultStream()).vault_notes.length).toBe(vaultBefore.vault_notes.length + pkgNotes);
        // 恢复密钥没有发出去过
        const key = vaultRecovery.key;
        expectAbsentFromWire(
            [key, key.replaceAll('-', ''), key.toLowerCase(), key.toLowerCase().replaceAll('-', ' ')],
            beforeRecovery,
        );

        // 上锁、回到普通区，和前面的用例结束时一样
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        ctx.context().off('request', capture);
    });

    test('私密笔记本上着锁时：导出只能不带它，并说明要先解锁', async () => {
        await page().goto('/settings/transfer');
        await expect(page().getByTestId('export-vault')).toBeVisible();
        await expectRadio('export-vault-none', 'checked');
        await expectRadio('export-vault-encrypted', 'disabled');
        await expect(page().getByTestId('export-vault-hint')).toContainText('上着锁');
    });

    test('私密笔记本自动上锁：一直有操作时不锁；闲置 5 分钟上锁并说明原因；页面到后台不满 5 分钟回来照常，超过 5 分钟（后台时定时器没跑）回来就锁上', async ({
        browser,
    }) => {
        test.setTimeout(240_000);
        // 用模拟的时钟跑，放在单独的浏览器上下文里，和主页面是同一个会话。主页面的私密笔记本这时上着锁
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        await context.clock.install();
        const fastForward = clockForwarder(context);
        try {
            const other = await context.newPage();
            const field = (testId: string): Locator =>
                other.locator(`[data-testid="${testId}"] input, [data-testid="${testId}"] textarea`).first();
            const otherLibrary = (): Locator =>
                ctx.isMobile()
                    ? other.locator('[data-testid="vault-banner"], [data-testid="pane-editor"]').first()
                    : other.getByTestId('vault-library');
            const otherUnlockPanel = (): Locator => other.getByTestId('vault-unlock');
            const unlock = async (): Promise<void> => {
                await field('vault-password').fill(vaultFixture.password);
                await other.getByTestId('vault-unlock-submit').click();
                await expect(otherLibrary()).toBeVisible({ timeout: 60_000 });
            };
            const serverUnlocked = async (): Promise<boolean> =>
                (
                    (await (await other.request.get('/api/v1/vault', { headers: apiHeaders })).json()) as {
                        unlocked: boolean;
                    }
                ).unlocked;
            /** 页面到后台、回到前台（Playwright 里的页面一直是前台，这里改写 visibilityState 再发事件） */
            const setVisibility = (state: 'hidden' | 'visible') =>
                other.evaluate((value) => {
                    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
                    Object.defineProperty(document, 'hidden', { value: value === 'hidden', configurable: true });
                    document.dispatchEvent(new Event('visibilitychange'));
                }, state);

            await other.goto('/vault');
            await expect(otherUnlockPanel()).toBeVisible();
            await unlock();
            expect(await serverUnlocked()).toBe(true);

            // 每 2 分钟动一下鼠标，共 6 分钟：不锁
            for (let i = 0; i < 3; i++) {
                await other.mouse.move(200 + i * 10, 300);
                await fastForward(120_000);
            }
            await expect(otherLibrary()).toBeVisible();
            await expect(otherUnlockPanel()).toHaveCount(0);
            // 不动了：满 5 分钟上锁，说明原因；服务端的解锁态一并清掉
            await fastForward(4 * 60_000);
            await expect(otherUnlockPanel()).toBeVisible();
            await expect(other.getByTestId('vault-lock-reason')).toHaveText('闲置超过 5 分钟，已自动上锁。');
            await other.screenshot({ path: resultPath('58e-vault-auto-lock.png') });
            await expect.poll(serverUnlocked).toBe(false);

            // 页面到后台，不满 5 分钟回来：照常
            await unlock();
            await setVisibility('hidden');
            await fastForward(4 * 60_000);
            await setVisibility('visible');
            await other.mouse.move(300, 300);
            await other.waitForTimeout(500);
            await expect(otherLibrary()).toBeVisible();
            await expect(otherUnlockPanel()).toHaveCount(0);

            // 再到后台，这次后台的定时器没跑（手机浏览器、电脑睡眠时常这样），只是时间过去了 6 分钟：回来就锁上
            await setVisibility('hidden');
            await context.clock.setSystemTime((await other.evaluate(() => Date.now())) + 6 * 60_000);
            await setVisibility('visible');
            await expect(otherUnlockPanel()).toBeVisible();
            await expect(other.getByTestId('vault-lock-reason')).toHaveText('页面在后台超过 5 分钟，已自动上锁。');
            await expect.poll(serverUnlocked).toBe(false);
        } finally {
            await context.close();
        }
    });

    test('外部图片：私密笔记本按自己的设置加载——普通笔记「始终加载」、私密笔记本「不加载」时，私密笔记里的图不请求', async () => {
        const preferences = async () =>
            (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as Record<
                string,
                string
            >;
        // 设置 · 偏好：两项分开设
        await page().goto('/settings/preferences');
        await ctx.ui().choose('pref-external-media', '始终加载');
        await expect.poll(async () => (await preferences()).external_media_normal).toBe('always');
        await ctx.ui().choose('pref-external-media-vault', '不加载');
        await expect.poll(async () => (await preferences()).external_media_vault).toBe('never');
        expect((await preferences()).external_media_normal).toBe('always');

        const host = 'https://vault-media.example.com/';
        const external: string[] = [];
        await page().route(`${host}**`, (route) => {
            external.push(route.request().url());
            return route.abort();
        });
        try {
            await page().goto('/');
            await ctx.ui().openVault();
            await expect(unlockPanel()).toBeVisible();
            await unlockWithPassword();
            const before = page().url();
            await ctx.ui().root();
            await ctx.ui().createNote('markdown');
            await expect.poll(() => page().url()).not.toBe(before);
            await expect(page().getByTestId('markdown-editor')).toBeVisible();
            await titleInput().fill('私密笔记里的外部图片');
            await page().getByTestId('view-source').click();
            await page().locator('[data-testid="markdown-editor"] .cm-content').click();
            await page().keyboard.insertText(`![外部图片](${host}photo.png)\n`);
            await expectSaved();
            await page().getByTestId('view-preview').click();
            const preview = page().locator('[data-testid="markdown-editor"] .sn-md-preview');
            await expect(preview.locator('.sn-media-placeholder')).toContainText('vault-media.example.com');
            await expect(preview.locator('.sn-media-load')).toHaveCount(0);
            await expect(page().getByTestId('external-media-notice')).toContainText('按设置不加载');
            expect(external, '私密笔记本设成「不加载」，普通笔记的「始终加载」不影响它').toEqual([]);

            // 上锁、回到普通区，和前面的用例结束时一样
            await ctx.ui().showList();
            await expect(library()).toBeVisible();
            await page().getByTestId('vault-lock').click();
            await expect(unlockPanel()).toBeVisible();
            await ctx.ui().leaveVault();
            await expect(homePage()).toBeVisible();
        } finally {
            await page().unroute(`${host}**`);
            const reset = await page().request.patch('/api/v1/preferences', {
                data: { external_media_normal: 'click', external_media_vault: 'click' },
                headers: { origin: ctx.origin(), ...apiHeaders },
            });
            expect(reset.status()).toBe(200);
        }
    });

    test('外部图片：普通笔记设成「安全加载」时，私密笔记本没有这一项；私密笔记里的图不经过实例代取，加载时直连图床（在单独的上下文里，请求被拦在本机）', async ({
        browser,
    }) => {
        const host = `${ctx.isMobile() ? 'mobile' : 'desktop'}.vault-safe.example.com`;
        const src = `https://${host}/photo.png`;
        await page().goto('/settings/preferences');
        await ctx.ui().choose('pref-external-media', '安全加载');
        const vaultSetting = page().getByTestId('pref-external-media-vault');
        if (ctx.isMobile()) {
            await vaultSetting.click();
            const sheet = page().locator('.van-action-sheet:visible');
            await expect(sheet.getByText('不加载', { exact: true })).toBeVisible();
            await expect(sheet.getByText('安全加载', { exact: true })).toHaveCount(0);
            await page().keyboard.press('Escape');
            await page().reload();
        } else {
            await expect(vaultSetting.getByText('不加载', { exact: true })).toBeVisible();
            await expect(vaultSetting.getByText('安全加载', { exact: true })).toHaveCount(0);
        }

        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const direct: string[] = [];
            const proxied: string[] = [];
            context.on('request', (request) => {
                if (new URL(request.url()).pathname === EXTERNAL_IMAGES_PATH) proxied.push(request.url());
            });
            await context.route(
                (url) => url.origin !== ctx.origin(),
                (route) => {
                    direct.push(route.request().url());
                    return route.abort();
                },
            );
            const other = await context.newPage();
            await other.goto('/vault');
            await other.locator('[data-testid="vault-password"] input').first().fill(vaultFixture.password);
            await other.getByTestId('vault-unlock-submit').click();
            await expect(other.getByTestId('vault-unlock')).toHaveCount(0, { timeout: 60_000 });
            await ctx.ui(other).createNote('markdown');
            await expect(other).toHaveURL(/\/vault\/notes\//);
            await other.locator('[data-testid="note-title"] input').fill('私密笔记里的图不代取');
            await other.getByTestId('view-source').click();
            await other.locator('[data-testid="markdown-editor"] .cm-content').click();
            await other.keyboard.insertText(`![外部图片](${src})\n`);
            await expect(other.getByTestId('save-state')).toHaveAttribute('data-state', 'clean');

            // 编辑页和全屏阅读都照私密笔记本自己的「点击后加载」，点了是直连
            await other.getByTestId('view-preview').click();
            const preview = other.locator('[data-testid="markdown-editor"] .sn-md-preview');
            await expect(preview.locator('.sn-media-load')).toContainText(host);
            await other.getByTestId('open-reading').click();
            const layer = other.getByTestId('reading-layer');
            await expect(layer.locator('.sn-media-load')).toContainText(host);
            expect(direct).toEqual([]);
            await layer.locator('.sn-media-load').click();
            await expect.poll(() => direct).toEqual([src]);
            // 加载失败时也没有「直接加载」：本来就是直连的
            await expect(layer.locator('.sn-media-failed')).toContainText('图片无法加载');
            await expect(layer.locator('.sn-media-direct')).toHaveCount(0);
            await layer.getByTestId('reading-close').click();

            expect(proxied, '私密笔记引用的地址不能让服务端知道').toEqual([]);
            expect(await fetchedByInstance(host)).toEqual([]);
            await ctx.ui(other).showList();
            await other.getByTestId('vault-lock').click();
            await expect(other.getByTestId('vault-unlock')).toBeVisible();
        } finally {
            await context.close();
            const reset = await page().request.patch('/api/v1/preferences', {
                data: { external_media_normal: 'click' },
                headers: { origin: ctx.origin(), ...apiHeaders },
            });
            expect(reset.status()).toBe(200);
        }
    });

    // ---------------------------------------------------------------- 恢复演练

    test('恢复演练：带附件、私密笔记本加密地整个导出，导入到一个全新的实例；数量对得上，内容、图片、私密笔记都在；最后用 RESET_TOKEN 重置主密码', async ({
        browser,
    }) => {
        test.skip(
            onWebKit(page()),
            'WebKit 上 Playwright 收不到 Blob 的下载，拿不到导出的文件（见 support.ts 的 downloadVia）',
        );
        test.setTimeout(420_000);
        const restoreUrl = process.env[ctx.isMobile() ? 'E2E_RESTORE_MOBILE_URL' : 'E2E_RESTORE_DESKTOP_URL'];
        expect(restoreUrl, '全新的实例由 e2e/run.mjs 启动').toBeTruthy();
        // 移动视口的全新实例没有启用附件（e2e/run.mjs）：包里的附件被跳过、列出来，笔记照常导入
        const withStorage = !ctx.isMobile();

        // ---- 原来的实例：解锁私密笔记本，带附件、加密地整个导出
        await page().goto('/');
        await ctx.ui().openVault();
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        // 在页面里切过去：整页重新载入等于上锁，就只能不带私密笔记本导出了
        await ctx.ui().showList();
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('导出与导入');
        await expect(page().getByTestId('export-vault')).toBeVisible();
        await expectRadio('export-vault-encrypted', 'checked');
        const download = page().waitForEvent('download', { timeout: 180_000 });
        await page().getByTestId('export-start').click();
        await reauthIfAsked(page().getByTestId('export-summary'), 180_000);
        const bytes = readFileSync((await (await download).path())!);
        const summary = await page().getByTestId('export-summary').innerText();
        const exported = Number(/已导出 (\d+) 篇笔记/.exec(summary)?.[1] ?? -1);
        expect(exported).toBeGreaterThan(0);
        const reader = await ZipReader.open(new Blob([bytes]));
        const distinct = (pattern: RegExp) =>
            new Set(reader.entries.map((entry) => pattern.exec(entry.path)?.[1]).filter(Boolean)).size;
        const files = distinct(/^attachments\/([^/]+)\//);
        // 私密附件在包里是 <id>.bin，有缩略图的另有 <id>.thumb
        const vaultFiles = distinct(/^vault\/attachments\/([^/]+)\.bin$/);
        expect(files, '包里有普通区的附件').toBeGreaterThan(0);
        // 导出的包含回收站里的，导入时不要（自己或所在的文件夹在回收站里）：照同样的规则算出该导入几篇
        type Exported = { id: string; parent_id?: string | null; folder_id?: string | null; deleted_at: number | null };
        const folders = JSON.parse(await reader.text(reader.find('folders.json')!)) as Exported[];
        const folderById = new Map(folders.map((folder) => [folder.id, folder]));
        const folderAlive = (folderId: string | null | undefined, depth = 0): boolean => {
            if (!folderId) return true;
            const folder = folderById.get(folderId);
            if (!folder) return true;
            return folder.deleted_at === null && depth < 32 && folderAlive(folder.parent_id, depth + 1);
        };
        let expectedNotes = 0;
        for (const entry of reader.entries.filter((item) => /^notes\/[^/]+\.json$/.test(item.path))) {
            const note = JSON.parse(await reader.text(entry)) as Exported;
            if (note.deleted_at === null && folderAlive(note.folder_id)) expectedNotes++;
        }
        expect(expectedNotes).toBeGreaterThan(0);
        expect(expectedNotes).toBeLessThanOrEqual(exported);
        expect(vaultFiles, '包里有私密笔记本的附件').toBeGreaterThan(0);
        // 上锁、回到普通区，和前面的用例结束时一样，后面的用例照常
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await page().getByTestId('vault-lock').click();
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();

        // ---- 全新的实例：另一个浏览器上下文（同一个主机名的 cookie 不分端口，不能和原来的混在一起），同样的视口
        const use = test.info().project.use;
        const fresh = await browser.newContext({
            baseURL: restoreUrl,
            viewport: use.viewport,
            userAgent: use.userAgent,
            deviceScaleFactor: use.deviceScaleFactor,
            isMobile: use.isMobile,
            hasTouch: use.hasTouch,
            locale: use.locale,
            colorScheme: use.colorScheme,
        });
        const freshRecorder = new Recorder();
        await freshRecorder.attach(fresh);
        try {
            const other = await fresh.newPage();
            // 桌面的 data-testid 在输入组件的外层，移动的有的直接在 input 上
            const field = (testId: string) =>
                other.locator(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`).first();
            const masterPassword = `恢复演练的主密码-${random()}`;
            // 认领
            await other.goto('/');
            await expect(other).toHaveURL(/\/setup$/);
            await field('setup-token').fill(process.env.E2E_SETUP_TOKEN ?? '');
            await field('password').fill(masterPassword);
            await field('password-confirm').fill(masterPassword);
            await other.getByTestId('submit').click();
            await expect(other.getByTestId('home-page')).toBeVisible({ timeout: 60_000 });
            await other.getByRole('button', { name: '知道了' }).click();
            // 导入私密笔记本要先有一个、并且在这个标签页里解锁着：新建一个，二级密码和原来的不同
            const newVaultPassword = `新实例的二级密码-${random()}-Kx7!`;
            const otherUi = viewportActions(other, ctx.isMobile());
            await otherUi.openVault();
            await createVaultInWizard(other, newVaultPassword, masterPassword);

            // 导入：普通区导完之后，输入导出时的二级密码。在页面里切过去，整页重新载入会把私密笔记本锁上
            await otherUi.showList();
            await otherUi.tab('settings');
            await otherUi.settingsSection('导出与导入');
            await expect(other.getByTestId('settings-transfer')).toBeVisible();
            const chooser = other.waitForEvent('filechooser');
            await other.getByTestId('import-zip').click();
            await (await chooser).setFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: bytes });
            await expect(other.getByTestId('import-vault-secret')).toBeVisible({ timeout: 240_000 });
            await other
                .locator('[data-testid="import-vault-password"] input, [data-testid="import-vault-password"] textarea')
                .first()
                .fill(vaultFixture.password);
            await other.getByRole('button', { name: '解开并导入', exact: true }).click();
            await expect(other.getByTestId('import-result')).toBeVisible({ timeout: 240_000 });
            const lines = await other.getByTestId('import-result-line').allInnerTexts();
            // 等输入二级密码的对话框完全退场再截图
            await expect(other.getByTestId('import-vault-secret')).toBeHidden();
            await other.screenshot({ path: resultPath('59-restore-drill-result.png') });
            // 普通区：导出时不在回收站里的每一篇都导进来了；附件一个不少，没启用附件时一个也没有、并说明跳过了
            expect(lines[0]).toContain(`已导入 ${expectedNotes} 篇笔记`);
            expect(lines[0]).toContain(`${withStorage ? files : 0} 个附件`);
            const vaultLine = lines.find((line) => line.startsWith('私密笔记本：已导入'));
            expect(vaultLine, lines.join('\n')).toBeDefined();
            const vaultNotes = Number(/已导入 (\d+) 篇笔记/.exec(vaultLine!)?.[1] ?? -1);
            expect(vaultNotes).toBeGreaterThan(0);
            expect(vaultLine).toContain(`${withStorage ? vaultFiles : 0} 个附件`);
            // 除了回收站里的（和没启用附件时跳过的附件），没有别的没导入
            const skippedFiles = withStorage
                ? []
                : [
                      '此实例未启用附件，包里的附件已跳过，在笔记里显示为占位。',
                      `私密笔记本里有 ${vaultFiles} 个附件没有导入`,
                  ];
            for (const line of skippedFiles) expect(lines, lines.join('\n')).toContain(line);
            expect(
                lines.filter(
                    (line) =>
                        (line.includes('没有导入') || line.includes('跳过')) &&
                        !line.includes('回收站') &&
                        !skippedFiles.includes(line),
                ),
            ).toEqual([]);
            await other.getByTestId('import-result-close').click();

            // 服务端上的数量：普通区的笔记和附件、私密笔记本的笔记和附件
            const normal = (await (
                await other.request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
            ).json()) as {
                notes: { id: string; title: string; deleted_at: number | null }[];
                attachments: unknown[];
            };
            expect(normal.notes.filter((note) => note.deleted_at === null)).toHaveLength(expectedNotes);
            expect(normal.attachments).toHaveLength(withStorage ? files : 0);
            const vault = (await (
                await other.request.get('/api/v1/sync/changes?scope=vault&cursor=0', { headers: apiHeaders })
            ).json()) as {
                vault_notes: unknown[];
                vault_attachments: unknown[];
            };
            expect(vault.vault_notes).toHaveLength(vaultNotes);
            expect(vault.vault_attachments).toHaveLength(withStorage ? vaultFiles : 0);

            // 抽查：带图片的笔记（前面移出到普通区的那一篇），图片显示出来；没启用附件时正文都在，图片的位置是「附件不可用」的占位
            const withImage = normal.notes.find((note) => note.title === MOVE_TITLE);
            expect(withImage).toBeDefined();
            await other.goto(`/notes/${withImage!.id}`);
            const richEditor = other.locator('[data-testid="rich-editor"] .ProseMirror');
            if (withStorage) {
                const image = richEditor.locator('img').first();
                await expect(image).toBeVisible();
                await expect
                    .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
                    .toBeGreaterThan(0);
            } else {
                await expect(richEditor).toContainText('附件不可用');
                await expect(richEditor.locator('img')).toHaveCount(0);
            }

            // 私密笔记本：刷新等于上锁，用新实例自己的二级密码解锁，原来的私密笔记打得开
            await other.goto('/vault');
            await other.reload();
            await expect(other.getByTestId('vault-unlock')).toBeVisible();
            await field('vault-password').fill(newVaultPassword);
            await other.getByTestId('vault-unlock-submit').click();
            await otherUi.root();
            await otherUi.openFolder(vaultFixture.folder);
            await other.getByTestId('note-item').filter({ hasText: vaultFixture.title }).first().click();
            await expect(other.locator('[data-testid="rich-editor"] .ProseMirror')).toContainText(vaultFixture.body);
            // 私密附件：包里的文件解开、用新实例的密钥重新加密传了上去，打开后图片解密得出来。
            // 有几份是之前不带附件的文件导入的，图片的位置是占位：找到带着图的那一份
            if (withStorage) {
                await otherUi.root();
                const copies = other.getByTestId('note-item').filter({ hasText: ATTACH_TITLE });
                await expect(copies.first()).toBeVisible();
                const count = await copies.count();
                expect(count).toBeGreaterThan(0);
                let shown = false;
                for (let index = 0; index < count && !shown; index++) {
                    await copies.nth(index).click();
                    const body = other.locator('[data-testid="rich-editor"] .ProseMirror');
                    await expect(body).toContainText(ATTACH_BODY);
                    await expect(body.locator('img').or(body.getByText('附件不可用')).first()).toBeVisible();
                    const image = body.locator('img');
                    if ((await image.count()) === 0) continue;
                    await expect(image.first()).toHaveAttribute('src', /^blob:/);
                    await expect
                        .poll(() => image.first().evaluate((element) => (element as HTMLImageElement).naturalWidth))
                        .toBe(1);
                    shown = true;
                }
                expect(shown, '带着附件文件的那一份私密笔记，图片解密得出来').toBe(true);
            }

            // ---- 忘了主密码：用部署里配的 RESET_TOKEN 重置（e2e/run.mjs 起实例时给的）。
            // 在另一个没登录的浏览器里做；重置之后原来的会话都失效，新的主密码能登录，数据都在
            const resetToken = process.env.E2E_RESET_TOKEN ?? '';
            expect(resetToken, 'RESET_TOKEN 由 e2e/run.mjs 生成').not.toBe('');
            const newMasterPassword = `重置之后的主密码-${random()}`;
            const resetContext = await browser.newContext({ baseURL: restoreUrl });
            try {
                const reset = await resetContext.newPage();
                const resetField = (testId: string) =>
                    reset.locator(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`).first();
                await reset.goto('/login');
                await reset.getByText('忘记主密码？').click();
                await expect(reset).toHaveURL(/\/recover$/);
                await resetField('reset-token').fill(resetToken);
                await resetField('password').fill(newMasterPassword);
                await resetField('password-confirm').fill(newMasterPassword);
                await reset.getByTestId('submit').click();
                await expect(reset).toHaveURL(/\/login$/);
                await expect(reset.getByText('主密码已重置')).toBeVisible();
                // 用新的主密码登录，导入的笔记都在
                await submitLogin(reset, newMasterPassword);
                const after = (await (
                    await reset.request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
                ).json()) as { notes: { deleted_at: number | null }[] };
                expect(after.notes.filter((note) => note.deleted_at === null)).toHaveLength(expectedNotes);
            } finally {
                await resetContext.close();
            }
            // 原来的会话失效了：刷新回到登录页
            await other.reload();
            await expect(other).toHaveURL(/\/login/);

            expect(freshRecorder.cspViolations).toEqual([]);
            expect(freshRecorder.pageErrors).toEqual([]);
            expect(freshRecorder.consoleErrors.filter((error) => !isExpectedConsoleError(error))).toEqual([]);
        } finally {
            await fresh.close();
        }
    });

    // ---------------------------------------------------------------- 清空回收站、删除与重建私密笔记本

    test('从备份恢复私密笔记：锁着时只显示篇数；在浏览窗口里解锁后看得到标题；彻底删除过的那篇换新 id 写回，图片能显示，请求里没有明文', async () => {
        test.setTimeout(300_000);
        // 整页加载：上着锁。解锁，写一篇带图片的私密笔记，做一份备份
        await page().goto('/vault');
        await expect(unlockPanel()).toBeVisible();
        await unlockWithPassword();
        const noteId = await createRichNote(BACKUP_TITLE, BACKUP_BODY);
        await uploadViaToolbar(BACKUP_FILE);
        await expectImageShown(/^blob:/);
        await expect(page().getByTestId('uploading')).toHaveCount(0);
        await expectSaved();

        const started = await page().request.post('/api/v1/backups', { headers: headers() });
        expect(started.status(), await started.text()).toBe(200);
        const backupId = ((await started.json()) as { id: string }).id;
        await expect
            .poll(
                async () =>
                    (
                        (await (await page().request.get('/api/v1/backups', { headers: apiHeaders })).json()) as {
                            backups: { id: string; status: string }[];
                        }
                    ).backups.find((item) => item.id === backupId)?.status,
                { timeout: 60_000 },
            )
            .toBe('complete');

        // 彻底删除这篇：原来的 id 再也不能用了
        const removed = await page().request.post('/api/v1/sync/push', {
            headers: headers(),
            data: {
                scope: 'vault',
                mutations: [
                    { mutation_id: randomUUID(), type: 'note.delete', id: noteId },
                    { mutation_id: randomUUID(), type: 'note.purge', id: noteId },
                ],
            },
        });
        expect(removed.status(), await removed.text()).toBe(200);
        expect(
            ((await removed.json()) as { results: { status: string }[] }).results.map((result) => result.status),
        ).toEqual(['ok', 'ok']);

        // 整页加载去设置里浏览这份备份：私密笔记本上着锁，私密的那一组只有篇数和「解锁」
        ctx.context().on('request', capture);
        const before = wire.length;
        await page().goto('/settings/backups');
        const item = page().getByTestId('backup-item').first();
        await item.getByTestId('backup-browse').click();
        await reauthIfAsked(page().getByTestId('backup-notes'));
        const state = page().getByTestId('backup-vault-state');
        await expect(state).toContainText('解锁私密笔记本后才能选择恢复');
        await expect(page().getByTestId('backup-browser')).not.toContainText(BACKUP_TITLE);
        await ctx.screenshot('59-backup-vault-locked');

        // 就在这里解锁：解开之后标题出现，能像普通笔记一样选
        await page().getByTestId('backup-vault-unlock').click();
        await input('vault-password').fill(vaultFixture.password);
        await page().getByTestId('vault-unlock-submit').click();
        const rows = ctx.isMobile()
            ? page().getByTestId('backup-vault-note')
            : page().getByTestId('backup-vault-notes').locator('tbody tr');
        // 解锁的框自己收起来之后再筛选
        await expect(rows.filter({ hasText: BACKUP_TITLE })).toHaveCount(1, { timeout: 60_000 });
        await expect(unlockPanel()).toBeHidden();
        // 筛选对两组都起作用
        await page().locator('[data-testid="backup-browser"] input[name="backup-filter"]').fill(BACKUP_TITLE);
        await expect(rows).toHaveCount(1);
        const row = rows.filter({ hasText: BACKUP_TITLE });
        await row.locator(ctx.isMobile() ? '.van-checkbox' : '.n-checkbox').click();
        await expect(page().getByTestId('backup-browser')).toContainText('已选 1 篇');
        await ctx.screenshot('59b-backup-vault-open');

        // 覆盖：原来的 id 被彻底删除过，换一个新的写回私密笔记本
        await page().getByTestId('restore-overwrite').click();
        await page().getByRole('button', { name: '覆盖现有的同一篇', exact: true }).last().click();
        await expect(page().getByTestId('restore-report-vault')).toContainText('私密笔记本：作为新笔记恢复 1 篇', {
            timeout: 60_000,
        });
        await ctx.screenshot('59c-backup-vault-restored');

        // 读备份、解开、写回，标题、正文、文件名都没有以明文出现在任何请求里
        expectAbsentFromWire([BACKUP_TITLE, BACKUP_BODY, BACKUP_FILE.replace('.png', '')], before);
        expect(calls(before)).toContain('POST /api/v1/sync/push');

        // 私密笔记本里又有这篇了：新的 id，图片照样能显示
        await (
            ctx.isMobile()
                ? page().getByTestId('backup-browser-close')
                : page().locator('[data-testid="backup-browser"] .n-card-header__close')
        ).click();
        await ctx.ui().leaveSettings();
        await ctx.ui().openVault();
        await expect(library()).toBeVisible();
        await ctx.ui().root();
        const restored = noteItems().filter({ hasText: BACKUP_TITLE });
        await expect(restored).toHaveCount(1);
        await restored.click();
        await expect(titleInput()).toHaveValue(BACKUP_TITLE);
        expect(currentId()).not.toBe(noteId);
        await expect(richBody()).toContainText(BACKUP_BODY);
        await expectImageShown(/^blob:/);
        if (ctx.isMobile()) {
            // 编辑时软键盘弹出、收起会改变窗口的大小，而列表这时候不在页面上（留着没销毁）。
            // 回到列表之后，固定的顶栏不能盖住它下面的私密笔记本标识和上锁按钮
            const size = page().viewportSize()!;
            await page().setViewportSize({ width: size.width, height: size.height - 300 });
            await page().setViewportSize(size);
        }

        // 上锁、回到普通区，免得影响后面的检查。回到列表时停在刚才点的那一篇的位置：先滚回最上面
        await ctx.ui().showList();
        await page().evaluate(() => window.scrollTo(0, 0));
        await page().getByTestId('vault-lock').click({ timeout: 10_000 });
        await expect(unlockPanel()).toBeVisible();
        await ctx.ui().leaveVault();
        await expect(homePage()).toBeVisible();
        ctx.context().off('request', capture);
    });

    test('清空回收站：一次把回收站里的全部条目彻底删除', async () => {
        await page().goto('/');
        await expect(homePage()).toBeVisible();
        const titles = [`要清掉的甲${random()}`, `要清掉的乙${random()}`];
        for (const title of titles) {
            await createRichNote(title, '回收站里的内容');
            await expectSaved();
            await ctx.ui().showList();
            await ctx.ui().menu(noteItems().filter({ hasText: title }), '删除');
            await expect(noteItems().filter({ hasText: title })).toHaveCount(0);
        }
        await ctx.ui().openTrash();
        await expect(page().getByTestId('trash-note')).not.toHaveCount(0);
        await page().getByTestId('trash-empty-all').click();
        await expect(page().getByText('回收站里的文件夹和笔记将全部彻底删除')).toBeVisible();
        await page().getByRole('button', { name: '清空回收站', exact: true }).last().click();
        await expect(page().getByTestId('trash-empty')).toBeVisible({ timeout: 60_000 });
        await expect(page().getByText('回收站已清空')).toBeVisible();
        const trash = (await (await page().request.get('/api/v1/trash', { headers: apiHeaders })).json()) as {
            folders: unknown[];
            notes: unknown[];
        };
        expect(trash.folders.length + trash.notes.length).toBe(0);
    });

    test('删除私密笔记本：里面还有内容时被拒绝，并说明还剩多少；什么都没删', async () => {
        // 整页加载：上着锁。删除不要求解锁。旧地址转到「安全」下面的私密笔记本
        await page().goto('/settings/vault');
        await expect(page()).toHaveURL(/\/settings\/security\/vault$/);
        await expect(page().getByTestId('vault-danger')).toBeVisible();
        await page().getByTestId('vault-remove').click();
        await page().getByRole('button', { name: '删除私密笔记本', exact: true }).last().click();
        await reauthIfAsked(page().getByText('请先彻底删除'));
        await expect(page().getByText(/还有 \d+ 篇笔记、\d+ 个文件夹（含回收站）/)).toBeVisible();
        const status = (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()) as {
            exists: boolean;
        };
        expect(status.exists).toBe(true);
    });

    test('重建私密笔记本：解锁界面上有入口；要输入确认的话；清空之后进入创建，服务端里私密的内容都没有了', async () => {
        await page().goto('/vault');
        await expect(unlockPanel()).toBeVisible();
        // 入口在「用恢复密钥解锁」那一面：先提示用恢复密钥，都找不到了才去重建
        await expect(page().getByTestId('vault-unlock-forgot')).toHaveCount(0);
        await page().getByTestId('vault-unlock-switch').click();
        await page().getByTestId('vault-unlock-forgot').click();
        // 进到设置 · 安全 · 私密笔记本
        await expect(page()).toHaveURL(/\/settings\/security\/vault$/);
        await expect(page().getByTestId('settings-vault')).toBeVisible();

        await page().getByTestId('vault-reset').click();
        const dialog = page().getByTestId('vault-reset-dialog');
        await expect(dialog).toContainText('无法撤销');
        const run = ctx.isMobile() ? dialog.locator('.van-dialog__confirm') : page().getByTestId('vault-reset-run');
        await expect(run).toBeDisabled();
        await input('vault-reset-phrase').fill('清空');
        await expect(run).toBeDisabled();
        await input('vault-reset-phrase').fill('清空私密笔记本');
        await expect(run).toBeEnabled();
        await ctx.screenshot('50-vault-reset');
        await run.click();
        await reauthIfAsked(page().getByTestId('vault-create'));
        await expect(page().getByText('私密笔记本已清空')).toBeVisible();

        const status = (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()) as {
            exists: boolean;
        };
        expect(status.exists).toBe(false);
        // 普通区的内容不受影响
        const notes = (await (await page().request.get('/api/v1/notes', { headers: apiHeaders })).json()) as {
            items: unknown[];
        };
        expect(notes.items.length).toBeGreaterThan(0);
    });

    test('删除空的私密笔记本：新建一个空的，再删除，回到「还没有创建」', async () => {
        // 接上一个用例：停在创建向导里
        await expect(page().getByTestId('vault-create')).toBeVisible();
        const password = `临时的二级密码-${random()}-${random()}`;
        await input('vault-new-password').fill(password);
        await input('vault-new-password-confirm').fill(password);
        await page().getByTestId('vault-create-next').click();
        await expect(page().getByTestId('recovery-key')).toBeVisible({ timeout: 60_000 });
        const groups = (await page().getByTestId('recovery-group').allTextContents()).map((group) => group.trim());
        await page().getByTestId('recovery-saved').click();
        await page().getByTestId('vault-create-to-confirm').click();
        const fields = page().getByTestId('recovery-confirm-input');
        await expect(fields).toHaveCount(3);
        for (const field of await fields.all()) {
            await field.locator('input').fill(groups[Number(await field.getAttribute('data-group'))]!);
        }
        await page().getByTestId('vault-create-finish').click();
        await reauthIfAsked(library());

        // 备份之后重建过：浏览前面那份备份时，私密的那一组要输入备份时的二级密码才能解开
        await ctx.ui().tab('settings');
        await ctx.ui().settingsSection('备份');
        await page().getByTestId('backup-item').first().getByTestId('backup-browse').click();
        await reauthIfAsked(page().getByTestId('backup-notes'));
        await expect(page().getByTestId('backup-vault-state')).toContainText('私密笔记本之后重建过', {
            timeout: 60_000,
        });
        await page().getByTestId('backup-vault-secret').click();
        const secretDialog = page().getByTestId('backup-vault-secret-dialog');
        await input('backup-vault-password').fill('不是备份时的二级密码');
        await page().getByRole('button', { name: '解开', exact: true }).click();
        await expect(secretDialog).toContainText('二级密码或恢复密钥不正确', { timeout: 60_000 });
        await ctx.screenshot('59d-backup-vault-secret');
        await input('backup-vault-password').fill(vaultFixture.password);
        await page().getByRole('button', { name: '解开', exact: true }).click();
        const vaultRows = ctx.isMobile()
            ? page().getByTestId('backup-vault-note')
            : page().getByTestId('backup-vault-notes').locator('tbody tr');
        await expect(vaultRows.filter({ hasText: BACKUP_TITLE })).toHaveCount(1, { timeout: 60_000 });
        // 说明这些是重建之前的笔记，图片可能有回不来的
        await expect(page().getByTestId('backup-vault-rebuilt')).toContainText('重建之前的私密笔记');
        await ctx.screenshot('59e-backup-vault-rebuilt');
        // 这里不恢复：新的私密笔记本要保持是空的，下面才能删除
        await (
            ctx.isMobile()
                ? page().getByTestId('backup-browser-close')
                : page().locator('[data-testid="backup-browser"] .n-card-header__close')
        ).click();

        await ctx.ui().securityPart('私密笔记本');
        await page().getByTestId('vault-remove').click();
        await page().getByRole('button', { name: '删除私密笔记本', exact: true }).last().click();
        await reauthIfAsked(page().getByTestId('vault-section-create'));
        await expect(page().getByText('私密笔记本已删除')).toBeVisible();
        const status = (await (await page().request.get('/api/v1/vault', { headers: apiHeaders })).json()) as {
            exists: boolean;
        };
        expect(status.exists).toBe(false);
    });
}
