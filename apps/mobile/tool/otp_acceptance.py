# 验证码器的验收（M13 阶段 9，docs/17-testing.md 第 9 节「验证码器的验收」）：明文扫描、内存扫描、恶意服务端，一条命令跑完：
#
#   # 先把 flutter、adb 放进 PATH，ANDROID_SERIAL 指着模拟器
#   uv run --no-project python3.13 tool/otp_acceptance.py [--port 8791] [--pin 1111]
#
# 1. 在电脑上生成要找的标记（tool/otp_markers.py：随机的种子、发行方、账号名），写进一个临时文件（SN_MARKERS）；
# 2. 让模拟器的 adb 以 root 运行（google_apis 的镜像可以；读 App 进程的内存要它），结束时改回来；
# 3. 起一个全新的本机实例（带 R2，数据放在指定的目录里），中间夹一个恶意服务端（tool/evil_proxy.py）：
#    实例在 <端口>，代理在 <端口>+1；手机上的 localhost:<端口> 经 adb reverse 到电脑的代理，代理再转给实例。
#    App 看到的地址和实例认领时记下的规范地址一样（都是 <端口>），代理不改 Host；
# 4. 经 tool/screens.py 跑 integration_test/otp_acceptance_test.dart（它在测试里判定内存、文件、日志、篡改）；
# 5. 停掉实例，扫它存下的全部文件（本地的 D1、R2 里的备份）：种子、恢复密钥、发行方、账号名都不许出现，
#    条目 id（对照）要在 D1 和备份里都找得到；
# 6. 结果写进 build/acceptance/otp-api<级别>.json，打印摘要；删掉临时的数据和标记，去掉端口转发。
# 带 --pin 时用锁屏密码过验证框（没录指纹的模拟器），不带时按 1 号手指（securenote-m9）。真机不能 adb root，不支持。
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import otp_markers
from acceptance import MOBILE, start_instance, stop_instance

INFO = re.compile(r'SNINFO (memscan unlocked|memscan locked|files|logcat): (\{.*\})\s*$')


def adb_root(adb: list[str]) -> None:
    subprocess.run([*adb, 'root'], check=True, capture_output=True)
    subprocess.run([*adb, 'wait-for-device'], check=True)
    for _ in range(30):
        if subprocess.run([*adb, 'shell', 'id', '-u'], capture_output=True, text=True).stdout.strip() == '0':
            return
        time.sleep(1)
    raise SystemExit('[otp-acceptance] adb did not restart as root (needs an emulator with a google_apis image)')


def scan_server(directory: Path, needles: list[tuple[str, str, bytes]]) -> dict:
    """实例存下的全部文件：本地的 D1（含 -wal）、R2 的对象（备份文件）"""
    hits: list[dict] = []
    files = total = 0
    for path in sorted(p for p in directory.rglob('*') if p.is_file()):
        data = path.read_bytes()
        files += 1
        total += len(data)
        where = str(path.relative_to(directory))
        for label, encoding, needle in needles:
            if needle in data:
                hits.append({'marker': label, 'encoding': encoding, 'path': where})
    return {'files': files, 'bytes': total, 'hits': hits}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8791, help='port of the instance (the proxy listens on port + 1)')
    parser.add_argument('--pin', help='unlock prompts with this screen-lock PIN instead of fingerprint 1')
    args = parser.parse_args()
    device = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
    if not device.startswith('emulator-'):
        raise SystemExit('[otp-acceptance] needs an emulator (adb root)')
    adb = ['adb', '-s', device]
    listen = args.port + 1
    level = subprocess.run([*adb, 'shell', 'getprop', 'ro.build.version.sdk'], capture_output=True, text=True,
                           check=True).stdout.strip()
    work = Path(tempfile.mkdtemp(prefix='securenote-otp-acceptance-'))
    data = work / 'instance'
    data.mkdir()
    markers_file = work / 'markers.json'
    markers_file.write_text(json.dumps(otp_markers.generate()))
    os.environ['SN_MARKERS'] = str(markers_file)
    forward = f'tcp:{args.port}'
    report: dict = {'device': device, 'api': int(level)}
    instance = proxy = None
    rooted = False
    try:
        adb_root(adb)
        rooted = True
        instance = start_instance(args.port, attachments=True,
                                  extra=('--persist-dir', str(data), '--auth-limit', '60'))
        proxy = subprocess.Popen(
            [sys.executable, str(MOBILE / 'tool/evil_proxy.py'), '--listen', str(listen), '--upstream',
             str(args.port)],
            start_new_session=True,
        )
        time.sleep(1)
        subprocess.run([*adb, 'reverse', forward, f'tcp:{listen}'], check=True, capture_output=True)
        command = [
            sys.executable, 'tool/screens.py', '--out', f'build/screens/otp-acceptance-api{level}', '--',
            'flutter', 'test', 'integration_test/otp_acceptance_test.dart', '-d', device,
            f'--dart-define=SN_BASE_URL=http://localhost:{args.port}',
        ] + ([f'--dart-define=SN_PIN={args.pin}'] if args.pin else [])
        test = subprocess.Popen(command, cwd=MOBILE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        assert test.stdout is not None
        for line in test.stdout:
            print(line, end='', flush=True)
            if found := INFO.search(line):
                report[found.group(1).replace(' ', '_')] = json.loads(found.group(2))
        report['test'] = 'passed' if test.wait() == 0 else 'failed'
        stop_instance(instance)
        instance = None
        needles = otp_markers.needles(otp_markers.load())
        server = scan_server(data, needles)
        report['server'] = server
        bad = [h for h in server['hits'] if not h['marker'].startswith('control:')]
        controls = [h['path'] for h in server['hits'] if h['marker'].startswith('control:')]
        in_d1 = any('/d1/' in f'/{p}' for p in controls)
        in_r2 = any('/r2/' in f'/{p}' for p in controls)
        report['server_ok'] = not bad and in_d1 and in_r2
        print(f'[otp-acceptance] server files: {server["files"]}, {server["bytes"]} bytes; '
              f'secrets or names found: {len(bad)}; item id in D1: {in_d1}, in R2 (backup): {in_r2}', flush=True)
        for hit in bad:
            print(f'[otp-acceptance] FOUND {hit["marker"]} ({hit["encoding"]}) in {hit["path"]}', flush=True)
        out = MOBILE / 'build/acceptance'
        out.mkdir(parents=True, exist_ok=True)
        (out / f'otp-api{level}.json').write_text(json.dumps(report, indent=2, ensure_ascii=False))
        print(f'[otp-acceptance] report: build/acceptance/otp-api{level}.json', flush=True)
        ok = report['test'] == 'passed' and report['server_ok']
        print(f'[otp-acceptance] {"passed" if ok else "FAILED"}', flush=True)
        return 0 if ok else 1
    finally:
        subprocess.run([*adb, 'reverse', '--remove', forward], check=False, capture_output=True)
        if proxy is not None:
            proxy.terminate()
            proxy.wait(timeout=10)
        if instance is not None:
            stop_instance(instance)
        if rooted:
            subprocess.run([*adb, 'unroot'], check=False, capture_output=True)
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
