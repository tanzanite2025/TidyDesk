# TidyDesk 文档中心

这里集中维护当前版本有效的用户指南与核心架构文档。早期 Electron、文件收纳抽屉及历史 PoC 文档已清理，如需追溯早期设计可直接查看 Git 提交历史。

## 推荐阅读顺序

### 用户
1. [快速开始](./user/QUICK_START.md) - 悬浮手柄、待办看板、快捷记录与桌面便签、截图贴纸、快捷键与快照备份使用指南。
2. [自动更新指南](./user/AUTO_UPDATE_GUIDE.md) - 检查更新、签名发版流水线与常见问题排障。

### 开发者
1. [主项目 README](../README.md) - 当前架构、目录职责、开发/构建/测试与发布命令。
2. [TODO 富媒体与多账号协同演进路线图](./development/TODO_MEDIA_AND_COLLAB_ROADMAP.md) - 待办附件、多账号隔离与服务端协同阶段规划。
3. [TODO 数据链路与桌面/移动端协同架构指南](./development/TODO_SYNC_AND_MOBILE_ARCHITECTURE.md) - 全链路数据流、增量合并与移动端架构规范。
4. [TODO 项目物理文件夹与附件预览设计](./development/TODO_PROJECT_FILE_STORAGE_AND_PREVIEW_DESIGN.md) - 项目级本机附件目录、旧数据迁移和 PDF/Excel 预览方案。
5. [轻量账户管理、设备吊销与多工作区隔离指南](./development/TODO_AUTH_AND_WORKSPACE_GUIDE.md) - 密码登录、设备 Token 吊销、热加载 CLI 与私人/共享空间隔离规范。
6. [更新日志](../CHANGELOG.md) - 版本变化和历史功能记录。

## 目录分区

```text
docs/
├── README.md              # 文档中心入口
├── user/                  # 用户与发布运维指南
└── development/           # 当前仍在演进的架构与协同规范
```
