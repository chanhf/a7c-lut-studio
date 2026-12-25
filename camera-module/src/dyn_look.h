/* 上游 ZVLOOK01 常量/结构最小子集（来自 src/zvc_look_adjust.h 与 fl4_kmod/dyn_look.h）。 */
#pragma once
#include <stdint.h>

#define ZVC_VISIBLE_LOOKS 18u
#define ZVC_LOOK_ID_BYTES 32u

typedef struct {
    int8_t contrast, saturation, highlights, shadows;
    uint8_t fade, strength10;
} ZvcLookAdjust;

static inline int zvc_adjust_valid(ZvcLookAdjust a)
{
    return a.contrast >= -9 && a.contrast <= 9 &&
           a.saturation >= -9 && a.saturation <= 9 &&
           a.highlights >= -9 && a.highlights <= 9 &&
           a.shadows >= -9 && a.shadows <= 9 &&
           a.fade <= 9 && a.strength10 >= 1 && a.strength10 <= 10;
}

#if defined(__arm__)
_Static_assert(sizeof(ZvcLookAdjust) == 6, "adjust layout");
#endif