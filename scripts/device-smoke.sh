#!/bin/bash
# 旅伴真机冒烟：一键装机 + 启动 + 日志/截图证据采集（M3）
# 前置：手机开启 USB 调试并授权（见 docs/DEVICE_CHECKLIST.md）
# 用法：bash scripts/device-smoke.sh [debug|release]
set -u
cd "$(dirname "$0")/.."
KIND="${1:-debug}"
APK="dist/lvban-debug.apk"
[ "$KIND" = "release" ] && APK="dist/lvban-release.apk"
if [ ! -f "$APK" ]; then
  echo "缺少 $APK —— debug 跑 bash scripts/build-android.sh，release 跑 bash scripts/build-release.sh"
  exit 1
fi
OUT="device-evidence/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$OUT"

echo "==> 1/6 检测设备"
DEV=$(adb devices | awk 'NR==2 && $2=="device"{print $1}')
if [ -z "$DEV" ]; then echo "未检测到已授权设备"; exit 1; fi
echo "设备: $DEV" | tee "$OUT/device.txt"
adb -s "$DEV" shell getprop ro.product.model >> "$OUT/device.txt"
adb -s "$DEV" shell getprop ro.build.version.release >> "$OUT/device.txt"

echo "==> 2/6 装机"
adb -s "$DEV" install -r "$APK" || exit 1

echo "==> 3/6 启动并等待"
adb -s "$DEV" logcat -c
adb -s "$DEV" shell monkey -p com.lvban.companion -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 6

echo "==> 4/6 截图（首页）"
adb -s "$DEV" exec-out screencap -p > "$OUT/home.png"

echo "==> 5/6 抓日志（Capacitor/JS 错误/崩溃）"
adb -s "$DEV" logcat -d > "$OUT/logcat.txt" 2>/dev/null || true
grep -iE 'chromium|capacitor|console|FATAL|AndroidRuntime|bluetoothle|geolocation' "$OUT/logcat.txt" > "$OUT/interesting.txt" || true

echo "==> 6/6 检查前台 Activity"
adb -s "$DEV" shell dumpsys activity activities 2>/dev/null | grep -m1 'mResumedActivity' | tee "$OUT/activity.txt"

echo "证据目录: $OUT"
echo "下一步（手动，见 docs/DEVICE_CHECKLIST.md）：GPS 户外实测 / BLE 心率带 / 相机拍照 / 唠嗑发消息"
