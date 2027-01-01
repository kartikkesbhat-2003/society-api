import { env } from '../../config/env';
import { localStorage } from './local';
import { createS3Storage } from './s3';
import type { StorageProvider } from './types';

function selectProvider(): StorageProvider {
  const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (env.STORAGE_PROVIDER === 's3' && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY) {
    return createS3Storage({
      bucket: S3_BUCKET,
      region: env.S3_REGION,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
      endpoint: env.S3_ENDPOINT,
    });
  }
  return localStorage;
}

export const storage = selectProvider();
