// ============================================================
//  A7C LUT Studio · 全局参数配置（想改参数先看这里）
//  UI 的布局/颜色/尺寸在 css/tokens.css，滤镜算法参数在下方 preview。
// ============================================================
export const LutConfig = {
  appName: '索创',
  version: '0.3.21',
  author: 'Evan',

  // 默认走 jsDelivr CDN（GitHub raw 在国内常被墙/超时）。
  // 支持：index.json 直链 / packs 目录 / Cloudflare Pages 根地址 / GitHub 仓库、tree、blob、raw 链接（自动转 jsDelivr + raw 回退）。
  defaultLibraryUrl: 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/',
  legacyLibraryUrls: [
    'https://cdn.jsdelivr.net/gh/chanhf/zvc-lut-library@main/index.json',
    'https://raw.githubusercontent.com/chanhf/zvc-lut-library/main/index.json',
  ],

  preview: {
    asset: './assets/monitor.jpg',          // sRGB 回退/占位预览图
    linearAsset: './assets/monitor_2k.raw', // 内置预览图：ARW 预解码 camera-linear 2560×1440（ZVCRAW01，16 位）
    linearFallbackAsset: './assets/monitor.raw', // 480×321 轻量 camera-linear，WebGL 不可用时回退
    renderer: 'webgl',                      // webgl=2K GPU 渲染；cpu=强制 CPU（调试）
    maxWidth: 1600,                         // sRGB 自定义图 CPU 预览最大宽度
    maxHeight: 1200,
    defaultStrength: 1.0,                   // 默认强度 0..1
    strengthStep: 0.01,
    renderDebounceMs: 60,                   // CPU 防抖
    glDebounceMs: 16,                       // WebGL 2K 防抖（拖动强度条时即时响应）
    enableGrid: true,                       // 是否应用 405 网格
  },

  local: {
    bundledPack: './assets/default-18.bin', // 内置示例 ZVLOOK01 包
    bundledName: '内置示例（18 Look）',
    maxPackBytes: 65536,
    maxLooks: 18,
    storagePrefix: 'a7clut.pack.',
    builtinOverrideKey: 'a7clut.builtinPack.v1',
    orderKey: 'a7clut.packOrder.v1',
    cameraOrderKey: 'a7clut.cameraPackOrder.v1',
  },

  library: {
    timeoutMs: 15000,
    maxDownloadBytes: 1048576,
  },

  // 版本更新：读取 GitHub 最新 Release（有新版本时用浏览器打开 APK 下载地址）
  update: {
    repo: 'chanhf/a7c-lut-studio',
    apiUrl: 'https://api.github.com/repos/chanhf/a7c-lut-studio/releases/latest',
    releasePageUrl: 'https://github.com/chanhf/a7c-lut-studio/releases/latest',
    downloadBase: 'https://github.com/chanhf/a7c-lut-studio/releases/download',
    timeoutMs: 12000,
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
    browsePageCount: 200,   // 每次 ContentDirectory Browse 请求条数（原厂 Imaging Edge 也是 200）
    browseSort: '',         // 保持空 SortCriteria（A7C 真机传非空会 Browse 失败）；最新在前改由尾部倒读保证
    browseConcurrency: 3,   // 按日期目录并发读取数（加速相册首屏与后续补齐）
    maxItems: 1200,         // 最多读取照片数上限，防止递归失控
    thumbConcurrency: 8,    // 缩略图并发加载数（网页直连失败时的原生桥回退并发）
    pageSize: 120,          // 相册网格一次渲染的卡片数（点“加载更多”追加）
  },

  monitor: {
    storageKey: 'a7clut.monitorImage.v1', // 自定义预览图（dataURL）存这里
    nameKey: 'a7clut.monitorImageName.v1',
    maxStoredSide: 960,                    // 保存自定义预览图时的长边上限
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