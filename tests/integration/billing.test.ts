import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { BillModel } from '../../src/modules/bills/bills.model';
import type { BillView } from '../../src/modules/bills/bills.validation';
import type {
  BillingRunView,
  RunPreview,
} from '../../src/modules/billingRuns/billingRuns.validation';
import { FlatModel } from '../../src/modules/flats/flats.model';
import { NotificationModel } from '../../src/modules/notifications/notifications.model';
import type { CollectionReport, DefaulterView } from '../../src/modules/reports/reports.validation';
import {
  addCharge,
  cash,
  createBilledWorld,
  DUE_DATE,
  getBill,
  MAINTENANCE,
  payOffline,
  PERIOD,
} from '../helpers/billing';
import { errorCode, useDatabase } from '../helpers/integration';
import { call, createGateWorld, createWorld, dataOf } from '../helpers/world';

useDatabase();

describe('charges', () => {
  it('lets admins add, edit and disable them, with unique names', async () => {
    const { admin, owner } = await createGateWorld();
    const charge = await addCharge(admin);
    const again = await call(admin, 'post', '/charge-heads', { ...charge, name: 'MAINTENANCE' });
    expect(errorCode(again)).toBe('CHARGE_EXISTS');
    await call(admin, 'patch', `/charge-heads/${charge.id}`, { isActive: false }).expect(200);
    expect(dataOf(await call(admin, 'get', '/charge-heads'))).toEqual([
      { ...charge, isActive: false },
    ]);
    await call(owner, 'get', '/charge-heads').expect(403);
  });

  it.each([0, -5, 10.5, '100'])('refuses the amount %p', async (amountPaise) => {
    const { admin } = await createWorld();
    const body = { name: 'Water', method: 'FIXED', amountPaise };
    await call(admin, 'post', '/charge-heads', body).expect(400);
  });

  it('cannot be changed from another society', async () => {
    const charge = await addCharge((await createWorld()).admin);
    const other = await createWorld();
    await call(other.admin, 'patch', `/charge-heads/${charge.id}`, { name: 'Mine' }).expect(404);
    const body = { period: PERIOD, dueDate: DUE_DATE, chargeHeadIds: [charge.id] };
    await call(other.admin, 'post', '/billing-runs/preview', body).expect(404);
  });
});

describe('issuing bills', () => {
  it('previews fixed and per-area charges, then issues exactly that', async () => {
    const { admin, flatId, otherFlatId, owner } = await createGateWorld();
    const fixed = await addCharge(admin);
    const area = await addCharge(admin, { name: 'Sinking', method: 'PER_SQFT', amountPaise: 33 });
    const body = { period: PERIOD, dueDate: DUE_DATE, chargeHeadIds: [fixed.id, area.id] };

    const before = dataOf<RunPreview>(
      await call(admin, 'post', '/billing-runs/preview', body).expect(200),
    );
    expect(before.flatsWithoutArea.map(({ number }) => number)).toEqual(['101', '102']);
    const refused = await call(admin, 'post', '/billing-runs', {
      ...body,
      expectedTotalPaise: before.totalPaise,
    });
    expect(errorCode(refused)).toBe('FLATS_WITHOUT_AREA');

    await FlatModel.updateOne({ _id: flatId }, { $set: { areaSqft: 1000.5 } });
    await FlatModel.updateOne({ _id: otherFlatId }, { $set: { areaSqft: 900 } });
    const preview = dataOf<RunPreview>(
      await call(admin, 'post', '/billing-runs/preview', body).expect(200),
    );
    // 1000.5 × 33 = 33016.5, rounded to 33017.
    expect(preview).toEqual({
      billCount: 2,
      totalPaise: 2 * MAINTENANCE + 33_017 + 29_700,
      charges: [
        { name: 'Maintenance', totalPaise: 2 * MAINTENANCE },
        { name: 'Sinking', totalPaise: 33_017 + 29_700 },
      ],
      flatsWithoutArea: [],
      isAlreadyIssued: false,
    });
    const run = dataOf<BillingRunView>(
      await call(admin, 'post', '/billing-runs', {
        ...body,
        expectedTotalPaise: preview.totalPaise,
      }).expect(201),
    );
    expect(run).toMatchObject({ billCount: 2, totalPaise: preview.totalPaise, paidPaise: 0 });

    const [bill] = dataOf<BillView[]>(await call(owner, 'get', '/bills').expect(200));
    expect(await getBill(owner, bill?.id ?? '')).toMatchObject({
      totalPaise: MAINTENANCE + 33_017,
      balancePaise: MAINTENANCE + 33_017,
      status: 'UNPAID',
      isOverdue: false,
      canPayOnline: false,
      lineItems: [
        { name: 'Maintenance', amountPaise: MAINTENANCE },
        { name: 'Sinking', amountPaise: 33_017 },
      ],
    });
  });

  it('numbers bills in order and tells only the residents of each flat', async () => {
    const { owner, family, admin, billId } = await createBilledWorld();
    const bills = dataOf<BillView[]>(await call(admin, 'get', '/bills').expect(200));
    expect(bills.map(({ number }) => number.replace(/20\d\d-\d\d/, 'Y'))).toEqual([
      'BILL/Y/00002',
      'BILL/Y/00001',
    ]);
    const sent = await NotificationModel.find({ type: 'BILL_ISSUED' }).lean();
    expect(sent.map(({ userId }) => userId.toString()).sort()).toEqual(
      [owner.userId, family.userId].sort(),
    );
    expect(sent.every(({ entityId }) => entityId.toString() === billId)).toBe(true);
  });

  it('issues a month only once, even when the button is pressed twice', async () => {
    const { admin } = await createGateWorld();
    const charge = await addCharge(admin);
    const body = {
      period: PERIOD,
      dueDate: DUE_DATE,
      chargeHeadIds: [charge.id],
      expectedTotalPaise: 2 * MAINTENANCE,
    };
    const responses = await Promise.all(
      [1, 2, 3].map(() => call(admin, 'post', '/billing-runs', body)),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
    expect(await BillModel.countDocuments()).toBe(2);
  });

  it('refuses a total that has changed since the preview', async () => {
    const { admin, runBody } = await createBilledWorld();
    const body = { ...runBody, period: '2027-02', expectedTotalPaise: MAINTENANCE };
    expect(errorCode(await call(admin, 'post', '/billing-runs', body))).toBe('PREVIEW_CHANGED');
    const late = { ...runBody, period: '2027-02', dueDate: '2020-01-01' };
    expect(errorCode(await call(admin, 'post', '/billing-runs', late))).toBe('DUE_DATE_PASSED');
  });

  it('keeps issued bills when a charge changes', async () => {
    const { admin, owner, charge, billId } = await createBilledWorld();
    await call(admin, 'patch', `/charge-heads/${charge.id}`, { amountPaise: 1 }).expect(200);
    expect((await getBill(owner, billId)).totalPaise).toBe(MAINTENANCE);
  });
});

describe('cancelling bills', () => {
  it('cancels a month, which can then be billed again', async () => {
    const { admin, owner, run, runBody, billId } = await createBilledWorld();
    const cancel = () =>
      call(admin, 'post', `/billing-runs/${run.id}/void`, { reason: 'Wrong amount' }).expect(200);
    expect(dataOf(await cancel())).toMatchObject({ status: 'VOID', billCount: 0 });
    await cancel();
    expect(await AuditLogModel.countDocuments({ action: 'billing_run.voided' })).toBe(1);
    expect(await getBill(owner, billId)).toMatchObject({
      status: 'VOID',
      balancePaise: 0,
      voidReason: 'Wrong amount',
    });
    await call(admin, 'post', '/billing-runs', runBody).expect(201);
  });

  it('does not cancel a month or bill that has payments', async () => {
    const world = await createBilledWorld();
    const { admin, run, billId } = world;
    await payOffline(world, cash({ amountPaise: 100 }));
    const reason = { reason: 'Wrong amount' };
    const month = await call(admin, 'post', `/billing-runs/${run.id}/void`, reason);
    expect(errorCode(month)).toBe('RUN_HAS_PAYMENTS');
    expect(dataOf<BillingRunView[]>(await call(admin, 'get', '/billing-runs'))[0]?.status).toBe(
      'ISSUED',
    );
    const single = await call(admin, 'post', `/bills/${billId}/void`, reason);
    expect(errorCode(single)).toBe('BILL_NOT_VOIDABLE');
  });

  it('cancels one bill and tells the flat why', async () => {
    const { admin, billId } = await createBilledWorld();
    await call(admin, 'post', `/bills/${billId}/void`, { reason: 'Flat was empty' }).expect(200);
    expect(await NotificationModel.countDocuments({ type: 'BILL_VOIDED' })).toBe(2);
  });
});

describe('reading bills', () => {
  it('shows residents only their own flat, whatever they ask for', async () => {
    const { owner, admin, otherFlatId, billId } = await createBilledWorld();
    const mine = dataOf<BillView[]>(await call(owner, 'get', `/bills?flatId=${otherFlatId}`));
    expect(mine.map(({ id }) => id)).toEqual([billId]);
    const [other] = dataOf<BillView[]>(await call(admin, 'get', `/bills?flatId=${otherFlatId}`));
    await call(owner, 'get', `/bills/${other?.id ?? ''}`).expect(404);
  });

  it('is closed to guards and other societies', async () => {
    const { guard, billId } = await createBilledWorld();
    await call(guard, 'get', '/bills').expect(403);
    const other = await createWorld();
    await call(other.admin, 'get', `/bills/${billId}`).expect(404);
    await call(other.admin, 'post', `/bills/${billId}/void`, { reason: 'Mine now' }).expect(404);
    expect(dataOf(await call(other.admin, 'get', '/bills'))).toEqual([]);
  });

  it('filters by status, month, overdue and text', async () => {
    const { admin, billId } = await createBilledWorld();
    await BillModel.updateOne({ _id: billId }, { $set: { dueDate: '2026-01-01' } });
    const find = async (query: string) =>
      dataOf<BillView[]>(await call(admin, 'get', `/bills?${query}`).expect(200)).length;
    expect(await find('overdue=true')).toBe(1);
    expect(await find('status=PAID,VOID')).toBe(0);
    expect(await find('status=UNPAID&period=2027-01')).toBe(2);
    expect(await find('period=2026-12')).toBe(0);
    expect(await find('search=102')).toBe(1);
    expect(await find('search=00001')).toBe(1);
    await call(admin, 'get', '/bills?status=OTHER').expect(400);
  });

  it('keeps a flat that has bills', async () => {
    const { admin, otherFlatId } = await createBilledWorld();
    expect(errorCode(await call(admin, 'delete', `/flats/${otherFlatId}`))).toBe('FLAT_HAS_BILLS');
  });
});

describe('billing reports', () => {
  it('sums collections by mode and what is still due', async () => {
    const world = await createBilledWorld();
    const { admin, billId, owner } = world;
    await payOffline(world, cash({ amountPaise: 1_000 }));
    await payOffline(
      world,
      cash({ amountPaise: 500, mode: 'CHEQUE', reference: '=1+1', receivedOn: '2026-11-30' }),
    );
    await BillModel.updateOne({ _id: billId }, { $set: { dueDate: '2026-01-01' } });

    const path = '/reports/collections';
    const december = 'from=2026-12-01&to=2026-12-31';
    const report = dataOf<CollectionReport>(await call(admin, 'get', `${path}?${december}`));
    expect(report).toMatchObject({
      collectedPaise: 1_000,
      paymentCount: 1,
      outstandingPaise: 2 * MAINTENANCE - 1_500,
      overduePaise: MAINTENANCE - 1_500,
    });
    expect(report.byMode).toContainEqual({ mode: 'CASH', count: 1, totalPaise: 1_000 });

    const csv = await call(admin, 'get', `${path}/export?from=2026-11-01&to=2026-12-31`);
    expect(csv.text).toContain(`CHEQUE,'=1+1,5.00`);
    expect(csv.text.trim().split('\r\n')).toHaveLength(3);
    await call(owner, 'get', `${path}?${december}`).expect(403);
    await call(admin, 'get', `${path}?from=2026-12-31&to=2026-12-01`).expect(400);
    await call(admin, 'get', `${path}?from=2024-12-31&to=2026-12-01`).expect(400);
  });

  it('lists flats with overdue bills, without paid or cancelled ones', async () => {
    const world = await createBilledWorld();
    const { admin, billId, flatId, guard } = world;
    await BillModel.updateMany({}, { $set: { dueDate: '2026-01-01' } });
    await payOffline(world, cash({ amountPaise: 50 }));
    const list = async () =>
      dataOf<DefaulterView[]>(await call(admin, 'get', '/reports/defaulters'));
    const [first, second] = await list();
    expect(first?.overduePaise).toBe(MAINTENANCE);
    expect(second).toEqual({
      id: flatId,
      number: '101',
      towerName: 'A',
      overduePaise: MAINTENANCE - 50,
      billCount: 1,
      oldestDueDate: '2026-01-01',
    });
    const csv = await call(admin, 'get', '/reports/defaulters/export').expect(200);
    expect(csv.text).toContain('A,101,2500.00,1,2026-01-01');
    await payOffline({ admin, billId }, cash({ amountPaise: MAINTENANCE - 50 }));
    expect(await list()).toHaveLength(1);
    await call(guard, 'get', '/reports/defaulters').expect(403);
  });
});
