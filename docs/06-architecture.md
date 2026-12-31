# 架构与同步机制

面向维护人员。以下路径都相对于含 `package.json` 的应用目录。文中描述当前 2.3 实现，建议改造单列在[优化路线图](09-roadmap.md)。

## 1. 运行视图

```text
浏览器 / 已安装网页应用                  Android APK
React 工作区 + 本机 IndexedDB           WebView + 内置 dist + 本机 IndexedDB
       │ fetch /api/*                          │ 原生桥 → SyncTransport
       └─────────────────┬─────────────────────┘
                         ↓
              Node.js / Express 单实例
              ├─ 账号、设备、个人同步、只读发布
              ├─ 协作指令、增量交换、在线状态
              ├─ 静态资源、下载、桌面临时监听
              └─ 邮件验证码、Web Push 定时派发
                         ↓
                 SQLite · xuye.sqlite

电子书 → 独立本机书架 → 选段生成个人备忘 → 进入个人同步
本机书架 ⇄ 逐本上传或下载 ⇄ 私人书库 ← 按需下载公开书源
```

Windows 免安装包把 Node.js、服务和前端带到用户电脑，在浏览器呈现。APK 把网页静态资源带入安装包，远端服务提供数据接口。网页升级依赖站点发布与缓存切换，APK 的界面升级需要重新签名安装。

## 2. 从功能定位代码

| 修改目标 | 主要文件 | 同时检查 |
| --- | --- | --- |
| 主导航、快速记录、收件箱、搜索 | `src/main.tsx`、`src/globalSearch.tsx` | `src/ui.tsx`、`src/style.css`、`src/workspace.css` |
| 首页、封面、模板、概览 | `src/desk.tsx` | 设备偏好、账号切换、小屏布局 |
| 普通文档与清单关联 | `src/editor.tsx`、`src/ui.tsx`、`src/exportFile.ts`、`src/data.ts`、`src/editor/` | Tiptap 转换、双链、提示块、斜杠指令、`shared/model.mjs`、历史恢复 |
| 文件、图片、个人备份 | `src/files.ts` | `src/native.ts`、备份格式、分享附件过滤 |
| 计划、周目标、月历、四象限、番茄钟 | `src/plans.tsx`、`src/calendar.ts`、`src/planRecurrence.ts`、`src/planQuadrants.tsx`、`src/pomodoro.tsx`、`src/icsCalendar.ts` | 首页、团队任务、本地时区、重复推进、清单锚点及跨月用例 |
| 时间块、习惯与周复盘 | `src/timeBlocking.tsx`、`src/habitTracker.tsx`、`src/weeklyReview.tsx`、`src/planFocus.css` | 计划时段、本机习惯库、周汇总与复盘笔记 |
| 网页剪藏 | `extensions/web-clipper/`、`src/webClip.ts`、`server/clip.mjs` | `/api/clip`、本机队列、扩展来源校验 |
| 登录、推送、手机连接 | `src/account.tsx` | `server/index.mjs`、`server/lan.mjs`、Android 网络层 |
| 分享、个人历史 | `src/share.tsx` | `makeSnapshot`、`shares` 表、`/s/:token` |
| 协作首页和编辑器 | `src/teamHub.tsx`、`src/teamRoom.tsx` | `src/teamPanels.tsx`、`src/collaboration.css` |
| 团队协议和草稿 | `src/teamClient.ts`、`src/teamSync.ts` | `shared/changes.mjs`、`server/team.mjs` |
| 书籍解析与书架 | `src/bookFormat.ts`、`src/bookShelf.ts` | `src/books.tsx`、`src/books.css`、解析限制及迁移 |
| 关系图谱、划线转待办与复习卡片 | `src/knowledgeGraph.tsx`、`src/reviewCards.tsx`、`src/knowledgeLoop.ts` | 双链、划线存储、计划条目、本机 IndexedDB |
| 界面润色 | `src/styles/polish.css` | 浅色与深色下的卡片、按钮、图谱、复习、时间块、习惯、阅读器和团队提醒 |
| 分页与翻页偏好 | `src/pageTurn.ts`、`src/usePageTurn.ts`、`src/TurnSettings.tsx`、`src/readerFonts.ts` | 字体、字号、旋转、键盘、选区、系统减少动态效果 |
| 数据库和服务生命周期 | `server/db.mjs`、`server/index.mjs` | `server/team.mjs`、清理周期、备份恢复 |
| 手机原生桥 | `android/src/app/cloudnotes/personal/` | `MainActivity.java`、`SyncTransport.java`、`src/native.ts` |
| 离线壳与发布 | `service-worker.js`、`scripts/shell.mjs` | `vite.config.ts`、`scripts/android.ps1`、`scripts/package.mjs` |

## 3. 三条数据路径

### 个人记录

文档数据共用一个 Item 模型。`kind` 取 `memo`、`doc`、`task`、`week` 或 `folder`。编辑界面只提供普通文档，`mode` 保存为 `rich`。旧数据若仍为 `md`，或正文含普通编辑无法直接保留的扩展语法，打开时会转换成普通文档可保留的内容。正文使用 Tiptap 的 Markdown 表示以支持导出，图片由 `assets` 内的文件名映射到 data URL，正文用 `assets/文件名` 引用。`deleted` 保存移入回收站的时间，`archived` 为归档标记。

个人任务保存在所属条目的 `tasks` 中。`date` 表示计划日，`due` 是截止日，`at` 为毫秒时间戳或 0，`goal` 可标记目标周。`priority` 取 1 到 4，`repeat` 记录重复规则。清单关联优先使用稳定编号 `anchor`，正文里以 `<!--cn:编号-->` 保存。`line` 和 `raw` 继续定位清单原句，`whole` 代表整篇提醒，`detached` 表示关联需要核对。`rowsOf` 跳过围栏代码块。`reconcile` 随正文调整任务，`withTask` 按锚点、原行与原句校验后把任务更新写回正文。重复任务完成后由 `settlePlans` 记下本次并安排下一次。

### 协作文档

一个 room 对应一篇文档。标题、正文、初始附件、创建者、修订号、元数据版本与归档状态存放在 `rooms`。成员、评论、任务与协作历史各自独立。新建协作副本只从已同步且版本相符的个人文档或备忘生成。后续两份记录没有双向绑定。

### 电子书

`shared/bookKinds.mjs` 统一定义书架格式和文件后缀。`bookFormat.ts` 识别格式并处理 EPUB 与 TXT。缺少扩展名，或类型为空、`*/*`、`application/octet-stream` 时，先按文件头识别 MOBI、PalmDOC、PDF，以及 ZIP 内的 EPUB、DOCX、ODT、FB2。读取时以实际字节为准，不因系统把大小报成 0 而放弃。Android 选书器打开全部文件并尽量从下载目录开始；选中后由应用复制 `content://` 内容再交给页面。扫描文件夹走系统目录授权，按后缀和文件头收集书籍，因此 `.mobi` 不会被「文档」分类隐藏。下载目录本身不能整目录授权，扫描从文档目录开始。`kindle.ts` 解压 MOBI、重组 KF8 文本流，`bookMarkup.ts` 提取标记文档的标题和正文，`pdfBook.ts` 用本地 PDF.js 提取每页文字。`bookShelf.ts` 将轻量书架和章节内容分表保存，列表无需加载全文。阅读进度保存章节索引、比例和可选文本偏移。字号或视口变化时先按文字位置重定位，兼容旧比例。保存时检查更新时间，其他标签页删除的书不会因旧阅读窗口自动写回而重新出现。摘录经 `put` 生成全新的个人备忘，本机导入默认仅写入设备。用户选择入库后通过独立接口传输章节及阅读记录。

`src/cloudShelf.tsx` 提供检索和私人书库界面。`src/libraryClient.ts` 使用 512 KiB 分段上传和下载，不把原始电子书应用到个人文档同步协议。`src/ebookUpload.ts` 记录本机上传会话，中断后先查询 `status` 再补传缺失分段。`src/ebookIllustrations.ts` 提取并消毒 EPUB 与 HTML 插图和结构化正文。`src/ebookAutoSync.ts` 在登录后后台同步书库，并按字段合并阅读进度。`server/library.mjs` 将分段暂存于 `library_uploads`，提交时验证结构并按账号和章节摘要去重，写入 `library_books`。阅读位置更新使用独立的 `revision`。冲突时客户端先合并再提交，仍可指定保留某一端副本。删除服务器记录也不会远程清除已下载的副本。划线批注、阅读统计和听书分别由 `src/ebookHighlights.ts`、`src/ebookStats.ts`、`src/ebookTts.ts` 处理，共享类型放在 `shared/ebook.mjs`。团队截止提醒由 `server/teamReminders.mjs` 扫描并经 `/api/team/reminders` 提供给客户端。网页剪藏由 `server/clip.mjs` 提供 `/api/clip`，扩展来源可跨域提交。

`server/catalog.mjs` 从精选目录或经筛选的 Gutendex 结果中取编号，按固定地址请求公开 TXT，检查编号与起止标识。`shared/textBook.mjs` 统一处理编码和章节。Z-Library 仅提供浏览器外链，服务端不接收外站登录信息。

## 4. 本机存储与缓存

| 位置 | 内容 | 生命周期 |
| --- | --- | --- |
| 网页 `xuye-v1` / APK `cloudnotes-android-v1` | `items` 当前条目与待确认请求，`localVersions` 本地版本，`meta` 账号指针、速记和协作草稿 | 以访客或账号为前缀。网页登录切换会通知其他同源标签页 |
| `cloudnotes-reader` | `books` 元信息、进度、书签和回收站标记，`chapters` 章节数组，`illustrations` 内嵌插图 | 数据库版本 3。按空间和书籍 ID 分隔 |
| `cloudnotes-ebook` | `highlights` 划线批注，`stats` 阅读统计，`uploads` 续传会话 | 按空间分隔。个人 JSON 可导出划线、统计和书架目录 |
| `cloudnotes-focus-v1` | `sessions` 番茄钟记录，`prefs` 专注时长偏好 | 保存在当前设备，按完成时间汇总今日次数和分钟 |
| `cloudnotes-review` | `cards` 间隔复习卡片 | 数据库版本 1。按空间保存，本机复习进度 |
| `cloudnotes-habits-v1` | `spaces` 习惯与打卡记录 | 数据库版本 1。按空间保存连续天数 |
| localStorage | 外观、阅读参数、排序等 | 本设备偏好 |
| sessionStorage | `cn-active-tab` 标记协作标签页 | 用于区分不同编辑窗口与其草稿 |
| Cache Storage | 带内容摘要的应用外壳 | 生产网页安装新缓存后更新，忽略 API 与下载 |
| Android 原生侧 | 当前服务、会话、导出临时文件 | WebView 通过受限接口请求数据和交给系统保存 |

网页主入口在生产构建且非原生容器时注册 `/sw.js`。构建脚本根据图标、静态文件和模板生成缓存名。安装先缓存整个文件清单，再激活并清理旧的应用缓存。导航回退到 `/index.html`。分享内容仍需在线请求，不能依赖外壳缓存离线打开最新快照。

## 5. 个人同步一次写入的过程

1. `put` 更新内存状态，尝试保存上一版，生成本次操作号 `op`。访客的操作号为空，条目只写 IndexedDB。账号写入后约 850 毫秒触发同步，连续输入会重新计时。
2. `sync` 复用当前同步任务，另有约 4.5 秒的定时检查。网络恢复、页面可见性变化也会触发检查。点击同步状态打开详情面板，列出待上传文档、首页草稿、冲突副本和协作草稿，并可立即同步或导出备份。调度间隔不代表承诺时延。
3. 上传前将 `{op,base,item}` 作为 `sending` 持久化。上传期间继续输入会产生更新的本地 `op`，已发出的请求保持不变。服务收到而响应中断时，重发旧操作可以取回原确认。
4. 服务在事务中先查 `receipts(uid,op)`，重复操作返回原修订号。再比较当前 `seq` 与请求的 `base`。一致时把快照写入 `history`、更新 `entries`、记录回执、重建待提醒项。删除时同步撤回发布。
5. 确认回来时，如果本机还有更新的操作，先接收服务器修订号，继续上传未确认的内容。被 400 或 413 拒绝的请求会释放旧发送快照，允许修改后再次提交。
6. 旧基线冲突返回 `conflict: true` 及服务器当前值。客户端将本机内容复制成新的「冲突副本」，清空副本提醒，再接纳服务器版本。非文档条目冲突时可能转存为文档，便于人工找回文本。
7. 客户端按 `after` 递增拉取，`more` 为真则继续。跳过还有本机修改的条目。服务端已彻底清理的条目以 `item: null` 通知本机删除。重新切换空间时拉取游标从 0 开始。

`seq` 是全局历史表分配的数字，同一账号相邻结果不必连续。`op` 标识一次确定的提交，同一操作号不能改写为不同内容。账号确认和协作修订号不可混用。

## 6. 协作写入与并发处理

| 标识 | 作用 |
| --- | --- |
| `room.seq` | 该文档的正文修订号，逐次加一 |
| `room.meta` | 成员、评论、任务等变化信号，与正文分开 |
| `task.version` | 单项任务的乐观并发版本，旧更新和删除都会被拒绝 |
| `tab` | 当前标签页标识，用于在线状态和本机草稿定位 |
| `change.op` | 对应作者在此文档的一次修改，用来识别确认与重发 |

1. `after=-1` 加载文档及成员，初次请求不夹带修改。若同一标签页已保存草稿，客户端优先保护本地内容，再从草稿的基线拉取。
2. `delta` 分别为标题和正文生成 CodeMirror ChangeSet，避免在 UTF-16 代理对中间切分。队列首项可能已经在传输，后续键入合并到第二项。带队列的快照按账号、服务、文档和标签页写进本机 `meta`。
3. 服务只在客户端基线等于当前 `seq` 时接受写入，验证修改范围、标题单行、文本和长度。落后的请求先取得从旧基线之后的增量，不能假定本次提交已经生效。
4. `TeamBuffer.receive` 按序消费更新。作者与队首操作号均匹配才移除队首。其他修改通过 `ChangeSet.map` 与本机待提交修改互相映射，更新当前文本并重新提交。正文修改自动合并，任务字段另用版本检查。
5. 前台文档约每秒交换一次，输入后约 180 毫秒安排上传，后台约 5.5 秒，普通网络错误后约 3 秒重试。输入法组字期间推迟交换。协作首页前台约 6 秒刷新一次。在线状态保存在进程内，约 7.5 秒无更新后失效。
6. 一次最多返回 64 条增量，并按累计补丁字符串长度提前截断。有剩余会继续请求。最近 1,000 次变更以外无法保证接续。缺少连续增量且仍有修改、权限丢失或会话过期时，先保留本机草稿。

## 7. SQLite 表与删除语义

启动时创建目录和缺失表，开启 WAL、外键、忙等待和 secure_delete。个人和协作关键写入使用 `BEGIN IMMEDIATE`。数据库路径来自 `XY_DATA` 或项目 `data/xuye.sqlite`。

| 数据表 | 职责与关联 |
| --- | --- |
| `users`、`sessions`、`codes` | 用户、设备会话及邮箱验证码。会话与用户关联，重置密码清理旧会话 |
| `entries`、`history`、`receipts` | 个人当前值、完整版本快照、写入回执。过期回执清理周期约 30 天 |
| `shares` | 每个账号、文档至多一个当前发布记录，包含独立快照及失效时间 |
| `alarms`、`subscriptions`、`config` | 个人任务闹点、账号主推送设备、服务配置及 VAPID 密钥 |
| `rooms`、`room_members` | 创建者、内容、角色与待处理邀请。删除成员触发解除指派 |
| `room_updates`、`room_versions` | 连续变更日志与限量标题正文快照，保留策略独立 |
| `room_tasks`、`room_comments` | 任务、负责人、版本与讨论。讨论通过 `parent` 指向主题 |

回收站清理会留下新的修订号和空正文标记，供其他设备移除本机条目。登录账号的历史查询窗口与当前条目保留是两件事。创建者账号删除前，仍有其他成员的房间会先移交所有权；没有其他成员的房间随账号删除。服务启动和每小时执行个人数据清理，约每 15 秒扫描可派发的提醒。使用同一数据目录启动第二个服务会引入重复调度和状态不一致风险。

## 8. 修改时需要一并验证什么

- 新增字段时检查共享模型、默认值、旧缓存和 JSON 导入兼容、导出过滤和服务器保存。旧版客户端可能忽略新增字段，需要明确版本兼容边界。
- 新增接口时同步审查会话校验、桌面临时入口限制、请求体格式、Android 路径白名单、测试和[接口参考](07-api.md)。
- 新增服务器运行依赖时同步更新 `scripts/package.mjs` 的运行依赖清单。开发机能运行不等于精简部署包依赖齐全。
- 更改权限必须以服务端验证为准。至少覆盖未接受邀请、只读、降权、移除、归档和过期会话。变更同步协议需覆盖丢响应、重发和两端同时输入。
