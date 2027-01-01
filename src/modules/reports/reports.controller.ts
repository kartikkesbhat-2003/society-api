import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData, sendPage } from '../../utils/response';
import * as billingReports from './billingReports.service';
import * as reportsService from './reports.service';
import { pageQuerySchema } from '../../utils/validation';
import { collectionQuerySchema, reportQuerySchema } from './reports.validation';

async function sendCsv(
  res: Response,
  fileName: string,
  lines: AsyncGenerator<string>,
): Promise<void> {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${fileName}"`);
  await pipeline(Readable.from(lines), res);
}

export async function getVisitReport(req: Request, res: Response): Promise<void> {
  const query = reportQuerySchema.parse(req.query);
  sendData(res, await reportsService.getVisitReport(getContext(req), query));
}

export async function getVisitExport(req: Request, res: Response): Promise<void> {
  const query = reportQuerySchema.parse(req.query);
  const lines = reportsService.exportVisits(getContext(req), query, getRequestMeta(req));
  await sendCsv(res, 'visitors.csv', lines);
}

export async function getCollections(req: Request, res: Response): Promise<void> {
  const query = collectionQuerySchema.parse(req.query);
  sendData(res, await billingReports.getCollections(getContext(req), query));
}

export async function getCollectionsExport(req: Request, res: Response): Promise<void> {
  const query = collectionQuerySchema.parse(req.query);
  const lines = billingReports.exportCollections(getContext(req), query, getRequestMeta(req));
  await sendCsv(res, 'collections.csv', lines);
}

export async function getDefaulters(req: Request, res: Response): Promise<void> {
  const query = pageQuerySchema.parse(req.query);
  sendPage(res, await billingReports.listDefaulters(getContext(req), query), query);
}

export async function getDefaultersExport(req: Request, res: Response): Promise<void> {
  const lines = billingReports.exportDefaulters(getContext(req), getRequestMeta(req));
  await sendCsv(res, 'defaulters.csv', lines);
}
