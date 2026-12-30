import sys, time
sys.path.insert(0, r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\studio_ref")
import numpy as np, rawpy
arw = r"D:\download\e52951ab1daa430b9bc7dbeb0bfc2c2e.arw"
with rawpy.imread(arw) as r:
    print("raw size", r.sizes.raw_height, r.sizes.raw_width, "visible", r.raw_image_visible.shape, "flip", r.sizes.flip)
    print("black", r.black_level_per_channel, "white", r.camera_white_level_per_channel, "cam_wb", r.camera_whitebalance)
    t0=time.time()
    x = r.postprocess(output_color=rawpy.ColorSpace.raw, use_camera_wb=True, no_auto_bright=True, half_size=True, gamma=(1,1), output_bps=16)
    print("raw post half", x.shape, x.dtype, "sec", round(time.time()-t0,2), "min/max/mean", x.min(), x.max(), x.mean())
    print("sample", x[1000,1000], x[1000,1001])

