/*
 * The GM's token repository: the SRD monsters and the GM's own tokens,
 * searchable. Picking one arms placement: each click on the map places
 * another (Escape or picking it again stops). The GM's own tokens can be
 * renamed, re-statted, given a picture or deleted; an SRD monster can be
 * copied into them to change it.
 */

import { MONSTERS, monsterInit, type MonsterDef, type MonsterInit } from '@graywatch/engine';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type LibraryToken } from '../api';
import { libraryArtUrl, pickImage, upload } from '../art';
import { BUILTIN_ART } from '../builtinArt';

/** What a click on the map places. */
export interface Placing {
  key: string;
  label: string;
  stats: MonsterInit;
  /** A picture the campaign already has (built-in art, or a library picture once imported). */
  art: string | null;
  /** A library picture still to be copied into the campaign on the first placement. */
  libraryAsset: number | null;
  hidden: boolean;
}

const srdStats = (m: MonsterDef): MonsterInit => {
  const { id: _id, ...stats } = monsterInit(m, { id: 'x' });
  return stats;
};

export function Tokens({
  accountId,
  reloadKey,
  placing,
  onPlace,
  onError,
}: {
  accountId: number;
  /** Changes when a token was saved to the library from elsewhere (the map). */
  reloadKey: number;
  placing: Placing | null;
  onPlace(p: Placing | null): void;
  onError(message: string): void;
}) {
  const [mine, setMine] = useState<LibraryToken[] | null>(null);
  const [q, setQ] = useState('');
  const [hidden, setHidden] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  const load = useCallback(() => api<LibraryToken[]>('GET', '/library/tokens').then(setMine, (e: Error) => onError(e.message)), [onError]);
  useEffect(() => void load(), [load, reloadKey]);

  const match = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase());
  const own = useMemo(() => (mine ?? []).filter((t) => match(t.name)), [mine, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const srd = useMemo(() => MONSTERS.filter((m) => match(m.name)), [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const arm = (p: Omit<Placing, 'hidden'>) => onPlace(placing?.key === p.key ? null : { ...p, hidden });
  const toggleHidden = (on: boolean) => {
    setHidden(on);
    if (placing) onPlace({ ...placing, hidden: on });
  };
  const act = async (f: () => Promise<unknown>) => {
    try {
      await f();
      await load();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const ownStats = (t: LibraryToken): MonsterInit => ({ ...(t.stats as unknown as MonsterInit), name: t.name, sourceRef: `lib:${accountId}:${t.tokenId}` });
  const save = (t: LibraryToken, patch: Partial<LibraryToken>) =>
    act(() =>
      api('PUT', `/library/tokens/${t.tokenId}`, {
        name: patch.name ?? t.name,
        stats: patch.stats ?? t.stats,
        artAssetId: patch.artAssetId === undefined ? t.artAssetId : patch.artAssetId,
      }),
    );

  return (
    <div className="tokens">
      <input
        className="token-search"
        type="search"
        placeholder="Search tokens…"
        aria-label="Search tokens"
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
      />
      <div className="token-bar">
        <label>
          <input type="checkbox" checked={hidden} onChange={(e) => toggleHidden(e.currentTarget.checked)} /> place hidden
        </label>
        {placing ? (
          <span className="placing-note">
            Placing <b>{placing.label}</b>: click the map ·{' '}
            <button className="link" onClick={() => onPlace(null)}>
              stop
            </button>
          </span>
        ) : (
          <span className="muted">Pick a token, then click the map.</span>
        )}
      </div>

      <h3>My tokens</h3>
      {mine === null && <p className="muted">Loading…</p>}
      {mine && !mine.length && <p className="muted">None yet: copy an SRD monster below, or right-click a monster on the map and save it here.</p>}
      {mine && mine.length > 0 && !own.length && <p className="muted">No match.</p>}
      <ul className="rows">
        {own.map((t) => {
          const key = `lib:${t.tokenId}`;
          const s = t.stats as Partial<MonsterInit>;
          return (
            <li key={key} className={placing?.key === key ? 'active' : ''}>
              <button className="row token-row" onClick={() => arm({ key, label: t.name, stats: ownStats(t), art: null, libraryAsset: t.artAssetId })}>
                <Thumb url={t.artAssetId ? libraryArtUrl(t.artAssetId) : null} name={t.name} />
                <span className="row-name">{t.name}</span>
                <span className="row-sub">
                  AC {s.ac} · {s.maxHp} HP · {s.speedFt} ft
                </span>
              </button>
              <span className="row-links">
                <button className="link" onClick={() => setEditing(editing === t.tokenId ? null : t.tokenId)}>
                  edit
                </button>
                <button
                  className="link"
                  onClick={async () => {
                    const file = await pickImage();
                    if (file) await act(async () => save(t, { artAssetId: (await upload<{ assetId: number }>('/library/assets', file)).assetId }));
                  }}
                >
                  picture
                </button>
                <button
                  className="link"
                  onClick={() =>
                    confirm(`Delete ${t.name} from your tokens? Tokens already on maps stay.`) && act(() => api('DELETE', `/library/tokens/${t.tokenId}`))
                  }
                >
                  delete
                </button>
              </span>
              {editing === t.tokenId && (
                <StatsForm
                  token={t}
                  onCancel={() => setEditing(null)}
                  onSave={async (name, stats) => {
                    await save(t, { name, stats });
                    setEditing(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>

      <h3>SRD monsters</h3>
      {!srd.length && <p className="muted">No match.</p>}
      <ul className="rows">
        {srd.map((m) => {
          const key = m.id;
          const art = BUILTIN_ART[m.id] ?? null;
          return (
            <li key={key} className={placing?.key === key ? 'active' : ''}>
              <button className="row token-row" onClick={() => arm({ key, label: m.name, stats: srdStats(m), art, libraryAsset: null })}>
                <Thumb url={art ? `/art/${art.slice(8)}` : null} name={m.name} />
                <span className="row-name">{m.name}</span>
                <span className="row-sub">
                  CR {m.cr} · {m.size} · AC {m.ac} · {m.hp} HP
                </span>
              </button>
              <span className="row-links">
                <button
                  className="link"
                  title="Copy into your tokens to change it"
                  onClick={() => act(() => api('POST', '/library/tokens', { name: m.name, stats: srdStats(m) }))}
                >
                  copy
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Thumb({ url, name }: { url: string | null; name: string }) {
  return url ? <img className="token-thumb" src={url} alt="" /> : <span className="token-thumb plain">{name.slice(0, 2)}</span>;
}

/* A library token's name and main numbers. */
function StatsForm({ token, onSave, onCancel }: { token: LibraryToken; onSave(name: string, stats: Record<string, unknown>): void; onCancel(): void }) {
  const s = token.stats as Record<string, number>;
  const [f, setF] = useState({ name: token.name, ac: String(s.ac ?? 10), maxHp: String(s.maxHp ?? 1), speedFt: String(s.speedFt ?? 30) });
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.currentTarget.value }) });
  const nums = { ac: Number(f.ac), maxHp: Number(f.maxHp), speedFt: Number(f.speedFt) };
  const ok = f.name.trim() && Object.values(nums).every((n) => Number.isInteger(n) && n >= 0) && nums.maxHp >= 1;
  return (
    <form
      className="npc-edit"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave(f.name.trim(), { ...token.stats, ...nums });
      }}
    >
      <label className="wide">
        Name
        <input {...field('name')} maxLength={120} />
      </label>
      <label>
        AC
        <input type="number" min={0} {...field('ac')} />
      </label>
      <label>
        Max HP
        <input type="number" min={1} {...field('maxHp')} />
      </label>
      <label>
        Speed (ft)
        <input type="number" min={0} step={5} {...field('speedFt')} />
      </label>
      <div className="buttons wide">
        <button className="primary" disabled={!ok}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
