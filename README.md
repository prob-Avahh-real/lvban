# 旅伴 (Lvban)

> 边走边聊的山野搭子 —— AI 陪伴型徒步 App：唠嗑 · 拍照 · 安全走线 · 预警 · 体力 · 认路休息点 · 方向辨认

## 状态

**M1 MVP 完成**（2026-12-06）：纯逻辑引擎 20/20 测试通过；浏览器全流程实测通过；Android debug APK 出包。

## 快速开始

```bash
npm test                    # 纯逻辑引擎测试（20 用例）
npm run build:web           # → www/（10 文件，~134 KB）
npm run build:android       # → dist/lvban-debug.apk（com.lvban.companion）
python3 -m http.server 8917 --directory www   # 本地预览 http://localhost:8917
```

浏览器调试钩子（`window.LB.debug()`）：`jump(m)` 沿线推进 · `setTime(ms)` 相对快进 · `setFatigue(0-100)` · `sos()` · `state()` · `bus()` · `sensors()`。

## 架构

```
config（阈值/配额）→ data（路线/姿势/滤镜）→ engine（纯逻辑，可测）
→ sensors / voice / chat / photo（能力层，失败诚实回退+reason）
→ ui（纯渲染）→ main（装配：状态机+tick+副作用，唯一碰 DOM/存储/网络处）
```

- 纯数据/纯逻辑不碰 DOM；UI 只呈现；副作用集中在 `main.js`。
- 应用层 `.js` 为 UMD（挂 `window.LB`）；测试用 `createRequire` 走 CJS 分支；`package.json` 刻意无 `"type": "module"`。
- 传感器降级链：真实 GPS/罗盘/BLE 心率 → 20s/15s/12s 静默超时 → 模拟（`演示数据` 徽标 + reason 可查 `sensors()`）。

## 能力矩阵（M1）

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

## 平台

| 平台 | 状态 | 说明 |
|---|---|---|
| Android | ✅ APK 出包 | Capacitor 6 壳（JDK21 / AGP 8.6.1 / Gradle 8.11.1 / SDK34），`android/` 目录 |
| iOS | 待 M2 | 壳结构同 whistle-runner 流程 |
| 智能硬件 | 可选 | 戒指/手杖输入走 `js/sensors.js` DeviceOrientation，手表布局为媒体查询 |

## 已知限制（M1）

- 北高峰环线坐标为**演示近似值**，不可作真实导航。
- 无 API key 时唠嗑为离线兜底回复（`离线搭子` 标签）。
- 真实 GPS/罗盘/BLE 心率需真机（M2）；桌面为模拟降级。
- 未接 iOS（M2）、未做 GPX 导入（M2）。

## 里程碑

- **M0** 原型 ✅（2026-12-05）
- **M1** MVP ✅（2026-12-06）：行程/唠嗑/拍照/体力/SOS + 手表布局 + APK + 截图验收
- **M2** Beta：真机传感器、GPX 导入、iOS
- **M3** Release：发布渠道、生产安全防线

## 验收证据

`docs/screenshots/`：行程/聊天/拍照/SOS/手表 五页实测截图。
