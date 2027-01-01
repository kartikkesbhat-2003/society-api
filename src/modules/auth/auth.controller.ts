import type { CookieOptions, Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { API_PREFIX, REFRESH_COOKIE, REFRESH_TOKEN_TTL_MS } from '../../config/constants';
import { isProduction } from '../../config/env';
import { getAuth } from '../../middlewares/authenticate';
import { assertCsrf, issueCsrfToken, readCookie } from '../../middlewares/csrf';
import { unauthorized } from '../../utils/AppError';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as authService from './auth.service';
import type { IssuedTokens } from './auth.types';
import type { RefreshBody, RequestOtpBody, VerifyOtpBody } from './auth.validation';

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'strict',
  path: `${API_PREFIX}/auth`,
};

function sendTokens(res: Response, tokens: IssuedTokens, useCookie: boolean): void {
  res.set('Cache-Control', 'no-store');
  if (!useCookie) {
    sendData(res, tokens);
    return;
  }
  const { refreshToken, ...accessOnly } = tokens;
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions, maxAge: REFRESH_TOKEN_TTL_MS });
  sendData(res, accessOnly);
}

export function getCsrf(_req: Request, res: Response): void {
  res.set('Cache-Control', 'no-store');
  sendData(res, { csrfToken: issueCsrfToken(res) });
}

export async function postRequestOtp(
  req: Request<ParamsDictionary, unknown, RequestOtpBody>,
  res: Response,
): Promise<void> {
  sendData(res, await authService.requestOtp(req.body.phone));
}

export async function postVerifyOtp(
  req: Request<ParamsDictionary, unknown, VerifyOtpBody>,
  res: Response,
): Promise<void> {
  const useCookie = req.body.client === 'DASHBOARD';
  if (useCookie) assertCsrf(req);
  sendTokens(res, await authService.verifyOtp(req.body, getRequestMeta(req)), useCookie);
}

export async function postRefresh(
  req: Request<ParamsDictionary, unknown, RefreshBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  if (req.body.refreshToken) {
    sendTokens(res, await authService.refresh(req.body.refreshToken, 'body', meta), false);
    return;
  }
  const cookieToken = readCookie(req, REFRESH_COOKIE);
  if (!cookieToken) throw unauthorized('SESSION_EXPIRED');
  assertCsrf(req);
  sendTokens(res, await authService.refresh(cookieToken, 'cookie', meta), true);
}

export async function postLogout(req: Request, res: Response): Promise<void> {
  const auth = getAuth(req);
  await authService.endSession(auth, auth.sessionId, getRequestMeta(req));
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  sendData(res, null);
}

export async function getSessions(req: Request, res: Response): Promise<void> {
  sendData(res, await authService.listSessions(getAuth(req)));
}

export async function deleteSession(req: Request<{ id: string }>, res: Response): Promise<void> {
  await authService.endSession(getAuth(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}

export async function deleteAllSessions(req: Request, res: Response): Promise<void> {
  await authService.endAllSessions(getAuth(req), getRequestMeta(req));
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  sendData(res, null);
}
