// 桌面版画图页的构建，由 apps/desktop/macos/build.sh 调用，产物放进小进程的应用包。
// 构建：yarn workspace @securenote/editor run drawing:build。另写一份 licenses.json：打进去的第三方包的许可全文。
import { resolve } from 'node:path';

import { defineConfig, type Plugin } from 'vite';

import { createLicenseCollector } from '../../shared/build/licenses/plugin';
import { woff2Only } from '../build/katex-fonts';

// ELK 布局引擎约 1.5 MB，图表的配置固定用 dagre（src/viewer/lazy.ts），走不到它：换成空的
const withoutElk = (): Plugin => ({
    name: 'securenote-without-elk',
    enforce: 'pre',
    resolveId: (id) => (id.startsWith('elkjs') ? '\0empty-elk' : null),
    load: (id) => (id === '\0empty-elk' ? 'export default null;' : null),
});

const licenses = createLicenseCollector();

export default defineConfig({
    root: import.meta.dirname,
    base: './',
    plugins: [withoutElk(), woff2Only(), licenses.asset('licenses.json')],
    build: {
        outDir: resolve(import.meta.dirname, '../../../apps/desktop/macos/Generated/Drawing'),
        emptyOutDir: true,
        // 最低 macOS 14 自带的 WebKit
        target: 'safari17',
        assetsInlineLimit: 0,
        modulePreload: { polyfill: false },
        reportCompressedSize: false,
        chunkSizeWarningLimit: 5000,
        rollupOptions: {
            output: {
                entryFileNames: '[hash].js',
                chunkFileNames: '[hash].js',
                assetFileNames: '[hash][extname]',
            },
        },
    },
});
