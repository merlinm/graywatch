/*
 * Making and changing a character: one page, the choices on the left and the
 * live sheet on the right. Everything the page knows about what is still to
 * choose or wrong comes from the engine's deriveSheet, the same code the
 * server checks with.
 *
 * A draft saves as you go and is finished with "Finish". A finished
 * character can change its description and what it wears, level up (in a
 * campaign, once the GM grants a level), and join or leave a campaign.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ABILITIES,
  freeFeatPath,
  classIntro,
  raceIntro,
  FACTIONS,
  deriveSheet,
  emptyBuild,
  levelAt,
  MAX_CLASSES,
  multiclassShortfall,
  progression,
  maxClassLevel,
  type ClassDef,
  POINT_BUY_BUDGET,
  POINT_BUY_COST,
  playable,
  spellEntry,
  SRD_CONTENT,
  talents,
  withClasses,
  toolUse,
  type Ability,
  type BackgroundDef,
  type RaceDef,
  type SubraceDef,
  type CharacterBuild,
  type CharacterIntent,
  type CharacterSheet,
  type ChoicePoint,
  type Problem,
  type LevelHp,
} from '@graywatch/engine';
import { FactionTag } from '../LorePages';
import { ClassCallout, LevelTable, SubclassCallout, subclassPick } from './ClassGuide';
import { Emblem, emblemGlow, RaceEmblem, raceGlow } from './Emblem';
import { Crumbs, Steady, SubTabs, TileGrid, Traits, type Crumb } from './EditorParts';
import { ApiError, api, session, type CharacterView, type Me } from '../api';
import { Portrait, TokenCard } from './Portrait';
import { nameOf } from '../home/Home';
import { SheetPreview } from './SheetPreview';
import { LevelLedger, subclassFor } from './LevelLedger';
import { FeatCards } from './FeatModal';
import { PortraitFxPicker } from './PortraitFx';
import { SpellCards } from './SpellCards';
import { homeKey, listMyClasses, readMyClass, type UploadedClassEntry } from './MyClasses';
import { ask } from '../dialog';
import { Scroller } from '../Scroller';
import { GwClassCallout, RulesetCallout, RulesetIcon, TalentPicker, type Ruleset } from './Talents';

const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const CUSTOM_BG = 'graywatch:background:custom';
/* The backgrounds offered: the SRD's. A background of your own goes in the backstory. */
const BACKGROUNDS = SRD_CONTENT.backgrounds.filter((b) => b.id !== CUSTOM_BG);
/** The tile for no lineage, where a lineage is optional. */
const CLASSIC = '';
/**
 * Starting equipment choices, at any depth ("class/equip-2=weapon-shield/weapon"),
 * and any weapon pick: it only hands over an item (a warlock's own simple
 * weapon), never a proficiency, so it is defaulted and changed later from the inventory.
 */
/* The Graywatch ruleset's own picks: its third focus, and the gear one starts with. */
const GW_GEAR = ['class/armour', 'class/weapons', 'class/shield'];
const GW = talents.talentContent(SRD_CONTENT);
const isEquipment = (c: ChoicePoint) => /(^|\/)equip-\d/.test(c.id) || c.kind === 'weapon';

/**
 * The build with the defaults the page no longer asks for: the first
 * starting-equipment option at every equipment choice (gear is changed later
 * from the sheet's inventory), and the background when there is only one.
 */
/** Choices whose options may be tools: each shows what the tool is for. */
const TOOL_KINDS = new Set(['tool', 'tool-or-language', 'expertise']);

function withDefaults(b: CharacterBuild): CharacterBuild {
  const n = structuredClone(b);
  if (!n.background && BACKGROUNDS.length === 1) n.background = BACKGROUNDS[0]!.id;
  /* Point buy is the only method: every score starts at 8, nothing to start. */
  if (!n.abilities) n.abilities = { method: 'point-buy', base: Object.fromEntries(ABILITIES.map((a) => [a, 8])) as Record<Ability, number> };
  /* Picking an option can open a nested choice (a martial weapon): go round until none is left. */
  for (let round = 0; round < 5; round++) {
    const open = deriveSheet(n).choices.filter(
      (c) => isEquipment(c) && !(n.ruleset && GW_GEAR.includes(c.id)) && (n.choices[c.id]?.length ?? 0) < c.count && c.options.length > 0,
    );
    if (!open.length) break;
    for (const c of open) n.choices[c.id] = c.allowDuplicates ? Array(c.count).fill(c.options[0]!.id) : c.options.slice(0, c.count).map((o) => o.id);
  }
  return n;
}

/** A beast-folk race's side, named on its tile. */
const factionOf = (raceId: string) => {
  const f = raceIntro(raceId)?.faction;
  return f && FACTIONS[f].name;
};

export function CharacterPage({
  me,
  characterId,
  reloadMe,
  tab,
}: {
  me: Me;
  characterId: number;
  reloadMe?: () => void;
  /** The tab to open on. */ tab?: string;
}) {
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
    load();
  }, [load]);

  /** Sends an intent for this character; returns the refusal message, if any. */
  const submit = useCallback(
    async (intent: CharacterIntent): Promise<string | null> => {
      try {
        const r = await session.submit(me.accountId, { characterId }, intent);
        if (!r.ok) return r.message;
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    },
    [me.accountId, characterId],
  );

  if (error) return <p className="page error">{error}</p>;
  if (!view) return <p className="page">Loading…</p>;
  /* Someone else's character (a GM's or a fellow player's look): its sheet is where to see it. */
  if (view.access !== 'owner')
    return (
      <p className="page">
        {view.state.build.details.name || 'This'} is not your character. <a href={`#/character/${characterId}/sheet`}>Open its sheet</a>
      </p>
    );
  return view.state.status === 'draft' ? (
    <DraftEditor view={view} rulesets={!!me.rulesets} submit={submit} reload={load} reloadMe={reloadMe} />
  ) : (
    <FinishedCharacter view={view} me={me} submit={submit} reload={load} {...(tab ? { tab } : {})} />
  );
}

type Submit = (intent: CharacterIntent) => Promise<string | null>;

/* ---------------------------------------------------------------- draft */

function DraftEditor({
  view,
  rulesets,
  submit,
  reload,
  reloadMe,
}: {
  view: CharacterView;
  /** Whether the choice of ruleset is shown. */
  rulesets: boolean;
  submit: Submit;
  reload: () => Promise<void>;
  reloadMe?: () => void;
}) {
  const [build, setBuild] = useState<CharacterBuild>(() => withDefaults({ ...emptyBuild(), ...view.state.build }));
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const derived = useMemo(() => deriveSheet(build), [build]);

  /* The build lives on this page while it is made; it is sent once, when the character is finished. */
  const change = (f: (b: CharacterBuild) => CharacterBuild) => setBuild((b) => withDefaults(f(structuredClone(b))));

  const dropChoices = (b: CharacterBuild, ...prefixes: string[]) => {
    for (const k of Object.keys(b.choices)) if (prefixes.some((p) => k.startsWith(p))) delete b.choices[k];
    return b;
  };

  const gw = build.ruleset === 'talents';
  const [rulesetPreview, setRulesetPreview] = useState<string | null>(null);
  /* Another ruleset: its classes, race traits and gear differ, so what was picked of them goes. */
  const pickRuleset = (r: Ruleset) =>
    change((b) => {
      if (b.ruleset === r) return b;
      const { ruleset: _r, talents: _t, ...rest } = b;
      return { ...rest, ...(r ? { ruleset: r, talents: [] } : {}), classId: null, choices: {} };
    });
  /* Talents the points or focuses no longer allow are named on the Talents step. */
  const setTalents = (next: string[]) => change((b) => ({ ...b, talents: next }));

  const race = (gw ? GW : SRD_CONTENT).races.find((r) => r.id === build.race);
  /* The built-in classes and the uploaded ones the character took (its own snapshot of each). */
  const classes = useMemo(() => (gw ? GW : withClasses(SRD_CONTENT, build.classes)).classes, [gw, build.classes]);
  const cls = classes.find((c) => c.id === build.classId);
  const [classPreview, setClassPreview] = useState<string | null>(null);
  /* The owner's uploaded classes, to take one: its snapshot comes when it is picked. */
  const [myClasses, setMyClasses] = useState<UploadedClassEntry[]>([]);
  useEffect(() => void listMyClasses().then(setMyClasses, () => undefined), []);
  const takeClass = async (id: string) => {
    const key = homeKey(id);
    /* A Graywatch class starts with any gear: what was picked stays. */
    if (gw) return change((b) => ({ ...dropChoices(b, 'class/skills', 'class/focus'), classId: id }));
    if (!key) return change((b) => ({ ...dropChoices(b, 'class/', 'class@'), classId: id }));
    try {
      const def = (await readMyClass(key)).def;
      const err = await submit({ type: 'character.useClass', classId: id });
      if (err && !/already has this version/.test(err)) return setError(err);
      change((b) => ({ ...dropChoices(b, 'class/', 'class@'), classId: id, classes: [...(b.classes ?? []).filter((c) => c.id !== id), def] }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const [racePreview, setRacePreview] = useState<string | null>(null);
  const [bgPreview, setBgPreview] = useState<string | null>(null);
  const open = (prefixes: string[]) => derived.pending.filter((p) => prefixes.some((x) => p.id.startsWith(x))).length;
  const finish = async () => {
    setFinishing(true);
    setError(null);
    const err = (await submit({ type: 'character.saveDraft', build })) ?? (await submit({ type: 'character.finalize' }));
    setFinishing(false);
    if (err) return setError(err);
    /* Finished: it is kept, whatever happens next. */
    gone.current = true;
    await reload();
  };
  /*
   * A character is only kept once finished. Leaving the builder any other way
   * lets the draft go: Cancel and the page's links ask first; the browser's
   * Back cannot be asked about, so it simply lets go; a reload or a closed tab
   * gets the browser's own warning once something has been chosen.
   */
  const here = `#/character/${view.characterId}`;
  const gone = useRef(false);
  const dump = useCallback(async () => {
    if (gone.current) return;
    gone.current = true;
    try {
      await api('DELETE', `/characters/${view.characterId}`);
    } catch {
      /* Already gone, or the server is away: the draft stays, as before. */
    }
    reloadMe?.();
  }, [view.characterId, reloadMe]);
  const leave = async (to: string, cancelling = false) => {
    if (
      !(await ask({
        title: cancelling ? 'Cancel this character?' : 'Leave this character?',
        body: 'It is kept only once finished: leaving now lets it go, with everything chosen so far.',
        ok: cancelling ? 'Cancel character' : 'Leave',
        cancel: 'Keep making it',
        danger: true,
      }))
    )
      return;
    await dump();
    location.hash = to;
  };
  const cancel = () => leave('#/', true);
  /* Gone from the page some other way (the browser's Back): the draft goes too. Not when finished (gone is set). */
  const dumpRef = useRef(dump);
  dumpRef.current = dump;
  useEffect(
    () => () => {
      if (location.hash !== here) void dumpRef.current();
    },
    [here],
  );
  const dirty = useRef(false);
  dirty.current = !!build.race || !!build.classId || !!build.background || !!build.details.name.trim();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (gone.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      const to = a?.getAttribute('href');
      if (!a || !to?.startsWith('#') || a.target === '_blank' || to === here) return;
      e.preventDefault();
      e.stopPropagation();
      void leave(to);
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!dirty.current || gone.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('click', onClick, true);
    addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      removeEventListener('beforeunload', onUnload);
    };
  });
  /* A new picture (header or Finish card): sent at once, its own intent; the build on this page is kept. */
  const setPicture: Submit = async (i) => {
    const e = await submit(i);
    await reload();
    return e;
  };

  /* The subclass, when it comes at 1st level, is a step of its own; what hangs under it stays in Choices. */
  const subclassChoice = derived.choices.find((c) => c.subclass);
  /* A race's one-of pick (a dragonborn's ancestry) is a step of its own, after the race. */
  const raceSteps = derived.choices.filter((c) => c.kind === 'option' && /^(race|subrace)\//.test(c.id));
  /* So is one hanging under the subclass (a draconic sorcerer's dragon ancestor), after the subclass. */
  /* The Graywatch ruleset: the third focus is a step of its own, and so is the gear. */
  const focusStep = gw ? derived.choices.filter((c) => c.id === talents.FOCUS_CHOICE) : [];
  const gear = gw ? derived.choices.filter((c) => GW_GEAR.includes(c.id)) : [];
  const subSteps = subclassChoice ? derived.choices.filter((c) => c.kind === 'option' && c.id.startsWith(`${subclassChoice.id}=`) && !isEquipment(c)) : [];
  const ownSteps = [...raceSteps, ...subSteps, ...focusStep];
  const picks = derived.choices.filter((c) => c.kind !== 'ability' && !isEquipment(c) && !c.subclass && !ownSteps.includes(c) && !gear.includes(c));
  /* Cantrips and spells are a step of their own; the rest share the Choices step, on tabs. */
  const spellList = picks.filter(isSpellPick);
  const choiceList = picks.filter((c) => !isSpellPick(c));
  const langs = mergeLanguages(
    choiceList.filter((c) => c.kind === 'language'),
    build,
  );
  const groups = choiceGroups(choiceList, derived.pending, langs);
  const [tabWanted, setTab] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<string | null>(null);
  const sub = groups.find((g) => g.id === subTab) ?? groups[0];
  const [subracePreview, setSubracePreview] = useState<string | null>(null);
  const [raceGroup, setRaceGroup] = useState<'classic' | 'beast'>(race?.source === 'original' ? 'beast' : 'classic');
  /* The class step's tabs, as the race step's: opens on the group of the class picked. */
  const [classGroup, setClassGroup] = useState<'classic' | 'original' | 'homebrew'>(build.classId && homeKey(build.classId) ? 'homebrew' : 'classic');
  const [sheetOpen, setSheetOpen] = useState(() => localStorage.getItem('gw.builderSheet') !== 'closed');
  const toggleSheet = () =>
    setSheetOpen((o) => {
      localStorage.setItem('gw.builderSheet', o ? 'closed' : 'open');
      return !o;
    });

  const subraceStep = !!race && (race.subraces.length > 1 || !!race.subraceOptional);
  const points = derived.sheet.talents?.points;
  const talentErrors = derived.errors.filter((e) => e.path === 'talents');
  const crumbs: Crumb[] = [
    ...(rulesets || gw ? [{ id: 'ruleset', label: 'Ruleset', left: 0 }] : []),
    { id: 'race', label: 'Race', left: build.race ? 0 : 1 },
    ...(subraceStep ? [{ id: 'subrace', label: race!.subraceOptional ? 'Lineage' : 'Subrace', left: build.subrace || race!.subraceOptional ? 0 : 1 }] : []),
    ...raceSteps.map((c) => ({ id: `pick:${c.id}`, label: c.label, left: open([c.id]) })),
    { id: 'class', label: 'Class', left: build.classId ? 0 : 1 },
    ...focusStep.map((c) => ({ id: `pick:${c.id}`, label: c.label, left: open([c.id]) })),
    ...(subclassChoice ? [{ id: 'subclass', label: 'Subclass', left: derived.pending.some((p) => p.id === subclassChoice.id) ? 1 : 0 }] : []),
    ...subSteps.map((c) => ({ id: `pick:${c.id}`, label: c.label, left: open([c.id]) })),
    { id: 'abilities', label: 'Abilities', left: (pointsLeft(build) > 0 ? 1 : 0) + derived.pending.filter((p) => p.kind === 'ability').length },
    ...(gear.length ? [{ id: 'gear', label: 'Gear', left: open(GW_GEAR) }] : []),
    /* Points may be left over; but not all of them, and not more spent than there are. */
    ...(gw && build.classId ? [{ id: 'talents', label: 'Talents', left: talentErrors.length || !points?.spent ? 1 : 0 }] : []),
    { id: 'background', label: 'Background', left: build.background ? 0 : 1 },
    { id: 'choices', label: 'Choices', left: groups.reduce((n, g) => n + (g.left ?? 0), 0) },
    /* Cantrips and spells, each a step of its own when the class has them. */
    ...SPELL_STEPS.filter((k) => spellList.some((c) => c.kind === k.kind)).map((k) => ({
      id: k.id,
      label: k.label,
      left: spellList.filter((c) => c.kind === k.kind && derived.pending.some((p) => p.id === c.id)).length,
    })),
    /* The last step: name and story, then Finish character at its foot. */
    { id: 'finish', label: 'Finish', left: build.details.name.trim() ? 0 : 1 },
  ];
  /* A step that went away (a race with no subraces) falls back to the one before it. */
  const tab = tabWanted === null ? crumbs[0]!.id : crumbs.some((c) => c.id === tabWanted) ? tabWanted : tabWanted === 'subrace' ? 'race' : 'class';
  /* On a spell step, its picks grouped by where they come from. */
  const spellKind = SPELL_STEPS.find((k) => k.id === tab)?.kind;
  const spellGroups = (
    spellKind
      ? choiceGroups(
          spellList.filter((c) => c.kind === spellKind),
          derived.pending,
          null,
        )
      : []
  ).sort((a, b) => Number(!a.id.startsWith('Class')) - Number(!b.id.startsWith('Class')));
  const [spellTab, setSpellTab] = useState<string | null>(null);
  const spellSub = spellGroups.find((g) => g.id === spellTab) ?? spellGroups[0];
  const at = crumbs.findIndex((c) => c.id === tab);
  const go = (id: string) => {
    setTab(id);
    document.getElementById('editor-tab')?.scrollTo({ top: 0 });
  };
  const RACE_GROUPS = { classic: SRD_CONTENT.races.filter((r) => r.source !== 'original'), beast: SRD_CONTENT.races.filter((r) => r.source === 'original') };

  return (
    <div className="page wide editor fitted">
      <div className="editor-head">
        <Portrait
          characterId={view.characterId}
          art={view.state.portrait}
          fx={build.details.portraitFx}
          name={build.details.name.trim() || 'New character'}
          size={48}
          submit={setPicture}
        />
        <h1>{build.details.name.trim() || 'New character'}</h1>
      </div>
      <Crumbs crumbs={crumbs} current={tab} onGo={go} label="Steps" gated />
      <div className={`editor-grid ${sheetOpen ? '' : 'sheet-shut'}`}>
        <div className="editor-pane">
          <section
            className={`editor-section tab-panel ${['ruleset', 'race', 'subrace', 'class', 'subclass', 'background'].includes(tab) ? 'pick-panel' : ''}`}
            id="editor-tab"
            role="tabpanel"
            aria-labelledby={`crumb-${tab}`}
          >
            {tab === 'ruleset' && (
              <PickStep title="Choose your ruleset" side={<RulesetCallout gw={(rulesetPreview ?? (gw ? 'talents' : '5e')) === 'talents'} />}>
                <TileGrid
                  label="Ruleset"
                  tiles={[
                    { id: '5e', label: '5e', note: 'Classes, levels and spell slots.', icon: <RulesetIcon gw={false} /> },
                    { id: 'talents', label: 'Graywatch', note: 'Talents you buy, armour that stops damage.', icon: <RulesetIcon gw /> },
                  ]}
                  value={gw ? 'talents' : '5e'}
                  onPick={(id) => pickRuleset(id === 'talents' ? 'talents' : undefined)}
                  onPreview={setRulesetPreview}
                />
              </PickStep>
            )}

            {tab === 'gear' && (
              <div className="choices-step">
                <h3>Gear</h3>
                <p className="muted small">
                  Armour stops part of each hit, but its Burden wears on you: whatever your Strength cannot carry comes off your AC, spells and stealth.
                </p>
                <Scroller className="choices-scroll" label="Gear">
                  <ChoiceList choices={gear} build={build} sheet={derived.sheet} errors={derived.errors} change={change} />
                </Scroller>
              </div>
            )}

            {tab === 'talents' && points && (
              <div className="choices-step">
                {talentErrors.map((e) => (
                  <p key={e.message} className="error small">
                    {e.message}
                  </p>
                ))}
                <TalentPicker taken={build.talents ?? []} focuses={derived.sheet.talents!.focuses} level={1} onChange={setTalents} />
              </div>
            )}

            {tab === 'race' && (
              <PickStep
                title="Choose your race"
                tools={
                  <div className="seg race-groups" role="radiogroup" aria-label="Peoples">
                    {(['classic', 'beast'] as const).map((g) => (
                      <button key={g} role="radio" aria-checked={raceGroup === g} className={raceGroup === g ? 'on' : ''} onClick={() => setRaceGroup(g)}>
                        {g === 'classic' ? 'Classic peoples' : 'Beast-folk'}
                      </button>
                    ))}
                  </div>
                }
                side={(() => {
                  /* Hovering a race shows it; otherwise the one picked. */
                  const shown = (gw ? GW : SRD_CONTENT).races.find((r) => r.id === racePreview) ?? race;
                  return shown ? (
                    <RaceCallout race={shown} gw={gw} preview={shown !== race} />
                  ) : (
                    <p className="muted small">Point at a race to read about it.</p>
                  );
                })()}
              >
                <TileGrid
                  label="Race"
                  tiles={RACE_GROUPS[raceGroup].map((r) => ({
                    id: r.id,
                    label: r.name,
                    note: raceIntro(r.id)?.tagline ?? `${r.speedFt} ft · ${r.size}`,
                    icon: <RaceEmblem raceId={r.id} size={48} />,
                    glow: raceGlow(r.id),
                    tag: factionOf(r.id) ?? (r.source === 'original' ? 'Graywatch original' : undefined),
                  }))}
                  value={build.race}
                  onPick={(id) =>
                    change((b) => {
                      const r = SRD_CONTENT.races.find((x) => x.id === id);
                      return {
                        ...dropChoices(b, 'race/', 'subrace/'),
                        race: id,
                        subrace: r?.subraces.length === 1 && !r.subraceOptional ? r.subraces[0]!.id : b.race === id ? b.subrace : null,
                      };
                    })
                  }
                  onPreview={setRacePreview}
                />
              </PickStep>
            )}

            {tab === 'subrace' && race && (
              <PickStep
                title={race.subraceOptional ? `${race.name} lineage (optional)` : `${race.name} subrace`}
                side={(() => {
                  const id = subracePreview ?? build.subrace;
                  const shown = race.subraces.find((x) => x.id === id);
                  return <RaceCallout race={race} gw={gw} sub={shown} preview={!!subracePreview && subracePreview !== build.subrace} />;
                })()}
              >
                <TileGrid
                  label={race.subraceOptional ? 'Lineage' : 'Subrace'}
                  tiles={[
                    ...(race.subraceOptional
                      ? [
                          {
                            id: CLASSIC,
                            label: `Classic ${race.name.toLowerCase()}`,
                            note: 'The race as the SRD gives it, with no lineage.',
                            icon: <RaceEmblem raceId={race.id} size={48} />,
                            glow: raceGlow(race.id),
                          },
                        ]
                      : []),
                    ...race.subraces.map((x) => ({
                      id: x.id,
                      label: x.name,
                      note: x.summary,
                      tag: x.source === 'original' ? 'Graywatch original' : undefined,
                      icon: <RaceEmblem raceId={race.id} subraceId={x.id} size={48} />,
                      glow: raceGlow(race.id, x.id),
                    })),
                  ]}
                  value={build.subrace ?? (race.subraceOptional ? CLASSIC : null)}
                  onPick={(id) => change((b) => ({ ...dropChoices(b, 'subrace/'), subrace: id === CLASSIC ? null : id }))}
                  onPreview={(id) => setSubracePreview(id === CLASSIC ? null : id)}
                />
              </PickStep>
            )}

            {tab === 'class' && (
              <PickStep
                title="Choose your class"
                tools={
                  gw ? null : (
                    <div className="seg race-groups" role="radiogroup" aria-label="Classes">
                      {(
                        [
                          ['classic', 'Classic'],
                          ['original', 'Graywatch originals'],
                          ['homebrew', 'Homebrew'],
                        ] as const
                      ).map(([g, label]) => (
                        <button key={g} role="radio" aria-checked={classGroup === g} className={classGroup === g ? 'on' : ''} onClick={() => setClassGroup(g)}>
                          {label}
                        </button>
                      ))}
                    </div>
                  )
                }
                side={(() => {
                  /* Hovering a class shows it; otherwise the one picked. */
                  const shown = classes.find((c) => c.id === classPreview) ?? cls;
                  const upload = !shown && classPreview ? myClasses.find((c) => c.id === classPreview) : undefined;
                  if (upload)
                    return (
                      <p className="muted small">
                        <b>{upload.name}</b>, your own class: {upload.automated} features play by themselves, {upload.gm} are With GM. Pick it to see it in
                        full.
                      </p>
                    );
                  if (shown && gw) return <GwClassCallout cls={shown} preview={shown !== cls} />;
                  return shown ? (
                    <>
                      <ClassCallout cls={shown} preview={shown !== cls} />
                      <p className="muted small">Levels 1 to {maxClassLevel(shown)} are available so far.</p>
                    </>
                  ) : (
                    <p className="muted small">Point at a class to read about it.</p>
                  );
                })()}
              >
                {!gw && classGroup === 'original' && <p className="muted">None yet: classes of Graywatch's own will be here.</p>}
                {!gw && classGroup === 'homebrew' && myClasses.length === 0 && !(build.classes ?? []).some((c) => homeKey(c.id)) && (
                  <p className="muted">
                    No homebrew classes yet. Upload one on the <a href="#/homebrew">Homebrew</a> page.
                  </p>
                )}
                <TileGrid
                  label="Class"
                  tiles={[
                    ...(gw ? GW.classes : classGroup === 'classic' ? SRD_CONTENT.classes : []).map((c) => ({
                      id: c.id,
                      label: c.name,
                      note: gw ? talents.CLASS_SUMMARY[c.id] : classIntro(c.id)?.tagline,
                      icon: <Emblem classId={c.id} size={48} />,
                      glow: emblemGlow(c.id),
                    })),
                    /* Uploaded classes: the owner's own, and any the character took that its owner no longer has. */
                    ...(!gw && classGroup === 'homebrew'
                      ? [
                          ...myClasses.map((c) => ({ id: c.id, name: c.name })),
                          ...(build.classes ?? []).filter((c) => !myClasses.some((m) => m.id === c.id)).map((c) => ({ id: c.id, name: c.name })),
                        ]
                      : []
                    ).map((c) => ({
                      id: c.id,
                      label: c.name,
                      tag: 'Homebrew',
                      icon: <Emblem classId={c.id} size={48} />,
                      glow: emblemGlow(c.id),
                    })),
                  ]}
                  value={build.classId}
                  onPick={(id) => void takeClass(id)}
                  onPreview={setClassPreview}
                />
              </PickStep>
            )}

            {tab === 'subclass' && subclassChoice && cls && (
              /* The same split as the level-up's: subclasses down the left, the class's table with the one picked on the right. */
              <div className="sub-step">
                <ChoiceList choices={[subclassChoice]} build={build} sheet={derived.sheet} errors={derived.errors} change={change} />
              </div>
            )}

            {tab === 'abilities' && (
              <>
                <h3>Ability scores</h3>
                <PointBuy
                  build={build}
                  sheetAbilities={derived.sheet.abilities}
                  parts={derived.sheet.abilityParts}
                  choices={derived.choices.filter((c) => c.kind === 'ability')}
                  change={change}
                />
              </>
            )}

            {tab === 'background' && (
              <PickStep
                title="Background"
                side={(() => {
                  const shown = BACKGROUNDS.find((b) => b.id === (bgPreview ?? build.background));
                  return shown ? (
                    <BackgroundCallout bg={shown} preview={!!bgPreview && bgPreview !== build.background} />
                  ) : (
                    <p className="muted small">Point at a background to read about it.</p>
                  );
                })()}
              >
                <TileGrid
                  label="Background"
                  size="small"
                  tiles={BACKGROUNDS.map((b) => ({
                    id: b.id,
                    label: b.name,
                    ...(b.source === 'graywatch' ? { tag: 'Graywatch original' } : {}),
                  }))}
                  value={build.background}
                  onPick={(id) => change((b) => ({ ...dropChoices(b, 'background/'), background: id }))}
                  onPreview={setBgPreview}
                />
              </PickStep>
            )}

            {tab === 'choices' && (
              <div className="choices-step">
                <h3>Choices</h3>
                {groups.length === 0 ? (
                  <p className="muted">Pick a race, class and background first; their choices appear here.</p>
                ) : (
                  <>
                    <SubTabs tabs={groups} current={sub!.id} onGo={setSubTab} />
                    {/* The tab's picks scroll under the tabs, with the gilt arrows when they run long. Ability score choices (a half-elf's +1s) sit in the point buy table; starting equipment is filled in. */}
                    <Scroller key={sub!.id} className="choices-scroll" label={sub!.label}>
                      {sub!.id === 'Languages' && langs ? (
                        /* Every language pick (race, background, class) as one: the picks are shared out to each source behind the scenes. */
                        <ChoiceList
                          choices={[langs.choice]}
                          build={langs.build}
                          sheet={derived.sheet}
                          errors={langs.errors(derived.errors)}
                          change={(f) => change((b) => langs.apply(b, f(structuredClone(langs.build)).choices[langs.choice.id] ?? []))}
                        />
                      ) : (
                        <ChoiceList
                          choices={choiceList.filter((c) => groupOf(c) === sub!.id)}
                          build={build}
                          sheet={derived.sheet}
                          errors={derived.errors}
                          change={change}
                        />
                      )}
                    </Scroller>
                  </>
                )}
              </div>
            )}

            {ownSteps.map(
              (c) =>
                tab === `pick:${c.id}` && (
                  <div key={c.id} className="choices-step">
                    <h3>{c.label}</h3>
                    <Scroller key={c.id} className="choices-scroll" label={c.label}>
                      <ChoiceList choices={[c]} build={build} sheet={derived.sheet} errors={derived.errors} change={change} />
                    </Scroller>
                  </div>
                ),
            )}

            {SPELL_STEPS.map(
              (k) =>
                tab === k.id && (
                  <div key={k.id} className="choices-step">
                    <h3>{k.label}</h3>
                    {/* Picks from more than one source (a high elf's wizard cantrip beside the class's) each get a tab, so none hides below a long list. */}
                    {spellGroups.length > 1 && <SubTabs tabs={spellGroups} current={spellSub!.id} onGo={setSpellTab} />}
                    <Scroller key={`${k.id}/${spellSub?.id}`} className="choices-scroll" label={k.label}>
                      <ChoiceList
                        choices={spellList.filter((c) => c.kind === k.kind && (!spellSub || groupOf(c) === spellSub.id))}
                        build={build}
                        sheet={derived.sheet}
                        errors={derived.errors}
                        change={change}
                      />
                    </Scroller>
                  </div>
                ),
            )}

            {tab === 'finish' && (
              <div className="finish">
                <div className="finish-main">
                  <h3>Name & story</h3>
                  <NameField value={build.details.name} onChange={(name) => change((b) => ({ ...b, details: { ...b.details, name } }))} />
                  <DetailsFields details={build.details} onChange={(d) => change((b) => ({ ...b, details: { ...b.details, ...d } }))} />
                  <p className="muted small">
                    {gw ? 'Your gear, and what your background brings, is included' : 'Starting equipment for your class and background is included'}; add or
                    drop gear later from the sheet's inventory.
                  </p>
                  <Problems errors={derived.errors.map((e) => e.message)} pending={derived.pending.map((p) => p.label)} />
                </div>
                {/* The picture: on the sheet and as its token on every map; and the effect around it. */}
                <div className="finish-portrait">
                  <TokenCard
                    characterId={view.characterId}
                    art={view.state.portrait}
                    fx={build.details.portraitFx}
                    name={build.details.name.trim() || 'New character'}
                    submit={setPicture}
                  />
                  <PortraitFxPicker
                    art={view.state.portrait}
                    characterId={view.characterId}
                    value={build.details.portraitFx}
                    onChange={(fx) =>
                      change((b) => {
                        const { portraitFx: _old, ...rest } = b.details;
                        return { ...b, details: fx ? { ...rest, portraitFx: fx } : rest };
                      })
                    }
                  />
                </div>
              </div>
            )}
          </section>
          <div className="pane-foot">
            <button onClick={() => void cancel()}>Cancel</button>
            {at > 0 && <button onClick={() => go(crumbs[at - 1]!.id)}>‹ {crumbs[at - 1]!.label}</button>}
            {error && <span className="error small">{error}</span>}
            {at < crumbs.length - 1 ? (
              <button
                className={`primary ${crumbs[at]!.left ? '' : 'proceed'}`}
                disabled={!!crumbs[at]!.left}
                title={crumbs[at]!.left ? 'Finish this step first' : undefined}
                onClick={() => go(crumbs[at + 1]!.id)}
              >
                {crumbs[at + 1]!.label} ›
              </button>
            ) : (
              /* It burns once nothing is left to choose. */
              <button
                className="primary ignite"
                disabled={!derived.complete || finishing}
                title={derived.complete ? undefined : 'Finish opens once nothing is left to choose.'}
                onClick={finish}
              >
                Finish character
              </button>
            )}
          </div>
        </div>
        {sheetOpen ? (
          <aside className="editor-sheet">
            <button className="sheet-toggle" aria-label="Hide the character sheet" title="Hide the sheet" onClick={toggleSheet}>
              ›
            </button>
            <SheetPreview sheet={derived.sheet} />
          </aside>
        ) : (
          <button className="sheet-tab" aria-label="Show the character sheet" onClick={toggleSheet}>
            <span>Character sheet</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** A pick step: the tiles on the left, what the one pointed at (or picked) is about on the right. */
function PickStep({ title, tools, side, children }: { title: string; tools?: ReactNode; side: ReactNode; children: ReactNode }) {
  return (
    <div className="pick-step">
      <div className="pick-main">
        <div className="pick-head">
          <h3>{title}</h3>
          {tools}
        </div>
        {children}
      </div>
      <aside className="pick-side" aria-live="polite">
        {side}
      </aside>
    </div>
  );
}

/** A race, or one of its lineages, as a player would weigh it. */
function RaceCallout({ race, sub, preview, gw }: { race: RaceDef; sub?: SubraceDef | undefined; preview: boolean; gw?: boolean }) {
  const intro = raceIntro(race.id);
  const gone = sub?.replaces ?? {};
  return (
    <div className={`class-callout ${preview ? 'preview' : ''}`}>
      <div className="callout-head with-emblem">
        <RaceEmblem raceId={race.id} subraceId={sub?.id} size={72} />
        <div>
          <b>{sub?.name ?? race.name}</b>
          <span className="muted"> {sub?.summary ?? intro?.tagline}</span>
          {intro?.faction && <FactionTag faction={intro.faction} note={intro.factionNote} />}
        </div>
      </div>
      {intro && <p>{intro.intro}</p>}
      <p className="small">
        Speed {race.speedFt} ft · {race.size}
        {gw ? ` · ${talents.RACE_HP[race.id] ?? talents.DEFAULT_RACE_HP} hit points to start with` : ''}
      </p>
      <Traits
        grants={[
          {
            ...race.grants,
            features: race.grants.features?.filter((f) => !gone.features?.includes(f.id)),
          },
          sub?.grants,
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------- finished character */

function FinishedCharacter({
  view,
  me,
  submit,
  reload,
  tab: opening,
}: {
  view: CharacterView;
  me: Me;
  submit: Submit;
  reload: () => Promise<void>;
  tab?: string;
}) {
  /* A new picture (header or Name & story card): sent at once, its own intent. */
  const setPicture: Submit = async (i) => {
    const e = await submit(i);
    await reload();
    return e;
  };
  const s = view.state;
  const sheet = s.sheet!;
  const gw = s.build.ruleset === 'talents';
  const classes = useMemo(() => (gw ? GW : withClasses(SRD_CONTENT, s.build.classes)).classes, [gw, s.build.classes]);
  /* The Graywatch ruleset: the talents as they are being changed. */
  const [taken, setTaken] = useState<string[]>(s.build.talents ?? []);
  const takenEdited = JSON.stringify(taken) !== JSON.stringify(s.build.talents ?? []);
  const cls = classes.find((c) => c.id === s.levels[0]?.classId);
  const next = s.levels.length + 1;
  /* The class the next level goes to (multiclassing: any): the class of the last level taken, until another is picked. */
  const lastCls = classes.find((c) => c.id === s.levels[s.levels.length - 1]?.classId) ?? cls;
  const [takeId, setTakeId] = useState<string | null>(null);
  const lvCls = classes.find((c) => c.id === (takeId ?? lastCls?.id));
  const at = lvCls ? levelAt([...s.levels, { classId: lvCls.id }], next) : null;
  /* The level's own choices, and the free feat the campaign gives at it. */
  const ofLevel = (k: string) => !!at && (k.startsWith(at.prefix) || k.startsWith(freeFeatPath(next)));
  /* Classes that can still go up (the content may stop short of 20th), and the cap of 20 in all. */
  const levelOf = (id: string) => s.levels.filter((l) => l.classId === id).length;
  const mine = [...new Set(s.levels.map((l) => l.classId))];
  const canLevel = !!cls && next <= 20 && classes.some((c) => c.levels[String(levelOf(c.id) + 1)]);
  const [levelling, setLevelling] = useState(false);
  const [levelChoices, setLevelChoices] = useState<Record<string, string[]>>({});
  /* One pick the class lets go of as it levels, and what takes its place. */
  const [swap, setSwap] = useState<{ choice: string; from: string; to: string } | null>(null);
  const [hp, setHp] = useState<'average' | 'roll' | 'entered'>('average');
  const [entered, setEntered] = useState('');
  const [classOpen, setClassOpen] = useState(false);
  const [hpOpen, setHpOpen] = useState(false);
  const [details, setDetails] = useState(s.build.details);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const average = lvCls ? Math.floor(lvCls.hitDie / 2) + 1 : 0;
  const levelBuild = useMemo(() => {
    const choices = { ...s.build.choices, ...levelChoices };
    if (swap?.to) choices[swap.choice] = (choices[swap.choice] ?? []).map((x) => (x === swap.from ? swap.to : x));
    return { ...s.build, choices };
  }, [s.build, levelChoices, swap]);
  const preview = useMemo(
    () =>
      levelling && lvCls
        ? deriveSheet(levelBuild, { levels: [...s.levels, { classId: lvCls.id, hp: hp === 'entered' && Number(entered) ? Number(entered) : average }] })
        : null,
    [levelling, lvCls, levelBuild, s.levels, hp, entered, average],
  );
  const editPreview = useMemo(
    () => deriveSheet({ ...s.build, details, ...(gw ? { talents: taken } : {}) }, { levels: s.levels }),
    [s.build, s.levels, details, gw, taken],
  );
  /* The adjustments being edited, and the scores they make. */
  const [adjust, setAdjust] = useState<Partial<Record<Ability, number>>>(s.build.adjust ?? {});
  const adjustPreview = useMemo(() => deriveSheet({ ...s.build, adjust }, { levels: s.levels, rolled: s.rolled }).sheet, [s.build, s.levels, s.rolled, adjust]);
  const adjustEdited = JSON.stringify(adjust) !== JSON.stringify(s.build.adjust ?? {});
  const newChoices = (at && preview?.choices.filter((c) => ofLevel(c.id))) || [];
  /* Picks this class may trade as it gains the level: what it has now, and what the new level offers. */
  const tradable = levelling && lvCls ? editPreview.choices.filter((c) => c.swap === lvCls.id && c.picked.length) : [];
  const tradeTo = swap ? (preview?.choices.find((c) => c.id === swap.choice)?.options ?? []).filter((o) => !s.build.choices[swap.choice]?.includes(o.id)) : [];
  /*
   * The level's choices one at a time: a tab for each, a choice an option
   * opens (a subclass's own pick) getting its own once that option is picked;
   * a trade if the class allows one; and the class's table.
   */
  const luTabs: Crumb[] = [
    ...newChoices.map((c) => ({ id: c.id, label: c.label, left: Math.max(0, c.count - c.picked.length) })),
    ...(tradable.length ? [{ id: 'trade', label: 'Release a pick (optional)', left: null }] : []),
    ...(swap ? [{ id: 'take', label: 'Take instead', left: swap.to ? 0 : 1 }] : []),
    { id: 'table', label: `${lvCls?.name ?? 'Class'} table`, left: null },
  ];
  const [luTabPicked, setLuTab] = useState<string | null>(null);
  const luTab = luTabs.some((x) => x.id === luTabPicked) ? luTabPicked! : (luTabs.find((x) => x.left)?.id ?? luTabs[0]!.id);
  /* The tab shown stays until another is clicked (finishing it does not move on); a new level-up starts afresh. */
  useEffect(() => {
    if (!levelling) setLuTab(null);
    else if (luTabPicked !== luTab) setLuTab(luTab);
  }, [levelling, luTab, luTabPicked]);
  /* The level's steps, one at a time, with Previous and Next: nothing moves on by itself. On the last step, a choice still open is offered before Become. */
  const luAt = luTabs.findIndex((x) => x.id === luTab);
  const luPrev = luAt > 0 ? luTabs[luAt - 1] : undefined;
  const luNextStep = luTabs[luAt + 1];
  const luOpen = luTabs.find((x) => x.left);
  const luDone = !luTabs[luAt]?.left;
  /* The hit point cards float until one is picked, or a click lands elsewhere. */
  const hpWrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!hpOpen) return;
    const away = (e: PointerEvent) => {
      if (!hpWrap.current?.contains(e.target as Node)) setHpOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [hpOpen]);
  const subclassId = cls ? subclassFor(s, editPreview.choices, cls.id) : null;
  /* What a class's next level brings, in a line. */
  const brings = (c: ClassDef, k: number) => {
    const sub = subclassFor(s, editPreview.choices, c.id);
    const rows = [...progression(c), ...(sub ? progression(c, sub) : [])].filter((r) => r.level === k);
    const names = rows.flatMap((r) => [
      ...(r.subclass ? [`choose ${r.subclass.toLowerCase()}`] : []),
      ...r.features.map((f) => f.name),
      ...r.choices.map((x) => x.toLowerCase()),
    ]);
    return names.length ? `Brings ${names.join(', ')}.` : 'More hit points, and your training deepens.';
  };
  const pickClass = (id: string) => {
    setTakeId(id === lastCls?.id ? null : id);
    setSwap(null);
    setLevelChoices({});
    setEntered('');
    setLuTab(null);
  };
  const multi = (sheet.classes?.length ?? 1) > 1;
  const classLine = multi
    ? sheet
        .classes!.map((x) => `${classes.find((c) => c.id === x.classId)?.name ?? nameOf(x.classId)} ${x.level}${x.subclass ? ` (${x.subclass})` : ''}`)
        .join(' / ')
    : `${cls?.name ?? ''}`;
  /* The banner's shorter line: classes and levels, the subclasses left to the summary above. */
  const bannerLine = multi
    ? sheet.classes!.map((x) => `${classes.find((c) => c.id === x.classId)?.name ?? nameOf(x.classId)} ${x.level}`).join(' / ')
    : classLine;
  const edited = JSON.stringify(details) !== JSON.stringify(s.build.details);

  const run = async (intent: CharacterIntent, after?: () => void) => {
    setBusy(true);
    const err = await submit(intent);
    setBusy(false);
    setError(err);
    if (!err) {
      after?.();
      await reload();
    }
  };
  const hpIntent: LevelHp = hp === 'entered' ? { entered: Number(entered) } : hp;
  /* Name and story save together; the button shows under each while there are changes. */
  const SaveDetails = () =>
    edited ? (
      <div className="row-actions">
        <button className="primary" disabled={busy || !details.name.trim()} onClick={() => run({ type: 'character.edit', details })}>
          Save changes
        </button>
        <button className="link" onClick={() => setDetails(s.build.details)}>
          undo
        </button>
      </div>
    ) : null;

  const [tab, setTab] = useState(opening ?? 'level');
  const crumbs: Crumb[] = [
    { id: 'level', label: `Levels · ${sheet.level}`, left: canLevel && s.levelsGranted > 0 ? s.levelsGranted : null },
    ...(gw ? [{ id: 'talents', label: 'Talents', left: takenEdited ? 1 : null }] : []),
    { id: 'abilities', label: 'Abilities', left: adjustEdited ? 1 : null },
    { id: 'story', label: 'Name & story', left: edited ? 1 : null },
  ];

  return (
    <div className="page wide editor fitted">
      <div className="editor-head">
        <Portrait characterId={view.characterId} art={view.state.portrait} fx={details.portraitFx} name={sheet.name} size={48} submit={setPicture} />
        <h1>{sheet.name}</h1>
        <span className="muted">
          Level {sheet.level} {nameOf(sheet.race)} {multi ? classLine : (cls?.name ?? nameOf(sheet.classId))}
        </span>
        <a className="button primary" href={`#/character/${view.characterId}/sheet`}>
          Open character sheet
        </a>
      </div>
      <Crumbs crumbs={crumbs} current={tab} onGo={setTab} label="Sections" />
      <div className="editor-grid">
        <div className="editor-pane">
          <section className="editor-section tab-panel" id="editor-tab" role="tabpanel" aria-labelledby={`crumb-${tab}`}>
            {error && <p className="error">{error}</p>}
            {tab === 'talents' && gw && (
              <div className="choices-step">
                {takenEdited && (
                  <div className="row-actions">
                    <button
                      className="primary"
                      disabled={busy || editPreview.errors.length > 0}
                      onClick={() => run({ type: 'character.talents', talents: taken })}
                    >
                      Save talents
                    </button>
                    <button className="link" onClick={() => setTaken(s.build.talents ?? [])}>
                      undo
                    </button>
                  </div>
                )}
                <TalentPicker taken={taken} focuses={sheet.talents!.focuses} level={sheet.level} onChange={setTaken} />
              </div>
            )}
            {tab === 'level' && !gw && s.ownerId === String(me.accountId) && (
              <ClassUpdates have={s.build.classes ?? []} busy={busy} onUpdate={(id) => run({ type: 'character.useClass', classId: id })} />
            )}
            {tab === 'level' && (
              <>
                {!cls ? null : !levelling ? (
                  <>
                    <div className="level-banner">
                      {multi ? (
                        <span className={`lb-emblems${mine.length > 2 ? ' square' : ''}`}>
                          {mine.map((id) => {
                            const sub = subclassFor(s, editPreview.choices, id);
                            return <Emblem key={id} classId={id} {...(sub ? { subclassId: sub } : {})} size={mine.length > 2 ? 30 : 40} />;
                          })}
                        </span>
                      ) : (
                        <Emblem classId={cls.id} {...(subclassId ? { subclassId } : {})} size={64} />
                      )}
                      <div>
                        <h3>
                          {/* The race beside the classes; the subrace too with one class (several leave it out, for room). */}
                          Level {sheet.level}{' '}
                          {multi ? (
                            <span>
                              · {nameOf(sheet.race)} {bannerLine}
                            </span>
                          ) : (
                            `${sheet.subrace ?? nameOf(sheet.race)} ${cls.name}`
                          )}
                          {!multi && sheet.subclass ? <span> · {sheet.subclass}</span> : null}
                        </h3>
                        {view.campaign && s.levelsGranted > 0 ? (
                          <p className="lb-granted">Your GM has granted {s.levelsGranted === 1 ? 'a level' : `${s.levelsGranted} levels`}.</p>
                        ) : (
                          !canLevel && <p className="muted small">Level {next} is not available yet.</p>
                        )}
                      </div>
                      <div className="lb-actions">
                        {canLevel && (
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              gw ? void run({ type: 'character.levelUp', choices: {}, hp: 'average' }, () => setTab('talents')) : setLevelling(true)
                            }
                          >
                            Level up to {next}
                          </button>
                        )}
                        {s.levels.length > 1 && (
                          <button
                            className="link"
                            disabled={busy}
                            title="Takes back the last level: its hit points, hit die and choices"
                            onClick={async () => {
                              if (
                                await ask({
                                  title: 'Level down',
                                  body: `Go back to level ${s.levels.length - 1}? The choices made at level ${s.levels.length} are undone.`,
                                  ok: 'Level down',
                                })
                              )
                                void run({ type: 'character.levelDown' });
                            }}
                          >
                            Level down to {s.levels.length - 1}
                          </button>
                        )}
                      </div>
                    </div>
                    {gw ? (
                      <p className="muted">
                        Each level brings {talents.POINTS_PER_LEVEL} talent points and {talents.HP_PER_LEVEL} hit point, up to level {talents.MAX_LEVEL}. Spend
                        the points on the Talents tab.
                      </p>
                    ) : (
                      <LevelLedger state={s} choices={editPreview.choices} next={canLevel ? next : null} />
                    )}
                  </>
                ) : (
                  <div className="levelup">
                    <div className="level-banner taking">
                      <span className="ll-medal big" aria-hidden>
                        {next}
                      </span>
                      <div>
                        <h3>
                          Taking level {next}
                          {lvCls && at ? (
                            <span>
                              {' '}
                              · {lvCls.name} {at.classLevel}
                            </span>
                          ) : null}
                        </h3>
                        <p className="muted small">{lvCls && at ? brings(lvCls, at.classLevel) : null}</p>
                      </div>
                      <div className="lb-take">
                        <button
                          type="button"
                          className="lb-square lb-split"
                          title={`${lvCls!.name}: take this level in another class (multiclassing)`}
                          aria-label="Change class"
                          onClick={() => setClassOpen(true)}
                        >
                          {/* Left, a ghost of some other class; right, the class this level goes to. */}
                          <span className="lb-half lb-ghost" aria-hidden>
                            <svg viewBox="0 0 40 40" width="28" height="28">
                              <path d="M20 3 L35 8 V19 C35 28 28 34 20 37 C12 34 5 28 5 19 V8 Z" />
                              <text x="20" y="26" textAnchor="middle">
                                ?
                              </text>
                            </svg>
                          </span>
                          <span className="lb-half">
                            <Emblem classId={lvCls!.id} size={28} />
                          </span>
                        </button>
                        <span className="lb-hp-wrap" ref={hpWrap}>
                          <button
                            type="button"
                            className={`lb-square ${hpOpen ? 'on' : ''}`}
                            title={`Hit points for this level: ${hp === 'average' ? `average ${average}` : hp === 'roll' ? `roll d${lvCls!.hitDie}` : `you rolled ${entered || '?'}`}, ${fmt(sheet.mods.con)} Con`}
                            aria-label="Hit points"
                            aria-expanded={hpOpen}
                            onClick={() => setHpOpen(!hpOpen)}
                          >
                            <svg className="lb-heart" viewBox="0 0 24 24" aria-hidden>
                              <path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z" />
                            </svg>
                            <span className="lb-plus" aria-hidden>
                              +{hp === 'average' ? average : hp === 'roll' ? `d${lvCls!.hitDie}` : entered || '?'}
                            </span>
                          </button>
                          {hpOpen && (
                            <div className="lb-float" onKeyDown={(e) => e.key === 'Escape' && setHpOpen(false)}>
                              <div className="hp-cards" role="radiogroup" aria-label="Hit points">
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={hp === 'average'}
                                  className={hp === 'average' ? 'on' : ''}
                                  onClick={() => (setHp('average'), setHpOpen(false))}
                                >
                                  <b>{average}</b>
                                  <span>Take the average</span>
                                  <small>safe and steady</small>
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={hp === 'roll'}
                                  className={hp === 'roll' ? 'on' : ''}
                                  onClick={() => (setHp('roll'), setHpOpen(false))}
                                >
                                  <b>d{lvCls!.hitDie}</b>
                                  <span>Roll the die</span>
                                  <small>the server rolls, once</small>
                                </button>
                                <div
                                  role="radio"
                                  aria-checked={hp === 'entered'}
                                  className={`hp-card-entry ${hp === 'entered' ? 'on' : ''}`}
                                  onClick={() => setHp('entered')}
                                >
                                  <input
                                    type="number"
                                    min={1}
                                    max={lvCls!.hitDie}
                                    value={entered}
                                    placeholder="?"
                                    aria-label="Your roll"
                                    onFocus={() => setHp('entered')}
                                    onChange={(e) => setEntered(e.target.value)}
                                  />
                                  <span>I rolled</span>
                                  <small>at the table, 1 to {lvCls!.hitDie}</small>
                                </div>
                              </div>
                              <p className="muted small">Plus your Constitution modifier ({fmt(sheet.mods.con)}) and any per-level bonus.</p>
                            </div>
                          )}
                        </span>
                      </div>
                    </div>
                    {classOpen && (
                      <div className="hp-backdrop centered" onPointerDown={(e) => e.target === e.currentTarget && setClassOpen(false)}>
                        <div
                          className="hp-modal class-modal"
                          role="dialog"
                          aria-label="Class for this level"
                          onKeyDown={(e) => e.key === 'Escape' && setClassOpen(false)}
                        >
                          <h2>
                            Level {next} <span>· which class?</span>
                          </h2>
                          <div className="class-step" role="radiogroup" aria-label="Class for this level">
                            {mine.map((id) => {
                              const c = classes.find((x) => x.id === id)!;
                              const k = levelOf(id) + 1;
                              const open = !!c.levels[String(k)];
                              const sub = subclassFor(s, editPreview.choices, id);
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  role="radio"
                                  aria-checked={lvCls?.id === id}
                                  className={`class-card ${lvCls?.id === id ? 'on' : ''}`}
                                  disabled={!open}
                                  title={open ? undefined : `${c.name} level ${k} is not available yet`}
                                  onClick={() => (pickClass(id), setClassOpen(false))}
                                >
                                  <Emblem classId={id} {...(sub ? { subclassId: sub } : {})} size={40} />
                                  <span>
                                    <b>
                                      {c.name} {k - 1} → {k}
                                    </b>
                                    <small>{open ? brings(c, k) : 'not available yet'}</small>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          <h5 className="class-step-sub">Start a new class (multiclassing)</h5>
                          {mine.length >= MAX_CLASSES ? (
                            <p className="muted small">A character has at most {MAX_CLASSES} classes.</p>
                          ) : (
                            <div className="class-tiles" role="radiogroup" aria-label="A new class">
                              {classes
                                .filter((c) => !mine.includes(c.id))
                                .map((c) => {
                                  const short = multiclassShortfall(c, sheet.abilities);
                                  const req = Object.entries(c.multiclass?.requires ?? {})
                                    .map(([a, n]) => `${a.toUpperCase()} ${n}`)
                                    .join(c.multiclass?.requiresAny ? ' or ' : ' + ');
                                  return (
                                    <button
                                      key={c.id}
                                      type="button"
                                      role="radio"
                                      aria-checked={lvCls?.id === c.id}
                                      className={`class-tile ${lvCls?.id === c.id ? 'on' : ''} ${short ? 'short' : ''}`}
                                      title={short ? `Outside the rules: ${short}. Your GM decides.` : `Needs ${req}: you have it`}
                                      onClick={() => (pickClass(c.id), setClassOpen(false))}
                                    >
                                      <Emblem classId={c.id} size={28} />
                                      <span>
                                        <b>{c.name}</b>
                                        <small>
                                          d{c.hitDie} · {req}
                                          {short ? ' ✗' : ' ✓'}
                                        </small>
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          )}
                          <div className="row-actions">
                            <button type="button" onClick={() => setClassOpen(false)}>
                              Close
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {luTabs.length > 1 && (
                      <div className="lu-steps" aria-label="Steps">
                        <span className="lu-pips" aria-hidden>
                          {luTabs.map((x, i) => (
                            <i key={x.id} className={`${i === luAt ? 'at' : ''} ${x.left ? 'open' : x.left === 0 ? 'done' : ''}`} />
                          ))}
                        </span>
                        <span>
                          Step {luAt + 1} of {luTabs.length}: <b>{luTabs[luAt]?.label}</b>
                        </span>
                      </div>
                    )}
                    <div className="lu-body">
                      {luTab === 'table' ? (
                        <>
                          {!newChoices.length && (
                            <p className="lu-none">
                              Nothing to choose at this level: just pick how you take your hit points, read what the level brings, and become level {next}.
                            </p>
                          )}
                          <LevelTable
                            cls={lvCls!}
                            subclassId={subclassFor(s, editPreview.choices, lvCls!.id) ?? newChoices.find((x) => x.subclass)?.picked[0] ?? null}
                            have={levelOf(lvCls!.id)}
                          />
                        </>
                      ) : luTab === 'trade' ? (
                        <div className="level-swap">
                          <p className="muted small">
                            {lvCls!.name} may let go of one pick as it gains a level, for another it can take now. This is optional: release one and choose what
                            takes its place in the next step; click it again to keep it after all.
                          </p>
                          {/* Each step drawn as its choice is (spell cards, option cards, a grid), from the choice's own kind. */}
                          <ChoiceList
                            free
                            choices={tradable.map((c) => ({
                              ...c,
                              label: `Release one: ${c.label.toLowerCase()}`,
                              count: 1,
                              options: c.options.filter((o) => c.picked.includes(o.id)),
                            }))}
                            build={{ ...levelBuild, choices: Object.fromEntries(tradable.map((c) => [c.id, swap?.choice === c.id ? [swap.from] : []])) }}
                            sheet={preview!.sheet}
                            errors={[]}
                            change={(f) => {
                              const b = f({
                                ...structuredClone(levelBuild),
                                choices: Object.fromEntries(tradable.map((c) => [c.id, swap?.choice === c.id ? [swap.from] : []])),
                              });
                              /* The step that changed: a new pick to let go, or the old one taken back. */
                              const moved = tradable.find((c) => (b.choices[c.id]?.[0] ?? '') !== (swap?.choice === c.id ? swap.from : ''));
                              const from = moved && b.choices[moved.id]?.[0];
                              if (moved) setSwap(from ? { choice: moved.id, from, to: '' } : null);
                            }}
                          />
                        </div>
                      ) : luTab === 'take' && swap ? (
                        <div className="level-swap">
                          <ChoiceList
                            choices={(() => {
                              const c = tradable.find((x) => x.id === swap.choice)!;
                              return [{ ...c, label: `Take instead: ${c.label.toLowerCase()}`, count: 1, options: tradeTo }];
                            })()}
                            build={{ ...levelBuild, choices: { [swap.choice]: swap.to ? [swap.to] : [] } }}
                            sheet={preview!.sheet}
                            errors={[]}
                            change={(f) => {
                              const b = f({ ...structuredClone(levelBuild), choices: { [swap.choice]: swap.to ? [swap.to] : [] } });
                              setSwap({ ...swap, to: b.choices[swap.choice]?.[0] ?? '' });
                            }}
                          />
                        </div>
                      ) : (
                        <ChoiceList
                          choices={newChoices.filter((x) => x.id === luTab)}
                          build={levelBuild}
                          sheet={preview!.sheet}
                          errors={preview!.errors}
                          change={(f) => {
                            const b = f(structuredClone(levelBuild));
                            setLevelChoices(Object.fromEntries(Object.entries(b.choices).filter(([k]) => ofLevel(k))));
                          }}
                        />
                      )}
                      {/* What is still to choose shows on the tabs (their red counts); only real problems are listed here. */}
                      {preview && <Problems errors={preview.errors.map((e) => e.message)} pending={[]} />}
                      {preview && preview.warnings.length > 0 && (
                        <div className="warnings">
                          <b>Outside the rules</b> (your GM decides):
                          <ul>
                            {preview.warnings.map((w) => (
                              <li key={w.message}>{w.message}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            {tab === 'abilities' && (
              <>
                <h3>Ability scores</h3>
                <AbilityTable
                  parts={adjustPreview.abilityParts}
                  scores={adjustPreview.abilities}
                  adjust={adjust}
                  onAdjust={(a, v) => {
                    const n = { ...adjust, [a]: v };
                    if (!v) delete n[a];
                    setAdjust(n);
                  }}
                  baseCell={(a) => <b>{adjustPreview.abilityParts?.[a].base}</b>}
                  racial={(a) => adjustPreview.abilityParts?.[a].race ?? 0}
                />
                <p className="muted small">
                  Base and racial scores are set when the character is made; improvements and feats come with levels (change them from the character sheet).{' '}
                  <b>Adjust</b> is for what play does to a score: a belt of giant strength, a curse, a blessing. It is added last and may pass 20.
                </p>
                {adjustEdited && (
                  <div className="row-actions">
                    <button className="primary" disabled={busy} onClick={() => run({ type: 'character.edit', adjust })}>
                      Save adjustments
                    </button>
                    <button className="link" onClick={() => setAdjust(s.build.adjust ?? {})}>
                      undo
                    </button>
                  </div>
                )}
              </>
            )}

            {tab === 'story' && (
              /* As the new character's Finish step: name and story, and the portrait in a column of its own. */
              <div className="finish">
                <div className="finish-main">
                  <h3>Name & story</h3>
                  <NameField value={details.name} onChange={(name) => setDetails((x) => ({ ...x, name }))} />
                  <DetailsFields details={details} onChange={(d) => setDetails((x) => ({ ...x, ...d }))} />
                  <SaveDetails />
                </div>
                <div className="finish-portrait">
                  <TokenCard characterId={view.characterId} art={view.state.portrait} fx={details.portraitFx} name={sheet.name} submit={setPicture} />
                  <PortraitFxPicker
                    art={view.state.portrait}
                    characterId={view.characterId}
                    value={details.portraitFx}
                    onChange={(fx) =>
                      setDetails((x) => {
                        /* None saved as empty: an edit merges the details, so a key left out would keep the old effect. */
                        const { portraitFx: _old, ...rest } = x;
                        return fx ? { ...rest, portraitFx: fx } : s.build.details.portraitFx ? { ...rest, portraitFx: '' } : rest;
                      })
                    }
                  />
                </div>
              </div>
            )}
          </section>
          {/* Always in sight below the level's choices, however long they run. */}
          {tab === 'level' && levelling && lvCls && (
            <div className="pane-foot levelup-foot">
              <button onClick={() => (setLevelling(false), setLevelChoices({}), setTakeId(null), setSwap(null))}>Cancel</button>
              <span className="lu-nav">
                {luPrev && <button onClick={() => setLuTab(luPrev.id)}>‹ {luPrev.label}</button>}
                {luNextStep ? (
                  /* Only once this step is done: a step with nothing to count (an optional one, the table) always lets you on. */
                  <button
                    className={`primary ${luDone ? 'proceed' : ''}`}
                    disabled={!luDone}
                    title={luDone ? undefined : 'Finish this step first'}
                    onClick={() => setLuTab(luNextStep.id)}
                  >
                    Next: {luNextStep.label} ›
                  </button>
                ) : luOpen ? (
                  <button className="primary proceed" onClick={() => setLuTab(luOpen.id)}>
                    Back to {luOpen.label} ›
                  </button>
                ) : (
                  <button
                    className="primary ignite"
                    disabled={
                      busy || !preview?.complete || (!!swap && !swap.to) || (hp === 'entered' && !(Number(entered) >= 1 && Number(entered) <= lvCls.hitDie))
                    }
                    onClick={() =>
                      run(
                        {
                          type: 'character.levelUp',
                          choices: levelChoices,
                          hp: hpIntent,
                          ...(lvCls ? { classId: lvCls.id } : {}),
                          ...(swap?.to ? { swap } : {}),
                        },
                        () => {
                          setLevelling(false);
                          setLevelChoices({});
                          setTakeId(null);
                          setSwap(null);
                        },
                      )
                    }
                  >
                    Become level {next}
                  </button>
                )}
              </span>
            </div>
          )}
        </div>
        <aside className="editor-sheet">
          {preview ? (
            <SheetPreview sheet={preview.sheet} caption={`Preview at level ${next}`} />
          ) : (
            <SheetPreview sheet={edited || takenEdited ? editPreview.sheet : sheet} />
          )}
        </aside>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- pieces */

function PointBuy({
  build,
  sheetAbilities,
  parts,
  choices,
  change,
}: {
  build: CharacterBuild;
  sheetAbilities: Record<Ability, number>;
  parts: CharacterSheet['abilityParts'];
  /** Ability score choices from race or class: one column each, beside the scores. */
  choices: ChoicePoint[];
  change: (f: (b: CharacterBuild) => CharacterBuild) => void;
}) {
  const picks = (c: ChoicePoint) => build.choices[c.id] ?? [];
  /* Each bonus goes on a different ability: one picked in another column is not offered here. */
  const elsewhere = (c: ChoicePoint, a: Ability) => !c.allowDuplicates && choices.some((o) => o.id !== c.id && !o.allowDuplicates && picks(o).includes(a));
  const move = (c: ChoicePoint, a: Ability) => change((b) => ((b.choices[c.id] = [a]), b));
  const chosen = (a: Ability) => choices.reduce((n, c) => n + picks(c).filter((p) => p === a).length * c.amount, 0);
  const toggle = (c: ChoicePoint, a: Ability, add: boolean) =>
    change((b) => {
      const cur = b.choices[c.id] ?? [];
      const i = cur.lastIndexOf(a);
      b.choices[c.id] = add ? [...cur, a] : [...cur.slice(0, i), ...cur.slice(i + 1)];
      return b;
    });
  const base = build.abilities?.method === 'point-buy' ? build.abilities.base : (Object.fromEntries(ABILITIES.map((a) => [a, 8])) as Record<Ability, number>);
  const race = SRD_CONTENT.races.find((r) => r.id === build.race);
  const fixedAll = race && Object.keys(race.grants.abilityBonus ?? {}).length === ABILITIES.length;
  const mode = build.racialBonuses ?? 'standard';
  const setMode = (m: 'standard' | 'choose' | 'two-one') =>
    change((b) => {
      for (const k of Object.keys(b.choices)) if (k.startsWith('race/bonus-')) delete b.choices[k];
      return { ...b, racialBonuses: m };
    });
  const left = pointsLeft(build);
  const set = (a: Ability, v: number) =>
    change((b) => {
      b.abilities = { method: 'point-buy', base: { ...base, [a]: v } };
      return b;
    });
  const setAdjust = (a: Ability, v: number) =>
    change((b) => {
      const adj = { ...b.adjust, [a]: v };
      if (!v) delete adj[a];
      if (Object.keys(adj).length) b.adjust = adj;
      else delete b.adjust;
      return b;
    });
  return (
    <>
      <PointMeter left={left} />
      {race && fixedAll && (
        <div className="radio-row inline" role="radiogroup" aria-label="Racial bonuses">
          <span>Racial bonuses:</span>
          <label>
            <input type="radio" checked={mode === 'two-one'} onChange={() => setMode('two-one')} /> +2 and +1 where you like
          </label>
          <label>
            <input type="radio" checked={mode !== 'two-one'} onChange={() => setMode('standard')} /> +1 to every ability (the {race.name.toLowerCase()}'s own)
          </label>
        </div>
      )}
      {race && !fixedAll && (
        <div className="radio-row inline" role="radiogroup" aria-label="Racial bonuses">
          <span>Racial bonuses:</span>
          <label>
            <input type="radio" checked={mode === 'choose' || mode === 'two-one'} onChange={() => setMode('choose')} /> put them where you like
          </label>
          <label>
            <input type="radio" checked={mode === 'standard'} onChange={() => setMode('standard')} /> the {race.name.toLowerCase()}'s own
          </label>
        </div>
      )}
      {race && choices.some((c) => c.id.startsWith('race/')) && (
        <p className="muted small">
          {race.name}:{' '}
          {choices
            .filter((c) => c.id.startsWith('race/'))
            .map((c) => c.label.toLowerCase())
            .join(', then ')}
          , each on a different ability.
        </p>
      )}
      <AbilityTable
        parts={parts}
        scores={sheetAbilities}
        adjust={build.adjust ?? {}}
        onAdjust={setAdjust}
        baseCell={(a) => {
          const v = base[a];
          const up = v < 15 && (POINT_BUY_COST[v + 1] ?? 99) - (POINT_BUY_COST[v] ?? 0) <= left;
          return (
            <span className="stepper">
              <button aria-label={`Lower ${ABILITY_NAME[a]}`} disabled={v <= 8} onClick={() => set(a, v - 1)}>
                −
              </button>
              <b>{v}</b>
              <button aria-label={`Raise ${ABILITY_NAME[a]}`} disabled={!up} onClick={() => set(a, v + 1)}>
                +
              </button>
            </span>
          );
        }}
        racial={(a) => (parts?.[a].race ?? 0) - chosen(a)}
        extraHeads={choices.map((c) => (
          <th key={c.id} className="bonus-choice" title={c.label}>
            {c.label}
            <small className={picks(c).length === c.count ? 'muted' : 'need'}>
              {picks(c).length === c.count ? '✓' : picks(c).length ? `${c.count - picks(c).length} more to pick` : `choose ${c.count}`}
            </small>
          </th>
        ))}
        extraCells={(a) =>
          choices.map((c) => {
            const allowed = c.options.some((o) => o.id === a);
            const n = picks(c).filter((p) => p === a).length;
            const full = picks(c).length >= c.count;
            if (!allowed) return <td key={c.id} className="bonus-choice" />;
            return (
              <td key={c.id} className="bonus-choice">
                {c.allowDuplicates ? (
                  <span className="stepper">
                    <button aria-label={`Less ${ABILITY_NAME[a]}`} disabled={!n} onClick={() => toggle(c, a, false)}>
                      −
                    </button>
                    <b>{n ? `+${n}` : ''}</b>
                    <button aria-label={`More ${ABILITY_NAME[a]}`} disabled={full} onClick={() => toggle(c, a, true)}>
                      +
                    </button>
                  </span>
                ) : (
                  <button
                    role={c.count === 1 ? 'radio' : 'checkbox'}
                    aria-checked={n > 0}
                    aria-label={`+${c.amount} ${ABILITY_NAME[a]}`}
                    className={n ? 'on' : ''}
                    title={elsewhere(c, a) ? 'Already has another racial bonus' : undefined}
                    disabled={!n && (elsewhere(c, a) || (full && c.count > 1))}
                    onClick={() => (c.count === 1 && !n ? move(c, a) : toggle(c, a, !n))}
                  >
                    +{c.amount}
                  </button>
                )}
              </td>
            );
          })
        }
      />
      <p className="muted small">
        Each score starts at 8. Costs: 9 is 1 point, each step to 13 one more, 14 is 7, 15 is 9. Racial bonuses go on different abilities; putting them where
        you like is a house rule, not the SRD's. <b>Adjust</b> is for what play does to a score, a magic item or a curse; ask your GM.
      </p>
    </>
  );
}

/** Points left to spend in a point-buy build. */
function pointsLeft(b: CharacterBuild): number {
  if (b.abilities?.method !== 'point-buy') return 0;
  const base = b.abilities.base;
  return POINT_BUY_BUDGET - ABILITIES.reduce((n, a) => n + (POINT_BUY_COST[base[a]] ?? 99), 0);
}

/** The points as a gilt bar: what is spent of the budget. */
function PointMeter({ left }: { left: number }) {
  const spent = POINT_BUY_BUDGET - left;
  return (
    <div className={`point-meter${left < 0 ? ' over' : left === 0 ? ' done' : ''}`}>
      <span className="pm-label">
        <b>{left}</b> of {POINT_BUY_BUDGET} points left
      </span>
      <span className="pm-bar" role="meter" aria-valuemin={0} aria-valuemax={POINT_BUY_BUDGET} aria-valuenow={spent} aria-label="Points spent">
        {Array.from({ length: POINT_BUY_BUDGET }, (_, i) => (
          <i key={i} className={i < spent ? 'on' : ''} />
        ))}
      </span>
    </div>
  );
}

/**
 * The scores, column by column: base, racial bonuses (and any racial picks),
 * levels and feats, the adjustment for what play does, then the score and
 * its modifier. Shared by the builder and a finished character's editor.
 */
export function AbilityTable({
  parts,
  scores,
  adjust,
  onAdjust,
  baseCell,
  racial,
  extraHeads,
  extraCells,
}: {
  parts: CharacterSheet['abilityParts'];
  scores: Record<Ability, number>;
  adjust: Partial<Record<Ability, number>>;
  onAdjust?: (a: Ability, v: number) => void;
  baseCell: (a: Ability) => React.ReactNode;
  racial: (a: Ability) => number;
  extraHeads?: React.ReactNode;
  extraCells?: (a: Ability) => React.ReactNode;
}) {
  const sign = (n: number) => (n ? fmt(n) : '');
  return (
    <table className="pointbuy">
      <thead>
        <tr>
          <th>Ability</th>
          <th>Base</th>
          <th>Racial</th>
          {extraHeads}
          <th title="Ability score improvements and feats from levels taken (scores stop at 20 here)">Feats &amp; levels</th>
          <th title="What play does to a score: a magic item, a curse, a blessing. Added last, and may pass 20.">Adjust</th>
          <th>Score</th>
          <th>Mod</th>
        </tr>
      </thead>
      <tbody>
        {ABILITIES.map((a) => {
          const score = scores[a];
          const adj = adjust[a] ?? 0;
          return (
            <tr key={a}>
              <th scope="row">
                <span className="ab-abbr">{a.toUpperCase()}</span>
                {ABILITY_NAME[a]}
              </th>
              <td>{baseCell(a)}</td>
              <td className="ab-bonus">{sign(racial(a))}</td>
              {extraCells?.(a)}
              <td className="ab-bonus">{sign(parts?.[a].levels ?? 0)}</td>
              <td className={`ab-adjust${adj ? ' set' : ''}`}>
                {onAdjust ? (
                  <span className="stepper">
                    <button aria-label={`Adjust ${ABILITY_NAME[a]} down`} disabled={adj <= -10} onClick={() => onAdjust(a, adj - 1)}>
                      −
                    </button>
                    <b>{sign(adj) || '·'}</b>
                    <button aria-label={`Adjust ${ABILITY_NAME[a]} up`} disabled={adj >= 10} onClick={() => onAdjust(a, adj + 1)}>
                      +
                    </button>
                  </span>
                ) : (
                  sign(adj)
                )}
              </td>
              <td>
                <span className="ab-score">{score}</span>
              </td>
              <td>
                <span className="ab-mod">{fmt(Math.floor((score - 10) / 2))}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A background as a player would weigh it: who they were, what it teaches, what it brings. */
function BackgroundCallout({ bg, preview }: { bg: BackgroundDef; preview: boolean }) {
  const g = bg.grants;
  const nameOfItem = (id: string) => SRD_CONTENT.items.find((i) => i.id === id)?.name ?? id.split(':').pop()!;
  const label = (id: string) => [...SRD_CONTENT.skills, ...SRD_CONTENT.tools, ...SRD_CONTENT.languages].find((x) => x.id === id)?.name ?? id.replace(/-/g, ' ');
  const gp = g.items?.find((i) => i.id === 'srd51:item:gp')?.qty ?? 0;
  const gear = (g.items ?? []).filter((i) => i.id !== 'srd51:item:gp').map((i) => `${nameOfItem(i.id)}${i.qty && i.qty > 1 ? ` ×${i.qty}` : ''}`);
  const feature = g.features?.[0];
  return (
    <div className={`class-callout ${preview ? 'preview' : ''}`} aria-live="polite">
      <div className="callout-head">
        <div>
          <b>{bg.name}</b>
          {bg.summary && <span className="muted"> {bg.summary}</span>}
        </div>
      </div>
      <dl className="callout-facts">
        <dt>Skills</dt>
        <dd>{(g.skills ?? []).map(label).join(', ')}</dd>
        {(g.tools?.length || bg.choices.length > 0) && (
          <>
            <dt>Also</dt>
            <dd>{[...(g.tools ?? []).map(label), ...bg.choices.map((c) => c.label.toLowerCase())].join(', ')}</dd>
          </>
        )}
        {feature && (
          <>
            <dt>{feature.name}</dt>
            <dd>{feature.summary}</dd>
          </>
        )}
        <dt>Starts with</dt>
        <dd>{[...gear, `${gp} gp`].join(', ')}</dd>
      </dl>
    </div>
  );
}

const SOURCE: [string, string][] = [
  ['race/', 'Race'],
  ['subrace/', 'Subrace'],
  ['class/', 'Class'],
  ['background/', 'Background'],
];
const sourceOf = (id: string) =>
  id.startsWith('class@') ? `Class level ${id.slice(6, id.indexOf('/'))}` : (SOURCE.find(([p]) => id.startsWith(p))?.[1] ?? 'Other');

/** Each skill's ability, short, shown on its pick. */
const SKILL_ABILITY: Record<string, string> = Object.fromEntries(SRD_CONTENT.skills.map((k) => [k.id, k.ability.toUpperCase()]));

/** The Choices tab's sub-tab a choice sits in: where it comes from, with spells apart. */
const isSpellPick = (c: ChoicePoint) => c.kind === 'cantrip' || c.kind === 'spell';
/** The builder's spell steps: cantrips, then spells. */
const SPELL_STEPS = [
  { id: 'cantrips', label: 'Cantrips', kind: 'cantrip' },
  { id: 'spells', label: 'Spells', kind: 'spell' },
] as const;
/* Languages, from wherever they come (race, background, class), gather on a tab of their own, last. */
const groupOf = (c: ChoicePoint) => (c.kind === 'language' ? 'Languages' : sourceOf(c.id));
function choiceGroups(choices: ChoicePoint[], pending: { id: string }[], langs: LanguagePick | null): Crumb[] {
  const ids: string[] = [];
  for (const c of choices) if (!ids.includes(groupOf(c))) ids.push(groupOf(c));
  ids.sort((a, b) => Number(a === 'Languages') - Number(b === 'Languages'));
  return ids.map((id) => ({
    id,
    label: id,
    /* The merged languages count the languages still to pick; other tabs, their open choices. */
    left:
      id === 'Languages' && langs
        ? langs.choice.count - langs.choice.picked.length
        : choices.filter((c) => groupOf(c) === id).filter((c) => pending.some((p) => p.id === c.id)).length,
  }));
}

/** Several language picks shown as one (a race's 1 and a background's 2 as "choose 3"). */
interface LanguagePick {
  choice: ChoicePoint;
  /** The build as the one pick sees it: its picks under the merged id. */
  build: CharacterBuild;
  /** The picks shared back out: each source's in turn takes what it offers, up to its count. */
  apply: (b: CharacterBuild, picked: string[]) => CharacterBuild;
  /** The engine's problems on any of the sources, named on the merged pick. */
  errors: (all: Problem[]) => Problem[];
}
const LANGUAGES_ID = 'languages*';
function mergeLanguages(cs: ChoicePoint[], build: CharacterBuild): LanguagePick | null {
  if (cs.length < 2) return null;
  const picked = cs.flatMap((c) => build.choices[c.id] ?? []);
  const options = cs.flatMap((c) => c.options).filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i);
  const from = cs.map((c) => `${c.count} from ${sourceOf(c.id).toLowerCase()}`).join(', ');
  const choice: ChoicePoint = { ...cs[0]!, id: LANGUAGES_ID, label: `Languages (${from})`, count: cs.reduce((n, c) => n + c.count, 0), picked, options };
  return {
    choice,
    build: { ...build, choices: { ...build.choices, [LANGUAGES_ID]: picked } },
    apply: (b, next) => {
      const left = [...next];
      for (const c of cs) {
        const mine = left.filter((id) => c.options.some((o) => o.id === id)).slice(0, c.count);
        b.choices[c.id] = mine;
        for (const id of mine) left.splice(left.indexOf(id), 1);
      }
      return b;
    },
    errors: (all) => all.map((e) => (cs.some((c) => c.id === e.path) ? { ...e, path: LANGUAGES_ID } : e)),
  };
}

/** For a spell pick: its level and school, and whether the engine plays it on the map. */
const spellNote = (c: ChoicePoint, id: string) => {
  if (c.kind !== 'cantrip' && c.kind !== 'spell') return undefined;
  const s = spellEntry(id);
  if (!s) return undefined;
  const lvl = s.level === 0 ? 'cantrip' : `level ${s.level}`;
  return `${lvl}, ${s.school}${s.ritual ? ', ritual' : ''}${playable(s) ? '' : ' (with the GM)'}: ${s.summary}`;
};

function ChoiceList({
  choices,
  build,
  sheet,
  errors,
  change,
  free,
}: {
  choices: ChoicePoint[];
  build: CharacterBuild;
  sheet: CharacterSheet;
  /** The engine's problems: a picked option it names (a language you already have) is marked. */
  errors: Problem[];
  change: (f: (b: CharacterBuild) => CharacterBuild) => void;
  /** Picks the character holds, offered to let go of: none is greyed as already had. */
  free?: boolean;
}) {
  /* A proficiency the character already has from elsewhere is greyed: taking it twice is wasted. */
  const have = (c: ChoicePoint, id: string) => {
    if (free || (build.choices[c.id] ?? []).includes(id)) return false;
    const skill = c.kind === 'skill' && !!sheet.skills[id]?.proficient;
    const lang = (c.kind === 'language' || c.kind === 'tool-or-language') && sheet.languages.includes(id);
    const tool = (c.kind === 'tool' || c.kind === 'tool-or-language') && sheet.tools.includes(id);
    /* A spell is had if any class knows it, has it in a spellbook or always has it prepared (not what a class prepares today). */
    const castings = sheet.castings ?? (sheet.casting ? [sheet.casting] : []);
    const spell =
      (c.kind === 'cantrip' && sheet.cantrips.includes(id)) ||
      (c.kind === 'spell' && castings.some((k) => k.spellbook.includes(id) || k.always.includes(id) || (k.prepares === 'known' && k.prepared.includes(id))));
    /* An option granting a feature the character already has (the same invocation picked at an earlier level). */
    const feature = c.options.find((o) => o.id === id)?.feature;
    const owned = c.kind === 'option' && !!feature && sheet.features.some((f) => f.id === feature);
    return skill || lang || tool || spell || owned;
  };
  const set = (c: ChoicePoint, next: string[]) =>
    change((b) => {
      /* Offered picks (free) toggle: a second click on the one chosen lets it go again. */
      const picked = free && c.count === 1 && next.length === 1 && (b.choices[c.id] ?? []).includes(next[0]!) ? [] : next;
      /* Changing an option drops the choices that hung under the old one. */
      for (const old of b.choices[c.id] ?? [])
        if (!picked.includes(old)) for (const k of Object.keys(b.choices)) if (k.startsWith(`${c.id}=${old}/`)) delete b.choices[k];
      b.choices[c.id] = picked;
      return b;
    });
  const [preview, setPreview] = useState<{ choice: string; option: string } | null>(null);
  /* The class a subclass pick belongs to: the one whose subclasses it offers (a multiclassed character's second class, say), not the first class. */
  const allClasses = withClasses(SRD_CONTENT, build.classes).classes;
  const classOf = (c: ChoicePoint) =>
    allClasses.find((k) => subclassPick(k)?.options.some((o) => c.options.some((x) => x.id === o.id))) ?? allClasses.find((k) => k.id === build.classId);
  let last = '';
  return (
    <div className="choices" onMouseLeave={() => setPreview(null)}>
      {choices.map((c) => {
        const head = sourceOf(c.id);
        const showHead = head !== last && choices.some((x) => sourceOf(x.id) !== head);
        last = head;
        const picked = build.choices[c.id] ?? [];
        const clashes = errors.filter((e) => e.path === c.id && e.option);
        const clash = (id: string) => clashes.find((e) => e.option === id);
        const status = clashes.length
          ? `change ${clashes.length}`
          : picked.length === c.count
            ? '✓'
            : free
              ? 'optional'
              : `choose ${c.count - picked.length} more`;
        return (
          <div key={c.id} className={`choice ${picked.length === c.count && !clashes.length ? 'done' : ''}`}>
            {showHead && <h4>{head}</h4>}
            <div className="choice-label">
              <span className="choice-title">{c.label}</span>
              {/* A pip for each pick: filled as it is made. */}
              <span className="choice-pips" aria-hidden>
                {Array.from({ length: c.count }, (_, i) => (
                  <i key={i} className={i < picked.length ? 'on' : ''} />
                ))}
              </span>
              <span className={status === '✓' ? 'choice-done' : status === 'optional' ? 'muted small' : 'need'}>{status === '✓' ? 'done' : status}</span>
            </div>
            {clashes.map((e) => (
              <div key={e.option} className="clash-note">
                {e.message.replace(/^you/, 'You')}
              </div>
            ))}
            {c.allowDuplicates ? (
              <div className="option-grid">
                {c.options.map((o) => {
                  const n = picked.filter((p) => p === o.id).length;
                  return (
                    <span key={o.id} className="counter">
                      {o.label}
                      {/* A slot of its own, there even when empty, so a pick never shifts these buttons. */}
                      <b className="counter-n">{n ? `${c.kind === 'weapon' ? '×' : '+'}${n}` : ''}</b>
                      <button
                        aria-label={`Less ${o.label}`}
                        disabled={!n}
                        onClick={() => set(c, [...picked.slice(0, picked.lastIndexOf(o.id)), ...picked.slice(picked.lastIndexOf(o.id) + 1)])}
                      >
                        −
                      </button>
                      <button aria-label={`More ${o.label}`} disabled={picked.length >= c.count} onClick={() => set(c, [...picked, o.id])}>
                        +
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : c.kind === 'cantrip' || c.kind === 'spell' ? (
              <SpellCards
                label={c.label}
                options={c.options}
                picked={picked}
                count={c.count}
                have={(id) => have(c, id)}
                clash={clash}
                onPick={(ids) => set(c, ids)}
              />
            ) : c.asi && c.kind === 'option' ? (
              <FeatCards options={c.options} value={picked[0]} scores={sheet.abilities} label={c.label} onPick={(id) => set(c, [id])} />
            ) : c.subclass && classOf(c) ? (
              /* Subclasses down the left (the gilt scroller when they run long), what the one picked or pointed at brings, level by level, on the right. */
              <div className="sub-split">
                <Scroller className="sub-split-list" label={c.label}>
                  <TileGrid
                    size="wide"
                    label={c.label}
                    tiles={c.options.map((o) => ({
                      id: o.id,
                      label: o.label,
                      note: o.note,
                      tag: o.source === 'original' ? 'Graywatch original' : undefined,
                      icon: <Emblem classId={classOf(c)!.id} subclassId={o.id} size={30} />,
                      glow: emblemGlow(classOf(c)!.id, o.id),
                    }))}
                    value={picked[0]}
                    onPick={(id) => set(c, [id])}
                    onPreview={(id) => setPreview(id ? { choice: c.id, option: id } : null)}
                  />
                </Scroller>
                <div className="sub-split-main">
                  <Steady group={c.id} hold={preview?.choice === c.id}>
                    {(() => {
                      /* The subclass pointed at, or the one picked: what it brings level by level. */
                      const id = preview?.choice === c.id ? preview.option : picked[0];
                      const o = c.options.find((x) => x.id === id);
                      return o ? (
                        <SubclassCallout cls={classOf(c)!} subclassId={o.id} label={o.label} summary={o.note} />
                      ) : (
                        <p className="muted small">Point at one to see what it brings at each level.</p>
                      );
                    })()}
                  </Steady>
                </div>
              </div>
            ) : c.kind === 'option' && c.options.some((o) => o.note) ? (
              <OptionCards
                label={c.label}
                options={c.options}
                picked={picked}
                count={c.count}
                have={(id) => have(c, id)}
                clash={clash}
                onPick={(ids) => set(c, ids)}
              />
            ) : (
              <div className={`option-grid ${c.options.length > 12 ? 'dense' : ''}`} role={c.count === 1 ? 'radiogroup' : 'group'} aria-label={c.label}>
                {c.options.map((o) => {
                  const on = picked.includes(o.id);
                  const already = have(c, o.id);
                  const tool = TOOL_KINDS.has(c.kind) ? SRD_CONTENT.tools.find((t) => t.id === o.id) : undefined;
                  const use = tool && toolUse(tool.id, tool.group);
                  const note = o.note ?? use?.use;
                  return (
                    <button
                      key={o.id}
                      role={c.count === 1 ? 'radio' : 'checkbox'}
                      aria-checked={on}
                      className={`${on ? 'on' : ''} ${clash(o.id) ? 'clash' : ''}`}
                      title={clash(o.id)?.message ?? (already ? 'You already have this' : (note ?? spellNote(c, o.id)))}
                      disabled={!on && (already || (c.count > 1 && picked.length >= c.count))}
                      onClick={() => set(c, c.count === 1 ? [o.id] : on ? picked.filter((p) => p !== o.id) : [...picked, o.id])}
                    >
                      <span className="opt-line">
                        <i className="opt-seal" aria-hidden />
                        {o.label}
                        {c.kind === 'skill' && SKILL_ABILITY[o.id] && <span className="opt-ability">{SKILL_ABILITY[o.id]}</span>}
                        {use && <span className="opt-ability">{use.ability.toUpperCase()}</span>}
                        {already && <span className="opt-have">have</span>}
                        {o.source === 'original' && <span className="source-tag">Graywatch original</span>}
                      </span>
                      {note && <small className="option-note">{note}</small>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Options that each do something (invocations, pact boons, metamagic,
 * fighting styles) as cards: the name, what it does, and what it needs.
 * One already had through another pick shows as had and can't be taken again.
 */
function OptionCards({
  label,
  options,
  picked,
  count,
  have,
  clash,
  onPick,
}: {
  label: string;
  options: ChoicePoint['options'];
  picked: string[];
  count: number;
  have: (id: string) => boolean;
  clash: (id: string) => { message: string } | undefined;
  onPick: (ids: string[]) => void;
}) {
  return (
    <div className="feat-cards option-cards" role={count === 1 ? 'radiogroup' : 'group'} aria-label={label}>
      {options.map((o) => {
        const on = picked.includes(o.id);
        const already = have(o.id);
        const problem = clash(o.id);
        /* "Thirsting Blade (needs Pact of the Blade) (level 5)": the name, then its conditions as tags. */
        const tags = [...o.label.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!);
        const name = o.label.replace(/\s*\([^)]*\)/g, '');
        return (
          <button
            type="button"
            key={o.id}
            role={count === 1 ? 'radio' : 'checkbox'}
            aria-checked={on}
            className={`feat-card${on ? ' on' : ''}${problem ? ' clash' : ''}`}
            title={problem?.message ?? (already ? 'You already have this' : undefined)}
            disabled={!on && (already || (count > 1 && picked.length >= count))}
            onClick={() => onPick(count === 1 ? [o.id] : on ? picked.filter((p) => p !== o.id) : [...picked, o.id])}
          >
            <span className="fc-medal" aria-hidden>
              {name.replace(/^(the|pact of the) /i, '')[0]}
            </span>
            <span className="fc-body">
              <b>{name}</b>
              {o.note && <small>{o.note}</small>}
              <span className="fc-tags">
                {tags.map((t) => (
                  <span key={t} className="fc-need">
                    {t}
                  </span>
                ))}
                {already && <span className="opt-have">have</span>}
                {o.source === 'original' && <span className="source-tag">Graywatch original</span>}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <div className="fields name-field">
      <label>
        Name <input value={value} maxLength={80} placeholder="What is your character called?" onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

function DetailsFields({ details, onChange }: { details: CharacterBuild['details']; onChange: (d: Partial<CharacterBuild['details']>) => void }) {
  return (
    <div className="fields">
      <label>
        Alignment{' '}
        <input value={details.alignment ?? ''} maxLength={40} placeholder="e.g. neutral good" onChange={(e) => onChange({ alignment: e.target.value })} />
      </label>
      <label>
        Appearance <textarea rows={2} value={details.appearance ?? ''} maxLength={2000} onChange={(e) => onChange({ appearance: e.target.value })} />
      </label>
      <label>
        Backstory <textarea rows={4} value={details.backstory ?? ''} maxLength={8000} onChange={(e) => onChange({ backstory: e.target.value })} />
      </label>
    </div>
  );
}

function Problems({ errors, pending }: { errors: string[]; pending: string[] }) {
  if (!errors.length && !pending.length) return null;
  return (
    <div className="problems" role="status">
      {pending.length > 0 && <p>Still to choose: {pending.join(', ')}.</p>}
      {errors.length > 0 && (
        <ul>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Uploaded classes the character took whose owner has since uploaded a newer version: move up to it, the sheet following. */
function ClassUpdates({ have, busy, onUpdate }: { have: ClassDef[]; busy: boolean; onUpdate: (id: string) => void }) {
  const [newer, setNewer] = useState<{ id: string; name: string; version: number }[]>([]);
  const sig = JSON.stringify(have);
  useEffect(() => {
    let live = true;
    void Promise.all(
      have
        .filter((c) => homeKey(c.id))
        .map((c) =>
          readMyClass(homeKey(c.id)!).then(
            (k) => (JSON.stringify(k.def) === JSON.stringify(c) ? null : { id: c.id, name: k.name, version: k.version }),
            () => null,
          ),
        ),
    ).then((l) => live && setNewer(l.filter((x) => x !== null)));
    return () => {
      live = false;
    };
  }, [sig]); /* eslint-disable-line react-hooks/exhaustive-deps */
  return newer.length ? (
    <div className="class-updates">
      {newer.map((n) => (
        <p key={n.id}>
          You uploaded a newer version of <b>{n.name}</b> (version {n.version}).{' '}
          <button className="primary" disabled={busy} onClick={() => onUpdate(n.id)}>
            Move up to it
          </button>
        </p>
      ))}
    </div>
  ) : null;
}
