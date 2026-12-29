// 编辑页的 WebView 离线包（docs/15-mobile-client.md 第 5 节）：App 打包进资源，由 App 里的本地回环服务提供。
// 构建（仓库根目录）：yarn build:mobile-editor
// 产物写到 apps/mobile/assets/editor/，不入库。另写一个清单 sn-editor.json：桥协议版本、编辑器的 schema 版本、
// 内容安全策略、颜色面板的预设。App 从清单里读出「内置的 schema 版本」，回环服务用清单里的策略作响应头。
// 还写一份 licenses.json：打进离线包的第三方包的许可全文，App 登记进许可页（packages/shared/build/licenses）。
import { resolve } from 'node:path';

import { defineConfig, type Plugin } from 'vite';

import { createLicenseCollector } from '../../shared/build/licenses/plugin';
import { woff2Only } from '../build/katex-fonts';
import { EDITOR_SCHEMA_VERSION } from '../src/core/constants';
import { PRESET_SWATCHES } from '../src/core/colors';
import { HIGHLIGHT_COLORS, TEXT_COLORS } from '../src/core/types';
import { BRIDGE_VERSION } from './src/bridge';
import { CONTENT_SECURITY_POLICY } from './src/csp';

// 产物的文件名只保留哈希和扩展名，不带源码文件名（和 apps/web 一样）
const HASH_ONLY = {
    entryFileNames: 'assets/[hash].js',
    chunkFileNames: 'assets/[hash].js',
    assetFileNames: 'assets/[hash][extname]',
};

const manifest = (): Plugin => ({
    name: 'securenote-editor-manifest',
    apply: 'build',
    generateBundle() {
        this.emitFile({
            type: 'asset',
            fileName: 'sn-editor.json',
            source: `${JSON.stringify(
                {
                    bridge: BRIDGE_VERSION,
                    schemaVersion: EDITOR_SCHEMA_VERSION,
                    csp: CONTENT_SECURITY_POLICY,
                    // App 原生工具栏的颜色面板：预设的名字（按显示的顺序）和明暗两种主题下的色值，和 Web 的面板同一份
                    colors: { text: TEXT_COLORS, highlight: HIGHLIGHT_COLORS, swatches: PRESET_SWATCHES },
                },
                null,
                4,
            )}\n`,
        });
    },
});

const licenses = createLicenseCollector();

export default defineConfig({
    root: import.meta.dirname,
    base: './',
    plugins: [manifest(), woff2Only(), licenses.asset('licenses.json')],
    // Markdown 预览的解析 Worker 按 ES 模块构建（和演示页、apps/web 一样）；Worker 里的包也要列进许可声明
    worker: { format: 'es', plugins: () => [licenses.worker()], rollupOptions: { output: HASH_ONLY } },
    build: {
        outDir: resolve(import.meta.dirname, '../../../apps/mobile/assets/editor'),
        emptyOutDir: true,
        // 构建目标沿用 Vite 默认的（chrome111 等），编辑页的门槛是 Chromium 126，比它高
        // 不把小文件内联成 data: 地址：KaTeX 的字体要作为独立文件加载，内容安全策略的 font-src 只放行 'self'
        assetsInlineLimit: 0,
        // Chromium 本来就支持 modulepreload，不要 Vite 注入的兼容代码
        modulePreload: { polyfill: false },
        sourcemap: false,
        reportCompressedSize: false,
        chunkSizeWarningLimit: 5000,
        rollupOptions: { output: HASH_ONLY },
    },
});
