import type { ClientSession } from 'mongoose';
import { PaymentAccountModel } from './paymentAccounts.model';
import type { PaymentAccount } from './paymentAccounts.types';

export function findPaymentAccount(societyId: string): Promise<PaymentAccount | null> {
  return PaymentAccountModel.findOne({ societyId }).lean<PaymentAccount>().exec();
}

export function savePaymentAccount(
  societyId: string,
  account: Pick<PaymentAccount, 'provider' | 'keyId' | 'keySecret' | 'webhookSecret'>,
  session: ClientSession,
): Promise<PaymentAccount> {
  return PaymentAccountModel.findOneAndReplace(
    { societyId },
    { ...account, societyId, isActive: true },
    { upsert: true, returnDocument: 'after', session },
  )
    .lean<PaymentAccount>()
    .orFail()
    .exec();
}

export function setAccountActive(
  societyId: string,
  isActive: boolean,
  session: ClientSession,
): Promise<PaymentAccount | null> {
  return PaymentAccountModel.findOneAndUpdate(
    { societyId },
    { $set: { isActive } },
    { returnDocument: 'after', session },
  )
    .lean<PaymentAccount>()
    .exec();
}
