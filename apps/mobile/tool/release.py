# 构建、核对、发布 App 的发布版（M12 阶段 7，docs/16-deployment.md 第 14 节）。只在维护者的 Mac 上跑：
#
#   source /tmp/env.sh   # 或者自己把 flutter 放进 PATH，设好 JAVA_HOME、ANDROID_HOME
#   uv run --no-project python3.13 tool/release.py build [--allow-dirty] [--skip-editor]
#   uv run --no-project python3.13 tool/release.py publish
#
# build：
# 1. 按锁文件装好依赖（yarn install --immutable），构建编辑页的离线包（根目录的 yarn build:mobile-editor）。
#    --skip-editor 跳过这一步、用现成的，只能和 --allow-dirty 一起用：现成的包不在 git 里，对不上清单记的提交。
#    App 的 pub 依赖也按锁文件取（flutter pub get --enforce-lockfile），有 pubspec_overrides.yaml（被 .gitignore 忽略，
#    git status 看不出来）就停：同时改两个仓库时它指向本机的 OTPWard，正式包里会是本机工作区的代码；再核对 OTPWard
#    取的就是锁文件钉住的那个提交（安全审查 S3）。Maven 库的许可声明要是最新的（tool/licenses.py --check）。
# 2. 从钥匙串取出签名密钥的密码（security，服务名 securenote-release-keystore），经环境变量交给 Gradle
#    （android/app/build.gradle.kts 读 SN_RELEASE_KEYSTORE*）。密码不打印、不写文件、不上命令行；Gradle 不留常驻进程，
#    构建完密码就不在内存里了。
# 3. 只构建 arm64-v8a 的 APK（原生库压缩存放，不超过 25 MiB，官网静态文件的上限）。2026-12-08 定了不发 32 位和 x86_64
#    （D44「发布前维护者定的」）。仍用 --split-per-abi：versionCode 带上 arm64 的偏移（2000 + 构建号），以后再加架构时不会和它冲突。
# 4. apksigner 核对：签名有效、用了 v2 及以上的签名方案、证书的 SHA-256 指纹和下面的 CERT_SHA256 一致。对不上就停
#    （用调试密钥签出来的也会在这里停住）。
# 5. 放到 build/release/<版本>/：APK、R8 的映射文件（压缩）、SHA256SUMS、清单 android.json；清单也写进官网的
#    apps/site/app/data/android.json（版本、日期、文件、大小、SHA-256、证书指纹、最低 Android 版本）。
#    工作区有没提交的改动时不写官网的清单（发布的 APK 要对得上某个提交）；--allow-dirty 只用来试构建。
#    构建完再看一次 git status：构建改了入库的文件（比如锁文件被悄悄改写）就停，不写清单。
#
# publish（只在维护者同意之后跑）：把 build 出来、走查过的那一份原样传到 GitHub 的发布页（标签 v<版本>，要先打好、推上去），
# 不重新构建。传之前再核对一遍：签名和证书、文件的 SHA-256 和清单一致、官网的清单就是这一份、清单记的提交就是标签指的提交。
# 发布页不存在时新建（说明取 docs/releases/v<版本>.md），版本号带 - 的标成预发布。另传一份带更新说明的 android.json
# （说明取 docs/releases/v<版本>.app.json，中英文各几句短话）：用户的实例靠它告诉 App 有没有新版本。
import argparse
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from datetime import date
from pathlib import Path
from typing import NoReturn

MOBILE = Path(__file__).resolve().parent.parent
REPO = MOBILE.parent.parent
SITE_MANIFEST = REPO / 'apps' / 'site' / 'app' / 'data' / 'android.json'

# 发布签名证书的 SHA-256 指纹（2026-12-06 生成，有效到 2126-11-12；docs/16-deployment.md「发布 App」）。
# 这是公开的信息：每个 APK 里都带着证书，官网上也写着。换密钥（丢了、泄露了）是大事，见 16 的那一节
CERT_SHA256 = 'b9e56b90d709c42c206a11fb62da7aabf307dde1aefcfc7790bc12acc05a179b'
KEYSTORE = Path.home() / '.securenote' / 'release.p12'
KEYCHAIN_SERVICE = 'securenote-release-keystore'
KEY_ALIAS = 'securenote'

ABIS = ['arm64-v8a']
MAX_APK_BYTES = 25 * 1024 * 1024
# 和 android/app/build.gradle.kts 的 minSdk 一致
MIN_SDK = 29
MIN_ANDROID = '10'


def log(message: str) -> None:
    print(f'[release] {message}', flush=True)


def fail(message: str) -> NoReturn:
    print(f'[release] error: {message}', file=sys.stderr, flush=True)
    sys.exit(1)


def run(command: list[str], cwd: Path, env: dict[str, str] | None = None) -> None:
    log('$ ' + ' '.join(command))
    if subprocess.run(command, cwd=cwd, env=env).returncode != 0:
        fail(f'command failed: {command[0]}')


def git(*args: str) -> str:
    return subprocess.run(['git', *args], cwd=REPO, capture_output=True, text=True, check=True).stdout.strip()


def pubspec_version() -> tuple[str, int]:
    """pubspec.yaml 的 version: 1.0.0+1 → ('1.0.0', 1)"""
    match = re.search(r'^version:\s*([0-9A-Za-z.\-]+)\+(\d+)\s*$', (MOBILE / 'pubspec.yaml').read_text(), re.M)
    if not match:
        fail('cannot read version: x.y.z+n from pubspec.yaml')
    return match.group(1), int(match.group(2))


def apksigner() -> Path:
    sdk = Path(os.environ.get('ANDROID_HOME') or Path.home() / 'Library' / 'Android' / 'sdk')
    tools = sorted((sdk / 'build-tools').glob('*/apksigner'), key=lambda path: [int(x) for x in re.findall(r'\d+', path.parent.name)])
    if not tools:
        fail(f'apksigner not found under {sdk}/build-tools')
    return tools[-1]


def keystore_password() -> str:
    """从登录钥匙串取密码。取不到时说明怎么存（docs/16-deployment.md「发布 App」）"""
    result = subprocess.run(
        ['security', 'find-generic-password', '-a', os.environ.get('USER', ''), '-s', KEYCHAIN_SERVICE, '-w'],
        capture_output=True,
        text=True,
    )
    password = result.stdout.rstrip('\n')
    if result.returncode != 0 or not password:
        fail(f'no password in the login keychain for service {KEYCHAIN_SERVICE} (see docs/16-deployment.md)')
    return password


def verify(apk: Path) -> dict:
    """apksigner 核对签名，返回用到的签名方案和证书指纹"""
    output = subprocess.run(
        [str(apksigner()), 'verify', '--verbose', '--print-certs', str(apk)], capture_output=True, text=True
    )
    text = output.stdout
    if output.returncode != 0 or not text.startswith('Verifies'):
        fail(f'{apk.name}: signature does not verify\n{output.stderr.strip()}')
    schemes = re.findall(r'^Verified using (v[\d.]+) scheme[^:]*: true$', text, re.M)
    if not any(scheme != 'v1' for scheme in schemes):
        fail(f'{apk.name}: not signed with APK Signature Scheme v2 or later')
    signers = re.search(r'^Number of signers: (\d+)$', text, re.M)
    if not signers or signers.group(1) != '1':
        fail(f'{apk.name}: expected exactly one signer')
    digests = set(re.findall(r'^\S+ Signer(?: #\d+)?: certificate SHA-256 digest: ([0-9a-f]{64})$', text, re.M))
    if digests != {CERT_SHA256}:
        fail(f'{apk.name}: signing certificate {", ".join(sorted(digests)) or "?"} is not the release certificate {CERT_SHA256}')
    return {'schemes': schemes}


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as file:
        for block in iter(lambda: file.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def colon_hex(value: str) -> str:
    """b9e5… → B9:E5:…（keytool 显示的写法）"""
    return ':'.join(value[i : i + 2] for i in range(0, len(value), 2)).upper()


def check_pub_sources() -> None:
    """pub 依赖只来自锁文件：没有 pubspec_overrides.yaml，按锁文件取，OTPWard 是锁文件钉住的那个提交（安全审查 S3）"""
    overrides = [MOBILE / 'pubspec_overrides.yaml', *sorted((MOBILE / 'packages').glob('*/pubspec_overrides.yaml'))]
    found = [path.relative_to(REPO) for path in overrides if path.exists()]
    if found:
        fail(f'remove {", ".join(map(str, found))} first: a release must use the dependencies in pubspec.lock')
    run(['flutter', 'pub', 'get', '--enforce-lockfile'], MOBILE)
    lock = (MOBILE / 'pubspec.lock').read_text()
    match = re.search(r'^  otpward:\n(?:    .*\n)*?\s+resolved-ref: "?([0-9a-f]{40})"?', lock, re.M)
    if not match:
        fail('cannot find the resolved OTPWard commit in pubspec.lock')
    config = json.loads((MOBILE / '.dart_tool' / 'package_config.json').read_text())
    roots = [package['rootUri'] for package in config['packages'] if package['name'] == 'otpward']
    if len(roots) != 1 or f'/git/OTPWard-{match.group(1)}/' not in roots[0]:
        fail(f'OTPWard does not come from the pub cache at the pinned commit {match.group(1)[:12]}: {roots}')


def build(skip_editor: bool) -> None:
    if not KEYSTORE.is_file():
        fail(f'keystore not found: {KEYSTORE}')
    check_pub_sources()
    run([sys.executable, str(MOBILE / 'tool' / 'licenses.py'), '--check'], MOBILE)
    if not skip_editor:
        # 依赖和锁文件一致，编辑页的包才对得上这个提交（2026-12-08 安全自查）
        run(['yarn', 'install', '--immutable'], REPO)
        run(['yarn', 'build:mobile-editor'], REPO)
    env = {
        **os.environ,
        'SN_RELEASE_KEYSTORE': str(KEYSTORE),
        'SN_RELEASE_KEYSTORE_PASSWORD': keystore_password(),
        'SN_RELEASE_KEY_ALIAS': KEY_ALIAS,
        # 不用常驻的 Gradle 守护进程：密码只在这一次构建的进程里
        'GRADLE_OPTS': (os.environ.get('GRADLE_OPTS', '') + ' -Dorg.gradle.daemon=false').strip(),
    }
    apk = ['flutter', 'build', 'apk', '--release', '--split-per-abi', '--target-platform', 'android-arm64']
    # 先生成发布版的插件清单：下面的 --no-pub 会跳过这一步，上面 pub get 留下的那份带着测试用的插件
    run([*apk, '--config-only'], MOBILE, env)
    # Flutter 生成的 dart_plugin_registrant.dart 不在任何包里，按文件地址编译，本机的完整路径会留在安装包里。
    # 把它所在的目录临时登记成一个包，编译时就用 package: 开头的地址；--no-pub 让 Flutter 不重写这份配置
    config_file = MOBILE / '.dart_tool' / 'package_config.json'
    original = config_file.read_text()
    config = json.loads(original)
    config['packages'].append(
        {'name': 'plugin_registrant', 'rootUri': 'flutter_build/', 'packageUri': './', 'languageVersion': '3.14'}
    )
    config_file.write_text(json.dumps(config, indent=2))
    try:
        run([*apk, '--no-pub'], MOBILE, env)
    finally:
        config_file.write_text(original)


def check_no_local_paths(apk: Path) -> None:
    """安装包里不能有本机的路径（带着用户名）"""
    home = str(Path.home()).encode()
    with zipfile.ZipFile(apk) as archive:
        found = [name for name in archive.namelist() if home in archive.read(name)]
    if found:
        fail(f'{apk.name} contains paths of this computer in {", ".join(found)}')


def release_dir(version: str) -> Path:
    return MOBILE / 'build' / 'release' / version


def mapping_name(version: str) -> str:
    return f'securenote-{version}-mapping.txt.gz'


def build_command(allow_dirty: bool, skip_editor: bool) -> int:
    dirty = git('status', '--porcelain')
    if dirty and not allow_dirty:
        fail('the working tree has uncommitted changes (use --allow-dirty for a trial build)')
    if skip_editor and not allow_dirty:
        # 现成的编辑页包被 .gitignore 忽略，git status 看不出它是哪份代码构建的
        fail('--skip-editor is only for trial builds (add --allow-dirty): the release build rebuilds the editor bundle')
    commit = git('rev-parse', 'HEAD')
    version, build_number = pubspec_version()
    log(f'version {version}+{build_number}, commit {commit[:12]}{" (dirty)" if dirty else ""}')

    if not allow_dirty:
        app_notes(version)  # 发布时要用，现在就看，不等构建完才发现没写

    build(skip_editor)
    if git('status', '--porcelain') != dirty:
        fail('the build changed tracked files (see git status); not writing the release')

    out = release_dir(version)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    files = []
    for abi in ABIS:
        built = MOBILE / 'build' / 'app' / 'outputs' / 'flutter-apk' / f'app-{abi}-release.apk'
        if not built.is_file():
            fail(f'missing build output {built}')
        signature = verify(built)
        check_no_local_paths(built)
        size = built.stat().st_size
        if size > MAX_APK_BYTES:
            fail(f'{built.name} is {size} bytes, over the 25 MiB limit of the site')
        name = f'securenote-{version}-{abi}.apk'
        shutil.copyfile(built, out / name)
        files.append({'abi': abi, 'name': name, 'size': size, 'sha256': sha256_of(out / name)})
        log(f'{name}: {size / 1048576:.2f} MiB, schemes {"/".join(signature["schemes"])}, certificate ok')

    mapping = MOBILE / 'build' / 'app' / 'outputs' / 'mapping' / 'release' / 'mapping.txt'
    if not mapping.is_file():
        fail(f'missing R8 mapping {mapping}')
    with mapping.open('rb') as source, gzip.open(out / mapping_name(version), 'wb') as target:
        shutil.copyfileobj(source, target)
    (out / 'SHA256SUMS').write_text(
        ''.join(f'{sha256_of(out / name)}  {name}\n' for name in [*(item['name'] for item in files), mapping_name(version)])
    )

    manifest = {
        'version': version,
        'build': build_number,
        'tag': f'v{version}',
        'commit': commit,
        'date': date.today().isoformat(),
        'minSdk': MIN_SDK,
        'minAndroid': MIN_ANDROID,
        'certSha256': colon_hex(CERT_SHA256),
        'files': files,
    }
    (out / 'android.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=4) + '\n')
    if dirty or skip_editor:
        log(f'trial build (uncommitted changes or a ready-made editor bundle): not writing {SITE_MANIFEST.relative_to(REPO)}')
    else:
        SITE_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(out / 'android.json', SITE_MANIFEST)
        log(f'wrote {SITE_MANIFEST.relative_to(REPO)}')
    log(f'output in {out.relative_to(REPO)}')
    return 0


def app_notes(version: str) -> dict[str, list[str]]:
    """App 的更新提示里显示的说明：docs/releases/v<版本>.app.json，{"zh": [...], "en": [...]}，每条一句短话。"""
    path = REPO / 'docs' / 'releases' / f'v{version}.app.json'
    if not path.is_file():
        fail(f'missing {path.relative_to(REPO)}: the update notes shown in the app')
    notes = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(notes, dict) or set(notes) != {'zh', 'en'}:
        fail(f'{path.name} must have exactly the keys zh and en')
    for language, lines in notes.items():
        if not isinstance(lines, list) or not lines or not all(isinstance(line, str) and line.strip() for line in lines):
            fail(f'{path.name}: {language} must be a non-empty list of sentences')
    if len(notes['zh']) != len(notes['en']):
        fail(f'{path.name}: zh and en have different numbers of lines')
    return notes


def update_manifest(manifest: dict, notes: dict[str, list[str]]) -> str:
    """发布页上的 android.json：官网那份清单加上更新说明。用户的实例靠它告诉 App 有没有新版本（docs/10-api.md）。"""
    return json.dumps({**manifest, 'notes': notes}, ensure_ascii=False, indent=4) + '\n'


def publish_command() -> int:
    version, _ = pubspec_version()
    out = release_dir(version)
    manifest_file = out / 'android.json'
    if not manifest_file.is_file():
        fail(f'no build in {out.relative_to(REPO)}: run `release.py build` first')
    manifest = json.loads(manifest_file.read_text())
    if not SITE_MANIFEST.is_file() or json.loads(SITE_MANIFEST.read_text()) != manifest:
        fail(f'{SITE_MANIFEST.relative_to(REPO)} is not the manifest of this build (was it a trial build?)')
    tag = manifest['tag']
    remote = git('ls-remote', '--tags', 'origin', f'refs/tags/{tag}^{{}}', f'refs/tags/{tag}')
    if not remote:
        fail(f'tag {tag} is not on origin yet: tag the release commit and push the tag first')
    # 附注标签有两行，^{} 那一行才是它指的提交；轻量标签只有一行
    refs = dict(reversed(line.split('\t', 1)) for line in remote.splitlines())
    tagged = refs.get(f'refs/tags/{tag}^{{}}') or refs[f'refs/tags/{tag}']
    if tagged != manifest['commit']:
        fail(f'tag {tag} points to {tagged[:12]}, but the APKs were built from {manifest["commit"][:12]}')
    assets = []
    for item in manifest['files']:
        path = out / item['name']
        if not path.is_file() or path.stat().st_size != item['size'] or sha256_of(path) != item['sha256']:
            fail(f'{item["name"]} does not match the manifest')
        verify(path)
        assets.append(path)
    assets.append(out / mapping_name(version))
    published = out / 'github' / 'android.json'
    published.parent.mkdir(exist_ok=True)
    published.write_text(update_manifest(manifest, app_notes(version)), encoding='utf-8')
    assets.append(published)

    exists = subprocess.run(['gh', 'release', 'view', tag], cwd=REPO, capture_output=True).returncode == 0
    if exists:
        run(['gh', 'release', 'upload', tag, *map(str, assets), '--clobber'], REPO)
    else:
        notes = REPO / 'docs' / 'releases' / f'{tag}.md'
        command = ['gh', 'release', 'create', tag, *map(str, assets), '--verify-tag', '--title', f'SecureNote {version}']
        command += ['--notes-file', str(notes)] if notes.is_file() else ['--notes', f'SecureNote {version}']
        if '-' in version:
            command.append('--prerelease')
        run(command, REPO)
    log(f'published {len(assets)} files to the GitHub release {tag}')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='Build, verify and publish the signed release APKs.')
    commands = parser.add_subparsers(dest='command', required=True)
    build_parser = commands.add_parser('build', help='build and verify the signed APKs into build/release/<version>/')
    build_parser.add_argument('--allow-dirty', action='store_true', help='trial build with uncommitted changes (no site manifest)')
    build_parser.add_argument('--skip-editor', action='store_true', help='use the editor bundle already in assets/editor')
    commands.add_parser('publish', help='upload the verified build to the GitHub release v<version> (the tag must be pushed)')
    args = parser.parse_args()
    if args.command == 'build':
        return build_command(args.allow_dirty, args.skip_editor)
    return publish_command()


if __name__ == '__main__':
    sys.exit(main())
