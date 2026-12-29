// 设置页有哪些分区、「安全」下面有哪几项，以及旧地址怎么转（桌面、移动端和两张路由表共用）。
// 路由表在入口里就加载，这里只引路由名，不要引别的模块。
import type { RouteRecordRaw } from 'vue-router';
import { ROUTE } from '../../shell/core/navigation';

/** 分区：桌面是左边的标签，移动端是分区列表里的一行。地址是 /settings/<分区> */
export const SETTINGS_SECTIONS = [
    'preferences',
    'security',
    'origin',
    'usage',
    'limits',
    'notifications',
    'shares',
    'storage',
    'backups',
    'transfer',
    'about',
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/**
 * 「安全」下面的几项，按列表里的顺序（D48）：点「安全」先看到这几项的列表，点一项进到 /settings/security/<项>。
 * 它们原来各是一个分区（登录的设备 2026-12-15 挪进来），旧地址 /settings/<项> 照样能打开，见 LEGACY_SECURITY_ROUTE
 */
export const SECURITY_PARTS = ['password', 'passkeys', 'sessions', 'turnstile', 'vault'] as const;
export type SecurityPart = (typeof SECURITY_PARTS)[number];

/**
 * 旧地址 /settings/<安全下面的一项> 转到 /settings/security/<项>（查询参数和 # 后面的照带）。
 * 邮件里的「查看登录的设备」、别处存着的链接都还是旧地址。两张路由表各放一份这条记录
 */
export const LEGACY_SECURITY_ROUTE = {
    path: `settings/:part(${SECURITY_PARTS.join('|')})`,
    name: ROUTE.settingsLegacy,
    redirect: (to) => ({ name: ROUTE.settings, params: { section: 'security', part: to.params.part } }),
} satisfies RouteRecordRaw;
