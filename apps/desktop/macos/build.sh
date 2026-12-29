#!/usr/bin/env bash
# 构建 macOS 的桌面版：Rust 核心 → Swift 绑定 → 界面 → build/SecureNote.app，签名。
#
#   bash apps/desktop/macos/build.sh               发布构建
#   bash apps/desktop/macos/build.sh --dev         发布构建加上量内存、截图用的入口（Sources/App/Dev），放在 build/dev/
#   bash apps/desktop/macos/build.sh --bindings    只编核心、生成绑定（之后可以 swift build、swift test）
#
# 签名用钥匙串里叫 $SN_SIGN_IDENTITY 的证书（默认 SecureNote Dev，自签的就行）；没有时临时签名，
# 每次构建签名都不一样，钥匙串会重新问。
set -euo pipefail

MACOS=$(cd "$(dirname "$0")" && pwd)
DESKTOP=$(dirname "$MACOS")
MODE=${1:-release}

# 和 Package.swift、Info.plist 里的最低系统版本一致
export MACOSX_DEPLOYMENT_TARGET=14.0
# 编译出来的程序里不留本机的路径（出错信息里带着源文件的位置）
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$DESKTOP=/desktop"
cd "$DESKTOP"
cargo build --locked --release -p securenote-ffi
rm -rf "$MACOS/Generated.new"
cargo run --locked --quiet --features securenote-ffi/bindgen --bin uniffi-bindgen -- \
    generate --language swift --no-format --out-dir "$MACOS/Generated.new" target/release/libsecurenote_ffi.a
cd "$MACOS"
mkdir -p Generated/Core Generated/CoreFFI
# 内容没变就不动文件，免得每次都重编
install_if_changed() { cmp -s "$1" "$2" || cp "$1" "$2"; }
install_if_changed Generated.new/securenote_ffi.swift Generated/Core/securenote_ffi.swift
install_if_changed Generated.new/securenote_ffiFFI.h Generated/CoreFFI/securenote_ffiFFI.h
install_if_changed Generated.new/securenote_ffiFFI.modulemap Generated/CoreFFI/module.modulemap
rm -rf Generated.new
# 编辑器包的代码：正文的解析打成一个脚本，画图表和公式的打成一个页面
export VITE_CONFIG_NATIVE_IGNORE_WARNING=true
(cd "$DESKTOP/../.." && yarn workspace @securenote/editor run reader:build --logLevel warn)
(cd "$DESKTOP/../.." && yarn workspace @securenote/editor run drawing:build --logLevel warn)
[ "$MODE" = --bindings ] && exit 0

OUT=build
SCRATCH=.build
if [ "$MODE" = --dev ]; then
    export SN_DEV_BUILD=1
    OUT=build/dev
    SCRATCH=.build/dev
fi
swift build -c release --scratch-path "$SCRATCH"
BIN=$(swift build -c release --scratch-path "$SCRATCH" --show-bin-path)

APP=$OUT/SecureNote.app
HELPER=$APP/Contents/Helpers/HumanCheck.app
DRAWING=$APP/Contents/Helpers/Drawing.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$HELPER/Contents/MacOS" \
    "$DRAWING/Contents/MacOS" "$DRAWING/Contents/Resources"
cp "$BIN/SecureNote" "$APP/Contents/MacOS/"
cp "$BIN/HumanCheck" "$HELPER/Contents/MacOS/"
cp "$BIN/Drawing" "$DRAWING/Contents/MacOS/"
strip -x "$APP/Contents/MacOS/SecureNote" "$HELPER/Contents/MacOS/HumanCheck" "$DRAWING/Contents/MacOS/Drawing"
cp Bundle/Info.plist "$APP/Contents/Info.plist"
cp Bundle/HumanCheck-Info.plist "$HELPER/Contents/Info.plist"
cp Bundle/Drawing-Info.plist "$DRAWING/Contents/Info.plist"
cp -R Generated/Drawing "$DRAWING/Contents/Resources/page"
cp Bundle/AppIcon.icns Generated/Reader/reader.js "$APP/Contents/Resources/"
cp -R "$DESKTOP/../../packages/shared/brand/items" "$APP/Contents/Resources/items"
# 公式的字体有十几套，只用一套
MATH=SwiftMath_SwiftMath.bundle
FONTS=$(find "$BIN/$MATH" -name mathFonts.bundle -type d)
TARGET="$APP/Contents/Resources/$MATH${FONTS#"$BIN/$MATH"}"
mkdir -p "$TARGET"
cp "$FONTS/latinmodern-math.otf" "$FONTS/latinmodern-math.plist" "$FONTS/GUST-FONT-LICENSE.txt" "$TARGET/"
[ -f "$BIN/$MATH/Contents/Info.plist" ] && cp "$BIN/$MATH/Contents/Info.plist" "$APP/Contents/Resources/$MATH/Contents/"

IDENTITY=${SN_SIGN_IDENTITY:-SecureNote Dev}
if ! security find-identity -p codesigning | grep -qF "\"$IDENTITY\""; then
    echo "[build] no certificate named \"$IDENTITY\", signing ad hoc"
    IDENTITY=-
fi
codesign --force --options runtime --sign "$IDENTITY" "$HELPER"
codesign --force --options runtime --sign "$IDENTITY" "$DRAWING"
codesign --force --options runtime --sign "$IDENTITY" "$APP"
codesign --verify --strict --deep "$APP"
echo "[build] $MACOS/$APP ($(du -sh "$APP" | cut -f1 | tr -d ' '))"
