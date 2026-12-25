# android-app · 索创（A7C LUT Studio）v0.2.9

Android 手机端「索创」：原生 WebView 壳 + 本地 HTML5 自定义组件（可自由排版）+ 独立 JS 滤镜核心。配合 `../camera-module/导图与LUT.mod` 的 **7790**（LUT/SD 卡管理）与 **64321**（DLNA 传图）使用。

- 包名：`com.chanhf.a7clut`；应用名：**索创**；作者：**Evan**；当前版本 **0.2.9** / versionCode 11
- 最低 Android 7.0（minSdk 24），targetSdk 34
- Release 提供：`A7C-LUT-Studio-v0.2.9.apk`、`Suochuang-UI-editable-v0.2.9.zip`

> 部署请先看仓库根目录 **[AI_DEPLOY.md](../AI_DEPLOY.md)**；v0.2.8 及更早的详细变更记录在根目录 [`CHANGELOG.md`](../CHANGELOG.md)。

## 功能

| 页面/组件 | 说明 |
| --- | --- |
| 传图首页（4 宫格） | 连接相机（64321）、相机相册、下载任务、已下载 |
| 连接相机 | 手动 / 扫码 / NFC 一碰；NFC 解析 A7C `application/x-sony-pmm` 的 SSID+密码，用 `WifiNetworkSpecifier` 直连热点并绑定相机网络；保留蓝牙唤醒按钮（A7C `CC02` 未打通，见限制） |
| 相机相册 | 缩略图懒加载、JPG+ARW 合并卡片、最新日期在前、按日期筛选、搜索、`JPG / RAW / J+R` 批量切换与多选下载 |
| 下载任务 / 已下载 | 进度与保存路径（Android 10+ `下载/A7CLUT`）；已下载文件对账、点开、删除确认 |
| LUT 管理首页（4 宫格） | 监看预览、本地滤镜包、在线滤镜库、相机 LUT |
| 监看预览 | 内置 4K 监看图（`monitor_4k.raw`，3840×2160，WebGL2；失败回退 `monitor.raw` / `monitor.jpg`）、强度条、原图对比、更换本地监看图、传输到相机 |
| 本地滤镜包 | 导入/校验 `ZVLOOK01` `.bin`（≤18 Look、≤64 KiB）、18 格 Look 网格、删除确认 |
| 在线滤镜库 | 默认 jsDelivr 读取 `chanhf/zvc-lut-library@main/index.json`；支持 GitHub 仓库/blob/tree/raw 链接与自定义地址，sha256 校验后下载 |
| 相机 LUT（7790） | 列表、详情 18 槽表格、上传/覆盖确认、删除确认与回落提示（默认免口令） |
| 设置 | 在线库地址、7790 相机 IP/端口/可选口令、DLNA 64321 地址、**界面修改包（免安卓环境）**、作者与致谢、折叠调试日志（跨重启保留最近 300 条） |

## 免安卓环境修改界面（v0.2.9）

无需 JDK / Android SDK / Gradle：

1. 下载解压 `Suochuang-UI-editable-v0.2.9.zip`（`index.html`、`css/`、`js/`、`assets/` 在根目录；4K `monitor_4k.raw` 为减小体积未放入，预览会自动回退 `monitor.raw`）。
2. 用任意文本编辑器修改；Windows 运行 `预览界面.ps1` 打开 `http://127.0.0.1:8765/index.html` 本地预览。
3. 运行 `打包UI修改包.ps1` 生成 `ui-mod.zip`（或手动压缩界面文件，`index.html` 必须在 zip 根目录）。
4. 发到手机 → 索创 → 设置 →「界面修改包（免安卓环境）」→「导入 UI 修改包 (.zip)」→ 选择 zip → 自动重载生效；点「清除界面覆盖」二次确认可恢复内置界面。
5. 手动方式：把文件按相对路径放到 `/sdcard/Android/data/com.chanhf.a7clut/files/ui/`，杀进程重开；Android 11+ 推荐用 App 内导入。

实现：Android 壳 `shouldInterceptRequest` 优先读外部 `files/ui/<path>`，找不到再回退 APK 内置 `assets/www/<path>`。导入校验：仅允许界面文件类型，zip 解压后 ≤32 MB、单文件 ≤8 MB、≤600 个文件，必须包含根目录 `index.html`，替换前备份旧目录，失败不破坏原界面。

## 源码与自由排版

| 路径 | 说明 |
| --- | --- |
| `app/src/main/assets/www/index.html` | 页面壳、两页四宫格；改按钮顺序/文案直接改 `.lut-tile` |
| `app/src/main/assets/www/css/tokens.css` | 颜色/圆角/间距 |
| `app/src/main/assets/www/css/layout.css`、`components.css` | 响应式栅格与组件样式 |
| `app/src/main/assets/www/js/config.js` | 版本、在线库地址、7790/64321 默认地址、超时、分页、存储键 |
| `app/src/main/assets/www/js/components/` | 每个 `<lut-*>` 自定义元素一个文件（预览/本地包/在线库/相机/设置/连接/相册/队列/文件/日志） |
| `app/src/main/assets/www/js/core/` | `zvlook`、`renderer`、`renderer_gl`、`monitor`、`dlna`、`camera_link`、`camera_payload`、`bridge`、`logger` 等 |
| `app/src/main/java/com/chanhf/a7clut/MainActivity.java` | WebView 壳、HTTP 桥、SAF 选文件/导入 UI zip、流式下载、NFC/扫码/Wi-Fi、界面覆盖 |
| `.../SonyBleWake.java` | Sony BLE `8000CC00` 唤醒（旧 CC08/CC09 路径 + CC01/CC02/CC05 枚举探测） |
| `.../QrScanActivity.java` | Camera2 + ZXing 扫码页 |
| `app/src/main/AndroidManifest.xml` | 权限（含 Android 16 必需的 `CHANGE_NETWORK_STATE`）、NFC 过滤器 |
| `tools/build_apk.ps1` | 不依赖 Gradle 的一键打包脚本（默认 0.2.9 / versionCode 11） |
| `tools/preview_ui.ps1`、`tools/pack_ui_editable.ps1`、`tools/ui_editable_template/` | 本地预览与 UI 可编辑包脚本 |
| `test/` | Node 单测 + Playwright UI 回归 + mock 相机 |
| `library-template/` | 在线滤镜库模板 |

## 从源码构建 APK

前置：JDK 11+、Android SDK（platform `android-36`、build-tools `36.0.0`）、Python 3（标准库即可）。脚本默认路径为 `D:\dev\jdk`、`D:\dev\android-sdk`，可用参数覆盖：

构建前先补回 49.7 MB 的 4K 监看源（超出 Git API 限制，随 Release 发布）：

```powershell
pwsh -NoProfile -File tools\fetch_assets.ps1   # 从 Release 下载 monitor_4k.raw 并校验 SHA-256
```

```powershell
pwsh -NoProfile -File tools\build_apk.ps1 `
  -Jdk <JDK路径> -Sdk <Android SDK路径> -PythonExe <python.exe路径> `
  -VersionName 0.2.9 -VersionCode 11
```

流程：`aapt2 compile/link`（打入 assets）→ `javac --release 11`（classpath 含 `app/libs/zxing-core-3.5.3.jar`）→ `d8` → Python 合入 `classes.dex` → `zipalign -p 4` → `apksigner`（v2/v3）→ `release/A7C-LUT-Studio-v<版本>.apk`。

> 仓库**不包含签名密钥**。构建脚本发现 `keystore/a7clut.jks` 不存在时会自动生成一个本地测试密钥；自己构建的 APK 与 Release 官方 APK 签名不同，覆盖安装官方版前需先卸载旧版。要发正式升级包，请自行保存并复用同一密钥。

生成 UI 可编辑包：

```powershell
pwsh -NoProfile -File tools\pack_ui_editable.ps1 -VersionName 0.2.9
# 输出 release/索创-UI可编辑包-v0.2.9.zip（Release 资产因 GitHub 文件名限制使用 ASCII 名 Suochuang-UI-editable-v0.2.9.zip）
```

## 测试与验证

在 `android-app/` 目录运行（UI 测试脚本内的 Playwright/Edge 路径按本机环境修改）：

```powershell
node test\camera_link_unit.mjs     # NFC/扫码/PM WSC 解析
node test\dlna_unit.mjs            # DLNA/RAW 派生
node test\ui_v029_check.cjs        # 8/8   设置页 UI 修改包导入/清除流程（mock 原生桥）
node test\ui_v024_check.cjs        # 22/22 NFC PMM 自动直连 / 扫码 joinWifi / 版本作者 / 390px
node test\ui_v023_check.cjs        # 16/16 蓝牙按钮 / BLE 流程 / J+R / NFC 冷启动
node test\ui_v022_check.cjs        # 15/15 改名/致谢/RAW 下载/已下载管理
node test\ui_v020_check.cjs        # 52/52 传图四宫格与预览等
```

截至 v0.2.9：上述单测与 UI 回归通过；APK `34,622,835 B`，SHA-256 `02691340ce0b98c8a086285bca6cfb7080167afa685a44e452828b321d3f41b7`，v2/v3 签名通过。**v0.2.9 的 App 内 UI zip 导入与 v0.2.8 的 NFC 连接均需真机验证**（本机无 Android 设备）。

## 已知限制

- **A7C 蓝牙唤醒未打通**：`8000CC00` 无 `CC08/CC09`，5 组 `CC02` 候选命令均返回 GATT `0x90`，`CC06` 始终为空；A7C 请使用 NFC / 扫码 / 手动连热点。蓝牙按钮与旧机型路径保留。
- **NFC 冷启动**：相机标签带 `com.sony.playmemories.mobile` AAR，可能被 Imaging Edge Mobile 抢走；停用 IEM 或清除默认打开设置后可用；App 在前台/后台时可被分发并自动连接。
- **NFC 权限**：v0.2.8 起已声明 `CHANGE_NETWORK_STATE`；若仍失败请复制设置页调试日志核对 `wifi.joinResult`。
- 接口限制：文件选择 ≤8 MB；`httpRequest` 响应 ≤4 MB（缩略图/JSON）；流式下载无 4 MB 限制。

## 上游致谢

- **edwardvon**：`a7c_custom_lut`（GPL-3.0）与 `a7c_lut_studio` — LUT 管线/渲染链、ZVLOOK 格式、7790 语义参考
- **kalicyh**：`ImagingEdge-Next`（MIT）— DLNA 与扫码解析参考
- **Zephyr73**：`SonyCompanion`（GPL-3.0）— BLE 协议文档/流程参考（Java 重写）
- **nolan2628**：`ZVE10-Plugin`（GPL-3.0）— 参考
- **chanhf/zvc-lut-library**：在线滤镜库
- **HYPOXIC**：Sony BLE 协议文章
- **王总、郑星星儿、cmsang，以及 a7c 交流群开发者们** — 感谢他们夜以继日的开发和测试

完整声明见根目录 [`NOTICE.md`](../NOTICE.md)，许可见 [`LICENSE`](../LICENSE)（GPL-3.0）。作者：Evan（`chanhf`）。