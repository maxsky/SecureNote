// 构建后生成的 _headers（docs/14-web-client.md 第 7 节）。
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildHeadersFile, contentSecurityPolicy, inlineScriptHashes } from '../scripts/lib/headers.mjs';

const sha256 = (text: string): string => `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`;

const IMPORT_MAP = '{"imports":{"#entry":"/_nuxt/abc123.js"}}';
const CONFIG = 'window.__NUXT__={};window.__NUXT__.config={public:{},app:{baseURL:"/",buildId:"x"}}';
const HTML = [
    '<!DOCTYPE html><html><head>',
    `<script type="importmap">${IMPORT_MAP}</script>`,
    '<script type="module" src="/_nuxt/abc123.js" crossorigin></script>',
    '</head><body><div id="__nuxt"></div>',
    `<script>${CONFIG}</script>`,
    '<script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">[{"a":1}]</script>',
    '</body></html>',
].join('');

describe('inlineScriptHashes', () => {
    it('只算会被执行的内联脚本：导入映射和运行时配置', () => {
        expect(inlineScriptHashes(HTML)).toEqual([sha256(IMPORT_MAP), sha256(CONFIG)]);
    });

    it('外部脚本和数据块不算', () => {
        expect(inlineScriptHashes('<script src="/a.js"></script><script type="application/json">{}</script>')).toEqual(
            [],
        );
    });

    it('哈希按脚本内容的原文计算，包括空白', () => {
        expect(inlineScriptHashes('<script>\n  a = 1;\n</script>')).toEqual([sha256('\n  a = 1;\n')]);
    });
});

describe('contentSecurityPolicy', () => {
    const policy = contentSecurityPolicy(['sha256-BBB=', 'sha256-AAA=', 'sha256-BBB=']);

    it('script-src 里是本站、WebAssembly 和内联脚本的哈希，去重并排序', () => {
        expect(policy).toContain(
            "script-src 'self' 'wasm-unsafe-eval' 'sha256-AAA=' 'sha256-BBB=' https://challenges.cloudflare.com;",
        );
    });

    it('其余各项与设计文档一致', () => {
        expect(policy.split('; ')).toEqual([
            "default-src 'self'",
            // 人机验证（Turnstile）的脚本和小部件
            "script-src 'self' 'wasm-unsafe-eval' 'sha256-AAA=' 'sha256-BBB=' https://challenges.cloudflare.com",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' blob: data: https:",
            "media-src 'self' blob: https:",
            "font-src 'self'",
            "connect-src 'self'",
            "worker-src 'self' blob:",
            'frame-src https://challenges.cloudflare.com',
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
        ]);
    });

    it('不放开内联脚本和 eval', () => {
        expect(policy).not.toContain("'unsafe-eval'");
        expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    });
});

describe('buildHeadersFile', () => {
    const file = buildHeadersFile(['sha256-AAA=']);
    /** 把文件拆成「路径规则 → 它下面的各行」。 */
    const rules = Object.fromEntries(
        file
            .trim()
            .split('\n\n')
            .map((block) => {
                const [pattern = '', ...lines] = block.split('\n');
                return [pattern, lines.map((line) => line.trim())];
            }),
    );

    it('全站带安全响应头', () => {
        expect(rules['/*']).toEqual(
            expect.arrayContaining([
                `Content-Security-Policy: ${contentSecurityPolicy(['sha256-AAA='])}`,
                'Referrer-Policy: no-referrer',
                // 整个站点都不该被搜索引擎收录，分享页尤其如此（docs/12-sharing.md 第 7.1 节）
                'X-Robots-Tag: noindex, nofollow',
                'X-Content-Type-Options: nosniff',
                'Permissions-Policy: camera=(), microphone=(), geolocation=()',
            ]),
        );
    });

    it('页面不缓存', () => {
        expect(rules['/*']).toContain('Cache-Control: no-cache');
    });

    it('不给 /_nuxt/* 设长缓存', () => {
        expect(rules['/_nuxt/*']).toEqual(['! Cache-Control', 'Cache-Control: public, max-age=0, must-revalidate']);
        expect(file).not.toContain('immutable');
        expect(file).not.toMatch(/max-age=[1-9]/);
    });

    it('每次设置 Cache-Control 之前都先去掉已有的值', () => {
        const lines = file.split('\n').map((line) => line.trim());
        lines.forEach((line, index) => {
            if (line.startsWith('Cache-Control:')) expect(lines[index - 1]).toBe('! Cache-Control');
        });
    });

    it('每一行都在 Cloudflare 的长度限制（2000 个字符）之内', () => {
        // 两个哈希是实际情况；这里放宽到十个，留出余量
        const long = buildHeadersFile(Array.from({ length: 10 }, (_, i) => sha256(String(i))));
        for (const line of long.split('\n')) expect(line.length).toBeLessThan(2000);
    });
});
