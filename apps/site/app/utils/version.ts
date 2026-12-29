// 版本号的预发布后缀（语义化版本里 - 后面、+ 前面的部分）：-rc.N 是发布候选，别的（-beta.N 等）都算测试版。
// Web 版的版本号取自根目录 package.json（utils/site.ts），App 的取自 data/android.json（utils/download.ts），
// 页面上带后缀的版本旁边标出是哪一种，文案在 texts 的 prerelease。

export type Prerelease = 'rc' | 'beta';

/** 正式版是 null */
export function prereleaseOf(version: string): Prerelease | null {
    const core = version.split('+')[0] ?? '';
    const dash = core.indexOf('-');
    if (dash < 0) return null;
    return core.slice(dash + 1).startsWith('rc') ? 'rc' : 'beta';
}
