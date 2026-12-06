# 旅伴 (Lvban)

> 边走边聊的山野搭子 —— AI 陪伴型徒步 App：唠嗑 · 拍照 · 安全走线 · 预警 · 体力 · 认路休息点 · 方向辨认

## 状态

**M2 Beta 完成**（2026-12-06）：GPX 导入实测通过；传感器原生桥 + 链式回退（GPS/罗盘/BLE 心率）落地 Android/iOS 双工程；iOS 无签名 IPA 走 GitHub Actions 出包。测试 31/31 通过。

## 快速开始

```bash
npm test                    # 纯逻辑引擎 + GPX + 传感器链测试（31 用例）
npm run build:web           # → www/（11 文件 + vendor 桥，~178 KB）
npm run build:android       # → dist/lvban-debug.apk（com.lvban.companion）
npx cap sync ios            # iOS 工程同步（web 资产 + 插件注册）
python3 -m http.server 8917 --directory www   # 本地预览 http://localhost:8917
```

浏览器调试钩子（`window.LB.debug()`）：`jump(m)` 沿线推进 · `setTime(ms)` 相对快进 · `setFatigue(0-100)` · `sos()` · `state()` · `bus()` · `sensors()` · `importGpx(text, name)` · `gpxRoutes()`。

## 架构

```
config（阈值/配额/链序）→ data（路线/姿势/滤镜）→ engine（纯逻辑，可测）
→ gpx（纯解析器）→ sensors / voice / chat / photo（能力层，失败诚实回退+reason）
→ ui（纯渲染）→ main（装配：状态机+tick+副作用，唯一碰 DOM/存储/网络处）
```

- 纯数据/纯逻辑不碰 DOM；UI 只呈现；副作用集中在 `main.js`。
- 应用层 `.js` 为 UMD（挂 `window.LB`）；测试用 `createRequire` 走 CJS 分支；`package.json` 刻意无 `"type": "module"`。
- **传感器链式回退**（`sensors.js` `STRATEGY` 策略表）：GPS `native→web→sim`；心率 `native→ble→sim`；罗盘/ring `web→sim`。每级带静默超时（GPS 20s / BLE 8s / 罗盘 12s），回退发 `sensor:fallback {sensor, reason}` 并最终只广播一次终态 `sensor:changed`；链序可被 `CONFIG.sensors.chainOrder` 覆盖（只重排已有 provider，未知名忽略）。徽标区分 `真实数据`/`演示数据`，reason 可查。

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

## 平台

| 平台 | 状态 | 说明 |
|---|---|---|
| Android | ✅ APK 出包 | Capacitor 6 壳（JDK21 / AGP 8.6.1 / Gradle 8.11.1 / SDK34），含 GPS/BLE 插件 |
| iOS | ✅ 工程 + 无签名 IPA | `ios/` 工程；GitHub Actions 出 unsigned IPA（本地 free Apple ID + Sideloadly 重签） |
| 智能硬件 | 可选 | 戒指/手杖输入走 `js/sensors.js` DeviceOrientation，手表布局为媒体查询 |

## 已知限制（M2）

- 北高峰环线坐标为**演示近似值**，不可作真实导航。
- 无 API key 时唠嗑为离线兜底回复（`离线搭子` 标签）。
- 真机 GPS/BLE 桥已打包、权限已声明，但**尚未在真机上实测**（桌面/模拟器诚实降级为模拟数据）。
- iOS 仅为无签名 Debug IPA，重签流程需本地 Sideloadly（7 天有效期）。

## 里程碑

- **M0** 原型 ✅（2026-12-05）
- **M1** MVP ✅（2026-12-06）：行程/唠嗑/拍照/体力/SOS + 手表布局 + APK + 截图验收
- **M2** Beta ✅（2026-12-06）：GPX 导入、传感器原生桥 + 链式回退、iOS 工程 + 无签名 IPA
- **M3** Release：真机实测、发布渠道、生产安全防线

## 验收证据

- 测试：`npm test` → 31 pass / 0 fail（引擎 + GPX + 传感器链）。
- APK：`dist/lvban-debug.apk`（~6.9MB）；合并 Manifest 含 BLE 权限；dex 含两个插件实现类。
- iOS：本机 `xcodebuild`（iphoneos, CODE_SIGNING_ALLOWED=NO）构建成功，IPA ~1.1MB；Actions 产物见 GitHub。
- 浏览器实测：GPX 导入→切换→导航→持久化全链路；桌面 provider 链正确回退（reason 可查）。
- `docs/screenshots/`：行程/聊天/拍照/SOS/手表 五页实测截图。
