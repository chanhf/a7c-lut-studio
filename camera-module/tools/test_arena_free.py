#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""test_arena_free.py — 主机侧复现 / 回归 up_shim.c 的 arena_free 卡死

场景：模块 OFF 时 lut_web_stop() 释放 73728B 的 7790 工作区。
旧版 arena_free 把空闲块并入 prev 后 continue，却不推进 off，会在同一块上死循环。
用法：python tools/test_arena_free.py
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src" / "up_shim.c"
ZIG = os.environ.get("ZIG") or r"D:\fw203\zv-e10-toolkit\zv-e10-toolkit-main\linux\.venv\Lib\site-packages\ziglang\zig.exe"

BEGIN = "/* ---------------- MEM v1：静态 arena ---------------- */"
END = "static int32_t mem_read"

FIXED_MERGE = """        u32 cur_sz = cur->size;
        if (prev && !prev->used && !cur->used) {
            /* 吞并后面的空闲块；off 必须按被吞并块的原尺寸前进，
             * 否则会一直停在同一块上空转（曾导致点 OFF 卡死）。 */
            prev->size += (u32)sizeof(Blk) + cur_sz;
        } else {
            prev = cur;
        }
        off += (u32)sizeof(Blk) + cur_sz;
"""

BUGGY_MERGE = """        if (prev && !prev->used && !cur->used) {
            prev->size += (u32)sizeof(Blk) + cur->size;
            continue;
        }
        prev = cur;
        off += (u32)sizeof(Blk) + cur->size;
"""

PRELUDE = """#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
typedef unsigned char u8;
typedef unsigned int u32;
typedef int i32;
"""

MAIN = r"""
static void check(int ok, const char *what) {
    if (!ok) { printf("FAIL %s\n", what); exit(1); }
}
int main(void) {
    const u32 WS = 73728u; /* lut_web.c LW_WORK_BYTES */
    void *p1 = arena_alloc(WS);
    printf("alloc1 %p\n", p1); fflush(stdout);
    check(p1 != 0, "alloc1");
    arena_free(p1, WS);
    printf("free1 ok\n"); fflush(stdout);

    void *p2 = arena_alloc(WS);
    check(p2 == p1, "reuse after free");
    arena_free(p2, WS);

    void *a = arena_alloc(WS);
    void *b = arena_alloc(1024u);
    check(a && b && a != b, "two blocks");
    arena_free(a, WS);
    arena_free(b, 1024u);

    void *big = arena_alloc(200000u);
    check(big == a, "coalesce whole arena");
    arena_free(big, 200000u);

    void *full = arena_alloc(262128u);
    check(full == a, "full arena alloc");
    arena_free(full, 262128u);
    printf("PASS arena alloc/free cycles\n");
    return 0;
}
"""


def build_variant(arena_src: str, buggy: bool, out_c: Path, out_exe: Path) -> None:
    arena = arena_src
    if buggy:
        assert FIXED_MERGE in arena, "找不到修复后的合并块文本"
        arena = arena.replace(FIXED_MERGE, BUGGY_MERGE)
    else:
        assert FIXED_MERGE in arena, "找不到修复后的合并块文本（源码是否已被回退？）"
    out_c.write_text(PRELUDE + "\n" + arena + "\n" + MAIN, encoding="utf-8")
    r = subprocess.run([ZIG, "cc", "-O2", "-o", str(out_exe), str(out_c)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:])


def run_variant(exe: Path, timeout: float) -> tuple[str, int | None]:
    try:
        r = subprocess.run([str(exe)], capture_output=True, text=True, timeout=timeout)
        return (r.stdout + r.stderr).strip(), r.returncode
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or b"")
        if isinstance(out, bytes):
            out = out.decode("utf-8", "replace")
        return out.strip(), None


def main() -> int:
    text = SRC.read_text(encoding="utf-8")
    i = text.index(BEGIN)
    j = text.index(END, i)
    arena_src = text[i:j]
    with tempfile.TemporaryDirectory(prefix="arena_test_") as td:
        td = Path(td)
        # 1) 旧逻辑：预期 2 秒内卡死不返回
        old_c, old_exe = td / "old.c", td / "old.exe"
        build_variant(arena_src, True, old_c, old_exe)
        out, rc = run_variant(old_exe, 2.0)
        print(f"[旧版] rc={rc} out={out!r}")
        if rc is not None:
            print("FAIL：旧逻辑未复现卡死")
            return 1
        # 2) 修复后：预期跑完全部 alloc/free 循环
        new_c, new_exe = td / "new.c", td / "new.exe"
        build_variant(arena_src, False, new_c, new_exe)
        out, rc = run_variant(new_exe, 5.0)
        print(f"[修复] rc={rc} out={out}")
        if rc != 0 or "PASS arena alloc/free cycles" not in out:
            print("FAIL：修复版回归未通过")
            return 1
    print("ALL OK：旧版复现死循环，修复版 alloc/free 正常")
    return 0


if __name__ == "__main__":
    sys.exit(main())