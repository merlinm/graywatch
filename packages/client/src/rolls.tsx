/*
 * Who rolls the dice: each player's own choices (the Account page), each
 * campaign's say on them (the GM's, on the campaign page), and the switches
 * over the map in play (a player's manual dice; the GM's players' rolls and
 * manual dice). A campaign rolls a kind on the server, has players roll it,
 * or leaves it to each; and says, as one yes or no, whether players may type
 * in their own dice.
 */

import { useState } from 'react';
import {
  rollChoices,
  playersRoll,
  type SceneIntent,
  DEFAULT_CAMPAIGN_ROLLS,
  DEFAULT_ROLL_PREFS,
  ROLL_KINDS,
  campaignRollsOf,
  ownDice,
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
const LIVE: RollKind[] = ['saves', 'initiative', 'checks', 'attacks', 'spellDamage'];
const soon = (k: RollKind) => (LIVE.includes(k) ? null : <small className="roll-soon">coming</small>);

const BY: Record<RollBy, [string, string]> = {
  engine: ['Engine', 'The server rolls at once'],
  player: ['Player', 'You click to roll, or enter the dice you rolled (where the campaign allows it)'],
  manual: ['Player', 'You click to roll, or enter the dice you rolled (where the campaign allows it)'],
};
const SAY: Record<CampaignRoll, [string, string]> = {
  engine: ['Engine', 'The server rolls at once, for everyone'],
  player: ['Player', 'Every player rolls (clicking to roll, or entering their dice where allowed)'],
  choice: ['Player choice', 'Each player chooses, on their account page'],
};

export function Seg<T extends string>({
  value,
  options,
  names,
  onPick,
  disabled,
  off,
}: {
  value: T;
  options: T[];
  names: Record<T, [string, string]>;
  onPick: (v: T) => void;
  disabled?: boolean;
  /** Choices shown greyed, each with why it is not there to pick. */
  off?: Partial<Record<T, string | null>>;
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
          title={off?.[o] ? `${names[o][1]}: ${off[o]}` : names[o][1]}
          disabled={disabled || !!off?.[o]}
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
            <Seg value={prefs[k] === 'manual' ? 'player' : prefs[k]} options={['engine', 'player']} names={BY} onPick={(v) => void choose(k, v)} />
          </div>
        ))}
      </div>
      {note && <p className="error">{note}</p>}
    </>
  );
}

const YES_NO: Record<'yes' | 'no', [string, string]> = { yes: ['Yes', 'Allowed'], no: ['No', 'Not allowed'] };
const LEVELS: RollBy[] = ['engine', 'player'];
/* The player's choice in play: their account's, or one way for every roll. */
type RollAs = 'account' | RollBy;
const AS_ORDER: RollAs[] = ['account', 'player', 'engine'];
const AS: Record<RollAs, [string, string]> = {
  account: ['My settings', 'Each kind of roll as your account page says'],
  player: ['Prompt', 'Every roll asks you: click to roll, or enter your dice'],
  engine: ['Engine', 'The server rolls for you'],
  manual: ['Prompt', 'Every roll asks you: click to roll, or enter your dice'],
};
const AS_TEXT: Record<RollAs, string> = {
  account: 'Each kind of roll as your account page says.',
  player: 'Every roll asks you: click to roll, or enter your dice.',
  engine: 'The server rolls for you.',
  manual: 'Every roll asks you: click to roll, or enter your dice.',
};
const yn = (b: boolean): 'yes' | 'no' => (b ? 'yes' : 'no');

const DICE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9zM3.5 7.5 12 12.5l8.5-5M12 12.5v9" />
    <path d="M12 6.2v.01M7.6 10.4v.01M16.4 10.4v.01" strokeWidth="2.6" />
  </svg>
);

type Submit = (intent: SceneIntent) => unknown;

/**
 * A player's dice over the map: a mask over all their rolls in this scene,
 * never per kind. Engine leaves to the server what is left to them; Prompt
 * asks them every roll (click to roll, or enter their dice where allowed);
 * My settings leaves their account's choices as they are. A choice the GM or the campaign has taken
 * away is not offered, and a line says why.
 */
export function PlayerRollPick({
  settings,
  userId,
  submit,
  engineOff = false,
  sample = false,
}: {
  settings: SceneSettings;
  userId: string;
  submit: Submit;
  engineOff?: boolean;
  /** Help open: shown, inert, even where it would not be (the GM rolls everything), so that it can be told of. */
  sample?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!playersRoll(settings) || (sample && engineOff))
    return sample ? (
      <span className="time-menu rolls-menu">
        <button className="icon" aria-label="Your dice" disabled>
          {DICE_ICON}
        </button>
      </span>
    ) : null;
  const why = rollChoices(settings, engineOff);
  const offered = AS_ORDER.filter((b) => b === 'account' || !why[b]);
  /* Manual, a choice of old, is Prompt now. */
  const picked = settings.rollAs?.[userId] === 'manual' ? 'player' : settings.rollAs?.[userId];
  /* Engine picked while the rules engine is off: Prompt, for now. */
  const shown: RollAs = settings.playerRollsOff
    ? 'engine'
    : picked && offered.includes(picked)
      ? picked
      : picked === 'engine' && engineOff && !why.player
        ? 'player'
        : 'account';
  const manual = ROLL_KINDS.some((k) => ownDice(settings, userId, k, engineOff));
  return (
    <span className="time-menu rolls-menu">
      <button
        className={manual ? 'icon manual-on' : 'icon'}
        aria-label="Your dice"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={manual}
        title={`Your dice: ${AS_TEXT[shown]}`}
        onClick={() => setOpen(!open)}
      >
        {DICE_ICON}
      </button>
      {open && (
        <>
          <span className="menu-backdrop" onClick={() => setOpen(false)} />
          <span className="menu rolls-pop" role="dialog" aria-label="Your dice">
            <b>Your dice</b>
            <Seg
              value={shown}
              options={AS_ORDER}
              off={why}
              disabled={!!settings.playerRollsOff}
              names={AS}
              onPick={(v) => void submit({ type: 'rolls.as', by: v === 'account' ? null : v })}
            />
            <span className="small">{AS_TEXT[shown]}</span>
            {[...new Set(LEVELS.filter((b) => why[b]).map((b) => why[b]!))].map((w) => (
              <span key={w} className="muted small">
                {LEVELS.filter((b) => why[b] === w)
                  .map((b) => AS[b][0])
                  .join(' and ')}
                : {w}.
              </span>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * The GM's dice switches over the map, where players roll anything
 * themselves: players' rolls off (the server rolls everything) and manual
 * dice off (a Roll button instead), for this scene. They take a choice away;
 * turned back on, everyone's own choices stand again.
 */
export function GmRollSwitches({ settings, submit }: { settings: SceneSettings; submit: Submit }) {
  const [open, setOpen] = useState(false);
  if (!playersRoll(settings)) return null;
  const players = !settings.playerRollsOff;
  const campaignManual = settings.manualRolls !== false;
  const manual = campaignManual && !settings.manualOff;
  const limited = !players || (campaignManual && !manual);
  return (
    <span className="time-menu rolls-menu">
      <button
        data-help="rolls"
        className={limited ? 'icon manual-on' : 'icon'}
        aria-label="Players' dice"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={limited}
        title={
          !players
            ? "Players' rolls are off: the server rolls everything. Click to change."
            : limited
              ? 'Entered dice are off: players click to roll. Click to change.'
              : "Players' dice: switch off their rolls, or their entered dice, for now"
        }
        onClick={() => setOpen(!open)}
      >
        {DICE_ICON}
      </button>
      {open && (
        <>
          <span className="menu-backdrop" onClick={() => setOpen(false)} />
          <span className="menu rolls-pop" role="dialog" aria-label="Players' dice">
            <b>Players can:</b>
            <span className="roll-row">
              <span title="Players roll their own dice instead of the server rolling for them">Disable engine rolling</span>
              <Seg
                value={yn(players)}
                options={['yes', 'no']}
                names={YES_NO}
                onPick={(v) => void submit({ type: 'scene.rollsOff', player: v === 'no', manual: !!settings.manualOff })}
              />
            </span>
            {campaignManual && (
              <span className="roll-row">
                <span title="Players may roll real dice and enter what they show">Enter their own dice</span>
                <Seg
                  value={yn(manual)}
                  options={['yes', 'no']}
                  names={YES_NO}
                  disabled={!players}
                  onPick={(v) => void submit({ type: 'scene.rollsOff', player: !players, manual: v === 'no' })}
                />
              </span>
            )}
            <span className="muted small">Off takes the choice away from players in this scene; back on, their own choices stand again.</span>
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
        <div className="roll-row">
          <span title="Players may roll real dice and enter what they show, as well as clicking to roll">Entered dice</span>
          <Seg value={yn(manual)} options={['yes', 'no']} names={YES_NO} disabled={busy} onPick={(v) => void save(rolls, v === 'yes')} />
        </div>
      </div>
    </div>
  );
}
