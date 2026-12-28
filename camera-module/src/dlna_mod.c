/* dlna_mod.c — DLNA RAW 支持模块（A7C FW 2.03，SMOD v2）
 *
 * 语义（对应 edwardvon/a7c_custom_lut PATCH_PATH.md 的两处 L3 内存补丁）：
 *   门禁 base+0x3bd4c 12B = c1 49 28 46 79 44 f0 f7 4e ee b8 b1（只校验不改）
 *   补丁1 base+0x3bd58 2B  : 11 20 (movs r0,#0x11) → ef e7 (b 0x3bd3a)   让 .ARW 走 Photo 分派
 *   补丁2 base+0x3d530 4B  : 04 f5 35 73 (add.w r3,r4,#0x2d4 MpoInfo) → 04 f5 0b 73 (RawInfo +0xcc)
 *
 * 为什么钩 dlopen：libInfraDlnaControl.so 不是开机常驻，进「发送到智能手机」时才按需 dlopen，
 * 且每次开机 ASLR 基址不同。本模块挂 libdl-2.11.2.so 的 dlopen 入口：
 *   - on()：arm 钩子（若库已映射则顺手试打一次）并返回 3（active = r0 & 3 != 0）
 *   - dlopen 返回且文件名含 libInfraDlnaControl.so → 扫 /proc/self/maps 找 r-xp 基址 →
 *     验门禁/两处原字节 → mprotect RWX → 写两处 → icache flush → mprotect RX → 回读 → 写日志
 *   - off()：若两处都是新字节则恢复原厂字节并写日志
 * 日志：/setting/zvc/dlna_raw_mod.log
 *   patched 0x<base> / already / gate_mismatch / unexpected_bytes / mprotect_fail /
 *   verify_fail_rollback / restored / restore_fail
 *
 * 约束：无 libc、无 GOT/PLT、无 NEON；读外部缓冲逐字节 volatile。
 */
typedef unsigned int u32;
typedef unsigned char u8;
typedef int i32;

extern long dlna_sys3(long nr, long a1, long a2, long a3);
extern u32 up_now_ms(void);
extern i32 lut_web_start(char *ip_out, u32 ip_cap, char *token_out,
                         u32 token_cap);
extern void lut_web_stop(void);
extern void lut_web_pump(void);
extern void pl_link_on(void);
extern void pl_link_off(void);
extern void pl_link_pump(void);

#define SYS_READ   3
#define SYS_WRITE  4
#define SYS_OPEN   5
#define SYS_CLOSE  6
#define SYS_FSYNC  118
#define SYS_MPROTECT 125
#define SYS_CACHEFLUSH 0x0f0002L
#define O_WRONLY_CREAT_APPEND 1089   /* 1 | 64 | 1024 */

#define OFF_GATE 0x3bd4cu
#define OFF_P1   0x3bd58u
#define OFF_P2   0x3d530u
#define PATCH_PAGE_OFF 0x3b000u
#define PATCH_PAGE_LEN 0x3000u        /* 覆盖 0x3b000..0x3e000（p1@0x3bd58, p2@0x3d530） */

static const u8 GATE[12] = {0xc1,0x49,0x28,0x46,0x79,0x44,0xf0,0xf7,0x4e,0xee,0xb8,0xb1};
static const u8 P1_OLD[2] = {0x11,0x20};
static const u8 P1_NEW[2] = {0xef,0xe7};
static const u8 P2_OLD[4] = {0x04,0xf5,0x35,0x73};
static const u8 P2_NEW[4] = {0x04,0xf5,0x0b,0x73};

static volatile u32 g_busy;
static volatile u32 g_patched_base;

/* ---------------- 字符串/字节助手（不依赖 libc） ---------------- */
/* 只在真正需要读外部/共享缓冲时使用；hay 逐字节 volatile 读（外部指针可能任意对齐） */
static int contains(const volatile char *hay, const char *ndl)
{
    if (!hay || !ndl) return 0;
    for (const volatile char *h = hay; *h; h++) {
        const volatile char *p = h;
        const char *q = ndl;
        while (*q && *p == *q) { p++; q++; }
        if (!*q) return 1;
    }
    return 0;
}

static int bytes_match(u32 addr, const u8 *pat, u32 n)
{
    const volatile u8 *p = (const volatile u8 *)addr;
    for (u32 i = 0; i < n; i++) if (p[i] != pat[i]) return 0;
    return 1;
}

static void write_bytes(u32 addr, const u8 *src, u32 n)
{
    volatile u8 *p = (volatile u8 *)addr;
    for (u32 i = 0; i < n; i++) p[i] = src[i];
}

static void barrier(void)
{
    __asm__ volatile("dsb\n isb\n" ::: "memory");
}

static void write_all(long fd, const char *s, long n)
{
    long off = 0;
    while (off < n) {
        long w = dlna_sys3(SYS_WRITE, fd, (long)(s + off), n - off);
        if (w <= 0) break;
        off += w;
    }
}

/* 写一行日志："<tag> 0x<8位hex>\n"；TAG 为只读字符串常量 */
static void log_tag_hex(const char *tag, u32 val)
{
    static const char log_path[] = "/setting/zvc/dlna_raw_mod.log";
    char tmp[48];
    int n = 0;
    while (*tag && n < 30) tmp[n++] = *tag++;
    tmp[n++] = ' ';
    tmp[n++] = '0';
    tmp[n++] = 'x';
    for (int sh = 28; sh >= 0; sh -= 4) {
        u32 d = (val >> sh) & 0xfu;
        tmp[n++] = (char)(d < 10 ? ('0' + d) : ('a' + d - 10));
    }
    tmp[n++] = '\n';
    long fd = dlna_sys3(SYS_OPEN, (long)log_path, O_WRONLY_CREAT_APPEND, 0644);
    if (fd >= 0) {
        write_all(fd, tmp, n);
        dlna_sys3(SYS_FSYNC, fd, 0, 0);
        dlna_sys3(SYS_CLOSE, fd, 0, 0);
    }
}

/* ---------------- /proc/self/maps 找 libInfraDlnaControl.so r-xp 基址 ---------------- */
static u32 find_dlna_base(void)
{
    static const char maps_path[] = "/proc/self/maps";
    static const char lib_name[] = "libInfraDlnaControl";
    char line[192];
    char buf[192];
    int ll = 0;
    u32 base = 0;
    long fd = dlna_sys3(SYS_OPEN, (long)maps_path, 0, 0);
    if (fd < 0) return 0;
    for (;;) {
        long n = dlna_sys3(SYS_READ, fd, (long)buf, (long)sizeof(buf));
        if (n <= 0) break;
        for (long i = 0; i < n; i++) {
            char c = buf[i];
            if (c == '\n') {
                line[ll] = 0;
                if (ll > 0 && contains(line, lib_name) && contains(line, "r-xp")
                    && contains(line, " 00000000 ")) {
                    u32 b = 0;
                    int ok = 1;
                    for (int k = 0; k < 8; k++) {
                        char h = line[k];
                        u32 v;
                        if (h >= '0' && h <= '9') v = (u32)(h - '0');
                        else if (h >= 'a' && h <= 'f') v = (u32)(h - 'a' + 10);
                        else { ok = 0; break; }
                        b = (b << 4) | v;
                    }
                    if (ok && line[8] == '-') {
                        base = b;
                        goto out;
                    }
                }
                ll = 0;
            } else if (ll < (int)sizeof(line) - 1) {
                line[ll++] = c;
            }
        }
    }
out:
    dlna_sys3(SYS_CLOSE, fd, 0, 0);
    return base;
}

/* 对 base+0x3b000 起 3 页改权限：prot 7=RWX / 5=R-X */
static int set_prot(u32 base, long prot)
{
    long r = dlna_sys3(SYS_MPROTECT, (long)(base + PATCH_PAGE_OFF),
                       (long)PATCH_PAGE_LEN, prot);
    return r == 0;
}

static void flush_code(u32 base)
{
    barrier();
    dlna_sys3(SYS_CACHEFLUSH, (long)(base + PATCH_PAGE_OFF),
              (long)(base + PATCH_PAGE_OFF + PATCH_PAGE_LEN), 0);
    barrier();
}

/* ---------------- 打补丁（幂等）：调用前 g_busy=1 ---------------- */
static void do_patch(u32 base)
{
    if (!bytes_match(base + OFF_GATE, GATE, 12)) {
        log_tag_hex("gate_mismatch", base);
        return;
    }
    u32 a1 = base + OFF_P1;
    u32 a2 = base + OFF_P2;
    int o1 = bytes_match(a1, P1_OLD, 2);
    int n1 = bytes_match(a1, P1_NEW, 2);
    int o2 = bytes_match(a2, P2_OLD, 4);
    int n2 = bytes_match(a2, P2_NEW, 4);
    if (n1 && n2) {
        g_patched_base = base;
        log_tag_hex("already", base);
        return;
    }
    if (!(o1 && o2)) {
        log_tag_hex("unexpected_bytes", base);
        return;
    }
    if (!set_prot(base, 7)) {
        log_tag_hex("mprotect_fail", base);
        return;
    }
    write_bytes(a1, P1_NEW, 2);
    write_bytes(a2, P2_NEW, 4);
    flush_code(base);
    set_prot(base, 5);
    if (bytes_match(a1, P1_NEW, 2) && bytes_match(a2, P2_NEW, 4)) {
        g_patched_base = base;
        log_tag_hex("patched", base);
        return;
    }
    /* 回读不符：尽量恢复原厂字节 */
    if (set_prot(base, 7)) {
        write_bytes(a1, P1_OLD, 2);
        write_bytes(a2, P2_OLD, 4);
        flush_code(base);
        set_prot(base, 5);
    }
    log_tag_hex("verify_fail_rollback", base);
}

/* ---------------- 恢复（off）：仅当两处都已是新字节时写回原厂 ---------------- */
static void do_restore(void)
{
    u32 base = find_dlna_base();
    if (!base) return;
    if (!bytes_match(base + OFF_GATE, GATE, 12)) {
        log_tag_hex("restore_gate_mismatch", base);
        return;
    }
    u32 a1 = base + OFF_P1;
    u32 a2 = base + OFF_P2;
    if (!(bytes_match(a1, P1_NEW, 2) && bytes_match(a2, P2_NEW, 4))) return;
    if (!set_prot(base, 7)) {
        log_tag_hex("restore_mprotect_fail", base);
        return;
    }
    write_bytes(a1, P1_OLD, 2);
    write_bytes(a2, P2_OLD, 4);
    flush_code(base);
    set_prot(base, 5);
    if (bytes_match(a1, P1_OLD, 2) && bytes_match(a2, P2_OLD, 4)) {
        g_patched_base = 0;
        log_tag_hex("restored", base);
    } else {
        log_tag_hex("restore_fail", base);
    }
}

/* ---------------- 钩子回调（汇编调用） ---------------- */
/* r0 = dlopen 的文件名指针；返回 1 表示目标库 */
int dlna_check_path(const char *s)
{
    if (!s || (u32)s < 0x1000u) return 0;
    return contains(s, "libInfraDlnaControl.so");
}

/* dlopen(libInfraDlnaControl.so) 返回后调用 */
void dlna_after_dlopen(void)
{
    if (g_busy) return;
    u32 base = find_dlna_base();
    if (!base) {
        log_tag_hex("base_not_found", 0);
        return;
    }
    g_busy = 1;
    do_patch(base);
    g_busy = 0;
}

/* ---------------- LUTMGR 7790 网页管理（与 DLNA RAW 共用开关） ---------------- */
#define LUT_WEB_PORT_LOCAL 7790u
static volatile u32 g_lut_enabled;
static volatile u32 g_lut_started;
static u32 g_lut_last_try;
static u32 g_lut_err_logged;
static u32 g_lut_tick;

/* 帧泵（libObj+0x8a6cc4 钩子）每帧调用：首次进入 UI 帧后延迟启动 7790，
 * 启动失败每秒重试；启动后推进非阻塞 HTTP 状态机。 */
void lut_pump_hook(void)
{
    /* PHONELINK 路线 B：BLE 写回调 pending → UI 线程调起原厂「发送到智能手机」视图/热点。
     * 始终先跑（独立于 LUT 网页开关）；空闲无 pending 时仅一次 volatile 读。 */
    pl_link_pump();
    if (!g_lut_enabled)
        return;
    if (!g_lut_started) {
        u32 now = up_now_ms();
        if (!now)
            now = ++g_lut_tick;
        if (g_lut_last_try == 0u || (i32)(now - g_lut_last_try) >= 1000) {
            g_lut_last_try = now;
            char ip[24];
            char tok[16];
            i32 rc = lut_web_start(ip, (u32)sizeof(ip), tok, (u32)sizeof(tok));
            if (rc == 0) {
                g_lut_started = 1u;
                log_tag_hex("lut_on", LUT_WEB_PORT_LOCAL);
            } else if (g_lut_err_logged != (u32)rc) {
                g_lut_err_logged = (u32)rc;
                log_tag_hex("lut_err", (u32)rc);
            }
        }
    }
    if (g_lut_started)
        lut_web_pump();
}

/* ---------------- SMOD v2 生命周期 ---------------- */
int dlna_mod_on(int arg)
{
    (void)arg;
    if (!g_busy) {
        u32 base = find_dlna_base();
        if (base) {
            g_busy = 1;
            do_patch(base);
            g_busy = 0;
        }
    }
    if (!g_lut_enabled) {
        g_lut_enabled = 1u;
        g_lut_started = 0u;
        g_lut_last_try = 0u;
        g_lut_err_logged = 0u;
    }
    pl_link_on();
    return 3;   /* r0 & 3 != 0 → active */
}

int dlna_mod_off(int arg)
{
    (void)arg;
    pl_link_off();
    g_lut_enabled = 0u;
    if (g_lut_started) {
        lut_web_stop();
        g_lut_started = 0u;
        log_tag_hex("lut_off", 0);
    }
    if (!g_busy) {
        g_busy = 1;
        do_restore();
        g_busy = 0;
    }
    return 0;
}