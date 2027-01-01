import request from 'supertest';
import { pushProvider } from '../../src/integrations/push';
import { storage } from '../../src/integrations/storage';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import type { AlertView } from '../../src/modules/emergencies/emergencies.validation';
import { FileModel } from '../../src/modules/files/files.model';
import { deleteExpiredFiles } from '../../src/modules/files/files.service';
import {
  DeviceModel,
  NotificationModel,
  PushTicketModel,
} from '../../src/modules/notifications/notifications.model';
import type { NotificationView } from '../../src/modules/notifications/notifications.validation';
import { checkPushReceipts, deliverPushes } from '../../src/modules/notifications/push.service';
import type { VisitView } from '../../src/modules/visits/visits.validation';
import { app, useDatabase } from '../helpers/integration';
import {
  addVisit,
  call,
  callOnce,
  createGateWorld,
  dataOf,
  type GateWorld,
  type Person,
} from '../helpers/world';

useDatabase();

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('photo')]);
const upload = (world: GateWorld, content: Buffer) =>
  request(app)
    .post('/api/v1/files?purpose=VISITOR_PHOTO')
    .set(world.guard.headers)
    .set('Content-Type', 'image/jpeg')
    .send(content);

describe('visitor photos', () => {
  it('are private, used once and deleted later', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const { id: photoFileId } = dataOf<{ id: string }>(await upload(world, JPEG).expect(201));
    const foreign = { flatId: other.flatId, type: 'GUEST', name: 'Ravi Kumar', photoFileId };
    await callOnce(other.guard, '/visits', foreign).expect(404);

    const visit = await addVisit(world, { photoFileId });
    const photoUrl = visit.photoUrl ?? '';
    const image = await request(app).get(photoUrl).expect(200);
    expect(image.headers['content-type']).toBe('image/jpeg');
    expect(image.body).toEqual(JPEG);
    await request(app)
      .get(photoUrl.replace(/signature=./, 'signature=x'))
      .expect(404);
    await request(app)
      .get(photoUrl.replace(/key=[^&]+/, 'key=..%2F.env'))
      .expect(404);
    const again = { flatId: world.flatId, type: 'GUEST', name: 'Ravi Kumar', photoFileId };
    await callOnce(world.guard, '/visits', again).expect(404);

    await deleteExpiredFiles();
    expect(await FileModel.countDocuments()).toBe(1);
    await FileModel.updateMany({}, { $set: { deleteAfter: new Date(0) } });
    await deleteExpiredFiles();
    expect(await FileModel.countDocuments()).toBe(0);
    await request(app).get(photoUrl).expect(404);
  });

  it('must really be images, and stay recorded when they cannot be deleted', async () => {
    const world = await createGateWorld();
    await upload(world, Buffer.from('<script>')).expect(400);
    await upload(world, Buffer.alloc(6 * 1024 * 1024, JPEG)).expect(413);
    await upload(world, JPEG).expect(201);
    await FileModel.updateMany({}, { $set: { deleteAfter: new Date(0) } });
    const remove = jest.spyOn(storage, 'remove').mockRejectedValueOnce(new Error('offline'));
    await deleteExpiredFiles();
    expect(await FileModel.countDocuments()).toBe(1);
    remove.mockRestore();
    await deleteExpiredFiles();
  });
});

describe('emergency alerts', () => {
  it('reach guards and admins, who respond', async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const raised = await call(world.owner, 'post', '/emergency-alerts', {
      type: 'MEDICAL',
      note: 'Fell on the stairs',
    }).expect(201);
    const { id } = dataOf<AlertView>(raised);
    const notified = await NotificationModel.find({ type: 'EMERGENCY' }).lean();
    expect(notified.map((n) => [n.userId.toString(), n.client]).sort()).toEqual(
      [
        [world.guard.userId, 'GUARD'],
        [world.admin.userId, 'DASHBOARD'],
      ].sort(),
    );
    await call(world.owner, 'post', `/emergency-alerts/${id}/acknowledge`).expect(403);
    await call(other.guard, 'post', `/emergency-alerts/${id}/acknowledge`).expect(404);
    await Promise.all([
      call(world.guard, 'post', `/emergency-alerts/${id}/acknowledge`).expect(200),
      call(world.admin, 'post', `/emergency-alerts/${id}/acknowledge`).expect(200),
    ]);
    expect(await AuditLogModel.countDocuments({ action: 'emergency.acknowledged' })).toBe(1);
    const resolved = await call(world.admin, 'post', `/emergency-alerts/${id}/resolve`).expect(200);
    expect(dataOf<AlertView>(resolved)).toMatchObject({
      status: 'RESOLVED',
      flat: { number: '101' },
      raisedBy: { phone: world.owner.phone },
    });
    const open = await call(world.guard, 'get', '/emergency-alerts?open=true').expect(200);
    expect(dataOf<unknown[]>(open)).toHaveLength(0);
    const theirs = await call(other.admin, 'get', '/emergency-alerts').expect(200);
    expect(dataOf<unknown[]>(theirs)).toHaveLength(0);
  });
});

describe('notifications', () => {
  const token = (name: string) => `ExponentPushToken[${name}]`;
  const register = (person: Person, name: string) =>
    call(person, 'post', '/devices', { pushToken: token(name), platform: 'android' }).expect(200);
  const settled = () => new Promise((resolve) => setTimeout(resolve, 300));

  it('belong to one person and can be read', async () => {
    const world = await createGateWorld();
    await addVisit(world);
    const page = await call(world.owner, 'get', '/notifications').expect(200);
    const [item] = dataOf<NotificationView[]>(page);
    expect((page.body as { meta: object }).meta).toMatchObject({ unreadCount: 1 });
    await call(world.family, 'post', `/notifications/${item?.id ?? ''}/read`).expect(200);
    const unread = async () =>
      (await call(world.owner, 'get', '/notifications')).body as { meta: { unreadCount: number } };
    expect((await unread()).meta.unreadCount).toBe(1);
    await call(world.owner, 'post', `/notifications/${item?.id ?? ''}/read`).expect(200);
    expect((await unread()).meta.unreadCount).toBe(0);
  });

  it('are pushed to signed-in phones only, once', async () => {
    const world = await createGateWorld();
    await register(world.owner, 'owner');
    await register(world.family, 'family');
    await call(world.family, 'post', '/auth/logout').expect(200);
    const send = jest
      .spyOn(pushProvider, 'send')
      .mockImplementation((messages) =>
        Promise.resolve(messages.map(({ to }) => ({ status: 'sent', ticketId: `t-${to}` }))),
      );
    const visit = await addVisit(world);
    await Promise.all([deliverPushes(), deliverPushes()]);
    await settled();
    const sent = send.mock.calls.flatMap(([messages]) => messages);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: token('owner'),
      categoryId: 'visit-request',
      data: { entityId: visit.id, membershipId: world.owner.membershipId },
    });
    expect(sent[0]?.ttlSeconds).toBeLessThanOrEqual(600);

    await PushTicketModel.collection.updateMany({}, { $set: { createdAt: new Date(0) } });
    jest.spyOn(pushProvider, 'findUnregistered').mockResolvedValue([`t-${token('owner')}`]);
    await checkPushReceipts();
    expect(await DeviceModel.countDocuments({ pushToken: token('owner') })).toBe(0);
  });

  it('are retried when the push service is down, and never sent late', async () => {
    const world = await createGateWorld();
    await register(world.owner, 'owner');
    const send = jest.spyOn(pushProvider, 'send').mockRejectedValue(new Error('offline'));
    const visit = await addVisit(world);
    await settled();
    expect(visit.status).toBe('PENDING');
    expect(send).toHaveBeenCalledTimes(1);
    const unlock = { $set: { pushLockedUntil: new Date(0) } };
    await NotificationModel.updateMany({}, unlock);
    await deliverPushes();
    expect(send).toHaveBeenCalledTimes(2);

    await NotificationModel.updateMany(
      {},
      { $set: { pushLockedUntil: new Date(0), pushBefore: new Date(0) } },
    );
    await deliverPushes();
    expect(send).toHaveBeenCalledTimes(2);
    expect(await NotificationModel.countDocuments({ pushStatus: 'PENDING' })).toBe(0);
  });

  it('move to the new person when someone else signs in on the phone', async () => {
    const world = await createGateWorld();
    await register(world.owner, 'shared');
    await register(world.family, 'shared');
    const devices = await DeviceModel.find().lean();
    expect(devices.map((d) => d.userId.toString())).toEqual([world.family.userId]);
    await call(world.owner, 'post', '/devices', { pushToken: 'nope', platform: 'ios' }).expect(400);
  });
});

it('keeps the photo when the same request is repeated', async () => {
  const world = await createGateWorld();
  const { id: photoFileId } = dataOf<{ id: string }>(await upload(world, JPEG).expect(201));
  const body = { flatId: world.flatId, type: 'GUEST', name: 'Ravi Kumar', photoFileId };
  const first = await callOnce(world.guard, '/visits', body, 'photo-key-1').expect(201);
  const second = await callOnce(world.guard, '/visits', body, 'photo-key-1').expect(201);
  expect(dataOf<VisitView>(second).id).toBe(dataOf<VisitView>(first).id);
  await FileModel.updateMany({}, { $set: { deleteAfter: new Date(0) } });
  await deleteExpiredFiles();
});
