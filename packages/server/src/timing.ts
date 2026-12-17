/*
 * A request's timing, for its Server-Timing header (the browser's network
 * panel shows it): time spent waiting on the database and how many
 * queries that took, the stages of its own work, and time in all.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

export const timing = new AsyncLocalStorage<{ t0: number; db: number; n: number; each: string[] }>();

/** A stage of the request's own work, from `since` (performance.now()) until now: shown on its own line. */
export function stage(name: string, since: number): void {
  timing.getStore()?.each.push(`${name};dur=${(performance.now() - since).toFixed(1)}`);
}
