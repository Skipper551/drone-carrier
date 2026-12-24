import type { OrderOf, Order, OrderResult, OrderSource, Reason, SimState } from '../types.ts';

export type Handler<K extends Order['type']> = (s: SimState, o: OrderOf<K>, src: OrderSource) => OrderResult;
export type Handlers = { [K in Order['type']]?: Handler<K> };

export const OK: OrderResult = { ok: true };
export const no = (r: Reason): OrderResult => ({ ok: false, reason: r });
