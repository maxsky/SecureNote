# 升级测试（M12 阶段 8，docs/17-testing.md 第 10 节）：同一台设备上先装旧版本的 App 造数据，不卸载，再装这份代码的调试版核对。
#
#   source /tmp/env.sh   # 或者自己把 flutter、adb 放进 PATH，设好 ANDROID_SERIAL
#   uv run --no-project python3.13 tool/upgrade.py [--app-ref v1.1.1] [--port 8791] [--keep]
#
# 1. 起一个全新的、开着附件的实例（这份代码的，tool/test-instance.ts），端口转给设备；卸掉设备上的 App。
# 2. 旧版本：在系统临时目录建那个版本的工作树（和 tool/compat.py 同一套做法），把这份代码里的
#    integration_test/upgrade_seed_test.dart 拷进去，在那里 flutter test --no-uninstall：登录、同步、把附件取进缓存、
#    断网时留下没推上去的改动和一个排着等上传的文件。跑完它还断着网，这里马上去掉端口转发，免得旧版本的后台同步
#    在两步之间把改动推上去。
# 3. 新版本：在这份代码里 flutter test integration_test/upgrade_check_test.dart（覆盖安装，数据还在），开始时断着网，
#    测试里再联网，核对见那个文件的开头。
# 4. 结束时卸掉 App、去掉端口转发、停掉实例、删掉工作树（--keep 留着，下次直接用）。
#
# 设备要设了锁屏密码（库密钥要包起来）。截图放在 build/screens/upgrade-<旧版本>/。测试没过时退出码非零。
# 每次发布前用上一个发布的版本跑一次（docs/16-deployment.md 第 6.3 节）：默认是 v1.1.1，发了新版本就把默认改成它。
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compat import (  # noqa: E402
    MOBILE,
    PACKAGE,
    REPO,
    flutter_version_of,
    prepare_app,
    remove_worktree,
    start_instance,
    stop_instance,
)

SEED = 'integration_test/upgrade_seed_test.dart'
CHECK = 'integration_test/upgrade_check_test.dart'


def log(message: str) -> None:
    print(f'[upgrade] {message}', flush=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--app-ref', default='v1.1.1', help='the old app (tag or commit); default: v1.1.1, the last release')
    parser.add_argument('--port', type=int, default=8791, help='port of the local test instance')
    parser.add_argument('--keep', action='store_true', help='keep the worktree of the old app for the next run')
    args = parser.parse_args()
    device = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
    adb = ['adb', '-s', device]
    forward = f'tcp:{args.port}'
    out = MOBILE / 'build/screens' / f'upgrade-{args.app_ref}'
    base = f'http://localhost:{args.port}'

    locked = subprocess.run([*adb, 'shell', 'locksettings', 'get-disabled'], capture_output=True, text=True, check=False)
    if locked.stdout.strip() == 'true':
        log(f'{device} has no lock screen; set a PIN first (the store key is only wrapped then)')
        return 1

    old_root = prepare_app(args.app_ref, args.keep)
    try:
        wanted = flutter_version_of(old_root)
        installed = subprocess.run(['flutter', '--version'], capture_output=True, text=True, check=False).stdout
        if wanted and f'Flutter {wanted} ' not in installed:
            log(f'warning: {args.app_ref} is built with Flutter {wanted}; the installed one is {installed.splitlines()[0]}')
        shutil.copy(MOBILE / SEED, old_root / 'apps/mobile' / SEED)
        # 旧版本有没有 D44（库密钥包起来、附件缓存加密，1.0.0 起都有）：两步测试里的对照跟着变（旧版本的缓存里有没有明文、
        # 存的库密钥是不是明文）
        encrypted = (old_root / 'apps/mobile/lib/data/store/store_keys.dart').exists()
        log(f'{args.app_ref} keeps its store key wrapped and its cache encrypted: {encrypted}')
        # 上次留下的「Web」会话对新实例无效，上次的二级密码也作废
        for name in (f'securenote-web-actor-{args.port}.json', f'securenote-web-actor-{args.port}-vault.json'):
            (Path(tempfile.gettempdir()) / name).unlink(missing_ok=True)
        instance, _, _ = start_instance(args.port, None, args.keep)
        try:
            subprocess.run([*adb, 'reverse', forward, forward], check=True)
            subprocess.run([*adb, 'uninstall', PACKAGE], capture_output=True, check=False)

            def screens(test: str, cwd: Path, *flags: str) -> int:
                return subprocess.run(
                    [
                        sys.executable,
                        str(MOBILE / 'tool/screens.py'),
                        '--port',
                        str(args.port),
                        '--out',
                        str(out),
                        '--web-root',
                        str(REPO),
                        '--',
                        'flutter',
                        'test',
                        test,
                        '-d',
                        device,
                        *flags,
                        f'--dart-define=SN_BASE_URL={base}',
                        f'--dart-define=SN_OLD_ENCRYPTED={str(encrypted).lower()}',
                    ],
                    cwd=cwd,
                    check=False,
                ).returncode

            log(f'step 1: the app of {args.app_ref} makes the data')
            seeded = screens(SEED, old_root / 'apps/mobile', '--no-uninstall')
            # screens.py 结束时恢复了转发：马上去掉，新版本装好之前 App 一直连不上实例
            subprocess.run([*adb, 'reverse', '--remove', forward], capture_output=True, check=False)
            if seeded != 0:
                log('step 1 failed')
                return seeded
            log('step 2: this version installed over it checks the data')
            checked = screens(CHECK, MOBILE)
            if checked != 0:
                log('step 2 failed')
                return checked
            log(f'passed: upgrade from {args.app_ref} to this checkout; screenshots in {out}')
            return 0
        finally:
            subprocess.run([*adb, 'uninstall', PACKAGE], capture_output=True, check=False)
            subprocess.run([*adb, 'reverse', '--remove', forward], capture_output=True, check=False)
            stop_instance(instance)
    finally:
        if not args.keep:
            remove_worktree(old_root)
            if old_root.exists():
                log(f'warning: worktree not removed: {old_root}')


if __name__ == '__main__':
    sys.exit(main())
