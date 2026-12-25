# 在线滤镜库模板（library-template）

把本目录原样上传到 GitHub 仓库根目录，或 Cloudflare Pages 项目根目录，App 的「在线滤镜库」就能读取。

## 最快用法：GitHub 仓库

1. 新建仓库，例如 `chanhf/zvc-lut-library`（public，默认分支 `main`）。
2. 把本目录里的 `index.json` 和 `default-18.bin` 上传到仓库根目录。
3. App → 设置 → 滤镜库地址填下面任意一种，保存后回到在线滤镜库点「加载」：
   - 默认地址（正好是这个名字时不用改）：`https://raw.githubusercontent.com/chanhf/zvc-lut-library/main/index.json`
   - 你的仓库根地址：`https://github.com/<用户名>/<仓库名>`（会自动尝试 `main` / `master` 的 `index.json`）
   - 仓库子目录：`https://github.com/<用户名>/<仓库名>/tree/main/<子目录>`
   - raw 直链：`https://raw.githubusercontent.com/<用户名>/<仓库名>/main/index.json`

> 注意：App 里默认的滤镜库地址是占位地址 `https://raw.githubusercontent.com/chanhf/zvc-lut-library/main/index.json`，仓库还没建时会 404，在设置里改成你自己的地址即可。raw.githubusercontent.com 有几分钟缓存，更新 `index.json` 后稍等再点「加载」。

## 可选：Cloudflare Pages（免服务器、国内访问通常更快）

1. 把本目录上传到一个 GitHub 仓库。
2. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git，选这个仓库，构建命令留空，输出目录填 `/`（或仓库根目录）。
3. 部署完成后得到 `https://<项目名>.pages.dev`，把它填进 App 的设置 → 滤镜库地址即可（会自动读取 `<根地址>/index.json`）。

## 添加自己的滤镜包

1. 把 `.bin` 文件（ZVLOOK01，≤ 64 KB，最多 18 个 Look）放到本目录，例如 `my-film.bin`。
2. 在 `index.json` 的 `packs` 里加一项：

```json
{
  "name": "my-film",
  "title": "我的胶片感",
  "description": "一句话介绍",
  "author": "你的名字",
  "file": "my-film.bin",
  "size": 12345,
  "sha256": "64位小写sha256",
  "tags": ["胶片", "人像"]
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | 建议 | 本地保存的文件名主干（不含 `.bin`）；下载后导入本机时用这个名字做同名覆盖判断，建议与 `file` 去掉 `.bin` 后一致 |
| `title` | 否 | 列表显示名称，缺省用 `name` |
| `description` | 否 | 列表简介 |
| `author` | 否 | 作者 |
| `file` | 是 | `.bin` 相对路径（相对 `index.json`）或绝对 URL |
| `size` | 否 | 字节数；填了会校验大小，不一致会拒绝导入 |
| `sha256` | 否 | 文件 SHA-256（小写）；填了会校验哈希 |
| `tags` | 否 | 字符串数组，列表里显示为标签 |
| `cover` | 否 | 预留字段，当前界面不显示封面 |

`packs` 也可以直接写字符串数组，例如 `["my-film.bin"]`，此时自动用文件名作为名称。

## 校验与限制

- 单包下载上限 1 MB；导入后按 ZVLOOK01 格式与 CRC 校验，坏包不会写入本机。
- 下载后若本机已有同名包，会先提示确认覆盖。
- 改完 `index.json` 后可在 App「设置 → 测试地址」确认可访问（会显示标题、包数和实际读取的 URL）。