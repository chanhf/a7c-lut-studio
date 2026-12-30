import sys, time
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
import numpy as np
import arw_decode as AD
arw = r"D:\download\e52951ab1daa430b9bc7dbeb0bfc2c2e.arw"
t0=time.time()
lin = AD.decode_camera_linear(arw, scale=2)
print("decoded", lin.shape, lin.dtype, "sec", round(time.time()-t0,2), "min/max/mean", float(lin.min()), float(lin.max()), float(lin.mean()))
flip = AD.orientation_flip(arw)
print("flip", flip)
k = {3:2,5:1,6:3}.get(flip,0)
if k: lin = np.ascontiguousarray(np.rot90(lin, k))
print("rotated", lin.shape, "sec", round(time.time()-t0,2))
np.save(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_s2.npy", lin.astype(np.float32)/np.float32(AD.FULL14))
print("saved npy")
