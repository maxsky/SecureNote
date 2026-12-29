# 界面截图（docs/17-testing.md）：跑一条集成测试，它每到一页打印一行 `SNSHOT <名字>`、停两秒，
# 这里看到就用 adb 截屏，存成 <输出目录>/<名字>.png。截的是整个屏幕（带状态栏、导航栏），和真机上看到的一样。
#
#   uv run --no-project python3.13 tool/screens.py --out build/screens/api37 -- \
#     flutter test integration_test/screens_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
#
# 设备是 ANDROID_SERIAL 指定的那台（不设时 adb 要求只连着一台）。测试的输出原样打印出来，退出码和测试的一样。
#
# 带 --port 时还认 `SNNET offline` / `SNNET online`：去掉、恢复这个端口的 adb reverse，App 就连不上、连得上本机的实例
# （编辑器的集成测试用它测断网编辑）。`SNKEYS <文字>` 用 adb 在当前焦点里打字（走真的输入法，只能是 ASCII）。
# `SNKILL <包名>` 用 adb 强行结束 App（测试自己也在 App 里，跟着结束；附件的续传测试用它模拟 App 被系统回收）。
# `SNPUSH <包名> <名字>` 用 tool/samples.py 生成样例视频（要装 ffmpeg），经 `run-as` 写进 App 的 cache/samples/<名字>
# （先写临时文件再改名，测试看到文件就是完整的）；只有 debug 包能 run-as，集成测试就是 debug 包。
# `SNBACK` 用 adb 按一下返回键（关掉系统的分享面板这类 App 之外的界面，分享的集成测试用）。
# `SNNIGHT yes|no` 用 adb 打开、关掉系统的深色模式（App 跟随系统；官网截图的 integration_test/site_screens_test.dart 深浅色交替）。
# 应用锁的集成测试另用：`SNKEY <KEYCODE_...>` 按一个键（回桌面、最近任务），`SNFRONT <包名>` 像从桌面点图标一样打开 App
# （回到原来的任务），`SNFINGER` 在模拟器上按 1 号手指（要先在系统设置里录过），`SNSHADE expand|collapse` 拉下、收起通知栏，
# `SNHOSTSHOT <名字>` 从电脑上截模拟器的画面（系统的指纹框在设备里截屏是黑的；只有模拟器能这样截），
# `SNTAP <x> <y>` 点屏幕上的一个位置（系统另开的「确认 PIN 码」界面焦点在「取消」上时，要先点输入框）。
# 验收测试另用 `SNWEB <包名> <命令>`（要 --port）：在电脑上跑 tool/web-actor.ts 扮演 Web 一侧（App 断网时也能写），
# 它打印的一行 JSON 经 `run-as` 写进 App 的 cache/web/<命令>.json，测试看到这个文件就接着往下走。
# 默认用这份仓库里的 web-actor.ts；--web-root <目录> 改用另一份代码里的（新旧版本的兼容测试让实例那个版本的「Web」造数据）。
# 私密页面的保护（M11 阶段 7）另用 `SNHOST <包名> <名字> <查询> [参数…]`：在电脑上用 adb 查一下（或者做一件事），
# 结果写成一行 JSON，经 `run-as` 写进 App 的 cache/host/<名字>.json。查询见 host_query：窗口有没有截屏保护（window）、
# 设备里截的屏是不是黑的（black）、输入法拿到的输入框设置（ime）、开关无障碍探针的服务（a11y <组件>|off）、
# 让探针把屏幕上的无障碍树打到日志里、看有没有某个标记（probe <标记>）、设备的时间（device-time）、
# 从那时起探针收到的事件里有没有某个标记（probe-events <时间> <标记>）、开关「不保留活动」（finish-activities 1|0）、
# 系统的「粗体文字」（font-weight <字重调整>|off；改了 App 的 Activity 会被重建）、
# 用户截屏（screenshot：按电源键加音量减）。M12 阶段 4（本地库的密钥）另用：解开锁屏（unlock [PIN]：亮屏、叫出输锁屏密码的界面、输 PIN）、
# 设和去掉锁屏密码（pin set|clear <PIN>）、App 的进程打开着哪些本地库文件（fds）。真机上 unlock 打印提示、等人来解锁。
# M12 阶段 5（交给别的 App 打开的附件副本）另用 frozen-off：回到桌面、等 App 被系统冻住、息屏，看副本多久被删掉。
# M12 阶段 6（接收分享）另用 share：让分享探针（tool/share_probe，要先装好）把文字、样例文件分享给 SecureNote；
# 上传时让 App 活着另用 notifications（允许显示通知）、permission-allow（在系统问能不能显示通知的框里点「允许」；
# 加参数 camera 时在问相机的框里点「仅在使用该应用时允许」，验证码器的扫码用）、
# keep-alive（前台服务、冻没冻住、通知的标题）、wait-frozen（等 App 被冻住，再带回前台）。
# M11 的验收另用两个查询找明文的残留，参数是标记，`t:<十六进制>` 是文字（UTF-8 的字节；按 UTF-8 和 UTF-16LE 都找，
# WebView 的存储用 UTF-16）、`b:<十六进制>` 是原样的字节：scan 用 run-as 把 App 的数据目录（含 WebView 的目录、缓存、
# 临时目录）、设备加密的目录和外部存储里 App 的目录整个读出来找；logcat 找整个日志缓冲区。结果只有文件数、字节数和
# 命中的是第几个标记、在哪个文件，不带内容。`log <十六进制>` 往 logcat 里写一行，给 logcat 的查找做对照。
# 验证码器的验收（M13 阶段 9，tool/otp_acceptance.py）另用 tool/otp_markers.py 的几个查询：markers（给测试的种子在
# 字母表里的序号）、markers-type issuer|account（用 adb 打字）、markers-recovery <字形序号…>、markers-control <文字>、memscan（adb root 读 App 进程的
# 全部内存找标记）。scan、logcat 的参数写 `@` 时用那里的标记（环境变量 SN_MARKERS 指着的文件）。
# 真机上没有模拟器的命令：`SNFINGER` 改成提示人去按指纹，`SNHOSTSHOT` 改用设备里截屏（指纹框、私密页面截出来是黑的）。
# 截屏（`SNSHOT`）在模拟器上从电脑上截（`adb emu screenrecord screenshot`）：私密页面开着截屏保护，设备里截的是黑的。
# 加 --screencap 时 `SNSHOT` 在模拟器上也在设备里截：电脑上截的带着模拟器画的圆角和摄像头开孔（官网的截图用它，不拍私密页面）。
# 中文输入法的自动测试（integration_test/ime_test.dart）另用（按键的代码在 tool/ime.py）：`ime-keyboard`（换了输入框，
# 重新读屏幕键盘的键位，返回键盘窗口的标题）、`ime-keys <记号…>`（按键：`p:<全拼>`、DEL、SPACE、ENTER、SYM、ABC、`#`、`-`）、
# `long-press <x> <y>`、`tap <x> <y>`、`combo <键码…>`（同时按，比如 113 123 是 Ctrl+End）、
# `ime-inline on|off`（打开、关掉 Gboard 的「Inline composing」，之后把 App 带回前台）。
# 键盘的键在无障碍树里没有名字的输入法（比如一些第三方输入法）加 --ime-keys <键位文件>，见 tool/ime_keys/。
# 测试期间系统截屏（KEYCODE_SYSRQ）存下的图，结束时删掉。
# 不传 --out 时不截图。
# App 装好之后先允许它显示通知（Android 13 起第一次加附件时 App 会问，没人点测试就停住）；接收分享的测试要看这个询问，
# 加 --ask-notifications 不提前允许。
import argparse
import io
import json
import os
import re
import shlex
import struct
import subprocess
import sys
import tarfile
import time
from pathlib import Path

import ime
import otp_markers
import samples

SHOT = re.compile(r'SNSHOT (\S+)')
HOST_SHOT = re.compile(r'SNHOSTSHOT (\S+)')
NET = re.compile(r'SNNET (offline|online)')
KEYS = re.compile(r'SNKEYS (\S+)')
KILL = re.compile(r'SNKILL ([A-Za-z0-9_.]+)')
PUSH = re.compile(r'SNPUSH ([A-Za-z0-9_.]+) ([A-Za-z0-9_.-]+)')
BACK = re.compile(r'SNBACK\b')
NIGHT = re.compile(r'SNNIGHT (yes|no)')
KEY = re.compile(r'SNKEY (KEYCODE_[A-Z0-9_]+)')
FRONT = re.compile(r'SNFRONT ([A-Za-z0-9_.]+)')
FINGER = re.compile(r'SNFINGER\b')
TAP = re.compile(r'SNTAP (\d+) (\d+)')
WEB = re.compile(r'SNWEB ([A-Za-z0-9_.]+) ([a-z-]+)')
SHADE = re.compile(r'SNSHADE (expand|collapse)')
HOST = re.compile(r'SNHOST ([A-Za-z0-9_.]+) ([A-Za-z0-9_-]+) ([a-z0-9-]+)((?: \S+)*)')

# 系统截屏存图的目录（各版本不一样）
SCREENSHOT_DIRS = ['/sdcard/Pictures/Screenshots', '/sdcard/DCIM/Screenshots']


def shell(adb: list[str], *command: str) -> str:
    return subprocess.run([*adb, 'shell', *command], capture_output=True, text=True, check=False).stdout


def list_screenshots(adb: list[str]) -> set[str]:
    files: set[str] = set()
    for directory in SCREENSHOT_DIRS:
        for name in shell(adb, 'ls', directory).split():
            if name.lower().endswith(('.png', '.jpg', '.webp')):
                files.add(f'{directory}/{name}')
    return files


def window_flags(adb: list[str], package: str) -> str | None:
    """App 的界面窗口的 fl=（窗口标志）那一行；没有这个窗口时返回 None"""
    block: list[str] | None = None
    for line in shell(adb, 'dumpsys', 'window', 'windows').splitlines():
        if re.match(r'\s*Window #\d+ Window\{', line):
            if block is not None:
                break
            # 标题是启动时用的入口（启动图标是 activity-alias，比如 .LauncherNib），不一定是 MainActivity
            if f' {package}/' in line:
                block = []
            continue
        if block is not None:
            block.append(line)
    if block is None:
        return None
    for line in block:
        flags = re.search(r'\bfl=([A-Z_ ]+?)(?:\s+[a-z]+=|$)', line.strip())
        if flags:
            return flags.group(1)
    return ''


def keyguard_showing(adb: list[str]) -> bool:
    """锁屏界面在不在：Android 11 起 dumpsys window 里有 isKeyguardShowing，Android 10 看 dumpsys window policy 的 showing"""
    out = shell(adb, 'dumpsys', 'window')
    found = re.search(r'isKeyguardShowing=(true|false)', out)
    if found:
        return found.group(1) == 'true'
    policy = shell(adb, 'dumpsys', 'window', 'policy')
    found = re.search(r'^\s+showing=(true|false)', policy, re.M)
    return bool(found and found.group(1) == 'true')


def screen_is_black(adb: list[str]) -> dict:
    """设备里截一张屏（不经过 PNG），中间一段（去掉状态栏、导航栏）是不是几乎全黑"""
    raw = subprocess.run([*adb, 'exec-out', 'screencap'], capture_output=True, check=False).stdout
    if len(raw) < 16:
        return {'black': True, 'empty': True}
    width, height = struct.unpack('<II', raw[:8])
    header = len(raw) - width * height * 4
    pixels = memoryview(raw)[header:]
    dark = total = 0
    for y in range(int(height * 0.15), int(height * 0.85), 24):
        row = y * width * 4
        for x in range(0, width, 24):
            r, g, b = pixels[row + x * 4], pixels[row + x * 4 + 1], pixels[row + x * 4 + 2]
            total += 1
            if r < 16 and g < 16 and b < 16:
                dark += 1
    ratio = dark / total if total else 1
    return {'black': ratio > 0.98, 'ratio': round(ratio, 3)}


def ime_info(adb: list[str]) -> dict:
    """输入法拿到的当前输入框的设置（EditorInfo）：imeOptions 里的 IME_FLAG_NO_PERSONALIZED_LEARNING 是 0x1000000"""
    out = shell(adb, 'dumpsys', 'input_method')
    options = re.findall(r'imeOptions=0x([0-9a-f]+)', out)
    packages = re.findall(r'packageName=([A-Za-z0-9_.]+)', out)
    input_types = re.findall(r'inputType=0x([0-9a-f]+)', out)
    if not options:
        return {'error': 'no EditorInfo in dumpsys input_method'}
    value = int(options[0], 16)
    return {
        'imeOptions': value,
        'noPersonalizedLearning': bool(value & 0x1000000),
        'inputType': int(input_types[0], 16) if input_types else None,
        'package': packages[0] if packages else None,
    }


def probe_dump(adb: list[str], marker: str) -> dict:
    """让探针（tool/a11y_probe）把所有窗口的无障碍树打到日志里，看有没有 [marker]"""
    # adb shell 把参数拼成一行交给设备上的 shell：格式里有空格，要整个加引号
    since = shell(adb, "date '+%m-%d %H:%M:%S.000'").strip()
    shell(adb, 'am', 'broadcast', '-a', 'dev.securenote.probe.DUMP')
    out = ''
    for _ in range(20):
        time.sleep(0.5)
        out = subprocess.run(
            [*adb, 'logcat', '-d', '-T', since, '-s', 'A11YPROBE:I'], capture_output=True, text=True, check=False
        ).stdout
        if 'dump done' in out:
            break
    app_nodes = re.findall(r'benchNodes=(\d+)', out)
    return {
        'done': 'dump done' in out,
        'found': marker in out,
        'appNodes': int(app_nodes[-1]) if app_nodes else 0,
    }


def probe_events(adb: list[str], since: str, marker: str) -> dict:
    """从 [since]（设备的时间，device_seconds 的秒数）起，探针收到的 App 的无障碍事件里有没有 [marker]"""
    out = subprocess.run(
        [*adb, 'logcat', '-d', '-T', f'{since}.000', '-s', 'A11YPROBE:I'], capture_output=True, text=True, check=False
    ).stdout
    events = [line for line in out.splitlines() if ' event ' in line and 'pkg=cc.maxsky.securenote' in line]
    return {'found': any(marker in line for line in events), 'events': len(events)}


def bring_to_front(adb: list[str], package: str) -> str:
    """像从桌面点图标一样打开 App。桌面上的入口是 activity-alias（启动图标可以换），先问系统现在是哪一个"""
    resolved = subprocess.run(
        [*adb, 'shell', 'cmd', 'package', 'resolve-activity', '--brief', '-c', 'android.intent.category.LAUNCHER', package],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip().splitlines()[-1]
    subprocess.run(
        [*adb, 'shell', 'am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER',
         '-n', resolved],
        capture_output=True,
        check=True,
    )
    return resolved


def app_frozen(adb: list[str], package: str) -> bool | None:
    """App 的进程是不是被系统冻住了（dumpsys 里进程记录的 isFrozen）；查不到（没有这一项的系统）为 None"""
    lines = shell(adb, 'dumpsys', 'activity', 'processes').splitlines()
    for index, line in enumerate(lines):
        if 'ProcessRecord{' in line and f':{package}/' in line:
            for following in lines[index + 1:index + 80]:
                if '*APP*' in following:
                    break
                found = re.search(r'isFrozen=(true|false)', following)
                if found:
                    return found.group(1) == 'true'
            return None
    return None


def device_seconds(adb: list[str]) -> int:
    return int(shell(adb, 'date', '+%s').strip())


def host_query(
    adb: list[str], package: str, query: str, args: list[str], emulator: bool = True, keyboard: ime.Keyboard | None = None
) -> dict:
    if query == 'window':
        flags = window_flags(adb, package)
        if flags is None:
            return {'error': f'no window of {package}'}
        return {'secure': 'SECURE' in flags.split(), 'flags': flags}
    if query == 'black':
        return screen_is_black(adb)
    if query == 'ime':
        return ime_info(adb)
    if query == 'a11y':
        if args[0] == 'off':
            shell(adb, 'settings', 'delete', 'secure', 'enabled_accessibility_services')
            shell(adb, 'settings', 'put', 'secure', 'accessibility_enabled', '0')
        else:
            if not shell(adb, 'pm', 'path', args[0].split('/')[0]).strip():
                return {'error': 'the probe is not installed: build and install tool/a11y_probe first'}
            shell(adb, 'settings', 'put', 'secure', 'enabled_accessibility_services', args[0])
            shell(adb, 'settings', 'put', 'secure', 'accessibility_enabled', '1')
        # 等服务连上（或者断开）
        time.sleep(2)
        return {'ok': True, 'enabled': shell(adb, 'settings', 'get', 'secure', 'enabled_accessibility_services').strip()}
    if query == 'probe':
        return probe_dump(adb, args[0])
    if query == 'device-time':
        return {'time': device_seconds(adb)}
    if query == 'probe-events':
        return probe_events(adb, args[0], args[1])
    if query == 'screenshot':
        # 用户截屏：电源键加音量减。KEYCODE_SYSRQ 在 App 有焦点时先交给 App（Flutter 收下了），系统不截（Android 17 上实测）。
        # 组合键偶尔不被认成截屏：看有没有存下新的图，没有就再按，最多三次
        before = list_screenshots(adb)
        for attempt in range(1, 4):
            shell(adb, 'input', 'keycombination', 'KEYCODE_POWER', 'KEYCODE_VOLUME_DOWN')
            for _ in range(10):
                time.sleep(0.5)
                if list_screenshots(adb) - before:
                    return {'ok': True, 'attempts': attempt}
        return {'error': 'the system did not take a screenshot'}
    if query == 'unlock':
        # 解开锁屏（M12 阶段 4，本地库的密钥）：亮屏、叫出输入锁屏密码的界面、输 PIN。没设锁屏密码时亮屏、划开就解开了。
        # 锁屏界面还在就划一下；再不行，熄屏再亮屏重来（Android 10 上锁着时去掉锁屏密码之后，输 PIN 的界面会留在屏幕上，
        # dismiss-keyguard、划动、返回键都关不掉，熄屏再亮屏之后才行）。最多三次；关不掉时报错：App 被挡在后面不出帧，
        # 测试里等界面的地方会一直等。
        # 真机上由人来解锁（指纹或锁屏密码）：打印提示，等锁屏界面消失，最多 2 分钟
        if not emulator:
            shell(adb, 'input', 'keyevent', 'KEYCODE_WAKEUP')
            print('[screens] >>> unlock the phone now (fingerprint or screen lock) <<<', flush=True)
            for _ in range(240):
                time.sleep(0.5)
                if not keyguard_showing(adb):
                    return {'ok': True, 'by': 'person'}
            return {'error': 'the phone was not unlocked within 2 minutes'}
        for attempt in range(1, 4):
            if attempt > 1:
                shell(adb, 'input', 'keyevent', 'KEYCODE_SLEEP')
                time.sleep(2)
            shell(adb, 'input', 'keyevent', 'KEYCODE_WAKEUP')
            time.sleep(1)
            shell(adb, 'wm', 'dismiss-keyguard')
            time.sleep(1.5)
            if args and attempt == 1:
                shell(adb, 'input', 'text', args[0])
                shell(adb, 'input', 'keyevent', 'KEYCODE_ENTER')
                time.sleep(1.5)
            if not keyguard_showing(adb):
                return {'ok': True, 'attempts': attempt}
            shell(adb, 'input', 'swipe', '540', '1900', '540', '500', '250')
            time.sleep(1.5)
            if not keyguard_showing(adb):
                return {'ok': True, 'attempts': attempt, 'swiped': True}
        return {'error': 'the keyguard is still showing'}
    if query == 'fds':
        # App 的进程打开着哪些本地库文件（M12 阶段 4：手机锁着时本地库要关着）：/proc/<pid>/fd 里指向 .sn（含 -wal、-shm）的
        pid = shell(adb, 'pidof', package).strip().split()
        if not pid:
            return {'error': f'{package} is not running'}
        listing = shell(adb, f'run-as {package} ls -l /proc/{pid[0]}/fd')
        files = sorted({m.group(1) for m in re.finditer(r'-> (\S+\.sn(?:-wal|-shm|-journal)?)\s*$', listing, re.M)})
        return {'pid': int(pid[0]), 'files': files, 'total': listing.count('->')}
    if query == 'pin':
        # 设、去掉锁屏密码（M12 阶段 4）：pin set <PIN> | pin clear <PIN>。去掉锁屏密码时系统也会删掉录过的指纹
        if args[0] == 'set':
            out = shell(adb, 'locksettings', 'set-pin', args[1])
        else:
            out = shell(adb, 'locksettings', 'clear', '--old', args[1])
        return {'ok': True, 'output': out.strip()}
    if query == 'finish-activities':
        shell(adb, 'settings', 'put', 'global', 'always_finish_activities', args[0])
        return {'ok': True}
    if query == 'font-weight':
        # 系统的「粗体文字」（字重调整，off 是去掉这项设置）：清单的 configChanges 里没有它，改了之后 App 的 Activity
        # 被重建，和换壁纸、改主题色一样（验证码器的 A-10 测试用；Android 17 的模拟器上「不保留活动」不销毁被盖住的 Activity）
        if args[0] == 'off':
            shell(adb, 'settings', 'delete', 'secure', 'font_weight_adjustment')
        else:
            shell(adb, 'settings', 'put', 'secure', 'font_weight_adjustment', args[0])
        return {'ok': True}
    if query == 'scan':
        return scan_files(adb, package, marker_needles(args))
    if query == 'logcat':
        return scan_logcat(adb, marker_needles(args), skip_adbd=args == ['@'])
    if query in ('markers', 'markers-type', 'markers-recovery', 'markers-control'):
        return otp_markers.query(query, args, adb)
    if query == 'memscan':
        return otp_markers.scan_memory(adb, package, otp_markers.needles(otp_markers.load()))
    if query == 'frozen-off':
        # 交出去的附件副本（M12 阶段 5）：frozen-off <等冻住的秒数> <等删掉的秒数> <PIN|-> <目录…>。回到桌面、等 App 被
        # 系统冻住，再息屏，看缓存目录 open/ 下的这几个目录多久没了；之后亮屏、解锁（有 PIN 时输入）、回到 App。
        # 结果带设备上的时间（秒），测试拿它和 Dart 收到息屏通知的时间比；还有 logcat 里兜底清理（SecureNoteHandOffs）的记录
        wait_frozen, wait_gone, pin, dirs = int(args[0]), int(args[1]), args[2], args[3:]
        shell(adb, 'logcat', '-c')
        shell(adb, 'input', 'keyevent', 'KEYCODE_HOME')
        began = time.time()
        frozen = app_frozen(adb, package)
        while not frozen and time.time() - began < wait_frozen:
            time.sleep(2)
            frozen = app_frozen(adb, package)
        frozen_after = round(time.time() - began)
        off_at = device_seconds(adb)
        shell(adb, 'input', 'keyevent', 'KEYCODE_SLEEP')
        began = time.time()
        left = dirs
        while left and time.time() - began < wait_gone:
            time.sleep(2)
            left = [d for d in dirs if shell(adb, f'run-as {package} ls -d cache/open/{shlex.quote(d)} 2>/dev/null').strip()]
        gone_at = device_seconds(adb)
        frozen_at_end = app_frozen(adb, package)
        log = subprocess.run(
            [*adb, 'logcat', '-d', '-s', 'SecureNoteHandOffs:I'], capture_output=True, text=True, check=False
        ).stdout
        unlocked = host_query(adb, package, 'unlock', [] if pin == '-' else [pin], emulator)
        bring_to_front(adb, package)
        return {
            'ok': True,
            'frozen': frozen,
            'frozenAfter': frozen_after,
            'offAt': off_at,
            'goneAt': gone_at,
            'left': left,
            'frozenAtEnd': frozen_at_end,
            'workerLog': [line.split(': ', 1)[-1] for line in log.splitlines() if 'SecureNoteHandOffs' in line],
            'unlocked': 'error' not in unlocked,
        }
    if query == 'share':
        # 接收分享（M12 阶段 6）：share <single|multiple|text> <文字的十六进制|-> <标题的十六进制|-> [<文件名>=<样例名|t:十六进制>…]
        # [raw=<地址>]。文件经 run-as 放进分享探针（tool/share_probe）的 files/share/（样例名见 samples.py，t: 后面是文件的内容），
        # 再让探针分享给 SecureNote：探针的 ContentProvider 给出文件，带临时的读权限，和相册、文件管理器一样。
        # raw 额外塞一个原样的地址（file:// 之类，测 App 拒收）。文件名只用 ASCII，不带空格
        probe = 'dev.securenote.shareprobe'
        if not shell(adb, 'pm', 'path', probe).strip():
            return {'error': 'the share probe is not installed: build and install tool/share_probe first'}
        mode, text, subject, specs = args[0], args[1], args[2], args[3:]
        names: list[str] = []
        raw = None
        shell(adb, f"run-as {probe} sh -c 'rm -rf files/share && mkdir -p files/share'")
        for spec in specs:
            name, _, value = spec.partition('=')
            if name == 'raw':
                raw = value
                continue
            if value.startswith('t:'):
                data = bytes.fromhex(value[2:])
            elif value.startswith('rand:'):
                # 随机内容的大文件（MiB）：测上传时 App 在后台还活着
                data = os.urandom(int(value[5:]) * 1024 * 1024)
            else:
                data = samples.ensure(value).read_bytes()
            subprocess.run([*adb, 'shell', f"run-as {probe} sh -c 'cat > files/share/{name}'"], input=data, check=True)
            names.append(name)
        command = ['am', 'start', '-W', '-n', f'{probe}/.SendActivity', '--es', 'mode', mode]
        if names:
            command += ['--es', 'names', ','.join(names)]
        if text != '-':
            command += ['--es', 'text', text]
        if subject != '-':
            command += ['--es', 'subject', subject]
        if raw:
            command += ['--es', 'raw', raw]
        return {'ok': True, 'files': names, 'output': shell(adb, *command).strip().splitlines()[-1:]}
    if query == 'forged-share':
        # 别的 App 绕过分享入口（2026-12-08 安全自查）：用显式意图直接启动导出的入口别名，带上 ShareReceiverActivity
        # 转交时用的动作和文字（args[0]，只用 ASCII）。adb 的身份和另一个 App 一样；App 应当不收（没有进程内的标记）
        out = shell(adb, 'am', 'start', '-n', f'{package}/.LauncherNib', '-a', 'cc.maxsky.securenote.action.SHARE',
                    '--es', 'cc.maxsky.securenote.extra.TEXT', args[0])
        return {'ok': True, 'output': out.strip().splitlines()[-1:]}
    if query == 'notifications':
        # 允许 App 显示通知（Android 13 起要用户同意；测试每次重装 App 都要重新给）。更早的系统没有这项权限，忽略
        out = subprocess.run([*adb, 'shell', 'pm', 'grant', package, 'android.permission.POST_NOTIFICATIONS'],
                             capture_output=True, text=True, check=False)
        return {'ok': True, 'output': (out.stdout + out.stderr).strip()[:200]}
    if query == 'permission-allow':
        # 系统问「允许显示通知吗」（Android 13 起）时点「允许」：找权限框的允许按钮，点它的中间。最多等 10 秒；
        # 更早的系统没有这个框，直接返回没找到。`permission-allow camera`：问相机时点「仅在使用该应用时允许」
        # （Android 11 起才有；Android 10 的相机权限框只有「允许」「拒绝」，点「允许」）
        camera = args[:1] == ['camera']
        sdk = int(shell(adb, 'getprop', 'ro.build.version.sdk').strip() or 0)
        if not camera and sdk < 33:
            return {'found': False, 'sdk': 'below 33'}
        button = 'permission_allow_foreground_only_button' if camera and sdk >= 30 else 'permission_allow_button'
        began = time.time()
        while time.time() - began < 10:
            shell(adb, 'uiautomator', 'dump', '/sdcard/sn-window.xml')
            dump = shell(adb, 'cat', '/sdcard/sn-window.xml')
            found = re.search(rf'resource-id="[^"]*{button}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump)
            if found:
                x1, y1, x2, y2 = map(int, found.groups())
                shell(adb, 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
                shell(adb, 'rm', '-f', '/sdcard/sn-window.xml')
                return {'found': True}
            time.sleep(0.5)
        shell(adb, 'rm', '-f', '/sdcard/sn-window.xml')
        return {'found': False}
    if query == 'wait-frozen':
        # 等 App 被系统冻住（对照：上传的前台服务关了之后照常会被冻住）：wait-frozen <最多等的秒数>。
        # 冻住时测试自己也停着，所以在这里等完、再把 App 带回前台
        began = time.time()
        frozen = app_frozen(adb, package)
        # 查不到冻没冻住（没有这一机制的系统，Android 10 的模拟器上实测）：不用等
        while frozen is False and time.time() - began < int(args[0]):
            time.sleep(2)
            frozen = app_frozen(adb, package)
        after = round(time.time() - began)
        bring_to_front(adb, package)
        return {'frozen': frozen, 'after': after}
    if query == 'keep-alive':
        # 上传时让 App 活着（M12 阶段 6）：上传的前台服务开没开、进程有没有被冻住、通知栏里那一条的标题
        services = shell(adb, 'dumpsys', 'activity', 'services', package)
        block = services.split('ServiceRecord{')
        service = next((b for b in block if f'{package}/.UploadService' in b.split('\n', 1)[0]), None)
        notes = shell(adb, 'dumpsys', 'notification', '--noredact')
        title = None
        for record in notes.split('NotificationRecord(')[1:]:
            if f'pkg={package}' in record.split('\n', 1)[0]:
                found = re.search(r'android\.title=String \((.*)\)', record)
                if found:
                    title = found.group(1)
        return {
            'service': service is not None,
            'foreground': service is not None and 'isForeground=true' in service,
            'frozen': app_frozen(adb, package),
            'notification': title,
        }
    if query in ('ime-keyboard', 'ime-keys'):
        if keyboard is None:
            return {'error': 'no keyboard driver'}
        return keyboard.reset() if query == 'ime-keyboard' else keyboard.press(args)
    if query == 'long-press':
        return ime.long_press(adb, int(args[0]), int(args[1]))
    if query == 'tap':
        shell(adb, 'input', 'tap', args[0], args[1])
        time.sleep(0.5)
        return {'ok': True}
    if query == 'combo':
        shell(adb, 'input', 'keycombination', *args)
        time.sleep(0.5)
        return {'ok': True}
    if query == 'ime-inline':
        # 切到 Gboard 的设置页再回来：App 在后台的这一会儿测试也停着，做完在这里把它带回前台
        result = ime.set_inline_composing(adb, args[0] == 'on')
        bring_to_front(adb, package)
        time.sleep(2)
        return result
    if query == 'log':
        # 往 logcat 里写一行（找明文的对照：确认读得到、找得到）
        shell(adb, 'log', '-t', 'SNACCEPT', shlex.quote(bytes.fromhex(args[0]).decode('utf-8')))
        return {'ok': True}
    return {'error': f'unknown host query {query}'}


def decode_markers(args: list[str]) -> list[tuple[int, str, bytes]]:
    """标记：`t:<十六进制>` 是文字，按 UTF-8 和 UTF-16LE 找；`b:<十六进制>` 是原样的字节"""
    needles: list[tuple[int, str, bytes]] = []
    for index, arg in enumerate(args):
        kind, _, value = arg.partition(':')
        raw = bytes.fromhex(value)
        if kind == 't':
            needles.append((index, 'utf-8', raw))
            needles.append((index, 'utf-16le', raw.decode('utf-8').encode('utf-16-le')))
        else:
            needles.append((index, 'bytes', raw))
    return needles


def marker_needles(args: list[str]) -> list[tuple[object, str, bytes]]:
    """`@`：验证码器验收的标记（tool/otp_markers.py），命中时报标签；否则是参数里的标记，报第几个"""
    return list(otp_markers.needles(otp_markers.load())) if args == ['@'] else list(decode_markers(args))


def files_in(adb: list[str], run_as: str | None, directory: str) -> list[tuple[str, bytes]]:
    """[directory] 下的全部文件（路径、内容）。[run_as]：以这个 App 的身份读。设备上有 tar 时一次打包读出，没有时逐个读"""
    prefix = f'run-as {run_as} ' if run_as else ''
    quoted = shlex.quote(directory)
    if not shell(adb, f'{prefix}ls -d {quoted} 2>/dev/null').strip():
        return []
    if shell(adb, f'{prefix}tar --help >/dev/null 2>&1 && echo yes').strip() == 'yes':
        raw = subprocess.run(
            [*adb, 'exec-out', f'{prefix}tar -cf - -C {quoted} . 2>/dev/null'], capture_output=True, check=False
        ).stdout
        found: list[tuple[str, bytes]] = []
        with tarfile.open(fileobj=io.BytesIO(raw), mode='r:') as archive:
            for member in archive:
                if member.isfile():
                    data = archive.extractfile(member)
                    found.append((f'{directory}/{member.name.removeprefix("./")}', data.read() if data else b''))
        return found
    listing = shell(adb, f'{prefix}find {quoted} -type f 2>/dev/null')
    found = []
    for path in listing.splitlines():
        if path.strip():
            data = subprocess.run(
                [*adb, 'exec-out', f'{prefix}cat {shlex.quote(path)}'], capture_output=True, check=False
            ).stdout
            found.append((path, data))
    return found


def scan_files(adb: list[str], package: str, needles: list[tuple[int, str, bytes]]) -> dict:
    """App 的数据目录（run-as 的当前目录）、设备加密的目录、外部存储里 App 的目录：每个文件里有没有标记"""
    roots = [
        (package, '.', 'data'),
        (package, f'/data/user_de/0/{package}', 'device-protected'),
        (None, f'/sdcard/Android/data/{package}', 'external'),
    ]
    hits: list[dict] = []
    files = total = 0
    scanned: list[str] = []
    for run_as, directory, label in roots:
        found = files_in(adb, run_as, directory)
        if not found:
            continue
        scanned.append(label)
        for path, data in found:
            files += 1
            total += len(data)
            for index, encoding, needle in needles:
                if needle in data:
                    hits.append({'marker': index, 'encoding': encoding, 'path': path})
    if files == 0:
        return {'error': f'no files read from {package} (is it a debug build?)'}
    return {'files': files, 'bytes': total, 'roots': scanned, 'hits': hits}


def scan_logcat(adb: list[str], needles: list[tuple[object, str, bytes]], skip_adbd: bool = False) -> dict:
    """整个日志缓冲区（main、system、crash）里有没有标记。[skip_adbd]：去掉 adbd 的行（adb 以 root 运行时它把
    `input text <文字>` 这类命令原样记下来，那是测试在打字，不是 App 写的）"""
    raw = subprocess.run(
        [*adb, 'logcat', '-d', '-b', 'main,system,crash'], capture_output=True, check=False
    ).stdout
    if skip_adbd:
        raw = b'\n'.join(line for line in raw.split(b'\n') if b' adbd    :' not in line and b' adbd :' not in line)
    hits = sorted({(index, encoding) for index, encoding, needle in needles if needle in raw})
    return {'lines': raw.count(b'\n'), 'bytes': len(raw), 'hits': [{'marker': i, 'encoding': e} for i, e in hits]}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', help='screenshot directory')
    parser.add_argument('--port', type=int, help='the instance port forwarded with adb reverse (for SNNET)')
    parser.add_argument('--web-root', help='repository whose apps/mobile/tool/web-actor.ts runs SNWEB (default: this one)')
    parser.add_argument('--screencap', action='store_true', help='take SNSHOT inside the device on emulators too')
    parser.add_argument('--ime-keys', type=Path, help='fixed key positions for an IME without accessibility names')
    parser.add_argument(
        '--ask-notifications',
        action='store_true',
        help='do not pre-grant the notification permission (the app asks on the first attachment, Android 13+)',
    )
    parser.add_argument('command', nargs=argparse.REMAINDER, help='the test command, after --')
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command:
        parser.error('missing the test command')
    out = Path(args.out) if args.out else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    adb = ['adb'] + (['-s', os.environ['ANDROID_SERIAL']] if os.environ.get('ANDROID_SERIAL') else [])
    serial = subprocess.run([*adb, 'get-serialno'], capture_output=True, text=True, check=False).stdout.strip()
    emulator = serial.startswith('emulator-')
    keyboard = ime.Keyboard(adb, args.ime_keys)
    screenshots_before = list_screenshots(adb)
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    assert process.stdout is not None
    taken = 0
    for line in process.stdout:
        sys.stdout.write(line)
        # App 装好了（flutter test 打印「Installing ….apk … ms」时已经装完）：先允许显示通知。第一次加附件时 App 会问
        # （Android 13 起，M12 阶段 6），没人点的话测试就停在系统的询问框上。接收分享的测试要看这个询问，加 --ask-notifications
        if not args.ask_notifications and line.startswith('Installing ') and '.apk' in line:
            granted = subprocess.run(
                [*adb, 'shell', 'pm', 'grant', 'cc.maxsky.securenote', 'android.permission.POST_NOTIFICATIONS'],
                capture_output=True, text=True, check=False,
            )
            print(f'[screens] notifications {"granted" if granted.returncode == 0 else "not granted (Android 12 or older)"}',
                  flush=True)
        net = NET.search(line)
        if net and args.port:
            forward = f'tcp:{args.port}'
            if net.group(1) == 'offline':
                subprocess.run([*adb, 'reverse', '--remove', forward], check=False)
            else:
                subprocess.run([*adb, 'reverse', forward, forward], check=True)
            print(f'[screens] network {net.group(1)}', flush=True)
            continue
        kill = KILL.search(line)
        if kill:
            subprocess.run([*adb, 'shell', 'am', 'force-stop', kill.group(1)], check=True)
            print('[screens] killed', flush=True)
            continue
        push = PUSH.search(line)
        if push:
            package, name = push.groups()
            source = samples.ensure(name)
            # 从标准输入写过去：不经过 /data/local/tmp，各版本的 SELinux 规则都不管
            script = f'mkdir -p cache/samples && cat > cache/samples/.{name} && mv cache/samples/.{name} cache/samples/{name}'
            with source.open('rb') as data:
                subprocess.run([*adb, 'shell', f"run-as {package} sh -c '{script}'"], stdin=data, check=True)
            print(f'[screens] pushed {name}', flush=True)
            continue
        if BACK.search(line):
            subprocess.run([*adb, 'shell', 'input', 'keyevent', 'KEYCODE_BACK'], check=True)
            print('[screens] back', flush=True)
            continue
        night = NIGHT.search(line)
        if night:
            subprocess.run([*adb, 'shell', 'cmd', 'uimode', 'night', night.group(1)], capture_output=True, check=True)
            print(f'[screens] night mode {night.group(1)}', flush=True)
            continue
        key = KEY.search(line)
        if key:
            subprocess.run([*adb, 'shell', 'input', 'keyevent', key.group(1)], check=True)
            print(f'[screens] key {key.group(1)}', flush=True)
            continue
        front = FRONT.search(line)
        if front:
            resolved = bring_to_front(adb, front.group(1))
            print(f'[screens] front {resolved}', flush=True)
            continue
        web = WEB.search(line)
        if web and args.port:
            package, command_name = web.groups()
            root = Path(args.web_root) if args.web_root else Path(__file__).resolve().parents[3]
            actor = root / 'apps/mobile/tool/web-actor.ts'
            result = subprocess.run(
                ['node', '--import', 'tsx', str(actor), '--base', f'http://localhost:{args.port}', command_name],
                cwd=root,
                capture_output=True,
                text=True,
                check=False,
            )
            # 失败时也写一个文件，测试读到 error 就停下，不用干等到超时
            errors = [line for line in result.stderr.splitlines() if 'Error' in line] or ['web-actor failed']
            output = result.stdout.strip().splitlines()[-1] if result.returncode == 0 else json.dumps({'error': errors[0]})
            script = f'mkdir -p cache/web && cat > cache/web/.{command_name} && mv cache/web/.{command_name} cache/web/{command_name}.json'
            subprocess.run([*adb, 'shell', f"run-as {package} sh -c '{script}'"], input=output, text=True, check=True)
            print(f'[screens] web {command_name}: {"ok" if result.returncode == 0 else "failed"}', flush=True)
            continue
        host_line = HOST.search(line)
        if host_line:
            package, name, query, rest = host_line.groups()
            try:
                result = host_query(adb, package, query, rest.split(), emulator, keyboard)
            except Exception as error:  # noqa: BLE001 - 失败也写回去，测试读到 error 就停下
                result = {'error': repr(error)}
            script = f'mkdir -p cache/host && cat > cache/host/.{name} && mv cache/host/.{name} cache/host/{name}.json'
            # Android 14 上刚去掉锁屏密码的那几秒，run-as 会报「unknown package」：隔一秒再试
            for attempt in range(15):
                written = subprocess.run(
                    [*adb, 'shell', f"run-as {package} sh -c '{script}'"], input=json.dumps(result), text=True
                )
                if written.returncode == 0:
                    break
                time.sleep(1)
            else:
                # 写不进去（App 已经不在了，比如测试失败后被卸掉）：接着读测试的输出，看它为什么停了
                print(f'[screens] could not write the host result {name} into {package}', flush=True)
                continue
            print(f'[screens] host {query}: {json.dumps(result, ensure_ascii=False)}', flush=True)
            continue
        tap = TAP.search(line)
        if tap:
            subprocess.run([*adb, 'shell', 'input', 'tap', tap.group(1), tap.group(2)], check=True)
            print('[screens] tapped', flush=True)
            continue
        if FINGER.search(line):
            if emulator:
                subprocess.run([*adb, 'emu', 'finger', 'touch', '1'], check=True)
                print('[screens] finger', flush=True)
            else:
                print('[screens] >>> touch the fingerprint sensor on the phone now <<<', flush=True)
            continue
        shade = SHADE.search(line)
        if shade:
            command = 'expand-notifications' if shade.group(1) == 'expand' else 'collapse'
            subprocess.run([*adb, 'shell', 'cmd', 'statusbar', command], check=True)
            print(f'[screens] shade {shade.group(1)}', flush=True)
            continue
        keys = KEYS.search(line)
        if keys:
            subprocess.run([*adb, 'shell', 'input', 'text', keys.group(1)], check=True)
            print('[screens] typed', flush=True)
            continue
        host = HOST_SHOT.search(line)
        if host:
            if out is not None:
                target = (out / f'{host.group(1)}.png').resolve()
                if emulator:
                    subprocess.run([*adb, 'emu', 'screenrecord', 'screenshot', str(target)], check=True)
                else:
                    # 真机上只能在设备里截：系统的指纹框、开着截屏保护的页面截出来是黑的
                    shot = subprocess.run([*adb, 'exec-out', 'screencap', '-p'], capture_output=True, check=True)
                    target.write_bytes(shot.stdout)
                taken += 1
                print(f'[screens] saved {target.name} (host)', flush=True)
            continue
        match = SHOT.search(line)
        if match is None or out is None:
            continue
        target = (out / f'{match.group(1)}.png').resolve()
        if emulator and not args.screencap:
            # 从电脑上截：私密页面开着截屏保护，设备里截的是黑的
            subprocess.run([*adb, 'emu', 'screenrecord', 'screenshot', str(target)], check=True)
        else:
            target.write_bytes(subprocess.run([*adb, 'exec-out', 'screencap', '-p'], capture_output=True, check=True).stdout)
        taken += 1
        print(f'[screens] saved {match.group(1)}.png', flush=True)
    code = process.wait()
    # 测试期间系统截屏存下的图（可能有笔记的内容）删掉
    for file in sorted(list_screenshots(adb) - screenshots_before):
        shell(adb, 'rm', '-f', file)
        print(f'[screens] removed {file}', flush=True)
    if args.port:
        # 无论测试怎么结束，都把转发恢复
        forward = f'tcp:{args.port}'
        subprocess.run([*adb, 'reverse', forward, forward], check=False)
    print(f'[screens] {taken} screenshot(s) in {out}, test exit code {code}', flush=True)
    return code


if __name__ == '__main__':
    sys.exit(main())
