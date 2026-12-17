![映窗，将 Windows 窗口投到手机](docs/cover.webp)

# 映窗 · YingChuang

把一个 Windows 窗口投到手机或平板。固定浏览器窗口后，在里面切换标签页，手机画面就跟着变。切去其他应用写文档、回消息，手机仍然看着原来的窗口。也可以选 EVShare 播放窗口、单个标签页或本地视频。

**[下载 Windows 版 v1.2.1](https://github.com/DarkFriday0288/yingchuang/releases/download/v1.2.1/YingChuang-1.2.1-Windows.zip)**　·　[发行说明和校验值](https://github.com/DarkFriday0288/yingchuang/releases/tag/v1.2.1)　·　[使用说明](成品/使用说明.txt)　·　[可选 iOS 客户端源码](ios/)　·　[非商用许可](LICENSE)

## 第一次投屏

1. 在 Windows 11 上解压 Windows 版，双击 `映窗.exe`。控制台使用本机的 Chrome 或 Edge。网页原片扩展只在需要从网页提取视频直链时使用。
2. 两台设备在同一个局域网时，用手机扫投屏码，在浏览器打开。电脑用网线、手机连不上同一网络时，打开电脑 Wi-Fi，选「电脑热点」，先加入 Wi-Fi，再扫投屏码。
3. 在电脑上点「固定窗口」，选择要看的窗口，点「共享」。在手机上点「开启声音」。随时可以更换窗口，手机无需重新配对。

**手机无需安装 App。** 安卓手机和平板推荐使用 Chrome，iPhone 和 iPad 推荐使用 Safari。其他设备也可用兼容的浏览器接收，视频格式、音频播放和全屏能力会因设备而异。扫码后如果停在应用内置浏览器，可以用系统浏览器重新打开链接。

也可以将网页[添加到 iPhone 主屏幕](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/27/ios/27)。可选的独立 iOS 客户端需要用 Xcode 自行签名，发行包提供工程源码。

![控制台的固定窗口按钮与电脑热点设置](docs/controller.webp)

**只在可信网络中使用。** 投屏码和链接可以用来连接画面，请勿公开。控制台关闭时会停止投屏及映窗创建的热点。

## 连接模式

- 同一局域网下直接扫码。程序默认监听回环和本机专用网卡的 IPv4 地址，优先采用有网关的实体网卡，端口从 5788 起选可用值。
- 电脑热点可选「仅投屏」。程序用 [Wi-Fi Direct 兼容接入点](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectlegacysettings?view=winrt-26100)生成临时无线网络，电脑仍可经网线访问外网。该模式不会开启 Internet 连接共享。
- 「投屏并共享宽带」确认后才调用 Windows [临时移动热点配置](https://learn.microsoft.com/en-us/uwp/api/windows.networking.networkoperators.networkoperatortetheringsessionaccesspointconfiguration?view=winrt-26100)，共享功能要求 Windows 11 24H2 或更新版本。自动读取[连接配置](https://learn.microsoft.com/en-us/uwp/api/windows.networking.connectivity.networkinformation.getconnectionprofiles?view=winrt-26100)，优先尝试系统默认的有线或 PPP 连接，再按可用性尝试其他有线或 PPP 连接。单拨、多拨操作相同。每次仅共享一条，不修改拨号和路由设置，也不聚合带宽。
- 没有可用宽带、检测失败或 Windows 无法共享时，自动尝试「仅投屏」，二维码上方显示实际模式。若系统报告已共享却一直拿不到首个投屏地址，会先关闭映窗本次启动的共享，再尝试一次本地热点。已有系统热点不会被接管，可点「检测已有热点」。实际能否启动取决于 Wi-Fi 开关、网卡支持和系统占用情况。此逻辑用于启动阶段，运行中断线后可重新开启热点。
- 「电脑热点」中的「名称与密码」同时适用于两种模式。默认名称和 16 位密码都随机，名称可单独固定，最多 32 字节。固定密码接受 8–63 位可打印 ASCII，不能以空格开头或结尾。设置通过 Windows 当前用户的 [DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata?view=netframework-4.8.1) 加密保存到「本机设置/热点.dat」。独立复制程序时，该目录位于程序旁边。选择「恢复随机」并保存会删除这份设置。热点密钥只在启动后显示于本机控制台。不要把本机设置随成品一起分发。
- 电脑从本机回环地址控制，手机靠随机链接或六位码配对。控制台刷新、退出后需要重新选取来源。局域网页面、信令与原文件使用未加密的 HTTP / WS。窗口音画优先走 WebRTC，约 3 秒无首帧时改用同一台电脑上的 WebSocket 传递 JPEG 帧和 PCM 音频。此兼容通道也未加密，只适合可信网络。不要把局域网端口转发到公网。
- 热点地址需要通过 Windows 地址冲突检测。程序会重试暂不可用的地址并跳过占用中的端口，实际监听端口写入投屏二维码。

## 播放方式

| 来源 | 手机画面 | 画质 |
| --- | --- | --- |
| 固定窗口 | 只跟随选中的窗口，包括同一浏览器窗口内不同标签页 | 以实际采集尺寸实时编码，不限于 720p |
| 浏览器标签页 | 始终跟随那个网页 | 实时编码，声音由浏览器授权决定 |
| 本地文件 | 原文件按 HTTP Range 读取，电脑控制播放进度 | 不转码，需两端支持原格式 |
| 网页原片 | 通过直链或可选扩展获取当前普通视频的地址，同步播放、暂停、拖动和倍速 | 映窗不转码，实际返回的流由原站决定 |

固定窗口采用[浏览器共享选择器](https://developer.chrome.com/docs/web-platform/screen-sharing-controls)，明确排除整个桌面，收到的轨道类别与所选模式不一致时拒绝切换。帧率与音频由窗口、浏览器及设备决定。浏览器可能按应用进程共享窗口声音。对声音敏感的场景可以关闭共享声音。应用独立弹出的播放窗口需要重新选择。受保护的画面可能无法捕获。

## 开发与测试

- Windows 主程序在 src 目录，前端在 src/web。使用 PowerShell 7 在项目根目录运行 & .\build\build.ps1 即可编译。使用本机 .NET Framework 4.8 编译器以及 Windows 11 WinMetadata。前端和图标内嵌在可执行文件中，正常使用不依赖 Node、Python 或外部链接库。扩展源码与加载目录均为「成品/网页原片扩展」。
- 可选图标生成脚本 build/icons.cjs 依赖 Node 与 sharp。仅在修改标志后运行，图标已包含。
- tests 下的浏览器测试依赖本机 Chrome、Node 和 Playwright。先运行 node tests/media.cjs 生成本项目临时目录中的测试片，再运行 web.cjs、tab.cjs 和 window.cjs。后者用生成的窗口画面和真实 WebRTC 测试。设置环境变量 `YC_RECEIVER=android` 可切换到 Pixel 7 模拟配置，默认使用 iPhone 15 模拟配置。两者均在桌面 Chromium 上运行，仍需真机验证。real-window.cjs 会打开独立测试窗口，在两个测试页间切换，检查接收帧颜色，不操作日常浏览器。lan.cjs 校验接收端与控制端访问范围。qr.py 用 ReportLab 对比二维码矩阵。
- tests/hotspot.cs 是独立的硬件测试入口，会实际短暂广播随机密码的 Wi-Fi，模拟端口占用，检查备用端口能否打开接收页，不启用宽带共享。普通测试不会启动热点。tests/relay.cjs 模拟直连完全失败，验证兼容画面、声音、重连和停止。
- tests/preferences.cs 用模拟接口测试单拨、多拨、部分或全部共享失败、取消和离线启动，以及本机密码加密保存与清除。可选参数 --read-lines 只读取真实连接和共享状态。tests/options.cjs 测试密码弹窗、配对后权限、设置持久化、热点模式提示和特殊字符。tests/qr.py 逐格比较版本 4 至 10 的 8 种掩码。
- iOS 16+ 工程包含 SwiftUI、VisionKit 扫码和 WKWebView 播放，无第三方 SDK。使用 Mac 上的 Xcode 打开 ios/YingChuang.xcodeproj，选自己的 Team 和唯一 Bundle Identifier，再按 [Apple 真机运行说明](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)签名。只保存电脑地址，不保存配对密钥。Windows 上没有生成签名安装包。
- 临时文件、测试缓存和测试截图统一位于项目的 tmp 目录。

## 许可

映窗采用 [PolyForm Noncommercial 1.0.0](LICENSE) 许可。个人学习、研究和非商业使用可按许可条款进行。未经另行授权，禁止商业使用。分发时请保留许可文本或许可链接，以及 [NOTICE](NOTICE) 中的必要声明。
