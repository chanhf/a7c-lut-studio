/* 合并模块内部声明：LUT 包存储 + 7790 网页管理（无 7CM UI 部分）。 */
#pragma once
#include <stdint.h>
#include "up_host.h"
#include "look_bundle.h"

/* 包库/导入/激活/删除（lutmgr_store.c，经通用 FS/SD/MEM 服务）。 */
int32_t mgr_list_packs(A7cPackInfo *out, uint32_t cap, char *active,
                       uint32_t active_cap);
int32_t mgr_list_imports(A7cPackInfo *out, uint32_t cap, uint32_t *out_count);
int32_t mgr_activate(const char *name);
int32_t mgr_import_one(const char *name);
int32_t mgr_delete(const char *name, int32_t *out_fallback);

const A7cUiFsV2Vt *mgr_fs_vt(void);
const A7cUiSdVt *mgr_sd_vt(void);
const A7cUiMemVt *mgr_mem_vt(void);
int32_t mgr_name_check(const char *name);
int32_t mgr_active_name(char *out, uint32_t cap);

/* Wi-Fi 网页管理（lut_web.c）。 */
#define LUT_WEB_OK            0
#define LUT_WEB_ERR_SERVICE (-1)
#define LUT_WEB_ERR_NOMEM   (-2)
#define LUT_WEB_ERR_INUSE   (-3)
#define LUT_WEB_ERR_LISTEN  (-4)
#define LUT_WEB_PORT         7790u
int32_t lut_web_start(char *ip_out, uint32_t ip_cap, char *token_out,
                      uint32_t token_cap);
void lut_web_stop(void);
void lut_web_pump(void);
uint32_t lut_web_state(void);
uint32_t lut_web_take_dirty(void);
const char *lut_web_ip(void);
const char *lut_web_token(void);
void lut_web_refresh_token(void);