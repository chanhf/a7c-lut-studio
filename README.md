# 索创 · A7C LUT Studio（Sony ILCE-7C / FW 2.03）

把「相机 RAW 无线传图 + 机内 LUT 管理 + 手机滤镜预览」串起来的一套工具，仓库包含两个独立目录：

| 目录 | 内容 | 运行位置 |
| --- | --- | --- |
| [`camera-module/`](camera-module/) | SMOD v2 机身模组 `导图与LUT.mod`（DLNA RAW 补丁 + 7790 LUT/SD 卡管理）源码、构建脚本、成品模块与 SD 卡网页 | Sony ILCE-7C（A7C），固件 **2.03** |
| [`android-app/`](android-app/) | Android App「索创」完整工程：WebView 壳 + 本地 HTML5 自定义组件、LUT 预览渲染、DLNA 传图、NFC/扫码连热点（优先 5GHz）、在线滤镜库 | Android 7.0+ 手机 |

> 部署请直接看 **[AI_DEPLOY.md](AI_DEPLOY.md)**（给 AI 助手 / 人工都可照着做的分步部署说明）。
> 遇到问题可在 `AI_DEPLOY.md` 的「排错」和「回滚」里按步骤处理。

## 当前版本

- **手机 App「索创」v0.3.8**（包名 `com.chanhf.a7clut`，versionCode 20，12,877,171 B，SHA-256 `96e5a240fdaecd473c76cc75c06b1808a161007bc25413d4e606ca21cf0323aa`）。
- **机身模组「导图与LUT.mod」**：49,808 B，SHA-256 `0f837161e7ad4b39457158c46eff0016ca36576e197aeda58f55bc690249d300`（本轮未改动机身模组）。

## 功能概览

- **相机端「导图与LUT」**：一个模块开关同时管理 DLNA RAW 导图（64321）与 LUT 7790 网页管理；默认免口令，可在 `SD卡/ZVC/CONFIG.TXT` 设置 6 位可选口令。
- **手机 App「索创」**：
  - **传图**：连接相机（DLNA 64321）后边读边显示相机相册缩略图；支持日期二级菜单与正序/倒序、按日期按需只读（未读日期直接显示张数）、JPG/RAW 独占格式筛选（全部 / JPG / RAW）、JPG/RAW 多选批量下载、下载任务与已下载文件管理（点开 / 删除）。
  - **相机相册放大预览**：点缩略图全屏放大（优先 LRG，回退 SM/TN），支持点击 2× 放大与滚动、上一张/下一张、Esc/返回键关闭；**v0.3.8 新增顶部「选择 / 已选 ✓」按钮**，放大时即可选择或取消当前照片，切换照片自动同步按钮状态，关闭后保留选择可直接批量下载。
  - **滤镜预览**：内置 2K 16 位 camera-linear 预览源（2560×1440，WebGL2 优先），支持 Look 切换与强度百分比调节、原图对比（本次会话临时状态，调强度/换 Look 自动退出对比）、点击图片全屏放大、本地预览图导入（不限原图大小，自动采样/旋转/缩放）。
  - **LUT 管理**：本地 `.bin` 导入、18 Look 内置包、在线滤镜库（jsDelivr 读取 `chanhf/zvc-lut-library`）、相机 LUT 上传/覆盖/删除（带确认）与详情查看。
  - **连接方式**：手动连相机 Wi‑Fi、扫码连接、NFC 解析 `application/x-sony-pmm` 自动连热点；**优先 5GHz 相机热点**；**蓝牙唤醒已移除**（v0.3.0 起，A7C 的 CC02 路径无法打开热点）。
  - **界面**：红色「索创」主题与红底白字应用图标；顶栏仅显示「索创」；设置页无顶栏、无「界面修改包」入口，致谢保留为最初文案；修改界面需改源码后重新构建 APK（不再支持 App 内导入 UI 修改包）。
- **在线滤镜库**：`https://github.com/chanhf/zvc-lut-library`（App 默认从 jsDelivr 读取索引）。

## 下载

到本仓库 **Releases** 下载 **v0.3.8**：

| 文件 | 说明 |
| --- | --- |
| `A7C-LUT-Studio-v0.3.8.apk` | 索创 App（包名 `com.chanhf.a7clut`，versionCode 20，v2/v3 签名，12,877,171 B） |
| `A7C-LUT-Studio-v0.3.8-deploy.zip` | 部署合集：APK + 机身模组 + SD 卡网页 + 文档 |
| `monitor_2k.raw` | 2K 预览源（22,118,420 B，2560×1440 16 位，`ZVCRAW01 flags=1` 无损格式；仅从源码重新构建 APK 时需要，`tools/fetch_assets.ps1` 会自动下载） |
| 仓库 `camera-module/release/导图与LUT.mod` | 相机模组（也可在仓库直接下载） |

关键校验值（SHA-256）：

- `导图与LUT.mod`：`0f837161e7ad4b39457158c46eff0016ca36576e197aeda58f55bc690249d300`（49,808 字节）
- `A7C-LUT-Studio-v0.3.8.apk`：`96e5a240fdaecd473c76cc75c06b1808a161007bc25413d4e606ca21cf0323aa`（12,877,171 字节）
- `monitor_2k.raw`：`b2b90ed4159c830996735bcaabab0e970d403365089d69c5b26c040f3f41d3d5`（22,118,420 字节）

## 快速开始

1. **相机端**：移除旧的 `E:\mods\文件共享.mod` → 把 `camera-module/release/导图与LUT.mod` 放到相机 `E:\mods\` → 把 `camera-module/SD卡/ZVC/` 下的 `INDEX.HTM`、`APP.JS`、`STYLE.CSS` 放到 SD 卡根目录 `ZVC` 文件夹 → 插卡开机，确认「导图与LUT」启用。
2. **手机端**：安装 `A7C-LUT-Studio-v0.3.8.apk` → 相机菜单把「发送到智能手机」打开并选择 5GHz 频段（如相机支持）→ 连接相机热点（NFC / 扫码 / 系统 Wi‑Fi）→ 打开「索创」→ 传图首页「连接相机」或「相机相册」。
3. **验证 LUT 网页**：浏览器打开 `http://192.168.122.1:7790/`（以实际相机网关为准），应自动连上并列出 `ZVC` 里的 `.bin` 包。
4. 完整流程、验收项、回滚与常见问题见 **[AI_DEPLOY.md](AI_DEPLOY.md)**。

## 版本亮点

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
│  ├─ release/导图与LUT.mod    # 成品模块（49,808 B）
│  ├─ SD卡/ZVC/               # 7790 网页资源（INDEX.HTM / APP.JS / STYLE.CSS）
│  ├─ src/                    # 模组 C / 汇编源码
│  ├─ tools/                  # build_dlna_mod.py / test_arena_free.py
│  ├─ offsets/maps_live35.txt # 构建会话内存映射
│  └─ docs/DEVELOPMENT_NOTES.md
└─ android-app/               # 手机 App「索创」v0.3.8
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

- **v0.3.8 / v0.3.7 / v0.3.6 / v0.3.5 / v0.3.4**：已通过本地 mock/UI 回归（`android-app/test/` 共 14 个 UI/渲染套件与 `dlna_unit`、`camera_link_unit`）；**v0.3.8 放大预览选择按钮、v0.3.7 日期按需读取/张数与强度调节、v0.3.6/0.3.5 筛选与日期菜单、v0.3.4 放大预览待用户真机确认**。
- **v0.3.0**：移除蓝牙唤醒并清理相关权限/代码；相机热点优先 5GHz（API 34+ 首选频率、API 31–33 严格 5GHz 后自动回退、Android 11 及以下交给系统）；红色「索创」图标与精简顶栏；**真机覆盖安装/图标与顶栏、5GHz/2.4GHz 回退、大图导入待确认**（本机无 Android 设备）。
- **机身模组**：最新 `0f837161…`（修复模块 OFF 卡死）已通过构建与主机侧回归，**OFF/ON 切换待真机复测**；模块只做运行时内存补丁与 SD `ZVC` 读写，不写系统分区/flash/启动链。
- **A7C 蓝牙唤醒**：GATT `8000CC00` 无 `CC08/CC09`，试写的 5 组 `CC02` 命令均被相机以 `0x90` 拒绝；**v0.3.0 起已移除蓝牙唤醒代码与权限**，A7C 当前依靠 NFC / 扫码 / 手动连接热点。
- **5GHz 优先**：依赖相机把热点设为 5GHz 且手机支持 5GHz；Android 12–13 严格 5GHz 超时约 15 秒后回退不限频段，可能再次弹系统连接授权；Android 11 及以下无频段参数。
- **NFC 冷启动**：A7C 标签带 `android.com:pkg = com.sony.playmemories.mobile`，系统可能优先拉起 Imaging Edge Mobile；需停用 IEM 或清除默认打开设置，让「索创」接管。

## 上游致谢

本项目站在很多公开资料与开源项目之上，感谢原作者与社区（详见 [`NOTICE.md`](NOTICE.md)）：

- **edwardvon**：`a7c_custom_lut`（GPL-3.0，LUTMGR 7790 网页管理与 LUT 管线/渲染链、DLNA RAW 两处补丁语义）与 `a7c_lut_studio`（渲染/打包格式参考）
- **kalicyh**：`ImagingEdge-Next`（MIT，DLNA 协议流程与扫码解析参考）
- **Zephyr73**：`SonyCompanion`（GPL-3.0，Sony BLE `8000CC00` 协议文档与流程参考；v0.2.x 蓝牙唤醒曾据此实现，v0.3.0 已移除）
- **nolan2628**：`ZVE10-Plugin`（GPL-3.0，参考）
- **chanhf**：`zvc-lut-library`（在线滤镜库）
- **HYPOXIC**：《Sony Camera BLE Control Protocol》技术文章
- 特别感谢 **王总、郑星星儿、cmsang，以及 a7c 交流群开发者们** 夜以继日的开发和测试。

## 许可

本项目以 **GPL-3.0** 发布（与上游 `edwardvon/a7c_custom_lut`、`Zephyr73/SonyCompanion` 保持一致）；第三方组件与资料按其原许可证归属原作者，详见 [`NOTICE.md`](NOTICE.md) 与 [`LICENSE`](LICENSE)。

作者：**Evan**（`chanhf`）