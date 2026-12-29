# M10 的验收（断网时可读可写，联网后与 Web 端的数据一致），一条命令跑完：
#
#   source /tmp/env.sh   # 或者自己把 flutter、adb 放进 PATH，设好 ANDROID_SERIAL
#   uv run --no-project python3.13 tool/acceptance.py [--port 8791]
#
# 1. 起一个全新的本地实例（tool/test-instance.ts，认领好），把端口转给设备（adb reverse）；
# 2. 经 tool/screens.py 跑 integration_test/acceptance_test.dart：它断网、联网（SNNET），让电脑上的「Web」写（SNWEB，
#    tool/web-actor.ts），截图放在 build/screens/acceptance/；测试里已经比较过本地库和服务端逐字段一致；
# 3. 测试通过后，在电脑上用 tool/web-actor.ts 再读一遍服务端，独立核对每一项的结果；
# 4. 停掉实例（删掉临时数据），去掉端口转发。
# 设备是 ANDROID_SERIAL 指定的那台（不设时是 emulator-5554）。「断网」是去掉端口转发：adb 的转发不走设备的网络，
# 打开飞行模式拦不住它。测试或核对没过时退出码非零。
#
# M11 的验收（私密笔记本：断网时用指纹解锁、看已同步的私密笔记；上锁后本地没有明文）加 --vault：
#
#   uv run --no-project python3.13 tool/acceptance.py --vault
#
# 起的实例开着附件，跑的是 integration_test/vault_acceptance_test.dart（「Web」一侧是 tool/web-actor.ts 的 vault-seed、
# vault-dump，核对在测试里做），截图放在 build/screens/vault-acceptance-<API 级别>[-device]/。
# 模拟器要设了锁屏密码、录了 1 号手指；没有指纹硬件的设备上，测试改走只用二级密码的那条路。
# 有指纹硬件、但建不出要按指纹的密钥的模拟器（Android 10 的镜像：指纹 HAL 存不下录入的指纹，authenticatorId 总是 0）
# 加 --password-only，照没有指纹硬件那样只用二级密码。
# 真机：指纹框弹出来时由人来按（tool/screens.py 打印提示）；屏幕熄灭会让私密笔记本上锁，跑的时候把熄屏时间临时调长，
# 结束后改回原来的值。
import argparse
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

MOBILE = Path(__file__).resolve().parent.parent
REPO = MOBILE.parent.parent

# 和 integration_test/acceptance_test.dart、tool/web-actor.ts 里的一致
WEB_TEXT = 'Web 改的：周六改去西山'
WEB_NOTE = 'Web 断网期间写的'
WEB_RENAMED = '生活（Web 改名）'
APP_TRIP_TEXT = '手机改的：周六去香山'
APP_NEW_TITLE = '断网时新建的'
APP_NEW_TEXT = '这篇是断网时在手机上写的'
APP_FOLDER = '离线新建的文件夹'


def start_instance(port: int, attachments: bool = False, extra: tuple[str, ...] = ()) -> subprocess.Popen[str]:
    """[extra]：test-instance.ts 的其它参数（验证码器的验收加 --persist-dir、--auth-limit）"""
    process = subprocess.Popen(
        ['node', '--import', 'tsx', 'apps/mobile/tool/test-instance.ts', '--port', str(port)]
        + (['--attachments'] if attachments else [])
        + list(extra),
        cwd=REPO,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    )
    assert process.stdout is not None
    deadline = time.time() + 120
    for line in process.stdout:
        print(line, end='', flush=True)
        if 'READY' in line:
            # 之后的输出照样读走（不然管道满了会卡住实例），只打印出来
            threading.Thread(target=lambda: [print(rest, end='', flush=True) for rest in process.stdout], daemon=True).start()
            return process
        if time.time() > deadline:
            break
    process.kill()
    raise SystemExit('[acceptance] the test instance did not start')


def stop_instance(process: subprocess.Popen[str]) -> None:
    # 和按 Ctrl+C 一样：脚本停掉 wrangler，删掉临时数据
    os.killpg(process.pid, signal.SIGINT)
    try:
        process.wait(timeout=30)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)


def check_server(port: int) -> list[str]:
    """在电脑上读服务端，逐项核对，返回没过的项"""
    dump = json.loads(
        subprocess.run(
            ['node', '--import', 'tsx', 'apps/mobile/tool/web-actor.ts', '--base', f'http://localhost:{port}', 'dump'],
            cwd=REPO,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip().splitlines()[-1]
    )
    folders = {folder['name'] for folder in dump['folders'] if not folder['deleted']}
    notes = dump['notes']

    def live(title: str) -> list[dict]:
        return [note for note in notes if note['title'] == title and not note['deleted']]

    copies = [note for note in notes if note['title'].startswith('行程安排') and note['title'] != '行程安排']
    checks = [
        ('「工作」还在，「生活」是 Web 改的名字，App 断网时新建的文件夹在', {'工作', WEB_RENAMED, APP_FOLDER} <= folders),
        ('「行程安排」是 Web 的版本', [n['markdown'] for n in live('行程安排')] == [WEB_TEXT]),
        ('App 的改动另存成了一篇冲突副本', len(copies) == 1 and APP_TRIP_TEXT in (copies[0]['markdown'] or '')),
        ('「周报草稿」移到了「生活」', [n['folder'] for n in live('周报草稿')] == [WEB_RENAMED]),
        ('「旧的待办」进了回收站', [n['deleted'] for n in notes if n['title'] == '旧的待办'] == [True]),
        ('App 断网时新建的那篇和正文', [APP_NEW_TEXT in (n['markdown'] or '') for n in live(APP_NEW_TITLE)] == [True]),
        ('Web 断网期间新建的那篇在「工作」里', [n['folder'] for n in live(WEB_NOTE)] == ['工作']),
        ('「读书摘录」没变', len(live('读书摘录')) == 1),
    ]
    failed = []
    for label, ok in checks:
        print(f'[acceptance] {"ok  " if ok else "FAIL"} {label}', flush=True)
        if not ok:
            failed.append(label)
    return failed


def run_vault(adb: list[str], device: str, port: int, password_only: bool = False) -> int:
    """M11：私密笔记本的验收测试。核对（Web 一侧解开的内容、明文的残留）都在测试里做"""
    physical = not device.startswith('emulator-')
    sdk = subprocess.run([*adb, 'shell', 'getprop', 'ro.build.version.sdk'], capture_output=True, text=True).stdout.strip()
    out = f'build/screens/vault-acceptance-api{sdk}{"-device" if physical else ""}'
    timeout = None
    if physical:
        timeout = subprocess.run(
            [*adb, 'shell', 'settings', 'get', 'system', 'screen_off_timeout'], capture_output=True, text=True
        ).stdout.strip()
        subprocess.run([*adb, 'shell', 'settings', 'put', 'system', 'screen_off_timeout', '1800000'], check=True)
        print(f'[acceptance] screen-off timeout {timeout} -> 1800000 for the run', flush=True)
    try:
        test = subprocess.run(
            [
                sys.executable,
                'tool/screens.py',
                '--port',
                str(port),
                '--out',
                out,
                '--',
                'flutter',
                'test',
                'integration_test/vault_acceptance_test.dart',
                '-d',
                device,
                f'--dart-define=SN_BASE_URL=http://localhost:{port}',
            ]
            + (['--dart-define=SN_PHYSICAL=true'] if physical else [])
            + (['--dart-define=SN_PASSWORD_ONLY=true'] if password_only else []),
            cwd=MOBILE,
            check=False,
        )
    finally:
        if timeout and timeout != 'null':
            subprocess.run([*adb, 'shell', 'settings', 'put', 'system', 'screen_off_timeout', timeout], check=False)
            print(f'[acceptance] screen-off timeout restored to {timeout}', flush=True)
    if test.returncode != 0:
        print('[acceptance] the vault test failed', flush=True)
        return test.returncode
    print(
        '[acceptance] passed: unlocking (offline by fingerprint where available), offline reads and writes, '
        'the web decrypts the same content, no plaintext after locking',
        flush=True,
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8791, help='port of the local test instance')
    parser.add_argument('--vault', action='store_true', help='the M11 acceptance (the private vault) instead of M10')
    parser.add_argument('--password-only', action='store_true',
                        help='with --vault: unlock with the vault password only, even if the device has a fingerprint sensor')
    args = parser.parse_args()
    device = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
    adb = ['adb', '-s', device]
    forward = f'tcp:{args.port}'
    # 上次留下的「Web」会话对新实例无效（web-actor 遇到 401 也会重新登录，这里省一次）；上次的二级密码也作废
    for name in (f'securenote-web-actor-{args.port}.json', f'securenote-web-actor-{args.port}-vault.json'):
        (Path(tempfile.gettempdir()) / name).unlink(missing_ok=True)

    instance = start_instance(args.port, attachments=args.vault)
    try:
        subprocess.run([*adb, 'reverse', forward, forward], check=True)
        if args.vault:
            return run_vault(adb, device, args.port, args.password_only)
        test = subprocess.run(
            [
                sys.executable,
                'tool/screens.py',
                '--port',
                str(args.port),
                '--out',
                'build/screens/acceptance',
                '--',
                'flutter',
                'test',
                'integration_test/acceptance_test.dart',
                '-d',
                device,
                f'--dart-define=SN_BASE_URL=http://localhost:{args.port}',
            ],
            cwd=MOBILE,
            check=False,
        )
        if test.returncode != 0:
            print('[acceptance] the app test failed', flush=True)
            return test.returncode
        failed = check_server(args.port)
        if failed:
            print(f'[acceptance] {len(failed)} check(s) failed on the server', flush=True)
            return 1
        print('[acceptance] passed: offline reads and writes, conflict copy, app and server identical', flush=True)
        return 0
    finally:
        subprocess.run([*adb, 'reverse', '--remove', forward], check=False, capture_output=True)
        stop_instance(instance)


if __name__ == '__main__':
    sys.exit(main())
