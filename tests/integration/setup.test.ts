import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { FlatModel } from '../../src/modules/flats/flats.model';
import { errorCode, useDatabase } from '../helpers/integration';
import { call, createPerson, createWorld, dataOf, join } from '../helpers/world';

useDatabase();

describe('towers and flats', () => {
  it('treats names as equal regardless of case', async () => {
    const { admin } = await createWorld();
    expect(errorCode(await call(admin, 'post', '/towers', { name: 'a' }).expect(409))).toBe(
      'NAME_TAKEN',
    );
  });

  it('creates flats in bulk and skips existing ones', async () => {
    const { admin, towerId } = await createWorld();
    const range = { towerId, fromFloor: 1, toFloor: 3, flatsPerFloor: 4 };
    const first = await call(admin, 'post', '/flats/bulk', range).expect(201);
    expect(dataOf(first)).toEqual({ created: 10, skipped: 2 });
    const second = await call(admin, 'post', '/flats/bulk', range).expect(201);
    expect(dataOf(second)).toEqual({ created: 0, skipped: 12 });
    const page = await call(admin, 'get', '/flats?limit=5&page=3').expect(200);
    expect(page.body).toMatchObject({ meta: { page: 3, limit: 5, total: 12 } });
    expect(dataOf<{ number: string }[]>(page).map((f) => f.number)).toEqual(['303', '304']);
  });

  it('limits the size of a bulk request', async () => {
    const { admin, towerId } = await createWorld();
    const range = { towerId, fromFloor: 0, toFloor: 200, flatsPerFloor: 50 };
    await call(admin, 'post', '/flats/bulk', range).expect(400);
  });

  it('refuses to delete a tower with flats or a flat with residents', async () => {
    const { admin, societyId, towerId, flatId, otherFlatId } = await createWorld();
    await join(await createPerson(), societyId, 'RESIDENT', { flatId, residentType: 'OWNER' });
    expect(errorCode(await call(admin, 'delete', `/towers/${towerId}`).expect(409))).toBe(
      'TOWER_IN_USE',
    );
    expect(errorCode(await call(admin, 'delete', `/flats/${flatId}`).expect(409))).toBe(
      'FLAT_IN_USE',
    );
    await call(admin, 'delete', `/flats/${otherFlatId}`).expect(200);
    expect(await AuditLogModel.countDocuments({ action: 'flat.deleted', societyId })).toBe(1);
  });

  it('never leaves a flat without a tower when both change at once', async () => {
    const { admin } = await createWorld();
    for (let i = 0; i < 5; i += 1) {
      const created = await call(admin, 'post', '/towers', { name: `T${i}` }).expect(201);
      const { id } = dataOf<{ id: string }>(created);
      const [add, remove] = await Promise.all([
        call(admin, 'post', '/flats', { towerId: id, number: '1', floor: 0 }),
        call(admin, 'delete', `/towers/${id}`),
      ]);
      const flats = await FlatModel.countDocuments({ towerId: id });
      expect([add.status, remove.status, flats]).toEqual(
        add.status === 201 ? [201, 409, 1] : [404, 200, 0],
      );
    }
  });
});

describe('gates', () => {
  it('lets a guard choose only an open gate, per session', async () => {
    const { admin, societyId } = await createWorld();
    const guard = await join(await createPerson(), societyId, 'GUARD');
    const gate = dataOf<{ id: string }>(
      await call(admin, 'post', '/gates', { name: 'Main' }).expect(201),
    );
    expect(dataOf(await call(guard, 'get', '/guards/me/gate').expect(200))).toBeNull();
    await call(guard, 'put', '/guards/me/gate', { gateId: gate.id }).expect(200);
    const chosen = await call(guard, 'get', '/guards/me/gate').expect(200);
    expect(dataOf(chosen)).toMatchObject({ name: 'Main' });

    await call(admin, 'patch', `/gates/${gate.id}`, { isActive: false }).expect(200);
    expect(dataOf(await call(guard, 'get', '/guards/me/gate').expect(200))).toBeNull();
    await call(guard, 'put', '/guards/me/gate', { gateId: gate.id }).expect(404);
    expect(dataOf(await call(guard, 'get', '/gates').expect(200))).toEqual([]);
  });
});

describe('platform admin', () => {
  const body = {
    name: 'Lake View',
    address: { line: '2 Lake Road', city: 'Pune', state: 'Maharashtra', pincode: '411002' },
  };

  it('creates a society, assigns its admin and removes them', async () => {
    const platform = await createPerson({ isPlatformAdmin: true });
    const person = await createPerson();
    const created = await call(platform, 'post', '/platform/societies', body).expect(201);
    const society = dataOf<{ id: string; code: string }>(created);
    expect(society.code).toMatch(/^[A-Z2-9]{6}$/);

    const path = `/platform/societies/${society.id}`;
    const admin = { name: 'Ravi Kumar', phone: person.phone };
    const assigned = await call(platform, 'post', `${path}/admins`, admin).expect(201);
    await call(platform, 'post', `${path}/admins`, admin).expect(409);
    const { id } = dataOf<{ id: string }>(assigned);
    const caller = { ...person, headers: { ...person.headers, 'X-Membership-Id': id } };
    await call(caller, 'get', '/society').expect(200);

    const detail = await call(platform, 'get', path).expect(200);
    // The person's own name is kept.
    expect(dataOf(detail)).toMatchObject({ admins: [{ name: `User ${person.phone.slice(-4)}` }] });

    await call(platform, 'post', `${path}/deactivate`).expect(200);
    await call(platform, 'post', `${path}/deactivate`).expect(409);
    await call(caller, 'get', '/society').expect(403);
    await call(platform, 'post', `${path}/activate`).expect(200);
    await call(platform, 'delete', `${path}/admins/${id}`).expect(200);
    await call(caller, 'get', '/society').expect(403);
  });

  it('reports usage and pages through the audit log', async () => {
    const platform = await createPerson({ isPlatformAdmin: true });
    for (const name of ['One Society', 'Two Society', 'Three Society']) {
      await call(platform, 'post', '/platform/societies', { ...body, name }).expect(201);
    }
    const usage = await call(platform, 'get', '/platform/usage').expect(200);
    expect(dataOf(usage)).toMatchObject({ activeSocieties: 3, activeUsersLast30Days: 1 });

    const names: unknown[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `&cursor=${cursor}` : '';
      const path = `/platform/audit-logs?action=society.created&limit=2${query}`;
      const response = await call(platform, 'get', path).expect(200);
      names.push(...dataOf<{ changes: { name: string } }[]>(response).map((e) => e.changes.name));
      cursor = (response.body as { meta: { nextCursor: string | null } }).meta.nextCursor;
    } while (cursor);
    expect(names).toEqual(['Three Society', 'Two Society', 'One Society']);
  });
});
