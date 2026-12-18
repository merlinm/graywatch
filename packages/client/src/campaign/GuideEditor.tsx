/*
 * The campaign page's Guide tab, for the GM: what the GM HUD shows in play.
 * Places on the maps (a rectangle in feet, and what is there to do),
 * events to come, the people met (as their tokens are named) and puzzles.
 * Edited here as a draft, then saved whole.
 */

import { useEffect, useState } from 'react';
import type { CampaignGuide, GuideArea, GuideEvent, GuideNpc, GuidePuzzle } from '@graywatch/engine';
import { api, type CampaignView } from '../api';
import { ask } from '../dialog';

type Kind = 'areas' | 'events' | 'npcs' | 'puzzles';
const KINDS: { kind: Kind; label: string; one: string }[] = [
  { kind: 'areas', label: 'Places', one: 'place' },
  { kind: 'events', label: 'Events', one: 'event' },
  { kind: 'npcs', label: 'NPCs', one: 'NPC' },
  { kind: 'puzzles', label: 'Puzzles', one: 'puzzle' },
];

/** A new entry's id: its kind and the next number free among them (ids only need be unique in the guide). */
function nextId(g: CampaignGuide, kind: Kind): string {
  const stem = KINDS.find((k) => k.kind === kind)!.one;
  const taken = new Set(g[kind].map((x) => x.id));
  let n = g[kind].length + 1;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

function blank(g: CampaignGuide, kind: Kind): GuideArea | GuideEvent | GuideNpc | GuidePuzzle {
  const id = nextId(g, kind);
  if (kind === 'areas') return { id, scene: '', name: 'New place', x: 0, y: 0, w: 20, h: 20, todo: '' };
  if (kind === 'events') return { id, title: 'New event', when: '', details: '', done: false, after: [] };
  if (kind === 'npcs') return { id, name: 'New person', scene: '', role: '', info: '', dialog: '' };
  return { id, name: 'New puzzle', scene: '', details: '', solution: '', hints: '' };
}

const titleOf = (x: { name?: string; title?: string }) => x.name ?? x.title ?? '';

export function GuideEditor({ view }: { view: CampaignView }) {
  const campaignId = view.campaignId;
  const [saved, setSaved] = useState<CampaignGuide | null>(null);
  const [draft, setDraft] = useState<CampaignGuide | null>(null);
  const [kind, setKind] = useState<Kind>('areas');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    api<{ guide: CampaignGuide }>('GET', `/campaigns/${campaignId}/guide`).then(
      (r) => {
        setSaved(r.guide);
        setDraft(r.guide);
      },
      (e: Error) => setError(e.message),
    );
  }, [campaignId]);

  if (!draft || !saved) return <section className="card camp-pane">{error ? <p className="error">{error}</p> : <p className="loading">Loading…</p>}</section>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const list = draft[kind] as (GuideArea | GuideEvent | GuideNpc | GuidePuzzle)[];
  const setItem = (id: string, patch: Record<string, unknown>) =>
    setDraft({ ...draft, [kind]: list.map((x) => (x.id === id ? { ...x, ...patch } : x)) } as CampaignGuide);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ guide: CampaignGuide }>('PUT', `/campaigns/${campaignId}/guide`, { guide: draft });
      setSaved(r.guide);
      setDraft(r.guide);
      setNote('Saved.');
      setTimeout(() => setNote(null), 2000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const maps = [...new Set(view.scenes.map((s) => s.name))];
  /* The map an entry is on: any map, or one of this campaign's by name (one no longer here stays listed). */
  const mapPick = (value: string, onChange: (v: string) => void) => (
    <label>
      Map
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any map</option>
        {[...maps, ...(value && !maps.includes(value) ? [value] : [])].map((m) => (
          <option key={m} value={m}>
            {m}
            {maps.includes(m) ? '' : ' (not in this campaign)'}
          </option>
        ))}
      </select>
    </label>
  );
  const text = (label: string, value: string, onChange: (v: string) => void, rows = 0, hint?: string) => (
    <label className={rows ? 'wide' : ''}>
      {label}
      {rows ? (
        <textarea rows={rows} value={value} placeholder={hint} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input value={value} placeholder={hint} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
  /*
   * The events one comes after: each as a chip to take off, and a list to add another. Left out of the
   * list: itself, those already picked, and those that come (in any chain) after it, which would loop.
   */
  const afterPick = (e: GuideEvent) => {
    const later = new Set<string>([e.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const y of draft.events)
        if (!later.has(y.id) && y.after.some((id) => later.has(id))) {
          later.add(y.id);
          grew = true;
        }
    }
    const can = draft.events.filter((y) => !later.has(y.id) && !e.after.includes(y.id));
    const nameOf = (id: string) => draft.events.find((y) => y.id === id)?.title ?? id;
    return (
      <div className="guide-after">
        <span>Comes after</span>
        <span className="guide-chips">
          {e.after.length === 0 && <i className="muted small">nothing: it can come any time</i>}
          {e.after.map((id) => (
            <span key={id} className="guide-chip">
              {nameOf(id)}
              <button
                type="button"
                className="link"
                aria-label={`Not after ${nameOf(id)}`}
                onClick={() => setItem(e.id, { after: e.after.filter((a) => a !== id) })}
              >
                ×
              </button>
            </span>
          ))}
        </span>
        {can.length > 0 && (
          <select
            aria-label="Add an event it comes after"
            value=""
            onChange={(ev) => ev.target.value && setItem(e.id, { after: [...e.after, ev.target.value] })}
          >
            <option value="">Add an event it comes after…</option>
            {can.map((y) => (
              <option key={y.id} value={y.id}>
                {y.title}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  };
  const feet = (label: string, value: number, onChange: (v: number) => void) => (
    <label className="feet">
      {label}
      <input type="number" min={0} step={5} value={value} onChange={(e) => onChange(Math.max(0, Math.round(+e.target.value || 0)))} />
    </label>
  );

  return (
    <section className="card camp-pane guide-editor" role="tabpanel">
      <p className="small muted">
        What the GM HUD shows in play (press C on a map). Places light up on their map; people tie to tokens of the same name. Markdown works in the longer
        fields.
      </p>
      <div className="hud-tabs" role="tablist">
        {KINDS.map((k) => (
          <button key={k.kind} role="tab" aria-selected={kind === k.kind} className={kind === k.kind ? 'on' : ''} onClick={() => setKind(k.kind)}>
            {k.label} <small>{draft[k.kind].length}</small>
          </button>
        ))}
      </div>
      <div className="guide-list">
        {list.length === 0 && <p className="muted small">None yet.</p>}
        {list.map((x) => (
          <div key={x.id} className={`guide-item ${open === x.id ? 'open' : ''}`}>
            <button type="button" className="guide-item-head" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>
              <b>{titleOf(x) || '(untitled)'}</b>
              <small>
                {'scene' in x && x.scene ? x.scene : ''}
                {'when' in x && x.when ? x.when : ''}
                {'done' in x && x.done ? ' · done' : ''}
              </small>
              <span>{open === x.id ? '▾' : '▸'}</span>
            </button>
            {open === x.id && (
              <div className="guide-form">
                {kind === 'areas' &&
                  (() => {
                    const a = x as GuideArea;
                    return (
                      <>
                        {text('Name', a.name, (v) => setItem(a.id, { name: v }))}
                        {mapPick(a.scene, (v) => setItem(a.id, { scene: v }))}
                        <div className="guide-feet">
                          {feet('From left (ft)', a.x, (v) => setItem(a.id, { x: v }))}
                          {feet('From top (ft)', a.y, (v) => setItem(a.id, { y: v }))}
                          {feet('Width (ft)', a.w, (v) => setItem(a.id, { w: v }))}
                          {feet('Height (ft)', a.h, (v) => setItem(a.id, { h: v }))}
                        </div>
                        {text('Things to do and find', a.todo, (v) => setItem(a.id, { todo: v }), 5, '- Search the altar (DC 13 Investigation): a silver key')}
                      </>
                    );
                  })()}
                {kind === 'events' &&
                  (() => {
                    const e = x as GuideEvent;
                    return (
                      <>
                        {text('Title', e.title, (v) => setItem(e.id, { title: v }))}
                        {text('When', e.when, (v) => setItem(e.id, { when: v }), 0, 'the second night')}
                        {text('What happens', e.details, (v) => setItem(e.id, { details: v }), 5)}
                        {afterPick(e)}
                        <label className="check">
                          <input type="checkbox" checked={e.done} onChange={(ev) => setItem(e.id, { done: ev.target.checked })} /> Done
                        </label>
                      </>
                    );
                  })()}
                {kind === 'npcs' &&
                  (() => {
                    const n = x as GuideNpc;
                    return (
                      <>
                        {text('Name (as the token is named)', n.name, (v) => setItem(n.id, { name: v }))}
                        {mapPick(n.scene, (v) => setItem(n.id, { scene: v }))}
                        {text('Role', n.role, (v) => setItem(n.id, { role: v }), 0, 'the reeve of Millrace')}
                        {text('What the GM knows', n.info, (v) => setItem(n.id, { info: v }), 4)}
                        {text('Dialog guide', n.dialog, (v) => setItem(n.id, { dialog: v }), 5, 'How they speak; what they say, and what they hold back.')}
                      </>
                    );
                  })()}
                {kind === 'puzzles' &&
                  (() => {
                    const p = x as GuidePuzzle;
                    return (
                      <>
                        {text('Name', p.name, (v) => setItem(p.id, { name: v }))}
                        {mapPick(p.scene, (v) => setItem(p.id, { scene: v }))}
                        {text('The puzzle, as put to the players', p.details, (v) => setItem(p.id, { details: v }), 4)}
                        {text('Hints', p.hints, (v) => setItem(p.id, { hints: v }), 3)}
                        {text('Solution', p.solution, (v) => setItem(p.id, { solution: v }), 3)}
                      </>
                    );
                  })()}
                <div className="guide-item-foot">
                  <button
                    type="button"
                    className="danger"
                    onClick={async () => {
                      if (!(await ask({ title: `Remove ${titleOf(x) || 'this'} from the guide?`, body: 'It goes when you save.', ok: 'Remove', danger: true })))
                        return;
                      {
                        const left = { ...draft, [kind]: list.filter((y) => y.id !== x.id) } as CampaignGuide;
                        /* An event removed: the events that came after it no longer wait on it. */
                        if (kind === 'events')
                          left.events = left.events.map((y) => (y.after.includes(x.id) ? { ...y, after: y.after.filter((id) => id !== x.id) } : y));
                        setDraft(left);
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="guide-bar">
        <button
          type="button"
          onClick={() => {
            const fresh = blank(draft, kind);
            setDraft({ ...draft, [kind]: [...list, fresh] } as CampaignGuide);
            setOpen(fresh.id);
          }}
        >
          + Add a {KINDS.find((k) => k.kind === kind)!.one}
        </button>
        <span className="grow" />
        {error && <span className="error">{error}</span>}
        {note && <span className="muted">{note}</span>}
        <button type="button" disabled={!dirty || busy} onClick={() => setDraft(saved)}>
          Undo changes
        </button>
        <button type="button" className="primary" disabled={!dirty || busy} onClick={() => void save()}>
          Save
        </button>
      </div>
    </section>
  );
}
