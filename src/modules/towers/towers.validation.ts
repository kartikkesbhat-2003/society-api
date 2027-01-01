import { z } from 'zod';

export const towerBodySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(40),
});
export type TowerBody = z.output<typeof towerBodySchema>;

export const towerSchema = z.object({
  id: z.string(),
  name: z.string(),
  flatCount: z.number().int(),
});
export type TowerView = z.infer<typeof towerSchema>;
