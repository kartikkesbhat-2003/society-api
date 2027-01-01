import { envSchema } from '../../src/config/env';

const valid = { ...process.env };
const problems = (overrides: Record<string, string>) =>
  envSchema.safeParse({ ...valid, ...overrides }).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('environment', () => {
  it('accepts a valid configuration', () => {
    expect(problems({})).toEqual([]);
  });

  it('refuses console SMS in production', () => {
    expect(problems({ NODE_ENV: 'production' })).toContain('SMS_PROVIDER');
  });

  it('requires MSG91 credentials when selected', () => {
    expect(problems({ SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: '' })).toEqual([
      'MSG91_AUTH_KEY',
      'MSG91_OTP_TEMPLATE_ID',
    ]);
  });

  it('refuses short or shared secrets', () => {
    expect(problems({ HASH_SECRET: 'short' })).toContain('HASH_SECRET');
    expect(problems({ HASH_SECRET: valid.JWT_ACCESS_SECRET ?? '' })).toContain('HASH_SECRET');
  });
});
