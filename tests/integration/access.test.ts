import { SocietyModel } from '../../src/modules/societies/societies.model';
import { ConsentModel } from '../../src/modules/consents/consents.model';
import { GateModel } from '../../src/modules/gates/gates.model';
import { MembershipModel } from '../../src/modules/memberships/memberships.model';
import { errorCode, useDatabase } from '../helpers/integration';
import { call, createPerson, createWorld, dataOf, join, newPhone } from '../helpers/world';

useDatabase();

const residentIn = async (world: Awaited<ReturnType<typeof createWorld>>) =>
  join(await createPerson(), world.societyId, 'RESIDENT', {
    flatId: world.flatId,
    residentType: 'OWNER',
  });

describe('membership checks', () => {
  it("refuses a missing, malformed or someone else's membership", async () => {
    const world = await createWorld();
    const outsider = await createPerson();
    for (const id of ['', 'not-an-id', world.admin.membershipId]) {
      const caller = { ...outsider, headers: { ...outsider.headers, 'X-Membership-Id': id } };
      expect(errorCode(await call(caller, 'get', '/towers').expect(403))).toBe(
        'MEMBERSHIP_INVALID',
      );
    }
  });

  it('applies removal and society deactivation immediately', async () => {
    const world = await createWorld();
    await call(world.admin, 'get', '/society').expect(200);
    await SocietyModel.updateOne({}, { $set: { status: 'INACTIVE' } });
    expect(errorCode(await call(world.admin, 'get', '/society').expect(403))).toBe(
      'SOCIETY_INACTIVE',
    );
    await SocietyModel.updateOne({}, { $set: { status: 'ACTIVE' } });
    await MembershipModel.updateOne(
      { _id: world.admin.membershipId },
      { $set: { status: 'REMOVED' } },
    );
    await call(world.admin, 'get', '/society').expect(403);
  });

  it('requires privacy consent', async () => {
    const world = await createWorld();

    await ConsentModel.deleteMany({});
    expect(errorCode(await call(world.admin, 'get', '/society').expect(403))).toBe(
      'CONSENT_REQUIRED',
    );
  });

  it('keeps each role to its own routes', async () => {
    const world = await createWorld();
    const resident = await residentIn(world);
    const guard = await join(await createPerson(), world.societyId, 'GUARD');
    for (const path of [
      '/society',
      '/towers',
      '/flats',
      '/residents',
      '/guards',
      '/join-requests',
    ]) {
      await call(resident, 'get', path).expect(403);
      // Guards need towers and flats to choose where a visitor is going.
      const isShared = path === '/towers' || path === '/flats';
      await call(guard, 'get', path).expect(isShared ? 200 : 403);
    }
    await call(resident, 'get', '/gates').expect(403);
    await call(guard, 'post', '/towers', { name: 'Z' }).expect(403);
    await call(world.admin, 'get', '/family-members').expect(403);
    await call(world.admin, 'get', '/platform/societies').expect(403);
    await call(world.admin, 'get', '/platform/audit-logs').expect(403);
  });
});

describe('tenant isolation', () => {
  it("cannot read or change another society's records", async () => {
    const mine = await createWorld();
    const other = await createWorld();
    const theirResident = await residentIn(other);
    const theirGate = await GateModel.create({ societyId: other.societyId, name: 'Main' });
    const theirRequest = await MembershipModel.create({
      userId: (await createPerson()).userId,
      societyId: other.societyId,
      role: 'RESIDENT',
      residentType: 'OWNER',
      flatId: other.flatId,
      status: 'PENDING',
    });
    const gateId = theirGate._id.toString();
    const requestId = theirRequest._id.toString();
    const attempts: [Parameters<typeof call>[1], string, object?][] = [
      ['patch', `/towers/${other.towerId}`, { name: 'X' }],
      ['delete', `/towers/${other.towerId}`],
      ['patch', `/flats/${other.otherFlatId}`, { number: '999' }],
      ['delete', `/flats/${other.otherFlatId}`],
      ['post', '/flats', { towerId: other.towerId, number: '1', floor: 1 }],
      ['patch', `/gates/${gateId}`, { name: 'X' }],
      ['delete', `/gates/${gateId}`],
      ['post', `/join-requests/${requestId}/approve`],
      ['post', `/join-requests/${requestId}/reject`, {}],
      ['patch', `/residents/${theirResident.membershipId}`, { residentType: 'TENANT' }],
      ['delete', `/residents/${theirResident.membershipId}`],
      ['delete', `/guards/${theirResident.membershipId}`],
      [
        'post',
        '/residents',
        { name: 'Ann', phone: newPhone(), flatId: other.flatId, residentType: 'OWNER' },
      ],
    ];
    for (const [method, path, body] of attempts) {
      const response = await call(mine.admin, method, path, body);
      expect([path, response.status]).toEqual([path, 404]);
    }
    const residents = await call(mine.admin, 'get', '/residents?search=101').expect(200);
    expect(dataOf<unknown[]>(residents)).toHaveLength(0);
    const flats = await call(mine.admin, 'get', `/flats?towerId=${other.towerId}`).expect(200);
    expect(dataOf<unknown[]>(flats)).toHaveLength(0);
  });

  it('ignores a society ID sent by the client', async () => {
    const mine = await createWorld();
    const other = await createWorld();
    await call(mine.admin, 'post', '/gates', {
      name: 'North',
      societyId: other.societyId,
    }).expect(201);
    expect((await GateModel.findOne().lean().orFail()).societyId.toString()).toBe(mine.societyId);
  });
});
