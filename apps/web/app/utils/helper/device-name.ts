// 从浏览器信息得出一个简短的设备名，例如「Chrome · Windows」。
// 登录时发给服务端，显示在会话列表里，方便主人认出是哪台设备。

import { pickLocale } from './locale';

export interface BrowserHints {
    userAgent: string;
    /** navigator.userAgentData.brands（只有基于 Chromium 的浏览器提供） */
    brands?: ReadonlyArray<{ brand: string }>;
    /** navigator.userAgentData.platform */
    platform?: string;
    /** navigator.maxTouchPoints，用来区分 iPad 和 Mac */
    maxTouchPoints?: number;
}

const UNKNOWN_BROWSER = pickLocale({ 'zh-CN': '浏览器', en: 'Browser' });
const UNKNOWN_SYSTEM = pickLocale({ 'zh-CN': '未知系统', en: 'Unknown OS' });

/** 品牌列表里的名字 → 显示名。顺序有意义：先认具体的浏览器，最后才是通用的 Chromium。 */
const BRAND_NAMES: ReadonlyArray<[string, string]> = [
    ['Microsoft Edge', 'Edge'],
    ['Opera', 'Opera'],
    ['Brave', 'Brave'],
    ['Vivaldi', 'Vivaldi'],
    ['Google Chrome', 'Chrome'],
    ['HeadlessChrome', 'Chrome'],
    ['Chromium', 'Chromium'],
];

/** 用户代理字符串里的特征 → 显示名。顺序有意义：Edge、Opera 的字符串里也带 Chrome 和 Safari。 */
const UA_BROWSERS: ReadonlyArray<[RegExp, string]> = [
    [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
    [/\bOPR\//, 'Opera'],
    [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
    // 不加单词边界：无头模式自称 HeadlessChrome
    [/(?:Chrome|CriOS)\//, 'Chrome'],
    [/\bSafari\//, 'Safari'],
];

const PLATFORM_NAMES: Readonly<Record<string, string>> = {
    Windows: 'Windows',
    macOS: 'macOS',
    Android: 'Android',
    iOS: 'iOS',
    Linux: 'Linux',
    'Chrome OS': 'ChromeOS',
    'Chromium OS': 'ChromeOS',
};

function browserName(hints: BrowserHints): string {
    const brands = hints.brands?.map((item) => item.brand) ?? [];
    for (const [brand, name] of BRAND_NAMES) {
        if (brands.includes(brand)) return name;
    }
    for (const [pattern, name] of UA_BROWSERS) {
        if (pattern.test(hints.userAgent)) return name;
    }
    return UNKNOWN_BROWSER;
}

function systemName(hints: BrowserHints): string {
    const ua = hints.userAgent;
    // 先看用户代理字符串里明确的移动系统，再看 userAgentData.platform
    if (/\bAndroid\b/.test(ua)) return 'Android';
    if (/\b(?:iPhone|iPod)\b/.test(ua)) return 'iOS';
    if (/\biPad\b/.test(ua)) return 'iPadOS';
    const fromPlatform = hints.platform ? PLATFORM_NAMES[hints.platform] : undefined;
    if (fromPlatform) return fromPlatform;
    if (/\bWindows\b/.test(ua)) return 'Windows';
    // iPad 上的 Safari 默认自称是 Mac，只能靠触摸点数区分
    if (/\bMacintosh\b/.test(ua)) return (hints.maxTouchPoints ?? 0) > 1 ? 'iPadOS' : 'macOS';
    if (/\bCrOS\b/.test(ua)) return 'ChromeOS';
    if (/\bLinux\b/.test(ua)) return 'Linux';
    return UNKNOWN_SYSTEM;
}

/** 由浏览器信息得出设备名：「浏览器 · 系统」。 */
export function describeDevice(hints: BrowserHints): string {
    return `${browserName(hints)} · ${systemName(hints)}`;
}

interface NavigatorWithUserAgentData extends Navigator {
    userAgentData?: { brands?: ReadonlyArray<{ brand: string }>; platform?: string };
}

/** 当前浏览器的设备名。 */
export function currentDeviceName(): string {
    const nav = navigator as NavigatorWithUserAgentData;
    return describeDevice({
        userAgent: nav.userAgent,
        brands: nav.userAgentData?.brands,
        platform: nav.userAgentData?.platform,
        maxTouchPoints: nav.maxTouchPoints,
    });
}
