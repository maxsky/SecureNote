// 移动的路由表。路径和路由名必须与 routes.desktop.ts 完全一致（test/routes.test.ts 保证这一点），
// 这样同一个链接在两种设备上都能打开对应的页面。页面组件全部按需加载。
import type { RouteRecordRaw } from 'vue-router';
import { LEGACY_SECURITY_ROUTE } from './features/settings/core/sections';
import { ROUTE } from './features/shell/core/navigation';

/** 主界面：key 相同的地址算同一个页面（Nuxt 的 NuxtPage 认 meta.key） */
const LIBRARY = { key: 'library' };
const VAULT = { key: 'vault' };

export default [
    {
        path: '/',
        component: () => import('./features/shell/ui-mobile/AppRoot.vue'),
        children: [
            // 主界面的几个地址共用一个页面（key 相同）：一屏一层，在它们之间进出不重新创建页面
            {
                path: '',
                name: ROUTE.home,
                meta: LIBRARY,
                component: () => import('./features/shell/ui-mobile/HomePage.vue'),
            },
            {
                path: 'recent',
                name: ROUTE.recent,
                meta: LIBRARY,
                component: () => import('./features/shell/ui-mobile/HomePage.vue'),
            },
            {
                path: 'folders/:folderId',
                name: ROUTE.folder,
                meta: LIBRARY,
                component: () => import('./features/shell/ui-mobile/HomePage.vue'),
            },
            {
                path: 'notes/:noteId',
                name: ROUTE.note,
                meta: LIBRARY,
                component: () => import('./features/shell/ui-mobile/HomePage.vue'),
            },
            {
                path: 'search',
                name: ROUTE.search,
                meta: LIBRARY,
                component: () => import('./features/shell/ui-mobile/HomePage.vue'),
            },
            {
                path: 'trash',
                name: ROUTE.trash,
                component: () => import('./features/notes/ui-mobile/TrashPage.vue'),
            },
            // 私密笔记本：几个地址共用一个页面（和主界面一样），回收站单独一个
            {
                path: 'vault',
                name: ROUTE.vault,
                meta: VAULT,
                component: () => import('./features/vault/ui-mobile/VaultPage.vue'),
            },
            {
                path: 'vault/folders/:folderId',
                name: ROUTE.vaultFolder,
                meta: VAULT,
                component: () => import('./features/vault/ui-mobile/VaultPage.vue'),
            },
            {
                path: 'vault/notes/:noteId',
                name: ROUTE.vaultNote,
                meta: VAULT,
                component: () => import('./features/vault/ui-mobile/VaultPage.vue'),
            },
            {
                path: 'vault/search',
                name: ROUTE.vaultSearch,
                meta: VAULT,
                component: () => import('./features/vault/ui-mobile/VaultPage.vue'),
            },
            {
                path: 'vault/trash',
                name: ROUTE.vaultTrash,
                component: () => import('./features/vault/ui-mobile/VaultPage.vue'),
            },
            {
                // 设置：/settings/<分区>，「安全」下面的一项是 /settings/security/<项>
                path: 'settings/:section?/:part?',
                name: ROUTE.settings,
                component: () => import('./features/settings/ui-mobile/SettingsPage.vue'),
            },
            // 旧地址 /settings/password 等（它们 2026-12-15 起在「安全」下面）
            LEGACY_SECURITY_ROUTE,
            {
                path: 'setup',
                name: ROUTE.setup,
                meta: { public: true },
                component: () => import('./features/auth/ui-mobile/SetupPage.vue'),
            },
            {
                path: 'login',
                name: ROUTE.login,
                meta: { public: true },
                component: () => import('./features/auth/ui-mobile/LoginPage.vue'),
            },
            {
                path: 'recover',
                name: ROUTE.recover,
                meta: { public: true },
                component: () => import('./features/auth/ui-mobile/RecoverPage.vue'),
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
