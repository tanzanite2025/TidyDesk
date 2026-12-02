# TidyDesk Sync Server

零外部 npm 依赖、基于 Node.js 22 原生运行的 TidyDesk 协同服务端（默认内置 `node:sqlite` WAL 事务数据库 `tidydesk-sync.db`，支持通过 `TIDYDESK_STORE_DRIVER=json` 秒级回退；也内置零依赖 PostgreSQL v3 驱动与 MinIO SigV4 对象存储适配器，可通过 `TIDYDESK_STORE_DRIVER=postgres` 启用并通过 `node src/migrate.mjs` 完成数据迁移与逐条对账）。服务端同时托管前端与移动端 PWA 静态资源（`/?mode=mobile`）。

---

## 方式一：云服务器 / NAS 容器部署（推荐，GitHub Packages GHCR）

每当发布正式版本时，GitHub Actions 会自动构建并推送 **`linux/amd64` + `linux/arm64` 双架构镜像**到 GitHub Container Registry（GHCR），**无需下载源码也无需解压代码目录**：

```bash
# 单机 SQLite 模式一键启动（默认监听 8787 端口，数据持久化在 Docker 卷 tidydesk_sync_data）
docker run -d \
  --name tidydesk-sync \
  --restart unless-stopped \
  -p 8787:8787 \
  -v tidydesk_sync_data:/data/sync \
  ghcr.io/tanzanite2025/tidydesk-sync:latest
```

或直接复制 `server/docker-compose.yml` 后执行：

```bash
# 默认 SQLite 单机模式
docker compose up -d

# 升级到最新版本并平滑重启（内置 SIGTERM 优雅关停与 SQLite WAL 收尾）
docker compose pull && docker compose up -d

# 如需开启 PostgreSQL + MinIO 集群存储（先修改 docker-compose.yml 中的环境变量）
docker compose --profile prod-db up -d
```

> **容器权限说明**：镜像默认使用非特权 `node` 用户（UID `1000`）运行。使用默认命名卷 `tidydesk_sync_data` 时权限自动就绪；若改为宿主机 bind mount（如 `-v /opt/tidydesk/data:/data/sync`），请确保宿主机目录对 UID `1000` 可写（`chown -R 1000:1000 /opt/tidydesk/data`）。

### 容器内运维 CLI（免重启热生效）

```bash
docker exec -it tidydesk-sync node src/cli.mjs useradd alice --password "YourStrongPassword!" --name "Alice"
docker exec -it tidydesk-sync node src/cli.mjs list
```

---

## 方式二：免 Docker 本地直跑（GitHub Release ZIP 部署包）

适合不想安装 Docker 的 Windows / Linux 本机或局域网环境（要求宿主机安装 **Node.js 22+**）：

1. 从 GitHub Releases 下载并解压 `tidydesk-sync-server-v<version>.zip`。
2. Windows 双击 `start.bat`，或在目录内运行：
   ```bash
   node src/index.mjs
   ```
   压缩包已内置预编译的 `dist/` 移动端 PWA 资源与同源 `Dockerfile` / `docker-compose.yml`。

---

## 方式三：从源码仓库构建与本地镜像验证

```bash
npm run build
npm run server:stage
docker build -f release-server/tidydesk-sync-server/Dockerfile -t tidydesk-sync:local release-server/tidydesk-sync-server
```

直接从代码库本地启动服务端与自动化测试：

```bash
node server/src/index.mjs
node --test server/test/*.test.mjs scripts/test-release-scripts.mjs
```

---

## 核心接口与访问路径

- 移动端 H5 / PWA：`http://<服务器IP>:8787/?mode=mobile`
- 健康探针：`GET /health`
- 认证与会话：`POST /api/v1/auth/register`、`POST /api/v1/auth/login`、`POST /api/v1/auth/verify`、`POST /api/v1/auth/logout`、`POST /api/v1/auth/password`、`GET /api/v1/auth/sessions`、`POST /api/v1/auth/sessions/revoke`
- 工作区与同步：`GET /api/v1/workspaces`、`GET /api/v1/sync/events?workspaceId=<id>`（SSE）、`POST /api/v1/sync/push`、`GET /api/v1/sync/pull`
- 媒体与附件：`POST /api/v1/media/presign`、`PUT / GET /api/v1/media/blob/:kind/:key`（`thumb` / `original` / `file`）
