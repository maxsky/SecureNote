// 升级测试的配置。不要直接运行：由 e2e/upgrade.mjs（yarn e2e:upgrade）启动实例、按顺序调用各个项目。
//   before：旧版本跑完它自己的端到端流程之后，记下快照和登录状态。
//   after-desktop、after-mobile：升级到当前版本之后核对。移动在桌面之后跑。
import { defineConfig, devices } from '@playwright/test';

function requiredEnv(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`缺少环境变量 ${name}。请用 yarn e2e:upgrade 运行升级测试。`);
    return value;
}

const desktop = { baseURL: requiredEnv('E2E_UPGRADE_URL'), viewport: { width: 1440, height: 900 } };

export default defineConfig({
    testDir: './e2e/upgrade',
    outputDir: './e2e/.results/upgrade/artifacts',
    fullyParallel: false,
    // 同一个实例、同一个会话，项目之间有先后，一个一个跑
    workers: 1,
    retries: 0,
    forbidOnly: !!process.env.CI,
    reporter: [['list']],
    timeout: 120_000,
    expect: { timeout: 20_000 },
    use: { locale: 'zh-CN', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
    projects: [
        { name: 'before', testMatch: 'before.spec.ts', use: desktop },
        { name: 'after-desktop', testMatch: 'after.spec.ts', use: desktop },
        {
            name: 'after-mobile',
            testMatch: 'after.spec.ts',
            dependencies: ['after-desktop'],
            use: { ...devices['Pixel 7'], baseURL: desktop.baseURL },
        },
    ],
});
