// 端到端测试的配置。不要直接运行 `playwright test`：
// 被测的实例由 e2e/run.mjs 启动（yarn e2e），地址通过环境变量传进来。
import { defineConfig, devices, type Project } from '@playwright/test';
import { CHAINS, chainUrlVar, VIEWPORTS, type Chain, type Viewport } from './e2e/chains.mjs';

/**
 * 每个视口的每条链是一个项目：自己的实例、自己的浏览器上下文，链内的用例按顺序走，不同的链同时跑。
 * 只有 e2e/run.mjs 起了实例的（有地址的）才定义，--project、--until 的筛选在 run.mjs 里做
 */
const projects: Project[] = [];
for (const viewport of VIEWPORTS) {
    for (const chain of CHAINS) {
        const baseURL = process.env[chainUrlVar(viewport, chain)];
        if (baseURL) projects.push(project(viewport, chain, baseURL));
    }
}
if (projects.length === 0) {
    throw new Error('缺少被测实例的地址（E2E_URL_*）。请用 yarn e2e 运行端到端测试，它会启动被测的实例。');
}

function project(viewport: Viewport, chain: Chain, baseURL: string): Project {
    const metadata = { viewport, chain };
    const name = `${viewport}-${chain}`;
    const testMatch = `${chain}.spec.ts`;
    if (viewport === 'desktop') {
        return {
            name,
            testMatch,
            metadata,
            // yarn e2e --safari 时改用 WebKit（桌面 Safari 的引擎），证书和下面的 iPhone 一样是自签的
            use: {
                ...(process.env.E2E_WEBKIT ? devices['Desktop Safari'] : {}),
                baseURL,
                viewport: { width: 1440, height: 900 },
                ignoreHTTPSErrors: !!process.env.E2E_WEBKIT,
            },
        };
    }
    return {
        name,
        testMatch,
        metadata,
        // 窄视口加触摸输入，应用据此判定为移动设备。yarn e2e --iphone 时改用 WebKit（iPhone），
        // 专门找 iOS 上才有的问题（mousedown、软键盘之类）
        use: {
            ...(process.env.E2E_WEBKIT ? devices['iPhone 15'] : devices['Pixel 7']),
            baseURL,
            // --iphone 时实例用的是 wrangler 自签的证书（见 e2e/run.mjs）
            ignoreHTTPSErrors: !!process.env.E2E_WEBKIT,
        },
    };
}

export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.spec.ts',
    // 升级测试有自己的配置和入口（yarn e2e:upgrade，playwright.upgrade.config.ts）
    testIgnore: '**/upgrade/**',
    outputDir: './e2e/.results/artifacts',
    // 一条链对应一个独立的实例，各条链同时跑；同一条链内的用例是有先后顺序的一条流程
    fullyParallel: false,
    workers: projects.length,
    // 不重试：流程是有状态的（实例只能认领一次），而且认证接口有每分钟 5 次的限流
    retries: 0,
    forbidOnly: !!process.env.CI,
    reporter: [['list']],
    // 口令派生（Argon2id，64 MiB）在慢机器上要几秒钟
    timeout: 120_000,
    expect: { timeout: 20_000 },
    use: {
        locale: 'zh-CN',
        // WebKit（--iphone、--safari）录制轨迹时每个操作要多花好几秒（截屏），一条用例就超时了：只在 Chromium 上录
        trace: process.env.E2E_WEBKIT ? 'off' : 'retain-on-failure',
        screenshot: 'only-on-failure',
        // yarn e2e --dark：系统是深色，应用默认跟随系统，整套截图都是深色的
        colorScheme: process.env.E2E_DARK ? 'dark' : 'light',
    },
    projects,
});
