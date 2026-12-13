/*
 * The campaign page's lore: the GM uploads text (.md, .txt) and pictures,
 * each becoming a piece named after its file (renamable); replaces, deletes,
 * previews; marks guides GM-only; and adds a built-in campaign's lore and
 * maps. Players see what has been shown to them. Revealing is done in play,
 * from the Lore tab beside the log.
 */

import { useEffect, useRef, useState } from 'react';
import { api, lorePictureUrl, session, type CampaignPackageInfo, type CampaignView, type LoreEntry, type Me } from '../api';
import { upload } from '../art';
import { LoreViewer, type LoreRef } from './LoreViewer';
import { loreTitle, useLore } from './useLore';

const TEXT = /\.(md|markdown|txt)$/i;

export function LoreManager({ me, view, reload }: { me: Me; view: CampaignView; reload(): Promise<void> }) {
  const campaignId = view.campaignId;
  const gm = view.role === 'gm';
  const lore = useLore(campaignId, me.accountId);
  const [reading, setReading] = useState<LoreRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [packs, setPacks] = useState<CampaignPackageInfo[] | null>(null);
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
      const r = await api<{ lore: number; scenes: { name: string; library: string }[] }>('POST', `/campaigns/${campaignId}/packages/${p.id}`);
      const have = new Set(view.scenes.map((s) => s.name));
      const skipped: string[] = [];
      let opened = 0;
      for (const s of r.scenes) {
        if (have.has(s.name)) continue;
        const res = await session.submit(me.accountId, { campaignId, newScene: true }, { type: 'scene.open', name: s.name, library: s.library } as never);
        if (res.ok) opened++;
        else skipped.push(s.name);
      }
      await reload();
      setNote(
        `Added ${p.title}: ${r.lore} pieces of lore, ${opened} new map${opened === 1 ? '' : 's'}${skipped.length ? `; not opened: ${skipped.join(', ')}` : ''}.`,
      );
    });

  const handouts = lore.list.filter((l) => !l.gmOnly);
  const guides = lore.list.filter((l) => l.gmOnly);
  const row = (l: LoreEntry) => (
    <li key={l.id} className="lore-mrow">
      <button className="lore-open" title="Preview" onClick={() => setReading(l)}>
        {l.kind === 'image' ? (
          <img className="lore-thumb" src={lorePictureUrl(campaignId, l.id, l.updated)} alt="" loading="lazy" />
        ) : (
          <span className="lore-thumb book" aria-hidden>
            📖
          </span>
        )}
      </button>
      {renaming === l.id ? (
        <form
          className="row-actions"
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
        <span className="lore-title">
          {l.title}
          {gm && (
            <span className="muted small lore-who">
              {l.gmOnly ? 'GM only' : l.revealedAll ? 'shown to all' : l.revealedTo?.length ? `shown to ${l.revealedTo.length}` : 'not shown'}
            </span>
          )}
        </span>
      )}
      {gm && renaming !== l.id && (
        <span className="lore-acts">
          <button
            className="link"
            onClick={() => {
              setRenaming(l.id);
              setName(l.title);
            }}
          >
            Rename
          </button>
          <button
            className="link"
            title={l.gmOnly ? 'Let it be shown to players' : 'Keep it for the GM (takes it back from the players)'}
            disabled={busy}
            onClick={() => void run(async () => void (await api('PUT', `/campaigns/${campaignId}/lore/${l.id}`, { gmOnly: !l.gmOnly })))}
          >
            {l.gmOnly ? 'Make a handout' : 'Make GM only'}
          </button>
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              replaceFor.current = l;
              if (replacer.current) {
                replacer.current.accept = l.kind === 'text' ? '.md,.markdown,.txt' : 'image/*';
                replacer.current.click();
              }
            }}
          >
            Replace
          </button>
          <button
            className="link danger-link"
            disabled={busy}
            onClick={() => {
              if (confirm(`Delete “${l.title}”? Players it was shown to lose it too.`))
                void run(async () => void (await api('DELETE', `/campaigns/${campaignId}/lore/${l.id}`)));
            }}
          >
            Delete
          </button>
        </span>
      )}
    </li>
  );

  return (
    <section className="card camp-lore">
      <h3>
        Lore
        {gm && (
          <button disabled={busy} onClick={() => files.current?.click()}>
            Upload lore…
          </button>
        )}
      </h3>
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
      {error && <p className="error small">{error}</p>}
      {note && <p className="small">{note}</p>}
      {gm && (
        <p className="muted small">
          Handouts and background for the table: text (.md or .txt: headings, *italic*, **bold**, &gt; letters) or pictures. Reveal them in play, from the Lore
          tab beside the log.
        </p>
      )}
      {lore.list.length === 0 && <p className="muted">{gm ? 'No lore yet.' : 'Nothing has been shown to you yet.'}</p>}
      {handouts.length > 0 && <ul className="plain lore-mlist">{handouts.map(row)}</ul>}
      {gm && guides.length > 0 && (
        <>
          <h4>GM only</h4>
          <ul className="plain lore-mlist">{guides.map(row)}</ul>
        </>
      )}
      {gm && packs && packs.length > 0 && (
        <details className="lore-packs">
          <summary>Add a built-in campaign…</summary>
          <ul className="plain">
            {packs.map((p) => (
              <li key={p.id}>
                <div>
                  <b>{p.title}</b> <span className="muted small">levels {p.levels}</span>
                </div>
                <p className="small">{p.summary}</p>
                <p className="muted small">
                  {p.lore} pieces of lore (handouts and GM guides) and {p.scenes.length} maps. Adding it again brings its lore up to date.
                </p>
                <button className="primary small" disabled={busy} onClick={() => void addPackage(p)}>
                  Add {p.title}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {reading && <LoreViewer campaignId={campaignId} lore={reading} onClose={() => setReading(null)} />}
    </section>
  );
}
