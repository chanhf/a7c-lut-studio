import sys
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
import numpy as np
from PIL import Image
import backend_render as br
src = r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_s4.npy"
arr = np.load(src).astype(np.float32)
h, w = arr.shape[:2]
maxw, maxh = 480, 360
scale = min(maxw / w, maxh / h)
nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
print("src", arr.shape, "->", (nh, nw))
out = np.empty((nh, nw, 3), dtype=np.float32)
for c in range(3):
    ch = Image.fromarray(arr[:, :, c], mode="F").resize((nw, nh), Image.Resampling.BOX)
    out[:, :, c] = np.asarray(ch, dtype=np.float32)
print("resized min/max/mean", float(out.min()), float(out.max()), float(out.mean()))
np.save(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_480.npy", out)
stock = br._stock_look(); adj = br._clamp_adjust({})
rgb8 = br._render_base(out, stock, adj, (nh, nw, 3))
Image.fromarray(rgb8, mode="RGB").save(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_stock_preview.jpg", "JPEG", quality=90)
q = np.clip(np.round(out.astype(np.float64) * 16383.0), -32768, 32767).astype("<i2")
import struct
asset = r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\app\src\main\assets\www\assets\monitor.raw"
with open(asset, "wb") as f:
    f.write(b"ZVCRAW01" + struct.pack("<III", nw, nh, 0))
    f.write(q.tobytes())
print("wrote", asset, "size", 20 + q.nbytes, "q range", int(q.min()), int(q.max()))
