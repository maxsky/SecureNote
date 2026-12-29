// 按设备类型在两张路由表之间选择（docs/14-web-client.md 第 3.3 节）。
// 启动时判定一次；之后窗口大小变化不切换，切换界面需要重新加载页面。
import type { RouterConfig } from '@nuxt/schema';
import desktopRoutes from './routes.desktop';
import mobileRoutes from './routes.mobile';
import { detectDeviceKind } from './utils/helper/device';

export default {
    routes: () => (detectDeviceKind() === 'mobile' ? mobileRoutes : desktopRoutes),
} satisfies RouterConfig;
