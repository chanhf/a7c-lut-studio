/* pl_link.c — PHONELINK 路线 B（BLE 写回调唤醒相机热点，A7C FW 2.03）
 *
 * 机制（与 edwardvon/a7c_custom_lut phonelink 路线 B 一致，按 2.03 偏移修正）：
 *   - libInfraBluetoothLowEnergy.so+0x2523C pvtCoreBleSeWriteEvt 入口钩子
 *     （dlna_hooks.S 的 ble_write_entry）只置 g_ble_pending，并回放原厂前 8B；
 *   - 模块现有 libObj+0x8a6cc4 UI 帧泵每帧调用 lut_pump_hook → pl_link_pump()；
 *   - pending 在 UI 线程启动：临时把 viewUnified2.so+0x6AAA9C 首 4B 改成
 *     movs r0,#0; bx lr（isInvalid 返回 0），调用 libObj+0x140DDC openView(0xB0,0)；
 *   - 轮询 ViewManager 视图池（libObj+0x148D34C -> vm; vm+0x20 entries 16B:
 *     +4 view, +8 id），等 id=0xB0 且 [view+0x306]==1、[view+0x15C]==0；
 *   - 写 [view+0x154]=2，再经 vtable+0x12C 调 ProductAction(14) → ProductAction(2)；
 *   - 等 [view+0x15C]==1 且动作后宽限 4s，恢复 isInvalid 原 4B，进入 SERVING；
 *   - 原厂视图从池消失（用户退出）后会话归零，下一次 BLE 写可再次触发。
 *
 * 约束：无 libc，无 GOT/PLT，无 NEON；只操作进程内存，不写 flash。
 */
typedef unsigned int u32;
typedef int i32;
typedef unsigned char u8;

extern long dlna_sys3(long nr, long a1, long a2, long a3);
extern u32 up_now_ms(void);
extern u32 ble_cont_slot_addr(void);
extern u32 ble_write_entry_addr(void);

#define SYS_READ   3
#define SYS_WRITE  4
#define SYS_OPEN   5
#define SYS_CLOSE  6
#define SYS_FSYNC  118
#define SYS_MPROTECT 125
#define SYS_CACHEFLUSH 0x0f0002L
#define O_WRONLY_CREAT_APPEND 1089   /* 1 | 64 | 1024 */

#define OFF_OPENVIEW     0x140ddcu
#define OFF_PVIEWMANAGER 0x148d34cu
#define OFF_ISINVALID    0x6aaa9cu
#define VIEW_SEND_SMART  0xB0u
#define BLE_LIB_NAME     "libInfraBluetoothLowEnergy.so"
#define BLE_HOOK_OFF     0x2523cu
#define BLE_CONT_OFF     0x25244u
#define BLE_INSTALL_RETRY_MS 500u
#define BLE_TRAMP_LO     0xf000f8dfu   /* ldr.w pc,[pc,#0] : df f8 00 f0 */

#define PL_START_TIMEOUT_MS 25000u
#define PL_READY_DELAY_MS    4000u
#define PL_VIEW_REJECT_MS    2000u
#define PL_FIELD_POLL_MS      100u
#define PL_VIEW_POLL_MS        50u
#define PL_SERVE_POLL_MS      500u

#define PL_ST_IDLE       0u
#define PL_ST_WAIT_VIEW  1u
#define PL_ST_WAIT_INIT  2u
#define PL_ST_ACTION     3u
#define PL_ST_SERVING    4u

static const u8 OPENVIEW_GATE[16] __attribute__((aligned(4))) = {
    0x80,0xb5,0x00,0xaf,0xff,0xf7,0xc0,0xff,
    0xbd,0xe8,0x80,0x40,0xc8,0xf7,0x92,0xb8
};
static const u8 ISINV_GATE[16] __attribute__((aligned(4))) = {
    0x2d,0xe9,0xf0,0x41,0x84,0xb0,0x00,0xaf,
    0x05,0x46,0x0e,0xf0,0xbf,0xfc,0x80,0x46
};
static const u8 ISINV_PATCH[4] __attribute__((aligned(4))) = { 0x00,0x20,0x70,0x47 };
#define ISINV_ORIG4 0x41f0e92du
static const u8 BLE_GATE[8] __attribute__((aligned(4))) = { 0x2d,0xe9,0xf0,0x4f,0xad,0xf5,0x1a,0x6d };
#define BLE_ORIG_W0 0x4ff0e92du
#define BLE_ORIG_W1 0x6d1af5adu

/* BLE 回调线程置位；UI 帧泵消费 */
static volatile u32 g_ble_pending;

/* 以下仅 UI 线程 / on/off 访问 */
static u32 g_state;
static u32 g_lob;
static u32 g_view;
static u32 g_start_ms;
static u32 g_last_ms;
static u32 g_action_ms;
static u32 g_isinv_addr;
static u32 g_gate_patched;

/* 自装 BLE 入口钩子（静态地址，重启自愈；off 时恢复原厂 8B） */
static u32 g_ble_base;
static u32 g_ble_installed;
static u32 g_ble_retry_ms;
static u32 g_ble_fail_logged;

/* ---------------- 小工具 ---------------- */
static void pl_barrier(void)
{
    __asm__ volatile("dsb\n isb\n" ::: "memory");
}

static int pl_bytes_eq(u32 addr, const u8 *pat, u32 n)
{
    const volatile u8 *p = (const volatile u8 *)addr;
    for (u32 i = 0; i < n; i++)
        if (p[i] != pat[i])
            return 0;
    return 1;
}

static void pl_write_all(long fd, const char *s, long n)
{
    long off = 0;
    while (off < n) {
        long w = dlna_sys3(SYS_WRITE, fd, (long)(s + off), n - off);
        if (w <= 0) break;
        off += w;
    }
}

/* 写一行 "<tag> 0x<8hex>" 到 dlna_raw_mod.log */
static void pl_log(const char *tag, u32 val)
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
        pl_write_all(fd, tmp, n);
        dlna_sys3(SYS_FSYNC, fd, 0, 0);
        dlna_sys3(SYS_CLOSE, fd, 0, 0);
    }
}

/* 在 /proc/self/maps 找 r-xp 且文件偏移 0 的库基址 */
static int pl_has_str(const char *line, int ll, const char *s)
{
    int sl = 0;
    while (s[sl]) sl++;
    if (!sl || ll < sl) return 0;
    for (int i = 0; i + sl <= ll; i++) {
        int j = 0;
        while (j < sl && line[i + j] == s[j]) j++;
        if (j == sl) return 1;
    }
    return 0;
}

static int pl_find_base(const char *name, u32 *out_base)
{
    static const char maps_path[] = "/proc/self/maps";
    char line[192];
    char buf[192];
    int ll = 0;
    long fd = dlna_sys3(SYS_OPEN, (long)maps_path, 0, 0);
    if (fd < 0) return 0;
    for (;;) {
        long n = dlna_sys3(SYS_READ, fd, (long)buf, (long)sizeof(buf));
        if (n <= 0) break;
        for (long i = 0; i < n; i++) {
            char c = buf[i];
            if (c == '\n') {
                line[ll] = 0;
                if (ll >= 9 && line[8] == '-' &&
                    pl_has_str(line, ll, "r-xp") &&
                    pl_has_str(line, ll, " 00000000 ") &&
                    pl_has_str(line, ll, name)) {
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
                    if (ok) {
                        dlna_sys3(SYS_CLOSE, fd, 0, 0);
                        *out_base = b;
                        return 1;
                    }
                }
                ll = 0;
            } else if (ll < (int)sizeof(line) - 1) {
                line[ll++] = c;
            }
        }
    }
    dlna_sys3(SYS_CLOSE, fd, 0, 0);
    return 0;
}

static int pl_set_prot(u32 page, long prot)
{
    return dlna_sys3(SYS_MPROTECT, (long)page, 0x1000, prot) == 0;
}

static void pl_flush_code(u32 addr)
{
    u32 lo = addr & ~0x1fu;
    pl_barrier();
    dlna_sys3(SYS_CACHEFLUSH, (long)lo, (long)(lo + 0x20), 0);
    pl_barrier();
}

/* ---------------- 自装 BLE 写回调入口钩子 ----------------
 * libInfraBluetoothLowEnergy.so+0x2523C 前 8B 原厂为
 *   2d e9 f0 4f  push.w {r4-r11,lr}
 *   ad f5 1a 6d  sub.w  sp,sp,#0x9a0
 * 写入 8B 跳板：df f8 00 f0 + (ble_write_entry|1)。
 * 返回值：0=已装好/本次装好；1=库尚未映射（稍后重试）；<0=门禁/权限失败。 */
static int pl_ble_install(void)
{
    if (g_ble_installed)
        return 0;
    u32 ble = 0;
    if (!pl_find_base(BLE_LIB_NAME, &ble) || !ble)
        return 1;
    u32 a = ble + BLE_HOOK_OFF;          /* 4 字节对齐地址 */
    if (!pl_bytes_eq(a, BLE_GATE, 8))
        return -1;                        /* 非原厂字节，拒绝覆盖 */
    u32 page = a & ~0xfffu;
    if (!pl_set_prot(page, 7))
        return -2;
    volatile u32 *slot = (volatile u32 *)ble_cont_slot_addr();
    *slot = (ble + BLE_CONT_OFF) | 1u;                 /* 先备好续点 */
    u32 target = ble_write_entry_addr() | 1u;
    volatile u32 *p = (volatile u32 *)a;
    p[0] = BLE_TRAMP_LO;
    p[1] = target;
    pl_flush_code(a);
    pl_flush_code((u32)slot);
    pl_set_prot(page, 5);
    /* 回读校验 */
    if (p[0] != BLE_TRAMP_LO || p[1] != target) {
        if (pl_set_prot(page, 7)) {
            p[0] = BLE_ORIG_W0;
            p[1] = BLE_ORIG_W1;
            pl_flush_code(a);
            pl_set_prot(page, 5);
        }
        return -3;
    }
    g_ble_base = ble;
    g_ble_installed = 1u;
    g_ble_retry_ms = 0;
    pl_log("pl_ble_ok", ble);
    return 0;
}

static void pl_ble_uninstall(void)
{
    if (!g_ble_installed || !g_ble_base) {
        g_ble_installed = 0u;
        g_ble_base = 0;
        return;
    }
    u32 a = g_ble_base + BLE_HOOK_OFF;
    if (((volatile u32 *)a)[0] == BLE_TRAMP_LO) {
        u32 page = a & ~0xfffu;
        if (pl_set_prot(page, 7)) {
            volatile u32 *p = (volatile u32 *)a;
            p[0] = BLE_ORIG_W0;
            p[1] = BLE_ORIG_W1;
            pl_flush_code(a);
            pl_set_prot(page, 5);
        }
    }
    g_ble_installed = 0u;
    g_ble_base = 0;
    g_ble_retry_ms = 0;
}

/* ---------------- isInvalid 门禁补丁 ---------------- */
static int pl_gate_arm(void)
{
    if (g_gate_patched)
        return 0;
    u32 vu = 0;
    if (!pl_find_base("viewUnified2.so", &vu) || !vu)
        return -1;
    u32 a = vu + OFF_ISINVALID;
    if (!pl_bytes_eq(a, ISINV_GATE, 16))
        return -2;
    u32 page = a & ~0xfffu;
    if (!pl_set_prot(page, 7))
        return -3;
    *(volatile u32 *)a = 0x47702000u;   /* movs r0,#0; bx lr */
    pl_flush_code(a);
    pl_set_prot(page, 5);
    if (!pl_bytes_eq(a, ISINV_PATCH, 4)) {
        if (pl_set_prot(page, 7)) {
            *(volatile u32 *)a = ISINV_ORIG4;
            pl_flush_code(a);
            pl_set_prot(page, 5);
        }
        return -4;
    }
    g_isinv_addr = a;
    g_gate_patched = 1u;
    return 0;
}

static void pl_gate_restore(void)
{
    if (!g_gate_patched || !g_isinv_addr) {
        g_gate_patched = 0u;
        return;
    }
    if (pl_bytes_eq(g_isinv_addr, ISINV_PATCH, 4)) {
        u32 a = g_isinv_addr;
        u32 page = a & ~0xfffu;
        if (pl_set_prot(page, 7)) {
            *(volatile u32 *)a = ISINV_ORIG4;
            pl_flush_code(a);
            pl_set_prot(page, 5);
        }
    }
    g_gate_patched = 0u;
    g_isinv_addr = 0u;
}

/* ---------------- ViewManager 视图池 ---------------- */
static int pl_find_view(u32 id, u32 *out_vp)
{
    if (!g_lob || (g_lob & 3u))
        return -1;
    u32 vm = *(volatile u32 *)(g_lob + OFF_PVIEWMANAGER);
    if (!vm || (vm & 3u))
        return -1;
    u32 cnt = *(volatile u32 *)vm;
    if (!cnt || cnt > 128u)
        return -1;
    u32 arr = *(volatile u32 *)(vm + 0x20u);
    if (!arr || (arr & 3u))
        return -1;
    for (u32 i = 0; i < cnt; i++) {
        volatile u32 *e = (volatile u32 *)(arr + i * 16u);
        if (e[2] == id) {
            u32 vp = e[1];
            if (vp && !(vp & 3u)) {
                if (out_vp) *out_vp = vp;
                return 1;
            }
        }
    }
    return 0;
}

typedef void (*pl_ov_fn)(int, int);
typedef void (*pl_pa_fn)(u32, int);

static int pl_product_action(u32 vp, int action)
{
    u32 vptr = *(volatile u32 *)vp;
    if (!vptr || (vptr & 3u))
        return -1;
    u32 fn = *(volatile u32 *)(vptr + 0x12cu);
    if (!fn)
        return -2;
    ((pl_pa_fn)fn)(vp, action);
    return 0;
}

/* ---------------- 会话状态机 ---------------- */
static void pl_fail(u32 code)
{
    pl_gate_restore();
    g_state = PL_ST_IDLE;
    g_view = 0;
    pl_log("pl_fail", code);
}

static void pl_start(void)
{
    g_lob = 0;
    g_view = 0;
    g_action_ms = 0;
    u32 now = up_now_ms();
    if (!now) now = 1u;
    g_start_ms = now;
    g_last_ms = now;

    if (!pl_find_base("libObj.so", &g_lob) || !g_lob) {
        pl_log("pl_err_base", 0);
        g_state = PL_ST_IDLE;
        return;
    }
    if (!pl_bytes_eq(g_lob + OFF_OPENVIEW, OPENVIEW_GATE, 16)) {
        pl_log("pl_err_ovgate", g_lob);
        g_state = PL_ST_IDLE;
        return;
    }

    /* 原厂「发送到智能手机」视图已在池中：热点已由原厂拉起，不重复 openView */
    u32 vp = 0;
    if (pl_find_view(VIEW_SEND_SMART, &vp) == 1) {
        pl_log("pl_has_view", vp);
        g_state = PL_ST_IDLE;
        return;
    }

    int gr = pl_gate_arm();
    if (gr != 0) {
        pl_log("pl_err_gate", (u32)(-gr));
        g_state = PL_ST_IDLE;
        return;
    }

    g_state = PL_ST_WAIT_VIEW;
    pl_log("pl_open", g_lob);
    pl_ov_fn ov = (pl_ov_fn)((g_lob + OFF_OPENVIEW) | 1u);
    ov((int)VIEW_SEND_SMART, 0);
}

/* BLE 回调线程：只置 pending（由 dlna_hooks.S ble_write_entry 调用） */
void ble_write_hook(void)
{
    g_ble_pending = 1u;
}

void pl_link_pump(void)
{
    /* BLE 库可能在模块 on 之后才映射：未装好钩子时每 500ms 轻量重试 */
    if (!g_ble_installed) {
        u32 bt = up_now_ms();
        if (bt && (g_ble_retry_ms == 0u || (i32)(bt - g_ble_retry_ms) >= (i32)BLE_INSTALL_RETRY_MS)) {
            g_ble_retry_ms = bt;
            int br = pl_ble_install();
            if (br < 0) {
                g_ble_retry_ms = bt;
                if (!g_ble_fail_logged) {
                    g_ble_fail_logged = 1u;
                    pl_log("pl_ble_err", (u32)(-br));
                }
            }
        }
    }

    /* 空闲且无 pending：每帧只读一个 volatile 字，零额外开销 */
    if (g_state == PL_ST_IDLE && !g_ble_pending)
        return;

    u32 now = up_now_ms();
    if (!now) now = 1u;

    if (g_ble_pending) {
        g_ble_pending = 0u;
        if (g_state == PL_ST_IDLE)
            pl_start();
        else
            pl_log("pl_busy", g_state);
    }
    if (g_state == PL_ST_IDLE)
        return;

    if (g_state == PL_ST_WAIT_VIEW) {
        if ((i32)(now - g_start_ms) >= (i32)PL_START_TIMEOUT_MS) {
            pl_fail(0xE9u);
            return;
        }
        if ((i32)(now - g_last_ms) < (i32)PL_VIEW_POLL_MS)
            return;
        g_last_ms = now;
        u32 vp = 0;
        int r = pl_find_view(VIEW_SEND_SMART, &vp);
        if (r == 1) {
            g_view = vp;
            g_state = PL_ST_WAIT_INIT;
            g_last_ms = now;
            pl_log("pl_view", vp);
        }
        return;
    }

    if (g_state == PL_ST_SERVING) {
        if ((i32)(now - g_last_ms) < (i32)PL_SERVE_POLL_MS)
            return;
        g_last_ms = now;
        if (pl_find_view(VIEW_SEND_SMART, 0) == 0) {
            g_state = PL_ST_IDLE;
            g_view = 0;
            pl_log("pl_exit", 0);
        }
        return;
    }

    /* WAIT_INIT / ACTION：100ms 轮询 */
    if ((i32)(now - g_last_ms) < (i32)PL_FIELD_POLL_MS)
        return;
    g_last_ms = now;

    u32 vp = 0;
    int r = pl_find_view(VIEW_SEND_SMART, &vp);
    if (r != 1) {
        if (r == 0 || (i32)(now - g_start_ms) >= (i32)PL_VIEW_REJECT_MS)
            pl_fail(0xE8u);
        return;
    }
    g_view = vp;
    u32 init = *(volatile u8 *)(vp + 0x306u);
    u32 req = *(volatile u8 *)(vp + 0x15cu);

    if (g_state == PL_ST_WAIT_INIT) {
        if ((i32)(now - g_start_ms) >= (i32)PL_START_TIMEOUT_MS) {
            pl_fail(0xE9u);
            return;
        }
        if (init == 1u && req == 0u) {
            *(volatile u32 *)(vp + 0x154u) = 2u;
            int a14 = pl_product_action(vp, 14);
            int a2 = (a14 == 0) ? pl_product_action(vp, 2) : a14;
            if (a14 != 0 || a2 != 0) {
                pl_fail((a14 != 0) ? 0xE4u : 0xE5u);
                return;
            }
            g_action_ms = now;
            g_last_ms = now;
            g_state = PL_ST_ACTION;
            pl_log("pl_act", vp);
        }
        return;
    }

    /* PL_ST_ACTION：等 req==1 且动作后 4s，再恢复门禁 */
    if ((i32)(now - g_start_ms) >= (i32)PL_START_TIMEOUT_MS) {
        pl_fail(0xE9u);
        return;
    }
    if (req == 1u && (i32)(now - g_action_ms) >= (i32)PL_READY_DELAY_MS) {
        pl_gate_restore();
        g_state = PL_ST_SERVING;
        g_last_ms = now;
        pl_log("pl_ready", vp);
    }
}

void pl_link_on(void)
{
    if (g_gate_patched)
        pl_gate_restore();
    g_ble_pending = 0u;
    g_state = PL_ST_IDLE;
    g_lob = 0;
    g_view = 0;
    g_start_ms = 0;
    g_last_ms = 0;
    g_action_ms = 0;
    g_ble_retry_ms = 0;
    g_ble_fail_logged = 0;
    int br = pl_ble_install();          /* 库未映射则留给帧泵稍后重试 */
    pl_log("pl_on", (u32)(br & 0xff));
}

void pl_link_off(void)
{
    pl_gate_restore();
    g_ble_pending = 0u;
    pl_ble_uninstall();
    g_state = PL_ST_IDLE;
    g_lob = 0;
    g_view = 0;
    pl_log("pl_off", 0);
}