/*
 * Library › Homebrew: content a player adds for their own use (for now,
 * classes; races later), written in the homebrew format
 * (docs/homebrew-format.md). A file is dropped or chosen; the server checks
 * it and answers with a report: what plays by itself, what goes to the GM,
 * companions, warnings, or the problems that kept it out.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ClassReport, CompanionReport } from '@graywatch/engine';
import { api } from '../api';
import { Emblem, emblemGlow } from './Emblem';
import { FORMAT_URL, listMyClasses, type UploadedClassEntry } from './MyClasses';

type UploadResult = { ok: true; key: string; id: string; name: string; version: number; report: ClassReport } | { ok: false; report: ClassReport };

/** Where a problem is, in words, from the file itself: "Level 1 › Forge Hound › actCost". */
export function pathWords(file: unknown, path: string): string {
  const steps = path.match(/[^.[\]]+/g) ?? [];
  const out: string[] = [];
  let at: unknown = file;
  for (let i = 0; i < steps.length; i++) {
    const k = steps[i]!;
    const next = at && typeof at === 'object' ? (at as Record<string, unknown>)[k] : undefined;
    if (k === 'levels' && steps[i + 1] && /^\d+$/.test(steps[i + 1]!)) {
      out.push(`Level ${steps[i + 1]}`);
      at = next && typeof next === 'object' ? (next as Record<string, unknown>)[steps[i + 1]!] : undefined;
      i++;
      continue;
    }
    at = next;
    const named = at && typeof at === 'object' && typeof (at as { name?: unknown }).name === 'string' ? (at as { name: string }).name : null;
    if (named && named.toLowerCase() !== out[out.length - 1]?.toLowerCase()) out.push(named);
    else if (named) continue;
    else if (!/^\d+$/.test(k) && !['options', 'subclass'].includes(k)) out.push(k);
  }
  return out.join(' › ') || path;
}

/** The drop box: drop a file on it or choose one; it is read as JSON and sent. */
function DropBox({ onDone }: { onDone(r: UploadResult, file: unknown, fileName: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      let file: unknown;
      try {
        file = JSON.parse(await f.text());
      } catch {
        throw new Error(`${f.name} is not JSON: a homebrew file is a JSON file in the homebrew format`);
      }
      onDone(await api<UploadResult>('POST', '/classes', { file }), file, f.name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div
      className={`hb-drop ${over ? 'over' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files[0]);
      }}
    >
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
      </svg>
      <div className="hb-drop-title">{busy ? 'Reading the file…' : 'Drop a homebrew file here'}</div>
      <div className="muted small">
        a <code>.json</code> file in the homebrew format
      </div>
      <button type="button" className="primary" disabled={busy} onClick={() => input.current?.click()}>
        Choose a file…
      </button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void send(e.target.files?.[0])} />
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Companion({ c }: { c: CompanionReport }) {
  return (
    <div className="card hb-companion">
      <div className="hb-companion-head">
        <i className="dot party" />
        <div>
          <div className="hb-h">{c.name}</div>
          <div className="muted small">
            {c.kind} · {c.feature}, level {c.level}
            {c.subclass ? ` (${c.subclass})` : ''}
          </div>
        </div>
      </div>
      <div className="hb-stats">
        <div>
          <b>{c.ac}</b>
          <span>AC</span>
        </div>
        <div>
          <b>{c.hp}</b>
          <span>HP</span>
        </div>
        <div>
          <b>{c.speed}</b>
          <span>speed</span>
        </div>
      </div>
      <ul className="hb-lines">
        {c.attacks.map((a, i) => (
          <li key={`a${i}`}>{a}</li>
        ))}
        {c.notes.map((n, i) => (
          <li key={`n${i}`} className="muted">
            {n}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What came of an upload: kept (with the report) or not (with the problems, in words). */
function Result({ r, file, fileName, onClose }: { r: UploadResult; file: unknown; fileName: string; onClose(): void }) {
  const rep = r.report;
  const [copied, setCopied] = useState(false);
  if (!r.ok) {
    const copy = () => {
      const text = rep.problems.map((p) => `${pathWords(file, p.path)} (${p.path}): ${p.message}`).join('\n');
      void navigator.clipboard?.writeText(text).then(() => setCopied(true));
    };
    return (
      <section className="hb-result">
        <div className="card hb-bar bad">
          <div className="hb-bar-text">
            <div className="hb-bar-title">That file could not be used: nothing was kept</div>
            <div className="muted small">
              {fileName} · {rep.problems.length} problem{rep.problems.length === 1 ? '' : 's'} to fix. Anything you uploaded before is unchanged.
            </div>
          </div>
          <button type="button" onClick={copy}>
            {copied ? 'Copied' : 'Copy the problems'}
          </button>
          <button type="button" className="link" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="hb-cols">
          <div className="card hb-panel">
            <div className="hb-h bad">Problems</div>
            {rep.problems.map((p, i) => (
              <div key={i} className="hb-item">
                <b>{pathWords(file, p.path)}</b>
                <div>{p.message}</div>
                <code className="hb-path">{p.path}</code>
              </div>
            ))}
          </div>
          <div className="card hb-panel">
            <div className="hb-h">Fixing it with Claude</div>
            <p>Copy the problems and paste them into the chat where the file was made, with the format guide. Claude fixes the file; drop the new one here.</p>
            <p className="muted small">Each problem gives where it is in the file (the grey line) and what would fit there.</p>
          </div>
        </div>
      </section>
    );
  }
  const features = [
    ...rep.automated.map((a) => ({ ...a, tag: 'plays' as const, words: a.how })),
    ...rep.gm.map((a) => ({ ...a, tag: 'gm' as const, words: a.note ?? '' })),
  ].sort((a, b) => a.level - b.level);
  const companionNames = new Set((rep.companions ?? []).map((c) => c.feature));
  return (
    <section className="hb-result">
      <div className="card hb-bar ok">
        <div className="hb-bar-text">
          <div className="hb-bar-title">
            <b>{r.name}</b> is kept{r.version > 1 ? ` as version ${r.version}` : ''}
          </div>
          {r.version > 1 && <div className="muted small">Characters on an earlier version keep it until they move up from their page.</div>}
        </div>
        <a className="button" href={`#/homebrew/classes/${r.key}`}>
          Open the class
        </a>
        <a className="button primary" href="#/">
          Make a character
        </a>
        <button type="button" className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="hb-counts">
        <div className="card">
          <b className="plays">{rep.automated.length}</b>plays by itself
        </div>
        <div className="card">
          <b className="gm">{rep.gm.length}</b>With GM
        </div>
        <div className="card">
          <b className="comp">{rep.companions?.length ?? 0}</b>companion{rep.companions?.length === 1 ? '' : 's'}
        </div>
        <div className="card">
          <b className="warn">{rep.warnings.length}</b>warning{rep.warnings.length === 1 ? '' : 's'}
        </div>
      </div>
      <div className="hb-cols">
        <div className="card hb-panel">
          <div className="hb-h">Level by level</div>
          {features.map((f, i) => (
            <div key={i} className="hb-feat">
              <span className="muted">{f.level}</span>
              <span>
                <b>{f.name}</b>
                {f.subclass ? <span className="muted"> ({f.subclass})</span> : null}
                {f.words && !companionNames.has(f.name) ? <span className="muted"> · {f.words}</span> : null}
              </span>
              <span className={`hb-tag ${companionNames.has(f.name) ? 'comp' : f.tag}`}>
                {companionNames.has(f.name) ? 'companion' : f.tag === 'plays' ? 'plays' : 'With GM'}
              </span>
            </div>
          ))}
        </div>
        <div className="hb-side">
          {(rep.companions ?? []).map((c, i) => (
            <Companion key={i} c={c} />
          ))}
          {rep.warnings.length > 0 && (
            <div className="card hb-panel">
              <div className="hb-h warn">Warning{rep.warnings.length === 1 ? '' : 's'}</div>
              {rep.warnings.map((w, i) => (
                <div key={i} className="hb-item">
                  <b>{pathWords(file, w.path)}</b>
                  <div>{w.message}</div>
                  <code className="hb-path">{w.path}</code>
                </div>
              ))}
            </div>
          )}
          {rep.gm.length > 0 && (
            <div className="card hb-panel">
              <div className="hb-h">With GM</div>
              <p className="small">On the sheet these get a button that spends what they cost and tells the table; the GM rules on the rest.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Library › Homebrew. */
export function HomebrewPage() {
  const [list, setList] = useState<UploadedClassEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ r: UploadResult; file: unknown; fileName: string } | null>(null);
  const load = () =>
    listMyClasses().then(
      (l) => setList(l),
      (e: Error) => setError(e.message),
    );
  useEffect(() => void load(), []);
  return (
    <div className="page lore-page homebrew">
      <div className="hb-title">
        <h1>Homebrew content</h1>
        <span className="muted">Your own classes, written up for Graywatch</span>
      </div>
      <div className="hb-cols top">
        <div className="card hb-panel">
          <DropBox
            onDone={(r, file, fileName) => {
              setLast({ r, file, fileName });
              if (r.ok) void load();
            }}
          />
          <p className="small">
            Homebrew you upload is yours alone: only your characters can take it, and you answer for what you upload. Uploading a file with the same id again
            makes a new version; characters keep theirs until you move them up.
          </p>
        </div>
        <div className="card hb-panel">
          <div className="hb-h">How to make one</div>
          <ol>
            <li>
              Open the{' '}
              <a href={FORMAT_URL} target="_blank" rel="noopener">
                homebrew format guide
              </a>
              .
            </li>
            <li>Give it to Claude with the class you want, from your own book or notes, and ask for a homebrew file.</li>
            <li>Drop the file here. The report says what plays by itself, what goes to the GM, and anything to fix.</li>
          </ol>
        </div>
      </div>
      {last && <Result r={last.r} file={last.file} fileName={last.fileName} onClose={() => setLast(null)} />}
      <div className="hb-tabs" role="tablist">
        <span role="tab" aria-selected="true" className="on">
          Classes · {list?.length ?? 0}
        </span>
        <span role="tab" aria-selected="false" aria-disabled="true">
          Races · later
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      {list && list.length === 0 && <p className="muted">You have not uploaded any homebrew yet.</p>}
      {list && list.length > 0 && (
        <div className="lore-grid">
          {list.map((c) => (
            <a key={c.key} className="lore-card" href={`#/homebrew/classes/${c.key}`} style={{ '--glow': emblemGlow(c.id) } as CSSProperties}>
              <span className="lore-emblem">
                <Emblem classId={c.id} size={76} />
              </span>
              <span className="lore-name">{c.name}</span>
              <span className="lore-badge">Homebrew</span>
              <span className="lore-facts">
                <span>{c.automated} play by themselves</span>
                <span>{c.gm} With GM</span>
                {c.warnings > 0 && <span>{c.warnings} warnings</span>}
              </span>
              <span className="lore-foot">
                version {c.version}, {new Date(c.uploaded).toLocaleDateString()}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
