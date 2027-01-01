import request from 'supertest';
import { testPaymentProvider } from '../../src/integrations/payments/test';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { NotificationModel } from '../../src/modules/notifications/notifications.model';
import { PaymentAccountModel } from '../../src/modules/paymentAccounts/paymentAccounts.model';
import type { PaymentAccountView } from '../../src/modules/paymentAccounts/paymentAccounts.validation';
import { PaymentModel, WebhookEventModel } from '../../src/modules/payments/payments.model';
import { checkOpenPayments } from '../../src/modules/payments/payments.service';
import type { PaymentView } from '../../src/modules/payments/payments.validation';
import type { ReceiptView } from '../../src/modules/receipts/receipts.validation';
import { encrypt, hmac } from '../../src/utils/crypto';
import {
  cash,
  createBilledWorld,
  getBill,
  MAINTENANCE,
  payOffline,
  type BilledWorld,
} from '../helpers/billing';
import { app, errorCode, useDatabase } from '../helpers/integration';
import {
  call,
  callOnce,
  createPerson,
  createWorld,
  dataOf,
  join,
  type Person,
} from '../helpers/world';

useDatabase();

const WEBHOOK_SECRET = 'webhook-secret-0123';

/** A billed society that accepts online payment through the test provider. */
async function createPayingWorld() {
  const world = await createBilledWorld();
  await call(world.admin, 'put', '/payment-account', { provider: 'TEST' }).expect(200);
  return world;
}

const startResponse = (person: Person, billId: string) =>
  call(person, 'post', `/bills/${billId}/payments`);
const start = async ({ owner, billId }: BilledWorld) =>
  dataOf<PaymentView>(await startResponse(owner, billId).expect(201));
const refresh = async (person: Person, id: string) =>
  dataOf<PaymentView>(await call(person, 'post', `/payments/${id}/refresh`).expect(200));
const payOnPage = ({ payUrl }: PaymentView) =>
  request(app)
    .post(`${payUrl ?? ''}/pay`)
    .expect(303);

function sendEvent(
  { societyId }: BilledWorld,
  body: object,
  { eventId = 'evt_1', secret = WEBHOOK_SECRET } = {},
) {
  const text = JSON.stringify(body);
  return request(app)
    .post(`/api/v1/webhooks/payments/${societyId}`)
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', hmac(text, secret))
    .set('X-Razorpay-Event-Id', eventId)
    .send(text);
}

async function toPaidEvent({ id }: PaymentView, event = 'payment_link.paid') {
  const payment = await PaymentModel.findById(id).orFail();
  return { event, payload: { payment_link: { entity: { id: payment.link?.id } } } };
}

const allowWebhook = () =>
  PaymentAccountModel.updateMany({}, { $set: { webhookSecret: encrypt(WEBHOOK_SECRET) } });

describe('payment account', () => {
  const keys = {
    provider: 'RAZORPAY',
    keyId: 'rzp_test_abcdefgh12',
    keySecret: 'very-secret-key',
    webhookSecret: WEBHOOK_SECRET,
  };
  const answer = (status: number) =>
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status }));

  it('saves checked keys encrypted and never returns them', async () => {
    const { admin, societyId } = await createWorld();
    answer(200);
    const response = await call(admin, 'put', '/payment-account', keys).expect(200);
    expect(dataOf<PaymentAccountView>(response)).toEqual({
      account: { provider: 'RAZORPAY', keyId: keys.keyId, isLive: false, isActive: true },
      webhookPath: `/api/v1/webhooks/payments/${societyId}`,
      isTestAllowed: true,
    });
    const stored = JSON.stringify([
      await PaymentAccountModel.find().lean(),
      await AuditLogModel.find().lean(),
    ]);
    for (const text of [JSON.stringify(response.body), stored]) {
      expect(text).not.toContain(keys.keySecret);
      expect(text).not.toContain(WEBHOOK_SECRET);
    }
  });

  it('refuses keys that Razorpay does not accept', async () => {
    const { admin } = await createWorld();
    answer(401);
    expect(errorCode(await call(admin, 'put', '/payment-account', keys))).toBe('KEYS_REJECTED');
    answer(500);
    const failed = await call(admin, 'put', '/payment-account', keys);
    expect(errorCode(failed)).toBe('PAYMENT_PROVIDER_FAILED');
    expect(await PaymentAccountModel.countDocuments()).toBe(0);
  });

  it('is not replaced while a payment could be lost', async () => {
    const world = await createPayingWorld();
    await start(world);
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}, { status: 400 }));
    const response = await call(world.admin, 'put', '/payment-account', keys);
    expect(errorCode(response)).toBe('PAYMENTS_IN_PROGRESS');
  });

  it('can be turned off, and is only for admins', async () => {
    const { admin, owner, billId } = await createPayingWorld();
    expect((await getBill(owner, billId)).canPayOnline).toBe(true);
    await call(admin, 'patch', '/payment-account', { isActive: false }).expect(200);
    expect((await getBill(owner, billId)).canPayOnline).toBe(false);
    expect(errorCode(await startResponse(owner, billId))).toBe('ONLINE_PAYMENT_OFF');
    await call(owner, 'get', '/payment-account').expect(403);
  });
});

describe('online payment', () => {
  it('pays the balance once and gives a receipt', async () => {
    const world = await createPayingWorld();
    const { owner, family, billId } = world;
    const payment = await start(world);
    expect(payment).toMatchObject({ amountPaise: MAINTENANCE, status: 'CREATED', mode: 'ONLINE' });
    await request(app)
      .get(payment.payUrl ?? '')
      .expect(200)
      .expect(/2,500\.50/);
    expect((await refresh(owner, payment.id)).status).toBe('CREATED');

    await payOnPage(payment);
    const results = await Promise.all([1, 2, 3].map(() => refresh(family, payment.id)));
    expect(results.map(({ status }) => status)).toEqual(['CAPTURED', 'CAPTURED', 'CAPTURED']);
    expect(await getBill(owner, billId)).toMatchObject({
      status: 'PAID',
      paidPaise: MAINTENANCE,
      balancePaise: 0,
      canPayOnline: false,
    });
    expect(await AuditLogModel.countDocuments({ action: 'payment.captured' })).toBe(1);
    expect(await NotificationModel.countDocuments({ type: 'PAYMENT_RECEIVED' })).toBe(2);
    expect(errorCode(await startResponse(owner, billId))).toBe('BILL_NOT_PAYABLE');
  });

  it('gives the whole flat the same open payment', async () => {
    const world = await createPayingWorld();
    const first = await start(world);
    const second = dataOf<PaymentView>(await startResponse(world.family, world.billId).expect(201));
    expect(second.id).toBe(first.id);
    expect(second.payUrl).toBe(first.payUrl);
  });

  it('never opens two payments for one bill at the same moment', async () => {
    const { owner, family, billId } = await createPayingWorld();
    const responses = await Promise.all(
      [owner, family, owner].map((person) => startResponse(person, billId)),
    );
    const failed = responses.filter(({ status }) => status !== 201);
    expect(failed.length).toBeLessThan(3);
    expect(failed.every((response) => errorCode(response) === 'PAYMENT_STARTING')).toBe(true);
    expect(await PaymentModel.countDocuments()).toBe(1);
  });

  it('allows another try after a cancelled payment', async () => {
    const world = await createPayingWorld();
    const first = await start(world);
    await request(app)
      .post(`${first.payUrl ?? ''}/cancel`)
      .expect(303);
    expect((await refresh(world.owner, first.id)).status).toBe('FAILED');
    expect((await start(world)).id).not.toBe(first.id);
    expect((await getBill(world.owner, world.billId)).payments).toHaveLength(1);
  });

  it('replaces the open payment when the balance changes', async () => {
    const world = await createPayingWorld();
    const first = await start(world);
    await payOffline(world, cash({ amountPaise: 50 }));
    expect((await refresh(world.owner, first.id)).status).toBe('FAILED');
    expect((await start(world)).amountPaise).toBe(MAINTENANCE - 50);
  });

  it('reports a failing payment service and can be tried again', async () => {
    const world = await createPayingWorld();
    const createLink = jest.spyOn(testPaymentProvider, 'createLink');
    createLink.mockRejectedValueOnce(new Error('down'));
    const response = await startResponse(world.owner, world.billId);
    expect(response.status).toBe(502);
    expect(errorCode(response)).toBe('PAYMENT_PROVIDER_FAILED');
    await start(world);
  });

  it('is closed to other flats, societies and roles', async () => {
    const world = await createPayingWorld();
    const { societyId, otherFlatId, billId, guard, admin } = world;
    const neighbour = await join(await createPerson(), societyId, 'RESIDENT', {
      flatId: otherFlatId,
      residentType: 'OWNER',
    });
    const payment = await start(world);
    await startResponse(neighbour, billId).expect(404);
    await call(neighbour, 'get', `/payments/${payment.id}`).expect(404);
    await call(neighbour, 'post', `/payments/${payment.id}/refresh`).expect(404);
    expect(dataOf(await call(neighbour, 'get', '/payments'))).toEqual([]);
    await startResponse(guard, billId).expect(403);
    await startResponse(admin, billId).expect(403);
    await call((await createWorld()).admin, 'get', `/payments/${payment.id}`).expect(404);
  });
});

describe('webhook', () => {
  it('records a payment once, however often the event is sent', async () => {
    const world = await createPayingWorld();
    await allowWebhook();
    const payment = await start(world);
    await payOnPage(payment);
    const event = await toPaidEvent(payment);
    await Promise.all([1, 2, 3].map(() => sendEvent(world, event).expect(200)));
    await sendEvent(world, event, { eventId: 'evt_2' }).expect(200);
    expect(await getBill(world.owner, world.billId)).toMatchObject({
      status: 'PAID',
      paidPaise: MAINTENANCE,
    });
    expect(await AuditLogModel.countDocuments({ action: 'payment.captured' })).toBe(1);
    expect(await WebhookEventModel.countDocuments()).toBe(2);
  });

  it('refuses a wrong signature and an unknown society', async () => {
    const world = await createPayingWorld();
    await allowWebhook();
    const payment = await start(world);
    await payOnPage(payment);
    const event = await toPaidEvent(payment);
    const forged = await sendEvent(world, event, { secret: 'something else' });
    expect(errorCode(forged)).toBe('INVALID_SIGNATURE');
    const other = await createWorld();
    await sendEvent({ ...world, societyId: other.societyId }, event).expect(404);
    expect((await getBill(world.owner, world.billId)).status).toBe('UNPAID');
  });

  it('does not believe an event that the payment service does not confirm', async () => {
    const world = await createPayingWorld();
    await allowWebhook();
    const event = await toPaidEvent(await start(world));
    await sendEvent(world, event).expect(503);
    expect((await getBill(world.owner, world.billId)).status).toBe('UNPAID');
    expect(await WebhookEventModel.countDocuments()).toBe(0);
  });

  it('accepts events about payments that are not from this app', async () => {
    const world = await createPayingWorld();
    await allowWebhook();
    const entity = { id: 'plink_unknown' };
    const event = { event: 'payment_link.paid', payload: { payment_link: { entity } } };
    await sendEvent(world, event).expect(200);
    await sendEvent(world, { event: 'order.paid', payload: {} }, { eventId: 'evt_3' }).expect(200);
  });
});

describe('payments that need review', () => {
  /** The resident pays online after the admin has already recorded the full amount in cash. */
  async function createLatePayment() {
    const world = await createPayingWorld();
    const payment = await start(world);
    jest.spyOn(testPaymentProvider, 'cancelLink').mockRejectedValueOnce(new Error('down'));
    const recorded = await payOffline(world);
    await payOnPage(payment);
    await refresh(world.owner, payment.id);
    return { ...world, payment, recorded };
  }

  it('puts late money before the admin instead of overpaying the bill', async () => {
    const { admin, owner, payment, billId } = await createLatePayment();
    const review = dataOf<PaymentView[]>(await call(admin, 'get', '/payments?status=NEEDS_REVIEW'));
    expect(review).toMatchObject([
      { id: payment.id, reviewReason: 'BILL_CLOSED', receiptId: null, amountPaise: MAINTENANCE },
    ]);
    expect((await getBill(owner, billId)).paidPaise).toBe(MAINTENANCE);
    expect(await NotificationModel.countDocuments({ type: 'PAYMENT_REVIEW' })).toBe(1);
  });

  it('closes it after a refund, or applies it once there is something to pay', async () => {
    const { admin, owner, payment, recorded, billId } = await createLatePayment();
    const resolve = (action: string) =>
      call(admin, 'post', `/payments/${payment.id}/resolve`, { action, note: 'Checked' });
    expect(errorCode(await resolve('APPLY'))).toBe('BILL_NOT_PAYABLE');
    const reason = { reason: 'Entered by mistake' };
    await call(admin, 'post', `/payments/${recorded.id}/reverse`, reason).expect(200);
    expect(dataOf(await resolve('APPLY').expect(200))).toMatchObject({
      status: 'CAPTURED',
      reviewReason: null,
    });
    expect((await getBill(owner, billId)).status).toBe('PAID');
    expect(errorCode(await resolve('CLOSE'))).toBe('PAYMENT_NOT_IN_REVIEW');
    await call(owner, 'post', `/payments/${payment.id}/resolve`).expect(403);
  });

  it('does not add an unexpected amount to the bill', async () => {
    const world = await createPayingWorld();
    const { id } = await start(world);
    jest.spyOn(testPaymentProvider, 'getLink').mockResolvedValueOnce({
      status: 'PAID',
      providerPaymentId: 'pay_1',
      amountPaise: 77,
    });
    await refresh(world.owner, id);
    const payment = dataOf(await call(world.admin, 'get', `/payments/${id}`));
    expect(payment).toMatchObject({ reviewReason: 'AMOUNT_MISMATCH', amountPaise: 77 });
    expect((await getBill(world.owner, world.billId)).paidPaise).toBe(0);
  });
});

describe('background check', () => {
  const makeDue = (id: string, createdAt = new Date()) =>
    PaymentModel.collection
      .updateOne({ status: 'CREATED' }, { $set: { nextCheckAt: new Date(0), createdAt } })
      .then(() => PaymentModel.findById(id).orFail());

  it('finds a payment whose webhook never came', async () => {
    const world = await createPayingWorld();
    const payment = await start(world);
    await makeDue(payment.id);
    await checkOpenPayments();
    expect(
      (await PaymentModel.findById(payment.id).orFail()).nextCheckAt?.getTime(),
    ).toBeGreaterThan(Date.now());
    await payOnPage(payment);
    await makeDue(payment.id);
    await checkOpenPayments();
    expect((await getBill(world.owner, world.billId)).status).toBe('PAID');
  });

  it('asks an admin after a day without an answer, and still accepts a late one', async () => {
    const world = await createPayingWorld();
    const payment = await start(world);
    await makeDue(payment.id, new Date(Date.now() - 25 * 60 * 60 * 1000));
    jest.spyOn(testPaymentProvider, 'getLink').mockRejectedValueOnce(new Error('down'));
    await checkOpenPayments();
    const stuck = await PaymentModel.findById(payment.id).orFail();
    expect(stuck).toMatchObject({ status: 'NEEDS_REVIEW', reviewReason: 'UNCONFIRMED' });
    await payOnPage(payment);
    expect(await refresh(world.admin, payment.id)).toMatchObject({
      status: 'CAPTURED',
      reviewReason: null,
    });
  });
});

describe('offline payment', () => {
  it('records part payments and refuses more than the balance', async () => {
    const world = await createBilledWorld();
    const { admin, owner, billId } = world;
    const note = 'Paid at the office';
    await payOffline(world, cash({ amountPaise: 50, note }));
    const bill = await getBill(owner, billId);
    expect(bill).toMatchObject({ status: 'PARTIALLY_PAID', balancePaise: MAINTENANCE - 50 });
    expect(bill.payments[0]?.note).toBeNull();
    expect((await getBill(admin, billId)).payments[0]?.note).toBe(note);
    const path = `/bills/${billId}/offline-payments`;
    expect(errorCode(await callOnce(admin, path, cash()))).toBe('BILL_NOT_PAYABLE');
    const future = await callOnce(admin, path, cash({ receivedOn: '2099-01-01' }));
    expect(errorCode(future)).toBe('DATE_IN_FUTURE');
    await callOnce(admin, path, cash({ mode: 'CHEQUE' })).expect(400);
    await call(admin, 'post', path, cash()).expect(400);
    await callOnce(owner, path, cash()).expect(403);
  });

  it('records a repeated request once', async () => {
    const { admin, owner, billId } = await createBilledWorld();
    const send = () =>
      callOnce(admin, `/bills/${billId}/offline-payments`, cash({ amountPaise: 50 }), 'same-key-1');
    const responses = await Promise.all([send(), send(), send()]);
    expect(responses.map(({ status }) => status)).toEqual([201, 201, 201]);
    const ids = responses.map((response) => dataOf<PaymentView>(response).id);
    expect(new Set(ids).size).toBe(1);
    const changed = await callOnce(
      admin,
      `/bills/${billId}/offline-payments`,
      cash({ amountPaise: 60 }),
      'same-key-1',
    );
    expect(errorCode(changed)).toBe('KEY_REUSED');
    expect((await getBill(owner, billId)).paidPaise).toBe(50);
    expect(await NotificationModel.countDocuments({ type: 'PAYMENT_RECEIVED' })).toBe(2);
  });

  it('never lets simultaneous payments exceed the bill', async () => {
    const { admin, owner, billId } = await createBilledWorld();
    const path = `/bills/${billId}/offline-payments`;
    const responses = await Promise.all([1, 2, 3].map(() => callOnce(admin, path, cash())));
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
    expect((await getBill(owner, billId)).balancePaise).toBe(0);
  });

  it('takes a bounced cheque off the bill and cancels its receipt', async () => {
    const world = await createBilledWorld();
    const { admin, owner, billId } = world;
    const { id } = await payOffline(world, cash({ mode: 'CHEQUE', reference: '000123' }));
    const reverse = () =>
      call(admin, 'post', `/payments/${id}/reverse`, { reason: 'Cheque bounced' }).expect(200);
    await reverse();
    await reverse();
    expect(await getBill(owner, billId)).toMatchObject({ status: 'UNPAID', paidPaise: 0 });
    const receipt = dataOf<ReceiptView>(await call(owner, 'get', `/receipts/${id}`));
    expect(receipt.isCancelled).toBe(true);
  });
});

describe('receipts', () => {
  it('are numbered without gaps and open as a PDF through a signed link', async () => {
    const world = await createBilledWorld();
    const { admin, owner, billId } = world;
    const first = await payOffline(world, cash({ amountPaise: 50 }));
    await callOnce(admin, `/bills/${billId}/offline-payments`, cash()).expect(409);
    const second = await payOffline(world, cash({ amountPaise: 60 }));
    const get = async (person: Person, id: string) =>
      dataOf<ReceiptView>(await call(person, 'get', `/receipts/${id}`).expect(200));
    expect((await get(owner, first.id)).number).toMatch(/^RCPT\/20\d\d-\d\d\/00001$/);
    const receipt = await get(admin, second.receiptId ?? '');
    expect(receipt.number).toMatch(/00002$/);

    const pdf = await request(app).get(receipt.pdfUrl).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await request(app).get(receipt.pdfUrl.replace(second.id, first.id)).expect(404);
    await call((await createWorld()).admin, 'get', `/receipts/${first.id}`).expect(404);
  });
});
