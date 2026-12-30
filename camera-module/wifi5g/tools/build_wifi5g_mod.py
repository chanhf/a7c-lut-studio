#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""5G解锁.mod —— A7C (ILCE-7C FW2.03) 5GHz Wi-Fi 开关（SMOD v2，0 hook / 纯 Backup 写键）

对照上游 nolan2628/ZVE10-Plugin src/zvp_wifi5g.c 的「5G 开关」实现：
  ZVE10 做了 4 件事：
    1) 机器码原位补丁 libNetService+0x65AB8: 90 B5 95 B0 -> 01 20 70 47 (isValidWifi5GHz 恒 true)
    2) 机器码原位补丁 CautionConfig+0xD778E4: 0x20 -> 0x1B (国家限制表 case12)
    3) Backup 写键：0x01071C54=1(频段菜单)、0x013E0061=[02,FF](AP band=5G/ch auto)、
                    0x00A5000B=02(GO NVRAM)、0x00A5000C=16(STA NVRAM)；0x013E003A 不动
    4) 懒加载轮询/关闭时恢复原值

A7C 2.03 离线复核后的差异（AF1 地区，Backup 基线 CH88601_AF1）：
  - 本机 Backup 中 0x013E003E..0x013E0042 已有 5 个 1（149..165 信道允许位），
    所以 isValidWifi5GHz(libNetService+0x65AC4，原厂字节同 ZVE10 的 90 B5 95 B0)
    对 AF1 本来就会返回 1 → 无需改码，也就不装 hook（避免 libNetService 懒加载问题）。
  - 真正把 5GHz 关掉的三个 Backup 键：
      0x01071C54 = 00  → viewUnified2+0x706114 读它为 0，隐藏「Wi-Fi 频段」菜单
      0x013E0061 = 00 00 → [band, channel] = 0/0，AP 频段不是 5G
      0x00A5000B/0C = 09/09 → NVRAM 选 XR/83（AF1 原厂，仅 2.4G 法规域）
    对应 CN 模板（CH88601_CN1/CN2）与 Nolan 写的是：01 / [02,FF] / 02 / 16。
  - CautionConfig 国别限制字节在 A7C 16.5MB 里尚未定位；先跑本 mod 实测，
    若仍被拦再定位。

【2026-12-28 真机回归修复 · M-WIFI5G-1】
  首版 mod 调 BackupManager::Bkup_Write(id, buf)。真机 bss 读出：
    orig = 00 | 00 00 | 09 | 09（读取正常），
    只有 0x01071C54 写成功（回读=01），0x013E0061 / 0x00A5000B / 0x00A5000C 全失败。
  反汇编 libObj.so+0x16809C 发现 Bkup_Write 内部把子系统硬编码成 0x107：
      Backup_write(0x107, id, buf)
  它只适合 0x0107xxxx 的 SYS 键（上游 movie_sync 的键也全是 0x0107xxxx）。
  上游 wifi5g 用的是 libbackup.so 的 Backup_write(subsys, bkid, buf)：
      subsys = id >> 16, bkid = 完整 id，返回 >=0 为成功。
  修法：本 mod 不再走 Bkup_Write，直接调 libObj 的 PLT 桩 Backup_write：
      libObj+0x1080B4  →  GOT 0x13D2E64 = Backup_write（libbackup.so）
      调用：r0=subsys, r1=bkid(完整), r2=buf；blx r3（PLT 是 ARM 态桩）

本 mod 行为（flags=0xC RELOC|AUTO_ON，无 hook，bss 24B 状态）：
  on():
    1) 首次读取并缓存 4 个键原值到 bss（默认 00 / 00 00 / 09 / 09）
    2) 写入：0x01071C54=01, 0x013E0061=02 FF, 0x00A5000B=02, 0x00A5000C=16
              (subsys 分别为 0x0107 / 0x013E / 0x00A5 / 0x00A5)
    3) 回读校验并记录到 bss（用于 /proc/pid/mem 排错）
    4) 返回 3（core 验收 r0&3 != 0）
  off():
    按 bss 原值写回 4 个键（可逆）

bss（code 之后 24B）：
  +0 0xA5 已初始化   +1 orig_menu   +2..3 orig_pair   +4 orig_go   +5 orig_sta
  +6 写失败位图(bit0..3，rc<0)   +7 回读不符位图(bit0..3)
  +8 rb_menu  +9..10 rb_pair  +11 rb_go  +12 rb_sta
  +13..16 四次 Backup_write 的原始返回码(int8)：menu/pair/go/sta
  +17..23 保留 0

【2026-12-28 真机回归修复 · M-WIFI5G-2（第三版）】
  第二版 4 键全部写入成功，但 PC 扫相机热点仍在 2.4GHz ch1。
  离线追 NsP2PStartGroupOwner / NsP2PStartGroupOwnerForPcRemote 路径：
    band=2 → GetGOFreqFromBackup() 取 0x013E0022(基线01 06→ch6) → IsSupportChannel(2,6)=0
    → NsMiscGetGOPowerModeFromBackup()：band==2 时读 0x00A5000A，AF1=00 → powerMode=0
    → NsMiscRandomSelectFreq(powerMode=0, band=2) 选表 0x013E0043..4B（9 个信道允许位）
      AF1 该表全 0 → 返回 -1 → 回退频率 5 → 驱动落到 2.4G ch1。
    对比模板：除 AF1 外（CN1/CN2/ALLL/AP2/CEC/IN5/JE3）0x013E0043..4B 全是 01
    （AF1 被特判清零，同 0x01071C54=00 一起隐藏 5GHz）。powerMode!=0 时用的表是
    0x013E003A..42（AF1 已有 3E..42 五个 1 = 149..165）。
  修法：第三版追加写 9 个键 0x013E0043..0x013E004B = 01（与 CN1 模板一致），
    并缓存原值以支持 off() 回滚；回读/失配位图扩到 bit4。
bss（第三版 64B）：
  +0 0xA5  +1 orig_menu  +2..3 orig_pair  +4 orig_go  +5 orig_sta
  +6 fail 位图(bit0..4)  +7 mismatch 位图(bit0..4)
  +8 rb_menu  +9..10 rb_pair  +11 rb_go  +12 rb_sta
  +13..16 rc(menu/pair/go/sta)
  +17..25 orig_ch[9] (0x013E0043..4B 原值)
  +26..34 rb_ch[9]   +35..63 保留 0
"""
from __future__ import annotations

import hashlib
import struct
import sys
from pathlib import Path

import os

FW_LIB = Path(os.environ.get("FW_LIB", str(Path(__file__).resolve().parents[1] / "fw")))
LIBOBJ = Path(os.environ.get("LIB_OBJ", str(FW_LIB / "libObj.so")))
OUT_DIR = Path(os.environ.get("OUT_DIR", str(Path(__file__).resolve().parents[1] / "build")))
OUT = OUT_DIR / "WiFi5G.mod"
SMOD_DIR = os.environ.get("SMOD_DIR")
if SMOD_DIR:
    sys.path.insert(0, SMOD_DIR)
import smod  # noqa: E402

from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB  # noqa: E402
from keystone import Ks, KS_ARCH_ARM, KS_MODE_THUMB  # noqa: E402

LIB_RANGES = [("libObj.so", 0x05D00000, 0x07190000)]
LIBOBJ_REF = 0x05D00000

# libObj.so 内定义（.dynsym，Thumb 值已带 bit0）：
#   BackupManager::Bkup_Read(int id, void* buf)  @0x168141  —— 内部 Backup_read(id, buf)，只读正常
BKUP_READ_OFF = 0x168141
# libObj.so 的 PLT 桩（ARM 态，偶数地址）：Backup_write(subsys, bkid, buf) —— libbackup.so
#   桩字节: 12 c6 8f e2 ca ca 8c e2 a8 fd bc e5  → GOT 0x13D2E64 = Backup_write
BKUP_WRITE_PLT_OFF = 0x1080B4
PLT_STUB_BYTES = "12c68fe2caca8ce2a8fdbce5"

ID_MENU = 0x01071C54
ID_PAIR = 0x013E0061
ID_GO = 0x00A5000B
ID_STA = 0x00A5000C
ID_CHBASE = 0x013E0043
CH_COUNT = 9
SUB_SYS = 0x0107
SUB_NET = 0x013E
SUB_NVRAM = 0x00A5
EXPECT_PAIR = 0x0000FF02       # [02, FF] 小端
EXPECT_MENU = 0x01
EXPECT_GO = 0x02
EXPECT_STA = 0x16
EXPECT_CH = 0x01

POOL = 0x340
BSS_SIZE = 64

ks = Ks(KS_ARCH_ARM, KS_MODE_THUMB)
md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
COND_EQ, COND_NE, COND_GE, COND_LT, COND_AL = 0x0, 0x1, 0xA, 0xB, 0xE


def fnv1a32(data: bytes) -> int:
    v = 0x811C9DC5
    for b in data:
        v = ((v ^ b) * 0x01000193) & 0xFFFFFFFF
    return v


class Asm:
    def __init__(self):
        self.b = bytearray()
        self.fix: list[tuple] = []
        self.labels: dict[str, int] = {}

    @property
    def addr(self) -> int:
        return len(self.b)

    def ins(self, text: str) -> int:
        at = self.addr
        enc, _ = ks.asm(text, at)
        assert enc, f"汇编失败: {text}"
        self.b.extend(enc)
        return at

    def label(self, name: str):
        self.labels[name] = self.addr

    def ldr(self, reg: str, slot: int) -> int:
        at = self.addr
        self.b.extend(b"\0\0\0\0")
        self.fix.append(("ldr", at, reg, slot))
        return at

    def adr(self, reg: str, label: str) -> int:
        at = self.addr
        self.b.extend(b"\0\0\0\0")
        self.fix.append(("adr", at, reg, label))
        return at

    def br(self, cond: int, label: str) -> int:
        at = self.addr
        self.b.extend(b"\x00\xbf")
        self.fix.append(("br", at, cond, label))
        return at

    def resolve(self):
        for kind, at, a, b in self.fix:
            if kind == "ldr":
                target = POOL + b * 4
                base = (at + 4) & ~3
                imm = target - base
                assert 0 <= imm <= 0xFFF and imm % 4 == 0, f"ldr 越界 @0x{at:X} imm={imm:#x}"
                rt = ["r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "sb",
                      "sl", "fp", "ip", "sp", "lr", "pc"].index(a)
                self.b[at:at + 4] = struct.pack("<HH", 0xF8DF, (rt << 12) | imm)
            elif kind == "adr":
                tgt = self.labels[b]
                enc, _ = ks.asm(f"add {a}, pc, #{tgt}", at)
                assert enc and len(enc) == 4, f"adr 失败 @0x{at:X} {enc}"
                ins = next(Cs(CS_ARCH_ARM, CS_MODE_THUMB).disasm(bytes(enc), at))
                imm = int(ins.op_str.split("#")[-1].rstrip("]"), 0)
                got = ((at + 4) & ~3) + imm
                assert got == tgt, f"adr 落点 0x{got:X} != 0x{tgt:X}"
                self.b[at:at + 4] = bytes(enc)
            else:
                tgt = self.labels[b]
                off = tgt - (at + 4)
                if a == COND_AL:
                    assert off % 2 == 0 and -2048 <= off <= 2046, f"b 越界 @0x{at:X}"
                    self.b[at:at + 2] = struct.pack("<H", 0xE000 | ((off >> 1) & 0x7FF))
                else:
                    assert off % 2 == 0 and -256 <= off <= 254, f"bcond 越界 @0x{at:X}"
                    self.b[at:at + 2] = struct.pack("<H", 0xD000 | (a << 8) | ((off >> 1) & 0xFF))


# pool 槽：值 + 是否重定位（lib 索引 None = 字面量常量）
POOL_DEFS = [
    (LIBOBJ_REF + BKUP_READ_OFF, 0),        # 0 READ  (libObj, Thumb)
    (LIBOBJ_REF + BKUP_WRITE_PLT_OFF, 0),   # 1 PLT_WRITE (libObj, ARM 桩)
    (ID_MENU, None),                        # 2
    (ID_PAIR, None),                        # 3
    (ID_GO, None),                          # 4
    (ID_STA, None),                         # 5
    (EXPECT_PAIR, None),                    # 6
    (SUB_SYS, None),                        # 7
    (SUB_NET, None),                        # 8
    (SUB_NVRAM, None),                      # 9
    (ID_CHBASE, None),                      # 10
]
S_READ, S_WRITE, S_MENU, S_PAIR, S_GO, S_STA, S_EXPPAIR, S_SUB_SYS, S_SUB_NET, S_SUB_NVRAM, S_CHBASE = range(len(POOL_DEFS))

SLOTS = {  # 别名
    "read": S_READ, "plt_write": S_WRITE, "menu": S_MENU, "pair": S_PAIR,
    "go": S_GO, "sta": S_STA, "exppair": S_EXPPAIR,
    "sub_sys": S_SUB_SYS, "sub_net": S_SUB_NET, "sub_nvram": S_SUB_NVRAM,
    "chbase": S_CHBASE,
}


def ldr_slot(a: Asm, reg: str, which: str):
    a.ldr(reg, SLOTS[which])


def call_read(a: Asm, id_slot: str, buf_off: int):
    ldr_slot(a, "r0", id_slot)
    a.ins("mov r1, sp")
    if buf_off:
        a.ins(f"adds r1, #{buf_off}")
    ldr_slot(a, "r2", "read")
    a.ins("blx r2")
    a.ins("cmp r0, #0")


def call_write_raw(a: Asm, sub_slot: str, id_slot: str, buf_off: int):
    """Backup_write(subsys=r0, bkid=r1, buf=r2) 经 libObj PLT 桩(libObj+0x1080B4, ARM) 调用。"""
    ldr_slot(a, "r0", sub_slot)
    ldr_slot(a, "r1", id_slot)
    a.ins("mov r2, sp")
    if buf_off:
        a.ins(f"adds r2, #{buf_off}")
    ldr_slot(a, "r3", "plt_write")
    a.ins("blx r3")


def set_fail_bit(a: Asm, bit: int):
    a.ins("ldrb r0, [r6, #6]")
    a.ins(f"orr r0, r0, #{1 << bit}")
    a.ins("strb r0, [r6, #6]")


def set_mismatch_bit(a: Asm, bit: int):
    a.ins("ldrb r0, [r6, #7]")
    a.ins(f"orr r0, r0, #{1 << bit}")
    a.ins("strb r0, [r6, #7]")


def call_write_checked(a: Asm, sub_slot: str, id_slot: str, buf_off: int, rc_off: int, bit: int):
    """写一次并记录返回码到 bss+rc_off；rc<0 视为失败置位。"""
    call_write_raw(a, sub_slot, id_slot, buf_off)
    a.ins(f"strb r0, [r6, #{rc_off}]")
    a.ins("cmp r0, #0")
    a.br(COND_GE, f"w{bit}_ok")
    set_fail_bit(a, bit)
    a.label(f"w{bit}_ok")


def build_code():
    a = Asm()

    # ================= on() =================
    a.label("on")
    a.ins("push {r4, r5, r6, lr}")
    a.ins("sub sp, #0x18")
    a.adr("r6", "bss_here")
    a.ins("ldrb r0, [r6, #0]")
    a.ins("cmp r0, #0xA5")
    a.br(COND_EQ, "on_write")

    # ---- 首次：默认原值（AF1 基线）----
    a.ins("movs r0, #0")
    a.ins("strb r0, [r6, #1]")
    a.ins("strb r0, [r6, #2]")
    a.ins("strb r0, [r6, #3]")
    a.ins("movs r0, #9")
    a.ins("strb r0, [r6, #4]")
    a.ins("strb r0, [r6, #5]")

    # 读 0x01071C54 -> bss+1
    call_read(a, "menu", 0)
    a.br(COND_NE, "cap1_done")
    a.ins("ldrb r0, [sp, #0]")
    a.ins("strb r0, [r6, #1]")
    a.label("cap1_done")
    # 读 0x013E0061(2B) -> bss+2
    call_read(a, "pair", 4)
    a.br(COND_NE, "cap2_done")
    a.ins("ldrh r0, [sp, #4]")
    a.ins("strh r0, [r6, #2]")
    a.label("cap2_done")
    # 读 0x00A5000B -> bss+4
    call_read(a, "go", 8)
    a.br(COND_NE, "cap3_done")
    a.ins("ldrb r0, [sp, #8]")
    a.ins("strb r0, [r6, #4]")
    a.label("cap3_done")
    # 读 0x00A5000C -> bss+5
    call_read(a, "sta", 8)
    a.br(COND_NE, "cap4_done")
    a.ins("ldrb r0, [sp, #8]")
    a.ins("strb r0, [r6, #5]")
    a.label("cap4_done")
    # 读 0x013E0043..4B (9B) -> bss+17..25
    ldr_slot(a, "r4", "chbase")
    a.ins("movs r5, #0")
    a.label("cap5_loop")
    a.ins("mov r0, r4")
    a.ins("mov r1, sp")
    a.ins("adds r1, #12")
    ldr_slot(a, "r2", "read")
    a.ins("blx r2")
    a.ins("cmp r0, #0")
    a.br(COND_NE, "cap5_skip")
    a.ins("ldrb r0, [sp, #12]")
    a.ins("add r1, r6, #17")
    a.ins("strb r0, [r1, r5]")
    a.label("cap5_skip")
    a.ins("adds r4, r4, #1")
    a.ins("adds r5, r5, #1")
    a.ins("cmp r5, #9")
    a.br(COND_NE, "cap5_loop")
    a.ins("movs r0, #0xA5")
    a.ins("strb r0, [r6, #0]")

    # ---- 写入目标值 ----
    a.label("on_write")
    a.ins("movs r0, #0")
    for off in list(range(6, 17)) + list(range(26, 35)):
        a.ins(f"strb r0, [r6, #{off}]")

    # 1) 0x01071C54 = 0x01（subsys 0x0107）
    a.ins("movs r0, #1")
    a.ins("strb r0, [sp, #0]")
    call_write_checked(a, "sub_sys", "menu", 0, 13, 0)

    # 2) 0x013E0061 = [0x02, 0xFF]（subsys 0x013E）
    a.ins("movs r0, #2")
    a.ins("strb r0, [sp, #4]")
    a.ins("movs r0, #0xFF")
    a.ins("strb r0, [sp, #5]")
    call_write_checked(a, "sub_net", "pair", 4, 14, 1)

    # 3) 0x00A5000B = 0x02 (GO NVRAM -> XR/76)（subsys 0x00A5）
    a.ins("movs r0, #2")
    a.ins("strb r0, [sp, #8]")
    call_write_checked(a, "sub_nvram", "go", 8, 15, 2)

    # 4) 0x00A5000C = 0x16 (STA NVRAM -> XR/143)（subsys 0x00A5）
    a.ins("movs r0, #0x16")
    a.ins("strb r0, [sp, #8]")
    call_write_checked(a, "sub_nvram", "sta", 8, 16, 3)

    # 5) 5G 信道允许位 0x013E0043..0x013E004B = 0x01 ×9（subsys 0x013E）
    a.ins("movs r0, #1")
    a.ins("strb r0, [sp, #12]")
    ldr_slot(a, "r4", "chbase")
    a.ins("movs r5, #9")
    a.label("ch_w_loop")
    ldr_slot(a, "r0", "sub_net")
    a.ins("mov r1, r4")
    a.ins("mov r2, sp")
    a.ins("adds r2, #12")
    ldr_slot(a, "r3", "plt_write")
    a.ins("blx r3")
    a.ins("cmp r0, #0")
    a.br(COND_GE, "ch_w_ok")
    set_fail_bit(a, 4)
    a.label("ch_w_ok")
    a.ins("adds r4, r4, #1")
    a.ins("subs r5, r5, #1")
    a.br(COND_NE, "ch_w_loop")

    # ---- 回读校验（结果写 bss+8..12，差异记 bss+7）----
    # menu
    call_read(a, "menu", 0)
    a.br(COND_NE, "rb1_end")
    a.ins("ldrb r0, [sp, #0]")
    a.ins("strb r0, [r6, #8]")
    a.ins(f"cmp r0, #{EXPECT_MENU}")
    a.br(COND_EQ, "rb1_end")
    set_mismatch_bit(a, 0)
    a.label("rb1_end")
    # pair
    call_read(a, "pair", 4)
    a.br(COND_NE, "rb2_end")
    a.ins("ldrh r0, [sp, #4]")
    a.ins("ldrb r1, [sp, #4]")
    a.ins("strb r1, [r6, #9]")
    a.ins("ldrb r1, [sp, #5]")
    a.ins("strb r1, [r6, #10]")
    ldr_slot(a, "r1", "exppair")
    a.ins("cmp r0, r1")
    a.br(COND_EQ, "rb2_end")
    set_mismatch_bit(a, 1)
    a.label("rb2_end")
    # go
    call_read(a, "go", 8)
    a.br(COND_NE, "rb3_end")
    a.ins("ldrb r0, [sp, #8]")
    a.ins("strb r0, [r6, #11]")
    a.ins(f"cmp r0, #{EXPECT_GO}")
    a.br(COND_EQ, "rb3_end")
    set_mismatch_bit(a, 2)
    a.label("rb3_end")
    # sta
    call_read(a, "sta", 8)
    a.br(COND_NE, "rb4_end")
    a.ins("ldrb r0, [sp, #8]")
    a.ins("strb r0, [r6, #12]")
    a.ins(f"cmp r0, #{EXPECT_STA}")
    a.br(COND_EQ, "rb4_end")
    set_mismatch_bit(a, 3)
    a.label("rb4_end")
    # ch flags 0x013E0043..4B
    ldr_slot(a, "r4", "chbase")
    a.ins("movs r5, #0")
    a.label("rb5_loop")
    a.ins("mov r0, r4")
    a.ins("mov r1, sp")
    a.ins("adds r1, #12")
    ldr_slot(a, "r2", "read")
    a.ins("blx r2")
    a.ins("cmp r0, #0")
    a.br(COND_NE, "rb5_skip")
    a.ins("ldrb r0, [sp, #12]")
    a.ins("add r1, r6, #26")
    a.ins("strb r0, [r1, r5]")
    a.ins(f"cmp r0, #{EXPECT_CH}")
    a.br(COND_EQ, "rb5_skip")
    set_mismatch_bit(a, 4)
    a.label("rb5_skip")
    a.ins("adds r4, r4, #1")
    a.ins("adds r5, r5, #1")
    a.ins("cmp r5, #9")
    a.br(COND_NE, "rb5_loop")

    a.ins("movs r0, #3")
    a.ins("add sp, #0x18")
    a.ins("pop {r4, r5, r6, pc}")

    # ================= off() =================
    a.label("off")
    a.ins("push {r4, r5, r6, lr}")
    a.ins("sub sp, #0x18")
    a.adr("r6", "bss_here")
    a.ins("ldrb r0, [r6, #0]")
    a.ins("cmp r0, #0xA5")
    a.br(COND_NE, "off_done")

    # menu <- orig
    a.ins("ldrb r0, [r6, #1]")
    a.ins("strb r0, [sp, #0]")
    call_write_raw(a, "sub_sys", "menu", 0)
    # pair <- orig
    a.ins("ldrb r0, [r6, #2]")
    a.ins("strb r0, [sp, #4]")
    a.ins("ldrb r0, [r6, #3]")
    a.ins("strb r0, [sp, #5]")
    call_write_raw(a, "sub_net", "pair", 4)
    # go <- orig
    a.ins("ldrb r0, [r6, #4]")
    a.ins("strb r0, [sp, #8]")
    call_write_raw(a, "sub_nvram", "go", 8)
    # sta <- orig
    a.ins("ldrb r0, [r6, #5]")
    a.ins("strb r0, [sp, #8]")
    call_write_raw(a, "sub_nvram", "sta", 8)
    # ch flags 0x013E0043..4B <- orig
    ldr_slot(a, "r4", "chbase")
    a.ins("movs r5, #0")
    a.label("off5_loop")
    a.ins("add r1, r6, #17")
    a.ins("ldrb r0, [r1, r5]")
    a.ins("strb r0, [sp, #12]")
    ldr_slot(a, "r0", "sub_net")
    a.ins("mov r1, r4")
    a.ins("mov r2, sp")
    a.ins("adds r2, #12")
    ldr_slot(a, "r3", "plt_write")
    a.ins("blx r3")
    a.ins("adds r4, r4, #1")
    a.ins("adds r5, r5, #1")
    a.ins("cmp r5, #9")
    a.br(COND_NE, "off5_loop")

    a.ins("movs r0, #0")
    a.ins("strb r0, [r6, #0]")
    a.label("off_done")
    a.ins("movs r0, #0")
    a.ins("add sp, #0x18")
    a.ins("pop {r4, r5, r6, pc}")

    assert a.addr <= POOL, f"指令区 0x{a.addr:X} 超过 POOL 0x{POOL:X}"
    while a.addr < POOL:
        a.b.append(0)
    code_size = POOL + len(POOL_DEFS) * 4
    a.labels["bss_here"] = code_size
    a.resolve()

    code = bytearray(code_size)
    code[:len(a.b)] = a.b
    for i, (val, lib) in enumerate(POOL_DEFS):
        struct.pack_into("<I", code, POOL + i * 4, val)
    return code, a.labels["on"], a.labels["off"], a.labels["bss_here"]


def main() -> int:
    code, on_off, off_off, bss_off = build_code()
    assert len(code) == bss_off, (len(code), bss_off)
    assert bss_off % 4 == 0

    libobj = LIBOBJ.read_bytes()
    # 源字节自证：Bkup_Read 是 Thumb 函数序言
    assert (BKUP_READ_OFF & 1) == 1
    print(f"[libObj] Bkup_Read @0x{BKUP_READ_OFF:X}: {libobj[BKUP_READ_OFF - 1:BKUP_READ_OFF - 1 + 8].hex()}")
    assert libobj[BKUP_READ_OFF - 1:BKUP_READ_OFF - 1 + 4].hex() == "2de9f041"  # push.w {r4-r8,lr}
    # 源字节自证：PLT 桩 Backup_write（ARM 态，libObj+0x1080B4）
    stub = libobj[BKUP_WRITE_PLT_OFF:BKUP_WRITE_PLT_OFF + 12].hex()
    print(f"[libObj] Backup_write PLT @0x{BKUP_WRITE_PLT_OFF:X}: {stub}")
    assert stub == PLT_STUB_BYTES, stub

    # 反汇编自检：ldr.w 池落点 + adr r6 落点
    for ins in md.disasm(bytes(code), 0):
        if ins.mnemonic in ("ldr", "ldr.w") and "[pc" in ins.op_str:
            imm = int(ins.op_str.split("#")[-1].rstrip("]"), 0)
            tgt = ((ins.address + 4) & ~3) + imm
            assert POOL <= tgt < POOL + len(POOL_DEFS) * 4, (hex(ins.address), hex(tgt))
    got_bss = None
    for ins in md.disasm(bytes(code[:0x60]), 0):
        if ins.mnemonic.startswith("add") and "r6, pc" in ins.op_str:
            imm = int(ins.op_str.split("#")[-1].rstrip("]"), 0)
            got_bss = ((ins.address + 4) & ~3) + imm
            print(f"[自检] adr r6 -> code+0x{got_bss:X}  (bss 期望 0x{len(code):X})")
            break
    assert got_bss == len(code), hex(got_bss or 0)

    header = struct.pack("<III32s6I", smod.SMOD_MAGIC, 2,
                         smod.FLAG_RELOC | smod.FLAG_AUTO_ON,
                         "5G解锁".encode("utf-8").ljust(32, b"\0"),
                         len(code), fnv1a32(bytes(code)), BSS_SIZE,
                         on_off | 1, off_off | 1, 0)
    relocs = [(POOL + i * 4, lib) for i, (v, lib) in enumerate(POOL_DEFS) if lib is not None]
    rlc = bytearray(struct.pack("<IHH", smod.RELOC_MAGIC, len(LIB_RANGES), len(relocs)))
    for name, lo, hi in LIB_RANGES:
        rlc += struct.pack("<II24s", lo, hi, name.encode().ljust(24, b"\0"))
    for off_, lib in relocs:
        rlc += struct.pack("<I", (lib << 24) | off_)
    rlc += struct.pack("<I", fnv1a32(bytes(rlc)))

    blob = header + bytes(code) + bytes(rlc)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(blob)
    print(f"[生成] {OUT}")
    print(f"       {len(blob)} B sha256 {hashlib.sha256(blob).hexdigest()}")
    print(f"       code {len(code)} B (on=+0x{on_off:X} off=+0x{off_off:X} bss={BSS_SIZE}) RLC1 {len(rlc)} B ({len(relocs)} relocs)")
    info = smod.validate_payload(str(OUT), blob)
    print(f"[校验] smod OK name={info['name']!r} code={info['code_size']} hooks={len(info['hooks'])} bss={info.get('bss_size')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())