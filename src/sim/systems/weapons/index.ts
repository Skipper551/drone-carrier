import type { SimState } from '../../types.ts';
import type { Handlers } from '../../core/orders.ts';
import { stepProjectiles } from './projectiles.ts';

/** Called once per step, in the order given in step.ts. The ship's own mounts come in brief step 5. */
export function weaponsSystem(s: SimState): void { stepProjectiles(s); }

export const weaponsOrders: Handlers = {};
