#!/usr/bin/env bash
# 重新生成入库的代码：接口客户端（swagger_parser）、界面语言（gen-l10n）、Riverpod（build_runner）、
# 本地库的表（packages/sn_store 里的 drift，build_runner），最后统一格式化。
# 改了契约（packages/api-contract/openapi.json）、arb 文件、带 @riverpod 的代码、drift 的表之后运行；
# CI 也运行一遍，再和入库的比较（.github/workflows/mobile.yml）。
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[generate] API client"
(cd packages/sn_api && rm -rf lib/generated && dart run swagger_parser >/dev/null)
echo "[generate] localizations"
flutter gen-l10n >/dev/null
echo "[generate] build_runner"
dart run build_runner build --delete-conflicting-outputs 2>&1 | tail -1
# 工作区里 build_runner 只生成所在的那个包，本地库的包另外跑一次
echo "[generate] build_runner (sn_store)"
(cd packages/sn_store && dart run build_runner build --delete-conflicting-outputs 2>&1 | tail -1)
# 生成器各有各的行宽，统一按 analysis_options.yaml 里的设置格式化
dart format . >/dev/null
echo "[generate] done"
