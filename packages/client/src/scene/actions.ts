import type { Cell, Creature, Metamagic, RollMode, SceneIntent } from '@graywatch/engine';

/* An action chosen on the sheet, waiting for its target on the map. */

export type Action =
  | { kind: 'move' }
  /** `mode`: the GM's ruling on advantage for it, over the rules'. */
  /** `effect`: a weapon effect made with it (Overdraw), its use spent as it goes; `targets`: Cleave's first creature, picked before the second. */
  | { kind: 'attack'; attackId: string; mode?: RollMode; effect?: string; targets?: string[] }
  /** The Help action: an enemy within 5 ft (an ally's next attack on it) or an ally (its next check). */
  | { kind: 'help' }
  /** `aim`: where an area spell was clicked; it is cast only from the Cast button. */
  | {
      kind: 'cast';
      spellId: string;
      slot: number;
      targets: string[];
      aim?: Cell;
      /** The form picked (a spell's variants). */
      variant?: string;
      /** A sorcerer's Metamagic for it, and Elemental Affinity's ward. */
      meta?: Metamagic[];
      ward?: boolean;
      /** Crimson Rite (Bloodbound): paid in hit points, no slot. */
      rite?: boolean;
      /** Ritual Casting: no slot, out of a fight (ten minutes more). */
      ritual?: boolean;
      /** Swift Change (a Transmuter's): no slot, once a long rest. */
      swift?: boolean;
      /** Mirror Spells (Mirrorsoul): cast from the reflection's space. */
      glass?: boolean;
      /** A touch spell delivered by the caster's familiar. */
      familiar?: boolean;
    }
  /** A talent (the Graywatch ruleset): so many foes to click, then so many friends; those clicked so far. */
  | { kind: 'talent'; talentId: string; name: string; foes: number; friends: number; targets: string[] }
  /** A familiar or companion called: where it comes (`mode`: a companion's form). */
  | { kind: 'pet'; key: string; name: string; mode?: string }
  /** A place to click within `rangeFt` (Ride the Lightning): `send` goes with the square clicked as its point. */
  /** `from`: where the range is measured from, when not the actor (a creature walked by Compelled Step). */
  | { kind: 'spot'; name: string; rangeFt: number; send: object; from?: Cell }
  /** A spell left on the map (Moonbeam, Call Lightning): where to move it, or where its bolt falls. */
  | { kind: 'zone'; zoneId: string }
  /** A spell's weapon on the map (Spiritual Weapon): click a creature to strike it (moving next to it first if need be), or a place to move it. */
  | { kind: 'summon'; summonId: string }
  /** Waymarks (a Fletchwarden): two of its waymarks clicked one after the other (`from`: the first), linked as a tripwire or a tether. */
  | { kind: 'link'; name: string; as: 'tripwire' | 'tether'; from: Cell | null }
  /** Song of the Dryad (or Call the Swarm, with `swarm`): where each dryad or swarm appears (`count` of them), clicked one after another. */
  | { kind: 'dryad'; points: Cell[]; count: number; swarm?: boolean }
  /**
   * A creature to click: a mark moved (Hunter's Mark), a touch made again (Vampiric Touch), an inspiration die given; or, with `send`, that
   * intent with the creature as its targetId (a partner for Pas de Deux).
   */
  | {
      kind: 'target';
      intent:
        | 'mark.move'
        | 'spell.repeat'
        | 'inspire'
        | 'dance'
        | 'familiar.strike'
        | 'lay.hands'
        | 'chain.bind'
        | 'frenzy.strike'
        | 'intimidate'
        | 'storm.bolt'
        | 'shield.bash'
        | 'attack'
        | 'shaft.storm'
        | 'school'
        | 'crossing'
        | 'horde.break'
        | 'hunt.volley'
        | 'guard.set';
      name: string;
      send?: object;
      /** The field the creature clicked goes in, when not targetId (Puppet's String's victim). */
      as?: string;
    };

/** Picking the ally a guard steps in for (Guardian's Instinct, Protection). */
export const guardPick = (c: Creature): Action | null =>
  c.traits?.guard ? { kind: 'target', intent: 'guard.set', name: c.traits.guard.name, send: { type: 'guard.set', creatureId: c.id }, as: 'allyId' } : null;

/** The intent a target pick sends for the creature clicked. */
export const targetIntent = (a: Extract<Action, { kind: 'target' }>, actorId: string, targetId: string): SceneIntent =>
  (a.send ? { ...a.send, [a.as ?? 'targetId']: targetId } : { type: a.intent, casterId: actorId, targetId }) as SceneIntent;
