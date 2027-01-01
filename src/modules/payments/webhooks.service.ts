import { z } from 'zod';
import { AppError, notFound } from '../../utils/AppError';
import { decrypt, hmac, safeEqual } from '../../utils/crypto';
import { findPaymentAccount } from '../paymentAccounts/paymentAccounts.repository';
import { isEventHandled, saveEvent } from './payments.repository';
import { syncByLink } from './payments.service';

const PAID_EVENT = 'payment_link.paid';
const eventSchema = z.object({
  event: z.string().max(100),
  payload: z.object({
    payment_link: z.object({ entity: z.object({ id: z.string() }) }).optional(),
  }),
});

/**
 * Handles a message from Razorpay. Any failure is answered with an error, so that Razorpay sends
 * the message again. Repeated messages change nothing.
 */
export async function handleRazorpayEvent(
  societyId: string,
  body: Buffer,
  { signature, eventId }: { signature: string; eventId: string | undefined },
): Promise<void> {
  const account = await findPaymentAccount(societyId);
  if (!account?.webhookSecret) throw notFound();
  const text = body.toString('utf8');
  if (!safeEqual(signature, hmac(text, decrypt(account.webhookSecret)))) {
    throw new AppError(400, 'INVALID_SIGNATURE', 'The signature is not valid.');
  }

  const key = `${societyId}:${eventId ?? hmac(text)}`;
  if (await isEventHandled(key)) return;
  const { event, payload } = eventSchema.parse(JSON.parse(text));
  if (payload.payment_link) {
    const result = await syncByLink(societyId, payload.payment_link.entity.id);
    if (event === PAID_EVENT && result === 'OPEN') {
      throw new AppError(503, 'NOT_CONFIRMED', 'The payment is not confirmed yet. Send it again.');
    }
  }
  await saveEvent(key, event);
}
