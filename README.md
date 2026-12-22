# TidyDesk

TidyDesk 是一个面向 Windows 的轻量桌面效率与个人协同工具，基于 `Tauri 2 + React + TypeScript + Rust` 构建，配套独立协同服务端（`server/`）与移动端 Web/Android 客户端（`mobile-android/`）。它通过一块永久置顶的 2×2 桌面悬浮手柄，串联 **待办看板与排期、快捷记录与桌面便签、GDI 截屏与 Win32 原生贴纸、系统全局快捷键、多工作区同步、快照备份与在线更新**。

> **快速导航**：[核心能力](#核心能力) · [目录结构](#目录结构) · [本地开发](#本地开发) · [打包发布](#打包发布) · [数据存储](#数据存储) · [文档入口](#文档入口)
>
> **快捷构建与安装包位置**：
> - 本地桌面安装包：`npm run tauri:bundle`（需签名私钥；本地未签名验证可用 `npx tauri build`）→ `src-tauri/target/release/bundle/nsis/TidyDesk_<version>_x64-setup.exe`
> - 免安装主程序：`src-tauri/target/release/tidydesk.exe`
> - 完整发布物（含 `release-tauri/latest.json`）：`npm run tauri:build`
> - 同步服务 + 手机 PWA 一体包：`npm run server:package` → `release-server/tidydesk-sync-server-v<version>.zip`（手机浏览器访问 `http://<局域网IP>:8787/?mode=mobile` 可添加到主屏幕）

## 核心能力

- **2×2 永久置顶悬浮手柄**：可拖拽边缘手柄并记住跨屏位置与 DPI 缩放，集成「待办看板」「快捷记录」「截图贴纸」「系统设置」四大入口，并显示未完成待办数、未读评论/@提醒红点与更新提示。
- **待办看板与多视图协同**：支持项目独立的待处理/进行中/已完成三列、列尾新建任务、Markdown 卡片正文、结构化子任务、拍照/剪贴板/截屏/文件附件（`tidydesk-asset://` 受控协议与缩略图缓存）、PDF/Excel 只读预览、甘特排期视图、到期/周期提醒、评论与 `@` 提醒，以及批量归档。
- **快捷记录与桌面可编辑便签**：支持呼出即记空白草稿、剪贴板建议导入、不锁死自动标题、`#标签` 与状态筛选、搜索词高亮、安全外链直达、`- [ ]` 清单项、一键转待办，以及将任意记录贴到桌面成为独立可编辑的彩色便签（与主列表实时同步并带乐观并发保护）。
- **原生截屏与 Win32 分层贴纸**：基于 GDI 多屏冻结截屏与框选遮罩，支持贴图组切换与单一 Win32 后台线程 `WS_EX_LAYERED` 分层窗口贴纸（拖拽移动、边缘缩放、置顶、复制、另存为）。
- **原生全局快捷键体系**：支持可视化录入与冲突检测，覆盖区域截屏、截屏自动复制、自定义截屏、贴出待贴截图、切换贴纸显隐、切换贴纸组、呼出快捷记录与新建桌面便签。
- **多账号/多工作区同步与移动端伴侣**：基于 SQLite + Outbox 增量队列与 SSE 实时推送，支持本地模式、白名单/密码账号登录、`default` 共享工作区与 `private:<userId>` 私人空间隔离，配套浏览器 PWA（`?mode=mobile`）及 Capacitor Android 工程（`mobile-android/`）。
- **托盘常驻、快照备份与在线更新**：单实例系统托盘常驻（`Alt+F4` / 关闭窗口仅隐藏不误退）；支持带 SHA-256 校验的本地工作区快照备份/校验/恢复/删除（更新前与恢复前自动保护各最多 5 份，全局最多保留 20 份）；内置 `tauri-plugin-updater` 签名自动更新。

## 技术栈

- 前端：`React 18`、`TypeScript`、`Vite`、`Tailwind CSS`、`Vitest`
- 桌面容器：`Tauri 2`
- 原生逻辑：`Rust`（`rusqlite`、`windows`、`image`、`reqwest` 等）
- 协同服务端：`Node.js 22` 原生 HTTP / SSE / PostgreSQL 或本地存储（`server/`）
- 移动端：`Vite` Mobile 构建 + `Capacitor Android`（`mobile-android/`）
- 桌面 smoke 测试：`tauri-driver` + `WebDriverIO`（`e2e-tests/`）

## 目录结构

```text
TidyDesk/
├─ src/                     React 前端与桌面/移动端视图
│  ├─ components/           设置面板（settings/*）、热键录入弹窗等通用组件
│  ├─ context/              Workspace / Todo 全局状态
│  ├─ modules/              capture / handle / mobile / notes / settings / shared / stickers / todos
│  ├─ native/               前端到 Tauri IPC / Web HTTP / 离线存储适配器
│  ├─ services/             updater 等前端服务
│  ├─ types/                共享 TypeScript 类型契约
│  └─ utils/                通用前端工具
├─ src-tauri/               Tauri / Rust 桌面后端
│  ├─ icons/                Tauri 打包与托盘内嵌主图标（icon.ico）
│  ├─ src/
│  │  ├─ accounts/          多账号会话、DPAPI 凭据与工作区隔离
│  │  ├─ asset_protocol.rs  tidydesk-asset:// 受控只读资产协议（截图内存/附件/缩略图）
│  │  ├─ backup/            工作区快照创建、SHA-256 校验、原子恢复、删除与保留策略引擎
│  │  ├─ capture/           GDI 多屏截屏捕获、显示器快照与 snip 遮罩流程
│  │  ├─ commands/          IPC 窗口控制、剪贴板、事件与 E2E 测试命令桥
│  │  ├─ hotkeys/           全局快捷键解析、持久化、冲突检测与运行时注册
│  │  ├─ local_db/          SQLite WAL 本地工作区数据库与迁移
│  │  ├─ quick_notes.rs     快捷记录增量 SQLite 存储与乐观并发保护
│  │  ├─ resident.rs        开机自启、启动最小化、托盘显隐与驻留配置
│  │  ├─ shell/             2×2 把手与浮窗状态、多屏边界及生命周期管理
│  │  ├─ stickers/          贴纸持久化模型与 Win32 WS_EX_LAYERED 原生窗口渲染
│  │  ├─ sticky_notes/      独立桌面便签持久化、多窗容量控制与生命周期
│  │  ├─ sync/              增量 Outbox、成员级归并、HTTP 传输与 SSE 实时推送
│  │  ├─ todos/             待办看板、子任务、附件、评论、草稿、排序与到期提醒
│  │  ├─ tool_windows/      Todo / Capture / Settings / Snip 工具窗口生命周期
│  │  └─ updates/           自动更新配置、状态快照与每日调度
│  └─ tauri.conf.json
├─ server/                  零外部依赖 Node.js 协同服务端与静态 PWA 托管
├─ mobile-android/          Capacitor Android 伴侣工程
├─ e2e-tests/               Tauri 多窗口 smoke 测试
├─ scripts/                 构建、版本一致性校验、Android 同步与服务端打包脚本
└─ docs/                    用户文档与架构设计文档
```

## 职责边界

- `src/modules/*` 与 `src/components/*` 只负责 UI 与交互流程；`src/native/*` 统一隔离桌面 Tauri IPC 与移动端 Web/离线 HTTP 调用。
- `src-tauri/src/commands/*`、`tool_windows/*`、`shell/*` 负责窗口生命周期与系统入口；业务状态与存储规则按领域内聚在 `todos/`、`quick_notes.rs`、`sticky_notes/`、`backup/`、`sync/`、`accounts/`、`capture/`、`stickers/`、`hotkeys/` 中。
- `src-tauri/src/stickers/native_window.rs` 使用单一 Win32 后台 UI 线程 + `WS_EX_LAYERED` 原生分层窗口承载全部桌面贴纸，避免为每张贴纸创建独立 WebView2 进程。
- 应用内截图背景与待办图片附件统一经 `tidydesk-asset://` 受控只读协议读取，配合显式 CSP 限制脚本与跨源访问。

## 本地开发

所有 npm 命令都在仓库根目录（包含 `package.json` 的 `TidyDesk/`）执行：

### 环境要求

- `Node.js 18+`（CI 使用 `Node.js 22`）
- `Rust` / `cargo`（Windows MSVC 工具链：`stable-x86_64-pc-windows-msvc`）
- `Microsoft Visual Studio C++ Build Tools`（提供 Windows SDK 与 MSVC 链接器）
- `Windows 10/11`

### 安装与启动

```powershell
npm install
npm run dev        # 启动完整 Tauri 桌面应用（等价于 npm run tauri:dev）
npm run dev:web    # 仅启动前端 Vite 页面（无 Tauri IPC 桌面能力）
```

### 常用检查与测试

```powershell
npm run check                                       # tsc && vite build + cargo fmt --check + cargo check
npm run test:web                                    # 运行前端 Vitest 单元测试
cargo test --manifest-path src-tauri/Cargo.toml     # 运行 Rust 单元测试
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

### 图标替换说明

- 当前桌面应用打包、窗口与系统托盘统一使用 [src-tauri/icons/icon.ico](src-tauri/icons/icon.ico)（在 `src-tauri/tauri.conf.json` 的 `bundle.icon` 中声明）。
- 如需更换应用图标，请导出包含 `16x16`、`32x32`、`48x48`、`256x256` 尺寸的多分辨率 ICO 替换该文件，再运行 `npm run tauri:dev` 或 `npm run tauri:bundle` 验证效果。

### 常见报错

| 报错/现象 | 原因 | 处理 |
| --- | --- | --- |
| `Could not read package.json` | 当前终端不在仓库根目录 | 先 `cd` 到仓库根目录，或使用 `npm --prefix <路径> run dev` |
| `Port 3000 is already in use` | 上一次 Vite/Tauri dev 进程未退出 | 关闭旧终端或结束占用 3000 端口的 node 进程 |
| 浏览器里提示桌面能力不可用 | 启动的是 `dev:web` 而非 `dev` | 改用 `npm run dev` |
| `link.exe` 缺失或 MSVC 链接失败 | 未安装 C++ Build Tools 或工具链不是 MSVC | 安装 C++ Build Tools 并确认 `rustup default stable-x86_64-pc-windows-msvc` |

## 打包发布

```bash
npm run tauri:verify-version   # 校验 package.json / Cargo.toml / mobile-android / Gradle / Tag 版本一致
npm run tauri:bundle           # 打包 NSIS 安装包及 .sig 签名产物
npm run tauri:manifest         # 生成 release-tauri/latest.json
npm run tauri:build            # 一键打包并生成 updater manifest（等价于 npm run tauri:release）
npm run server:package         # 打包协同服务端 + 手机 PWA 一体包
```

### 打包签名环境变量

打包发布需要至少配置以下环境变量之一（构建脚本会优先读取当前终端，未设置时自动回退读取 Windows 用户环境变量）：

- `TAURI_SIGNING_PRIVATE_KEY` 或 `TAURI_SIGNING_PRIVATE_KEY_PATH`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`（若私钥无密码可设为空字符串 `""`）

常用可选变量：`TIDYDESK_UPDATER_NOTES`、`TIDYDESK_UPDATER_BASE_URL`、`TIDYDESK_UPDATER_MANIFEST_DIR`、`TAURI_TARGET_TRIPLE`。推送 `v*` 标签会触发 `.github/workflows/release.yml` 自动构建并上传桌面安装包、`.sig`、`latest.json` 与服务端/手机 Web 包至 GitHub Release。

## 数据存储

应用本地数据位于 Tauri `app_data_dir()` 下（本地模式与各账号/工作区按作用域物理隔离）：

- `tidydesk-local.db`（以及 `accounts/<userId>/workspaces/<workspaceId>/` 对应工作区数据库）：以 SQLite WAL 存储待办卡片、子任务、附件索引、评论、快捷记录与同步 Outbox。
- `todos/attachments/projects/<project_id>/cards/<card_id>/attachments/`（TODO 项目级附件目录）：图片原图、缩略图与 PDF、Office、文本、表格和压缩包附件按项目隔离落盘，通过受控路径读取。未归属任务使用 `unassigned`，旧卡片目录会兼容迁移。设计与迁移说明见 [TODO 项目物理文件夹与附件预览设计](docs/development/TODO_PROJECT_FILE_STORAGE_AND_PREVIEW_DESIGN.md)。
- `sticky-notes.json`：已贴桌面便签的位置、配色与置顶状态。
- `stickers/`：桌面贴纸图片与状态数据。
- `backups/`：本地工作区快照根目录（含 `snapshot-*` 手动快照、`pre-update-*` 与 `pre-restore-*` 自动保护快照，受全局 20 份保留策略治理）。
- `settings/resident.json`、`hotkeys.json`、`updates.json`：常驻设置、全局快捷键绑定与更新检查状态。

## 文档入口

- [文档中心](docs/README.md)：用户文档与核心架构文档导航。
- [快速开始](docs/user/QUICK_START.md)：安装后如何上手悬浮手柄、待办、快捷记录、贴纸与备份。
- [自动更新指南](docs/user/AUTO_UPDATE_GUIDE.md)：Tauri updater 发布、签名与排障说明。
- [更新日志](CHANGELOG.md)：各版本功能与修复记录。

## Tauri UI 自动化

仓库内置基于 `tauri-driver + WebDriverIO` 的桌面多窗口 smoke 测试（[e2e-tests/specs/tidydesk-smoke.e2e.mjs](e2e-tests/specs/tidydesk-smoke.e2e.mjs)），覆盖：

- 待办窗口（`todos`）打开与关闭，并验证手柄保持永久置顶
- 独立设置窗口（`settings`）打开与关闭
- 截图遮罩（`snip`）打开后按 `Esc` 取消，并验证手柄恢复响应与置顶

运行前需准备 `tauri-driver`（`cargo install tauri-driver --locked`）、与本机 Edge 主版本匹配的 `msedgedriver.exe`（可设环境变量 `TIDYDESK_EDGE_DRIVER_PATH`），并执行 `npm run test:e2e:install` 与 `npm run test:e2e:tauri`（若已提前构建可执行文件，可设置 `$env:TIDYDESK_SKIP_E2E_BUILD='1'` 跳过重编）。
