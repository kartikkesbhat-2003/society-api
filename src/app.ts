import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { API_PREFIX } from './config/constants';
import { isDatabaseReady } from './config/database';
import { env } from './config/env';
import { logger } from './config/logger';
import { generateOpenApiDocument } from './config/openapi';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { accountDeletionRouter } from './modules/accountDeletion/accountDeletion.routes';
import { authRouter } from './modules/auth/auth.routes';
import { billingRunsRouter } from './modules/billingRuns/billingRuns.routes';
import { billsRouter } from './modules/bills/bills.routes';
import { chargeHeadsRouter } from './modules/chargeHeads/chargeHeads.routes';
import { complaintsRouter } from './modules/complaints/complaints.routes';
import { consentsRouter } from './modules/consents/consents.routes';
import { emergenciesRouter } from './modules/emergencies/emergencies.routes';
import { familyRouter } from './modules/family/family.routes';
import { filesRouter } from './modules/files/files.routes';
import { flatsRouter } from './modules/flats/flats.routes';
import { gatesRouter } from './modules/gates/gates.routes';
import { guardsRouter } from './modules/guards/guards.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { membershipsRouter } from './modules/memberships/memberships.routes';
import { noticesRouter } from './modules/notices/notices.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { passcodesRouter } from './modules/passcodes/passcodes.routes';
import { paymentAccountsRouter } from './modules/paymentAccounts/paymentAccounts.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { testPaymentsRouter } from './modules/payments/testPayments.routes';
import { webhooksRouter } from './modules/payments/webhooks.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { receiptsRouter } from './modules/receipts/receipts.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { residentsRouter } from './modules/residents/residents.routes';
import { societiesRouter } from './modules/societies/societies.routes';
import { towersRouter } from './modules/towers/towers.routes';
import { usersRouter } from './modules/users/users.routes';
import { visitsRouter } from './modules/visits/visits.routes';
import { sendData } from './utils/response';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: env.DASHBOARD_ORIGINS, credentials: true, maxAge: 600 }));
  app.use(API_PREFIX, webhooksRouter);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    sendData(res, { status: 'ok' });
  });
  app.get('/ready', (_req, res) => {
    const ready = isDatabaseReady();
    sendData(res, { status: ready ? 'ready' : 'unavailable' }, ready ? 200 : 503);
  });

  app.use(
    API_PREFIX,
    authRouter,
    usersRouter,
    consentsRouter,
    accountDeletionRouter,
    membershipsRouter,
    societiesRouter,
    towersRouter,
    flatsRouter,
    gatesRouter,
    importsRouter,
    residentsRouter,
    guardsRouter,
    familyRouter,
    filesRouter,
    notificationsRouter,
    visitsRouter,
    passcodesRouter,
    emergenciesRouter,
    noticesRouter,
    complaintsRouter,
    chargeHeadsRouter,
    billingRunsRouter,
    billsRouter,
    paymentAccountsRouter,
    paymentsRouter,
    testPaymentsRouter,
    receiptsRouter,
    reportsRouter,
    platformRouter,
  );
  if (env.ENABLE_DOCS) {
    app.use(`${API_PREFIX}/docs`, swaggerUi.serve, swaggerUi.setup(generateOpenApiDocument()));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
