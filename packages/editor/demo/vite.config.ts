// 演示页的构建配置。apps/web 接入这个包时需要同样的两项设置，见下面的注释。
import { resolve } from 'node:path';

import { defineConfig } from 'vite';

const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

export default defineConfig({
    root: import.meta.dirname,
    base: './',
    // 预览的 Worker 按 ES 模块构建。默认的格式会把 Worker 打成单个文件，不能分块
    worker: { format: 'es' },
    build: {
        outDir: resolve(import.meta.dirname, '../dist/demo'),
        emptyOutDir: true,
        manifest: true,
        sourcemap: false,
        // 不把小文件内联成 data: 地址。KaTeX 的字体必须作为独立文件从本站加载：
        // 内容安全策略的 font-src 只放行了 'self'
        assetsInlineLimit: 0,
        chunkSizeWarningLimit: 5000,
        rollupOptions: {
            input: {
                index: page('index'),
                'viewer-core': page('viewer-core'),
                viewer: page('viewer'),
                rich: page('rich'),
                markdown: page('markdown'),
            },
        },
    },
});
