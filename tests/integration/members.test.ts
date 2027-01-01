import request from 'supertest';
import { ImportJobModel } from '../../src/modules/imports/imports.model';
import { processNextImport } from '../../src/modules/imports/imports.service';
import { MembershipModel } from '../../src/modules/memberships/memberships.model';
import { UserModel } from '../../src/modules/users/users.model';
import { DeletionRequestModel } from '../../src/modules/accountDeletion/accountDeletion.model';
import { processDueDeletions } from '../../src/modules/accountDeletion/accountDeletion.service';
import { app, errorCode, useDatabase } from '../helpers/integration';
import {
  call,
  createPerson,
  createWorld,
  dataOf,
  join,
  newPhone,
  type Person,
} from '../helpers/world';

useDatabase();

type World = Awaited<ReturnType<typeof createWorld>>;
const askToJoin = (person: Person, world: World, flatId = world.flatId) =>
  call(person, 'post', '/join-requests', {
    societyCode: world.code.toLowerCase(),
    flatId,
    residentType: 'OWNER',
  });
const idOf = (response: request.Response) => dataOf<{ id: string }>(response).id;

describe('joining a society', () => {
  it('finds the flat by code, asks, and gains access after approval', async () => {
    const world = await createWorld();
    const person = await createPerson();
    const lookup = await call(person, 'get', `/societies/lookup/${world.code}`).expect(200);
    expect(dataOf(lookup)).toMatchObject({ name: 'Green Park', towers: [{ name: 'A' }] });
    const flats = await call(
      person,
      'get',
      `/societies/lookup/${world.code}/towers/${world.towerId}/flats`,
    ).expect(200);
    expect(dataOf<{ number: string }[]>(flats).map((f) => f.number)).toEqual(['101', '102']);

    const id = idOf(await askToJoin(person, world).expect(201));
    const resident = { ...person, headers: { ...person.headers, 'X-Membership-Id': id } };
    await call(resident, 'get', '/family-members').expect(403);
    await call(world.admin, 'post', `/join-requests/${id}/approve`).expect(200);
    await call(resident, 'get', '/family-members').expect(200);
    const mine = await call(person, 'get', '/me/memberships').expect(200);
    expect(dataOf(mine)).toMatchObject([
      { status: 'ACTIVE', flat: { number: '101', towerName: 'A' }, society: { isActive: true } },
    ]);
  });

  it('lets only one of two admin decisions win', async () => {
    const world = await createWorld();
    const id = idOf(await askToJoin(await createPerson(), world).expect(201));
    const responses = await Promise.all([
      call(world.admin, 'post', `/join-requests/${id}/approve`),
      call(world.admin, 'post', `/join-requests/${id}/reject`, {}),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
  });

  it('blocks duplicates, and allows asking again after rejection', async () => {
    const world = await createWorld();
    const person = await createPerson();
    const responses = await Promise.all([askToJoin(person, world), askToJoin(person, world)]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const pending = await MembershipModel.findOne({ status: 'PENDING' }).lean().orFail();
    await call(world.admin, 'post', `/join-requests/${pending._id.toString()}/reject`, {
      note: 'Wrong flat',
    }).expect(200);
    const list = await call(person, 'get', '/me/memberships').expect(200);
    expect(dataOf(list)).toMatchObject([{ status: 'REJECTED', decisionNote: 'Wrong flat' }]);
    await askToJoin(person, world).expect(201);
    const after = await call(person, 'get', '/me/memberships').expect(200);
    expect(dataOf(after)).toMatchObject([{ status: 'PENDING' }]);
  });

  it("cannot withdraw someone else's request or an active membership", async () => {
    const world = await createWorld();
    const id = idOf(await askToJoin(await createPerson(), world).expect(201));
    await call(await createPerson(), 'delete', `/join-requests/${id}`).expect(404);
    await call(world.admin, 'delete', `/join-requests/${world.admin.membershipId}`).expect(404);
  });
});

describe('residents and guards', () => {
  it('adds, searches, changes and removes a resident', async () => {
    const world = await createWorld();
    const phone = newPhone();
    const body = { name: 'Asha Rao', phone, flatId: world.flatId, residentType: 'OWNER' };
    const id = idOf(await call(world.admin, 'post', '/residents', body).expect(201));
    expect(errorCode(await call(world.admin, 'post', '/residents', body).expect(409))).toBe(
      'ALREADY_MEMBER',
    );
    for (const search of ['asha', phone.slice(-6), '101']) {
      const found = await call(world.admin, 'get', `/residents?search=${search}`).expect(200);
      expect(found.body).toMatchObject({ meta: { total: 1 }, data: [{ id, name: 'Asha Rao' }] });
    }
    const none = await call(world.admin, 'get', '/residents?search=.*').expect(200);
    expect(dataOf<unknown[]>(none)).toHaveLength(0);
    await call(world.admin, 'patch', `/residents/${id}`, { residentType: 'TENANT' }).expect(200);
    await call(world.admin, 'delete', `/residents/${id}`).expect(200);
    await call(world.admin, 'delete', `/residents/${id}`).expect(404);
  });

  it('approves a waiting request when the admin adds the same person', async () => {
    const world = await createWorld();
    const person = await createPerson();
    const id = idOf(await askToJoin(person, world).expect(201));
    const added = await call(world.admin, 'post', '/residents', {
      name: 'Someone',
      phone: person.phone,
      flatId: world.flatId,
      residentType: 'TENANT',
    }).expect(201);
    expect(idOf(added)).toBe(id);
    expect(await MembershipModel.countDocuments({ userId: person.userId })).toBe(1);
  });

  it('adds a guard who can then sign in to the guard app', async () => {
    const world = await createWorld();
    const phone = newPhone();
    await call(world.admin, 'post', '/guards', { name: 'Ram Singh', phone }).expect(201);
    expect(await UserModel.countDocuments({ phone, name: 'Ram Singh' })).toBe(1);
    const list = await call(world.admin, 'get', '/guards').expect(200);
    expect(dataOf(list)).toMatchObject([{ name: 'Ram Singh', flat: null }]);
  });

  it('removes memberships when an account is deleted', async () => {
    const world = await createWorld();
    const person = await createPerson();
    const flat = { flatId: world.flatId, residentType: 'OWNER' as const };
    await join(person, world.societyId, 'RESIDENT', flat);
    await call(person, 'post', '/me/deletion-request', {}).expect(201);
    await DeletionRequestModel.updateOne({}, { $set: { scheduledFor: new Date(0) } });
    expect(await processDueDeletions()).toBe(1);
    const list = await call(world.admin, 'get', '/residents').expect(200);
    expect(dataOf<unknown[]>(list)).toHaveLength(0);
  });
});

describe('family members', () => {
  it('are managed only by the owner or tenant of the same flat', async () => {
    const world = await createWorld();
    const { societyId, flatId, otherFlatId } = world;
    const owner = await join(await createPerson(), societyId, 'RESIDENT', {
      flatId,
      residentType: 'OWNER',
    });
    const neighbour = await join(await createPerson(), societyId, 'RESIDENT', {
      flatId: otherFlatId,
      residentType: 'OWNER',
    });
    const person = await createPerson();
    const added = await call(owner, 'post', '/family-members', {
      name: 'Family Member',
      phone: person.phone,
    }).expect(201);
    const id = idOf(added);
    const family = { ...person, headers: { ...person.headers, 'X-Membership-Id': id } };

    expect(dataOf<unknown[]>(await call(family, 'get', '/family-members'))).toHaveLength(2);
    expect(dataOf<unknown[]>(await call(neighbour, 'get', '/family-members'))).toHaveLength(1);
    const another = { name: 'Another', phone: newPhone() };
    expect(errorCode(await call(family, 'post', '/family-members', another).expect(403))).toBe(
      'PRIMARY_ONLY',
    );
    await call(neighbour, 'delete', `/family-members/${id}`).expect(404);
    await call(owner, 'delete', `/family-members/${owner.membershipId}`).expect(404);
    await call(owner, 'delete', `/family-members/${id}`).expect(200);
    await call(family, 'get', '/family-members').expect(403);
  });
});

describe('CSV import', () => {
  const upload = (admin: Person, csv: string) =>
    request(app)
      .post('/api/v1/residents/imports')
      .set(admin.headers)
      .set('Content-Type', 'text/csv')
      .send(csv);

  it('imports valid rows and reports the rest by line', async () => {
    const world = await createWorld();
    const phone = newPhone();
    const csv = [
      '\uFEFFName,Phone,Tower,Flat,Type',
      `Asha Rao,${phone},a,101,owner`,
      `"Rao, Vijay",${newPhone()},A,102,TENANT`,
      `Bad Phone,123,A,101,OWNER`,
      `No Flat,${newPhone()},A,999,OWNER`,
      `Asha Again,${phone},A,101,OWNER`,
    ].join('\r\n');
    const started = await upload(world.admin, csv).expect(202);
    expect(dataOf(started)).toMatchObject({ status: 'PENDING', totalRows: 5 });
    expect(errorCode(await upload(world.admin, csv).expect(409))).toBe('IMPORT_RUNNING');

    expect(await processNextImport()).toBe(true);
    const path = `/residents/imports/${idOf(started)}`;
    const result = dataOf<{ errors: { line: number }[] }>(await call(world.admin, 'get', path));
    expect(result).toMatchObject({ status: 'COMPLETED', successRows: 2 });
    expect(result.errors).toHaveLength(3);
    expect(result.errors.map((e) => e.line)).toEqual(expect.arrayContaining([4, 5]));
    expect(await MembershipModel.countDocuments({ role: 'RESIDENT', status: 'ACTIVE' })).toBe(2);
    expect((await ImportJobModel.findOne().lean().orFail()).rows).toHaveLength(0);

    const other = await createWorld();
    await call(other.admin, 'get', path).expect(404);
  });

  it.each([
    ['name,phone\nAsha,1', 'Missing columns: tower, flat, type.'],
    ['name,phone,tower,flat,type\n', 'The file has no residents.'],
    ['name,phone,tower,flat,type\n"broken', 'The file could not be read'],
  ])('rejects an unusable file', async (csv, message) => {
    const world = await createWorld();
    const response = await upload(world.admin, csv).expect(400);
    expect((response.body as { error: { message: string } }).error.message).toContain(message);
  });
});
