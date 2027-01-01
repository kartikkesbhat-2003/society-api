import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { StorageProvider } from './types';

interface S3Options {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string | undefined;
}

/** Works with AWS S3 and with compatible services such as Cloudflare R2. */
export function createS3Storage(options: S3Options): StorageProvider {
  const { bucket: Bucket, region, accessKeyId, secretAccessKey, endpoint } = options;
  const client = new S3Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
    ...(endpoint && { endpoint }),
    // Newer checksum defaults are not supported by every compatible service.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return {
    async save(Key, Body, ContentType) {
      await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
    },
    createUrl(Key, ttlMs) {
      const command = new GetObjectCommand({ Bucket, Key });
      return getSignedUrl(client, command, { expiresIn: Math.floor(ttlMs / 1000) });
    },
    async remove(Key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
