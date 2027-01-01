import { z } from 'zod';
import { hmac, safeEqual } from './crypto';

export const signatureQuerySchema = z.object({ expires: z.string(), signature: z.string() });

const sign = (path: string, expires: string) => hmac(`signed-path:${path}:${expires}`);

/** Lets a browser open a private address for a short time, without signing in. */
export function createSignedPath(path: string, ttlMs: number): string {
  const expires = String(Date.now() + ttlMs);
  const query = new URLSearchParams({ expires, signature: sign(path, expires) });
  return `${path}?${query.toString()}`;
}

export const isSignedPath = (
  path: string,
  { expires, signature }: z.output<typeof signatureQuerySchema>,
) => safeEqual(signature, sign(path, expires)) && Number(expires) >= Date.now();
