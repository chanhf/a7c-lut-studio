package com.chanhf.a7clut;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Sony 相机 BLE 配对 + 唤醒 Wi-Fi 热点（参考 SonyCompanion 的协议与连接流程，Java 重写）：
 * 1) 只按 Sony 厂商 ID 0x012D 扫描广播，解析 0x21(电源/Wi-Fi) 与 0x22(配对模式)；
 * 2) 未配对时：先 connectGatt，再 createBond，并同时用广播 + 400ms 轮询确认配对（Sony 要求相机停在 网络 → 蓝牙 → 配对 画面）；
 * 3) 配对确认后（或已配对直接连）请求 MTU 185 → discoverServices → 8000CC00；
 * 4) 读 CC09 状态，写 CC08=[01] 拉起热点，轮询 CC09/CC06/CC07 拿 SSID 与密码。
 */
public class SonyBleWake {
    private static final String TAG = "A7CLutBle";
    private static final int SONY_COMPANY_ID = 0x012D;

    private static final UUID SVC_CC00 = UUID.fromString("8000cc00-cc00-ffff-ffff-ffffffffffff");
    private static final UUID CH_CTRL_NOTIFY = UUID.fromString("0000cc01-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_CTRL = UUID.fromString("0000cc02-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_WIFI_STATUS = UUID.fromString("0000cc05-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_SSID = UUID.fromString("0000cc06-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_PASSWORD = UUID.fromString("0000cc07-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_WIFI_ON = UUID.fromString("0000cc08-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_STATUS = UUID.fromString("0000cc09-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_FW = UUID.fromString("0000cc0a-0000-1000-8000-00805f9b34fb");
    private static final UUID CH_MODEL = UUID.fromString("0000cc0b-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    // A7C 没有 CC08/CC09，只能写 CC02「CameraControlCharacteristic」请求 BLE→Wi-Fi 交接。
    // 先按同族相机 CC08 的语义试 [01]，再试常见命令头；每次写后读 CC06 检查 SSID，拿到即停止。
    private static final byte[][] CC02_PROBES = {
            {0x01},
            {0x01, 0x00},
            {0x01, 0x00, 0x00, 0x00},
            {0x02},
            {0x00, 0x01}
    };

    private static final long SCAN_TIMEOUT_MS = 20000L;
    private static final long PAIRING_GRACE_MS = 3000L;
    private static final long BOND_TIMEOUT_MS = 50000L;
    private static final long CONNECT_ATTEMPT_TIMEOUT_MS = 6500L;
    private static final int MAX_CONNECT_ATTEMPTS = 3;

    public interface Listener {
        void onLog(String msg);
        void onResult(boolean ok, String ssid, String password, String message, int code);
    }

    private static final class AdvFlags {
        boolean cameraOn = false;
        boolean wifiSupported = false;
        boolean wifiEnabled = false;
        boolean pairingActive = false;
        boolean hasCameraTags = false;
        String summary = "";
    }

    private static final class ScanHit {
        BluetoothDevice device;
        String name;
        int rssi;
        AdvFlags flags;
    }

    private final Activity activity;
    private final Listener listener;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private BluetoothDevice device;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic cSsid, cPass, cOn, cStatus, cFw, cModel;
    private BluetoothGattCharacteristic cCtrl, cCtrlNotify, cWifiStatus;
    private final List<BluetoothGattCharacteristic> notifyQueue = new ArrayList<>();
    private boolean notifyBusy = false;
    private Runnable notifyDone = null;
    private int probeSeq = 0;
    private boolean probeDone = false;
    private BroadcastReceiver bondReceiver;

    private final Map<String, ScanHit> scanHits = new LinkedHashMap<>();
    private boolean finished = false;
    private boolean scanning = false;
    private boolean scanChosen = false;
    private boolean scanGracePosted = false;
    private boolean bondConfirmed = false;
    private boolean sawBonding = false;
    private boolean bondWatchRunning = false;
    private int bondWatchSeq = 0;
    private boolean gattConnected = false;
    private boolean mtuRequested = false;
    private boolean servicesDiscoveryStarted = false;
    private boolean servicesReady = false;
    private boolean wakeStarted = false;
    private int connectAttempt = 0;
    private int connectSeq = 0;
    private String stage = "init";

    private int lastStatus = -1;
    private int wifiState = -1;
    private String lastSsid = "";
    private String lastPwd = "";
    private long deadlineMs = 0;
    private int pollCount = 0;

    public SonyBleWake(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    private void log(String msg) {
        Log.i(TAG, msg);
        try { listener.onLog(msg); } catch (Throwable ignored) {}
    }

    public void start() {
        try {
            BluetoothManager bm = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
            adapter = bm == null ? null : bm.getAdapter();
            if (adapter == null) { finish(false, "", "", "本机没有蓝牙适配器", -1); return; }
            if (!adapter.isEnabled()) { finish(false, "", "", "蓝牙未开启，请先在系统里打开蓝牙", -1); return; }
            log("蓝牙已开启；首次连接请把相机停在「菜单 → 网络 → 蓝牙 → 配对」画面");
            BluetoothDevice bonded = findBondedCamera();
            if (bonded != null) {
                device = bonded;
                log("发现已配对的相机：" + safeName(bonded) + " " + bonded.getAddress() + "，直接连接 GATT");
                bondConfirmed = true;
                connectWithRetry(bonded);
            } else {
                startScan();
            }
        } catch (SecurityException se) {
            finish(false, "", "", "缺少蓝牙权限：" + se.getMessage(), -1);
        } catch (Throwable t) {
            finish(false, "", "", "蓝牙启动失败：" + t.getClass().getSimpleName() + " " + t.getMessage(), -1);
        }
    }

    public void cancel() {
        if (!finished) finish(false, "", "", "已取消蓝牙唤醒", -1);
    }

    private String safeName(BluetoothDevice d) {
        try {
            String n = d == null ? null : d.getName();
            return n == null || n.trim().isEmpty() ? "(未知)" : n;
        } catch (Throwable t) {
            return "(未知)";
        }
    }

    private static boolean isSonyCameraName(String name) {
        if (name == null) return false;
        String u = name.toUpperCase();
        return u.startsWith("ILCE-") || u.startsWith("ILME-") || u.startsWith("ZV-")
                || u.startsWith("DSC-") || u.startsWith("NEX-") || u.startsWith("SLT-")
                || u.contains("SONY");
    }

    private BluetoothDevice findBondedCamera() {
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded == null) return null;
            BluetoothDevice fallback = null;
            for (BluetoothDevice d : bonded) {
                String u = safeName(d).toUpperCase();
                if (u.contains("ILCE-7C") || u.contains("ILCE-7M3") || u.contains("ILCE-7RM3")) return d;
                if (isSonyCameraName(safeName(d)) && fallback == null) fallback = d;
            }
            return fallback;
        } catch (Throwable t) {
            log("读取已配对设备失败：" + t.getMessage());
            return null;
        }
    }

    // ====================== 扫描（仅 Sony 0x012D） ======================

    private void startScan() {
        log("没有已配对相机，开始扫描 Sony 蓝牙广播（厂商 ID 0x012D）…");
        log("请把相机进入「菜单 → 网络 → 蓝牙 → 配对」画面并保持屏幕亮着");
        try {
            scanner = adapter.getBluetoothLeScanner();
            if (scanner == null) { finish(false, "", "", "无法启动 BLE 扫描", -1); return; }
            scanHits.clear();
            scanChosen = false;
            scanGracePosted = false;
            ScanFilter filter = new ScanFilter.Builder()
                    .setManufacturerData(SONY_COMPANY_ID, new byte[0])
                    .build();
            ScanSettings settings = new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build();
            scanning = true;
            scanner.startScan(Collections.singletonList(filter), settings, scanCallback);
            handler.postDelayed(() -> {
                if (finished || scanChosen || !scanning) return;
                if (scanHits.isEmpty()) {
                    finish(false, "", "", "20 秒内没有发现 Sony 相机蓝牙广播：请确认相机蓝牙功能已开启，并进入「网络 → 蓝牙 → 配对」画面后重试", -1);
                } else {
                    chooseBestCandidate("扫描结束，按信号最强的 Sony 设备尝试配对");
                }
            }, SCAN_TIMEOUT_MS);
        } catch (SecurityException se) {
            finish(false, "", "", "缺少蓝牙扫描权限：" + se.getMessage(), -1);
        } catch (Throwable t) {
            finish(false, "", "", "BLE 扫描失败：" + t.getMessage(), -1);
        }
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            if (finished || scanChosen || !scanning || result == null) return;
            BluetoothDevice d = result.getDevice();
            if (d == null) return;
            ScanRecord rec = result.getScanRecord();
            byte[] mfg = rec == null ? null : rec.getManufacturerSpecificData(SONY_COMPANY_ID);
            if (mfg == null || mfg.length == 0) return; // 只认 Sony 厂商广播，避免误连耳机/电视等
            AdvFlags flags = parseSonyAdv(mfg);
            String name = rec != null && rec.getDeviceName() != null ? rec.getDeviceName() : safeName(d);
            if (!isSonyCameraName(name) && !flags.hasCameraTags) {
                log("忽略非相机 Sony 广播：" + name + " " + d.getAddress() + " " + hex(mfg));
                return;
            }
            ScanHit hit = new ScanHit();
            hit.device = d;
            hit.name = isSonyCameraName(name) ? name : "Sony Camera";
            hit.rssi = result.getRssi();
            hit.flags = flags;
            boolean isNew = !scanHits.containsKey(d.getAddress());
            scanHits.put(d.getAddress(), hit);
            if (isNew) {
                log("发现 Sony 设备：" + hit.name + " RSSI=" + hit.rssi + (flags.summary.isEmpty() ? "" : " [" + flags.summary + "]")
                        + " adv=" + hex(mfg));
            }
            if (flags.pairingActive) {
                chooseHit(hit, "检测到相机正处于配对模式（0x22 bit 0x40）");
                return;
            }
            if (!scanGracePosted) {
                scanGracePosted = true;
                handler.postDelayed(() -> {
                    if (!finished && !scanChosen && scanning) {
                        chooseBestCandidate("等待 3 秒未看到配对模式标志，按信号最强的 Sony 设备尝试配对");
                    }
                }, PAIRING_GRACE_MS);
            }
        }

        @Override
        public void onScanFailed(int errorCode) {
            finish(false, "", "", "BLE 扫描失败（错误码 " + errorCode + "）", -1);
        }
    };

    private void stopScan() {
        if (!scanning) return;
        scanning = false;
        try { if (scanner != null) scanner.stopScan(scanCallback); } catch (Throwable ignored) {}
    }

    private void chooseBestCandidate(String reason) {
        if (finished || scanChosen) return;
        if (scanHits.isEmpty()) {
            finish(false, "", "", "没有可用的 Sony 相机蓝牙广播：请确认相机已开启蓝牙并进入「网络 → 蓝牙 → 配对」画面", -1);
            return;
        }
        ScanHit best = null;
        for (ScanHit h : scanHits.values()) {
            if (h.flags.pairingActive) { best = h; break; }
            if (best == null || h.rssi > best.rssi) best = h;
        }
        chooseHit(best, reason);
    }

    private void chooseHit(ScanHit hit, String reason) {
        if (finished || scanChosen || hit == null) return;
        scanChosen = true;
        stopScan();
        log("选择相机：" + hit.name + " " + hit.device.getAddress() + "（" + reason + "）");
        if (!hit.flags.pairingActive) {
            log("提示：未看到配对模式标志；若接下来配对失败/无响应，请把相机停在「网络 → 蓝牙 → 配对」画面再试");
        }
        startPairing(hit);
    }

    // ====================== 配对（先 GATT 后 createBond，广播 + 轮询双确认） ======================

    private void startPairing(ScanHit hit) {
        device = hit.device;
        int bs = safeBondState(device);
        log("目标相机：" + hit.name + " " + device.getAddress() + "，当前配对状态=" + bondStateName(bs));
        if (bs == BluetoothDevice.BOND_BONDED) {
            bondConfirmed = true;
            connectWithRetry(device);
            return;
        }
        registerBondReceiver();
        // 上游顺序：先建立 GATT 连接，再发起 createBond；服务发现可先于配对完成，配对确认后再初始化
        connectGattOnce(device);
        boolean started = false;
        try { started = device.createBond(); } catch (Throwable t) { log("createBond 异常：" + t.getMessage()); }
        log("已发起蓝牙配对 createBond=" + started + "（请在相机屏幕点允许/配对，手机上点配对）");
        startBondWatch();
    }

    private void registerBondReceiver() {
        if (bondReceiver != null) return;
        try {
            bondReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (finished || intent == null) return;
                    if (!BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(intent.getAction())) return;
                    BluetoothDevice bd = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                    if (bd == null || device == null || !bd.getAddress().equals(device.getAddress())) return;
                    int st = intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE);
                    int real = safeBondState(bd);
                    if (real == BluetoothDevice.BOND_BONDING || st == BluetoothDevice.BOND_BONDING) {
                        sawBonding = true;
                        log("正在配对中（手机/相机确认）…");
                    } else if (real == BluetoothDevice.BOND_BONDED || st == BluetoothDevice.BOND_BONDED) {
                        onBondConfirmed("广播");
                    }
                }
            };
            IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
            if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(bondReceiver, f, Context.RECEIVER_EXPORTED);
            else activity.registerReceiver(bondReceiver, f);
        } catch (Throwable t) {
            bondReceiver = null;
            log("注册配对广播失败（仅用轮询）：" + t.getMessage());
        }
    }

    private void unregisterBondReceiver() {
        if (bondReceiver != null) {
            try { activity.unregisterReceiver(bondReceiver); } catch (Throwable ignored) {}
            bondReceiver = null;
        }
    }

    private void startBondWatch() {
        stopBondWatch();
        final int seq = ++bondWatchSeq;
        bondWatchRunning = true;
        final long deadline = android.os.SystemClock.elapsedRealtime() + BOND_TIMEOUT_MS;
        final Runnable[] holder = new Runnable[1];
        holder[0] = () -> {
            if (finished || seq != bondWatchSeq) return;
            if (device == null) return;
            int st = safeBondState(device);
            if (st == BluetoothDevice.BOND_BONDING) {
                if (!sawBonding) log("配对状态：BONDING（等待确认）…");
                sawBonding = true;
            }
            if (st == BluetoothDevice.BOND_BONDED) {
                onBondConfirmed("轮询");
                return;
            }
            if (sawBonding && st == BluetoothDevice.BOND_NONE) {
                finish(false, "", "", "蓝牙配对未完成（被取消或被相机拒绝）：请确认相机停在「网络 → 蓝牙 → 配对」画面，并在相机/手机上点允许", -1);
                return;
            }
            if (android.os.SystemClock.elapsedRealtime() >= deadline) {
                finish(false, "", "", "等待蓝牙配对超时：请确认相机停在「网络 → 蓝牙 → 配对」画面，或在系统蓝牙设置里先手动配对相机后重试", -1);
                return;
            }
            handler.postDelayed(holder[0], 400);
        };
        handler.postDelayed(holder[0], 400);
    }

    private void stopBondWatch() {
        bondWatchSeq++;
        bondWatchRunning = false;
    }

    private void onBondConfirmed(String source) {
        if (finished || wakeStarted) return;
        if (!bondConfirmed) {
            bondConfirmed = true;
            sawBonding = false;
            stopBondWatch();
            unregisterBondReceiver();
            log("蓝牙配对已确认（来源：" + source + "），检查 GATT 服务…");
        }
        if (gattConnected && servicesReady) {
            beginWake();
            return;
        }
        if (gattConnected) {
            if (!servicesDiscoveryStarted) discoverServicesOnce();
            else log("等待 GATT 服务发现完成…");
            return;
        }
        log("蓝牙已配对但 GATT 未连接，重新连接相机…");
        connectWithRetry(device);
    }

    // ====================== GATT 连接（最多 3 次 × 6.5 秒） ======================

    private int safeBondState(BluetoothDevice d) {
        try { return d == null ? BluetoothDevice.BOND_NONE : d.getBondState(); }
        catch (Throwable t) { return BluetoothDevice.BOND_NONE; }
    }

    private static String bondStateName(int bs) {
        if (bs == BluetoothDevice.BOND_BONDED) return "BONDED";
        if (bs == BluetoothDevice.BOND_BONDING) return "BONDING";
        return "NONE";
    }

    private void connectWithRetry(BluetoothDevice d) {
        if (finished) return;
        device = d;
        connectAttempt = 0;
        attemptConnect();
    }

    private void attemptConnect() {
        if (finished || device == null) return;
        if (connectAttempt >= MAX_CONNECT_ATTEMPTS) {
            finish(false, "", "", "连接相机蓝牙超时（已尝试 " + MAX_CONNECT_ATTEMPTS + " 次）：请确认相机蓝牙已开启、没有被其它手机连接，并靠近相机后重试", -1);
            return;
        }
        connectAttempt += 1;
        final int seq = ++connectSeq;
        log("连接相机蓝牙 GATT（第 " + connectAttempt + "/" + MAX_CONNECT_ATTEMPTS + " 次）：" + safeName(device) + " " + device.getAddress());
        connectGattOnce(device);
        handler.postDelayed(() -> {
            if (finished || seq != connectSeq || gattConnected) return;
            log("本次 GATT 连接超时（" + (CONNECT_ATTEMPT_TIMEOUT_MS / 1000) + " 秒），准备重试…");
            closeGatt();
            handler.postDelayed(() -> {
                if (!finished && seq == connectSeq) attemptConnect();
            }, 900);
        }, CONNECT_ATTEMPT_TIMEOUT_MS);
    }

    private void connectGattOnce(BluetoothDevice d) {
        try {
            closeGatt();
            gattConnected = false;
            mtuRequested = false;
            servicesDiscoveryStarted = false;
            servicesReady = false;
            wakeStarted = false;
            probeSeq++;
            probeDone = false;
            notifyQueue.clear();
            notifyBusy = false;
            notifyDone = null;
            cSsid = cPass = cOn = cStatus = cFw = cModel = null;
            cCtrl = cCtrlNotify = cWifiStatus = null;
            stage = "connect";
            gatt = d.connectGatt(activity, false, gattCallback, BluetoothDevice.TRANSPORT_LE);
            if (gatt == null) { finish(false, "", "", "无法连接相机蓝牙 GATT", -1); return; }
        } catch (SecurityException se) {
            finish(false, "", "", "缺少蓝牙连接权限：" + se.getMessage(), -1);
        } catch (Throwable t) {
            finish(false, "", "", "连接 GATT 失败：" + t.getMessage(), -1);
        }
    }

    private void closeGatt() {
        BluetoothGatt g = gatt;
        gatt = null;
        gattConnected = false;
        servicesDiscoveryStarted = false;
        servicesReady = false;
        if (g != null) {
            try { g.disconnect(); } catch (Throwable ignored) {}
            try { g.close(); } catch (Throwable ignored) {}
        }
    }

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            if (finished) return;
            if (gatt != null && g != gatt) return; // 旧连接回调
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                gattConnected = true;
                connectSeq++; // 取消连接超时定时器
                log("GATT 已连接（status=" + fmtStatus(status) + "，手机侧配对状态=" + bondStateName(safeBondState(g.getDevice())) + "）");
                stage = "discover";
                boolean mtuOk = false;
                try { mtuOk = g.requestMtu(185); } catch (Throwable t) { log("requestMtu 异常：" + t.getMessage()); }
                log("请求 MTU 185 -> " + mtuOk);
                mtuRequested = mtuOk;
                if (!mtuOk) {
                    discoverServicesOnce();
                } else {
                    handler.postDelayed(() -> {
                        if (!finished && gattConnected && !servicesDiscoveryStarted) {
                            log("MTU 回调超时（1.6 秒），直接发现服务");
                            discoverServicesOnce();
                        }
                    }, 1600);
                }
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                gattConnected = false;
                connectSeq++; // 取消本次连接超时定时器，避免和重连逻辑互相打架
                log("GATT 断开（status=" + fmtStatus(status) + "）");
                if (bondConfirmed) {
                    if (wakeStarted) {
                        finish(false, "", "", "蓝牙连接中断（status=" + fmtStatus(status) + "），请靠近相机后重试", status);
                    } else if (connectAttempt < MAX_CONNECT_ATTEMPTS && device != null) {
                        log("连接断开，重新连接相机…");
                        closeGatt();
                        handler.postDelayed(() -> { if (!finished) attemptConnect(); }, 900);
                    } else {
                        finish(false, "", "", "连接相机蓝牙失败（status=" + fmtStatus(status) + "）：请确认相机蓝牙已开启、未被其它手机占用并靠近相机", status);
                    }
                } else {
                    closeGatt();
                    log("配对过程中 GATT 连接断开，等待配对完成后再重连");
                }
            }
        }

        @Override
        public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            if (finished) return;
            log("MTU 已协商：mtu=" + mtu + " status=" + fmtStatus(status));
            discoverServicesOnce();
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            if (finished) return;
            if (gatt != null && g != gatt) return;
            if (status != BluetoothGatt.GATT_SUCCESS) {
                finish(false, "", "", "发现 GATT 服务失败（status=" + fmtStatus(status) + "）", status);
                return;
            }
            StringBuilder svcSummary = new StringBuilder();
            for (BluetoothGattService s : g.getServices()) {
                if (svcSummary.length() > 0) svcSummary.append(", ");
                svcSummary.append(s.getUuid().toString().substring(0, 8));
            }
            log("GATT 服务列表：" + svcSummary);
            BluetoothGattService svc = g.getService(SVC_CC00);
            if (svc == null) {
                finish(false, "", "", "相机没有 8000CC00 蓝牙服务（现有：" + svcSummary + "）：请确认相机蓝牙已开启，并先在相机上允许一次智能手机/PC 连接", -1);
                return;
            }
            cSsid = svc.getCharacteristic(CH_SSID);
            cPass = svc.getCharacteristic(CH_PASSWORD);
            cOn = svc.getCharacteristic(CH_WIFI_ON);
            cStatus = svc.getCharacteristic(CH_STATUS);
            cFw = svc.getCharacteristic(CH_FW);
            cModel = svc.getCharacteristic(CH_MODEL);
            cCtrlNotify = svc.getCharacteristic(CH_CTRL_NOTIFY);
            cCtrl = svc.getCharacteristic(CH_CTRL);
            cWifiStatus = svc.getCharacteristic(CH_WIFI_STATUS);
            StringBuilder charDump = new StringBuilder();
            for (BluetoothGattCharacteristic ch : svc.getCharacteristics()) {
                if (charDump.length() > 0) charDump.append(' ');
                charDump.append(shortId(ch.getUuid())).append('(').append(props(ch.getProperties())).append(')');
            }
            log("8000CC00 特征清单：" + charDump);
            log("找到 8000CC00：CC02=" + (cCtrl != null) + " CC05=" + (cWifiStatus != null)
                    + " CC06=" + (cSsid != null) + " CC07=" + (cPass != null)
                    + " CC08=" + (cOn != null) + " CC09=" + (cStatus != null));
            if (cSsid == null || cPass == null) {
                finish(false, "", "", "相机蓝牙服务缺少 SSID/密码特征（CC06/CC07），这台相机可能不支持该唤醒协议", -1);
                return;
            }
            servicesReady = true;
            int bs = safeBondState(g.getDevice());
            if (bs == BluetoothDevice.BOND_BONDED) {
                if (!bondConfirmed) onBondConfirmed("服务发现完成");
                else beginWake();
            } else {
                log("GATT 服务已就绪，等待蓝牙配对完成（请在相机屏幕点允许/配对）…");
                if (device != null && !bondWatchRunning) {
                    registerBondReceiver();
                    startBondWatch();
                }
            }
        }

        @Override
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
            if (Build.VERSION.SDK_INT >= 33) return; // 新回调处理
            handleRead(ch, ch == null ? null : ch.getValue(), status);
        }

        @Override
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value, int status) {
            handleRead(ch, value, status);
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
            if (finished) return;
            if (ch != null && CH_WIFI_ON.equals(ch.getUuid())) {
                log("写入 CC08=[01] 结果：" + fmtStatus(status));
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    String hint = status == 0x9D
                            ? "相机拒绝蓝牙唤醒（GATT 0x9D）：首次需在相机上确认一次「智能手机连接/PC 远程」，或先在相机菜单里开启一次 Wi‑Fi 传输"
                            : "写入 CC08 失败（" + fmtStatus(status) + "）";
                    finish(false, "", "", hint, status);
                    return;
                }
                schedulePoll(600);
            } else if (ch != null && CH_CTRL.equals(ch.getUuid())) {
                log("写入 CC02 结果：" + fmtStatus(status));
            }
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor descriptor, int status) {
            if (finished) return;
            notifyBusy = false;
            log("通知描述符写入：" + fmtStatus(status));
            handler.postDelayed(() -> {
                if (!finished && notifyDone != null) enableNextNotify(notifyDone);
            }, 150);
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch) {
            if (Build.VERSION.SDK_INT >= 33) return; // 新回调处理
            handleNotify(ch, ch == null ? null : ch.getValue());
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value) {
            handleNotify(ch, value);
        }
    };

    private void discoverServicesOnce() {
        if (finished || gatt == null) return;
        if (servicesDiscoveryStarted) return;
        servicesDiscoveryStarted = true;
        try {
            boolean ok = gatt.discoverServices();
            log("discoverServices -> " + ok);
            if (!ok) {
                servicesDiscoveryStarted = false;
                handler.postDelayed(() -> { if (!finished && gattConnected && !servicesDiscoveryStarted) discoverServicesOnce(); }, 700);
            }
        } catch (Throwable t) {
            servicesDiscoveryStarted = false;
            finish(false, "", "", "discoverServices 异常：" + t.getMessage(), -1);
        }
    }

    // ====================== 唤醒热点：CC08(新机型) / CC02(A7C) → CC06/CC07 ======================

    private void addNotify(List<BluetoothGattCharacteristic> out, BluetoothGattCharacteristic ch) {
        if (ch == null) return;
        int p = ch.getProperties();
        if ((p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) == 0) return;
        if (ch.getDescriptor(UUID_CCCD) == null) return;
        out.add(ch);
    }

    private void enableNextNotify(Runnable done) {
        if (finished) return;
        if (notifyQueue.isEmpty()) {
            notifyBusy = false;
            notifyDone = null;
            handler.postDelayed(() -> { if (!finished) done.run(); }, 180);
            return;
        }
        BluetoothGattCharacteristic ch = notifyQueue.remove(0);
        try {
            boolean ok;
            if (Build.VERSION.SDK_INT >= 33) {
                ok = gatt.setCharacteristicNotification(ch, true);
            } else {
                ok = gatt.setCharacteristicNotification(ch, true);
            }
            BluetoothGattDescriptor d = ch.getDescriptor(UUID_CCCD);
            if (d == null) { enableNextNotify(done); return; }
            byte[] val = ((ch.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0)
                    ? new byte[]{0x01, 0x00} : new byte[]{0x02, 0x00};
            notifyBusy = true;
            boolean wrote;
            if (Build.VERSION.SDK_INT >= 33) {
                int wr = gatt.writeDescriptor(d, val);
                wrote = wr == BluetoothGatt.GATT_SUCCESS;
                if (!wrote) log("写 " + shortId(ch.getUuid()) + " CCCD 立即返回：" + fmtStatus(wr));
            } else {
                d.setValue(val);
                wrote = gatt.writeDescriptor(d);
            }
            log("开启 " + shortId(ch.getUuid()) + " 通知：" + (ok && wrote));
            if (!wrote) {
                notifyBusy = false;
                handler.postDelayed(() -> { if (!finished) enableNextNotify(done); }, 200);
            }
        } catch (Throwable t) {
            notifyBusy = false;
            log("开启 " + shortId(ch.getUuid()) + " 通知异常：" + t.getMessage());
            handler.postDelayed(() -> { if (!finished) enableNextNotify(done); }, 200);
        }
    }

    private void beginWake() {
        if (finished || wakeStarted) return;
        wakeStarted = true;
        stage = "beforeWrite";
        deadlineMs = android.os.SystemClock.elapsedRealtime() + 26000L;
        log("开始唤醒相机热点：开启 CC05/CC02 通知…");
        handler.postDelayed(() -> {
            if (!finished) timeoutFail();
        }, 30000L);
        notifyQueue.clear();
        addNotify(notifyQueue, cWifiStatus);
        addNotify(notifyQueue, cCtrlNotify);
        addNotify(notifyQueue, cCtrl);
        notifyDone = () -> {
            if (finished) return;
            stage = "beforeWrite";
            if (cStatus != null && readable(cStatus)) {
                log("读取 CC09 状态…");
                readChar(cStatus);
            } else if (cWifiStatus != null && readable(cWifiStatus)) {
                log("读取 CC05 Wi-Fi 状态…");
                readChar(cWifiStatus);
            } else if (cOn != null) {
                writeWifiOn();
            } else {
                startCc02Probes();
            }
        };
        enableNextNotify(notifyDone);
    }

    private static boolean readable(BluetoothGattCharacteristic ch) {
        return ch != null && (ch.getProperties() & BluetoothGattCharacteristic.PROPERTY_READ) != 0;
    }

    private static String shortId(UUID u) {
        if (u == null) return "?";
        String s = u.toString().toLowerCase();
        if (s.startsWith("0000") && s.length() >= 8) return s.substring(4, 8).toUpperCase();
        return s.substring(0, Math.min(8, s.length())).toUpperCase();
    }

    private static String props(int p) {
        StringBuilder sb = new StringBuilder();
        if ((p & BluetoothGattCharacteristic.PROPERTY_READ) != 0) sb.append('R');
        if ((p & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0) sb.append('W');
        if ((p & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0) sb.append('w');
        if ((p & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0) sb.append('N');
        if ((p & BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0) sb.append('I');
        return sb.length() == 0 ? "-" : sb.toString();
    }

    private void handleRead(BluetoothGattCharacteristic ch, byte[] value, int status) {
        if (finished || ch == null) return;
        UUID id = ch.getUuid();
        lastStatus = status;
        if (CH_MODEL.equals(id)) {
            log("相机型号 CC0B=" + fmtStatus(status) + " " + (status == 0 ? parseSonyCred(value) : ""));
            stage = "readFw";
            if (cFw != null) readChar(cFw); else beginWake();
        } else if (CH_FW.equals(id)) {
            log("固件版本 CC0A=" + fmtStatus(status) + " " + (status == 0 ? parseSonyCred(value) : ""));
            beginWake();
        } else if (CH_STATUS.equals(id)) {
            if (status == 0 && value != null) {
                Integer st = extractCc09WifiStatus(value);
                if (st != null) wifiState = st;
                log("CC09 状态=" + fmtStatus(status) + " wifi=" + (st == null ? "?" : st) + " raw=" + hex(value));
            } else {
                log("CC09 读取失败=" + fmtStatus(status));
            }
            if ("beforeWrite".equals(stage)) {
                if (wifiState == 2) {
                    log("相机热点已是启动状态（wifi=2），跳过 CC08 写入");
                    probeDone = true;
                    stage = "pollStatus";
                    schedulePoll(300);
                } else {
                    writeWifiOn();
                }
            } else if ("pollStatus".equals(stage)) {
                readChar(cSsid);
            } else {
                schedulePoll(700);
            }
        } else if (CH_WIFI_STATUS.equals(id)) {
            Integer st = null;
            if (status == 0 && value != null) {
                st = extractCc09WifiStatus(value);
                if (st != null) wifiState = st;
            }
            log("CC05 状态=" + fmtStatus(status) + " wifi=" + (st == null ? "?" : st) + " raw=" + hex(value));
            if ("beforeWrite".equals(stage)) {
                if (wifiState == 2) {
                    log("相机热点已是启动状态（CC05 wifi=2），跳过唤醒写入");
                    probeDone = true;
                    stage = "pollStatus";
                    schedulePoll(250);
                } else if (cOn != null) {
                    writeWifiOn();
                } else {
                    startCc02Probes();
                }
            } else if (wifiState == 2 || "pollStatus".equals(stage)) {
                if (wifiState == 2) probeDone = true;
                readChar(cSsid);
            } else if ("probeCheck".equals(stage) || "probe".equals(stage)) {
                if (wifiState == 2) {
                    probeDone = true;
                    stage = "pollStatus";
                    readChar(cSsid);
                }
            }
        } else if (CH_SSID.equals(id)) {
            if (status == 0 && value != null) lastSsid = parseSonyCred(value);
            log("读取 CC06 SSID=" + fmtStatus(status) + " → " + (lastSsid.isEmpty() ? "(空)" : lastSsid));
            if ("beforeWrite".equals(stage)) { writeWifiOn(); return; }
            if (lastSsid.isEmpty()) {
                if ("probeCheck".equals(stage) || "probe".equals(stage)) return; // 由 writeProbe 定时器推进下一组候选
                schedulePoll(800);
            } else {
                probeDone = true;
                readChar(cPass);
            }
        } else if (CH_PASSWORD.equals(id)) {
            if (status == 0 && value != null) lastPwd = parseSonyCred(value);
            log("读取 CC07 密码=" + fmtStatus(status) + " 长度=" + lastPwd.length());
            if (!lastSsid.isEmpty() && !lastPwd.isEmpty()) {
                finish(true, lastSsid, lastPwd, "已通过蓝牙唤醒相机热点", wifiState);
            } else {
                schedulePoll(800);
            }
        }
    }

    private void handleNotify(BluetoothGattCharacteristic ch, byte[] value) {
        if (finished || ch == null) return;
        UUID id = ch.getUuid();
        log("通知 " + shortId(id) + " = " + hex(value));
        if (CH_WIFI_STATUS.equals(id) && value != null) {
            Integer st = extractCc09WifiStatus(value);
            if (st != null) wifiState = st;
            log("CC05 通知 wifi=" + (st == null ? "?" : st));
            if (wifiState == 2) {
                probeDone = true;
                stage = "pollStatus";
                handler.postDelayed(() -> { if (!finished) readChar(cSsid); }, 300);
            }
        }
    }

    private void startCc02Probes() {
        if (finished || probeDone) return;
        if (cCtrl == null) {
            finish(false, "", "", "相机既没有 CC08 也没有 CC02 控制特征，无法通过蓝牙拉起热点（日志已列出 8000CC00 特征）", -1);
            return;
        }
        int p = cCtrl.getProperties();
        if ((p & (BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) == 0) {
            finish(false, "", "", "CC02 控制特征不可写（属性=" + props(p) + "），无法通过蓝牙拉起热点", -1);
            return;
        }
        log("相机没有 CC08/CC09：改用 CC02 控制特征尝试请求 BLE→Wi-Fi 交接（" + CC02_PROBES.length + " 组候选命令）");
        writeProbe(0);
    }

    private void writeProbe(int idx) {
        if (finished || probeDone) return;
        if (gatt == null || cCtrl == null) return;
        if (idx >= CC02_PROBES.length) {
            probeDone = true;
            finish(false, "", "", "A7C 的 CC02 候选命令均未让相机返回热点（SSID 仍为空）。"
                    + "请确认相机「网络 → 使用智能手机控制」为开，且相机未被 Imaging Edge 占用蓝牙；把本次日志发给开发者继续适配 CC02", lastStatus);
            return;
        }
        byte[] val = CC02_PROBES[idx];
        final int seq = ++probeSeq;
        stage = "probe";
        log("写入 CC02 探测 #" + (idx + 1) + "/" + CC02_PROBES.length + " = " + hex(val));
        try {
            boolean ok;
            if (Build.VERSION.SDK_INT >= 33) {
                int wr = gatt.writeCharacteristic(cCtrl, val, writeType(cCtrl));
                ok = wr == BluetoothGatt.GATT_SUCCESS;
                if (!ok) log("写入 CC02 立即返回：" + fmtStatus(wr));
            } else {
                cCtrl.setWriteType(writeType(cCtrl));
                cCtrl.setValue(val);
                ok = gatt.writeCharacteristic(cCtrl);
            }
            if (!ok) {
                handler.postDelayed(() -> { if (!finished && seq == probeSeq) writeProbe(idx + 1); }, 600);
                return;
            }
        } catch (Throwable t) {
            log("写入 CC02 异常：" + t.getMessage());
            finish(false, "", "", "写入 CC02 异常：" + t.getMessage(), -1);
            return;
        }
        handler.postDelayed(() -> {
            if (finished || seq != probeSeq || probeDone) return;
            stage = "probeCheck";
            pollCount++;
            readChar(cSsid);
            handler.postDelayed(() -> {
                if (finished || seq != probeSeq || probeDone || !lastSsid.isEmpty()) return;
                if ("probeCheck".equals(stage)) writeProbe(idx + 1);
            }, 1200);
        }, 1300);
    }

    private void writeWifiOn() {
        if (finished) return;
        if (cOn == null) { log("缺少 CC08，改用 CC02 控制特征"); startCc02Probes(); return; }
        if (deadlineMs == 0) deadlineMs = android.os.SystemClock.elapsedRealtime() + 20000L;
        if (android.os.SystemClock.elapsedRealtime() >= deadlineMs) { timeoutFail(); return; }
        log("写入 CC08=[01] 拉起相机 Wi‑Fi 热点…");
        byte[] val = new byte[]{0x01};
        try {
            int wr;
            if (Build.VERSION.SDK_INT >= 33) {
                wr = gatt.writeCharacteristic(cOn, val, writeType(cOn));
                if (wr != BluetoothGatt.GATT_SUCCESS) {
                    log("写入 CC08 立即返回：" + fmtStatus(wr));
                    String hint = wr == 0x9D
                            ? "相机拒绝蓝牙唤醒（GATT 0x9D）：首次需在相机上确认一次「智能手机连接/PC 远程」，或先在相机菜单里开启一次 Wi‑Fi 传输"
                            : "写入 CC08 失败（" + fmtStatus(wr) + "）";
                    finish(false, "", "", hint, wr);
                }
            } else {
                cOn.setWriteType(writeType(cOn));
                cOn.setValue(val);
                boolean ok = gatt.writeCharacteristic(cOn);
                if (!ok) finish(false, "", "", "写入 CC08 失败（GATT 无响应）", -1);
            }
        } catch (Throwable t) {
            finish(false, "", "", "写入 CC08 异常：" + t.getMessage(), -1);
        }
    }

    private static int writeType(BluetoothGattCharacteristic ch) {
        int props = ch.getProperties();
        if ((props & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0) return BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
        return BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
    }

    private void schedulePoll(long delayMs) {
        if (finished) return;
        if (deadlineMs == 0) deadlineMs = android.os.SystemClock.elapsedRealtime() + 20000L;
        if (android.os.SystemClock.elapsedRealtime() >= deadlineMs) { timeoutFail(); return; }
        handler.postDelayed(() -> {
            if (finished) return;
            if (android.os.SystemClock.elapsedRealtime() >= deadlineMs) { timeoutFail(); return; }
            pollCount += 1;
            if (pollCount > 45) { timeoutFail(); return; }
            stage = "pollStatus";
            if (cStatus != null) readChar(cStatus);
            else if (cWifiStatus != null) readChar(cWifiStatus);
            else readChar(cSsid);
        }, Math.max(100L, delayMs));
    }

    private void timeoutFail() {
        String extra = lastSsid.isEmpty()
                ? "SSID 仍为空"
                : "已读到 SSID=" + lastSsid + "，密码长度=" + lastPwd.length();
        String hint = cOn == null
                ? " A7C 没有 CC08：已尝试写 CC02 候选命令；请确认相机「网络 → 使用智能手机控制」为开、相机未被 Imaging Edge 占用蓝牙，并把日志发给开发者继续适配 CC02。"
                : " 若刚第一次使用，请在相机上允许智能手机连接后再试。";
        finish(false, "", "", "等待相机热点超时（" + extra + "，最后 GATT 状态 " + fmtStatus(lastStatus) + "）。" + hint, lastStatus);
    }

    private void readChar(BluetoothGattCharacteristic ch) {
        if (finished || gatt == null || ch == null) return;
        try {
            boolean ok = gatt.readCharacteristic(ch);
            if (!ok) {
                final String tag = ch.getUuid().toString().substring(4, 8);
                log("发起读取 " + tag + " 失败（GATT 正忙），稍后重试");
                if ("pollStatus".equals(stage)) schedulePoll(900);
                else if ("beforeWrite".equals(stage)) handler.postDelayed(() -> { if (!finished) writeWifiOn(); }, 300);
                else handler.postDelayed(() -> { if (!finished && !wakeStarted) beginWake(); }, 300);
            }
        } catch (Throwable t) {
            log("读取特征异常：" + t.getMessage());
            schedulePoll(900);
        }
    }

    // ====================== Sony 广播/8000CC00 数据解析 ======================

    private static AdvFlags parseSonyAdv(byte[] mfg) {
        AdvFlags f = new AdvFlags();
        if (mfg == null || mfg.length < 6) return f;
        int i = 6;
        while (i + 2 < mfg.length) {
            int tag = mfg[i] & 0xff;
            int next = mfg[i + 1] & 0xff;
            int valueByte;
            int step;
            if (next == 0x00) {
                valueByte = mfg[i + 2] & 0xff;
                step = 3;
            } else if (i + 2 + next <= mfg.length) {
                valueByte = mfg[i + 2] & 0xff;
                step = 2 + next;
            } else {
                break;
            }
            if (tag == 0x21) {
                f.hasCameraTags = true;
                f.cameraOn = (valueByte & 0x40) != 0;
                f.wifiSupported = (valueByte & 0x20) != 0;
                f.wifiEnabled = (valueByte & 0x10) != 0;
            } else if (tag == 0x22) {
                f.hasCameraTags = true;
                f.pairingActive = (valueByte & 0x40) != 0;
            }
            i += step;
        }
        List<String> parts = new ArrayList<>();
        if (f.pairingActive) parts.add("配对模式");
        if (f.cameraOn) parts.add("相机开机");
        if (f.wifiEnabled) parts.add("Wi-Fi 已开");
        else if (f.wifiSupported) parts.add("Wi-Fi 可唤醒");
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (sb.length() > 0) sb.append("·");
            sb.append(p);
        }
        f.summary = sb.toString();
        return f;
    }

    static String parseSonyCred(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return "";
        int off = 0;
        if (bytes.length > 3) {
            int b0 = bytes[0] & 0xff;
            int b1 = bytes[1] & 0xff;
            if (b0 < 0x20 || b1 < 0x20) off = 3;
        }
        int end = bytes.length;
        for (int i = off; i < bytes.length; i++) {
            if (bytes[i] == 0) { end = i; break; }
        }
        if (end <= off) return "";
        return new String(bytes, off, end - off, StandardCharsets.UTF_8).trim();
    }

    static Integer extractCc09WifiStatus(byte[] bytes) {
        if (bytes == null || bytes.length < 4) return null;
        int i = 0;
        int b0 = bytes[0] & 0xff;
        if (b0 == bytes.length || b0 == bytes.length - 1) i = 1;
        while (i + 3 < bytes.length) {
            int tag = ((bytes[i] & 0xff) << 8) | (bytes[i + 1] & 0xff);
            int len = bytes[i + 2] & 0xff;
            if (len >= 1 && len <= 4 && i + 3 + len <= bytes.length) {
                if (tag == 0x0001) return bytes[i + 3] & 0xff;
                i += 3 + len;
            } else {
                break;
            }
        }
        return null;
    }

    private static String hex(byte[] b) {
        if (b == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < Math.min(b.length, 24); i++) {
            if (i > 0) sb.append(' ');
            sb.append(String.format("%02X", b[i] & 0xff));
        }
        if (b.length > 24) sb.append(" …");
        return sb.toString();
    }

    private static String fmtStatus(int s) {
        return s < 0 ? "超时/未知" : String.format("0x%02X(%d)", s, s);
    }

    private void finish(boolean ok, String ssid, String password, String message, int code) {
        if (finished) return;
        finished = true;
        log((ok ? "蓝牙唤醒成功：" : "蓝牙唤醒失败：") + message);
        stopScan();
        stopBondWatch();
        unregisterBondReceiver();
        handler.removeCallbacksAndMessages(null);
        closeGatt();
        try {
            listener.onResult(ok, ssid == null ? "" : ssid, password == null ? "" : password, message == null ? "" : message, code);
        } catch (Throwable ignored) {}
    }
}