export interface StorageProvider {
  save(key: string, content: Buffer, mimeType: string): Promise<void>;
  /** A link that works without signing in, for a short time. It may be relative to the API. */
  createUrl(key: string, ttlMs: number): Promise<string>;
  /** Succeeds when the file is already gone. */
  remove(key: string): Promise<void>;
}
