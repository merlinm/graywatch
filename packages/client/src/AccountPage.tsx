/*
 * The account page: the name every other player sees, the account's own
 * choice (not the sign-in provider's), unique on the server; and which
 * dice roll on the map, where damage numbers rise, and who rolls the
 * account's dice where a campaign leaves it to the player.
 */

import { useState } from 'react';
import { ApiError, api, type Me } from './api';
import { PlayerRollsTable } from './rolls';

/* A new account's name until its player chooses one. */
export const unchosenName = (name: string) => /^Adventurer( \d+)?$/.test(name);

export function AccountPage({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const [name, setName] = useState(me.displayName);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ displayName: string }>('PUT', '/account', { displayName: name });
      setName(r.displayName);
      setNote({ error: false, text: 'Saved.' });
      reloadMe();
    } catch (err) {
      setNote({ error: true, text: err instanceof ApiError ? err.message : 'Could not save; try again.' });
    } finally {
      setBusy(false);
    }
  };
  const [dice, setDice] = useState(me.diceRolls);
  const [diceNote, setDiceNote] = useState<string | null>(null);
  const chooseDice = async (v: Me['diceRolls']) => {
    const was = dice;
    setDice(v);
    setDiceNote(null);
    try {
      await api('PUT', '/account/dice', { diceRolls: v });
      reloadMe();
    } catch {
      setDice(was);
      setDiceNote('Could not save; try again.');
    }
  };
  const [numbers, setNumbers] = useState(me.numbersAt);
  const [numbersNote, setNumbersNote] = useState<string | null>(null);
  const chooseNumbers = async (v: Me['numbersAt']) => {
    const was = numbers;
    setNumbers(v);
    setNumbersNote(null);
    try {
      await api('PUT', '/account/numbers', { numbersAt: v });
      reloadMe();
    } catch {
      setNumbers(was);
      setNumbersNote('Could not save; try again.');
    }
  };
  const [welcome, setWelcome] = useState(me.showWelcome);
  const [welcomeNote, setWelcomeNote] = useState<string | null>(null);
  const chooseWelcome = async (v: boolean) => {
    setWelcome(v);
    setWelcomeNote(null);
    try {
      await api('PUT', '/account/welcome', { showWelcome: v });
      reloadMe();
    } catch {
      setWelcome(!v);
      setWelcomeNote('Could not save; try again.');
    }
  };
  const tidy = name.trim().replace(/\s+/g, ' ');
  return (
    <div className="page account-page">
      <h1>Your account</h1>
      <section className="card">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="field">
            Your name
            <input value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <p className="muted small">
            Everyone you play with sees this name: in campaigns, on the map and in the log. Nobody else on Graywatch can have it. It is not the name from your
            Google account, which other players never see. 3 to 24 letters, digits, spaces and - _ . '
          </p>
          <div className="row-actions">
            <button className="primary" disabled={busy || tidy === me.displayName || tidy.length < 3}>
              Save
            </button>
            {note && <span className={note.error ? 'error' : 'muted'}>{note.text}</span>}
          </div>
        </form>
      </section>
      <section className="card">
        <h2>Dice on the map</h2>
        <p className="muted small">
          When the server rolls in play (attacks, damage, saves, healing, the dice roller), the dice can tumble onto the map and land on what was rolled; the
          log says what they were for. Click a throw to put it away.
        </p>
        <div className="dice-choices" role="radiogroup" aria-label="Dice on the map">
          {(
            [
              ['none', 'None', 'No dice: the log and the numbers on the map only.'],
              ['mine', 'Mine', 'Your own characters’ rolls (and, when you run the game, the monsters’).'],
              ['players', 'Players', 'Yours, and every player character’s rolls and the dice players roll.'],
              ['everything', 'Everything', 'Every roll you can see, the monsters’ included.'],
            ] as const
          ).map(([v, label, text]) => (
            <label key={v} className={`dice-choice${dice === v ? ' on' : ''}`}>
              <input type="radio" name="dice" checked={dice === v} onChange={() => void chooseDice(v)} />
              <b>{label}</b>
              <span className="muted small">{text}</span>
            </label>
          ))}
        </div>
        {diceNote && <p className="error">{diceNote}</p>}
      </section>
      <section className="card">
        <h2>Damage numbers</h2>
        <p className="muted small">Where the numbers of a hit, a heal or a miss rise.</p>
        <div className="dice-choices" role="radiogroup" aria-label="Damage numbers">
          {(
            [
              ['map', 'On the map', 'Over the creature hit, where it stands.'],
              [
                'initiative',
                'On the turn order',
                'In a fight, under the creature’s tile in the turn order at the top of the map (anyone not in the fight: on the map).',
              ],
            ] as const
          ).map(([v, label, text]) => (
            <label key={v} className={`dice-choice${numbers === v ? ' on' : ''}`}>
              <input type="radio" name="numbers" checked={numbers === v} onChange={() => void chooseNumbers(v)} />
              <b>{label}</b>
              <span className="muted small">{text}</span>
            </label>
          ))}
        </div>
        {numbersNote && <p className="error">{numbersNote}</p>}
      </section>
      <section className="card">
        <h2>Who rolls your dice</h2>
        <p className="muted small">
          For your characters&rsquo; rolls, where a campaign leaves it to you. Engine: the server rolls at once. Prompt: each roll asks you to use the game
          dice, or to enter the dice you rolled yourself where the campaign allows it. The GM can override these choices at the campaign level and during play.
        </p>
        <PlayerRollsTable initial={me.rollPrefs} onSaved={reloadMe} />
      </section>
      <section className="card">
        <h2>Welcome window</h2>
        <label className="welcome-hide">
          <input type="checkbox" checked={welcome} onChange={(e) => void chooseWelcome(e.currentTarget.checked)} />
          Show the welcome window when I sign in
        </label>
        {welcomeNote && <p className="error">{welcomeNote}</p>}
      </section>
    </div>
  );
}
