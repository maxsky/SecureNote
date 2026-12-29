// 桌面版阅读视图的解析脚本（docs/25-desktop-client.md）：一个文件，由 apps/desktop/macos/build.sh 构建后放进应用包。
// 构建：yarn workspace @securenote/editor run reader:build。另写一份 licenses.json：打进去的第三方包的许可全文。
import { resolve } from 'node:path';

import { defineConfig } from 'vite';

import { createLicenseCollector } from '../../shared/build/licenses/plugin';

const licenses = createLicenseCollector();

export default defineConfig({
    root: import.meta.dirname,
    plugins: [licenses.asset('licenses.json')],
    build: {
        outDir: resolve(import.meta.dirname, '../../../apps/desktop/macos/Generated/Reader'),
        emptyOutDir: true,
        // 最低 macOS 14 自带的 JavaScriptCore
        target: 'safari17',
        reportCompressedSize: false,
        chunkSizeWarningLimit: 1000,
        lib: {
            entry: resolve(import.meta.dirname, 'main.ts'),
            formats: ['iife'],
            name: 'snReader',
            fileName: () => 'reader.js',
        },
    },
});
