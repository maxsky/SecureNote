# 新旧版本的兼容测试（M12 阶段 3，docs/17-testing.md 第 10 节）：某个版本的实例 × 某个版本的 App，在设备上跑
# integration_test/compat_test.dart，截图放在 build/screens/compat-<App>-<实例>/。
#
#   source /tmp/env.sh   # 或者自己把 flutter、adb 放进 PATH，设好 ANDROID_SERIAL
#   uv run --no-project python3.13 tool/compat.py [--server-ref <版本>] [--app-ref <版本>]
#                                             [--expect works|server-too-old|app-too-old] [--port 8791] [--keep]
#
# - 实例：tool/test-instance.ts 起一个全新的、开着附件的；带 --server-ref 时是那个版本的（它在系统临时目录建那个版本的
#   工作树，装依赖、构建网页，用那个版本自己的迁移和 wrangler）。端口转给设备（adb reverse）。
# - App：不带 --app-ref 时是这份代码；带了就在系统临时目录建那个版本的工作树（git worktree），装依赖、构建编辑器的网页、
#   取 App 的依赖，把这份代码里的 compat_test.dart 拷进去，在那里 flutter test（构建、安装的就是那个版本的调试版）。
#   用的是当前装的 Flutter：那个版本要求的 Flutter 不一样时（它的 .github/workflows/mobile.yml）先提醒。
# - 跑之前卸掉设备上的 App，跑完再卸掉，两个版本的数据互不影响。
# - 「Web」造数据用实例那个版本的 tool/web-actor.ts（tool/screens.py --web-root）。
# - --expect：这一轮应该看到什么（见 compat_test.dart 的开头），默认 works。server-too-old、app-too-old 时另外从实例的日志
#   核对：App 只读了实例信息（GET /api/v1/meta），没有登录、没有写入。
# - --keep：留下两个工作树（实例的和 App 的），下次同一个版本直接用，省掉装依赖、构建的几分钟。
#
# 测试或核对没过时退出码非零。设备是 ANDROID_SERIAL 指定的那台（不设时是 emulator-5554）。
#
# 每次发布前跑 --app-ref <上一个发布的版本> 和 --server-ref <上一个发布的版本>（现在是 v1.1.0），都应该是 works
# （docs/16-deployment.md 第 6.3 节）。仓库历史从 1.1.0 开始（D56），没有低于最低版本的旧版本，
# server-too-old、app-too-old 要等以后的版本提高最低版本时再用。
import argparse
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

MOBILE = Path(__file__).resolve().parent.parent
REPO = MOBILE.parent.parent
PACKAGE = 'cc.maxsky.securenote'
TEST = 'integration_test/compat_test.dart'
# App 的工作树准备好（依赖装好、编辑器构建完）的标记
READY_MARK = '.securenote-app-ready'
# 实例日志里的一次请求，例如 `[wrangler:info] GET /api/v1/meta 200 OK (12ms)`
REQUEST = re.compile(r'\b(GET|POST|PUT|PATCH|DELETE) (/api/\S*)')


def log(message: str) -> None:
    print(f'[compat] {message}', flush=True)


def git(*args: str) -> str:
    return subprocess.run(['git', *args], cwd=REPO, capture_output=True, text=True, check=True).stdout.strip()


def clean_env() -> dict[str, str]:
    """去掉外层 yarn 设置的变量，免得在工作树里运行 yarn 时认错项目"""
    return {
        key: value
        for key, value in os.environ.items()
        if not key.lower().startswith('npm_') and key not in ('PROJECT_CWD', 'INIT_CWD', 'BERRY_BIN_FOLDER')
    }


def run(command: list[str], cwd: Path) -> None:
    log(f'{" ".join(command)}  (in {cwd})')
    subprocess.run(command, cwd=cwd, env=clean_env(), check=True)


def remove_worktree(root: Path) -> None:
    if not root.exists():
        return
    subprocess.run(['git', 'worktree', 'remove', '--force', str(root)], cwd=REPO, capture_output=True, check=False)
    shutil.rmtree(root, ignore_errors=True)
    subprocess.run(['git', 'worktree', 'prune'], cwd=REPO, capture_output=True, check=False)


def flutter_version_of(root: Path) -> str | None:
    workflow = root / '.github/workflows/mobile.yml'
    if not workflow.exists():
        return None
    match = re.search(r'FLUTTER_VERSION:\s*(\S+)', workflow.read_text())
    return match.group(1) if match else None


def prepare_app(ref: str, keep: bool) -> Path:
    """那个版本的 App：工作树、依赖、编辑器的网页（不入库）、App 的依赖"""
    sha = git('rev-parse', f'{ref}^{{commit}}')
    root = Path(tempfile.gettempdir()) / f'securenote-app-{sha[:12]}'
    if keep and (root / READY_MARK).exists():
        log(f'reusing the app of {ref} at {root}')
        return root
    remove_worktree(root)
    log(f'checking out the app of {ref} ({sha[:12]}) into {root}')
    git('worktree', 'add', '--detach', str(root), sha)
    try:
        if not (root / 'apps/mobile/pubspec.yaml').exists():
            raise SystemExit(f'[compat] {ref} has no app (apps/mobile)')
        run(['yarn', 'install', '--immutable'], root)
        run(['yarn', 'build:mobile-editor'], root)
        run(['flutter', 'pub', 'get', '--enforce-lockfile'], root / 'apps/mobile')
    except BaseException:
        remove_worktree(root)
        raise
    (root / READY_MARK).write_text(f'{sha}\n')
    return root


def start_instance(port: int, server_ref: str | None, keep: bool) -> tuple[subprocess.Popen[str], Path, Path | None]:
    """起实例，等它认领好。返回进程、实例那份代码的目录、实例的日志文件"""
    command = ['node', '--import', 'tsx', 'apps/mobile/tool/test-instance.ts', '--port', str(port), '--attachments']
    if server_ref:
        command += ['--ref', server_ref] + (['--keep-ref'] if keep else [])
    process = subprocess.Popen(
        command,
        cwd=REPO,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    )
    assert process.stdout is not None
    code_root = REPO
    log_file: Path | None = None
    for line in process.stdout:
        print(line, end='', flush=True)
        code = re.search(r'\[test-instance\] code: (.+)$', line.rstrip())
        if code:
            code_root = Path(code.group(1))
        logged = re.search(r'\(log: (.+)\)$', line.rstrip())
        if logged:
            log_file = Path(logged.group(1))
        if 'READY' in line:
            # 之后的输出照样读走（不然管道满了会卡住实例），只打印出来
            threading.Thread(target=lambda: [print(rest, end='', flush=True) for rest in process.stdout], daemon=True).start()
            return process, code_root, log_file
    process.wait()
    raise SystemExit('[compat] the test instance did not start')


def stop_instance(process: subprocess.Popen[str]) -> None:
    # 和按 Ctrl+C 一样：停掉 wrangler，删掉临时数据（和没带 --keep 时的工作树）
    os.killpg(process.pid, signal.SIGINT)
    try:
        process.wait(timeout=120)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)


def check_requests(log_file: Path | None, offset: int) -> list[str]:
    """测试期间 App 对实例发的请求：只能是 GET /api/v1/meta。返回发现的问题"""
    if log_file is None or not log_file.exists():
        return ['no instance log to check the requests']
    with log_file.open('rb') as handle:
        handle.seek(offset)
        text = handle.read().decode('utf-8', errors='replace')
    requests = [f'{method} {path.split("?")[0]}' for method, path in REQUEST.findall(text)]
    log(f'requests from the app: {sorted(set(requests))}')
    if 'GET /api/v1/meta' not in requests:
        return ['the app never read /api/v1/meta (or the log format changed)']
    return [f'unexpected request: {request}' for request in sorted(set(requests)) if request != 'GET /api/v1/meta']


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--server-ref', help='run the instance of this version (tag or commit); default: this checkout')
    parser.add_argument('--app-ref', help='run the app of this version (tag or commit); default: this checkout')
    parser.add_argument('--expect', choices=['works', 'server-too-old', 'app-too-old'], default='works')
    parser.add_argument('--port', type=int, default=8791, help='port of the local test instance')
    parser.add_argument('--keep', action='store_true', help='keep the worktrees for the next run')
    args = parser.parse_args()
    device = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
    adb = ['adb', '-s', device]
    forward = f'tcp:{args.port}'
    label = f'compat-app-{args.app_ref or "current"}-server-{args.server_ref or "current"}'
    out = MOBILE / 'build/screens' / label
    # 上次留下的「Web」会话对新实例无效，上次的二级密码也作废
    for name in (f'securenote-web-actor-{args.port}.json', f'securenote-web-actor-{args.port}-vault.json'):
        (Path(tempfile.gettempdir()) / name).unlink(missing_ok=True)

    app_root = prepare_app(args.app_ref, args.keep) if args.app_ref else REPO
    try:
        wanted = flutter_version_of(app_root)
        installed = subprocess.run(['flutter', '--version'], capture_output=True, text=True, check=False).stdout
        if wanted and f'Flutter {wanted} ' not in installed:
            log(f'warning: {args.app_ref} is built with Flutter {wanted}; the installed one is {installed.splitlines()[0]}')
        if app_root != REPO:
            shutil.copy(MOBILE / TEST, app_root / 'apps/mobile' / TEST)
        instance, code_root, log_file = start_instance(args.port, args.server_ref, args.keep)
        try:
            subprocess.run([*adb, 'reverse', forward, forward], check=True)
            subprocess.run([*adb, 'uninstall', PACKAGE], capture_output=True, check=False)
            offset = log_file.stat().st_size if log_file and log_file.exists() else 0
            test = subprocess.run(
                [
                    sys.executable,
                    str(MOBILE / 'tool/screens.py'),
                    '--port',
                    str(args.port),
                    '--out',
                    str(out),
                    '--web-root',
                    str(code_root),
                    '--',
                    'flutter',
                    'test',
                    TEST,
                    '-d',
                    device,
                    f'--dart-define=SN_BASE_URL=http://localhost:{args.port}',
                    f'--dart-define=SN_COMPAT_EXPECT={args.expect}',
                ],
                cwd=app_root / 'apps/mobile',
                check=False,
            )
            if test.returncode != 0:
                log('the compat test failed')
                return test.returncode
            if args.expect != 'works':
                problems = check_requests(log_file, offset)
                for problem in problems:
                    log(f'FAIL {problem}')
                if problems:
                    return 1
            log(f'passed: app {args.app_ref or "current"} x instance {args.server_ref or "current"}: {args.expect}; '
                f'screenshots in {out}')
            return 0
        finally:
            subprocess.run([*adb, 'uninstall', PACKAGE], capture_output=True, check=False)
            subprocess.run([*adb, 'reverse', '--remove', forward], capture_output=True, check=False)
            stop_instance(instance)
    finally:
        if app_root != REPO and not args.keep:
            remove_worktree(app_root)
            if app_root.exists():
                log(f'warning: worktree not removed: {app_root}')


if __name__ == '__main__':
    sys.exit(main())
