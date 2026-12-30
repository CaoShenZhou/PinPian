# 拼片 PinPian

拖入文件夹，从每个视频选取一段或多段，按指定顺序合并为竖版 MP4。所有视频都在本机处理。无需安装 Go、FFmpeg 或启动服务器。

## 下载免安装版

在 [最新发布页](https://github.com/CaoShenZhou/PinPian/releases/latest) 选择对应的 ZIP，解压后打开。GitHub 自动生成的 Source code 压缩包仅包含源码。

| 系统 | 下载文件 | 启动 |
| --- | --- | --- |
| Windows 10 / 11，Intel 或 AMD 64 位 | [Windows x64](https://github.com/CaoShenZhou/PinPian/releases/latest/download/PinPian-Windows-x64.zip) | 双击 `PinPian.exe` |
| Windows on ARM | [Windows ARM64](https://github.com/CaoShenZhou/PinPian/releases/latest/download/PinPian-Windows-ARM64.zip) | 双击 `PinPian.exe` |
| macOS 13 及以上，Apple 芯片或 Intel | [macOS 通用版](https://github.com/CaoShenZhou/PinPian/releases/latest/download/PinPian-macOS-Universal.zip) | 双击「双击打开拼片」 |

启动器将内嵌的剪辑页面写到当前用户的缓存目录，用默认浏览器打开。Windows 启动器未经代码签名，Mac 启动器为本地签名且未经 Apple 公证。也可以直接用近期版本的 Chrome 或 Edge 打开包内的 **拼片-Go离线版.html**。该文件可单独使用，处理视频时无需联网。具体可用的音视频编码取决于浏览器和操作系统。

## 剪辑流程

1. 拖入视频或整个文件夹。程序会搜索子文件夹，每批按文件名自然排序，并显示视频和片段数量。
2. 选中视频，每行对应一个片段。在「开始时间」「结束时间」中输入秒数（如 `12.5`）、分秒（如 `01:12.5`）或时分秒（如 `1:02:03`）。按 Tab 或回车进入下一格，按 Shift + Tab 返回。每次修改立即更新保留时长，也可拖动绿色手柄微调。需要保留多个时间段时，点「＋ 添加片段」。例如先选 2～5 秒，再选 10～15 秒，合计保留 8 秒。
3. 每段可独立设置 0.25～4 倍速，支持自定义小数，默认为 1。起止时间按原片填写，时长和导出限制按变速后计算。例如同一段 10 秒的素材，设为 2 倍速时播放 5 秒，设为 0.5 倍速时播放 20 秒。预览和导出同步变速并尽量保持原音高。
4. 按空格预览当前片段，点「连播本视频」预览所有选段。用右侧上下箭头调整片段顺序，左侧上下箭头调整视频顺序。重叠部分会重复播放。
5. 选中片段，点「＋ 贴纸」导入 PNG、JPG、WebP 静态图片，或选用星星、爱心和箭头。可添加多张，拖动定位，用方向键微调。每张单独选择「静态」「显隐」或「心跳」，再点「保存贴纸」。
6. 「应用到全部」会用当前视频的整组片段时间、倍速和贴纸替换其他视频的剪辑设置。超出片尾的片段截短，起点越界的片段跳过。整组都不适用时保留原设置。
7. 选择「保留全画面」或「居中裁切铺满」，点「预览成片」连看全部视频和选段。拖动进度条定位，点「上一段」或「下一段」跳到片段开头。按空格暂停或继续，按 Esc 返回编辑。预览与导出共用取帧和音频处理逻辑，预览按 360 × 640 解码，无需生成 MP4。
8. 确认后点「合并导出」。检查通过后点「保存 MP4」。关闭或刷新页面会清除当前剪辑设置。

## 贴纸样式

![左侧爱心淡入淡出，右侧爱心每轮跳动两次](docs/sticker-effects.gif)

- **静态** 在当前片段内一直显示，位置、大小和透明度保持不变。可以和其他动态贴纸叠加。
- **显隐** 按淡入、显示、淡出、隐藏的顺序循环。四段时长分别可调，淡入和淡出都填 0 秒即可直接切换。开始前和循环结束后隐藏。
- **心跳** 在最小和最大尺寸间平滑缩放，放大用时、缩小用时和每轮停顿可分别输入。单跳每轮一次，双跳每轮两次且可设置两跳间隔。开始前和循环结束后保持最小尺寸。

显隐和心跳的开始时间从变速后的片段开头算。循环次数填 0 时持续到片尾。曲线显示一轮的变化，试播时白点指示当前进度。预览和导出均按 30 帧/秒呈现。

## 成片规格

| 项目 | 要求 |
| --- | --- |
| 画幅与视频编码 | 9:16，720 × 1280，30 fps，H.264，MP4 |
| 音频 | AAC 立体声，48 kHz。保留第一条音轨，无声音时补静音 |
| 合并总时长 | 5～600 秒，选段边界按帧对齐 |
| 文件大小 | 最多 100,000,000 字节 |
| 平均码率 | 视频至少 516 kbps，音频至少 64 kbps |

程序会根据时长分配视频码率，并重新读取导出的 MP4 进行检查。超出大小限制最多重试两次。静态画面和静音段可能使用 AVC 和 AAC 规范中的填充数据满足最低码率，不会增加画面或声音细节。

## 从源码构建

Go 1.24 及以上、Python 3.9 及以上和 curl。首次构建会获取并校验固定版本的 Mediabunny 和依赖。Go 负责启动器与 WebAssembly 时间轴，浏览器使用 WebCodecs 和 Mediabunny 编解码及封装。

- Windows 版运行 `python windows.py`。可在 Windows 或 macOS 执行，会同时生成 x64、ARM64 压缩包与独立 HTML。Windows 本机还会执行匹配架构的启动器自检。
- Mac 版在安装 Command Line Tools 后运行 `./offline.sh`，生成「拼片-Go免安装版.zip」和独立 HTML。
- `Sources/`、`build.sh`、`portable.sh` 和 `package.sh` 保留早期 Swift 原生版。该版只支持单段剪辑并按首个视频决定画幅。当前发布包使用 `Offline/` 中的多片段竖版编辑器。

## 测试

构建脚本会运行时间轴及启动器单元测试。Windows 工作流还会在含中文和空格的目录中解压并验证 x64 EXE 内嵌的页面。

在 macOS 15 以上的开发机上使用 Node.js 24 和 pnpm 运行以下测试。测试视频由脚本生成，保存在忽略提交的 `.build` 目录。

```sh
./offline.sh
./test.sh > .build/smoke2.log
pnpm --dir Tests install --frozen-lockfile --ignore-scripts
node Tests/segments-ui.cjs
node Tests/offline-media.cjs
swiftc -parse-as-library Tests/CheckMP4.swift -o .build/checkmp4
.build/checkmp4 .build/*go-output.mp4
```

## 许可证

拼片的自有代码和文档采用 [MIT 许可证](LICENSE)。第三方组件保留各自的许可证。离线页面的「使用帮助」中列出了 Go 和 Mediabunny 的许可信息，Windows 压缩包另附 `golang.org/x/sys` 的许可证。
