/*
 * Battles without a server or a database: a scene in memory, creatures put
 * on it, and the demo bot playing both sides through the same decideScene a
 * real game uses, with dice from a seed. The recorded 5e fights
 * (test/recorded5e.test.ts) and the battle simulator (tools/battles.ts)
 * run on it.
 */

import {
  creatureOf,
  decideCharacter,
  decideScene,
  emptyCharacter,
  emptyScene,
  isAlive,
  type Actor,
  type Cell,
  type CharacterBuild,
  type CharacterIntent,
  type CharacterState,
  type GridMap,
  type LevelHp,
  type MonsterInit,
  type Rng,
  type Routed,
  type SceneDecideContext,
  type SceneIntent,
  type Side,
  type World,
} from '@graywatch/engine';
import { botStep, intentKey } from './demoBot';

const GM: Actor = { userId: 'gm', role: 'gm' };
/** A fixed clock: nothing in a simulated fight waits for a person. */
const NOW = 1_000_000;

/** A finished character, made as a player makes one: draft, finish, levels. */
export function madeCharacter(
  id: string,
  build: CharacterBuild,
  levels: { choices: Record<string, string[]>; hp: LevelHp }[],
  rng: Rng,
  then: CharacterIntent[] = [],
): CharacterState {
  let s = emptyCharacter(id);
  const act = (intent: CharacterIntent) => {
    const r = decideCharacter(s, intent, { actor: { userId: 'gm' }, rng } as Parameters<typeof decideCharacter>[2]);
    if (!r.ok) throw new Error(`${id}: ${intent.type}: ${r.error.message}`);
    s = r.state;
  };
  act({ type: 'character.create', name: build.details.name });
  act({ type: 'character.saveDraft', build });
  act({ type: 'character.finalize' });
  for (const l of levels) act({ type: 'character.levelUp', choices: l.choices, hp: l.hp });
  for (const i of then) act(i);
  return s;
}

export interface Fighter {
  character?: CharacterState;
  monster?: MonsterInit;
  side: Side;
  pos: Cell;
}

/** A scene in memory, every step kept. */
export class Arena {
  w: World;
  readonly intents: SceneIntent[] = [];
  readonly events: Routed[][] = [];

  constructor(
    map: GridMap,
    private readonly rng: Rng,
    create: Partial<NonNullable<SceneDecideContext['create']>> = {},
  ) {
    this.w = { scene: emptyScene('arena'), characters: {}, map };
    this.do({ type: 'scene.create', name: 'Arena', mapId: map.id }, { create: { campaignId: null, ...create } as SceneDecideContext['create'] });
  }

  /** Carries out an intent as the GM; the refusal, if it is refused. */
  try(intent: SceneIntent, extra: Partial<SceneDecideContext> = {}): string | null {
    const r = decideScene(this.w, intent, { actor: GM, rng: this.rng, now: NOW, ...extra });
    if (!r.ok) return `${r.error.code}: ${r.error.message}`;
    this.w = r.world;
    this.intents.push(intent);
    this.events.push(r.events);
    return null;
  }

  do(intent: SceneIntent, extra: Partial<SceneDecideContext> = {}) {
    const no = this.try(intent, extra);
    if (no) throw new Error(`${intent.type}: ${no}`);
  }

  place(f: Fighter) {
    if (f.character) {
      this.w.characters[f.character.id] = f.character;
      this.do({ type: 'token.place', characterId: f.character.id, pos: f.pos, side: f.side });
    } else this.do({ type: 'token.place', monster: f.monster!, pos: f.pos, side: f.side });
  }

  standing(side: Side): number {
    return Object.keys(this.w.scene.tokens).filter((id) => {
      const c = creatureOf(this.w, id)!;
      return c.side === side && isAlive(c) && c.hp > 0;
    }).length;
  }

  /** The bot plays everyone until one side is down, or `maxRounds` are over. */
  fight(maxRounds = 40): { rounds: number; winner: Side | null } {
    this.do({ type: 'combat.start' });
    if (this.w.scene.initiative) this.do({ type: 'initiative.expire' });
    const seat = { actor: GM, plays: () => true };
    let turn = '';
    let refused = new Set<string>();
    for (let n = 0; n < 200 * maxRounds; n++) {
      const cb = this.w.scene.combat!;
      if (!this.standing('party') || !this.standing('foe'))
        return { rounds: cb.round, winner: this.standing('party') ? 'party' : this.standing('foe') ? 'foe' : null };
      if (cb.round > maxRounds) return { rounds: maxRounds, winner: null };
      const now = `${cb.round}.${cb.turnIndex}`;
      if (now !== turn) ((turn = now), (refused = new Set()));
      const intent = botStep(this.w, seat, refused);
      if (!intent) throw new Error(`nobody moves: round ${cb.round}, turn of ${cb.order[cb.turnIndex]}`);
      const no = this.try(intent);
      if (no) {
        if (refused.has(intentKey(intent))) throw new Error(`the bot is stuck on ${JSON.stringify(intent)}: ${no}`);
        refused.add(intentKey(intent));
      }
    }
    throw new Error('the fight never ended');
  }
}
