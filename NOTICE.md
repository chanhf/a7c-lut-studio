# 上游致谢与第三方许可说明

本项目（索创 · A7C LUT Studio）在协议研究、格式、算法与工具链上使用了以下上游项目与公开资料，衷心感谢原作者与社区。各上游内容的版权与许可归原项目/作者所有；本项目按 GPL-3.0 发布。

## 上游项目

| 项目 / 资料 | 作者 | 许可 | 本项目参考/使用内容 |
| --- | --- | --- | --- |
| [edwardvon/a7c_custom_lut](https://github.com/edwardvon/a7c_custom_lut) | edwardvon | GPL-3.0 | 「导图与LUT」模组移植自其 LUTMGR 7790 网页管理、LUT 管线/ZVLOOK 格式思路、DLNA RAW 两处运行时补丁语义，以及 `phonelink` 路线 B（BLE 写钩子触发相机热点）参考（见 `camera-module/docs/DEVELOPMENT_NOTES.md` 与 `camera-module/src/pl_link.c`） |
| [edwardvon/a7c_lut_studio](https://github.com/edwardvon/a7c_lut_studio) | edwardvon | 仓库未单独声明许可证（版权归原作者） | App 监看渲染器（`renderer.js` / `renderer_gl.js`）与 ZVLOOK01 包解析布局按其 `backend_render.py` / `backend/bundle.py` 思路移植；仅作格式/算法互通参考，相关权利归原作者 |
| [kalicyh/ImagingEdge-Next](https://github.com/kalicyh/ImagingEdge-Next) | kalicyh | MIT | App 的 DLNA 64321 传输流程（X_TransferStart / X_GetContentList / ORG RAW 规则）与扫码 Wi‑Fi 载荷解析规则参考 |
| [Zephyr73/SonyCompanion](https://github.com/Zephyr73/SonyCompanion) | Zephyr73 | GPL-3.0 | Android `SonyBleWake.java`（v0.3.9 恢复）按其 Sony BLE `8000CC00` 特征/流程用 Java 重写，并参考其 `PROTOCOLS_AND_HARDWARE.md` 等协议文档；未拷贝其 Kotlin 源码 |
| [nolan2628/ZVE10-Plugin](https://github.com/nolan2628/ZVE10-Plugin) | nolan2628 | GPL-3.0 | 相机模组移植与 LUT/格式思路参考；扩展模组「5G解锁」（`camera-module/wifi5g/`）直接移植其 `src/zvp_wifi5g.c` 的 5GHz 开关方案（`isValidWifi5GHz` 状态判断、`0x01071C54` 频段菜单键、`0x013E0061` 频段/信道、`0x00A5000B/0C` NVRAM 选择），A7C FW 2.03 版适配为 0 hook 纯 Backup 写键并追加 `0x013E0043..4B` 信道允许位 |
| [chanhf/zvlook-curves](https://github.com/chanhf/zvlook-curves) | chanhf | 本账号项目 | App v0.3.11 起默认在线滤镜库（`packs/*.bin`，经 jsDelivr 目录列表识别下载） |
| [chanhf/zvc-lut-library](https://github.com/chanhf/zvc-lut-library) | chanhf | 本账号项目 | 在线滤镜库模板（`android-app/library-template/`）与历史索引格式参考 |
| [HYPOXIC: Sony Camera BLE Control Protocol](https://gethypoxic.com/blogs/technical/sony-camera-ble-control-protocol-di-remote-control) | HYPOXIC | 技术文章（版权归原作者） | Sony `8000CC00` BLE 服务与 CC 特征分析参考 |

其他曾参考/讨论过的 A7C 社区项目（如 `chanhf/sony-a7c-playback-focus-2.03`、`chanhf/sony-a7c-dualhud-2.03`、`yyffqq261020-yu/sony-a7c-fw203-adapter`、`zxc8023xiao-cell/a7c-look-focus-dualexp`）一并致谢。

## 第三方软件许可证

- **ZXing core 3.5.3**（`android-app/app/libs/zxing-core-3.5.3.jar`）：Apache License 2.0，版权归 ZXing Authors；用于相机二维码扫码页 `QrScanActivity`。
- **Sony 固件运行库**（`libdl-2.11.2.so`、`libObj.so`、`libInfraFsys.so`、`libInfraDlnaControl.so` 等）：版权归 Sony Corporation，**不在本仓库中分发**；构建模组时需从用户自有相机固件中提取，仅用于个人互操作/研究。
- **内置监看素材**：`monitor_2k.raw` / `monitor.raw` / `monitor.jpg` 由用户提供或从自有 ARW 的 camera-linear 数据生成，版权归用户/原拍摄者。

## 特别感谢

- **王总、郑星星儿、cmsang**，以及 **a7c 交流群开发者们**：感谢他们夜以继日的开发和测试。
- 所有在 A7C 固件研究、LUT 曲线与传图协议上公开分享资料的朋友。

## 免责声明

本项目仅用于个人学习、研究与自有设备的互操作，请在遵守当地法律与设备保修条款的前提下使用。相机模组只做运行时内存补丁与 SD 卡 `ZVC` 目录读写，不修改系统分区、flash 或启动链；刷机、写固件或使用非官方来源模块的风险由使用者自行承担。与 Sony 无关，未获 Sony 官方认可或授权。