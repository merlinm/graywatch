/*
 * Fights on record: 5e battles played once and kept (test/recorded), every
 * intent with a digest of the events it made. Played again they must come
 * out the same, die for die and event for event, so nothing built for
 * another ruleset can change a 5e game unnoticed. When 5e itself is meant to
 * change, record them afresh: RECORD=1 pnpm --filter @graywatch/server test recorded5e
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { monster, monsterInit, seededRng, type CharacterIntent, type SceneIntent } from '@graywatch/engine';
import { describe, expect, it } from 'vitest';
import { Arena, madeCharacter } from '../src/arena';
import { DEMO_MONSTERS, DEMO_PARTY } from '../src/demo';
import { libraryMap } from '../src/mapLibrary';

const FILE = new URL('./recorded/5e.json', import.meta.url);
const sq = ([x, y]: [number, number]) => ({ x: 5 * x + 2, y: 5 * y + 2 });

/** The same value whatever order its keys were set in. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, sorted(x)]),
        )
      : v;
const digest = (v: unknown) =>
  createHash('sha1')
    .update(JSON.stringify(sorted(v)))
    .digest('hex')
    .slice(0, 10);

const party = (seed: number) =>
  DEMO_PARTY.map((c, i) => {
    const then: CharacterIntent[] = c.hand ? [{ type: 'character.inventory', op: 'wield', hand: c.hand }] : [];
    return { character: madeCharacter(String(101 + i), c.build, c.levels, seededRng(seed), then), side: 'party' as const, pos: sq(c.at) };
  });
const foes = (list: { monster: string; at: [number, number] }[]) =>
  list.map((m, i) => ({ monster: monsterInit(monster(m.monster)!, { id: `foe${i + 1}` }), side: 'foe' as const, pos: sq(m.at) }));

const AT: [number, number][] = DEMO_MONSTERS.map((m) => m.at);
const srd = (...names: string[]) => names.map((n, i) => ({ monster: `srd51:monster:${n}`, at: AT[i]! }));

const FIGHTS: { name: string; seed: number; foes: { monster: string; at: [number, number] }[] }[] = [
  { name: 'raiders', seed: 11, foes: DEMO_MONSTERS },
  { name: 'raiders again', seed: 12, foes: DEMO_MONSTERS },
  { name: 'goblins and their boss', seed: 13, foes: srd('goblin', 'goblin', 'goblin', 'goblin', 'hobgoblin', 'bugbear') },
  { name: 'the dead', seed: 14, foes: srd('skeleton', 'zombie', 'ghoul', 'skeleton', 'zombie', 'shadow') },
  { name: 'big ones', seed: 15, foes: srd('ogre', 'ogre', 'dire-wolf') },
];

/** The scene with everyone on it, not yet fighting. */
function arena(f: (typeof FIGHTS)[number]): Arena {
  const lib = libraryMap('broken-lookout')!;
  const a = new Arena({ id: 'lookout', ...lib.map }, seededRng(f.seed));
  for (const s of lib.steps) a.do(s);
  for (const x of party(f.seed)) a.place(x);
  /* A big creature may not fit where a raider stood: the first open ground beside it. */
  for (const x of foes(f.foes)) {
    let no: string | null = '';
    for (let d = 0; no !== null && d < 40; d++) {
      const pos = { x: x.pos.x + 5 * (d % 5), y: x.pos.y + 5 * Math.floor(d / 5) };
      no = a.try({ type: 'token.place', monster: x.monster, pos, side: x.side });
    }
    if (no !== null) throw new Error(`no room for ${x.monster.name}: ${no}`);
  }
  return a;
}

type Saved = Record<string, { party: string; rounds: number; winner: string | null; steps: [SceneIntent, string][] }>;

if (process.env.RECORD || !existsSync(FILE)) {
  const out: Saved = {};
  for (const f of FIGHTS) {
    const a = arena(f);
    const from = a.intents.length;
    const { rounds, winner } = a.fight(15);
    out[f.name] = {
      party: digest(party(f.seed)),
      rounds,
      winner,
      steps: a.intents.slice(from).map((i, k) => [i, digest(a.events[from + k])]),
    };
  }
  const line = (s: Saved[string]) =>
    `{"party":"${s.party}","rounds":${s.rounds},"winner":${JSON.stringify(s.winner)},"steps":[\n${s.steps.map((x) => JSON.stringify(x)).join(',\n')}\n]}`;
  writeFileSync(
    FILE,
    `{\n${Object.entries(out)
      .map(([k, v]) => `${JSON.stringify(k)}:${line(v)}`)
      .join(',\n')}\n}\n`,
  );
}

const saved = JSON.parse(readFileSync(FILE, 'utf8')) as Saved;

describe('5e fights on record', () => {
  for (const f of FIGHTS)
    it(`${f.name}: comes out as it did`, () => {
      const was = saved[f.name]!;
      expect(digest(party(f.seed))).toBe(was.party);
      const a = arena(f);
      const from = a.intents.length;
      was.steps.forEach(([intent, d], k) => {
        a.do(intent);
        const events = a.events[from + k]!;
        if (digest(events) !== d) expect.fail(`step ${k + 1} (${JSON.stringify(intent)}) made other events: ${JSON.stringify(events).slice(0, 2000)}`);
      });
      expect(was.steps.length).toBeGreaterThan(40);
    });
});
