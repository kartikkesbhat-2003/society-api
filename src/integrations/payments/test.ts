import { model, Schema } from 'mongoose';
import { API_PREFIX } from '../../config/constants';
import { randomToken } from '../../utils/crypto';
import type { PaymentProvider } from './types';

/**
 * A pretend payment company for development, so that paying can be tried without an account. It is
 * refused in production.
 */
export interface TestLink {
  _id: string;
  amountPaise: number;
  description: string;
  status: 'OPEN' | 'ENDED' | 'PAID';
  expiresAt: Date;
}

const testLinkSchema = new Schema<TestLink>(
  {
    _id: { type: String, required: true },
    amountPaise: { type: Number, required: true },
    description: { type: String, required: true },
    status: { type: String, enum: ['OPEN', 'ENDED', 'PAID'], required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
const TestLinkModel = model('TestPaymentLink', testLinkSchema, 'testPaymentLinks');

export const findTestLink = (id: string) => TestLinkModel.findById(id).lean<TestLink>().exec();

export async function finishTestLink(id: string, status: 'ENDED' | 'PAID'): Promise<void> {
  await TestLinkModel.updateOne(
    { _id: id, status: 'OPEN', expiresAt: { $gt: new Date() } },
    { $set: { status } },
  );
}

export const testPaymentProvider: PaymentProvider = {
  checkKeys: () => Promise.resolve(true),
  async createLink({ amountPaise, description, expiresAt }) {
    const linkId = `test_${randomToken()}`;
    await TestLinkModel.create({
      _id: linkId,
      amountPaise,
      description,
      expiresAt,
      status: 'OPEN' as const,
    });
    return { linkId, url: `${API_PREFIX}/test-payments/${linkId}` };
  },
  async getLink(linkId) {
    const link = await findTestLink(linkId);
    if (!link) throw new Error('Unknown test payment link');
    if (link.status === 'PAID') {
      return { status: 'PAID', providerPaymentId: `pay_${linkId}`, amountPaise: link.amountPaise };
    }
    const isOpen = link.status === 'OPEN' && link.expiresAt.getTime() > Date.now();
    return { status: isOpen ? 'OPEN' : 'ENDED' };
  },
  cancelLink: (linkId) => finishTestLink(linkId, 'ENDED'),
};
