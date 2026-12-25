/* 从上游 a7c_ui_mod.h 抽出的 LUTMGR 依赖子集（通用服务 FS v2 / SD v1 / MEM v1 / NET v1 / TIME v1）。
 * 不引入 7CM UI 基座；由 up_shim.c 在本模块内实现同名服务。 */
#pragma once
#include <stdint.h>

#define A7C_UI_SVC_FS   0x0001u
#define A7C_UI_SVC_TIME 0x0002u
#define A7C_UI_SVC_SD   0x0005u
#define A7C_UI_SVC_MEM  0x0007u
#define A7C_UI_SVC_NET  0x000Cu

#define A7C_PACK_NAME_BYTES 256u
#define A7C_PACK_LIMIT 18u
typedef struct A7cPackInfo {
    char name[A7C_PACK_NAME_BYTES];
    uint32_t size;
    uint32_t looks;
    uint32_t flags;
} A7cPackInfo;

typedef struct A7cUiService {
    uint32_t id;
    uint32_t version;
    uint32_t size;
    uint32_t reserved;
    const void *vt;
} A7cUiService;
#define A7C_UI_SVC_SIZE 20u

/* --- FS v2 --- */
#define A7C_UI_FS_MAX_NAME 64u
#define A7C_UI_FS_MAX_READ 4096u
#define A7C_UI_FS_MAX_LIST 32u
#define A7C_UI_FS_OK          0
#define A7C_UI_FS_ERR_ARG    (-1)
#define A7C_UI_FS_ERR_DENIED (-2)
#define A7C_UI_FS_ERR_NOTFOUND (-3)
#define A7C_UI_FS_ERR_TOOSMALL (-4)
#define A7C_UI_FS_ERR_IO     (-5)
#define A7C_UI_FS_ERR_FULL   (-6)
#define A7C_UI_FS_ERR_EXIST  (-7)

typedef struct A7cUiFsStat {
    uint32_t size;
    uint32_t is_dir;
    uint32_t mtime;
    uint32_t reserved;
} A7cUiFsStat;

typedef struct A7cUiFsEnt {
    char name[A7C_UI_FS_MAX_NAME];
    uint32_t size;
    uint32_t is_dir;
    uint32_t reserved;
} A7cUiFsEnt;

typedef struct A7cUiFsV2Vt {
    int32_t (*stat)(const char *path, A7cUiFsStat *out);
    int32_t (*list)(const char *path, A7cUiFsEnt *out, uint32_t cap, uint32_t *count);
    int32_t (*read)(const char *path, uint32_t off, void *buf, uint32_t cap, uint32_t *out_len);
    int32_t (*write)(const char *path, const void *buf, uint32_t len);
    int32_t (*remove)(const char *path);
    int32_t (*replace)(const char *path, const char *tmp, const void *buf, uint32_t len);
    int32_t (*mkdir)(const char *path);
    int32_t (*sync_dir)(const char *path);
} A7cUiFsV2Vt;

/* --- SD v1 --- */
#define A7C_UI_SD_MAX_NAME 64u
#define A7C_UI_SD_MAX_LIST 64u
#define A7C_UI_SD_OK          0
#define A7C_UI_SD_ERR_ARG    (-1)
#define A7C_UI_SD_ERR_NOTMOUNT (-2)
#define A7C_UI_SD_ERR_NOTFOUND (-3)
#define A7C_UI_SD_ERR_TOOSMALL (-4)
#define A7C_UI_SD_ERR_IO     (-5)
#define A7C_UI_SD_ERR_FULL   (-6)

typedef struct A7cUiSdEnt {
    char name[A7C_UI_SD_MAX_NAME];
    uint32_t size;
    uint32_t is_dir;
    uint32_t reserved;
} A7cUiSdEnt;

typedef struct A7cUiSdVt {
    int32_t (*mounted)(void);
    int32_t (*list)(const char *dir, A7cUiSdEnt *out, uint32_t cap, uint32_t *count);
    int32_t (*stat)(const char *path, uint32_t *size);
    int32_t (*read)(const char *path, uint32_t off, void *buf, uint32_t cap, uint32_t *out_len);
    int32_t (*write)(const char *path, const void *buf, uint32_t len);
    int32_t (*remove)(const char *path);
} A7cUiSdVt;

/* --- MEM v1 --- */
typedef struct A7cUiMemVt {
    void *(*workspace_alloc)(uint32_t bytes);
    void (*workspace_free)(void *p, uint32_t bytes);
    int32_t (*read)(uint32_t va, void *buf, uint32_t len);
    int32_t (*write)(uint32_t va, const void *buf, uint32_t len);
    int32_t (*protect)(uint32_t va, uint32_t len, uint32_t prot);
} A7cUiMemVt;

/* --- NET v1 --- */
#define A7C_UI_NET_FLAG_READABLE    1u
#define A7C_UI_NET_FLAG_WRITABLE    2u
#define A7C_UI_NET_FLAG_PEER_CLOSED 4u
#define A7C_UI_NET_AGAIN          (-2)
#define A7C_UI_NET_ERR_ARG        (-1)
#define A7C_UI_NET_ERR_INUSE      (-3)
#define A7C_UI_NET_ERR_DENIED     (-4)
#define A7C_UI_NET_ERR_IO         (-5)

typedef struct A7cUiNetVt {
    int32_t (*listen_tcp)(uint32_t port);
    int32_t (*accept)(int32_t lfd);
    int32_t (*recv)(int32_t cfd, void *buf, uint32_t cap);
    int32_t (*send)(int32_t cfd, const void *buf, uint32_t len);
    int32_t (*close_fd)(int32_t fd);
    int32_t (*local_ip)(char *buf, uint32_t cap);
    int32_t (*status)(int32_t fd, uint32_t *flags);
} A7cUiNetVt;

/* --- TIME v1 --- */
typedef struct A7cUiTimeVt {
    uint32_t (*uptime_ms)(void);
    uint32_t (*wall_epoch_s)(void);
} A7cUiTimeVt;

const A7cUiService *a7c_ui_service_get(uint32_t id, uint32_t min_version);