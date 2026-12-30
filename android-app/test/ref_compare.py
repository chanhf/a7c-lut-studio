import sys, types, json
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
pil = types.ModuleType("PIL"); pil.Image = types.SimpleNamespace(); pil.ImageOps = types.SimpleNamespace()
sys.modules["PIL"] = pil
import numpy as np
import bundle, look_schema as ls, backend_render as br
data = open(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\default-18.bin","rb").read()
pack = bundle.parse_bundle(data); entries = pack["entries"]
colors = np.array([[128,128,128],[255,0,0],[0,255,0],[0,0,255],[64,128,192],[240,220,180],[20,30,40],[200,60,120]], dtype=np.uint8)
rot_t = [int(v) for v in ls._rot_model(list(ls.REFERENCE_T))]
def to_look(e):
    r = e["recipe"]
    if e["is_v2"]:
        coef8 = [int(b)+int(t) for b,t in zip(r["coef24"][:8], rot_t)]
    else:
        coef8 = list(r["coef"])
    return {"matrix": list(r["matrix"]), "gamma96": list(r["gamma96"]), "model_coef8": coef8,
            "grid_enabled": bool(r["grid_enabled"]), "grid": list(r["grid_1620"]) if r["grid_enabled"] else []}
for idx in [0,1,3,8,17]:
    e = entries[idx]; look = to_look(e)
    adj = {k:int(e[k]) for k in ("contrast","highlights","shadows","saturation","fade","strength10")}
    out = br.render_rgb(colors.reshape(1,-1,3), look, adj)
    print(f"#{idx+1} {e['name']} grid={look['grid_enabled']} coef8={look['model_coef8']} ::", " | ".join(f"{tuple(c)}→{tuple(o)}" for c,o in zip(colors.tolist(), out.reshape(-1,3).tolist())))
    out2 = br.render_rgb(colors.reshape(1,-1,3), look, dict(adj, strength10=5))
    print("  half", " | ".join(f"{tuple(o)}" for o in out2.reshape(-1,3).tolist()))
