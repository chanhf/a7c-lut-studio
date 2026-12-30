# camera-module · 导图与LUT（A7C FW 2.03 机身模组）

Sony ILCE-7C（A7C）固件 **2.03** 的 SMOD v2 模块：把原「文件共享」的 DLNA RAW 导图补丁、`edwardvon/a7c_custom_lut` 的 LUTMGR 7790 网页管理与 PHONELINK 蓝牙唤醒合并成一个模块，**一个开关同时管理 DLNA RAW 补丁、7790 LUT 管理与 BLE 唤醒**，默认免口令。

> 部署步骤、验收、回滚请看仓库根目录 **[AI_DEPLOY.md](../AI_DEPLOY.md)**；开发/版本演进细节见 [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)。

## 交付文件

| 文件 | 说明 |
| --- | --- |
| `release/导图与LUT.mod` | 相机模块，53,424 B，SHA-256 `f2eadaa9df3250063f2524ea782ca76f1d959227776c37303887dc67fff60591`（含 PHONELINK 路线 B 蓝牙唤醒与既有 DLNA/LUT 功能） |
| `SD卡/ZVC/INDEX.HTM` `APP.JS` `STYLE.CSS` | 7790 网页管理页静态资源（必须保持大写文件名），放到 SD 卡根目录 `ZVC` |
| `SD卡/ZVC/` | 用户的 `ZVLOOK01` `.bin` 包直接放同一目录（最多 18 个，单包 ≤64 KiB；相机内路径如 `B:/ZVC/*.bin`，盘符由挂载位探测） |
| `release/dlna_mod.report.md` | mt2mod 构建与重定位报告 |
| `src/`、`tools/`、`offsets/` | 模组源码、构建与回归脚本、构建会话 maps |

## 扩展模组「5G解锁」（wifi5g/）

- [`wifi5g/`](wifi5g/) 为独立扩展模组「5G解锁」：`wifi5g/release/WiFi5G.mod`（996 B，SHA-256 `7099be58…`，0 hook 纯 Backup 写键），用于在 A7C FW 2.03 上解锁 5GHz Wi‑Fi 热点与「Wi‑Fi 频段」菜单（实测 5GHz ch153 / 802.11ac）。
- 与 `导图与LUT.mod` 互不共用 hook，可同时放在 `E:\mods\`。方案移植自 **nolan2628/ZVE10-Plugin** `src/zvp_wifi5g.c`（GPL-3.0），原理、键位与回滚见 [`wifi5g/README.md`](wifi5g/README.md)。

## 部署（摘要）

1. **先移除旧的 `E:\mods\文件共享.mod`**（与 `导图与LUT.mod` 共用 `libdl-2.11.2.so+0xbb0` 钩子，不能并存），备份到电脑而不是永久删除。
2. 复制 `release/导图与LUT.mod` 到 `E:\mods\导图与LUT.mod`。
3. 把 `SD卡/ZVC/INDEX.HTM`、`APP.JS`、`STYLE.CSS` 复制到 SD 卡根目录 `ZVC\`（不要建 `LUTS` 子目录；LUT 包直接放在同目录）。
4. 插卡开机，确认模块「导图与LUT」启用；手机/电脑连相机热点，打开 `http://192.168.122.1:7790/`（以实际网关为准），应免口令自动列出包。
5. 相机进入「发送到智能手机 → 在智能手机上选择」后，DLNA 64321 与 RAW 导图可用。
6. 蓝牙唤醒（配合 App v0.3.9+）：相机开启「网络 → 蓝牙」（可先在手机系统蓝牙配对相机），App 连接页点「蓝牙唤醒并连接」或贴 FeliCa 标签自动回退；App 订阅 `CC05/CC01/CC02` 后模组通过运行期 BLE 写钩子触发传输界面与热点，再读 `CC06/CC07` 凭据连接 Wi‑Fi。
7. 若开机卡死：关机拔卡，移走 `E:\mods\导图与LUT.mod` 即可回滚。

## 可选口令

- **默认免口令**：`SD卡根目录\ZVC\CONFIG.TXT` 不存在或无合法 6 位口令时，网页自动连接并列出包。
- **想加口令**：新建 `SD卡根目录\ZVC\CONFIG.TXT`，写 `token=ABCDEF`（6 位，A–Z 不含 I/O、数字 2–9，自动转大写），重启/重新启用模块后生效；删除该文件恢复免口令。

## 安全与验证状态

- 模块只做**运行时内存补丁**（DLNA 两处补丁）与 **SD `ZVC` 目录读写**，**不写系统分区/flash/启动链**；重启即恢复原厂。
- 已验证：zig 交叉编译、NEON/禁用指令审计、mt2mod 静态自检、主机侧单测（DTA 长/短名、挂载位过滤、arena_free 等）、`APP.JS` 语法检查。
- 最新版 53,424 B `f2eadaa9…` 在既有 DLNA/LUT 功能上加入 `src/pl_link.c`（PHONELINK 路线 B：运行期自装 `libInfraBluetoothLowEnergy.so+0x2523c` BLE 写钩子，无 SMOD BLE hook）；主机侧与构建校验通过。
- 历史问题与修复记录见 `docs/DEVELOPMENT_NOTES.md`。

## 构建（开发者）

前置：zig（ARM Thumb-2，`-mcpu=cortex_a5 -neon`）、Python 3 + `pyelftools`、`mt2mod.py`，以及自备固件运行库。

```powershell
# 需要自备以下文件（不在仓库分发，版权归 Sony）：
#   fw/libdl-2.11.2.so, fw/libObj.so, fw/libInfraFsys.so
set ZIG=<zig.exe 路径>
set MT2MOD=<mt2mod.py 路径>
set LIB_ROOT=<camera-module/fw 目录>
python tools\build_dlna_mod.py
python tools\test_arena_free.py
```

`offsets/maps_live35.txt` 为构建会话内存映射；构建成功后产物在 `build/导图与LUT.mod`，请按 `docs/DEVELOPMENT_NOTES.md` 的静态自检核对后再上机。**不要在未复核钩子字节/基址/重定位前写入相机。**

## 上游致谢

- **edwardvon**：[`a7c_custom_lut`](https://github.com/edwardvon/a7c_custom_lut)（GPL-3.0）— LUTMGR 7790 网页管理、LUT 管线/包格式与 DLNA RAW 两处补丁语义的上游。
- **nolan2628**：[`ZVE10-Plugin`](https://github.com/nolan2628/ZVE10-Plugin)（GPL-3.0）— 移植与格式思路参考；扩展模组「5G解锁」基于其 `src/zvp_wifi5g.c` 5GHz 开关方案适配。
- **kalicyh**：[`ImagingEdge-Next`](https://github.com/kalicyh/ImagingEdge-Next)（MIT）— DLNA 协议流程参考。
- **王总、郑星星儿、cmsang，以及 a7c 交流群开发者们** — 感谢他们夜以继日的开发和测试。

本项目按 GPL-3.0 发布，详见根目录 [`LICENSE`](../LICENSE) 与 [`NOTICE.md`](../NOTICE.md)。作者：Evan（`chanhf`）。