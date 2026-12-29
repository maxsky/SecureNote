// 编辑页 WebView 入口的测试服务器：照 App 里的本地回环服务（docs/15-mobile-client.md 第 5.4 节）的样子提供构建产物。
//
// - 编辑页在 /<令牌>/app/ 下，响应头带构建清单（sn-editor.json）里的内容安全策略，和 App 下发的是同一份；
// - 附件在 /<令牌>/a/<附件 id>、缩略图在 /<令牌>/t/<附件 id>，这里一律回一张 1×1 的 PNG，并记下请求过哪些 id；
// - 别的路径一律 404。
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
};

const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);

/**
 * @param {string} dir 构建产物的目录（apps/mobile/assets/editor）
 * @param {number} port
 * @returns {Promise<{ url: string, close(): Promise<void> }>} url 是编辑页的地址（带令牌，以 / 结尾）
 */
export function startWebviewServer(dir, port) {
    const root = resolve(dir);
    const { csp } = JSON.parse(readFileSync(join(root, 'sn-editor.json'), 'utf8'));
    const token = 'test-token';
    /** @type {string[]} */
    const attachments = [];

    const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        if (url.pathname === '/__attachments') {
            response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(attachments));
            return;
        }
        const attachment = url.pathname.match(new RegExp(`^/${token}/(a|t)/([^/]+)$`));
        if (attachment) {
            // 缩略图（视频的封面）记成 thumb:<id>
            const id = decodeURIComponent(attachment[2]);
            attachments.push(attachment[1] === 't' ? `thumb:${id}` : id);
            response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(PIXEL);
            return;
        }
        const prefix = `/${token}/app/`;
        if (!url.pathname.startsWith(prefix)) {
            response.writeHead(404).end();
            return;
        }
        let path = normalize(decodeURIComponent(url.pathname.slice(prefix.length)));
        if (path === '' || path === '.' || path.endsWith(sep)) path = join(path, 'index.html');
        const file = join(root, path);
        if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
            response.writeHead(404).end();
            return;
        }
        response.writeHead(200, {
            'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
            'content-security-policy': csp,
            'cache-control': 'no-store',
        });
        createReadStream(file).pipe(response);
    });

    return new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(port, '127.0.0.1', () => {
            done({
                url: `http://127.0.0.1:${port}/${token}/app/`,
                close: () =>
                    new Promise((closed) => {
                        server.closeAllConnections();
                        server.close(() => closed());
                    }),
            });
        });
    });
}
