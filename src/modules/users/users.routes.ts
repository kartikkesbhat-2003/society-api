import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { validateBody } from '../../middlewares/validate';
import { documentRoute, registerSchema } from '../../config/openapi';
import * as controller from './users.controller';
import { profileSchema, updateProfileSchema } from './users.validation';

export const usersRouter = Router();

usersRouter.get('/me', authenticate, controller.getMe);
usersRouter.patch('/me', authenticate, validateBody(updateProfileSchema), controller.patchMe);

const Profile = registerSchema('Profile', profileSchema);
documentRoute({ method: 'get', path: '/me', summary: 'Get my profile', response: Profile });
documentRoute({
  method: 'patch',
  path: '/me',
  summary: 'Update my profile',
  body: updateProfileSchema,
  response: Profile,
});
