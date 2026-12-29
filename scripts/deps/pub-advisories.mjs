// 用 OSV 查 App 的 pub 依赖有没有已知的漏洞公告（每周的依赖扫描 .github/workflows/audit.yml，
// docs/17-testing.md 第 7 节）。只查 apps/mobile/pubspec.lock 里从 pub.dev 来的包（hosted），App 自己的本地包不查；
// git 来的 OTPWard 里链进 App 的 Rust 包由 cargo-advisories.mjs 查。有公告时列出包、版本和公告编号，以非零状态退出。
//
//   node scripts/deps/pub-advisories.mjs [pubspec.lock 的路径]
//
// OSV 只覆盖 Dart 包本身：包里自带或构建时下载的原生库（SQLite3MultipleCiphers、libsodium）、Flutter 引擎、
// Gradle 的依赖不在里面。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findAdvisories, report } from './osv.mjs';
import { hostedPackages } from './pubspec-lock.mjs';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const lock = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../../apps/mobile/pubspec.lock'));
    const packages = hostedPackages(readFileSync(lock, 'utf8'));
    if (packages.length === 0) {
        console.error(`No hosted packages found in ${lock}`);
        process.exit(1);
    }
    const found = await findAdvisories(
        'Pub',
        packages.map(({ name, version }) => ({ name, version })),
    );
    process.exit(report('pub', found, packages.length));
}
