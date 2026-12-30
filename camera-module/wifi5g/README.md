# wifi5g ·「5G解锁」模组（A7C FW 2.03 5GHz Wi‑Fi 开关）

Sony ILCE-7C（A7C）固件 **2.03** 的 SMOD v2 扩展模组，模块显示名「5G解锁」：在地区 `CH88601_AF1` 的原厂限制下解锁 **5GHz Wi‑Fi 热点**与「Wi‑Fi 频段」菜单。

**0 个 hook，不改任何机器码**，只做可逆的 Backup 写键（`on()` 写入 / `off()` 按原值写回，掉电即恢复）。

## 交付文件

| 文件 | 说明 |
| --- | --- |
| `release/WiFi5G.mod` | 成品模组，**996 B**，SHA-256 `7099be580ced8f0ab240b72c94aca1b859a08a3933a31d4324bfa0b25b6debc6`（第三版） |
| `tools/build_wifi5g_mod.py` | 构建脚本（纯 Backup 写键路线 B 手写 Thumb-2，产物带回读校验与 bss 诊断区） |
| `README.md` | 本文档：上游致谢、原理、真机验证、部署与回滚 |

## 上游致谢

- **nolan2628** — [`ZVE10-Plugin`](https://github.com/nolan2628/ZVE10-Plugin)（**GPL-3.0**）：本模组的 5GHz 解锁思路与 Backup 键位直接来自其 `src/zvp_wifi5g.c` 的「5G 开关」实现（`isValidWifi5GHz` 状态判断、`0x01071C54` 频段菜单键、`0x013E0061` 频段/信道、`0x00A5000B/0C` NVRAM 选择、`0x013E003A` 保持不动）。原项目版权归原作者所有，本项目按 GPL-3.0 发布，详见仓库根 [`NOTICE.md`](../../NOTICE.md)。
- 感谢 A7C 固件研究与模组社区的先驱项目（`edwardvon`、`kalicyh`、`Zephyr73` 等，见根 `NOTICE.md`）。

### 与 ZVE10 原方案的差异（A7C 2.03 适配）

| ZVE10-Plugin 做法 | A7C 2.03 情况 | 本模组 |
| --- | --- | --- |
| `libNetService+0x65AB8` 改 `isValidWifi5GHz` 恒返回 1 | A7C 同函数在 `libNetService+0x65AC4`，原厂字节相同 `90 B5 95 B0`；它读 18 个 Backup 位 `0x013E003A..4B`，本机 AF1 已有 5 个 1（`0x3E..0x42`）→ 本就返回 1 | **不改码、不装 hook**（避免 libNetService 懒加载问题） |
| `CautionConfig+0xD778E4` 0x20→0x1B（国家限制表） | A7C 16.5MB `CautionConfig` 对应字节尚未定位 | 未做；写键方案已实测生效，无需触碰 |
| `0x01071C54=1`（频段菜单） | AF1 原值 `00`；`viewUnified2+0x706114` 读它非 0 才显示「Wi‑Fi 频段」菜单 | 写 `01` |
| `0x013E0061=[02,FF]`（AP band=5G / ch auto） | AF1 原值 `00 00` | 写 `02 FF` |
| `0x00A5000B=02`（GO NVRAM） | AF1 原值 `09`（`bcm4339_H_H_09`，仅 2.4G 法规域） | 写 `02`（CN 模板值，XR/76） |
| `0x00A5000C=16`（STA NVRAM，即十进制 22） | AF1 原值 `09` | 写 `16`（CN 模板值，XR/143） |
| `0x013E003A` 保持不动 | — | 不触碰 |
| — | AF1 特判清零了正常功耗模式的 5G 信道允许位 `0x013E0043..4B`（其它地区模板为 9 个 `01`） | **第三版追加写 `0x013E0043..0x013E004B = 01` 共 9 个键**（与 CN1/CN2 模板一致） |

## Backup 键位与写键接口

| Backup 键 | AF1 原值 | 写入值 | 作用 |
| --- | --- | --- | --- |
| `0x01071C54` | `00` | `01` | 显示「Wi‑Fi 频段」菜单（`viewUnified2+0x706114`） |
| `0x013E0061` | `00 00` | `02 FF` | AP band=5GHz / 信道自动（`NsMiscGetApChannel` 读首字节为 band） |
| `0x00A5000B` | `09` | `02` | GO 侧 NVRAM 选择（`bcm4339_H_H_02`） |
| `0x00A5000C` | `09` | `16` | STA 侧 NVRAM 选择（`bcm4339_H_H_16`） |
| `0x013E0043..4B` | 全 `00` | 全 `01` | 5G 信道允许位 ×9（对应信道 `36/40/44/48/149/153/157/161/165`） |

实现要点：

- 读：`BackupManager::Bkup_Read(int id, void* buf)` = `libObj.so+0x168141`
- 写：直接调用 `libObj.so` 的 PLT 桩 `libObj+0x1080B4`（ARM 态，`GOT 0x13D2E64` → `libbackup.so` 的 `Backup_write(subsys, bkid, buf)`，`subsys = id >> 16`，返回 ≥0 成功）。
  - 注意：`BackupManager::Bkup_Write`（`libObj+0x16809C`）内部把子系统**硬编码为 `0x107`**，只对 `0x0107xxxx` 的 SYS 键有效，不能用于 `0x013E` / `0x00A5` 键。
- 构建脚本入口自带字节自证：`libObj[0x168140:0x168144] == "2de9f041"`、`libObj[0x1080B4:0x1080C0] == "12c68fe2caca8ce2a8fdbce5"`。

## 为什么第二版仍落在 2.4GHz（根因记录）

离线追 `libNetService` 的 GO 启动链路（`NsP2PStartGroupOwner` / `NsP2PStartGroupOwnerForPcRemote` 逻辑相同）：

1. `NsMiscGetApChannel` 读 `0x013E0061` → band=2 ✓
2. `NsMiscGetGOFreqFromBackup`：band=2 不走“直接频道”分支，改读 `0x013E0022` 运行时频道（AF1 基线 `01 06` → ch6 → 2437MHz）
3. `NsMiscIsSupportChannel(2, 6)` → 5G 信道表 `[36,40,44,48,149,153,157,161,165]` 中没有 6 → 0
4. 进入 `NsMiscRandomSelectFreq(powerMode, band=2)`：
   - `NsMiscGetGOPowerModeFromBackup` 在 band==2 时读 `0x00A5000A`，AF1=00 → powerMode=0
   - powerMode==0 取表 `0x013E0043..4B`（9 个 5G 信道允许位）→ AF1 全 0 → 有效信道数 0 → 返回 -1
   - 返回 -1 后回退值 `5` 传给 `WSGoStart` → 驱动最终落到 2.4GHz ch1
5. 对比固件地区模板：除 `CH88601_AF1` 外，`CN1/CN2/ALLL/AP2/CEC/IN5/JE3` 的 `0x013E0043..4B` 均为 `01`（或前 5 个 `01`）；AF1 被特判清零（与 `0x01071C54=00` 一同隐藏 5GHz）

第三版补写 9 个信道允许位后，`RandomSelectFreq` 能选到 149/153/157/161/165 中的一个，热点正常起在 5GHz。

## 真机验证记录（ILCE-7C FW 2.03，地区 CH88601_AF1，2026-12-28）

1. **第一版（916 B）**：仅 `0x01071C54` 写成功，其余 3 键失败 → `Bkup_Write` 硬编码子系统 0x107 问题，改调 PLT `Backup_write`。
2. **第二版（928 B）**：4 键全部写入并回读一致；但拔 USB 开热点后 PC 扫描 `DIRECT-azE1:ILCE-7C` 仍在 **2.4GHz ch1** → 定位为 `0x013E0043..4B` 全 0（见上节）。
3. **第三版（996 B）**：会话 dh520 上传 `/setting/zvc/WiFi5G.mod`（sha256 回读一致）→ 覆盖 `/tmp_bt/mods/WiFi5G.mod` → 按 MENU 触发 reload：`reload_ok 0404d000`。
   - bss（`0x0404d000+0x36C`，64B）读出：`fail=00`、`mismatch=00`；`rb_menu=01`、`rb_pair=02 ff`、`rb_go=02`、`rb_sta=16`；`orig_ch[9]` 全 `00`、`rb_ch[9]` 全 `01` → **13 个键全部写入成功并回读一致**。
   - PC `wlanapi WlanScan` + `netsh wlan show networks mode=bssid` 强制扫描：`DIRECT-azE1:ILCE-7C`（BSSID `de:fe:23:13:73:c9`，信号 75%）→ **Band 5 GHz / Channel 153 / Radio type 802.11ac** ✅。
4. SD 卡 `E:\mods\WiFi5G.mod` 已同步为第三版（996 B，sha256 回读一致），下次冷启动直接载入第三版。

## 部署与回滚

1. 把 `release/WiFi5G.mod` 复制到 SD 卡 `E:\mods\WiFi5G.mod`（与 `导图与LUT.mod` 等模块互不共用 hook，可并存）。
2. 插卡开机，确认 MENU → Mods 里「5G解锁」为启用（模块 `AUTO_ON`，默认开启）。
3. 打开「发送到智能手机」热点，用手机/电脑扫描确认热点为 5GHz（本机实测 ch153）。
4. 回滚：在模块管理里关闭「5G解锁」（触发 `off()` 按 bss 原值写回全部 13 个键），或直接从 SD 卡删除该 `.mod` 后重启即可恢复原厂 2.4GHz 行为。模组不写系统分区、flash、启动链与 NVRAM 文件本身。

## 构建（开发者）

前置：Python 3 + `keystone-engine` + `capstone` + `pyelftools`；`smod.py`（SMOD v2 打包模块，来自项目模组工具链）；自备相机固件中的 `libObj.so`（不在仓库分发，版权归 Sony）。

```powershell
set FW_LIB=<固件 lib 目录，含 libObj.so>
set SMOD_DIR=<包含 smod.py 的目录>
python tools\build_wifi5g_mod.py
# 产物：build\WiFi5G.mod（可用 modkit 的 check_mod.py / selftest.py 校验）
```

## 风险与许可

- 仅做 Backup 设置键的 RAM 写入，全部可逆；不修改代码段、系统分区、flash、启动链。
- 代价是 NVRAM 选择切到 CN 法规域（XR/76 与 XR/143）并补齐 9 个 5G 信道允许位；关闭模块即恢复原值。
- 本项目按 **GPL-3.0** 发布；上游 `nolan2628/ZVE10-Plugin` 为 GPL-3.0，相关权利归原作者。
