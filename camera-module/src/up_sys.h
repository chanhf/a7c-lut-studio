/* ARM 裸 syscall / maps 解析等基础原语（模块与 shim 共用）。 */
#pragma once
#include <stdint.h>

long up_syscall(long nr, long a1, long a2, long a3, long a4, long a5, long a6);
int up_find_lib_base(const char *lib_name, uint32_t *out_base);
uint32_t up_now_ms(void);
uint32_t up_wall_epoch_s(void);