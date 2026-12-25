# 更新记录（CHANGELOG）

## v0.3.0 更新（2026-12-26）

- **移除蓝牙唤醒**：删除 `SonyBleWake.java`、`MainActivity` 的 `bleWake()` 桥/蓝牙权限请求/`onDestroy` 蓝牙清理、前端 `bridge.js`/`camera_link.js` 的 BLE 事件与按钮；连接页移除蓝牙按钮和 BLE 日志监听。Manifest 去掉 `BLUETOOTH`、`BLUETOOTH_ADMIN`、`BLUETOOTH_SCAN`、`BLUETOOTH_CONNECT`、`ACCESS_FINE_LOCATION`、`bluetooth_le` 特性，保留 Wi‑Fi/NFC/相机/网络权限。读到无凭据的 FeliCa 相机标签时改为提示改用二维码或手动连接，不再尝试蓝牙。
- **相机热点优先 5GHz**：`MainActivity.joinWifiInternal` 改走 `requestCameraWifi(id, ssid, pwd, allowFallback)`：
  - API 34+：`WifiNetworkSpecifier.Builder.setPreferredChannelsFrequenciesMhz` 传入 5GHz 频率列表，无 5GHz 时系统可自动回退 2.4GHz；
  - API 31–33：`setBand(ScanResult.WIFI_BAND_5_GHZ)` 严格只匹配 5GHz，`onUnavailable` 时自动回退不限频段重试（严格请求超时 15 秒，普通请求 40 秒）；
  - Android 11 及以下无频段参数，交给系统；
  - 连接成功后读 `NetworkCapabilities.getTransportInfo()` / `WifiManager.getConnectionInfo()` 的频率，日志与提示显示 `5GHz` / `2.4GHz`。
- **APK 优化（无损）**：`ZVCRAW01` 新增 `flags=1` 字节平面格式（20 字节头后先全部样本高字节、再低字节），`monitor_4k.raw`（49,766,420 B）与 `monitor.raw`（924,500 B）均已转换，`monitor.js`/`renderer_gl.js` 同时支持 flags 0/1；构建脚本改为 `aapt2` 不直接打 assets，Python 以 `ZIP_DEFLATED, level=9` 合入所有 assets 与 `classes.dex`，`d8 --release`。
- **体积**：APK `27,438,451 B`（v0.2.9 为 `34,622,835 B`，减少 `7,184,384 B`，约 **20.7%**）；`monitor_4k.raw` 压缩后约 26.4 MB（原约 33.4 MB）。
- **版本/交付物**：`0.3.0` / versionCode 12；`A7C-LUT-Studio-v0.3.0.apk` SHA-256 `8547aa95640c2f0b28a6079eccc711dbfdf33b785cadf2a8831970112d9943fd`；`Suochuang-UI-editable-v0.3.0.zip` 771,984 B，SHA-256 `360cbd2f0920062a153707109ff92de00a2fc00a8a7879bc700e4b1dae1b6166`；`monitor_4k.raw` 新 SHA-256 `84ba281be9357f61ff06ea3e7e1fc85c49abc8dec92135a0cee4595431c7c191`；`monitor.raw` 新 SHA-256 `5ea5ff766841f72d403a23a99713cc5dc3d5beb5f6a4898af98f9bbb7b7f520a`。
- **测试**：新增 `ui_v030_check.cjs` 11/11 通过（BLE 清理、5GHz API、版本、d8 --release / zip level9、内置监看源 flags=1、flags0/1 解码一致）；`ui_v029` 8/8、`ui_v024` 22/22、`ui_v023` 16/16、`ui_v022` 15/15、`ui_v021` 16/16、`ui_v020` 52/52、`camera_link_unit`、`dlna_unit` 全部通过；`aapt2` 权限清单无蓝牙/定位；`apksigner` v2/v3 通过。
- **仍需真机验证**：v0.3.0 覆盖安装/启动、5GHz 优先与 2.4GHz 回退实际行为（本机无 Android 设备）；App 内 UI zip 导入与 NFC 连接仍待真机确认。

## v0.2.9 更新（2026-12-26）

- **免安卓环境修改界面**：设置页新增「界面修改包（免安卓环境）」卡片；支持在 App 内直接选择 zip 界面修改包并解压覆盖到 `Android/data/com.chanhf.a7clut/files/ui/`，自动重载生效；支持二次确认「清除界面覆盖」恢复 APK 内置界面。原生桥新增 `AndroidLut.pickUiZip(id)` / `clearUiOverlay(id)` / `uiOverlayStatus()`。
- **安全校验**：只接受界面相关文件类型（html/css/js/json/图片/bin/raw/字体/txt），解压后 ≤32 MB、单文件 ≤8 MB、≤600 个文件；必须包含根目录 `index.html`；替换前备份旧目录，失败不破坏原界面。
- **交付物**：新增 `release/索创-UI可编辑包-v0.2.9.zip`（含本地预览 `预览界面.ps1` 与 `打包UI修改包.ps1`，不含 49 MB 的 `monitor_4k.raw`，预览自动回退 480p），以及 `tools/preview_ui.ps1`、`tools/pack_ui_editable.ps1`。
- **设置页致谢**：补充上游开源项目致谢（edwardvon / kalicyh / Zephyr73 / nolan2628 等）。
- **版本**：`0.2.9` / versionCode 11；APK 34,622,835 B，SHA-256 `02691340ce0b98c8a086285bca6cfb7080167afa685a44e452828b321d3f41b7`，`apksigner` v2/v3 通过。
- **测试**：`ui_v029_check.cjs` 8/8、`ui_v024_check.cjs` 22/22、`ui_v023_check.cjs` 16/16、`ui_v022_check.cjs` 15/15、`ui_v020_check.cjs` 52/52、`camera_link_unit.mjs`、`dlna_unit.mjs` 均通过；真机导入体验待验证。

## v0.2.8 更新（2026-12-26）

- **修复 NFC 识别后无法连接相机热点（实机日志根因）**：v0.2.7 日志显示 `wifi.joinResult :: fail 12ms 请求连接相机热点失败：com.chanhf.a7clut was not granted either of these permissions: android.permission.CHANGE_NETWORK_STATE, android.permission.WRITE_SETTINGS`。`ConnectivityManager.requestNetwork(WifiNetworkSpecifier)` 在 Android 16 上强制要求 `CHANGE_NETWORK_STATE`，Manifest 漏声明导致系统 12ms 内直接拒绝，随后错误地走 `connectWifi` 的“添加网络”页并假装成功，DLNA 仍从移动数据 IP 去连 `192.168.122.1` 超时。
- **改动**：`AndroidManifest.xml` 增加 `<uses-permission android:name="android.permission.CHANGE_NETWORK_STATE" />`（普通权限，安装即授予，无需运行时弹窗）。`aapt2 dump permissions` 已确认打入 APK。
- **版本**：`0.2.8` / versionCode 10，作者 Evan。
- **测试**：`ui_v024_check.cjs` 22/22、`ui_v022_check.cjs` 15/15 通过；`apksigner` v2/v3 通过。
- **预期现象**：贴 N 标记 → `nfc.parsed wifi SONY-PMM` → `wifi.joinStart` → `wifi.joinResult ok <ms>` → 系统弹出“是否连接 DIRECT-azE1:ILCE-7C”→ 点连接后 `wifi.confirmed` → `dlna.connect.start` 读到相册。

## v0.2.7 更新（2026-12-26）

- **组件日志跨重启保留**：`logger.js` 把最近 300 条日志持久化到 `localStorage`（`a7clut.logs.v1`），页面隐藏/关闭时立即落盘、写入后 500ms 防抖落盘；App 被杀或重开后，设置页仍能看到上一次会话的 NFC / Wi-Fi 连接失败现场。「清空日志」会同时清掉持久化内容。
- **Wi-Fi 直连增加耗时诊断**：`camera_link.js` 在 `wifiJoin` 前后记录 `wifi.joinStart`（SSID、密码长度）与 `wifi.joinResult`（ok/fail、耗时 ms、系统原始 message），便于区分是系统立即拒绝（密码/参数问题）还是 40 秒超时（热点未出现）。
- **版本**：`0.2.7` / versionCode 9，作者 Evan。
- **测试**：`ui_v024_check.cjs` 22/22、`ui_v023_check.cjs` 16/16、`ui_v022_check.cjs` 15/15 全部通过；`aapt2` 确认 versionCode 9 / 0.2.7 / 「索创」，`apksigner` v2/v3 通过。

## v0.2.6 更新（2026-12-26）

- **A7C NFC 真正自动连接（实机日志根因）**：v0.2.5 实机日志显示 A7C 标签有 2 条 NDEF：`application/x-sony-pmm`（len=40，内部是 `DIRECT-azE1:ILCE-7C` + 密码 `DEMO1234`）与 `android.com:pkg`（IEM AAR）。旧版不认 `application/x-sony-pmm`，所以判成未识别；同时 `application/x-sony-pmm` 已加入 Manifest NDEF 过滤器。`camera_payload.js` 新增 `parseSonyPmmBytes` 解析该记录为 `format: SONY-PMM` 的 Wi-Fi 凭据，NFC 命中后直接走 `wifiJoin` 直连热点 → 读取 DLNA 相册，不再依赖失败的 BLE CC02 探测。
- **NDEF 补读**：有些标签经 `TECH_DISCOVERED`/前台分发时缓存为空，日志里会显示 `0 records tech=NfcF`。`MainActivity.handleNfcIntent` 在缓存为空且标签支持 `Ndef` 时到后台线程 `connect()` 后调用 `getNdefMessage()` 实际读一次，再交给 JS；读不到才回退蓝牙唤醒。
- **隐藏底部提示**：移除第一、第二页下方的开发者 footer（两页四宫格/改组件提示）。
- **注意（冷启动仍可能被 IEM 抢）**：A7C 标签带 `android.com:pkg = com.sony.playmemories.mobile` 的 AAR，Android 在 App 未打开时会优先拉起 IEM；App 已在前台或后台时可被分发到「索创」并自动连接。若要从关闭状态贴标签直接打开「索创」，需在系统默认里让「索创」接管/停用 IEM。
- **测试**：`node test\camera_link_unit.mjs` 新增实际 PMM 十六进制用例通过；`ui_v024_check.cjs` **22/22 通过**（新增：A7C PMM+ AAR 标签自动 `joinWifi` 直连 `DIRECT-azE1:ILCE-7C`、不走 BLE）；`ui_v023` 16/16、`ui_v022` 15/15。
- **APK**：`release/A7C-LUT-Studio-v0.2.6.apk`，34,618,739 字节，SHA-256 `9f51971437e799ee71dc979f142b7db465e22c12d45df11b1e956682772d8fcc`，`aapt2` 确认 versionCode 8 / 0.2.6 / 「索创」，`apksigner` v2/v3 通过。
- **仍需真机验证**：PMM 解析与直连逻辑已用日志原始字节做单测和 mock UI 测试；真机上请贴近相机 N 标记，看日志是否出现 `nfc.parsed wifi SONY-PMM DIRECT-…` → `wifi.confirmed`。

## v0.2.5 更新（2026-12-26）

- **NFC 无 NDEF 的相机标签（A7C 实测）**：v0.2.4 实机日志显示 A7C 贴标签只传来 `0 records`、技术为 `NfcF`，旧逻辑当成未识别停住。现在 `camera_link.js` 的 `inspectNfcPayload` 返回 `tech/techShort/isFeliCa` 并写 `nfc.cameraFeliCa` 日志；连接页遇到 `0` 记录且 `NfcF` 的标签直接 toast「检测到相机 NFC，正在通过蓝牙唤醒热点…」并自动执行 `_bleConnect()`（冷启动 `pendingNfc` 与前台事件两条路径都生效，且只消费一次）。
- **适配 A7C 的 CC02/CC05 蓝牙探测**：实机日志确认 A7C 蓝牙 GATT 已连上、`8000CC00` 只有 CC06/CC07，没有 CC08/CC09，且 CC06 读出来为空。`SonyBleWake.java` 增加 CC01（通知）/CC02（控制）/CC05（Wi‑Fi 状态通知）特征枚举与日志、依次打开 CC05→CC01→CC02 的 CCCD 通知；无 CC08 时先读 CC05，再向 CC02 依次写入 5 组候选命令（`01`、`01 00`、`01 00 00 00`、`02`、`00 01`），每组 1.3 秒后读 CC06/CC07 验证是否出现热点信息。旧 CC08/CC09 流程保留且优先，不受影响。
- **版本**：`0.2.5` / versionCode 7，作者仍为 Evan。
- **测试**：`node test\ui_v024_check.cjs` **19/19 通过**（新增：NFC 无 NDEF 的 FeliCa 标签冷启动→自动进连接页→BLE→`joinWifi` 直连→打开相册，日志含 `tech=NfcF` 与 `nfc.cameraFeliCa`）；`ui_v023_check.cjs` 16/16、`ui_v022_check.cjs` 15/15、`ui_v021_check.cjs` 16/16 全过。
- **APK**：`release/A7C-LUT-Studio-v0.2.5.apk`，34,618,739 字节，SHA-256 `b8b98462871e71b1a303628130c278b2541f6c8b73ef2f00e10d695f4871797e`；`aapt2 dump badging` 确认 `versionCode='7' versionName='0.2.5'`、应用名「索创」，`apksigner verify` v2/v3 通过。
- **仍需真机验证**：CC02 的 5 组候选命令是实验性探测，尚未确认 A7C 实际接受哪一条；若全部失败，请抓一份手机蓝牙 HCI snoop 日志（设置→开发者选项→启用蓝牙 HCI 信息收集，复现一次 IEM 成功唤醒），从日志中读出 IEM 写 CC02 的字节；另外若系统默认 NFC 处理仍被 IEM 占用，冷启动可能只会开 IEM，需在连接页看诊断提示并按提示清默认/停用 IEM。

## v0.2.4 更新（2026-12-26）

- **已连其他 Wi‑Fi 时扫码也能连相机**：扫码得到 W01/WIFI/JSON Wi‑Fi 凭据后，统一优先走原生 `joinWifi`（Android 10+ `WifiNetworkSpecifier` 直连相机热点并绑定 `cameraNetwork`），不再依赖「系统添加网络」弹窗；失败才回退 `connectWifi`。相机私网 HTTP/DLNA 请求走绑定网络，因此连着家里 Wi‑Fi 也能读相册。
- **NFC 拉起兜底 + 诊断**：`NDEF_DISCOVERED` 增加 `*/*` 与 Sony 常见 MIME 兜底，`nfc_tech_filter` 覆盖全部 Android NFC 技术；连接页显示系统当前默认由谁处理 WSC 标签（常见为 Imaging Edge Mobile），被占用时直接提示清除默认，并提供「NFC 设置」按钮。若相机标签带有 IEM 的 Android Application Record，系统会优先打开 IEM，需卸载/停用 IEM 或清除默认后再贴标签。
- **作者与版本号**：顶栏副标题与设置页「关于」显示「索创 v0.2.4 · 作者：Evan」。
- **蓝牙唤醒**：按上游 SonyCompanion 重写 `SonyBleWake.java`（仅按 Sony 厂商 ID `0x012D` 扫描、解析 0x21/0x22 广播、先 GATT 后配对、配对双重确认、MTU 185、3 次重连）；BLE 进度日志会实时显示在连接页状态行。

## 验证记录（截至 2026-12-26）

- **Node 单测**：`node test\dlna_unit.mjs`（含 RAW 派生）、`node test\camera_link_unit.mjs`（扫码/NFC/WSC 解析）、`node test\url_resolve.mjs <www 路径>` 全部通过。
- **浏览器 mock 回归**：
  - `node test\ui_v024_check.cjs` **15/15 通过**：已连其它 Wi‑Fi 时扫码 W01 优先 `joinWifi` 直连相机热点并读取相册、密码不落盘、NFC 默认处理诊断与「NFC 设置」按钮、作者 Evan 与版本号 v0.2.4、390px 移动端无横向溢出。
  - `node test\ui_v023_check.cjs` **16/16 通过**：连接页蓝牙按钮与提示、BLE 唤醒→`joinWifi` 直连→自动读取相册、BLE 步骤日志与密码不落盘、相册第三项 `J+R` 与批量按钮「下载所选（J+R）」、NFC 冷启动自动拉起连接、其它页收到 NFC 自动切回传图、返回键回传图首页。
  - `node test\ui_v022_check.cjs` **15/15 通过**（版本号断言更新为 v0.2.4）：改名「索创」、设置页致谢与作者、相册 3 张 RAW 全可下并写 `normalize.raw` 日志、已下载对账显示无记录 RAW、点开 `openDownload`、删除确认二次点击并删实际文件与记录。
  - `node test\ui_v021_check.cjs` **16/16 通过**：边读边显示、WebView 直连缩略图、扫码 W01 优先直连热点、扫码 CAMERA 写入 DLNA+7790、NFC WSC / 未识别标签写日志。
  - `node test\ui_v020_check.cjs` **52/52 通过**（含更新后的 RAW 派生与批量失败提示）。
- **APK**：`aapt2 dump badging` 显示包名 `com.chanhf.a7clut`、versionCode 6 / versionName 0.2.4、application-label「索创」；`aapt2 dump xmltree` 确认已打入 `NDEF_DISCOVERED(WSC + Sony MIME + */* + vnd.android.nfc)`、`TECH_DISCOVERED`（9 种技术）、`TAG_DISCOVERED` 与 `BLUETOOTH_SCAN` 等权限；`apksigner verify` v2/v3 通过。
- **未在真机实测**：本机无 Android 设备/模拟器；蓝牙唤醒（A7C 是否暴露与 α6700 相同的 `8000CC00` 服务/状态格式、首次配对与 GATT 0x9D 授权）、`WifiNetworkSpecifier` 系统授权框与本地网络路由、NFC 标签实际拉起（系统是否弹「打开方式」选择）、真实相机 DLNA/ORG RAW/MediaStore 均需装 APK 实测。遇到问题先打开设置页底部调试日志复制发我（BLE 每一步读写与错误码都会写入 `[ble]` 日志）。

## 已知限制与后续

- 4K 源由 3006×2008 camera-linear 放大裁切到 3840×2160，保证预览管线/显示分辨率到 4K；自定义监看图仍走 960 侧 CPU 路径。
- DLNA 的 RAW 下载假设相机 64321 的 ORG URL 规则与旧网页端一致；若真机相册为空/下载失败，先看调试日志里 `[dlna]` 的 `browse`、`org` 与状态码。
- APK 约 34.3 MB（含 49.7 MB 的 4K 监看资产），为本地调试签名，适合自用/侧载。
- 在线库不缓存 `index.json`（每次点加载重新请求）；国内网络优先走 jsDelivr。
- 蓝牙唤醒协议参考 `Zephyr73/SonyCompanion`（GPL-3.0）的文档与协议流程，在 Java 里按同一 BLE 特征重写，未拷贝其 Kotlin 源码；A7C 的 GATT 特征/状态格式与首次授权行为待真机验证。若相机蓝牙被其它手机占用、或相机蓝牙/「传至智能手机」未开启，页面会给出对应失败提示。
- 若 Android 系统里已有其它 App 注册相机 NFC 标签（如 Imaging Edge Mobile 或系统 WLAN），系统可能默认直接拉起它而不弹选择器：v0.2.4 会在连接页显示当前默认处理应用并提供「NFC 设置」入口；请到系统设置 → 默认应用 → 打开链接 里清除对应默认，或在贴标签时选择「索创」。若相机标签内嵌了指向 IEM 的 Android Application Record 且 IEM 已安装，系统会优先打开 IEM，此时需卸载/停用 IEM 才能让「索创」被拉起。
