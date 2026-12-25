/* up_shim.c — 在 SMOD v2 模块内实现上游 LUTMGR 需要的通用服务子集。
 *   NET v1: ARM 裸 syscall 非阻塞 TCP（FRAME_PUMP 驱动）
 *   FS  v2: /setting/a7c 等路径的裸 Linux fs syscall（写/删/原子替换）
 *   SD  v1: 经 2.03 libInfraFsys.so 动态基址 + Fsys 符号（PrFILE2）
 *   MEM v1: 模块内 256 KB 静态 arena（避免依赖宿主 workspace）
 *   TIME v1: clock_gettime
 * 不依赖 libc；所有函数指针 vtable 在运行期构造（适配 PIC 任意加载基址）。
 */
#include <stdint.h>
#include "up_sys.h"
#include "up_host.h"
#include "zvc_fsys.h"

typedef unsigned char u8;
typedef unsigned int u32;
typedef int i32;

/* ---- ARM EABI syscall numbers ---- */
#define NR_read 3
#define NR_write 4
#define NR_open 5
#define NR_close 6
#define NR_unlink 10
#define NR_lseek 19
#define NR_rename 38
#define NR_mkdir 39
#define NR_ioctl 54
#define NR_fcntl 55
#define NR_fsync 118
#define NR_poll 168
#define NR_getdents64 217
#define NR_clock_gettime 263
#define NR_socket 281
#define NR_bind 282
#define NR_listen 284
#define NR_accept 285
#define NR_send 289
#define NR_recv 291
#define NR_setsockopt 294

#define O_RDONLY 0
#define O_WRONLY 1
#define O_CREAT 0x40
#define O_TRUNC 0x200
#define O_APPEND 0x400
#define O_NONBLOCK 0x800
#define O_DIRECTORY 0x4000
#define OPEN_WRITE_CREATE_TRUNC (O_WRONLY | O_CREAT | O_TRUNC)

#define SEEK_SET 0
#define SEEK_END 2
#define F_GETFL 3
#define F_SETFL 4
#define MSG_DONTWAIT 0x40
#define MSG_NOSIGNAL 0x4000
#define AF_INET 2
#define SOCK_STREAM 1
#define SOCK_DGRAM 2
#define SOL_SOCKET 1
#define SO_REUSEADDR 2
#define SIOCGIFADDR 0x8915
#define POLLIN 0x0001

/* ---- freestanding 内存原语（clang 会为结构体拷贝/清零生成 memcpy/memset 调用） ---- */
void *memcpy(void *dst, const void *src, uint32_t n)
{
    volatile u8 *d = (volatile u8 *)dst;
    const volatile u8 *s = (const volatile u8 *)src;
    for (uint32_t i = 0; i < n; i++) d[i] = s[i];
    return dst;
}

void *memset(void *dst, int c, uint32_t n)
{
    volatile u8 *d = (volatile u8 *)dst;
    for (uint32_t i = 0; i < n; i++) d[i] = (u8)c;
    return dst;
}

void *memmove(void *dst, const void *src, uint32_t n)
{
    volatile u8 *d = (volatile u8 *)dst;
    const volatile u8 *s = (const volatile u8 *)src;
    if ((uintptr_t)d < (uintptr_t)s) {
        for (uint32_t i = 0; i < n; i++) d[i] = s[i];
    } else {
        for (uint32_t i = n; i > 0; i--) d[i - 1] = s[i - 1];
    }
    return dst;
}

int memcmp(const void *a, const void *b, uint32_t n)
{
    const volatile u8 *x = (const volatile u8 *)a;
    const volatile u8 *y = (const volatile u8 *)b;
    for (uint32_t i = 0; i < n; i++) {
        if (x[i] != y[i]) return (int)x[i] - (int)y[i];
    }
    return 0;
}

static volatile u8 *vptr(u32 addr)
{
    return (volatile u8 *)(uintptr_t)addr;
}

static int mem_eq(const volatile u8 *p, const char *pat, u32 n)
{
    for (u32 i = 0; i < n; i++) {
        if (p[i] != (u8)pat[i])
            return 0;
    }
    return 1;
}

/* ---------------- maps 查找库基址 ---------------- */
int up_find_lib_base(const char *lib_name, uint32_t *out_base)
{
    static const char maps_path[] = "/proc/self/maps";
    char chunk[256];
    char line[256];
    u32 ll = 0;
    u32 base = 0;
    long fd = up_syscall(NR_open, (long)maps_path, O_RDONLY, 0, 0, 0, 0);
    if (fd < 0)
        return 0;
    for (;;) {
        long n = up_syscall(NR_read, fd, (long)chunk, sizeof(chunk), 0, 0, 0);
        if (n <= 0)
            break;
        for (long i = 0; i < n; i++) {
            char c = chunk[i];
            if (c == '\n') {
                line[ll] = 0;
                if (ll > 8) {
                    int hit = 0;
                    for (u32 k = 0; k + 1u < ll; k++) {
                        if (line[k] != lib_name[0])
                            continue;
                        u32 j = 0;
                        while (lib_name[j] && k + j < ll && line[k + j] == lib_name[j])
                            j++;
                        if (!lib_name[j]) { hit = 1; break; }
                    }
                    if (hit) {
                        int perms_ok = 0, off0 = 0;
                        for (u32 k = 0; k + 4u < ll; k++) {
                            if (line[k] == 'r' && line[k + 1] == '-' &&
                                line[k + 2] == 'x' && line[k + 3] == 'p')
                                perms_ok = 1;
                            if (line[k] == ' ' && line[k + 1] == '0' &&
                                line[k + 2] == '0' && line[k + 3] == '0' &&
                                line[k + 4] == '0' && line[k + 5] == '0' &&
                                line[k + 6] == '0' && line[k + 7] == '0' &&
                                line[k + 8] == '0' && line[k + 9] == ' ')
                                off0 = 1;
                        }
                        if (perms_ok && off0) {
                            u32 b = 0;
                            int ok = 1;
                            for (u32 k = 0; k < 8u; k++) {
                                char h = line[k];
                                u32 v;
                                if (h >= '0' && h <= '9') v = (u32)(h - '0');
                                else if (h >= 'a' && h <= 'f') v = (u32)(h - 'a' + 10);
                                else if (h >= 'A' && h <= 'F') v = (u32)(h - 'A' + 10);
                                else { ok = 0; break; }
                                b = (b << 4) | v;
                            }
                            if (ok && b) { base = b; break; }
                        }
                    }
                }
                ll = 0;
            } else if (ll + 1u < sizeof(line)) {
                line[ll++] = c;
            }
        }
        if (base)
            break;
    }
    up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    if (base && out_base)
        *out_base = base;
    return base != 0u;
}

/* ---------------- 时间 ---------------- */
uint32_t up_now_ms(void)
{
    u32 ts[2];
    long rc = up_syscall(NR_clock_gettime, 1 /*CLOCK_MONOTONIC*/, (long)ts, 0, 0, 0, 0);
    if (rc == 0)
        return (u32)(ts[0] * 1000u + ts[1] / 1000000u);
    return 0u;
}

uint32_t up_wall_epoch_s(void)
{
    u32 ts[2];
    long rc = up_syscall(NR_clock_gettime, 0 /*CLOCK_REALTIME*/, (long)ts, 0, 0, 0, 0);
    if (rc == 0)
        return ts[0];
    return 0u;
}

/* ---------------- Fsys（SD）基址 + API 表 ---------------- */
static ZvcFsysApi g_fsys_api;
static u32 g_fsys_ready;

static int sig4(u32 addr, u8 a, u8 b, u8 c, u8 d)
{
    volatile u8 *p = vptr(addr);
    return p[0] == a && p[1] == b && p[2] == c && p[3] == d;
}

const ZvcFsysApi *up_fsys_api(void)
{
    if (g_fsys_ready)
        return &g_fsys_api;
    u32 base = 0;
    if (!up_find_lib_base("libInfraFsys.so", &base))
        return 0;
    /* 2.03 libInfraFsys.so 指纹（与 2.02 同 RVA/同序言；防 maps 误命中） */
    if (!(sig4(base + 0x18a0cu, 0x26, 0x49, 0x01, 0x20) &&
          sig4(base + 0x18fc0u, 0x2c, 0x49, 0xf0, 0xb5) &&
          sig4(base + 0x19088u, 0x2d, 0xe9, 0xf0, 0x4f) &&
          sig4(base + 0x192a4u, 0x2d, 0xe9, 0xf0, 0x43) &&
          sig4(base + 0x19d38u, 0x4a, 0x49, 0x02, 0x46) &&
          sig4(base + 0x19e88u, 0x2d, 0xe9, 0xf0, 0x43) &&
          sig4(base + 0x1a074u, 0x54, 0x49, 0x2d, 0xe9) &&
          sig4(base + 0x1a1dcu, 0xf0, 0xb5, 0xad, 0xf5) &&
          sig4(base + 0x1e57cu, 0x2d, 0xe9, 0xf0, 0x43))) {
        return 0;
    }
    g_fsys_api.get_mounts = (uint32_t (*)(void))(uintptr_t)(base + 0x18a0du);
    g_fsys_api.open = (int (*)(const char *, uint32_t *, int))(uintptr_t)(base + 0x1e57du);
    g_fsys_api.read = (int (*)(int, void *, int32_t))(uintptr_t)(base + 0x19089u);
    g_fsys_api.close = (int (*)(int))(uintptr_t)(base + 0x18fc1u);
    g_fsys_api.find_first = (int (*)(const char *, uint32_t, void *))(uintptr_t)(base + 0x19e89u);
    g_fsys_api.find_next = (int (*)(void *))(uintptr_t)(base + 0x1a075u);
    g_fsys_api.write = (int (*)(int, const void *, int32_t))(uintptr_t)(base + 0x192a5u);
    g_fsys_api.flush = (int (*)(int))(uintptr_t)(base + 0x19d39u);
    g_fsys_api.remove = (int (*)(const char *))(uintptr_t)(base + 0x1a1ddu);
    g_fsys_ready = 1u;
    return &g_fsys_api;
}

/* ---------------- SD v1 ---------------- */
static int32_t sd_mounted(void)
{
    const ZvcFsysApi *api = up_fsys_api();
    if (!api)
        return 0;
    if (zvc_sd_select(api) >= 0)
        return 1;
    /* 没找到 ZVC 但仍有盘挂载时也让 info 能返回诊断 */
    return (api->get_mounts && api->get_mounts() != 0u) ? 1 : 0;
}

static ZvcFsysListEntry g_sd_ents[A7C_UI_SD_MAX_LIST] __attribute__((aligned(4)));
static u8 g_sd_find[ZVC_FSYS_FIND_INFO_BYTES] __attribute__((aligned(4)));

static int32_t sd_list(const char *dir, A7cUiSdEnt *out, uint32_t cap, uint32_t *count)
{
    if (count) *count = 0u;
    if (!dir || !out || !count)
        return A7C_UI_SD_ERR_ARG;
    const ZvcFsysApi *api = up_fsys_api();
    if (!api || zvc_sd_select(api) < 0)
        return A7C_UI_SD_ERR_NOTMOUNT;
    /* A7C 的 PrFILE2 对运行时拼出的 FindFirst 路径不稳定（会返回 0x80003F02），
     * 所以直接用当前活动盘符的静态通配字面量（B:/ZVC/* 等）。 */
    (void)dir;
    int n = zvc_fsys_list(api, zvc_sd_pattern(), g_sd_find, g_sd_ents,
                          A7C_UI_SD_MAX_LIST);
    if (n < 0)
        return A7C_UI_SD_ERR_IO;
    u32 cnt = (u32)n;
    if (cnt > A7C_UI_SD_MAX_LIST) cnt = A7C_UI_SD_MAX_LIST;
    if (cnt > cap) cnt = cap;
    for (u32 i = 0; i < cnt; i++) {
        const ZvcFsysListEntry *e = &g_sd_ents[i];
        const char *nm = e->name[0] ? e->name : e->short_name;
        u32 o = 0u;
        while (o + 1u < A7C_UI_SD_MAX_NAME && nm[o]) {
            out[i].name[o] = nm[o];
            o++;
        }
        out[i].name[o] = 0;
        out[i].size = e->size > 0xffffffffull ? 0xffffffffu : (u32)e->size;
        out[i].is_dir = (e->attr & ZVC_FSYS_ATTR_DIR) ? 1u : 0u;
        out[i].reserved = e->attr;
    }
    *count = cnt;
    return A7C_UI_SD_OK;
}

static int32_t sd_stat(const char *path, uint32_t *size)
{
    const ZvcFsysApi *api = up_fsys_api();
    if (!api || zvc_sd_select(api) < 0)
        return A7C_UI_SD_ERR_NOTMOUNT;
    if (size) *size = 0u;
    if (!path)
        return A7C_UI_SD_ERR_ARG;
    int ex = zvc_fsys_exists(api, path);
    if (ex == 1) return 1;
    if (ex == 0) return 0;
    return A7C_UI_SD_ERR_IO;
}

static int32_t sd_read(const char *path, uint32_t off, void *buf, uint32_t cap,
                       uint32_t *out_len)
{
    if (out_len) *out_len = 0u;
    const ZvcFsysApi *api = up_fsys_api();
    if (!api || zvc_sd_select(api) < 0)
        return A7C_UI_SD_ERR_NOTMOUNT;
    if (!path || !buf || !out_len)
        return A7C_UI_SD_ERR_ARG;
    uint32_t h = 0u;
    if (api->open(path, &h, ZVC_FSYS_O_RDONLY) != 0)
        return A7C_UI_SD_ERR_NOTFOUND;
    u8 skip[64];
    uint32_t left = off;
    while (left) {
        uint32_t want = left > (uint32_t)sizeof(skip) ? (uint32_t)sizeof(skip) : left;
        int r = api->read((int)h, skip, (int32_t)want);
        if (r <= 0) {
            (void)api->close((int)h);
            return r == 0 ? A7C_UI_SD_ERR_NOTFOUND : A7C_UI_SD_ERR_IO;
        }
        left -= (uint32_t)r;
    }
    uint32_t got = 0u;
    while (got < cap) {
        int r = api->read((int)h, (u8 *)buf + got, (int32_t)(cap - got));
        if (r < 0) {
            (void)api->close((int)h);
            return A7C_UI_SD_ERR_IO;
        }
        if (r == 0)
            break;
        got += (uint32_t)r;
    }
    (void)api->close((int)h);
    *out_len = got;
    return A7C_UI_SD_OK;
}

static int32_t sd_write(const char *path, const void *buf, uint32_t len)
{
    const ZvcFsysApi *api = up_fsys_api();
    if (!api || zvc_sd_select(api) < 0)
        return A7C_UI_SD_ERR_NOTMOUNT;
    if (!path || (!buf && len > 0u))
        return A7C_UI_SD_ERR_ARG;
    int rc = zvc_fsys_write_file(api, path, buf, len);
    if (rc == ZVC_FSYS_OK) return A7C_UI_SD_OK;
    if (rc == ZVC_FSYS_EFULL) return A7C_UI_SD_ERR_FULL;
    return A7C_UI_SD_ERR_IO;
}

static int32_t sd_remove(const char *path)
{
    const ZvcFsysApi *api = up_fsys_api();
    if (!api || zvc_sd_select(api) < 0)
        return A7C_UI_SD_ERR_NOTMOUNT;
    if (!path)
        return A7C_UI_SD_ERR_ARG;
    int ex = 0;
    int rc = zvc_fsys_remove_checked(api, path, &ex);
    if (rc == ZVC_FSYS_OK) return A7C_UI_SD_OK;
    if (rc == ZVC_FSYS_ENOENT) return A7C_UI_SD_ERR_NOTFOUND;
    return A7C_UI_SD_ERR_IO;
}

/* ---------------- FS v2（/setting 等 Linux 路径） ---------------- */
static int32_t fs_map_open(long rc)
{
    if (rc == -2L || rc == -20L || rc == -21L) return A7C_UI_FS_ERR_NOTFOUND;
    if (rc == -13L) return A7C_UI_FS_ERR_DENIED;
    return A7C_UI_FS_ERR_IO;
}

static int32_t fs_stat(const char *path, A7cUiFsStat *out)
{
    if (!path || !out)
        return A7C_UI_FS_ERR_ARG;
    long fd = up_syscall(NR_open, (long)path, O_RDONLY, 0, 0, 0, 0);
    if (fd < 0)
        return fs_map_open(fd);
    long sz = up_syscall(NR_lseek, fd, 0, SEEK_END, 0, 0, 0);
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    if (sz < 0)
        return A7C_UI_FS_ERR_IO;
    out->size = (u32)sz;
    out->is_dir = 0u;
    out->mtime = 0u;
    out->reserved = 0u;
    return A7C_UI_FS_OK;
}

static int32_t fs_list(const char *path, A7cUiFsEnt *out, uint32_t cap, uint32_t *count)
{
    if (count) *count = 0u;
    if (!path || !out || !count)
        return A7C_UI_FS_ERR_ARG;
    long fd = up_syscall(NR_open, (long)path, O_RDONLY | O_DIRECTORY, 0, 0, 0, 0);
    if (fd < 0)
        return fs_map_open(fd);
    u8 buf[1024];
    u32 n_out = 0u;
    for (;;) {
        long n = up_syscall(NR_getdents64, fd, (long)buf, (long)sizeof(buf), 0, 0, 0);
        if (n < 0) {
            (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
            return A7C_UI_FS_ERR_IO;
        }
        if (n == 0)
            break;
        u32 pos = 0u;
        while (pos + 19u < (u32)n) {
            volatile u8 *e = (volatile u8 *)(buf + pos);
            u32 reclen = (u32)e[16] | ((u32)e[17] << 8);
            u8 dtype = e[18];
            if (reclen < 19u || pos + reclen > (u32)n)
                break;
            const char *nm = (const char *)(buf + pos + 19u);
            if (!(nm[0] == '.' && (nm[1] == 0 || (nm[1] == '.' && nm[2] == 0)))) {
                if (n_out < cap) {
                    u32 o = 0u;
                    while (o + 1u < A7C_UI_FS_MAX_NAME && nm[o]) {
                        out[n_out].name[o] = nm[o];
                        o++;
                    }
                    out[n_out].name[o] = 0;
                    out[n_out].size = 0u;
                    out[n_out].is_dir = (dtype == 4u) ? 1u : 0u;
                    out[n_out].reserved = 0u;
                }
                n_out++;
            }
            pos += reclen;
        }
    }
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    *count = n_out > cap ? cap : n_out;
    return A7C_UI_FS_OK;
}

static int32_t fs_read(const char *path, uint32_t off, void *buf, uint32_t cap,
                       uint32_t *out_len)
{
    if (out_len) *out_len = 0u;
    if (!path || !buf || !out_len)
        return A7C_UI_FS_ERR_ARG;
    long fd = up_syscall(NR_open, (long)path, O_RDONLY, 0, 0, 0, 0);
    if (fd < 0)
        return fs_map_open(fd);
    if (off) {
        long r = up_syscall(NR_lseek, fd, (long)off, SEEK_SET, 0, 0, 0);
        if (r < 0) {
            (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
            return A7C_UI_FS_ERR_IO;
        }
    }
    u32 got = 0u;
    while (got < cap) {
        long r = up_syscall(NR_read, fd, (long)((u8 *)buf + got), (long)(cap - got), 0, 0, 0);
        if (r < 0) {
            if (r == -4L) continue;
            (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
            return A7C_UI_FS_ERR_IO;
        }
        if (r == 0)
            break;
        got += (u32)r;
    }
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    *out_len = got;
    return A7C_UI_FS_OK;
}

static int32_t fs_write(const char *path, const void *buf, uint32_t len)
{
    if (!path || (!buf && len > 0u))
        return A7C_UI_FS_ERR_ARG;
    long fd = up_syscall(NR_open, (long)path, OPEN_WRITE_CREATE_TRUNC, 0600, 0, 0, 0);
    if (fd < 0)
        return fs_map_open(fd);
    const u8 *p = (const u8 *)buf;
    u32 off = 0u;
    while (off < len) {
        long w = up_syscall(NR_write, fd, (long)(p + off), (long)(len - off), 0, 0, 0);
        if (w == -4L)
            continue;
        if (w <= 0) {
            (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
            return (w == -28L) ? A7C_UI_FS_ERR_FULL : A7C_UI_FS_ERR_IO;
        }
        off += (u32)w;
    }
    if (len > 0u) {
        long s = up_syscall(NR_fsync, fd, 0, 0, 0, 0, 0);
        if (s < 0) {
            (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
            return A7C_UI_FS_ERR_IO;
        }
    }
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    return A7C_UI_FS_OK;
}

static int32_t fs_remove(const char *path)
{
    if (!path)
        return A7C_UI_FS_ERR_ARG;
    long rc = up_syscall(NR_unlink, (long)path, 0, 0, 0, 0, 0);
    if (rc == 0L) return A7C_UI_FS_OK;
    if (rc == -2L) return A7C_UI_FS_ERR_NOTFOUND;
    if (rc == -13L) return A7C_UI_FS_ERR_DENIED;
    return A7C_UI_FS_ERR_IO;
}

static int32_t fs_mkdir(const char *path)
{
    if (!path)
        return A7C_UI_FS_ERR_ARG;
    long rc = up_syscall(NR_mkdir, (long)path, 0700, 0, 0, 0, 0);
    if (rc == 0L || rc == -17L)
        return A7C_UI_FS_OK;
    if (rc == -13L) return A7C_UI_FS_ERR_DENIED;
    return A7C_UI_FS_ERR_IO;
}

static int32_t fs_sync_dir(const char *path)
{
    if (!path)
        return A7C_UI_FS_ERR_ARG;
    long fd = up_syscall(NR_open, (long)path, O_RDONLY | O_DIRECTORY, 0, 0, 0, 0);
    if (fd < 0)
        return fs_map_open(fd);
    long rc = up_syscall(NR_fsync, fd, 0, 0, 0, 0, 0);
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    return rc < 0 ? A7C_UI_FS_ERR_IO : A7C_UI_FS_OK;
}

static int32_t fs_replace(const char *path, const char *tmp, const void *buf, uint32_t len)
{
    if (!path || !tmp || (!buf && len > 0u))
        return A7C_UI_FS_ERR_ARG;
    int32_t rc = fs_write(tmp, buf, len);
    if (rc != A7C_UI_FS_OK)
        return rc;
    long r = up_syscall(NR_rename, (long)tmp, (long)path, 0, 0, 0, 0);
    if (r < 0) {
        (void)up_syscall(NR_unlink, (long)tmp, 0, 0, 0, 0, 0);
        if (r == -2L) return A7C_UI_FS_ERR_NOTFOUND;
        return A7C_UI_FS_ERR_IO;
    }
    /* 目录 fsync：取最后一个 '/' 之前为目录。 */
    char dir[192];
    u32 n = 0u;
    while (path[n] && n + 1u < sizeof(dir)) {
        dir[n] = path[n];
        n++;
    }
    u32 cut = 0u;
    for (u32 i = 0; i < n; i++) {
        if (dir[i] == '/') cut = i;
    }
    if (cut == 0u) {
        dir[0] = '/';
        dir[1] = 0;
    } else {
        dir[cut] = 0;
    }
    (void)fs_sync_dir(dir);
    return A7C_UI_FS_OK;
}

/* ---------------- NET v1 ---------------- */
static int32_t net_err(long rc)
{
    if (rc == -11L || rc == -115L) return A7C_UI_NET_AGAIN;
    if (rc == -98L) return A7C_UI_NET_ERR_INUSE;
    if (rc == -13L || rc == -1L) return A7C_UI_NET_ERR_DENIED;
    if (rc == -22L) return A7C_UI_NET_ERR_ARG;
    return A7C_UI_NET_ERR_IO;
}

static void set_nonblock(long fd)
{
    long fl = up_syscall(NR_fcntl, fd, F_GETFL, 0, 0, 0, 0);
    if (fl >= 0)
        (void)up_syscall(NR_fcntl, fd, F_SETFL, fl | O_NONBLOCK, 0, 0, 0);
}

static int32_t net_listen_tcp(uint32_t port)
{
    long fd = up_syscall(NR_socket, AF_INET, SOCK_STREAM, 0, 0, 0, 0);
    if (fd < 0)
        return net_err(fd);
    u32 one = 1u;
    (void)up_syscall(NR_setsockopt, fd, SOL_SOCKET, SO_REUSEADDR, (long)&one, 4, 0);
    u8 sa[16];
    for (u32 i = 0; i < 16u; i++) sa[i] = 0;
    sa[0] = (u8)(AF_INET & 0xff);
    sa[1] = 0;
    sa[2] = (u8)((port >> 8) & 0xff);
    sa[3] = (u8)(port & 0xff);
    long rc = up_syscall(NR_bind, fd, (long)sa, 16, 0, 0, 0);
    if (rc < 0) {
        (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
        return net_err(rc);
    }
    rc = up_syscall(NR_listen, fd, 4, 0, 0, 0, 0);
    if (rc < 0) {
        (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
        return net_err(rc);
    }
    set_nonblock(fd);
    return (int32_t)fd;
}

static int32_t net_accept(int32_t lfd)
{
    long fd = up_syscall(NR_accept, lfd, 0, 0, 0, 0, 0);
    if (fd < 0)
        return net_err(fd);
    set_nonblock(fd);
    return (int32_t)fd;
}

static int32_t net_recv(int32_t cfd, void *buf, uint32_t cap)
{
    long r = up_syscall(NR_recv, cfd, (long)buf, (long)cap, MSG_DONTWAIT, 0, 0);
    if (r > 0) return (int32_t)r;
    if (r == 0) return 0;
    return net_err(r);
}

static int32_t net_send(int32_t cfd, const void *buf, uint32_t len)
{
    long r = up_syscall(NR_send, cfd, (long)buf, (long)len,
                        MSG_DONTWAIT | MSG_NOSIGNAL, 0, 0);
    if (r > 0) return (int32_t)r;
    if (r == 0) return A7C_UI_NET_AGAIN;
    return net_err(r);
}

static int32_t net_close_fd(int32_t fd)
{
    long r = up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    return r < 0 ? A7C_UI_NET_ERR_IO : 0;
}

static int32_t net_local_ip(char *buf, uint32_t cap)
{
    if (!buf || cap < 8u)
        return A7C_UI_NET_ERR_ARG;
    buf[0] = 0;
    long fd = up_syscall(NR_socket, AF_INET, SOCK_DGRAM, 0, 0, 0, 0);
    if (fd < 0)
        return 0;
    u8 ifr[40];
    for (u32 i = 0; i < sizeof(ifr); i++) ifr[i] = 0;
    const char *ifn = "wlan0";
    for (u32 i = 0; i < 5u; i++) ifr[i] = (u8)ifn[i];
    long rc = up_syscall(NR_ioctl, fd, SIOCGIFADDR, (long)ifr, 0, 0, 0);
    (void)up_syscall(NR_close, fd, 0, 0, 0, 0, 0);
    if (rc < 0)
        return 0;
    /* struct ifreq: +16 sa_family(2), +20..23 IPv4 */
    u32 fam = (u32)ifr[16] | ((u32)ifr[17] << 8);
    if (fam != AF_INET)
        return 0;
    u32 ip = (u32)ifr[20] | ((u32)ifr[21] << 8) | ((u32)ifr[22] << 16) | ((u32)ifr[23] << 24);
    if (ip == 0u)
        return 0;
    u8 oct[4];
    oct[0] = (u8)(ip & 0xffu);
    oct[1] = (u8)((ip >> 8) & 0xffu);
    oct[2] = (u8)((ip >> 16) & 0xffu);
    oct[3] = (u8)((ip >> 24) & 0xffu);
    u32 o = 0u;
    for (u32 k = 0; k < 4u; k++) {
        u32 v = oct[k];
        if (v >= 100u) {
            if (o + 1u >= cap) return 0;
            buf[o++] = (char)('0' + (v / 100u));
        }
        if (v >= 10u) {
            if (o + 1u >= cap) return 0;
            buf[o++] = (char)('0' + ((v / 10u) % 10u));
        }
        if (o + 1u >= cap) return 0;
        buf[o++] = (char)('0' + (v % 10u));
        if (k < 3u) {
            if (o + 1u >= cap) return 0;
            buf[o++] = '.';
        }
    }
    buf[o] = 0;
    return 1;
}

static int32_t net_status(int32_t fd, uint32_t *flags)
{
    if (!flags)
        return A7C_UI_NET_ERR_ARG;
    u32 pfd[2];
    pfd[0] = (u32)fd;
    pfd[1] = POLLIN;
    long r = up_syscall(NR_poll, (long)pfd, 1, 0, 0, 0, 0);
    u32 f = A7C_UI_NET_FLAG_WRITABLE;
    if (r > 0) {
        u32 rev = (pfd[1] >> 16) & 0xffffu;
        if (rev & 0x0001u) f |= A7C_UI_NET_FLAG_READABLE;
        if (rev & 0x0018u) f |= A7C_UI_NET_FLAG_PEER_CLOSED;
    }
    *flags = f;
    return 0;
}

/* ---------------- MEM v1：静态 arena ---------------- */
#define ARENA_BYTES (256u * 1024u)
typedef struct { u32 size; u32 used; u32 magic; u32 pad; } Blk;
#define BLK_MAGIC 0x4C555441u /* "LUTA" */
static u8 g_arena[ARENA_BYTES] __attribute__((aligned(8)));
static u32 g_arena_ready;

static void arena_init(void)
{
    if (g_arena_ready)
        return;
    Blk *b = (Blk *)(void *)g_arena;
    b->size = ARENA_BYTES - (u32)sizeof(Blk);
    b->used = 0u;
    b->magic = BLK_MAGIC;
    b->pad = 0u;
    g_arena_ready = 1u;
}

static void *arena_alloc(uint32_t bytes)
{
    arena_init();
    if (bytes == 0u)
        return 0;
    u32 need = (bytes + 7u) & ~7u;
    u32 off = 0u;
    while (off + sizeof(Blk) <= ARENA_BYTES) {
        Blk *b = (Blk *)(void *)(g_arena + off);
        if (b->magic != BLK_MAGIC)
            return 0;
        if (!b->used && b->size >= need) {
            if (b->size >= need + sizeof(Blk) + 8u) {
                u32 new_sz = need;
                Blk *nb = (Blk *)(void *)((u8 *)b + sizeof(Blk) + new_sz);
                nb->size = b->size - new_sz - (u32)sizeof(Blk);
                nb->used = 0u;
                nb->magic = BLK_MAGIC;
                nb->pad = 0u;
                b->size = new_sz;
            }
            b->used = 1u;
            return (u8 *)b + sizeof(Blk);
        }
        off += (u32)sizeof(Blk) + b->size;
    }
    return 0;
}

static void arena_free(void *p, uint32_t bytes)
{
    (void)bytes;
    if (!p)
        return;
    u32 addr = (u32)(uintptr_t)p;
    u32 base = (u32)(uintptr_t)g_arena;
    if (addr < base + sizeof(Blk) || addr >= base + ARENA_BYTES)
        return;
    Blk *b = (Blk *)(void *)((u8 *)p - sizeof(Blk));
    if (b->magic != BLK_MAGIC || !b->used)
        return;
    b->used = 0u;
    /* 向前合并 */
    u32 off = 0u;
    Blk *prev = 0;
    while (off + sizeof(Blk) <= ARENA_BYTES) {
        Blk *cur = (Blk *)(void *)(g_arena + off);
        if (cur->magic != BLK_MAGIC)
            break;
        u32 cur_sz = cur->size;
        if (prev && !prev->used && !cur->used) {
            /* 吞并后面的空闲块；off 必须按被吞并块的原尺寸前进，
             * 否则会一直停在同一块上空转（曾导致点 OFF 卡死）。 */
            prev->size += (u32)sizeof(Blk) + cur_sz;
        } else {
            prev = cur;
        }
        off += (u32)sizeof(Blk) + cur_sz;
    }
}

static int32_t mem_read(uint32_t va, void *buf, uint32_t len)
{
    if (!va || !buf || !len) return -22;
    volatile u8 *s = vptr(va);
    u8 *d = (u8 *)buf;
    for (u32 i = 0; i < len; i++) d[i] = s[i];
    return (int32_t)len;
}

static int32_t mem_write(uint32_t va, const void *buf, uint32_t len)
{
    if (!va || !buf || !len) return -22;
    volatile u8 *d = vptr(va);
    const u8 *s = (const u8 *)buf;
    for (u32 i = 0; i < len; i++) d[i] = s[i];
    return (int32_t)len;
}

static int32_t mem_protect(uint32_t va, uint32_t len, uint32_t prot)
{
    (void)prot;
    (void)va;
    (void)len;
    return 0;
}

/* ---------------- 运行期 vtable 装配 ---------------- */
static A7cUiFsV2Vt g_fs_vt;
static A7cUiSdVt g_sd_vt;
static A7cUiMemVt g_mem_vt;
static A7cUiNetVt g_net_vt;
static A7cUiTimeVt g_time_vt;
static A7cUiService g_svcs[5];
static u32 g_svc_ready;

static void services_init(void)
{
    if (g_svc_ready)
        return;

    g_fs_vt.stat = fs_stat;
    g_fs_vt.list = fs_list;
    g_fs_vt.read = fs_read;
    g_fs_vt.write = fs_write;
    g_fs_vt.remove = fs_remove;
    g_fs_vt.replace = fs_replace;
    g_fs_vt.mkdir = fs_mkdir;
    g_fs_vt.sync_dir = fs_sync_dir;

    g_sd_vt.mounted = sd_mounted;
    g_sd_vt.list = sd_list;
    g_sd_vt.stat = sd_stat;
    g_sd_vt.read = sd_read;
    g_sd_vt.write = sd_write;
    g_sd_vt.remove = sd_remove;

    g_mem_vt.workspace_alloc = arena_alloc;
    g_mem_vt.workspace_free = arena_free;
    g_mem_vt.read = mem_read;
    g_mem_vt.write = mem_write;
    g_mem_vt.protect = mem_protect;

    g_net_vt.listen_tcp = net_listen_tcp;
    g_net_vt.accept = net_accept;
    g_net_vt.recv = net_recv;
    g_net_vt.send = net_send;
    g_net_vt.close_fd = net_close_fd;
    g_net_vt.local_ip = net_local_ip;
    g_net_vt.status = net_status;

    g_time_vt.uptime_ms = up_now_ms;
    g_time_vt.wall_epoch_s = up_wall_epoch_s;

    g_svcs[0].id = A7C_UI_SVC_FS;   g_svcs[0].version = 2u; g_svcs[0].size = sizeof(A7cUiService); g_svcs[0].reserved = 0u; g_svcs[0].vt = &g_fs_vt;
    g_svcs[1].id = A7C_UI_SVC_TIME; g_svcs[1].version = 1u; g_svcs[1].size = sizeof(A7cUiService); g_svcs[1].reserved = 0u; g_svcs[1].vt = &g_time_vt;
    g_svcs[2].id = A7C_UI_SVC_SD;   g_svcs[2].version = 1u; g_svcs[2].size = sizeof(A7cUiService); g_svcs[2].reserved = 0u; g_svcs[2].vt = &g_sd_vt;
    g_svcs[3].id = A7C_UI_SVC_MEM;  g_svcs[3].version = 1u; g_svcs[3].size = sizeof(A7cUiService); g_svcs[3].reserved = 0u; g_svcs[3].vt = &g_mem_vt;
    g_svcs[4].id = A7C_UI_SVC_NET;  g_svcs[4].version = 1u; g_svcs[4].size = sizeof(A7cUiService); g_svcs[4].reserved = 0u; g_svcs[4].vt = &g_net_vt;

    arena_init();
    g_svc_ready = 1u;
}

const A7cUiService *a7c_ui_service_get(uint32_t id, uint32_t min_version)
{
    services_init();
    for (u32 i = 0; i < 5u; i++) {
        if (g_svcs[i].id == id && g_svcs[i].version >= min_version)
            return &g_svcs[i];
    }
    return 0;
}