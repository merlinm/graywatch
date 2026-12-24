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
  attackNotes,
  talents,
  brandWords,
  deriveSheet,
  playable,
  slotRecoveryOf,
  spellEntry,
  statusOf,
  type Ability,
  type CharacterIntent,
  type SceneIntent,
  type Condition,
  type CharacterSheet,
  type ResourceKey,
  type SpellEntry,
} from '@graywatch/engine';
import { ApiError, api, session, type CharacterView, type Me, type SubmitResult } from '../api';
import { Portrait } from './Portrait';
import { classSubText, nameOf } from '../home/Home';
import { HpModal } from './HpModal';
import { AboutFeature, ConcBadge, FeatureTextModal, ReactionBadge, ShareSpell, spellMeta, type FeatureText } from '../spellText';
import { SpellTextButton, SpellTextModal } from '../spellFullText';
import { ArmorAlarm, ArmorBadge, ArmorRulesModal, type GearAlert } from './ArmorAlarm';
import { EquipSlots, GLYPH, Glyph } from './EquipSlots';
import { Pips } from './Pips';
import { PrepareModal } from './PrepareModal';
import { KnownSpellsModal } from './KnownSpellsModal';
import { FeatModal, picksAt, raises } from './FeatModal';
import { RestModal } from './RestModal';
import { GwRestModal } from './GwRestModal';
import { GwFacts } from './Talents';
import { ItemSearchModal, magicLine } from './ItemSearchModal';
import { ItemAdjustModal } from './ItemAdjustModal';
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

/** Where a spell is played, as a dot: green on the map, an amber ring with the GM. */
const PlayDot = ({ map }: { map: boolean }) => (
  <span
    className={`cs-play ${map ? 'map' : 'table'}`}
    role="img"
    aria-label={map ? 'Played on the map' : 'Settled at the table with the GM'}
    title={map ? 'Played on the map' : 'Settled at the table with the GM'}
  />
);

/** What a piece of armour does by the Graywatch ruleset. */
function wornLine(id: string, mod: number, noisy: boolean): string {
  const a = talents.ARMOUR[id.split(':').pop()!];
  return a
    ? `stops ${a.dice} of each hit · Burden ${a.burden} · ${a.weight}${a.metal ? ' · metal' : ''}${noisy ? ' · stealth disadvantage' : ''}`
    : `+${talents.SHIELD.ac + mod} AC · Burden ${talents.SHIELD.burden} · shield`;
}

export function CharacterSheetPage({ me, characterId }: { me: Me; characterId: number }) {
  const [view, setView] = useState<CharacterView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setView(await api<CharacterView>('GET', `/characters/${characterId}`));
    } catch (err) {
      /* Gone, or not theirs (an old link): home, rather than a dead end. */
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) location.replace('#/');
      else setError((err as Error).message);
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
  const [storyOpen, setStoryOpen] = useState(false);
  const [goldOpen, setGoldOpen] = useState(false);
  /* The rules for gear used against them: all of it, or one item's. */
  const [rulesFor, setRulesFor] = useState<GearAlert[] | null>(null);
  /* The inventory row whose gear is open: one weapon, armor or shield to make one of a kind. */
  const [adjustFor, setAdjustFor] = useState<string | null>(null);
  /* The add menu's Custom: a new one-of-a-kind item, made in the adjust dialog. */
  const [customOpen, setCustomOpen] = useState(false);
  /* The inventory row whose brands are spelled out (the info button). */
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const [infoAt, setInfoAt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  /* It floats over the page: a scroll, or a click elsewhere, puts it away. */
  useEffect(() => {
    if (!infoFor) return;
    const close = (e: Event) => {
      if (e.type === 'pointerdown' && (e.target as Element | null)?.closest?.('.cs-info, .cs-info-pop')) return;
      setInfoFor(null);
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('pointerdown', close, true);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('pointerdown', close, true);
    };
  }, [infoFor]);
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
  /* An attack's pop-out: its weapon (properties, kind), then its brands and weapon effects, each by name. */
  const attackAbout = (a: CharacterSheet['attacks'][number]) => {
    const item = a.source ? sheet.items.find((x) => x.id === a.source) : undefined;
    const w = item ? SRD_CONTENT.weapons.find((x) => x.id === (item.base ?? item.id)) : undefined;
    const weapon = w ? [{ name: 'Weapon', text: `${[...w.properties, w.category].join(', ')}.` }] : [];
    return [...weapon, ...attackNotes(a, sheet.items)];
  };
  /* A feature's uses, ticked on its row in Attacks & Features. */
  const UsesOf = ({ f }: { f: CharacterSheet['features'][number] }) =>
    f.uses ? (
      <span className="cs-uses" title={`Uses: ${f.uses.max} per ${f.uses.per} rest`}>
        <Pips
          className="cs-pips cs-inline"
          max={f.uses.max}
          used={live?.usesSpent?.[f.id] ?? 0}
          label={f.name}
          {...(live ? { onSet: (n: number) => void spend(`feature:${f.id}`, n) } : {})}
        />
        <small>/{f.uses.per} rest</small>
      </span>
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
  /* The spell whose whole text is open in its pop-out. */
  const [textOf, setTextOf] = useState<SpellEntry | null>(null);
  /* A feature's or an attack's whole description, from its speech bubble. */
  const [aboutOf, setAboutOf] = useState<FeatureText | null>(null);
  const byLevel = useMemo(() => {
    const m = new Map<number, SpellEntry[]>();
    for (const s of [...spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))) m.set(s.level, [...(m.get(s.level) ?? []), s]);
    return [...m.entries()];
  }, [spells]);
  const slotLevels = (sheet.spellcasting?.slots ?? []).map((n, l) => [l, n] as const).filter(([l, n]) => l > 0 && n > 0);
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
            /* A feat the campaign gives, besides the class's improvements. */
            free: c.id.startsWith('free@'),
            chosen: !!pick,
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
  /* A Graywatch character's talents have a panel of their own. */
  const traits = sheet.features.filter((f) => !f.data?.feat && !(sheet.talents && f.source === 'talents'));
  const sources = [...new Set(traits.map((f) => group(f.source)))];
  const skills = Object.entries(sheet.skills).sort(([a], [b]) => label(a).localeCompare(label(b)));
  const scene = st.sceneId ? st.sceneId.split('.') : null;
  /* A spell's "to chat" button posts to the map the character stands on. */
  const shareWhy = scene ? undefined : `${sheet.name} is not on a map: place the token to post to its table`;
  const post = (name: string, intent: SceneIntent) =>
    scene
      ? async () => {
          const r = await session.submit(me.accountId, { campaignId: Number(scene[0]), sceneId: Number(scene[1]) }, intent);
          setNote(r.ok ? `${name} posted to the table's chat` : r.message);
        }
      : undefined;
  const share = (s: SpellEntry) => post(s.name, { type: 'spell.share', creatureId: String(characterId), spellId: s.id });
  const shareFeature = (f: { id: string; name: string }) => post(f.name, { type: 'feature.share', creatureId: String(characterId), featureId: f.id });
  const shareAttack = (a: { id: string; name: string }) => post(a.name, { type: 'attack.share', creatureId: String(characterId), attackId: a.id });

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
          onCustom={() => {
            setAddOpen(false);
            setCustomOpen(true);
          }}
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
      {customOpen && live && (
        <ItemAdjustModal
          name=""
          plain=""
          kind="weapon"
          mod={undefined}
          create
          onClose={() => setCustomOpen(false)}
          onSave={async (mod, base) => {
            try {
              const r = await session.submit(me.accountId, { characterId }, { type: 'character.inventory', op: 'custom', item: base!, mod: mod ?? {} });
              settle(r);
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {(() => {
        const i = adjustFor ? sheet.items.find((x) => x.id === adjustFor) : undefined;
        const custom = i?.base === 'custom';
        if (!i || !live || (i.kind !== 'weapon' && i.kind !== 'armor' && i.kind !== 'shield' && !custom)) return null;
        const base = i.base ?? i.id;
        const plain = SRD_CONTENT.weapons.find((x) => x.id === base)?.name ?? SRD_CONTENT.armor.find((x) => x.id === base)?.name ?? i.name;
        return (
          <ItemAdjustModal
            name={i.name}
            plain={plain}
            kind={i.kind === 'gear' ? 'gear' : i.kind}
            mod={i.mod}
            onClose={() => setAdjustFor(null)}
            onSave={async (mod) => {
              try {
                const r = await session.submit(me.accountId, { characterId }, { type: 'character.inventory', op: 'adjust', item: i.id, mod });
                settle(r);
                return r.ok ? null : r.message;
              } catch (err) {
                return (err as Error).message;
              }
            }}
          />
        );
      })()}
      {restOpen && live && sheet.talents && (
        <GwRestModal
          name={sheet.name}
          left={sheet.talents.recoveries - (live.usesSpent?.[talents.RECOVERY_KEY] ?? 0)}
          each={talents.recoveryOf({ maxHp, talents: sheet.talents, abilities: sheet.abilities })}
          wounds={talents.talentFx(live).filter((fx) => fx.mods.talent.condition === 'wound').length}
          hp={live.hp}
          maxHp={maxHp}
          onClose={() => setRestOpen(false)}
          onRest={async (kind, hitDice, wounds) => {
            try {
              const r = await session.submit(
                me.accountId,
                { characterId },
                kind === 'short' ? { type: 'character.rest', kind, hitDice, wounds } : { type: 'character.rest', kind },
              );
              reload();
              return r.ok ? null : r.message;
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {restOpen && live && !sheet.talents && (
        <RestModal
          name={sheet.name}
          die={sheet.hitDie}
          con={Math.floor((sheet.abilities.con - 10) / 2)}
          left={live.hitDice}
          level={sheet.level}
          hp={live.hp}
          maxHp={maxHp}
          recovery={(() => {
            const r = slotRecoveryOf(st);
            return r ? { name: r.name, budget: r.budget, maxLevel: r.maxLevel, spent: live.slotsUsed ?? [] } : null;
          })()}
          onClose={() => setRestOpen(false)}
          onRest={async (kind, hitDice, recover) => {
            try {
              const r = await session.submit(
                me.accountId,
                { characterId },
                kind === 'short' ? { type: 'character.rest', kind, hitDice, ...(recover.length ? { recover } : {}) } : { type: 'character.rest', kind },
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
            {/* The owner's picture opens Name & story on the edit page (where the picture changes too). */}
            {owns ? (
              <a className="cs-portrait-link" href={`#/character/${characterId}/story`} title="Name and story" aria-label={`${sheet.name}: name and story`}>
                <Portrait characterId={characterId} art={view.state.portrait} fx={view.state.build.details.portraitFx} name={sheet.name} size={52} />
              </a>
            ) : (
              <Portrait characterId={characterId} art={view.state.portrait} fx={view.state.build.details.portraitFx} name={sheet.name} size={52} />
            )}
            <div>
              <h1>{sheet.name}</h1>
              <div className="cs-lineage">
                Level {sheet.level} {sheet.subrace ?? nameOf(sheet.race)} {classSubText(sheet)}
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
              <figcaption>HP</figcaption>
            </figure>
            <figure className="cs-medal-wrap" title={sheet.ac.breakdown}>
              <div className="cs-medal shield">
                <b>{sheet.ac.value}</b>
              </div>
              <figcaption>AC</figcaption>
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

          {sheet.talents ? (
            <Panel title="Talents" className="cs-spells">
              <GwFacts sheet={sheet} />
              <ul className="cs-list">
                {sheet.features
                  .filter((f) => f.source === 'talents')
                  .map((f) => (
                    <li key={f.id}>
                      <div className="cs-row">
                        <b>{f.name}</b>
                        <UsesOf f={f} />
                        {!f.automated && (
                          <span className="cs-tag table" title="Shown on the sheet; the GM rules on it">
                            with the GM
                          </span>
                        )}
                        <AboutFeature
                          name={f.name}
                          onOpen={() => setAboutOf({ name: f.name, text: f.summary, gm: !f.automated, onShare: shareFeature(f), why: shareWhy })}
                        />
                      </div>
                    </li>
                  ))}
              </ul>
            </Panel>
          ) : (
            <Panel title="Spells" className="cs-spells">
              {/* A casting class with nothing prepared yet still shows its Prepare button. */}
              {!sheet.spellcasting || (spells.length === 0 && castingsAll.length === 0) ? (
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
                  {(sheet.castings ?? (sheet.casting ? [sheet.casting] : [])).map((k, i, all) => {
                    const who = all.length > 1 && k.classId ? `${nameOf(k.classId)}: ` : '';
                    return k.prepares === 'known' ? (
                      <div className="cs-prepared" key={i}>
                        <span>
                          {who}
                          <b>{k.prepared.length}</b> spells known{k.always.length ? ` · ${k.always.length} always (✦)` : ''}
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
                  {/* Each level with its slots as pips, ticked off and back as on the side sheet; a level with slots and no spells of its own too (a warlock's). */}
                  {[...byLevel, ...slotLevels.filter(([l]) => !byLevel.some(([b]) => b === l)).map(([l]) => [l, [] as SpellEntry[]] as const)]
                    .sort(([a], [b]) => a - b)
                    .map(([lvl, list]) => (
                      <div key={lvl}>
                        <h3 className="cs-level">
                          <span>{lvl === 0 ? 'Cantrips' : `${ordinal(lvl)} level${list.length ? '' : ' slots'}`}</span>
                          {lvl > 0 && (sheet.spellcasting?.slots[lvl] ?? 0) > 0 && (
                            <Pips
                              className="cs-pips"
                              max={sheet.spellcasting!.slots[lvl]!}
                              used={live?.slotsUsed[lvl] ?? 0}
                              label={`${ordinal(lvl)}-level slots`}
                              {...(live ? { onSet: (u: number) => void spend(`slot:${lvl}`, u) } : {})}
                            />
                          )}
                        </h3>
                        <ul className="cs-list">
                          {list.map((s) => (
                            <li key={s.id} className="cs-spell">
                              <div className="cs-row">
                                <PlayDot map={playable(s)} />
                                <b title={`${spellMeta(s)}\n${s.summary}`}>
                                  {s.name}
                                  {castingsAll.some((k) => k.always.includes(s.id)) ? ' ✦' : ''}
                                </b>
                                <ReactionBadge spell={s} />
                                <ConcBadge spell={s} />
                                <SpellTextButton spell={s} onOpen={() => setTextOf(s)} />
                                <ShareSpell spell={s} onShare={share(s)} why={shareWhy} />
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </>
              )}
            </Panel>
          )}

          <Panel title="Attacks & Features" className="cs-features">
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
                    {/* A plain strike (the unarmed one) says all it is on its row: no pop-out. */}
                    {a.id === 'unarmed' && <span className="share-spell cs-gap" aria-hidden="true" />}
                    {a.id !== 'unarmed' && (
                      <AboutFeature
                        name={a.name}
                        onOpen={() =>
                          setAboutOf({
                            name: a.name,
                            text: `${fmt(a.toHit)} to hit · ${attackLine(a, fmt)}`,
                            notes: attackAbout(a),
                            onShare: shareAttack(a),
                            why: shareWhy,
                          })
                        }
                      />
                    )}
                  </div>
                  <div className="cs-sub">{attackLine(a, fmt)}</div>
                </li>
              ))}
              {sheet.attacks.length === 0 && <li className="cs-none">No attacks.</li>}
            </ul>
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
                          <UsesOf f={f} />
                          {!f.automated && (
                            <span className="cs-tag table" title="Shown on the sheet; the GM rules on it">
                              with the GM
                            </span>
                          )}
                          {f.summary && (
                            <AboutFeature
                              name={f.name}
                              onOpen={() => setAboutOf({ name: f.name, text: f.summary, gm: !f.automated, onShare: shareFeature(f), why: shareWhy })}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {sheet.features.length === 0 && <p className="cs-none">No features.</p>}
            {!sheet.talents && <h3>Feats &amp; improvements</h3>}
            {improvements.length > 0 && (
              <ul className="cs-list">
                {improvements.map((i) => (
                  <li key={i.path} className="cs-improve">
                    <span className="cs-level">Level {i.level}</span>
                    <div>
                      <div className="cs-row">
                        <b>{i.title}</b>
                        {i.free && <span className="cs-tag">free feat</span>}
                        {i.gm && <span className="cs-tag table">with the GM</span>}
                      </div>
                      {i.detail && <div className="cs-sub">{i.detail}</div>}
                    </div>
                    {live && owns && (
                      <button
                        type="button"
                        className="cs-small"
                        onClick={() => setFeatPath(i.path)}
                        aria-label={`${i.chosen ? 'Change' : 'Pick'} the level ${i.level} ${i.free ? 'free feat' : 'improvement'}`}
                      >
                        {i.chosen ? 'Change…' : 'Pick…'}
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
                      <UsesOf f={f} />
                      {!f.automated && <span className="cs-tag table">with the GM</span>}
                      {f.summary && (
                        <AboutFeature
                          name={f.name}
                          onOpen={() => setAboutOf({ name: f.name, text: f.summary, gm: !f.automated, onShare: shareFeature(f), why: shareWhy })}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              !sheet.talents &&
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
              {sheet.items
                .filter((i) => i.id !== GOLD)
                .map((i) => {
                  /* One of a kind: what it was made from. */
                  const w = SRD_CONTENT.weapons.find((x) => x.id === (i.base ?? i.id));
                  const a = SRD_CONTENT.armor.find((x) => x.id === (i.base ?? i.id));
                  const g = SRD_CONTENT.items.find((x) => x.id === i.id);
                  /* Sheets saved before items said what they were: work it out. */
                  const kind = i.kind ?? (w ? 'weapon' : a ? (a.category === 'shield' ? 'shield' : 'armor') : 'gear');
                  const on =
                    i.equipped ?? (w ? true : !!a && (sheet.armorWorn === a.id || sheet.armorWorn === a.name || (a.category === 'shield' && sheet.shield)));
                  const wearable = kind !== 'gear' || !!i.slot;
                  const unskilled = !!w && !sheet.weaponProf.includes(w.category) && !sheet.weaponProf.includes(w.id);
                  /* What the row is too short to say: its brands, its magic, a pack's contents (the info button). */
                  const info = [
                    ...(i.mod?.brands ?? []).map((b) => brandWords(b)),
                    ...(g?.magic ? [g.magic.summary] : []),
                    ...(i.mod?.notes ? [`Notes: ${i.mod.notes}`] : []),
                  ];
                  return (
                    <li key={i.id}>
                      <div className="cs-row">
                        <b className="cs-item-name">
                          {i.name}
                          {i.qty > 1 && <span className="cs-qty"> ×{i.qty}</span>}
                          {on && unskilled && <NoProf />}
                        </b>
                        {info.length > 0 && (
                          <button
                            type="button"
                            className={`cs-info${infoFor === i.id ? ' on' : ''}`}
                            aria-label={`What ${i.name} does`}
                            aria-expanded={infoFor === i.id}
                            title={info.join('\n')}
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              setInfoAt({ x: Math.max(8, Math.min(r.left - 12, window.innerWidth - 348)), y: r.bottom + 6 });
                              setInfoFor(infoFor === i.id ? null : i.id);
                            }}
                          >
                            i
                          </button>
                        )}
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
                          {live && (kind !== 'gear' || i.base === 'custom') && (
                            <button
                              type="button"
                              className={`cs-adjust${i.mod ? ' on' : ''}`}
                              aria-label={`Adjust ${i.name}`}
                              title={
                                kind === 'gear'
                                  ? `${i.name}: its name and notes`
                                  : i.mod
                                    ? `Adjust ${i.name}: its bonus, brands, name and notes`
                                    : `Adjust ${i.qty > 1 ? `one ${i.name}` : i.name}: a bonus${kind === 'weapon' ? ' to hit and damage' : ' to AC'}, brands and a name of its own`
                              }
                              onClick={() => setAdjustFor(i.id)}
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M10.3 2h3.4l.5 2.6 1.8.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.8 2.6.5v3.4l-2.6.5-.8 1.8 1.5 2.2-2.4 2.4-2.2-1.5-1.8.8-.5 2.6h-3.4l-.5-2.6-1.8-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.8L2 13.7v-3.4l2.6-.5.8-1.8-1.5-2.2 2.4-2.4 2.2 1.5 1.8-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
                              </svg>
                            </button>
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
                          {w.damage}
                          {i.mod?.dmg ? ` ${i.mod.dmg > 0 ? '+' : '−'} ${Math.abs(i.mod.dmg)}` : ''} {w.type}
                          {i.mod?.hit ? ` · ${i.mod.hit > 0 ? '+' : '−'}${Math.abs(i.mod.hit)} to hit` : ''}
                          {w.properties.length ? ` · ${w.properties.join(', ')}` : ''} · {w.category}
                        </div>
                      )}
                      {a && sheet.talents && <div className="cs-sub">{wornLine(a.id, i.mod?.ac ?? 0, a.stealthDisadvantage)}</div>}
                      {a && !sheet.talents && (
                        <div className="cs-sub">
                          {a.category === 'shield'
                            ? `+${a.base + (i.mod?.ac ?? 0)} AC`
                            : `AC ${a.base + (i.mod?.ac ?? 0)}${a.dexMax === 0 ? '' : a.dexMax ? ' + Dex (max 2)' : ' + Dex'}`}{' '}
                          · {a.category}
                          {a.stealthDisadvantage ? ' · stealth disadvantage' : ''}
                        </div>
                      )}
                      {g?.contents && <div className="cs-sub cs-one">{g.contents.join(', ')}</div>}
                      {g?.magic && (
                        <div className="cs-sub cs-one">
                          <i>{magicLine(g.magic)}</i>
                        </div>
                      )}
                      {infoFor === i.id && info.length > 0 && (
                        <div className="cs-info-pop" role="note" style={{ left: infoAt.x, top: infoAt.y }} onClick={() => setInfoFor(null)}>
                          {info.map((x, n) => (
                            <p key={n}>{x}</p>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              {sheet.items.every((i) => i.id === GOLD) && <li className="cs-none">Nothing carried.</li>}
            </ul>
          </Panel>

          <Panel
            title="Miscellaneous"
            className="cs-story"
            tools={
              <>
                <button type="button" className="cs-tool" onClick={() => setStoryOpen(true)} title="Appearance and backstory">
                  Story…
                </button>
                <button
                  type="button"
                  className="cs-tool"
                  onClick={() => setNotesOpen(true)}
                  title={mine ? 'Your notes on this character' : "The owner's notes"}
                >
                  Notes…
                </button>
              </>
            }
          >
            <h3>Purse</h3>
            <button
              type="button"
              className="cs-purse"
              disabled={!changes || !live}
              onClick={() => setGoldOpen(true)}
              title={changes && live ? 'Change the gold' : 'Gold carried'}
            >
              <b>{(sheet.items.find((i) => i.id === GOLD)?.qty ?? 0).toLocaleString()}</b> gp
            </button>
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
          </Panel>
          {textOf && <SpellTextModal spell={textOf} meta={spellMeta(textOf)} onClose={() => setTextOf(null)} />}
          {aboutOf && <FeatureTextModal f={aboutOf} onClose={() => setAboutOf(null)} />}
          {rulesFor && <ArmorRulesModal alerts={rulesFor} str={sheet.abilities.str} onClose={() => setRulesFor(null)} />}
          {goldOpen && (
            <GoldModal
              name={sheet.name}
              gold={sheet.items.find((i) => i.id === GOLD)?.qty ?? 0}
              onSave={async (qty) => {
                const r = await session.submit(me.accountId, { characterId }, { type: 'character.inventory', op: 'set', item: GOLD, qty });
                settle(r);
                return r.ok ? null : r.message;
              }}
              onClose={() => setGoldOpen(false)}
            />
          )}
          {storyOpen && (
            <ReadModal title={`${sheet.name}: story`} onClose={() => setStoryOpen(false)}>
              {details.appearance && (
                <>
                  <h3>Appearance</h3>
                  <p>{details.appearance}</p>
                </>
              )}
              {details.backstory && (
                <>
                  <h3>Backstory</h3>
                  <p className="cs-backstory">{details.backstory}</p>
                </>
              )}
              {!details.appearance && !details.backstory && <p className="cs-none">No story written yet.</p>}
              {owns && (
                <p>
                  <a href={`#/character/${characterId}`}>{details.appearance || details.backstory ? 'Edit' : 'Add'} appearance and backstory</a>
                </p>
              )}
            </ReadModal>
          )}
          {notesOpen && !mine && (
            <ReadModal title={`${sheet.name}: notes`} onClose={() => setNotesOpen(false)}>
              {st.notes ? <p className="cs-notes">{st.notes}</p> : <p className="cs-none">None.</p>}
            </ReadModal>
          )}
          {notesOpen && mine && (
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
/** The gold carried (a counted item, gold pieces); other coins can come later. */
const GOLD = 'srd51:item:gp';

/** The purse: how much gold there is now. Closes on Esc, a click outside, or Cancel. */
function GoldModal({ name, gold, onSave, onClose }: { name: string; gold: number; onSave(qty: number): Promise<string | null>; onClose(): void }) {
  const [text, setText] = useState(String(gold));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const qty = /^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : null;
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="hp-modal gold-modal"
        role="dialog"
        aria-label={`Gold: ${name}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || qty === null) return;
          if (qty === gold) return onClose();
          setBusy(true);
          void onSave(qty).then((err) => {
            setBusy(false);
            if (err) setError(err);
            else onClose();
          });
        }}
      >
        <h2>
          Purse <span>· {name}</span>
        </h2>
        <label className="gold-field">
          <input
            autoFocus
            inputMode="numeric"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            aria-label="Gold pieces"
          />
          gold pieces
        </label>
        {qty === null && <p className="error">A whole number, 0 to 999,999.</p>}
        {error && <p className="error">{error}</p>}
        <div className="hp-buttons">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || qty === null}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Text to read in a pop-out: closes on Esc, a click outside, or Close. */
function ReadModal({ title, onClose, children }: { title: string; onClose(): void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hp-modal cs-read-modal" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <div className="hp-buttons">
          <button type="button" className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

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

/** An attack's line: its damage, its reach or range, and a bonus action's mark. */
function attackLine(
  a: { damage: { dice: string; bonus?: number; type: string }[]; kind: string; rangeFt?: [number, number]; reachFt?: number; bonusAction?: boolean },
  fmt: (n: number) => string,
) {
  const dmg = a.damage.map((d) => `${d.dice}${d.bonus ? fmt(d.bonus) : ''} ${d.type}`).join(' + ');
  const at = a.kind === 'ranged' && a.rangeFt ? `range ${a.rangeFt[0]}/${a.rangeFt[1]} ft` : `reach ${a.reachFt ?? 5} ft`;
  return `${dmg} · ${at}${a.bonusAction ? ' · bonus action' : ''}`;
}
