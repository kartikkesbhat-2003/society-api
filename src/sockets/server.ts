import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env';
import { authenticateAccessToken } from '../modules/auth/auth.service';
import { verifyAccessToken } from '../modules/auth/auth.tokens';
import { hasAcceptedCurrentPolicy } from '../modules/consents/consents.service';
import { resolveMembershipContext } from '../modules/memberships/memberships.service';
import type { MembershipContext } from '../modules/memberships/memberships.types';
import { AppError, forbidden } from '../utils/AppError';
import { rooms, setSocketServer, type SocketServer } from './events';

const handshakeSchema = z.object({
  token: z.string(),
  /** Absent while a resident waits for approval. */
  membershipId: z.string().optional(),
});

function membershipRooms({ membershipId, societyId, role, flatId }: MembershipContext): string[] {
  return [
    rooms.membership(membershipId),
    rooms.society(societyId),
    ...(role === 'GUARD' ? [rooms.guards(societyId)] : []),
    ...(role === 'SOCIETY_ADMIN' ? [rooms.admins(societyId)] : []),
    ...(role === 'RESIDENT' && flatId ? [rooms.flat(flatId)] : []),
  ];
}

/** Chooses rooms on the server. A client can never ask to join one. */
async function authorise(auth: unknown): Promise<{ rooms: string[]; expiresAt: number }> {
  const { token, membershipId } = handshakeSchema.parse(auth);
  const { userId, sessionId } = await authenticateAccessToken(token);
  const personal = [rooms.user(userId), rooms.session(sessionId)];
  const { expiresAt } = verifyAccessToken(token);
  if (!membershipId) return { rooms: personal, expiresAt };
  if (!(await hasAcceptedCurrentPolicy(userId))) throw forbidden('CONSENT_REQUIRED');
  const context = await resolveMembershipContext(userId, membershipId);
  return { rooms: [...personal, ...membershipRooms(context)], expiresAt };
}

export function startSockets(server: HttpServer): SocketServer {
  const io: SocketServer = new Server(server, {
    cors: { origin: env.DASHBOARD_ORIGINS },
    serveClient: false,
    // Clients only listen, so there is no reason to accept anything large.
    maxHttpBufferSize: 10_000,
  });
  io.use((socket, next) => {
    authorise(socket.handshake.auth)
      .then(async (access) => {
        await socket.join(access.rooms);
        // The client reconnects with a new token, which repeats every check above.
        const timer = setTimeout(() => socket.disconnect(true), access.expiresAt - Date.now());
        socket.on('disconnect', () => {
          clearTimeout(timer);
        });
        next();
      })
      .catch((error: unknown) => {
        next(new Error(error instanceof AppError ? error.code : 'CONNECTION_REFUSED'));
      });
  });
  setSocketServer(io);
  return io;
}
