import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import * as controller from './reports.controller';
import { pageMetaSchema, pageQuerySchema } from '../../utils/validation';
import {
  collectionQuerySchema,
  collectionReportSchema,
  defaulterSchema,
  reportQuerySchema,
  visitReportSchema,
} from './reports.validation';

export const reportsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

reportsRouter.get('/reports/visits', admin, controller.getVisitReport);
reportsRouter.get('/reports/visits/export', admin, controller.getVisitExport);
reportsRouter.get('/reports/collections', admin, controller.getCollections);
reportsRouter.get('/reports/collections/export', admin, controller.getCollectionsExport);
reportsRouter.get('/reports/defaulters', admin, controller.getDefaulters);
reportsRouter.get('/reports/defaulters/export', admin, controller.getDefaultersExport);

documentRoute({
  method: 'get',
  path: '/reports/visits',
  summary: 'Count visits by type and status',
  query: reportQuerySchema,
  needsMembership: true,
  response: registerSchema('VisitReport', visitReportSchema),
});
documentRoute({
  method: 'get',
  path: '/reports/visits/export',
  summary: 'Download visits as a CSV file',
  query: reportQuerySchema,
  needsMembership: true,
  responseType: 'text/csv',
  response: z.string(),
});
documentRoute({
  method: 'get',
  path: '/reports/collections',
  summary: 'Sum the money received in a period and the money still due today',
  query: collectionQuerySchema,
  needsMembership: true,
  response: registerSchema('CollectionReport', collectionReportSchema),
});
documentRoute({
  method: 'get',
  path: '/reports/collections/export',
  summary: 'Download the payments received in a period as a CSV file',
  query: collectionQuerySchema,
  needsMembership: true,
  responseType: 'text/csv',
  response: z.string(),
});
documentRoute({
  method: 'get',
  path: '/reports/defaulters',
  summary: 'List flats with overdue bills, those that owe the most first',
  query: pageQuerySchema.omit({ search: true }),
  meta: pageMetaSchema,
  needsMembership: true,
  response: z.array(registerSchema('Defaulter', defaulterSchema)),
});
documentRoute({
  method: 'get',
  path: '/reports/defaulters/export',
  summary: 'Download the flats with overdue bills as a CSV file',
  needsMembership: true,
  responseType: 'text/csv',
  response: z.string(),
});
