// 把 Vant 的图标字体改成本站文件（docs/14-web-client.md 第 7 节）。
//
// Vant 的图标样式（vant/es/icon/index.css）里，字体是内嵌的 data: 地址，后面还跟着一个指向第三方 CDN 的备用地址。
// 在 font-src 'self' 下两者都会被拦，而 van-cell 的箭头、导航栏的返回箭头等都依赖这个字体。
// 这个插件在构建时把内嵌的字体取出来放到 public/fonts/ 下，并把 @font-face 的 src 改成只指向本站的这一个文件。
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

const FONT_SRC_PATTERN =
    /src:url\(data:font\/woff2;charset=utf-8;base64,([A-Za-z0-9+/=]+)\)\s*format\("woff2"\)\s*,\s*url\([^)]*\)\s*format\("woff"\)/;

/** 这个插件写出的字体文件。带 vant-icon. 前缀的是文件名还带名字时的旧文件，一并清掉 */
const FONT_FILE_PATTERN = /^(?:vant-icon\.)?[0-9a-f]{8}\.woff2$/;

/** Vite 给模块 id 加的查询串和 Windows 的反斜杠都去掉，便于比较路径。 */
const normalizeId = (id: string): string => id.split('?')[0]!.replaceAll('\\', '/');

export function vantIconFontSelfHost(rootDir: string): Plugin {
    const require = createRequire(join(rootDir, 'package.json'));
    const cssFile = join(dirname(require.resolve('vant/package.json')), 'es/icon/index.css');
    const match = readFileSync(cssFile, 'utf8').match(FONT_SRC_PATTERN);
    if (!match?.[1]) {
        throw new Error(
            '[vant-icon-font] 没有在 vant/es/icon/index.css 里找到预期的 @font-face 写法，Vant 的版本可能变了',
        );
    }

    const font = Buffer.from(match[1], 'base64');
    // 文件名只有 hash（见 nuxt.config.ts 的 HASH_ONLY）
    const fileName = `${createHash('sha256').update(font).digest('hex').slice(0, 8)}.woff2`;
    const fontsDir = join(rootDir, 'public/fonts');
    mkdirSync(fontsDir, { recursive: true });
    // Vant 升级后字体的哈希会变，清掉旧的文件
    for (const entry of readdirSync(fontsDir)) {
        if (FONT_FILE_PATTERN.test(entry) && entry !== fileName) rmSync(join(fontsDir, entry));
    }
    writeFileSync(join(fontsDir, fileName), font);

    return {
        name: 'securenote:vant-icon-font',
        enforce: 'pre',
        transform(code, id) {
            if (!normalizeId(id).endsWith('vant/es/icon/index.css')) return;
            if (!FONT_SRC_PATTERN.test(code)) return;
            return { code: code.replace(FONT_SRC_PATTERN, `src:url(/fonts/${fileName}) format("woff2")`), map: null };
        },
    };
}
