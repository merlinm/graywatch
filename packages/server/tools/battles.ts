/*
 * Test battles of the talents ruleset, played by the bot through the real
 * engine: pnpm --filter @graywatch/server exec tsx tools/battles.ts [duels|armour|weapons|teams|show] [runs]
 */

import { boardOf, seededRng, talents, walkCosts, type Cell, type CharacterState, type GridMap, type Side } from '@graywatch/engine';
import { Arena } from '../src/arena';
import { libraryMap } from '../src/mapLibrary';
import { talentCharacter, type Plan } from '../src/talentBuilds';
import { ROSTER } from '../src/talentRoster';

const [what = 'duels', given] = process.argv.slice(2);
const RUNS = Number(given ?? 20);

const FIELD: GridMap = { id: 'field', width: 100, height: 60, terrain: '.'.repeat(6000) };

export interface Tally {
  fights: number;
  wins: number;
  draws: number;
  rounds: number;
  attacks: number;
  hits: number;
  raw: number;
  stopped: number;
  temp: number;
  used: Map<string, number>;
  errors: Map<string, number>;
}
const tally = (): Tally => ({ fights: 0, wins: 0, draws: 0, rounds: 0, attacks: 0, hits: 0, raw: 0, stopped: 0, temp: 0, used: new Map(), errors: new Map() });

const made = new Map<string, CharacterState>();
function fighter(plan: Plan, level: number, id: string): CharacterState {
  const key = `${JSON.stringify(plan)}|${level}`;
  if (!made.has(key)) made.set(key, talentCharacter('x', plan, level, seededRng(1)));
  return { ...structuredClone(made.get(key)!), id };
}

/** The squares of the map that can be walked to from the track. */
function walkable(a: Arena, plan: Plan, level: number): Cell[] {
  const probe = fighter(plan, level, '999');
  const w = { ...a.w, characters: { 999: probe } };
  const b = new Arena(a.w.map, seededRng(1), { ruleset: 'talents' });
  b.w = w;
  b.do({ type: 'token.place', characterId: '999', side: 'party', pos: { x: 47, y: 77 } });
  const costs = walkCosts(boardOf(b.w), '999', 1000)!;
  const out: Cell[] = [];
  for (let y = 2; y < a.w.map.height; y += 5)
    for (let x = 2; x < a.w.map.width; x += 5) if (Number.isFinite(costs.costFt[y * a.w.map.width + x]!)) out.push({ x, y });
  return out;
}

/** One battle; how it went, added up. */
function battle(left: Plan[], right: Plan[], level: number, seed: number, t: Tally, map?: 'lookout') {
  const lib = map ? libraryMap('broken-lookout')! : null;
  const a = new Arena(lib ? { id: 'lookout', ...lib.map } : FIELD, seededRng(seed), { ruleset: 'talents' });
  for (const s of lib?.steps ?? []) a.do(s);
  /* On the map: one side at the foot of the track, the other in the ruin, turn about, each spot one that can be walked out of. */
  const spots = lib && walkable(a, left[0]!, level);
  const put = (plans: Plan[], side: Side, x0: number, base: number) => {
    const post = (side === 'party') === (seed % 2 === 0) ? { x: 47, y: 77 } : { x: 47, y: 27 };
    const near = spots && [...spots].sort((p, q) => Math.hypot(p.x - post.x, p.y - post.y) - Math.hypot(q.x - post.x, q.y - post.y));
    plans.forEach((p, k) => {
      const character = fighter(p, level, String(base + k));
      a.w.characters[character.id] = character;
      let no: string | null = 'x';
      for (let n = 0; no && n < 60; n++)
        no = a.try({
          type: 'token.place',
          characterId: character.id,
          side,
          pos: near ? near[n]! : { x: x0 + 5 * Math.floor(n / 8) * (side === 'party' ? -1 : 1), y: 12 + 5 * ((k * 2 + n) % 8) },
        });
      if (no) throw new Error(`no room: ${no}`);
    });
  };
  put(left, 'party', 32, 1);
  put(right, 'foe', 67, 101);
  const from = a.events.length;
  let r: ReturnType<Arena['fight']>;
  try {
    r = a.fight(30);
  } catch (err) {
    const m = (err as Error).message.slice(0, 200);
    t.errors.set(m, (t.errors.get(m) ?? 0) + 1);
    return a;
  }
  t.fights++;
  if (r.winner === 'party') t.wins++;
  if (!r.winner) t.draws++;
  t.rounds += r.rounds;
  for (const { event: e } of a.events.slice(from).flat()) {
    if (e.type === 'attack.rolled') {
      t.attacks++;
      if (e.outcome !== 'miss') t.hits++;
    }
    if (e.type === 'damage.dealt' && e.armour) {
      t.raw += e.total + e.armour.stopped;
      t.stopped += e.armour.stopped;
    }
    if (e.type === 'talent.used') t.used.set(e.talentId, (t.used.get(e.talentId) ?? 0) + 1);
  }
  return a;
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const merge = (into: Map<string, number>, m: Map<string, number>) => m.forEach((v, k) => into.set(k, (into.get(k) ?? 0) + v));
const line = (t: Tally) =>
  `rounds ${(t.rounds / t.fights).toFixed(1)}, hits ${pct(t.hits, t.attacks)}, armour stops ${pct(t.stopped, t.raw)}, undecided ${pct(t.draws, t.fights)}`;
const wrong = (t: Tally) => t.errors.forEach((n, m) => console.log(`  ! ${n}x ${m}`));

function duels() {
  const used = new Map<string, number>();
  for (const level of [2, 6, 12]) {
    const all = tally();
    const names = Object.keys(ROSTER);
    const score = new Map(names.map((n) => [n, { won: 0, of: 0 }]));
    const cells: Record<string, Record<string, string>> = {};
    for (const [i, p] of names.entries())
      for (const q of names.slice(i + 1)) {
        const t = tally();
        for (let k = 0; k < RUNS; k++) {
          const flip = k % 2 === 1;
          const one = tally();
          battle([ROSTER[flip ? q : p]!], [ROSTER[flip ? p : q]!], level, 100_000 * level + 997 * score.get(p)!.of + 31 * score.get(q)!.of + k, one);
          if (one.fights && flip) one.wins = 1 - one.wins - one.draws;
          for (const f of ['fights', 'wins', 'draws', 'rounds', 'attacks', 'hits', 'raw', 'stopped'] as const) ((t[f] += one[f]), (all[f] += one[f]));
          merge(used, one.used);
          merge(all.errors, one.errors);
        }
        score.get(p)!.won += t.wins;
        score.get(p)!.of += t.fights;
        score.get(q)!.won += t.fights - t.wins - t.draws;
        score.get(q)!.of += t.fights;
        (cells[p] ??= {})[q] = pct(t.wins, t.fights);
        (cells[q] ??= {})[p] = pct(t.fights - t.wins - t.draws, t.fights);
      }
    console.log(`\nDuels at level ${level}: ${line(all)}`);
    console.log(['', ...names.map((n) => n.slice(0, 6))].map((x) => x.padStart(7)).join(''));
    for (const n of [...names].sort((x, y) => score.get(y)!.won / score.get(y)!.of - score.get(x)!.won / score.get(x)!.of))
      console.log(`${n.padEnd(13)}${pct(score.get(n)!.won, score.get(n)!.of).padStart(5)} |${names.map((m) => (cells[n]?.[m] ?? '').padStart(6)).join(' ')}`);
    wrong(all);
  }
  console.log(
    '\nTalents used:',
    [...used]
      .sort((x, y) => y[1] - x[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(', '),
  );
}

/** The same fighter in every armour, against the same greatsword. */
function armour() {
  const base = ROSTER.knight!;
  for (const level of [2, 6, 12]) {
    console.log(`\nThe same swordsman, both hands on the sword, in each armour, level ${level}, against all the others:`);
    const kinds = ['none', 'leather', 'studded-leather', 'chain-shirt', 'breastplate', 'half-plate', 'splint', 'plate'];
    const plans = kinds.map((k): Plan => ({
      ...base,
      name: k,
      armour: k,
      shield: false,
      scores: ['str', 'dex', 'con', 'wis', 'cha', 'int'],
      wants: [
        'swords/feint',
        'armour/broken-in',
        'swords/opening-cut',
        'armour/brace',
        'armour/iron-shell',
        'swords/parry',
        'swords/riposte',
        'swords/slip-away',
        'swords/answering-steel',
        'grip/on-guard',
        'grip/firm-grip',
      ],
    }));
    for (const [i, p] of plans.entries()) {
      const t = tally();
      for (const [j, q] of plans.entries()) if (i !== j) for (let k = 0; k < RUNS; k++) battle([p], [q], level, 7000 + 1000 * i + 100 * j + k, t);
      console.log(`${p.name.padEnd(16)} wins ${pct(t.wins, t.fights).padStart(4)}   ${line(t)}`);
      wrong(t);
    }
  }
}

/** The same body in half plate, each with another weapon and its tree's first talents. */
function weapons() {
  const base = { cls: 'breaker', race: 'human', scores: ['str', 'con', 'dex', 'wis', 'cha', 'int'], armour: 'half-plate' } as const;
  const grown = {
    swords: ['swords/feint', 'swords/opening-cut', 'swords/parry', 'swords/riposte', 'swords/slip-away', 'swords/answering-steel'],
    heavy: ['heavy/dent', 'heavy/crack-plate', 'heavy/wild-swing', 'heavy/crushing-blow', 'heavy/split-open', 'heavy/ruin'],
    polearms: ['polearms/trip', 'polearms/receive-charge', 'polearms/drive-back', 'polearms/sweep', 'polearms/pinning-thrust', 'polearms/long-reach'],
    ranged: ['ranged/aim', 'ranged/find-the-gap', 'ranged/snap-shot', 'ranged/perfect-shot', 'ranged/volley', 'ranged/quick-hands'],
  };
  const kit = (name: string, tree: keyof typeof grown, weapon: [string, string], more: Partial<Plan> = {}): Plan => ({
    ...base,
    scores: [...base.scores],
    name,
    cls: { swords: 'duelist', heavy: 'breaker', polearms: 'captain', ranged: 'stalker' }[tree],
    focus: 'armour',
    weapons: weapon,
    wants: [...grown[tree], 'armour/broken-in', 'armour/brace'],
    ...more,
  });
  const quick = { scores: ['dex', 'con', 'str', 'wis', 'cha', 'int'] as Plan['scores'], armour: 'breastplate' };
  const plans = [
    kit('longsword, both hands', 'swords', ['longsword', 'handaxe']),
    kit('longsword, shield', 'swords', ['longsword', 'handaxe'], { shield: true }),
    kit('two short swords', 'swords', ['shortsword', 'shortsword'], quick),
    kit('rapier, hand free', 'swords', ['rapier', 'longbow'], { ...quick, hand: 'melee' }),
    kit('greatsword', 'heavy', ['greatsword', 'longbow']),
    kit('mace, shield', 'heavy', ['mace', 'longbow'], { shield: true }),
    kit('halberd', 'polearms', ['halberd', 'javelin']),
    kit('spear, shield', 'polearms', ['spear', 'longbow'], { shield: true }),
    kit('longbow', 'ranged', ['longbow', 'shortsword'], { ...quick, hand: 'ranged' }),
  ];
  for (const level of [2, 6, 12]) {
    console.log(`\nThe same human with each weapon, level ${level}, against all the others:`);
    for (const [i, p] of plans.entries()) {
      const t = tally();
      for (const [j, q] of plans.entries()) if (i !== j) for (let k = 0; k < RUNS; k++) battle([p], [q], level, 9000 + 1000 * i + 100 * j + k, t);
      console.log(`${p.name.padEnd(24)} wins ${pct(t.wins, t.fights).padStart(4)}   ${line(t)}`);
      wrong(t);
    }
  }
}

function teams() {
  const R = ROSTER as Record<string, Plan>;
  const list: [string, string[], string[]][] = [
    ['2 v 2: knight, archer v breaker, mender', ['knight', 'archer'], ['breaker', 'mender']],
    ['2 v 2: captain, dancer v spellguard, assassin', ['captain', 'dancer'], ['spellguard', 'assassin']],
    ['4 v 4: mixed v blades', ['knight', 'mender', 'archer', 'elementalist'], ['breaker', 'duelist', 'dancer', 'assassin']],
    ['4 v 4: mixed v casters', ['knight', 'mender', 'archer', 'breaker'], ['elementalist', 'enchanter', 'caller', 'spellguard']],
    ['4 v 4: with a mender v a fourth blade', ['knight', 'breaker', 'archer', 'mender'], ['knight', 'breaker', 'archer', 'duelist']],
    ['6 v 6', ['knight', 'captain', 'mender', 'archer', 'elementalist', 'assassin'], ['breaker', 'spellguard', 'caller', 'enchanter', 'duelist', 'dancer']],
    ['1 v 3 (a knight of the same level)', ['knight'], ['dancer', 'archer', 'assassin']],
  ];
  const used = new Map<string, number>();
  for (const level of [3, 8, 12])
    for (const [name, l, r] of list) {
      const t = tally();
      for (let k = 0; k < RUNS; k++)
        battle(
          l.map((n) => R[n]!),
          r.map((n) => R[n]!),
          level,
          300 + k,
          t,
          l.length > 2 ? 'lookout' : undefined,
        );
      merge(used, t.used);
      console.log(`level ${String(level).padEnd(3)} ${name.padEnd(46)} first side wins ${pct(t.wins, t.fights).padStart(4)}   ${line(t)}`);
      wrong(t);
    }
  console.log(
    '\nTalents used:',
    [...used]
      .sort((x, y) => y[1] - x[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(', '),
  );
}

/** One duel, told blow by blow: show <runs is the seed>. */
function show() {
  const [, , , , l = 'knight', r = 'breaker', lv = '6', on] = process.argv;
  const t = tally();
  const a = battle(
    l.split(',').map((n) => ROSTER[n]!),
    r.split(',').map((n) => ROSTER[n]!),
    Number(lv),
    RUNS,
    t,
    on === 'map' ? 'lookout' : undefined,
  );
  for (const e of a.events.flat().map((x) => x.event)) {
    const n = (id: string | null) => (id ? (a.w.characters[id]?.sheet?.name ?? id).split(' (')[0] : '-');
    if (e.type === 'turn.started') console.log(`-- round ${e.round}: ${n(e.creatureId)}`);
    else if (e.type === 'talent.used') console.log(`   ${e.name} → ${e.targetIds.map(n).join(', ')}`);
    else if (e.type === 'attack.rolled')
      console.log(
        `   attack ${e.attackId}: ${e.roll.natural}+${e.toHit} v ${e.targetAc}: ${e.outcome} ${(e.notes ?? []).map((x) => `${x.name} ${x.value}`).join(', ')} ${e.disadvantage.join()} ${e.advantage.join()}`,
      );
    else if (e.type === 'damage.dealt')
      console.log(
        `   damage ${e.parts.map((p) => `${p.dice} [${p.rolls}]+${p.bonus} ${p.type}`).join()} armour ${JSON.stringify(e.armour ?? null)} → ${n(e.targetId)} ${e.hpBefore}(+${e.tempHpBefore}) → ${e.hpAfter}(+${e.tempHpAfter})`,
      );
    else if (e.type === 'effect.gained') console.log(`   ${n(e.targetId)} gains ${e.effect.name}`);
    else if (e.type === 'effect.lost') console.log(`   ${n(e.targetId)} loses ${e.reason}`);
    else if (e.type === 'save.rolled') console.log(`   save ${e.label} ${e.ability}: ${e.total} v ${e.dc} ${e.success}`);
    else if (e.type === 'moved') console.log(`   ${n(e.creatureId)} moves ${e.costFt}`);
  }
  wrong(t);
  void talents;
}

({ duels, armour, weapons, teams, show })[what as 'duels']();
