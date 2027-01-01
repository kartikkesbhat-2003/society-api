import { z } from 'zod';

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const secret = z.string().min(32, 'must be at least 32 characters');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a MongoDB connection string'),
    JWT_ACCESS_SECRET: secret,
    HASH_SECRET: secret,
    CSRF_SECRET: secret,
    ENCRYPTION_SECRET: secret,
    DASHBOARD_ORIGINS: z
      .string()
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(z.url()).min(1)),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    PRIVACY_POLICY_VERSION: z.string().min(1),
    PRIVACY_POLICY_URL: z.url(),
    SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
    SHOW_OTP_ON_SCREEN: z.stringbool().default(false),
    MSG91_AUTH_KEY: optionalText,
    MSG91_OTP_TEMPLATE_ID: optionalText,
    MSG91_OTP_VARIABLE: z.string().min(1).default('otp'),
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    S3_ENDPOINT: optionalText.pipe(z.url().optional()),
    S3_REGION: z.string().min(1).default('auto'),
    S3_BUCKET: optionalText,
    S3_ACCESS_KEY_ID: optionalText,
    S3_SECRET_ACCESS_KEY: optionalText,
    PUSH_PROVIDER: z.enum(['console', 'expo']).default('console'),
    EXPO_ACCESS_TOKEN: optionalText,
    ENABLE_DOCS: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    const secrets = [
      env.JWT_ACCESS_SECRET,
      env.HASH_SECRET,
      env.CSRF_SECRET,
      env.ENCRYPTION_SECRET,
    ];
    if (new Set(secrets).size < secrets.length) {
      fail('HASH_SECRET', 'the four secrets must all differ');
    }
    if (env.NODE_ENV === 'production') {
      if (env.STORAGE_PROVIDER === 'local') {
        fail('STORAGE_PROVIDER', 'the local provider is not allowed in production');
      }
      if (env.PUSH_PROVIDER === 'console') {
        fail('PUSH_PROVIDER', 'the console provider is not allowed in production');
      }
    }
    if (env.STORAGE_PROVIDER === 's3') {
      for (const name of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
        if (!env[name]) fail(name, 'is required for s3');
      }
    }
    if (env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console') {
      fail('SMS_PROVIDER', 'the console provider is not allowed in production');
    }
    if (
      env.SHOW_OTP_ON_SCREEN &&
      (env.NODE_ENV === 'production' || env.SMS_PROVIDER !== 'console')
    ) {
      fail('SHOW_OTP_ON_SCREEN', 'is only allowed in development, with the console SMS provider');
    }
    if (env.SMS_PROVIDER === 'msg91') {
      if (!env.MSG91_AUTH_KEY) fail('MSG91_AUTH_KEY', 'is required for msg91');
      if (!env.MSG91_OTP_TEMPLATE_ID) fail('MSG91_OTP_TEMPLATE_ID', 'is required for msg91');
    }
  });

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    // Only names and reasons are printed; values may be secret.
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}

export const env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
