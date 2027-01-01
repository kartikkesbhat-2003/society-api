import type { Server } from 'socket.io';

/** Payloads carry IDs only. Clients reload the details, so REST stays the source of truth. */
export interface ServerEvents {
  'visit.created': (payload: { visitId: string }) => void;
  'visit.updated': (payload: { visitId: string }) => void;
  'visit.callPrompt': (payload: { visitId: string }) => void;
  'emergency.raised': (payload: { alertId: string }) => void;
  'emergency.updated': (payload: { alertId: string }) => void;
  'notice.changed': (payload: { noticeId: string }) => void;
  'complaint.changed': (payload: { complaintId: string }) => void;
  /** Something about the bills or payments of a flat has changed. */
  'billing.changed': () => void;
  'notification.created': () => void;
  'membership.changed': () => void;
}

export type SocketServer = Server<Record<string, never>, ServerEvents>;

export const rooms = {
  user: (id: string) => `user:${id}`,
  session: (id: string) => `session:${id}`,
  membership: (id: string) => `membership:${id}`,
  society: (id: string) => `society:${id}`,
  flat: (id: string) => `flat:${id}`,
  guards: (societyId: string) => `society:${societyId}:guards`,
  admins: (societyId: string) => `society:${societyId}:admins`,
};

let io: SocketServer | null = null;

export function setSocketServer(server: SocketServer | null): void {
  io = server;
}

/** Does nothing in scripts and tests that run without a socket server. */
export function emit<E extends keyof ServerEvents>(
  to: string[],
  event: E,
  ...payload: Parameters<ServerEvents[E]>
): void {
  if (to.length > 0) io?.to(to).emit(event, ...payload);
}

/** Closes the connections in a room, for example when a membership ends. */
export function disconnectRoom(room: string): void {
  io?.in(room).disconnectSockets(true);
}
