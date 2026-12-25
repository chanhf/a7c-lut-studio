import numpy as np, struct, time
from PIL import Image
src = r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_s2.npy"
out_path = r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\app\src\main\assets\www\assets\monitor_4k.raw"
arr = np.load(src).astype(np.float32)
h, w = arr.shape[:2]
TW, TH = 3840, 2160
scale = max(TW / w, TH / h)
rw, rh = int(round(w * scale)), int(round(h * scale))
print("src", (w,h), "resize", (rw,rh), "scale", round(scale,4))
t0=time.time()
res = np.empty((rh, rw, 3), dtype=np.float32)
for c in range(3):
    ch = Image.fromarray(arr[:, :, c], mode="F").resize((rw, rh), Image.Resampling.LANCZOS)
    res[:, :, c] = np.asarray(ch, dtype=np.float32)
print("resized", round(time.time()-t0,2), "sec range", float(res.min()), float(res.max()))
y0 = (rh - TH) // 2
x0 = (rw - TW) // 2
crop = res[y0:y0+TH, x0:x0+TW]
print("crop", crop.shape, "range", float(crop.min()), float(crop.max()), "mean", float(crop.mean()))
q = np.clip(np.round(crop.astype(np.float64) * 16383.0), -32768, 32767).astype("<i2")
q_bytes = q.tobytes()
with open(out_path, "wb") as f:
    # flags=1：字节平面重排（高字节平面 + 低字节平面），无损且 APK 内更容易压缩
    f.write(b"ZVCRAW01" + struct.pack("<III", TW, TH, 1))
    f.write(q_bytes[1::2])
    f.write(q_bytes[0::2])
print("wrote", out_path, "size", 20 + len(q_bytes), "q min/max", int(q.min()), int(q.max()))
# also save 960 preview JPEG rendered stock via backend if available
import sys
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
import backend_render as br
small = crop[::4, ::4].astype(np.float64)  # 540x960
rgb8 = br._render_base(small, br._stock_look(), br._clamp_adjust({}), small.shape)
Image.fromarray(rgb8, mode="RGB").save(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_4k_stock_preview.jpg", quality=90)
print("wrote stock preview")
