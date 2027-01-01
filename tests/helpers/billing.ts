import type { BillDetailView, BillView } from '../../src/modules/bills/bills.validation';
import type { BillingRunView } from '../../src/modules/billingRuns/billingRuns.validation';
import type { ChargeHeadView } from '../../src/modules/chargeHeads/chargeHeads.validation';
import type { PaymentView } from '../../src/modules/payments/payments.validation';
import { call, callOnce, createGateWorld, dataOf, type Person } from './world';

export const PERIOD = '2027-01';
export const DUE_DATE = '2099-01-10';
export const MAINTENANCE = 250_050;

export const addCharge = async (admin: Person, body: object = {}) =>
  dataOf<ChargeHeadView>(
    await call(admin, 'post', '/charge-heads', {
      name: 'Maintenance',
      method: 'FIXED',
      amountPaise: MAINTENANCE,
      ...body,
    }).expect(201),
  );

/** A society where the first month has been billed to both flats. */
export async function createBilledWorld() {
  const world = await createGateWorld();
  const { admin, owner } = world;
  const charge = await addCharge(admin);
  const runBody = {
    period: PERIOD,
    dueDate: DUE_DATE,
    chargeHeadIds: [charge.id],
    expectedTotalPaise: 2 * MAINTENANCE,
  };
  const run = dataOf<BillingRunView>(
    await call(admin, 'post', '/billing-runs', runBody).expect(201),
  );
  const [bill] = dataOf<BillView[]>(await call(owner, 'get', '/bills').expect(200));
  if (!bill) throw new Error('No bill was issued');
  return { ...world, charge, runBody, run, billId: bill.id };
}
export type BilledWorld = Awaited<ReturnType<typeof createBilledWorld>>;

export const getBill = async (person: Person, id: string) =>
  dataOf<BillDetailView>(await call(person, 'get', `/bills/${id}`).expect(200));

export const cash = (extra: object = {}) => ({
  amountPaise: MAINTENANCE,
  mode: 'CASH',
  receivedOn: '2026-12-31',
  ...extra,
});

export const payOffline = async (
  { admin, billId }: Pick<BilledWorld, 'admin' | 'billId'>,
  body: object = cash(),
) =>
  dataOf<PaymentView>(await callOnce(admin, `/bills/${billId}/offline-payments`, body).expect(201));
