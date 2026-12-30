# 索创 · A7C LUT Studio（Sony ILCE-7C / FW 2.03）

把「相机 RAW 无线传图 + 机内 LUT 管理 + 手机滤镜预览」串起来的一套工具，仓库包含以下独立目录：

| 目录 | 内容 | 运行位置 |
| --- | --- | --- |
| [`camera-module/`](camera-module/) | SMOD v2 机身模组 `导图与LUT.mod`（DLNA RAW 补丁 + 7790 LUT/SD 卡管理 + PHONELINK 蓝牙唤醒）源码、构建脚本、成品模块与 SD 卡网页 | Sony ILCE-7C（A7C），固件 **2.03** |
| [`android-app/`](android-app/) | Android App「索创」完整工程：WebView 壳 + 本地 HTML5 自定义组件、LUT 预览渲染、DLNA 传图、NFC/扫码/蓝牙唤醒连热点（优先 5GHz）、在线滤镜库 | Android 7.0+ 手机 |
| [`camera-module/wifi5g/`](camera-module/wifi5g/) | 扩展模组「5G解锁」`WiFi5G.mod`（A7C FW 2.03 解锁 5GHz Wi‑Fi 热点，0 hook 纯 Backup 写键）源码、构建脚本、成品模块与说明 | Sony ILCE-7C（A7C），固件 **2.03** |

> 部署请直接看 **[AI_DEPLOY.md](AI_DEPLOY.md)**（给 AI 助手 / 人工都可照着做的分步部署说明）。
> 遇到问题可在 `AI_DEPLOY.md` 的「排错」和「回滚」里按步骤处理。

## 当前版本

- **手机 App「索创」v0.3.11**（包名 `com.chanhf.a7clut`，versionCode 23，12,889,459 B，SHA-256 `efa8398a5f08d291773b0ff86dd569ac162bf4b7a65b9cadea75b0b5e21220f4`）。
- **机身模组「导图与LUT.mod」**：53,424 B，SHA-256 `f2eadaa9df3250063f2524ea782ca76f1d959227776c37303887dc67fff60591`（新增 PHONELINK 路线 B 蓝牙唤醒；与 App v0.3.9+ 配套）。
- **扩展模组「5G解锁」v3（`WiFi5G.mod`）**：996 B，SHA-256 `7099be580ced8f0ab240b72c94aca1b859a08a3933a31d4324bfa0b25b6debc6`（0 hook 纯 Backup 写键；A7C 2.03 解锁 5GHz 热点与「Wi‑Fi 频段」菜单，实测 5GHz ch153 / 802.11ac；与 `导图与LUT.mod` 可并存）。

## 功能概览

- **5GHz Wi‑Fi 解锁（可选扩展模组「5G解锁」）**：`camera-module/wifi5g/release/WiFi5G.mod` 与 `导图与LUT.mod` 相互独立可并存；启用后 A7C 2.03 的「发送到智能手机」热点可在 5GHz（实测 ch153，802.11ac）工作，并显示「Wi‑Fi 频段」菜单；关闭模块即按原值回滚。
- **相机端「导图与LUT」**：一个模块开关同时管理 DLNA RAW 导图（64321）、LUT 7790 网页管理与 PHONELINK 蓝牙唤醒（BLE 写钩子触发打开相机热点）；默认免口令，可在 `SD卡/ZVC/CONFIG.TXT` 设置 6 位可选口令。
- **手机 App「索创」**：
  - **传图**：连接相机（DLNA 64321）后边读边显示相机相册缩略图；支持日期二级菜单与正序/倒序、按日期按需只读（未读日期直接显示张数）、JPG/RAW 独占格式筛选（全部 / JPG / RAW）、JPG/RAW 多选批量下载、下载任务与已下载文件管理（点开 / 删除）。
  - **相机相册放大预览**：点缩略图全屏放大（优先 LRG，回退 SM/TN），支持点击 2× 放大与滚动、上一张/下一张、Esc/返回键关闭；**v0.3.8 新增顶部「选择 / 已选 ✓」按钮**，放大时即可选择或取消当前照片，切换照片自动同步按钮状态，关闭后保留选择可直接批量下载。
  - **滤镜预览**：内置 2K 16 位 camera-linear 预览源（2560×1440，WebGL2 优先），支持 Look 切换与强度百分比调节、原图对比（本次会话临时状态，调强度/换 Look 自动退出对比）、点击图片全屏放大、本地预览图导入（不限原图大小，自动采样/旋转/缩放）。
  - **LUT 管理**：本地 `.bin` 导入、18 Look 内置包、在线滤镜库（默认 jsDelivr 读取 `chanhf/zvlook-curves@main/packs/`，自动识别 `packs/*.bin`，当前为 VSCO1–5）、相机 LUT 上传/覆盖/删除（带确认）与详情查看。
  - **连接方式**：手动连相机 Wi‑Fi、扫码连接、NFC 解析 `application/x-sony-pmm`、**蓝牙唤醒并连接**（v0.3.9 恢复，需搭配新版 PHONELINK 模组：App 订阅 `CC05/CC01/CC02` 触发模组打开相机传输界面与热点，静默读取 `CC06/CC07` 凭据后自动切 Wi‑Fi）→ **优先 5GHz 相机热点**。
  - **界面**：红色「索创」主题与红底白字应用图标；顶栏仅显示「索创」；设置页无顶栏、无「界面修改包」入口，致谢保留为最初文案；修改界面需改源码后重新构建 APK（不再支持 App 内导入 UI 修改包）。
- **在线滤镜库**：`https://github.com/chanhf/zvlook-curves` 的 `packs/` 目录（App 默认经 jsDelivr 读取目录列表并下载 `.bin` 包）。

## 下载

到本仓库 **Releases** 下载 **v0.3.11**：

| 文件 | 说明 |
| --- | --- |
| `A7C-LUT-Studio-v0.3.11.apk` | 索创 App（包名 `com.chanhf.a7clut`，versionCode 23，v2/v3 签名，12,889,459 B） |
| `A7C-LUT-Studio-v0.3.11-deploy.zip` | 部署合集：APK + 机身模组 + SD 卡网页 + 文档 |
| `monitor_2k.raw` | 2K 预览源（22,118,420 B，2560×1440 16 位，`ZVCRAW01 flags=1` 无损格式；仅从源码重新构建 APK 时需要，`tools/fetch_assets.ps1` 会自动下载） |
| 仓库 `camera-module/release/导图与LUT.mod` | 相机模组（也可在仓库直接下载） |

关键校验值（SHA-256）：

- `导图与LUT.mod`：`f2eadaa9df3250063f2524ea782ca76f1d959227776c37303887dc67fff60591`（53,424 字节）
- `A7C-LUT-Studio-v0.3.11.apk`：`efa8398a5f08d291773b0ff86dd569ac162bf4b7a65b9cadea75b0b5e21220f4`（12,889,459 字节）
- `monitor_2k.raw`：`b2b90ed4159c830996735bcaabab0e970d403365089d69c5b26c040f3f41d3d5`（22,118,420 字节）

## 快速开始

1. **相机端**：移除旧的 `E:\mods\文件共享.mod` → 把 `camera-module/release/导图与LUT.mod` 放到相机 `E:\mods\` → 把 `camera-module/SD卡/ZVC/` 下的 `INDEX.HTM`、`APP.JS`、`STYLE.CSS` 放到 SD 卡根目录 `ZVC` 文件夹 → 插卡开机，确认「导图与LUT」启用。
2. **手机端**：安装 `A7C-LUT-Studio-v0.3.11.apk` → 相机菜单「网络 → 蓝牙」开启蓝牙（首次可在手机系统蓝牙配对相机，或在 App 内点「蓝牙唤醒并连接」）→ 打开「索创」→ 传图首页「连接相机」或「相机相册」。连接可用蓝牙唤醒、NFC、扫码或系统 Wi‑Fi；相机热点频段优先 5GHz。
3. **验证 LUT 网页**：浏览器打开 `http://192.168.122.1:7790/`（以实际相机网关为准），应自动连上并列出 `ZVC` 里的 `.bin` 包。
4. 完整流程、验收项、回滚与常见问题见 **[AI_DEPLOY.md](AI_DEPLOY.md)**。

## 版本亮点

- **扩展模组「5G解锁」v3（2026-12-30）**：新增 `camera-module/wifi5g/release/WiFi5G.mod`（996 B，0 hook，13 个 Backup 键，真机实测 5GHz ch153 / 802.11ac）；方案移植自 **nolan2628/ZVE10-Plugin** `src/zvp_wifi5g.c`（GPL-3.0），详见 `camera-module/wifi5g/README.md`。
- **v0.3.11**：默认在线滤镜库改为 `chanhf/zvlook-curves@main/packs/`（无 `index.json` 时自动走 jsDelivr 目录列表识别 `packs/*.bin`，VSCO1–5）；精简连接页说明/提示文字；新增 `library_dir_check.mjs` 与 `ui_v039_check.cjs` 13/13，全部回归通过。
- **v0.3.10**：蓝牙轮询日志改为仅写 logcat，不再刷界面/状态行；相机传输界面唤醒后自动静默读热点凭据并优先连 5GHz。
- **v0.3.9**：恢复蓝牙唤醒并连接（`SonyBleWake.java`、权限与前端按钮、FeliCa 自动回退）；配合新版模组 PHONELINK 路线 B，CC06/CC07 读取 SSID/密码后自动连热点。
- **v0.3.8**：相机相册放大预览页增加「选择 / 已选 ✓」按钮，支持预览中直接选图/取消选择并同步相册与批量下载；新增 `ui_v038_check.cjs` 8/8 与全量回归通过。
- **v0.3.7**：选定日期后只读取该日期（旧日期在途请求丢弃、已读不重复读）；日期下拉直接显示张数；修复套用 LUT 后调强度百分比无效；修复 RAW 筛选把纯 JPG 日期照片筛出来。
- **v0.3.6**：JPG/RAW 改为独占格式视图（名称/徽标/下载按钮/批量格式联动）；日期目录边读边列出并显示张数。
- **v0.3.5**：新增 JPG/RAW 筛选、筛选与日期/搜索/排序/全选/批量下载/预览联动。
- **v0.3.4**：相机相册点击放大预览（LRG/SM、2×、上下张、关闭/返回键）。
- **v0.3.0**：移除蓝牙唤醒与权限；优先 5GHz 相机热点；滤镜预览切换到 2K 16 位源、支持本地大图导入、修复原图对比不刷新；红色「索创」图标与精简顶栏；APK 从 34.6 MB 精简到约 12.9 MB。
- 更早版本与逐条细节见 [`CHANGELOG.md`](CHANGELOG.md) 与 [`android-app/CHANGELOG.md`](android-app/CHANGELOG.md)。

## 目录结构

```text
a7c-lut-studio/
├─ README.md                  # 本说明
├─ AI_DEPLOY.md               # 给 AI 助手的部署说明（含验收/排错/回滚）
├─ NOTICE.md                  # 上游致谢与第三方许可证说明
├─ CHANGELOG.md               # 版本更新记录
├─ LICENSE                    # GPL-3.0
├─ camera-module/             # 机身模组（A7C FW 2.03）
│  ├─ README.md
│  ├─ release/导图与LUT.mod    # 成品模块（53,424 B）
│  ├─ SD卡/ZVC/               # 7790 网页资源（INDEX.HTM / APP.JS / STYLE.CSS）
│  ├─ src/                    # 模组 C / 汇编源码
│  ├─ tools/                  # build_dlna_mod.py / test_arena_free.py
│  ├─ offsets/maps_live35.txt # 构建会话内存映射
│  ├─ docs/DEVELOPMENT_NOTES.md
│  └─ wifi5g/                 # 扩展模组「5G解锁」（WiFi5G.mod 996 B）
│     ├─ release/WiFi5G.mod
│     ├─ tools/build_wifi5g_mod.py
│     └─ README.md
└─ android-app/               # 手机 App「索创」v0.3.11
   ├─ README.md
   ├─ app/                    # Android 工程源码（Java / Manifest / assets/www）
   ├─ app/libs/zxing-core-3.5.3.jar
   ├─ tools/                  # build_apk.ps1 / fetch_assets.ps1 / preview_ui.ps1 等
   ├─ test/                   # Node 单测 + Playwright UI 回归 + mock
   └─ library-template/       # 在线滤镜库模板（chanhf/zvc-lut-library）
```

## 构建概览

- **机身模组**：需要 zig（ARM Thumb-2）、Python 3 + pyelftools、`mt2mod.py`，以及来自你自己相机固件的 `fw/libdl-2.11.2.so`、`fw/libObj.so`、`fw/libInfraFsys.so`（本仓库不附带 Sony 固件二进制）。详见 [`camera-module/README.md`](camera-module/README.md)。
- **手机端**：需要 JDK 11+、Android SDK（platform `android-36`、build-tools `36.0.0`）、Python 3；`tools/build_apk.ps1` 不依赖 Gradle，缺少 `monitor_2k.raw` 时会调用 `tools/fetch_assets.ps1` 从 Release 下载并校验。仓库不含签名密钥，构建脚本缺密钥时会自动生成本地测试密钥；自己构建的 APK 与官方签名不同，覆盖安装前需先卸载旧版。详见 [`android-app/README.md`](android-app/README.md)。

## 当前状态与限制（请以真机为准）

- **v0.3.11 / v0.3.10 / v0.3.9**：已通过本地 mock/UI 回归（`ui_v020` 57/57、`ui_v030` 30/30、`ui_v039` 13/13、`library_dir_check.mjs` 及全部 UI/渲染/单元套件）；用户已真机反馈 v0.3.10 蓝牙唤醒可用，v0.3.11 新在线滤镜库与精简提示待真机确认。
- **v0.3.0**：移除蓝牙唤醒并清理相关权限/代码；相机热点优先 5GHz（API 34+ 首选频率、API 31–33 严格 5GHz 后自动回退、Android 11 及以下交给系统）；红色「索创」图标与精简顶栏；**真机覆盖安装/图标与顶栏、5GHz/2.4GHz 回退、大图导入待确认**（本机无 Android 设备）。
- **机身模组**：最新 `f2eadaa9…`（53,424 B，新增 `src/pl_link.c` PHONELINK 路线 B，运行期自装 `libInfraBluetoothLowEnergy.so+0x2523c` BLE 写钩子）已通过构建与静态核对；只做运行时内存补丁与 SD `ZVC` 读写，不写系统分区/flash/启动链。作为蓝牙唤醒兜底，旧 `文件共享.mod` 仍必须先移走。
- **A7C 蓝牙唤醒**：v0.3.9 起恢复，需同时部署新版 `导图与LUT.mod` 并在相机开启蓝牙；App 订阅 `CC05/CC01/CC02` 通知触发模组 PHONELINK 打开相机传输界面与热点，再读取 `CC06/CC07` 热点凭据并自动切 Wi‑Fi（5GHz 优先）。用户已真机验证可用；若未部署新模组或相机蓝牙关闭则仍可用 NFC / 扫码 / 手动热点。
- **5GHz 优先**：依赖相机把热点设为 5GHz 且手机支持 5GHz；Android 12–13 严格 5GHz 超时约 15 秒后回退不限频段，可能再次弹系统连接授权；Android 11 及以下无频段参数。
- **NFC 冷启动**：A7C 标签带 `android.com:pkg = com.sony.playmemories.mobile`，系统可能优先拉起 Imaging Edge Mobile；需停用 IEM 或清除默认打开设置，让「索创」接管。

## 上游致谢

本项目站在很多公开资料与开源项目之上，感谢原作者与社区（详见 [`NOTICE.md`](NOTICE.md)）：

- **edwardvon**：`a7c_custom_lut`（GPL-3.0，LUTMGR 7790 网页管理与 LUT 管线/渲染链、DLNA RAW 两处补丁语义）与 `a7c_lut_studio`（渲染/打包格式参考）
- **kalicyh**：`ImagingEdge-Next`（MIT，DLNA 协议流程与扫码解析参考）
- **Zephyr73**：`SonyCompanion`（GPL-3.0，Sony BLE `8000CC00` 特征/协议流程参考；v0.3.9 恢复的 `SonyBleWake.java` 据其思路实现）
- **edwardvon**：`a7c_custom_lut` 中 `phonelink` 路线 B（BLE 写钩子触发相机热点）参考
- **chanhf**：`zvlook-curves`（默认在线滤镜库 `packs/*.bin`）
- **nolan2628**：`ZVE10-Plugin`（GPL-3.0）— 扩展模组「5G解锁」直接基于其 `src/zvp_wifi5g.c` 的 5GHz 开关方案适配 A7C FW 2.03（`0x01071C54` 频段菜单、`0x013E0061` 频段/信道、`0x00A5000B/0C` NVRAM 选择等）；亦为机身模组移植与格式思路参考
- **chanhf**：`zvc-lut-library`（在线滤镜库模板/历史索引）
- **HYPOXIC**：《Sony Camera BLE Control Protocol》技术文章
- 特别感谢 **王总、郑星星儿、cmsang，以及 a7c 交流群开发者们** 夜以继日的开发和测试。

## 许可

本项目以 **GPL-3.0** 发布（与上游 `edwardvon/a7c_custom_lut`、`Zephyr73/SonyCompanion` 保持一致）；第三方组件与资料按其原许可证归属原作者，详见 [`NOTICE.md`](NOTICE.md) 与 [`LICENSE`](LICENSE)。

作者：**Evan**（`chanhf`）