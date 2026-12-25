/* Fsys 封装实现（见 zvc_fsys.h）：枚举 / 读 / 写。 */
#include "zvc_fsys.h"

#define READ_CHUNK 4096u

static int c_len(const char *s)
{
    int n = 0;
    while (s[n]) {
        n++;
    }
    return n;
}

static uint32_t le32(const uint8_t *p)
{
    volatile const uint8_t *q = p;
    return (uint32_t)q[0] | ((uint32_t)q[1] << 8) |
           ((uint32_t)q[2] << 16) | ((uint32_t)q[3] << 24);
}

static int s_eq(const char *a, const char *b)
{
    while (*a && *a == *b) {
        a++;
        b++;
    }
    return *a == *b;
}

static int s_eq_ci(const char *a, const char *b)
{
    for (;;) {
        unsigned char ca = (unsigned char)*a++;
        unsigned char cb = (unsigned char)*b++;
        if (ca >= 'a' && ca <= 'z')
            ca = (unsigned char)(ca - 'a' + 'A');
        if (cb >= 'a' && cb <= 'z')
            cb = (unsigned char)(cb - 'a' + 'A');
        if (ca != cb)
            return 0;
        if (!ca)
            return 1;
    }
}

static void b_zero(void *p, uint32_t n)
{
    uint8_t *b = (uint8_t *)p;
    for (uint32_t i = 0; i < n; i++) {
        b[i] = 0u;
    }
}

static void b_copy(void *d, const void *s, uint32_t n)
{
    uint8_t *pd = (uint8_t *)d;
    const uint8_t *ps = (const uint8_t *)s;
    for (uint32_t i = 0; i < n; i++) {
        pd[i] = ps[i];
    }
}

static int s_append(char *dst, int pos, int cap, const char *s)
{
    while (*s) {
        if (pos >= cap - 1) {
            return -1;
        }
        dst[pos++] = *s++;
    }
    dst[pos] = '\0';
    return pos;
}

/* 固定 4 位十进制 */
static int s_append_u4(char *dst, int pos, int cap, unsigned v)
{
    if (v > 9999u || pos + 4 >= cap) {
        return -1;
    }
    dst[pos++] = (char)('0' + (v / 1000u) % 10u);
    dst[pos++] = (char)('0' + (v / 100u) % 10u);
    dst[pos++] = (char)('0' + (v / 10u) % 10u);
    dst[pos++] = (char)('0' + v % 10u);
    dst[pos] = '\0';
    return pos;
}

int zvc_fsys_mounted(const ZvcFsysApi *api)
{
    if (!api || !api->get_mounts) {
        return 0;
    }
    return (api->get_mounts() & ZVC_FSYS_DRIVE_A_BIT) ? 1 : 0;
}

/* ---------------- SD 盘符探测 ----------------
 * A7C 的 SD 卡盘符不是固定 A:：LookPicker 实测会随插拔/固件在 B/A/C/D 间变化
 * （"B: 可能变成 D:"），且运行时拼出的 FindFirst 路径会返回 0x80003F02，所以
 * 每个候选盘都用静态字面量表。先用 Open("X:/ZVC/INDEX.HTM") 试，失败再
 * FindFirst("X:/ZVC/*")，避免依赖 DTA 解析。 */
#define ZVC_SD_DRIVE_COUNT 4
/* 不能用 const char *const[] / switch 返回字符串：clang 会生成指向 .rodata 的
 * 绝对地址指针表（ABS32），SMOD 是零重定位加载，运行时表里的地址不会被修正，
 * 传给 Fsys 会变成垃圾路径（实测全部返回 0x80000041）。
 * 这里用单块字符数组 + 固定步长偏移，地址由 PC 相对算出，零 ABS32。 */
#define ZVC_DIR_STRIDE 7   /* "B:/ZVC" 6 + NUL */
#define ZVC_PAT_STRIDE 9   /* "B:/ZVC/*" 8 + NUL */
#define ZVC_IDX_STRIDE 17  /* "B:/ZVC/INDEX.HTM" 16 + NUL */

static const char *zvc_drive_dir(int k)
{
    static const char blobs[] = "B:/ZVC\0A:/ZVC\0C:/ZVC\0D:/ZVC";
    if (k < 0 || k >= ZVC_SD_DRIVE_COUNT) k = 0;
    return &blobs[k * ZVC_DIR_STRIDE];
}

static const char *zvc_drive_pattern(int k)
{
    static const char blobs[] =
        "B:/ZVC/*\0A:/ZVC/*\0C:/ZVC/*\0D:/ZVC/*";
    if (k < 0 || k >= ZVC_SD_DRIVE_COUNT) k = 0;
    return &blobs[k * ZVC_PAT_STRIDE];
}

static const char *zvc_drive_index(int k)
{
    static const char blobs[] =
        "B:/ZVC/INDEX.HTM\0A:/ZVC/INDEX.HTM\0"
        "C:/ZVC/INDEX.HTM\0D:/ZVC/INDEX.HTM";
    if (k < 0 || k >= ZVC_SD_DRIVE_COUNT) k = 0;
    return &blobs[k * ZVC_IDX_STRIDE];
}

static uint8_t g_zvc_probe_buf[ZVC_FSYS_FIND_INFO_BYTES] __attribute__((aligned(4)));
static int g_zvc_drive = -1;
static uint32_t g_zvc_mounts = 0u;
static int32_t g_zvc_probe_open[ZVC_SD_DRIVE_COUNT] = { -99, -99, -99, -99 };
static int32_t g_zvc_probe_ff[ZVC_SD_DRIVE_COUNT] = { -99, -99, -99, -99 };

/* get_mounts() 的 bit0..3 对应 A:/B:/C:/D:；候选顺序是 B,A,C,D。 */
static unsigned zvc_drive_mount_bit(int k)
{
    if (k == 0) return 1u; /* B: */
    if (k == 1) return 0u; /* A: */
    return (unsigned)k;    /* C:, D: */
}

int zvc_sd_select(const ZvcFsysApi *api)
{
    if (!api || !api->open || !api->close)
        return -1;
    g_zvc_mounts = api->get_mounts ? api->get_mounts() : 0u;
    if (g_zvc_drive >= 0) {
        if (g_zvc_mounts & (1u << zvc_drive_mount_bit(g_zvc_drive)))
            return g_zvc_drive;
        g_zvc_drive = -1;
    }
    for (int k = 0; k < ZVC_SD_DRIVE_COUNT; k++) {
        /* 上游 hal_fsys 的硬约束：先按 mount 位过滤，绝不对未挂载盘
         * 调用 FindFirst/Open（FW 2.03 对未挂载盘 FindFirst 会整机崩）。 */
        if ((g_zvc_mounts & (1u << zvc_drive_mount_bit(k))) == 0u) {
            g_zvc_probe_open[k] = -98; /* 未挂载，未探测 */
            g_zvc_probe_ff[k] = -98;
            continue;
        }
        uint32_t h = 0u;
        int orc = api->open(zvc_drive_index(k), &h, ZVC_FSYS_O_RDONLY);
        g_zvc_probe_open[k] = (int32_t)orc;
        if (orc == 0) {
            (void)api->close((int)h);
            g_zvc_drive = k;
            return k;
        }
        if (api->find_first) {
            b_zero(g_zvc_probe_buf, ZVC_FSYS_FIND_INFO_BYTES);
            int frc = api->find_first(zvc_drive_pattern(k), ZVC_FSYS_ATTR_ANY,
                                      g_zvc_probe_buf);
            g_zvc_probe_ff[k] = (int32_t)frc;
            if (frc == 0) {
                g_zvc_drive = k;
                return k;
            }
        }
    }
    return -1;
}

const char *zvc_sd_dir(void)
{
    return zvc_drive_dir(g_zvc_drive >= 0 ? g_zvc_drive : 0);
}

const char *zvc_sd_pattern(void)
{
    return zvc_drive_pattern(g_zvc_drive >= 0 ? g_zvc_drive : 0);
}

int zvc_fsys_exists(const ZvcFsysApi *api, const char *path)
{
    uint32_t h = 0;
    if (!api || !api->open || !api->close || !path || !path[0]) {
        return ZVC_FSYS_EARG;
    }
    if (api->open(path, &h, 0) != 0) {
        return 0;
    }
    (void)api->close((int)h);
    return 1;
}

int zvc_fsys_read_file(const ZvcFsysApi *api, const char *path,
                       void *buf, uint32_t cap, uint32_t *out_len)
{
    uint32_t h = 0;
    uint32_t off = 0;
    int ret = ZVC_FSYS_OK;

    if (out_len) {
        *out_len = 0u;
    }
    if (!api || !api->open || !api->read || !api->close ||
        !path || !path[0] || !buf || cap == 0u) {
        return ZVC_FSYS_EARG;
    }
    if (api->open(path, &h, 0) != 0) {
        return ZVC_FSYS_ENOENT;
    }

    for (;;) {
        int n;
        if (off >= cap) {
            /* 缓冲已满，再探 1 字节判断是否被截断 */
            uint8_t probe = 0u;
            n = api->read((int)h, &probe, 1);
            if (n > 0) {
                ret = ZVC_FSYS_EFULL;
            } else if (n < 0) {
                ret = ZVC_FSYS_EIO;
            }
            break;
        }
        uint32_t want = cap - off;
        if (want > READ_CHUNK) {
            want = READ_CHUNK;
        }
        n = api->read((int)h, (uint8_t *)buf + off, (int32_t)want);
        if (n < 0) {
            ret = ZVC_FSYS_EIO;
            break;
        }
        if (n == 0) {
            break;
        }
        off += (uint32_t)n;
    }

    (void)api->close((int)h);
    if (out_len) {
        *out_len = off;
    }
    return ret;
}

int zvc_fsys_find_probe(const ZvcFsysApi *api, const char *pattern, void *find_info)
{
    if (!api || !api->find_first || !pattern || !find_info) {
        return ZVC_FSYS_EARG;
    }
    b_zero(find_info, ZVC_FSYS_FIND_INFO_BYTES);
    return (api->find_first(pattern, ZVC_FSYS_ATTR_ANY, find_info) == 0) ? 1 : 0;
}

int zvc_fsys_scan_fixed(const ZvcFsysApi *api, const char *dir,
                        const char *prefix, const char *ext,
                        unsigned first, unsigned last,
                        ZvcFsysEntry *out, int max)
{
    int count = 0;

    if (!api || !api->open || !api->close || !dir || !dir[0] ||
        !prefix || !prefix[0] || !ext || !ext[0] ||
        first < 1u || last < first || last > 9999u) {
        return ZVC_FSYS_EARG;
    }
    if (max < 0) {
        max = 0;
    }

    for (unsigned i = first; i <= last; i++) {
        char path[ZVC_FSYS_PATH_MAX];
        int p = c_len(dir);
        if (p <= 0 || p >= (int)sizeof(path)) {
            return ZVC_FSYS_EARG;
        }
        b_copy(path, dir, (uint32_t)p);
        p = s_append(path, p, (int)sizeof(path), "/");
        p = (p < 0) ? p : s_append(path, p, (int)sizeof(path), prefix);
        p = (p < 0) ? p : s_append_u4(path, p, (int)sizeof(path), i);
        p = (p < 0) ? p : s_append(path, p, (int)sizeof(path), ".");
        p = (p < 0) ? p : s_append(path, p, (int)sizeof(path), ext);
        if (p < 0) {
            return ZVC_FSYS_EARG;
        }

        if (zvc_fsys_exists(api, path) == 1) {
            if (out && count < max) {
                int q = 0;
                q = s_append(out[count].name, q, (int)sizeof(out[count].name), prefix);
                q = (q < 0) ? q : s_append_u4(out[count].name, q,
                                             (int)sizeof(out[count].name), i);
                q = (q < 0) ? q : s_append(out[count].name, q,
                                          (int)sizeof(out[count].name), ".");
                q = (q < 0) ? q : s_append(out[count].name, q,
                                          (int)sizeof(out[count].name), ext);
                out[count].size = 0u;
            }
            count++;
        }
    }
    return count;
}

/* PrFILE 返回的 find_info 不保证 +0x00 是有效指针；A7C 真机 LookPicker
 * 的做法是直接在 0x828 的 DTA 缓冲里扫可打印 ASCII / UTF-16LE 名字，
 * 不做任何外部指针解引用，避免坏指针把相机带崩。 */

static int ends_with_ci(const char *s, const char *ext)
{
    int n = 0, m = 0;
    while (s[n]) n++;
    while (ext[m]) m++;
    if (n < m) return 0;
    for (int i = 0; i < m; i++) {
        unsigned char a = (unsigned char)s[n - m + i];
        unsigned char b = (unsigned char)ext[i];
        if (a >= 'A' && a <= 'Z') a = (unsigned char)(a - 'A' + 'a');
        if (b >= 'A' && b <= 'Z') b = (unsigned char)(b - 'A' + 'a');
        if (a != b) return 0;
    }
    return 1;
}

static int known_file_ext(const char *s)
{
    return ends_with_ci(s, ".bin") || ends_with_ci(s, ".htm") ||
           ends_with_ci(s, ".html") || ends_with_ci(s, ".js") ||
           ends_with_ci(s, ".css") || ends_with_ci(s, ".txt") ||
           ends_with_ci(s, ".tsv") || ends_with_ci(s, ".log");
}

static int utf8_put(char *dst, int cap, int *out, uint32_t cp)
{
    int o = *out;
    if (cp < 0x80u) {
        if (o + 1 >= cap) return 0;
        dst[o++] = (char)cp;
    } else if (cp < 0x800u) {
        if (o + 2 >= cap) return 0;
        dst[o++] = (char)(0xC0u | (cp >> 6));
        dst[o++] = (char)(0x80u | (cp & 0x3Fu));
    } else if (cp < 0x10000u) {
        if (o + 3 >= cap) return 0;
        dst[o++] = (char)(0xE0u | (cp >> 12));
        dst[o++] = (char)(0x80u | ((cp >> 6) & 0x3Fu));
        dst[o++] = (char)(0x80u | (cp & 0x3Fu));
    } else {
        if (o + 4 >= cap) return 0;
        dst[o++] = (char)(0xF0u | (cp >> 18));
        dst[o++] = (char)(0x80u | ((cp >> 12) & 0x3Fu));
        dst[o++] = (char)(0x80u | ((cp >> 6) & 0x3Fu));
        dst[o++] = (char)(0x80u | (cp & 0x3Fu));
    }
    *out = o;
    return 1;
}

static int copy_known_name(const char *src, char *dst, int cap)
{
    int i = 0;
    if (!src || !src[0] || !known_file_ext(src)) return 0;
    while (src[i] && i + 1 < cap) {
        dst[i] = src[i];
        i++;
    }
    if (i == 0) return 0;
    dst[i] = '\0';
    return 1;
}

/* 去掉首尾空格/制表符（DTA 里 8.3 名字常补空格，长名后也可能跟填充空格）。 */
static char *trim_ws(char *s)
{
    while (*s == ' ' || *s == '\t') s++;
    int n = 0;
    while (s[n]) n++;
    while (n > 0 && (s[n - 1] == ' ' || s[n - 1] == '\t')) s[--n] = '\0';
    return s;
}

/* 在 DTA 缓冲里找 ASCII 可打印长名（如 "INDEX.HTM" / "a7c_extra_11.BIN"）。 */
static int dta_scan_ascii(const uint8_t *dta, char *dst, int cap)
{
    char tmp[ZVC_FSYS_LNAME_MAX];
    int i = 0;
    while (i < (int)ZVC_FSYS_DTA_BYTES) {
        uint8_t c = dta[i];
        if (c >= 0x20u && c < 0x7Fu) {
            int j = i, n = 0;
            while (j < (int)ZVC_FSYS_DTA_BYTES && dta[j] >= 0x20u &&
                   dta[j] < 0x7Fu && n < (int)sizeof(tmp) - 1) {
                tmp[n++] = (char)dta[j++];
            }
            tmp[n] = '\0';
            char *s = trim_ws(tmp);
            /* 若 DTA 里存的是完整路径，只取文件名部分。 */
            for (char *q = s; *q; q++) {
                if (*q == '/' || *q == '\\' || *q == ':') s = q + 1;
            }
            n = 0;
            while (s[n]) n++;
            if (n >= 5 && known_file_ext(s) &&
                copy_known_name(s, dst, cap)) return 1;
            i = (j > i) ? j : (i + 1);
        } else {
            i++;
        }
    }
    return 0;
}

/* 在 DTA 缓冲里找 UTF-16LE 长名（中文文件名在 A7C 上常见）。 */
static int dta_scan_utf16(const uint8_t *dta, char *dst, int cap)
{
    char tmp[ZVC_FSYS_LNAME_MAX];
    for (int base = 0; base < 2; base++) {
        int i = base;
        while (i + 3 < (int)ZVC_FSYS_DTA_BYTES) {
            int j = i, out = 0, units = 0;
            while (j + 1 < (int)ZVC_FSYS_DTA_BYTES &&
                   units < (int)sizeof(tmp) - 1) {
                uint32_t w = (uint32_t)dta[j] | ((uint32_t)dta[j + 1] << 8);
                uint32_t cp;
                if (w == 0u) break;
                if (w >= 0xD800u && w <= 0xDBFFu) {
                    if (j + 3 >= (int)ZVC_FSYS_DTA_BYTES) break;
                    uint32_t w2 = (uint32_t)dta[j + 2] |
                                  ((uint32_t)dta[j + 3] << 8);
                    if (w2 < 0xDC00u || w2 > 0xDFFFu) break;
                    cp = 0x10000u + ((w - 0xD800u) << 10) + (w2 - 0xDC00u);
                    j += 4;
                } else if (w >= 0xDC00u && w <= 0xDFFFu) {
                    break;
                } else {
                    cp = w;
                    j += 2;
                }
                if (cp < 0x20u || cp == 0x7Fu) break;
                /* 只接受文件名里合理出现的字符（ASCII / CJK / CJK 标点 /
                 * 全角），否则 0xCC 之类的二进制填充会被当成 UTF-16 字符
                 * 拼进名字前缀。 */
                if (!((cp >= 0x20u && cp <= 0x7Eu) ||
                      (cp >= 0x4E00u && cp <= 0x9FFFu) ||
                      (cp >= 0x3000u && cp <= 0x303Fu) ||
                      (cp >= 0xFF01u && cp <= 0xFF5Eu) ||
                      cp == 0x00B7u || (cp >= 0x2010u && cp <= 0x2027u)))
                    break;
                if (!utf8_put(tmp, (int)sizeof(tmp), &out, cp)) break;
                units++;
            }
            if (units >= 5 && out > 0) {
                tmp[out] = '\0';
                char *s = trim_ws(tmp);
                for (char *q = s; *q; q++) {
                    if (*q == '/' || *q == '\\' || *q == ':') s = q + 1;
                }
                if (known_file_ext(s) && copy_known_name(s, dst, cap))
                    return 1;
            }
            i += 2;
        }
    }
    return 0;
}

/* PrFILE 返回的 8.3 短名可能是 "INDEX.HTM"，也可能是补空格的
 * "INDEX   HTM"；统一成带点的显示名。 */
static int sfn_to_name(const uint8_t *dta, char *dst, int cap)
{
    const uint8_t *s = dta + ZVC_FSYS_DTA_S83;
    int n = 0, dot = -1;
    /* 8.3 名固定 11 字节（8 名 + 3 扩展名），字段后可能是别的数据，不能读到 12 字节。 */
    while (n < 11 && s[n]) {
        if (s[n] < 0x20u || s[n] == 0x7Fu) break;
        if (s[n] == '.') { if (dot < 0) dot = n; }
        n++;
    }
    if (n == 0) return 0;
    int out = 0;
    if (dot >= 0) {
        for (int i = 0; i < n; i++) {
            if (s[i] == ' ') continue;
            if (out + 1 >= cap) return 0;
            dst[out++] = (char)s[i];
        }
        dst[out] = '\0';
        return out > 0;
    }
    int bl = n < 8 ? n : 8;
    while (bl > 0 && s[bl - 1] == ' ') bl--;
    for (int i = 0; i < bl; i++) {
        if (out + 1 >= cap) return 0;
        dst[out++] = (char)s[i];
    }
    if (out == 0) return 0;
    int el = n;
    while (el > 8 && s[el - 1] == ' ') el--;
    if (el > 8) {
        if (out + 2 >= cap) return 0;
        dst[out++] = '.';
        for (int i = 8; i < el; i++) dst[out++] = (char)s[i];
    }
    dst[out] = '\0';
    return 1;
}

/* 从 DTA 缓冲取显示名：先扫 ASCII 长名，再扫 UTF-16LE 长名，
 * 最后回退 +0x4a2 的 8.3 短名；全程不读缓冲外指针。 */
static void dta_name(char *dst, int cap, const uint8_t *dta)
{
    if (cap <= 0) return;
    dst[0] = '\0';
    if (dta_scan_ascii(dta, dst, cap)) return;
    if (dta_scan_utf16(dta, dst, cap)) return;
    if (sfn_to_name(dta, dst, cap)) return;
    dst[0] = '\0';
}

/* 诊断用：记录最近一次 FindFirst 返回值与第一条 DTA 原始字段。 */
static uint32_t g_zvc_dbg_first_rc = 0xFFFFFFFFu;
static uint32_t g_zvc_dbg_dta_ptr = 0u;
static uint32_t g_zvc_dbg_dta_attr = 0u;
static char g_zvc_dbg_name[64];
static char g_zvc_dbg_s83[16];

void zvc_fsys_diag_drive(uint32_t *mounts, int *active,
                         int32_t open_rc[4], int32_t ff_rc[4])
{
    if (mounts) *mounts = g_zvc_mounts;
    if (active) *active = g_zvc_drive;
    for (int k = 0; k < ZVC_SD_DRIVE_COUNT; k++) {
        if (open_rc) open_rc[k] = g_zvc_probe_open[k];
        if (ff_rc) ff_rc[k] = g_zvc_probe_ff[k];
    }
}

/* 供 lut_web.c 拼诊断 JSON，避免跨编译单元引用全局变量（会生成 GOT）。 */
void zvc_fsys_diag(uint32_t *first_rc, uint32_t *dptr, uint32_t *dattr,
                   char *name, int name_cap, char *s83, int s83_cap)
{
    if (first_rc) *first_rc = g_zvc_dbg_first_rc;
    if (dptr) *dptr = g_zvc_dbg_dta_ptr;
    if (dattr) *dattr = g_zvc_dbg_dta_attr;
    if (name && name_cap > 0) {
        int i = 0;
        for (; i + 1 < name_cap && g_zvc_dbg_name[i]; i++)
            name[i] = g_zvc_dbg_name[i];
        name[i] = '\0';
    }
    if (s83 && s83_cap > 0) {
        int i = 0;
        for (; i + 1 < s83_cap && g_zvc_dbg_s83[i]; i++)
            s83[i] = g_zvc_dbg_s83[i];
        s83[i] = '\0';
    }
}

int zvc_fsys_list(const ZvcFsysApi *api, const char *pattern, void *find_info,
                  ZvcFsysListEntry *out, int max)
{
    int count = 0;
    int guard = 0;

    if (!api || !api->find_first || !api->find_next ||
        !pattern || !pattern[0] || !find_info) {
        return ZVC_FSYS_EARG;
    }
    if (max < 0) {
        max = 0;
    }
    b_zero(find_info, ZVC_FSYS_FIND_INFO_BYTES);
    int frc = api->find_first(pattern, ZVC_FSYS_ATTR_ANY, find_info);
    g_zvc_dbg_first_rc = (uint32_t)frc;
    if (frc != 0) {
        g_zvc_dbg_dta_ptr = 0u;
        g_zvc_dbg_dta_attr = 0u;
        g_zvc_dbg_name[0] = '\0';
        g_zvc_dbg_s83[0] = '\0';
        return 0;
    }
    {
        const uint8_t *d0 = (const uint8_t *)find_info;
        g_zvc_dbg_dta_ptr = le32(d0 + ZVC_FSYS_DTA_NAME_PTR);
        g_zvc_dbg_dta_attr = d0[ZVC_FSYS_DTA_ATTR];
        dta_name(g_zvc_dbg_name, (int)sizeof(g_zvc_dbg_name), d0);
        if (!sfn_to_name(d0, g_zvc_dbg_s83, (int)sizeof(g_zvc_dbg_s83)))
            g_zvc_dbg_s83[0] = '\0';
    }

    for (;;) {
        const uint8_t *dta = (const uint8_t *)find_info;
        uint32_t attr = dta[ZVC_FSYS_DTA_ATTR];
        char nm[ZVC_FSYS_LNAME_MAX];

        dta_name(nm, (int)sizeof(nm), dta);
        if (nm[0] && !s_eq(nm, ".") && !s_eq(nm, "..") &&
            !(attr & ZVC_FSYS_ATTR_VOLUME)) {
            if (out && count < max) {
                int i = 0;
                b_copy(out[count].name, nm, (uint32_t)sizeof(nm));
                while (i < ZVC_FSYS_NAME_MAX - 1 && i < 11 &&
                       dta[ZVC_FSYS_DTA_S83 + i]) {
                    char c = (char)dta[ZVC_FSYS_DTA_S83 + i];
                    if ((unsigned char)c < 0x20u || c == 0x7F) break;
                    out[count].short_name[i] = c;
                    i++;
                }
                out[count].short_name[i] = '\0';
                out[count].size =
                    ((uint64_t)le32(dta + ZVC_FSYS_DTA_SIZE_HI) << 32) |
                    (uint64_t)le32(dta + ZVC_FSYS_DTA_SIZE_LO);
                out[count].attr = attr;
            }
            count++;
        }

        if (++guard >= ZVC_FSYS_LIST_LIMIT) {
            break;
        }
        if (api->find_next(find_info) != 0) {
            break;
        }
    }
    return count;
}

/* FindFirst 的路径缓冲保持静态生命周期，避免 A7C 上运行时栈缓冲失效。 */
static char g_fsys_pattern[ZVC_FSYS_PATH_MAX];

int zvc_fsys_list_dir(const ZvcFsysApi *api, const char *dir, const char *glob,
                      void *find_info, ZvcFsysListEntry *out, int max)
{
    char *pattern = g_fsys_pattern;
    int p;

    if (!dir || !dir[0]) {
        return ZVC_FSYS_EARG;
    }
    p = c_len(dir);
    if (p <= 0 || p >= ZVC_FSYS_PATH_MAX) {
        return ZVC_FSYS_EARG;
    }
    b_copy(pattern, dir, (uint32_t)p);
    if (pattern[p - 1] != '/') {
        p = s_append(pattern, p, ZVC_FSYS_PATH_MAX, "/");
    }
    if (p >= 0) {
        p = s_append(pattern, p, ZVC_FSYS_PATH_MAX,
                     (glob && glob[0]) ? glob : "*");
    }
    if (p < 0) {
        return ZVC_FSYS_EARG;
    }
    return zvc_fsys_list(api, pattern, find_info, out, max);
}

int zvc_fsys_find_entry(const ZvcFsysApi *api, const char *dir, const char *name,
                        int want_dir, void *find_info)
{
    char *pattern = g_fsys_pattern;
    int p;
    int guard = 0;

    if (!api || !api->find_first || !api->find_next || !dir || !dir[0] ||
        !name || !name[0] || !find_info) {
        return ZVC_FSYS_EARG;
    }
    p = c_len(dir);
    if (p <= 0 || p >= ZVC_FSYS_PATH_MAX) {
        return ZVC_FSYS_EARG;
    }
    b_copy(pattern, dir, (uint32_t)p);
    if (pattern[p - 1] != '/') {
        p = s_append(pattern, p, ZVC_FSYS_PATH_MAX, "/");
    }
    if (p >= 0) {
        p = s_append(pattern, p, ZVC_FSYS_PATH_MAX, "*");
    }
    if (p < 0) {
        return ZVC_FSYS_EARG;
    }
    b_zero(find_info, ZVC_FSYS_FIND_INFO_BYTES);
    if (api->find_first(pattern, ZVC_FSYS_ATTR_ANY, find_info) != 0) {
        return 0;
    }
    for (;;) {
        const uint8_t *dta = (const uint8_t *)find_info;
        uint32_t attr = dta[ZVC_FSYS_DTA_ATTR];
        if (!want_dir || (attr & ZVC_FSYS_ATTR_DIR)) {
            char nm[ZVC_FSYS_LNAME_MAX];
            char sn[ZVC_FSYS_LNAME_MAX];
            dta_name(nm, (int)sizeof(nm), dta);
            if (!sfn_to_name(dta, sn, (int)sizeof(sn)))
                sn[0] = '\0';
            if (s_eq_ci(nm, name) || s_eq_ci(sn, name)) {
                return 1;
            }
        }
        if (++guard >= ZVC_FSYS_LIST_LIMIT) {
            break;
        }
        if (api->find_next(find_info) != 0) {
            break;
        }
    }
    return 0;
}

int zvc_fsys_write_file(const ZvcFsysApi *api, const char *path,
                        const void *data, uint32_t len)
{
    const uint8_t *p = (const uint8_t *)data;
    uint32_t h = 0;
    uint32_t off = 0;
    int ret = ZVC_FSYS_OK;

    if (!api || !api->open || !api->write || !api->close ||
        !path || !path[0] || (!data && len > 0u)) {
        return ZVC_FSYS_EARG;
    }
    if (api->open(path, &h, ZVC_FSYS_OPEN_CREATE) != 0) {
        return ZVC_FSYS_EIO;
    }

    while (off < len) {
        uint32_t want = len - off;
        int32_t w;
        if (want > ZVC_FSYS_WRITE_CHUNK) {
            want = ZVC_FSYS_WRITE_CHUNK;
        }
        /* 实机（2026-12-13）：返回写入字节数，不是 0/非 0；短写按失败处理 */
        w = api->write((int)h, p + off, (int32_t)want);
        if (w < 0 || w != (int32_t)want) {
            ret = ZVC_FSYS_EIO;
            break;
        }
        off += want;
    }
    if (ret == ZVC_FSYS_OK && api->flush) {
        if (api->flush((int)h) < 0) {
            ret = ZVC_FSYS_EIO;
        }
    }
    (void)api->close((int)h);
    return ret;
}

int zvc_fsys_copy_file(const ZvcFsysApi *api, const char *path,
                       uint8_t *buf, uint32_t buf_cap,
                       ZvcFsysSink sink, void *ctx, uint32_t *out_len)
{
    uint32_t h = 0;
    uint32_t off = 0;
    int ret = ZVC_FSYS_OK;

    if (out_len) {
        *out_len = 0u;
    }
    if (!api || !api->open || !api->read || !api->close ||
        !path || !path[0] || !buf || buf_cap == 0u || !sink) {
        return ZVC_FSYS_EARG;
    }
    if (api->open(path, &h, 0) != 0) {
        return ZVC_FSYS_ENOENT;
    }

    for (;;) {
        int n = api->read((int)h, buf, (int32_t)buf_cap);
        if (n < 0) {
            ret = ZVC_FSYS_EIO;
            break;
        }
        if (n == 0) {
            break;
        }
        if (sink(buf, (uint32_t)n, ctx) != 0) {
            off += (uint32_t)n;   /* 已交给 sink，只是它要求中止 */
            ret = ZVC_FSYS_EIO;
            break;
        }
        off += (uint32_t)n;
    }

    (void)api->close((int)h);
    if (out_len) {
        *out_len = off;
    }
    return ret;
}

int zvc_fsys_remove(const ZvcFsysApi *api, const char *path)
{
    if (!api || !api->remove || !path || !path[0]) {
        return ZVC_FSYS_EARG;
    }
    return (api->remove(path) == 0) ? ZVC_FSYS_OK : ZVC_FSYS_EIO;
}

static int g_zvc_dbg_rm_rc = -999;
static int g_zvc_dbg_rm_ex = -99;
static char g_zvc_dbg_rm_path[160];

void zvc_fsys_diag_remove(int *raw_rc, int *exists, char *path, int path_cap)
{
    if (raw_rc) *raw_rc = g_zvc_dbg_rm_rc;
    if (exists) *exists = g_zvc_dbg_rm_ex;
    if (path && path_cap > 0) {
        int i = 0;
        while (i + 1 < path_cap && g_zvc_dbg_rm_path[i]) {
            path[i] = g_zvc_dbg_rm_path[i];
            i++;
        }
        path[i] = '\0';
    }
}

int zvc_fsys_remove_checked(const ZvcFsysApi *api, const char *path,
                            int *exists_out)
{
    if (exists_out) *exists_out = 0;
    g_zvc_dbg_rm_rc = -998;
    g_zvc_dbg_rm_ex = -98;
    g_zvc_dbg_rm_path[0] = '\0';
    int i = 0;
    if (path) {
        while (i + 1 < (int)sizeof(g_zvc_dbg_rm_path) && path[i]) {
            g_zvc_dbg_rm_path[i] = path[i];
            i++;
        }
    }
    g_zvc_dbg_rm_path[i] = '\0';
    if (!api || !api->remove || !path || !path[0]) {
        g_zvc_dbg_rm_rc = ZVC_FSYS_EARG;
        return ZVC_FSYS_EARG;
    }
    /* 先直接删：不要先 Open（PrFILE2 在被相机/其它句柄占用时 Open 可能失败，
     * 旧逻辑会因此误判 NOTFOUND 甚至假成功）。 */
    int raw = api->remove(path);
    g_zvc_dbg_rm_rc = raw;
    if (raw == 0) {
        g_zvc_dbg_rm_ex = -1;  /* 删除成功，未做 Open 探测 */
        if (exists_out) *exists_out = -1;
        return ZVC_FSYS_OK;
    }
    int ex = zvc_fsys_exists(api, path);
    g_zvc_dbg_rm_ex = ex;
    if (exists_out) *exists_out = ex;
    return (ex == 0) ? ZVC_FSYS_ENOENT : ZVC_FSYS_EIO;
}

/* 2.03 由 up_shim.c 动态解析 libInfraFsys.so 基址（RVAs 与 2.02 相同）。 */
const ZvcFsysApi *up_fsys_api(void);
const ZvcFsysApi *zvc_a7c_fsys_api(void)
{
    return up_fsys_api();
}
