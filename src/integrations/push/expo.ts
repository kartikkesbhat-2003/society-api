import { z } from 'zod';
import { SECOND } from '../../config/constants';
import type { PushProvider, PushResult } from './types';

const API_URL = 'https://exp.host/--/api/v2/push';
const TIMEOUT_MS = 10 * SECOND;
/** The largest batches that Expo accepts. */
const SEND_BATCH = 100;
const RECEIPT_BATCH = 1000;

const errorSchema = z.object({
  status: z.literal('error'),
  message: z.string().optional(),
  details: z.object({ error: z.string().optional() }).optional(),
});
const ticketsSchema = z.object({
  data: z.array(z.union([z.object({ status: z.literal('ok'), id: z.string() }), errorSchema])),
});
const receiptsSchema = z.object({
  data: z.record(z.string(), z.union([z.object({ status: z.literal('ok') }), errorSchema])),
});

const isUnregistered = (error: z.infer<typeof errorSchema>) =>
  error.details?.error === 'DeviceNotRegistered';

function toResult(ticket: z.infer<typeof ticketsSchema>['data'][number]): PushResult {
  if (ticket.status === 'ok') return { status: 'sent', ticketId: ticket.id };
  if (isUnregistered(ticket)) return { status: 'unregistered' };
  return { status: 'failed', reason: ticket.message ?? 'Unknown error' };
}

function inBatches<T>(items: T[], size: number): T[][] {
  const count = Math.ceil(items.length / size);
  return Array.from({ length: count }, (_, i) => items.slice(i * size, (i + 1) * size));
}

export function createExpoPushProvider(accessToken: string | undefined): PushProvider {
  async function post(path: string, body: unknown): Promise<unknown> {
    const response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Expo push failed with status ${response.status}`);
    return response.json();
  }

  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (const batch of inBatches(messages, SEND_BATCH)) {
        const payload = batch.map(({ ttlSeconds, ...message }) => ({
          ...message,
          ttl: ttlSeconds,
          priority: 'high',
          sound: 'default',
        }));
        const { data } = ticketsSchema.parse(await post('/send', payload));
        results.push(...data.map(toResult));
      }
      return results;
    },
    async findUnregistered(ticketIds) {
      const found: string[] = [];
      for (const ids of inBatches(ticketIds, RECEIPT_BATCH)) {
        const { data } = receiptsSchema.parse(await post('/getReceipts', { ids }));
        for (const [id, receipt] of Object.entries(data)) {
          if (receipt.status === 'error' && isUnregistered(receipt)) found.push(id);
        }
      }
      return found;
    },
  };
}
