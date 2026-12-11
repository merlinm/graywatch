/* The live feed: one WebSocket, reconnected when it drops, watching one scene. */

import type { StoredEvent } from './api';

export interface Feed {
  close(): void;
}

export function watchScene(campaignId: number, sceneId: number, onEvents: (events: StoredEvent[]) => void, onReconnect: () => void): Feed {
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
      if (opened) onReconnect();
      opened = true;
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.op === 'events') onEvents(m.events);
    };
    ws.onclose = () => {
      if (closed) return;
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10_000);
    };
  };
  connect();
  return {
    close() {
      closed = true;
      ws?.close();
    },
  };
}
