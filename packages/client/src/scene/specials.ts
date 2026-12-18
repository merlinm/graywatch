/*
 * The rarer things a creature can do, beyond its attacks and spells: standing up, a feature's own action, moving a
 * spell left on the map, a mark moved, a touch made again. One list, read by the sheet and the start menu alike, so
 * that each new one shows in both.
 */
import { spell, type Creature, type Song, type SpellZone } from '@graywatch/engine';
import type { Action } from './actions';

export interface Special {
  key: string;
  name: string;
  /** What it takes in a fight: the action, the bonus action, or neither (free). */
  cost: 'action' | 'bonus' | 'free';
  title: string;
  /** Why it cannot be done now; null when it can. */
  why: string | null;
  /** Picked: a way of aiming it on the map (a creature or a place to click next). */
  pick?: Action;
  /** Or sent at once. */
  intent?: object;
  /** It is on (a stance taken, a song sung). */
  lit?: boolean;
}

/** A dryad's songs: what each does for friends within 30 ft of it. */
export const SONGS: [Song, string, string][] = [
  ['wolf', 'Song of the Wolf', '+2 to hit and damage for one with a friend beside it'],
  ['eagle', 'Song of the Eagle', '+10 ft of speed and 5 temporary hit points as each starts its turn'],
  ['spring', 'Song of the Spring', '3 hit points back as each starts its turn, enough to get the dying up'],
];

export interface SpecialContext {
  inCombat: boolean;
  isTurn: boolean;
  engineOff: boolean;
  /** Its spells left on the map that it moves (Moonbeam, Flaming Sphere, Call Lightning). */
  zones: SpellZone[];
  /** The creatures on the map, for a mark's creature. */
  creatures?: Record<string, Creature>;
}

/** Everything rarer it can do now, or could on its turn (with why not). */
export function specialActs(c: Creature, o: SpecialContext): Special[] {
  const { inCombat, isTurn, engineOff } = o;
  const t = c.turn;
  const offTurn = inCombat && !isTurn ? 'on its turn' : null;
  const action = offTurn ?? (inCombat && t.actionUsed ? 'Action used' : null);
  const bonus = offTurn ?? (inCombat && t.bonusUsed ? 'Bonus action used' : null);
  const out: Special[] = [];
  if (c.conditions.includes('prone'))
    out.push({ key: 'stand', name: 'Stand up', cost: 'free', title: 'Stand up: half your movement', why: null, intent: { type: 'stand', creatureId: c.id } });
  if (engineOff) return [...out, ...zoneActs(c, o)];

  const kengo = c.traits?.kengo;
  if (kengo?.bracingShot && inCombat)
    out.push({
      key: 'brace',
      name: t.braced ? 'Braced' : 'Bracing Shot',
      cost: 'free',
      title: `Give up your movement this turn: ranged weapon attacks +${kengo.bracingShot.toHit} to hit, +${kengo.bracingShot.damage} damage`,
      why: offTurn ?? (t.braced ? 'already braced' : t.movementUsedFt > 0 ? 'only before moving' : null),
      intent: { type: 'brace', creatureId: c.id },
      lit: !!t.braced,
    });
  const divinityLeft = (c.divinityMax ?? 0) - (c.usesSpent?.['channel-divinity'] ?? 0);
  const flux = c.traits?.timeFlux;
  if (flux && inCombat)
    out.push({
      key: 'timeflux',
      name: 'Time Flux',
      cost: 'action',
      title: `Channel Divinity (${divinityLeft} left): enemies within ${flux.rangeFt} ft make a DC ${flux.dc} Wisdom save or are slowed for a round; allies within it, you too, are hasted for a round`,
      why: action ?? (divinityLeft < 1 ? 'none left until a rest' : null),
      intent: { type: 'timeflux', creatureId: c.id },
    });
  const song = c.traits?.dryadSong;
  if (song) {
    const left = (song.uses ?? 0) - (c.usesSpent?.['song-of-the-dryad'] ?? 0);
    out.push({
      key: 'dryad',
      name: 'Song of the Dryad',
      cost: 'bonus',
      title: `Song of the Dryad (${left} left until a short rest): ${song.count === 1 ? 'a dryad appears' : `${song.count} dryads appear`} within 60 ft for a minute${song.wolves ? ', each with a dire wolf' : ''}. Click where.`,
      why: (inCombat ? bonus : null) ?? (left < 1 ? 'none left until a short rest' : null),
      pick: { kind: 'dryad', points: [], count: song.count },
    });
  }
  if (c.singer)
    for (const [k, label, what] of SONGS) {
      const singing = c.effects.some((fx) => fx.mods.song === k);
      out.push({
        key: `song-${k}`,
        name: label,
        cost: 'action',
        title: `${label}: ${what} (friends within 30 ft of it)`,
        why: singing ? 'sung now' : inCombat ? action : null,
        intent: { type: 'dryad.sing', creatureId: c.id, song: k },
        lit: singing,
      });
    }
  const whirlWith = c.attacks
    .filter((a) => a.kind === 'melee' && a.monk)
    .sort((a, b) => (a.id === 'unarmed' ? 1 : 0) - (b.id === 'unarmed' ? 1 : 0) || b.toHit - a.toHit)[0];
  if (kengo?.whirlwind && inCombat && whirlWith) {
    const kiLeft = (c.kiMax ?? 0) - (c.usesSpent?.ki ?? 0);
    out.push({
      key: 'whirlwind',
      name: 'Whirlwind',
      cost: 'action',
      title: `1 ki (${kiLeft} left): two ${whirlWith.name} attacks against every enemy within reach`,
      why: action ?? (kiLeft < 1 ? 'no ki left' : null),
      intent: { type: 'whirlwind', creatureId: c.id, attackId: whirlWith.id },
    });
  }
  for (const fx of c.effects.filter((x) => x.mods.summon && x.spellId !== 'song-of-the-dryad'))
    out.push({
      key: `summon-${fx.id}`,
      name: `Use ${fx.name}`,
      cost: 'bonus',
      title: 'Click a creature to strike it (the weapon flies up to 20 ft to reach it), or a place to move it',
      why: inCombat ? bonus : null,
      pick: { kind: 'summon', summonId: fx.mods.summon! },
    });
  out.push(...zoneActs(c, o));

  /* Held in concentration: a mark to move once its creature drops, a touch to make again. */
  const conc = c.concentration;
  if (conc && spell(conc.spellId)?.steps.some((st) => st.op === 'apply' && st.mods?.mark)) {
    const standing = conc.targets.map((r) => o.creatures?.[r.id]).find((x) => x && x.hp > 0 && !x.death.dead);
    out.push({
      key: 'mark',
      name: `Move ${conc.name}`,
      cost: 'bonus',
      title: `Once its creature drops to 0 hit points, move ${conc.name} to another: click it`,
      why: standing ? `once ${standing.name} drops` : inCombat ? bonus : null,
      pick: { kind: 'target', intent: 'mark.move', name: `Move ${conc.name}` },
    });
  }
  if (conc && c.effects.some((fx) => fx.id === conc.effectId && fx.mods.touch))
    out.push({
      key: 'touch',
      name: `${conc.name}: touch`,
      cost: 'action',
      title: `${conc.name} again: a melee spell attack on a creature within reach. Click it`,
      why: inCombat ? action : null,
      pick: { kind: 'target', intent: 'spell.repeat', name: `${conc.name}: touch` },
    });
  return out;
}

/** Its spells left on the map: where to roll or move them, or where a bolt falls. */
function zoneActs(c: Creature, o: SpecialContext): Special[] {
  const t = c.turn;
  const off = o.inCombat && !o.isTurn ? 'on its turn' : null;
  return o.zones.map((z) => {
    const cost = z.kind === 'orb' ? 'bonus' : 'action';
    const used = o.inCombat && (cost === 'bonus' ? t.bonusUsed : t.actionUsed) ? (cost === 'bonus' ? 'Bonus action used' : 'Action used') : null;
    return {
      key: `zone-${z.id}`,
      name: z.kind === 'orb' ? `Roll ${z.name}` : z.kind === 'beam' ? `Move ${z.name}` : 'Call a bolt',
      cost,
      title:
        z.kind === 'orb'
          ? `Roll it up to ${z.reachFt} ft; it stops against a creature it rams, which saves`
          : z.kind === 'beam'
            ? `Move it up to ${z.reachFt} ft`
            : `Within ${z.reachFt} ft of the cloud`,
      why: o.engineOff ? null : (off ?? used),
      pick: { kind: 'zone', zoneId: z.id },
    };
  });
}
