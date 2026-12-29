// 设置 · 关于 · 开源许可的数据。构建时收集的声明（packages/shared/build/licenses）里，同一组里全文相同的几个包合成一项；
// 界面上先分组，组里同一前缀的包（如 @codemirror）收成一行，点开一个包看它的全部许可文字，和 App 的许可页一样。

/** 分组，按显示的顺序。哪个包归哪一组由构建时的 groups.ts 定 */
export const LICENSE_GROUP_ORDER = ['code', 'richtext', 'diagrams', 'ui'] as const;

export type LicenseGroupKey = (typeof LICENSE_GROUP_ORDER)[number];

export interface LicenseEntry {
    packages: string[];
    text: string;
    /** 没有、或者不认识的归到 ui */
    group?: string;
}

export interface LicenseRow {
    name: string;
    texts: string[];
}

/** 组里的一行：单独的一个包，或者收拢起来的同一前缀的几个包 */
export type LicenseItem =
    | { kind: 'package'; key: string; row: LicenseRow }
    | { kind: 'prefix'; key: string; prefix: string; rows: LicenseRow[] };

export interface LicenseGroup {
    key: LicenseGroupKey;
    /** 包的总数，不是行数 */
    count: number;
    items: LicenseItem[];
}

/** 同一前缀的包有这么多才收成一行 */
const PREFIX_MIN = 3;

/** @ 开头的（npm 的作用域）排在最前，别的在后；各自按 ASCII 排，大写在小写前面。和 App、官网一样 */
const compareNames = (a: string, b: string): number => {
    const scoped = Number(b.startsWith('@')) - Number(a.startsWith('@'));
    if (scoped !== 0) return scoped;
    return a < b ? -1 : a > b ? 1 : 0;
};

/** 拆成一个包一行，按包名排序 */
function licenseRows(entries: readonly LicenseEntry[]): LicenseRow[] {
    const byName = new Map<string, string[]>();
    for (const entry of entries) {
        for (const name of entry.packages) {
            const texts = byName.get(name);
            if (texts) texts.push(entry.text);
            else byName.set(name, [entry.text]);
        }
    }
    return [...byName].map(([name, texts]) => ({ name, texts })).sort((a, b) => compareNames(a.name, b.name));
}

const groupOf = (entry: LicenseEntry): LicenseGroupKey =>
    LICENSE_GROUP_ORDER.find((key) => key === entry.group) ?? 'ui';

/**
 * 包名的前缀，取不出来的返回 null。规则和 App 的一样，自上而下第一条对上的：
 * npm 的作用域；「组件: 名字」取冒号前面；Maven 的「组:名字」取组的前两段（androidx 不再细分）；
 * 别的取第一个 - 或 _ 之前的部分
 */
export function licensePrefixOf(name: string): string | null {
    const scope = /^(@[^/]+)\//.exec(name);
    if (scope) return scope[1]!;
    const component = name.indexOf(': ');
    if (component >= 0) return name.slice(0, component) || null;
    const colon = name.indexOf(':');
    if (colon >= 0) {
        const maven = name.slice(0, colon);
        if (maven.startsWith('androidx')) return 'androidx';
        return maven.split('.').slice(0, 2).join('.') || null;
    }
    return name.split(/[-_]/, 1)[0] || null;
}

/** 同一前缀够 PREFIX_MIN 个包的收成一行，别的单独一行，混在一起按名字排。rows 已经排好序 */
function licenseItems(group: LicenseGroupKey, rows: readonly LicenseRow[]): LicenseItem[] {
    const byPrefix = new Map<string | null, LicenseRow[]>();
    for (const row of rows) {
        const prefix = licensePrefixOf(row.name);
        byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), row]);
    }
    const items: LicenseItem[] = [];
    for (const [prefix, members] of byPrefix) {
        if (prefix !== null && members.length >= PREFIX_MIN) {
            // 前缀可能和里面的一个包同名（cytoscape），也可能在别的组里再出现，键要分得开
            items.push({ kind: 'prefix', key: `${group}:${prefix}`, prefix, rows: members });
        } else {
            items.push(...members.map((row): LicenseItem => ({ kind: 'package', key: row.name, row })));
        }
    }
    const nameOf = (item: LicenseItem) => (item.kind === 'prefix' ? item.prefix : item.row.name);
    return items.sort((a, b) => compareNames(nameOf(a), nameOf(b)));
}

/** 按固定的顺序分组，空的组不列 */
export function licenseGroups(entries: readonly LicenseEntry[]): LicenseGroup[] {
    return LICENSE_GROUP_ORDER.map((key) => {
        const rows = licenseRows(entries.filter((entry) => groupOf(entry) === key));
        return { key, count: rows.length, items: licenseItems(key, rows) };
    }).filter((group) => group.count > 0);
}
