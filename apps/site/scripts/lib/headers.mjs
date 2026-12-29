// 官网的响应头文件 _headers（Workers 的静态资源支持它）。只有纯函数，读写文件在 scripts/postgenerate.mjs 里。
//
// 思路和 Web 的一样（apps/web/scripts/lib/headers.mjs、docs/14-web-client.md 第 7 节），但更严：
// 官网不需要 WebAssembly、Web Worker、外部图片和人机验证，除了本站的文件（和图标用的 data: 图片）什么都不放行。
// 例外有两个（都是2026-12-01 定的，docs/19-decisions.md 的 D36）：GitHub 的接口，页头的星标数由浏览器向它取；
// Cloudflare Web Analytics，Cloudflare 往页面里插入的访问统计脚本和它上报的地址。
// Cloudflare 另外插入的「JavaScript 检测」内联脚本（识别机器人，2026-12-01 定的不拦）每次内容都不同，没法按哈希放行：
// script-src 里放一个 nonce，Cloudflare 读响应头里的 nonce，加到它插入的脚本上（Cloudflare 文档的做法，不用 'unsafe-inline'）。

/**
 * 内容安全策略。script-src 里放 Nuxt 外壳页面里内联脚本的哈希（每次构建都会变），其余是固定的。
 * style-src 要 'unsafe-inline'：Naive UI 的样式是 <style> 标签和行内样式。
 * img-src 要 data:：@nuxt/icon 把本地打包的 Lucide 图标写成样式里 data: 地址的 SVG（和 Web 一样），不会向外发请求。
 * connect-src 多放行 https://api.github.com：页头取仓库的星标数（app/utils/site.ts 的 fetchStars）。
 * script-src 放行 https://static.cloudflareinsights.com、connect-src 放行 https://cloudflareinsights.com：
 * Cloudflare Web Analytics 的统计脚本（带完整性校验）和它上报的地址，按 Cloudflare 文档的写法。
 * script-src 的 nonce 给 Cloudflare 插入的「JavaScript 检测」脚本用。静态文件的响应头不能每个请求都换，
 * 只能每次构建随机生成一个：官网是纯静态页面，没有用户提交的内容，别人没法往页面里注入带它的脚本。
 *
 * @param {Iterable<string>} scriptHashes CSP 哈希（'sha256-…' 引号之间的部分）
 * @param {string} nonce 这次构建的 nonce（Base64）
 * @returns {string}
 */
export function contentSecurityPolicy(scriptHashes, nonce) {
    const scriptSrc = [
        "'self'",
        'https://static.cloudflareinsights.com',
        `'nonce-${nonce}'`,
        ...[...new Set(scriptHashes)].sort().map((hash) => `'${hash}'`),
    ];
    return [
        "default-src 'none'",
        `script-src ${scriptSrc.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self' https://api.github.com https://cloudflareinsights.com",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ].join('; ');
}

/**
 * _headers 文件的内容。
 *
 * 不写 Cache-Control：静态资源的默认值是 public, max-age=0, must-revalidate，浏览器每次用 ETag 确认，
 * 新版本上线后立刻生效，确认请求是免费的。不给 /_nuxt/* 设长缓存，原因和 Web 一样（docs/14-web-client.md 第 7 节）：
 * 部署的那一刻新旧版本并存，找不到的脚本会拿到 404 页面，长缓存会让浏览器把它记很久。
 *
 * APK（Android App 的安装包，scripts/lib/apk.mjs）的文件名只有 hash，每个另写一条 Content-Disposition，
 * 直接打开地址下载时也存成 securenote-<版本>-<架构>.apk。页面上的链接另有 download 属性。
 *
 * @param {Iterable<string>} scriptHashes
 * @param {string} nonce
 * @param {{ path: string, name: string }[]} [downloads] APK 在站内的地址和下载时的文件名
 * @returns {string}
 */
export function buildHeadersFile(scriptHashes, nonce, downloads = []) {
    const rules = downloads.map(
        ({ path, name }) => `
${path}
  Content-Disposition: attachment; filename="${name}"
`,
    );
    return `/*
  Content-Security-Policy: ${contentSecurityPolicy(scriptHashes, nonce)}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
${rules.join('')}`;
}
