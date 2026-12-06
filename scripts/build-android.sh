#!/bin/bash
# 旅伴 Android 构建：web 产物 → Capacitor assets → gradlew assembleDebug
# 依赖：JDK21（/opt/homebrew/opt/openjdk@21）、SDK（/opt/homebrew/share/android-commandlinetools）
# 产物：android/app/build/outputs/apk/debug/app-debug.apk → dist/lvban-debug.apk
set -e
cd "$(dirname "$0")/.."

node scripts/build-web.mjs
cp www/index.html android/app/src/main/assets/public/index.html
rm -rf android/app/src/main/assets/public/js
cp -R www/js android/app/src/main/assets/public/js
rm -rf android/app/src/main/assets/public/vendor
cp -R www/vendor android/app/src/main/assets/public/vendor

export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH="$JAVA_HOME/bin:$PATH"
(cd android && ./gradlew assembleDebug --no-daemon -q)

mkdir -p dist
cp android/app/build/outputs/apk/debug/app-debug.apk dist/lvban-debug.apk
ls -la dist/lvban-debug.apk
echo "APK 就绪: dist/lvban-debug.apk（com.lvban.companion，旅伴）"
