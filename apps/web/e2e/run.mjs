// 端到端测试的入口：yarn workspace @securenote/web e2e
//
// 做四件事：
//   1. 构建前端（除非带 --skip-build）。
//   2. 用例分成几条互不依赖的链（e2e/chains.mjs），每个视口的每条链各起一个全新的本地实例：
//      新的数据库目录、应用迁移、启动 wrangler dev。vault 那条链另外再起一个全新的实例给恢复演练导入用（--iphone、--safari 时不起）。
//      所有实例同时准备、同时启动，各条链在 Playwright 里同时跑。
//      用的是仓库根目录的 wrangler.jsonc 加上 R2 绑定（启用附件，R2 是本地模拟的），
//      静态资源和 API 同源，与线上的结构一致。桌面 shell 链的实例还配了邮件通知（本地模拟的发信绑定，
//      邮件存成文件，路径打印在 e2e/.results/wrangler-desktop-shell.log 里）；移动的不配，看「未配置」的样子。
//      每条链都要从「未认领」开始，而一个实例只能认领一次，所以每条链一个实例。
//      另起一个本机的小图床（e2e/image-host.mjs），实例代取外部图片时向它要。
//   3. 运行 Playwright。
//   4. 无论成败，把自己启动的进程连同子进程全部结束，确认端口已经释放，删掉临时目录。
//
// 用法：node e2e/run.mjs [--skip-build] [--iphone | --safari] [--dark] [--project=…] [--until <文字>] [传给 playwright test 的其它参数]
// --project=desktop 或 mobile：只跑一个视口；--project=desktop-library 这样的「视口-链」只跑那一条链。
//   可以写几个（--project=desktop --project=mobile-vault）。只起选中的那几条链的实例。
// --until <文字>：只跑标题里含这段文字的用例所在的那条链，那条用例跑完就停，后面的跳过（前面的照常跑，给它准备数据）。
//   每条链是一条按顺序走的流程，不能单跑中间的一条；改的是靠前的功能时用它，再配上 --project=desktop 或 mobile。
// --dark：浏览器报告系统是深色（应用默认跟随系统），整套流程的截图都是深色的，文件名带 -dark，不覆盖浅色的。
// --iphone：移动视口改用 WebKit 和 iPhone 的设备参数（默认是 Chromium 和 Pixel 7），只跑移动视口。
// --safari：桌面视口改用 WebKit（桌面 Safari 的引擎），只跑桌面视口。
//   这两种的实例用 https（wrangler 自签的证书）：会话 cookie 带 __Host- 前缀、要求 Secure，
//   Chromium 把 http://localhost 当作安全的来源，WebKit 不这么认，http 上存不下 cookie。
// 第一次用之前要装一次 WebKit：node node_modules/@playwright/test/cli.js install webkit（在仓库根目录）。
// 机密取自仓库根目录的 .dev.vars（本地开发用的那一份），不会打印出来。
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { overlay } from '../../../scripts/deploy-config.mjs';
import { declaresR2, withR2 } from '../../../scripts/r2-binding.mjs';
import { CHAINS, chainUrlVar, VIEWPORTS } from './chains.mjs';
import { startImageHost } from './image-host.mjs';
import {
    freePorts,
    launch,
    PUBLIC_HOST,
    readDevVars,
    runWranglerAsync,
    stop,
    withAuthLimit,
} from './local-instance.mjs';

/** @typedef {import('./chains.mjs').Viewport} Viewport */
/** @typedef {import('./chains.mjs').Chain} Chain */

const webDir = resolve(import.meta.dirname, '..');
const repoRoot = resolve(webDir, '../..');
const e2eDir = join(webDir, 'e2e');
const resultsDir = join(e2eDir, '.results');
const wranglerBin = join(repoRoot, 'node_modules/wrangler/bin/wrangler.js');
const playwrightBin = join(repoRoot, 'node_modules/@playwright/test/cli.js');

const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const iphone = args.includes('--iphone');
const safari = args.includes('--safari');
const dark = args.includes('--dark');
/** 用 WebKit 跑的是哪一种；空的是默认的 Chromium */
const webkit = iphone ? 'iphone' : safari ? 'safari' : '';

/**
 * 取出一个带值的参数（--name 值 或 --name=值，可以出现几次），返回它的值和剩下的参数
 * @param {string[]} list
 * @param {string} name
 * @returns {{ values: string[], rest: string[] }}
 */
function takeOption(list, name) {
    /** @type {string[]} */
    const values = [];
    /** @type {string[]} */
    const rest = [];
    for (let i = 0; i < list.length; i++) {
        const arg = list[i] ?? '';
        if (arg.startsWith(`${name}=`)) values.push(arg.slice(name.length + 1));
        else if (arg === name) {
            // --project 后面可以跟几个名字
            while (i + 1 < list.length && !(list[i + 1] ?? '').startsWith('-')) {
                values.push(list[++i] ?? '');
                if (name !== '--project') break;
            }
        } else rest.push(arg);
    }
    return { values, rest };
}

const untilOption = takeOption(args, '--until');
const until = untilOption.values.at(-1) ?? '';
const projectOption = takeOption(untilOption.rest, '--project');
// --project 在这里换算成要起哪些链的实例；playwright.config.ts 只定义起了实例的项目，不用再传给 Playwright
const playwrightArgs = projectOption.rest.filter(
    (arg) => !['--skip-build', '--iphone', '--safari', '--dark'].includes(arg),
);

/**
 * 这次要跑的「视口-链」。--project 写视口（desktop、mobile）或「视口-链」（desktop-library）；不写时全部。
 * --iphone 只跑移动视口，--safari 只跑桌面视口；--until 只跑含有那条用例的链
 * @returns {{ viewport: Viewport, chain: Chain }[]}
 */
function selectedRuns() {
    /** @type {{ viewport: Viewport, chain: Chain }[]} */
    const all = VIEWPORTS.flatMap((viewport) => CHAINS.map((chain) => ({ viewport, chain })));
    let runs = all;
    if (projectOption.values.length > 0) {
        const names = projectOption.values.flatMap((value) => value.split(','));
        for (const name of names) {
            if (!all.some(({ viewport, chain }) => name === viewport || name === `${viewport}-${chain}`)) {
                throw new Error(
                    `--project=${name}: not a viewport (${VIEWPORTS.join(', ')}) or viewport-chain (e.g. desktop-${CHAINS[0]})`,
                );
            }
        }
        runs = all.filter(({ viewport, chain }) =>
            names.some((name) => name === viewport || name === `${viewport}-${chain}`),
        );
    }
    if (iphone && safari) throw new Error('--iphone and --safari cannot be used together');
    if (webkit) runs = runs.filter(({ viewport }) => viewport === (iphone ? 'mobile' : 'desktop'));
    if (until) {
        const chains = chainsContaining(until);
        if (chains.length === 0) throw new Error(`--until: no test title contains "${until}"`);
        runs = runs.filter(({ chain }) => chains.includes(chain));
    }
    if (runs.length === 0) throw new Error('nothing selected: check --project, --iphone, --safari and --until');
    return runs;
}

/**
 * 源码里含有这段文字的链：链自己的 <链>.spec.ts 和它引入的 *.steps.ts
 * @param {string} text
 * @returns {Chain[]}
 */
function chainsContaining(text) {
    return CHAINS.filter((chain) => {
        const spec = readFileSync(join(e2eDir, `${chain}.spec.ts`), 'utf8');
        const steps = [...spec.matchAll(/from '\.\/([\w-]+\.steps)'/g)].map((match) =>
            readFileSync(join(e2eDir, `${match[1]}.ts`), 'utf8'),
        );
        return [spec, ...steps].some((source) => source.includes(text));
    });
}

/** @param {string} message */
const log = (message) => console.log(`[e2e] ${message}`);

// ---------------------------------------------------------------- 实例

/**
 * 已经启动、需要在结束时清理的实例。
 * @type {import('./local-instance.mjs').Instance[]}
 */
const instances = [];

/**
 * 起一个全新的实例：新的数据库目录、应用迁移、启动 wrangler dev，等到接口可用。几个实例可以同时调用。
 * @param {string} name
 * @param {{ port: number, inspectorPort: number }} ports 事先分好的端口（freePorts）
 * @param {{ attachments?: boolean, mail?: boolean, authLimit?: number | null, https?: boolean, vars?: Record<string, string> }} [options]
 *   attachments 为真时启用附件（本地模拟的 R2）；mail 为真时配上邮件通知（本地模拟的发信绑定）；
 *   authLimit 是认证接口每分钟放行几次（null 时照 wrangler.jsonc）；
 *   https 为真时用 wrangler 自签的证书提供 https；vars 是额外的环境变量
 */
async function startInstance(
    name,
    { port, inspectorPort },
    { attachments = false, mail = false, authLimit = null, https = false, vars = {} } = {},
) {
    /** @type {import('./local-instance.mjs').Instance} */
    const instance = {
        name,
        persistDir: mkdtempSync(join(tmpdir(), `securenote-e2e-${name}-`)),
        ownsPersistDir: true,
        port,
        inspectorPort,
        url: `${https ? 'https' : 'http'}://${PUBLIC_HOST}:${port}`,
        child: null,
    };
    instances.push(instance);
    const where = { wranglerBin, cwd: repoRoot };
    const configFile =
        attachments || mail || authLimit !== null ? await instanceConfig(name, { attachments, mail, authLimit }) : null;

    const migrate = await runWranglerAsync(where, [
        'd1',
        'migrations',
        'apply',
        'DB',
        '--local',
        '--persist-to',
        instance.persistDir,
        ...(configFile ? ['-c', configFile] : []),
    ]);
    if (migrate.status !== 0) {
        throw new Error(`${name}: migration failed\n${migrate.stdout}\n${migrate.stderr}`);
    }

    await launch(instance, {
        ...where,
        configFile,
        logFile: join(resultsDir, `wrangler-${name}.log`),
        claimed: false,
        https,
        vars,
    });
    log(`${name}: ready → ${instance.url}`);
    return instance;
}

/** 给实例生成的配置文件，结束时删掉 */
/** @type {string[]} */
const configFiles = [];
/** 桌面 shell 链的实例的邮件通知用的收发地址。e2e/notify.steps.ts 里核对它们 */
const MAIL = { from: 'securenote@example.com', to: 'owner@example.com' };

/**
 * 各条链的实例放宽认证接口的限流，每分钟这么多次（线上是 5 次，见 local-instance.mjs 的 withAuthLimit）：
 * 一条链里认领、登录、Passkey 登录、再次验证加起来，一分钟内会超过 5 次
 */
const AUTH_LIMIT = 30;

/**
 * 一个实例自己的配置：根目录的 wrangler.jsonc，带附件时加上 R2 绑定（账号开通了 R2 时部署脚本做的那一步，
 * scripts/deploy.mjs），带邮件通知时加上发信绑定和收发地址（docs/16-deployment.md 第 5.3 节的配置步骤），
 * authLimit 不是 null 时放宽认证接口的限流。本地运行时 R2 和发信都是模拟的。什么都不带的实例直接用 wrangler.jsonc。
 * @param {string} name
 * @param {{ attachments: boolean, mail: boolean, authLimit: number | null }} options
 * @returns {Promise<string>} 配置文件的路径
 */
async function instanceConfig(name, { attachments, mail, authLimit }) {
    const { experimental_readRawConfig: readRawConfig } = await import('wrangler');
    const { rawConfig } = readRawConfig({ config: join(repoRoot, 'wrangler.jsonc') });
    if (declaresR2(rawConfig))
        throw new Error('wrangler.jsonc must not declare r2_buckets (see scripts/r2-binding.mjs)');
    const withBucket = attachments ? withR2(rawConfig) : rawConfig;
    const base = authLimit === null ? withBucket : withAuthLimit(withBucket, authLimit);
    // 发信的配置和主人写在部署配置里的一样，用同一套叠加规则加上去（scripts/deploy-config.mjs）
    const config = mail
        ? overlay(base, {
              send_email: [{ name: 'MAILER', destination_address: MAIL.to }],
              vars: { NOTIFY_FROM: MAIL.from, NOTIFY_TO: MAIL.to },
          })
        : base;
    const file = join(repoRoot, `wrangler.e2e-${name}.jsonc`);
    writeFileSync(file, `${JSON.stringify(config, null, 4)}\n`);
    configFiles.push(file);
    return file;
}

/** 本机的小图床，结束时关掉 */
/** @type {Awaited<ReturnType<typeof startImageHost>> | null} */
let imageHost = null;

/** 结束所有实例和小图床，确认清理干净。返回发现的问题，没有问题时是空数组。 */
async function stopInstances() {
    const stopping = instances.splice(0);
    const problems = (await Promise.all(stopping.map((instance) => stop(instance, log)))).flat();
    await imageHost?.close();
    for (const file of configFiles) rmSync(file, { force: true });
    return problems;
}

// ---------------------------------------------------------------- 主流程

/** @type {Promise<string[]> | null} */
let cleaning = null;
const cleanup = () => (cleaning ??= stopInstances());

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
        log(`received ${signal}, cleaning up`);
        cleanup().finally(() => process.exit(130));
    });
}

/**
 * 清掉上一次同一类运行留下的结果，别的类不动：默认、--dark、--iphone、--safari 的截图各自带不同的前缀，
 * 这样浅色和深色的截图可以同时留着对比。失败的附件、实例日志每次都清
 */
function clearResults() {
    mkdirSync(resultsDir, { recursive: true });
    const variant = `${webkit ? `-${webkit}` : ''}${dark ? '-dark' : ''}`;
    const variantTags = ['iphone', 'safari', 'dark'];
    for (const name of readdirSync(resultsDir)) {
        const project = ['desktop', 'mobile', 'first-screen-desktop', 'first-screen-mobile'].find((prefix) =>
            name.startsWith(`${prefix}${variant}`),
        );
        const rest = project === undefined ? null : name.slice(`${project}${variant}`.length);
        // 默认这一类的前缀（desktop-）也是深色那一类（desktop-dark-）的开头，要排除掉
        const ours = rest !== null && !variantTags.some((tag) => !variant.includes(tag) && rest.startsWith(`-${tag}`));
        if (ours || name === 'artifacts' || name.startsWith('wrangler-')) {
            rmSync(join(resultsDir, name), { recursive: true, force: true });
        }
    }
}

/**
 * @returns {Promise<number>} Playwright 的退出码
 */
async function main() {
    const runs = selectedRuns();
    const devVars = readDevVars(repoRoot);
    clearResults();

    if (skipBuild) {
        if (!existsSync(join(webDir, '.output/public/_headers'))) {
            throw new Error('--skip-build was given, but there is no build output (.output/public/_headers).');
        }
        log('skipping the build, using the existing output');
    } else {
        log('building the web app');
        // 通过 shell 运行，因为 Windows 上的 yarn 是一个 .cmd 文件
        const build = spawnSync('yarn build', { cwd: webDir, stdio: 'inherit', shell: true });
        if (build.status !== 0) throw new Error('build failed');
    }

    // 恢复演练：vault 链从自己的实例导出整包，导入到一个全新的实例（e2e/vault-more.steps.ts）。每个视口一个，因为都要认领。
    // 移动的那个不启用附件：看包里的附件被跳过、笔记照常导入的样子。
    // 两个都配上 RESET_TOKEN，演练的最后用它真的重置一次主密码。每次运行随机生成，只交给测试。
    // WebKit 上拿不到导出的文件，那条用例跳过，--iphone、--safari 时不起
    const resetToken = randomBytes(24).toString('base64url');
    const restores = webkit ? [] : runs.filter(({ chain }) => chain === 'vault').map(({ viewport }) => viewport);

    // 端口先一次分好，再同时启动：几个 wrangler 同时起，各自只用自己的端口
    const ports = await freePorts((runs.length + restores.length) * 2);
    const portsFor = () => ({ port: ports.shift() ?? 0, inspectorPort: ports.shift() ?? 0 });
    // 所有实例都启用附件，同一份用例在两种视口下都能跑；「没有启用附件」的样子靠伪造接口响应来看
    const names = [
        ...runs.map(({ viewport, chain }) => `${viewport}-${chain}`),
        ...restores.map((v) => `restore-${v}`),
    ];
    // 实例代取外部图片时改向它要，不碰外网
    imageHost = await startImageHost();
    const { url: imageHostUrl } = imageHost;
    log(`starting ${names.length} instances: ${names.join(', ')}`);
    const started = await Promise.allSettled([
        ...runs.map(({ viewport, chain }) =>
            startInstance(`${viewport}-${chain}`, portsFor(), {
                attachments: true,
                mail: viewport === 'desktop' && chain === 'shell',
                authLimit: AUTH_LIMIT,
                https: webkit !== '',
                vars: { EXTERNAL_IMAGE_STUB: imageHostUrl },
            }),
        ),
        ...restores.map((viewport) =>
            startInstance(`restore-${viewport}`, portsFor(), {
                attachments: viewport === 'desktop',
                vars: { RESET_TOKEN: resetToken },
            }),
        ),
    ]);
    const failed = started.filter((result) => result.status === 'rejected');
    if (failed.length > 0) {
        throw new Error(
            failed.map((result) => String(/** @type {PromiseRejectedResult} */ (result).reason)).join('\n'),
        );
    }
    const urls = /** @type {PromiseFulfilledResult<import('./local-instance.mjs').Instance>[]} */ (started).map(
        (result) => result.value.url,
    );

    /** @type {Record<string, string>} */
    const instanceEnv = {};
    runs.forEach(({ viewport, chain }, index) => (instanceEnv[chainUrlVar(viewport, chain)] = urls[index] ?? ''));
    restores.forEach(
        (viewport, index) =>
            (instanceEnv[`E2E_RESTORE_${viewport.toUpperCase()}_URL`] = urls[runs.length + index] ?? ''),
    );

    log(`running Playwright (${runs.map(({ viewport, chain }) => `${viewport}-${chain}`).join(', ')})`);
    const playwright = spawn(process.execPath, [playwrightBin, 'test', ...playwrightArgs], {
        cwd: webDir,
        stdio: 'inherit',
        env: {
            ...process.env,
            // 只有起了实例的链才有地址，playwright.config.ts 只定义有地址的项目
            ...instanceEnv,
            E2E_SETUP_TOKEN: devVars.setupToken,
            E2E_RESET_TOKEN: resetToken,
            E2E_IMAGE_HOST: imageHostUrl,
            // 发出的邮件的路径打印在桌面 shell 链的实例的日志里
            E2E_DESKTOP_LOG: join(resultsDir, 'wrangler-desktop-shell.log'),
            ...(webkit ? { E2E_WEBKIT: webkit } : {}),
            ...(dark ? { E2E_DARK: '1' } : {}),
            ...(until ? { E2E_UNTIL: until } : {}),
        },
    });
    return new Promise((done) => playwright.once('exit', (code) => done(code ?? 1)));
}

let exitCode = 1;
try {
    exitCode = await main();
} catch (error) {
    console.error(`[e2e] ${error instanceof Error ? error.message : error}`);
} finally {
    const problems = await cleanup();
    for (const problem of problems) console.error(`[e2e] incomplete cleanup: ${problem}`);
    if (problems.length > 0 && exitCode === 0) exitCode = 1;
}
log(exitCode === 0 ? 'all passed' : `failed (exit code ${exitCode})`);
process.exit(exitCode);
