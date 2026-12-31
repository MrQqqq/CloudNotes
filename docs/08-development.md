# 开发、测试与发布

从新环境到发布包的操作手册。示例假设工作目录是仓库根目录，也就是含 `src`、`server`、`scripts` 和 `package.json` 的应用目录。源码 ZIP 解压后同样从这一层开始。

## 1. 开发环境

| 目的 | 环境与依赖 |
| --- | --- |
| 运行预构建服务器 | Node.js 24+。Windows 免安装包已带运行时 |
| 从源码构建和跑测试 | Node.js 24.12 或更新版本，npm，使用锁文件安装。测试会直接加载 .ts 文件 |
| 构建 Android | Windows PowerShell、JDK 17、Android SDK Platform 36、Build Tools 36.0.0、可用的原签名材料 |
| 连接手机调试 | Android SDK Platform Tools、已授权的测试设备 |
| 打包 Windows 免安装版 | Windows x64 与 x64 Node。首次打包可能需要下载对应 Node 许可证 |
| 部署容器 | 有完整部署包构建上下文的 Docker Compose 环境 |

```sh
node --version
npm --version
npm ci
npm run build
npm test
npm start
```

在新检出的干净目录执行。`npm ci` 会重建当前目录依赖，请勿在其他开发或发布流程正使用的目录并行安装。`npm run build` 先运行 TypeScript 检查，再由 Vite 生成 `dist/`，最后生成图标与 `dist/sw.js`。`npm start` 启动的是构建结果。修改前端源码后需要重新构建或使用热更新。

应用图标源文件是 `public/logo.svg`。网页和 Windows 版运行 `npm run build` 生成 PNG、ICO 与离线清单。苹果端运行 `npm run build:apple` 生成 ICNS 和不带透明边缘的 iOS 图标。修改图形路径后，运行 `node scripts/android-icons.mjs` 并检查 Android 彩色与单色资源，Android 打包也会自动执行此步骤。

## 2. 使用热更新

开发入口固定代理到本机 4178。避免与正式服务混用，先确认这个端口属于可供开发的实例。不要把调试账号写入真实数据库。

终端 A，在独立源码副本的 PowerShell 中启动开发后端。确保没有误加载生产配置。

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '4178'
$env:DEV = '1'
$env:XY_DATA = Join-Path (Get-Location) '.verify\dev-data'
node server/index.mjs
```

终端 B，在同一源码目录运行。

```sh
npm run dev -- --port 5173 --strictPort
```

访问 `http://127.0.0.1:5173/`。Vite 只代理 `/api`。下载 APK、生产缓存、安装及正式入口行为请在生产构建对应的服务地址检查。若 4178 已被正式实例使用，可在独立开发副本同时调整后端 PORT 和 `vite.config.ts` 的代理目标。单独改一个端口会连接失败或连到旧服务。

测试某一个生产构建时也可从独立副本设置 `PORT=4198` 和新的 `XY_DATA`，用 `node server/index.mjs` 直接运行，避免影响默认端口。退出该终端后开发环境变量随之释放。

## 3. 自动化验证

```sh
npm run build
npm test
node --test tests/team.test.mjs tests/client.test.mjs tests/search.test.mjs
node --test tests/books.test.mjs tests/pageTurn.test.mjs tests/ebook.test.mjs tests/illustrations.test.mjs
node --test tests/knowledge.test.mjs tests/focus.test.mjs
node scripts/restore-drill.mjs
node --test tests/api.test.mjs tests/calendar.test.mjs tests/plan.test.mjs tests/notes.test.mjs tests/android.test.mjs
```

测试夹具在 `.verify/` 创建独立目录，绑定随机回环端口，使用测试账号及模拟浏览器存储。查看汇总中的 `pass`、`fail` 和 `skipped`，不能仅凭退出码判断全覆盖。

| 测试文件 | 2.3 基线用例 | 重点回归 |
| --- | ---: | --- |
| `api.test.mjs` | 8 | 快照过滤、个人保存幂等、设备、分享、提醒、跨页拉取、临时连接、网页资源 |
| `client.test.mjs` | 4 | 访客迁移、断网重开、丢响应、无效修改恢复、清单重排 |
| `calendar.test.mjs` | 10 | 月历周界、闰日、月度去重、提醒、周目标和团队计划 |
| `plan.test.mjs` | 6 | 重复任务推进、优先级与四象限、日历导入导出、番茄钟记录、清单锚点 |
| `team.test.mjs` | 5 | 权限、三端并发、指派、归档、降权、中文表情与重发 |
| `library.test.mjs` | 5 | 分段、隔离、去重、冲突、来源过滤、断网与云端移除 |
| `formats.test.mjs` | 15 | 多格式导入、损坏与受保护文件检查、正文上传下载 |
| `icons.test.mjs` | 3 | 跨平台应用图标和网页资源 |
| `toc.test.mjs` | 7 | EPUB 锚点、TXT 卷首目录、文档分节与目录检索 |
| `books.test.mjs` | 6 | 文本编码、EPUB 顺序、空文件、解析边界、书架隔离和进度 |
| `pageTurn.test.mjs` | 10 | 阅读区高度、转屏恢复、手势、跨章、文字位置和偏好兼容 |
| `apple.test.mjs` | 3 | 离线启动、分块导出、模拟消息桥与网页协作 |
| `android.test.mjs` | 3 | 安装包与网页一致、本机导出桥接、Java 网络层连接真实测试服务 |
| `files.test.mjs` | 3 | 阅读字体偏好、备份预检、带图片 Markdown ZIP 导回 |
| `ebook.test.mjs` | 6 | 划线持久化、阅读统计汇总、备份含书架、分段续传和听书段落 |
| `illustrations.test.mjs` | 6 | 插图与结构化正文、划线偏移、进度合并、团队提醒和恢复演练 |
| `notes.test.mjs` | 4 | 提示块往返、双链解析与反向链接、斜杠指令筛选、速记转文档 |
| `knowledge.test.mjs` | 2 | 关系图谱连线、划线转待办和间隔复习卡片 |
| `focus.test.mjs` | 5 | 时间块吸附与重叠、习惯连续天数、周复盘汇总、网页剪藏接口 |
| `search.test.mjs` | 3 | 统一搜索分类、笔记协作文档与电子书匹配 |

2.5.0 版共 140 项，包含 iOS、macOS、PWA、ICO 和 Android 图标检查。缺少 `dist/sw.js` 会跳过网页资源验证。缺少 `downloads/CloudNotes.apk` 会跳过包内容核对。没有 `JAVA_HOME` 且上级 `toolchain/` 找不到 JDK 时会跳过 Java 网络验证。源码 ZIP 默认不包含签名和 APK。要完整核对请构建同一版本的 APK 或把与本次构建匹配的发布 APK 放到指定路径。旧 APK 配新 `dist` 会导致资源一致性测试失败。

## 4. Android 构建、安装与签名

当前应用包名是 `app.cloudnotes.personal`，最低 API 26，目标 API 36。2.5.0 的 `versionCode` 为 18。升级时保留包名和签名，递增版本号。应用使用 WebView 和本地静态资源，脚本直接调用 SDK 工具。

### 准备工具链

```powershell
$env:JAVA_HOME = 'D:\AndroidBuild\jdk-17'
$env:ANDROID_HOME = 'D:\AndroidBuild\android-sdk'
Test-Path -LiteralPath "$env:JAVA_HOME\bin\javac.exe"
Test-Path -LiteralPath "$env:ANDROID_HOME\platforms\android-36\android.jar"
Test-Path -LiteralPath "$env:ANDROID_HOME\build-tools\36.0.0\aapt2.exe"
```

示例路径需换为真实安装路径。没有显式指定时，脚本从构建根下的 `toolchain/jdk*` 和 `toolchain/android-sdk` 查找。默认构建根是应用目录的上一级，`CLOUDNOTES_BUILD_HOME` 可以覆盖它，**同时影响签名材料查找位置**。

### 构建现有应用的更新包

```powershell
npm run build
.\scripts\android.ps1
npm test
Get-FileHash -Algorithm SHA256 -LiteralPath .\downloads\CloudNotes.apk
```

每一步成功后再执行下一步。脚本从 `dist/` 复制资源，编译 Java、生成 classes.dex、对齐、签名、验签，成功后输出 `downloads/CloudNotes.apk`。测试失败时应检查文件时间，避免误发上一次的旧包。

**只有全新独立应用首次签名**，且确认没有需要沿用的旧密钥时，才使用 `.\scripts\android.ps1 -CreateSigningKey`。原项目更新请使用无参数脚本。`signing/cloudnotes-release.p12` 保存密钥，`cloudnotes-release.dpapi` 由当前 Windows 用户环境保护。换机前通过受控密钥管理流程保管密钥和可恢复的口令，单纯拷贝两个文件不保证能在其他系统使用。仓库及发布包不得带入这些材料。

### ADB 未识别时

无需把整个 SDK 加到系统 PATH，先用工具的完整路径排查。

```powershell
$adbPath = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
Test-Path -LiteralPath $adbPath
& $adbPath version
& $adbPath devices -l
```

- 路径不存在时，确认 `ANDROID_HOME` 指向 SDK 根并安装 Platform Tools。只有 Build Tools 不代表已经安装 ADB。
- 设备列表为空时，检查支持传输数据的线缆、USB 调试和驱动。显示 `unauthorized` 时解锁手机，确认授权的是自己的调试电脑。
- 多台设备连接时用 `-s` 指定测试设备。使用下例前先核对序列号、备份、签名和用户升级意愿。无设备时可以完成打包与 Java 探针验证，不能据此宣布真机覆盖升级成功。

```powershell
$serial = '替换为已确认的测试设备序列号'
& $adbPath -s $serial install -r '.\downloads\CloudNotes.apk'
& $adbPath -s $serial shell dumpsys package app.cloudnotes.personal |
  Select-String -Pattern 'versionCode=|versionName='
```

安装后人工打开首页，验证旧账号、本机书架、编辑器输入、文件选择、返回键与导出。签名不一致时先定位原密钥，避免卸载导致本机数据丢失。

## 5. 制作发布包

1. 确认发布范围与版本。交叉检查 `package.json`、锁文件根版本、服务健康接口与启动日志、设置页面、AndroidManifest、`scripts/package.mjs` 文件名前缀及文档。
2. 从干净副本安装依赖并构建。需要 APK 下载时先完成 APK 签名与一致性测试。仅发布网页时确认没有混入旧 APK。
3. 使用 npm 脚本执行打包，便于脚本调用 npm 安装精简运行依赖。输出默认在上一级 `output/`，可在 PowerShell 指定独立目录，避免覆盖同名历史产物。

```powershell
$env:XY_OUTPUT = Join-Path (Get-Location) '.verify\release-check'
npm run pack:release
Get-ChildItem -LiteralPath $env:XY_OUTPUT
```

| 产物 | 内容 | 需要验证 |
| --- | --- | --- |
| 服务器部署包 ZIP | 预构建网页、服务、共享模型、精简运行依赖、部署模板、可选 APK | 解压后可独立启动，配置样例和数据挂载正确 |
| 源码 ZIP | 前后端、Android、测试、打包脚本等 | 独立安装后能构建，在没有签名时仍可开发网页 |
| Windows x64 免安装 ZIP | 运行文件、启动脚本、Node 可执行文件和许可证 | 在干净目录启动，确认浏览器入口和可写数据目录 |
| Android APK | 已签名的内置前端 | 安装包路径使用正斜杠，资源和本次构建一致 |
| SHA256 文本 | 本次实际生成文件的校验值 | 逐个验证，缺少预期产物时先查平台与 APK 是否存在 |

### 核对发布文件

在校验文本所在目录执行。校验文件与应用同时分发时需要先确认分发来源可信。

```powershell
$manifest = '.\CloudNotes-V2.5-SHA256.txt'
Get-Content -LiteralPath $manifest -Encoding UTF8 | ForEach-Object {
  $expected, $name = $_ -split '  ', 2
  if (!$name -or [IO.Path]::GetFileName($name) -ne $name) { throw '请核对文件名' }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $name).Hash
  if ($actual -ne $expected) { throw "校验失败 $name" }
  Write-Output "通过 $name"
}
```

打包脚本会在 `release/` 创建独立暂存目录。新增服务运行库时应同步维护运行依赖白名单。发布前检查压缩包内容，排除数据目录、私人配置、测试库、工具链、签名文件及其口令。

## 6. 手册维护

编辑 `docs/README.md` 和对应的编号章节。在装好 npm 依赖的源码目录执行 `node scripts/manual.mjs`，默认会生成 `../output/CloudNotes手册.html`。可通过 `XY_OUTPUT` 改到独立的输出目录。生成器核对章节链接并将图标、目录、搜索和打印样式嵌入单个文件，无需联网或运行服务。

新增章节时同步更新文档目录、仓库首页和生成器中的章节清单。发布脚本将这些指定的 Markdown 和 HTML 手册打进源码、Windows 和服务器 ZIP，不写入 APK 或应用数据库。现有历史 ZIP 不会自动改变。检查每个 ZIP 的章节目录、首尾章节、中文搜索与代码块显示。

## 7. 人工验收矩阵

| 场景 | 操作 | 通过条件 |
| --- | --- | --- |
| 个人接续 | A 端新建带图文档，B 端改正文，A 再打开 | 内容与附件完整，无多余副本 |
| 并发与恢复 | 个人旧版并发，协作双人同时修改首尾及同一位置，短时断线重连 | 个人有冲突副本，协作两端最终一致，失败时可取回草稿 |
| 权限与任务 | 未接受、只读、评论、编辑逐级核对。指派后降权 | 读写权限与[权限矩阵](02-team.md)一致，任务保留并解除指派 |
| 正文分享 | 隐藏清单，独立窗口阅读，编辑后再发布并撤回 | 不泄露隐藏清单附件，原稿改动需再发布，撤回后不可重开 |
| 浏览器安装 | HTTPS 网页安装、离线启动、旧版窗口切换 | 不清站点数据即可获得新界面，旧本机记录还在 |
| 阅读 | 导入 MOBI、AZW3、PDF、TXT 和 EPUB，切四种翻页、转屏、改字体和字号、跨章、书签和摘录 | 尽量回到同一段文字，书签可找，摘录进入收件箱 |
| APK | 原签名覆盖、连接服务、中文输入、返回、下载和导出 | 原数据保留，界面版本正确，网页可收到修改 |
| 恢复 | 独立空目录恢复测试服务 | 登录、图片、讨论、角色及任务抽样一致 |

记录每次验证的平台、版本、提交、成功项、失败项和未验证项。桌面模拟尺寸不能替代真实触摸设备。SMTP、外网证书、系统推送和不同厂商设备需要各自环境，自动化测试成功不自动覆盖这些条件。
