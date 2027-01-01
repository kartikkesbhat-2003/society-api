import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AuditLogModel } from '../../src/modules/audit/audit.model';
import { SessionModel } from '../../src/modules/auth/auth.model';
import { UserModel } from '../../src/modules/users/users.model';
import {
  app,
  bearer,
  errorCode,
  ORIGIN,
  PHONE,
  receiveOtp,
  signIn,
  useDatabase,
  type Tokens,
} from '../helpers/integration';

useDatabase();

const refresh = (refreshToken: string) =>
  request(app).post('/api/v1/auth/refresh').send({ refreshToken });
const me = (tokens: Tokens) => request(app).get('/api/v1/me').set('Authorization', bearer(tokens));
const tokensOf = (response: request.Response) => (response.body as { data: Tokens }).data;
const endGracePeriod = () =>
  SessionModel.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 60_000) } });

describe('refresh token rotation', () => {
  it('issues a new token each time', async () => {
    const first = await signIn();
    const second = tokensOf(await refresh(first.refreshToken).expect(200));
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await me(second).expect(200);
    await refresh(second.refreshToken).expect(200);
  });

  it('accepts the previous token briefly, in case the response was lost', async () => {
    const first = await signIn();
    await refresh(first.refreshToken).expect(200);
    const retried = tokensOf(await refresh(first.refreshToken).expect(200));
    await refresh(retried.refreshToken).expect(200);
  });

  it('revokes the whole session when an old token is reused', async () => {
    const first = await signIn();
    const second = tokensOf(await refresh(first.refreshToken).expect(200));
    await endGracePeriod();
    expect(errorCode(await refresh(first.refreshToken).expect(401))).toBe('SESSION_EXPIRED');
    await refresh(second.refreshToken).expect(401);
    await me(second).expect(401);
    expect(await AuditLogModel.countDocuments({ action: 'auth.refresh_reuse_detected' })).toBe(1);
  });

  it('rejects an unknown token', async () => {
    await refresh('x'.repeat(43)).expect(401);
  });
});

describe('access control', () => {
  it('requires a token', async () => {
    await request(app).get('/api/v1/me').expect(401);
  });

  it('rejects unsigned and wrongly signed tokens', async () => {
    await signIn();
    const session = await SessionModel.findOne().lean().orFail();
    const claims = { sub: session.userId.toString(), sid: session._id.toString() };
    for (const accessToken of [
      jwt.sign(claims, '', { algorithm: 'none', issuer: 'society-api' }),
      jwt.sign(claims, 'another-secret', { issuer: 'society-api' }),
    ]) {
      await me({ accessToken, refreshToken: '' }).expect(401);
    }
  });

  it('applies suspension immediately', async () => {
    const tokens = await signIn();
    await UserModel.updateOne({}, { $set: { status: 'SUSPENDED' } });
    expect(errorCode(await me(tokens).expect(403))).toBe('ACCOUNT_SUSPENDED');
  });
});

describe('managing sessions', () => {
  it('ends the current session on logout', async () => {
    const tokens = await signIn();
    await request(app).post('/api/v1/auth/logout').set('Authorization', bearer(tokens)).expect(200);
    await me(tokens).expect(401);
    await refresh(tokens.refreshToken).expect(401);
  });

  it('lists sessions and ends them all', async () => {
    const first = await signIn();
    const second = await signIn();
    const list = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', bearer(second))
      .expect(200);
    const { data } = list.body as { data: { isCurrent: boolean }[] };
    expect(data).toHaveLength(2);
    expect(data.filter((s) => s.isCurrent)).toHaveLength(1);
    await request(app)
      .delete('/api/v1/auth/sessions')
      .set('Authorization', bearer(second))
      .expect(200);
    await me(first).expect(401);
    await me(second).expect(401);
  });

  it("cannot end another user's session", async () => {
    const victim = await signIn();
    const victimSession = await SessionModel.findOne().lean().orFail();
    const attacker = await signIn('+919876543211');
    await request(app)
      .delete(`/api/v1/auth/sessions/${victimSession._id.toString()}`)
      .set('Authorization', bearer(attacker))
      .expect(404);
    await me(victim).expect(200);
  });
});

describe('dashboard cookies and CSRF', () => {
  async function csrf(agent: ReturnType<typeof request.agent>): Promise<string> {
    const response = await agent.get('/api/v1/auth/csrf').expect(200);
    return (response.body as { data: { csrfToken: string } }).data.csrfToken;
  }

  async function dashboardSignIn() {
    await UserModel.create({ phone: PHONE });
    const agent = request.agent(app);
    const token = await csrf(agent);
    const code = await receiveOtp();
    const response = await agent
      .post('/api/v1/auth/otp/verify')
      .set({ Origin: ORIGIN, 'X-CSRF-Token': token })
      .send({ phone: PHONE, code, client: 'DASHBOARD' })
      .expect(200);
    return { agent, token, response };
  }

  it('puts the refresh token only in an httpOnly strict cookie', async () => {
    const { response } = await dashboardSignIn();
    expect(tokensOf(response).refreshToken).toBeUndefined();
    const cookie = response.get('Set-Cookie')?.find((c) => c.startsWith('society_refresh='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('refreshes with a valid origin and token only', async () => {
    const { agent, token } = await dashboardSignIn();
    const post = (headers: Record<string, string>) =>
      agent.post('/api/v1/auth/refresh').set(headers).send({});
    await post({ Origin: ORIGIN }).expect(403);
    await post({ Origin: 'https://evil.example', 'X-CSRF-Token': token }).expect(403);
    await post({ Origin: ORIGIN, 'X-CSRF-Token': 'forged.token' }).expect(403);
    await post({ Origin: ORIGIN, 'X-CSRF-Token': token }).expect(200);
  });

  it('refuses a dashboard token sent in the body and revokes it', async () => {
    const { response } = await dashboardSignIn();
    const cookie = response.get('Set-Cookie')?.find((c) => c.startsWith('society_refresh='));
    const stolen = /society_refresh=([^;]+)/.exec(cookie ?? '')?.[1] ?? '';
    await refresh(stolen).expect(401);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
  });
});
