// 官网上 Web 版的截图，中英文各一套：桌面的八张（图表、目录、全屏阅读、深色、分享页、私密笔记本、设置、外部图片）
// 和手机浏览器的那张拼图。
// 界面语言和示例数据都是这种语言的（scripts/lib/samples.mjs），写到 app/assets/screenshots/<en|zh>/。
// 都是 2 倍图：拍的时候设备像素比是 2，转成无损 WebP（cwebp -lossless -z 9），官网上按一半的尺寸显示（utils/screenshots.ts）。
//
// 用法：`yarn shots:web [--lang en|zh-CN] [--port <端口>]`，不带 --lang 时两种语言都拍。
// 只转换、不拍：`yarn shots:web --convert-only [--lang en|zh-CN]`，把 .screenshots/web/<语言>/ 里拍好的原图重新拼、重新转。
// 每种语言起一个全新的本地实例（apps/mobile/tool/test-instance.ts，认领好；前端用 apps/web/.output/public 的现成构建，
// 没有时先在 apps/web 里 yarn build），拍完停掉。不带 --port 时实例自己找一个空闲的端口。
// 拼图要用 ffmpeg，转 WebP 要用 cwebp（libwebp 带的命令行，比 sharp 的无损档小 1%–2%）。
//
// 1. 登录（浏览器的语言是这种语言，登录页也就是这种语言），把实例的语言偏好设成它，用同步接口写进示例数据
//    （和网页自己的请求一样带会话 cookie 和 X-Requested-With）。
// 2. 桌面（1440×900，图片 2880×1800）：「发布流程」的预览（时序图、甘特图、思维导图）；「入职指南」开着目录栏；
//    深色的「发布流程」全屏阅读、开着目录；深色的富文本编辑器；「入职指南」的分享页（不带会话的新浏览器，宽屏的目录栏）；
//    设置 · 偏好；外部媒体设成「安全加载」，拍带外部图片的那篇（图片由实例向本机的小图床要，apps/web/e2e/image-host.mjs）；最后在创建向导里建私密笔记本（真的 Argon2id），建一个文件夹、两篇笔记，拍打开后的私密笔记本。
// 3. 手机（Playwright 的 Pixel 7，设备像素比换成 2）：登录、主页、笔记三张，原尺寸横着拼成一张。登录页上的访问地址换成 https://note.example.com
//    再拍：localhost 放在官网上不像真的在用。
// 原始的 PNG（和拼好的 mobile.png）放在 .screenshots/web/<语言>/（不入库）。分享卡片（app/assets/og-*.png）用这里拍的图表那张，见 scripts/og-image.mjs。
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium, devices } from '@playwright/test';
import { startImageHost } from '../../web/e2e/image-host.mjs';
import { SAMPLES } from './lib/samples.mjs';

const siteDir = resolve(import.meta.dirname, '..');
const repoRoot = resolve(siteDir, '../..');
/** 和 apps/mobile/tool/test-password.ts 的 TEST_PASSWORD 一致 */
const PASSWORD = 'correct horse battery staple 中文口令';
const SHOWN_ADDRESS = 'https://note.example.com';
/** 官网的语言 → 截图的目录 */
const DIRS = { en: 'en', 'zh-CN': 'zh' };
/** 2 倍图：官网上按一半的尺寸显示 */
const DEVICE_SCALE = 2;

const argv = process.argv.slice(2);
/** @param {string} name */
const option = (name) => {
    const index = argv.indexOf(name);
    return index === -1 ? null : (argv[index + 1] ?? null);
};
const only = option('--lang');
if (only !== null && !(only in SAMPLES)) throw new Error(`--lang must be one of ${Object.keys(SAMPLES).join(', ')}`);
const langs = /** @type {('en' | 'zh-CN')[]} */ (only ? [only] : ['zh-CN', 'en']);
const port = option('--port');
const convertOnly = argv.includes('--convert-only');
/** 桌面的八张（手机的那张另外拼） */
const DESKTOP_SHOTS = ['diagrams', 'outline', 'reader', 'dark', 'share', 'vault', 'settings', 'images'];

/** 这种语言的原图放在哪 @param {'en' | 'zh-CN'} lang */
const rawDirOf = (lang) => resolve(siteDir, `.screenshots/web/${lang}`);

/** @param {string} message */
const log = (message) => console.log(`[web-shots] ${message}`);

/**
 * 起一个全新的、认领好的本地实例，等它打印 READY。停的时候和按 Ctrl+C 一样（它自己停掉 wrangler、删掉临时数据）。
 *
 * @param {string} imageHost 代取外部图片时向这里要
 * @returns {Promise<{ url: string; stop: () => Promise<void> }>}
 */
function startInstance(imageHost) {
    const child = spawn(
        'node',
        [
            '--import',
            'tsx',
            'apps/mobile/tool/test-instance.ts',
            '--external-image-stub',
            imageHost,
            ...(port ? ['--port', port] : []),
        ],
        { cwd: repoRoot, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const exited = new Promise((done) => child.once('exit', done));
    const stop = async () => {
        if (child.exitCode === null) child.kill('SIGINT');
        await exited;
    };
    return new Promise((done, fail) => {
        let ready = false;
        createInterface({ input: /** @type {import('node:stream').Readable} */ (child.stdout) }).on('line', (line) => {
            console.log(line);
            const url = /READY (\S+)/.exec(line)?.[1];
            if (url && !ready) {
                ready = true;
                done({ url, stop });
            }
        });
        exited.then(() => {
            if (!ready) fail(new Error('the test instance exited before it was ready'));
        });
    });
}

/** UUID v7：前 48 位是毫秒时间，后面随机 */
function uuidv7() {
    const bytes = randomBytes(16);
    const now = BigInt(Date.now());
    for (let i = 0; i < 6; i++) bytes[i] = Number((now >> BigInt(8 * (5 - i))) & 0xffn);
    bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x70, 6);
    bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * 在页面里调接口（带会话 cookie 和网页自己的请求头）
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} method
 * @param {string} path
 * @param {unknown} body
 */
async function api(page, method, path, body) {
    const result = await page.evaluate(
        async ({ method, path, body }) => {
            const response = await fetch(path, {
                method,
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                body: JSON.stringify(body),
            });
            return { status: response.status, body: await response.json() };
        },
        { method, path, body },
    );
    if (result.status !== 200) throw new Error(`${method} ${path} failed: ${JSON.stringify(result)}`);
    return result.body;
}

/**
 * 示例数据的同步变更：文件夹，再按先后建笔记。一条一次推送（见 seed）。noteIds 是笔记的 key → id（分享页要用），photo 是带外部图片的那篇，拍到它时才推送
 *
 * @param {import('./lib/samples.mjs').Sample} sample
 */
function seedMutations(sample) {
    const folderIds = Object.fromEntries(sample.folders.map((folder) => [folder.key, uuidv7()]));
    /** @type {object[]} */
    const mutations = sample.folders.map((folder, index) => ({
        mutation_id: `site-${folderIds[folder.key]}`,
        type: 'folder.put',
        id: folderIds[folder.key],
        name: folder.name,
        parent_id: null,
        sort_key: `a${index}`,
    }));
    /** @type {Record<string, string>} */
    const noteIds = {};
    for (const note of sample.notes) {
        const id = uuidv7();
        noteIds[note.key] = id;
        mutations.push(createNote(note, id, folderIds));
    }
    const photo = createNote(sample.photo, uuidv7(), folderIds);
    return { mutations, noteIds, photo };
}

/**
 * 建一篇笔记的同步变更
 *
 * @param {import('./lib/samples.mjs').Note} note
 * @param {string} id
 * @param {Record<string, string>} folderIds
 */
function createNote(note, id, folderIds) {
    return {
        mutation_id: `site-${id}`,
        type: 'note.create',
        id,
        folder_id: note.folder ? folderIds[note.folder] : null,
        title: note.title,
        pinned: note.pinned ?? false,
        format: note.format,
        ...(note.doc ? { doc: JSON.stringify(note.doc) } : {}),
        markdown: note.markdown,
        excerpt: note.excerpt,
        schema_version: note.format === 'markdown' ? 0 : 3,
    };
}

/**
 * 登录。登录页上的访问地址换成示例域名，需要时先拍一张
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} base
 * @param {string | null} shotPath
 */
async function login(page, base, shotPath) {
    await page.goto(`${base}/`);
    const password = page.locator('[data-testid="password"] input, input[data-testid="password"]').first();
    await password.waitFor();
    if (shotPath) {
        await page.evaluate(
            ({ from, to }) => {
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                    if (node.nodeValue?.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
                }
            },
            { from: base, to: SHOWN_ADDRESS },
        );
        await page.waitForTimeout(300);
        await page.screenshot({ path: shotPath });
    }
    await password.fill(PASSWORD);
    await page.getByTestId('submit').click();
    await page.getByTestId('home-page').waitFor({ timeout: 60_000 });
}

/**
 * 认领之后的提醒（删掉 SETUP_TOKEN）之类的弹窗：关掉
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('./lib/samples.mjs').Sample} sample
 */
async function dismissNotices(page, sample) {
    const dismiss = page.getByRole('button', { name: sample.gotIt, exact: true });
    await page.waitForTimeout(800);
    if (await dismiss.isVisible()) {
        await dismiss.click();
        await dismiss.waitFor({ state: 'hidden' });
    }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} title
 */
const noteItem = (page, title) => page.getByTestId('note-item').filter({ hasText: title }).first();

/**
 * @param {'en' | 'zh-CN'} lang
 * @param {string} base
 * @param {import('@playwright/test').Browser} browser
 */
async function shoot(lang, base, browser) {
    const sample = SAMPLES[lang];
    const rawDir = rawDirOf(lang);
    mkdirSync(rawDir, { recursive: true });
    /** @param {string} key */
    const titleOf = (key) => {
        const note = sample.notes.find((candidate) => candidate.key === key);
        if (!note) throw new Error(`no sample note ${key}`);
        return note.title;
    };

    // ---- 桌面
    const desktop = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: DEVICE_SCALE,
        locale: sample.locale,
        colorScheme: 'light',
    });
    const page = await desktop.newPage();
    /** @param {string} name @param {import('@playwright/test').Locator | null} [hover] 停在它上面再拍 */
    const shot = async (name, hover = null) => {
        // 鼠标挪到右下角的空白处：停在列表上时会露出滚动条、悬停的底色。要露出悬停才有的东西时停在 hover 上
        if (hover) await hover.hover();
        else await page.mouse.move(1400, 880);
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${rawDir}/${name}.png` });
        log(`${lang}: ${name}`);
    };
    await login(page, base, null);
    await api(page, 'PATCH', '/api/v1/preferences', { language: lang });
    // 一条一次、隔一点时间：同一次推送里的修改时间一样，列表的先后就不固定了
    const { mutations, noteIds, photo } = seedMutations(sample);
    /** @param {object} mutation */
    const push = async (mutation) => {
        const pushed = await api(page, 'POST', '/api/v1/sync/push', { scope: 'normal', mutations: [mutation] });
        const failed = pushed.results?.filter((/** @type {{ status: string }} */ result) => result.status !== 'ok');
        if (failed?.length) throw new Error(`push failed: ${JSON.stringify(failed)}`);
    };
    for (const mutation of mutations) {
        await push(mutation);
        await page.waitForTimeout(30);
    }
    // 重新载入：界面换成这种语言，列表里有了示例数据。看「最新」：放进文件夹的笔记也列着
    await page.goto(`${base}/recent`);
    await page.locator(`html[lang="${sample.htmlLang}"]`).waitFor({ state: 'attached', timeout: 30_000 });
    await noteItem(page, titleOf('hike')).waitFor({ timeout: 30_000 });
    await dismissNotices(page, sample);

    // 图表：Markdown 笔记的预览
    await noteItem(page, titleOf('release')).click();
    await page.getByTestId('view-preview').click();
    await page.locator('.sn-diagram-svg svg').nth(2).waitFor({ timeout: 30_000 });
    await shot('diagrams');

    // 目录：「入职指南」开着目录栏，正在看的第一节高亮。拍完收起：展开与否记在这台设备上
    await noteItem(page, titleOf('guide')).click();
    await page.locator('[data-testid="rich-editor"] .ProseMirror h3').first().waitFor({ timeout: 30_000 });
    await page.getByTestId('view-actions').getByTestId('toggle-outline').click();
    const outline = page.getByTestId('outline-panel');
    // 第一节够长（samples.mjs 的 guideNote），在最上面时高亮的是它（展开目录栏、正文变窄后编辑器自己会重算）
    await page.waitForFunction(
        () =>
            document
                .querySelector('[data-testid="outline-panel"] [data-testid="outline-item"]')
                ?.getAttribute('data-active') === 'true',
        null,
        { timeout: 10_000 },
    );
    await shot('outline');
    await page.getByTestId('view-actions').getByTestId('toggle-outline').click();
    await outline.waitFor({ state: 'detached' });

    // 深色（外观跟随系统，不用刷新）：「发布流程」的全屏阅读，开着目录；富文本编辑器
    await page.emulateMedia({ colorScheme: 'dark' });
    await noteItem(page, titleOf('release')).click();
    await page.locator('.sn-diagram-svg svg').nth(2).waitFor({ timeout: 30_000 });
    await page.getByTestId('view-actions').getByTestId('open-reading').click();
    const reading = page.getByTestId('reading-layer');
    await reading.waitFor();
    await reading.getByTestId('reading-toggle-outline').click();
    await reading.locator('.sn-diagram-svg svg').nth(1).waitFor({ timeout: 30_000 });
    await shot('reader');
    // 阅读层的目录和编辑页的目录栏共用「展开与否」：收起再退出，后面几张不带目录栏
    await reading.getByTestId('reading-toggle-outline').click();
    await reading.getByTestId('reading-close').click();
    await reading.waitFor({ state: 'detached' });
    await page.getByTestId('outline-panel').waitFor({ state: 'detached' });
    await noteItem(page, titleOf('meeting')).click();
    await page.locator('[data-testid="rich-editor"] .katex').first().waitFor({ timeout: 30_000 });
    // 鼠标停在代码块上：右上角露出语言名和「复制」
    await shot('dark', page.locator('[data-testid="rich-editor"] pre').first());
    await page.emulateMedia({ colorScheme: 'light' });

    // 分享页：「入职指南」分享出去，在不带会话的新浏览器里打开（宽屏时目录在右侧一栏）
    const shared = await api(page, 'POST', `/api/v1/notes/${noteIds.guide}/shares`, { expires_in_hours: 72 });
    const visitor = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: DEVICE_SCALE,
        locale: sample.locale,
        colorScheme: 'light',
    });
    const sharePage = await visitor.newPage();
    await sharePage.goto(shared.url);
    await sharePage.getByTestId('share-content').locator('h3').first().waitFor({ timeout: 30_000 });
    await sharePage.getByTestId('share-outline').waitFor();
    await sharePage.mouse.move(1400, 880);
    await sharePage.waitForTimeout(600);
    await sharePage.screenshot({ path: `${rawDir}/share.png` });
    await visitor.close();
    log(`${lang}: share`);

    // 设置
    await page.goto(`${base}/settings/preferences`);
    await page.getByTestId('settings-preferences').waitFor();
    await shot('settings');

    // 外部图片：「安全加载」时图片由实例代取、直接显示，视频等着点
    await api(page, 'PATCH', '/api/v1/preferences', { external_media_normal: 'proxy' });
    await push(photo);
    await page.goto(`${base}/recent`);
    await noteItem(page, sample.photo.title).click();
    await page.getByTestId('view-preview').click();
    await page.waitForFunction(
        () =>
            [...document.querySelectorAll('img')].some(
                (img) => img.src.includes('/external-images?') && img.naturalWidth > 0,
            ),
        null,
        { timeout: 30_000 },
    );
    await shot('images');

    // 私密笔记本：创建向导，再建一个文件夹、两篇笔记
    await page.goto(`${base}/`);
    await page.getByTestId('home-page').waitFor();
    await page.getByTestId('open-vault').click();
    /** @param {string} testId */
    const field = (testId) => page.locator(`[data-testid="${testId}"] input`).first();
    await page.getByTestId('vault-create').waitFor();
    await field('vault-new-password').fill(sample.vault.password);
    await field('vault-new-password-confirm').fill(sample.vault.password);
    await page.getByTestId('vault-create-next').click();
    await page.getByTestId('recovery-key').waitFor({ timeout: 60_000 });
    const groups = (await page.getByTestId('recovery-group').allTextContents()).map((group) => group.trim());
    await page.getByTestId('recovery-saved').click();
    await page.getByTestId('vault-create-to-confirm').click();
    for (const confirm of await page.getByTestId('recovery-confirm-input').all()) {
        await confirm.locator('input').fill(groups[Number(await confirm.getAttribute('data-group'))] ?? '');
    }
    await page.getByTestId('vault-create-finish').click();
    const reauth = page.getByTestId('reauth-dialog');
    const badge = page.getByTestId('vault-badge');
    await reauth.or(badge).first().waitFor({ timeout: 60_000 });
    if (await reauth.isVisible()) {
        await page.locator('[data-testid="reauth-password"] input').fill(PASSWORD);
        await page.locator('[data-testid="reauth-password"] input').press('Enter');
    }
    await badge.waitFor({ timeout: 60_000 });
    await page.getByTestId('folder-create').click();
    await page.locator('[data-testid="folder-name"] input').fill(sample.vault.folder);
    await page.locator('[data-testid="folder-name"] input').press('Enter');
    const saveState = page.getByTestId('save-state');
    for (const note of sample.vault.notes) {
        if (note.inFolder) await page.getByTestId('folder-node').filter({ hasText: sample.vault.folder }).click();
        else await page.getByTestId('folder-root').click();
        await page.getByTestId('note-create').click();
        const body = page.locator('[data-testid="rich-editor"] .ProseMirror');
        await body.waitFor();
        await page.locator('[data-testid="note-title"] input').fill(note.title);
        await body.click();
        for (const [index, line] of note.body.entries()) {
            if (index > 0) await page.keyboard.press('Enter');
            await page.keyboard.type(line);
        }
        await page.waitForFunction(
            () => document.querySelector('[data-testid="save-state"]')?.getAttribute('data-state') === 'clean',
            null,
            { timeout: 30_000 },
        );
    }
    await page.getByTestId('folder-root').click();
    // 最后建的那篇（在最外层）
    await noteItem(page, sample.vault.notes.at(-1)?.title ?? '').click();
    await saveState.waitFor();
    await page.locator('[data-testid="rich-editor"] .ProseMirror').blur();
    await shot('vault');
    await desktop.close();

    // ---- 手机
    const phone = await browser.newContext({
        ...devices['Pixel 7'],
        deviceScaleFactor: DEVICE_SCALE,
        locale: sample.locale,
        colorScheme: 'light',
    });
    const mobile = await phone.newPage();
    await login(mobile, base, `${rawDir}/1-login.png`);
    await mobile.getByTestId('folder-node').first().waitFor({ timeout: 30_000 });
    await dismissNotices(mobile, sample);
    await mobile.screenshot({ path: `${rawDir}/2-home.png` });
    await mobile.getByTestId('recent-notes').click();
    await noteItem(mobile, titleOf('hike')).click();
    await mobile.locator('[data-testid="rich-editor"] .ProseMirror li').first().waitFor({ timeout: 30_000 });
    await mobile.waitForTimeout(800);
    await mobile.screenshot({ path: `${rawDir}/3-note.png` });
    await phone.close();
    log(`${lang}: mobile`);
}

/**
 * 把这种语言拍好的原图转成官网用的无损 WebP：桌面八张，手机的三张先拼成一张
 * @param {'en' | 'zh-CN'} lang
 */
function publish(lang) {
    const rawDir = rawDirOf(lang);
    const targetDir = resolve(siteDir, `app/assets/screenshots/${DIRS[lang]}`);
    mkdirSync(targetDir, { recursive: true });
    for (const name of DESKTOP_SHOTS) toWebp(lang, `${rawDir}/${name}.png`, `${targetDir}/${name}.webp`);
    composeMobile(rawDir, `${rawDir}/mobile.png`);
    toWebp(lang, `${rawDir}/mobile.png`, `${targetDir}/mobile.webp`);
    log(`${lang}: wrote ${targetDir}`);
}

/**
 * 转成无损 WebP（-z 9：最慢、最小的无损档），打印大小
 * @param {string} lang
 * @param {string} source
 * @param {string} target
 */
function toWebp(lang, source, target) {
    execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', source, '-o', target]);
    log(`${lang}: ${target.slice(siteDir.length + 1)} ${statSync(target).size} bytes`);
}

/**
 * PNG 的宽高（文件头 IHDR 里）
 * @param {string} file
 */
function pngSize(file) {
    const bytes = readFileSync(file);
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/**
 * 手机的三张按原尺寸横着拼，中间留空，背景透明（官网上放在 16:10 的框里，框的底色深浅色各有一套）。
 * 空的宽度是手机截图高的 1/20 左右，取偶数：2 倍图按一半显示，宽高都要是偶数
 *
 * @param {string} rawDir
 * @param {string} target
 */
function composeMobile(rawDir, target) {
    const { width, height } = pngSize(`${rawDir}/1-login.png`);
    const gap = 2 * Math.round(height / 40);
    const canvas = { width: width * 3 + gap * 4, height: height + gap * 2 };
    execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-i',
        `${rawDir}/1-login.png`,
        '-i',
        `${rawDir}/2-home.png`,
        '-i',
        `${rawDir}/3-note.png`,
        '-filter_complex',
        [
            // overlay 默认在 yuv420 里叠（有损），换成 RGB
            `color=c=white@0:s=${canvas.width}x${canvas.height},format=rgba[bg]`,
            `[bg][0]overlay=${gap}:${gap}:format=rgb[a]`,
            `[a][1]overlay=${gap * 2 + width}:${gap}:format=rgb[ab]`,
            `[ab][2]overlay=${gap * 3 + width * 2}:${gap}:format=rgb,format=rgba[out]`,
        ].join(';'),
        '-map',
        '[out]',
        '-frames:v',
        '1',
        target,
    ]);
}

if (convertOnly) {
    for (const lang of langs) publish(lang);
} else {
    const browser = await chromium.launch();
    const imageHost = await startImageHost();
    try {
        for (const lang of langs) {
            const instance = await startInstance(imageHost.url);
            try {
                await shoot(lang, instance.url, browser);
            } finally {
                await instance.stop();
            }
            publish(lang);
        }
    } finally {
        await browser.close();
        await imageHost.close();
    }
}
log('done');
