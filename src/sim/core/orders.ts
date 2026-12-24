import type { OrderOf, Order, OrderResult, OrderSource, Reason, SimState } from '../types.ts';

export type Handler<K extends Order['type']> = (s: SimState, o: OrderOf<K>, src: OrderSource) => OrderResult;
export type Handlers = { [K in Order['type']]?: Handler<K> };

export const OK: OrderResult = { ok: true };
export const no = (r: Reason): OrderResult => ({ ok: false, reason: r });
/** Orders pass through JSON, which turns NaN and Infinity into null. */
export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
