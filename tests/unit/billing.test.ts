import { createRazorpayProvider } from '../../src/integrations/payments/razorpay';
import { toFinancialYear } from '../../src/utils/dates';
import { formatPaise, toRupees } from '../../src/utils/money';
import { createSignedPath, isSignedPath } from '../../src/utils/signedPath';

const provider = createRazorpayProvider({ keyId: 'rzp_test_1', keySecret: 'secret' });
const respond = (body: unknown, status = 200) =>
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body, { status }));

describe('Razorpay provider', () => {
  it('creates a link without sending personal details', async () => {
    const fetchMock = respond({ id: 'plink_1', short_url: 'https://rzp.io/i/1' });
    const link = await provider.createLink({
      paymentId: 'p1',
      amountPaise: 12_345,
      description: 'Bill 1',
      expiresAt: new Date(1_800_000_000_500),
    });
    expect(link).toEqual({ linkId: 'plink_1', url: 'https://rzp.io/i/1' });
    const [url, init] = fetchMock.mock.lastCall ?? [];
    expect(url).toBe('https://api.razorpay.com/v1/payment_links');
    expect(new Headers(init?.headers).get('Authorization')).toBe(
      `Basic ${Buffer.from('rzp_test_1:secret').toString('base64')}`,
    );
    expect(JSON.parse(init?.body as string)).toEqual({
      amount: 12_345,
      currency: 'INR',
      description: 'Bill 1',
      reference_id: 'p1',
      expire_by: 1_800_000_000,
      notify: { sms: false, email: false },
      reminder_enable: false,
    });
  });

  it.each([
    [{ status: 'created', amount_paid: 0, payments: null }, { status: 'OPEN' }],
    [{ status: 'expired', amount_paid: 0 }, { status: 'ENDED' }],
    [{ status: 'cancelled', amount_paid: 0, payments: [] }, { status: 'ENDED' }],
    [
      {
        status: 'paid',
        amount_paid: 500,
        payments: [
          { payment_id: 'pay_1', status: 'failed' },
          { payment_id: 'pay_2', status: 'captured' },
        ],
      },
      { status: 'PAID', providerPaymentId: 'pay_2', amountPaise: 500 },
    ],
  ])('reads %j', async (body, expected) => {
    respond(body);
    await expect(provider.getLink('plink_1')).resolves.toEqual(expected);
  });

  it('treats errors as failures, never as an unpaid link', async () => {
    respond({ error: {} }, 500);
    await expect(provider.getLink('plink_1')).rejects.toThrow('HTTP 500');
    respond({ status: 'paid', amount_paid: 500, payments: [] });
    await expect(provider.getLink('plink_1')).rejects.toThrow('without its payment');
    respond({ status: 'something new', amount_paid: 0 });
    await expect(provider.getLink('plink_1')).rejects.toThrow();
  });

  it('accepts that a finished link cannot be cancelled', async () => {
    respond({}, 400);
    await expect(provider.cancelLink('plink_1')).resolves.toBeUndefined();
    respond({}, 503);
    await expect(provider.cancelLink('plink_1')).rejects.toThrow('HTTP 503');
  });
});

it.each([
  ['2026-04-01', '2026-27'],
  ['2027-03-31', '2026-27'],
  ['2027-04-01', '2027-28'],
  ['2099-12-31', '2099-00'],
])('%s is in the financial year %s', (day, year) => {
  expect(toFinancialYear(day)).toBe(year);
});

it('formats paise in the Indian way', () => {
  expect(formatPaise(12_345_678)).toBe('₹1,23,456.78');
  expect(toRupees(5)).toBe('0.05');
});

it('accepts a signed path only unchanged and in time', () => {
  const [path = '', query = ''] = createSignedPath('/a', 1000).split('?');
  const { expires = '', signature = '' } = Object.fromEntries(new URLSearchParams(query));
  expect(isSignedPath(path, { expires, signature })).toBe(true);
  expect(isSignedPath('/b', { expires, signature })).toBe(false);
  expect(isSignedPath(path, { expires: `${expires}0`, signature })).toBe(false);
  const old = new URLSearchParams(createSignedPath('/a', -1).split('?')[1]);
  const expired = { expires: old.get('expires') ?? '', signature: old.get('signature') ?? '' };
  expect(isSignedPath('/a', expired)).toBe(false);
});
