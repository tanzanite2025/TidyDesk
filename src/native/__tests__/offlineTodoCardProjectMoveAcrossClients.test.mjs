import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSyncServer } from '../../../server/src/index.mjs';
import { createWebHttpNativeClient } from '../web-http-adapter';
import { makeScopeStorageKey, readOfflineWorkspaceState } from '../web-offline-store';
import { WORKSPACE_DEFAULT_TODO_PROJECT_ID, resolveTodoCardProjectId } from '../../modules/todos/todoProjectGroupStorage';

function createDeviceStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('moves offline into an empty project, recovers after restart, downloads the subtask file on another device and moves back', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidydesk-project-move-'));
  const { server, store } = createSyncServer({ dataDir: directory, tokensMap: { alice: 'test-alice', bob: 'test-bob' } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const session = { userId: 'alice', workspaceId: 'default', token: 'test-alice', serverEndpoint: endpoint };
  const headers = { Authorization: 'Bearer test-alice', 'X-TidyDesk-User': 'alice' };
  const http = globalThis.fetch;
  const requestSyncFixture = async (route, body, method = 'POST') => {
    const response = await http(endpoint + route, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    return response.json();
  };
  let offlineMode = false;
  vi.stubGlobal('fetch', (url, options) => {
    if (offlineMode) return Promise.reject(new TypeError('Failed to fetch'));
    if (String(url).includes('/sync/events')) return Promise.resolve(new Response(null, { status: 204 }));
    return http(url, options);
  });
  vi.stubGlobal('window', { location: { protocol: 'http:', origin: endpoint, hostname: '127.0.0.1' } });
  const firstDeviceStorage = createDeviceStorage();
  vi.stubGlobal('localStorage', firstDeviceStorage);
  vi.stubGlobal('sessionStorage', createDeviceStorage());
  try {
    const fileBytes = Buffer.from('%PDF-1.4 subtask attachment fixture');
    const sha256 = createHash('sha256').update(fileBytes).digest('hex');
    const upload = await requestSyncFixture('/api/v1/media/presign', { sha256, kind: 'file', mimeType: 'application/pdf', fileName: 'notes.pdf' });
    expect((await http(endpoint + upload.fileUploadPath, { method: 'PUT', headers: { ...headers, 'x-tidydesk-sha256': sha256 }, body: fileBytes })).status).toBe(200);
    const attachment = { id: 'document', kind: 'file', originalName: 'notes.pdf', fileName: 'document.pdf', mimeType: 'application/pdf', sha256, remoteOriginalKey: upload.fileKey };
    const project = { id: 'empty', name: '空项目', createdAt: '1', updatedAt: '1' };
    const card = { id: 'card', title: '原任务', content: '正文', columnId: 'doing', position: '0042', boardId: 'default-board', attachments: [{ id: 'cover', kind: 'image' }], coverAttachmentId: 'cover', subtasks: [{ id: 'sub', title: '子任务', attachments: [attachment] }], projectId: null, projectName: null, createdAt: '1', updatedAt: '1' };
    await requestSyncFixture('/api/v1/sync/push', { workspaceId: 'default', entries: [
      { entityKind: 'todoProject', entityId: project.id, operation: 'upsert', payload: project },
      { entityKind: 'card', entityId: card.id, operation: 'upsert', payload: card },
      { entityKind: 'cardComment', entityId: 'comment', operation: 'upsert', payload: { id: 'comment', cardId: card.id, body: '留言', authorId: 'alice', createdAt: '1', updatedAt: '1' } }
    ] });
    const firstDevice = createWebHttpNativeClient();
    await firstDevice.sync.setRealtimeEnabled(false);
    await firstDevice.accounts.switchSession(session);
    await firstDevice.todos.readState();
    expect(await firstDevice.todos.listProjects()).toEqual([expect.objectContaining(project)]);
    const scopeKey = makeScopeStorageKey('alice', 'default');
    const legacy = JSON.parse(firstDeviceStorage.getItem(scopeKey));
    delete legacy.todoProjects;
    firstDeviceStorage.setItem(scopeKey, JSON.stringify(legacy));
    expect(readOfflineWorkspaceState('alice', 'default')).toMatchObject({ cards: [{ id: 'card' }], todoProjects: [] });
    offlineMode = true;
    const assignment = { id: card.id, projectId: project.id, projectName: '旧客户端伪名' };
    const rejectWrite = vi.spyOn(firstDeviceStorage, 'setItem').mockImplementationOnce(() => { throw Error('quota exceeded'); });
    await expect(firstDevice.todos.updateCard(assignment)).rejects.toThrow(/quota/);
    rejectWrite.mockRestore();
    expect((await firstDevice.todos.getCardDetail(card.id)).projectId).toBeNull();
    expect((await firstDevice.sync.getStatus()).pendingCount).toBe(0);
    const moved = (await firstDevice.todos.updateCard(assignment)).cards[0];
    expect(moved).toMatchObject({ projectId: project.id, projectName: project.name, columnId: 'doing', position: '0042' });
    const persistedMove = firstDeviceStorage.getItem(scopeKey);
    await firstDevice.todos.updateCard(assignment);
    expect(firstDeviceStorage.getItem(scopeKey)).toBe(persistedMove);
    const restarted = createWebHttpNativeClient();
    await restarted.sync.setRealtimeEnabled(false);
    expect((await restarted.todos.readState()).cards[0].projectId).toBe(project.id);
    expect((await restarted.todos.listProjects())[0].name).toBe(project.name);
    expect((await restarted.sync.getStatus()).pendingCount).toBe(1);
    offlineMode = false;
    await restarted.todos.readState();
    expect((await restarted.sync.getStatus()).pendingCount).toBe(0);

    vi.stubGlobal('localStorage', createDeviceStorage());
    vi.stubGlobal('sessionStorage', createDeviceStorage());
    const receiver = createWebHttpNativeClient();
    await receiver.sync.setRealtimeEnabled(false);
    await receiver.accounts.switchSession({ ...session, userId: 'bob', token: 'test-bob' });
    await receiver.todos.readState();
    expect(await receiver.todos.getCardDetail('card')).toMatchObject({ ...card, updatedAt: expect.anything(), projectId: project.id, projectName: project.name });
    expect(await receiver.todos.listCardComments('card')).toMatchObject([{ id: 'comment', body: '留言' }]);
    const blobUrl = vi.spyOn(URL, 'createObjectURL');
    await receiver.todos.openOrDownloadAttachment({ cardId: 'card', subtaskId: 'sub', attachmentId: 'document' });
    expect(Buffer.from(await blobUrl.mock.calls.at(-1)[0].arrayBuffer())).toEqual(fileBytes);
    await receiver.todos.updateCard({ id: 'card', title: '只改标题', projectName: '不能覆盖记录' });
    expect((await receiver.todos.getCardDetail('card')).projectName).toBe(project.name);
    const privateSession = { ...session, userId: 'bob', token: 'test-bob', workspaceId: 'private:bob' };
    await receiver.accounts.switchSession(privateSession);
    expect(await receiver.todos.listProjects()).toEqual([]);
    const privateState = await receiver.todos.createCard({ title: '私有任务' });
    await expect(receiver.todos.updateCard({ id: privateState.cards[0].id, projectId: project.id })).rejects.toThrow(/当前工作区/);
    expect(readOfflineWorkspaceState('bob', 'private:bob').todoProjects).toEqual([]);
    expect(readOfflineWorkspaceState('alice', 'default').cards).toEqual([]);
    await receiver.accounts.switchSession({ ...privateSession, workspaceId: 'default' });
    expect((await receiver.todos.listProjects())[0].id).toBe(project.id);
    await requestSyncFixture('/api/v1/sync/push', { entries: [{ entityKind: 'todoProject', entityId: project.id, operation: 'delete', payload: { ...project, deletedAt: String(Date.now()), updatedAt: String(Date.now()) } }] });
    await receiver.todos.readState();
    expect(await receiver.todos.listProjects()).toEqual([]);
    await expect(receiver.todos.updateCard(assignment)).rejects.toThrow(/目标项目/);
    expect((await receiver.todos.getCardDetail('card')).projectId).toBe(project.id);
    await receiver.todos.updateCard({ id: 'card', projectId: null });
    expect((await receiver.todos.readState()).cards[0]).toMatchObject({ id: 'card', projectId: null, projectName: null, position: '0042' });
    const namedDefault = { ...project, id: WORKSPACE_DEFAULT_TODO_PROJECT_ID, name: 'Default project' };
    const publishDefaultProjectName = nextProject => requestSyncFixture('/api/v1/sync/push', { entries: [
      { entityKind: 'todoProject', entityId: nextProject.id, operation: 'upsert', payload: nextProject }
    ] });
    await publishDefaultProjectName(namedDefault);
    const legacyCard = (await receiver.todos.readState()).cards[0];
    expect(resolveTodoCardProjectId(legacyCard, (await receiver.todos.listProjects())[0].id)).toBe(namedDefault.id);
    await publishDefaultProjectName({ ...namedDefault, name: 'Renamed again', updatedAt: String(Date.now()) });
    expect((await receiver.todos.readState()).cards[0]).toEqual(legacyCard);
    expect(await receiver.todos.listProjects()).toMatchObject([{ id: namedDefault.id, name: 'Renamed again' }]);
    const cleared = (await receiver.todos.updateCard({ id: card.id, projectId: null })).cards[0];
    expect(cleared.projectAssignmentCleared).toBe(true);
    expect(resolveTodoCardProjectId(cleared, namedDefault.id)).toBeNull();
    const reassigned = (await receiver.todos.updateCard({ id: card.id, projectId: namedDefault.id })).cards[0];
    expect(reassigned).toMatchObject({ projectId: namedDefault.id, projectName: 'Renamed again', projectAssignmentCleared: false });
  } finally {
    await new Promise(resolve => server.close(resolve));
    await store.close?.();
    await rm(directory, { recursive: true, force: true });
  }
});
