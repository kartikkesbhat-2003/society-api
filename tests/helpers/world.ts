import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { SessionClient } from '../../src/modules/auth/auth.types';
import { acceptPolicy } from '../../src/modules/consents/consents.service';
import { FlatModel } from '../../src/modules/flats/flats.model';
import { GateModel } from '../../src/modules/gates/gates.model';
import { MembershipModel } from '../../src/modules/memberships/memberships.model';
import type { ResidentType, Role } from '../../src/modules/memberships/memberships.types';
import { SocietyModel } from '../../src/modules/societies/societies.model';
import { TowerModel } from '../../src/modules/towers/towers.model';
import { UserModel } from '../../src/modules/users/users.model';
import type { VisitView } from '../../src/modules/visits/visits.validation';
import { app, bearer, signIn } from './integration';

let phoneCounter = 0;
export const newPhone = () => `+9198${String(10_000_000 + ++phoneCounter)}`;

export interface Person {
  userId: string;
  phone: string;
  headers: Record<string, string>;
}

export interface Member extends Person {
  membershipId: string;
}

export async function createPerson(
  options: { isPlatformAdmin?: boolean; client?: SessionClient } = {},
): Promise<Person> {
  const phone = newPhone();
  const user = await UserModel.create({
    phone,
    name: `User ${phone.slice(-4)}`,
    isPlatformAdmin: options.isPlatformAdmin ?? false,
  });
  const userId = user._id.toString();
  const tokens = await signIn(phone, options.client);
  await acceptPolicy(
    { userId, sessionId: '', client: 'RESIDENT', isPlatformAdmin: false },
    '2027-01',
    { ip: undefined, requestId: 'test' },
  );
  return { userId, phone, headers: { Authorization: bearer(tokens) } };
}

export async function join(
  person: Person,
  societyId: string,
  role: Role,
  resident?: { flatId: string; residentType: ResidentType },
): Promise<Member> {
  const membership = await MembershipModel.create({
    userId: person.userId,
    societyId,
    role,
    status: 'ACTIVE',
    ...resident,
  });
  const membershipId = membership._id.toString();
  return {
    ...person,
    membershipId,
    headers: { ...person.headers, 'X-Membership-Id': membershipId },
  };
}

let codeCounter = 0;

/** A society with one tower, two flats and an admin. */
export async function createWorld() {
  const society = await SocietyModel.create({
    name: 'Green Park',
    code: `CODE${String(++codeCounter)}`,
    address: { line: '1 Main Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  });
  const societyId = society._id.toString();
  const tower = await TowerModel.create({ societyId, name: 'A' });
  const towerId = tower._id.toString();
  const flats = await FlatModel.create([
    { societyId, towerId, number: '101', floor: 1 },
    { societyId, towerId, number: '102', floor: 1 },
  ]);
  const [flatId = '', otherFlatId = ''] = flats.map((flat) => flat._id.toString());
  const admin = await join(await createPerson(), societyId, 'SOCIETY_ADMIN');
  return { societyId, code: society.code, towerId, flatId, otherFlatId, admin };
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export function call(person: Person, method: Method, path: string, body?: object): request.Test {
  const pending = request(app)[method](`/api/v1${path}`).set(person.headers);
  return body ? pending.send(body) : pending;
}

// The type parameter saves a cast in every test.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function dataOf<T>(response: request.Response): T {
  return (response.body as { data: T }).data;
}

/** A society ready for visitors: two people in the first flat, and a guard at a gate. */
export async function createGateWorld() {
  const world = await createWorld();
  const { societyId, flatId } = world;
  const resident = (residentType: ResidentType) =>
    createPerson().then((person) => join(person, societyId, 'RESIDENT', { flatId, residentType }));
  const owner = await resident('OWNER');
  const family = await resident('FAMILY');
  const guard = await join(await createPerson({ client: 'GUARD' }), societyId, 'GUARD');
  const gate = await GateModel.create({ societyId, name: 'Main gate' });
  await call(guard, 'put', '/guards/me/gate', { gateId: gate._id.toString() }).expect(200);
  return { ...world, owner, family, guard };
}
export type GateWorld = Awaited<ReturnType<typeof createGateWorld>>;

/** A guard's request that is safe to repeat. */
export const callOnce = (guard: Person, path: string, body: object, key: string = randomUUID()) =>
  call(guard, 'post', path, body).set('Idempotency-Key', key);

export async function addVisit(world: GateWorld, extra: object = {}): Promise<VisitView> {
  const body = { flatId: world.flatId, type: 'GUEST', name: 'Ravi Kumar', ...extra };
  return dataOf<VisitView>(await callOnce(world.guard, '/visits', body).expect(201));
}
