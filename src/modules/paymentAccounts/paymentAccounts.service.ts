import { API_PREFIX } from '../../config/constants';
import {
  createPaymentProvider,
  isTestProviderAllowed,
  type ProviderConfig,
} from '../../integrations/payments';
import type { PaymentProvider } from '../../integrations/payments/types';
import { AppError, conflict, notFound } from '../../utils/AppError';
import { decrypt, encrypt } from '../../utils/crypto';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import type { MembershipContext } from '../memberships/memberships.types';
import { findOpenLinkId } from '../payments/payments.repository';
import * as accountsRepository from './paymentAccounts.repository';
import type { PaymentAccount } from './paymentAccounts.types';
import type {
  PaymentAccountView,
  SaveAccountBody,
  UpdateAccountBody,
} from './paymentAccounts.validation';

export const providerFailed = () =>
  new AppError(502, 'PAYMENT_PROVIDER_FAILED', 'The payment service did not answer. Try again.');

function toConfig({ provider, keyId, keySecret }: PaymentAccount): ProviderConfig {
  if (provider === 'TEST') return { provider };
  if (!keyId || !keySecret) throw new Error('The payment account has no keys');
  return { provider, keyId, keySecret: decrypt(keySecret) };
}

export const getProvider = (account: PaymentAccount): PaymentProvider =>
  createPaymentProvider(toConfig(account));

const toView = (societyId: string, account: PaymentAccount | null): PaymentAccountView => ({
  account: account && {
    provider: account.provider,
    keyId: account.keyId ?? null,
    isLive: account.keyId?.startsWith('rzp_live_') ?? false,
    isActive: account.isActive,
  },
  webhookPath: `${API_PREFIX}/webhooks/payments/${societyId}`,
  isTestAllowed: isTestProviderAllowed,
});

export async function getAccount({ societyId }: MembershipContext): Promise<PaymentAccountView> {
  return toView(societyId, await accountsRepository.findPaymentAccount(societyId));
}

/** A payment in progress must stay readable, or money could arrive without being noticed. */
async function checkOpenPayments(societyId: string, provider: PaymentProvider): Promise<void> {
  const linkId = await findOpenLinkId(societyId);
  if (!linkId) return;
  try {
    await provider.getLink(linkId);
  } catch {
    throw conflict(
      'PAYMENTS_IN_PROGRESS',
      'A resident is paying through the old account. Turn online payment off and try again in 30 minutes.',
    );
  }
}

export async function saveAccount(
  { societyId, userId }: MembershipContext,
  body: SaveAccountBody,
  meta: RequestMeta,
): Promise<PaymentAccountView> {
  if (body.provider === 'TEST' && !isTestProviderAllowed) {
    throw new AppError(400, 'TEST_NOT_ALLOWED', 'Test payments are not available.');
  }
  const provider = createPaymentProvider(body);
  const isValid = await provider.checkKeys().catch(() => {
    throw providerFailed();
  });
  if (!isValid) {
    throw new AppError(400, 'KEYS_REJECTED', 'Razorpay did not accept these keys.');
  }
  await checkOpenPayments(societyId, provider);

  const account = await transact(async (session) => {
    const saved = await accountsRepository.savePaymentAccount(
      societyId,
      body.provider === 'TEST'
        ? { provider: body.provider }
        : {
            provider: body.provider,
            keyId: body.keyId,
            keySecret: encrypt(body.keySecret),
            webhookSecret: encrypt(body.webhookSecret),
          },
      session,
    );
    await recordAudit(
      {
        action: 'payment_account.updated',
        actorUserId: userId,
        societyId,
        entityType: 'paymentAccount',
        entityId: saved._id.toString(),
        changes: { provider: saved.provider, ...(saved.keyId && { keyId: saved.keyId }) },
        meta,
      },
      session,
    );
    return saved;
  });
  return toView(societyId, account);
}

export async function updateAccount(
  { societyId, userId }: MembershipContext,
  { isActive }: UpdateAccountBody,
  meta: RequestMeta,
): Promise<PaymentAccountView> {
  const account = await transact(async (session) => {
    const updated = await accountsRepository.setAccountActive(societyId, isActive, session);
    if (!updated) throw notFound('Set up online payment first.');
    await recordAudit(
      {
        action: 'payment_account.status_changed',
        actorUserId: userId,
        societyId,
        entityType: 'paymentAccount',
        entityId: updated._id.toString(),
        changes: { isActive },
        meta,
      },
      session,
    );
    return updated;
  });
  return toView(societyId, account);
}
