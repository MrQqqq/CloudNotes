# 接口参考

适用于同版本客户端和服务端的开发与排障。接口属于应用内部协议，尚无独立版本前缀。示例使用虚构数据，写入演示通过项目测试夹具启动临时服务。生产环境请通过正式客户端管理资料。

## 1. 调用约定

- 所有表中的路径已经包含 `/api`。除 APK 和静态页面外，收发 JSON。POST 带 `Content-Type: application/json` 及 `x-cloudnotes: 1`，兼容旧头 `x-xuye: 1`。请求体解析上限 `10mb`。
- 浏览器来源应与服务同源或精确匹配 `PUBLIC_URL`。开发模式额外允许 `http://127.0.0.1:5173` 和 `http://localhost:5173`。
- 认证成功后由客户端保留 `xy_session` Cookie。受保护接口同时要求 `x-account` 等于返回的账号 `id`。`sid` 是设备会话记录 ID，不能替代 Cookie，也不要把它当作账号 ID。
- 会话初始有效期 30 天。设备列表中的 `last` 是最近活动时间，更新它不会延长到期时间。重设密码会撤销原会话，修改密码或邮箱后仅保留当前会话。
- 共享标识符通常匹配 `^[A-Za-z0-9_-]{1,90}$`。时间戳用毫秒。日历日期用 `YYYY-MM-DD`，未设置日期以空串表示。JSON 里的布尔值与数据库返回的 0/1 标志应按各接口处理。
- 普通错误一般是 `{ "error": "可显示的提示" }`。个人保存冲突使用成功响应中的特殊字段。客户端必须同时检查状态码和响应内容。

## 2. 无需已登录账号的接口

| 方法与路径 | 输入 | 成功响应及说明 |
| --- | --- | --- |
| GET `/api/health` | 无 | `{app,version}`，用于核对服务版本 |
| GET `/api/me` | 可带现有会话 | `account` 为 `{id,email,sid}` 或 null，另有 `apk,verify,invite,vapid,desktop,temporaryLan` |
| POST `/api/code` | `email` | `{ok:true}`，要求 SMTP。每 10 分钟限 5 次请求，同一邮箱另有间隔 |
| POST `/api/auth` | `mode,email,password,device`，按需带 `code,access` | `{id,email,sid}` 和 Set-Cookie。每 10 分钟限 30 次请求 |
| GET `/api/read/:token` | 分享令牌 | `{body:{title,body,assets},stamp,expires}`。每分钟限 240 次，撤回或过期为 404 |
| GET `/s/:token` | 分享令牌 | 返回 HTML 外壳，内容由网页再取 `/api/read/:token` |
| GET `/downloads/CloudNotes.apk` | 无 | APK 文件，未随包提供时为 404。先看 `/api/me` 的 `apk` |
| POST `/api/clip/token` | `email,password` | `{ok,id,email,token}`，供网页剪藏扩展登录。每 10 分钟限 20 次 |
| POST `/api/clip` | `title,url,text,excerpt,destination` | 已登录会话或 `x-clip-token` 时写入账号；本机未登录时进入本地剪藏队列。`destination` 取 `inbox`、`notes` 或 `reading` |
| GET `/api/clips` | 无 | 仅本机回环地址可读取尚未导入的剪藏队列 |
| POST `/api/clips/ack` | `ids` | 仅本机回环地址可确认并移除已导入的剪藏 |

`mode` 取 `register`、`login`、`reset`。`device` 长度为 1 到 100，邮箱转小写，密码 8 到 128。启用注册邀请码时 `register` 要带 `access`。启用 SMTP 后注册、重设密码需要 `code`，未启用时无法重设。临时局域网入口只接受 `login`。

## 3. 账号、设备和通知

下表及后续所有 `/api` 接口均需有效会话和匹配的 `x-account`。

| 方法与路径 | 请求或查询 | 返回与副作用 |
| --- | --- | --- |
| POST `/api/logout` | 空对象 | 使当前会话失效，清除 Cookie |
| GET `/api/devices` | 无 | 数组，含 `id,device,last,push`，按活动时间倒序 |
| POST `/api/drop` | `id` 为目标会话 ID | 撤销当前账号其他设备的会话 |
| POST `/api/account` | `action,password`，按操作追加字段 | `change` 需 `next`，`email` 需新 `email` 和按需验证码，`erase` 永久删除账号。每 10 分钟限 12 次 |
| GET `/api/lan` | 桌面模式本机访问 | 返回网卡 `choices` 和当前 `active` 连接 |
| POST `/api/lan` | `ip` 为可用地址或 null | 开启临时连接或关闭，返回最新连接状态 |
| POST `/api/notifications` | `subscription` 为浏览器订阅，含 `endpoint,keys`，或 null | 设定当前账号唯一主设备，传 null 关闭。仅支持服务端允许的推送地址 |

临时局域网请求不能调用账号修改接口。桌面模式才挂载 LAN 路由。验证码、邀请码、真实订阅、会话和分享令牌都不应进入调试日志。

## 4. 个人同步、历史与分享

| 方法与路径 | 主要字段 | 返回 |
| --- | --- | --- |
| GET `/api/pull?after=0` | 非负整数游标 | `{items,more}`，每项含 `id,seq,device,item`。`item:null` 表示服务端清理 |
| POST `/api/save` | `{op,base,item}` | 新保存返回 `{seq,time}`，相同操作重发可只返回 `{seq}`，基线冲突返回 `{conflict:true,current}` |
| GET `/api/history/:id` | 条目 ID | 近 30 天最多 100 条 `{seq,stamp,device}` |
| GET `/api/history/:id/:seq` | 条目及版本号 | 当时的个人 Item，缺失或过期为 404 |
| GET `/api/shares` | 无 | 当前账号有效分享数组，含 `id,token,expires,stamp,seq,hidden` |
| POST `/api/share` | `id,seq,days,hide` | 发布或更新快照。`days` 仅 1、7、30，`hide` 为布尔值。旧版返回 409 |
| POST `/api/revoke` | `token` | 撤回当前账号对应分享 |

**首次拉取从 0 开始**，按返回的最后一个实际 `seq` 继续，不能用条数相加。每次最多 100 条，还会根据累计正文长度提前分页。`more` 为真时继续拉取。服务器返回的是各条目的最新状态，不能用拉取结果替代全部历史。

以下 JSON 用于**新建普通文档**。新条目用 `base:0`，修改时用当前已确认的 `seq`。`op` 每次正式新修改都要新建，只有重试同一请求才复用。`mode` 使用 `rich`。旧数据中的 `md` 仍可读取，打开后会转换成普通文档。

```json
{
  "op": "create-example-01",
  "base": 0,
  "item": {
    "id": "example-doc-01",
    "kind": "doc",
    "title": "周会记录",
    "body": "- [ ] 检查演示稿",
    "mode": "rich",
    "created": 1700000000000,
    "time": 1700000000000,
    "deleted": 0,
    "folder": "",
    "tags": ["周会"],
    "star": false,
    "archived": false,
    "tasks": [],
    "assets": {}
  }
}
```

上例清单只存在于正文。若要进入计划，需同时创建任务关联。完整字段约束在 `shared/model.mjs`。发布或建协作副本之前，先处理完待同步项并重读最新版本。

## 5. 协作命令

GET `/api/team` 返回 `{rooms,tasks}`。房间摘要含 `id,title,stamp,archived,role,pending,owner,people`，进行中的交接还会带上 `handoffTo,handoffEmail,handoffExpires`。待接受邀请不返回正文或该房间任务。归档项只保留在创建者的列表内。

POST `/api/team` 每分钟限 180 次，按 `action` 分派。除 `create` 外都必须传 `room`。普通成功响应为 `{ok:true}`，特殊响应见表。

| action | 其他字段 | 条件及结果 |
| --- | --- | --- |
| `create` | `title`，可选 `source,seq` | 新建，或按已同步的个人文档 ID 和版本创建副本，返回 `{id}` |
| `invite` | `email,role` | 创建者邀请同服务已注册账号，角色为 `editor`、`commenter` 或 `viewer` |
| `answer` | `accept` 布尔值 | 被邀请人接受或拒绝 |
| `member` | `user,role` | 创建者修改目标账号角色，传 null 表示移除或取消邀请 |
| `leave` | 无 | 非创建者退出 |
| `archive` | `value` 布尔值 | 创建者归档或恢复 |
| `handoff` | `user` | 创建者邀请已加入成员接任，邀请 7 天内有效 |
| `cancelHandoff` | 无 | 创建者撤回尚未确认的交接 |
| `answerHandoff` | `accept` 布尔值 | 被邀请成员接受或拒绝。接受后在同一事务中更换创建者 |
| `comment` | `text`，可选 `quote,parent` | 评论者及以上可发言。回复引用未解决的根话题 ID |
| `resolve` | `id,done` | 编辑者及以上处理任意话题，评论者只能处理自己发起的根话题 |
| `task` | `text,assignee,due,status`，更新还需 `id,version` | 编辑者及以上操作。`assignee` 是已加入的创建者或编辑者 ID，或 null |
| `removeTask` | `id,version` | 删除指定最新版本的任务 |
| `versions` | 无 | 返回 `{seq,stamp,email}` 数组 |
| `readVersion` | `seq` | 返回历史 `{title,body}` |
| `checkpoint` | `seq` | 编辑者及以上手动保留当前版本，版本必须仍一致 |

任务状态是 `todo`、`doing`、`done`。`due` 是有效日期或空串。新任务版本从 1 开始。更新是整项提交，先获取最新字段再改动，不能遗漏其他字段。更新成功后重新获取任务实际版本。旧 `version` 修改或删除返回 409。

## 6. 协作正文增量

POST `/api/team/live` 用于读取与提交正文。最初请求示例如下。

```json
{"room":"room-example","tab":"tab-example","after":-1}
```

- 首次 `after:-1` 不带修改，返回 `doc:{title,body,assets}`。公共返回字段为 `seq,meta,role,members,active,updates`。客户端未带最新 `meta` 时还会收到 `tasks,comments`。
- 后续 `after` 是本机已应用的连续版本，`meta` 是上次缓存的元数据版本。服务未返回任务或讨论时，保留上一份列表。`active` 可含同一人的多个在线设备。
- 提交时加 `change:{op,title,body}`，其中后两项是各自的 ChangeSet JSON 数组。直接传最终字符串会被拒绝。使用 `src/teamSync.ts` 和 `shared/changes.mjs` 生成并消费变更。
- 如果服务端领先，响应可能只包含其他人的更新。本机先映射未确认操作，看到自身作者和操作号的回执后才移除队首。响应中的 `seq` 可能高于本批最后一项，必须继续拉取缺口。
- 批次不得跳号，过旧基线、权限变化和登录失效要保护本机草稿。`room.meta`、`room.seq`、`task.version` 和个人同步游标各自独立。

### 电子书与公开书源

以下接口沿用已登录会话及匹配的 `x-account`。GET `/api/library` 返回 `{books,trash,limit,featured}`，书目摘要带有 `id,title,author,kind,source,bytes,chapters,progress,revision,stamp,deleted`。`books` 为当前可读书目，`trash` 为回收站。容量单位为字节。书籍详情以 `reading` 替代摘要中的 `progress`。

| POST 接口 | action 及主要参数 | 返回与约定 |
| --- | --- | --- |
| `/api/library` | `part` 加 `upload,part,chunk` | 客户端生成上传编号。将书名、作者、格式、章节数组组成的 JSON 以 UTF-8 编码，分段后分别转 Base64。序号从 0 开始，每段最多 512 KiB，同一段可重传 |
| `/api/library` | `status` 加 `upload` | 返回当前账号该上传编号已收到的 `{parts}` 序号数组，并刷新暂存时间，便于中断后续传 |
| `/api/library` | `commit` 加 `upload,parts,reading` | 1 至 128 段。成功返回 `{created,book}`。重复章节内容保留先前进度，缺段返回 409 |
| `/api/library` | `abort` 加 `upload` | 放弃当前账号对应的临时上传。超过 30 分钟的旧分段在后续清理时删除 |
| `/api/library` | `get` 加 `id` | 返回详情，其他账号的记录与不存在的记录均返回 404 |
| `/api/library` | `body` 加 `id,part` | 返回 `{chunk}`。逐段解码 Base64，拼接后统一解码 UTF-8，得到章节数组 |
| `/api/library` | `progress` 加 `id,revision,reading` | 返回最新详情。相同状态重发幂等。版本过期且内容不同返回 409 |
| `/api/library` | `trash` 加 `id,revision` | 将当前版本移入回收站，返回 `{ok:true}` |
| `/api/library` | `restore` 加 `id,revision` | 从回收站恢复，返回最新详情 |
| `/api/library` | `purge` 加 `id,revision` | 永久删除回收站中的记录，返回 `{ok:true}` |
| `/api/library` | `remove` 加 `id,revision` | 立即永久删除当前版本云端正文和阅读记录，返回 `{ok:true}` |
| `/api/catalog` | `search` 加 `term,page` | 关键词最多 100 字，页码 1 到 50。返回 `{books,more}`。仅显示有纯文本且目录标记为公开的书目 |
| `/api/catalog` | `download` 加 `id` | 仅接受目录中的数字编号。已有条目返回 `{created:false,book}`，否则返回 `{job}`。单账号同时处理一项 |
| `/api/catalog` | `status` 加 `job` | 处理中返回任务编号，完成返回 `{created,book}`。任务自创建起 3 分钟失效，失效后先重新拉书目 |

上传对象为 `{title,author,kind,chapters:[{title,text,html?}]}`，需要时可附带 `illustrations` 图片映射。阅读记录为 `{index,ratio,anchor?,progress,marks}`，章节序号从 0 开始，章内比例为 0 至 1，全文进度为 0 至 100 的整数。书签为 `{id,index,ratio,anchor?,snippet}`。每本最多 3,000 个书签。公开目录接口每分钟限制 180 次，检索结果缓存 15 分钟。上游超时或返回异常时提示重试。本机导入不依赖外站。

GET `/api/team/reminders` 返回当前账号的团队任务提醒 `{items,unread}`。每项含 `id,room,task,kind,due,text,roomTitle,stamp,seen`。`kind` 为 `assigned`、`upcoming` 或 `overdue`。POST `/api/team/reminders` 可传 `{ids}` 或 `{all:true}` 标记已读。任务完成、删除、改派或文档归档后，对应提醒会结束。

## 7. 可执行示例

在源码目录完成 `npm ci` 后，把以下代码另存为项目根的 `.verify-example.test.mjs`，执行 `node --test .verify-example.test.mjs`。测试夹具使用临时数据库和随机回环端口，结束后清理自己的测试数据。示例不需要正在运行的正式服务。测试文件只用于本机验证，无需提交。

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, item } from './tests/fixture.mjs'

test('从个人稿到团队任务', async (t) => {
  const { client } = await launch(t)
  const owner = client('桌面')
  const editor = client('手机')
  await owner.auth()
  const bob = await editor.auth('register', { email: 'editor@example.test' })
  const doc = item({ title: '周报', body: '待核对数据' })
  const { seq } = await owner.save(doc)
  const { id: room } = await owner.api('team', {
    action: 'create', title: '周报', source: doc.id, seq
  })
  await owner.api('team', { action: 'invite', room, email: bob.email, role: 'editor' })
  const open = { room, tab: 'mobile', after: -1 }
  await editor.api('team/live', open, 403)
  await editor.api('team', { action: 'answer', room, accept: true })
  await owner.api('team', {
    room, action: 'task', text: '核对数据', assignee: bob.id, due: '', status: 'todo'
  })
  const first = await editor.api('team/live', open)
  assert.equal(first.doc.body, doc.body)
  const task = first.tasks[0]
  await editor.api('team', { ...task, action: 'task', status: 'done' })
  await owner.api('team', { ...task, action: 'task', status: 'doing' }, 409)
  assert.equal((await owner.api('team')).tasks[0].status, 'done')
})
```

## 8. 错误与重试

| 状态 | 常见触发 | 处理 |
| --- | --- | --- |
| 400 | 格式、日期、负责人或修改范围不合法 | 修正输入和基线 |
| 401 | 认证失败、会话过期或账号头不匹配 | 保留草稿，重新确认账户 |
| 403 | 来源不符、权限不足、归档、临时入口限制 | 检查部署地址和实际角色，停止无权限写入 |
| 404 | 失效分享、缺少版本、邀请对象未注册、下载文件缺失 | 确认资源及服务版本 |
| 409 | 并发任务变更、旧分享预览、历史版本变化或增量断档 | 获取最新状态，保留原稿后再合并 |
| 413 | 请求体过大 | 缩减图片、拆分内容，检查代理限制 |
| 429 | 超过请求限制 | 降低频率，按服务提示等待 |
| 500 / 503 或网络断开 | 服务异常、邮件发送失败或结果未知 | 检查健康状态与日志。个人保存可按原操作号重试，创建任务和评论先核对是否已成功 |

更多用例见 `tests/api.test.mjs`、`tests/team.test.mjs` 与 `tests/client.test.mjs`。
