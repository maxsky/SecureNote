import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VantResolver } from '@vant/auto-import-resolver';
import Components from 'unplugin-vue-components/vite';
import { createLicenseCollector } from '../../packages/shared/build/licenses/plugin';
import { bootFailureScript } from './build/boot-failure';
import { chunkReport } from './build/chunk-report';
import { sourceUrlOf } from './build/source-url';
import { vantIconFontSelfHost } from './build/vant-icon-font';
import { workerReport, workerReportReset } from './build/worker-report';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const cacheDir = `${rootDir}node_modules/.cache/securenote`;

/**
 * 产物的文件名只有 hash 和后缀，不带源文件名（2026-11-27 定的，以后所有前端都这样）：
 * 脚本、样式、字体、图片、Web Worker 都一样。Nuxt 自己的脚本本来就是这样，这里补上样式、资源和 Worker
 */
const HASH_ONLY = {
    entryFileNames: '_nuxt/[hash].js',
    chunkFileNames: '_nuxt/[hash].js',
    assetFileNames: '_nuxt/[hash][extname]',
};

const ROOT_PACKAGE = JSON.parse(readFileSync(`${rootDir}../../package.json`, 'utf8')) as {
    version: string;
    repository?: unknown;
};
/**
 * 前端的构建版本取仓库根目录 package.json 的版本号，与服务端的 SERVER_VERSION 保持一致（有测试保证）。
 * 部署脚本给了构建号时接在后面（1.0.0+a1b2c3d，scripts/build-id.mjs），和 Worker 报的一样
 */
const BUILD = process.env.SECURENOTE_BUILD ?? '';
const APP_VERSION = /^[0-9a-f]{7}$/.test(BUILD) ? `${ROOT_PACKAGE.version}+${BUILD}` : ROOT_PACKAGE.version;
/** 「源代码」链接（设置 · 关于、分享页底部），取自根目录 package.json 的 repository（build/source-url.ts） */
const SOURCE_URL = sourceUrlOf(ROOT_PACKAGE.repository);

/**
 * 第三方许可声明（设置 · 关于 · 开源许可）：构建时按打进产物的模块收集，作为一个按需加载的代码块，文件名只有 hash。
 * 图标的数据由 @nuxt/icon 生成进代码（模块 id 不在 node_modules 里），所以 Lucide 要单独列上
 */
const licenses = createLicenseCollector({ include: { root: rootDir, packages: ['@iconify-json/lucide'] } });

/** 本地开发时 API 所在的地址：在仓库根目录运行 `yarn dev`（wrangler dev）得到的那个。 */
const DEV_API_ORIGIN = process.env.SECURENOTE_DEV_API ?? 'http://127.0.0.1:8787';

// 设计见 docs/14-web-client.md。Naive UI 由 modules/naive-ui.ts 接入。
export default defineNuxtConfig({
    compatibilityDate: '2026-11-01',

    // 纯静态的单页应用：`nuxt generate` 输出到 .output/public，由 Worker 的 Static Assets 托管
    ssr: false,
    // 路由表在 app/router.options.ts 里按设备选择，没有 pages 目录，所以要显式打开路由
    pages: true,
    devtools: { enabled: false },
    telemetry: false,

    modules: ['@pinia/nuxt', '@vueuse/nuxt', '@nuxt/icon'],

    // 页面切换的动画（见 routes.desktop.ts）
    css: ['~/assets/css/transitions.css', '~/assets/css/settings.css'],

    app: {
        head: {
            htmlAttrs: { lang: 'zh-CN' },
            title: 'SecureNote',
            meta: [
                { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
                { name: 'robots', content: 'noindex, nofollow' },
            ],
            // 网站图标的占位：构建后 scripts/postgenerate.mjs 换成 packages/shared/brand/icon.png（文件名只有 hash）。
            // 不在运行时用 useHead 加：那会让 unhead 重新渲染 <head>，把语言插件设好的 <html lang> 改回这里的 zh-CN
            link: [{ rel: 'icon', href: 'data:,' }],
            script: [{ innerHTML: bootFailureScript, tagPriority: 'critical' }],
        },
    },

    // 图标本地打包：默认配置会在运行时向公共的图标服务请求数据，
    // 那会被 connect-src 'self' 拦住，也会向第三方暴露访问。
    // 只有模板里写死名字的图标会被打包；运行时拼出名字的要列进 clientBundle.icons
    icon: {
        provider: 'none',
        serverBundle: false,
        fallbackToApi: false,
        // 标志：和 App 的启动图标、官网同一个笔尖（packages/shared/brand/icons，由 apps/mobile/tool/launcher_icons.py --brand 生成）
        customCollections: [
            { prefix: 'sn', dir: fileURLToPath(new URL('../../packages/shared/brand/icons', import.meta.url)) },
            // 列表里的文件夹、两种笔记和「最新」：带颜色，一眼分得出
            { prefix: 'item', dir: fileURLToPath(new URL('../../packages/shared/brand/items', import.meta.url)) },
        ],
        clientBundle: {
            scan: true,
            sizeLimitKb: 256,
            // 这些图标是在脚本里用渲染函数给出的（树形组件的前缀、下拉菜单的选项），扫描模板时找不到，手动列出
            icons: [
                'item:folder',
                'item:rich',
                'item:markdown',
                'item:recent',
                'lucide:folder',
                'lucide:plus',
                'lucide:folder-plus',
                'lucide:pencil',
                'lucide:trash-2',
                'lucide:file-text',
                'lucide:file-code',
                'lucide:pin',
                'lucide:pin-off',
                'lucide:folder-input',
                'lucide:replace',
                'lucide:lock-keyhole',
                'lucide:lock-keyhole-open',
                'lucide:arrow-up',
                'lucide:arrow-down',
                'lucide:lock',
                'lucide:log-out',
                // 编辑器工具栏的按钮写成了数据（notes/core/useEditorToolbar.ts），模板里的图标名是变量
                'lucide:undo-2',
                'lucide:redo-2',
                'lucide:bold',
                'lucide:italic',
                'lucide:strikethrough',
                'lucide:code',
                'lucide:list',
                'lucide:list-ordered',
                'lucide:list-checks',
                'lucide:text-quote',
                'lucide:square-code',
                'lucide:table',
                'lucide:minus',
                'lucide:link',
                'lucide:sigma',
                'lucide:square-sigma',
                'lucide:workflow',
            ],
        },
    },

    experimental: {
        // 部署新版本后，旧页面请求已不存在的脚本文件时自动刷新
        emitRouteChunkError: 'automatic',
        // 不输出 Nuxt 自己的应用清单（_nuxt/builds/latest.json 等）：新版本的检测用的是我们自己的
        // 版本比较（app/features/shell/core/version.ts），而产物里不该有带名字的文件
        appManifest: false,
    },

    hooks: {
        // 关掉「启动后把所有按需加载的代码块预取一遍」：
        // 否则桌面会下载 Vant 的代码，移动会下载 Naive UI 的代码
        'build:manifest': (manifest) => {
            for (const item of Object.values(manifest)) item.prefetch = false;
        },
    },

    nitro: {
        // 只在 `nuxt dev` 时起作用：把接口请求转给本地的 wrangler dev。
        // 服务端会比较 Origin 和请求地址来防跨站请求，所以把 Origin 一并改成目标地址
        devProxy: {
            '/api': { target: `${DEV_API_ORIGIN}/api`, changeOrigin: true, headers: { origin: DEV_API_ORIGIN } },
        },
    },

    vite: {
        plugins: [
            // Vant 的组件按需引入，样式随组件一起引入。不使用 @vant/nuxt（在 Nuxt 4.7 下样式全部丢失）
            Components({ dts: false, dirs: [], resolvers: [VantResolver()] }),
            vantIconFontSelfHost(rootDir),
            chunkReport(`${cacheDir}/chunk-report.json`),
            workerReportReset(`${cacheDir}/worker-report.json`),
            licenses.module(),
        ],
        // 口令派生的 Web Worker 是 ES 模块
        worker: {
            format: 'es',
            plugins: () => [workerReport(`${cacheDir}/worker-report.json`), licenses.worker()],
            rollupOptions: { output: HASH_ONLY },
        },
        build: {
            // 不把小文件内联成 data: 地址。KaTeX 有的字体只有 3 KB 多，低于默认的内联阈值，
            // 内联之后会被内容安全策略的 font-src 'self' 拦住
            assetsInlineLimit: 0,
            rollupOptions: { output: { assetFileNames: HASH_ONLY.assetFileNames } },
        },
        // 版本用来和服务端版本比较，不一致时提示刷新（app/features/shell/core/version.ts）；
        // 源代码的地址见 app/features/shell/core/about.ts
        define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __SOURCE_URL__: JSON.stringify(SOURCE_URL) },
    },
});
