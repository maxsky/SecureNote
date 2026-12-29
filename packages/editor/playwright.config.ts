// 浏览器测试的配置。不要直接运行 `playwright test`：
// 演示页的构建和带内容安全策略的静态服务器由 e2e/run.mjs 负责（yarn e2e），地址通过环境变量传进来。
import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) throw new Error('缺少环境变量 E2E_BASE_URL。请用 yarn workspace @securenote/editor e2e 运行浏览器测试。');

export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.spec.ts',
    outputDir: './e2e/.results/artifacts',
    // 用例之间互不依赖，每个用例自己打开页面
    fullyParallel: true,
    // CI 的机器只有两个核。开四个进程的话，几条载入大文档的用例会互相抢 CPU，等待的时间成倍拉长
    workers: process.env.CI ? 2 : 4,
    retries: 0,
    forbidOnly: !!process.env.CI,
    reporter: [['list']],
    timeout: 60_000,
    expect: { timeout: 15_000 },
    use: {
        baseURL,
        browserName: 'chromium',
        locale: 'zh-CN',
        viewport: { width: 1280, height: 800 },
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
});
