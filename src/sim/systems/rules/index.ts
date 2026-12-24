import type { SimState } from '../../types.ts';
import type { Handlers } from '../../core/orders.ts';

/** Called once per step, in the order given in step.ts. */
export function rulesSystem(_s: SimState): void {}

export const rulesOrders: Handlers = {};
