Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1/unit',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789-abcdefgh',
  HASH_SECRET: 'test-hash-secret-0123456789-abcdefghij',
  CSRF_SECRET: 'test-csrf-secret-0123456789-abcdefghij',
  ENCRYPTION_SECRET: 'test-encryption-secret-0123456789-abcd',
  DASHBOARD_ORIGINS: 'http://localhost:5173',
  PRIVACY_POLICY_VERSION: '2027-01',
  PRIVACY_POLICY_URL: 'https://example.com/privacy',
  SMS_PROVIDER: 'console',
  ENABLE_DOCS: 'false',
});
