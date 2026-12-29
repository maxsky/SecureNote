// 本地静态服务器：用与线上相同的响应头提供演示页的构建产物。
//
// 内容安全策略直接取自 Web 应用生成 _headers 用的那个函数（apps/web/scripts/lib/headers.mjs，只读引用），
// 所以这里测的就是线上的策略，那边改了这里跟着变。唯一的差别是多了一个 report-uri，
// 用来在服务端也收一份违规报告（页面里另有 securitypolicyviolation 事件，两边互相印证）。
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

import { contentSecurityPolicy } from '../../../apps/web/scripts/lib/headers.mjs';

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
};

/**
 * @param {string} dir 静态目录
 * @param {number} port
 * @returns {Promise<{ url: string, reports: unknown[], close(): Promise<void> }>}
 */
export function startServer(dir, port) {
    const root = resolve(dir);
    /** @type {unknown[]} */
    const reports = [];
    const policy = `${contentSecurityPolicy([])}; report-uri /__csp`;

    const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        if (url.pathname === '/__csp') {
            let body = '';
            request.on('data', (chunk) => (body += chunk));
            request.on('end', () => {
                try {
                    reports.push(JSON.parse(body));
                } catch {
                    reports.push({ raw: body });
                }
                response.writeHead(204).end();
            });
            return;
        }
        // 测试结束时取服务端收到的违规报告
        if (url.pathname === '/__csp-reports') {
            response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reports));
            return;
        }
        let path = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '');
        if (path === '' || path.endsWith(sep)) path += 'index.html';
        const file = join(root, path);
        if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
            response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
            return;
        }
        response.writeHead(200, {
            'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
            'content-security-policy': policy,
            'referrer-policy': 'no-referrer',
            'x-content-type-options': 'nosniff',
            'permissions-policy': 'camera=(), microphone=(), geolocation=()',
            'cache-control': 'no-cache',
        });
        createReadStream(file).pipe(response);
    });

    return new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(port, '127.0.0.1', () => {
            done({
                url: `http://127.0.0.1:${port}`,
                reports,
                close: () =>
                    new Promise((closed) => {
                        // 浏览器可能还留着空闲的连接，不主动断开的话 close 会一直等
                        server.closeAllConnections();
                        server.close(() => closed());
                    }),
            });
        });
    });
}
