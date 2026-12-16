/*
 * The character sheet as a page of its own, fitted to the screen: a banner
 * with the vitals, then panels for abilities and skills, actions, spells,
 * features and feats, inventory, and Miscellaneous: what is on the
 * character now (conditions and effects, each removable by hand), its
 * story, and the player's own notes. Each panel
 * scrolls inside itself, so the page never does (on a large enough screen).
 * It reads the sheet frozen at finalize or level-up, and the live hit
 * points, hit dice and spell slots.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ABILITIES,
  SRD_CONTENT,
  deriveSheet,
  playable,
  spellEntry,
  statusOf,
  type Ability,
  type CharacterIntent,
  type Condition,
  type CharacterSheet,
  type ResourceKey,
  type SpellEntry,
} from '@graywatch/engine';
import { ApiError, api, session, type CharacterView, type Me, type SubmitResult } from '../api';
import { Portrait } from './Portrait';
import { classText, nameOf } from '../home/Home';
import { HpModal } from './HpModal';
import { ConcBadge, ShareSpell, spellMeta } from '../spellText';
import { SpellFullText } from '../spellFullText';
import { ArmorAlarm, ArmorBadge, ArmorRulesModal, type GearAlert } from './ArmorAlarm';
import { EquipSlots, GLYPH, Glyph } from './EquipSlots';
import { Pips } from './Pips';
import { PrepareModal } from './PrepareModal';
import { KnownSpellsModal } from './KnownSpellsModal';
import { FeatModal, picksAt, raises } from './FeatModal';
import { RestModal } from './RestModal';
import { ItemSearchModal, magicLine } from './ItemSearchModal';
import { NoProf } from './NoProf';
import { StatusStrip } from '../status';
import { ask } from '../dialog';

const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const words = (id: string) => id.replace(/^[\w-]+:\w+:/, '').replace(/-/g, ' ');
const label = (id: string) =>
  SRD_CONTENT.skills.find((s) => s.id === id)?.name ??
  SRD_CONTENT.languages.find((s) => s.id === id)?.name ??
  SRD_CONTENT.tools.find((s) => s.id === id)?.name ??
  SRD_CONTENT.weapons.find((s) => s.id === id)?.name ??
  words(id);
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
/** The actions anyone can take in combat; "map" ones are played on the map, the rest are settled with the GM. */
const STANDARD_ACTIONS: { name: string; text: string; map: boolean; needs?: 'spells' }[] = [
  { name: 'Attack', text: 'Make a weapon attack, or more than one if a feature says so.', map: true },
  { name: 'Cast a Spell', text: 'Cast a spell whose casting time is one action.', map: true, needs: 'spells' },
  { name: 'Dash', text: 'Gain extra movement equal to your speed for this turn.', map: true },
  { name: 'Disengage', text: 'Your movement provokes no opportunity attacks for the rest of the turn.', map: true },
  { name: 'Dodge', text: 'Until your next turn, attacks against you that you can see have disadvantage, and your Dexterity saves have advantage.', map: true },
  { name: 'Help', text: 'Give an ally advantage on their next check, or on their next attack against a creature within 5 ft of you.', map: false },
  { name: 'Hide', text: 'Try to hide, with a Dexterity (Stealth) check.', map: false },
  { name: 'Ready', text: 'Pick a trigger and an action; when the trigger happens, take the action as your reaction.', map: false },
  { name: 'Search', text: 'Look for something, with a Wisdom (Perception) or Intelligence (Investigation) check.', map: false },
  { name: 'Use an Object', text: 'Use an object that takes an action, or handle a second object this turn.', map: false },
];

function Panel({ title, className, tools, children }: { title: string; className: string; tools?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={`cs-panel ${className}`} aria-label={title}>
      <h2 className="cs-title">
        <span>{title}</span>
      </h2>
      {tools && <div className="cs-tools">{tools}</div>}
      <div className="cs-body">{children}</div>
    </section>
  );
}

function Sub({ title, className, children }: { title: string; className: string; children: React.ReactNode }) {
  return (
    <section className={`cs-subpanel ${className}`} aria-label={title}>
      <h3>{title}</h3>
      <div className="cs-subbody">{children}</div>
    </section>
  );
}

const Tag = ({ map }: { map: boolean }) => (
  <span className={`cs-tag ${map ? 'map' : 'table'}`} title={map ? 'Played on the map' : 'Settled at the table with the GM'}>
    {map ? 'on the map' : 'with the GM'}
  </span>
);

export function CharacterSheetPage({ me, characterId }: { me: Me; characterId: number }) {
  const [view, setView] = useState<CharacterView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setView(await api<CharacterView>('GET', `/characters/${characterId}`));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? 'No such character, or it is not yours.' : (err as Error).message);
    }
  }, [characterId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!view)
    return (
      <div className="cs-page cs-message">
        <p>{error ?? 'Opening the sheet…'}</p>
        {error && <a href="#/">Home</a>}
      </div>
    );
  const sheet = view.state.sheet;
  if (!sheet)
    return (
      <div className="cs-page cs-message">
        <p>This character is not finished yet, so it has no sheet.</p>
        <a href={`#/character/${characterId}`}>Back to making it</a>
      </div>
    );
  /* The character as an intent left it: the answer carries it, so no second request. */
  const settle = (r: SubmitResult) => {
    if (r.ok && r.character) setView((v) => v && { ...v, state: r.character! });
    else void load();
  };
  return <Sheet me={me} view={view} sheet={sheet} characterId={characterId} reload={load} settle={settle} />;
}

function Sheet({
  me,
  view,
  sheet,
  characterId,
  reload,
  settle,
}: {
  me: Me;
  view: CharacterView;
  sheet: CharacterSheet;
  characterId: number;
  reload(): void;
  settle(r: SubmitResult): void;
}) {
  const [hpOpen, setHpOpen] = useState(false);
  /* Which casting's spells are being prepared (one per class that prepares). */
  const [prepOpen, setPrepOpen] = useState<number | null>(null);
  const castingsAll = sheet.castings ?? (sheet.casting ? [sheet.casting] : []);
  const [spellsOpen, setSpellsOpen] = useState(false);
  /* The improvement being changed: its choice path. */
  const [featPath, setFeatPath] = useState<string | null>(null);
  const [restOpen, setRestOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  /* The rules for gear used against them: all of it, or one item's. */
  const [rulesFor, setRulesFor] = useState<GearAlert[] | null>(null);
  /* The breakout of what is worn and held, over the inventory. */
  const [eqOpen, setEqOpen] = useState(false);
  /* A click anywhere else closes it, as a modal would: not its own button (that toggles), nor a window opened from it. */
  useEffect(() => {
    if (!eqOpen) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest('.cs-eq-pop, .cs-eq-toggle, .hp-backdrop, .modal-backdrop')) setEqOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.hp-backdrop') && setEqOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [eqOpen]);
  /* Resources and rests by hand: the server checks them, then the sheet reloads. */
  const act = async (intent: CharacterIntent) => {
    setNote(null);
    try {
      const r = await session.submit(me.accountId, { characterId }, intent);
      if (!r.ok) setNote(r.message);
      settle(r);
    } catch (err) {
      setNote((err as Error).message);
      reload();
    }
  };
  const spend = (resource: ResourceKey, used: number) => act({ type: 'character.resource', resource, used });
  /* The picture: on the sheet, its edit page and its token on every map. */
  const setPicture = async (intent: CharacterIntent): Promise<string | null> => {
    const r = await session.submit(me.accountId, { characterId }, intent);
    settle(r);
    return r.ok ? null : r.message;
  };
  /* A feature's uses, ticked where the feature is listed as well as under "Features you spend". */
  const UsesOf = ({ f }: { f: CharacterSheet['features'][number] }) =>
    f.uses ? (
      <Pips
        className="cs-pips cs-inline"
        max={f.uses.max}
        used={live?.usesSpent?.[f.id] ?? 0}
        label={f.name}
        {...(live ? { onSet: (n: number) => void spend(`feature:${f.id}`, n) } : {})}
      />
    ) : null;
  const st = view.state;
  const live = st.live;
  /* The owner writes the notes; a GM looking sees them. */
  const mine = st.ownerId === String(me.accountId);
  /* The owner changes it all; the campaign's GM what play changes (hit points, uses, rests, items); its other players only look. */
  const owns = view.access === 'owner';
  const changes = view.access !== 'view';
  const maxHp = sheet.maxHp + (live?.maxHpBonus ?? 0);
  const details = st.build.details;
  /* Every spell the character has: those the engine plays on the map, and those settled with the GM. */
  const spells = useMemo(() => (sheet.spellcasting?.spells ?? []).map((id) => spellEntry(id)).filter((s): s is SpellEntry => !!s), [sheet]);
  /* The spells whose SRD text is open under their row. */
  const [fullOpen, setFullOpen] = useState<Set<string>>(new Set());
  const toggleFull = (id: string) =>
    setFullOpen((o) => {
      const n = new Set(o);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const byLevel = useMemo(() => {
    const m = new Map<number, SpellEntry[]>();
    for (const s of [...spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))) m.set(s.level, [...(m.get(s.level) ?? []), s]);
    return [...m.entries()];
  }, [spells]);
  const slotLevels = (sheet.spellcasting?.slots ?? []).map((n, l) => [l, n] as const).filter(([l, n]) => l > 0 && n > 0);
  const bonusSpells = spells.filter((s) => s.castingTime === 'bonus');
  /* Features whose text says how they are used: "Bonus action, …" or "Reaction: …". */
  const bonusFeatures = sheet.features.filter((f) => /^bonus action\b/i.test(f.summary));
  const reactionFeatures = sheet.features.filter((f) => /^reaction\b/i.test(f.summary));
  const usable = sheet.features.filter((f) => f.uses);
  /* Features grouped by where they come from; race and subrace are one lineage. */
  const group = (source: string) => {
    const g = source.split('/')[0]!.replace(/@.*/, '');
    /* "class level 3": a later level of the class, listed with the rest of it. */
    return g === 'subrace' ? 'race' : /^class level \d+$/.test(g) ? 'class' : g;
  };
  const feats = sheet.features.filter((f) => f.data?.feat);
  /* Each level's ability score improvement or feat, changeable at any time. */
  const improvements = useMemo(
    () =>
      deriveSheet(st.build, { levels: st.levels, rolled: st.rolled })
        .choices.filter((c) => c.asi)
        .map((c) => {
          const { pick, sub } = picksAt(st.build, c.id);
          const feat = pick && pick !== 'abilities' ? SRD_CONTENT.feats.find((f) => f.id === pick) : undefined;
          const extra = Object.values(sub).flat();
          return {
            path: c.id,
            level: Number(/@(\d+)/.exec(c.id)?.[1] ?? 0),
            title: feat ? feat.name : pick === 'abilities' && extra.length ? raises(extra) : 'Not chosen',
            detail: feat ? `${feat.summary ?? feat.grants.features?.[0]?.summary ?? ''}${extra.length ? ` (${raises(extra)})` : ''}` : null,
            gm: !!feat && (feat.grants.features ?? []).some((f) => !f.automated),
            featureIds: (feat?.grants.features ?? []).map((f) => f.id),
          };
        }),
    [st],
  );
  /* Feats that came some other way than an improvement. */
  const otherFeats = feats.filter((f) => !improvements.some((i) => i.featureIds.includes(f.id)));
  const traits = sheet.features.filter((f) => !f.data?.feat);
  const sources = [...new Set(traits.map((f) => group(f.source)))];
  const skills = Object.entries(sheet.skills).sort(([a], [b]) => label(a).localeCompare(label(b)));
  const scene = st.sceneId ? st.sceneId.split('.') : null;
  /* A spell's "to chat" button posts to the map the character stands on. */
  const shareWhy = scene ? undefined : `${sheet.name} is not on a map: place the token to post to its table`;
  const share = (s: SpellEntry) =>
    scene
      ? async () => {
          const r = await session.submit(
            me.accountId,
            { campaignId: Number(scene[0]), sceneId: Number(scene[1]) },
            { type: 'spell.share', creatureId: String(characterId), spellId: s.id },
          );
          setNote(r.ok ? `${s.name} posted to the table's chat` : r.message);
        }
      : undefined;

  return (
    <div className="cs-page">
      {hpOpen && live && (
        <HpModal
          me={me}
          characterId={characterId}
          name={sheet.name}
          now={{ hp: live.hp, tempHp: live.tempHp, baseMaxHp: sheet.maxHp, maxHpBonus: live.maxHpBonus ?? 0 }}
          onClose={() => setHpOpen(false)}
          onDone={reload}
        />
      )}
      {addOpen && live && (
        <ItemSearchModal
          name={sheet.name}
          onClose={() => setAddOpen(false)}
          onAdd={async (item, qty) => {
            try {
              const r = await session.submit(me.accountId, { characterId }, { type: 'character.inventory', op: 'add', item, qty });
              settle(r);
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {restOpen && live && (
        <RestModal
          name={sheet.name}
          die={sheet.hitDie}
          con={Math.floor((sheet.abilities.con - 10) / 2)}
          left={live.hitDice}
          level={sheet.level}
          hp={live.hp}
          maxHp={maxHp}
          onClose={() => setRestOpen(false)}
          onRest={async (kind, hitDice) => {
            try {
              const r = await session.submit(
                me.accountId,
                { characterId },
                kind === 'short' ? { type: 'character.rest', kind, hitDice } : { type: 'character.rest', kind },
              );
              reload();
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {spellsOpen && live && (
        <KnownSpellsModal
          name={sheet.name}
          state={st}
          onClose={() => setSpellsOpen(false)}
          onSave={async (choices) => {
            try {
              const r = await session.submit(me.accountId, { characterId }, { type: 'character.chooseSpells', choices });
              reload();
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {featPath && live && (
        <FeatModal
          name={sheet.name}
          state={st}
          path={featPath}
          level={improvements.find((i) => i.path === featPath)?.level ?? 0}
          onClose={() => setFeatPath(null)}
          onSave={async (choices) => {
            try {
              const r = await session.submit(me.accountId, { characterId }, { type: 'character.rechoose', path: featPath, choices });
              reload();
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {prepOpen !== null && castingsAll[prepOpen] && (
        <PrepareModal
          name={sheet.name}
          casting={castingsAll[prepOpen]}
          onClose={() => setPrepOpen(null)}
          onSave={async (picked) => {
            /* The other classes keep what they have prepared. */
            const others = castingsAll.filter((k, i) => i !== prepOpen && k.prepares !== 'known').flatMap((k) => k.prepared);
            const spells = [...new Set([...picked, ...others])];
            try {
              const r = await session.submit(me.accountId, { characterId }, { type: 'character.prepare', spells });
              reload();
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {/* A player looking at another's character: every control inside is shown, and none works. */}
      <fieldset className="cs-lock" disabled={!changes}>
        <header className="cs-banner">
          <nav className="cs-nav" aria-label="Character">
            {owns ? <a href={`#/character/${characterId}`}>Edit & level up</a> : <span className="cs-readonly">{changes ? 'As the GM' : 'Read only'}</span>}
            {/* The campaign and its table in one: to the table when the character is on a map, else to the campaign's page. */}
            {view.campaign &&
              (scene ? (
                <a href={`#/scene/${scene[0]}/${scene[1]}`} title={`To the table in ${view.campaign.name}`}>
                  {view.campaign.name} – to the table
                </a>
              ) : (
                <a href={`#/campaign/${view.campaign.campaignId}`}>{view.campaign.name}</a>
              ))}
            {note && <span className="cs-note">{note}</span>}
          </nav>
          <div className="cs-identity">
            <Portrait characterId={characterId} art={view.state.portrait} name={sheet.name} size={52} submit={owns ? setPicture : undefined} />
            <div>
              <h1>{sheet.name}</h1>
              <div className="cs-lineage">
                Level {sheet.level} {sheet.subrace ?? nameOf(sheet.race)} {classText(sheet)}
                {sheet.subclass && <> ({sheet.subclass})</>}
                {sheet.backgroundName && <> · {sheet.backgroundName}</>}
                {details.alignment && <> · {details.alignment}</>}
              </div>
            </div>
          </div>
          <div className="cs-medals">
            {live && (
              <div className="cs-rest">
                <button type="button" onClick={() => setRestOpen(true)} title="Take a short or long rest">
                  Rest
                </button>
              </div>
            )}
            <figure className="cs-medal-wrap">
              <button
                type="button"
                className="cs-medal hp"
                disabled={!live}
                onClick={() => setHpOpen(true)}
                title={live ? `${live.hp} of ${maxHp} hit points: click to take damage, heal or change them` : `${sheet.maxHp} hit points`}
              >
                <b>{live ? live.hp : sheet.maxHp}</b>
                <small>of {maxHp}</small>
                {live?.tempHp ? <em>+{live.tempHp} temp</em> : null}
              </button>
              <figcaption>Hit points</figcaption>
            </figure>
            <figure className="cs-medal-wrap" title={sheet.ac.breakdown}>
              <div className="cs-medal shield">
                <b>{sheet.ac.value}</b>
              </div>
              <figcaption>Armor class</figcaption>
            </figure>
            <figure className="cs-medal-wrap">
              <div className="cs-medal">
                <b>{fmt(sheet.initiative)}</b>
              </div>
              <figcaption>Initiative</figcaption>
            </figure>
            <figure className="cs-medal-wrap">
              <div className="cs-medal">
                <b>{sheet.speedFt}</b>
                <small>feet</small>
              </div>
              <figcaption>Speed</figcaption>
            </figure>
            <figure
              className="cs-medal-wrap"
              title={sheet.darkvisionFt ? `Sees in dim light within ${sheet.darkvisionFt} ft as if bright, and in darkness as if dim` : 'No darkvision'}
            >
              <div className="cs-medal">
                <b>{sheet.darkvisionFt || '—'}</b>
                {sheet.darkvisionFt > 0 && <small>feet</small>}
              </div>
              <figcaption>Darkvision</figcaption>
            </figure>
            <figure className="cs-medal-wrap" title="10 + Perception: what you notice without rolling">
              <div className="cs-medal">
                <b>{sheet.passivePerception}</b>
              </div>
              <figcaption>Passive Perception</figcaption>
            </figure>
            <figure
              className="cs-medal-wrap"
              title={live?.inspiration ? 'Inspired: spend it for advantage on one roll. Click when spent.' : 'No inspiration. Click when the GM gives it.'}
            >
              <button
                type="button"
                className={`cs-medal inspire ${live?.inspiration ? 'on' : ''}`}
                disabled={!live}
                aria-pressed={!!live?.inspiration}
                aria-label="Inspiration"
                onClick={() => void act({ type: 'character.inspiration', on: !live?.inspiration })}
              >
                <b>{live?.inspiration ? '★' : '☆'}</b>
              </button>
              <figcaption>Inspiration</figcaption>
            </figure>
          </div>
        </header>

        <main className="cs-grid">
          <Panel title="Abilities, Skills & Proficiencies" className="cs-abilities">
            <Sub title="Ability scores" className="cs-sp-abil">
              <div className="cs-scores">
                {ABILITIES.map((a) => (
                  <div key={a} className="cs-score" title={ABILITY_NAME[a]}>
                    <span className="cs-score-name">{ABILITY_NAME[a]}</span>
                    <b>{fmt(sheet.mods[a])}</b>
                    <span className="cs-score-raw">{sheet.abilities[a]}</span>
                    <span className={`cs-save ${sheet.saveProfs.includes(a) ? 'prof' : ''}`}>
                      <i /> save {fmt(sheet.saves[a])}
                    </span>
                  </div>
                ))}
              </div>
            </Sub>
            <Sub title="Skills" className="cs-sp-skill">
              <ul className="cs-skills">
                {skills.map(([id, s]) => (
                  <li key={id} className={s.proficient ? 'prof' : ''}>
                    <i className={s.expertise ? 'expert' : s.proficient ? 'on' : ''} />
                    <span>{label(id)}</span>
                    <small>{s.ability.toUpperCase()}</small>
                    <b>{fmt(s.bonus)}</b>
                  </li>
                ))}
              </ul>
            </Sub>
            <Sub title="Proficiencies" className="cs-sp-prof">
              <dl className="cs-profs">
                <dt>Bonus</dt>
                <dd>{fmt(sheet.profBonus)}</dd>
                <dt>Armor</dt>
                <dd className="cap">{sheet.armorProf.join(', ') || 'none'}</dd>
                <dt>Weapons</dt>
                <dd className="cap">{sheet.weaponProf.map(label).join(', ') || 'none'}</dd>
                <dt>Tools</dt>
                <dd className="cap">{sheet.tools.map(label).join(', ') || 'none'}</dd>
                <dt>Languages</dt>
                <dd className="cap">{sheet.languages.map(label).join(', ') || 'none'}</dd>
                {sheet.darkvisionFt > 0 && (
                  <>
                    <dt>Senses</dt>
                    <dd>Darkvision {sheet.darkvisionFt} ft</dd>
                  </>
                )}
                {sheet.resist.length > 0 && (
                  <>
                    <dt>Resist</dt>
                    <dd>{sheet.resist.join(', ')}</dd>
                  </>
                )}
              </dl>
            </Sub>
          </Panel>

          <Panel title="Actions" className="cs-actions">
            <h3>Attacks{(sheet.attacksPerAction ?? 1) > 1 ? ` · ${sheet.attacksPerAction} per Attack action` : ''}</h3>
            <ul className="cs-list">
              {sheet.attacks.map((a) => (
                <li key={a.id}>
                  <div className="cs-row">
                    <b>
                      {a.name}
                      {a.notProficient && <NoProf />}
                    </b>
                    <span className="cs-hit">{fmt(a.toHit)}</span>
                  </div>
                  <div className="cs-sub">
                    {a.damage.map((d) => `${d.dice}${d.bonus ? fmt(d.bonus) : ''} ${d.type}`).join(' + ')} ·{' '}
                    {a.kind === 'ranged' && a.rangeFt ? `range ${a.rangeFt[0]}/${a.rangeFt[1]} ft` : `reach ${a.reachFt ?? 5} ft`}
                  </div>
                </li>
              ))}
              {sheet.attacks.length === 0 && <li className="cs-none">No attacks.</li>}
            </ul>
            <h3>Actions</h3>
            <ul className="cs-list">
              {STANDARD_ACTIONS.filter((x) => x.needs !== 'spells' || spells.length > 0).map((x) => (
                <li key={x.name}>
                  <div className="cs-row">
                    <b>{x.name}</b>
                    <Tag map={x.map} />
                  </div>
                  <div className="cs-sub">{x.text}</div>
                </li>
              ))}
            </ul>
            {bonusSpells.length + bonusFeatures.length > 0 && (
              <>
                <h3>Bonus actions</h3>
                <ul className="cs-list">
                  {bonusFeatures.map((f) => (
                    <li key={f.id}>
                      <div className="cs-row">
                        <b>{f.name}</b>
                        <UsesOf f={f} />
                        <Tag map={f.automated} />
                      </div>
                      <div className="cs-sub">{f.summary}</div>
                    </li>
                  ))}
                  {bonusSpells.map((s) => (
                    <li key={s.id}>
                      <div className="cs-row">
                        <b>{s.name}</b>
                        <ConcBadge spell={s} />
                        <Tag map={playable(s)} />
                        <ShareSpell spell={s} onShare={share(s)} why={shareWhy} />
                      </div>
                      <div className="cs-sub">Cast as a bonus action. {s.summary}</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>Reactions</h3>
            <ul className="cs-list">
              <li>
                <div className="cs-row">
                  <b>Opportunity attack</b>
                  <Tag map />
                </div>
                <div className="cs-sub">When a creature you can see leaves your reach, make one melee attack against it.</div>
              </li>
              {reactionFeatures.map((f) => (
                <li key={f.id}>
                  <div className="cs-row">
                    <b>{f.name}</b>
                    <UsesOf f={f} />
                    <Tag map={f.automated} />
                  </div>
                  <div className="cs-sub">{f.summary}</div>
                </li>
              ))}
            </ul>
            {usable.length > 0 && <h3>Features you spend</h3>}
            <ul className="cs-list">
              {usable.map((f) => (
                <li key={f.id}>
                  <div className="cs-row">
                    <b>{f.name}</b>
                    <span className="cs-uses">
                      <Pips
                        className="cs-pips"
                        max={f.uses!.max}
                        used={live?.usesSpent?.[f.id] ?? 0}
                        label={f.name}
                        {...(live ? { onSet: (n: number) => void spend(`feature:${f.id}`, n) } : {})}
                      />
                      <small>/{f.uses!.per} rest</small>
                    </span>
                  </div>
                  <div className="cs-sub">{f.summary}</div>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Spells" className="cs-spells">
            {!sheet.spellcasting || spells.length === 0 ? (
              <p className="cs-none">No spells. Spellcasting comes with classes and races that grant it.</p>
            ) : (
              <>
                <div className="cs-casting">
                  <div>
                    <b>{ABILITY_NAME[sheet.spellcasting.ability]}</b>
                    <span>ability</span>
                  </div>
                  <div>
                    <b>{sheet.spellcasting.saveDc}</b>
                    <span>save DC</span>
                  </div>
                  <div>
                    <b>{fmt(sheet.spellcasting.attackBonus)}</b>
                    <span>spell attack</span>
                  </div>
                </div>
                {slotLevels.length > 0 && (
                  <div className="cs-slots">
                    {slotLevels.map(([l, n]) => {
                      const used = live?.slotsUsed[l] ?? 0;
                      return (
                        <span key={l}>
                          {ordinal(l)}{' '}
                          <Pips
                            className="cs-pips"
                            max={n}
                            used={used}
                            label={`${ordinal(l)}-level slots`}
                            {...(live ? { onSet: (u: number) => void spend(`slot:${l}`, u) } : {})}
                          />
                        </span>
                      );
                    })}
                  </div>
                )}
                {(sheet.castings ?? (sheet.casting ? [sheet.casting] : [])).map((k, i, all) => {
                  const who = all.length > 1 && k.classId ? `${nameOf(k.classId)}: ` : '';
                  return k.prepares === 'known' ? (
                    <div className="cs-prepared" key={i}>
                      <span>
                        {who}
                        <b>{k.prepared.length}</b> spells known{k.always.length ? ` · ${k.always.length} always (✦)` : ''}
                        {k.pact ? ' · slots come back on a short rest' : ''}
                      </span>
                      {live && owns && (
                        <button type="button" onClick={() => setSpellsOpen(true)}>
                          Change spells…
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="cs-prepared" key={i}>
                      <span>
                        {who}
                        <b>
                          {k.prepared.length} of {k.preparedMax}
                        </b>{' '}
                        prepared{k.always.length ? ` · ${k.always.length} always (✦)` : ''}
                        {k.prepares === 'spellbook' ? ` · ${k.spellbook.length} in spellbook` : ''}
                      </span>
                      {live && owns && (
                        <button type="button" onClick={() => setPrepOpen(i)}>
                          Prepare {all.length > 1 && k.classId ? `${nameOf(k.classId)} ` : ''}spells…
                        </button>
                      )}
                    </div>
                  );
                })}
                {byLevel.map(([lvl, list]) => (
                  <div key={lvl}>
                    <h3>{lvl === 0 ? 'Cantrips' : `${ordinal(lvl)} level`}</h3>
                    <ul className="cs-list">
                      {list.map((s) => (
                        <li key={s.id}>
                          <div className="cs-row">
                            <b>
                              {s.name}
                              {castingsAll.some((k) => k.always.includes(s.id)) ? ' ✦' : ''}
                            </b>
                            <ConcBadge spell={s} />
                            <span className="cs-school">{s.school}</span>
                            <Tag map={playable(s)} />
                            <ShareSpell spell={s} onShare={share(s)} why={shareWhy} />
                          </div>
                          <div className="cs-meta">{spellMeta(s)}</div>
                          {/* The summary; the SRD's whole text under it on asking. */}
                          <div className="cs-sub">
                            {s.summary}{' '}
                            <button type="button" className="link" aria-expanded={fullOpen.has(s.id)} onClick={() => toggleFull(s.id)}>
                              {fullOpen.has(s.id) ? 'Less' : 'Full text'}
                            </button>
                          </div>
                          {fullOpen.has(s.id) && (
                            <div className="cs-full">
                              <SpellFullText spell={s} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}
          </Panel>

          <Panel title="Features & Feats" className="cs-features">
            {sources.map((src) => (
              <div key={src}>
                <h3>
                  {src === 'race' || src === 'subrace'
                    ? 'Lineage'
                    : src === 'class'
                      ? nameOf(sheet.classId) || 'Class'
                      : src === 'background'
                        ? 'Background'
                        : words(src)}
                </h3>
                <ul className="cs-list">
                  {traits
                    .filter((f) => group(f.source) === src)
                    .map((f) => (
                      <li key={f.id}>
                        <div className="cs-row">
                          <b>{f.name}</b>
                          {!f.automated && (
                            <span className="cs-tag table" title="Shown on the sheet; the GM rules on it">
                              with the GM
                            </span>
                          )}
                        </div>
                        <div className="cs-sub">{f.summary}</div>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {sheet.features.length === 0 && <p className="cs-none">No features.</p>}
            <h3>Feats &amp; improvements</h3>
            {improvements.length > 0 && (
              <ul className="cs-list">
                {improvements.map((i) => (
                  <li key={i.path} className="cs-improve">
                    <span className="cs-level">Level {i.level}</span>
                    <div>
                      <div className="cs-row">
                        <b>{i.title}</b>
                        {i.gm && <span className="cs-tag table">with the GM</span>}
                      </div>
                      {i.detail && <div className="cs-sub">{i.detail}</div>}
                    </div>
                    {live && owns && (
                      <button type="button" className="cs-small" onClick={() => setFeatPath(i.path)} aria-label={`Change the level ${i.level} improvement`}>
                        Change…
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {otherFeats.length > 0 ? (
              <ul className="cs-list">
                {otherFeats.map((f) => (
                  <li key={f.id}>
                    <div className="cs-row">
                      <b>{f.name}</b>
                      {!f.automated && <span className="cs-tag table">with the GM</span>}
                    </div>
                    <div className="cs-sub">{f.summary}</div>
                  </li>
                ))}
              </ul>
            ) : (
              !improvements.length && <p className="cs-none">None yet. Each ability score improvement (4th level, and later) can be a feat instead.</p>
            )}
          </Panel>

          <Panel
            title="Inventory"
            className="cs-inventory"
            tools={
              <>
                {/* Armor worn against the rules: said loudly, beside Add, taking no room. */}
                {sheet.armorAlerts && <ArmorAlarm alerts={sheet.armorAlerts} onOpen={() => setRulesFor(sheet.armorAlerts!)} />}
                {sheet.wield && (
                  <span className="cs-hands" role="group" aria-label="In hand">
                    {(['melee', 'ranged', 'thrown', 'unarmed'] as const)
                      .filter((h) => h === 'unarmed' || sheet.wield![h]?.length)
                      .map((h) => {
                        const ids = h === 'unarmed' ? [] : sheet.wield![h]!;
                        const nm = (id: string) => sheet.items.find((x) => x.id === id)?.name ?? id;
                        const what = h === 'unarmed' ? 'Unarmed' : ids.length === 2 && ids[0] === ids[1] ? `${nm(ids[0]!)} ×2` : ids.map(nm).join(' & ');
                        const lit = sheet.wield!.hand === h;
                        return (
                          <button
                            key={h}
                            type="button"
                            className={lit ? 'on' : ''}
                            aria-pressed={lit}
                            aria-label={`${h}: ${what}`}
                            title={lit ? `In hand: ${what}` : `Take in hand: ${what}`}
                            disabled={!live}
                            onClick={() => !lit && void act({ type: 'character.inventory', op: 'wield', hand: h })}
                          >
                            <Glyph d={GLYPH[h]} />
                          </button>
                        );
                      })}
                  </span>
                )}
                <button
                  type="button"
                  className={`cs-eq-toggle${eqOpen ? ' on' : ''}`}
                  aria-expanded={eqOpen}
                  aria-label="What is worn and held"
                  title="What is worn and held"
                  onClick={() => setEqOpen(!eqOpen)}
                >
                  <Glyph d={GLYPH.armor} />
                </button>
                {live && changes && (
                  <button type="button" onClick={() => setAddOpen(true)}>
                    Add…
                  </button>
                )}
              </>
            }
          >
            {eqOpen && (
              <div className="cs-eq-pop">
                <EquipSlots
                  sheet={sheet}
                  live={!!live}
                  onHand={(hand) => void act({ type: 'character.inventory', op: 'wield', hand })}
                  onEquip={(item, on, as) => void act({ type: 'character.inventory', op: 'equip', item, on, ...(as ? { as } : {}) })}
                  onRules={setRulesFor}
                />
              </div>
            )}
            <ul className="cs-list cs-items">
              {sheet.items.map((i) => {
                const w = SRD_CONTENT.weapons.find((x) => x.id === i.id);
                const a = SRD_CONTENT.armor.find((x) => x.id === i.id);
                const g = SRD_CONTENT.items.find((x) => x.id === i.id);
                /* Sheets saved before items said what they were: work it out. */
                const kind = i.kind ?? (w ? 'weapon' : a ? (a.category === 'shield' ? 'shield' : 'armor') : 'gear');
                const on =
                  i.equipped ?? (w ? true : !!a && (sheet.armorWorn === a.id || sheet.armorWorn === a.name || (a.category === 'shield' && sheet.shield)));
                const wearable = kind !== 'gear' || !!i.slot;
                const unskilled = !!w && !sheet.weaponProf.includes(w.category) && !sheet.weaponProf.includes(w.id);
                return (
                  <li key={i.id}>
                    <div className="cs-row">
                      <b className="cs-item-name">
                        {i.name}
                        {i.qty > 1 && <span className="cs-qty"> ×{i.qty}</span>}
                        {on && unskilled && <NoProf />}
                      </b>
                      {on && sheet.armorAlerts?.some((x) => x.item === i.id) && (
                        <ArmorBadge
                          alerts={sheet.armorAlerts.filter((x) => x.item === i.id)}
                          onOpen={() => setRulesFor(sheet.armorAlerts!.filter((x) => x.item === i.id))}
                        />
                      )}
                      {g?.magic && (
                        <span className="cs-tag table" title="Its magic is not worked out on the sheet; the GM rules on it">
                          with the GM
                        </span>
                      )}
                      <span className="cs-row-ctl">
                        {wearable && (
                          <button
                            type="button"
                            role="checkbox"
                            className={`cs-equip${on ? ' on' : ''}`}
                            aria-checked={on}
                            disabled={!live}
                            aria-label={`${kind === 'weapon' ? 'Readied' : 'Worn'}: ${i.name}`}
                            title={
                              kind === 'weapon'
                                ? on
                                  ? `Readied: ${i.name} is at hand. Click to put it away`
                                  : `Ready ${i.name}: its attacks show when its set is in hand`
                                : on
                                  ? `Worn: click to take ${i.name} off`
                                  : `Put ${i.name} on`
                            }
                            onClick={() => void act({ type: 'character.inventory', op: 'equip', item: i.id, on: !on })}
                          />
                        )}
                        {live && (
                          <button
                            type="button"
                            className="cs-remove"
                            aria-label={`Remove ${i.qty > 1 ? 'one ' : ''}${i.name}`}
                            title={i.qty > 1 ? `Remove one ${i.name} (of ${i.qty}) from the inventory` : `Remove ${i.name} from the inventory`}
                            onClick={async () => {
                              if (i.qty > 1 || (await ask({ title: 'Remove item', body: `Remove ${i.name}?`, ok: 'Remove' })))
                                void act({ type: 'character.inventory', op: 'remove', item: i.id, qty: 1 });
                            }}
                          >
                            <svg viewBox="0 0 10 10" aria-hidden="true">
                              <path d="M3 3l4 4M7 3l-4 4" />
                            </svg>
                          </button>
                        )}
                      </span>
                    </div>
                    {w && (
                      <div className="cs-sub">
                        {w.damage} {w.type}
                        {w.properties.length ? ` · ${w.properties.join(', ')}` : ''} · {w.category}
                      </div>
                    )}
                    {a && (
                      <div className="cs-sub">
                        {a.category === 'shield' ? `+${a.base} AC` : `AC ${a.base}${a.dexMax === 0 ? '' : a.dexMax ? ' + Dex (max 2)' : ' + Dex'}`} ·{' '}
                        {a.category}
                        {a.stealthDisadvantage ? ' · stealth disadvantage' : ''}
                      </div>
                    )}
                    {g?.contents && <div className="cs-sub">{g.contents.join(', ')}</div>}
                    {g?.magic && (
                      <div className="cs-sub">
                        <i>{magicLine(g.magic)}</i> · {g.magic.summary}
                      </div>
                    )}
                  </li>
                );
              })}
              {sheet.items.length === 0 && <li className="cs-none">Nothing carried.</li>}
            </ul>
          </Panel>

          <Panel
            title="Miscellaneous"
            className="cs-story"
            tools={
              mine ? (
                <button type="button" className="cs-tool" onClick={() => setNotesOpen(true)}>
                  {st.notes ? 'Edit notes…' : 'Add notes…'}
                </button>
              ) : undefined
            }
          >
            <h3>Effects</h3>
            {live && statusOf(live, null).length > 0 ? (
              <div className="cs-effects">
                <StatusStrip
                  entries={statusOf(live, null)}
                  nameOf={(ref) => (ref.id === String(characterId) && !ref.sceneId ? sheet.name : ref.sceneId ? 'a creature on the map' : 'another character')}
                  canEnd={(e) => e.kind !== 'concentration'}
                  onEnd={(e) =>
                    void act(
                      e.kind === 'condition'
                        ? { type: 'character.condition.remove', condition: e.icon as Condition }
                        : { type: 'character.effect.end', effectId: e.effectId! },
                    )
                  }
                />
                {changes && (
                  <small className="muted">Click one to see what it does, or to remove it by hand. Spells held by concentration are dropped on the map.</small>
                )}
              </div>
            ) : (
              <p className="cs-none">Nothing on {sheet.name} now.</p>
            )}
            <h3>Story</h3>
            {details.appearance && (
              <>
                <h4>Appearance</h4>
                <p>{details.appearance}</p>
              </>
            )}
            {details.backstory && (
              <>
                <h4>Backstory</h4>
                <p className="cs-backstory">{details.backstory}</p>
              </>
            )}
            {!details.appearance && !details.backstory && (
              <p className="cs-none">
                No story written yet.
                {owns && (
                  <>
                    {' '}
                    <a href={`#/character/${characterId}`}>Add appearance and backstory</a>.
                  </>
                )}
              </p>
            )}
            <h3>Notes</h3>
            {st.notes ? (
              <p className="cs-notes">{st.notes}</p>
            ) : (
              <p className="cs-none">{mine ? 'None yet: Add notes… keeps whatever you want to remember.' : 'None.'}</p>
            )}
          </Panel>
          {rulesFor && <ArmorRulesModal alerts={rulesFor} str={sheet.abilities.str} onClose={() => setRulesFor(null)} />}
          {notesOpen && (
            <NotesModal
              name={sheet.name}
              notes={st.notes ?? ''}
              onSave={async (notes) => {
                const r = await session.submit(me.accountId, { characterId }, { type: 'character.notes', notes });
                reload();
                return r.ok ? null : r.message;
              }}
              onClose={() => setNotesOpen(false)}
            />
          )}
        </main>
      </fieldset>
    </div>
  );
}

/** The player's notes on their character: free text, saved whole. */
function NotesModal({ name, notes, onSave, onClose }: { name: string; notes: string; onSave(notes: string): Promise<string | null>; onClose(): void }) {
  const [text, setText] = useState(notes);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal notes-modal"
        role="dialog"
        aria-label={`Notes: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (text.trim() === notes.trim()) return onClose();
          setBusy(true);
          void onSave(text).then((err) => {
            setBusy(false);
            if (err) setError(err);
            else onClose();
          });
        }}
      >
        <h2>
          Notes <span>· {name}</span>
        </h2>
        <textarea
          autoFocus
          rows={14}
          maxLength={20000}
          value={text}
          placeholder="Names, debts, clues, promises, what the old woman said…"
          onChange={(e) => setText(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
