import { decideCharacter, emptyCharacter, monster, scriptedRng, type CharacterIntent, type CharacterState } from '@graywatch/engine';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEMO_MAP, DEMO_MONSTERS, DEMO_PARTY } from '../src/demo';
import { LIBRARY_PLANS } from '../src/maps';

describe('the demo battle', () => {
  it('makes each ready-made character, and takes it to 3rd level', () => {
    for (const c of DEMO_PARTY) {
      let s: CharacterState = emptyCharacter('demo');
      const actor = { userId: 'u-demo' };
      const intents: CharacterIntent[] = [
        { type: 'character.create', name: c.build.details.name ?? '' },
        { type: 'character.saveDraft', build: c.build },
        { type: 'character.finalize' },
        ...c.levels.map((l): CharacterIntent => ({ type: 'character.levelUp', choices: l.choices, hp: l.hp })),
      ];
      for (const intent of intents) {
        const r = decideCharacter(s, intent, { actor, rng: scriptedRng([]) });
        if (!r.ok) throw new Error(`${c.build.details.name}, ${intent.type}: ${r.error.message}`);
        s = r.state;
      }
      expect(s.levels.length, c.build.details.name).toBe(3);
      expect(s.sheet!.maxHp).toBeGreaterThan(15);
    }
  });

  it('stands everyone on open ground of its map', () => {
    const plan = LIBRARY_PLANS.find((p) => p.id === DEMO_MAP)!;
    const { map } = plan.plan().build();
    const spots = [...DEMO_PARTY.map((c) => c.at), ...DEMO_MONSTERS.map((m) => m.at)];
    expect(new Set(spots.map((a) => a.join())).size).toBe(spots.length);
    for (const [x, y] of spots)
      for (let dy = 0; dy < 5; dy++)
        for (let dx = 0; dx < 5; dx++) {
          const t = map.terrain[(5 * y + dy) * map.width + 5 * x + dx];
          expect('.,'.includes(t!), `square ${x},${y} has ${t}`).toBe(true);
        }
    for (const m of DEMO_MONSTERS) expect(monster(m.monster), m.monster).toBeTruthy();
  });

  it('gives each of the party a token picture the client ships', () => {
    for (const c of DEMO_PARTY) {
      const file = c.art.replace(/^builtin\//, '');
      expect(existsSync(new URL(`../../client/public/art/${file}`, import.meta.url)), file).toBe(true);
    }
  });
});
