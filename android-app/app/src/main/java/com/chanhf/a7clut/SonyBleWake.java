package com.chanhf.a7clut;

import android.app.Activity;
import android.content.Context;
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
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * 索尼相机蓝牙（BLE）唤醒相机 Wi-Fi 热点。
 *
 * 流程：
 *   1. 扫描 Sony 厂商广播（0x012D），选择相机并连接 GATT（无需强制配对）；
 *   2. 找到 8000CC00 服务，依次打开 CC05 / CC01 / CC02 的 CCCD 通知；
 *      - 对 A7C（无 CC08）：CC01/CC02 的 CCCD 订阅会触发机身「导图与LUT」模组的 PHONELINK，
 *        由模组在相机侧打开「发送到智能手机」视图并拉起相机热点；
 *      - 对带 CC08 的机型：额外写 CC08=01 拉起热点；
 *   3. 轮询读取 CC06（SSID）/ CC07（密码），拿到后通过 onResult 交给 JS 连接热点。
 */
public class SonyBleWake {
    public interface Listener {
        void onLog(String msg);
        void onResult(boolean ok, String ssid, String password, String message, int code);
    }

    private static final String TAG = "A7CLutBle";
    private static final int SONY_COMPANY_ID = 0x012D;

    private static final long SCAN_TIMEOUT_MS = 20000;
    private static final long CONNECT_ATTEMPT_TIMEOUT_MS = 6500;
    private static final long WAKE_TIMEOUT_MS = 34000;
    private static final long POLL_INTERVAL_MS = 900;
    private static final int MAX_CONNECT_ATTEMPTS = 3;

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

    private static class ScanHit {
        BluetoothDevice device;
        String name;
        int rssi;
        boolean pairingActive;
    }

    private final Activity activity;
    private final Listener listener;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private boolean scanning;
    private boolean scanned;
    private boolean finished;
    private boolean wakeStarted;
    private boolean gattConnected;
    private boolean servicesDiscoveryStarted;
    private boolean servicesReady;

    private BluetoothDevice device;
    private BluetoothGatt gatt;
    private int connectAttempt;
    private int connectSeq;

    private BluetoothGattCharacteristic cCtrlNotify;
    private BluetoothGattCharacteristic cCtrl;
    private BluetoothGattCharacteristic cWifiStatus;
    private BluetoothGattCharacteristic cSsid;
    private BluetoothGattCharacteristic cPass;
    private BluetoothGattCharacteristic cOn;
    private BluetoothGattCharacteristic cStatus;
    private BluetoothGattCharacteristic cFw;
    private BluetoothGattCharacteristic cModel;

    private final List<BluetoothGattCharacteristic> notifyQueue = new ArrayList<>();
    private boolean notifyBusy;
    private int notifySeq;
    private int pollSeq;
    private boolean pollReading;
    private long wakeDeadlineMs;
    private int wifiState = -1;
    private int lastStatus = -1;
    private String lastSsid = "";
    private String lastPwd = "";
    private String noticedSsid = "";
    private boolean noticedPwd = false;
    private boolean wifiReadyLogged = false;
    private final Map<String, ScanHit> scanHits = new LinkedHashMap<>();
    private boolean scanChosen;
    private boolean scanGracePosted;
    private int scanSeq;

    private final Runnable scanTimeoutTask = new Runnable() {
        @Override public void run() {
            if (finished) return;
            if (!scanHits.isEmpty()) chooseBestHit("扫描超时，按信号选择已发现的相机");
            else finish(false, "", "", "20 秒内没有发现 Sony 相机蓝牙广播：请确认相机蓝牙已开启，并进入「网络 → 蓝牙 → 配对」画面后重试", -1);
        }
    };

    private final Runnable pollTask = new Runnable() {
        @Override public void run() {
            if (!finished) pollCredentials();
        }
    };

    private final Runnable scanGraceTask = new Runnable() {
        @Override public void run() {
            if (!finished && !scanChosen && !scanHits.isEmpty()) chooseBestHit("已收到 Sony 相机广播");
        }
    };

    private final ScanCallback scanCallback = new ScanCallback() {
        @Override public void onScanResult(int callbackType, ScanResult result) {
            handleScanResult(result);
        }

        @Override public void onBatchScanResults(List<ScanResult> results) {
            if (results == null) return;
            for (ScanResult r : results) handleScanResult(r);
        }

        @Override public void onScanFailed(int errorCode) {
            finish(false, "", "", "BLE 扫描失败（错误码 " + errorCode + "）：请确认系统蓝牙与定位已开启，并授予「附近设备」权限", -1);
        }
    };

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            if (finished) return;
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                gattConnected = true;
                lastStatus = status;
                log("GATT 已连接（状态 " + fmtStatus(status) + "），请求 MTU 185 并发现服务…");
                try { g.requestMtu(185); } catch (Throwable ignored) {}
                handler.postDelayed(new Runnable() {
                    @Override public void run() { discoverServicesOnce(); }
                }, 650);
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                gattConnected = false;
                log("GATT 连接断开（状态 " + fmtStatus(status) + "）");
                if (!finished) {
                    closeGatt();
                    if (connectAttempt < MAX_CONNECT_ATTEMPTS) {
                        handler.postDelayed(new Runnable() {
                            @Override public void run() { attemptConnect(); }
                        }, 700);
                    } else {
                        finish(false, "", "", "蓝牙连接已断开，且重试次数已用完。请靠近相机后重试", status);
                    }
                }
            }
        }

        @Override public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            log("MTU=" + mtu + "（" + fmtStatus(status) + "）");
            discoverServicesOnce();
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            servicesDiscoveryStarted = false;
            lastStatus = status;
            if (status != BluetoothGatt.GATT_SUCCESS) {
                finish(false, "", "", "发现 GATT 服务失败（" + fmtStatus(status) + "）", status);
                return;
            }
            servicesReady = true;
            pickCharacteristics(g);
        }

        @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
            handleCharacteristicRead(ch, status == BluetoothGatt.GATT_SUCCESS ? ch.getValue() : null, status);
        }

        @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value, int status) {
            handleCharacteristicRead(ch, value, status);
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch) {
            handleCharacteristicNotify(ch, ch == null ? null : ch.getValue());
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value) {
            handleCharacteristicNotify(ch, value);
        }

        @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
            lastStatus = status;
            if (ch == null) return;
            if (status != BluetoothGatt.GATT_SUCCESS) {
                log("写入 " + shortId(ch.getUuid()) + " 失败：" + fmtStatus(status));
                if (ch == cOn) {
                    finish(false, "", "", "写入 CC08 失败（" + fmtStatus(status) + "）" + (status == 157 ? "：相机拒绝蓝牙唤醒，首次需在相机上确认一次「智能手机连接」" : ""), status);
                }
            } else {
                log("写入 " + shortId(ch.getUuid()) + " 成功");
            }
        }

        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor descriptor, int status) {
            notifyBusy = false;
            lastStatus = status;
            if (status != BluetoothGatt.GATT_SUCCESS) {
                log("写 CCCD 返回 " + fmtStatus(status) + "（继续尝试后续特征）");
            } else {
                logQuiet("写 CCCD 成功");
            }
            final int seq = ++notifySeq;
            handler.postDelayed(new Runnable() {
                @Override public void run() {
                    if (!finished && seq == notifySeq) enableNextNotify();
                }
            }, 180);
        }
    };

    public SonyBleWake(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    public void start() {
        if (finished) return;
        try {
            BluetoothManager bm = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
            adapter = bm == null ? null : bm.getAdapter();
        } catch (Throwable t) {
            finish(false, "", "", "缺少蓝牙权限或读取蓝牙失败：" + t.getMessage(), -1);
            return;
        }
        if (adapter == null) {
            finish(false, "", "", "本机没有蓝牙适配器", -1);
            return;
        }
        try {
            if (!adapter.isEnabled()) {
                finish(false, "", "", "蓝牙未开启，请先在系统里打开蓝牙", -1);
                return;
            }
        } catch (Throwable t) {
            finish(false, "", "", "蓝牙启动失败：" + t.getMessage(), -1);
            return;
        }
        log("蓝牙已开启；相机请开启蓝牙并进入「菜单 → 网络 → 蓝牙 → 配对」画面");
        BluetoothDevice bonded = findBondedCamera();
        if (bonded != null) {
            log("发现已配对的相机：" + safeName(bonded) + " " + bonded.getAddress() + "，直接连接 GATT");
            connectWithRetry(bonded);
        } else {
            startScan();
        }
    }

    public void cancel() {
        if (!finished) finish(false, "", "", "已取消蓝牙唤醒", -1);
    }

    private void startScan() {
        if (finished) return;
        scanned = true;
        scanHits.clear();
        scanChosen = false;
        scanGracePosted = false;
        log("开始扫描 Sony 相机蓝牙广播（厂商 ID 0x012D），请保持相机亮屏…");
        try {
            scanner = adapter.getBluetoothLeScanner();
            if (scanner == null) {
                finish(false, "", "", "无法启动 BLE 扫描（扫描器为空）", -1);
                return;
            }
            ScanFilter filter = new ScanFilter.Builder()
                    .setManufacturerData(SONY_COMPANY_ID, new byte[0])
                    .build();
            ScanSettings settings = new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build();
            scanning = true;
            final int seq = ++scanSeq;
            scanner.startScan(Collections.singletonList(filter), settings, scanCallback);
            handler.postDelayed(scanTimeoutTask, SCAN_TIMEOUT_MS);
            log("正在搜索相机蓝牙信号…");
        } catch (SecurityException e) {
            finish(false, "", "", "缺少蓝牙扫描权限：" + e.getMessage(), -1);
        } catch (Throwable t) {
            finish(false, "", "", "启动 BLE 扫描失败：" + t.getMessage(), -1);
        }
    }

    private void handleScanResult(ScanResult result) {
        if (finished || scanChosen || result == null || result.getDevice() == null) return;
        BluetoothDevice dev = result.getDevice();
        String addr = dev.getAddress();
        String name = safeName(dev);
        ScanRecord rec = result.getScanRecord();
        if (rec != null) {
            String dn = rec.getDeviceName();
            if (dn != null && !dn.trim().isEmpty()) name = dn;
            byte[] mfd = rec.getManufacturerSpecificData(SONY_COMPANY_ID);
            boolean pairing = parseSonyPairingActive(mfd);
            ScanHit hit = scanHits.get(addr);
            if (hit == null) {
                hit = new ScanHit();
                hit.device = dev;
                scanHits.put(addr, hit);
                log("发现 Sony 广播：" + name + " " + addr + " RSSI=" + result.getRssi() + (pairing ? "（配对模式）" : ""));
            }
            hit.name = name;
            hit.rssi = result.getRssi();
            hit.pairingActive = pairing;
            if (pairing) {
                chooseHit(hit, "广播显示处于配对模式");
                return;
            }
        } else {
            ScanHit hit = scanHits.get(addr);
            if (hit == null) {
                hit = new ScanHit();
                hit.device = dev;
                hit.name = name;
                hit.rssi = result.getRssi();
                scanHits.put(addr, hit);
                log("发现蓝牙设备：" + name + " " + addr + " RSSI=" + result.getRssi());
            } else {
                hit.rssi = result.getRssi();
            }
        }
        if (!scanGracePosted) {
            scanGracePosted = true;
            handler.postDelayed(scanGraceTask, 900);
        }
    }

    private void chooseBestHit(String reason) {
        if (finished || scanChosen || scanHits.isEmpty()) return;
        ScanHit best = null;
        for (ScanHit h : scanHits.values()) {
            if (best == null || (h.pairingActive && !best.pairingActive) || (h.pairingActive == best.pairingActive && h.rssi > best.rssi)) {
                best = h;
            }
        }
        if (best != null) chooseHit(best, reason);
    }

    private void chooseHit(ScanHit hit, String reason) {
        if (finished || scanChosen || hit == null) return;
        scanChosen = true;
        stopScan();
        log("选择相机：" + hit.name + " " + hit.device.getAddress() + "（" + reason + "）");
        connectWithRetry(hit.device);
    }

    private void stopScan() {
        if (!scanning) return;
        scanning = false;
        handler.removeCallbacks(scanTimeoutTask);
        handler.removeCallbacks(scanGraceTask);
        try { if (scanner != null) scanner.stopScan(scanCallback); } catch (Throwable ignored) {}
    }

    private BluetoothDevice findBondedCamera() {
        try {
            java.util.Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded == null) return null;
            for (BluetoothDevice d : bonded) {
                String n = safeName(d);
                if (isSonyCameraName(n)) {
                    log("匹配到已配对设备：" + n);
                    return d;
                }
            }
        } catch (Throwable t) {
            log("读取已配对设备失败：" + t.getMessage());
        }
        return null;
    }

    private void connectWithRetry(BluetoothDevice dev) {
        if (finished || dev == null) return;
        device = dev;
        connectAttempt = 0;
        attemptConnect();
    }

    private void attemptConnect() {
        if (finished || device == null) return;
        if (connectAttempt >= MAX_CONNECT_ATTEMPTS) {
            if (!scanned) {
                log("已配对设备连接失败，改为扫描广播…");
                connectAttempt = 0;
                startScan();
            } else {
                finish(false, "", "", "连接相机蓝牙超时（已尝试 " + MAX_CONNECT_ATTEMPTS + " 次）：请确认相机蓝牙已开启、没有被其它手机占用，并靠近相机后重试", -1);
            }
            return;
        }
        connectAttempt += 1;
        final int seq = ++connectSeq;
        log("连接相机蓝牙 GATT（第 " + connectAttempt + "/" + MAX_CONNECT_ATTEMPTS + " 次）：" + safeName(device) + " " + device.getAddress());
        resetGattState();
        try {
            gatt = device.connectGatt(activity, false, gattCallback, BluetoothDevice.TRANSPORT_LE);
        } catch (SecurityException e) {
            finish(false, "", "", "缺少蓝牙连接权限：" + e.getMessage(), -1);
            return;
        } catch (Throwable t) {
            finish(false, "", "", "连接 GATT 失败：" + t.getMessage(), -1);
            return;
        }
        if (gatt == null) {
            finish(false, "", "", "无法连接相机蓝牙 GATT", -1);
            return;
        }
        handler.postDelayed(new Runnable() {
            @Override public void run() {
                if (!finished && seq == connectSeq && !gattConnected) {
                    log("本次 GATT 连接超时（" + CONNECT_ATTEMPT_TIMEOUT_MS + "ms），准备重试…");
                    closeGatt();
                    handler.postDelayed(new Runnable() {
                        @Override public void run() { attemptConnect(); }
                    }, 500);
                }
            }
        }, CONNECT_ATTEMPT_TIMEOUT_MS);
    }

    private void resetGattState() {
        gattConnected = false;
        servicesDiscoveryStarted = false;
        servicesReady = false;
        wakeStarted = false;
        notifyQueue.clear();
        notifyBusy = false;
        notifySeq += 1;
        pollSeq += 1;
        pollReading = false;
        handler.removeCallbacks(pollTask);
        cCtrlNotify = null;
        cCtrl = null;
        cWifiStatus = null;
        cSsid = null;
        cPass = null;
        cOn = null;
        cStatus = null;
        cFw = null;
        cModel = null;
        wifiState = -1;
        lastStatus = -1;
        lastSsid = "";
        lastPwd = "";
        noticedSsid = "";
        noticedPwd = false;
        wifiReadyLogged = false;
    }

    private void closeGatt() {
        gattConnected = false;
        servicesDiscoveryStarted = false;
        servicesReady = false;
        BluetoothGatt g = gatt;
        gatt = null;
        if (g != null) {
            try { g.disconnect(); } catch (Throwable ignored) {}
            try { g.close(); } catch (Throwable ignored) {}
        }
    }

    private void discoverServicesOnce() {
        if (finished || gatt == null || gattConnected == false) return;
        if (servicesDiscoveryStarted || servicesReady) return;
        servicesDiscoveryStarted = true;
        try {
            boolean ok = gatt.discoverServices();
            log("discoverServices -> " + ok);
            if (!ok) {
                servicesDiscoveryStarted = false;
                handler.postDelayed(new Runnable() {
                    @Override public void run() { discoverServicesOnce(); }
                }, 700);
            }
        } catch (Throwable t) {
            servicesDiscoveryStarted = false;
            finish(false, "", "", "discoverServices 异常：" + t.getMessage(), -1);
        }
    }

    private void pickCharacteristics(BluetoothGatt g) {
        BluetoothGattService svc = null;
        try { svc = g.getService(SVC_CC00); } catch (Throwable ignored) {}
        if (svc == null) {
            finish(false, "", "", "相机没有暴露索尼 BLE 服务 8000CC00，无法通过蓝牙唤醒热点", -1);
            return;
        }
        for (BluetoothGattCharacteristic ch : svc.getCharacteristics()) {
            UUID u = ch.getUuid();
            log("GATT 特征 " + shortId(u) + " props=" + props(ch.getProperties()));
            if (CH_CTRL_NOTIFY.equals(u)) cCtrlNotify = ch;
            else if (CH_CTRL.equals(u)) cCtrl = ch;
            else if (CH_WIFI_STATUS.equals(u)) cWifiStatus = ch;
            else if (CH_SSID.equals(u)) cSsid = ch;
            else if (CH_PASSWORD.equals(u)) cPass = ch;
            else if (CH_WIFI_ON.equals(u)) cOn = ch;
            else if (CH_STATUS.equals(u)) cStatus = ch;
            else if (CH_FW.equals(u)) cFw = ch;
            else if (CH_MODEL.equals(u)) cModel = ch;
        }
        beginWake();
    }

    private void beginWake() {
        if (finished || wakeStarted) return;
        wakeStarted = true;
        wakeDeadlineMs = SystemClock.elapsedRealtime() + WAKE_TIMEOUT_MS;
        log("开启 CC05/CC01/CC02 通知（会触发机身 PHONELINK 蓝牙唤醒）…");
        notifyQueue.clear();
        addNotify(notifyQueue, cWifiStatus);
        addNotify(notifyQueue, cCtrlNotify);
        addNotify(notifyQueue, cCtrl);
        enableNextNotify();
    }

    private static void addNotify(List<BluetoothGattCharacteristic> queue, BluetoothGattCharacteristic ch) {
        if (ch == null) return;
        int p = ch.getProperties();
        if ((p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) == 0) return;
        if (ch.getDescriptor(UUID_CCCD) == null) return;
        queue.add(ch);
    }

    private void enableNextNotify() {
        if (finished || gatt == null) return;
        if (notifyBusy) return;
        if (notifyQueue.isEmpty()) {
            onNotificationsReady();
            return;
        }
        final BluetoothGattCharacteristic ch = notifyQueue.remove(0);
        try {
            boolean ok = gatt.setCharacteristicNotification(ch, true);
            BluetoothGattDescriptor cccd = ch.getDescriptor(UUID_CCCD);
            if (cccd == null) return;
            byte[] val = new byte[]{(byte) ((ch.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 ? 1 : 2), 0};
            cccd.setValue(val);
            notifyBusy = true;
            boolean wr = gatt.writeDescriptor(cccd);
            log("开启 " + shortId(ch.getUuid()) + " 通知：" + (ok && wr ? "已发起 CCCD 写入" : "失败，稍后重试"));
            if (!wr) {
                notifyBusy = false;
                final int seq = ++notifySeq;
                handler.postDelayed(new Runnable() {
                    @Override public void run() {
                        if (!finished && seq == notifySeq) enableNextNotify();
                    }
                }, 300);
                return;
            }
            final int seq = notifySeq;
            handler.postDelayed(new Runnable() {
                @Override public void run() {
                    if (!finished && notifyBusy && seq == notifySeq) {
                        log("等待 CCCD 回调超时，继续下一个特征");
                        notifyBusy = false;
                        enableNextNotify();
                    }
                }
            }, 1600);
        } catch (Throwable t) {
            notifyBusy = false;
            log("开启 " + shortId(ch.getUuid()) + " 通知异常：" + t.getMessage());
            handler.postDelayed(new Runnable() {
                @Override public void run() { if (!finished) enableNextNotify(); }
            }, 250);
        }
    }

    private void onNotificationsReady() {
        if (finished) return;
        logQuiet("通知订阅完成（CC05=" + (cWifiStatus != null ? "有" : "无") + "，CC01=" + (cCtrlNotify != null ? "有" : "无") + "，CC02=" + (cCtrl != null ? "有" : "无") + "）");
        if (cOn != null) {
            log("已连接相机蓝牙，正在启动相机热点…");
            writeCharacteristic(cOn, new byte[]{1});
        } else {
            log("已连接相机蓝牙，等待相机打开传输界面并自动切换 Wi-Fi…");
        }
        schedulePoll(600);
    }

    private void writeCharacteristic(BluetoothGattCharacteristic ch, byte[] value) {
        if (finished || gatt == null || ch == null) return;
        try {
            int wt = (ch.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0
                    ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
            ch.setWriteType(wt);
            ch.setValue(value);
            boolean ok = gatt.writeCharacteristic(ch);
            log("写 " + shortId(ch.getUuid()) + " = " + hex(value) + " -> " + ok);
        } catch (Throwable t) {
            log("写 " + shortId(ch.getUuid()) + " 异常：" + t.getMessage());
        }
    }

    private boolean isReadable(BluetoothGattCharacteristic ch) {
        return ch != null && (ch.getProperties() & BluetoothGattCharacteristic.PROPERTY_READ) != 0;
    }

    private void schedulePoll(long delayMs) {
        if (finished) return;
        handler.removeCallbacks(pollTask);
        handler.postDelayed(pollTask, Math.max(100, delayMs));
    }

    private void pollCredentials() {
        if (finished || gatt == null) return;
        if (SystemClock.elapsedRealtime() > wakeDeadlineMs) {
            timeoutFail();
            return;
        }
        if (pollReading) return;
        if (cSsid == null && cPass == null) {
            finish(false, "", "", "相机没有提供 CC06/CC07 热点凭据特征，无法读取热点名称和密码", lastStatus);
            return;
        }
        BluetoothGattCharacteristic target = null;
        if (cSsid != null && isReadable(cSsid)) target = cSsid;
        else if (cPass != null && isReadable(cPass)) target = cPass;
        if (target == null) {
            finish(false, "", "", "相机 CC06/CC07 不可读，无法读取热点凭据", lastStatus);
            return;
        }
        try {
            pollReading = true;
            boolean ok = gatt.readCharacteristic(target);
            if (!ok) {
                pollReading = false;
                schedulePoll(1100);
            }
        } catch (Throwable t) {
            pollReading = false;
            schedulePoll(1100);
        }
    }

    private void handleCharacteristicRead(BluetoothGattCharacteristic ch, byte[] value, int status) {
        if (finished || ch == null) return;
        UUID u = ch.getUuid();
        lastStatus = status;
        if (status != BluetoothGatt.GATT_SUCCESS) {
            logQuiet("读取 " + shortId(u) + " 失败：" + fmtStatus(status));
            pollReading = false;
            schedulePoll(900);
            return;
        }
        if (CH_SSID.equals(u)) {
            lastSsid = parseSonyCred(value);
            if (lastSsid.isEmpty()) {
                logQuiet("读取 CC06 SSID=(空)");
                pollReading = false;
                schedulePoll(POLL_INTERVAL_MS);
            } else {
                if (!lastSsid.equals(noticedSsid)) {
                    noticedSsid = lastSsid;
                    log("读取到相机热点名称：" + lastSsid);
                }
                if (cPass != null && isReadable(cPass)) {
                    try {
                        boolean ok = gatt != null && gatt.readCharacteristic(cPass);
                        if (!ok) { pollReading = false; schedulePoll(500); }
                    } catch (Throwable t) { pollReading = false; schedulePoll(500); }
                } else {
                    pollReading = false;
                    checkCredentialsDone();
                }
            }
        } else if (CH_PASSWORD.equals(u)) {
            lastPwd = parseSonyCred(value);
            if (!lastPwd.isEmpty() && !noticedPwd) {
                noticedPwd = true;
                log("读取到相机热点密码（长度 " + lastPwd.length() + "）");
            } else if (lastPwd.isEmpty()) {
                logQuiet("读取 CC07 密码=(空)");
            }
            pollReading = false;
            if (!checkCredentialsDone()) schedulePoll(POLL_INTERVAL_MS);
        } else if (CH_WIFI_STATUS.equals(u) || CH_STATUS.equals(u)) {
            Integer st = extractCc09WifiStatus(value);
            if (st != null) wifiState = st;
            logQuiet("读取 " + shortId(u) + " 状态 wifi=" + wifiState);
            pollReading = false;
            schedulePoll(wifiState == 2 ? 300 : POLL_INTERVAL_MS);
        } else if (CH_MODEL.equals(u) || CH_FW.equals(u)) {
            logQuiet(shortId(u) + " = " + parseSonyCred(value));
            pollReading = false;
            schedulePoll(POLL_INTERVAL_MS);
        } else {
            logQuiet("读取 " + shortId(u) + " = " + hex(value));
            pollReading = false;
            schedulePoll(POLL_INTERVAL_MS);
        }
    }

    private void handleCharacteristicNotify(BluetoothGattCharacteristic ch, byte[] value) {
        if (finished || ch == null) return;
        UUID u = ch.getUuid();
        logQuiet("通知 " + shortId(u) + " = " + hex(value));
        if (CH_WIFI_STATUS.equals(u) || CH_STATUS.equals(u)) {
            Integer st = extractCc09WifiStatus(value);
            if (st != null) wifiState = st;
            logQuiet("相机 Wi-Fi 状态 wifi=" + wifiState);
            if (wifiState == 2) {
                if (!wifiReadyLogged) {
                    wifiReadyLogged = true;
                    log("相机热点已启动，准备自动切换 Wi-Fi…");
                }
                schedulePoll(250);
            }
        } else if (CH_SSID.equals(u)) {
            String s = parseSonyCred(value);
            if (!s.isEmpty()) { lastSsid = s; checkCredentialsDone(); }
        } else if (CH_PASSWORD.equals(u)) {
            String p = parseSonyCred(value);
            if (!p.isEmpty()) { lastPwd = p; checkCredentialsDone(); }
        }
    }

    private boolean checkCredentialsDone() {
        if (!lastSsid.isEmpty() && !lastPwd.isEmpty()) {
            finish(true, lastSsid, lastPwd, "已通过蓝牙唤醒相机热点", wifiState);
            return true;
        }
        return false;
    }

    private void timeoutFail() {
        String detail = lastSsid.isEmpty() ? "SSID 仍为空" : ("已读到 SSID=" + lastSsid + "，密码长度=" + lastPwd.length());
        finish(false, "", "", "等待相机热点超时（" + detail + "，最后 GATT 状态 " + fmtStatus(lastStatus) + "）。请确认："
                + "1) 相机已部署「导图与LUT」新版模组并开启蓝牙；"
                + "2) 相机「网络 → 使用智能手机控制」为开；"
                + "3) 首次可先扫码或用 NFC 连接一次，把相机停在「发送到智能手机」界面", lastStatus);
    }

    private void finish(boolean ok, String ssid, String pwd, String msg, int code) {
        if (finished) return;
        finished = true;
        scanChosen = true;
        log((ok ? "蓝牙唤醒成功：" : "蓝牙唤醒失败：") + msg);
        stopScan();
        handler.removeCallbacksAndMessages(null);
        closeGatt();
        try {
            listener.onResult(ok, ssid == null ? "" : ssid, pwd == null ? "" : pwd, msg == null ? "" : msg, code);
        } catch (Throwable ignored) {}
    }

    private void log(String msg) {
        try { Log.i(TAG, msg); } catch (Throwable ignored) {}
        try { listener.onLog(msg); } catch (Throwable ignored) {}
    }

    /** 仅写系统 logcat 的调试日志：轮询等过程细节不再推送到界面/组件日志 */
    private void logQuiet(String msg) {
        try { Log.d(TAG, msg); } catch (Throwable ignored) {}
    }

    private String safeName(BluetoothDevice d) {
        if (d == null) return "(未知)";
        try {
            String n = d.getName();
            if (n != null && !n.trim().isEmpty()) return n.trim();
        } catch (Throwable ignored) {}
        return "(未知)";
    }

    private static boolean isSonyCameraName(String name) {
        if (name == null) return false;
        String n = name.toUpperCase(Locale.ROOT);
        return n.startsWith("ILCE-") || n.startsWith("ILME-") || n.startsWith("ZV-") || n.startsWith("DSC-")
                || n.startsWith("NEX-") || n.startsWith("SLT-") || n.contains("SONY");
    }

    /** 解析 Sony 厂商广播中 0x21/0x22 的配对标志（尽量不依赖具体机型） */
    private static boolean parseSonyPairingActive(byte[] data) {
        if (data == null || data.length < 8) return false;
        int i = 6;
        while (i + 2 < data.length) {
            int type = data[i] & 0xff;
            int len = data[i + 1] & 0xff;
            int next = i + 2 + len;
            if (len == 0) next = i + 3;
            if (next > data.length) break;
            int flags = data[i + 2] & 0xff;
            if ((type == 0x22 || type == 0x21) && (flags & 0x40) != 0) return true;
            i = next;
        }
        return false;
    }

    static String parseSonyCred(byte[] b) {
        if (b == null || b.length == 0) return "";
        int off = 3;
        if (b.length <= 3 || ((b[0] & 0xff) >= 32 && (b[1] & 0xff) >= 32)) off = 0;
        int end = b.length;
        for (int i = off; i < b.length; i++) {
            if (b[i] == 0) { end = i; break; }
        }
        if (end <= off) return "";
        return new String(b, off, end - off, StandardCharsets.UTF_8).trim();
    }

    static Integer extractCc09WifiStatus(byte[] data) {
        if (data == null || data.length < 4) return null;
        int i = 0;
        int first = data[0] & 0xff;
        if (first == data.length || first == data.length - 1) i = 1;
        while (i + 3 < data.length) {
            int tag = ((data[i] & 0xff) << 8) | (data[i + 1] & 0xff);
            int len = data[i + 2] & 0xff;
            if (len < 1 || len > 4 || i + 3 + len > data.length) return null;
            if (tag == 1) return data[i + 3] & 0xff;
            i += 3 + len;
        }
        return null;
    }

    private static String props(int p) {
        StringBuilder sb = new StringBuilder();
        if ((p & 2) != 0) sb.append('R');
        if ((p & 8) != 0) sb.append('W');
        if ((p & 4) != 0) sb.append('w');
        if ((p & 16) != 0) sb.append('N');
        if ((p & 32) != 0) sb.append('I');
        return sb.length() == 0 ? "-" : sb.toString();
    }

    private static String shortId(UUID u) {
        if (u == null) return "?";
        String s = u.toString().toLowerCase(Locale.ROOT);
        if (s.startsWith("0000") && s.length() >= 8) return s.substring(4, 8).toUpperCase(Locale.ROOT);
        return s.substring(0, Math.min(8, s.length())).toUpperCase(Locale.ROOT);
    }

    private static String hex(byte[] b) {
        if (b == null) return "";
        StringBuilder sb = new StringBuilder();
        int n = Math.min(b.length, 24);
        for (int i = 0; i < n; i++) {
            if (i > 0) sb.append(' ');
            sb.append(String.format(Locale.ROOT, "%02X", b[i] & 0xff));
        }
        if (b.length > n) sb.append(" …");
        return sb.toString();
    }

    private static String fmtStatus(int s) {
        if (s < 0) return "超时/未知";
        return String.format(Locale.ROOT, "0x%02X(%d)", s, s);
    }
}