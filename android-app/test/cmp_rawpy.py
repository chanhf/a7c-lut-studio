import numpy as np, rawpy
arw = r"D:\download\e52951ab1daa430b9bc7dbeb0bfc2c2e.arw"
a = np.load(r"C:\Users\ccchf\Doubao\chats\2026-12-24\new-chat\A7C-LUT-App\test\monitor_linear_s2.npy")
with rawpy.imread(arw) as r:
    x = r.postprocess(output_color=rawpy.ColorSpace.raw, use_camera_wb=True, no_auto_bright=True, half_size=True, gamma=(1,1), output_bps=16).astype(np.float32)/65535.0
print("shapes", a.shape, x.shape)
# sample grid away from edges
for (y,z) in [(500,500),(1000,1000),(1500,1500),(1000,2000),(300,2500)]:
    print((y,z), "rawpy*4", (x[y,z]*4).round(5), "arw", a[y,z].round(5), "ratio", ((x[y,z]*4)/(a[y,z]+1e-9)).round(3))
print("means", a.mean(axis=(0,1)), (x*4).mean(axis=(0,1)))
