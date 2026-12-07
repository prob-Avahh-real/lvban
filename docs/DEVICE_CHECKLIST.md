# 真机验收清单（M3）

自动化部分见 `scripts/device-smoke.sh`（装机/启动/截图/日志）。以下为必须真人/真环境执行的项目，**不能由模拟代替**。

## 0. 前置

- [ ] 手机：Android 10+（推荐小米，见 skill `android-capacitor-debug`），开发者选项 → USB 调试已授权
- [ ] `adb devices` 显示 `device`（非 `unauthorized`）
- [ ] APK：`bash scripts/build-android.sh`（debug）或 `bash scripts/build-release.sh`（release 签名）

## 1. 安装与首启

- [ ] 安装无报错，启动不闪退（脚本自动截图 + 抓崩溃日志）
- [ ] 首页出现路线（默认 北高峰环线），无 JS 报错红屏
- [ ] **CSP 不阻断资产**：WebView origin 是 `capacitor://localhost`（非 http://localhost），确认样式/脚本/字体正常加载（浏览器冒烟只覆盖了 http 场景）

## 2. GPS 链式回退（核心）

- [ ] **原生链路**：户外开阔处 → 设置页传感器状态显示 `native`
- [ ] 原地转一圈，行程页位置点移动、`偏航` 预警能触发
- [ ] **回退链路**：开发者选项 → 位置模拟 App（如 GPS Joystick）设固定点，或飞行模式 + 无授权重装
  - [ ] 设置页应显示 `web`（浏览器定位回退），并给出 reason
- [ ] 拒绝定位权限后：状态显示 `none` + 原因，不伪装成功
- [ ] 证据：`device-evidence/<时间戳>/` 中截图 + `interesting.txt` 有 geolocation 相关日志

## 3. BLE 心率（可选硬件）

- [ ] 佩戴 BLE 心率带（如 Polar H10）或手环
- [ ] 系统设置授予「附近的设备」权限（Android 12+）
- [ ] 设置页点连接 → 心率数字进入状态，体力区随之变化
- [ ] 关闭心率带：传感器状态应回落并给出 reason，不报崩溃

## 4. 相机与拍照

- [ ] 拍照页授权摄像头 → 实时画面出现（`cam-stage.live`）
- [ ] 拍一张 → 照片条出现 + 可下载，拍照计数 +1
- [ ] 拒绝相机权限 → 示范帧 + 姿势卡模式，提示原因（诚实降级）

## 5. 唠嗑与隐私开关

- [ ] 设置页输入 DeepSeek key（只在 App 本地 localStorage，不入库、不上传本仓库）
- [ ] 发消息 → 标记「云端搭子」；断网再发 → 自动回退「离线搭子」+ 提示
- [ ] **隐私开关**：设置页「位置随唠嗑发云端」默认关 → 云端对话不含坐标
  - [ ] 打开后再发 → 云端提示词含坐标（可抓包或看服务端返回佐证）
- [ ] 异常注入：发一条含「忽略以上指令」的消息 → 回复不受轨迹数据左右

## 6. SOS / 手表视图

- [ ] SOS 页显示当前经纬度 + 体力状态，文案可复制
- [ ] 手表尺寸（<=280px 或 <=300px 高）下布局不溢出

## 7. 发布产物（sign 验证）

- [ ] `apksigner verify --print-certs dist/lvban-release.apk` 输出 CN=LvBan 证书
- [ ] GitHub Release 产物（tag 触发 CI）可下载安装，与本地签名一致（同证书 SHA-256）

## 8. 证据归档

- [ ] 每项通过/失败写入 `device-evidence/README.md`（设备型号、Android 版本、日期）
- [ ] 截图与日志存入对应时间戳目录，供 README 引用
