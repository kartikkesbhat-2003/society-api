import { createExpoPushProvider } from '../../src/integrations/push/expo';
import { createS3Storage } from '../../src/integrations/storage/s3';
import { toCsvLine } from '../../src/utils/csv';
import { decrypt, encrypt } from '../../src/utils/crypto';

const message = {
  to: 'ExponentPushToken[a]',
  title: 'T',
  body: 'B',
  data: {},
  channelId: 'c',
  ttlSeconds: 60,
};
const reply = (body: unknown, status = 200) =>
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

it('reads Expo tickets and receipts', async () => {
  const provider = createExpoPushProvider('secret');
  const gone = { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } };
  const fetchMock = reply({
    data: [{ status: 'ok', id: '1' }, gone, { status: 'error', message: 'x' }],
  });
  await expect(provider.send([message, message, message])).resolves.toEqual([
    { status: 'sent', ticketId: '1' },
    { status: 'unregistered' },
    { status: 'failed', reason: 'x' },
  ]);
  const init = fetchMock.mock.calls[0]?.[1];
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer secret' });
  expect(JSON.parse(init?.body as string)).toMatchObject([{ ttl: 60, priority: 'high' }, {}, {}]);
  reply({ data: { '1': { status: 'ok' }, '2': gone } });
  await expect(provider.findUnregistered(['1', '2'])).resolves.toEqual(['2']);
  reply({}, 503);
  await expect(provider.send([message])).rejects.toThrow('503');
});

it('signs private links for an S3-compatible store', async () => {
  const storage = createS3Storage({
    bucket: 'photos',
    region: 'auto',
    accessKeyId: 'id',
    secretAccessKey: 'top-secret',
    endpoint: 'https://account.r2.cloudflarestorage.com',
  });
  const url = new URL(await storage.createUrl('society/a.jpg', 300_000));
  expect(url.hostname).toMatch(/account\.r2\.cloudflarestorage\.com$/);
  expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  expect(url.toString()).not.toContain('top-secret');
});

it('encrypts differently each time and detects changes', () => {
  const secret = encrypt('123456');
  expect(encrypt('123456')).not.toBe(secret);
  expect(decrypt(secret)).toBe('123456');
  const changed = `${secret.startsWith('A') ? 'B' : 'A'}${secret.slice(1)}`;
  expect(() => decrypt(changed)).toThrow();
});

it('neutralises formulas in CSV cells', () => {
  expect(toCsvLine(['=1+1', 'a,"b"', 'ok'])).toBe(`'=1+1,"a,""b""",ok\r\n`);
});
