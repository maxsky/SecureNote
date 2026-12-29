// 桌面的路由表。路径和路由名必须与 routes.mobile.ts 完全一致（test/routes.test.ts 保证这一点），
// 这样同一个链接在两种设备上都能打开对应的页面。页面组件全部按需加载。
import type { RouteRecordRaw } from 'vue-router';
import { LEGACY_SECURITY_ROUTE } from './features/settings/core/sections';
import { ROUTE } from './features/shell/core/navigation';

/**
 * 一个页面：key 相同的地址算同一个页面，在它们之间换地址（换文件夹、换笔记、换设置的分区）不重新创建页面，
 * 也没有切换的动画。换到别的页面时，旧页面立刻消失、新页面淡入（样式在 assets/css/transitions.css）：
 * 不等旧页面淡出，中间没有空白（用户 2026-12-22 试过三种后定的）。
 * 用 out-in：旧页面先移走（没有离开的动画，一两帧），新页面再插进来，页面上不会同时有两份
 * （同时有的话，读屏和按名字找按钮的测试会碰到隐藏着的旧页面）。
 */
const page = (key: string) => ({ key, pageTransition: { name: 'sn-page-in', mode: 'out-in' as const } });

export default [
    {
        path: '/',
        component: () => import('./features/shell/ui-desktop/AppRoot.vue'),
        children: [
            // 主界面的几个地址共用一个页面：选中哪个文件夹、打开哪篇笔记由地址决定
            {
                path: '',
                name: ROUTE.home,
                meta: page('library'),
                component: () => import('./features/shell/ui-desktop/HomePage.vue'),
            },
            {
                path: 'recent',
                name: ROUTE.recent,
                meta: page('library'),
                component: () => import('./features/shell/ui-desktop/HomePage.vue'),
            },
            {
                path: 'folders/:folderId',
                name: ROUTE.folder,
                meta: page('library'),
                component: () => import('./features/shell/ui-desktop/HomePage.vue'),
            },
            {
                path: 'notes/:noteId',
                name: ROUTE.note,
                meta: page('library'),
                component: () => import('./features/shell/ui-desktop/HomePage.vue'),
            },
            // 搜索结果显示在主界面的中间一栏
            {
                path: 'search',
                name: ROUTE.search,
                meta: page('library'),
                component: () => import('./features/shell/ui-desktop/HomePage.vue'),
            },
            {
                path: 'trash',
                name: ROUTE.trash,
                meta: page('trash'),
                component: () => import('./features/notes/ui-desktop/TrashPage.vue'),
            },
            // 私密笔记本：几个地址共用一个页面，没创建显示创建向导，上着锁显示解锁界面
            {
                path: 'vault',
                name: ROUTE.vault,
                meta: page('vault'),
                component: () => import('./features/vault/ui-desktop/VaultPage.vue'),
            },
            {
                path: 'vault/folders/:folderId',
                name: ROUTE.vaultFolder,
                meta: page('vault'),
                component: () => import('./features/vault/ui-desktop/VaultPage.vue'),
            },
            {
                path: 'vault/notes/:noteId',
                name: ROUTE.vaultNote,
                meta: page('vault'),
                component: () => import('./features/vault/ui-desktop/VaultPage.vue'),
            },
            {
                path: 'vault/search',
                name: ROUTE.vaultSearch,
                meta: page('vault'),
                component: () => import('./features/vault/ui-desktop/VaultPage.vue'),
            },
            {
                path: 'vault/trash',
                name: ROUTE.vaultTrash,
                meta: page('vault'),
                component: () => import('./features/vault/ui-desktop/VaultPage.vue'),
            },
            {
                // 设置：/settings/<分区>，「安全」下面的一项是 /settings/security/<项>
                path: 'settings/:section?/:part?',
                name: ROUTE.settings,
                meta: page('settings'),
                component: () => import('./features/settings/ui-desktop/SettingsPage.vue'),
            },
            // 旧地址 /settings/password 等（它们 2026-12-15 起在「安全」下面）
            LEGACY_SECURITY_ROUTE,
            {
                path: 'setup',
                name: ROUTE.setup,
                meta: { ...page('setup'), public: true },
                component: () => import('./features/auth/ui-desktop/SetupPage.vue'),
            },
            {
                path: 'login',
                name: ROUTE.login,
                meta: { ...page('login'), public: true },
                component: () => import('./features/auth/ui-desktop/LoginPage.vue'),
            },
            {
                path: 'recover',
                name: ROUTE.recover,
                meta: { ...page('recover'), public: true },
                component: () => import('./features/auth/ui-desktop/RecoverPage.vue'),
            },
        ],
    },
    // 访客看到的分享页。两套界面共用同一个页面：它不用任何一个界面库，也不走登录那一套启动流程
    {
        path: '/s/:shareId',
        name: ROUTE.share,
        meta: { public: true, standalone: true },
        component: () => import('./features/share-page/ui/SharePage.vue'),
    },
    // App 登录时做人机验证的小页面：App 在临时的 WebView 里打开它。和分享页一样不走启动流程、不用界面库
    {
        path: '/app/turnstile',
        name: ROUTE.appTurnstile,
        meta: { public: true, standalone: true },
        component: () => import('./features/auth/ui/AppTurnstilePage.vue'),
    },
    // 还没有实现的路径一律回到首页
    { path: '/:pathMatch(.*)*', name: ROUTE.notFound, redirect: '/' },
] satisfies RouteRecordRaw[];
