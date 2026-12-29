// 用 OSV 查 App 的 Android 依赖（Gradle 引进来的 Maven 库：AndroidX、Kotlin、CameraX、WorkManager……）有没有已知的
// 漏洞公告（每周的依赖扫描，docs/17-testing.md 第 7 节，安全审查 S8）。坐标和版本读 apps/mobile/android/release-dependencies.txt
// （apps/mobile/tool/licenses.py 从 Gradle 解析出的发布依赖生成，和许可声明一起更新），CI 里不用装 Flutter 和 Gradle。
// 有公告时列出包、版本和公告编号，以非零状态退出。
//
//   node scripts/deps/maven-advisories.mjs [release-dependencies.txt 的路径]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findAdvisories, report, withoutIgnored } from './osv.mjs';

/**
 * 看过、不影响 App 的公告（按编号或别名）。每一条写明为什么不影响，影响的话升级或者换掉依赖，不往这里加
 */
export const IGNORED = [];

/**
 * 每行「组:名:版本」，# 开头的是说明。OSV 的 Maven 包名是「组:名」
 * @param {string} text
 * @returns {{ name: string, version: string }[]}
 */
export function mavenPackages(text) {
    /** @type {{ name: string, version: string }[]} */
    const packages = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const parts = line.split(':');
        if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_.\-]+$/.test(part))) {
            throw new Error(`not a Maven coordinate: ${line}`);
        }
        packages.push({ name: `${parts[0]}:${parts[1]}`, version: parts[2] });
    }
    return packages;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const file = resolve(
        process.argv[2] ?? resolve(import.meta.dirname, '../../apps/mobile/android/release-dependencies.txt'),
    );
    const packages = mavenPackages(readFileSync(file, 'utf8'));
    if (packages.length === 0) {
        console.error(`No Maven coordinates found in ${file}`);
        process.exit(1);
    }
    const found = await withoutIgnored(await findAdvisories('Maven', packages), IGNORED);
    const note = IGNORED.length > 0 ? `Ignored as reviewed: ${IGNORED.join(', ')}.` : '';
    process.exit(report('Maven', found, packages.length, note));
}
