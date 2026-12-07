#!/bin/bash
# 旅伴 macOS：在这台 Apple Silicon 笔记本上构建并打开 CoTrip.app。
# 走 Xcode 的「Mac (Designed for iPad)」：同一套 iOS 壳、同一个 CoTrip.app。
# 不启用 Mac Catalyst——Capacitor 的状态栏 swizzle 在 Catalyst 二进制里会在启动时崩。
# 依赖：Xcode、CocoaPods。产物：dist/CoTrip.app
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "build:macos 需要在 macOS 上运行（当前 $(uname -s)）" >&2
  exit 1
fi
if [ "$(uname -m)" != "arm64" ]; then
  echo "Designed for iPad 只能在 Apple Silicon Mac 上跑（当前 $(uname -m)）" >&2
  exit 1
fi
command -v xcodebuild >/dev/null || { echo "需要安装 Xcode（xcodebuild 不在 PATH）" >&2; exit 1; }
command -v pod >/dev/null || { echo "需要安装 CocoaPods 后再跑（brew install cocoapods）" >&2; exit 1; }

node scripts/build-web.mjs
npx cap sync ios

cd "$ROOT/ios/App"
SIGN_ARGS=()
if [ -n "${DEVELOPMENT_TEAM:-}" ]; then
  SIGN_ARGS+=(DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM")
else
  # 没指定开发团队时用本机 ad-hoc，避免 Automatic 因缺 Team 直接失败。
  SIGN_ARGS+=(CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES)
fi

xcodebuild -workspace App.xcworkspace -scheme App -configuration Debug \
  -destination 'platform=macOS,arch=arm64,variant=Designed for iPad' \
  -derivedDataPath build \
  "${SIGN_ARGS[@]}" \
  build

newest=0
APP_SRC=""
while IFS= read -r p; do
  [ -n "$p" ] || continue
  m=$(stat -f '%m' "$p")
  if [ "$m" -gt "$newest" ]; then
    newest=$m
    APP_SRC=$p
  fi
done < <(find build/Build/Products -type d -name 'CoTrip.app')

if [ -z "$APP_SRC" ]; then
  echo "构建结束但没有 CoTrip.app" >&2
  exit 1
fi

mkdir -p "$ROOT/dist"
rm -rf "$ROOT/dist/CoTrip.app"
cp -R "$APP_SRC" "$ROOT/dist/CoTrip.app"
echo "CoTrip.app 就绪: $ROOT/dist/CoTrip.app"
if [ -z "${CI:-}" ]; then
  open "$ROOT/dist/CoTrip.app"
fi
