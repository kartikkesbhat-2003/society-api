import request from 'supertest';
import { runIfDue } from '../../src/jobs/runner';
import { DeletionRequestModel } from '../../src/modules/accountDeletion/accountDeletion.model';
import { processDueDeletions } from '../../src/modules/accountDeletion/accountDeletion.service';
import { SessionModel } from '../../src/modules/auth/auth.model';
import { ConsentModel } from '../../src/modules/consents/consents.model';
import { UserModel } from '../../src/modules/users/users.model';
import { app, bearer, errorCode, PHONE, signIn, useDatabase } from '../helpers/integration';

useDatabase();

const DELETION = '/api/v1/me/deletion-request';

describe('profile', () => {
  it('updates allowed fields and ignores the rest', async () => {
    const tokens = await signIn();
    const response = await request(app)
      .patch('/api/v1/me')
      .set('Authorization', bearer(tokens))
      .send({ name: ' Asha Rao ', email: 'asha@example.com', isPlatformAdmin: true })
      .expect(200);
    expect((response.body as { data: unknown }).data).toMatchObject({
      name: 'Asha Rao',
      email: 'asha@example.com',
      isPlatformAdmin: false,
    });
  });

  it('clears the email with null', async () => {
    const tokens = await signIn();
    const patch = (body: object) =>
      request(app).patch('/api/v1/me').set('Authorization', bearer(tokens)).send(body);
    await patch({ email: 'asha@example.com' }).expect(200);
    const response = await patch({ email: null }).expect(200);
    expect((response.body as { data: { email: unknown } }).data.email).toBeNull();
  });

  it('rejects an empty update', async () => {
    const tokens = await signIn();
    await request(app)
      .patch('/api/v1/me')
      .set('Authorization', bearer(tokens))
      .send({})
      .expect(400);
  });
});

describe('privacy consent', () => {
  const accept = (authorization: string, policyVersion: string) =>
    request(app)
      .post('/api/v1/me/consents')
      .set('Authorization', authorization)
      .send({ policyVersion });

  it('records acceptance once', async () => {
    const auth = bearer(await signIn());
    await accept(auth, '2027-01').expect(200);
    await accept(auth, '2027-01').expect(200);
    expect(await ConsentModel.countDocuments()).toBe(1);
    const response = await request(app).get('/api/v1/me').set('Authorization', auth).expect(200);
    expect(response.body).toMatchObject({ data: { privacyPolicy: { accepted: true } } });
  });

  it('refuses an outdated version', async () => {
    const auth = bearer(await signIn());
    expect(errorCode(await accept(auth, '2020-01').expect(409))).toBe('POLICY_OUTDATED');
  });
});

describe('account deletion', () => {
  it('can be requested once and cancelled', async () => {
    const auth = bearer(await signIn());
    await request(app).post(DELETION).set('Authorization', auth).send({}).expect(201);
    await request(app).post(DELETION).set('Authorization', auth).send({}).expect(409);
    await request(app).delete(DELETION).set('Authorization', auth).expect(200);
    await request(app).delete(DELETION).set('Authorization', auth).expect(404);
    expect((await UserModel.findOne().lean().orFail()).status).toBe('ACTIVE');
  });

  it('does nothing before the cancellation period ends', async () => {
    const auth = bearer(await signIn());
    await request(app).post(DELETION).set('Authorization', auth).send({}).expect(201);
    expect(await processDueDeletions()).toBe(0);
  });

  it('anonymises the user, ends sessions and frees the phone number', async () => {
    const auth = bearer(await signIn());
    await request(app)
      .patch('/api/v1/me')
      .set('Authorization', auth)
      .send({ name: 'Asha Rao', email: 'asha@example.com' })
      .expect(200);
    await request(app)
      .post(DELETION)
      .set('Authorization', auth)
      .send({ reason: 'Moving' })
      .expect(201);
    await DeletionRequestModel.updateOne({}, { $set: { scheduledFor: new Date(0) } });

    expect(await processDueDeletions()).toBe(1);

    const user = await UserModel.findOne().lean().orFail();
    expect(user.status).toBe('DELETED');
    expect(user.phone).not.toContain('9876543210');
    expect(user.name).toBeUndefined();
    expect(user.email).toBeUndefined();
    expect((await DeletionRequestModel.findOne().lean().orFail()).reason).toBeUndefined();
    expect(await SessionModel.countDocuments()).toBe(0);
    await request(app).get('/api/v1/me').set('Authorization', auth).expect(401);

    await signIn(PHONE);
    expect(await UserModel.countDocuments()).toBe(2);
  });
});

describe('job runner', () => {
  it('runs a due job on one instance only, then waits for the interval', async () => {
    const run = jest.fn().mockResolvedValue(undefined);
    const job = { name: 'test-job', intervalMs: 60_000, run };
    const results = await Promise.allSettled([runIfDue(job), runIfDue(job), runIfDue(job)]);
    expect(results.filter((r) => r.status === 'fulfilled' && r.value)).toHaveLength(1);
    expect(await runIfDue(job)).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
