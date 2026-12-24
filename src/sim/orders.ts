import { reason } from './core/log.ts';
import { no, type Handler, type Handlers } from './core/orders.ts';
import type { Order, OrderResult, OrderSource, SimState } from './types.ts';
import { crewOrders } from './systems/crew/index.ts';
import { damageOrders } from './systems/damage/index.ts';
import { deckOrders } from './systems/deck/index.ts';
import { directorOrders } from './systems/director/index.ts';
import { flightOrders } from './systems/flight/index.ts';
import { powerOrders } from './systems/power/index.ts';
import { rulesOrders } from './systems/rules/orders.ts';
import { sensorsOrders } from './systems/sensors/index.ts';
import { shipOrders } from './systems/ship/index.ts';
import { weaponsOrders } from './systems/weapons/index.ts';

const HANDLERS: Handlers = { ...shipOrders, ...powerOrders, ...deckOrders, ...flightOrders, ...sensorsOrders, ...weaponsOrders, ...crewOrders, ...damageOrders, ...rulesOrders, ...directorOrders };

/**
 * The only way to change the simulation from outside. A refused order changes nothing at all:
 * no report, no new id, no random draw. Orders are copied on the way in.
 */
export function applyOrder(s: SimState, order: Order, src: OrderSource): OrderResult {
  if (s.outcome) return no(reason('over', 'The watch is over'));
  const h = HANDLERS[order.type] as Handler<Order['type']> | undefined;
  if (!h) return no(reason('unbuilt', 'Not fitted on this ship yet'));
  return h(s, JSON.parse(JSON.stringify(order)) as never, src);
}
