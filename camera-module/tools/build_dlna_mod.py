#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build_dlna_mod.py — 构建「导图与 LUT」SMOD v2 模块（A7C FW 2.03）

流程：
  1) zig cc 交叉编译 src/*.c + src/*.S（Thumb-2, -fPIC, -neon, 链接基址 0）
     内容：DLNA RAW 两处补丁 + LUTMGR 7790 网页管理（从上游移植）+ 帧泵
  2) zig objcopy -O binary 取平铺 payload
  3) pyelftools 读符号/段表，校验 bss 贴 payload 末尾、无 .got/.plt
  4) NEON 审计 + 常量池槽 → --data
  5) 调 mt2mod.py 出包：
       hook0 = libdl-2.11.2.so + 0xbb0（dlopen 入口，patch 8 B）
       hook1 = libObj.so + 0x8a6cc4（UI 帧泵入口，patch 8 B）
       --extra-reloc 登记两个跳转续点字（libdl+0xbb9 / libObj+0x8a6ccd）
       注：PHONELINK 的 BLE 入口钩子不入 SMOD hook 表——libInfraBluetoothLowEnergy.so
       名字超 24B 无法进 RLC1，改由 pl_link.c 运行时从 maps 取基址自装 8B 跳板。
     默认写地址台账 modkit/used_addrs.json

用法：
  <venv python> tools/build_dlna_mod.py
  环境变量：ZIG / MT2MOD / LIB_ROOT / ADDR_BOOK 可覆盖默认路径
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

from elftools.elf.elffile import ELFFile

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
BUILD = ROOT / "build"
OFFSETS = ROOT / "offsets"

ZIG = os.environ.get("ZIG") or r"D:\fw203\zv-e10-toolkit\zv-e10-toolkit-main\linux\.venv\Lib\site-packages\ziglang\zig.exe"
MT2MOD = os.environ.get("MT2MOD") or r"D:\fw203\modkit\mt2mod.py"
LIB_ROOT = os.environ.get("LIB_ROOT") or str(ROOT / "fw")   # staging：含 libdl-2.11.2.so
ADDR_BOOK = os.environ.get("ADDR_BOOK") or r"D:\fw203\modkit\used_addrs.json"
MAPS = OFFSETS / "maps_live35.txt"

# ---- 构建会话（maps_live35.txt）：libdl 0x04026000 / libObj 0x06432000 ----
BASE_LIBDL = 0x04026000
HOOK0_OFF = 0xbb0            # dlopen 入口
HOOK0_RT = BASE_LIBDL + HOOK0_OFF
HOOK0_SZ = 8                 # 原厂 10b5 0b46 0b4c 84b0 → ldr.w pc,[pc]+addr
CONT_OFF = HOOK0_OFF + 8     # 续点 libdl+0xbb8
DLOPEN_CONT_SLOT_VAL = BASE_LIBDL + CONT_OFF + 1   # 0x04026bb9，低位置 1 = Thumb

BASE_LIBOBJ = 0x06432000
PUMP_HOOK_OFF = 0x8a6cc4     # UI 帧泵入口（2.03 原厂 2d e9 f0 41 04 46 21 4d）
PUMP_HOOK_RT = BASE_LIBOBJ + PUMP_HOOK_OFF
PUMP_HOOK_SZ = 8
PUMP_CONT_OFF = PUMP_HOOK_OFF + 8   # 续点 libObj+0x8a6ccc
PUMP_CONT_SLOT_VAL = BASE_LIBOBJ + PUMP_CONT_OFF + 1

# ---- BLE 写回调（libInfraBluetoothLowEnergy.so，maps_live35 基址 0x13aa4000）----
BASE_BLE = 0x13aa4000
BLE_HOOK_OFF = 0x2523c       # pvtCoreBleSeWriteEvt 入口（2.03 原厂 2d e9 f0 4f ad f5 1a 6d）
BLE_HOOK_RT = BASE_BLE + BLE_HOOK_OFF
BLE_HOOK_SZ = 8
BLE_CONT_OFF = BLE_HOOK_OFF + 8     # 续点 libInfraBluetoothLowEnergy+0x25244
BLE_CONT_SLOT_VAL = BASE_BLE + BLE_CONT_OFF + 1

MOD_NAME = "导图与LUT"
MOD_FILE = "导图与LUT.mod"
FLAGS = 0xC          # RELOC | AUTO_ON
FIXUP = 4
JUMP_TPL = "dff800f0"
CFLAGS = [
    "-target", "arm-linux-gnueabihf", "-mcpu=cortex_a5",
    "-mfloat-abi=hard", "-mfpu=vfpv3-d16",
    # A7C Cortex-A5 无 NEON：必须显式 -neon，否则 clang 可能生成 NEON 指令
    "-Xclang", "-target-feature", "-Xclang", "-neon",
    "-Xclang", "-target-feature", "-Xclang", "+thumb-mode",
    "-O2", "-fPIC", "-fvisibility=hidden",
    "-fno-unroll-loops",
    "-ffreestanding", "-fno-builtin", "-fno-stack-protector",
    "-fno-asynchronous-unwind-tables", "-fno-unwind-tables",
    "-ffunction-sections", "-fdata-sections",
    "-nostdlib",
    "-Wl,-T," + str(SRC / "dlna_mod.ld"),
    "-Wl,--build-id=none",
    "-Wl,-e,dlna_dlopen_entry",
    "-I", str(SRC),
]


def run(cmd, **kw):
    print("$", " ".join(str(c) for c in cmd))
    return subprocess.run(cmd, check=True, text=True, **kw)


def elf_scan(path: Path):
    with open(path, "rb") as f:
        e = ELFFile(f)
        syms, secs, funcs = {}, {}, []
        for sec in e.iter_sections():
            secs[sec.name] = (sec["sh_addr"], sec["sh_size"], sec["sh_type"])
            if sec.name == ".symtab":
                for s in sec.iter_symbols():
                    if s.name:
                        syms[s.name] = s["st_value"]
                    if (s["st_info"]["type"] == "STT_FUNC" and s["st_size"] > 0
                            and s["st_value"]):
                        funcs.append((s["st_value"] & ~1, s["st_size"]))
    return syms, secs, funcs


def const_pool_slots(payload: bytes, funcs, text_lo: int, text_hi: int):
    """clang -fPIC 的字面量池夹在 .text 内，不在指令流里；沿控制流遍历每个函数的
    PC 相对加载，返回这些池槽 [(lo,hi)]，交给 mt2mod 作 --data 不透明区。"""
    from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB
    md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
    bcc_re = re.compile(r"^b(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)(\.w)?$")

    def tgt_of(op):
        try:
            return int(op.rsplit("#", 1)[-1].strip(), 0)
        except ValueError:
            return None

    slots = set()
    seen = set()
    for s0, sz0 in funcs:
        if s0 >= len(payload):
            continue
        limit = min(s0 + sz0, len(payload))
        stack = [s0]
        while stack:
            pc = stack.pop()
            while s0 <= pc < limit and pc not in seen and (pc & 1) == 0:
                seen.add(pc)
                ins = next(md.disasm(payload[pc:pc + 4], pc), None)
                if ins is None:
                    break
                if "[pc" in ins.op_str and (ins.mnemonic.startswith("ldr") or ins.mnemonic.startswith("vldr")):
                    try:
                        imm = int(ins.op_str.split("#")[-1].rstrip("]").strip(), 0)
                    except ValueError:
                        imm = None
                    if imm is not None:
                        t = ((ins.address + 4) & ~3) + imm
                        if text_lo <= t <= min(text_hi, len(payload)) - 4:
                            slots.add(t)
                mn, op, sz = ins.mnemonic, ins.op_str, ins.size
                regs = [x.strip() for x in op.replace("{", "").replace("}", "").split(",")]
                if mn.startswith(("bx", "tb")) or "pc" in regs:
                    break
                if mn.startswith("bl") and not mn.startswith("blx") and "#" in op:
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                if mn.startswith("cb") and "#" in op:
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                if mn in ("b", "b.w", "bal"):
                    t = tgt_of(op)
                    if t is None:
                        break
                    pc = t
                    continue
                if bcc_re.match(mn):
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                pc += sz
    # 第二遍：线性补扫。CFG 走不到的块（如 switch 表后的代码）引用的字面量池
    # 也要登记；遇到已登记的池槽跳过，避免把池字节误译成代码（B37）。
    for s0, sz0 in funcs:
        if s0 >= len(payload):
            continue
        limit = min(s0 + sz0, len(payload))
        pc = s0
        while pc + 4 <= limit:
            if pc in slots:
                pc += 4
                continue
            ins = next(md.disasm(payload[pc:pc + 4], pc), None)
            if ins is None:
                pc += 2
                continue
            if "[pc" in ins.op_str and (ins.mnemonic.startswith("ldr") or ins.mnemonic.startswith("vldr")):
                try:
                    imm = int(ins.op_str.split("#")[-1].rstrip("]").strip(), 0)
                except ValueError:
                    imm = None
                if imm is not None:
                    t = ((ins.address + 4) & ~3) + imm
                    if s0 <= t <= limit - 4:
                        slots.add(t)
            if ins.size <= 0:
                pc += 2
            else:
                pc += ins.size
    merged = []
    for t in sorted(slots):
        if merged and merged[-1][1] == t:
            merged[-1] = (merged[-1][0], t + 4)
        else:
            merged.append((t, t + 4))
    return merged


def neon_audit(elf_path: Path, payload: bytes, funcs):
    """真机无 NEON：1) .ARM.attributes 不得带 Advanced_SIMD_arch(0x0c)
    2) 沿控制流反汇编不得出现 NEON 指令 / q 寄存器 / d16-d31。"""
    from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB
    with open(elf_path, "rb") as f:
        e = ELFFile(f)
        attr = e.get_section_by_name(".ARM.attributes")
        adata = attr.data() if attr is not None else b""
    assert b"\x0c\x02" not in adata, "ELF .ARM.attributes 仍标 Advanced_SIMD_arch=2 —— NEON 没关掉"
    md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
    neon_base = {"vld1", "vld2", "vld3", "vld4", "vst1", "vst2", "vst3", "vst4",
                 "vdup", "vext", "vzip", "vuzp", "vtrn", "vshl", "vshr", "vsli", "vsri",
                 "vand", "vorr", "veor", "vbic", "vbsl", "vmvn", "vswp", "vcombine",
                 "vmovl", "vmovn", "vaddl", "vaddw", "vmull", "vmlal", "vmlsl",
                 "vpadd", "vpmax", "vpmin", "vrev16", "vrev32", "vrev64", "vcnt"}
    qre = re.compile(r"\bq(?:[0-9]|1[0-5])\b")
    dre = re.compile(r"\bd(?:1[6-9]|2[0-9]|3[01])\b")
    bcc_re = re.compile(r"^b(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)(\.w)?$")

    def tgt_of(op):
        try:
            return int(op.rsplit("#", 1)[-1].strip(), 0)
        except ValueError:
            return None

    seen, bad, n_ins = set(), [], 0
    for s0, sz0 in funcs:
        if s0 >= len(payload):
            continue
        limit = min(s0 + sz0, len(payload))
        stack = [s0]
        while stack:
            pc = stack.pop()
            while s0 <= pc < limit and pc not in seen and (pc & 1) == 0:
                seen.add(pc)
                ins = next(md.disasm(payload[pc:pc + 4], pc), None)
                if ins is None:
                    break
                n_ins += 1
                base = ins.mnemonic.split(".")[0]
                if base in neon_base or qre.search(ins.op_str) or dre.search(ins.op_str):
                    bad.append(f"{ins.address:04x} {ins.mnemonic} {ins.op_str}")
                mn, op, sz = ins.mnemonic, ins.op_str, ins.size
                regs = [x.strip() for x in op.replace("{", "").replace("}", "").split(",")]
                if mn.startswith(("bx", "tb")) or "pc" in regs:
                    break
                if mn.startswith("bl") and not mn.startswith("blx") and "#" in op:
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                if mn.startswith("cb") and "#" in op:
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                if mn in ("b", "b.w", "bal"):
                    t = tgt_of(op)
                    if t is None:
                        break
                    pc = t
                    continue
                if bcc_re.match(mn):
                    t = tgt_of(op)
                    if t is not None and s0 <= t < limit:
                        stack.append(t)
                    pc += sz
                    continue
                pc += sz
    assert not bad, f"发现 NEON 指令/寄存器（真机会非法指令崩溃）: {bad[:8]}"
    print(f"[elf] NEON 审计 OK：无 Advanced_SIMD 属性；沿控制流走 {n_ins} 条指令，无 NEON/q/d16-d31")


def main() -> int:
    BUILD.mkdir(exist_ok=True)
    elf = BUILD / "dlna_mod.elf"
    binp = BUILD / "dlna_mod.bin"
    mod = BUILD / MOD_FILE
    rep = BUILD / "dlna_mod.report.md"

    # ---- 1. 编译 ----
    run([ZIG, "cc", *CFLAGS,
         str(SRC / "dlna_mod.c"), str(SRC / "pl_link.c"),
         str(SRC / "lut_web.c"), str(SRC / "lutmgr_store.c"),
         str(SRC / "up_shim.c"), str(SRC / "zvc_fsys.c"),
         str(SRC / "dlna_hooks.S"), str(SRC / "up_sys_asm.S"),
         "-o", str(elf)])
    run([ZIG, "objcopy", "-O", "binary", str(elf), str(binp)])

    # ---- 2. ELF 信息 ----
    syms, secs, funcs = elf_scan(elf)
    payload = binp.read_bytes()
    print("\n[elf] sections:")
    for nm in (".text", ".rodata", ".data", ".bss"):
        if nm in secs:
            a, sz, _ty = secs[nm]
            print(f"   {nm:<8} 0x{a:05X}..0x{a + sz:05X}  ({sz} B)")
    print(f"[elf] payload {len(payload)} B")
    neon_audit(elf, payload, funcs)

    def need(name):
        if name not in syms:
            sys.exit(f"[停止] ELF 缺符号 {name}")
        return syms[name]

    bss_start = need("__bss_start")
    bss_end = need("__bss_end")
    assert bss_start == len(payload), \
        f"__bss_start 0x{bss_start:X} != payload 长度 0x{len(payload):X}"
    assert len(payload) % 8 == 0, "payload 长度应为 8 的倍数"
    bss = bss_end - bss_start
    assert bss % 4 == 0 and bss > 0, f"bss={bss} 异常（需 >0 且 4 对齐）"
    assert ".got" not in secs and ".plt" not in secs, "出现 .got/.plt —— -fPIC 生成了 GOT，需排查"
    assert secs.get(".data", (0, 0, ""))[0] + secs[".data"][1] == bss_start, ".data 末尾未对齐到 __bss_start"

    # ---- 3. 重定位字校验 + 禁止未定义符号 ----
    with open(elf, "rb") as f:
        _e = ELFFile(f)
        _sym = _e.get_section_by_name(".symtab")
        undef = [s.name for s in _sym.iter_symbols()
                 if s.name and s["st_shndx"] == "SHN_UNDEF"]
    assert not undef, f"出现未定义符号（可能调用了 libc）: {undef[:16]}"
    slot = need("dlna_dlopen_cont_slot")
    ro_lo, ro_sz, _ = secs[".rodata"]
    assert ro_lo <= slot < ro_lo + ro_sz, "dlna_dlopen_cont_slot 不在 .rodata 内"
    v = int.from_bytes(payload[slot:slot + 4], "little")
    assert v == DLOPEN_CONT_SLOT_VAL, f"续点字 0x{v:08X} != 0x{DLOPEN_CONT_SLOT_VAL:08X}"
    print(f"[elf] dlna_dlopen_cont_slot @0x{slot:X} = 0x{v:08X}（libdl+0x{CONT_OFF:X}|1）")
    pslot = need("lut_pump_cont_slot")
    assert ro_lo <= pslot < ro_lo + ro_sz, "lut_pump_cont_slot 不在 .rodata 内"
    pv = int.from_bytes(payload[pslot:pslot + 4], "little")
    assert pv == PUMP_CONT_SLOT_VAL, f"帧泵续点字 0x{pv:08X} != 0x{PUMP_CONT_SLOT_VAL:08X}"
    print(f"[elf] lut_pump_cont_slot @0x{pslot:X} = 0x{pv:08X}（libObj+0x{PUMP_CONT_OFF:X}|1）")
    bslot = need("ble_write_cont_slot")
    assert ro_lo <= bslot < ro_lo + ro_sz, "ble_write_cont_slot 不在 .rodata 内"
    bv = int.from_bytes(payload[bslot:bslot + 4], "little")
    assert bv == 0, f"BLE 续点字初值必须为 0（运行期自填）实际 0x{bv:08X}"
    ble_entry = need("ble_write_entry") & ~1
    print(f"[elf] ble_write_cont_slot @0x{bslot:X} = 0（运行期自填 BLE 实基址+0x{BLE_CONT_OFF:X}|1）")
    print(f"[elf] ble_write_entry @0x{ble_entry:X}（运行期由 pl_ble_install 自装 8B 跳板）")

    hooks = {"entry": need("dlna_dlopen_entry") & ~1,
             "pump": need("lut_pump_entry") & ~1,
             "on": need("dlna_mod_on") & ~1,
             "off": need("dlna_mod_off") & ~1}
    print("[elf] 符号:", {k: hex(x) for k, x in hooks.items()})

    # ---- 4. mt2mod ----
    text_lo, text_sz, _ = secs[".text"]
    da_lo, da_sz, _ = secs.get(".data", (bss_start, 0, ""))
    cmd = [sys.executable, str(MT2MOD),
           "--payload", str(binp), "--maps", str(MAPS), "--lib-root", LIB_ROOT,
           "--hook", f"{HOOK0_RT:#x}:{HOOK0_SZ}:{hooks['entry']:#x}",
           "--hook", f"{PUMP_HOOK_RT:#x}:{PUMP_HOOK_SZ}:{hooks['pump']:#x}",
           "--on", f"{hooks['on']:#x}",
           "--off", f"{hooks['off']:#x}",
           "--name", MOD_NAME, "--flags", f"{FLAGS:#x}", "--bss", f"{bss:#x}",
           "--fixup", str(FIXUP), "--jump-template", JUMP_TPL,
           "--extra-reloc", f"{slot:#x}:libdl-2.11.2.so:{CONT_OFF + 1:#x}",
           "--extra-reloc", f"{pslot:#x}:libObj.so:{PUMP_CONT_OFF + 1:#x}",
           "--addr-book", ADDR_BOOK,
           "--out", str(mod), "--report", str(rep)]
    if ro_sz:
        cmd += ["--data", f"{ro_lo:#x}:{ro_sz:#x}"]
    if da_sz:
        cmd += ["--data", f"{da_lo:#x}:{da_sz:#x}"]
    ro_end = ro_lo + ro_sz
    if ro_sz and da_sz and ro_end < da_lo:
        cmd += ["--data", f"{ro_end:#x}:{da_lo - ro_end:#x}"]
    pools = const_pool_slots(payload, funcs, text_lo, text_lo + text_sz)
    print(f"[elf] clang 常量池槽 {sum(b - a for a, b in pools) // 4} 个 / {len(pools)} 段（--data 不透明区）")
    for a, b in pools:
        cmd += ["--data", f"{a:#x}:{b - a:#x}"]
    run(cmd)
    print(f"\n[完成] {mod}  ({mod.stat().st_size} B)")
    return 0


if __name__ == "__main__":
    sys.exit(main())