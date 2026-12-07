#!/bin/bash
# 本地 Release 构建：从 macOS Keychain 取签名密码（不落盘），产物 dist/lvban-release.apk
# 用法：bash scripts/build-release.sh
set -euo pipefail
cd "$(dirname "$0")/.."

SIGN_MODE="release"   # release：正式签名；debug：Keychain 取不到密码时回退 debug 签名

echo "==> 构建 web 资产"
node scripts/build-web.mjs
npx cap sync android

echo "==> 从 Keychain 取签名密码"
# security 条目缺失时退出码 44 且无输出：捕获失败而非让 set -e 中止，回退 debug 签名。
PW="$(security find-generic-password -a skat -s lvban-release-keystore -w 2>/dev/null)" || true
if [ -z "$PW" ]; then
  echo "未找到 Keychain 条目 lvban-release-keystore，回退 debug 签名（可安装，非正式签名）"
  SIGN_MODE="debug"
else
  echo "已从 Keychain 读取签名密码 [REDACTED]"
  export LVBAN_KEYSTORE_PATH="$HOME/.android/lvban-release.keystore"
  export LVBAN_KEYSTORE_PASSWORD="$PW"
  export LVBAN_KEY_ALIAS="lvban"
  export LVBAN_KEY_PASSWORD="$PW"
fi

echo "==> gradlew assembleRelease"
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH="$JAVA_HOME/bin:$PATH"
cd android && ./gradlew assembleRelease -q && cd ..

mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk dist/lvban-release.apk

echo "==> 验证签名"
BT=/opt/homebrew/share/android-commandlinetools/build-tools/34.0.0
if [ ! -x "$BT/apksigner" ]; then BT=$(ls -d /opt/homebrew/share/android-commandlinetools/build-tools/* | sort -V | tail -1); fi
# 追加到 PATH 末尾：正常时命中 build-tools 的 apksigner；测试时 PATH 前置桩可覆盖。
export PATH="$PATH:$BT"

# 不再用 `| head` 掩盖 apksigner 退出码：校验失败必须非零退出。
CERT_OUT="$(apksigner verify --print-certs dist/lvban-release.apk)" || {
  echo "错误：apksigner verify 失败，签名校验未通过" >&2
  exit 1
}

if [ "$SIGN_MODE" = "release" ]; then
  if ! grep -q 'CN=LvBan' <<< "$CERT_OUT"; then
    echo "错误：签名证书不含 CN=LvBan，拒绝当作 release 产物" >&2
    exit 1
  fi
  echo "签名校验通过：release 正式签名（证书 CN=LvBan）"
else
  echo "签名校验通过：DEBUG 签名（非正式签名，可安装、不可发布）"
fi
printf '%s\n' "$CERT_OUT"
ls -la dist/lvban-release.apk
