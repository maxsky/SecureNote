import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createLicenseCollector } from '../../packages/shared/build/licenses/plugin';
import { sourceUrlOf } from '../web/build/source-url';

// 项目官网（docs/19-decisions.md 的 D36）：和 apps/web 一样是纯静态的单页应用（不做服务端渲染），
// 由只有静态文件的 Worker（wrangler.jsonc）托管。英文在 /，中文在 /zh/。
// 页面的正文由前端渲染；每种语言的入口 HTML 里写好 lang、标题、描述、hreflang 和分享卡片，
// 不执行脚本的抓取器也能拿到，见 scripts/postgenerate.mjs。

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/** 产物的文件名只有 hash 和后缀，不带源文件名，和 apps/web 一样（D32）。Nuxt 自己的脚本本来就是这样，这里补上样式和图片 */
const HASH_ONLY_ASSETS = '_nuxt/[hash][extname]';

const ROOT_PACKAGE = JSON.parse(readFileSync(`${rootDir}../../package.json`, 'utf8')) as {
    version: string;
    repository?: unknown;
};
/** 「源代码」链接取自仓库根目录 package.json 的 repository，和 Web 的设置 · 关于是同一个来源 */
const SOURCE_URL = sourceUrlOf(ROOT_PACKAGE.repository);
if (SOURCE_URL === null) throw new Error('[site] the repository field of the root package.json is missing or invalid');

/**
 * 页脚的「开源许可」：构建时按打进产物的模块收集第三方许可声明，和 Web 的设置 · 关于 · 开源许可是同一个插件
 * （packages/shared/build/licenses）。打开时才下载的代码块，文件名只有 hash。图标的数据由 @nuxt/icon 生成进代码
 * （模块不在 node_modules 里），所以 Lucide 要单独列上
 */
const licenses = createLicenseCollector({ include: { root: rootDir, packages: ['@iconify-json/lucide'] } });

export default defineNuxtConfig({
    compatibilityDate: '2026-11-01',

    // 纯静态的单页应用：`nuxt generate` 输出到 .output/public
    ssr: false,
    devtools: { enabled: false },
    telemetry: false,
    devServer: { port: 3100 },

    // Naive UI 由 modules/naive-ui.ts 接入（modules 目录里的模块自动加载）
    modules: ['@vueuse/nuxt', '@nuxt/icon'],

    css: ['~/assets/css/site.css'],

    app: {
        head: {
            meta: [
                { name: 'viewport', content: 'width=device-width, initial-scale=1' },
                // 浏览器自己的部分（页面底色、滚动条）跟着系统的明暗
                { name: 'color-scheme', content: 'light dark' },
            ],
        },
    },

    // 图标本地打包，和 apps/web/nuxt.config.ts 的设置一样：不向公共的图标服务发任何请求。
    // 只有 .vue 文件里写死名字的图标会被扫描打包
    icon: {
        provider: 'none',
        serverBundle: false,
        fallbackToApi: false,
        clientBundle: {
            scan: true,
            sizeLimitKb: 256,
        },
        // 标志：和 App 的启动图标同一个笔尖（packages/shared/brand/icons，由 apps/mobile/tool/launcher_icons.py --brand 生成）
        customCollections: [
            { prefix: 'sn', dir: fileURLToPath(new URL('../../packages/shared/brand/icons', import.meta.url)) },
        ],
    },

    experimental: {
        // 不输出 Nuxt 的应用清单（_nuxt/builds/latest.json 等）：官网用不到，而且产物里不该有带名字的文件
        appManifest: false,
    },

    hooks: {
        // 关掉「启动后把按需加载的代码块和图片预取一遍」，和 apps/web 一样：截图是滚到才加载的，不该一打开就全下载
        'build:manifest': (manifest) => {
            for (const item of Object.values(manifest)) item.prefetch = false;
        },
    },

    vite: {
        plugins: [licenses.module()],
        build: {
            // 不把小文件内联成 data: 地址，所有资源都是站内的文件
            assetsInlineLimit: 0,
            rollupOptions: { output: { assetFileNames: HASH_ONLY_ASSETS } },
        },
        define: {
            __APP_VERSION__: JSON.stringify(ROOT_PACKAGE.version),
            __SOURCE_URL__: JSON.stringify(SOURCE_URL),
        },
    },
});
