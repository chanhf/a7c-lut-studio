# 更新记录（CHANGELOG）

## 扩展模组「5G解锁」v3 发布（2026-12-30）

- **新增 A7C FW 2.03 5GHz Wi‑Fi 热点解锁模组**：`camera-module/wifi5g/release/WiFi5G.mod`（996 B，SHA-256 `7099be580ced8f0ab240b72c94aca1b859a08a3933a31d4324bfa0b25b6debc6`），0 hook、纯可逆 Backup 写键（`on()` 写 13 键 / `off()` 按原值回滚），与 `导图与LUT.mod` 互不共用 hook、可并存。
- **写入键位**：`0x01071C54=01`（显示「Wi‑Fi 频段」菜单）、`0x013E0061=[02,FF]`（AP 5GHz/自动信道）、`0x00A5000B=02`、`0x00A5000C=16`（GO/STA NVRAM 选 CN 法规域），以及第三版追加的 9 个 5G 信道允许位 `0x013E0043..4B=01`（与 CN1/CN2 模板一致）。
- **真机验证（ILCE-7C FW 2.03 / CH88601_AF1）**：注入后 bss `fail=0 / mismatch=0`，13 键回读一致（`rb_ch[9]` 全 `01`）；「发送到智能手机」热点经 PC `WlanScan` + `netsh wlan show networks mode=bssid` 确认 **5GHz / ch153 / 802.11ac**；SD 卡 `E:\mods\WiFi5G.mod` 已同步为第三版。
- **排错记录**：首版调 `Bkup_Write` 因内部硬编码子系统 0x107 导致非 0x0107 键写入失败，改为直调 `libObj+0x1080B4` PLT `Backup_write(subsys, bkid, buf)`；第二版热点仍落在 2.4G ch1，定位为 AF1 特判清零的 `0x013E0043..4B` 使 `NsMiscRandomSelectFreq(powerMode=0, band=2)` 无有效信道，补写 9 个允许位后生效。
- **上游致谢**：方案移植自 **nolan2628/ZVE10-Plugin** `src/zvp_wifi5g.c`（GPL-3.0）；A7C 2.03 适配为 0 hook 写键方案（未改机器码、未动 CautionConfig）。详见 `camera-module/wifi5g/README.md` 与根 `NOTICE.md`。

## v0.3.11 更新（2026-12-29）

- **内置在线滤镜库改为 `zvlook-curves@main/packs/`**：`config.js` 默认地址改为 `https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/`，并自动把旧默认 `zvc-lut-library/index.json` 迁移到新地址；`library.js` 在目录没有 `index.json` 时会调用 jsDelivr flat 文件列表 API，自动识别 `packs/*.bin`（VSCO1–5），生成带中文标题/说明/大小的滤镜库列表并直接下载整包。
- **精简连接页提示文案**：缩短「连接相机」页的说明、快速连接提示与协议提示，移动端提示框不再占太高；保留扫码 / 蓝牙唤醒 / NFC 与 5GHz 优先提示。
- **测试/版本**：新增 `library_dir_check.mjs` 单测；`ui_v020` 57/57、`ui_v030` 30/30、`ui_v039` 13/13 及其他 UI/单元测试全部通过；`0.3.11` / versionCode 23，`release/A7C-LUT-Studio-v0.3.11.apk`，12,889,459 B，SHA-256 `efa8398a5f08d291773b0ff86dd569ac162bf4b7a65b9cadea75b0b5e21220f4`。

## v0.3.10 更新（2026-12-28）

- **去掉蓝牙轮询提示**：`SonyBleWake` 新增 `logQuiet()`，`CC06/CC07/CC05` 轮询及步骤细节仅写系统 logcat，不再通过 `onBleLog` 推到前端；只保留少量关键节点（开始、已连接蓝牙、读到热点名称/密码、成功/失败）。
- **连接页状态保持简洁**：`lut-transfer-connect.js` 的 `a7clut:ble-log` 监听只写调试日志，不再把每条轮询/步骤信息刷到按钮和状态行；蓝牙唤醒期间只显示「正在通过蓝牙唤醒相机热点…」，相机进入传输界面/热点启动后自动静默读取凭据并切换 Wi‑Fi（5GHz 优先）。
- **测试/版本**：`ui_v039_check.cjs` 13/13（新增轮询不刷界面断言），`ui_v030` 28/28、`ui_v023` 16/16、`ui_v024` 22/22 通过；`0.3.10` / versionCode 22，`release/A7C-LUT-Studio-v0.3.10.apk`，12,889,459 B，SHA-256 `02169ccb4cb5c6254b150521ec9da4b7ca1b7e7e2e791d34d7d417b539338294`。

## v0.3.9 更新（2026-12-28）

- **恢复蓝牙唤醒相机热点**：新增 `SonyBleWake.java`，扫描 Sony 蓝牙广播（厂商 ID `0x012D`）/复用已配对相机，连接 GATT 服务 `8000CC00`，依次开启 `CC05` → `CC01` → `CC02` 的 CCCD 通知；A7C 无 `CC08` 时由 `CC01/CC02` 订阅触发机身「导图与LUT」模组的 PHONELINK，再轮询 `CC06`（SSID）/ `CC07`（密码），拿到后交给前端优先走 5GHz 连接相机热点；带 `CC08` 的机型额外写 `CC08=01`。
- **原生与前端接线**：`MainActivity` 恢复 `bleWake` 桥、`onBleLog`/`onBleWake` 回调、Android 12+ `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT` 与旧系统定位权限请求、取消与 `onDestroy` 清理；Manifest 恢复蓝牙/定位权限与 `bluetooth_le` 特性声明。`bridge.js` 恢复 `bleWake()` 与 `pendingBle`；`camera_link.js` 恢复 `bleWakeAndConnect()`；连接页恢复「蓝牙唤醒并连接」按钮与实时日志；相机 NFC FeliCa 无 NDEF 时自动改走蓝牙唤醒并连接。此前已更新的红色主题、2K 预览、无设置顶栏、无界面修改包、最初致谢等全部保留。
- **测试与回归**：新增 `ui_v039_check.cjs` 11/11（原生 `SonyBleWake` 流程与权限静态断言、连接页按钮、点击 BLE 后 `bleWake` → 读凭据 → `joinWifi` → 3 张相册、BLE 步骤日志、密码不落盘、FeliCa 自动蓝牙唤醒）；更新 `ui_v030_check.cjs` 28/28、`ui_v023_check.cjs` 16/16、`ui_v024_check.cjs` 22/22 的 BLE 恢复断言；全量回归通过：`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v030` 28/28、`ui_v032` 11/11、`ui_v034` 17/17、`ui_v035` 23/23、`ui_v036` 22/22、`ui_v037_raw_filter` 7/7、`ui_v037_preview` 9/9、`ui_v038` 8/8、`ui_v039` 11/11、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit`。
- **版本/APK**：`0.3.9` / versionCode 21；`release/A7C-LUT-Studio-v0.3.9.apk`，12,889,459 B，SHA-256 `c0c1b4154d4a3033342647e7aa6b34e0cd6a2b1ca2488bb618ac22bcb8c79796`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.9 / versionCode 21 / 「索创」及 `BLUETOOTH_SCAN` / `BLUETOOTH_CONNECT` / `ACCESS_FINE_LOCATION(maxSdk 30)`。
- **需真机验证**：蓝牙唤醒依赖相机侧新版 `导图与LUT.mod`（PHONELINK 路线 B）已经部署并开启；未部署时 App 只会订阅通知但相机不会自动拉起热点。另需确认 A7C 热点开启后 `CC06/CC07` 是否能读出 SSID/密码，如读不到再考虑用 NFC PMM/扫码凭据作为兜底。

## v0.3.8 更新（2026-12-28）

- **放大预览页增加选择按钮**：相机相册全屏放大预览顶部栏新增「选择 / 已选 ✓」按钮（`data-role="viewerPick"`），点击即可选择/取消选择当前照片并保持预览打开；按钮状态与相册卡片勾选、底部「已选 N 张」和「下载所选」同步。
- **切换照片同步**：放大预览内切换上一张/下一张时按钮自动反映当前照片的选择状态（已选为红色「已选 ✓」，未选为「选择」）；关闭预览后选择结果保留，可回相册直接批量下载。
- **日志与测试**：新增组件日志 `transfer-gallery:preview.select`；新增 `ui_v038_check.cjs` 8/8；全量回归通过：`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v030` 28/28、`ui_v032` 11/11、`ui_v034` 17/17、`ui_v035` 23/23、`ui_v036` 22/22、`ui_v037_raw_filter` 7/7、`ui_v037_preview` 9/9、`ui_v038` 8/8、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit`。
- **版本/APK**：`0.3.8` / versionCode 20；`release/A7C-LUT-Studio-v0.3.8.apk`，12,877,171 B，SHA-256 `96e5a240fdaecd473c76cc75c06b1808a161007bc25413d4e606ca21cf0323aa`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.8 / versionCode 20 / 「索创」，APK 内确认含 `viewerPick` / `_toggleViewerPick` / `preview.select` / `.lut-viewer-pick`。

## v0.3.7 更新（2026-12-28）

- **选定日期后只读取该日期**：`js/core/dlna.js` 把原单一递归 `walk` 拆为 `walkStructure()`（只遍历根/`PushRoot`/`PhotoRoot`/`DateView` 等结构容器，遇到日期容器记录 `dateNodes`/`dateCounts` 后直接发布日期，不进入日期容器取照片）与 `walkDate()`（仅读取单个日期目录）。新增模块级 `activeDateReader`：日期切换时 `onDateChange()` 让旧日期在途请求被 `alive`/`isAllowed` 检查丢弃（记 `dlna:date.abort`），不 `pushItems`、不继续翻页；点选未读日期才发起 `Browse`（记 `dlna:date.read.start/read.end`），已读日期切回不重复请求；切回「全部日期」只补读剩余未读日期。首屏读取完成日志新增 `datesDone=x/y`。
- **日期菜单直接显示张数**：`parseDidl` 已有的容器 `childCount` 经 `onDates(dates, counts)` 传给相册组件，`transferState.dateCounts` 记录日期→张数；未读日期也直接显示 `${childCount} 张`（不再先显示「读取中…」），已读完且 0 张显示 `0 张`；「全部日期（N 张）」在各日期尚未全部读完时按各日期已加载或已知张数求和即时显示。读取指定日期时提示「正在读取 YYYY-MM-DD 的照片…」。`resetTransferSession` / `connectCamera` 会重置 `dateCounts`、`doneDates`、`readingTarget` 与旧 reader。
- **修复套用 LUT 后调整预览强度百分比无效**：
  - `lut-preview.js` 的强度条 `input` 与 `change` 统一调用 `_onStrengthFromSlider()`，两个事件都直接读取滑块当前值（原 `change` 只重存旧 `store.strength`，在只派发 `change` 或拖动结束的事件序列下会丢掉最后一次强度变化）；`css/base.css` 的 `.lut-range` 加 `touch-action: pan-y`，避免 Android WebView 横向拖动被页面纵向滚动打断。
  - WebGL 模式下 `_scheduleRender()` 直接调用 `_renderNow()`（内部 `_renderSeq` + rAF 合并帧），拖动时立即重绘，不再依赖会被连续 `input` 反复重置的防抖定时器；CPU 回退路径保留防抖并增加 240ms 最大等待，持续拖动也不会一直不刷新。
  - 原图对比改为本次会话临时状态，`store.js` 不再从 localStorage 读取 `compare`（持久化也写空值）；调整强度、切换 Look、选择滤镜包、恢复 100% 时若处于原图对比会自动退出并重绘 Look，避免“对比中调强度/换 LUT 画面不变”的假象。
  - 新增 `_forceNextRender` 防止强度变化被缓存键误判跳过；监听 `webglcontextlost` / `webglcontextrestored` 并在返回滤镜预览页时刷新或重载预览图；`change` 提交后新增 `preview:强度已应用` INFO 日志，记录最终强度、渲染耗时与渲染键，便于真机排查。
- **修复 RAW 筛选把纯 JPG 照片筛出来**：`matchesKind()` 的 RAW 判断改为只认机身明确列出的 ARW 条目/资源（`hasRawEntry`），移除“当前批次没有任何显式 ARW 就回退按 `hasRaw` 判断”的兜底；`filteredTransferItems()` 不再把 `transferState.items` 传给筛选。v0.3.7 只读单个日期后，如果该日期是纯 JPG（没有 ARW 条目），此前所有 JPG 都因能猜出 ORG RAW 地址而被 RAW 筛选命中；现在纯 JPG 日期切 RAW 显示空状态与 `当前 RAW 0 张`，含 ARW 的日期只显示真正的 `.ARW`。`normalize.raw` 日志新增 `rawEntry` 数量。
- **测试**：新增 `ui_v037_raw_filter_check.cjs` 7/7（`__MOCK_JPG_ONLY_DATE__`：选中纯 JPG 日期后列表只有 `DSC09836.JPG`；慢日期含 ARW 返回后仍被丢弃；切 RAW 不显示 JPG、空状态、`当前 RAW 0 张`；切 JPG 正常显示；再选含 ARW 日期 RAW 只显示 `DSC09837.ARW`）；`ui_v037_preview_check.cjs` 9/9（WebGL 2K 下 FL Look 100%→50%→0% 画布像素均变化、仅派发 `change` 也能更新强度与画面、对比开启时调强度自动关闭对比并重绘、对比开启时切换 Look 自动退出、移动端视口拖动强度条更新数值与画布、无脚本/控制台错误）；`dlna_unit` 更新断言 `matchesKind(p36, 'raw', [p36]) === false`；`ui_v030_check.cjs` 28/28（新增 RAW 筛选显式 ARW 与强度修复静态断言）、`ui_v035` 23/23、`ui_v036` 22/22、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`ui_v034` 17/17、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.7` / versionCode 19；`release/A7C-LUT-Studio-v0.3.7.apk`，12,877,171 B，SHA-256 `7198d4c45a746fa064653adfcd0fb86eca0d7b99fd6d59faf508e1e0f976a0d0`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.7 / versionCode 19 / 「索创」，APK 内确认含 `activeDateReader` / `walkDate` / `dateCounts` / `doneDates` / `_onStrengthFromSlider` / `webglcontextlost` / `强度已应用` / 显式 `hasRawEntry` RAW 筛选。
- **仍需真机验证**：真机 `childCount` 是目录条目数（JPG+ARW 可能是 2 条=1 张合并照片），未读时可能先显示 `2 张`、读完合并为 `1 张`；请装 APK 确认选日期只读该日期，以及拖动强度条画面即时变化。

## v0.3.6 更新（2026-12-28）

- **修复「还是不能只选 JPG 或 RAW」**：把格式筛选改为**独占格式视图**。选「JPG」时卡片名称显示 `.JPG`、只留 JPG 徽标与 JPG 下载按钮，并自动把批量下载格式切到 JPG（`下载所选（JPG）`）；选「RAW」时卡片名称显示 `.ARW`、只留 RAW 徽标与 RAW 下载按钮，并自动切到 RAW；全选/预览标题/副标题也随之只标对应格式。避免此前 RAW+JPG 同拍卡片在筛选后仍显示 `JPG+RAW` 双徽标、双按钮、以及“只看 RAW 却批量下载 JPG”。在单格式视图里改选「J+R」会自动回到全部视图。
- **修复「日期还是不能直接显示，要读完才显示其他日期的」**：根目录 `Browse` 返回日期容器时通过 `onDates` 回调立即发布到 `transferState.knownDates`，日期下拉菜单立即列出全部日期（未读日期显示「读取中…」），不再等每个日期照片读完；已选中的未读日期待照片到达后自动显示，读取完成后数量就地补全，选项节点保持不重建。移除之前点击/聚焦下拉冻结更新 10 秒的 `_dateInteracting` 逻辑；发布节流增加尾随刷新，避免丢弃最后一批日期/照片。
- **RAW 识别兜底**：`normalizeItems` 新增 `rawName`（优先真实 ARW 文件名）；`matchesKind` 优先按机身显式列出的 ARW 条目筛选，若整批条目都没有显式 ARW，则回退按 `hasRaw`（ORG 通道尝试）判断。
- **测试**：新增 `ui_v036_check.cjs` 16/16（JPG/RAW 视图名称/徽标/按钮/批量下载格式/预览标题、切回 J+R；首批照片出现时日期下拉已列出全部 3 个日期、未读显示「读取中…」、先选未读日期待照片到达自动显示、选项节点引用不变、`dlna:dates.known` 日志）；`ui_v035` 22/22、`ui_v030` 26/26、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`ui_v034` 17/17、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.6` / versionCode 18；`release/A7C-LUT-Studio-v0.3.6.apk`，12,873,075 B，SHA-256 `d0a272f15f30bfabc03bc86e77fe19911890510fed4e64d19e43fb31761921e6`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.6 / versionCode 18 / 「索创」，APK 内确认含 `knownDates` / `onDates` / `dates.known` / `rawName` / `matchesKind` / `displayName` / `cardActionsHtml` / `data-format-mode`，且已移除 `_dateInteracting` 与 `dateMenu.innerHTML` 重写。

## v0.3.5 更新（2026-12-27）

- **RAW / JPG 格式筛选**：相机相册工具栏新增「筛选：全部 / JPG / RAW」分段按钮；`transferState.view` 增加 `kind`（默认 `all`），`normalizeItems` 为每个合并条目记录 `hasRawEntry` / `hasJpgEntry`（机身明确列出的 ARW/JPG 条目），`filteredTransferItems` 按格式、日期、搜索、排序组合过滤。JPG 筛选排除仅 ARW 的条目，RAW 筛选排除仅 JPG 的条目，RAW+JPG 同拍条目同时命中两边；计数栏显示当前筛选结果（如 `共 4 张（当前 RAW 3 张）`）。
- **筛选联动**：格式筛选与日期下拉、搜索、正序/倒序、全选（只选当前结果）、批量下载、缩略图放大预览（上下张仅在当前筛选结果内切换）全部联动；清空/换日期或格式无结果时给出空状态提示；重新连接相机时重置为「全部」。
- **修复日期筛选失效**：真机边读边加载时，原 `_renderDateMenu()` 每次照片更新都重写 `<select>` 的 `innerHTML`，会打断 Android WebView 原生下拉并导致选择退回「全部日期」。现改为 `_syncDateOptions()` 增量同步：保留已有 `<option>` 节点、只更新数量文字并追加新日期；`pointerdown/touchstart/focus` 期间暂停更新，`change/blur` 后恢复；读取过程中不因日期列表暂时未补齐而把当前选择重置为全部；新增 `transfer-gallery:date` 组件日志记录选中日期与筛选数量。
- **测试**：新增 `ui_v035_check.cjs` 22/22（JPG/RAW 筛选、日期+格式组合、筛选结果内预览上下张、全选仅作用于当前筛选、渐进读取中选日期后不被重置、option 节点引用保持、日期菜单补齐全部日期、日志记录）；`ui_v030_check.cjs` 26/26（新增格式筛选与日期增量同步静态断言）、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`ui_v034` 17/17、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。
- **版本/APK**：`0.3.5` / versionCode 17；`release/A7C-LUT-Studio-v0.3.5.apk`，12,873,075 B，SHA-256 `60813cd5e6986bfa5ced7da1ef965f32f54a874484aebd5669cdde61a7c2499e`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.5 / versionCode 17 / 「索创」，APK 内确认含 `data-role="kindSeg"`、`hasRawEntry` / `hasJpgEntry` / `matchesKind` 与 `_syncDateOptions`，且不再重写 `dateMenu.innerHTML`。

## v0.3.4 更新（2026-12-27）

- **相机相册点击放大预览**：点击缩略图打开全屏黑色预览层（标题区显示文件名、日期、JPG/RAW 标记）；`normalizeItems` 新增 `previewUrl`，优先使用机身 **LRG** 大图，没有 LRG 自动回退 **SM / TN**；真机 WebView 直连失败时通过原生 `fetchPreviewImage` 经 `httpRequest` 取回 dataURL，最后兜底已缓存缩略图。关闭按钮 / Esc / Android 返回键只关闭预览、不退出相册；修复全局 Esc 返回与预览关闭叠加导致多退一层的问题。
- **预览交互**：点击图片切换 2× 放大 / 适应屏幕（放大后可滚动查看细节），底部支持上一张 / 下一张与页码，键盘 ←/→ 切换；打开预览时锁定背景滚动，切换照片重置倍率。
- **多选改为右上角 ✓ 独立按钮**：点击缩略图只预览；右上角 ✓（26px 圆形按钮，`aria-pressed` 同步）用于多选/取消，全选与批量下载逻辑不变；相册面板说明同步更新。
- **测试**：新增 `ui_v034_check.cjs` 17/17（点击缩略图不触发多选、LRG→SM 请求优先级、2× 放大/恢复、上下张、关闭按钮/Esc/返回键均留在相册、键盘 Enter/方向键、右上角勾选多选）；`ui_v030_check.cjs` 24/24（新增预览静态断言）、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。
- **版本/APK**：`0.3.4` / versionCode 16；`release/A7C-LUT-Studio-v0.3.4.apk`，12,868,979 B，SHA-256 `0a21b5e3871230980076805f35b5c74b96e625d7973efa5b82742ca6cfaa2105`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.4 / versionCode 16 / 「索创」，APK 内确认含 `previewUrl` / `fetchPreviewImage` / viewer 模板与放大样式。

## v0.3.3 更新（2026-12-27）

- **修复 v0.3.2 真机「读取失败」**：v0.3.2 给所有 `Browse` 传了 `<SortCriteria>-dc:title</SortCriteria>`，但 A7C FW 2.03 真机不接受非空 SortCriteria，导致 `Browse` 失败。现改回与 v0.3.1 相同的空 `<SortCriteria></SortCriteria>`（真机已知可读）；若以后手动配置非空 `browseSort` 失败，自动记录 `browse.sort.fallback` 并退回空值重试。
- **最新在前仍保留**：继续用首页 DSC 编号趋势判断升序，然后从 `TotalMatches - 实际单页条数` 向 0 尾部倒读（适配 A7C 单页最多 50 条），先显示最新 50 张，合并暂存最旧页时按 `id+title` 去重；日期目录仍按新到旧排序并先等最新日期第一页显示后再并发旧日期。
- **测试**：`ui_v032_check.cjs` 11/11（A/B 两场景均验证 `SortCriteria` 为空、首条 `DSC10060.JPG`、`start=10` 尾部倒读、63 张无重复）；`ui_v030_check.cjs` 23/23、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。
- **版本/APK**：`0.3.3` / versionCode 15；`release/A7C-LUT-Studio-v0.3.3.apk`，12,864,883 B，SHA-256 `378d6b1a12cb16203fb536095df8c1d4bd977d550e7a65469d514c56243f943f`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.3 / versionCode 15 / 「索创」，APK 内确认 `browseSort: ''` 与 `browse.sort.fallback` / `mode=tail-first`。

## v0.3.2 更新（2026-12-27）

- **修复「还是不能先读最新」**：对 A7C FW 2.03 `libInfraDlnaControl.so` 反汇编确认：`MdbBrowseImpl::GetObjectHandle` 会取 ContentDirectory `Browse` 的 `SortCriteria` 首字符，`+` → `SORT_ORDER=0`，`-` → `SORT_ORDER=1`（降序）；`ObjectList::Sort` 本身是空实现，排序由数据库查询的 `SORT_ORDER` 参数完成。旧版 `<SortCriteria></SortCriteria>` 为空等于升序（旧照片/小号在前），所以首页先返回最旧内容。现在所有 `Browse` 都带 `<SortCriteria>-dc:title</SortCriteria>`：日期目录标题是 `YYYY-MM-DD`，照片标题是 `DSCxxxxx`，降序即最新日期、最大编号在前。
- **升序兜底：尾部倒读**：若机身某路径忽略 `SortCriteria`、单页仍按升序返回，先把首页 50 张（最旧）暂存不发布；通过标题编号趋势判定升序后，从 `TotalMatches - 实际单页条数` 开始向 0 倒着分页，先拿到末尾最新 50 张并显示，最后再合并暂存的最旧页并按 `id+title` 去重。适配 A7C 单次 Browse 实际最多回 50 条（请求 200 也会被机身截断）。
- **日期目录优先级**：日期目录仍按 `YYYY-MM-DD` 倒序；并且**先等最新日期目录返回第一页并显示**，再并发读取其它旧日期，避免旧日期/小目录抢跑。
- **测试**：新增 `ui_v032_check.cjs` 10/10（mock 模拟 A7C 根日期目录旧→新、单目录 60 张、单页上限 50 条；A 排序生效、B 强制忽略排序两种场景：首条均为最新 `DSC10060.JPG`，Browse 均带 `-dc:title`，排序生效先请求最新日期 `2026-12-21`，忽略排序从 `start=10` 倒读而非 `start=50`，最终 63 张无重复）；`ui_v030_check.cjs` 23/23、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。
- **版本/APK**：`0.3.2` / versionCode 14；`release/A7C-LUT-Studio-v0.3.2.apk`，12,864,883 B，SHA-256 `fddaf64433cfdf113237f3a08916655a6571e1f6c9b950e1cc3c55aabe890ee9`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.2 / versionCode 14 / 「索创」，APK 内已含 `-dc:title` 与 `mode=tail-first` 兜底代码。
- **仍需真机验证**：本机没有 Android 手机、也未连 A7C 热点；真机上 `SortCriteria=-dc:title` 的实际返回顺序、单页 50 条分页耗时需安装 APK 后看设置页日志中的 `browse.order` / `browse.cd`（含 `sort=-dc:title`）。

## v0.3.1 更新（2026-12-27）

- **相机相册日期二级菜单 + 正序/倒序**：原来顶部的横向日期 chip 换成「日期」下拉菜单（`全部日期（N 张）` + 每个日期及数量），旁边加「倒序 / 正序」分段按钮。默认倒序（最新日期、同日期编号大的在前），切正序后日期与文件名同时翻转；日期菜单选项随边读边显示自动补齐，当前选中的日期不存在时自动回到「全部日期」。`transferState.view` 新增 `sort` 字段，`getDates`/`filteredTransferItems` 支持排序。
- **改用机身原厂传输协议**：查 A7C FW 2.03 固件 `share/network/dlna/XPlsDesc.xml` 确认 XPushList 只定义 `X_GetPushRoot / X_TransferStart / X_TransferEnd / X_TransferProgress`，并没有旧代码调用的 `X_GetContentList`（机身 `libInfraDlnaControl.so` 也无此 action）。新版流程为 `DmsDescPush.xml` → `X_TransferStart` → `X_GetPushRoot` 取本次传输根的 ObjectID（解析 `<ObjectID>`）→ 用 `ContentDirectory Browse` 递归查找 `PushRoot`/`PhotoRoot`/`Date`/日期目录；移除了 `X_GetContentList` 的无效 SOAP 请求；每页 `Browse` 请求从 100 提到 200（与原厂 Imaging Edge 一致）。
- **加载速度优化**：① 日期目录按新到旧并发读取（`browseConcurrency=3`，同层多个日期目录并行），最新照片先出现；② 合并 `publish` 的归一化/更新节流为 120ms，避免并发回调时反复全量整理；③ 相册网格从每次 `innerHTML` 全量重建改为按 id 增量复用 DOM（`_cardMap` + 原地插入/重排），读取追加和切换排序/筛选时已有缩略图不重新加载，直连图片只请求一次；④ 原生桥回退缩略图并发从 6 提到 8。
- **测试**：`ui_v020_check.cjs` 57/57（新增日期菜单/正倒序/原厂协议顺序断言：`X_TransferStart`→`X_GetPushRoot`→`Browse`，且不再出现 `X_GetContentList`）；`ui_v021_check.cjs` 16/16（渐进读取首张 246ms / 全部 1141ms，直连缩略图 3 次且增量渲染不重复请求）；`ui_v030_check.cjs` 22/22（新增原厂协议与日期菜单静态断言）；`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`preview_gl_check` 9/9、`dlna_unit.mjs`、`camera_link_unit.mjs` 全部通过。
- **版本/APK**：`0.3.1` / versionCode 13；`release/A7C-LUT-Studio-v0.3.1.apk`，12,864,883 B，SHA-256 `9076906afcd495b9c12d4bd33846d51ef90d6af8330978c6a46da2b8900fc840`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.1 / versionCode 13 / 「索创」；APK 内确认含 `X_GetPushRoot`、日期二级菜单与正倒序代码，无 `X_GetContentList` action。
- **仍需真机验证**：本机没有 Android 手机，也无法直接连到相机热点，所以 `X_GetPushRoot` 返回的实际 ObjectID、ContentDirectory 实际目录层级（`PushRoot`/`PhotoRoot`/`Date`/日期）与 A7C 上并发 3 路读取/200 条分页的表现，需安装 APK 连 A7C 看一下；若 `X_GetPushRoot` 不可用会自动回退 `PushRoot`→`PhotoRoot`→`0`。

## v0.3.0 更新（2026-12-26）

- **移除蓝牙唤醒**：删除 `SonyBleWake.java`、`MainActivity` 的 `bleWake()` 桥/蓝牙权限请求/`onDestroy` 蓝牙清理、前端 `bridge.js`/`camera_link.js` 的 BLE 事件与按钮；连接页移除蓝牙按钮和 BLE 日志监听。Manifest 去掉 `BLUETOOTH`、`BLUETOOTH_ADMIN`、`BLUETOOTH_SCAN`、`BLUETOOTH_CONNECT`、`ACCESS_FINE_LOCATION`、`bluetooth_le` 特性，保留 Wi‑Fi/NFC/相机/网络权限。读到无凭据的 FeliCa 相机标签时改为提示改用二维码或手动连接，不再尝试蓝牙。
- **相机热点优先 5GHz**：`MainActivity.joinWifiInternal` 改走 `requestCameraWifi(id, ssid, pwd, allowFallback)`：
  - API 34+：`WifiNetworkSpecifier.Builder.setPreferredChannelsFrequenciesMhz` 传入 5GHz 频率列表，无 5GHz 时系统可自动回退 2.4GHz；
  - API 31–33：`setBand(ScanResult.WIFI_BAND_5_GHZ)` 严格只匹配 5GHz，`onUnavailable` 时自动回退不限频段重试（严格请求超时 15 秒，普通请求 40 秒）；
  - Android 11 及以下无频段参数，交给系统；
  - 连接成功后读 `NetworkCapabilities.getTransportInfo()` / `WifiManager.getConnectionInfo()` 的频率，日志与提示显示 `5GHz` / `2.4GHz`。
- **滤镜预览：4K → 2K 16 位**：内置源换成 `monitor_2k.raw`（2560×1440，`ZVCRAW01 flags=1` 字节平面无损格式，22,118,420 B，SHA-256 `b2b90ed4159c830996735bcaabab0e970d403365089d69c5b26c040f3f41d3d5`）；`monitor.js`/`renderer_gl.js` 同时支持 flags 0/1；保留 480p `monitor.raw` 作为回退源；界面统一改名「滤镜预览」，文案改为「预览图」。
- **本地导入预览图不限大小**：`MainActivity.readImageForPreview(Uri)` 先用 `inJustDecodeBounds` 取尺寸，按需 `inSampleSize` 采样、读取 EXIF 方向旋转/翻转，并缩到最长边 ≤1920 后以 JPEG 92 质量回传（避免大图 OOM）；前端 `preprocessMonitorImage` 改为最多 8 轮渐进降质/缩边，不再因「图片压缩后仍偏大」直接报错；`.bin` 文件读取仍保留 8 MB 限制。
- **修复「原图对比」点击无变化**：`lut-preview.js` 的渲染缓存键此前只包含 Look/强度/网格，未包含 `store.compare`，点击对比时 key 相同被提前 return 跳过重绘；已把对比状态加入 key（`compare ? 'c' : 'v'`），并新增像素级回归 `test/preview_gl_check.cjs` 验证对比/强度切换都会改变画布。
- **图标与顶栏精简**：App 图标换成红底白字「索创」（参考 Imaging Edge Mobile 的红色风格，192×192 `mipmap-xxxhdpi/ic_launcher.png`）；顶栏「索创」下方移除「A7C 传图 · LUT 管理 · 作者 Evan」副标题及对应 CSS，作者信息保留在设置页「关于」。
- **页面配色统一为图标红**：`tokens.css` 主强调色改为 `#e31837` / 亮红 `#ff5a70` / 白字，CSS 里残留的金色 `rgba(243,181,68,…)`、`#d99a2b`、`#fff6e0` 与青色 `rgba(76,201,192,…)`、`#9be8e2` 全部替换为红/粉系；保留成功/警告语义色。
- **滤镜预览点击放大**：点击预览图打开全屏放大层（默认适应屏幕）；放大层内再点图片切换 2×（可横向/纵向滚动），点右上角 ✕ 或按 Esc 退出；切换页面自动收起并解除背景滚动锁。
- **设置页精简**：设置页隐藏全局「索创」顶栏与 tab 栏（保留「‹ 返回 设置」）；移除「界面修改包（免安卓环境）」卡片及前端入口；致谢恢复为最初单段文案（王总、郑星星儿、cmsang、a7c 交流群开发者们）。
- **APK 优化（无损）**：构建脚本改为 `aapt2` 不直接打 assets，Python 以 `ZIP_DEFLATED, level=9` 合入所有 assets 与 `classes.dex`，`d8 --release`；`monitor_2k.raw` 压缩后约 11.8 MB。
- **体积/交付物**：APK `12,864,883 B`（4K 版 27,438,451 B，v0.2.9 为 34,622,835 B，相对 v0.2.9 约 -62.8%），SHA-256 `9b36469f530440f69c345541e6bc8464e7f5d6913522b077d5dc2cb23667da6b`；`monitor_2k.raw` 22,118,420 B，SHA-256 `b2b90ed4159c830996735bcaabab0e970d403365089d69c5b26c040f3f41d3d5`；`monitor.raw` 924,500 B，SHA-256 `5ea5ff766841f72d403a23a99713cc5dc3d5beb5f6a4898af98f9bbb7b7f520a`；版本 `0.3.0` / versionCode 12。本轮只重建 APK，未重新生成 UI 修改包。
- **测试**：`ui_v030_check.cjs` 20/20（红色主题、设置页精简、放大静态断言、原图对比缓存键、顶栏精简、新图标、BLE 清理、5GHz API、版本、d8/zip9、2K flags=1 解码）；`preview_gl_check.cjs` 9/9（2K WebGL 预览、原图对比/强度像素变化、点击放大/2×/关闭/Esc）；`ui_v024` 22/22、`ui_v022` 16/16、`ui_v020` 54/54、`ui_v021` 16/16、`ui_v023` 16/16、`camera_link_unit`、`dlna_unit` 通过（`ui_v029` 界面修改包回归随入口移除删除）；`apksigner` v2/v3 通过。
- **仍需真机验证**：v0.3.0 覆盖安装/图标显示、红色主题与设置页无顶栏效果、预览点击放大/2× 手势、5GHz 优先与 2.4GHz 回退实际行为、大图导入预览（本机无 Android 设备）。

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
