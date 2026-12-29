// 帮助中心的文章接进 Vite（文章的写法和检查见 scripts/lib/help-content.mjs）：
// - `virtual:help-index`：每篇的标题、一句说明和小节，目录和帮助首页用；
// - content/help 下的 .md：导入得到转好的 HTML，每篇一个代码块，打开时才下载。
import { readFileSync } from 'node:fs';
import { addVitePlugin, defineNuxtModule } from '@nuxt/kit';
import { HELP_DIR, imagePlaceholder, parseHelpPage, readHelp } from '../scripts/lib/help-content.mjs';
import type { Locale } from '../app/utils/locale';

const INDEX_ID = 'virtual:help-index';

export default defineNuxtModule({
    meta: { name: 'securenote-site-help-content' },
    setup() {
        addVitePlugin({
            name: 'securenote-site-help-content',
            enforce: 'pre',
            resolveId: (id: string) => (id === INDEX_ID ? `\0${INDEX_ID}` : undefined),
            load(id: string) {
                if (id === `\0${INDEX_ID}`) {
                    const index = Object.fromEntries(
                        Object.entries(readHelp()).map(([locale, pages]) => [
                            locale,
                            Object.fromEntries(
                                Object.entries(pages).map(([slug, { title, description, sections }]) => [
                                    slug,
                                    { title, description, sections },
                                ]),
                            ),
                        ]),
                    );
                    return `export default ${JSON.stringify(index)};`;
                }
                if (!id.startsWith(`${HELP_DIR}/`) || !id.endsWith('.md')) return undefined;
                const [locale, file] = id.slice(HELP_DIR.length + 1).split('/') as [Locale, string];
                const { html, images } = parseHelpPage(readFileSync(id, 'utf8'), locale, file.slice(0, -3));
                // 截图经过构建，地址只有 hash；?2x 给出显示的宽高（modules/image-size.ts）
                const imports = images.map((image, i) => `import i${i} from ${JSON.stringify(`${image}?2x`)};`);
                const parts = images.reduce(
                    (code, _, i) =>
                        `${code}.replace(${JSON.stringify(imagePlaceholder(i))}, () => \`src="\${i${i}.src}" width="\${i${i}.width}" height="\${i${i}.height}"\`)`,
                    JSON.stringify(html),
                );
                return `${imports.join('\n')}\nexport default ${parts};`;
            },
        });
    },
});
