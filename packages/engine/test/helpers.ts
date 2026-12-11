import {
  decide,
  emptyEncounter,
  mapFromRows,
  scriptedRng,
  weapon,
  weaponAttack,
  type Actor,
  type CombatantInit,
  type EncounterState,
  type GameEvent,
  type Intent,
} from '../src';

export const GM: Actor = { userId: 'gm', role: 'gm' };
export const player = (id: string): Actor => ({ userId: `u-${id}`, role: 'player' });

export const ROOM = [
  '##########',
  '#........#',
  '#..,,....#',
  '#..##....#',
  '#........#',
  '##########',
];

export function pc(id: string, x: number, y: number, over: Partial<CombatantInit> = {}): CombatantInit {
  const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  return {
    id,
    name: id,
    kind: 'character',
    sourceRef: null,
    side: 'party',
    controller: `u-${id}`,
    pos: { x, y },
    size: 1,
    ac: 16,
    hp: 20,
    maxHp: 20,
    speedFt: 30,
    abilities,
    profBonus: 2,
    saveProfs: ['str', 'con'],
    initiativeBonus: 1,
    attacksPerAction: 1,
    // Longsword: +5 to hit, 1d8+3 slashing. Shortbow: +3, 1d6+1.
    attacks: [
      weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true }),
      weaponAttack(weapon('shortbow')!, { abilities, profBonus: 2, proficient: true }),
    ],
    resist: [],
    immune: [],
    vulnerable: [],
    conditionImmune: [],
    ...over,
  };
}

/** Drives an encounter through decide() with forced dice, keeping every event. */
export class Table {
  s: EncounterState = emptyEncounter('enc-1');
  log: GameEvent[] = [];

  constructor(rows: string[] = ROOM, diagonal: '5e' | 'alternating' = '5e') {
    this.do({ type: 'encounter.create', name: 'Test', map: mapFromRows(rows, diagonal) });
  }

  do(intent: Intent, rolls: number[] = [], actor: Actor = GM): GameEvent[] {
    const rng = scriptedRng(rolls);
    const r = decide(this.s, intent, { actor, rng });
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
    if (rng.remaining()) throw new Error(`${rng.remaining()} scripted rolls unused`);
    this.s = r.state;
    this.log.push(...r.events);
    return r.events;
  }

  /** Expects the intent to be refused; returns the error code. State is unchanged. */
  refuse(intent: Intent, actor: Actor = GM, rolls: number[] = []): string {
    const r = decide(this.s, intent, { actor, rng: scriptedRng(rolls) });
    if (r.ok) throw new Error(`expected refusal, got ${r.events.map((e) => e.type).join(', ')}`);
    return r.error.code;
  }

  add(...cs: CombatantInit[]) {
    for (const c of cs) this.do({ type: 'combatant.add', combatant: c });
  }

  /** Starts with initiative forced: pass d20 results in the order combatants were added. */
  start(d20s: number[]) {
    const rolls = d20s.flatMap((d, i) => [d, 1000 - i]);
    return this.do({ type: 'encounter.start' }, rolls);
  }

  c(id: string) {
    return this.s.combatants[id]!;
  }

  get current() {
    return this.s.order[this.s.turnIndex];
  }

  types(events: GameEvent[]) {
    return events.map((e) => e.type);
  }
}
