import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        // 默认在 Node 里跑；需要 DOM 的测试文件在开头用 `// @vitest-environment jsdom` 声明。
        // 安全相关的测试必须在 jsdom 里跑：同样的代码在没有 DOM 的环境里会把原始 HTML 按文字保留，
        // 只在那里测会误以为默认就是安全的。
        environment: 'node',
        // 1 MiB 的解析基准在慢机器上留足余量
        testTimeout: 60_000,
    },
});
