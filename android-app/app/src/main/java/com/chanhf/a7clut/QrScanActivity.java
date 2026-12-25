package com.chanhf.a7clut;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Log;
import android.util.Size;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.NotFoundException;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * 原生扫码页：Camera2 预览 + ZXing core 解码二维码（无需 Play 服务 / AndroidX）。
 * 结果通过 Intent extra "text" 返回给 MainActivity。
 */
public class QrScanActivity extends Activity {
    private static final String TAG = "A7CLut";
    public static final String EXTRA_TEXT = "text";
    private static final long DECODE_INTERVAL_MS = 140;

    private TextureView textureView;
    private OverlayView overlayView;
    private TextView hintView;

    private HandlerThread bgThread;
    private Handler bgHandler;
    private Handler mainHandler;

    private CameraManager cameraManager;
    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private ImageReader imageReader;
    private String cameraId;
    private int sensorOrientation = 90;
    private Size previewSize = new Size(1280, 720);
    private Size analyzeSize = new Size(1280, 720);

    private final MultiFormatReader reader = new MultiFormatReader();
    private long lastDecodeAt = 0;
    private volatile boolean finished = false;
    private boolean surfaceReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        mainHandler = new Handler(getMainLooper());
        bgThread = new HandlerThread("QrDecode");
        bgThread.start();
        bgHandler = new Handler(bgThread.getLooper());

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        textureView = new TextureView(this);
        textureView.setSurfaceTextureListener(surfaceListener);
        root.addView(textureView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        overlayView = new OverlayView(this);
        root.addView(overlayView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        hintView = new TextView(this);
        hintView.setText("对准相机屏幕上的 Wi-Fi 二维码");
        hintView.setTextColor(Color.WHITE);
        hintView.setTextSize(16f);
        hintView.setGravity(Gravity.CENTER);
        hintView.setPadding(24, 36, 24, 24);
        hintView.setBackgroundColor(0x66000000);
        FrameLayout.LayoutParams hintLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintLp.gravity = Gravity.TOP;
        root.addView(hintView, hintLp);

        Button cancel = new Button(this);
        cancel.setText("取消扫码");
        cancel.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { finishWithResult(null); }
        });
        FrameLayout.LayoutParams cancelLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cancelLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        cancelLp.bottomMargin = 48;
        root.addView(cancel, cancelLp);

        setContentView(root);

        cameraManager = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, Arrays.asList(BarcodeFormat.QR_CODE));
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.CHARACTER_SET, "UTF-8");
        reader.setHints(hints);
        setupCameraInfo();
    }

    private void setupCameraInfo() {
        try {
            for (String id : cameraManager.getCameraIdList()) {
                CameraCharacteristics ch = cameraManager.getCameraCharacteristics(id);
                Integer facing = ch.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    cameraId = id;
                    Integer so = ch.get(CameraCharacteristics.SENSOR_ORIENTATION);
                    sensorOrientation = so == null ? 90 : so;
                    StreamConfigurationMap map = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                    if (map != null) {
                        Size bestPreview = chooseSize(map.getOutputSizes(SurfaceTexture.class), 1280, 720);
                        if (bestPreview != null) previewSize = bestPreview;
                        Size bestAnalyze = chooseSize(map.getOutputSizes(ImageFormat.YUV_420_888), 1280, 720);
                        if (bestAnalyze != null) analyzeSize = bestAnalyze;
                    }
                    break;
                }
            }
            if (cameraId == null) {
                // 没有后置相机时退回第一个相机
                String[] ids = cameraManager.getCameraIdList();
                if (ids.length > 0) cameraId = ids[0];
            }
        } catch (Exception e) {
            Log.w(TAG, "qr camera info fail", e);
        }
    }

    private static Size chooseSize(Size[] sizes, int targetW, int targetH) {
        if (sizes == null || sizes.length == 0) return null;
        Size best = null;
        long targetArea = (long) targetW * targetH;
        long bestScore = Long.MAX_VALUE;
        for (Size s : sizes) {
            int w = s.getWidth();
            int h = s.getHeight();
            if (w > 1920 || h > 1080) continue;
            long area = (long) w * h;
            // 优先接近 1280x720 且不高于 720p 的尺寸，保证解码帧足够快
            long score = Math.abs(area - targetArea);
            if (area > targetArea) score += targetArea;
            if (score < bestScore) { bestScore = score; best = s; }
        }
        if (best == null) {
            for (Size s : sizes) {
                long area = (long) s.getWidth() * s.getHeight();
                long score = Math.abs(area - targetArea);
                if (score < bestScore) { bestScore = score; best = s; }
            }
        }
        return best;
    }

    private final TextureView.SurfaceTextureListener surfaceListener = new TextureView.SurfaceTextureListener() {
        @Override public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
            surfaceReady = true;
            openCameraIfReady();
        }
        @Override public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {}
        @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
            surfaceReady = false;
            closeCamera();
            return true;
        }
        @Override public void onSurfaceTextureUpdated(SurfaceTexture surface) {}
    };

    private void openCameraIfReady() {
        if (!surfaceReady || cameraDevice != null || cameraId == null) return;
        try {
            cameraManager.openCamera(cameraId, stateCallback, mainHandler);
        } catch (CameraAccessException | SecurityException e) {
            Log.w(TAG, "qr openCamera fail", e);
            hintView.setText("无法打开相机：" + e.getMessage());
        }
    }

    private final CameraDevice.StateCallback stateCallback = new CameraDevice.StateCallback() {
        @Override public void onOpened(CameraDevice camera) {
            cameraDevice = camera;
            startPreview();
        }
        @Override public void onDisconnected(CameraDevice camera) {
            camera.close();
            cameraDevice = null;
        }
        @Override public void onError(CameraDevice camera, int error) {
            Log.w(TAG, "qr camera error " + error);
            camera.close();
            cameraDevice = null;
        }
    };

    private void startPreview() {
        try {
            SurfaceTexture st = textureView.getSurfaceTexture();
            if (st == null || cameraDevice == null) return;
            st.setDefaultBufferSize(previewSize.getWidth(), previewSize.getHeight());
            Surface previewSurface = new Surface(st);
            imageReader = ImageReader.newInstance(
                    analyzeSize.getWidth(), analyzeSize.getHeight(), ImageFormat.YUV_420_888, 2);
            imageReader.setOnImageAvailableListener(onImage, bgHandler);
            List<Surface> outputs = new ArrayList<>();
            outputs.add(previewSurface);
            outputs.add(imageReader.getSurface());
            cameraDevice.createCaptureSession(outputs, new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession session) {
                    captureSession = session;
                    try {
                        CaptureRequest.Builder b = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        b.addTarget(previewSurface);
                        b.addTarget(imageReader.getSurface());
                        b.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                        b.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
                        session.setRepeatingRequest(b.build(), null, mainHandler);
                    } catch (Exception e) {
                        Log.w(TAG, "qr repeating request fail", e);
                    }
                }
                @Override public void onConfigureFailed(CameraCaptureSession session) {
                    Log.w(TAG, "qr session configure failed");
                }
            }, mainHandler);
        } catch (Exception e) {
            Log.w(TAG, "qr startPreview fail", e);
        }
    }

    private final ImageReader.OnImageAvailableListener onImage = new ImageReader.OnImageAvailableListener() {
        @Override public void onImageAvailable(ImageReader ir) {
            Image img = null;
            try {
                img = ir.acquireLatestImage();
                if (img == null || finished) return;
                long now = SystemClock.elapsedRealtime();
                if (now - lastDecodeAt < DECODE_INTERVAL_MS) return;
                lastDecodeAt = now;
                int w = img.getWidth();
                int h = img.getHeight();
                byte[] luma = copyLuma(img);
                if (luma == null) return;
                byte[] oriented = luma;
                int dw = w;
                int dh = h;
                int deg = ((sensorOrientation % 360) + 360) % 360;
                if (deg == 90) { oriented = rotate90(luma, w, h); dw = h; dh = w; }
                else if (deg == 270) { oriented = rotate270(luma, w, h); dw = h; dh = w; }
                else if (deg == 180) { oriented = rotate180(luma, w, h); }
                PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(
                        oriented, dw, dh, 0, 0, dw, dh, false);
                BinaryBitmap bitmap = new BinaryBitmap(new HybridBinarizer(source));
                try {
                    Result result = reader.decodeWithState(bitmap);
                    if (result != null && result.getText() != null) {
                        final String text = result.getText();
                        if (!finished) {
                            finished = true;
                            Log.i(TAG, "qr decoded len=" + text.length());
                            mainHandler.post(new Runnable() {
                                @Override public void run() { finishWithResult(text); }
                            });
                        }
                    }
                } catch (NotFoundException e) {
                    reader.reset();
                } catch (Exception e) {
                    reader.reset();
                }
            } catch (Exception e) {
                Log.w(TAG, "qr decode frame error", e);
            } finally {
                if (img != null) {
                    try { img.close(); } catch (Exception ignored) {}
                }
            }
        }
    };

    private static byte[] copyLuma(Image img) {
        try {
            Image.Plane plane = img.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int w = img.getWidth();
            int h = img.getHeight();
            int rowStride = plane.getRowStride();
            int pixelStride = plane.getPixelStride();
            byte[] out = new byte[w * h];
            if (pixelStride == 1 && rowStride == w) {
                buf.position(0);
                buf.get(out, 0, w * h);
                return out;
            }
            int pos = buf.position();
            for (int y = 0; y < h; y += 1) {
                int rowStart = pos + y * rowStride;
                if (rowStart + w > buf.limit()) break;
                buf.position(rowStart);
                buf.get(out, y * w, w);
            }
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] rotate90(byte[] src, int w, int h) {
        byte[] dst = new byte[w * h];
        for (int y = 0; y < h; y += 1) {
            int row = y * w;
            for (int x = 0; x < w; x += 1) {
                dst[x * h + (h - 1 - y)] = src[row + x];
            }
        }
        return dst;
    }

    private static byte[] rotate270(byte[] src, int w, int h) {
        byte[] dst = new byte[w * h];
        for (int y = 0; y < h; y += 1) {
            int row = y * w;
            for (int x = 0; x < w; x += 1) {
                dst[(w - 1 - x) * h + y] = src[row + x];
            }
        }
        return dst;
    }

    private static byte[] rotate180(byte[] src, int w, int h) {
        byte[] dst = new byte[w * h];
        for (int y = 0; y < h; y += 1) {
            int row = y * w;
            for (int x = 0; x < w; x += 1) {
                dst[(h - 1 - y) * w + (w - 1 - x)] = src[row + x];
            }
        }
        return dst;
    }

    private void finishWithResult(String text) {
        if (text != null) {
            Intent data = new Intent();
            data.putExtra(EXTRA_TEXT, text);
            setResult(RESULT_OK, data);
        } else {
            setResult(RESULT_CANCELED);
        }
        closeCamera();
        finish();
    }

    private void closeCamera() {
        try { if (captureSession != null) captureSession.close(); } catch (Exception ignored) {}
        captureSession = null;
        try { if (cameraDevice != null) cameraDevice.close(); } catch (Exception ignored) {}
        cameraDevice = null;
        try { if (imageReader != null) imageReader.close(); } catch (Exception ignored) {}
        imageReader = null;
    }

    @Override
    protected void onResume() {
        super.onResume();
        openCameraIfReady();
    }

    @Override
    protected void onPause() {
        closeCamera();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        closeCamera();
        try { reader.reset(); } catch (Exception ignored) {}
        if (bgThread != null) bgThread.quitSafely();
        super.onDestroy();
    }

    /** 半透明遮罩 + 中央扫码框与四角标记 */
    private static class OverlayView extends View {
        private final Paint dimPaint = new Paint();
        private final Paint framePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint cornerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF hole = new RectF();

        OverlayView(Context context) {
            super(context);
            dimPaint.setColor(0x99000000);
            framePaint.setColor(0xCCFFFFFF);
            framePaint.setStyle(Paint.Style.STROKE);
            framePaint.setStrokeWidth(dp(2));
            cornerPaint.setColor(0xFF4CC9C0);
            cornerPaint.setStyle(Paint.Style.STROKE);
            cornerPaint.setStrokeWidth(dp(4));
            cornerPaint.setStrokeCap(Paint.Cap.ROUND);
        }

        private float dp(float v) {
            return v * getResources().getDisplayMetrics().density;
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            float side = Math.min(w, h) * 0.66f;
            float left = (w - side) / 2f;
            float top = (h - side) / 2f;
            hole.set(left, top, left + side, top + side);
            canvas.drawRect(0, 0, w, hole.top, dimPaint);
            canvas.drawRect(0, hole.bottom, w, h, dimPaint);
            canvas.drawRect(0, hole.top, hole.left, hole.bottom, dimPaint);
            canvas.drawRect(hole.right, hole.top, w, hole.bottom, dimPaint);
            canvas.drawRoundRect(hole, dp(14), dp(14), framePaint);
            float c = dp(26);
            float o = dp(3);
            // 四角强调
            canvas.drawLine(hole.left + o, hole.top + c, hole.left + o, hole.top + o, cornerPaint);
            canvas.drawLine(hole.left + o, hole.top + o, hole.left + c, hole.top + o, cornerPaint);
            canvas.drawLine(hole.right - o, hole.top + c, hole.right - o, hole.top + o, cornerPaint);
            canvas.drawLine(hole.right - o, hole.top + o, hole.right - c, hole.top + o, cornerPaint);
            canvas.drawLine(hole.left + o, hole.bottom - c, hole.left + o, hole.bottom - o, cornerPaint);
            canvas.drawLine(hole.left + o, hole.bottom - o, hole.left + c, hole.bottom - o, cornerPaint);
            canvas.drawLine(hole.right - o, hole.bottom - c, hole.right - o, hole.bottom - o, cornerPaint);
            canvas.drawLine(hole.right - o, hole.bottom - o, hole.right - c, hole.bottom - o, cornerPaint);
        }
    }
}