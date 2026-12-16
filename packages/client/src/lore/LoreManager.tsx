/*
 * The campaign page's Lore tab: a list on the left, one line a piece, and
 * the piece picked shown on the right. The GM uploads text (.md, .txt) and
 * pictures, each a piece named after its file (renamable); replaces,
 * deletes, marks guides GM-only; and adds a built-in campaign's lore and
 * maps. Players see what has been shown to them, what they have not opened
 * yet marked new. Revealing is done in play, from the Lore tab beside the log.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { api, lorePictureUrl, type CampaignPackageInfo, type CampaignView, type Lore, type LoreEntry, type Me } from '../api';
import { upload } from '../art';
import { LoreBlocks, parseLore } from './LoreText';
import { LoreViewer, type LoreRef } from './LoreViewer';
import { installPackage } from './packages';
import { loreTitle, type useLore } from './useLore';
import { ask } from '../dialog';

const TEXT = /\.(md|markdown|txt)$/i;

export function LoreManager({ me, view, reload, lore }: { me: Me; view: CampaignView; reload(): Promise<void>; lore: ReturnType<typeof useLore> }) {
  const campaignId = view.campaignId;
  const gm = view.role === 'gm';
  const [picked, setPicked] = useState<number | null>(null);
  const [reading, setReading] = useState<LoreRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [packs, setPacks] = useState<CampaignPackageInfo[] | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<LoreEntry | null>(null);
  const replacer = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (gm)
      api<{ packages: CampaignPackageInfo[] }>('GET', '/packages').then(
        (r) => setPacks(r.packages),
        () => setPacks([]),
      );
  }, [gm]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await f();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      await lore.reload();
    }
  };

  const add = (list: FileList | null) =>
    run(async () => {
      for (const f of Array.from(list ?? [])) {
        if (TEXT.test(f.name)) {
          const body = await f.text();
          await api('POST', `/campaigns/${campaignId}/lore`, { title: loreTitle(f.name, body), body });
        } else if (f.type.startsWith('image/')) {
          await upload(`/campaigns/${campaignId}/lore/picture?title=${encodeURIComponent(loreTitle(f.name))}`, f);
        } else throw new Error(`${f.name}: lore is a text file (.md, .txt) or a picture`);
      }
    });

  const replace = (l: LoreEntry, f: File) =>
    run(async () => {
      if (l.kind === 'text') {
        if (!TEXT.test(f.name)) throw new Error('replace text with a text file (.md, .txt)');
        await api('PUT', `/campaigns/${campaignId}/lore/${l.id}`, { body: await f.text() });
      } else {
        if (!f.type.startsWith('image/')) throw new Error('replace a picture with a picture');
        await upload(`/campaigns/${campaignId}/lore/${l.id}/picture`, f);
      }
    });

  /* A built-in campaign: its lore, then a scene for each of its maps the campaign does not have yet. */
  const addPackage = (p: CampaignPackageInfo) =>
    run(async () => {
      const r = await installPackage(me.accountId, campaignId, p.id, view.scenes);
      await reload();
      setBrowsing(false);
      setNote(
        `Added ${p.title}: ${r.lore} pieces of lore, ${r.opened} new map${r.opened === 1 ? '' : 's'}${r.filled ? `, ${r.filled} map${r.filled === 1 ? '' : 's'} already here set up` : ''}, ${r.encounters} encounter${r.encounters === 1 ? '' : 's'}, ${r.npcs} ${r.npcs === 1 ? 'person' : 'people'}${r.skipped.length ? `; not set up: ${r.skipped.join(', ')}` : ''}.`,
      );
    });

  const toggleGmOnly = (l: LoreEntry) => run(async () => void (await api('PUT', `/campaigns/${campaignId}/lore/${l.id}`, { gmOnly: !l.gmOnly })));
  const startRename = (l: LoreEntry) => {
    setRenaming(l.id);
    setName(l.title);
  };

  const handouts = lore.list.filter((l) => !l.gmOnly);
  const guides = lore.list.filter((l) => l.gmOnly);
  /* The piece shown on the right: the one picked, else the first. */
  const shown = lore.list.find((l) => l.id === picked) ?? handouts[0] ?? guides[0];
  const pick = (l: LoreEntry) => {
    setPicked(l.id);
    setBrowsing(false);
    if (!gm) lore.markSeen(l.id);
  };
  const open = (l: LoreEntry) => {
    if (!gm) lore.markSeen(l.id);
    setReading(l);
  };
  const names = new Map(view.members.map((m) => [m.accountId, m.displayName]));
  const who = (l: LoreEntry) => {
    if (l.gmOnly) return 'GM only';
    if (!gm) return l.revealedAll ? 'shown to everyone' : 'shown to you';
    if (l.revealedAll) return 'shown to all';
    const to = l.revealedTo ?? [];
    if (to.length === 0) return 'not shown';
    return to.length <= 2 ? `shown to ${to.map((id) => names.get(id) ?? 'a player').join(' and ')}` : `shown to ${to.length}`;
  };
  const lit = (l: LoreEntry) => !l.gmOnly && (l.revealedAll || (l.revealedTo?.length ?? 0) > 0);

  const row = (l: LoreEntry) => (
    <li key={l.id} className={`lore-line-row ${shown?.id === l.id ? 'on' : ''}`}>
      {renaming === l.id ? (
        <form
          className="row-actions lore-rename"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api('PUT', `/campaigns/${campaignId}/lore/${l.id}`, { title: name });
              setRenaming(null);
            });
          }}
        >
          <input autoFocus aria-label="Title" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          <button className="primary small" disabled={busy || !name.trim()}>
            Save
          </button>
          <button type="button" className="link" onClick={() => setRenaming(null)}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <button className="lore-pick" aria-pressed={shown?.id === l.id} onClick={() => pick(l)} onDoubleClick={() => open(l)}>
            <span className={`lore-ico ${l.kind}`} aria-hidden>
              {l.kind === 'image' ? '▦' : '❦'}
            </span>
            <span className="lore-line-title">{l.title}</span>
            {!gm && !lore.seen.has(l.id) && <span className="tag lore-new">new</span>}
            {gm && !l.gmOnly && <span className={`lore-lamp ${lit(l) ? 'lit' : ''}`} aria-hidden />}
            <span className="lore-who">{who(l)}</span>
          </button>
          {gm && (
            <span className="lore-icons">
              <button className="icon-btn" title="Rename" aria-label={`Rename ${l.title}`} disabled={busy} onClick={() => startRename(l)}>
                ✎
              </button>
              <button
                className="icon-btn"
                title={l.gmOnly ? 'Make it a handout, to be shown to players' : 'Keep it for the GM (takes it back from the players)'}
                aria-label={l.gmOnly ? `Make ${l.title} a handout` : `Make ${l.title} GM only`}
                disabled={busy}
                onClick={() => void toggleGmOnly(l)}
              >
                ⇄
              </button>
            </span>
          )}
        </>
      )}
    </li>
  );

  return (
    <section className="card camp-pane camp-lore" role="tabpanel">
      <input
        ref={files}
        type="file"
        multiple
        accept=".md,.markdown,.txt,image/*"
        hidden
        onChange={(e) => {
          void add(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replacer}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replaceFor.current) void replace(replaceFor.current, f);
          e.target.value = '';
        }}
      />
      <div className="lore-split">
        <div className="lore-side">
          <h3>
            Lore
            {gm && (
              <button disabled={busy} onClick={() => files.current?.click()} title="Text (.md or .txt: headings, *italic*, **bold**, > letters) or pictures">
                Upload lore…
              </button>
            )}
            {gm && packs && packs.length > 0 && (
              <button className={browsing ? 'pressed' : ''} aria-pressed={browsing} disabled={busy} onClick={() => setBrowsing(!browsing)}>
                Add a built-in campaign…
              </button>
            )}
          </h3>
          {error && <p className="error small">{error}</p>}
          {note && <p className="small">{note}</p>}
          <div className="camp-scroll">
            {lore.list.length === 0 && (
              <p className="muted">{gm ? 'No lore yet: upload handouts and notes, or add a built-in campaign.' : 'Nothing has been shown to you yet.'}</p>
            )}
            {handouts.length > 0 && (
              <>
                <h4>
                  <span>
                    {gm ? 'Handouts' : 'Shown to you'} · {handouts.length}
                  </span>
                  <span className="muted small">{gm ? "reveal in play, from the map's Lore tab" : 'the GM shows more as you play'}</span>
                </h4>
                <ul className="plain lore-lines">{handouts.map(row)}</ul>
              </>
            )}
            {gm && guides.length > 0 && (
              <>
                <h4>
                  <span>GM guides · {guides.length}</span>
                </h4>
                <ul className="plain lore-lines">{guides.map(row)}</ul>
              </>
            )}
          </div>
        </div>
        <div className="lore-preview">
          {browsing && packs ? (
            <Packs packs={packs} busy={busy} onAdd={(p) => void addPackage(p)} onClose={() => setBrowsing(false)} />
          ) : shown ? (
            <>
              <h4>
                <span>{shown.title}</span>
                {gm && <span className="tag">{who(shown)}</span>}
              </h4>
              <Preview campaignId={campaignId} lore={shown} onOpen={() => open(shown)} />
              <div className="row-actions">
                <button disabled={busy} onClick={() => open(shown)}>
                  {shown.kind === 'image' ? 'Show full screen' : 'Open as a book'}
                </button>
                {gm && (
                  <>
                    <button className="link" disabled={busy} onClick={() => startRename(shown)}>
                      Rename
                    </button>
                    <button className="link" disabled={busy} onClick={() => void toggleGmOnly(shown)}>
                      {shown.gmOnly ? 'Make a handout' : 'GM only'}
                    </button>
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        replaceFor.current = shown;
                        if (replacer.current) {
                          replacer.current.accept = shown.kind === 'text' ? '.md,.markdown,.txt' : 'image/*';
                          replacer.current.click();
                        }
                      }}
                    >
                      Replace
                    </button>
                    <button
                      className="link danger-link"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await ask({ title: 'Delete lore', body: `Delete “${shown.title}”? Players it was shown to lose it too.`, ok: 'Delete', danger: true })
                        )
                          void run(async () => void (await api('DELETE', `/campaigns/${campaignId}/lore/${shown.id}`)));
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <p className="muted">Pick a piece of lore to read it here.</p>
          )}
        </div>
      </div>
      {reading && <LoreViewer campaignId={campaignId} lore={reading} onClose={() => setReading(null)} />}
    </section>
  );
}

/** A piece of lore on the page: its text, which scrolls, or its picture fitted. */
function Preview({ campaignId, lore, onOpen }: { campaignId: number; lore: LoreEntry; onOpen(): void }) {
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBody(null);
    setError(null);
    if (lore.kind !== 'text') return;
    let live = true;
    api<Lore>('GET', `/campaigns/${campaignId}/lore/${lore.id}`)
      .then((l) => live && setBody(l.body ?? ''))
      .catch((err) => live && setError((err as Error).message));
    return () => {
      live = false;
    };
  }, [campaignId, lore.id, lore.kind, lore.updated]);
  const blocks = useMemo(() => (body ? parseLore(body) : []), [body]);
  if (lore.kind === 'image')
    return (
      <button className="lore-leaf picture" title="Show full screen" onClick={onOpen}>
        <img src={lorePictureUrl(campaignId, lore.id, lore.updated)} alt={lore.title} />
      </button>
    );
  return (
    <div className="lore-leaf text">
      {error ? <p className="error small">{error}</p> : body === null ? <p className="muted">Opening…</p> : <LoreBlocks blocks={blocks} />}
    </div>
  );
}

/** The built-in campaigns, in place of the preview: each adds its lore, its maps and its prepared fights. */
function Packs({ packs, busy, onAdd, onClose }: { packs: CampaignPackageInfo[]; busy: boolean; onAdd(p: CampaignPackageInfo): void; onClose(): void }) {
  return (
    <>
      <h4>
        <span>Add a built-in campaign</span>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </h4>
      <ul className="plain lore-packs camp-scroll">
        {packs.map((p) => (
          <li key={p.id}>
            <div>
              <b>{p.title}</b> <span className="muted small">levels {p.levels}</span>
            </div>
            <p className="small">{p.summary}</p>
            <p className="muted small">
              {p.lore} pieces of lore (handouts and GM guides), {p.scenes.length} maps, {p.scenes.reduce((n, s) => n + s.encounters, 0)} encounters (their
              monsters placed hidden) and {p.scenes.reduce((n, s) => n + s.npcs, 0)} people to meet. Adding it again brings its lore up to date and sets up any
              of its maps here that have no fights or people yet.
            </p>
            <button className="primary small" disabled={busy} onClick={() => onAdd(p)}>
              Add {p.title}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
