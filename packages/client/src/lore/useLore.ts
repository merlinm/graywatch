/* A campaign's lore list, read again when it changes, and which pieces this browser has opened (for the "new" dot). */

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type LoreEntry } from '../api';

const seenKey = (campaignId: number, accountId: number) => `graywatch.lore-seen.${accountId}.${campaignId}`;

export function useLore(campaignId: number, accountId: number) {
  const [list, setList] = useState<LoreEntry[]>([]);
  const [seen, setSeen] = useState<Set<number>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(seenKey(campaignId, accountId)) ?? '[]') as number[]);
    } catch {
      return new Set();
    }
  });
  const latest = useRef<LoreEntry[]>([]);
  const reload = useCallback(async (): Promise<LoreEntry[]> => {
    try {
      const r = await api<{ lore: LoreEntry[] }>('GET', `/campaigns/${campaignId}/lore`);
      latest.current = r.lore;
      setList(r.lore);
      return r.lore;
    } catch {
      return latest.current;
    }
  }, [campaignId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const markSeen = useCallback(
    (id: number) =>
      setSeen((s) => {
        if (s.has(id)) return s;
        const next = new Set(s).add(id);
        localStorage.setItem(seenKey(campaignId, accountId), JSON.stringify([...next]));
        return next;
      }),
    [campaignId, accountId],
  );
  return { list, seen, reload, markSeen };
}

/** A text file's title: its first `# ` heading, else its file name without number or extension (as the server does). */
export function loreTitle(fileName: string, text?: string): string {
  const h = text && /^#\s+(.+?)\s*#*\s*$/m.exec(text);
  if (h) return h[1]!.slice(0, 120);
  const base = fileName
    .replace(/\.[^.]*$/, '')
    .replace(/^\d+[-_ ]+/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120) || 'Lore';
}
