# 旅伴

边走边聊的山野搭子：唠嗑、拍照、导航、体力和 SOS。

## 用途与 Target 判定

| 平台 | 需要? | 方式 |
|------|-------|------|
| 移动端 | 可选 | Web 可测；`package.json` 预留了 Android 构建，目录里还没有 android/ios 壳 |
| 智能硬件 | 需要 | 戒指/手杖走 `js/sensors.js` 的 DeviceOrientation |

## 命令

```bash
npm test
```

## Harness / Loop（助手）

- 遵循根 `/Users/skat/AGENTS.md` Harness + Loop
- Guide = 本文件；Sensor = `npm test`
- 同类失误第二次 → 规则或测试（棘轮）

## 验证环 / Done

```bash
npm test
```

**Done 示例**：上面的验证命令通过。目标表里标成可选或未实现的壳可以搁置。
