// 浏览器测试的入口：yarn workspace @securenote/editor e2e
//
// 做四件事：
//   1. 构建演示页和 App 用的编辑页（WebView 入口，产物在 apps/mobile/assets/editor；带 --skip-build 时都不构建），
//      并量演示页各入口的体积、检查入口的拆分（e2e/measure.mjs）。
//   2. 在随机的空闲端口上起两个静态服务器，都在本进程里：演示页的响应头与线上相同（e2e/serve.mjs）；
//      编辑页照 App 里回环服务的样子提供（e2e/serve-webview.mjs）。
//   3. 运行 Playwright。
//   4. 无论成败，关掉服务器，结束 Playwright 进程和它的子进程，确认端口已经释放。
//
// 用法：node e2e/run.mjs [--skip-build] [传给 playwright test 的其它参数]
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { join, resolve } from 'node:path';

import { startServer } from './serve.mjs';
import { startWebviewServer } from './serve-webview.mjs';

const packageDir = resolve(import.meta.dirname, '..');
const repoRoot = resolve(packageDir, '../..');
const distDir = join(packageDir, 'dist/demo');
const webviewDir = join(repoRoot, 'apps/mobile/assets/editor');
const viteBin = join(repoRoot, 'node_modules/vite/bin/vite.js');
const playwrightBin = join(repoRoot, 'node_modules/@playwright/test/cli.js');
const isWindows = process.platform === 'win32';
const HOST = '127.0.0.1';

const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const playwrightArgs = args.filter((arg) => arg !== '--skip-build');

/** @param {string} message */
const log = (message) => console.log(`[e2e] ${message}`);

/** 向系统要一个当前空闲的端口 */
function freePort() {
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

/** 端口上是否还有进程在监听 */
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

/** 同步运行一个 Node 脚本，输出直接接到当前终端 */
function runNode(script, scriptArgs) {
    const result = spawnSync(process.execPath, [script, ...scriptArgs], { cwd: packageDir, stdio: 'inherit' });
    return result.status ?? 1;
}

/**
 * 结束一个进程和它的全部后代。Playwright 会派生浏览器进程，只结束父进程不够。
 * @param {import('node:child_process').ChildProcess} child
 */
function killTree(child) {
    if (child.pid === undefined || child.exitCode !== null) return;
    if (isWindows) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
        try {
            // 启动时用了 detached，子进程自成一个进程组，负的进程号表示整个组
            process.kill(-child.pid, 'SIGKILL');
        } catch {
            // 已经退出了
        }
    }
}

let exitCode = 1;
/** @type {Awaited<ReturnType<typeof startServer>> | null} */
let server = null;
/** @type {Awaited<ReturnType<typeof startWebviewServer>> | null} */
let webviewServer = null;
let webviewPort = 0;
/** @type {import('node:child_process').ChildProcess | null} */
let playwright = null;
let port = 0;

async function cleanup() {
    if (playwright) killTree(playwright);
    playwright = null;
    if (server) await server.close();
    server = null;
    if (webviewServer) await webviewServer.close();
    webviewServer = null;
    if (webviewPort && (await isPortOpen(webviewPort))) {
        log(`port ${webviewPort} is still in use`);
        exitCode = 1;
    }
    if (port && (await isPortOpen(port))) {
        log(`port ${port} is still in use`);
        exitCode = 1;
    } else if (port) {
        log(`port ${port} released`);
    }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
        void cleanup().finally(() => process.exit(130));
    });
}

try {
    if (!skipBuild) {
        log('building the demo page');
        if (runNode(viteBin, ['build', '--config', 'demo/vite.config.ts', '--logLevel', 'warn']) !== 0) {
            throw new Error('demo page build failed');
        }
        log('building the WebView entry for the app');
        if (runNode(viteBin, ['build', '--config', 'webview/vite.config.ts', '--logLevel', 'warn']) !== 0) {
            throw new Error('WebView entry build failed');
        }
    }
    log('measuring bundle sizes and checking entry splits');
    const measured = runNode(join(packageDir, 'e2e/measure.mjs'), []);

    port = await freePort();
    server = await startServer(distDir, port);
    log(`static server: ${server.url}`);
    webviewPort = await freePort();
    webviewServer = await startWebviewServer(webviewDir, webviewPort);
    log(`WebView entry server: ${webviewServer.url}`);

    playwright = spawn(process.execPath, [playwrightBin, 'test', ...playwrightArgs], {
        cwd: packageDir,
        stdio: 'inherit',
        detached: !isWindows,
        env: { ...process.env, E2E_BASE_URL: server.url, E2E_DIST_DIR: distDir, E2E_WEBVIEW_URL: webviewServer.url },
    });
    const tested = await new Promise((done) => playwright.once('exit', (code) => done(code ?? 1)));
    exitCode = tested === 0 && measured === 0 ? 0 : 1;
    if (measured !== 0) log('the entry split check failed');
} catch (error) {
    console.error(`[e2e] ${error instanceof Error ? error.message : String(error)}`);
    exitCode = 1;
} finally {
    await cleanup();
}
process.exit(exitCode);
