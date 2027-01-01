import { createMsg91Provider } from '../../src/integrations/sms/msg91';

const provider = createMsg91Provider({ authKey: 'key', templateId: 'tpl', otpVariable: 'var1' });
const respond = (body: unknown, status = 200) =>
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body, { status }));

describe('MSG91 provider', () => {
  it('sends the template with the number in MSG91 format', async () => {
    const fetchMock = respond({ type: 'success' });
    await provider.sendOtp('+919876543210', '123456');
    const init = fetchMock.mock.lastCall?.[1];
    expect(new Headers(init?.headers).get('authkey')).toBe('key');
    expect(JSON.parse(init?.body as string)).toEqual({
      template_id: 'tpl',
      recipients: [{ mobiles: '919876543210', var1: '123456' }],
    });
  });

  it.each([
    [{ type: 'error', message: 'bad template' }, 200],
    [{ type: 'success' }, 500],
  ])('fails on %j with HTTP %i', async (body, status) => {
    respond(body, status);
    await expect(provider.sendOtp('+919876543210', '123456')).rejects.toThrow('MSG91');
  });
});
