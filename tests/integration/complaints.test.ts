import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { ComplaintModel } from '../../src/modules/complaints/complaints.model';
import type {
  CommentView,
  ComplaintDetailView,
  ComplaintView,
} from '../../src/modules/complaints/complaints.validation';
import { FileModel } from '../../src/modules/files/files.model';
import { NotificationModel } from '../../src/modules/notifications/notifications.model';
import type { NotificationType } from '../../src/modules/notifications/notifications.types';
import { app, errorCode, useDatabase } from '../helpers/integration';
import {
  call,
  callOnce,
  createGateWorld,
  createPerson,
  dataOf,
  join,
  type GateWorld,
  type Person,
} from '../helpers/world';

useDatabase();

const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');
const DAY = 86_400_000;
const report = (extra: object = {}) => ({
  category: 'PLUMBING',
  title: 'Leaking pipe',
  description: 'Water under the kitchen sink.',
  photoIds: [],
  ...extra,
});

const raise = async (person: Person, extra: object = {}) =>
  dataOf<ComplaintDetailView>(await callOnce(person, '/complaints', report(extra)).expect(201));
const setStatus = (person: Person, id: string, status: string, note?: string) =>
  call(person, 'patch', `/complaints/${id}/status`, { status, note });
const reopen = (person: Person, id: string) =>
  call(person, 'post', `/complaints/${id}/reopen`, { note: 'It still leaks.' });
const read = async (person: Person, id: string) =>
  dataOf<ComplaintDetailView>(await call(person, 'get', `/complaints/${id}`).expect(200));
const list = async (person: Person, query = '') => {
  const response = await call(person, 'get', `/complaints${query}`).expect(200);
  const { data, meta } = response.body as {
    data: ComplaintView[];
    meta: { nextCursor: string | null };
  };
  return { numbers: data.map(({ number }) => number), data, ...meta };
};
const upload = (person: Person, purpose = 'COMPLAINT_PHOTO', content = JPEG) =>
  request(app)
    .post('/api/v1/files')
    .query({ purpose })
    .set(person.headers)
    .set('Content-Type', 'image/jpeg')
    .send(content);
const photoId = async (person: Person) =>
  dataOf<{ id: string }>(await upload(person).expect(201)).id;
const addNeighbour = async ({ societyId, otherFlatId }: GateWorld) =>
  join(await createPerson(), societyId, 'RESIDENT', {
    flatId: otherFlatId,
    residentType: 'OWNER',
  });
const recipientsOf = async (type: NotificationType) =>
  (await NotificationModel.find({ type }).lean()).map(({ userId }) => userId.toString()).sort();

describe('raising', () => {
  it('records the complaint and tells the admins', async () => {
    const world = await createGateWorld();
    const complaint = await raise(world.owner);
    expect(complaint).toMatchObject({
      number: 1,
      status: 'OPEN',
      flat: { id: world.flatId, number: '101', towerName: 'A' },
      assignee: null,
      history: [{ status: 'OPEN', note: null }],
      nextStatuses: [],
      reopenUntil: null,
    });
    expect(complaint.raisedByName).toMatch(/^User /);
    expect(await recipientsOf('COMPLAINT_RAISED')).toEqual([world.admin.userId]);
    expect(await AuditLogModel.countDocuments({ action: 'complaint.created' })).toBe(1);
  });

  it('gives every complaint its own number, counted per society', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const raised = await Promise.all(
      [world.owner, world.family, world.owner, world.family, world.owner].map((p) => raise(p)),
    );
    expect(raised.map(({ number }) => number).sort()).toEqual([1, 2, 3, 4, 5]);
    expect((await raise(other.owner)).number).toBe(1);
  });

  it('adds one complaint, and notifies once, when the request is repeated', async () => {
    const world = await createGateWorld();
    const body = report({ photoIds: [await photoId(world.owner)] });
    const key = randomUUID();
    const send = () => callOnce(world.owner, '/complaints', body, key).expect(201);
    const responses = [...(await Promise.all([send(), send(), send()])), await send()];
    const ids = responses.map((response) => dataOf<ComplaintDetailView>(response).id);
    expect(new Set(ids).size).toBe(1);
    expect(await ComplaintModel.countDocuments()).toBe(1);
    expect(await recipientsOf('COMPLAINT_RAISED')).toHaveLength(1);
    // The repeats have not used up any numbers.
    expect((await raise(world.owner)).number).toBe(2);
    await call(world.owner, 'post', '/complaints', body).expect(400);
  });

  it('limits how many one resident can raise', async () => {
    const world = await createGateWorld();
    for (let count = 0; count < 10; count += 1) await raise(world.owner);
    await callOnce(world.owner, '/complaints', report()).expect(429);
    await raise(world.family);
  });
});

describe('access', () => {
  it('shows complaints to the flat and the admins of the society only', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const neighbour = await addNeighbour(world);
    const { id } = await raise(world.owner);
    expect((await list(world.family)).numbers).toEqual([1]);
    expect((await list(world.admin)).numbers).toEqual([1]);
    for (const person of [neighbour, other.owner, other.admin]) {
      expect((await list(person)).numbers).toEqual([]);
      await call(person, 'get', `/complaints/${id}`).expect(404);
      await call(person, 'get', `/complaints/${id}/comments`).expect(404);
      await call(person, 'post', `/complaints/${id}/comments`, { body: 'Hello' }).expect(404);
    }
    await call(world.guard, 'get', '/complaints').expect(403);
    await call(world.guard, 'get', `/complaints/${id}`).expect(403);
    await call(world.guard, 'get', `/complaints/${id}/comments`).expect(403);
  });

  it('keeps each action to its role and society', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const neighbour = await addNeighbour(world);
    const { id } = await raise(world.owner);
    await callOnce(world.admin, '/complaints', report()).expect(403);
    await callOnce(world.guard, '/complaints', report()).expect(403);
    await setStatus(world.owner, id, 'RESOLVED').expect(403);
    await setStatus(other.admin, id, 'RESOLVED').expect(404);
    const assignee = { assignee: 'Ramesh' };
    await call(world.owner, 'patch', `/complaints/${id}/assignee`, assignee).expect(403);
    await call(other.admin, 'patch', `/complaints/${id}/assignee`, assignee).expect(404);
    await setStatus(world.admin, id, 'RESOLVED').expect(200);
    await reopen(world.admin, id).expect(403);
    await reopen(neighbour, id).expect(404);
    await reopen(other.owner, id).expect(404);
    expect((await read(world.owner, id)).status).toBe('RESOLVED');
  });
});

describe('listing', () => {
  it('filters, searches and pages', async () => {
    const world = await createGateWorld();
    const first = await raise(world.owner);
    await raise(world.family, { category: 'LIFT', title: 'Lift (B) is stuck' });
    await raise(world.owner, { category: 'LIFT', title: 'Lift light' });
    await setStatus(world.admin, first.id, 'IN_PROGRESS').expect(200);
    const numbers = async (query: string) => (await list(world.admin, query)).numbers;
    expect(await numbers('')).toEqual([3, 2, 1]);
    expect(await numbers('?status=OPEN,REOPENED')).toEqual([3, 2]);
    expect(await numbers('?category=PLUMBING')).toEqual([1]);
    expect(await numbers('?search=lift%20(b')).toEqual([2]);
    expect(await numbers('?search=%233')).toEqual([3]);
    expect(await numbers('?search=1')).toEqual([1]);
    await call(world.admin, 'get', '/complaints?status=NOPE').expect(400);
    const page = await list(world.admin, '?limit=2');
    expect(page.numbers).toEqual([3, 2]);
    expect(await numbers(`?limit=2&cursor=${page.nextCursor ?? ''}`)).toEqual([1]);
  });
});

describe('status', () => {
  it('moves through the steps, keeps the history and tells the flat', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    expect((await read(world.admin, id)).nextStatuses).toEqual([
      'IN_PROGRESS',
      'RESOLVED',
      'CLOSED',
    ]);
    await setStatus(world.admin, id, 'IN_PROGRESS').expect(200);
    const resolved = await setStatus(world.admin, id, 'RESOLVED', 'New pipe fitted.').expect(200);
    expect(dataOf<ComplaintDetailView>(resolved)).toMatchObject({
      status: 'RESOLVED',
      nextStatuses: ['IN_PROGRESS'],
      history: [
        { status: 'OPEN' },
        { status: 'IN_PROGRESS', note: null },
        { status: 'RESOLVED', note: 'New pipe fitted.' },
      ],
    });
    const flat = [world.owner.userId, world.family.userId];
    expect(await recipientsOf('COMPLAINT_UPDATED')).toEqual([...flat, ...flat].sort());
    expect(await AuditLogModel.countDocuments({ action: 'complaint.status_changed' })).toBe(2);
  });

  it('applies only one of two changes made at the same time', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    const responses = await Promise.all([
      setStatus(world.admin, id, 'RESOLVED'),
      setStatus(world.admin, id, 'CLOSED', 'Duplicate'),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await read(world.owner, id)).history).toHaveLength(2);
  });

  it('needs a reason for closing and refuses other steps', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    await setStatus(world.admin, id, 'CLOSED').expect(400);
    await setStatus(world.admin, id, 'REOPENED', 'Again').expect(400);
    await setStatus(world.admin, id, 'CLOSED', 'Not in the common area').expect(200);
    const refused = await setStatus(world.admin, id, 'RESOLVED').expect(409);
    expect(errorCode(refused)).toBe('STATUS_CHANGED');
  });
});

describe('reopening', () => {
  it('is possible once per finish, by anyone in the flat, and tells the admins', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    expect(errorCode(await reopen(world.owner, id).expect(409))).toBe('STATUS_CHANGED');
    await setStatus(world.admin, id, 'RESOLVED').expect(200);
    expect((await read(world.owner, id)).reopenUntil).not.toBeNull();
    const responses = await Promise.all([reopen(world.owner, id), reopen(world.family, id)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await read(world.family, id)).toMatchObject({ status: 'REOPENED', reopenUntil: null });
    expect(await recipientsOf('COMPLAINT_UPDATED')).toContain(world.admin.userId);
    await setStatus(world.admin, id, 'IN_PROGRESS').expect(200);
  });

  it('ends after seven days', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    await setStatus(world.admin, id, 'RESOLVED').expect(200);
    const finishDaysAgo = (days: number) =>
      ComplaintModel.updateOne(
        { _id: id },
        { $set: { finishedAt: new Date(Date.now() - days * DAY) } },
      );
    await finishDaysAgo(7.01);
    expect((await read(world.owner, id)).reopenUntil).toBeNull();
    expect(errorCode(await reopen(world.owner, id).expect(409))).toBe('REOPEN_EXPIRED');
    await finishDaysAgo(6.99);
    await reopen(world.owner, id).expect(200);
  });
});

describe('assigning', () => {
  it('sets and removes the assignee until the complaint is finished', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    const assign = (assignee: string | null) =>
      call(world.admin, 'patch', `/complaints/${id}/assignee`, { assignee });
    await assign('Ramesh, plumber').expect(200);
    expect((await read(world.owner, id)).assignee).toBe('Ramesh, plumber');
    await assign(null).expect(200);
    expect((await read(world.owner, id)).assignee).toBeNull();
    // Removing the assignee is not worth a message.
    expect(await recipientsOf('COMPLAINT_UPDATED')).toHaveLength(2);
    await setStatus(world.admin, id, 'RESOLVED').expect(200);
    expect(errorCode(await assign('Suresh').expect(409))).toBe('COMPLAINT_FINISHED');
  });
});

describe('comments', () => {
  it('go back and forth between the flat and the admins', async () => {
    const world = await createGateWorld();
    const { id } = await raise(world.owner);
    const comment = (person: Person, body: string) =>
      call(person, 'post', `/complaints/${id}/comments`, { body });
    await comment(world.owner, 'When will someone come?').expect(201);
    expect(await recipientsOf('COMPLAINT_COMMENT')).toEqual([world.admin.userId]);
    await comment(world.admin, 'Tomorrow at 10.').expect(201);
    expect(await recipientsOf('COMPLAINT_COMMENT')).toHaveLength(3);
    await comment(world.owner, '   ').expect(400);

    const read = async (person: Person, query = '') => {
      const response = await call(person, 'get', `/complaints/${id}/comments${query}`).expect(200);
      return response.body as { data: CommentView[]; meta: { nextCursor: string | null } };
    };
    expect((await read(world.owner)).data).toMatchObject([
      { body: 'Tomorrow at 10.', authorRole: 'SOCIETY_ADMIN', isMine: false },
      { body: 'When will someone come?', authorRole: 'RESIDENT', isMine: true },
    ]);
    const first = await read(world.admin, '?limit=1');
    expect(first.data).toMatchObject([{ isMine: true }]);
    const second = await read(world.admin, `?limit=1&cursor=${first.meta.nextCursor ?? ''}`);
    expect(second).toMatchObject({ data: [{ isMine: false }], meta: { nextCursor: null } });
  });
});

describe('photos', () => {
  it('are kept with the complaint and open through a temporary address', async () => {
    const world = await createGateWorld();
    const id = await photoId(world.owner);
    const complaint = await raise(world.owner, { photoIds: [id] });
    expect(complaint.photos).toMatchObject([{ id }]);
    const file = await request(app)
      .get(complaint.photos[0]?.url ?? '')
      .expect(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect((await FileModel.findById(id).lean())?.deleteAfter).toBeUndefined();
  });

  it('cannot be reused, taken from someone else or more than five', async () => {
    const world = await createGateWorld();
    const photoIds = [await photoId(world.owner)];
    const send = (person: Person, ids: string[]) =>
      callOnce(person, '/complaints', report({ photoIds: ids }));
    await send(world.family, photoIds).expect(404);
    await raise(world.owner, { photoIds });
    await send(world.owner, photoIds).expect(404);
    const many = Array.from({ length: 6 }, (_, index) => String(index).padStart(24, '0'));
    await send(world.owner, many).expect(400);
    expect(await ComplaintModel.countDocuments()).toBe(1);
    // The refused complaints have not used up any numbers.
    expect((await raise(world.owner)).number).toBe(2);
  });

  it('accept images from residents only', async () => {
    const world = await createGateWorld();
    await upload(world.guard).expect(403);
    await upload(world.admin).expect(403);
    await upload(world.owner, 'VISITOR_PHOTO').expect(403);
    await upload(world.owner, 'COMPLAINT_PHOTO', Buffer.from('%PDF-1.7')).expect(400);
  });
});
