# 官网（apps/site）上的 App 截图，一条命令拍完两种语言：
#
#   source /tmp/env.sh   # 或者自己把 flutter、adb、ffmpeg 放进 PATH，设好 ANDROID_SERIAL
#   uv run --no-project python3.13 tool/site_shots.py [--lang en zh-CN] [--port 8795]
#
# 只转换、不拍（不用模拟器）：把已经拍好的截图重新转成 WebP，默认读 build/screens/site-<语言>/，
# 截图在别的目录时用 --from 指定（只能和一种语言一起用）：
#
#   uv run --no-project python3.13 tool/site_shots.py --convert-only [--lang en zh-CN]
#   uv run --no-project python3.13 tool/site_shots.py --convert-only --lang zh-CN --from <目录>
#
# 每种语言：起一个全新的带附件的本地实例（tool/test-instance.ts），转发端口，经 tool/screens.py 跑
# integration_test/site_screens_test.dart（「Web」把实例的语言设成这种语言、建这种语言的示例数据，App 跟着实例的语言），
# 截图放在 build/screens/site-<语言>/，再按原尺寸（1080×2424）转成无损 WebP（cwebp -lossless -z 9，要装 libwebp 的命令行）
# 写到 apps/site/app/assets/screenshots/<en|zh>/app-*.webp。官网上是 2 倍图，页面上和图片预览里都按一半的尺寸显示。
# 跑的时候状态栏换成系统的演示模式（固定的时间、满电、没有通知），结束时退出演示模式、关掉深色模式。
# 截图在设备里截（tool/screens.py --screencap）：电脑上截的带着模拟器画的圆角和摄像头开孔。
#
# 设备用 Android 17 的模拟器（docs/17-testing.md 的 securenote-m9，1080×2424）：验证码器那两张要真的启用，
# 要设了锁屏密码、录了 1 号手指（测试打印 SNFINGER 按手指），图标包由本机的实例从上游取（要能上网）。编辑那张带着键盘：
# Gboard 显示的是上次用的语言，拍之前先切到这种语言（英文 English，中文拼音）：在任意输入框里切，或者
# `adb shell settings put secure selected_input_method_subtype <编号>`（编号在 `settings get secure enabled_input_methods`
# 里 Gboard 那一项的分号后面；securenote-m9 上英文是 1594443099、拼音是 617035939），本脚本不切。
import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from acceptance import start_instance, stop_instance

MOBILE = Path(__file__).resolve().parent.parent
REPO = MOBILE.parent.parent
SITE_SHOTS = REPO / 'apps/site/app/assets/screenshots'

# 测试按 SN_LANG 选示例数据；官网的目录名是 en、zh
LANGS = {'en': 'en', 'zh-CN': 'zh'}
SHOTS = ['app-home', 'app-note', 'app-edit', 'app-video', 'app-swipe', 'app-offline', 'app-otp', 'app-otp-add']
# 官网上是 2 倍图、按一半的尺寸显示：原图至少要这么宽（模拟器的原尺寸），宽高都要是偶数
MIN_WIDTH = 1080


def demo_mode(adb: list[str], on: bool) -> None:
    """状态栏的演示模式：时间固定 9:41、满电不充电、Wi-Fi 满格、不显示移动网络和通知图标"""

    def demo(command: str, *extras: str) -> None:
        subprocess.run(
            [*adb, 'shell', 'am', 'broadcast', '-a', 'com.android.systemui.demo', '-e', 'command', command, *extras],
            capture_output=True,
            check=True,
        )

    if not on:
        demo('exit')
        return
    subprocess.run([*adb, 'shell', 'settings', 'put', 'global', 'sysui_demo_allowed', '1'], check=True)
    demo('enter')
    demo('clock', '-e', 'hhmm', '0941')
    demo('battery', '-e', 'level', '100', '-e', 'plugged', 'false')
    demo('network', '-e', 'wifi', 'show', '-e', 'level', '4')
    demo('network', '-e', 'mobile', 'hide')
    demo('notifications', '-e', 'visible', 'false')


def image_size(source: Path) -> tuple[int, int]:
    probe = subprocess.run(
        ['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0',
         str(source)],
        capture_output=True, text=True, check=True,
    )
    width, height = probe.stdout.strip().split(',')
    return int(width), int(height)


def to_webp(source: Path, target: Path) -> None:
    """原尺寸转成无损 WebP（-z 9：最慢、最小的无损档）。

    测试跑着的时候，Android 17 的模拟器上 App 的画面四周有一圈约 4 像素的绿边（原因没查明；2026-12-14 起的截图都有，
    同一时间截系统设置、桌面没有），先用挨着的像素把四边 6 像素抹掉（ffmpeg，存成临时的 PNG），再转。"""
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        cleaned = Path(work) / 'cleaned.png'
        subprocess.run(
            ['ffmpeg', '-loglevel', 'error', '-y', '-i', str(source), '-vf',
             'fillborders=left=6:right=6:top=6:bottom=6:mode=smear', '-pix_fmt', 'rgb24', str(cleaned)],
            check=True,
        )
        subprocess.run(['cwebp', '-quiet', '-lossless', '-z', '9', str(cleaned), '-o', str(target)], check=True)


def convert(lang: str, shots: Path) -> bool:
    """把 shots 里这种语言的截图转成官网的无损 WebP。缺了哪张、原图不够宽或者宽高不是偶数时不转，返回 False"""
    missing = [name for name in SHOTS if not (shots / f'{name}.png').exists()]
    if missing:
        print(f'[site-shots] {lang}: missing {missing} in {shots}', flush=True)
        return False
    sizes = {name: image_size(shots / f'{name}.png') for name in SHOTS}
    unfit = [name for name, (width, height) in sizes.items() if width < MIN_WIDTH or width % 2 or height % 2]
    if unfit:
        print(f'[site-shots] {lang}: narrower than {MIN_WIDTH} or odd sizes: {unfit}', flush=True)
        return False
    for name in SHOTS:
        target = SITE_SHOTS / LANGS[lang] / f'{name}.webp'
        to_webp(shots / f'{name}.png', target)
        print(f'[site-shots] {lang}: {target.relative_to(REPO)} ({target.stat().st_size} bytes)', flush=True)
    return True


def shoot(lang: str, port: int, adb: list[str], device: str) -> Path | None:
    """在设备上拍这种语言的截图，返回放截图的目录；测试没过、缺了哪张时返回 None"""
    out = MOBILE / f'build/screens/site-{lang}'
    for old in out.glob('*.png'):
        old.unlink()
    forward = f'tcp:{port}'
    instance = start_instance(port, attachments=True)
    try:
        subprocess.run([*adb, 'reverse', forward, forward], check=True)
        test = subprocess.run(
            [
                sys.executable,
                'tool/screens.py',
                '--port',
                str(port),
                '--out',
                str(out),
                # 在设备里截：电脑上截的带着模拟器画的圆角和摄像头开孔
                '--screencap',
                '--',
                'flutter',
                'test',
                'integration_test/site_screens_test.dart',
                '-d',
                device,
                f'--dart-define=SN_BASE_URL=http://localhost:{port}',
                f'--dart-define=SN_LANG={lang}',
            ],
            cwd=MOBILE,
            check=False,
        )
    finally:
        stop_instance(instance)
        subprocess.run([*adb, 'reverse', '--remove', forward], capture_output=True, check=False)
    missing = [name for name in SHOTS if not (out / f'{name}.png').exists()]
    if test.returncode != 0 or missing:
        print(f'[site-shots] {lang}: test exit code {test.returncode}, missing {missing}', flush=True)
        return None
    return out


def shoot_all(langs: list[str], port: int) -> list[str]:
    """拍完转换，返回失败的语言。跑的时候状态栏是演示模式，结束时恢复"""
    device = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
    adb = ['adb', '-s', device]
    failed: list[str] = []
    # 演示模式要先允许；结束时改回原来的设置
    allowed = subprocess.run(
        [*adb, 'shell', 'settings', 'get', 'global', 'sysui_demo_allowed'], capture_output=True, text=True, check=True
    ).stdout.strip()
    demo_mode(adb, True)
    try:
        for lang in langs:
            out = shoot(lang, port, adb, device)
            if out is None or not convert(lang, out):
                failed.append(lang)
    finally:
        demo_mode(adb, False)
        if allowed in ('', 'null'):
            subprocess.run([*adb, 'shell', 'settings', 'delete', 'global', 'sysui_demo_allowed'], capture_output=True)
        else:
            subprocess.run([*adb, 'shell', 'settings', 'put', 'global', 'sysui_demo_allowed', allowed], capture_output=True)
        subprocess.run([*adb, 'shell', 'cmd', 'uimode', 'night', 'no'], capture_output=True, check=False)
    return failed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--lang', nargs='+', choices=list(LANGS), default=list(LANGS), help='languages to shoot')
    parser.add_argument('--port', type=int, default=8795, help='port of the local test instance')
    parser.add_argument('--convert-only', action='store_true', help='do not shoot; convert existing screenshots')
    parser.add_argument('--from', dest='source', type=Path, help='with --convert-only and one --lang: the PNG directory')
    args = parser.parse_args()
    if args.source is not None and not (args.convert_only and len(args.lang) == 1):
        parser.error('--from needs --convert-only and exactly one --lang')
    if args.convert_only:
        failed = [
            lang
            for lang in args.lang
            if not convert(lang, args.source or MOBILE / f'build/screens/site-{lang}')
        ]
    else:
        failed = shoot_all(args.lang, args.port)
    if failed:
        print(f'[site-shots] failed: {", ".join(failed)}', flush=True)
        return 1
    print('[site-shots] done', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
