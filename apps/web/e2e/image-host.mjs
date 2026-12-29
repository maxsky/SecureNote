// 本机的小图床：扮演外部图床，实例代取图片时改向它要（Worker 变量 EXTERNAL_IMAGE_STUB），测试不碰外网。
// e2e/run.mjs 启动，各条链的实例共用；用例按原地址认自己的那几条。
import { createServer } from 'node:http';
import { HOST } from './local-instance.mjs';

/** 一张风景：宽高和真的照片差不多，截图里看得出图片显示出来了 */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b5876"/><stop offset="1" stop-color="#f6b26b"/></linearGradient></defs>
<rect width="960" height="540" fill="url(#sky)"/><circle cx="660" cy="300" r="56" fill="#fff1c9"/>
<path d="M0 380 220 200 400 350 560 240 780 390 960 300V540H0Z" fill="#33526b"/>
<path d="M0 450 260 360 520 440 760 370 960 430V540H0Z" fill="#1c3345"/></svg>`;

/**
 * 实例要的是 /?url=<原地址>：地址里带 missing 的答 404，别的给同一张图。
 * GET /requests 是到现在为止收到的原地址（JSON 数组，按先后）。
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startImageHost() {
    /** @type {string[]} */
    const requested = [];
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', `http://${HOST}`);
        if (url.pathname === '/requests') {
            response.setHeader('Content-Type', 'application/json').end(JSON.stringify(requested));
            return;
        }
        const original = url.searchParams.get('url') ?? '';
        requested.push(original);
        if (original.includes('missing')) response.writeHead(404).end();
        else response.setHeader('Content-Type', 'image/svg+xml').end(PICTURE);
    });
    await new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(0, HOST, () => done(undefined));
    });
    const address = server.address();
    if (typeof address !== 'object' || !address) throw new Error('the image host has no port');
    return {
        url: `http://${HOST}:${address.port}`,
        close: () =>
            new Promise((done) => {
                server.close(() => done());
                server.closeAllConnections();
            }),
    };
}
