// 第三方许可声明的收集：从打包器给出的模块 id 找到它所在的 npm 包，读包里的许可文件，同一组里全文相同的合成一项
// （docs/14-web-client.md 第 7.3 节）。编辑页离线包写成 licenses.json 交给 App 的许可页，网页放进「设置 · 关于 · 开源许可」。
// 格式：[{ "packages": [包名, …], "text": 全文, "group": 分组 }]，按包名排序。分组的规则在 groups.ts；
// OTPWard 的 dart/assets/licenses/rust.json 也是这个格式，只是没有 group。
//
// 包里没有许可文件时用 notices.ts 里记的上游全文，或按 package.json 的 license 补标准条款（只认 MIT、ISC）；许可证不在白名单里、
// 或者既没有许可文件又补不上的，构建失败，由人看过条款再加进白名单或 notices.ts。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { licenseGroupOf, type LicenseGroup } from './groups';
import { EXTRA_NOTICES, LICENSE_OVERRIDES, LICENSE_TEXTS, STANDARD_TEXTS } from './notices';

export interface LicenseEntry {
    /** 用这段文字的包，按名字排序 */
    packages: string[];
    /** 许可全文（或附加的说明） */
    text: string;
    /** 这些包在许可页里归哪一组（groups.ts） */
    group: LicenseGroup;
}

export interface BundledPackage {
    name: string;
    version: string;
    /** package.json 里的 license（SPDX 表达式），notices.ts 里改过的以改过的为准 */
    license: string;
    /** 包里的许可文件（LICENSE、NOTICE 等）；没有时按 license 补的标准文本 */
    texts: string[];
}

/** 打进产物的一个包的名字、版本和许可证，不带全文（全文在 LicenseEntry 里）。官网的许可清单要列出版本 */
export type PackageLicense = Pick<BundledPackage, 'name' | 'version' | 'license'>;

/**
 * 允许打进产物的许可证，写法照 package.json。都要求随附版权声明和许可全文，收集到的文本就是为这个。
 * 新出现的写法先看过条款（和 AGPL-3.0-or-later 相容、对分发没有额外要求）再加进来
 */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
    '0BSD',
    'Apache-2.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'ISC',
    'MIT',
    'Unlicense',
    // DOMPurify：两者任选，许可文件里两份全文都在
    '(MPL-2.0 OR Apache-2.0)',
    // elkjs：按 EPL-2.0 用，见 notices.ts
    'EPL-2.0 OR GPL-3.0-or-later',
]);

const LICENSE_FILE = /^(?:licen[cs]e|copying|notice|unlicense|copyright)(?:[-_.][\w.-]*)?$/i;
/** 名字像许可文件、其实是代码的（如 license.js） */
const CODE_FILE = /\.(?:[cm]?[jt]s|json|map)$/i;
const NODE_MODULES = '/node_modules/';

/** 模块 id 所在的包目录（…/node_modules/<名字> 或 …/node_modules/@域/<名字>）。不在 node_modules 里的返回 null */
export function packageDirOf(moduleId: string): string | null {
    const path = moduleId.replaceAll('\0', '').split('?')[0]!.replaceAll('\\', '/');
    const index = path.lastIndexOf(NODE_MODULES);
    if (index < 0) return null;
    const segments = path.slice(index + NODE_MODULES.length).split('/');
    const depth = segments[0]?.startsWith('@') ? 2 : 1;
    // 只有包名、没有包里的文件，或者是 .vite、.cache 这类工具目录
    if (segments.length <= depth || segments[0]!.startsWith('.')) return null;
    return path.slice(0, index + NODE_MODULES.length) + segments.slice(0, depth).join('/');
}

/** 换行统一成 \n，去掉行尾空白和首尾空行 */
export function normalizeText(text: string): string {
    return text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replace(/^\n+|\n+$/g, '');
}

interface Manifest {
    name?: string;
    version?: string;
    license?: string | { type?: string };
    licenses?: { type?: string }[];
    author?: string | { name?: string };
}

function licenseOf(manifest: Manifest): string {
    if (typeof manifest.license === 'string') return manifest.license;
    if (manifest.license?.type) return manifest.license.type;
    const types = (manifest.licenses ?? []).map((item) => item.type).filter(Boolean);
    if (types.length === 1) return types[0]!;
    return types.length > 1 ? `(${types.join(' OR ')})` : '';
}

function authorOf(manifest: Manifest): string | null {
    const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
    return author?.trim() || null;
}

/** 包目录里的许可文件，按文件名排序 */
export function licenseFiles(dir: string): string[] {
    const texts: string[] = [];
    for (const name of readdirSync(dir).sort()) {
        if (!LICENSE_FILE.test(name) || CODE_FILE.test(name)) continue;
        const path = join(dir, name);
        if (!statSync(path).isFile()) continue;
        const text = normalizeText(readFileSync(path, 'utf8'));
        if (text) texts.push(text);
    }
    return texts;
}

export function readPackage(dir: string): BundledPackage {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
    const name = manifest.name ?? dir.split('/').slice(-2).join('/');
    const license = LICENSE_OVERRIDES[name] ?? licenseOf(manifest);
    const texts = licenseFiles(dir);
    if (texts.length === 0) {
        // 没有许可文件：notices.ts 里有上游全文的用它；MIT、ISC 补上标准条款，版权人取 package.json 的 author
        const known = LICENSE_TEXTS[name];
        const standard = STANDARD_TEXTS[license];
        const author = authorOf(manifest);
        if (known) texts.push(normalizeText(known));
        else if (standard && author) texts.push(`Copyright (c) ${author}\n\n${standard}`);
    }
    return { name, version: manifest.version ?? '', license, texts };
}

/** 字符串按码位比较（和 OTPWard 的 Python 脚本排序一致，不受区域设置影响） */
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 同一组里全文相同的合成一项（分属几组的，各组各成一项）；notices.ts 里的附加说明各成一项 */
export function groupTexts(packages: readonly BundledPackage[]): LicenseEntry[] {
    const merged = new Map<string, { group: LicenseGroup; text: string; names: Set<string> }>();
    const add = (text: string, name: string) => {
        const group = licenseGroupOf(name);
        const key = `${group}\n${text}`;
        const item = merged.get(key) ?? { group, text, names: new Set<string>() };
        item.names.add(name);
        merged.set(key, item);
    };
    for (const item of packages) {
        for (const text of item.texts) add(text, item.name);
        for (const text of EXTRA_NOTICES[item.name] ?? []) add(normalizeText(text), item.name);
    }
    return [...merged.values()]
        .map(({ group, text, names }) => ({ packages: [...names].sort(byCodePoint), text, group }))
        .sort((a, b) => byCodePoint(a.packages[0]!, b.packages[0]!) || byCodePoint(a.text, b.text));
}

/** 本项目自己的包（工作区里的），不算第三方 */
const OWN_PACKAGE = /^@securenote\//;

/**
 * 由打进产物的模块 id 得出许可声明。`extraDirs` 是不以模块形式进来、但内容进了产物的包（例如图标数据由
 * 构建工具生成进代码的）。有包的许可证不在白名单里、或者找不到许可文本时抛错，列出所有这样的包
 */
export function collectLicenses(
    moduleIds: Iterable<string>,
    extraDirs: Iterable<string> = [],
): { entries: LicenseEntry[]; packages: BundledPackage[] } {
    const dirs = new Set<string>(extraDirs);
    for (const id of moduleIds) {
        const dir = packageDirOf(id);
        if (dir) dirs.add(dir);
    }
    const packages = [...dirs]
        .map(readPackage)
        .filter((item) => !OWN_PACKAGE.test(item.name))
        .sort((a, b) => byCodePoint(a.name, b.name) || byCodePoint(a.version, b.version));
    const problems: string[] = [];
    for (const item of packages) {
        if (!ALLOWED_LICENSES.has(item.license)) {
            problems.push(`${item.name}@${item.version}：许可证「${item.license || '没写'}」不在白名单里`);
        } else if (item.texts.length === 0) {
            problems.push(`${item.name}@${item.version}：没有许可文件，也补不上标准文本`);
        }
    }
    if (problems.length > 0) {
        throw new Error(
            `第三方许可声明（packages/shared/build/licenses）：看过条款后加进白名单或 notices.ts\n${problems.join('\n')}`,
        );
    }
    return { entries: groupTexts(packages), packages };
}
