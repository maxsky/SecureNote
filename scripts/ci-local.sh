#!/usr/bin/env bash
# 在本机照 .github/workflows/ 里各工作流的步骤跑一遍（docs/17-testing.md 第 9 节）。
# CI 的额度用完、或者想少用 CI 的时候，用它代替 CI 做推送 release 之前的检查。
#
# 用法（在仓库里任意目录都行）：
#   bash scripts/ci-local.sh                     跑 server web site docs mobile joint
#   bash scripts/ci-local.sh server web          只跑列出的几个
#   bash scripts/ci-local.sh all                 上面六个，再加 e2e 和 audit
#   bash scripts/ci-local.sh --install web       先 yarn install --immutable（和 CI 一样），再跑
#   bash scripts/ci-local.sh desktop             桌面版（macOS，要 rustup、cargo-deny、Xcode），没有对应的工作流
# 可选的名字：server web site docs mobile joint e2e audit desktop。
#
# 每步打印一行 PASS / FAIL，完整输出在 $CI_LOG_DIR（默认 ${TMPDIR:-/tmp}/securenote-ci）里，一步一个文件；
# 有一步失败也接着跑完，最后退出码非零。
#
# 和 CI 不同的地方：
# - 不生成 .dev.vars：joint、e2e 用仓库根目录已有的（本机的认领密钥），没有就失败。脚本只检查文件在不在，不读内容。
# - e2e 两个视口在本机一起跑（yarn e2e --skip-build，用这一次 build-web 的产物），CI 拆成两台机器各跑一个、各自构建。
# - mobile、joint 要 Flutter：PATH 里的 flutter，或者 FLUTTER_BIN 指向 SDK 的 bin 目录，
#   或者 fvm 装的、版本和 mobile.yml 的 FLUTTER_VERSION 一致（~/fvm/versions/<版本>/bin，或者正好是这个版本的 stable）。构建 APK 要 JAVA_HOME 指向 JDK 21。
# - mobile 构建完 APK 后停掉 Gradle 的守护进程。
# - audit 的 Rust 一步先从 pub 的缓存取 OTPWard 的 Cargo.lock（跑过 flutter pub get 就有），取不到再从 GitHub 取。

set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd)
LOG_DIR=${CI_LOG_DIR:-${TMPDIR:-/tmp}/securenote-ci}
JOINT_PORT=${CI_JOINT_PORT:-8791}
mkdir -p "$LOG_DIR"
cd "$ROOT" || exit 1

FAILED=""
PASSED=0
DONE_STEPS=" "

# step <名字> <目录> <命令…>：在目录里跑命令，输出写进日志，打印一行结果
step() {
    local name=$1 dir=$2
    shift 2
    local log="$LOG_DIR/$name.log"
    local start=$SECONDS
    if (cd "$dir" && "$@") > "$log" 2>&1; then
        echo "[ci-local] PASS $name ($((SECONDS - start))s)"
        PASSED=$((PASSED + 1))
    else
        echo "[ci-local] FAIL $name ($((SECONDS - start))s), log: $log"
        tail -15 "$log" | sed 's/^/    /'
        FAILED="$FAILED $name"
    fi
}

# once <名字> <目录> <命令…>：几个工作流都有的步骤（格式检查、构建网页）这一次只跑一遍
once() {
    case "$DONE_STEPS" in
        *" $1 "*) echo "[ci-local] SKIP $1 (already ran)" ;;
        *)
            DONE_STEPS="$DONE_STEPS$1 "
            step "$@"
            ;;
    esac
}

# 找 Flutter，把它的 bin 目录放进 PATH（dart 也在里面）
find_flutter() {
    if [ -n "${FLUTTER_BIN:-}" ]; then
        PATH="$FLUTTER_BIN:$PATH"
    elif ! command -v flutter > /dev/null 2>&1; then
        local version
        version=$(sed -n 's/^  FLUTTER_VERSION: *//p' .github/workflows/mobile.yml)
        if [ -x "$HOME/fvm/versions/$version/bin/flutter" ]; then
            PATH="$HOME/fvm/versions/$version/bin:$PATH"
        elif grep -q "\"frameworkVersion\": \"$version\"" "$HOME/fvm/versions/stable/bin/cache/flutter.version.json" 2> /dev/null; then
            PATH="$HOME/fvm/versions/stable/bin:$PATH"
        fi
    fi
    if ! command -v flutter > /dev/null 2>&1; then
        echo "[ci-local] FAIL flutter-not-found: put flutter in PATH or set FLUTTER_BIN"
        FAILED="$FAILED flutter-not-found"
        return 1
    fi
    export PATH
}

need_dev_vars() {
    if [ ! -f "$ROOT/.dev.vars" ]; then
        echo "[ci-local] FAIL $1: .dev.vars not found in the repo root (the local instance needs it)"
        FAILED="$FAILED $1"
        return 1
    fi
}

# 和 server.yml 的步骤一样
run_server() {
    once format "$ROOT" yarn format:check
    step server-typecheck "$ROOT" yarn workspace @securenote/server run typecheck
    step server-test "$ROOT" yarn workspace @securenote/server run test
    step contract "$ROOT" yarn contract:check
    step scripts-test "$ROOT" yarn test:scripts
    step server-audit "$ROOT" yarn workspaces foreach --all --include . --include apps/server npm audit --recursive --severity high
}

# 和 web.yml 的步骤一样
run_web() {
    once format "$ROOT" yarn format:check
    step web-lint "$ROOT" yarn workspace @securenote/web run lint
    step web-typecheck "$ROOT" yarn workspaces foreach --all --include apps/web --include 'packages/*' run typecheck
    step web-test "$ROOT" yarn workspaces foreach --all --include apps/web --include 'packages/*' run test
    once build-web "$ROOT" yarn build:web
    step web-audit "$ROOT" yarn workspaces foreach --all --include apps/web --include 'packages/*' npm audit --recursive --severity high
}

# 和 site.yml 的步骤一样
run_site() {
    once format "$ROOT" yarn format:check
    step site-lint "$ROOT" yarn workspace @securenote/site run lint
    step site-typecheck "$ROOT" yarn workspace @securenote/site run typecheck
    step site-build "$ROOT" yarn build:site
    step site-audit "$ROOT" yarn workspace @securenote/site npm audit --recursive --severity high
}

# 和 docs.yml 的步骤一样
run_docs() {
    step docs-lint "$ROOT" node scripts/lint-docs.mjs
}

# 和 mobile.yml 的步骤一样
run_mobile() {
    find_flutter || return
    local app="$ROOT/apps/mobile"
    step mobile-editor "$ROOT" yarn build:mobile-editor
    once pub-get "$app" flutter pub get --enforce-lockfile
    step dart-format "$app" dart format --output=none --set-exit-if-changed .
    step generated-code "$app" bash -c 'tool/generate.sh && if [ -n "$(git status --porcelain -- .)" ]; then git status --short -- .; echo "generated code differs: run tool/generate.sh and commit the changes"; exit 1; fi'
    step flutter-analyze "$app" flutter analyze
    step flutter-test "$app" flutter test
    step sn-crypto-test "$app/packages/sn_crypto" dart test
    step sn-api-test "$app/packages/sn_api" dart test
    step sn-store-test "$app/packages/sn_store" dart test
    step debug-apk "$app" flutter build apk --debug
    # Kotlin 的单元测试（sn_device 的密钥证明核对，M13 阶段 1）：在构建 APK 之后跑，Gradle 的工程已经配好
    step kotlin-tests "$app/android" ./gradlew -q :sn_device:testDebugUnitTest
    # 用完就停掉 Gradle 的守护进程，不让它在后台占着内存
    if [ -x "$app/android/gradlew" ]; then
        (cd "$app/android" && ./gradlew --stop > /dev/null 2>&1)
    fi
}

# 和 joint.yml 的步骤一样：构建网页，起开着附件的本地实例，跑联合测试和对真实实例的同步测试
run_joint() {
    find_flutter || return
    need_dev_vars joint || return
    once build-web "$ROOT" yarn build:web
    once pub-get "$ROOT/apps/mobile" flutter pub get --enforce-lockfile
    # 桌面版和 App 比对用的程序：本机有 Rust 才编译，没有时那几条用例跳过
    local dump="" desktop="$ROOT/apps/desktop"
    if [ "$(uname)" = Darwin ] && command -v cargo > /dev/null 2>&1; then
        step desktop-dump "$desktop" cargo build --locked --release -p securenote-core --features testing --example sync_dump
        dump="$desktop/target/release/examples/sync_dump"
    fi
    local log="$LOG_DIR/joint-instance.log"
    # 几个测试文件各自登录：放宽这个实例的登录限流，免得一分钟内超过 5 次时干等一分钟（和 joint.yml 一样）
    node --import tsx apps/mobile/tool/test-instance.ts --port "$JOINT_PORT" --attachments --auth-limit 100 > "$log" 2>&1 &
    local pid=$! ready=""
    for _ in $(seq 1 120); do
        if grep -q READY "$log"; then
            ready=1
            break
        fi
        if ! kill -0 "$pid" 2> /dev/null; then break; fi
        sleep 1
    done
    if [ -z "$ready" ]; then
        echo "[ci-local] FAIL joint-instance: the local instance did not start, log: $log"
        tail -15 "$log" | sed 's/^/    /'
        FAILED="$FAILED joint-instance"
        kill -TERM "$pid" 2> /dev/null
        wait "$pid" 2> /dev/null
        return
    fi
    step joint "$ROOT/apps/mobile/packages/sn_store" \
        env SN_BASE_URL="http://localhost:$JOINT_PORT" SN_JOINT_SEEDS=1-5 ${dump:+"SN_DESKTOP_DUMP=$dump"} dart test --concurrency=1 test/joint test/real_instance_test.dart
    # test-instance.ts 收到 SIGTERM 后自己停掉实例、删掉临时数据
    kill -TERM "$pid" 2> /dev/null
    wait "$pid" 2> /dev/null
}

# 桌面版（docs/25-desktop-client.md 第 6 节）
run_desktop() {
    local desktop="$ROOT/apps/desktop"
    step desktop-format "$desktop" cargo fmt --all --check
    step desktop-lint "$desktop" cargo clippy --locked --all-targets --features securenote-core/testing -- -D warnings
    step desktop-test "$desktop" cargo test --locked --features securenote-core/testing
    step desktop-deny "$desktop" cargo deny check
    step desktop-swift-format "$desktop/macos" swift format lint --strict --recursive Sources Tests Package.swift
    step desktop-app "$desktop/macos" bash build.sh
    step desktop-swift-test "$desktop/macos" swift test
}

# 和 e2e.yml 的步骤一样（两个视口一起跑）。网页的构建和 web、joint 共用一次（e2e.yml 里是 yarn e2e 自己构建）
run_e2e() {
    need_dev_vars e2e || return
    step editor-e2e "$ROOT" yarn workspace @securenote/editor run e2e
    once build-web "$ROOT" yarn build:web
    case " $FAILED " in
        *" build-web "*) echo "[ci-local] SKIP e2e (build-web failed)" ;;
        *) step e2e "$ROOT" yarn e2e --skip-build ;;
    esac
}

# 和 audit.yml 的步骤一样
run_audit() {
    step audit-root "$ROOT" yarn workspaces foreach --all --include . --include apps/server npm audit --recursive --severity high
    step audit-web "$ROOT" yarn workspaces foreach --all --include apps/web --include 'packages/*' npm audit --recursive --severity high
    step audit-site "$ROOT" yarn workspace @securenote/site npm audit --recursive --severity high
    step audit-pub "$ROOT" node scripts/deps/pub-advisories.mjs apps/mobile/pubspec.lock
    step audit-maven "$ROOT" node scripts/deps/maven-advisories.mjs apps/mobile/android/release-dependencies.txt
    step audit-rust "$ROOT" node scripts/deps/cargo-advisories.mjs --lock apps/mobile/pubspec.lock
}

INSTALL=""
SELECTED=""
for arg in "$@"; do
    case "$arg" in
        --install) INSTALL=1 ;;
        all) SELECTED="$SELECTED server web site docs mobile joint e2e audit" ;;
        server | web | site | docs | mobile | joint | e2e | audit | desktop) SELECTED="$SELECTED $arg" ;;
        -h | --help)
            sed -n '2,20p' "$0"
            exit 0
            ;;
        *)
            echo "[ci-local] unknown argument: $arg (expected: server web site docs mobile joint e2e audit desktop all --install)"
            exit 2
            ;;
    esac
done
[ -z "$SELECTED" ] && SELECTED="server web site docs mobile joint"

echo "[ci-local] workflows:$SELECTED, logs in $LOG_DIR"
TOTAL_START=$SECONDS
if [ -n "$INSTALL" ]; then
    step install "$ROOT" yarn install --immutable
fi
for wf in $SELECTED; do
    case " $DONE_STEPS " in
        *" wf:$wf "*) continue ;;
    esac
    DONE_STEPS="$DONE_STEPS""wf:$wf "
    echo "[ci-local] == $wf"
    "run_$wf"
done

echo "[ci-local] done in $((SECONDS - TOTAL_START))s: $PASSED passed${FAILED:+, failed:$FAILED}"
[ -z "$FAILED" ]
