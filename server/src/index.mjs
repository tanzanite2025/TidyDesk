import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAuthService, canWriteWorkspace } from './auth.mjs';
import {
  resolveDefaultDataDir,
  resolveDefaultWebDistDir,
  resolveServerPackageDir,
  sanitizeWorkspaceId
} from './fs_utils.mjs';
import { createServerStorage } from './storage_factory.mjs';
import { resolveBlobContentType } from './storage_shared.mjs';

const SERVER_PACKAGE_DIR = resolveServerPackageDir(import.meta.url);

const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_BLOB_BYTES = 25 * 1024 * 1024;

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function resolveServerAppVersion() {
  const candidates = [
    path.join(SERVER_PACKAGE_DIR, 'package.json'),
    path.resolve(SERVER_PACKAGE_DIR, '..', 'package.json')
  ];
  for (const pkgPath of candidates) {
    if (!fs.existsSync(pkgPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (parsed?.version && String(parsed.version).trim()) {
        return String(parsed.version).trim();
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function resolveStaticCacheControl(target, rootResolved) {
  const ext = path.extname(target).toLowerCase();
  if (ext === '.html' || ext === '.webmanifest') {
    return 'no-cache';
  }
  const relPosix = path.relative(rootResolved, target).split(path.sep).join('/');
  if (relPosix.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function applyCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, X-TidyDesk-User, x-tidydesk-sha256'
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
}

function sendJson(res, status, payload) {
  applyCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`Payload exceeds ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBuffer(req, MAX_JSON_BYTES);
  if (buf.length === 0) return {};
  return JSON.parse(buf.toString('utf8'));
}

function tryServeStaticWeb(webDistDir, pathname, res) {
  if (!webDistDir || !fs.existsSync(webDistDir)) return false;
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (!rel || rel.includes('..') || rel.includes('\\')) return false;
  const rootResolved = path.resolve(webDistDir);
  let target = path.resolve(rootResolved, rel);
  if (!target.startsWith(rootResolved + path.sep) && target !== rootResolved) {
    return false;
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    // Fallback to index.html for SPA routes when no extension is requested
    if (path.extname(rel)) return false;
    target = path.join(rootResolved, 'index.html');
    if (!fs.existsSync(target)) return false;
  }
  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const buf = fs.readFileSync(target);
  applyCorsHeaders(res);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    'Cache-Control': resolveStaticCacheControl(target, rootResolved)
  });
  res.end(buf);
  return true;
}

export function createSyncServer({
  dataDir = resolveDefaultDataDir(SERVER_PACKAGE_DIR),
  webDistDir = resolveDefaultWebDistDir(SERVER_PACKAGE_DIR),
  tokensMap = null,
  allowAnyDevToken = process.env.NODE_ENV !== 'production',
  storeDriver = undefined,
  pgUrl = undefined,
  pgClient = null,
  minioConfig = undefined,
  blobStore = null
} = {}) {
  const storage = createServerStorage(dataDir, {
    driver: storeDriver,
    pgUrl,
    pgClient,
    minioConfig,
    blobStore
  });
  const { store, userRegistry } = storage;
  const auth = createAuthService({ tokensMap, allowAnyDevToken, userRegistry });
  const sseSubscribers = new Map();

  function addSubscriber(workspaceId, res) {
    let set = sseSubscribers.get(workspaceId);
    if (!set) {
      set = new Set();
      sseSubscribers.set(workspaceId, set);
    }
    set.add(res);
    return () => {
      set.delete(res);
      if (set.size === 0) {
        sseSubscribers.delete(workspaceId);
      }
    };
  }

  function broadcastSyncChanged(workspaceId, payload) {
    const set = sseSubscribers.get(workspaceId);
    if (!set || set.size === 0) return;
    const frame = `event: sync-changed\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) {
      if (!res.destroyed) {
        res.write(frame);
      }
    }
  }

  const heartbeatTimer = setInterval(() => {
    for (const set of sseSubscribers.values()) {
      for (const res of set) {
        if (!res.destroyed) {
          res.write(': keep-alive\n\n');
        }
      }
    }
  }, 25_000);
  heartbeatTimer.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'OPTIONS') {
        applyCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'GET' && pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          service: 'tidydesk-sync-server',
          version: 1,
          storeDriver: storage.driver,
          blobMode: storage.blobMode,
          appVersion: resolveServerAppVersion()
        });
        return;
      }

      if (method === 'GET' && !pathname.startsWith('/api/')) {
        if (tryServeStaticWeb(webDistDir, pathname, res)) {
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/auth/register') {
        if (String(process.env.TIDYDESK_ALLOW_REGISTER || 'true').toLowerCase() === 'false') {
          sendJson(res, 403, { error: '当前服务端未开放自助注册，请联系运维创建账号' });
          return;
        }
        const body = await readJsonBody(req);
        const created = await userRegistry.createUser({
          userId: body.userId,
          password: body.password,
          displayName: typeof body.displayName === 'string' ? body.displayName : ''
        });
        const defaultWorkspaceId = `private:${created.userId}`;
        await store.ensureWorkspaceAccess(created.userId, defaultWorkspaceId);
        const rawLabel =
          typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
            ? body.deviceLabel.trim()
            : 'device';
        const issued = await userRegistry.issueToken({
          userId: created.userId,
          label: rawLabel
        });
        sendJson(res, 200, {
          ok: true,
          userId: issued.userId,
          displayName: issued.displayName,
          token: issued.token,
          tokenId: issued.tokenId,
          label: issued.label,
          defaultWorkspaceId
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/login') {
        const body = await readJsonBody(req);
        const resAuth = await userRegistry.verifyPassword(body.userId, body.password);
        if (!resAuth.ok) {
          sendJson(res, resAuth.status || 401, { error: resAuth.error });
          return;
        }
        const rawLabel =
          typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
            ? body.deviceLabel.trim()
            : 'device';
        const issued = await userRegistry.issueToken({
          userId: resAuth.user.userId,
          label: rawLabel
        });
        sendJson(res, 200, {
          ok: true,
          userId: issued.userId,
          displayName: issued.displayName,
          token: issued.token,
          tokenId: issued.tokenId,
          label: issued.label
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/verify') {
        const body = await readJsonBody(req);
        const authRes = await auth.authenticateRequest(req, body.userId);
        if (!authRes.ok) {
          sendJson(res, authRes.status, { error: authRes.error });
          return;
        }
        const safeWsId = sanitizeWorkspaceId(body.workspaceId, 'default');
        const role = await store.ensureWorkspaceAccess(authRes.userId, safeWsId);
        sendJson(res, 200, {
          ok: true,
          userId: authRes.userId,
          displayName: authRes.displayName || authRes.userId,
          workspaceId: safeWsId,
          role
        });
        return;
      }

      const authRes = await auth.authenticateRequest(req);
      if (!authRes.ok) {
        sendJson(res, authRes.status, { error: authRes.error });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/logout') {
        const revoked = await userRegistry.revokeTokenByValue(authRes.userId, authRes.token);
        sendJson(res, 200, revoked);
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/password') {
        const body = await readJsonBody(req);
        const pwdCheck = await userRegistry.verifyPassword(authRes.userId, body.oldPassword);
        if (!pwdCheck.ok) {
          sendJson(res, pwdCheck.status || 401, { error: pwdCheck.error || '原密码校验失败' });
          return;
        }
        await userRegistry.setPassword({
          userId: authRes.userId,
          newPassword: body.newPassword,
          revokeAll: Boolean(body.revokeAll)
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/auth/sessions') {
        sendJson(res, 200, {
          sessions: await userRegistry.listSessionsForUser(authRes.userId, authRes.token)
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/sessions/revoke') {
        const body = await readJsonBody(req);
        const tokenId = String(body.tokenId || '').trim();
        if (!tokenId) {
          sendJson(res, 400, { error: '缺少待吊销的 tokenId' });
          return;
        }
        const revoked = await userRegistry.revokeTokenById({
          userId: authRes.userId,
          tokenId,
          isAdmin: false
        });
        sendJson(res, 200, { ok: true, ...revoked });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/workspaces') {
        sendJson(res, 200, {
          workspaces: await store.listWorkspacesForUser(authRes.userId)
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/workspaces') {
        const body = await readJsonBody(req);
        const workspace = await store.createSharedWorkspace({
          userId: authRes.userId,
          title: body.title
        });
        sendJson(res, 200, { ok: true, workspace });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/workspaces/join') {
        const body = await readJsonBody(req);
        const workspace = await store.joinWorkspaceByInvite({
          userId: authRes.userId,
          inviteCode: body.inviteCode
        });
        sendJson(res, 200, { ok: true, workspace });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/workspaces/members') {
        const wsId = sanitizeWorkspaceId(url.searchParams.get('workspaceId'), 'default');
        const rawMembers = await store.listWorkspaceMembers({
          userId: authRes.userId,
          workspaceId: wsId
        });
        const members = [];
        for (const item of rawMembers) {
          const userInfo = await userRegistry.getUserPublic(item.userId);
          members.push({
            userId: item.userId,
            displayName: userInfo?.displayName || item.userId,
            role: item.role
          });
        }
        sendJson(res, 200, { members });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/workspaces/invites') {
        const wsId = sanitizeWorkspaceId(url.searchParams.get('workspaceId'), 'default');
        const invites = await store.listWorkspaceInvites({
          userId: authRes.userId,
          workspaceId: wsId
        });
        sendJson(res, 200, { invites });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/workspaces/invites') {
        const body = await readJsonBody(req);
        const invite = await store.createWorkspaceInvite({
          userId: authRes.userId,
          workspaceId: body.workspaceId,
          role: body.role,
          maxUses: body.maxUses,
          expiresInHours: body.expiresInHours
        });
        sendJson(res, 200, { ok: true, invite });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/workspaces/invites/revoke') {
        const body = await readJsonBody(req);
        const invite = await store.revokeWorkspaceInvite({
          userId: authRes.userId,
          workspaceId: body.workspaceId,
          inviteCode: body.inviteCode
        });
        sendJson(res, 200, { ok: true, invite });
        return;
      }

      const workspaceId = sanitizeWorkspaceId(url.searchParams.get('workspaceId'), 'default');
      const role = await store.ensureWorkspaceAccess(authRes.userId, workspaceId);

      if (method === 'GET' && pathname === '/api/v1/sync/events') {
        applyCorsHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive'
        });
        const snapshot = await store.pullSince({ workspaceId, cursor: null });
        res.write(
          `event: ready\ndata: ${JSON.stringify({
            workspaceId,
            cursor: snapshot.nextCursor
          })}\n\n`
        );
        const detach = addSubscriber(workspaceId, res);
        req.on('close', detach);
        res.on('close', detach);
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/media/presign') {
        if (!canWriteWorkspace(role)) {
          sendJson(res, 403, { error: 'Workspace viewer cannot upload media' });
          return;
        }
        const body = await readJsonBody(req);
        const presigned = await store.presignMedia({ ...body, workspaceId });
        sendJson(res, 200, presigned);
        return;
      }

      const blobMatch = pathname.match(/^\/api\/v1\/media\/blob\/(thumb|original|file)\/([^/]+)$/);
      if (blobMatch) {
        const [, kind, key] = blobMatch;
        if (method === 'PUT') {
          if (!canWriteWorkspace(role)) {
            sendJson(res, 403, { error: 'Workspace viewer cannot upload media' });
            return;
          }
          const buf = await readBuffer(req, MAX_BLOB_BYTES);
          const sha256 = String(req.headers['x-tidydesk-sha256'] || '');
          await store.writeBlob({ kind, key, buffer: buf, sha256, workspaceId });
          sendJson(res, 200, { ok: true, kind, key, sizeBytes: buf.length });
          return;
        }
        if (method === 'GET') {
          const buf = await store.readBlob({ kind, key });
          if (!buf) {
            sendJson(res, 404, { error: 'Media blob not found' });
            return;
          }
          if (!(await store.canReadBlob({ key, workspaceId }))) {
            sendJson(res, 403, { error: 'Media blob is not accessible in this workspace' });
            return;
          }
          const contentType = resolveBlobContentType(key);
          const headers = {
            'Content-Type': contentType,
            'Content-Length': buf.length,
            'Cache-Control': 'private, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff'
          };
          if (kind === 'file') {
            const rawName = (url.searchParams.get('name') || key).replace(/[\r\n"/\\]/g, '_');
            const asciiFallback = rawName.replace(/[^\x20-\x7E]/g, '_') || 'attachment';
            headers['Content-Disposition'] =
              `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`;
          }
          applyCorsHeaders(res);
          res.writeHead(200, headers);
          res.end(buf);
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/sync/push') {
        const body = await readJsonBody(req);
        const targetWorkspaceId = sanitizeWorkspaceId(body.workspaceId, workspaceId);
        const targetRole = await store.ensureWorkspaceAccess(authRes.userId, targetWorkspaceId);
        if (!canWriteWorkspace(targetRole)) {
          sendJson(res, 403, { error: 'Workspace viewer cannot push changes' });
          return;
        }
        const entries = Array.isArray(body.entries) ? body.entries : [];
        const result = await store.pushEntries({
          workspaceId: targetWorkspaceId,
          actorId: authRes.userId,
          authorName: authRes.displayName || authRes.userId,
          role: targetRole,
          entries
        });
        if (result.acked.length > 0) {
          broadcastSyncChanged(targetWorkspaceId, {
            workspaceId: targetWorkspaceId,
            cursor: result.nextCursor,
            actorId: authRes.userId,
            entityKinds: Array.from(new Set(entries.map(e => e.entityKind).filter(Boolean)))
          });
        }
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/sync/pull') {
        const cursor = url.searchParams.get('cursor');
        const pulled = await store.pullSince({ workspaceId, cursor });
        sendJson(res, 200, pulled);
        return;
      }

      sendJson(res, 404, { error: `Unknown route: ${method} ${pathname}` });
    } catch (err) {
      const status =
        err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
          ? err.status
          : 500;
      sendJson(res, status, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  let closeStoragePromise = null;
  function closeStorageOnce() {
    if (!closeStoragePromise) {
      closeStoragePromise = Promise.resolve(storage.close()).catch(err => {
        console.error('[TIDYDESK-SYNC] Failed closing storage:', err);
      });
    }
    return closeStoragePromise;
  }

  server.on('close', () => {
    clearInterval(heartbeatTimer);
    for (const set of sseSubscribers.values()) {
      for (const res of set) {
        if (!res.destroyed) res.end();
      }
      set.clear();
    }
    sseSubscribers.clear();
    void closeStorageOnce();
  });

  return {
    server,
    store,
    users: userRegistry,
    driver: storage.driver,
    blobMode: storage.blobMode,
    closeStorage: closeStorageOnce
  };
}

/**
 * Register idempotent SIGTERM/SIGINT graceful shutdown so container orchestration stops
 * without dropping active SQLite WAL checkpoints or leaving SSE clients dangling.
 */
export function installGracefulShutdown(
  server,
  { closeStorage = null, timeoutMs = 8000, onExit = code => process.exit(code) } = {}
) {
  let shuttingDown = false;
  const shutdown = signal => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[TIDYDESK-SYNC] Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error(`[TIDYDESK-SYNC] Graceful shutdown timed out after ${timeoutMs}ms`);
      onExit(1);
    }, timeoutMs);
    forceTimer.unref?.();

    server.close(err => {
      if (err) {
        console.error('[TIDYDESK-SYNC] Error while closing HTTP server:', err);
      }
      Promise.resolve(closeStorage ? closeStorage() : undefined).finally(() => {
        clearTimeout(forceTimer);
        onExit(err ? 1 : 0);
      });
    });
    server.closeAllConnections?.();
  };

  const handleSigterm = () => shutdown('SIGTERM');
  const handleSigint = () => shutdown('SIGINT');
  process.on('SIGTERM', handleSigterm);
  process.on('SIGINT', handleSigint);

  return {
    trigger: shutdown,
    detach: () => {
      process.off('SIGTERM', handleSigterm);
      process.off('SIGINT', handleSigint);
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port =
    process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 8787;
  const host = process.env.HOST || '0.0.0.0';
  const tokensMap = process.env.TIDYDESK_SYNC_TOKENS
    ? JSON.parse(process.env.TIDYDESK_SYNC_TOKENS)
    : null;
  const { server, closeStorage } = createSyncServer({
    dataDir: resolveDefaultDataDir(SERVER_PACKAGE_DIR),
    tokensMap
  });
  installGracefulShutdown(server, { closeStorage });
  server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[TIDYDESK-SYNC] Listening on http://${host}:${actualPort}`);
    console.log(`[TIDYDESK-SYNC] Mobile H5 URL: http://127.0.0.1:${actualPort}/?mode=mobile`);
  });
}
