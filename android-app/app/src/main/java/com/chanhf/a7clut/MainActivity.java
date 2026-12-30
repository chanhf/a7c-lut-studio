package com.chanhf.a7clut;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.net.wifi.WifiNetworkSuggestion;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * A7C LUT Studio 的 Android WebView 壳。
 *
 * 界面的全部 HTML/CSS/JS 都在 assets/www/ 下（自定义元素组件，可自由排版）。
 * 也支持把改好的 www 文件放到 /sdcard/Android/data/com.chanhf.a7clut/files/ui/
 * 覆盖 assets 里的同名文件，不用重新打包 APK。
 *
 * 原生桥 AndroidLut 提供：
 *   httpRequest(id, method, url, headersJson, bodyBase64, binary) → window.__lutNative.onHttp(id, payloadJson)
 *   pickBin(id) / pickImage(id) → window.__lutNative.onFilePicked(id, ok, name, base64, error)
 *   toast(msg)
 */
public class MainActivity extends Activity {
    private static final String TAG = "A7CLut";
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://appassets.androidplatform.net/index.html";
    private static final int REQ_PICK = 1001;
    private static final int REQ_CAMERA_PERM = 1002;
    private static final int REQ_QR = 1003;
    private static final int REQ_WIFI = 1004;
    private static final int REQ_BLE_PERM = 1005;
    private static final int REQ_UI_ZIP = 1006;
    private static final int MAX_PICK_BYTES = 8 * 1024 * 1024;
    private static final int MAX_CUSTOM_IMAGE_SIDE = 1920; // 本地导入预览图不做文件大小限制：原生采样解码后缩到安全尺寸
    private static final int MAX_HTTP_BYTES = 4 * 1024 * 1024;
    private static final long MAX_UI_ZIP_BYTES = 32L * 1024 * 1024;
    private static final long MAX_UI_FILE_BYTES = 8L * 1024 * 1024;
    private static final int MAX_UI_FILES = 600;

    private WebView webView;
    private ExecutorService ioExecutor;
    private NfcAdapter nfcAdapter;
    private boolean pageReady = false;
    private String pendingNfcJson = null;
    private String pendingQrId = null;
    private String pendingWifiId = null;
    private String pendingWifiSsid = "";
    private SonyBleWake bleWake = null;
    private String pendingBleId = null;
    private ConnectivityManager.NetworkCallback wifiNetworkCallback = null;
    private Network cameraNetwork = null;

    private final Object pickLock = new Object();
    private boolean pickBusy = false;
    private String pendingPickId = null;
    private String pendingPickKind = "bin";
    private String pendingUiZipId = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#0b0e11"));
        window.setNavigationBarColor(Color.parseColor("#0b0e11"));

        ioExecutor = Executors.newCachedThreadPool();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0b0e11"));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadsImagesAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // 与原生 DLNA 控制请求保持一致，缩略图直连时相机也能识别客户端
        try { s.setUserAgentString("ImagingEdge4Linux"); } catch (Throwable ignored) {}
        try { nfcAdapter = NfcAdapter.getDefaultAdapter(this); } catch (Throwable ignored) {}

        try {
            WebView.setWebContentsDebuggingEnabled(true);
        } catch (Throwable ignored) {}

        webView.addJavascriptInterface(new Bridge(), "AndroidLut");
        webView.setWebViewClient(new LutWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                if (cm != null) {
                    Log.d(TAG, cm.message() + " @" + cm.sourceId() + ":" + cm.lineNumber());
                }
                return true;
            }
        });
        webView.loadUrl(APP_URL);
        // 冷启动：从桌面/相机 NFC 标签拉起时，意图里已带标签数据，先缓存等页面就绪再交给 JS
        handleNfcIntent(getIntent());
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        try { if (nfcAdapter != null) nfcAdapter.disableForegroundDispatch(this); } catch (Throwable ignored) {}
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        try {
            if (nfcAdapter != null && nfcAdapter.isEnabled()) {
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
                PendingIntent pi = PendingIntent.getActivity(this, 0,
                        new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
                // filters / techLists 传 null：本 App 在前台时所有 NFC 标签都交给 handleNfcIntent 解析
                nfcAdapter.enableForegroundDispatch(this, pi, null, null);
            }
        } catch (Throwable t) {
            Log.w(TAG, "nfc foreground dispatch fail", t);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNfcIntent(intent);
    }

    private void handleNfcIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!NfcAdapter.ACTION_NDEF_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TECH_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TAG_DISCOVERED.equals(action)) return;
        try {
            Tag tag = intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
            Parcelable[] msgs = intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES);
            NdefMessage msg = (msgs != null && msgs.length > 0) ? (NdefMessage) msgs[0] : null;
            Ndef ndef = null;
            if (tag != null) {
                try { ndef = Ndef.get(tag); } catch (Throwable ignored) {}
            }
            if (msg == null && ndef != null) {
                try { msg = ndef.getCachedNdefMessage(); } catch (Throwable ignored) {}
            }
            // 有些标签（A7C 的 FeliCa）经 TECH_DISCOVERED 或前台分发送来时没有缓存 NDEF，
            // 必须实际连一次标签读 getNdefMessage()，否则会误判成「0 条 NDEF 记录」。
            if (msg == null && ndef != null) {
                final Tag tagRef = tag;
                logDebug("nfc tag: no cached NDEF, reading tag on background thread ...");
                ioExecutor.execute(() -> {
                    NdefMessage read = null;
                    try {
                        Ndef nd = Ndef.get(tagRef);
                        if (nd != null) {
                            try {
                                nd.connect();
                                read = nd.getNdefMessage();
                            } finally {
                                try { nd.close(); } catch (Throwable ignored) {}
                            }
                        }
                    } catch (Throwable t) {
                        logDebug("nfc read NDEF failed: " + t);
                    }
                    try {
                        deliverNfc(buildNfcPayload(tagRef, read).toString());
                    } catch (Throwable t) {
                        Log.w(TAG, "nfc payload build fail", t);
                    }
                });
                return;
            }
            deliverNfc(buildNfcPayload(tag, msg).toString());
        } catch (Throwable t) {
            Log.w(TAG, "nfc read fail", t);
        }
    }

    /** 把 NFC Tag + NDEF 消息整理成给 JS 的 JSON（records 的 payload 用 Base64） */
    private JSONObject buildNfcPayload(Tag tag, NdefMessage msg) throws Exception {
        JSONObject payload = new JSONObject();
        payload.put("ok", true);
        if (tag != null) payload.put("tech", new JSONArray(Arrays.asList(tag.getTechList())));
        JSONArray records = new JSONArray();
        if (msg != null) {
            for (NdefRecord rec : msg.getRecords()) {
                JSONObject r = new JSONObject();
                r.put("tnf", rec.getTnf());
                byte[] type = rec.getType() == null ? new byte[0] : rec.getType();
                byte[] data = rec.getPayload() == null ? new byte[0] : rec.getPayload();
                r.put("type", new String(type, StandardCharsets.US_ASCII));
                r.put("payload", Base64.encodeToString(data, Base64.NO_WRAP));
                if (rec.getTnf() == NdefRecord.TNF_WELL_KNOWN && Arrays.equals(type, NdefRecord.RTD_TEXT)) {
                    try { r.put("text", decodeNdefText(data)); } catch (Throwable ignored) {}
                } else if (rec.getTnf() == NdefRecord.TNF_WELL_KNOWN && Arrays.equals(type, NdefRecord.RTD_URI)) {
                    try { r.put("text", decodeNdefUri(data)); } catch (Throwable ignored) {}
                }
                records.put(r);
            }
        }
        payload.put("records", records);
        logDebug("nfc tag: records=" + records.length() + " tech=" + (tag == null ? "-" : Arrays.toString(tag.getTechList())));
        return payload;
    }

    private static String decodeNdefText(byte[] payload) {
        if (payload == null || payload.length == 0) return "";
        int status = payload[0] & 0xff;
        int langLen = status & 0x3f;
        int off = 1 + langLen;
        if (off > payload.length) off = payload.length;
        String enc = (status & 0x80) != 0 ? "UTF-16" : "UTF-8";
        try { return new String(payload, off, payload.length - off, enc); }
        catch (Throwable t) { return ""; }
    }

    private static String decodeNdefUri(byte[] payload) {
        if (payload == null || payload.length == 0) return "";
        final String[] prefixes = {"", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:",
                "ftp://anonymous:anonymous@", "ftp://ftp.", "ftps://", "sftp://", "smb://", "nfs://",
                "ftp://", "dav://", "news:", "telnet://", "imap:", "rtsp://", "urn:", "pop:", "sip:", "sips:",
                "tftp:", "btspp://", "btl2cap://", "btgoep://", "tcpobex://", "irdaobex://", "file://",
                "urn:epc:id:", "urn:epc:tag:", "urn:epc:pat:", "urn:epc:raw:", "urn:epc:", "urn:nfc:"};
        int code = payload[0] & 0xff;
        String prefix = code < prefixes.length ? prefixes[code] : "";
        try { return prefix + new String(payload, 1, payload.length - 1, StandardCharsets.UTF_8); }
        catch (Throwable t) { return prefix; }
    }

    private void deliverNfc(String json) {
        runOnUi(() -> {
            pendingNfcJson = json;
            if (!pageReady) return; // 等 onPageFinished 后再交给页面
            String out = pendingNfcJson;
            pendingNfcJson = null;
            if (out != null) {
                evalJs("window.__lutNative&&window.__lutNative.onNfcTag&&window.__lutNative.onNfcTag("
                        + JSONObject.quote(out) + ")");
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA_PERM) {
            boolean granted = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) launchQrScanner();
            else if (pendingQrId != null) deliverQr(pendingQrId, false, "", "没有相机权限，无法扫码");
        } else if (requestCode == REQ_BLE_PERM) {
            String id = pendingBleId;
            pendingBleId = null;
            if (id == null) return;
            List<String> stillMissing = new ArrayList<>();
            if (Build.VERSION.SDK_INT >= 31) {
                if (checkSelfPermission("android.permission.BLUETOOTH_SCAN") != PackageManager.PERMISSION_GRANTED) stillMissing.add("BLUETOOTH_SCAN");
                if (checkSelfPermission("android.permission.BLUETOOTH_CONNECT") != PackageManager.PERMISSION_GRANTED) stillMissing.add("BLUETOOTH_CONNECT");
            } else {
                if (checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") != PackageManager.PERMISSION_GRANTED) stillMissing.add("ACCESS_FINE_LOCATION");
            }
            if (stillMissing.isEmpty()) startBleWake(id);
            else deliverBle(id, false, "", "", "没有蓝牙权限（" + stillMissing + "），请在系统设置中允许「附近设备」权限后重试", -1);
        }
    }

    /** 释放通过 WifiNetworkSpecifier 绑定的相机热点网络（不主动断开系统里手动连着的相机 Wi-Fi） */
    private void releaseCameraWifi() {
        try {
            if (wifiNetworkCallback != null) {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) {
                    try { cm.unregisterNetworkCallback(wifiNetworkCallback); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
        wifiNetworkCallback = null;
        cameraNetwork = null;
    }

    private static final int[] WIFI_5G_FREQS = {
            5180, 5200, 5220, 5240, 5260, 5280, 5300, 5320,
            5500, 5520, 5540, 5560, 5580, 5600, 5620, 5640,
            5660, 5680, 5700, 5720, 5745, 5765, 5785, 5805,
            5825, 5845, 5865, 5885
    };

    private static String bandLabel(int freqMhz) {
        if (freqMhz >= 4900 && freqMhz < 5925) return "5GHz";
        if (freqMhz >= 2400 && freqMhz < 2500) return "2.4GHz";
        if (freqMhz >= 5925 && freqMhz < 7125) return "6GHz";
        return "";
    }

    private int currentWifiFrequency(ConnectivityManager cm, Network network) {
        try {
            if (cm != null && network != null) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(network);
                if (nc != null) {
                    android.net.TransportInfo ti = nc.getTransportInfo();
                    if (ti instanceof WifiInfo) {
                        int f = ((WifiInfo) ti).getFrequency();
                        if (f > 0) return f;
                    }
                }
            }
        } catch (Throwable ignored) {}
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                WifiInfo wi = wm.getConnectionInfo();
                if (wi != null) return wi.getFrequency();
            }
        } catch (Throwable ignored) {}
        return 0;
    }

    /**
     * 相机热点优先 5GHz：
     * - Android 14+（API 34）：setPreferredChannelsFrequenciesMhz 优先 5GHz，相机只有 2.4GHz 时系统可自动回退；
     * - Android 12-13（API 31-33）：setBand 严格匹配 5GHz，失败后由 requestCameraWifi 回退不限频段重试；
     * - Android 11 及以下没有频段参数，交给系统自行选择。
     * @return true 表示本次请求严格限定 5GHz，需要回退重试
     */
    private boolean applyPreferredBand(WifiNetworkSpecifier.Builder sb) {
        if (sb == null) return false;
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null || !wm.is5GHzBandSupported()) {
                logDebug("5GHz 优先：本机不支持 5GHz，使用系统默认频段");
                return false;
            }
            if (Build.VERSION.SDK_INT >= 34) {
                sb.setPreferredChannelsFrequenciesMhz(WIFI_5G_FREQS);
                logDebug("5GHz 优先：已设置 5GHz 首选频率（API " + Build.VERSION.SDK_INT + "，不可用时自动回退）");
                return false;
            }
            if (Build.VERSION.SDK_INT >= 31) {
                sb.setBand(ScanResult.WIFI_BAND_5_GHZ);
                logDebug("5GHz 优先：仅匹配 5GHz（API " + Build.VERSION.SDK_INT + "，不可用时回退重试）");
                return true;
            }
            logDebug("5GHz 优先：Android " + Build.VERSION.SDK_INT + " 无频段参数，交给系统选择");
        } catch (Throwable t) {
            logDebug("5GHz 优先设置失败，使用默认频段：" + t.getMessage());
        }
        return false;
    }

    /**
     * Android 10+ 用 WifiNetworkSpecifier 直接请求连接相机热点，并把返回的 Network 绑定给后续相机请求。
     * 不依赖系统设置里「添加网络」确认框，扫码/NFC 解析出 Wi-Fi 后可直接连接。
     */
    private void joinWifiInternal(final String id, final String ssid, final String password) {
        final String s = ssid == null ? "" : ssid.trim();
        final String pwd = password == null ? "" : password;
        if (s.isEmpty()) { deliverWifi(id, false, "Wi-Fi 名称为空"); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            connectWifiInternal(id, s, pwd);
            return;
        }
        requestCameraWifi(id, s, pwd, true);
    }

    private void requestCameraWifi(final String id, final String s, final String pwd, final boolean allowFallback) {
        releaseCameraWifi();
        try {
            final ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) { deliverWifi(id, false, "本机没有网络服务"); return; }
            WifiNetworkSpecifier.Builder sb = new WifiNetworkSpecifier.Builder().setSsid(s);
            if (pwd.length() > 0) sb.setWpa2Passphrase(pwd);
            final boolean[] only5g = {false};
            only5g[0] = applyPreferredBand(sb);
            NetworkRequest req = new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .setNetworkSpecifier(sb.build())
                    .build();
            final boolean[] settled = {false};
            wifiNetworkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    if (settled[0]) return;
                    settled[0] = true;
                    cameraNetwork = network;
                    int freq = currentWifiFrequency(cm, network);
                    String band = bandLabel(freq);
                    logDebug("相机热点网络已绑定：" + s + " freq=" + freq + "MHz" + (band.isEmpty() ? "" : " band=" + band));
                    String suffix = band.isEmpty() ? "" : " · " + band;
                    deliverWifi(id, true, "已连接相机热点「" + s + "」" + suffix);
                }
                @Override
                public void onUnavailable() {
                    if (settled[0]) return;
                    settled[0] = true;
                    cameraNetwork = null;
                    if (only5g[0] && allowFallback) {
                        logDebug("5GHz 相机热点未匹配，回退任意频段重试：" + s);
                        runOnUi(() -> requestCameraWifi(id, s, pwd, false));
                        return;
                    }
                    deliverWifi(id, false, "系统未能连接相机热点「" + s + "」（可能密码不对、热点未启动或你取消了授权提示）");
                }
                @Override
                public void onLost(Network network) {
                    if (cameraNetwork != null && cameraNetwork.equals(network)) {
                        cameraNetwork = null;
                        logDebug("相机热点网络已断开：" + s);
                    }
                }
            };
            try {
                // 严格 5GHz 的首次等待缩短到 15s，尽量不拖慢 2.4GHz 回退
                cm.requestNetwork(req, wifiNetworkCallback, only5g[0] ? 15000 : 40000);
            } catch (Throwable t) {
                wifiNetworkCallback = null;
                deliverWifi(id, false, "请求连接相机热点失败：" + t.getMessage());
            }
        } catch (Throwable t) {
            deliverWifi(id, false, "Wi-Fi 连接失败：" + t.getMessage());
        }
    }

    private static boolean isCameraLanHost(String host) {
        if (host == null) return false;
        return host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172.")
                || "127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host) || host.endsWith(".local");
    }

    /** 相机私网请求优先走已绑定的相机热点 Network，避免 Android 把 192.168.122.1 走到移动数据 */
    private HttpURLConnection openCameraAwareConnection(URL u) throws IOException {
        Network net = cameraNetwork;
        if (net != null && isCameraLanHost(u.getHost())) {
            try {
                HttpURLConnection c = (HttpURLConnection) net.openConnection(u);
                return c;
            } catch (Throwable t) {
                logDebug("绑定网络打开连接失败，回退默认网络：" + t.getMessage());
            }
        }
        return (HttpURLConnection) u.openConnection();
    }

    private void launchQrScanner() {
        if (pendingQrId == null) return;
        try {
            startActivityForResult(new Intent(this, QrScanActivity.class), REQ_QR);
        } catch (Throwable t) {
            String id = pendingQrId;
            pendingQrId = null;
            deliverQr(id, false, "", "无法打开扫码页：" + t.getMessage());
        }
    }

    private void deliverQr(String id, boolean ok, String text, String error) {
        String js = "window.__lutNative&&window.__lutNative.onQrScan&&window.__lutNative.onQrScan("
                + JSONObject.quote(id) + "," + (ok ? "true" : "false") + ","
                + JSONObject.quote(text == null ? "" : text) + "," + JSONObject.quote(error == null ? "" : error) + ")";
        runOnUi(() -> evalJs(js));
    }

    private void deliverWifi(String id, boolean ok, String message) {
        String js = "window.__lutNative&&window.__lutNative.onWifiConnect&&window.__lutNative.onWifiConnect("
                + JSONObject.quote(id) + "," + (ok ? "true" : "false") + "," + JSONObject.quote(message == null ? "" : message) + ")";
        runOnUi(() -> evalJs(js));
    }

    private void deliverBle(String id, boolean ok, String ssid, String password, String message, int code) {
        String js = "window.__lutNative&&window.__lutNative.onBleWake&&window.__lutNative.onBleWake("
                + JSONObject.quote(id == null ? "" : id) + "," + (ok ? "true" : "false") + ","
                + JSONObject.quote(ssid == null ? "" : ssid) + ","
                + JSONObject.quote(password == null ? "" : password) + ","
                + JSONObject.quote(message == null ? "" : message) + "," + code + ")";
        runOnUi(() -> evalJs(js));
    }

    private void deliverBleLog(String id, String message) {
        String js = "window.__lutNative&&window.__lutNative.onBleLog&&window.__lutNative.onBleLog("
                + JSONObject.quote(id == null ? "" : id) + "," + JSONObject.quote(message == null ? "" : message) + ")";
        runOnUi(() -> evalJs(js));
    }

    private void requestBleAndWake(final String id) {
        if (id == null || id.isEmpty()) return;
        List<String> need = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 31) {
            if (checkSelfPermission("android.permission.BLUETOOTH_SCAN") != PackageManager.PERMISSION_GRANTED) need.add("android.permission.BLUETOOTH_SCAN");
            if (checkSelfPermission("android.permission.BLUETOOTH_CONNECT") != PackageManager.PERMISSION_GRANTED) need.add("android.permission.BLUETOOTH_CONNECT");
        } else {
            if (checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") != PackageManager.PERMISSION_GRANTED) need.add("android.permission.ACCESS_FINE_LOCATION");
        }
        if (!need.isEmpty()) {
            pendingBleId = id;
            requestPermissions(need.toArray(new String[0]), REQ_BLE_PERM);
            return;
        }
        startBleWake(id);
    }

    private void startBleWake(final String id) {
        if (bleWake != null) {
            try { bleWake.cancel(); } catch (Throwable ignored) {}
            bleWake = null;
        }
        logDebug("BLE 唤醒开始 id=" + id);
        deliverBleLog(id, "开始蓝牙唤醒流程…");
        bleWake = new SonyBleWake(this, new SonyBleWake.Listener() {
            @Override public void onLog(String msg) {
                deliverBleLog(id, msg);
            }

            @Override public void onResult(boolean ok, String ssid, String password, String message, int code) {
                deliverBle(id, ok, ssid, password, message, code);
            }
        });
        bleWake.start();
    }

    private void runOnUi(Runnable r) {
        if (Looper.myLooper() == Looper.getMainLooper()) r.run();
        else new Handler(Looper.getMainLooper()).post(r);
    }

    private void logDebug(String msg) {
        Log.i(TAG, msg);
    }

    private void connectWifiInternal(final String id, final String ssid, final String password) {
        pendingWifiId = id;
        pendingWifiSsid = ssid == null ? "" : ssid;
        String pwd = password == null ? "" : password;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                WifiNetworkSuggestion.Builder b = new WifiNetworkSuggestion.Builder().setSsid(pendingWifiSsid);
                if (pwd.length() > 0) b.setWpa2Passphrase(pwd);
                ArrayList<WifiNetworkSuggestion> list = new ArrayList<>();
                list.add(b.build());
                Intent intent = new Intent(Settings.ACTION_WIFI_ADD_NETWORKS);
                intent.putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, list);
                startActivityForResult(intent, REQ_WIFI);
                return;
            } catch (ActivityNotFoundException e) {
                try {
                    startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS));
                    deliverWifi(id, true, "已打开系统 Wi-Fi 设置，请选择相机热点后返回");
                    pendingWifiId = null;
                    return;
                } catch (Throwable t) {
                    deliverWifi(id, false, "无法打开 Wi-Fi 设置：" + t.getMessage());
                    pendingWifiId = null;
                    return;
                }
            } catch (Throwable t) {
                Log.w(TAG, "wifi add networks fail", t);
                deliverWifi(id, false, "添加 Wi-Fi 失败：" + t.getMessage());
                pendingWifiId = null;
                return;
            }
        }
        // Android 7–9：直接通过 WifiManager 添加并连接
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) { deliverWifi(id, false, "本机没有 Wi-Fi 模块"); pendingWifiId = null; return; }
            if (!wm.isWifiEnabled()) { try { wm.setWifiEnabled(true); } catch (Throwable ignored) {} }
            WifiConfiguration conf = new WifiConfiguration();
            conf.SSID = "\"" + pendingWifiSsid + "\"";
            if (pwd.length() > 0) {
                conf.preSharedKey = "\"" + pwd + "\"";
            } else {
                conf.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.NONE);
            }
            int netId = wm.addNetwork(conf);
            if (netId == -1) { deliverWifi(id, false, "系统拒绝添加 Wi-Fi「" + pendingWifiSsid + "」"); pendingWifiId = null; return; }
            wm.disconnect();
            wm.enableNetwork(netId, true);
            wm.reconnect();
            final String doneId = id;
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (pendingWifiId != null && pendingWifiId.equals(doneId)) {
                    pendingWifiId = null;
                    deliverWifi(doneId, true, "已发起连接 Wi-Fi「" + pendingWifiSsid + "」");
                }
            }, 500);
        } catch (Throwable t) {
            Log.w(TAG, "legacy wifi connect fail", t);
            deliverWifi(id, false, "连接 Wi-Fi 失败：" + t.getMessage());
            pendingWifiId = null;
        }
    }

    @Override
    protected void onDestroy() {
        if (bleWake != null) {
            try { bleWake.cancel(); } catch (Throwable ignored) {}
            bleWake = null;
        }
        pendingBleId = null;
        releaseCameraWifi();
        if (webView != null) {
            try {
                webView.removeJavascriptInterface("AndroidLut");
                webView.destroy();
            } catch (Throwable ignored) {}
            webView = null;
        }
        if (ioExecutor != null) ioExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    // ====================== 静态资源拦截（assets/www + 外部 ui 覆盖） ======================

    private class LutWebViewClient extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            pageReady = false;
            // 告知页面：原生 WebView 可直接按 URL 加载相机缩略图（失败时页面会自动回退原生桥）
            try { view.evaluateJavascript("window.__lutNativeCaps={directThumb:true};", null); } catch (Throwable ignored) {}
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            pageReady = true;
            if (pendingNfcJson != null) {
                String out = pendingNfcJson;
                pendingNfcJson = null;
                evalJs("window.__lutNative&&window.__lutNative.onNfcTag&&window.__lutNative.onNfcTag("
                        + JSONObject.quote(out) + ")");
            }
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request == null) return null;
            Uri uri = request.getUrl();
            if (uri == null) return null;
            if (!"https".equalsIgnoreCase(uri.getScheme()) || !ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                return null;
            }
            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
            while (path.startsWith("/")) path = path.substring(1);
            if (path.isEmpty() || path.endsWith("/")) path += "index.html";
            if (path.contains("..")) return textResponse(404, "Not Found", "not found");

            // 1) 外部覆盖：Android/data/com.chanhf.a7clut/files/ui/<path>
            File uiDir = getExternalFilesDir("ui");
            if (uiDir != null) {
                try {
                    File f = new File(uiDir, path);
                    String dirCanon = uiDir.getCanonicalPath() + File.separator;
                    String fileCanon = f.getCanonicalPath();
                    if (fileCanon.startsWith(dirCanon) && f.isFile()) {
                        return streamResponse(200, "OK", path, new FileInputStream(f));
                    }
                } catch (Throwable ignored) {}
            }

            // 2) APK 内置 assets/www/<path>
            try {
                InputStream in = getAssets().open("www/" + path);
                return streamResponse(200, "OK", path, in);
            } catch (Throwable ignored) {
                return textResponse(404, "Not Found", "asset missing: " + path);
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request == null ? null : request.getUrl();
            if (uri == null) return false;
            if ("https".equalsIgnoreCase(uri.getScheme()) && ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Throwable ignored) {}
            return true;
        }
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".arw")) return "image/x-sony-arw";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }

    private static boolean isTextMime(String mime) {
        return mime.startsWith("text/") || mime.equals("application/javascript")
                || mime.equals("application/json") || mime.equals("image/svg+xml");
    }

    private static WebResourceResponse streamResponse(int status, String reason, String path, InputStream in) {
        String mime = mimeOf(path);
        String charset = isTextMime(mime) ? "utf-8" : null;
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache, no-store, must-revalidate");
        headers.put("Pragma", "no-cache");
        headers.put("Access-Control-Allow-Origin", "*");
        return new WebResourceResponse(mime, charset, status, reason, headers, in);
    }

    private static WebResourceResponse textResponse(int status, String reason, String text) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", status, reason, headers,
                new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
    }

    // ====================== 原生桥 ======================

    private final class Bridge {
        @JavascriptInterface
        public void httpRequest(String id, String method, String url, String headersJson, String bodyBase64, boolean binary) {
            if (ioExecutor == null) return;
            ioExecutor.execute(() -> {
                String payload = doHttp(method, url, headersJson, bodyBase64);
                evalJs("window.__lutNative && window.__lutNative.onHttp("
                        + quote(id) + "," + quote(payload) + ")");
            });
        }

        @JavascriptInterface
        public void pickBin(String id) {
            startPick(id, "bin");
        }

        @JavascriptInterface
        public void pickImage(String id) {
            startPick(id, "image");
        }

        /** 选一个 zip 界面修改包，解压覆盖 files/ui/，之后由页面自动 reload */
        @JavascriptInterface
        public void pickUiZip(final String id) {
            runOnUi(() -> {
                if (pendingUiZipId != null) {
                    deliverUiImport(pendingUiZipId, false, 0, "cancelled");
                }
                pendingUiZipId = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/zip");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                        "application/zip", "application/x-zip-compressed", "application/octet-stream"});
                try {
                    startActivityForResult(intent, REQ_UI_ZIP);
                } catch (Throwable t) {
                    pendingUiZipId = null;
                    deliverUiImport(id, false, 0, "无法打开文件选择器：" + t.getMessage());
                }
            });
        }

        /** 清除 files/ui/ 外部覆盖，恢复 APK 内置界面 */
        @JavascriptInterface
        public void clearUiOverlay(final String id) {
            if (ioExecutor == null) return;
            ioExecutor.execute(() -> {
                String error = "";
                try {
                    deleteRecursive(externalUiDir());
                } catch (Throwable t) {
                    error = t.getMessage() == null ? t.toString() : t.getMessage();
                }
                deliverUiCleared(id, error.isEmpty(), error);
            });
        }

        /** 返回当前外部覆盖文件数与总字节数 */
        @JavascriptInterface
        public String uiOverlayStatus() {
            try {
                File uiDir = getExternalFilesDir("ui");
                if (uiDir == null || !uiDir.exists()) return "{\"files\":0,\"bytes\":0}";
                long[] stat = countFiles(uiDir);
                return "{\"files\":" + stat[0] + ",\"bytes\":" + stat[1] + "}";
            } catch (Throwable t) {
                return "{\"files\":0,\"bytes\":0}";
            }
        }

        /** 用系统浏览器打开外部下载地址（版本更新） */
        @JavascriptInterface
        public void openExternal(final String url) {
            final String u = url == null ? "" : url.trim();
            if (!(u.startsWith("https://") || u.startsWith("http://"))) return;
            runOnUi(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable t) {
                    logDebug("openExternal failed: " + t);
                }
            });
        }

        @JavascriptInterface
        public void toast(String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this,
                    message == null ? "" : message, Toast.LENGTH_SHORT).show());
        }

        /** 流式下载相机照片/RAW 到手机 Download/A7CLUT，避免 4MB base64 桥上限。 */
        @JavascriptInterface
        public void downloadUrl(String id, String url, String fileName, String headersJson) {
            if (ioExecutor == null) return;
            ioExecutor.execute(() -> doDownload(id, url, fileName, headersJson));
        }

        /** 蓝牙唤醒相机热点：进度回调 onBleLog(id, message)，结果回调 onBleWake(id, ok, ssid, password, message, code) */
        @JavascriptInterface
        public void bleWake(final String id) {
            runOnUi(() -> {
                if (pendingBleId != null) {
                    deliverBle(pendingBleId, false, "", "", "cancelled", -1);
                    pendingBleId = null;
                }
                if (bleWake != null) {
                    try { bleWake.cancel(); } catch (Throwable ignored) {}
                    bleWake = null;
                }
                requestBleAndWake(id);
            });
        }

        /** 调起原生扫码页（Camera2 + ZXing）读取相机 Wi-Fi 二维码，结果回调 onQrScan(id, ok, text, error) */
        @JavascriptInterface
        public void scanQr(final String id) {
            runOnUi(() -> {
                if (pendingQrId != null) {
                    deliverQr(pendingQrId, false, "", "cancelled");
                }
                pendingQrId = id;
                if (checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAMERA_PERM);
                    return;
                }
                launchQrScanner();
            });
        }

        /** 把扫码/NFC 解析出的相机 Wi-Fi 交给系统连接：Android 10+ 弹系统添加网络确认框，旧版直接 WifiManager 连接 */
        @JavascriptInterface
        public void connectWifi(final String id, final String ssid, final String password) {
            runOnUi(() -> {
                String s = ssid == null ? "" : ssid.trim();
                if (s.isEmpty()) {
                    deliverWifi(id, false, "Wi-Fi 名称为空");
                    return;
                }
                if (pendingWifiId != null) {
                    deliverWifi(pendingWifiId, false, "cancelled");
                }
                connectWifiInternal(id, s, password == null ? "" : password);
            });
        }

        /** Android 10+ 用 WifiNetworkSpecifier 直接连接相机热点并绑定网络（优先 5GHz）；旧版回退系统添加网络 */
        @JavascriptInterface
        public void joinWifi(final String id, final String ssid, final String password) {
            runOnUi(() -> {
                String s = ssid == null ? "" : ssid.trim();
                if (s.isEmpty()) { deliverWifi(id, false, "Wi-Fi 名称为空"); return; }
                joinWifiInternal(id, s, password == null ? "" : password);
            });
        }

        /** JS 启动时主动领取一次冷启动 NFC 标签（返回 JSON 字符串；无则空串） */
        @JavascriptInterface
        public String consumePendingNfc() {
            String out = pendingNfcJson == null ? "" : pendingNfcJson;
            pendingNfcJson = null;
            return out;
        }

        /** NFC 状态（同步返回 JSON 字符串）：{"available":true,"enabled":true} */
        @JavascriptInterface
        public String nfcStatus() {
            boolean available = false;
            boolean enabled = false;
            try {
                if (nfcAdapter == null) nfcAdapter = NfcAdapter.getDefaultAdapter(MainActivity.this);
                available = nfcAdapter != null;
                enabled = available && nfcAdapter.isEnabled();
            } catch (Throwable ignored) {}
            JSONObject out = new JSONObject();
            try {
                out.put("available", available);
                out.put("enabled", enabled);
                out.put("self", getPackageName());
                // 诊断：WSC 标签当前默认由谁处理（若被 Imaging Edge/WLAN 设为默认，系统会直接拉起它而不弹选择器）
                String defPkg = "";
                String defLabel = "";
                JSONArray handlers = new JSONArray();
                try {
                    PackageManager pm = getPackageManager();
                    Intent wsc = new Intent(NfcAdapter.ACTION_NDEF_DISCOVERED);
                    wsc.setType("application/vnd.wfa.wsc");
                    List<ResolveInfo> list = pm.queryIntentActivities(wsc, PackageManager.MATCH_DEFAULT_ONLY);
                    if (list != null) {
                        for (ResolveInfo ri : list) {
                            if (ri != null && ri.activityInfo != null) handlers.put(ri.activityInfo.packageName);
                        }
                    }
                    ResolveInfo def = pm.resolveActivity(wsc, PackageManager.MATCH_DEFAULT_ONLY);
                    if (def != null && def.activityInfo != null) {
                        defPkg = def.activityInfo.packageName == null ? "" : def.activityInfo.packageName;
                        try { defLabel = String.valueOf(def.loadLabel(pm)); } catch (Throwable ignored) {}
                    }
                } catch (Throwable ignored) {}
                out.put("defaultPackage", defPkg);
                out.put("defaultLabel", defLabel);
                out.put("handlers", handlers);
            } catch (Throwable ignored) {}
            return out.toString();
        }

        /** 打开系统 NFC 设置页（部分机型需在「默认应用 → 打开链接」里清除 Imaging Edge 的默认） */
        @JavascriptInterface
        public void openNfcSettings() {
            runOnUi(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_NFC_SETTINGS));
                } catch (Throwable t) {
                    try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Throwable ignored) {}
                }
            });
        }

        /** 列出手机「下载/A7CLUT」里的实际文件（同步返回 JSON），供「已下载」页对账与打开/删除。 */
        @JavascriptInterface
        public String listDownloads() {
            return listDownloadsJson();
        }

        /** 用系统应用打开已下载文件：结果回调 onFileAction(id, ok, "open", name, msg) */
        @JavascriptInterface
        public void openDownload(final String id, final String fileName) {
            runOnUi(() -> doOpenDownload(id, fileName));
        }

        /** 删除手机「下载/A7CLUT」里的文件：结果回调 onFileAction(id, ok, "delete", name, msg) */
        @JavascriptInterface
        public void deleteDownload(final String id, final String fileName) {
            if (ioExecutor == null) return;
            ioExecutor.execute(() -> {
                boolean ok;
                String msg;
                try {
                    ok = deleteDownloadedFile(fileName);
                    msg = ok ? "已删除文件" : "文件不存在或已被删除";
                } catch (Throwable t) {
                    ok = false;
                    msg = t.getClass().getSimpleName() + ": " + (t.getMessage() == null ? "" : t.getMessage());
                }
                evalJs("window.__lutNative && window.__lutNative.onFileAction("
                        + quote(id) + "," + ok + ",\"delete\"," + quote(fileName == null ? "" : fileName) + "," + quote(msg) + ")");
            });
        }
    }

    // ====================== 已下载文件（Download/A7CLUT）管理 ======================

    private static String safeBaseName(String name) {
        String s = name == null ? "" : name;
        int slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
        if (slash >= 0) s = s.substring(slash + 1);
        s = s.trim().replace("..", "");
        return s;
    }

    private File legacyDownloadDir() {
        File base = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (base == null) base = getFilesDir();
        return new File(base, "A7CLUT");
    }

    private String listDownloadsJson() {
        JSONArray arr = new JSONArray();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                String[] cols = new String[]{
                        MediaStore.MediaColumns.DISPLAY_NAME,
                        MediaStore.MediaColumns.SIZE,
                        MediaStore.MediaColumns.DATE_ADDED,
                        MediaStore.MediaColumns.MIME_TYPE,
                };
                try (Cursor c = getContentResolver().query(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI, cols,
                        MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                        new String[]{"Download/A7CLUT%"}, null)) {
                    if (c != null) {
                        while (c.moveToNext()) {
                            String n = c.getString(0);
                            if (n == null || n.isEmpty()) continue;
                            JSONObject o = new JSONObject();
                            o.put("name", n);
                            o.put("size", c.getLong(1));
                            long added = c.getLong(2);
                            o.put("time", added > 0 ? added * 1000L : 0L);
                            String m = c.getString(3);
                            o.put("mime", m == null || m.isEmpty() ? mimeOf(n) : m);
                            o.put("path", "下载/A7CLUT/" + n);
                            arr.put(o);
                        }
                    }
                }
            } else {
                File dir = legacyDownloadDir();
                File[] files = dir != null && dir.isDirectory() ? dir.listFiles() : null;
                if (files != null) {
                    for (File f : files) {
                        if (f == null || !f.isFile()) continue;
                        JSONObject o = new JSONObject();
                        o.put("name", f.getName());
                        o.put("size", f.length());
                        o.put("time", f.lastModified());
                        o.put("mime", mimeOf(f.getName()));
                        o.put("path", f.getAbsolutePath());
                        arr.put(o);
                    }
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "listDownloads failed", t);
        }
        JSONObject res = new JSONObject();
        try {
            res.put("ok", true);
            res.put("files", arr);
        } catch (Throwable ignored) {}
        return res.toString();
    }

    private Uri findDownloadUriByName(String name) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
        try (Cursor c = getContentResolver().query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                new String[]{MediaStore.MediaColumns._ID},
                MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                new String[]{name, "Download/A7CLUT%"}, null)) {
            if (c != null && c.moveToFirst()) {
                return ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
            }
        } catch (Throwable t) {
            Log.w(TAG, "findDownloadUri failed: " + name, t);
        }
        return null;
    }

    private boolean deleteDownloadedFile(String rawName) {
        String name = safeBaseName(rawName);
        if (name.isEmpty()) return false;
        boolean deleted = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Uri uri = findDownloadUriByName(name);
            if (uri != null) {
                try {
                    deleted = getContentResolver().delete(uri, null, null) > 0;
                } catch (Throwable t) {
                    Log.w(TAG, "delete media failed: " + name, t);
                }
            }
        } else {
            File f = new File(legacyDownloadDir(), name);
            deleted = f.exists() && f.delete();
        }
        return deleted;
    }

    private void doOpenDownload(String id, String rawName) {
        String name = safeBaseName(rawName);
        String action = "open";
        boolean ok = false;
        String msg = "";
        try {
            if (name.isEmpty()) throw new IOException("文件名为空");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                Uri uri = findDownloadUriByName(name);
                if (uri == null) throw new IOException("找不到文件（可能已被删除）");
                String mime = mimeOf(name);
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri, mime);
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    startActivity(view);
                    ok = true;
                    msg = "已打开";
                } catch (ActivityNotFoundException noViewer) {
                    // RAW 等格式可能没有直接查看器：退回到系统「分享/打开方式」选择器
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(mime);
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(send, "选择打开方式"));
                        ok = true;
                        msg = "没有直接查看器，已调起打开方式";
                    } catch (ActivityNotFoundException noChooser) {
                        msg = "手机上还没有能打开 " + name.substring(name.lastIndexOf('.') + 1).toUpperCase() + " 的应用";
                    }
                }
            } else {
                File f = new File(legacyDownloadDir(), name);
                if (!f.exists()) throw new IOException("找不到文件（可能已被删除）");
                msg = "Android 10 以下请到文件管理器打开：" + f.getAbsolutePath();
            }
        } catch (Throwable t) {
            ok = false;
            msg = t.getMessage() == null || t.getMessage().isEmpty() ? t.getClass().getSimpleName() : t.getMessage();
        }
        evalJs("window.__lutNative && window.__lutNative.onFileAction("
                + quote(id) + "," + ok + "," + quote(action) + "," + quote(name) + "," + quote(msg) + ")");
    }

    private static String quote(String s) {
        return JSONObject.quote(s == null ? "" : s);
    }

    private void evalJs(final String js) {
        runOnUiThread(() -> {
            if (webView != null) {
                try {
                    webView.evaluateJavascript(js, null);
                } catch (Throwable t) {
                    Log.w(TAG, "evaluateJavascript failed", t);
                }
            }
        });
    }

    private String doHttp(String method, String url, String headersJson, String bodyBase64) {
        HttpURLConnection conn = null;
        int status = 0;
        boolean ok = false;
        String error = "";
        String b64 = "";
        try {
            if (url == null || url.isEmpty()) throw new IOException("url empty");
            URL u = new URL(url);
            String m = (method == null || method.isEmpty()) ? "GET" : method.toUpperCase();
            conn = openCameraAwareConnection(u);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod(m);
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "ImagingEdge4Linux");
            applyHeaders(conn, headersJson);

            byte[] body = null;
            if (bodyBase64 != null && !bodyBase64.isEmpty()) {
                body = Base64.decode(bodyBase64, Base64.DEFAULT);
            }
            if (body != null && body.length > 0 && !"GET".equals(m) && !"HEAD".equals(m)) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                OutputStream os = conn.getOutputStream();
                try {
                    os.write(body);
                    os.flush();
                } finally {
                    try { os.close(); } catch (Throwable ignored) {}
                }
            }

            status = conn.getResponseCode();
            InputStream is = null;
            if (status >= 200 && status < 300) {
                is = conn.getInputStream();
            } else {
                is = conn.getErrorStream();
            }
            byte[] resp;
            if (is == null) {
                resp = new byte[0];
            } else {
                try {
                    resp = readLimited(is, MAX_HTTP_BYTES);
                } finally {
                    try { is.close(); } catch (Throwable ignored) {}
                }
            }
            b64 = Base64.encodeToString(resp, Base64.NO_WRAP);
            ok = status >= 200 && status < 300;
            if (!ok) error = "HTTP " + status;
        } catch (Throwable t) {
            error = t.getClass().getSimpleName() + ": " + (t.getMessage() == null ? "" : t.getMessage());
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Throwable ignored) {}
            }
        }

        try {
            JSONObject p = new JSONObject();
            p.put("ok", ok);
            p.put("status", status);
            p.put("base64", b64);
            p.put("error", error);
            return p.toString();
        } catch (Throwable t) {
            return "{\"ok\":false,\"status\":" + status + ",\"base64\":\"\",\"error\":\"payload build failed\"}";
        }
    }

    private static void applyHeaders(HttpURLConnection conn, String headersJson) {
        if (headersJson == null || headersJson.isEmpty()) return;
        try {
            JSONObject h = new JSONObject(headersJson);
            Iterator<String> it = h.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (k == null || k.isEmpty() || k.equalsIgnoreCase("Accept-Encoding")) continue;
                String v = h.optString(k, "");
                conn.setRequestProperty(k, v);
            }
        } catch (Throwable ignored) {}
    }

    private static String sanitizeFileName(String raw) {
        String name = raw == null ? "" : raw.trim();
        name = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
        while (name.startsWith(".")) name = name.substring(1);
        if (name.isEmpty()) name = "photo.arw";
        if (name.length() > 120) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 12) {
                name = name.substring(0, 120 - (name.length() - dot)) + name.substring(dot);
            } else {
                name = name.substring(0, 120);
            }
        }
        return name;
    }

    private void evalDownloadProgress(String id, long downloaded, long total) {
        String js = "window.__lutNative && window.__lutNative.onDownloadProgress && window.__lutNative.onDownloadProgress("
                + quote(id) + "," + downloaded + "," + total + ")";
        evalJs(js);
    }

    private void evalDownload(String id, boolean ok, String savedPath, long bytes, String error) {
        String js = "window.__lutNative && window.__lutNative.onDownload("
                + quote(id) + "," + (ok ? "true" : "false") + ","
                + quote(savedPath) + "," + bytes + "," + quote(error) + ")";
        evalJs(js);
    }

    private void doDownload(String id, String url, String fileName, String headersJson) {
        HttpURLConnection conn = null;
        InputStream in = null;
        OutputStream out = null;
        Uri outUri = null;
        long bytes = 0;
        long total = -1;
        String saved = "";
        String error = "";
        String name = sanitizeFileName(fileName);
        try {
            if (url == null || url.isEmpty()) throw new IOException("url empty");
            URL u = new URL(url);
            conn = openCameraAwareConnection(u);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "ImagingEdge4Linux");
            applyHeaders(conn, headersJson);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) throw new IOException("HTTP " + status);
            total = conn.getContentLengthLong();
            in = new BufferedInputStream(conn.getInputStream(), 65536);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mimeOf(name));
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/A7CLUT");
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                outUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (outUri == null) throw new IOException("无法创建下载文件");
                out = getContentResolver().openOutputStream(outUri);
                if (out == null) throw new IOException("无法打开下载文件");
            } else {
                File base = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (base == null) base = getFilesDir();
                File dir = new File(base, "A7CLUT");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建下载目录");
                File f = new File(dir, name);
                saved = f.getAbsolutePath();
                out = new BufferedOutputStream(new FileOutputStream(f), 65536);
            }

            byte[] buf = new byte[65536];
            int n;
            long lastTick = 0;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                bytes += n;
                long now = SystemClock.uptimeMillis();
                if (now - lastTick >= 400) {
                    lastTick = now;
                    evalDownloadProgress(id, bytes, total);
                }
            }
            out.flush();
            out.close();
            out = null;
            in.close();
            in = null;

            if (outUri != null) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(outUri, done, null, null);
                String actualName = name;
                Cursor c = null;
                try {
                    c = getContentResolver().query(outUri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null);
                    if (c != null && c.moveToFirst()) {
                        String s = c.getString(0);
                        if (s != null && !s.isEmpty()) actualName = s;
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (c != null) {
                        try { c.close(); } catch (Throwable ignored) {}
                    }
                }
                saved = "下载/A7CLUT/" + actualName;
            }
            if (bytes <= 0) throw new IOException("下载内容为空");
        } catch (Throwable t) {
            error = t.getClass().getSimpleName() + ": " + (t.getMessage() == null ? "" : t.getMessage());
            if (outUri != null) {
                try { getContentResolver().delete(outUri, null, null); } catch (Throwable ignored) {}
            }
        } finally {
            if (out != null) { try { out.close(); } catch (Throwable ignored) {} }
            if (in != null) { try { in.close(); } catch (Throwable ignored) {} }
            if (conn != null) { try { conn.disconnect(); } catch (Throwable ignored) {} }
        }
        evalDownload(id, error.isEmpty(), saved, bytes, error);
    }

    private void startPick(final String id, final String kind) {
        runOnUiThread(() -> {
            synchronized (pickLock) {
                if (pickBusy) {
                    deliverPick(id, false, "", "", "busy");
                    return;
                }
                pickBusy = true;
                pendingPickId = id;
                pendingPickKind = kind;
            }
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            if ("image".equals(kind)) {
                intent.setType("image/*");
            } else {
                intent.setType("*/*");
            }
            try {
                startActivityForResult(intent, REQ_PICK);
            } catch (Throwable t) {
                synchronized (pickLock) {
                    pickBusy = false;
                    pendingPickId = null;
                }
                deliverPick(id, false, "", "", "无法打开文件选择器：" + t.getMessage());
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_QR) {
            String qrId = pendingQrId;
            pendingQrId = null;
            if (qrId != null) {
                if (resultCode == RESULT_OK && data != null) {
                    String text = data.getStringExtra(QrScanActivity.EXTRA_TEXT);
                    deliverQr(qrId, text != null, text == null ? "" : text, text == null ? "未识别到二维码" : "");
                } else {
                    deliverQr(qrId, false, "", "cancelled");
                }
            }
            return;
        }
        if (requestCode == REQ_WIFI) {
            String wifiId = pendingWifiId;
            pendingWifiId = null;
            if (wifiId != null) {
                if (resultCode == RESULT_OK) deliverWifi(wifiId, true, "已添加并连接 Wi-Fi「" + pendingWifiSsid + "」");
                else deliverWifi(wifiId, false, "已取消添加 Wi-Fi「" + pendingWifiSsid + "」");
            }
            return;
        }
        if (requestCode == REQ_UI_ZIP) {
            String uiId = pendingUiZipId;
            pendingUiZipId = null;
            Uri uri = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
            if (uiId == null) return;
            if (uri == null) {
                deliverUiImport(uiId, false, 0, "cancelled");
                return;
            }
            if (ioExecutor == null) return;
            ioExecutor.execute(() -> importUiZip(uiId, uri));
            return;
        }
        if (requestCode != REQ_PICK) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        final String id;
        final String kind;
        synchronized (pickLock) {
            id = pendingPickId;
            kind = pendingPickKind;
            pendingPickId = null;
            pickBusy = false;
        }
        Uri uri = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
        if (uri == null) {
            deliverPick(id, false, "", "", "cancelled");
            return;
        }
        if (ioExecutor == null) return;
        ioExecutor.execute(() -> {
            String name = "image".equals(kind) ? "image.jpg" : "pack.bin";
            String b64 = "";
            String error = "";
            try {
                name = queryDisplayName(uri, kind);
                byte[] bytes;
                if ("image".equals(kind)) {
                    // 图片不做 8MB 文件大小限制：按需采样解码 + 处理 EXIF 方向 + 缩到安全尺寸再返回
                    bytes = readImageForPreview(uri);
                } else {
                    try (InputStream in = getContentResolver().openInputStream(uri)) {
                        if (in == null) throw new IOException("无法打开所选文件");
                        bytes = readLimited(in, MAX_PICK_BYTES);
                    }
                }
                b64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
            } catch (Throwable t) {
                error = t.getMessage() == null ? t.toString() : t.getMessage();
            }
            boolean ok = error.isEmpty();
            deliverPick(id, ok, name, b64, ok ? "" : error);
        });
    }

    /**
     * 读取本地图片作为滤镜预览图：不限制原文件大小，按需采样解码避免 OOM，
     * 应用 EXIF 方向并缩到 MAX_CUSTOM_IMAGE_SIDE 后返回 JPEG 字节（传回 JS 再自动压到本地可存大小）。
     */
    private byte[] readImageForPreview(Uri uri) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("无法打开所选图片");
            BitmapFactory.decodeStream(in, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            throw new IOException("无法识别图片尺寸，请换一张 JPG / PNG / WebP");
        }
        int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
        int sample = 1;
        while (maxSide / (sample * 2) >= MAX_CUSTOM_IMAGE_SIDE) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bmp;
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("无法打开所选图片");
            bmp = BitmapFactory.decodeStream(in, null, opts);
        }
        if (bmp == null) throw new IOException("图片解码失败（文件可能损坏或格式不支持）");

        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in != null) {
                ExifInterface exif = new ExifInterface(in);
                orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            }
        } catch (Throwable ignored) {}
        Matrix matrix = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: matrix.setScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: matrix.setRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: matrix.setRotate(180); matrix.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: matrix.setRotate(90); matrix.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_90: matrix.setRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: matrix.setRotate(-90); matrix.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_270: matrix.setRotate(-90); break;
            default: break;
        }
        if (!matrix.isIdentity()) {
            Bitmap transformed = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), matrix, true);
            if (transformed != bmp) bmp.recycle();
            bmp = transformed;
        }
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        double scale = Math.min(1.0, (double) MAX_CUSTOM_IMAGE_SIDE / Math.max(w, h));
        if (scale < 1.0) {
            int nw = Math.max(1, (int) Math.round(w * scale));
            int nh = Math.max(1, (int) Math.round(h * scale));
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
            if (scaled != bmp) bmp.recycle();
            bmp = scaled;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 92, out);
        bmp.recycle();
        byte[] data = out.toByteArray();
        if (data.length == 0) throw new IOException("图片压缩失败");
        return data;
    }

    private String queryDisplayName(Uri uri, String kind) {
        String fallback = "image".equals(kind) ? "image.jpg" : "pack.bin";
        try {
            android.database.Cursor c = getContentResolver().query(
                    uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null) {
                try {
                    if (c.moveToFirst()) {
                        int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        if (idx >= 0) {
                            String n = c.getString(idx);
                            if (n != null && !n.trim().isEmpty()) return n.trim();
                        }
                    }
                } finally {
                    c.close();
                }
            }
        } catch (Throwable ignored) {}
        String last = uri.getLastPathSegment();
        if (last != null && !last.trim().isEmpty()) {
            int slash = last.lastIndexOf('/');
            return slash >= 0 ? last.substring(slash + 1) : last;
        }
        return fallback;
    }

    private void deliverPick(final String id, final boolean ok, final String name,
                             final String base64, final String error) {
        String js = "window.__lutNative && window.__lutNative.onFilePicked("
                + quote(id) + "," + (ok ? "true" : "false") + ","
                + quote(name) + "," + quote(base64) + "," + quote(error) + ")";
        evalJs(js);
    }

    private void deliverUiImport(final String id, final boolean ok, final int count, final String error) {
        String js = "window.__lutNative && window.__lutNative.onUiImported("
                + quote(id) + "," + (ok ? "true" : "false") + "," + count + "," + quote(error) + ")";
        evalJs(js);
    }

    private void deliverUiCleared(final String id, final boolean ok, final String error) {
        String js = "window.__lutNative && window.__lutNative.onUiCleared("
                + quote(id) + "," + (ok ? "true" : "false") + "," + quote(error) + ")";
        evalJs(js);
    }

    private File externalUiDir() {
        File base = getExternalFilesDir(null);
        if (base == null) base = getFilesDir();
        return new File(base, "ui");
    }

    private void importUiZip(final String id, final Uri uri) {
        String error = "";
        int count = 0;
        File base = getExternalFilesDir(null);
        if (base == null) base = getFilesDir();
        File uiDir = new File(base, "ui");
        File tmpDir = new File(base, "ui_import_tmp");
        File bakDir = new File(base, "ui_prev");
        try {
            deleteRecursive(tmpDir);
            deleteRecursive(bakDir);
            if (!tmpDir.mkdirs() && !tmpDir.isDirectory()) throw new IOException("无法创建临时目录");
            String tmpCanon = tmpDir.getCanonicalPath() + File.separator;
            InputStream raw = getContentResolver().openInputStream(uri);
            if (raw == null) throw new IOException("无法打开所选压缩包");
            long total = 0;
            try (ZipInputStream zin = new ZipInputStream(new BufferedInputStream(raw))) {
                byte[] buf = new byte[8192];
                ZipEntry e;
                while ((e = zin.getNextEntry()) != null) {
                    if (e.isDirectory()) continue;
                    String name = e.getName() == null ? "" : e.getName().replace('\\', '/');
                    while (name.startsWith("./")) name = name.substring(2);
                    if (name.startsWith("/") || name.isEmpty()) continue;
                    if (name.startsWith("__MACOSX/") || name.equals(".DS_Store") || name.endsWith("/.DS_Store")) continue;
                    if (name.startsWith("www/")) name = name.substring(4);
                    if (name.isEmpty()) continue;
                    String lower = name.toLowerCase(Locale.ROOT);
                    boolean allowed = lower.endsWith(".html") || lower.endsWith(".htm") || lower.endsWith(".css")
                            || lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".json")
                            || lower.endsWith(".svg") || lower.endsWith(".png") || lower.endsWith(".jpg")
                            || lower.endsWith(".jpeg") || lower.endsWith(".webp") || lower.endsWith(".gif")
                            || lower.endsWith(".bin") || lower.endsWith(".raw") || lower.endsWith(".woff")
                            || lower.endsWith(".woff2") || lower.endsWith(".ttf") || lower.endsWith(".txt");
                    if (!allowed) continue;
                    File out = new File(tmpDir, name);
                    String outCanon = out.getCanonicalPath();
                    if (!outCanon.startsWith(tmpCanon)) throw new IOException("压缩包路径非法：" + name);
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("无法创建目录");
                    if (++count > MAX_UI_FILES) throw new IOException("文件数量超过上限 " + MAX_UI_FILES);
                    long size = 0;
                    try (OutputStream os = new BufferedOutputStream(new FileOutputStream(out))) {
                        int n;
                        while ((n = zin.read(buf)) > 0) {
                            size += n;
                            total += n;
                            if (size > MAX_UI_FILE_BYTES) throw new IOException("单个文件过大：" + name);
                            if (total > MAX_UI_ZIP_BYTES) throw new IOException("压缩包解压后超过上限 32 MB");
                            os.write(buf, 0, n);
                        }
                    }
                    zin.closeEntry();
                }
            }
            if (count == 0) throw new IOException("压缩包里没有界面文件（需含 index.html）");
            if (!new File(tmpDir, "index.html").isFile()) {
                throw new IOException("压缩包缺少 index.html（请把 www 里的文件放在 zip 根目录）");
            }
            boolean hadUi = uiDir.exists();
            if (hadUi && !uiDir.renameTo(bakDir)) throw new IOException("无法备份旧界面目录");
            if (!tmpDir.renameTo(uiDir)) {
                if (hadUi) bakDir.renameTo(uiDir);
                throw new IOException("替换界面目录失败");
            }
            deleteRecursive(bakDir);
        } catch (Throwable t) {
            deleteRecursive(tmpDir);
            error = t.getMessage() == null ? t.toString() : t.getMessage();
            count = 0;
        }
        deliverUiImport(id, error.isEmpty(), count, error);
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (File k : kids) deleteRecursive(k);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static long[] countFiles(File dir) {
        long files = 0;
        long bytes = 0;
        File[] kids = dir.listFiles();
        if (kids != null) {
            for (File k : kids) {
                if (k.isDirectory()) {
                    long[] sub = countFiles(k);
                    files += sub[0];
                    bytes += sub[1];
                } else {
                    files += 1;
                    bytes += k.length();
                }
            }
        }
        return new long[]{files, bytes};
    }

    private static byte[] readLimited(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > limit) throw new IOException("文件/响应超过大小上限");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }
}