// App 的集成测试用的本地实例（M10 阶段 3）：起一个全新的实例并认领，可选地开启人机验证，然后一直跑到 Ctrl+C。
//
//   node --import tsx apps/mobile/tool/test-instance.ts [--port 8787] [--turnstile <密钥文件>] [--attachments] [--https]
//                                                        [--auth-limit <次数>] [--ref <版本> [--keep-ref]]
//                                                        [--persist-dir <目录>] [--app-update-upstream <源>]
//                                                        [--external-image-stub <源>]
//   adb reverse tcp:<端口> tcp:<端口>
//   flutter test integration_test/connect_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:<端口>
//
// - 主密码是 TEST_PASSWORD（和 integration_test/connect_test.dart 里的一致）。认领密钥读仓库根目录的 .dev.vars，不打印。
// - 前端用 apps/web/.output/public 里现成的构建（App 的人机验证页面在里面），没有时先在 apps/web 里 yarn build。
// - --turnstile：一个 JSON 文件 {"sitekey": "...", "secret": "..."}，是一个允许 localhost 的真实小部件。
//   开启人机验证要当场通过一次挑战，命令行里做不到，所以认领之后停掉实例，直接写进本地库的设置，再起来
//   （服务端对实例设置有 30 秒的缓存，重启最干脆）。
// - --attachments：带一个本地模拟的 R2（和网页 e2e 的桌面实例一样，配置写在根目录的 wrangler.mobile-test.jsonc，
//   结束时删掉），实例启用附件（M10 阶段 7）。
// - --auth-limit <次数>：把登录、认领这些认证接口的限流（RL_AUTH，每个 IP 每分钟 5 次）放宽到每分钟这么多次。
//   联合测试（ci-local 的 joint、joint.yml）几个测试文件各自登录，一分钟内超过 5 次就要干等一分钟；
//   限流本身由服务端的测试覆盖，这里不需要它（apps/web/e2e/local-instance.mjs 的 withAuthLimit）。只改这个实例的配置。
// - --https：用 wrangler 自签的证书提供 https。iOS 模拟器里的 Safari 测 Web 时用（docs/17-testing.md 第 8 节）：
//   会话 cookie 带 __Host- 前缀、要求 Secure，WebKit 不把 http://localhost 当作安全的来源。
// - --ref <版本>：起那个版本的实例（标签或提交），新旧版本的兼容测试用（tool/compat.py，docs/17-testing.md 第 10 节）。
//   做法和网页的升级测试一样（apps/web/e2e/worktree.mjs）：把那个版本检出到系统临时目录、装依赖、构建网页，
//   用它自己的迁移、配置和 wrangler 起实例；仓库根目录的 .dev.vars 复制过去。认领用当前的代码（认领接口 rc.1 起没变过）。
//   工作树的位置打印成一行 `code: <目录>`（兼容测试拿那个版本的 tool/web-actor.ts 造数据）。
//   结束时删掉工作树；带 --keep-ref 时留着，下次同一个版本直接用（省掉装依赖、构建的几分钟）。
// - --persist-dir <目录>：数据（本地的 D1、R2）放在这个空目录里，结束时不删。验证码器的验收（tool/otp_acceptance.py）
//   停掉实例后要扫一遍服务端存下的全部文件，看有没有明文，扫完由它删掉。
// - --app-update-upstream <源>：检查更新时去这里看发布页，不去 github.com（docs/17-testing.md），比如
//   http://127.0.0.1:8899。查到的结果缓存 1 小时，换模拟的版本要重新起实例。
// - --external-image-stub <源>：代取外部图片（「安全加载」）时全部改向这里要，不碰外网，比如 http://127.0.0.1:8898，
//   原来的地址在 ?url= 里。
// - 结束时停掉 wrangler，删掉临时的数据目录（--persist-dir 给的除外）。
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_KDF_PARAMS, deriveLoginAuth, toBase64Url } from '@securenote/crypto';
import {
    freePort,
    launch,
    PUBLIC_HOST,
    readDevVars,
    runWrangler,
    stop,
    withAuthLimit,
    // @ts-expect-error 这是 JS 模块，没有类型声明
} from '../../web/e2e/local-instance.mjs';
// @ts-expect-error 这是 JS 模块，没有类型声明
import { git, prepareWorktree, removeWorktree, worktreeDir } from '../../web/e2e/worktree.mjs';
import { TEST_PASSWORD } from './test-password';

const repoRoot = resolve(import.meta.dirname, '../../..');
const log = (message: string) => console.log(`[test-instance] ${message}`);

const argv = process.argv.slice(2);
const option = (name: string) => {
    const index = argv.indexOf(name);
    return index === -1 ? null : (argv[index + 1] ?? null);
};
const port = Number(option('--port') ?? (await freePort()));
const turnstileFile = option('--turnstile');
const attachments = argv.includes('--attachments');
const https = argv.includes('--https');
const ref = option('--ref');
const keepRef = argv.includes('--keep-ref');
const persistDirOption = option('--persist-dir');
const authLimitOption = option('--auth-limit');
const appUpdateUpstream = option('--app-update-upstream');
const externalImageStub = option('--external-image-stub');
const vars: Record<string, string> = {
    ...(appUpdateUpstream ? { APP_UPDATE_UPSTREAM: appUpdateUpstream } : {}),
    ...(externalImageStub ? { EXTERNAL_IMAGE_STUB: externalImageStub } : {}),
};
const authLimit = authLimitOption === null ? null : Number(authLimitOption);
if (authLimit !== null && !(Number.isInteger(authLimit) && authLimit > 0)) {
    throw new Error(`--auth-limit must be a positive integer, got ${authLimitOption}`);
}
// 自签的证书：这个进程自己发的请求（认领、读 meta）只连本机的实例，不校验证书
if (https) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const { setupToken } = readDevVars(repoRoot) as { setupToken: string };

/** 实例用哪一份代码：当前的仓库，或者 --ref 那个版本的工作树 */
let root = repoRoot;
if (ref) {
    const sha = git(['rev-parse', `${ref}^{commit}`]) as string;
    log(`server from ${ref} (${sha.slice(0, 12)})`);
    try {
        root = prepareWorktree(sha, { reuse: keepRef, log }) as string;
    } catch (error) {
        removeWorktree(worktreeDir(sha));
        throw error;
    }
    // 两份代码用同一份机密（认领密钥）；结束时删掉这份副本
    copyFileSync(join(repoRoot, '.dev.vars'), join(root, '.dev.vars'));
    log(`code: ${root}`);
} else if (!existsSync(join(repoRoot, 'apps/web/.output/public/index.html'))) {
    throw new Error('No web build in apps/web/.output/public. Run `yarn build` in apps/web first.');
}
const wranglerBin = join(root, 'node_modules/wrangler/bin/wrangler.js');
const instance = {
    name: 'mobile-test',
    persistDir: persistDirOption ? resolve(persistDirOption) : mkdtempSync(join(tmpdir(), 'securenote-mobile-test-')),
    ownsPersistDir: !persistDirOption,
    port,
    inspectorPort: await freePort(),
    url: `${https ? 'https' : 'http'}://${PUBLIC_HOST}:${port}`,
    child: null,
};
const where = { wranglerBin, cwd: root };

/**
 * 这个实例自己的配置文件：那份代码根目录的 wrangler.jsonc，带附件时加上 R2 绑定（部署脚本在开通了 R2 的账号上做的那一步），
 * 有 --auth-limit 时放宽认证接口的限流。写在同一个目录下，配置里的相对路径（Worker 的入口、静态资源）按它算
 */
async function instanceConfig(): Promise<string> {
    // @ts-expect-error 这是 JS 模块，没有类型声明
    const { declaresR2, withR2 } = await import('../../../scripts/r2-binding.mjs');
    const { experimental_readRawConfig: readRawConfig } = await import('wrangler');
    const { rawConfig } = readRawConfig({ config: join(root, 'wrangler.jsonc') });
    const withBucket = attachments && !declaresR2(rawConfig) ? withR2(rawConfig) : rawConfig;
    const config = authLimit === null ? withBucket : withAuthLimit(withBucket, authLimit);
    const file = join(root, 'wrangler.mobile-test.jsonc');
    writeFileSync(file, `${JSON.stringify(config, null, 4)}\n`);
    return file;
}
const configFile = attachments || authLimit !== null ? await instanceConfig() : null;
// 按端口分开：同时起的几个实例（比如联合测试和兼容测试）各写各的
const logFile = join(tmpdir(), `securenote-mobile-test-wrangler-${port}.log`);

async function claim(): Promise<void> {
    const salt = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const kdf = { ...DEFAULT_KDF_PARAMS };
    const response = await fetch(`${instance.url}/api/v1/setup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: instance.url },
        body: JSON.stringify({
            setup_token: setupToken,
            salt,
            kdf,
            login_auth: await deriveLoginAuth(TEST_PASSWORD, salt, kdf),
            device_name: 'test-instance.ts',
            client: 'app',
            language: 'zh-CN',
        }),
    });
    if (!response.ok) throw new Error(`claim failed: ${response.status} ${await response.text()}`);
}

function enableTurnstile(file: string): void {
    const { sitekey, secret } = JSON.parse(readFileSync(file, 'utf8')) as { sitekey: string; secret: string };
    const config = JSON.stringify({ site_key: sitekey, secret_key: secret }).replaceAll("'", "''");
    // 机密写进临时的 SQL 文件再交给 wrangler，不出现在命令行里
    const sqlFile = join(instance.persistDir, 'turnstile.sql');
    writeFileSync(
        sqlFile,
        `UPDATE instance SET settings = json_set(settings, '$.turnstile', json('${config}')) WHERE id = 1;\n`,
    );
    try {
        const result = runWrangler(where, [
            'd1',
            'execute',
            'DB',
            '--local',
            '--persist-to',
            instance.persistDir,
            '--file',
            sqlFile,
        ]);
        if (result.status !== 0) throw new Error(`enabling turnstile failed\n${result.stdout}\n${result.stderr}`);
    } finally {
        rmSync(sqlFile, { force: true });
    }
}

let exitCode = 0;
try {
    log('applying migrations to a fresh database directory');
    const migrate = runWrangler(where, [
        'd1',
        'migrations',
        'apply',
        'DB',
        '--local',
        '--persist-to',
        instance.persistDir,
        ...(configFile ? ['-c', configFile] : []),
    ]);
    if (migrate.status !== 0) throw new Error(`migration failed\n${migrate.stdout}\n${migrate.stderr}`);
    log(`starting wrangler dev -> ${instance.url} (log: ${logFile})`);
    await launch(instance, { ...where, configFile, logFile, claimed: false, https, vars });
    await claim();
    log('claimed');
    if (turnstileFile) {
        // 中间这次停下不能删数据目录（stop 默认会删）
        instance.ownsPersistDir = false;
        for (const problem of await stop(instance, log)) throw new Error(problem);
        instance.ownsPersistDir = !persistDirOption;
        enableTurnstile(turnstileFile);
        await launch(instance, { ...where, configFile, logFile, claimed: true, https, vars });
        const meta = (await (await fetch(`${instance.url}/api/v1/meta`)).json()) as { turnstile_site_key: unknown };
        if (typeof meta.turnstile_site_key !== 'string') throw new Error('turnstile is not enabled after the restart');
        log('turnstile enabled');
    }
    log(`READY ${instance.url} — press Ctrl+C to stop`);
    await new Promise((done) => {
        process.once('SIGINT', done);
        process.once('SIGTERM', done);
    });
} catch (error) {
    console.error(error);
    exitCode = 1;
} finally {
    const problems = await stop(instance, log);
    if (configFile) rmSync(configFile, { force: true });
    if (root !== repoRoot) {
        rmSync(join(root, '.dev.vars'), { force: true });
        if (keepRef) log(`kept ${root} for the next run (--keep-ref)`);
        else {
            removeWorktree(root);
            if (existsSync(root)) problems.push(`worktree not removed: ${root}`);
        }
    }
    for (const problem of problems) console.error(`[test-instance] ${problem}`);
    if (problems.length > 0) exitCode = 1;
}
process.exit(exitCode);
