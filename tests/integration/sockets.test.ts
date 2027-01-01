import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { MembershipModel } from '../../src/modules/memberships/memberships.model';
import { setSocketServer, type SocketServer } from '../../src/sockets/events';
import { startSockets } from '../../src/sockets/server';
import { createBilledWorld, payOffline } from '../helpers/billing';
import { app, useDatabase } from '../helpers/integration';
import {
  addVisit,
  call,
  callOnce,
  createGateWorld,
  createPerson,
  join,
  type Member,
  type Person,
} from '../helpers/world';

useDatabase();

let server: SocketServer;
let port: number;
const sockets: Socket[] = [];

beforeAll(async () => {
  const http = createServer(app);
  server = startSockets(http);
  await new Promise<void>((resolve) => http.listen(0, resolve));
  port = (http.address() as AddressInfo).port;
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(async () => {
  await server.close();
  setSocketServer(null);
});

function open(person: Person, membershipId?: string) {
  const token = person.headers.Authorization?.replace('Bearer ', '');
  const socket = io(`http://127.0.0.1:${String(port)}`, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    auth: { token, membershipId },
  });
  sockets.push(socket);
  const events: string[] = [];
  socket.onAny((name: string) => events.push(name));
  return { socket, events };
}

/** Resolves with the reason when the connection is refused. */
const connect = async (person: Person, membershipId?: string) => {
  const client = open(person, membershipId);
  const refusal = await new Promise<string | null>((resolve) => {
    client.socket.on('connect', () => {
      resolve(null);
    });
    client.socket.on('connect_error', (error) => {
      resolve(error.message);
    });
  });
  return { ...client, refusal };
};
const connectMember = (member: Member) => connect(member, member.membershipId);
const settled = () => new Promise((resolve) => setTimeout(resolve, 200));

it('sends visits only to the flat, guards and admins concerned', async () => {
  const world = await createGateWorld();
  const other = await createGateWorld();
  const neighbour = await join(await createPerson(), world.societyId, 'RESIDENT', {
    flatId: world.otherFlatId,
    residentType: 'OWNER',
  });
  const [owner, guard, admin, next, foreign] = await Promise.all(
    [world.owner, world.guard, world.admin, neighbour, other.guard].map(connectMember),
  );
  const { id } = await addVisit(world);
  await call(world.owner, 'post', `/visits/${id}/decision`, { decision: 'APPROVED' }).expect(200);
  await settled();
  expect(owner?.events).toEqual(['visit.created', 'notification.created', 'visit.updated']);
  expect(guard?.events).toEqual(['visit.created', 'visit.updated', 'notification.created']);
  expect(admin?.events).toEqual(['visit.created', 'visit.updated']);
  expect([next?.events, foreign?.events]).toEqual([[], []]);
});

it('sends complaints only to the flat and admins, never to guards', async () => {
  const world = await createGateWorld();
  const other = await createGateWorld();
  const [owner, admin, guard, foreign] = await Promise.all(
    [world.owner, world.admin, world.guard, other.admin].map(connectMember),
  );
  const body = { category: 'LIFT', title: 'Lift is stuck', description: 'Floor 3', photoIds: [] };
  await callOnce(world.owner, '/complaints', body).expect(201);
  await settled();
  expect(owner?.events).toEqual(['complaint.changed']);
  expect(admin?.events).toEqual(['complaint.changed', 'notification.created']);
  expect([guard?.events, foreign?.events]).toEqual([[], []]);
});

it('sends billing changes only to the flat and admins', async () => {
  const world = await createBilledWorld();
  const [owner, admin, guard] = await Promise.all(
    [world.owner, world.admin, world.guard].map(connectMember),
  );
  await payOffline(world);
  await settled();
  expect(owner?.events.sort()).toEqual(['billing.changed', 'notification.created']);
  expect(admin?.events).toEqual(['billing.changed']);
  expect(guard?.events).toEqual([]);
});

it('refuses a bad token and a membership of someone else', async () => {
  const world = await createGateWorld();
  const outsider = await createPerson();
  const forged = { ...outsider, headers: { Authorization: 'Bearer nope' } };
  expect((await connect(forged)).refusal).toBe('ACCESS_TOKEN_INVALID');
  expect((await connect(outsider, world.owner.membershipId)).refusal).toBe('MEMBERSHIP_INVALID');
});

it('disconnects a removed member and tells a waiting person about the decision', async () => {
  const world = await createGateWorld();
  const family = await connectMember(world.family);
  const path = `/family-members/${world.family.membershipId}`;
  await call(world.owner, 'delete', path).expect(200);
  await settled();
  expect(family.socket.connected).toBe(false);

  const person = await createPerson();
  const pending = await MembershipModel.create({
    userId: person.userId,
    societyId: world.societyId,
    flatId: world.flatId,
    role: 'RESIDENT',
    residentType: 'OWNER',
    status: 'PENDING',
  });
  const waiting = await connect(person);
  await call(world.admin, 'post', `/join-requests/${pending._id.toString()}/approve`).expect(200);
  await settled();
  expect(waiting.events).toEqual(['membership.changed', 'notification.created']);
});

it('disconnects when the session ends', async () => {
  const world = await createGateWorld();
  const { socket } = await connectMember(world.owner);
  await call(world.owner, 'post', '/auth/logout').expect(200);
  await settled();
  expect(socket.connected).toBe(false);
});
