/* up_sys_asm.S — ARM EABI 裸 syscall 包装（Thumb-2）。
 * long up_syscall(long nr, long a1, long a2, long a3, long a4, long a5, long a6)
 * 入口：r0=nr, r1=a1, r2=a2, r3=a3, [sp]=a4, [sp+4]=a5, [sp+8]=a6
 * 返回：r0（负值为 -errno）。
 */
    .syntax unified
    .thumb

    .section .text.up_syscall, "ax", %progbits
    .align 2
    .global up_syscall
    .type up_syscall, %function
    .thumb_func
up_syscall:
    push {r4, r5, r7, lr}
    mov r7, r0
    mov r0, r1
    mov r1, r2
    mov r2, r3
    ldr r3, [sp, #16]
    ldr r4, [sp, #20]
    ldr r5, [sp, #24]
    svc #0
    pop {r4, r5, r7, pc}
    .size up_syscall, .-up_syscall