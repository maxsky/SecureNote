// 开源许可清单的数据（components/LicensesDialog.vue）。构建时收集的声明（packages/shared/build/licenses）里，
// 全文相同的几个包合成一项、包的版本和许可证另成一份；界面上按包名一行一个：名字、版本、许可证，点开看这个包的全部许可文字。
// 只有纯函数，下载在 useThirdPartyLicenses.ts 里。

/** 全文相同的几个包合成的一项 */
export interface LicenseEntry {
    packages: string[];
    text: string;
}

/** 打进产物的一个包 */
export interface PackageLicense {
    name: string;
    version: string;
    /** package.json 里的 license（SPDX 表达式） */
    license: string;
}

export interface LicenseRow {
    name: string;
    /** 同一个包打进了几个版本时都列出，逗号隔开 */
    version: string;
    license: string;
    texts: string[];
}

/** @ 开头的（npm 的作用域）排在最前，别的在后；各自按 ASCII 排，大写在小写前面。和 Web、App 的许可页一样 */
const compareNames = (a: string, b: string): number => {
    const scoped = Number(b.startsWith('@')) - Number(a.startsWith('@'));
    if (scoped !== 0) return scoped;
    return a < b ? -1 : a > b ? 1 : 0;
};

/** 按出现的顺序去重 */
const unique = (values: readonly string[]): string[] => [...new Set(values)];

export function licenseRows(entries: readonly LicenseEntry[], packages: readonly PackageLicense[]): LicenseRow[] {
    const texts = new Map<string, string[]>();
    for (const entry of entries) {
        for (const name of entry.packages) texts.set(name, [...(texts.get(name) ?? []), entry.text]);
    }
    const versions = new Map<string, PackageLicense[]>();
    for (const item of packages) versions.set(item.name, [...(versions.get(item.name) ?? []), item]);
    return [...versions]
        .map(([name, items]) => ({
            name,
            version: unique(items.map((item) => item.version)).join(', '),
            license: unique(items.map((item) => item.license)).join(', '),
            texts: texts.get(name) ?? [],
        }))
        .sort((a, b) => compareNames(a.name, b.name));
}
