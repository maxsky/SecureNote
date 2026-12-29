import type { Plugin } from 'vite';

// KaTeX 的样式表给每种字体列了 woff2、woff、ttf 三种格式。App 的编辑页（Chromium 126 以上）和桌面版的
// 画图页（macOS 14 以上的 WebKit）只会用到 woff2；另外两种从样式表里删掉，就不会打进包里（少约 0.9 MB）。
// 删完再检查一遍产物：KaTeX 改了样式表的写法、正则没匹配上时构建失败，而不是悄悄把字体又带回来
const FALLBACK_FONT = /,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g;

export const woff2Only = (): Plugin => ({
    name: 'securenote-katex-woff2-only',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
        if (!/[\\/]katex[\\/]dist[\\/]katex(?:\.min)?\.css(?:\?|$)/.test(id)) {
            return null;
        }
        return { code: code.replace(FALLBACK_FONT, ''), map: null };
    },
    generateBundle(_, bundle) {
        const leftover = Object.keys(bundle).filter((name) => /\.(?:woff|ttf)$/.test(name));
        if (leftover.length > 0) {
            this.error(`产物里不应有 woff、ttf 字体（KaTeX 的样式表写法可能变了）：${leftover.join(', ')}`);
        }
    },
});
