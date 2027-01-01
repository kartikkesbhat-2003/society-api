import { isProduction } from '../../config/env';
import { createRazorpayProvider, type RazorpayKeys } from './razorpay';
import { testPaymentProvider } from './test';
import type { PaymentProvider } from './types';

export type ProviderConfig = ({ provider: 'RAZORPAY' } & RazorpayKeys) | { provider: 'TEST' };

export const isTestProviderAllowed = !isProduction;

export function createPaymentProvider(config: ProviderConfig): PaymentProvider {
  if (config.provider === 'RAZORPAY') return createRazorpayProvider(config);
  if (!isTestProviderAllowed) throw new Error('Test payments are not allowed in production');
  return testPaymentProvider;
}
