/*
 * Who rolls the dice: each player's own choices (the Account page, and the
 * dice button over the map), and each campaign's say on them (the GM's, on
 * the campaign page). A campaign rolls a kind on the server, has players
 * roll it, or leaves it to each; and says, as one switch, whether players
 * may type in their own dice.
 */

import { useState } from 'react';
import {
  campaignRoll,
  DEFAULT_CAMPAIGN_ROLLS,
  DEFAULT_ROLL_PREFS,
  ROLL_KINDS,
  campaignRollsOf,
  rollBy,
  type CampaignRoll,
  type CampaignRolls,
  type RollBy,
  type RollKind,
  type RollPrefs,
  type SceneSettings,
} from '@graywatch/engine';
import { ApiError, api } from './api';

export const ROLL_NAMES: Record<RollKind, string> = {
  saves: 'Saving throws',
  attacks: 'Attacks and damage',
  initiative: 'Initiative',
  checks: 'Checks and death saves',
  spellDamage: 'Spell damage',
};

/* So far only saving throws follow these settings; the other kinds are rolled on the server until they do. */
const LIVE: RollKind[] = ['saves'];
const soon = (k: RollKind) => (LIVE.includes(k) ? null : <small className="roll-soon">coming</small>);

const BY: Record<RollBy, [string, string]> = {
  engine: ['Engine', 'The server rolls at once'],
  player: ['Player', 'You press Roll; the server rolls the die then'],
  manual: ['Manual', 'You roll your own dice and type in what they show'],
};
const SAY: Record<CampaignRoll, [string, string]> = {
  engine: ['Engine', 'The server rolls at once, for everyone'],
  player: ['Player', 'Every player rolls (pressing Roll, or typing their dice where allowed)'],
  choice: ['Player choice', 'Each player chooses, on their account page'],
};

function Seg<T extends string>({
  value,
  options,
  names,
  onPick,
  disabled,
}: {
  value: T;
  options: T[];
  names: Record<T, [string, string]>;
  onPick: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <span className="roll-seg" role="radiogroup">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          className={value === o ? 'on' : ''}
          title={names[o][1]}
          disabled={disabled}
          onClick={() => value !== o && onPick(o)}
        >
          {names[o][0]}
        </button>
      ))}
    </span>
  );
}

/** A player's own choices, saved to their account (every scene they play in hears of it). */
export function usePlayerRolls(initial: RollPrefs, onSaved?: (r: RollPrefs) => void) {
  const [prefs, setPrefs] = useState<RollPrefs>({ ...DEFAULT_ROLL_PREFS, ...initial });
  const [note, setNote] = useState<string | null>(null);
  const choose = async (kind: RollKind, v: RollBy) => {
    const was = prefs;
    const next = { ...prefs, [kind]: v };
    setPrefs(next);
    setNote(null);
    try {
      await api('PUT', '/account/rolls', { rolls: next });
      onSaved?.(next);
    } catch (err) {
      setPrefs(was);
      setNote(err instanceof ApiError ? err.message : 'Could not save; try again.');
    }
  };
  return { prefs, choose, note };
}

/** The Account page's table: every kind, every choice. A campaign may still decide for you. */
export function PlayerRollsTable({ initial, onSaved }: { initial: RollPrefs; onSaved?: () => void }) {
  const { prefs, choose, note } = usePlayerRolls(initial, onSaved);
  return (
    <>
      <div className="roll-table">
        {ROLL_KINDS.map((k) => (
          <div key={k} className="roll-row">
            <span>
              {ROLL_NAMES[k]} {soon(k)}
            </span>
            <Seg value={prefs[k]} options={['engine', 'player', 'manual']} names={BY} onPick={(v) => void choose(k, v)} />
          </div>
        ))}
      </div>
      {note && <p className="error">{note}</p>}
    </>
  );
}

/**
 * The dice button over the map, for a player where the campaign lets them
 * type in their own dice: lit while any of their rolls is manual; it opens
 * their choices for the kinds the campaign leaves to players.
 */
export function RollsMenu({ settings, userId, initial }: { settings: SceneSettings; userId: string; initial: RollPrefs }) {
  const [open, setOpen] = useState(false);
  const { prefs, choose, note } = usePlayerRolls(settings.players?.[userId] ?? initial);
  if (settings.manualRolls === false) return null;
  const kinds = ROLL_KINDS.filter((k) => campaignRoll(settings, k) !== 'engine');
  if (!kinds.length) return null;
  /* As the scene has it (once the server passes the change on), else as just chosen. */
  const shown: SceneSettings = { ...settings, players: { ...settings.players, [userId]: prefs } };
  const manual = kinds.filter((k) => rollBy(shown, userId, k) === 'manual');
  return (
    <span className="time-menu rolls-menu">
      <button
        className={manual.length ? 'icon manual-on' : 'icon'}
        aria-label="Who rolls your dice"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={manual.length > 0}
        title={
          manual.length
            ? `Manual dice: ${manual.map((k) => ROLL_NAMES[k].toLowerCase()).join(', ')}. Click to change.`
            : 'Roll your own dice: choose which rolls you type in'
        }
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9zM3.5 7.5 12 12.5l8.5-5M12 12.5v9" />
          <path d="M12 6.2v.01M7.6 10.4v.01M16.4 10.4v.01" strokeWidth="2.6" />
        </svg>
      </button>
      {open && (
        <>
          <span className="menu-backdrop" onClick={() => setOpen(false)} />
          <span className="menu rolls-pop" role="dialog" aria-label="Who rolls your dice">
            <b>Who rolls your dice</b>
            {kinds.map((k) => {
              const say = campaignRoll(settings, k);
              return (
                <span key={k} className="roll-row">
                  <span>
                    {ROLL_NAMES[k]} {soon(k)}
                  </span>
                  <Seg
                    value={say === 'player' && prefs[k] === 'engine' ? 'player' : prefs[k]}
                    options={say === 'player' ? ['player', 'manual'] : ['engine', 'player', 'manual']}
                    names={BY}
                    onPick={(v) => void choose(k, v)}
                  />
                </span>
              );
            })}
            <span className="muted small">Your choice for all your campaigns, as on your account page.</span>
            {note && <span className="error small">{note}</span>}
          </span>
        </>
      )}
    </span>
  );
}

/** The campaign's say (GM): each kind, and whether players may type in their own dice. */
export function CampaignRollsBox({
  campaignId,
  settings,
  reload,
  onError,
}: {
  campaignId: number;
  settings: Record<string, unknown>;
  reload: () => void;
  onError: (m: string | null) => void;
}) {
  const [rolls, setRolls] = useState<CampaignRolls>(campaignRollsOf(settings.rolls ?? {}) ?? DEFAULT_CAMPAIGN_ROLLS);
  const [manual, setManual] = useState(settings.manualRolls !== false);
  const [busy, setBusy] = useState(false);
  const save = async (r: CampaignRolls, m: boolean) => {
    const was = [rolls, manual] as const;
    setRolls(r);
    setManual(m);
    setBusy(true);
    onError(null);
    try {
      await api('POST', `/campaigns/${campaignId}/rolls`, { rolls: r, manual: m });
      reload();
    } catch (err) {
      setRolls(was[0]);
      setManual(was[1]);
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="camp-rolls">
      <h3>Who rolls</h3>
      <p className="muted small">
        For players&rsquo; characters; you and the monsters always roll on the server. With the rules engine off, everyone rolls by hand.
      </p>
      <div className="roll-table">
        {ROLL_KINDS.map((k) => (
          <div key={k} className="roll-row">
            <span>
              {ROLL_NAMES[k]} {soon(k)}
            </span>
            <Seg
              value={rolls[k]}
              options={['engine', 'player', 'choice']}
              names={SAY}
              disabled={busy}
              onPick={(v) => void save({ ...rolls, [k]: v }, manual)}
            />
          </div>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={manual} disabled={busy} onChange={(e) => void save(rolls, e.target.checked)} />
        Players may roll their own dice and type them in (manual rolls)
      </label>
    </div>
  );
}
