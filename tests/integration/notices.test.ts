import request from 'supertest';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { FileModel } from '../../src/modules/files/files.model';
import { FlatModel } from '../../src/modules/flats/flats.model';
import { NoticeModel } from '../../src/modules/notices/notices.model';
import type { NoticeView } from '../../src/modules/notices/notices.validation';
import { NotificationModel } from '../../src/modules/notifications/notifications.model';
import { TowerModel } from '../../src/modules/towers/towers.model';
import { app, errorCode, useDatabase } from '../helpers/integration';
import {
  call,
  createGateWorld,
  createPerson,
  dataOf,
  join,
  type GateWorld,
  type Person,
} from '../helpers/world';

useDatabase();

const PDF = Buffer.from('%PDF-1.7 minutes');
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
const draft = (extra: object = {}) => ({
  title: 'Water supply',
  body: 'No water from 10 to 12.',
  towerIds: [],
  isPinned: false,
  attachmentIds: [],
  ...extra,
});

const create = async ({ admin }: GateWorld, extra: object = {}) =>
  dataOf<NoticeView>(await call(admin, 'post', '/notices', draft(extra)).expect(201));
const publish = async (world: GateWorld, extra: object = {}) => {
  const { id } = await create(world, extra);
  return dataOf<NoticeView>(await call(world.admin, 'post', `/notices/${id}/publish`).expect(200));
};
const list = async (person: Person, query = '') => {
  const response = await call(person, 'get', `/notices${query}`).expect(200);
  const { data, meta } = response.body as {
    data: NoticeView[];
    meta: { nextCursor: string | null; unreadCount: number };
  };
  return { titles: data.map(({ title }) => title), data, ...meta };
};
const upload = (person: Person, content: Buffer, name = 'minutes.pdf') =>
  request(app)
    .post('/api/v1/files')
    .query({ purpose: 'NOTICE_ATTACHMENT', name })
    .set(person.headers)
    .set('Content-Type', 'application/pdf')
    .send(content);

/** Adds a second tower with one resident. */
async function addTower({ societyId }: GateWorld) {
  const towerId = (await TowerModel.create({ societyId, name: 'B' }))._id.toString();
  const flat = await FlatModel.create({ societyId, towerId, number: '101', floor: 1 });
  const flatId = flat._id.toString();
  const resident = await join(await createPerson(), societyId, 'RESIDENT', {
    flatId,
    residentType: 'OWNER',
  });
  return { towerId, flatId, resident };
}

describe('publishing', () => {
  it('keeps drafts private, then notifies everyone once', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const { id } = await create(world);
    expect((await list(world.owner)).titles).toEqual([]);
    await call(world.owner, 'get', `/notices/${id}`).expect(404);
    await call(world.owner, 'post', `/notices/${id}/read`).expect(404);

    await Promise.all([
      call(world.admin, 'post', `/notices/${id}/publish`).expect(200),
      call(world.admin, 'post', `/notices/${id}/publish`).expect(200),
    ]);
    expect((await list(world.owner)).titles).toEqual(['Water supply']);
    expect((await list(world.guard)).titles).toEqual(['Water supply']);
    expect((await list(other.owner)).titles).toEqual([]);
    const notified = await NotificationModel.find({ type: 'NOTICE_PUBLISHED' }).lean();
    expect(notified.map((n) => n.userId.toString()).sort()).toEqual(
      [world.owner.userId, world.family.userId, world.guard.userId].sort(),
    );
    expect(await AuditLogModel.countDocuments({ action: 'notice.published' })).toBe(1);
  });

  it('reaches only the chosen towers, and each person once', async () => {
    const world = await createGateWorld();
    const { towerId, flatId, resident } = await addTower(world);
    // The same person also owns a flat in the first tower.
    const { societyId, flatId: firstFlat } = world;
    const both = await join(resident, societyId, 'RESIDENT', {
      flatId: firstFlat,
      residentType: 'OWNER',
    });
    const notice = await publish(world, { towerIds: [towerId] });
    expect(notice).toMatchObject({ audience: 'TOWERS', towers: [{ id: towerId, name: 'B' }] });
    expect((await list(resident)).titles).toEqual(['Water supply']);
    expect((await list(both)).titles).toEqual([]);
    expect((await list(world.owner)).titles).toEqual([]);
    expect((await list(world.guard)).titles).toEqual([]);
    await call(world.owner, 'get', `/notices/${notice.id}`).expect(404);
    expect(await NotificationModel.countDocuments({ type: 'NOTICE_PUBLISHED' })).toBe(1);

    await publish(world, { title: 'For everyone' });
    expect(
      await NotificationModel.countDocuments({ userId: resident.userId, title: 'For everyone' }),
    ).toBe(1);
    expect(flatId).not.toBe(firstFlat);
  });

  it('refuses a tower of another society', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    await call(world.admin, 'post', '/notices', draft({ towerIds: [other.towerId] })).expect(404);
  });
});

describe('access', () => {
  it('lets only admins of the same society manage notices', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const { id } = await create(world);
    for (const person of [world.owner, world.guard]) {
      await call(person, 'post', '/notices', draft()).expect(403);
      await call(person, 'patch', `/notices/${id}`, { title: 'Changed' }).expect(403);
      await call(person, 'delete', `/notices/${id}`).expect(403);
      await call(person, 'post', `/notices/${id}/publish`).expect(403);
    }
    await call(other.admin, 'get', `/notices/${id}`).expect(404);
    await call(other.admin, 'patch', `/notices/${id}`, { title: 'Changed' }).expect(404);
    await call(other.admin, 'delete', `/notices/${id}`).expect(404);
    await call(other.admin, 'post', `/notices/${id}/publish`).expect(404);
    // Asking for drafts does not help someone who may not see them.
    expect((await list(world.owner, '?status=DRAFT')).titles).toEqual([]);
    expect((await list(world.admin, '?status=DRAFT')).titles).toEqual(['Water supply']);
  });
});

describe('reading', () => {
  it('counts each person once', async () => {
    const world = await createGateWorld();
    const { id } = await publish(world);
    expect(await list(world.owner)).toMatchObject({ unreadCount: 1, data: [{ isRead: false }] });
    await Promise.all([
      call(world.owner, 'post', `/notices/${id}/read`).expect(200),
      call(world.owner, 'post', `/notices/${id}/read`).expect(200),
    ]);
    expect(await list(world.owner)).toMatchObject({ unreadCount: 0, data: [{ isRead: true }] });
    expect((await list(world.family)).unreadCount).toBe(1);
    const detail = await call(world.admin, 'get', `/notices/${id}`).expect(200);
    expect(dataOf<NoticeView>(detail).reads).toEqual({ readCount: 1, recipientCount: 3 });
    const own = await call(world.owner, 'get', `/notices/${id}`).expect(200);
    expect(dataOf<NoticeView>(own).reads).toBeNull();
  });

  it('pages through pinned notices first, then the newest', async () => {
    const world = await createGateWorld();
    for (const [title, isPinned] of [
      ['Old pinned', true],
      ['First', false],
      ['Second', false],
      ['New pinned', true],
      ['Third', false],
    ] as const) {
      await publish(world, { title, isPinned });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await list(world.owner, `?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...page.titles);
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['New pinned', 'Old pinned', 'Third', 'Second', 'First']);
  });

  it('hides a notice after its end date', async () => {
    const world = await createGateWorld();
    const { id } = await publish(world, { expiresAt: tomorrow() });
    await NoticeModel.updateOne({ _id: id }, { $set: { expiresAt: new Date(0) } });
    expect(await list(world.owner)).toMatchObject({ titles: [], unreadCount: 0 });
    await call(world.owner, 'get', `/notices/${id}`).expect(404);
    expect((await list(world.admin)).data).toMatchObject([{ isExpired: true }]);
  });
});

describe('changing', () => {
  it('edits a published notice without notifying again, but not its audience', async () => {
    const world = await createGateWorld();
    const { id } = await publish(world, { expiresAt: tomorrow() });
    const changed = await call(world.admin, 'patch', `/notices/${id}`, {
      title: 'Water supply, new time',
      expiresAt: null,
    }).expect(200);
    expect(dataOf<NoticeView>(changed)).toMatchObject({
      title: 'Water supply, new time',
      body: 'No water from 10 to 12.',
      expiresAt: null,
    });
    expect(await NotificationModel.countDocuments({ type: 'NOTICE_PUBLISHED' })).toBe(3);
    const audience = { towerIds: [world.towerId] };
    const refused = await call(world.admin, 'patch', `/notices/${id}`, audience).expect(409);
    expect(errorCode(refused)).toBe('AUDIENCE_FIXED');
    await call(world.admin, 'patch', `/notices/${id}`, {}).expect(400);
  });

  it('does not publish a draft whose end date has passed', async () => {
    const world = await createGateWorld();
    await call(
      world.admin,
      'post',
      '/notices',
      draft({ expiresAt: new Date(0).toISOString() }),
    ).expect(400);
    const { id } = await create(world, { expiresAt: tomorrow() });
    await NoticeModel.updateOne({ _id: id }, { $set: { expiresAt: new Date(0) } });
    const refused = await call(world.admin, 'post', `/notices/${id}/publish`).expect(409);
    expect(errorCode(refused)).toBe('NOTICE_EXPIRED');
  });

  it('archives a published notice and deletes a draft', async () => {
    const world = await createGateWorld();
    const { id } = await publish(world);
    await call(world.admin, 'delete', `/notices/${id}`).expect(200);
    await call(world.admin, 'delete', `/notices/${id}`).expect(200);
    expect((await list(world.owner)).titles).toEqual([]);
    expect((await list(world.admin, '?status=ARCHIVED')).titles).toEqual(['Water supply']);
    await call(world.admin, 'patch', `/notices/${id}`, { title: 'Changed' }).expect(409);
    await call(world.admin, 'post', `/notices/${id}/publish`).expect(409);
    expect(await AuditLogModel.countDocuments({ action: 'notice.archived' })).toBe(1);

    const unused = await create(world);
    await call(world.admin, 'delete', `/notices/${unused.id}`).expect(200);
    await call(world.admin, 'get', `/notices/${unused.id}`).expect(404);
  });
});

describe('attachments', () => {
  const idOf = async (pending: request.Test) =>
    dataOf<{ id: string }>(await pending.expect(201)).id;

  it('are kept while used and released when removed', async () => {
    const world = await createGateWorld();
    const first = await idOf(upload(world.admin, PDF));
    const { id, attachments } = await create(world, { attachmentIds: [first] });
    expect(attachments).toMatchObject([
      { id: first, name: 'minutes.pdf', mimeType: 'application/pdf', size: PDF.length },
    ]);
    const file = await request(app)
      .get(attachments[0]?.url ?? '')
      .expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect((await FileModel.findById(first).lean())?.deleteAfter).toBeUndefined();

    const second = await idOf(upload(world.admin, PDF, 'map.pdf'));
    const both = { attachmentIds: [first, second] };
    await call(world.admin, 'patch', `/notices/${id}`, both).expect(200);
    const one = await call(world.admin, 'patch', `/notices/${id}`, { attachmentIds: [second] });
    expect(dataOf<NoticeView>(one).attachments).toMatchObject([{ name: 'map.pdf' }]);
    expect((await FileModel.findById(first).lean())?.deleteAfter).toBeInstanceOf(Date);
    expect((await FileModel.findById(second).lean())?.deleteAfter).toBeUndefined();

    await call(world.admin, 'delete', `/notices/${id}`).expect(200);
    expect(await FileModel.countDocuments({ deleteAfter: { $exists: true } })).toBe(2);
  });

  it('cannot be reused, taken from elsewhere or uploaded by others', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const attachmentIds = [await idOf(upload(world.admin, PDF))];
    await call(other.admin, 'post', '/notices', draft({ attachmentIds })).expect(404);
    await create(world, { attachmentIds });
    await call(world.admin, 'post', '/notices', draft({ attachmentIds })).expect(404);
    expect(await NoticeModel.countDocuments()).toBe(1);

    await upload(world.owner, PDF).expect(403);
    await upload(world.guard, PDF).expect(403);
    await upload(world.admin, Buffer.from('<script>')).expect(400);
    await request(app)
      .post('/api/v1/files?purpose=VISITOR_PHOTO')
      .set(world.guard.headers)
      .set('Content-Type', 'application/pdf')
      .send(PDF)
      .expect(400);
  });
});
