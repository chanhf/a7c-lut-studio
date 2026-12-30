import sys, types
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
import numpy as np
import bundle, backend_render as br
base = np.load(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_480.npy").astype(np.float64)
base.astype("<f4").tofile(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_480.f32")
stock = br._render_base(base, br._stock_look(), br._clamp_adjust({}), base.shape)
stock.tofile(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\stock_rgb.bin")
p = bundle.parse_bundle(open(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\default-18.bin","rb").read())
e = p["entries"][0]; r = e["recipe"]
look = {"matrix": list(r["matrix"]), "gamma96": list(r["gamma96"]), "model_coef8": list(r["coef"]), "grid_enabled": bool(r["grid_enabled"]), "grid": list(r["grid_1620"]) if r["grid_enabled"] else []}
adj = {k:int(e[k]) for k in ("contrast","highlights","shadows","saturation","fade","strength10")}
out = br._render_base(base, look, adj, base.shape)
out.tofile(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\look1_rgb.bin")
print("written", base.shape, stock.shape, out.shape, "stock mean", float(stock.mean()), "look1 mean", float(out.mean()))
