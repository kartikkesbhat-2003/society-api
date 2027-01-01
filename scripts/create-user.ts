/**
 * Creates or updates a user from the command line. This is the only way to make a platform admin.
 *   npx tsx --env-file=.env scripts/create-user.ts --phone 9876543210 --name "Asha Rao" --platform-admin
 */
import { parseArgs } from 'node:util';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { logger } from '../src/config/logger';
import { UserModel } from '../src/modules/users/users.model';
import { updateProfileSchema } from '../src/modules/users/users.validation';
import { maskPhone, phoneSchema } from '../src/utils/phone';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      phone: { type: 'string' },
      name: { type: 'string' },
      'platform-admin': { type: 'boolean', default: false },
    },
  });
  const phone = phoneSchema.parse(values.phone);
  const { name } = updateProfileSchema.parse({ name: values.name });
  await connectDatabase();
  await UserModel.updateOne(
    { phone },
    { $set: { name, ...(values['platform-admin'] && { isPlatformAdmin: true }) } },
    { upsert: true, setDefaultsOnInsert: true },
  );
  logger.info(
    `Saved user ${maskPhone(phone)}${values['platform-admin'] ? ' as platform admin' : ''}`,
  );
}

main()
  .catch((error: unknown) => {
    logger.error({ err: error }, 'User was not saved');
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
