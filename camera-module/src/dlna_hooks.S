/* dlna_hooks.S — DLNA RAW 支持模块：libdl dlopen 入口钩子（Thumb-2，位置无关）
 *
 * 目标：libdl-2.11.2.so + 0xbb0（dlopen 入口），patch 8 B = ldr.w pc,[pc,#0] + 地址字。
 * 原厂入口 0xbb0..0xbc0 反汇编：
 *   0xbb0: 10b5    push {r4,lr}
 *   0xbb2: 0b46    mov  r3,r1
 *   0xbb4: 0b4c    ldr  r4,[pc,#0x2c]   ; 字面量在 0xbe4 = 0x0000a508
 *   0xbb6: 84b0    sub  sp,#0x10
 *   0xbb8: 7c44    add  r4,pc           ; r4 = 0xa508 + 0xbbc = 0xb0c4 (&_dlfcn_hook)
 *   0xbba: 2468    ldr  r4,[r4]
 *   0xbbc: 74b9    cbnz r4,0xbdc        ; 内部 _dlfcn_hook 为空走 0xbc0 的 bl 0xf70
 *   0xbd4: 0390 / 0xbd4: add sp,#0x10 ; 0xbd6: pop {r4,pc}
 *
 * 跳板流程：
 *   push 6 字（含 lr，24B 保持 8 对齐）→ dlna_check_path(filename)
 *   → 结果存栈 → 恢复 r0/r1 → lr = dlna_dlopen_after
 *   → 复刻原厂序言（push {r4,lr}; mov r3,r1; movw r4,#0xa508; sub sp,#0x10）
 *   → ldr.w pc, [dlna_dlopen_cont_slot]（= libdl 基址 + 0xbb8，RLC1 重定位）
 *   → dlopen 返回（原厂 epilogue 的 pop {r4,pc} 弹出 lr=after）
 *   → after：保存 r0 返回值；need 时调 dlna_after_dlopen()（找库/验门禁/打两处补丁）
 *   → 还原 r0 返回值，pop 6 字把调用者 lr 弹进 pc 返回。
 *
 * 帧布局：S=进 dlopen 时 sp
 *   进钩子 push.w {r0,r1,r2,r3,r12,lr} → sp=S-24（8 对齐）
 *   复刻 push {r4,lr} → S-32；sub sp,#0x10 → S-48（与原厂帧一致，dlopen 内部只动自己的帧）
 *   返回 after 时 sp 已由原厂 epilogue 弹回 S-24。
 */
    .syntax unified
    .thumb
    .text

/* ================= 钩子入口：替换 libdl dlopen 前 8 字节 ================= */
    .global dlna_dlopen_entry
    .thumb_func
    .type dlna_dlopen_entry, %function
dlna_dlopen_entry:
    push.w  {r0, r1, r2, r3, r12, lr}   /* 24B：S-24 ≡ 0 mod 8 */
    bl      dlna_check_path             /* r0 = filename → 1 表示 libInfraDlnaControl.so */
    str     r0, [sp, #12]               /* need 暂存到原 r3 槽 */
    ldr     r0, [sp, #0]                /* 恢复 r0 = filename */
    ldr     r1, [sp, #4]                /* 恢复 r1 = flags */
    adr.w   lr, dlna_dlopen_after
    adds    lr, lr, #1
    push    {r4, lr}                    /* 复刻 0xbb0: push {r4,lr} */
    mov     r3, r1                      /* 复刻 0xbb2: mov r3,r1 */
    movw    r4, #0xa508                 /* 复刻 0xbb4: ldr r4,=0xa508（movw+movt 同值） */
    movt    r4, #0x0000
    sub     sp, #0x10                   /* 复刻 0xbb6: sub sp,#0x10 */
    ldr.w   pc, dlna_dlopen_cont_slot   /* 跳 libdl+0xbb8（RLC1 重定位，Thumb 位已带） */
    .size dlna_dlopen_entry, .-dlna_dlopen_entry

/* ================= dlopen 返回后的落点 ================= */
    .thumb_func
    .type dlna_dlopen_after, %function
dlna_dlopen_after:
    /* sp = S-24；r0 = dlopen 返回值；r4 已由原厂 epilogue 恢复为调用者的 r4 */
    str     r0, [sp, #0]                /* 保存返回值（覆盖原 r0 槽） */
    ldr     r0, [sp, #12]               /* need ? */
    cbz     r0, 1f
    bl      dlna_after_dlopen           /* 内部：找 libInfraDlnaControl 基址并打补丁 */
1:
    ldr     r0, [sp, #0]                /* 无论是否打补丁都还原 dlopen 返回值 */
    pop.w   {r0, r1, r2, r3, r12, pc}   /* pc ← 调用者 lr；恢复 r0 结果 */
    .size dlna_dlopen_after, .-dlna_dlopen_after

/* ================= 帧泵入口：替换 libObj+0x8a6cc4 前 8 字节 =================
 * 原厂 0x8a6cc4:
 *   2d e9 f0 41  push.w {r4-r8,lr}
 *   04 46        mov r4,r0
 *   21 4d        ldr r5,[pc,#0x84]  ; 字面量 0x00b2c0ba
 * 每帧先调 lut_pump_hook() 推进 7790 HTTP 状态机，再复刻三条指令跳回 0x8a6ccc。
 */
    .global lut_pump_entry
    .thumb_func
    .type lut_pump_entry, %function
lut_pump_entry:
    push.w  {r0, r1, r2, r3, r12, lr}
    bl      lut_pump_hook
    pop.w   {r0, r1, r2, r3, r12, lr}
    push.w  {r4-r8, lr}                 /* 复刻 0x8a6cc4 */
    mov     r4, r0                      /* 复刻 0x8a6cc8 */
    movw    r5, #0xc0ba                 /* 复刻 0x8a6cca：ldr r5,=0x00b2c0ba */
    movt    r5, #0x00b2
    ldr.w   pc, lut_pump_cont_slot      /* 跳 libObj+0x8a6ccc（RLC1 重定位） */
    .size lut_pump_entry, .-lut_pump_entry

/* ================= BLE 写回调入口：替换 libInfraBluetoothLowEnergy.so+0x2523C 前 8 字节 =================
 * 原厂 0x2523C:
 *   2d e9 f0 4f  push.w {r4-r11,lr}
 *   ad f5 1a 6d  sub.w  sp,sp,#0x9a0
 * 回调只调 ble_write_hook() 置 pending，再原样回放原厂前 8B 跳回 +8。
 */
    .global ble_write_entry
    .thumb_func
    .type ble_write_entry, %function
ble_write_entry:
    push.w  {r0, r1, r2, r3, r12, lr}
    mrs     r0, apsr
    push    {r0, r1}
    bl      ble_write_hook
    pop     {r0, r1}
    msr     APSR_nzcvq, r0
    pop.w   {r0, r1, r2, r3, r12, lr}
    push.w  {r4-r11, lr}                /* 复刻 0x2523C */
    sub.w   sp, sp, #0x9a0              /* 复刻 0x25240 */
    ldr.w   pc, ble_write_cont_slot     /* 跳 libInfraBluetoothLowEnergy+0x25244（RLC1） */
    .size ble_write_entry, .-ble_write_entry

/* ================= 运行期自装 BLE 钩子用地址助手（避免 C 侧取地址产生 GOT） ================= */
    .section .text.ble_slot,"ax",%progbits
    .align 2
    .global ble_cont_slot_addr
    .thumb_func
    .type ble_cont_slot_addr, %function
ble_cont_slot_addr:
    adr     r0, ble_write_cont_slot
    bx      lr
    .size ble_cont_slot_addr, .-ble_cont_slot_addr

    .align 2
    .global ble_write_entry_addr
    .thumb_func
    .type ble_write_entry_addr, %function
ble_write_entry_addr:
    adr     r0, ble_write_entry
    orr     r0, r0, #1
    bx      lr
    .size ble_write_entry_addr, .-ble_write_entry_addr

/* ================= 内联 syscall 助手（C 侧 Thumb 禁写 r7，放汇编） ================= */
    .global dlna_sys3
    .thumb_func
    .type dlna_sys3, %function
dlna_sys3:
    /* long dlna_sys3(long nr, long a1, long a2, long a3)  (AAPCS: r0..r3) */
    push    {r4, lr}
    mov     r4, r7
    mov     r7, r0
    mov     r0, r1
    mov     r1, r2
    mov     r2, r3
    svc     #0
    mov     r7, r4
    pop     {r4, pc}
    .size dlna_sys3, .-dlna_sys3

/* ================= 重定位字：libdl-2.11.2.so + 0xbb8（Thumb） =================
 * 链接会话（maps_live35.txt）里 libdl r-xp 基址 0x04026000；低位置 1 表 Thumb 状态。
 * build 脚本用 --extra-reloc 把这个 4 字节登记进 RLC1：运行时变成 实基址 + 0xbb9。 */
    .section .rodata.dlna_slots
    .align 2
    .global dlna_dlopen_cont_slot
dlna_dlopen_cont_slot:
    .word   0x04026bb9

/* libObj+0x8a6ccc（Thumb）：链接会话 libObj 基址 0x06432000 + 0x8a6ccc + 1 */
    .align 2
    .global lut_pump_cont_slot
lut_pump_cont_slot:
    .word   0x06cd8ccd

/* BLE 续点 +0x25244（Thumb）：此处初值 0，由 pl_link.c 的 pl_ble_install()
 * 在运行时写入「BLE 实基址 + 0x25244 | 1」并刷新指令缓存。
 * 注意：库名 libInfraBluetoothLowEnergy.so 长 29 字符，超出 RLC1 的 24B 库名槽，
 * 无法登记进 RLC1（core maps_bases 用完整 leaf 名比对会失败），因此改由模块运行期自装钩子。 */
    .align 2
    .global ble_write_cont_slot
ble_write_cont_slot:
    .word   0x00000000