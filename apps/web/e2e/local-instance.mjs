// 本地被测实例的通用部分：端口、进程树、wrangler、等接口可用、结束并确认清理干净。
// e2e/run.mjs（yarn e2e）和 e2e/upgrade.mjs（yarn e2e:upgrade）共用。
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, readFileSync, rmSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import net from 'node:net';
import { join } from 'node:path';

export const isWindows = process.platform === 'win32';
export const HOST = '127.0.0.1';
// 浏览器访问实例用的主机名。不能用 IP：Passkey 绑定的是域名，IP 地址上浏览器直接拒绝
export const PUBLIC_HOST = 'localhost';

/** @param {number} ms */
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * 一个被测的本地实例。
 * @typedef {object} Instance
 * @property {string} name
 * @property {string} persistDir 本地数据库和 R2 所在的目录
 * @property {boolean} ownsPersistDir 结束时是否删掉 persistDir（升级测试自己管这个目录）
 * @property {number} port
 * @property {number} inspectorPort
 * @property {string} url
 * @property {import('node:child_process').ChildProcess | null} child
 */

// ---------------------------------------------------------------- 机密

/**
 * 读取仓库根目录的 .dev.vars，返回认领密钥。值不落日志。
 * @param {string} repoRoot
 */
export function readDevVars(repoRoot) {
    const file = join(repoRoot, '.dev.vars');
    if (!existsSync(file)) {
        throw new Error(
            'No .dev.vars in the repository root. Copy .dev.vars.example to .dev.vars and fill in a random ' +
                'INSTANCE_SECRET (at least 32 characters) and SETUP_TOKEN (at least 24 characters).',
        );
    }
    /** @type {Record<string, string>} */
    const vars = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const [, key, value] = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/) ?? [];
        if (key && value !== undefined) vars[key] = value.replace(/^(['"])(.*)\1$/, '$2');
    }
    const instanceSecret = vars.INSTANCE_SECRET ?? '';
    const setupToken = vars.SETUP_TOKEN ?? '';
    if (instanceSecret.length < 32 || setupToken.length < 24) {
        throw new Error(
            'INSTANCE_SECRET (at least 32 characters) or SETUP_TOKEN (at least 24 characters) in .dev.vars is not valid.',
        );
    }
    return { setupToken };
}

// ---------------------------------------------------------------- 端口

/**
 * 向系统要一个当前空闲的端口。
 * @returns {Promise<number>}
 */
export function freePort() {
    return new Promise((done, fail) => {
        const server = net.createServer();
        server.unref();
        server.once('error', fail);
        server.listen(0, HOST, () => {
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            server.close(() => (port ? done(port) : fail(new Error('could not get a free port'))));
        });
    });
}

/**
 * 一次要几个互不相同的空闲端口。几个实例同时启动时用：先把端口都分好，再各自启动
 * （系统刚收回的端口可能马上又分给下一次请求，所以要核对没有重复）。
 * @param {number} count
 * @returns {Promise<number[]>}
 */
export async function freePorts(count) {
    /** @type {Set<number>} */
    const ports = new Set();
    for (let attempts = 0; ports.size < count; attempts++) {
        if (attempts > count * 10) throw new Error(`could not get ${count} distinct free ports`);
        ports.add(await freePort());
    }
    return [...ports];
}

/**
 * 端口上是否还有进程在监听。
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function isPortOpen(port) {
    return new Promise((done) => {
        const socket = net.connect({ host: HOST, port });
        socket.setTimeout(1000);
        socket.once('connect', () => {
            socket.destroy();
            done(true);
        });
        socket.once('timeout', () => {
            socket.destroy();
            done(false);
        });
        socket.once('error', () => done(false));
    });
}

/**
 * 等这些端口都没有进程监听。返回超时后仍被占用的端口。
 * @param {number[]} ports
 * @param {number} timeoutMs
 */
export async function waitForPortsClosed(ports, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        /** @type {number[]} */
        const open = [];
        for (const port of ports) if (await isPortOpen(port)) open.push(port);
        if (open.length === 0 || Date.now() > deadline) return open;
        await sleep(250);
    }
}

// ---------------------------------------------------------------- 进程

/** @param {number} pid */
const isAlive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

/**
 * 一个进程的全部后代。wrangler dev 会派生 workerd，只结束父进程不够。
 * Windows 上进程不成组，要自己顺着父子关系找；其它系统上用进程组，不需要这份名单。
 * @param {number} rootPid
 * @returns {number[]}
 */
function descendantsOf(rootPid) {
    if (!isWindows) return [];
    const query = spawnSync(
        'powershell.exe',
        [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
        ],
        { encoding: 'utf8', windowsHide: true },
    );
    /** @type {Map<number, number[]>} 父进程号 → 子进程号 */
    const children = new Map();
    for (const line of (query.stdout ?? '').split(/\r?\n/)) {
        const [pid, parent] = line.trim().split(/\s+/).map(Number);
        if (!pid || !parent) continue;
        children.set(parent, [...(children.get(parent) ?? []), pid]);
    }
    /** @type {number[]} */
    const found = [];
    const queue = [rootPid];
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
        for (const pid of children.get(current) ?? []) {
            if (found.includes(pid)) continue;
            found.push(pid);
            queue.push(pid);
        }
    }
    return found;
}

/**
 * 结束一个进程和它的全部后代，返回结束后仍然活着的进程号（正常情况下是空的）。
 * @param {import('node:child_process').ChildProcess} child
 * @returns {Promise<number[]>}
 */
export async function killTree(child) {
    const rootPid = child.pid;
    if (rootPid === undefined) return [];
    const pids = [rootPid, ...descendantsOf(rootPid)];
    if (isWindows) {
        spawnSync('taskkill', ['/PID', String(rootPid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        // 万一有进程在名单生成之后才脱离了进程树，逐个补一刀
        for (const pid of pids) {
            if (isAlive(pid))
                spawnSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore', windowsHide: true });
        }
    } else {
        // 启动时用了 detached，子进程自成一个进程组，负的进程号表示整个组
        for (const signal of /** @type {const} */ (['SIGTERM', 'SIGKILL'])) {
            try {
                process.kill(-rootPid, signal);
            } catch {
                break;
            }
            await sleep(500);
        }
    }
    const deadline = Date.now() + 10_000;
    while (pids.some(isAlive) && Date.now() < deadline) await sleep(200);
    return pids.filter(isAlive);
}

/**
 * 把配置里认证接口的限流（RL_AUTH，线上是每个 IP 每分钟 5 次）放宽到每分钟 limit 次，返回新的配置，原来的不动。
 * 只给测试用的实例：本机的测试浏览器、测试进程都是同一个 IP，几条流程各自认领、登录，一分钟内很容易超过 5 次，
 * 碰上了就要干等一分钟。限流本身由服务端的测试覆盖（apps/server/test/instance.test.ts），界面上的提示靠伪造的响应看
 * @template {{ ratelimits?: unknown }} T
 * @param {T} config wrangler 的原始配置
 * @param {number} limit
 * @returns {T}
 */
export function withAuthLimit(config, limit) {
    const limits = /** @type {{ name: string, simple: { limit: number, period: number } }[]} */ (
        config.ratelimits ?? []
    );
    if (!limits.some((item) => item.name === 'RL_AUTH')) throw new Error('the config has no RL_AUTH rate limit');
    return {
        ...config,
        ratelimits: limits.map((item) =>
            item.name === 'RL_AUTH' ? { ...item, simple: { ...item.simple, limit } } : item,
        ),
    };
}

/** CI=true 让 wrangler 不等人确认；不发送使用统计 */
const WRANGLER_ENV = { CI: 'true', WRANGLER_SEND_METRICS: 'false' };

/**
 * 运行一条 wrangler 命令并等它结束。
 * @param {{ wranglerBin: string, cwd: string }} where 用哪一份 wrangler、在哪个目录下（配置里的相对路径按它算）
 * @param {string[]} wranglerArgs
 */
export function runWrangler({ wranglerBin, cwd }, wranglerArgs) {
    return spawnSync(process.execPath, [wranglerBin, ...wranglerArgs], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ...WRANGLER_ENV },
        windowsHide: true,
    });
}

/**
 * 和 runWrangler 一样，但不阻塞：几个实例同时准备（应用迁移）时用。
 * @param {{ wranglerBin: string, cwd: string }} where
 * @param {string[]} wranglerArgs
 * @returns {Promise<{ status: number, stdout: string, stderr: string }>}
 */
export function runWranglerAsync({ wranglerBin, cwd }, wranglerArgs) {
    return new Promise((done) => {
        const child = spawn(process.execPath, [wranglerBin, ...wranglerArgs], {
            cwd,
            env: { ...process.env, ...WRANGLER_ENV },
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
        child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
        child.once('error', (error) => done({ status: 1, stdout, stderr: `${stderr}\n${error.message}` }));
        child.once('close', (status) => done({ status: status ?? 1, stdout, stderr }));
    });
}

/**
 * 读一个 JSON 接口，5 秒超时，不是 200 时抛错。https 的证书是 wrangler 自签的，不校验（只用于本机的实例）。
 * @param {string} url
 * @returns {Promise<unknown>}
 */
export async function getJson(url) {
    if (url.startsWith('http:')) {
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }
    return new Promise((done, fail) => {
        const request = httpsGet(url, { rejectUnauthorized: false, timeout: 5000 }, (response) => {
            let body = '';
            response.setEncoding('utf8');
            response.on('data', (chunk) => (body += chunk));
            response.on('end', () => {
                if (response.statusCode !== 200) fail(new Error(`HTTP ${response.statusCode}`));
                else {
                    try {
                        done(JSON.parse(body));
                    } catch (error) {
                        fail(error);
                    }
                }
            });
        });
        request.on('timeout', () => request.destroy(new Error('timeout')));
        request.on('error', fail);
    });
}

// ---------------------------------------------------------------- 实例

/**
 * 在 instance 描述的目录和端口上启动 wrangler dev，等到 meta 接口可用、认领状态符合预期。
 * 不应用迁移，调用方先做。
 * @param {Instance} instance
 * @param {object} options
 * @param {string} options.wranglerBin 用哪一份 wrangler
 * @param {string} options.cwd 在哪个目录下运行（仓库的根目录，或升级测试里旧版本的工作树）
 * @param {string | null} options.configFile 配置文件，null 时用 cwd 下的 wrangler.jsonc
 * @param {string} options.logFile 实例的输出写到哪里
 * @param {Record<string, string>} [options.vars] 额外的环境变量（wrangler dev --var），例如 RESET_TOKEN
 * @param {boolean} options.claimed 就绪时 meta 里的 claimed 应当是什么
 * @param {boolean} [options.https] 用 wrangler 自签的证书提供 https
 */
export async function launch(instance, { wranglerBin, cwd, configFile, logFile, claimed, https = false, vars = {} }) {
    const log = createWriteStream(logFile);
    const child = spawn(
        process.execPath,
        [
            wranglerBin,
            'dev',
            '--ip',
            HOST,
            '--port',
            String(instance.port),
            '--inspector-port',
            String(instance.inspectorPort),
            '--persist-to',
            instance.persistDir,
            '--show-interactive-dev-session=false',
            ...(https ? ['--local-protocol', 'https'] : []),
            ...(configFile ? ['-c', configFile] : []),
            ...Object.entries(vars).flatMap(([name, value]) => ['--var', `${name}:${value}`]),
        ],
        {
            cwd,
            env: { ...process.env, ...WRANGLER_ENV, FORCE_COLOR: '0' },
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: !isWindows,
            windowsHide: true,
        },
    );
    instance.child = child;
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    /** @type {number | null} */
    let exited = null;
    child.once('exit', (code) => {
        exited = code ?? -1;
        log.end();
    });

    // 等接口可用。meta 接口匿名可访问，而且要查数据库，能返回说明迁移也没问题
    const deadline = Date.now() + 90_000;
    for (;;) {
        if (exited !== null) throw new Error(`${instance.name}: wrangler dev exited early (${exited}); see ${logFile}`);
        try {
            const meta = /** @type {{ claimed?: boolean }} */ (await getJson(`${instance.url}/api/v1/meta`));
            if (meta.claimed === claimed) return;
        } catch {
            // 还没起来，继续等
        }
        if (Date.now() > deadline)
            throw new Error(`${instance.name}: the API is still unavailable after 90 seconds; see ${logFile}`);
        await sleep(500);
    }
}

/**
 * 结束一个实例，确认进程和端口都已释放；它自己的数据目录一并删掉。返回发现的问题，没有问题时是空数组。
 * @param {Instance} instance
 * @param {(message: string) => void} log
 */
export async function stop(instance, log) {
    /** @type {string[]} */
    const problems = [];
    if (instance.child) {
        const survivors = await killTree(instance.child);
        if (survivors.length > 0) problems.push(`${instance.name}: processes still running: ${survivors.join(', ')}`);
        instance.child = null;
    }
    const stillOpen = await waitForPortsClosed([instance.port, instance.inspectorPort], 10_000);
    if (stillOpen.length > 0) problems.push(`${instance.name}: ports still in use: ${stillOpen.join(', ')}`);
    else log(`${instance.name}: processes stopped, ports ${instance.port} and ${instance.inspectorPort} released`);
    if (instance.ownsPersistDir) problems.push(...removeDir(instance.persistDir, instance.name));
    return problems;
}

/**
 * 删掉一个目录。workerd 刚退出时数据库文件可能还没解锁，重试几次。返回问题，没有时是空数组。
 * @param {string} dir
 * @param {string} what
 */
export function removeDir(dir, what) {
    try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        return [];
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return [`${what}: directory not removed: ${dir} (${reason})`];
    }
}
