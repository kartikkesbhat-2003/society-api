import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as towersService from './towers.service';
import type { TowerBody } from './towers.validation';

export async function getTowers(req: Request, res: Response): Promise<void> {
  sendData(res, await towersService.listTowers(getContext(req)));
}

export async function postTower(
  req: Request<ParamsDictionary, unknown, TowerBody>,
  res: Response,
): Promise<void> {
  const tower = await towersService.createTower(
    getContext(req),
    req.body.name,
    getRequestMeta(req),
  );
  sendData(res, tower, 201);
}

export async function patchTower(
  req: Request<{ id: string }, unknown, TowerBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const { name } = req.body;
  sendData(res, await towersService.renameTower(getContext(req), id, name, getRequestMeta(req)));
}

export async function deleteTower(req: Request<{ id: string }>, res: Response): Promise<void> {
  await towersService.deleteTower(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
