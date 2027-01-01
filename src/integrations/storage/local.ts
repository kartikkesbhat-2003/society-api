import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { API_PREFIX } from '../../config/constants';
import { env } from '../../config/env';
import { hmac, safeEqual } from '../../utils/crypto';
import type { StorageProvider } from './types';

const ROOT = path.resolve(env.NODE_ENV === 'test' ? 'node_modules/.cache/uploads' : 'uploads');
const sign = (key: string, expires: string) => hmac(`local-file:${key}:${expires}`);

/** Development only. The environment schema refuses this provider in production. */
export const localStorage: StorageProvider = {
  async save(key, content) {
    const target = path.join(ROOT, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  },
  createUrl(key, ttlMs) {
    const expires = String(Date.now() + ttlMs);
    const query = new URLSearchParams({ key, expires, signature: sign(key, expires) });
    return Promise.resolve(`${API_PREFIX}/files/local?${query.toString()}`);
  },
  async remove(key) {
    await rm(path.join(ROOT, key), { force: true });
  },
};

/** Returns the path of the file if the link is genuine and has not expired. */
export function resolveLocalFile(key: string, expires: string, signature: string): string | null {
  if (!safeEqual(signature, sign(key, expires)) || Number(expires) < Date.now()) return null;
  return path.join(ROOT, key);
}
