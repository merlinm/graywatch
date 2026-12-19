/*
 * A sorcerer's Metamagic, picked while aiming a spell: a chip for each option
 * it knows, with its cost in sorcery points, greyed with the reason when it
 * cannot go on this spell; Elemental Affinity's ward for a spell of the
 * ancestor's damage type; a Bloodbound's Crimson Rite (the spell paid in hit
 * points, no slot) and the points it lacks paid in blood; and a Mirrorsoul's
 * Glass (the spell cast from the reflection's space).
 */
import {
  BLOOD_PER_POINT,
  METAMAGIC_NAMES,
  MIRROR_REFLECTION,
  RITE_PER_LEVEL,
  grantKey,
  bloodPoints,
  defaultSlot,
  metamagicCost,
  metamagicWhy,
  riteSlots,
  sorceryLeft,
  spell,
  type Creature,
  type Metamagic,
  type SpellDef,
} from '@graywatch/engine';

const SHORT: Record<Metamagic, string> = {
  careful: 'Careful',
  distant: 'Distant',
  empowered: 'Empower',
  extended: 'Extend',
  heightened: 'Heighten',
  quickened: 'Quicken',
  subtle: 'Subtle',
  twinned: 'Twin',
};

const WHAT: Record<Metamagic, string> = {
  careful: 'allies in it, up to your Charisma modifier, succeed on their saves at once',
  distant: 'twice the range; a touch spell reaches 30 ft',
  empowered: 'the worst of its damage dice, up to your Charisma modifier, rolled again (goes with another Metamagic)',
  extended: 'lasts twice as long',
  heightened: 'the first enemy targeted has disadvantage on its first save',
  quickened: 'cast with the bonus action instead of the action',
  subtle: '',
  twinned: 'a second creature as well: pick two',
};

/** Damage types the spell deals. */
const dealt = (sp: SpellDef) =>
  sp.steps.flatMap((st) => ((st.op === 'save' || st.op === 'damage' || st.op === 'attack') && st.damage ? st.damage.map((d) => d.type) : []));

/** Ritual Casting: can it cast this spell as a ritual now (out of a fight, in its own shape)? */
export function ritualOk(c: Creature, spellId?: string): boolean {
  return !!spellId && !c.inCombat && !c.form && !!c.spellcasting?.rituals?.includes(spellId);
}

/** Swift Change (a Transmuter's): once a long rest, a transmutation of 1st to 3rd level with no slot. */
export function swiftOk(c: Creature, spellId?: string): boolean {
  const sp = spellId ? spell(spellId) : undefined;
  return (
    !!sp && !!c.traits?.wizard?.swift && !c.form && sp.school === 'transmutation' && sp.level >= 1 && sp.level <= 3 && (c.usesSpent?.['swift-change'] ?? 0) < 1
  );
}

/**
 * What a cast at this level starts with: out of a fight, a ritual spell as a ritual (no slot spent); else the usual slot,
 * or Crimson Rite's when no slot of that level or higher is left.
 */
export function castStart(c: Creature, level: number, spellId?: string): { slot: number; rite?: true; ritual?: true; swift?: true } {
  if (ritualOk(c, spellId)) return { slot: level, ritual: true };
  const slots = c.spellcasting?.slots ?? [];
  /* Granted with no slot (an invocation, Mystic Arcanum): at its own level. */
  const grant = spellId ? c.spellcasting?.grants?.[spellId] : undefined;
  if (grant?.free) return { slot: grant.level ?? level };
  if (level === 0 || slots.some((n, l) => l >= level && n - (c.slotsUsed[l] ?? 0) > 0)) return { slot: defaultSlot(slots, level) };
  const rite = riteSlots(c).find((l) => l >= level);
  if (!rite && swiftOk(c, spellId)) return { slot: level, swift: true };
  return rite ? { slot: rite, rite: true } : { slot: defaultSlot(slots, level) };
}

/** Can a spell of this level be cast at all: a slot left, or Crimson Rite for it. */
export function castable(c: Creature, level: number, spellId?: string): boolean {
  /* In a beast's shape (Wild Shape), none. */
  if (c.form) return false;
  if (ritualOk(c, spellId) || swiftOk(c, spellId)) return true;
  const grant = spellId ? c.spellcasting?.grants?.[spellId] : undefined;
  /* A grant once between long rests, spent: only a slot cast of a spell known besides. */
  const spent = !!grant?.per && (c.usesSpent?.[grantKey(spellId!)] ?? 0) >= 1;
  if (grant && (grant.free || !grant.known)) {
    if (spent) return false;
    if (grant.free) return true;
  }
  return level === 0 || (c.spellcasting?.slots ?? []).some((n, l) => l >= level && n - (c.slotsUsed[l] ?? 0) > 0) || riteSlots(c).some((l) => l >= level);
}

/** Is there any Metamagic (or a ward, a rite, the glass) this caster could put on this spell? `reflection`: it has one out. */
export function metaFor(c: Creature, sp: SpellDef, slot: number, reflection = false): boolean {
  const known = (c.traits?.metamagic ?? []).filter((m) => !metamagicWhy(m, sp, slot));
  return (
    known.length > 0 ||
    (!!c.traits?.affinity && dealt(sp).includes(c.traits.affinity)) ||
    (sp.level > 0 && riteSlots(c).some((l) => l >= sp.level)) ||
    (reflection && sp.id !== MIRROR_REFLECTION) ||
    ritualOk(c, sp.id) ||
    swiftOk(c, sp.id)
  );
}

export type MetaPick = { meta: Metamagic[]; ward: boolean; rite: boolean; glass: boolean; familiar: boolean; ritual: boolean; swift: boolean };

export function MetaChips({
  caster,
  spell: sp,
  slot,
  pick,
  reflection,
  familiar: hasFamiliar,
  onChange,
}: {
  caster: Creature;
  spell: SpellDef;
  slot: number;
  pick: MetaPick;
  /** The caster has a reflection out (Mirrorsoul). */
  reflection: boolean;
  /** The caster's familiar is on the map (it can deliver a touch spell). */
  familiar: boolean;
  onChange(next: MetaPick): void;
}) {
  const { meta, ward, rite, glass, familiar, ritual, swift } = pick;
  const rituals = ritualOk(caster, sp.id);
  const ritualChip = rituals && (
    <button
      type="button"
      className={`meta-chip ritual ${ritual ? 'on' : ''}`}
      aria-pressed={ritual}
      title={
        ritual
          ? 'Ritual: cast with no slot, taking ten minutes more. Click to spend a slot instead'
          : 'Ritual: cast it with no slot, taking ten minutes more (out of a fight only)'
      }
      onClick={() => onChange(ritual ? { ...pick, ritual: false } : { meta: [], ward: false, rite: false, glass, familiar, ritual: true, swift: false })}
    >
      Ritual
    </button>
  );
  const swifts = swiftOk(caster, sp.id);
  const swiftChip = swifts && (
    <button
      type="button"
      className={`meta-chip swift ${swift ? 'on' : ''}`}
      aria-pressed={swift}
      title={
        swift ? 'Swift Change: cast with no slot (once a long rest). Click to spend a slot instead' : 'Swift Change: cast it with no slot (once a long rest)'
      }
      onClick={() => onChange({ ...pick, swift: !swift, rite: false, ritual: false })}
    >
      Swift
    </button>
  );
  /* As a ritual, no Metamagic or Crimson Rite: the ritual's chip alone, and the glass or the familiar. */
  if (ritual) return <span className="meta-chips">{ritualChip}</span>;
  const touch = hasFamiliar && sp.rangeFt === 'touch';
  const known = (caster.traits?.metamagic ?? []).filter((m) => m !== 'subtle');
  const affinity = caster.traits?.affinity && dealt(sp).includes(caster.traits.affinity) ? caster.traits.affinity : null;
  const rites = sp.level > 0 ? riteSlots(caster).filter((l) => l >= sp.level) : [];
  const mirror = reflection && sp.id !== MIRROR_REFLECTION;
  if (!known.length && !affinity && !rites.length && !rite && !mirror && !touch && !rituals && !swifts) return null;
  const own = sorceryLeft(caster);
  const riteHp = rite ? RITE_PER_LEVEL * slot : 0;
  /* A Bloodbound pays what it lacks in hit points, 3 a point, never down to 0. */
  const left = own + bloodPoints(caster, caster.hp - riteHp);
  const spent = meta.reduce((n, m) => n + metamagicCost(m, slot), 0) + (ward ? 1 : 0);
  const blood = Math.max(0, spent - own) * BLOOD_PER_POINT + riteHp;
  const chips = known.map((m) => {
    const on = meta.includes(m);
    const cost = metamagicCost(m, slot);
    const why =
      metamagicWhy(m, sp, slot) ??
      (!on && m !== 'empowered' && meta.some((x) => x !== 'empowered') ? 'one Metamagic on a spell, besides Empowered' : null) ??
      (!on && spent + cost > left ? `needs ${cost} sorcery point${cost === 1 ? '' : 's'}` : null);
    return (
      <button
        key={m}
        type="button"
        className={`meta-chip ${on ? 'on' : ''}`}
        disabled={!!why && !on}
        aria-pressed={on}
        title={`${METAMAGIC_NAMES[m]} (${cost} point${cost === 1 ? '' : 's'}): ${why ?? WHAT[m]}`}
        onClick={() => onChange({ ...pick, meta: on ? meta.filter((x) => x !== m) : [...meta, m] })}
      >
        {SHORT[m]}
        <small>{cost}</small>
      </button>
    );
  });
  return (
    <span className="meta-chips" aria-label={`Metamagic: ${Math.max(0, own - spent)} of ${own} sorcery points left`}>
      {(known.length > 0 || affinity) && (
        <small className="meta-left" title="Sorcery points left after this spell">
          ✷{Math.max(0, own - spent)}
        </small>
      )}
      {blood > 0 && (
        <small className="meta-left blood" title={`Blood Price: ${blood} hit points for this spell`}>
          ♥{blood}
        </small>
      )}
      {ritualChip}
      {swiftChip}
      {chips}
      {affinity && (
        <button
          type="button"
          className={`meta-chip ${ward ? 'on' : ''}`}
          disabled={!ward && spent + 1 > left}
          aria-pressed={ward}
          title={`Elemental Affinity (1 point): resist ${affinity} damage for an hour`}
          onClick={() => onChange({ ...pick, ward: !ward })}
        >
          Ward
          <small>1</small>
        </button>
      )}
      {(rites.length > 0 || rite) && (
        <button
          type="button"
          className={`meta-chip blood ${rite ? 'on' : ''}`}
          aria-pressed={rite}
          title={`Crimson Rite: cast it with no slot, for ${RITE_PER_LEVEL} hit points a slot level (once between rests)`}
          onClick={() => onChange({ ...pick, rite: !rite, swift: false })}
        >
          Rite
          <small>♥{RITE_PER_LEVEL * slot}</small>
        </button>
      )}
      {mirror && (
        <button
          type="button"
          className={`meta-chip glass ${glass ? 'on' : ''}`}
          aria-pressed={glass}
          title="Mirror Spells: cast it from your reflection's space (range, area and line of sight from there)"
          onClick={() => onChange({ ...pick, glass: !glass, familiar: false })}
        >
          Glass
        </button>
      )}
      {touch && (
        <button
          type="button"
          className={`meta-chip familiar ${familiar ? 'on' : ''}`}
          aria-pressed={familiar}
          title="Find Familiar: your familiar delivers the touch (within 100 ft of you), with its reaction"
          onClick={() => onChange({ ...pick, familiar: !familiar, glass: false })}
        >
          Familiar
        </button>
      )}
    </span>
  );
}
