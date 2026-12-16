/*
 * Classes the viewer uploaded (docs/homebrew-format.md): theirs alone, for
 * their own characters. The library's "My classes" section uploads them and
 * shows what the engine made of each: what plays by itself, what the GM
 * rules on, and what is wrong with a file it could not use.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ClassDef, ClassReport } from '@graywatch/engine';
import { api } from '../api';
import { ClassCallout } from './ClassGuide';
import { Emblem, emblemGlow } from './Emblem';

export interface UploadedClassEntry {
  key: string;
  id: string;
  name: string;
  version: number;
  uploaded: string;
  automated: number;
  gm: number;
  warnings: number;
}

export interface UploadedClass extends UploadedClassEntry {
  file: unknown;
  def: ClassDef;
  report: ClassReport;
}

type UploadResult = { ok: true; key: string; id: string; name: string; version: number; report: ClassReport } | { ok: false; report: ClassReport };

export const FORMAT_URL = 'https://github.com/merlinm/graywatch/blob/main/docs/homebrew-format.md';

export const listMyClasses = () => api<{ classes: UploadedClassEntry[] }>('GET', '/classes').then((r) => r.classes);
export const readMyClass = (key: string) => api<UploadedClass>('GET', `/classes/${key}`);

/** The key of an uploaded class's id (home:<account>:<key>); null for a built-in class. */
export const homeKey = (id: string | null | undefined) => (id ? (/^home:\d+:([a-z0-9-]+)$/.exec(id)?.[1] ?? null) : null);

/** A name for an uploaded class when only its id is at hand: its key, in words. */
export const homeName = (id: string) =>
  (homeKey(id) ?? id)
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/** What the engine made of a class file: what plays by itself, what the GM rules on, warnings, and problems. */
export function ClassReportView({ report }: { report: ClassReport }) {
  const at = (x: { level: number; subclass?: string }) => `level ${x.level}${x.subclass ? `, ${x.subclass}` : ''}`;
  return (
    <div className="class-report">
      {report.problems.length > 0 && (
        <section className="report-problems">
          <h4>Problems: the class was not kept</h4>
          <ul>
            {report.problems.map((p, i) => (
              <li key={i}>
                <code>{p.path}</code> {p.message}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.warnings.length > 0 && (
        <section className="report-warnings">
          <h4>Warnings</h4>
          <ul>
            {report.warnings.map((p, i) => (
              <li key={i}>
                <code>{p.path}</code> {p.message}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.automated.length > 0 && (
        <section>
          <h4>Plays by itself</h4>
          <ul>
            {report.automated.map((a, i) => (
              <li key={i}>
                <b>{a.name}</b> <span className="muted">({at(a)})</span>: {a.how}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.gm.length > 0 && (
        <section>
          <h4>With GM</h4>
          <p className="muted small">A button on the sheet spends what these cost and tells the table; the GM rules on the rest.</p>
          <ul>
            {report.gm.map((a, i) => (
              <li key={i}>
                <b>{a.name}</b> <span className="muted">({at(a)})</span>
                {a.note ? `: ${a.note}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Picks a class file and uploads it; the report of what came of it. */
function UploadButton({ label, onDone }: { label: string; onDone: (r: UploadResult) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      let file: unknown;
      try {
        file = JSON.parse(await f.text());
      } catch {
        throw new Error('that file is not JSON: a homebrew file is a JSON file in the homebrew format');
      }
      onDone(await api<UploadResult>('POST', '/classes', { file }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <>
      <button type="button" className="primary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : label}
      </button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      {error && <p className="error">{error}</p>}
    </>
  );
}

/** The library's "My classes": upload, the list, and each one's report. */
export function MyClasses() {
  const [list, setList] = useState<UploadedClassEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<UploadResult | null>(null);
  const load = () =>
    listMyClasses().then(
      (l) => setList(l),
      (e: Error) => setError(e.message),
    );
  useEffect(() => void load(), []);
  return (
    <section className="my-classes">
      <h2 className="lore-section">Homebrew classes</h2>
      <p className="lore-lead">
        Homebrew: a class of your own, written in the <a href={FORMAT_URL}>homebrew format</a>. What the engine can play, it plays; the rest is With GM.
        Homebrew you upload is yours alone: only your characters can take it, and you answer for what you upload.
      </p>
      <div className="row">
        <UploadButton
          label="Upload homebrew"
          onDone={(r) => {
            setLast(r);
            if (r.ok) void load();
          }}
        />
      </div>
      {last && (
        <div className="card upload-result">
          <p>
            {last.ok ? (
              <>
                <b>{last.name}</b> is kept{last.version > 1 ? ` as version ${last.version}` : ''}. <a href={`#/classes/yours/${last.key}`}>Open it</a>
              </>
            ) : (
              <b>That file could not be used.</b>
            )}{' '}
            <button type="button" className="link" onClick={() => setLast(null)}>
              Close
            </button>
          </p>
          <ClassReportView report={last.report} />
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {list && list.length === 0 && <p className="muted">You have not uploaded any homebrew yet.</p>}
      {list && list.length > 0 && (
        <div className="lore-grid">
          {list.map((c) => (
            <a key={c.key} className="lore-card" href={`#/classes/yours/${c.key}`} style={{ '--glow': emblemGlow(c.id) } as CSSProperties}>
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
    </section>
  );
}

/** One of the viewer's uploaded classes: the class as the builder shows it, its report, a new version, removal. */
export function MyClassPage({ classKey }: { classKey: string }) {
  const [k, setK] = useState<UploadedClass | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<UploadResult | null>(null);
  const load = () =>
    readMyClass(classKey).then(
      (x) => setK(x),
      (e: Error) => setError(e.message),
    );
  useEffect(() => void load(), [classKey]);
  const remove = async () => {
    if (!k || !confirm(`Remove ${k.name}? Characters that took it keep their copy.`)) return;
    try {
      await api('DELETE', `/classes/${k.key}`);
      location.hash = '#/classes';
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const download = () => {
    if (!k) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(k.file, null, 2)], { type: 'application/json' }));
    a.download = `${k.key}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="page lore-page">
      <p className="lore-back">
        <a href="#/classes">← All classes</a>
      </p>
      {error && <p className="error">{error}</p>}
      {k && (
        <>
          <div className="card lore-detail">
            <ClassCallout cls={k.def} />
          </div>
          <p className="muted small">
            Homebrew, yours alone: version {k.version}, uploaded {new Date(k.uploaded).toLocaleString()}. A character keeps the version it took until you move
            it up from its page.
          </p>
          <div className="row">
            <UploadButton
              label="Upload a new version"
              onDone={(r) => {
                setLast(r);
                if (r.ok) void load();
              }}
            />
            <button type="button" onClick={download}>
              Download the file
            </button>
            <button type="button" className="link danger" onClick={() => void remove()}>
              Remove
            </button>
          </div>
          {last && !last.ok && (
            <div className="card upload-result">
              <p>
                <b>That file could not be used.</b>
              </p>
              <ClassReportView report={last.report} />
            </div>
          )}
          {last?.ok && last.key !== k.key && (
            <p className="muted">
              That file is another class, {last.name}: <a href={`#/classes/yours/${last.key}`}>open it</a>.
            </p>
          )}
          <h2 className="lore-section">What the engine made of it</h2>
          <ClassReportView report={k.report} />
        </>
      )}
    </div>
  );
}
