# android-app · 索创（A7C LUT Studio）v0.3.21

Android 手机端「索创」：原生 WebView 壳 + 本地 HTML5 自定义组件（可自由排版）+ 独立 JS 滤镜核心。配合 `../camera-module/导图与LUT.mod` 的 **7790**（LUT/SD 卡管理）与 **64321**（DLNA 传图）使用。

- 包名：`com.chanhf.a7clut`；应用名：**索创**；作者：**Evan**；当前版本 **0.3.21** / versionCode 33
- 最低 Android 7.0（minSdk 24），targetSdk 34
- 当前本地构建：`release/A7C-LUT-Studio-v0.3.21.apk`

## v0.3.21 变化

- **滤镜预览放大页左上角与外层一致**：放大层左上角按钮文本复用外层标签——对比中原图显示「原图」，否则显示当前 Look 短码/曲线名（如 `ST`）；点击仍可切换原图对比，激活时红底高亮。
- **修复中文名滤镜包无法导入相机（App 侧兼容回退）**：模组拒绝非 ASCII 包名返回 `bad_name` 时，App 自动改用 ASCII 前缀 + CRC32 兼容包名重试并提示「已自动改用兼容包名」；错误码解析兼容 `data.code || data.error`。本次不改动机身模组。
- **测试/APK**：新增 `ui_v047_zoom_label_unicode_upload_check.cjs` 8/8（含旧版模组自动回退 ASCII 包名），完成全量前端回归；`0.3.21` / versionCode 33；`release/A7C-LUT-Studio-v0.3.21.apk`，12,905,917 B，SHA-256 `deab98b8f88a03db72f84a692e48268117a3d7ee7278aafdb97f88692b1f320a`。

## v0.3.20 变化

- **删除确认改为屏幕居中弹窗**：本地滤镜包 / 包内单条曲线、相机整包 / 单条曲线以及覆盖上传的二次确认，统一改为屏幕居中的遮罩弹窗（固定定位全屏遮罩、标题 + 正文 + 取消/确认按钮）；支持点遮罩与 Esc 关闭，Esc 不会同时触发页面返回。
- **滤镜预览放大页左上角改为「对比」按钮**：点击切换原图对比且不退出放大层，按钮文字在「对比 / 对比中」间切换并红底高亮；放大页仍保留当前 Look / 原图的提示标签。
- **测试/APK**：新增 `ui_v046_modal_compare_check.cjs` 12/12；全量回归通过；`0.3.20` / versionCode 32；`release/A7C-LUT-Studio-v0.3.20.apk`，12,901,821 B，SHA-256 `16cd695c51ec884a63363c35f66b7bd938faebd3438f4eaf2eb7a5cfb228c293`。

## v0.3.19 变化

- **管理模式删除单条曲线**：本地滤镜包与相机 LUT 进入「管理」后，每条 Look 行新增「删除」按钮，只移除该条曲线并重算整包 count / CRC；本地包写回本机存储，内置包写独立覆盖，相机包则读取原始 `.bin` → 移除 entry → `PUT ?overwrite=1` 写回 SD 卡。
- **预览界面保留整包删除**：非管理状态下，本地包与相机包列表里的「删除」仍是删除整个 `.bin` 包，二次确认文案明确写「整包 / 本地包」。
- **管理范围收敛到预览包**：管理模式下只展开与当前预览包匹配的本地/相机包，其他包保持收起；相机管理只显示该预览包的包级排序与单曲线操作。
- **最后一条保护**：包内只剩 1 条曲线时禁用删除按钮，核心层同步拒绝并提示「至少保留 1 条曲线」。
- **测试/APK**：新增 `ui_v045_curve_delete_check.cjs` 17/17；`0.3.19` / versionCode 31；`release/A7C-LUT-Studio-v0.3.19.apk`，12,901,821 B，SHA-256 `2e09f24ce3293156251cfabb5930176c5e532bf867d91a057b443b3928b67078`。

## v0.3.18 变化

- **相机 LUT 包详情原行内展开**：点击包行「详情」按钮后在该包正下方就地展开 Look 列表，再次点击收起；只显示滤镜名与 `↑`/`↓` 排序箭头，移除短码、反差/高光/阴影、饱和、淡化、网格等参数列，不再占用底部独立详情区。
- **检查更新**：设置页「版本与更新」卡片显示当前版本 `v0.3.18` 与「检查更新」按钮；点击读取 GitHub 最新 Release 并与本机版本比较，GitHub 更新时自动用系统浏览器打开 GitHub APK 下载地址；已是最新或接口失败会提示原因。
- **原生打开浏览器**：Android 原生桥新增 `openExternal(url)`，前端 `openExternal()` 在浏览器预览时回退 `window.open`。
- **测试/APK**：`ui_v044_camera_inline_update_check.cjs` 12/12；`0.3.18` / versionCode 30；`release/A7C-LUT-Studio-v0.3.18.apk`，12,901,821 B，SHA-256 `9680cb878418ac00da0e04d43ced1a22cfbcba2939b87f47d5f5fb9d0b8bd1de`。

## v0.3.17 变化

- **本地滤镜包可关闭**：点已展开包名栏可收起；Look 列表上方新增「关闭 ✕」按钮，一键收起预览列表；选其它包时自动展开新包。
- **放大预览底部关闭按钮**：新增「关闭预览」按钮（适应屏幕与 2× 状态均可用），右上角 ✕ 与包名标签关闭继续保留。
- **测试/APK**：`ui_v043_ui_fix_check.cjs` 12/12；`0.3.17` / versionCode 29；`release/A7C-LUT-Studio-v0.3.17.apk`，12,897,651 B，SHA-256 `b7767e0f0ede031c20b35eee3825fb604674c49aeba51817f0ac476527464abb`。

## v0.3.16 变化

- **修复放大预览点包名关闭不生效**：包名标签改为独立 `click` / `touchend` 监听并阻止冒泡，关闭加 350ms 防重开保护；标签增加 `✕` 提示。
- **测试/APK**：`ui_v043_ui_fix_check.cjs` 6/6 通过（真实触摸 tap 验证普通与 2× 状态）；`0.3.16` / versionCode 28；`release/A7C-LUT-Studio-v0.3.16.apk`，12,897,651 B，SHA-256 `4a9c728789aa471092b66154bbe0d739b2711d62c175842a683126dcf6bf2248`。

## v0.3.15 变化

- **修复管理页看不到 Look 名字**：小屏下操作区不再占满整行，本地滤镜包管理列表中每条 Look 的名字可正常显示。
- **上下移改为箭头**：本地/相机包内 Look 与相机包级排序按钮统一为 `↑` / `↓`。
- **放大预览点击包名关闭**：放大层左上角「滤镜：包名 · Look名」标签可点击，点击后关闭放大预览（2× 放大状态下同样生效）。
- **测试**：新增 `ui_v043_ui_fix_check.cjs` 6/6（移动端名字可见、箭头、点包名关闭预览含 2× 状态）；`ui_v042` 6/6、`ui_v040` 13/13、`ui_v041` 4/4、预览与全部 18 个 UI 回归通过。
- **版本/APK**：`0.3.15` / versionCode 27；`release/A7C-LUT-Studio-v0.3.15.apk`，12,897,651 B，SHA-256 `2498f1cab504ce45f90c95c1b664d65d6e5be055b09536726def177ed0c7561c`。

## v0.3.14 变化

- **LookPickerNext 进入即崩修复**：补齐编译参数 `+no-movt`，重建 `LookPickerNext.mod`（90,560 B，SHA-256 `0de0e8eb8448ae485aebb4c28ea71bb46a24113a1a7dad6d1a1706bda6cfd0a2`），仿真 6/6。
- **本地滤镜包内 Look 排序**：管理模式下按包展开 Look 列表，支持逐条上移/下移；交换两条 entry 后重算整包 CRC 并校验；本地包写回本地，内置包用独立覆盖键持久化。
- **相机滤镜包内 Look 排序**：相机 LUT 详情新增「顺序」列；App 先下载相机原始 `.bin`（`GET /api/v1/packs/<name>?raw=1`），本地换位重算 CRC 后覆盖上传（`PUT ?overwrite=1`）。不做自动无线同步，由用户分别在本地/相机页修改。
- **配套模块**：`导图与LUT.mod` 56,032 B，SHA-256 `21e3212efc05df3b815a99e04379513495d11772f761ff8ba622e8adcd9e8806`（新增 raw 下载接口）；`LookPickerNext.mod` 90,560 B（MOVT=0）。
- **测试/APK**：17 个 UI 回归全部通过（新增 `ui_v042_look_order_check.cjs` 6/6）；`0.3.14` / versionCode 26；`release/A7C-LUT-Studio-v0.3.14.apk`，12,897,651 B，SHA-256 `9cb4c60874c44c4e940aa30f048d8edd35d26465663532bf10cf1861a08dd79d`。

## v0.3.13 变化

- **相机管理顺序同步**：相机 LUT 管理中上移 / 下移 / 删除及上传后，将当前顺序经 `PUT /api/v1/order` 写入机身 `/setting/a7c/order.txt`；本地顺序为空时连接后先采用相机已有顺序；旧版模块（404/501）静默降级到 App 内顺序。
- **LookPickerNext 顺序联动**：LookPickerNext 在 `opened()` 与 `commit()` 扫描后读取 `/setting/a7c/order.txt` 并按序重排包名槽位，同时重映射当前活动包；未列出的包按原扫描顺序追加。
- **版本/APK**：`0.3.13` / versionCode 25；`release/A7C-LUT-Studio-v0.3.13.apk`，12,893,555 B，SHA-256 `ead2dfaa68d26d9a8a6956416ad0809d984c3a9fbc2dd3beefd80188a31e7268`。

## v0.3.12 变化

- **唤醒提示**：蓝牙唤醒状态统一为「正在唤醒，首次请先在相机蓝牙设置配对。」。
- **在线滤镜库实时读取**：GitHub Contents API 实时读取 `packs/*.bin`（8 个包），解析 README 显示作者（Evan / 小红书：郑星星儿）；下载 jsDelivr 主地址 + raw 回退。
- **本地 / 相机 LUT 管理**：新增管理模式的排序（上移/下移并持久化）与删除二次确认；相机 LUT 排序为 App 内显示顺序。
- **放大预览**：2× 放大默认横纵居中；放大层显示当前滤镜名称，原图对比时显示「原图」。
- **版本/APK**：`0.3.12` / versionCode 24；`release/A7C-LUT-Studio-v0.3.12.apk`，12,893,555 B，SHA-256 `969de4397984de390bf1effb6efb06de1b6f9eceab125536e6abd8bb2db6e150`。

## v0.3.11 变化

- **默认在线滤镜库切换**：默认地址改为 `https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/`；旧默认地址会自动迁移。没有 `index.json` 时自动通过 jsDelivr 文件列表读取 `packs/*.bin`（当前为 VSCO1–5 整包），可正常列出并下载。
- **连接页精简提示**：缩短「连接相机」页说明、快速连接提示和协议提示，避免第一页二级连接页提示区域过高。
- **版本/APK**：`0.3.11` / versionCode 23；`release/A7C-LUT-Studio-v0.3.11.apk`，12,889,459 B，SHA-256 `efa8398a5f08d291773b0ff86dd569ac162bf4b7a65b9cadea75b0b5e21220f4`。

## v0.3.10 变化

- **去掉蓝牙轮询提示**：轮询 `CC06/CC07/CC05` 等细节仅写 logcat，不再推送到界面/组件日志；连接页蓝牙唤醒期间保持简洁的「正在通过蓝牙唤醒相机热点…」提示，相机传输界面唤醒后自动静默读取凭据并切 5GHz Wi‑Fi。
- **版本/APK**：`0.3.10` / versionCode 22；`release/A7C-LUT-Studio-v0.3.10.apk`，12,889,459 B，SHA-256 `02169ccb4cb5c6254b150521ec9da4b7ca1b7e7e2e791d34d7d417b539338294`；`ui_v039_check.cjs` 13/13 通过。

## v0.3.9 变化

- **恢复蓝牙唤醒相机热点**：`SonyBleWake.java` 扫描 Sony BLE 广播 / 复用已配对相机，连接 `8000CC00` 服务并开启 `CC05` → `CC01` → `CC02` 的 CCCD 通知；A7C 无 `CC08` 时由通知订阅触发机身新版「导图与LUT」模组的 PHONELINK，再轮询 `CC06`（SSID）/ `CC07`（密码），前端拿到后优先以 5GHz 连接相机热点。带 `CC08` 的机型会额外写 `CC08=01`。
- **权限与接线**：`MainActivity` 恢复 `bleWake` 桥、蓝牙扫描/连接权限请求（Android 12+ `BLUETOOTH_SCAN` / `BLUETOOTH_CONNECT`，旧系统 `ACCESS_FINE_LOCATION`）、`onBleLog` / `onBleWake` 回调与 `onDestroy` 清理；连接页恢复「蓝牙唤醒并连接」按钮、BLE 日志与 NFC FeliCa 无 NDEF 时自动蓝牙唤醒。保留 v0.3.8 红色主题、2K 预览、无设置顶栏、无界面修改包、最初致谢等状态。
- **测试与回归**：新增 `ui_v039_check.cjs` 11/11；更新 `ui_v030_check.cjs` 28/28、`ui_v023_check.cjs` 16/16、`ui_v024_check.cjs` 22/22；全量 UI 套件与 `dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.9` / versionCode 21；`release/A7C-LUT-Studio-v0.3.9.apk`，12,889,459 B，SHA-256 `c0c1b4154d4a3033342647e7aa6b34e0cd6a2b1ca2488bb618ac22bcb8c79796`，`apksigner` v2/v3 通过；蓝牙唤醒需配合相机侧新版 `导图与LUT.mod` 使用。

## v0.3.8 变化

- **放大预览页增加「选择」按钮**：相机相册点缩略图进入全屏放大预览后，顶部栏新增「选择 / 已选 ✓」按钮（`data-role="viewerPick"`），点一下即可选择或取消选择当前照片，不用关闭预览再回相册勾选；按钮状态与相册卡片右上角 ✓、底部「已选 N 张」和「下载所选」实时同步。
- **切换照片同步状态**：放大预览内上一张/下一张切换时，按钮自动显示当前照片是否已选（已选显示红色「已选 ✓」，未选显示「选择」）；关闭预览后选择结果保留，可直接回相册批量下载。
- **日志与回归**：操作会写入组件日志 `transfer-gallery:preview.select`；新增 `ui_v038_check.cjs` 8/8（初始状态、点击选中不关闭预览、下一张同步、累计两张、返回已选照片、取消选择、关闭后保留选择、无错误）；全量 14 个 UI 套件与 `dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.8` / versionCode 20；`release/A7C-LUT-Studio-v0.3.8.apk`，12,877,171 B，SHA-256 `96e5a240fdaecd473c76cc75c06b1808a161007bc25413d4e606ca21cf0323aa`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.8 / versionCode 20 / 「索创」。

## v0.3.7 变化

- **选定日期后只读取该日期**：`dlna.js` 拆分出 `walkStructure()` 与 `walkDate()`，根目录阶段只读结构容器并记录日期与目录 `childCount`，不再顺便把每个日期目录的照片都读一遍。用户在日期下拉里选中某个日期后只调度该日期的读取；此前仍在途中的其它日期请求返回时会被丢弃（`dlna:date.abort`），不会混入列表或继续翻页。点选未读日期才按需读取，已读日期切回不重复请求；切回「全部日期」时只补读剩余未读日期。
- **日期菜单直接显示张数**：根目录返回日期容器后就读取其 `childCount`，未读日期也直接显示 `N 张`，不再先显示「读取中…」；「全部日期（N 张）」按各日期已加载/已知张数求和即时显示；读取指定日期时提示「正在读取 YYYY-MM-DD 的照片…」。
- **修复套用 LUT 后调整强度百分比无效**：
  - 强度条 `input` / `change` 都直接读取滑块当前值（此前 `change` 事件只看旧的 `store.strength`，部分 WebView 只派发 `change` 或拖动结束时会丢失最后一次变化）；滑块加 `touch-action: pan-y`，避免 Android 拖动时被页面滚动抢走手势。
  - WebGL 模式改为强度变化立即调用 `_renderNow()`（由内部 rAF 合并帧），拖动过程即时重绘，不再依赖容易被连续事件重置的防抖定时器；CPU 回退路径保留防抖并加 240ms 最大等待，持续拖动也不会一直不刷新。
  - 开启「原图对比」或重启后残留对比状态时，调整强度或切换 Look/滤镜包会自动退出原图对比并重绘 Look；原图对比不再跨重启持久化。
  - 增加 WebGL 上下文丢失提示与恢复重载、返回滤镜预览页强制刷新、`preview:强度已应用` 日志（记录最终强度、耗时与渲染键）；页面级 `_forceNextRender` 确保强度变化不会被缓存键误判为同帧跳过。
- **修复 RAW 筛选把纯 JPG 照片筛出来**：`matchesKind()` 的 RAW 判断改为**只认机身明确列出的 ARW 条目/资源**（`hasRawEntry`），移除“当前批次没有 ARW 条目就用 `hasRaw` 兜底”的逻辑。此前只读某个日期时，如果该日期没有 ARW 条目，纯 JPG 照片会因能猜出 ORG RAW 地址而全部命中 RAW；现在纯 JPG 日期切 RAW 显示空状态与 `当前 RAW 0 张`，含 ARW 的日期只显示真正的 `.ARW` 卡片；`normalize.raw` 日志新增 `rawEntry` 数量便于真机核对。
- **测试**：新增 `ui_v037_raw_filter_check.cjs` 7/7（只读纯 JPG 日期时 RAW 筛选为 0 张、慢日期 ARW 返回后被丢弃、切回含 ARW 日期 RAW 只显示 `.ARW`）；`ui_v037_preview_check.cjs` 9/9（2K WebGL 下 100%→50%→0% 画布像素变化、仅派发 `change` 也能生效、对比开启时调强度/换 Look 自动退出并重绘、移动端拖动强度条更新数值与画布、无控制台错误）；`ui_v030_check.cjs` 28/28（新增 RAW 筛选/强度修复静态断言）、`ui_v035` 23/23、`ui_v036` 22/22、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`ui_v034` 17/17、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.7` / versionCode 19；`release/A7C-LUT-Studio-v0.3.7.apk`，12,877,171 B，SHA-256 `7198d4c45a746fa064653adfcd0fb86eca0d7b99fd6d59faf508e1e0f976a0d0`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.7 / versionCode 19 / 「索创」，APK 内确认含 `activeDateReader` / `walkDate` / `dateCounts` / `doneDates` / `_onStrengthFromSlider` / `webglcontextlost` / `强度已应用`，且 `store.js` 已移除原图对比跨重启读取。

## v0.3.6 变化

- **JPG / RAW 改为独占格式视图**：选「JPG」时卡片名称改为 `.JPG`、徽标与下载按钮只保留 JPG，并自动把下载格式切到 JPG，选「RAW」时同理（名称 `.ARW`、徽标/按钮只保留 RAW，并自动切到 RAW）；选「全部」恢复 JPG+RAW 双徽标/双按钮。批量下载按当前视图格式执行，不再出现“只看 RAW 却同时下载 JPG”。
- **日期下拉在开始读取时就列出全部日期**：根目录返回的日期容器会通过 `knownDates` 立即发布到日期菜单（未读日期显示「读取中…」），不再等每个日期照片全部读完才出现；已选中的未读日期在照片到达后自动显示照片，选项节点仍保持不重建，不会打断选择。
- **测试**：新增 `ui_v036_check.cjs` 16/16（JPG/RAW 视图名称、徽标、单一下载按钮、批量下载只请求所选格式、预览标题/标记、切回 J+R 退出筛选；根目录日期即时列出全部 3 个日期、未读日期显示「读取中…」且可先选、照片到达自动显示、选项节点引用不变、`dlna:dates.known` 日志）；全量回归通过：`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v030` 26/26、`ui_v032` 11/11、`ui_v034` 17/17、`ui_v035` 22/22、`ui_v036` 16/16、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit`。
- **版本/APK**：`0.3.6` / versionCode 18；`release/A7C-LUT-Studio-v0.3.6.apk`，12,873,075 B，SHA-256 `d0a272f15f30bfabc03bc86e77fe19911890510fed4e64d19e43fb31761921e6`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.6 / versionCode 18 / 「索创」，APK 内确认含 `knownDates` / `onDates` / `dates.known` / `rawName` / `matchesKind` / `displayName` / `cardActionsHtml` / `data-format-mode`，且已移除 `_dateInteracting` 与 `dateMenu.innerHTML` 重写。

## v0.3.5 变化

- **RAW / JPG 格式筛选**：相机相册新增「筛选：全部 / JPG / RAW」分段开关，与日期、搜索、正序/倒序、多选、全选、批量下载及放大预览联动；按机身实际列出的条目格式筛选（`hasRawEntry` / `hasJpgEntry`），JPG 筛掉仅 ARW 的条目，RAW 筛掉仅 JPG 的条目，RAW+JPG 同拍条目同时出现在两边；计数栏显示当前筛选结果，如 `共 4 张（当前 RAW 3 张）`。
- **修复日期筛选失效**：真机边读边加载时原实现会在每次照片列表更新时整块重写 `<select>` 的 `innerHTML`，导致原生下拉被重建、选择被退回「全部日期」。现改为**增量同步选项节点**（保留已有 option、仅更新文字/追加新日期），用户打开下拉或选中时暂停更新，读取完成后自动补齐日期与数量，不再打断选择；同时组件日志新增 `transfer-gallery:date` 记录选中日期与筛选数量。
- **测试**：新增 `ui_v035_check.cjs` 22/22（RAW/JPG 筛选、日期+格式组合、筛选结果内预览上下张、全选仅作用于当前筛选、渐进读取中选日期不被重建/重置、选项节点引用保持、日志记录）；`ui_v030_check.cjs` 26/26（新增格式筛选与日期增量同步静态断言）；`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`ui_v034` 17/17、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 全部通过。
- **版本/APK**：`0.3.5` / versionCode 17；`release/A7C-LUT-Studio-v0.3.5.apk`，12,873,075 B，SHA-256 `60813cd5e6986bfa5ced7da1ef965f32f54a874484aebd5669cdde61a7c2499e`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.5 / versionCode 17 / 「索创」，APK 内确认含 `kindSeg`、`hasRawEntry` / `hasJpgEntry` / `matchesKind` 与 `_syncDateOptions`（已无 `dateMenu.innerHTML` 重写）。

## v0.3.4 变化

- **相机相册点击放大预览**：点击缩略图打开全屏黑色预览层，标题显示文件名、日期与 JPG/RAW 标记；优先加载机身 **LRG** 大图，没有 LRG 自动回退 **SM / TN**；真机 WebView 直连失败时自动经原生桥取回，再兜底已缓存的缩略图。
- **预览操作**：点击图片切换 **2× 放大 / 适应屏幕**（放大后可滚动查看细节）；底栏支持上一张 / 下一张与页码，键盘支持 ←/→、Esc 关闭；关闭按钮、Esc、Android 返回键都只关闭预览，不会退出相机相册。
- **多选改为右上角勾选**：点击缩略图只负责放大预览；缩略图右上角 ✓ 改为独立勾选按钮（26px，带 `aria-pressed`），用于单选 / 批量下载。面板说明同步更新。
- **测试**：新增 `ui_v034_check.cjs` 17/17（点击缩略图不触发多选、LRG→SM 请求优先级、2× 放大/恢复、上下张、关闭按钮/Esc/返回键均留在相册、键盘 Enter/方向键、右上角勾选多选）；`ui_v030_check.cjs` 24/24（新增预览静态断言）、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v032` 11/11、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。
- **版本/APK**：`0.3.4` / versionCode 16；`release/A7C-LUT-Studio-v0.3.4.apk`，12,868,979 B，SHA-256 `0a21b5e3871230980076805f35b5c74b96e625d7973efa5b82742ca6cfaa2105`，`apksigner` v2/v3 通过，`aapt2` 确认 versionName 0.3.4 / versionCode 16 / 「索创」。

## v0.3.3 变化

- **修复 v0.3.2 真机「读取失败」**：A7C FW 2.03 真机不接受非空的 `SortCriteria`，v0.3.2 传 `<SortCriteria>-dc:title</SortCriteria>` 会令 `Browse` 失败。现已改回与 v0.3.1 相同的空 `<SortCriteria></SortCriteria>`（真机已知可读）；若以后手动配置非空 `browseSort` 且机身报错，会自动 `browse.sort.fallback` 退回空值并继续读取。
- **保留最新在前**：不再依赖机身排序；首页编号趋势判断为升序后，从 `TotalMatches - 实际单页条数` 开始向 0 倒读（A7C 单页实际最多 50 条），先显示最新 50 张，最后合并暂存的最旧页并按 `id+title` 去重；日期目录仍按新到旧，并先等最新日期第一页显示后再并发旧日期。
- **测试**：`ui_v032_check.cjs` 11/11（两场景均验证所有 Browse 的 `SortCriteria` 为空、首条为 `DSC10060.JPG`、`start=10` 尾部倒读、最终 63 张无重复）；`ui_v030_check.cjs` 23/23、`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 通过。

## v0.3.2 变化

- **修复「还是不能先读最新」**：查 A7C FW 2.03 `libInfraDlnaControl.so` 的 `MdbBrowseImpl::GetObjectHandle` 反汇编确认：原厂 `ContentDirectory Browse` 会读取 `SortCriteria` 的首字符，`+` 映射 `SORT_ORDER=0`，`-` 映射 `SORT_ORDER=1`（降序）；旧版传空 `<SortCriteria></SortCriteria>` 等于升序，所以先返回旧编号。现在所有 `Browse` 都传 `<SortCriteria>-dc:title</SortCriteria>`（日期目录按 `YYYY-MM-DD` 标题降序，照片按 `DSC` 编号降序，符合「编号越大越新」）。
- **升序兜底：尾部倒读**：若机身某路径忽略 `SortCriteria`、单页仍按升序返回，首页编号趋势检测为升序后会先不发布这 50 张旧照片，改从 `TotalMatches - 单页条数` 开始向 0 倒着分页（尾部=最新 50 张），最后再合并最旧一页并按 id 去重。日期目录仍按新到旧排序，且**先等最新日期目录返回第一页并显示，再并发读取旧日期**，避免旧目录抢跑。
- **测试**：新增 `ui_v032_check.cjs` 10/10（模拟 A7C 根目录旧→新、单目录 60 张、单页上限 50 条、忽略排序 2 种场景：首条均为 `DSC10060.JPG`，请求均带 `-dc:title`，升序兜底请求 `start=10` 而非 `start=50`，合并后 63 张无重复）。

## v0.3.1 变化

- **相机相册日期二级菜单 + 正序/倒序**：顶部横向日期 chip 改为「日期」下拉二级菜单（带每个日期的照片数量），旁边增加「倒序 / 正序」分段开关；切换后按日期与文件名同步翻转，默认倒序（最新日期、编号大的在前）。菜单选项会随读取进度自动补齐，当前日期失效时自动回到「全部日期」。
- **按机身原厂传输协议读取**：实机固件 `XPlsDesc.xml` 只有 `X_TransferStart / X_TransferEnd / X_GetPushRoot`，没有旧版使用的 `X_GetContentList`。现在严格按原厂流程：`DmsDescPush.xml` → `X_TransferStart` → `X_GetPushRoot` 取根 ObjectID → `ContentDirectory Browse` 递归读取 DateView 日期目录，移除了无效的 `X_GetContentList` 请求；`Browse` 每页 200 条（与原厂 Imaging Edge 一致）。
- **加载速度优化**：日期目录按新到旧并发读取（默认 3 路）；合并边读边显示的整理节流（120ms）；相册网格由整块重建改为按 id 增量复用 DOM（新增卡片才插入，已有缩略图不重新加载，排序/筛选只做原地重排）；回退桥缩略图并发提高到 8。
- **测试**：`ui_v020_check.cjs` 57/57（新增日期菜单/正倒序/原厂协议顺序断言）、`ui_v021_check.cjs` 16/16（渐进读取与直连缩略图不重复请求，first=246ms / all=1141ms）、`ui_v030_check.cjs` 22/22（新增协议与菜单静态断言）、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit` 全部通过。

## v0.3.0 变化

- **移除蓝牙唤醒**：删除 `SonyBleWake.java`、`bleWake` 原生桥/前端按钮/日志事件，以及 Manifest 里的 `BLUETOOTH*`、`ACCESS_FINE_LOCATION`、`bluetooth_le` 权限与特性。A7C 的 BLE `8000CC00` 本就没有可用的 `CC08/CC09`，`CC02` 探测也被 `0x90` 拒绝；现在连接方式为 **NFC / 扫码 / 手动连热点**。
- **优先 5GHz 相机热点**：
  - Android 14+（API 34）：`WifiNetworkSpecifier.Builder.setPreferredChannelsFrequenciesMhz(5GHz 频率列表)`，优先 5GHz，相机只有 2.4GHz 时由系统自动回退；
  - Android 12–13（API 31）：`setBand(ScanResult.WIFI_BAND_5_GHZ)` 先只匹配 5GHz，15 秒内不可用则自动回退不限频段重试一次；
  - Android 11 及以下没有频段参数，交给系统选择。
  - 连接成功后读取 `NetworkCapabilities.getTransportInfo()` 的实际频率，在日志与提示里显示 `5GHz` / `2.4GHz`。
- **滤镜预览（原「监看预览」）**：内置预览源从 4K 改为 **2K 16 位**（`monitor_2k.raw`，2560×1440，`ZVCRAW01 flags=1`，保留 camera-linear 精度）；本地导入预览图不再限制原文件大小（原生按需采样、EXIF 旋转并缩到最长边 ≤1920，前端渐进压缩存本地）；修复「原图对比」点击后画布不刷新的问题（把对比状态纳入渲染缓存键）。
- **界面精简与图标**：App 图标换为红底白字「索创」（参考 Imaging Edge Mobile 的红色风格）；顶栏「索创」下方不再显示「传图 · LUT 管理 · 作者 Evan」副标题，作者信息保留在设置页关于。
- **APK 优化**：`monitor_2k.raw`、`monitor.raw` 使用 `ZVCRAW01 flags=1`（高字节平面 + 低字节平面，无损、解压后字节数与像素完全一致），构建时所有 assets 用 zip level 9 压缩、`d8 --release`；APK 从 4K 版的 **27,438,451 B 降到 12,864,883 B**（相对 v0.2.9 的 34,622,835 B 减少约 62.8%）。

## 功能

| 页面/组件 | 说明 |
| --- | --- |
| 传图首页（4 宫格） | 连接相机（64321）、相机相册、下载任务、已下载 |
| 连接相机 | 手动 / 扫码 / NFC 一碰；NFC 解析 A7C `application/x-sony-pmm` 的 SSID+密码，用 `WifiNetworkSpecifier` 直连热点并优先 5GHz；已移除蓝牙唤醒 |
| 相机相册 | 原厂 DLNA 协议读取；日期下拉二级菜单（根目录返回即列出全部日期并直接显示目录张数，未读也显示 `N 张`；**选中日期后只读取该日期**，其它日期在途返回丢弃、不混入列表）、正序/倒序切换；**全部 / JPG / RAW 独占格式视图**（只显示对应格式名称、徽标与下载按钮）；点击缩略图全屏放大预览（LRG→SM→TN、2×、上下张、返回键关闭）；右上角 ✓ 多选、全选、缩略图懒加载、JPG+ARW 合并卡片、搜索、`JPG / RAW / J+R` 批量下载切换；增量渲染不重复加载缩略图 |
| 下载任务 / 已下载 | 进度与保存路径（Android 10+ `下载/A7CLUT`）；已下载文件对账、点开、删除确认 |
| LUT 管理首页（4 宫格） | 滤镜预览、本地滤镜包、在线滤镜库、相机 LUT |
| 滤镜预览 | 内置 2K 预览图（`monitor_2k.raw`，2560×1440，16 位 `ZVCRAW01 flags=1`，WebGL2；失败回退 `monitor.raw` / `monitor.jpg`）、强度条（`input`/`change` 双通道读取滑块值，WebGL 立即重绘，调强度/换 Look 自动退出原图对比，原图对比不跨重启保留）、原图对比、**点击图片全屏放大（再点切换 2×）**、更换本地预览图（原图不限大小，自动缩到安全尺寸后保存）、传输到相机 |
| 本地滤镜包 | 导入/校验 `ZVLOOK01` `.bin`（≤18 Look、≤64 KiB）、18 格 Look 网格、删除确认 |
| 在线滤镜库 | 默认 jsDelivr 读取 `chanhf/zvlook-curves@main/packs/`（自动识别 packs/*.bin）；也支持 index.json 直链、GitHub 仓库/blob/tree/raw 链接与自定义地址 |
| 相机 LUT（7790） | 列表、详情 18 槽表格、上传/覆盖确认、删除确认与回落提示（默认免口令） |
| 设置 | 隐藏全局顶栏与 tab 栏；在线库地址、7790 相机 IP/端口/可选口令、DLNA 64321 地址、作者与致谢（最初单段文案）、折叠调试日志（跨重启保留最近 300 条） |

页面主题色与红色「索创」图标一致（主色 `#e31837` / 亮红 `#ff5a70`）。

## 界面修改（v0.3.0 起）

- 设置页不再提供「界面修改包」导入入口，也不再产出新的 UI 修改包；需要改界面请直接修改 `app/src/main/assets/www` 后重新构建 APK。
- 本地预览脚本 `tools/preview_ui.ps1` 仍保留，可本地起静态服务查看界面源码效果；旧版原生 UI 覆盖桥代码保留但已无前端入口。

## 源码与自由排版

| 路径 | 说明 |
| --- | --- |
| `app/src/main/assets/www/index.html` | 页面壳、两页四宫格；改按钮顺序/文案直接改 `.lut-tile` |
| `app/src/main/assets/www/css/tokens.css` | 颜色/圆角/间距 |
| `app/src/main/assets/www/css/layout.css`、`components.css` | 响应式栅格与组件样式 |
| `app/src/main/assets/www/js/config.js` | 版本、在线库地址、7790/64321 默认地址、超时、分页、存储键 |
| `app/src/main/assets/www/js/components/` | 每个 `<lut-*>` 自定义元素一个文件（预览/本地包/在线库/相机/设置/连接/相册/队列/文件/日志） |
| `app/src/main/assets/www/js/core/` | `zvlook`、`renderer`、`renderer_gl`、`monitor`、`dlna`、`camera_link`、`camera_payload`、`bridge`、`logger` 等 |
| `app/src/main/java/com/chanhf/a7clut/MainActivity.java` | WebView 壳、HTTP 桥、SAF 选文件/导入 UI zip、流式下载、NFC/扫码/Wi-Fi（5GHz 优先）、界面覆盖 |
| `.../QrScanActivity.java` | Camera2 + ZXing 扫码页 |
| `app/src/main/AndroidManifest.xml` | 权限（含 Android 16 必需的 `CHANGE_NETWORK_STATE`，已无蓝牙/精确定位权限）、NFC 过滤器 |
| `tools/build_apk.ps1` | 不依赖 Gradle 的一键打包脚本（默认 0.3.7 / versionCode 19；assets zip level 9、`d8 --release`） |
| `tools/fetch_assets.ps1` | 从 Release 下载并校验 2K 预览源 `monitor_2k.raw` |
| `tools/preview_ui.ps1`、`tools/pack_ui_editable.ps1`、`tools/ui_editable_template/` | 本地预览与 UI 可编辑包脚本 |
| `test/` | Node 单测 + Playwright UI 回归 + mock 相机 |
| `library-template/` | 在线滤镜库模板 |

## 从源码构建 APK

前置：JDK 11+、Android SDK（platform `android-36`、build-tools `36.0.0`）、Python 3（标准库即可）。脚本默认路径为 `D:\dev\jdk`、`D:\dev\android-sdk`，可用参数覆盖：

```powershell
pwsh -NoProfile -File tools\fetch_assets.ps1   # 缺少 monitor_2k.raw 时自动/手动从 Release 下载并校验 SHA-256
pwsh -NoProfile -File tools\build_apk.ps1 `
  -Jdk <JDK路径> -Sdk <Android SDK路径> -PythonExe <python.exe路径> `
  -VersionName 0.3.7 -VersionCode 19
```

流程：`aapt2 compile/link`（不打 assets）→ `javac --release 11`（classpath 含 `app/libs/zxing-core-3.5.3.jar`）→ `d8 --release` → Python 把 `classes.dex` 与 `assets/` 以 zip level 9 写入 APK → `zipalign -p 4` → `apksigner`（v2/v3）→ `release/A7C-LUT-Studio-v<版本>.apk`。

> 仓库**不包含签名密钥**。构建脚本发现 `keystore/a7clut.jks` 不存在时会自动生成一个本地测试密钥；自己构建的 APK 与 Release 官方 APK 签名不同，覆盖安装官方版前需先卸载旧版。要发正式升级包，请自行保存并复用同一密钥。

## 测试与验证

在 `android-app/` 目录运行（UI 测试脚本内的 Playwright/Edge 路径按本机环境修改）：

```powershell
node test\camera_link_unit.mjs     # NFC/扫码/PM WSC 解析
node test\dlna_unit.mjs            # DLNA/RAW 派生
node test\ui_v037_raw_filter_check.cjs # 7/7   纯 JPG 日期 RAW 筛选不误选、慢 ARW 日期丢弃、含 ARW 日期只显示 .ARW
node test\ui_v037_preview_check.cjs # 9/9   滤镜预览强度：100%/50%/0%、仅 change 事件、自动退出对比、移动端拖动
node test\ui_v030_check.cjs        # 28/28 版本 / 原厂协议与排序 / 日期只读与直接张数 / JPG·RAW 独占视图 / 放大预览 / 红色主题 / 设置页 / 预览强度修复 / 图标 / 5GHz / 2K flags=1
node test\ui_v036_check.cjs        # 22/22 JPG/RAW 独占视图与批量下载格式同步 + 日期只读、丢弃在途其它日期、直接显示张数
node test\ui_v035_check.cjs        # 23/23 JPG/RAW 筛选与日期筛选稳定性：组合筛选、筛选内预览/全选、渐进读取日期不重建
node test\ui_v034_check.cjs        # 17/17 相机相册点击放大预览：LRG→SM、2×、上下张、关闭/Esc/返回键、勾选多选
node test\ui_v032_check.cjs        # 11/11 空 SortCriteria + 升序机身尾部倒读，最新照片先出现
node test\preview_gl_check.cjs     # 9/9   2K WebGL 预览：原图对比/强度/点击放大 2×/关闭/Esc
node test\ui_v024_check.cjs        # 22/22 NFC PMM 自动直连 / 扫码 joinWifi / 版本 / 390px
node test\ui_v023_check.cjs        # 16/16 蓝牙入口移除 / 扫码直连 / J+R / NFC 冷启动
node test\ui_v022_check.cjs        # 16/16 改名/初始致谢/RAW 下载/已下载管理
node test\ui_v021_check.cjs        # 16/16 边读边显示 / 扫码 / NFC
node test\ui_v020_check.cjs        # 57/57 传图四宫格 / 日期二级菜单 / 正倒序 / 原厂协议 / 设置页 / 预览等
```

截至 v0.3.7：上述单测与 UI 回归通过（`ui_v020` 57/57、`ui_v021` 16/16、`ui_v022` 16/16、`ui_v023` 16/16、`ui_v024` 22/22、`ui_v030` 28/28、`ui_v032` 11/11、`ui_v034` 17/17、`ui_v035` 23/23、`ui_v036` 22/22、`ui_v037_raw_filter` 7/7、`ui_v037_preview` 9/9、`preview_gl` 9/9、`dlna_unit`、`camera_link_unit`）；APK `12,877,171 B`，SHA-256 `7198d4c45a746fa064653adfcd0fb86eca0d7b99fd6d59faf508e1e0f976a0d0`，v2/v3 签名通过。本机无 Android 设备也未连相机热点，日期只读、张数显示、RAW 筛选与强度拖动用 mock / 移动视口 Playwright 验证；装 APK 后可在真机确认选日期只读该日期、未读日期直接显示张数、纯 JPG 日期切 RAW 不再出现 JPG，以及套用 LUT 后强度条拖动画面即时变化。

## 已知限制

- **5GHz 优先依赖相机与手机**：相机需在菜单里把热点设为 5GHz（A7C 的 Wi‑Fi 频带设置），手机也需支持 5GHz。Android 14+ 优先设置可自动回退 2.4GHz；Android 12–13 先严格请求 5GHz，失败后约 15 秒自动回退不限频段（可能再次弹系统授权）；Android 11 及以下没有频段选择参数，只能交给系统选择。
- **蓝牙唤醒已移除**：A7C 的 `8000CC00` 无 `CC08/CC09`，5 组 `CC02` 探测均返回 GATT `0x90`；请用 NFC / 扫码 / 手动连热点。不要再给 App 申请蓝牙或精确定位权限。
- **NFC 冷启动**：相机标签带 `com.sony.playmemories.mobile` AAR，可能被 Imaging Edge Mobile 抢走；停用 IEM 或清除默认打开设置后可用；App 在前台/后台时可被分发并自动连接。A7C 的 NFC（Sony PMM）直接带 SSID/密码；若读到无凭据的 FeliCa 标签，连接页会提示改用二维码或手动连接。
- **NFC 权限**：已声明 `CHANGE_NETWORK_STATE`；若仍失败请复制设置页调试日志核对 `wifi.joinResult`。
- 接口限制：`.bin` 文件选择 ≤8 MB；更换本地预览图原文件不限大小，原生按需采样/旋转后最长边缩到 ≤1920，再交给前端压缩到本地存储上限（最终内部约 960 长边）；`httpRequest` 响应 ≤4 MB（缩略图/JSON）；流式下载无 4 MB 限制。

## 体积优化说明

- `monitor_2k.raw`：22,118,420 B，`ZVCRAW01 flags=1` 高/低字节平面排列，2560×1440 16 位 camera-linear；APK 内 zip level 9 压缩后约 11.8 MB（如仍用 4K 49.7 MB 源，压缩后约 26.4 MB）。
- `monitor.raw`：924,500 B，同样转成 `flags=1`，APK 内压缩后约 0.48 MB。
- `classes.dex` 约 0.53 MB（含 ZXing core），已用 `d8 --release`；不再包含 `SonyBleWake` 与 BLE 桥。
- 2K 源仍是 APK 最大资产（占压缩包约 92%）；如只追求极小安装包，可自行删除 `monitor_2k.raw`（会回退 480p 预览）。

## 上游致谢

- **edwardvon**：`a7c_custom_lut`（GPL-3.0）与 `a7c_lut_studio` — LUT 管线/渲染链、ZVLOOK 格式、7790 语义参考
- **kalicyh**：`ImagingEdge-Next`（MIT）— DLNA 与扫码解析参考
- **Zephyr73**：`SonyCompanion`（GPL-3.0）— BLE 协议文档/流程参考（v0.2.x 蓝牙唤醒曾据此实现，v0.3.0 已移除）
- **nolan2628**：`ZVE10-Plugin`（GPL-3.0）— 参考
- **chanhf/zvc-lut-library**：在线滤镜库
- **HYPOXIC**：Sony BLE 协议文章
- **王总、郑星星儿、cmsang，以及 a7c 交流群开发者们** — 感谢他们夜以继日的开发和测试

完整声明见根目录 [`NOTICE.md`](../NOTICE.md)，许可见 [`LICENSE`](../LICENSE)（GPL-3.0）。作者：Evan（`chanhf`）。