import { z } from 'zod';
import { SECOND } from '../../config/constants';
import type { PaymentProvider } from './types';

const API_URL = 'https://api.razorpay.com/v1';
const TIMEOUT_MS = 10 * SECOND;

const createdSchema = z.object({ id: z.string(), short_url: z.url() });
const linkSchema = z.object({
  status: z.enum(['created', 'partially_paid', 'expired', 'cancelled', 'paid']),
  amount_paid: z.number().int(),
  payments: z.array(z.object({ payment_id: z.string(), status: z.string() })).nullish(),
});

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
}

export function createRazorpayProvider({ keyId, keySecret }: RazorpayKeys): PaymentProvider {
  const Authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  const request = (method: 'GET' | 'POST', path: string, body?: object) =>
    fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    if (!response.ok) throw new Error(`Razorpay refused the request (HTTP ${response.status})`);
    return schema.parse(await response.json());
  }

  return {
    async checkKeys() {
      const response = await request('GET', '/payments?count=1');
      if (response.status === 401) return false;
      if (!response.ok) throw new Error(`Razorpay did not answer (HTTP ${response.status})`);
      return true;
    },
    async createLink({ paymentId, amountPaise, description, expiresAt }) {
      const response = await request('POST', '/payment_links', {
        amount: amountPaise,
        currency: 'INR',
        description,
        reference_id: paymentId,
        expire_by: Math.floor(expiresAt.getTime() / 1000),
        // The app tells residents itself.
        notify: { sms: false, email: false },
        reminder_enable: false,
      });
      const { id, short_url } = await read(response, createdSchema);
      return { linkId: id, url: short_url };
    },
    async getLink(linkId) {
      const link = await read(
        await request('GET', `/payment_links/${encodeURIComponent(linkId)}`),
        linkSchema,
      );
      if (link.status === 'expired' || link.status === 'cancelled') return { status: 'ENDED' };
      if (link.status !== 'paid') return { status: 'OPEN' };
      const payment = link.payments?.find(({ status }) => status === 'captured');
      if (!payment) throw new Error('Razorpay reports a paid link without its payment');
      return {
        status: 'PAID',
        providerPaymentId: payment.payment_id,
        amountPaise: link.amount_paid,
      };
    },
    async cancelLink(linkId) {
      const path = `/payment_links/${encodeURIComponent(linkId)}/cancel`;
      const response = await request('POST', path);
      // 400 means that it has already been paid, cancelled or expired.
      if (!response.ok && response.status !== 400) {
        throw new Error(`Razorpay did not cancel the link (HTTP ${response.status})`);
      }
    },
  };
}
