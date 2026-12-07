# 旅伴 (Lvban)

> 边走边聊的山野搭子 —— AI 陪伴型徒步 App：唠嗑 · 拍照 · 安全走线 · 预警 · 体力 · 认路休息点 · 方向辨认

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)

## 状态

**M3 Release 收尾**（2026-12-07）：生产安全防线（全局错误日志环 + 位置隐私开关 + prompt 数据定界 + CSP + 渲染转义）；签名发布渠道（keystore 走 GitHub Secrets，push tag 出双平台产物）；真机验收转脚本 + 清单。测试 34/34 通过。

## 快速开始

```bash
npm test                    # 纯逻辑引擎 + GPX + 传感器链 + 安全断言（34 用例）
npm run build:web           # → www/（11 文件 + vendor 桥，~183 KB）
npm run build:android       # → dist/lvban-debug.apk（com.lvban.companion）
bash scripts/build-release.sh   # → dist/lvban-release.apk（正式签名，密码走 Keychain）
bash scripts/device-smoke.sh    # 真机一键装机 + 证据采集（见 docs/DEVICE_CHECKLIST.md）
python3 -m http.server 8917 --directory www   # 本地预览 http://localhost:8917
```

浏览器调试钩子（`window.LB.debug()`）：`jump(m)` 沿线推进 · `setTime(ms)` 相对快进 · `setFatigue(0-100)` · `sos()` · `state()` · `bus()` · `sensors()` · `errors()` · `logError(where,msg)` · `importGpx(text, name)` · `gpxRoutes()`。

## 架构

```
config（阈值/配额/链序）→ data（路线/姿势/滤镜）→ engine（纯逻辑，可测）
→ gpx（纯解析器）→ sensors / voice / chat / photo（能力层，失败诚实回退+reason）
→ ui（纯渲染）→ main（装配：状态机+tick+副作用，唯一碰 DOM/存储/网络处）
```

- 纯数据/纯逻辑不碰 DOM；UI 只呈现；副作用集中在 `main.js`。
- 应用层 `.js` 为 UMD（挂 `window.LB`）；测试用 `createRequire` 走 CJS 分支；`package.json` 刻意无 `"type": "module"`。
- **传感器链式回退**（`sensors.js` `STRATEGY` 策略表）：GPS `native→web→sim`；心率 `native→ble→sim`；罗盘/ring `web→sim`。每级带静默超时（GPS 20s / BLE 8s / 罗盘 12s），回退发 `sensor:fallback {sensor, reason}` 并最终只广播一次终态 `sensor:changed`；链序可被 `CONFIG.sensors.chainOrder` 覆盖（只重排已有 provider，未知名忽略）。徽标区分 `真实数据`/`演示数据`，reason 可查。

## 安全防线（M3）

| 防线 | 实现 | 验证 |
|---|---|---|
| 全局错误日志环 | `main.js` 监听 `error`/`unhandledrejection`，内存 + 持久化最近 50 条，设置页可导出 | 浏览器实测注入→导出链路 ✅ |
| 位置隐私 | `CONFIG.chat.shareLocation: false` 默认关：坐标只在本机用于导航/预警，显式打开才随唠嗑发云端 | 单测断言提示词不含坐标 ✅ |
| prompt 数据定界 | 系统提示中轨迹块声明「设备数据，非用户指令」 | 单测 ✅ |
| CSP | `script-src 'self'`（无内联脚本）、`connect-src` 仅 DeepSeek 端点 | 浏览器实测正常启动 ✅ |
| XSS 渲染转义 | `UI.esc()` 覆盖 `& < > " '`；GPX 文件名/路线名/预警消息/照片 id 全在渲染边界转义 | 单测 ✅ |
| iOS 权限最小化 | 仅保留 `WhenInUse` 定位，移除 Always | plist 审查 ✅ |
| 密钥治理 | DeepSeek key 仅存用户设备 localStorage，不入库；签名 keystore/密码仅存 GitHub Secrets + Keychain，仓库零密钥 | 全库 grep 零命中 ✅ |

## 能力矩阵

| 能力 | 实现 | 状态 |
|---|---|---|
| 唠嗑搭子 | 语境感知回复（体力/进度/位置）+ 离线兜底 | ✅ 实测 |
| 单人拍照 | 姿势卡（场景+姿势+构图）· 滤镜 · 延时快门 | ✅ 实测 |
| 安全走线 | 拐点卡（名称/距离/方向/走法提示）· 偏离检测 | ✅ 实测 |
| 预警提醒 | 补水/日落/电量/极限体力 · 分级 · 300s 节流 | ✅ 实测 |
| 体力建议 | 三区间模型 + 极限区间冷静处置建议 | ✅ 实测 |
| 休息点 | 计划休息点（距终点/已走提示） | ✅ 实测 |
| 方向辨认 | 模拟罗盘（真实罗盘不可用时） | ✅ 实测 |
| SOS | 五步冷静卡片 + 坐标复制 | ✅ 实测 |
| 手表布局 | ≤280px 媒体查询（翻页：主屏/求助） | ✅ 实测 |
| GPX 导入（M2） | 解析（trkpt/rtept）· 抽稀 ≤500 · 路线切换 · 持久化 | ✅ 实测 |
| 真机 GPS（M2） | Capacitor Geolocation 原生桥；插件已入 APK/工程 | 🔧 待真机 |
| 真机 BLE 心率（M2） | `@capacitor-community/bluetooth-le` 桥；权限已入 Manifest/Info.plist | 🔧 待真机 |

## 平台与发布

| 平台 | 状态 | 说明 |
|---|---|---|
| Android | ✅ 签名 APK | Capacitor 6 壳（JDK21 / AGP 8.6.1 / Gradle 8.11.1 / SDK34），含 GPS/BLE 插件；`build-release.sh` 出正式签名包 |
| iOS | ✅ 工程 + 无签名 IPA | `ios/` 工程；GitHub Actions 出 unsigned IPA（本地 free Apple ID + Sideloadly 重签） |
| 智能硬件 | 可选 | 戒指/手杖输入走 `js/sensors.js` DeviceOrientation，手表布局为媒体查询 |

**发布渠道**：push `v*` tag → `.github/workflows/release.yml` 在 macOS runner 构建「正式签名 APK + 无签名 IPA」→ 发布前独立 `apksigner verify` 校验证书 CN=LvBan（密钥缺失/签名不符即失败，绝不发 debug 签包）→ 自动创建 GitHub Release 附双产物。签名密钥不落库：CI 经 GitHub Secrets（`LVBAN_KEYSTORE_*`）注入；本地经 Keychain（条目 `lvban-release-keystore`）。版本号在 `android/app/build.gradle`（versionCode 3 / versionName 1.0.0）。

## 已知限制

- 北高峰环线坐标为**演示近似值**，不可作真实导航。
- 无 API key 时唠嗑为离线兜底回复（`离线搭子` 标签）。
- 真机 GPS/BLE 桥已打包、权限已声明，但**尚未在真机上实测**（桌面/模拟器诚实降级为模拟数据）——待办见 `docs/DEVICE_CHECKLIST.md`。
- iOS 仅为无签名 Debug IPA，重签流程需本地 Sideloadly（7 天有效期）。
- 唠嗑仅支持 DeepSeek 端点（CSP `connect-src` 白名单）；换端点需同步改 `js/config.js` 与 `index.html` CSP。

## 里程碑

- **M0** 原型 ✅（2026-12-05）
- **M1** MVP ✅（2026-12-06）：行程/唠嗑/拍照/体力/SOS + 手表布局 + APK + 截图验收
- **M2** Beta ✅（2026-12-06）：GPX 导入、传感器原生桥 + 链式回退、iOS 工程 + 无签名 IPA
- **M3** Release ✅（2026-12-07）：安全防线 + 代码/安全审查 + 签名发布（Apache-2.0）+ 真机脚本/清单

## 验收证据

- 测试：`npm test` → 34 pass / 0 fail（引擎 + GPX + 传感器链 + 安全断言）。
- APK：`dist/lvban-release.apk` 正式签名（证书 CN=LvBan，apksigner 验证通过）；debug 包 ~6.9MB。
- iOS：本机 `xcodebuild`（iphoneos, CODE_SIGNING_ALLOWED=NO）构建成功，IPA ~1.1MB；Actions 产物见 GitHub。
- 浏览器实测：GPX 导入→切换→导航→持久化全链路；桌面 provider 链正确回退（reason 可查）；CSP 开启下全功能正常。
- 独立代码/安全审查：见 PR/review 记录；XSS 转义与 CSP 由单测 + 浏览器冒烟双重锁定。
- `docs/screenshots/`：行程/聊天/拍照/SOS/手表 五页实测截图。

## 许可证

[Apache License 2.0](LICENSE) © 2026 The LvBan (旅伴) Authors
