import request from 'supertest';
import { env } from '../../src/config/env';
import { smsProvider } from '../../src/integrations/sms';
import { OtpChallengeModel, SessionModel } from '../../src/modules/auth/auth.model';
import { UserModel } from '../../src/modules/users/users.model';
import { app, errorCode, PHONE, receiveOtp, signIn, useDatabase } from '../helpers/integration';

useDatabase();

const requestOtp = (phone: string) => request(app).post('/api/v1/auth/otp/request').send({ phone });
const verify = (code: string, client = 'RESIDENT') =>
  request(app).post('/api/v1/auth/otp/verify').send({ phone: PHONE, code, client });
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

describe('OTP request', () => {
  it('normalises the phone and stores the code only as a hash', async () => {
    const sms = jest.spyOn(smsProvider, 'sendOtp').mockResolvedValue();
    await requestOtp('98765 43210').expect(200);
    expect(sms).toHaveBeenCalledWith(PHONE, expect.stringMatching(/^\d{6}$/));
    const challenge = await OtpChallengeModel.findOne().lean().orFail();
    expect(challenge.codeHash).not.toContain(sms.mock.lastCall?.[1]);
  });

  it('returns the code only when it is turned on for testing', async () => {
    const sms = jest.spyOn(smsProvider, 'sendOtp').mockResolvedValue();
    const hidden = await requestOtp(PHONE).expect(200);
    expect(hidden.body).not.toHaveProperty('data.devCode');
    jest.replaceProperty(env, 'SHOW_OTP_ON_SCREEN', true);
    const shown = await requestOtp('9876543211').expect(200);
    expect(shown.body).toHaveProperty('data.devCode', sms.mock.lastCall?.[1]);
  });

  it('rejects an invalid number', async () => {
    const response = await requestOtp('12345').expect(400);
    expect(errorCode(response)).toBe('VALIDATION_FAILED');
  });

  it('allows only one request per phone during the cooldown, even in parallel', async () => {
    jest.spyOn(smsProvider, 'sendOtp').mockResolvedValue();
    const responses = await Promise.all(Array.from({ length: 5 }, () => requestOtp(PHONE)));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429]);
    const limited = responses.find((r) => r.status === 429);
    expect(Number(limited?.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('reports a delivery failure and discards the code', async () => {
    jest.spyOn(smsProvider, 'sendOtp').mockRejectedValue(new Error('provider down'));
    const response = await requestOtp(PHONE).expect(502);
    expect(errorCode(response)).toBe('SMS_FAILED');
    expect(await OtpChallengeModel.countDocuments()).toBe(0);
  });
});

describe('OTP verification', () => {
  it('signs up a resident', async () => {
    const tokens = await signIn();
    expect(tokens.accessToken).toBeTruthy();
    expect(tokens.refreshToken).toBeTruthy();
    expect(await UserModel.countDocuments({ phone: PHONE })).toBe(1);
  });

  it('accepts a code once, even when submitted in parallel', async () => {
    const code = await receiveOtp();
    const responses = await Promise.all([verify(code), verify(code), verify(code)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 400, 400]);
    expect(await SessionModel.countDocuments()).toBe(1);
  });

  it('locks the code after five wrong attempts', async () => {
    const code = await receiveOtp();
    for (let i = 0; i < 5; i += 1) await verify(wrong(code)).expect(400);
    expect(errorCode(await verify(code).expect(400))).toBe('OTP_INVALID');
  });

  it('rejects an expired code', async () => {
    const code = await receiveOtp();
    await OtpChallengeModel.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    await verify(code).expect(400);
  });

  it('invalidates the earlier code when a new one is sent', async () => {
    const first = await receiveOtp();
    let second = await receiveOtp();
    if (second === first) second = await receiveOtp();
    await verify(first).expect(400);
    await verify(second).expect(200);
  });

  it('does not create accounts from the guard app', async () => {
    const code = await receiveOtp();
    expect(errorCode(await verify(code, 'GUARD').expect(403))).toBe('NOT_REGISTERED');
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('refuses a suspended user', async () => {
    await UserModel.create({ phone: PHONE, status: 'SUSPENDED' });
    const code = await receiveOtp();
    expect(errorCode(await verify(code).expect(403))).toBe('ACCOUNT_SUSPENDED');
  });
});
