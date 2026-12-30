# CloudNotes

在手机上随手记，在电脑上接着写。CloudNotes 把普通文档、Markdown、计划、团队共写和本机阅读放在同一个工作区。可以先以访客身份使用，再把需要跨设备的内容移入自己的服务。

**当前文档基线为 2.2.0** · Web / PWA · Windows x64 免安装版 · Android 8.0+ · Node.js / SQLite 自托管

> 源码目录沿用历史名称 `V1.0/`。判断版本请看 [package.json](V1.0/package.json)、实际服务的 `/api/health` 和 Android 应用信息。三者可能不同。

## 从这里开始

| 我想做什么 | 入口 |
| --- | --- |
| 第一次用，或选择安装方式 | [完整手册目录](V1.0/docs/README.md) · [安装说明](V1.0/README.md) · [纯文本快速上手](V1.0/使用说明.txt) |
| 手机记、电脑写，整理笔记和书摘 | [个人使用手册](V1.0/docs/01-personal.md) |
| 邀请成员、跟踪任务、找回协作草稿 | [协作与团队计划](V1.0/docs/02-team.md) |
| 备份、换电脑、恢复或处理同步异常 | [数据与恢复](V1.0/docs/03-data.md) · [故障排查](V1.0/docs/04-troubleshooting.md) |
| 部署家庭或小团队服务 | [部署与运维](V1.0/docs/05-deployment.md) |
| 理解实现、对接接口 | [架构与同步](V1.0/docs/06-architecture.md) · [接口参考](V1.0/docs/07-api.md) |
| 改代码、构建 APK、验证发布 | [开发与发布](V1.0/docs/08-development.md) |
| 决定下一版做什么 | [优化路线图与验收标准](V1.0/docs/09-roadmap.md) |

## 从仓库启动

准备 Node.js 24.12 或更高版本和 npm，在仓库根目录执行。Windows 免安装包用户直接运行解压后的 `启动CloudNotes.cmd`。

```sh
cd V1.0
npm ci
npm run build
npm test
npm start
```

打开 [本机工作区](http://127.0.0.1:4178/)，用[健康检查](http://127.0.0.1:4178/api/health)确认运行版本。需要临时连接手机时，停止当前进程后从同一目录执行 `node server/index.mjs --desktop`，登录后在设置中开启。

## 协作前先弄清数据在哪里

- 普通笔记按账号同步。两端同时修改同一旧版时，检查「冲突副本」。共同写作请从「协作」创建文档。
- 只读分享是一次发布的快照。协作邀请在应用内送达，双方须使用同一服务。
- 「导出完整备份」覆盖当前个人空间。团队任务、评论和成员关系需要备份服务端数据目录。电子书、进度和书签在本机，另存原书。
- 本仓库不分发个人数据、部署密钥、签名材料或本机构建产物。切勿把 `data/`、`.env` 或 `signing/` 加入提交。
