import { DAY, HOUR } from '../../src/config/constants';
import { MembershipModel } from '../../src/modules/memberships/memberships.model';
import { PasscodeModel } from '../../src/modules/passcodes/passcodes.model';
import { expirePasscodes } from '../../src/modules/passcodes/passcodes.service';
import type {
  PasscodeView,
  VerifiedPasscode,
} from '../../src/modules/passcodes/passcodes.validation';
import { VisitModel } from '../../src/modules/visits/visits.model';
import { errorCode, useDatabase } from '../helpers/integration';
import { call, callOnce, createGateWorld, dataOf, type GateWorld } from '../helpers/world';

useDatabase();

const inFuture = (ms: number) => new Date(Date.now() + ms).toISOString();
const body = (extra: object = {}) => ({
  guestName: 'Nila Nair',
  validFrom: inFuture(-1000),
  validUntil: inFuture(DAY),
  maxEntries: 1,
  ...extra,
});
const create = async (world: GateWorld, extra?: object) =>
  dataOf<PasscodeView>(await call(world.owner, 'post', '/passcodes', body(extra)).expect(201));
const verify = (world: GateWorld, code: string) =>
  call(world.guard, 'post', '/passcodes/verify', { code });

it('lets a guest in and tells the flat', async () => {
  const world = await createGateWorld();
  const { id, code } = await create(world);
  expect(code).toMatch(/^\d{6}$/);
  const stored = await PasscodeModel.findOne().lean().orFail();
  expect(JSON.stringify(stored)).not.toContain(code);

  const checked = dataOf<VerifiedPasscode>(await verify(world, code).expect(200));
  expect(checked).toMatchObject({
    guestName: 'Nila Nair',
    entriesLeft: 1,
    flat: { number: '101' },
  });
  const entry = await callOnce(world.guard, `/passcodes/${id}/entry`, {}).expect(201);
  expect(dataOf<object>(entry)).toMatchObject({ status: 'INSIDE', decision: { via: 'PASSCODE' } });
  await verify(world, code).expect(404);
  const list = await call(world.family, 'get', '/passcodes').expect(200);
  expect(dataOf<PasscodeView[]>(list)[0]).toMatchObject({ code, status: 'USED' });
});

it('never allows more entries than the limit', async () => {
  const world = await createGateWorld();
  const { id } = await create(world, { maxEntries: 2 });
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => callOnce(world.guard, `/passcodes/${id}/entry`, {})),
  );
  expect(responses.filter((r) => r.status === 201)).toHaveLength(2);
  expect(await VisitModel.countDocuments()).toBe(2);
});

it('uses one entry when the same request is repeated', async () => {
  const world = await createGateWorld();
  const { id } = await create(world, { maxEntries: 5 });
  await callOnce(world.guard, `/passcodes/${id}/entry`, {}, 'same-key-1').expect(201);
  await callOnce(world.guard, `/passcodes/${id}/entry`, {}, 'same-key-1').expect(201);
  expect((await PasscodeModel.findOne().lean().orFail()).usedEntries).toBe(1);
});

it('refuses codes that are early, cancelled, expired, foreign or from someone who left', async () => {
  const world = await createGateWorld();
  const other = await createGateWorld();
  const early = await create(world, { validFrom: inFuture(HOUR) });
  await verify(world, early.code).expect(404);

  const cancelled = await create(world);
  await call(world.family, 'delete', `/passcodes/${cancelled.id}`).expect(200);
  await verify(world, cancelled.code).expect(404);

  const active = await create(world);
  await call(other.owner, 'delete', `/passcodes/${active.id}`).expect(404);
  await verify(other, active.code).expect(404);
  await callOnce(other.guard, `/passcodes/${active.id}/entry`, {}).expect(404);
  await MembershipModel.updateOne(
    { _id: world.owner.membershipId },
    { $set: { status: 'REMOVED' } },
  );
  await verify(world, active.code).expect(404);
  await callOnce(world.guard, `/passcodes/${active.id}/entry`, {}).expect(404);
  expect((await PasscodeModel.findById(active.id).lean().orFail()).usedEntries).toBe(0);

  await PasscodeModel.updateMany({}, { $set: { validUntil: new Date(Date.now() - 1) } });
  await expirePasscodes();
  expect(await PasscodeModel.countDocuments({ status: 'ACTIVE' })).toBe(0);
});

it('slows down guessing', async () => {
  const world = await createGateWorld();
  for (let i = 0; i < 10; i += 1) await verify(world, '000000').expect(404);
  expect(errorCode(await verify(world, '000000').expect(429))).toBe('RATE_LIMITED');
});

it('checks the validity period', async () => {
  const world = await createGateWorld();
  for (const extra of [{ validUntil: inFuture(-HOUR) }, { validUntil: inFuture(40 * DAY) }]) {
    await call(world.owner, 'post', '/passcodes', body(extra)).expect(400);
  }
  await call(world.guard, 'post', '/passcodes', body()).expect(403);
});
