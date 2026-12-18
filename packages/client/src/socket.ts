/* The live feed: one WebSocket, reconnected when it drops, watching one scene. */

import type { Cell } from '@graywatch/engine';
import type { StoredEvent } from './api';
import { noteBuild } from './build';

export interface Mark {
  pos: Cell;
  accountId: number;
  at: number;
}

export interface Feed {
  /** Pings a point on the map for everyone watching. */
  mark(pos: Cell): void;
  close(): void;
}

export function watchScene(
  campaignId: number,
  sceneId: number,
  on: {
    events(events: StoredEvent[]): void;
    reconnect(): void;
    mark(m: Mark): void;
    /** The GM moved the players to this map, or opened or closed the campaign. */
    current(sceneId: number | null, open: boolean): void;
    /** The campaign's lore changed; shown: this player was just shown that piece. */
    lore?(loreId: number, shown: boolean): void;
    /** The GM changed how moves show (the campaign's stored settings, as sent). */
    motion?(motion: unknown): void;
  },
): Feed {
  let ws: WebSocket | null = null;
  let closed = false;
  let delay = 500;
  let opened = false;

  const connect = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      delay = 500;
      ws!.send(JSON.stringify({ op: 'watch', campaignId, sceneId }));
      /* Events may have been missed while disconnected: reload. */
      if (opened) on.reconnect();
      opened = true;
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.op === 'hello') noteBuild(m.build);
      else if (m.op === 'events') on.events(m.events);
      else if (m.op === 'mark') on.mark({ pos: m.pos, accountId: m.accountId, at: Date.now() });
      else if (m.op === 'current' && m.campaignId === campaignId) on.current(m.sceneId, m.open !== false);
      else if (m.op === 'lore' && m.campaignId === campaignId) on.lore?.(m.loreId, m.shown === true);
      else if (m.op === 'motion' && m.campaignId === campaignId) on.motion?.(m.motion);
    };
    ws.onclose = () => {
      if (closed) return;
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10_000);
    };
  };
  connect();
  return {
    mark(pos) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op: 'mark', campaignId, sceneId, pos }));
    },
    close() {
      closed = true;
      ws?.close();
    },
  };
}
