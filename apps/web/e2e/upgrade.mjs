// 升级测试的入口：yarn e2e:upgrade [--from <版本>] [--keep-old] [--skip-build]
//
// 从上一个版本升级，数据完好（docs/17-testing.md）。做这几件事：
//   1. 用 git worktree 把旧版本检出到临时目录，安装依赖、构建前端（e2e/worktree.mjs，和 App 的兼容测试共用）。
//      旧版本默认是最新的 v* 标签（HEAD 自己就是这个标签时取再前一个）；没有更早的标签时要用 --from 指定。
//   2. 在一个新的数据目录上应用旧版本的迁移，启动旧版本（带本地模拟的 R2），
//      让旧版本跑它自己的端到端流程（只跑桌面视口）。跑完之后实例里有文件夹、两种笔记、附件、分享、备份、回收站……
//      主密码由这里指定（E2E_PASSWORD）。
//   3. 当前版本的 Playwright 用旧版本的界面登录，记下数据的快照和浏览器的登录状态（e2e/upgrade/before.spec.ts）。
//   4. 停掉旧版本，在同一个数据目录上应用当前的迁移，在同一个端口上启动当前版本（规范源不变）。
//   5. 用升级前的登录状态打开，核对数据、旧笔记、新功能（e2e/upgrade/after.spec.ts，桌面和移动各一轮）。
//   6. 无论成败，结束全部进程，删掉数据目录、生成的配置、复制过去的 .dev.vars；不带 --keep-old 时删掉工作树。
//
// --keep-old：留下旧版本的工作树（装好的依赖和构建），下次同一个版本直接用，省掉几分钟。
// --skip-build：不重新构建当前版本的前端，用已有的构建。
// 要构建两个版本，耗时较长，不放进 CI；发布之前跑（docs/16-deployment.md 第 7 节）。
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { overlay } from '../../../scripts/deploy-config.mjs';
import { declaresR2, withR2 } from '../../../scripts/r2-binding.mjs';
import { chainUrlVar } from './chains.mjs';
import { startImageHost } from './image-host.mjs';
import { freePort, launch, PUBLIC_HOST, readDevVars, removeDir, runWrangler, stop } from './local-instance.mjs';
import { childEnv, git, prepareWorktree, removeWorktree, repoRoot, sh } from './worktree.mjs';

const webDir = resolve(import.meta.dirname, '..');
const resultsDir = join(webDir, 'e2e/.results/upgrade');
const wranglerBin = join(repoRoot, 'node_modules/wrangler/bin/wrangler.js');
const playwrightBin = join(repoRoot, 'node_modules/@playwright/test/cli.js');
/** 邮件通知的收发地址：和 e2e/run.mjs 给桌面实例配的一样，旧版本自己的 notify.steps.ts 核对它们 */
const MAIL = { from: 'securenote@example.com', to: 'owner@example.com' };

const args = process.argv.slice(2);
const keepOld = args.includes('--keep-old');
const skipBuild = args.includes('--skip-build');
const fromIndex = args.findIndex((arg) => arg === '--from' || arg.startsWith('--from='));
const fromArg = fromIndex < 0 ? '' : (args[fromIndex] ?? '');
const fromRef = fromArg.startsWith('--from=') ? fromArg.slice('--from='.length) : (args[fromIndex + 1] ?? '');

/** @param {string} message */
const log = (message) => console.log(`[e2e:upgrade] ${message}`);

/** 从哪个版本升级：--from 指定的；否则最新的 v* 标签（不是 HEAD 自己）；都没有时报错 */
function resolveFrom() {
    if (fromIndex >= 0) {
        if (!fromRef) throw new Error('--from needs a git ref, e.g. --from v1.1.0-beta.1');
        return fromRef;
    }
    const head = git(['rev-parse', 'HEAD']);
    // 两个 versionsort.suffix 让同号的 beta 排在 rc 前面、rc 排在正式版前面（默认的版本排序把带后缀的当成更新的）
    const tags = git([
        '-c',
        'versionsort.suffix=-beta',
        '-c',
        'versionsort.suffix=-rc',
        'tag',
        '--list',
        'v*',
        '--sort=-v:refname',
    ])
        .split('\n')
        .filter(Boolean);
    const from = tags.find((tag) => git(['rev-list', '-n', '1', tag]) !== head);
    if (!from) throw new Error('no earlier v* tag to upgrade from; pass --from <git ref>');
    return from;
}

/**
 * 运行 Playwright（某一份），等它结束，返回退出码。
 * @param {string} bin
 * @param {string[]} playwrightArgs
 * @param {string} cwd
 * @param {Record<string, string>} env
 * @returns {Promise<number>}
 */
function playwright(bin, playwrightArgs, cwd, env) {
    const child = spawn(process.execPath, [bin, 'test', ...playwrightArgs], {
        cwd,
        stdio: 'inherit',
        env: childEnv(env),
    });
    return new Promise((done) => child.once('exit', (code) => done(code ?? 1)));
}

// ---------------------------------------------------------------- 旧版本

/**
 * 实例的配置：某个版本的 wrangler.jsonc 加上 R2 绑定（启用附件），再配上发信绑定和收发地址（和那个版本自己的端到端
 * 给桌面实例配的一样，邮件通知的用例要用），在本地是模拟的；代取外部图片时向本机的小图床要。
 * 写在那个版本的根目录下，配置里的相对路径（Worker 的入口、静态资源）按它算。
 * @param {string} root
 * @param {string} name
 * @param {string} imageHostUrl
 */
async function instanceConfig(root, name, imageHostUrl) {
    const { experimental_readRawConfig: readRawConfig } = await import('wrangler');
    const { rawConfig } = readRawConfig({ config: join(root, 'wrangler.jsonc') });
    const base = declaresR2(rawConfig) ? rawConfig : withR2(rawConfig);
    const config = overlay(base, {
        send_email: [{ name: 'MAILER', destination_address: MAIL.to }],
        vars: { NOTIFY_FROM: MAIL.from, NOTIFY_TO: MAIL.to, EXTERNAL_IMAGE_STUB: imageHostUrl },
    });
    const file = join(root, `wrangler.e2e-${name}.jsonc`);
    writeFileSync(file, `${JSON.stringify(config, null, 4)}\n`);
    return file;
}

// ---------------------------------------------------------------- 主流程

/** 结束时要清理的东西 */
const cleanup = {
    /** @type {import('./local-instance.mjs').Instance | null} */
    instance: null,
    /** @type {string | null} */
    persistDir: null,
    /** @type {string[]} */
    files: [],
    /** @type {string | null} */
    worktree: null,
    /** @type {Awaited<ReturnType<typeof startImageHost>> | null} */
    imageHost: null,
};

async function cleanUp() {
    /** @type {string[]} */
    const problems = [];
    if (cleanup.instance) problems.push(...(await stop(cleanup.instance, log)));
    await cleanup.imageHost?.close();
    if (cleanup.persistDir) problems.push(...removeDir(cleanup.persistDir, 'data directory'));
    for (const file of cleanup.files) rmSync(file, { force: true });
    if (cleanup.worktree && !keepOld) {
        removeWorktree(cleanup.worktree);
        if (existsSync(cleanup.worktree)) problems.push(`worktree not removed: ${cleanup.worktree}`);
    }
    return problems;
}

/** @type {Promise<string[]> | null} */
let cleaning = null;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
        log(`received ${signal}, cleaning up`);
        (cleaning ??= cleanUp()).finally(() => process.exit(130));
    });
}

/** @returns {Promise<number>} */
async function main() {
    const { setupToken } = readDevVars(repoRoot);
    rmSync(resultsDir, { recursive: true, force: true });
    mkdirSync(resultsDir, { recursive: true });

    const ref = resolveFrom();
    const sha = git(['rev-parse', `${ref}^{commit}`]);
    log(`upgrading from ${ref} (${sha.slice(0, 12)}) to the working tree`);

    if (!skipBuild) {
        log('building the current web app');
        sh('yarn build', webDir);
    }
    const oldDir = prepareWorktree(sha, { reuse: keepOld, log });
    cleanup.worktree = oldDir;
    // 两个版本用同一份机密：会话和各种校验值都是拿 INSTANCE_SECRET 算的
    const oldDevVars = join(oldDir, '.dev.vars');
    copyFileSync(join(repoRoot, '.dev.vars'), oldDevVars);
    cleanup.files.push(oldDevVars);

    const persistDir = mkdtempSync(join(tmpdir(), 'securenote-upgrade-data-'));
    cleanup.persistDir = persistDir;
    const port = await freePort();
    const url = `http://${PUBLIC_HOST}:${port}`;
    const password = `升级测试-${Math.random().toString(36).slice(2, 12)}`;
    const env = { E2E_UPGRADE_URL: url, E2E_UPGRADE_PASSWORD: password };

    const imageHost = await startImageHost();
    cleanup.imageHost = imageHost;

    // ---- 旧版本
    const old = { wranglerBin: join(oldDir, 'node_modules/wrangler/bin/wrangler.js'), cwd: oldDir };
    const oldConfig = await instanceConfig(oldDir, 'upgrade', imageHost.url);
    cleanup.files.push(oldConfig);
    log('old version: applying its migrations to a fresh data directory');
    const oldMigrate = runWrangler(old, [
        'd1',
        'migrations',
        'apply',
        'DB',
        '--local',
        '--persist-to',
        persistDir,
        '-c',
        oldConfig,
    ]);
    if (oldMigrate.status !== 0)
        throw new Error(`old version: migration failed\n${oldMigrate.stdout}\n${oldMigrate.stderr}`);
    /** @type {import('./local-instance.mjs').Instance} */
    const oldInstance = {
        name: 'old',
        persistDir,
        ownsPersistDir: false,
        port,
        inspectorPort: await freePort(),
        url,
        child: null,
    };
    cleanup.instance = oldInstance;
    log(`old version: starting wrangler dev → ${url}`);
    await launch(oldInstance, {
        ...old,
        configFile: oldConfig,
        logFile: join(resultsDir, 'wrangler-old.log'),
        claimed: false,
    });

    log('old version: running its own library chain (desktop) to fill the instance with data');
    // 每条链都从全新的实例开始，一个实例只能跑一条：library 有文件夹、笔记、附件、备份；分享由 before.spec.ts 补建。
    // 私密笔记本那条不跑，升级之后的核对里要自己新建
    const oldFlow = await playwright(
        join(oldDir, 'node_modules/@playwright/test/cli.js'),
        ['--project=desktop-library'],
        join(oldDir, 'apps/web'),
        {
            [chainUrlVar('desktop', 'library')]: url,
            E2E_SETUP_TOKEN: setupToken,
            E2E_PASSWORD: password,
            E2E_IMAGE_HOST: imageHost.url,
            E2E_DESKTOP_LOG: join(resultsDir, 'wrangler-old.log'),
        },
    );
    if (oldFlow !== 0) throw new Error(`the old version's end-to-end flow failed (exit code ${oldFlow})`);

    log('old version: taking a snapshot through its UI');
    const snapshot = await playwright(
        playwrightBin,
        ['-c', 'playwright.upgrade.config.ts', '--project=before'],
        webDir,
        env,
    );
    if (snapshot !== 0) return snapshot;

    const stopped = await stop(oldInstance, log);
    cleanup.instance = null;
    if (stopped.length > 0) throw new Error(stopped.join('; '));

    // ---- 当前版本：同一个数据目录、同一个端口
    const current = { wranglerBin, cwd: repoRoot };
    const currentConfig = await instanceConfig(repoRoot, 'upgrade', imageHost.url);
    cleanup.files.push(currentConfig);
    log('current version: applying the new migrations to the same data directory');
    const migrate = runWrangler(current, [
        'd1',
        'migrations',
        'apply',
        'DB',
        '--local',
        '--persist-to',
        persistDir,
        '-c',
        currentConfig,
    ]);
    writeFileSync(join(resultsDir, 'migrate-current.log'), `${migrate.stdout}\n${migrate.stderr}`);
    if (migrate.status !== 0)
        throw new Error(`current version: migration failed\n${migrate.stdout}\n${migrate.stderr}`);
    /** @type {import('./local-instance.mjs').Instance} */
    const newInstance = { ...oldInstance, name: 'current', inspectorPort: await freePort(), child: null };
    cleanup.instance = newInstance;
    log(`current version: starting wrangler dev → ${url}`);
    await launch(newInstance, {
        ...current,
        configFile: currentConfig,
        logFile: join(resultsDir, 'wrangler-current.log'),
        claimed: true,
    });

    log('current version: checking the data and the UI');
    return playwright(
        playwrightBin,
        ['-c', 'playwright.upgrade.config.ts', '--project=after-desktop', '--project=after-mobile'],
        webDir,
        env,
    );
}

let exitCode = 1;
try {
    exitCode = await main();
} catch (error) {
    console.error(`[e2e:upgrade] ${error instanceof Error ? error.message : error}`);
} finally {
    const problems = await (cleaning ??= cleanUp());
    for (const problem of problems) console.error(`[e2e:upgrade] incomplete cleanup: ${problem}`);
    if (problems.length > 0 && exitCode === 0) exitCode = 1;
}
log(exitCode === 0 ? 'all passed' : `failed (exit code ${exitCode})`);
process.exit(exitCode);
