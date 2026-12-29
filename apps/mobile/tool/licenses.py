# Android 的 Maven 库的许可声明（M13 阶段 9，docs/15-mobile-client.md 第 9 节）：Flutter 构建时只收 pub 包和引擎的
# 许可（NOTICES），Gradle 引进来的 AndroidX、Kotlin、CameraX、WorkManager 这些它看不到。这里从 Gradle 解析出的发布依赖
# （releaseRuntimeClasspath）逐个找 Gradle 缓存里的 POM（没写许可的顺着 parent 找），按许可归类，再从 jar、aar 里取
# NOTICE（Apache-2.0 第 4 条要随包带上），写成 assets/licenses/android.json，格式和 OTPWard 的 rust.json 一样：
# JSON 数组，每项 {"packages": [...], "text": "..."}，全文相同的合成一项，按包名排。App 启动时登记（core/licenses/app_licenses.dart）。
#
#   uv run --no-project python3.13 tool/licenses.py           # 重新生成
#   uv run --no-project python3.13 tool/licenses.py --check   # 只核对入库的那份是不是最新（发布前、改了 Gradle 依赖之后）
#
# 只读本机：Gradle 加 --offline，依赖要先构建过一次（flutter build apk）、在缓存里。认不出的许可、找不到 POM 的直接失败，
# 不猜；Apache-2.0 的全文用 tool/licenses/apache-2.0.txt（apache.org 的原文），别的许可用包里自带的许可文件。
#
# 同时写一份解析出的坐标和版本（android/release-dependencies.txt，每行「组:名:版本」）：每周的依赖扫描用 OSV 查它
# （scripts/deps/maven-advisories.mjs，安全审查 S8），CI 里不用装 Flutter 和 Gradle 也能查。
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from io import BytesIO
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID = ROOT / 'android'
OUTPUT = ROOT / 'assets' / 'licenses' / 'android.json'
COORDINATES = ANDROID / 'release-dependencies.txt'
APACHE = (ROOT / 'tool' / 'licenses' / 'apache-2.0.txt').read_text(encoding='utf-8')
CACHE = Path(os.environ.get('GRADLE_USER_HOME', Path.home() / '.gradle')) / 'caches' / 'modules-2' / 'files-2.1'

# POM 里写的许可名字、地址 → SPDX。只认这里列出的，别的失败
LICENSES = [
    ('Apache-2.0', re.compile(r'apache.*(2\.0|version 2)|apache-2\.0|licenses/license-2\.0', re.I)),
    ('MIT', re.compile(r'^(the )?mit( license)?$|opensource\.org/licenses/mit', re.I)),
    ('BSD-3-Clause', re.compile(r'bsd[- ]3|new bsd|opensource\.org/licenses/bsd-3-clause', re.I)),
]

# 依赖树的一行：组:名:版本，可能带「-> 实际版本」，(c) 是约束、(n) 是没解析的，都不算
DEP = re.compile(r'^[\s|+\\-]*([A-Za-z0-9_.\-]+):([A-Za-z0-9_.\-]+)(?::(\S+))?(?: -> (\S+))?(?: \(([*cn])\))?\s*$')
NOTICE = re.compile(r'(^|/)(META-INF/)?(NOTICE|LICENSE|LICENCE|COPYING)(\.(txt|md))?$', re.I)


def resolved_dependencies() -> list[tuple[str, str, str]]:
    output = subprocess.run(
        ['./gradlew', '-q', '--offline', ':app:dependencies', '--configuration', 'releaseRuntimeClasspath'],
        cwd=ANDROID,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    # 解析不了的（刚升级 Flutter、还没构建过，缓存里没有新版的引擎构件）连同它带进来的库都会漏掉
    # 只发 arm64，另外两种架构的引擎不会下载，它们也不带别的库
    failed = [
        line.strip()
        for line in output.splitlines()
        if line.rstrip().endswith(' FAILED') and not re.search(r'io\.flutter:(armeabi_v7a|x86_64)_release:', line)
    ]
    if failed:
        raise SystemExit('Gradle could not resolve these offline; run `flutter build apk --release` once first:\n  ' + '\n  '.join(failed))
    found = set()
    for line in output.splitlines():
        match = DEP.match(line)
        if not match:
            continue
        group, name, requested, actual, mark = match.groups()
        if mark in ('c', 'n'):
            continue
        version = actual or requested
        if not version or version.startswith('{'):
            continue
        # Flutter 的引擎和嵌入层：许可在 Flutter 自己收的 NOTICES 里
        if group == 'io.flutter':
            continue
        found.add((group, name, version))
    if not found:
        sys.exit('no dependencies found; build the app once (flutter build apk) so Gradle has them cached')
    return sorted(found)


def module_dir(group: str, name: str, version: str) -> Path:
    return CACHE / group / name / version


def find_file(group: str, name: str, version: str, suffixes: tuple[str, ...]) -> Path | None:
    base = module_dir(group, name, version)
    if not base.is_dir():
        return None
    for suffix in suffixes:
        for path in sorted(base.glob(f'*/{name}-{version}{suffix}')):
            return path
    return None


def _ns(tag: str) -> str:
    return tag.split('}', 1)[-1]


def _child(element, tag):
    for child in element:
        if _ns(child.tag) == tag:
            return child
    return None


def pom_licenses(group: str, name: str, version: str, depth: int = 0) -> list[tuple[str, str]]:
    """POM 里的 (名字, 地址)；没写的顺着 parent 找"""
    pom = find_file(group, name, version, ('.pom',))
    if pom is None:
        # Gradle 解析时元数据记在自己的二进制缓存里，不一定把 POM 文件留在 files-2.1 下（2026-12-17 升依赖时遇到）：
        # 让它重新取一遍元数据，POM 就落下来了
        raise SystemExit(
            f'no POM in the Gradle cache for {group}:{name}:{version}; fetch the metadata once with\n'
            '  (cd android && ./gradlew --refresh-dependencies :app:dependencies --configuration releaseRuntimeClasspath)'
        )
    root = ET.parse(pom).getroot()
    licenses = _child(root, 'licenses')
    found = []
    if licenses is not None:
        for license in licenses:
            lic_name = _child(license, 'name')
            url = _child(license, 'url')
            found.append(((lic_name.text or '').strip() if lic_name is not None else '',
                          (url.text or '').strip() if url is not None else ''))
    if found or depth > 8:
        return found
    parent = _child(root, 'parent')
    if parent is None:
        return []
    values = [(_child(parent, t).text or '').strip() for t in ('groupId', 'artifactId', 'version')]
    return pom_licenses(*values, depth=depth + 1)


def spdx(name: str, url: str) -> str | None:
    for identifier, pattern in LICENSES:
        if pattern.search(name) or pattern.search(url):
            return identifier
    return None


def bundled_texts(group: str, name: str, version: str) -> dict[str, str]:
    """jar、aar（含里面的 classes.jar）自带的 NOTICE、LICENSE 文件：文件名 → 内容"""
    artifact = find_file(group, name, version, ('.aar', '.jar'))
    if artifact is None:
        return {}
    texts = {}

    def scan(archive: zipfile.ZipFile):
        for entry in archive.namelist():
            if entry.endswith('.jar') and entry.count('/') == 0:
                with zipfile.ZipFile(BytesIO(archive.read(entry))) as inner:
                    scan(inner)
            elif NOTICE.search(entry):
                text = archive.read(entry).decode('utf-8', errors='replace').replace('\r\n', '\n').strip()
                if text:
                    texts[entry.rsplit('/', 1)[-1]] = text + '\n'

    with zipfile.ZipFile(artifact) as archive:
        scan(archive)
    return texts


def coordinates_text(dependencies: list[tuple[str, str, str]]) -> str:
    header = [
        '# App 发布版的 Maven 依赖（Gradle 的 releaseRuntimeClasspath 解析出的坐标和版本，Flutter 自己的构件除外）。',
        '# tool/licenses.py 生成，和 assets/licenses/android.json 一起更新；每周的依赖扫描用 OSV 查（scripts/deps/maven-advisories.mjs）。',
    ]
    return '\n'.join(header + [f'{group}:{name}:{version}' for group, name, version in dependencies]) + '\n'


def build(dependencies: list[tuple[str, str, str]]) -> list[dict]:
    apache: list[str] = []
    by_text: dict[str, set[str]] = {}
    problems = []
    for group, name, version in dependencies:
        package = f'{group}:{name}'
        licenses = pom_licenses(group, name, version)
        kinds = {spdx(n, u) for n, u in licenses}
        if not licenses or None in kinds:
            problems.append(f'{package}:{version}: {licenses or "no license in the POM"}')
            continue
        texts = bundled_texts(group, name, version)
        notices = {k: v for k, v in texts.items() if k.upper().startswith('NOTICE')}
        # 多个许可任选的（「或」）POM 里分不出来，按 Apache-2.0 算（这里列出的几个都允许）
        if 'Apache-2.0' in kinds:
            apache.append(package)
            for text in notices.values():
                by_text.setdefault(text, set()).add(package)
            continue
        own = [v for k, v in texts.items() if not k.upper().startswith('NOTICE')]
        if not own:
            problems.append(f'{package}:{version}: {sorted(kinds)} without a bundled license file')
            continue
        for text in own + list(notices.values()):
            by_text.setdefault(text, set()).add(package)
    if problems:
        raise SystemExit('licenses to check by hand:\n  ' + '\n  '.join(problems))
    by_text.setdefault(APACHE, set()).update(apache)
    entries = [{'packages': sorted(packages), 'text': text} for text, packages in by_text.items()]
    return sorted(entries, key=lambda e: e['packages'][0].lower())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='only check that the committed file is up to date')
    args = parser.parse_args()
    dependencies = resolved_dependencies()
    outputs = {
        OUTPUT: json.dumps(build(dependencies), ensure_ascii=False, indent=4) + '\n',
        COORDINATES: coordinates_text(dependencies),
    }
    if args.check:
        stale = [path for path, text in outputs.items() if not path.exists() or path.read_text(encoding='utf-8') != text]
        if stale:
            sys.exit(f'{", ".join(str(p.relative_to(ROOT)) for p in stale)} out of date: run tool/licenses.py')
        print('android licenses up to date')
        return
    for path, text in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
    entries = json.loads(outputs[OUTPUT])
    print(f'wrote {OUTPUT.relative_to(ROOT)}: {sum(len(e["packages"]) for e in entries)} packages, {len(entries)} texts')
    print(f'wrote {COORDINATES.relative_to(ROOT)}: {len(dependencies)} coordinates')


if __name__ == '__main__':
    main()
