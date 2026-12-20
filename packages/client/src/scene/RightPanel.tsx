/* The right panel: the log with chat, the dice roller, and the campaign's lore. */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { StoredEvent } from '../api';
import { logLine, type LogContext } from '@graywatch/engine';
import { SharedFeature, SharedSpell } from '../spellText';
import { ATK_ICONS, AtkIcon } from './Sheet';

export function RightPanel({
  log,
  ctx,
  gm,
  secretIds,
  submit,
  lore,
  loreDot,
  openLore,
  discordChat,
}: {
  log: StoredEvent[];
  ctx: LogContext;
  gm: boolean;
  secretIds: Set<string>;
  submit(intent: object): Promise<boolean>;
  /** The campaign's chat goes to Discord: the log hides it unless the viewer asks. */
  discordChat?: boolean;
  /** The Lore tab's content, and whether it holds something not yet opened. */
  lore: ReactNode;
  loreDot: boolean;
  /** Opens a piece of lore named in the log (if this viewer may see it). */
  openLore(loreId: number): void;
}) {
  const [tab, setTab] = useState<'log' | 'dice' | 'lore'>('log');
  return (
    <div className="panel-body">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'log'} className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>
          Log
        </button>
        <button role="tab" aria-selected={tab === 'dice'} className={tab === 'dice' ? 'on' : ''} onClick={() => setTab('dice')}>
          Dice
        </button>
        <button role="tab" aria-selected={tab === 'lore'} className={tab === 'lore' ? 'on' : ''} onClick={() => setTab('lore')}>
          Lore{loreDot && <span className="new-dot" aria-label="something new" />}
        </button>
      </div>
      {tab === 'log' ? (
        <LogTab log={log} ctx={ctx} gm={gm} secretIds={secretIds} submit={submit} openLore={openLore} discordChat={!!discordChat} />
      ) : tab === 'dice' ? (
        <DiceTab log={log} ctx={ctx} gm={gm} secretIds={secretIds} submit={submit} />
      ) : (
        lore
      )}
    </div>
  );
}

function Entry({
  e,
  ctx,
  gm,
  secretIds,
  submit,
  openLore,
}: {
  e: StoredEvent;
  ctx: LogContext;
  gm: boolean;
  secretIds: Set<string>;
  submit(i: object): Promise<boolean>;
  openLore?(loreId: number): void;
}) {
  const text = logLine(e, ctx);
  if (!text) return null;
  if (e.type === 'lore.shared')
    return (
      <li className="lore-line">
        GM reveals:{' '}
        <button className="link" onClick={() => openLore?.(Number(e.payload.loreId))}>
          {e.payload.title}
        </button>
      </li>
    );
  if (e.type === 'spell.shared')
    return (
      <li className="chat spell">
        <SharedSpell who={e.payload.creatureId ? ctx.name(e.payload.creatureId) : ctx.who(e.payload.by)} spellId={e.payload.spellId} />
      </li>
    );
  if (e.type === 'feature.shared')
    return (
      <li className="chat spell">
        <SharedFeature who={ctx.name(e.payload.creatureId)} name={e.payload.name} summary={e.payload.summary} />
      </li>
    );
  if (e.type === 'chat.said')
    return (
      <li className="chat">
        <b>{ctx.who(e.payload.by)}</b> {text}
      </li>
    );
  const secret = e.type === 'dice.rolled' && e.payload.secret;
  return (
    <li className={e.type === 'dice.rolled' || e.type === 'roll.revealed' ? `roll ${secret ? 'secret' : ''}` : ''}>
      {secret && <span className="chip">secret</span>} {critMarked(text)}
      {secret && gm && secretIds.has(e.payload.rollId) && (
        <button className="link" onClick={() => submit({ type: 'roll.reveal', rollId: e.payload.rollId })}>
          reveal
        </button>
      )}
    </li>
  );
}

/* A critical in a log line ("CRITICAL HIT", "(critical)") gets the critical burst before it, as on the attack buttons. */
const CRIT_RE = /(CRITICAL HIT|\(critical\))/;
function critMarked(text: string) {
  const parts = text.split(CRIT_RE);
  if (parts.length === 1) return text;
  return parts.map((t, i) =>
    i % 2 ? (
      <span key={i} className="log-crit">
        <AtkIcon d={ATK_ICONS.crit} />
        {t}
      </span>
    ) : (
      t
    ),
  );
}

export function LogTab({
  log,
  ctx,
  gm,
  secretIds,
  submit,
  openLore,
  discordChat,
}: {
  openLore(loreId: number): void;
  discordChat: boolean;
  log: StoredEvent[];
  ctx: LogContext;
  gm: boolean;
  secretIds: Set<string>;
  submit(i: object): Promise<boolean>;
}) {
  const [text, setText] = useState('');
  /* With chat on Discord, the log shows it only when asked (to test, or find a missed line); the choice stays in this browser. */
  const [showChat, setShowChat] = useState(() => localStorage.getItem('gw.showChat') === '1');
  const shown = discordChat && !showChat ? log.filter((e) => e.type !== 'chat.said') : log;
  const list = useRef<HTMLUListElement>(null);
  /*
   * New lines keep the log at its foot while it is there; scrolled up to
   * read, it stays put. Keyed on the newest line, not the count: the log
   * holds the last 400, so a full one stays the same length.
   */
  const atFoot = useRef(true);
  const newest = shown[shown.length - 1]?.gpos;
  useEffect(() => {
    if (atFoot.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [newest, shown.length]);
  const onScroll = () => {
    const l = list.current;
    if (l) atFoot.current = l.scrollHeight - l.scrollTop - l.clientHeight < 24;
  };
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    /* "/r 2d6+3" rolls instead of saying it. */
    const m = /^\/r(?:oll)?\s+(.+)$/i.exec(t);
    const ok = await submit(m ? { type: 'roll', dice: m[1], ...(gm ? { secret: true } : {}) } : { type: 'chat', text: t });
    if (ok) setText('');
  };
  return (
    <div className="logtab">
      {discordChat && (
        <label className="check log-chat-toggle" title="Chat goes to the campaign's Discord channel; show it here too">
          <input
            type="checkbox"
            checked={showChat}
            onChange={(e) => {
              setShowChat(e.target.checked);
              localStorage.setItem('gw.showChat', e.target.checked ? '1' : '0');
            }}
          />{' '}
          Show chat (it goes to Discord)
        </label>
      )}
      <ul ref={list} className="log" aria-live="polite" onScroll={onScroll}>
        {shown.map((e) => (
          <Entry key={e.gpos} e={e} ctx={ctx} gm={gm} secretIds={secretIds} submit={submit} openLore={openLore} />
        ))}
      </ul>
      <form
        className="chatbox"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          aria-label="Say something"
          placeholder={discordChat ? 'Say something (to Discord), or /r 1d20+3' : 'Say something, or /r 1d20+3'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit">Send</button>
      </form>
    </div>
  );
}

const DICE = [4, 6, 8, 10, 12, 20, 100];

/** Adds one die to an expression: 2d6 + d6 = 3d6. */
function addDie(expr: string, sides: number): string {
  const re = new RegExp(`(^|[+-])(\\d*)d${sides}(?![\\d%])`);
  const m = re.exec(expr);
  if (m) return expr.replace(re, `${m[1]}${(Number(m[2]) || 1) + 1}d${sides}`);
  return expr ? `${expr}+1d${sides}` : `1d${sides}`;
}

function DiceTab({
  log,
  ctx,
  gm,
  secretIds,
  submit,
}: {
  log: StoredEvent[];
  ctx: LogContext;
  gm: boolean;
  secretIds: Set<string>;
  submit(i: object): Promise<boolean>;
}) {
  const [expr, setExpr] = useState('');
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState(gm);
  const roll = async (dice: string) => {
    if (!dice.trim()) return;
    if (await submit({ type: 'roll', dice, ...(label.trim() ? { label: label.trim() } : {}), ...(gm && secret ? { secret: true } : {}) })) setExpr('');
  };
  /* Newest first: the list keeps to the room below the buttons, and older rolls slip off its foot. */
  const rolls = log
    .filter((e) => e.type === 'dice.rolled' || e.type === 'roll.revealed')
    .slice(-30)
    .reverse();
  return (
    <div className="dicetab">
      <div className="dice">
        {DICE.map((d) => (
          <button key={d} onClick={() => setExpr((x) => addDie(x, d))} title={`Add a d${d}`}>
            d{d}
          </button>
        ))}
      </div>
      <form
        className="dice-form"
        onSubmit={(e) => {
          e.preventDefault();
          roll(expr);
        }}
      >
        <input aria-label="Dice" value={expr} placeholder="2d6+3" onChange={(e) => setExpr(e.target.value)} />
        <button type="button" onClick={() => setExpr((x) => (x ? `${x}+1` : '1'))} aria-label="Add one">
          +1
        </button>
        <button type="button" onClick={() => setExpr('')} aria-label="Clear">
          Clear
        </button>
      </form>
      <input aria-label="What it is for" className="dice-label" value={label} placeholder="What for? (optional)" onChange={(e) => setLabel(e.target.value)} />
      <div className="buttons">
        <button className="primary" disabled={!expr.trim()} onClick={() => roll(expr)}>
          Roll {expr}
        </button>
        <button onClick={() => roll('2d20kh1')}>d20 advantage</button>
        <button onClick={() => roll('2d20kl1')}>d20 disadvantage</button>
      </div>
      {gm && (
        <label className="check">
          <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Secret (only you see it until you reveal it)
        </label>
      )}
      <h3>Recent rolls</h3>
      <ul className="log recent-rolls">
        {rolls.map((e) => (
          <Entry key={e.gpos} e={e} ctx={ctx} gm={gm} secretIds={secretIds} submit={submit} />
        ))}
      </ul>
    </div>
  );
}
