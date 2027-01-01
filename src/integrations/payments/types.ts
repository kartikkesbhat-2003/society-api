export interface NewPaymentLink {
  paymentId: string;
  amountPaise: number;
  description: string;
  expiresAt: Date;
}

export interface PaymentLink {
  linkId: string;
  /** May be relative to the API. */
  url: string;
}

export type PaymentLinkState =
  /** It can still be paid. */
  | { status: 'OPEN' }
  /** Expired or cancelled without a payment. */
  | { status: 'ENDED' }
  | { status: 'PAID'; providerPaymentId: string; amountPaise: number };

/** One society's account with a payment company. */
export interface PaymentProvider {
  /** Whether the company accepts the keys. */
  checkKeys(): Promise<boolean>;
  createLink(input: NewPaymentLink): Promise<PaymentLink>;
  getLink(linkId: string): Promise<PaymentLinkState>;
  /** Succeeds when the link has already ended. */
  cancelLink(linkId: string): Promise<void>;
}
