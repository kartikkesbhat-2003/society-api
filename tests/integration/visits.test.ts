import { randomUUID } from 'node:crypto';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { NotificationModel } from '../../src/modules/notifications/notifications.model';
import { VisitModel } from '../../src/modules/visits/visits.model';
import { processVisitTimers } from '../../src/modules/visits/visits.service';
import type { VisitView } from '../../src/modules/visits/visits.validation';
import { errorCode, useDatabase } from '../helpers/integration';
import {
  addVisit,
  call,
  callOnce,
  createGateWorld,
  createPerson,
  dataOf,
  join,
} from '../helpers/world';

useDatabase();

const past = () => new Date(Date.now() - 1000);

describe('requesting approval', () => {
  it('tells everyone in the flat', async () => {
    const world = await createGateWorld();
    const visit = await addVisit(world, { vehicleNumber: 'mh 12 ab 1234', phone: '9876543210' });
    expect(visit).toMatchObject({
      status: 'PENDING',
      vehicleNumber: 'MH12AB1234',
      phone: '+919876543210',
      gateName: 'Main gate',
      flat: { number: '101', towerName: 'A' },
    });
    const notified = await NotificationModel.find({ type: 'VISIT_REQUEST' }).lean();
    expect(notified.map((n) => n.userId.toString()).sort()).toEqual(
      [world.owner.userId, world.family.userId].sort(),
    );
  });

  it('does not add a second visitor when a request is repeated', async () => {
    const { guard, flatId } = await createGateWorld();
    const key = randomUUID();
    const body = { flatId, type: 'GUEST', name: 'Ravi Kumar' };
    const responses = await Promise.all(
      [1, 2, 3].map(() => callOnce(guard, '/visits', body, key).expect(201)),
    );
    expect(new Set(responses.map((r) => dataOf<VisitView>(r).id)).size).toBe(1);
    expect(await VisitModel.countDocuments()).toBe(1);
    expect(await NotificationModel.countDocuments()).toBe(2);
  });

  it('needs a key, a gate and a flat with residents', async () => {
    const world = await createGateWorld();
    const { guard, flatId, otherFlatId, societyId } = world;
    const body = { flatId, type: 'GUEST', name: 'Ravi Kumar' };
    await call(guard, 'post', '/visits', body).expect(400);
    const empty = await callOnce(guard, '/visits', { ...body, flatId: otherFlatId }).expect(409);
    expect(errorCode(empty)).toBe('FLAT_EMPTY');
    const newGuard = await join(await createPerson({ client: 'GUARD' }), societyId, 'GUARD');
    expect(errorCode(await callOnce(newGuard, '/visits', body).expect(409))).toBe('GATE_REQUIRED');
    await callOnce(world.owner, '/visits', body).expect(403);
  });
});

describe('answering', () => {
  it('counts only the first of many simultaneous answers', async () => {
    const world = await createGateWorld();
    const { id } = await addVisit(world);
    const answer = (person: typeof world.owner, decision: string) =>
      call(person, 'post', `/visits/${id}/decision`, { decision });
    const responses = await Promise.all([
      answer(world.owner, 'APPROVED'),
      answer(world.family, 'REJECTED'),
      answer(world.owner, 'REJECTED'),
      answer(world.family, 'APPROVED'),
      call(world.guard, 'post', `/visits/${id}/phone-decision`, { decision: 'APPROVED' }),
    ]);
    const won = responses.filter((r) => r.status === 200);
    const lost = responses.filter((r) => r.status === 409);
    expect([won.length, lost.length]).toEqual([1, 4]);
    expect(lost.map(errorCode)).toEqual(Array(4).fill('VISIT_ALREADY_DECIDED'));
    const saved = dataOf<VisitView>(await call(world.guard, 'get', `/visits/${id}`));
    expect(won[0] && dataOf<VisitView>(won[0]).status).toBe(saved.status);
    expect(await NotificationModel.countDocuments({ type: 'VISIT_DECIDED' })).toBeGreaterThan(0);
  });

  it('refuses expired requests even before the job has run', async () => {
    const world = await createGateWorld();
    const { id } = await addVisit(world);
    await VisitModel.updateOne({}, { $set: { expiresAt: past() } });
    const late = await call(world.owner, 'post', `/visits/${id}/decision`, {
      decision: 'APPROVED',
    }).expect(409);
    expect(errorCode(late)).toBe('VISIT_EXPIRED');
  });

  it('leaves only deliveries at the gate', async () => {
    const world = await createGateWorld();
    const leave = (id: string) =>
      call(world.owner, 'post', `/visits/${id}/decision`, { decision: 'LEAVE_AT_GATE' });
    const guest = await addVisit(world);
    expect(errorCode(await leave(guest.id).expect(400))).toBe('NOT_A_DELIVERY');
    const parcel = await addVisit(world, { type: 'DELIVERY' });
    await leave(parcel.id).expect(200);
    await call(world.guard, 'post', `/visits/${parcel.id}/entry`).expect(409);
    const collected = await call(world.guard, 'post', `/visits/${parcel.id}/collected`).expect(200);
    expect(dataOf<VisitView>(collected).status).toBe('COLLECTED');
  });

  it('records phone answers and tells the flat', async () => {
    const world = await createGateWorld();
    const { id } = await addVisit(world);
    const contacts = await call(world.guard, 'post', `/visits/${id}/contacts`).expect(200);
    expect(dataOf<{ phone: string }[]>(contacts).map((c) => c.phone)).toContain(world.owner.phone);
    const response = await call(world.guard, 'post', `/visits/${id}/phone-decision`, {
      decision: 'APPROVED',
    }).expect(200);
    expect(dataOf<VisitView>(response).decision?.via).toBe('PHONE_CALL');
    const actions = (await AuditLogModel.find().lean()).map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining(['visit.contact_revealed', 'visit.phone_decision']),
    );
    expect(await NotificationModel.countDocuments({ type: 'VISIT_DECIDED' })).toBe(2);
  });
});

describe('at the gate', () => {
  it('records entry and exit once, and hides numbers afterwards', async () => {
    const world = await createGateWorld();
    const { id } = await addVisit(world);
    const move = (step: string) => call(world.guard, 'post', `/visits/${id}/${step}`);
    await move('entry').expect(409);
    await call(world.owner, 'post', `/visits/${id}/decision`, { decision: 'APPROVED' }).expect(200);
    const first = dataOf<VisitView>(await move('entry').expect(200));
    const repeated = dataOf<VisitView>(await move('entry').expect(200));
    expect(repeated.entryAt).toBe(first.entryAt);
    const inside = await call(world.admin, 'get', '/visits?status=INSIDE').expect(200);
    expect(dataOf<VisitView[]>(inside)).toHaveLength(1);
    await move('exit').expect(200);
    await move('entry').expect(409);
    await move('contacts').expect(409);
  });

  it('prompts the guard once, then expires the request', async () => {
    const world = await createGateWorld();
    const { id } = await addVisit(world);
    await processVisitTimers();
    expect(await NotificationModel.countDocuments({ type: 'VISIT_NO_RESPONSE' })).toBe(0);
    await VisitModel.updateOne({}, { $set: { callPromptAt: past() } });
    await Promise.all([processVisitTimers(), processVisitTimers()]);
    await processVisitTimers();
    const prompts = await NotificationModel.find({ type: 'VISIT_NO_RESPONSE' }).lean();
    expect(prompts.map((p) => p.userId.toString())).toEqual([world.guard.userId]);
    await VisitModel.updateOne({}, { $set: { expiresAt: past() } });
    await processVisitTimers();
    const visit = dataOf<VisitView>(await call(world.owner, 'get', `/visits/${id}`));
    expect(visit.status).toBe('EXPIRED');
  });
});

describe('who can see visits', () => {
  it("hides other flats' and other societies' visits", async () => {
    const world = await createGateWorld();
    const other = await createGateWorld();
    const { id } = await addVisit(world);
    const neighbour = await join(await createPerson(), world.societyId, 'RESIDENT', {
      flatId: world.otherFlatId,
      residentType: 'OWNER',
    });
    for (const person of [neighbour, other.owner, other.guard, other.admin]) {
      await call(person, 'get', `/visits/${id}`).expect(404);
      const list = await call(person, 'get', `/visits?flatId=${world.flatId}`).expect(200);
      expect(dataOf<unknown[]>(list)).toHaveLength(0);
    }
    for (const person of [neighbour, other.owner]) {
      const decision = { decision: 'APPROVED' };
      await call(person, 'post', `/visits/${id}/decision`, decision).expect(404);
    }
    for (const step of ['cancel', 'contacts']) {
      await call(other.guard, 'post', `/visits/${id}/${step}`).expect(404);
    }
    const foreignFlat = { flatId: world.flatId, type: 'GUEST', name: 'Ravi Kumar' };
    await callOnce(other.guard, '/visits', foreignFlat).expect(409);
  });

  it('pages and filters the history', async () => {
    const world = await createGateWorld();
    await addVisit(world, { name: 'First One' });
    await addVisit(world, { name: 'Second One', type: 'CAB' });
    await addVisit(world, { name: 'Third One' });
    const page = await call(world.owner, 'get', '/visits?limit=2').expect(200);
    const { data, meta } = page.body as { data: VisitView[]; meta: { nextCursor: string } };
    expect(data.map((v) => v.name)).toEqual(['Third One', 'Second One']);
    const rest = await call(world.owner, 'get', `/visits?limit=2&cursor=${meta.nextCursor}`);
    expect((rest.body as { meta: unknown }).meta).toEqual({ nextCursor: null });
    expect(dataOf<VisitView[]>(rest).map((v) => v.name)).toEqual(['First One']);
    const cabs = await call(world.admin, 'get', '/visits?type=CAB&search=second').expect(200);
    expect(dataOf<unknown[]>(cabs)).toHaveLength(1);
    await call(world.admin, 'get', '/visits?status=NOPE').expect(400);
  });
});

describe('reports', () => {
  it('counts visits and exports a safe CSV file', async () => {
    const world = await createGateWorld();
    await addVisit(world, { name: '=HYPERLINK("x"),', phone: '9876543210' });
    await addVisit(world, { type: 'CAB' });
    const range = `from=${new Date(Date.now() - 60_000).toISOString()}&to=${new Date(Date.now() + 60_000).toISOString()}`;
    const report = await call(world.admin, 'get', `/reports/visits?${range}`).expect(200);
    expect(dataOf<object>(report)).toMatchObject({
      total: 2,
      byType: expect.arrayContaining([{ type: 'CAB', count: 1 }]) as unknown,
    });
    const file = await call(world.admin, 'get', `/reports/visits/export?${range}`).expect(200);
    const lines = file.text.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain(`GUEST,"'=HYPERLINK(""x""),",919876543210`);
    await call(world.guard, 'get', `/reports/visits?${range}`).expect(403);
    await call(
      world.admin,
      'get',
      '/reports/visits?from=2020-01-01T00:00:00Z&to=2026-01-01T00:00:00Z',
    ).expect(400);
  });
});
