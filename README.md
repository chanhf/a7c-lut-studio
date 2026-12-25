# 索创 · A7C LUT Studio（Sony ILCE-7C / FW 2.03）

把「相机 RAW 无线传图 + 机内 LUT 管理 + 手机监看预览」串起来的一套工具，包含两个独立目录：

| 目录 | 内容 | 运行位置 |
| --- | --- | --- |
| [`camera-module/`](camera-module/) | SMOD v2 机身模组 `导图与LUT.mod`（DLNA RAW 补丁 + 7790 LUT/SD 卡管理）源码、构建脚本、成品模块与 SD 卡网页 | Sony ILCE-7C（A7C），固件 **2.03** |
| [`android-app/`](android-app/) | Android App「索创」完整工程：WebView 壳 + 本地 HTML5 自定义组件、LUT 预览渲染、DLNA 传图、NFC/扫码连热点（优先 5GHz）、在线滤镜库 | Android 7.0+ 手机 |

> 部署请直接看 **[AI_DEPLOY.md](AI_DEPLOY.md)**（给 AI 助手 / 人工都可照着做的分步部署说明）。
> 遇到问题可在 `AI_DEPLOY.md` 的「排错」和「回滚」里按步骤处理。

## 功能概览

- **相机端「导图与LUT」**：一个模块开关同时管理 DLNA RAW 导图（64321）与 LUT 7790 网页管理；默认免口令，可在 `SD卡/ZVC/CONFIG.TXT` 设置 6 位可选口令。
- **手机 App「索创」**：
  - **传图**：连接相机（DLNA 64321）、相机相册缩略图、多选下载 JPG/RAW、下载任务与已下载管理；默认最新日期在前。
  - **LUT 管理**：内置 4K 监看预览（WebGL2）、强度条、原图对比、本地 `.bin` 导入、在线滤镜库、相机 LUT 上传/覆盖/删除。
  - **连接方式**：手动连相机 Wi‑Fi、扫码连接、NFC 贴标签解析 `application/x-sony-pmm` 自动连热点；**优先 5GHz 相机热点**；**v0.3.0 已彻底移除蓝牙唤醒**（A7C 的 CC02 协议无法打通，见下）。
  - **免安卓环境改界面（v0.2.9 起）**：在电脑改 HTML/CSS/JS → 打包 zip → App 设置里「导入 UI 修改包」即可生效，无需重新编译 APK。
  - **APK 精简（v0.3.0）**：移除蓝牙代码/权限、4K 监看源无损重排 + zip level 9；APK 从 34.6 MB 降到 **27.4 MB**（-20.7%）。
- **在线滤镜库**：`https://github.com/chanhf/zvc-lut-library`（App 默认从 jsDelivr 读取索引）。

## 下载

到本仓库 **Releases** 下载（推荐 **v0.3.0**）：

| 文件 | 说明 |
| --- | --- |
| `A7C-LUT-Studio-v0.3.0.apk` | 索创 App（包名 `com.chanhf.a7clut`，versionCode 12，v2/v3 签名，27.4 MB） |
| `Suochuang-UI-editable-v0.3.0.zip` | 不需要 Android 环境就能改界面的源码包（含本地预览/打包脚本；本地打包输出名为 `索创-UI可编辑包-v0.3.0.zip`，内容相同；GitHub 资产名仅支持 ASCII） |
| `A7C-LUT-Studio-v0.3.0-deploy.zip` | 手机 App + 机身模组 + SD 卡网页 + 文档的部署合集 |
| `monitor_4k.raw` | 4K 监看源（49.7 MB，`ZVCRAW01 flags=1` 无损格式，超出 Git API 限制；仅从源码重新构建 APK 时需要，`tools/fetch_assets.ps1` 会自动下载） |
| 仓库 `camera-module/release/导图与LUT.mod` | 相机模组（也可在仓库直接下载） |

关键校验值（SHA-256）：

- `导图与LUT.mod`：`0f837161e7ad4b39457158c46eff0016ca36576e197aeda58f55bc690249d300`（49,808 字节）
- `A7C-LUT-Studio-v0.3.0.apk`：`8547aa95640c2f0b28a6079eccc711dbfdf33b785cadf2a8831970112d9943fd`（27,438,451 字节）
- `Suochuang-UI-editable-v0.3.0.zip`：`360cbd2f0920062a153707109ff92de00a2fc00a8a7879bc700e4b1dae1b6166`（771,984 字节）
- `monitor_4k.raw`：`84ba281be9357f61ff06ea3e7e1fc85c49abc8dec92135a0cee4595431c7c191`（49,766,420 字节）

## 快速开始

1. **相机端**：移除旧的 `E:\mods\文件共享.mod` → 把 `camera-module/release/导图与LUT.mod` 放到相机 `E:\mods\` → 把 `camera-module/SD卡/ZVC/` 下的 `INDEX.HTM`、`APP.JS`、`STYLE.CSS` 放到 SD 卡根目录 `ZVC` 文件夹 → 插卡开机，确认「导图与LUT」启用。
2. **手机端**：安装 `A7C-LUT-Studio-v0.3.0.apk` → 相机菜单把「发送到智能手机」打开并选择 5GHz 频段（如相机支持）→ 连接相机热点（NFC / 扫码 / 系统 Wi‑Fi）→ 打开「索创」→ 传图首页「连接相机」或「相机相册」。
3. **验证 LUT 网页**：浏览器打开 `http://192.168.122.1:7790/`（以实际相机网关为准），应自动连上并列出 `ZVC` 里的 `.bin` 包。
4. 完整流程、验收项、回滚与常见问题见 **[AI_DEPLOY.md](AI_DEPLOY.md)**。

## 免安卓环境修改界面（v0.2.9 起，v0.3.0 同步界面）

1. 下载 `Suochuang-UI-editable-v0.3.0.zip` 并解压（`index.html`、`css/`、`js/`、`assets/` 均在根目录）。
2. 用任意文本编辑器修改；Windows 可运行 `预览界面.ps1` 在浏览器预览（`http://127.0.0.1:8765/index.html`）。
3. 运行 `打包UI修改包.ps1` 生成 `ui-mod.zip`（或手动把界面文件压成 zip，确保 `index.html` 在 zip 根目录）。
4. 把 zip 发到手机 → App 右上角「设置」→「界面修改包（免安卓环境）」→「导入 UI 修改包 (.zip)」→ 自动重载生效；点「清除界面覆盖」恢复 APK 内置界面。
5. 也可手动把文件复制到 `/sdcard/Android/data/com.chanhf.a7clut/files/ui/`（Android 11+ 文件管理器可能受限，优先用 App 内导入）。

详见 [`android-app/README.md`](android-app/README.md) 与可编辑包内 `使用说明.md`。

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
└─ android-app/               # 手机 App「索创」v0.3.0
   ├─ README.md
   ├─ app/                    # Android 工程源码（Java / Manifest / assets/www）
   ├─ app/libs/zxing-core-3.5.3.jar
   ├─ tools/                  # build_apk.ps1 / fetch_assets.ps1 / preview_ui.ps1 / pack_ui_editable.ps1 / ui_editable_template
   ├─ test/                   # Node 单测 + Playwright UI 回归 + mock
   └─ library-template/       # 在线滤镜库模板（chanhf/zvc-lut-library）
```

## 构建概览

- **机身模组**：需要 zig（ARM Thumb-2）、Python 3 + pyelftools、`mt2mod.py`，以及来自你自己相机固件的 `fw/libdl-2.11.2.so`、`fw/libObj.so`、`fw/libInfraFsys.so`（本仓库不附带 Sony 固件二进制）。详见 [`camera-module/README.md`](camera-module/README.md)。
- **手机 App**：需要 JDK 11+、Android SDK（platform `android-36`、build-tools `36.0.0`）、Python 3；`tools/build_apk.ps1` 不依赖 Gradle，缺少 `monitor_4k.raw` 时会调用 `tools/fetch_assets.ps1` 从 Release 下载并校验。仓库不含签名密钥，构建脚本缺密钥时会自动生成本地测试密钥；自己构建的 APK 与官方签名不同，覆盖安装前需先卸载旧版。详见 [`android-app/README.md`](android-app/README.md)。

## 当前状态与限制（请以真机为准）

- **v0.3.0**：移除蓝牙唤醒并清理相关权限/代码；相机热点优先 5GHz（API 34+ 首选频率、API 31–33 严格 5GHz 后自动回退、Android 11 及以下交给系统）；监看源 flags=1 无损重排 + zip level 9，APK 27,438,451 B（v0.2.9 为 34,622,835 B）；构建与 mock/单测全通过，**真机覆盖安装、5GHz/2.4GHz 回退实际行为待确认**（本机无 Android 设备）。
- **v0.2.9**：新增 App 内导入/清除 UI 修改包（编译通过、mock 回归通过）；**尚未真机验证**导入 zip 的实际体验。
- **机身模组**：最新 `0f837161…`（修复模块 OFF 卡死）已通过构建与主机侧回归，**OFF/ON 切换待真机复测**；模块只做运行时内存补丁与 SD `ZVC` 读写，不写系统分区/flash/启动链。
- **A7C 蓝牙唤醒**：GATT `8000CC00` 无 `CC08/CC09`，试写的 5 组 `CC02` 命令均被相机以 `0x90` 拒绝；**v0.3.0 已移除蓝牙唤醒按钮与权限**，A7C 当前依靠 NFC / 扫码 / 手动连接热点。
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