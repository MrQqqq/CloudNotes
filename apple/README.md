# CloudNotes 2.5 · Mac 与 iOS 模拟器

两个客户端都把界面、样式和图片放在应用内。首次打开即可在本机空间写笔记、做计划、导入未加密的 MOBI、AZW3、EPUB、TXT、文字版 PDF 等书籍。单本最多 32 MiB，书架按文字重新排版，扫描件请先识别文字。联网并登录同一服务后，可以与网页和 Android 端同步文档、处理团队任务、评论和协作编辑。

2.5.0（Build 15）增加阅读字体、同步详情、备份预检，以及带图片 Markdown ZIP 导回。安卓阅读时状态栏和导航栏会跟随纸张颜色。使用 2.3 服务并登录同一账号后可以逐本上传或下载，在多端同步进度和书签。Mac 和 iOS 模拟器的 ZIP 均包含 arm64 与 x86_64 两种架构。已检查目标平台、可执行文件、临时签名中的哈希和离线资源。尚未在 macOS 或 Simulator 中启动。建议先使用测试账号与样例文档。应用采用本地临时签名，没有 Developer ID 公证或真机签名。

## Mac 上打开

1. 需要 macOS 13 或更高版本。请用访达解压 `CloudNotes-V2.5-macOS.zip`。
2. 退出旧版，将 `CloudNotes.app` 拖到“应用程序”，如有提示请选择“替换”。从“应用程序”打开 CloudNotes，在“关于 CloudNotes”里核对版本号 2.5.0（15）。无需删除旧数据或启动服务器即可离线使用。
3. 如果系统提示开发者身份无法验证、签名校验失败，或应用未打开，使用下文的源码和本机 SDK 重建。无需关闭系统安全保护。

在桌面端用 ⌘ K 搜索，⌘ Enter 提交随手记，⌘ S 查看保存状态。常用编辑操作在“编辑”菜单中。可将 MOBI 等书籍拖入书架，也可点“导入书籍”。导出 Word、PDF、Markdown、带图片的 ZIP、HTML、TXT、EPUB、Excel 表格或个人备份时，在保存面板选择位置。

## 在月历里制定计划

“计划”页默认显示月历。首页“今日计划”也可点击“月历”切换。先选一天，再点“新建计划”，就会带入当天的日期。选好开始日后可以直接保存，也可以再选截止日。点击年份、月份可跨月或跨年选择。单次提醒可另外指定日期和时分。在 Mac 上可按 ⌘ S 保存当前计划。

跨天计划在开始日至截止日之间每天显示。截止日过后，未完成的计划会显示在今天的列表中。只选开始日时，按单日计划处理。点“暂不安排”可清除日期、提醒和周目标，保存后在“未安排”中找到它。

## 在 iPhone 或 iPad 模拟器上运行

此包要求 Mac、Xcode 和 iOS 16 或更高版本的模拟器运行时。仅适用于模拟器，不能安装到实体 iPhone 或 iPad。

1. 在 Mac 上启动 Xcode，完成首次设置并确认已安装 iOS 模拟器运行时。打开 Simulator，启动一台 iPhone 或 iPad。
2. 在访达中解压 `CloudNotes-V2.5-iOS-Simulator.zip`，将其中的 `CloudNotes.app` 拖到模拟器窗口。也可以在解压目录中双击 `install-simulator.command`，脚本会校验、安装并打开应用。为避免选错，请只启动一台 iOS 模拟器。
3. 在“电子书”页点“试读《灯塔来信》”，或在“文件”里选择自己的 MOBI、EPUB 或其他支持的电子书。导出时选取系统提供的保存位置。

Mac 和模拟器应用的文件名相同，请分别解压到不同目录。安装脚本不会主动卸载已有应用。删除模拟器或抹除设备会清除其中的本地数据。

## 连接现有服务

- **现有 Windows 电脑运行服务**。在电脑端登录，进入“账户与设置 → 连接手机”，在可信网络中开启临时连接。让 Mac 与电脑连接同一局域网，在 Mac 应用或 iOS 模拟器的“账户与设置 → 连接电脑或云端”输入电脑显示的完整地址。若出现本地网络权限提示，请允许访问自己的服务。临时连接有时间限制，电脑需保持运行。
- **同一台 Mac 运行服务**。在解压后的源码根目录安装 Node.js 和项目依赖，执行下方命令。服务默认只监听本机，可在 Mac 应用或这台 Mac 的 iOS 模拟器里填写 `http://127.0.0.1:4178`。该地址不能指向另一台 Windows 电脑。
- **已部署的服务**。填写自己的 HTTPS 根地址，不加 `/api`、路径、查询参数或账号密码。长期使用建议选 HTTPS。局域网 HTTP 为明文传输，仅在可信网络用独立测试账号和非敏感内容试用。

```sh
npm ci
npm run build
node server/index.mjs --desktop
```

验证地址后应用会重新打开。用同一账号登录，按提示选择是否导入原有访客记录。退出账号前先完成同步。账号与服务应对应，单独启动新服务不会复制旧服务的数据。应用内提醒需要应用处于运行状态。未选择入库的书籍、书签和阅读进度只保存在本机。个人备份不含书籍与团队文档。单次原生导出上限为 256 MB。

## 从源码在 Mac 重建

源码包已包含 `apple/Generated` 内的预构建资源。使用系统 SDK 构建两个客户端无需 npm、云端构建服务或 Apple 开发者账号。

- 打开 `apple/CloudNotes.xcodeproj`，选择 `CloudNotes-Mac` 和 My Mac，或选择 `CloudNotes-iOS` 和一台 iPhone / iPad 模拟器，按 ⌘ R。
- 也可以在 Mac 终端进入源码根目录，运行以下命令之一。构建会使用本机 SDK 编译 Objective-C，在 `apple/Build/Local-*` 新目录中生成应用，并调用系统 codesign 验证本地签名。模拟器版按当前 Mac 的架构生成。

```sh
bash apple/build.command mac
bash apple/build.command ios
bash apple/build.command all
```

只构建 Mac 版需要 macOS SDK 和命令行工具。模拟器版需要完整的 Xcode 和模拟器 SDK。若只从 Git 源码开始或修改过界面，先在项目根目录执行 `npm ci` 和 `npm run build:apple`。共享前端、服务与测试使用 Node.js 26。可运行 `node --test tests/apple.test.mjs` 检查前端与苹果消息接口的约定，测试使用独立的临时数据库。

## 本地验证顺序

1. 离线写一条中文随手记，完全退出后重新打开，确认记录仍在。
2. 导入 Markdown，插入一张图片，导出后检查压缩包内的文档和附件。
3. 添加一本书，切换点击、横滑或竖滑，添加书签，重开后查看位置。
4. 连接服务并登录，在网页上修改同一篇文档，确认应用收到更新。测试一次协作编辑和任务指派。
5. 测试退出登录，并确认本机访客空间仍可单独打开。

如遇问题，优先使用 Xcode 运行上述两个目标，检查控制台与实际系统版本。请勿分享密码、会话文件或私人文档。

## Windows 本地构建说明

Windows 构建使用 LLVM 20.1.8 的 clang 与 ld64.lld、Python 3.12 和 apple-codesign 0.29.0。工具链与 Apple SDK 均未放入压缩包。`Cross/Apple64.h` 只声明交叉编译用到的 64 位接口，系统实现来自目标设备。Mac 构建直接导入系统头文件。

本机工具根目录默认为项目上级的 `toolchain/apple`，也可设置环境变量 `CN_APPLE_TOOLS`。其中应包含 `LLVM/bin/clang.exe`、`LLVM/bin/ld64.lld.exe` 和 `apple-codesign-*/rcodesign.exe`。在项目根目录执行以下命令即可重建并核验本地测试包。

```powershell
npm.cmd run build:apple
python apple/Cross/build.py
python apple/Cross/verify.py
python apple/Cross/package.py
```

`verify.py` 检查本地交叉编译产物的架构、平台、入口、每个代码页与资源摘要，拒绝实例变量与 Objective-C 对象头重叠的产物。它无法验证 Apple 系统的实际加载、权限提示、文件选择器或公证状态。
