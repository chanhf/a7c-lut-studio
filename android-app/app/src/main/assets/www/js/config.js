// ============================================================
//  A7C LUT Studio · 全局参数配置（想改参数先看这里）
//  UI 的布局/颜色/尺寸在 css/tokens.css，滤镜算法参数在下方 preview。
// ============================================================
export const LutConfig = {
  appName: '索创',
  version: '0.2.9',
  author: 'Evan',

  // 默认走 jsDelivr CDN（GitHub raw 在国内常被墙/超时）。
  // 支持：index.json 直链 / Cloudflare Pages 根地址 / GitHub 仓库、tree、blob、raw 链接（自动转 jsDelivr + raw 回退）。
  defaultLibraryUrl: 'https://cdn.jsdelivr.net/gh/chanhf/zvc-lut-library@main/index.json',

  preview: {
    asset: './assets/monitor.jpg',          // sRGB 回退/占位监看图
    linearAsset: './assets/monitor_4k.raw', // 内置监看图：ARW 预解码 camera-linear 3840×2160（ZVCRAW01）
    linearFallbackAsset: './assets/monitor.raw', // 480×321 轻量 camera-linear，WebGL 不可用时回退
    renderer: 'webgl',                      // webgl=4K GPU 渲染；cpu=强制 CPU（调试）
    maxWidth: 1600,                         // sRGB 自定义图 CPU 预览最大宽度
    maxHeight: 1200,
    defaultStrength: 1.0,                   // 默认强度 0..1
    strengthStep: 0.01,
    renderDebounceMs: 60,                   // CPU 防抖
    glDebounceMs: 16,                       // WebGL 4K 防抖（拖动强度条时即时响应）
    enableGrid: true,                       // 是否应用 405 网格
  },

  local: {
    bundledPack: './assets/default-18.bin', // 内置示例 ZVLOOK01 包
    bundledName: '内置示例（18 Look）',
    maxPackBytes: 65536,
    maxLooks: 18,
    storagePrefix: 'a7clut.pack.',
  },

  library: {
    timeoutMs: 15000,
    maxDownloadBytes: 1048576,
  },

  camera: {
    defaultIp: '192.168.122.1',
    defaultPort: 7790,
    timeoutMs: 12000,
  },

  // DLNA 传图（参考 kalicyh/ImagingEdge-Next）：相机热点下 64321 端口
  transfer: {
    defaultIp: '192.168.122.1',
    defaultPort: 64321,
    timeoutMs: 15000,
    browsePageCount: 100,   // 每次 X_GetContentList / Browse 请求条数
    maxItems: 1200,         // 最多读取照片数上限，防止递归失控
    thumbConcurrency: 6,    // 缩略图并发加载数（网页直连失败时的原生桥回退并发）
    pageSize: 120,          // 相册网格一次渲染的卡片数（点“加载更多”追加）
  },

  monitor: {
    storageKey: 'a7clut.monitorImage.v1', // 自定义监看图（dataURL）存这里
    nameKey: 'a7clut.monitorImageName.v1',
    maxStoredSide: 960,                    // 保存自定义监看图时的长边上限
    jpegQuality: 0.86,
    maxDataUrlBytes: 1200000,              // 超过则提示换小图
  },

  storage: {
    libraryUrl: 'a7clut.libraryUrl',
    strength: 'a7clut.strength',
    compare: 'a7clut.compare',
    selection: 'a7clut.selection',
    camera: 'a7clut.camera',
    transfer: 'a7clut.transfer.v1',
    downloadRecords: 'a7clut.downloadRecords.v1',
  },
};