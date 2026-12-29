// 全局路由中间件：每次导航前确认启动流程已完成，再按实例和会话的状态决定去哪个页面。
// 判断逻辑在 features/shell/core/navigation.ts 里，这里只负责取状态和执行跳转。
import { defineNuxtRouteMiddleware, navigateTo } from '#app';
import { useSessionStore } from '../features/auth/core/session.store';
import { ensureBooted } from '../features/shell/core/boot';
import { useInstanceStore } from '../features/shell/core/instance.store';
import { decideNavigation } from '../features/shell/core/navigation';

export default defineNuxtRouteMiddleware(async (to) => {
    // 分享页是给访客看的，不走启动流程：不读实例信息，也不碰主人的会话
    if (to.meta.standalone === true) return;
    await ensureBooted();
    const instance = useInstanceStore();
    // 启动失败时不做任何跳转，界面的根组件会显示错误和重试按钮
    if (instance.bootError) return;

    const redirect = to.query.redirect;
    const decision = decideNavigation({
        claimed: instance.claimed,
        canonicalOrigin: instance.canonicalOrigin,
        currentOrigin: window.location.origin,
        enforceCanonicalOrigin: !import.meta.dev,
        authenticated: useSessionStore().isAuthenticated,
        to: {
            name: typeof to.name === 'string' ? to.name : null,
            fullPath: to.fullPath,
            isPublic: to.meta.public === true,
            redirect: typeof redirect === 'string' ? redirect : null,
        },
    });

    if (decision.type === 'external') return navigateTo(decision.url, { external: true, replace: true });
    if (decision.type === 'redirect') return navigateTo(decision.path, { replace: true });
});
