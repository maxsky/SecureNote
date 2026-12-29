import { defineConfig } from 'vitest/config';

// 单元测试只覆盖不依赖 Nuxt 运行环境的代码（纯函数、路由表、代码检查规则）。
// 页面的完整流程由端到端测试覆盖（yarn e2e）。
export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
    },
});
