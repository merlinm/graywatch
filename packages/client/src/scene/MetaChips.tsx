/*
 * A sorcerer's Metamagic, picked while aiming a spell: a chip for each option
 * it knows, with its cost in sorcery points, greyed with the reason when it
 * cannot go on this spell; and Elemental Affinity's ward for a spell of the
 * ancestor's damage type.
 */
import { METAMAGIC_NAMES, metamagicCost, metamagicWhy, sorceryLeft, type Creature, type Metamagic, type SpellDef } from '@graywatch/engine';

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

/** Is there any Metamagic (or a ward) this caster could put on this spell? */
export function metaFor(c: Creature, sp: SpellDef, slot: number): boolean {
  const known = (c.traits?.metamagic ?? []).filter((m) => !metamagicWhy(m, sp, slot));
  return known.length > 0 || (!!c.traits?.affinity && dealt(sp).includes(c.traits.affinity));
}

export function MetaChips({
  caster,
  spell: sp,
  slot,
  meta,
  ward,
  onChange,
}: {
  caster: Creature;
  spell: SpellDef;
  slot: number;
  meta: Metamagic[];
  ward: boolean;
  onChange(meta: Metamagic[], ward: boolean): void;
}) {
  const known = (caster.traits?.metamagic ?? []).filter((m) => m !== 'subtle');
  const affinity = caster.traits?.affinity && dealt(sp).includes(caster.traits.affinity) ? caster.traits.affinity : null;
  if (!known.length && !affinity) return null;
  const left = sorceryLeft(caster);
  const spent = meta.reduce((n, m) => n + metamagicCost(m, slot), 0) + (ward ? 1 : 0);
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
        onClick={() => onChange(on ? meta.filter((x) => x !== m) : [...meta, m], ward)}
      >
        {SHORT[m]}
        <small>{cost}</small>
      </button>
    );
  });
  return (
    <span className="meta-chips" aria-label={`Metamagic: ${left - spent} of ${left} sorcery points left`}>
      <small className="meta-left" title="Sorcery points left after this spell">
        ✷{left - spent}
      </small>
      {chips}
      {affinity && (
        <button
          type="button"
          className={`meta-chip ${ward ? 'on' : ''}`}
          disabled={!ward && spent + 1 > left}
          aria-pressed={ward}
          title={`Elemental Affinity (1 point): resist ${affinity} damage for an hour`}
          onClick={() => onChange(meta, !ward)}
        >
          Ward
          <small>1</small>
        </button>
      )}
    </span>
  );
}
