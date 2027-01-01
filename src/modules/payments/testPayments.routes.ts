import { Router, type Request, type Response } from 'express';
import { API_PREFIX } from '../../config/constants';
import { isTestProviderAllowed } from '../../integrations/payments';
import { findTestLink, finishTestLink, type TestLink } from '../../integrations/payments/test';
import { notFound } from '../../utils/AppError';
import { formatPaise } from '../../utils/money';

/** The page of the pretend payment company. Development only. */
export const testPaymentsRouter = Router();

type LinkRequest = Request<{ id: string }>;

function toPage({ _id, amountPaise, description, status }: TestLink): string {
  const path = `${API_PREFIX}/test-payments/${_id}`;
  const content =
    status === 'OPEN'
      ? `<form method="post" action="${path}/pay"><button>Pay</button></form>
         <form method="post" action="${path}/cancel"><button>Cancel payment</button></form>`
      : `<p><strong>${status === 'PAID' ? 'Paid' : 'Cancelled'}.</strong> Close this page and return to the app.</p>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Test payment</title>
    <style>
      body { font: 18px system-ui, sans-serif; margin: 48px auto; max-width: 360px; padding: 0 24px; }
      button { font: inherit; margin-top: 12px; padding: 12px; width: 100%; }
    </style>
  </head>
  <body>
    <h1>Test payment</h1>
    <p>No real money is moved.</p>
    <p>${description}: <strong>${formatPaise(amountPaise)}</strong></p>
    ${content}
  </body>
</html>`;
}

async function getPage(req: LinkRequest, res: Response): Promise<void> {
  const link = await findTestLink(req.params.id);
  if (!link) throw notFound();
  // The general policy would send the form over HTTPS, which a local API does not have.
  res.set(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
  );
  res.type('html').send(toPage(link));
}

const finish = (status: 'PAID' | 'ENDED') => async (req: LinkRequest, res: Response) => {
  const { id } = req.params;
  await finishTestLink(id, status);
  res.redirect(303, `${API_PREFIX}/test-payments/${encodeURIComponent(id)}`);
};

if (isTestProviderAllowed) {
  testPaymentsRouter.get('/test-payments/:id', getPage);
  testPaymentsRouter.post('/test-payments/:id/pay', finish('PAID'));
  testPaymentsRouter.post('/test-payments/:id/cancel', finish('ENDED'));
}
