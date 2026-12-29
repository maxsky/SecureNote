// 生成静态资源的响应头文件 _headers（docs/14-web-client.md 第 7 节）。
// 这里只有纯函数，读写文件在 scripts/postgenerate.mjs 里。
import { createHash } from 'node:crypto';

const SCRIPT_PATTERN = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;

/** 会被浏览器当作脚本处理、因而受 script-src 约束的 type 取值。空字符串表示没写 type。 */
const EXECUTABLE_TYPES = new Set(['', 'module', 'text/javascript', 'importmap', 'speculationrules']);

/**
 * 找出 HTML 里的内联脚本，算出各自的 CSP 哈希（'sha256-…' 里引号之间的部分）。
 * 带 src 的外部脚本和数据块（例如 type="application/json"）不受 script-src 约束，跳过。
 *
 * @param {string} html
 * @returns {string[]}
 */
export function inlineScriptHashes(html) {
    const hashes = [];
    for (const [, attributes = '', body = ''] of html.matchAll(SCRIPT_PATTERN)) {
        if (/\bsrc\s*=/.test(attributes)) continue;
        const type = (attributes.match(/\btype\s*=\s*"([^"]*)"/)?.[1] ?? '').toLowerCase();
        if (!EXECUTABLE_TYPES.has(type)) continue;
        hashes.push(`sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}`);
    }
    return hashes;
}

/**
 * 人机验证（Cloudflare Turnstile）的脚本和它的小部件（一个内嵌页面）来自这里。
 * 只放开脚本和内嵌页面这两项；站点本来就托管在 Cloudflare 上，信任的范围没有变大（docs/05-threat-model.md 第 5 节）
 */
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

/**
 * 内容安全策略。除了 script-src 里的哈希，其余部分是固定的。
 *
 * @param {Iterable<string>} scriptHashes
 * @returns {string}
 */
export function contentSecurityPolicy(scriptHashes) {
    const scriptSrc = [
        "'self'",
        "'wasm-unsafe-eval'",
        ...[...new Set(scriptHashes)].sort().map((hash) => `'${hash}'`),
        TURNSTILE_ORIGIN,
    ];
    return [
        "default-src 'self'",
        `script-src ${scriptSrc.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data: https:",
        "media-src 'self' blob: https:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        `frame-src ${TURNSTILE_ORIGIN}`,
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ].join('; ');
}

/**
 * _headers 文件的内容。
 *
 * 缓存规则：
 * - 页面（任何路径回退到的 index.html）不缓存，让新版本及时生效。
 * - /_nuxt/* 不设长缓存，写回平台的默认值（每次用 ETag 向服务器确认）。
 *   原因：请求一个不存在的脚本文件时，单页应用的回退会返回 index.html 并套用这条规则，
 *   长缓存会让浏览器把那份 HTML 当成脚本记住很久。
 *
 * 同一个响应头被多条规则命中时值会被拼接，所以覆盖之前先用「! 头名」去掉前面的值。
 * 本地的 wrangler dev 覆盖默认值时也需要这一行，线上不需要；统一写上，两边表现一致。
 *
 * @param {Iterable<string>} scriptHashes
 * @returns {string}
 */
export function buildHeadersFile(scriptHashes) {
    return `/*
  Content-Security-Policy: ${contentSecurityPolicy(scriptHashes)}
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  ! Cache-Control
  Cache-Control: no-cache

/_nuxt/*
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate
`;
}
