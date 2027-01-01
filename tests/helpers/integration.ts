import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { env } from '../../src/config/env';
import { smsProvider } from '../../src/integrations/sms';
import type { SessionClient } from '../../src/modules/auth/auth.types';
import { RateLimitModel } from '../../src/utils/rateLimitStore';

export const app = createApp();
export const PHONE = '+919876543210';
export const ORIGIN = 'http://localhost:5173';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export function useDatabase(): void {
  beforeAll(async () => {
    const uri = new URL(env.MONGODB_URI);
    uri.pathname = `/test-${randomUUID()}`;
    // Jest blocks the dynamic import the driver normally uses to load this module.
    await connectDatabase(uri.toString(), { runtimeAdapters: { os } });
  });
  afterEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });
}

/** Requests a code and returns it, as if it had been read from the SMS. */
export async function receiveOtp(phone = PHONE): Promise<string> {
  await RateLimitModel.deleteMany({});
  const sms = jest.spyOn(smsProvider, 'sendOtp').mockResolvedValue();
  await request(app).post('/api/v1/auth/otp/request').send({ phone }).expect(200);
  const code = sms.mock.lastCall?.[1];
  if (!code) throw new Error('No OTP was sent');
  return code;
}

export async function signIn(phone = PHONE, client: SessionClient = 'RESIDENT'): Promise<Tokens> {
  const code = await receiveOtp(phone);
  const response = await request(app)
    .post('/api/v1/auth/otp/verify')
    .send({ phone, code, client, deviceName: 'Test phone' })
    .expect(200);
  return (response.body as { data: Tokens }).data;
}

export const bearer = (tokens: Tokens) => `Bearer ${tokens.accessToken}`;

export function errorCode(response: request.Response): string | undefined {
  return (response.body as { error?: { code: string } }).error?.code;
}
