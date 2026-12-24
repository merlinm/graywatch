/* The talents ruleset, played through the real engine: creation, rests, attacks, every talent, fights. */

import {
  boardOf,
  creatureOf,
  decideCharacter,
  deriveSheet,
  seededRng,
  talents,
  type CharacterIntent,
  type CharacterState,
  type Creature,
  type GridMap,
  type Routed,
  type Side,
} from '@graywatch/engine';
import { describe, expect, it } from 'vitest';
import { Arena, madeCharacter } from '../src/arena';
import { DEMO_PARTY } from '../src/demo';
import { buy, talentCharacter } from '../src/talentBuilds';
import { ROSTER } from '../src/talentRoster';

const FIELD: GridMap = { id: 'field', width: 100, height: 100, terrain: '.'.repeat(10_000) };
const kept = new Map<string, CharacterState>();
const make = (who: string, level = 12, id = '1'): CharacterState => {
  const key = `${who} ${level}`;
  if (!kept.has(key)) kept.set(key, talentCharacter('0', ROSTER[who]!, level, seededRng(3)));
  return { ...kept.get(key)!, id };
};
const field = (seed = 1) => new Arena(FIELD, seededRng(seed), { ruleset: 'talents' });
type Any = Routed['event'];
const kinds = <T extends Any['type']>(e: Routed[], type: T) => e.map((x) => x.event).filter((x): x is Extract<Any, { type: T }> => x.type === type);
const act = (s: CharacterState, intent: CharacterIntent) =>
  decideCharacter(s, intent, { actor: { userId: 'gm' }, rng: seededRng(1) } as Parameters<typeof decideCharacter>[2]);
/** The same character, holding and knowing whatever a test needs. */
function changed(c: CharacterState, id: string, set: Partial<CharacterState['build']>): CharacterState {
  const build = { ...c.build, ...set };
  const { sheet } = deriveSheet(build, { rolled: c.rolled, levels: c.levels });
  return { ...c, id, build, sheet, live: { ...c.live!, hp: sheet.maxHp } };
}

describe('making a character', () => {
  it('works out the sheet: hit points by race, armour that stops damage, Mastery, Burden', () => {
    const c = make('knight', 6);
    const s = c.sheet!;
    expect(s.level).toBe(6);
    expect(s.talents!.points).toMatchObject({ all: 18 });
    expect(s.talents!.points.spent).toBeLessThanOrEqual(18);
    expect(s.talents!.armour).toMatchObject({ dice: '2d6', weight: 'heavy', metal: true, noisy: true });
    expect(s.maxHp).toBe(talents.RACE_HP['srd51:race:human']! + 3 * 2 + 5);
    expect(s.attacks[0]!.toHit).toBe(3 + s.talents!.mastery.swords!);
    expect(c.live!.hitDice).toBe(0);
  });

  it('has no armour that is simply worse than another', () => {
    const all = Object.entries(talents.ARMOUR);
    const size = (d: string) => talents.LADDER.indexOf(d);
    for (const [x, a] of all)
      for (const [y, b] of all) {
        if (x === y) continue;
        const asGood = size(b.dice) >= size(a.dice) && b.burden <= a.burden && Number(b.metal) <= Number(a.metal) && Number(b.noisy) <= Number(a.noisy);
        expect(asGood, `${y} is as good as ${x} in everything`).toBe(false);
      }
  });

  it('takes all of what Burden leaves over off AC, even below 10', () => {
    const knight = make('knight', 2);
    const worn = (armor: string, taken: string[] = []) =>
      changed(knight, 'x', { choices: { ...knight.build.choices, 'class/armour': [armor], 'class/shield': ['none'] }, talents: taken }).sheet!;
    /* STR +3 and DEX +1. */
    expect(worn('leather').ac.value).toBe(11);
    expect(worn('breastplate').ac.value).toBe(9);
    expect(worn('plate').ac.value).toBe(3);
    expect(worn('plate', ['armour/broken-in']).ac.value).toBe(5);
    expect(worn('scale-mail').talents!.armour!.noisy).toBe(true);
    expect(worn('breastplate').talents!.armour!.noisy).toBe(false);
  });

  it('readies both of two short swords', () => {
    expect(make('dancer', 2).sheet!.talents!.grip).toBe('two');
  });

  it('buys only what the points and the tiers below allow', () => {
    const c = make('knight', 2);
    expect(act(c, { type: 'character.talents', talents: ['swords/riposte'] }).ok).toBe(false);
    expect(
      act(c, {
        type: 'character.talents',
        talents: ['swords/feint', 'grip/cover', 'grip/on-guard', 'armour/brace', 'swords/lunge', 'armour/broken-in', 'elements/spark'],
      }).ok,
    ).toBe(false);
    expect(act(c, { type: 'character.talents', talents: ['swords/feint', 'swords/parry'] }).ok).toBe(true);
  });

  it('refuses talents for a 5e character, and a thirteenth level', () => {
    const five = madeCharacter('9', DEMO_PARTY[0]!.build, [], seededRng(1));
    expect(five.sheet!.talents).toBeUndefined();
    expect(act(five, { type: 'character.talents', talents: ['swords/feint'] }).ok).toBe(false);
    expect(act(make('knight', 12), { type: 'character.levelUp', choices: {}, hp: 'average' }).ok).toBe(false);
  });

  it('keeps the rulesets apart on the map', () => {
    const five = madeCharacter('9', DEMO_PARTY[0]!.build, [], seededRng(1));
    const a = field();
    a.w.characters['9'] = five;
    expect(a.try({ type: 'token.place', characterId: '9', side: 'party', pos: { x: 20, y: 20 } })).toMatch(/invalid/);
    const old = new Arena(FIELD, seededRng(1));
    old.w.characters['1'] = make('knight');
    expect(old.try({ type: 'token.place', characterId: '1', side: 'party', pos: { x: 20, y: 20 } })).toMatch(/invalid/);
  });

  it('gives back talents on a short rest, and all but wounds on a long one', () => {
    const c = make('knight', 6);
    const worn: CharacterState = { ...c, live: { ...c.live!, hp: 10, usesSpent: { 'talent:swords/opening-cut': 1, [talents.RECOVERY_KEY]: 1 } } };
    const r = act(worn, { type: 'character.rest', kind: 'short', hitDice: 1 } as CharacterIntent);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.live!.usesSpent?.['talent:swords/opening-cut'] ?? 0).toBe(0);
    expect(r.state.live!.usesSpent?.[talents.RECOVERY_KEY]).toBe(2);
    expect(r.state.live!.hp).toBe(10 + Math.floor(c.sheet!.maxHp / 4));
    const long = act(r.state, { type: 'character.rest', kind: 'long' });
    expect(long.ok && long.state.live!.hp).toBe(c.sheet!.maxHp);
    expect(long.ok && (long.state.live!.usesSpent?.[talents.RECOVERY_KEY] ?? 0)).toBe(0);
  });

  it('spends points in order, saving up for the next talent', () => {
    expect(buy(['swords/feint', 'swords/parry', 'swords/riposte'], ['swords', 'motion', 'grip'], 2)).toEqual(['swords/feint', 'swords/parry']);
  });
});

/** Two to a side, in reach of each other; the first to act is `who`. */
function skirmish(who: CharacterState, seed: number) {
  const a = field(seed);
  const at: [CharacterState, Side, number, number][] = [
    [who, 'party', 50, 50],
    [make('breaker', 12, '2'), 'party', 50, 55],
    [make('breaker', 12, '3'), 'foe', 55, 50],
    [make('mender', 12, '4'), 'foe', 55, 55],
  ];
  for (const [character, side, x, y] of at) a.place({ character, side, pos: { x, y } });
  a.do({ type: 'combat.start' });
  if (a.w.scene.initiative) a.do({ type: 'initiative.expire' });
  const mine = () => a.w.scene.combat!.order[a.w.scene.combat!.turnIndex] === who.id;
  for (let n = 0; !mine() && n < 8; n++) a.do({ type: 'turn.end', creatureId: a.w.scene.combat!.order[a.w.scene.combat!.turnIndex]! });
  return a;
}

describe('every talent that is used', () => {
  const usable = talents.TALENTS.filter((t) => t.kind !== 'passive' && talents.useOf(t.id, false));
  it('covers most of them', () => expect(usable.length).toBeGreaterThan(110));

  for (const linked of [false, true])
    it(`${linked ? 'with its link' : 'alone'}: does something, and is spent`, () => {
      const wrong: string[] = [];
      for (const t of usable) {
        if (linked && !t.link) continue;
        const use = talents.useOf(t.id, linked)!;
        const weapon = t.tree === 'polearms' ? 'halberd' : t.tree === 'heavy' ? 'greatsword' : t.tree === 'ranged' ? 'longbow' : 'longsword';
        const shield = use.needs?.includes('shield') || (t.tree === 'grip' && t.branch === 0);
        const free = t.tree === 'grip' && t.branch === 2;
        const base = make('knight');
        const more =
          t.link && linked
            ? talents.TALENTS.filter((x) => x.tree === t.link!.tree)
                .slice(0, t.link.ranks)
                .map((x) => x.id)
            : [];
        const c = changed(base, '1', {
          talents: [t.id, ...more],
          equipped: { armor: use.needs?.includes('mail') ? 'srd51:armor:plate' : null, shield: !!shield, hand: weapon === 'longbow' ? 'ranged' : 'melee' },
          choices: {
            ...base.build.choices,
            'class/weapons': free ? ['srd51:weapon:rapier', 'srd51:weapon:longbow'] : [`srd51:weapon:${weapon}`, 'srd51:weapon:dagger'],
          },
        } as Partial<CharacterState['build']>);
        if (c.sheet!.talents!.ranks[t.tree] === undefined) wrong.push(`${t.id}: not on the sheet`);
        let said = '';
        for (let seed = 1; seed <= 3; seed++) {
          const a = skirmish(c, seed);
          const hurt = a.w.characters;
          hurt['1'] = { ...hurt['1']!, live: { ...hurt['1']!.live!, hp: use.needs?.includes('hurt') ? 8 : hurt['1']!.live!.hp } };
          hurt['2'] = { ...hurt['2']!, live: { ...hurt['2']!.live!, hp: use.allies?.raise ? 0 : 12 } };
          if (use.needs?.includes('ran')) {
            const cb = a.w.scene.combat!;
            a.w.scene = { ...a.w.scene, combat: { ...cb, turns: { ...cb.turns, 1: { ...cb.turns['1']!, movementUsedFt: 10 } } } };
          }
          const mind = (id: string, by: string, mods: object) => {
            const live = a.w.characters[id]!.live!;
            const fx = {
              id: `set-up-${id}`,
              spellId: 'talent:memo',
              name: 'Set up',
              caster: { id: by, name: by },
              conditions: [],
              mods,
              dc: 0,
              endsAt: null,
              until: null,
              concentration: false,
            };
            a.w.characters[id] = { ...a.w.characters[id]!, live: { ...live, effects: [...live.effects, fx as unknown as (typeof live.effects)[number]] } };
          };
          if (use.needs?.includes('hidden')) mind('1', '1', { stealth: true });
          if (use.needs?.includes('missed')) mind('1', '3', { talent: { missed: true } });
          if (use.needs?.includes('avenge')) mind('2', '3', { talent: { note: 'struck' } });
          if (use.bind) mind('1', '3', { talent: { condition: 'wound', bad: true } });
          if (use.retry) mind('1', '3', { talent: { condition: 'dazed', bad: true, retry: { ability: 'con', dc: 12 } } });
          if (use.needs?.includes('attacked')) a.try({ type: 'attack', attackerId: '1', targetId: '3', attackId: creatureOf(a.w, '1')!.attacks[0]!.id });
          const before = a.events.length;
          const no = a.try({
            type: 'talent.use',
            creatureId: '1',
            talentId: t.id,
            targetIds: use.allies || use.hold?.on === 'ally' ? (use.attack || use.save ? ['3', '2'] : ['2']) : ['3'],
          });
          if (no) {
            said = no;
            break;
          }
          const e = a.events[before]!;
          if (!kinds(e, 'talent.used').length) said = 'no event';
          else if (e.length < 2 && !use.extra) said = 'nothing happened';
          else {
            said = '';
            break;
          }
        }
        if (said) wrong.push(`${t.id}: ${said}`);
      }
      expect(wrong).toEqual([]);
    }, 30_000);
});

describe('fights', () => {
  it('armour takes its roll off a hit, and it is on record', () => {
    const a = field(5);
    a.place({ character: make('breaker', 6, '1'), side: 'party', pos: { x: 45, y: 50 } });
    a.place({ character: make('knight', 6, '2'), side: 'foe', pos: { x: 50, y: 50 } });
    a.fight(30);
    const hits = kinds(a.events.flat(), 'damage.dealt').filter((e) => e.armour);
    expect(hits.length).toBeGreaterThan(3);
    for (const h of hits) expect(h.hpBefore + h.tempHpBefore - h.hpAfter - h.tempHpAfter).toBeLessThanOrEqual(h.total);
  });

  it('Parry and Riposte weigh more against a weapon swung with both hands', () => {
    const memo = (who: string, by: string, talent: object) => ({
      id: `m-${who}`,
      name: 'Set up',
      caster: { id: by, name: by },
      conditions: [],
      mods: { talent },
    });
    const dice = (on: 'a' | 'b', talent: object, by: string, attack?: object) => {
      const a = field();
      a.place({ character: make(by, 6, '1'), side: 'party', pos: { x: 45, y: 50 } });
      a.place({ character: make('breaker', 6, '2'), side: 'foe', pos: { x: 50, y: 50 } });
      const fx = memo(on, on === 'a' ? '2' : '1', talent) as unknown as Creature['effects'][number];
      const [me, foe] = [creatureOf(a.w, '1')!, creatureOf(a.w, '2')!];
      (on === 'a' ? me : foe).effects = [fx];
      const plain = me.attacks[0]!;
      const roll = talents.talentRoll(boardOf(a.w), me, foe, { ...plain, talent: { ...plain.talent!, ...attack } });
      return [plain.damage[0]!.dice, roll.attack.damage[0]!.dice] as const;
    };
    const parry = { blow: { steps: 2, both: 3 }, once: true };
    for (const [by, steps] of [
      ['duelist', 2],
      ['breaker', 3],
    ] as const) {
      const [own, now] = dice('b', parry, by);
      expect(now).toBe(talents.stepDice(own, -steps));
    }
    const riposte = { id: 'swords/riposte', step: 1 };
    for (const [swung, steps] of [
      [{}, 1],
      [{ swung: true }, 3],
    ] as const) {
      const [own, now] = dice('a', { missed: true, ...swung }, 'duelist', riposte);
      expect(now).toBe(talents.stepDice(own, steps));
    }
  });

  it('a fighter walks round a wall to its foe', () => {
    const wall = (x: number, y: number) => x >= 48 && x < 52 && y >= 10 && y < 90;
    const terrain = Array.from({ length: 10_000 }, (_, k) => (wall(k % 100, Math.floor(k / 100)) ? '#' : '.')).join('');
    const a = new Arena({ ...FIELD, terrain }, seededRng(2), { ruleset: 'talents' });
    a.place({ character: make('knight', 6, '1'), side: 'party', pos: { x: 40, y: 50 } });
    a.place({ character: make('breaker', 6, '2'), side: 'foe', pos: { x: 60, y: 50 } });
    expect(a.fight(40).winner).not.toBeNull();
  });

  it('an archer backs off from who would walk up to it', () => {
    let backed = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const a = field(seed);
      a.place({ character: make('archer', 6, '1'), side: 'party', pos: { x: 50, y: 50 } });
      a.place({ character: make('breaker', 6, '2'), side: 'foe', pos: { x: 80, y: 50 } });
      a.fight(30);
      backed += kinds(a.events.flat(), 'moved').filter((e) => e.creatureId === '1').length;
    }
    expect(backed).toBeGreaterThan(3);
  });

  it('come to an end, whoever fights whom', () => {
    const names = Object.keys(ROSTER);
    for (const [k, n] of names.entries()) {
      const a = field(40 + k);
      a.place({ character: make(n, 6, '1'), side: 'party', pos: { x: 30, y: 50 } });
      a.place({ character: make(names[(k + 5) % names.length]!, 6, '2'), side: 'foe', pos: { x: 65, y: 50 } });
      expect(a.fight(40).winner, n).not.toBeNull();
    }
  });
});
