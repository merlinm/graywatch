import { describe, expect, it } from 'vitest';
import {
  applyCharacter,
  decideCharacter,
  monster,
  monsterInit,
  weapon,
  weaponAttack,
  type Attack,
  type CharacterEvent,
  type CreatureTraits,
  type SheetCompanion,
} from '../src';
import { scriptedRng } from '../src/rng';
import { ev, hero, player, sq, Table, WIZARD } from './helpers';

/* The warlock: its patrons (Graywatch's own), the spells features grant, Eldritch Curse, invocations, familiars. */

const wl = player('wl');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });
const abilities = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const sword = (over: Partial<Attack> = {}): Attack => ({
  ...weaponAttack(weapon('longsword')!, { abilities, profBonus: 2, proficient: true }),
  ...over,
});
const traits = (t: CreatureTraits) => ({ sheet: { traits: t } });
const HALL = ['############', '#..........#', '#..........#', '#..........#', '############'];
const O = (id: string) => `original:spell:${id}`;
const S = (id: string) => `srd51:spell:${id}`;
/** A warlock's casting, Cha 16: DC 13, +5, two 3rd-level pact slots. */
const PACT = { ...WIZARD, ability: 'cha' as const, slots: [0, 0, 0, 2, 0, 0, 0, 0, 0, 0] };

function replays(t: Table) {
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
}

describe('the Hourglass Fiend', () => {
  it('Borrowed Moment: the action back, and speed halved until the end of the next turn', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 2, 1, { attacks: [sword()], ...traits({ actionSurge: { featureId: 'borrowed-moment', name: 'Borrowed Moment', uses: 1, debt: true } }) });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.start([20, 1]);
    t.do({ type: 'attack', attackerId: 'wl', targetId: 'g', attackId: 'longsword' }, [15, 4], wl);
    const r = t.do({ type: 'action.surge', creatureId: 'wl' }, [], wl);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'borrowed-moment', used: 1, reason: 'Borrowed Moment' });
    expect(ev(r, 'action.surged')).toMatchObject({ source: 'Borrowed Moment' });
    expect(t.c('wl').turn).toMatchObject({ actionUsed: false, surged: true });
    const debt = () => t.c('wl').effects.find((fx) => fx.mods.speedTimes === 0.5);
    expect(debt()).toBeTruthy();
    /* It holds through the end of this turn and the next, then goes. */
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    expect(debt()).toBeTruthy();
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    expect(debt()).toBeUndefined();
    replays(t);
  });

  it('Rewind: the blow that would drop the warlock to 0 never lands, once', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 80), 3, 1);
    t.hero('wl', 2, 1, { hp: 4, ...traits({ rewind: { featureId: 'rewind', name: 'Rewind', uses: 1 } }) });
    t.start([20, 1]);
    const scimitar = t.c('g').attacks[0]!.id;
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'wl', attackId: scimitar }, [18, 5]);
    expect(ev(r, 'rewound')).toMatchObject({ creatureId: 'wl', amount: 7, source: 'Rewind' });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'rewind', used: 1 });
    expect(ev(r, 'damage.dealt')).toBeUndefined();
    expect(t.c('wl').hp).toBe(4);
    /* A blow that leaves it standing is not rewound. */
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    /* Spent: the next one lands. */
    const r2 = t.do({ type: 'attack', attackerId: 'g', targetId: 'wl', attackId: scimitar }, [18, 5]);
    expect(ev(r2, 'rewound')).toBeUndefined();
    expect(t.c('wl').hp).toBe(0);
    replays(t);
  });

  it('Stopped Clock: once a long rest, every enemy within 30 ft saves or is slowed', () => {
    const t = new Table({ rows: HALL });
    const grants = { [O('stopped-clock')]: { source: 'Stopped Clock', free: true, per: 'long' as const } };
    t.hero('wl', 1, 1, { spellcasting: { ...PACT, spells: [O('stopped-clock')], grants } });
    t.hero('ally', 2, 2);
    t.monster(mob('goblin', 'g1', 40), 3, 1);
    t.monster(mob('goblin', 'g2', 40), 4, 2);
    t.monster(mob('goblin', 'far', 40), 10, 3);
    t.start([20, 15, 1, 1, 1]);
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: O('stopped-clock') }, [2, 19], wl);
    expect(ev(r, 'spell.cast')).toMatchObject({ slot: 5 });
    expect(r.some((e) => e.event.type === 'slot.used')).toBe(false);
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: `grant:${O('stopped-clock')}`, used: 1 });
    expect(t.c('g1').effects.some((fx) => fx.mods.slowed)).toBe(true);
    expect(t.c('g2').effects.some((fx) => fx.mods.slowed)).toBe(false);
    expect(t.c('far').effects).toHaveLength(0);
    expect(t.c('ally').effects).toHaveLength(0);
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    t.do({ type: 'turn.end', creatureId: 'ally' }, [], player('ally'));
    t.do({ type: 'turn.end', creatureId: 'g1' }, [5]);
    t.do({ type: 'turn.end', creatureId: 'g2' });
    t.do({ type: 'turn.end', creatureId: 'far' });
    expect(t.refuse({ type: 'cast', casterId: 'wl', spellId: O('stopped-clock') }, wl)).toBe('no_slot');
    replays(t);
  });
});

describe('the Emberwyrm', () => {
  it("Wyrm's Breath: no slot, once between short rests; Hoard's Hunger feeds on the fire", () => {
    const t = new Table({ rows: HALL });
    const grants = { [O('wyrms-breath')]: { source: "Wyrm's Breath", free: true, per: 'short' as const } };
    t.hero('wl', 1, 1, { spellcasting: { ...PACT, spells: [O('wyrms-breath')], grants }, ...traits({ fireHunger: { amount: 3, source: "Hoard's Hunger" } }) });
    t.monster(mob('goblin', 'g', 40), 2, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: O('wyrms-breath'), toward: sq(5, 1) }, [2, 3, 4, 5, 2], wl);
    /* A 5th-level caster: 4d6. */
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 2 + 3 + 4 + 5 });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: `grant:${O('wyrms-breath')}`, used: 1 });
    expect(ev(r, 'tempHp.gained')).toMatchObject({ targetId: 'wl', after: 3, source: "Hoard's Hunger" });
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'cast', casterId: 'wl', spellId: O('wyrms-breath'), toward: sq(5, 1) }, wl)).toBe('no_slot');
    replays(t);
  });

  it('a short rest brings back a grant once between short rests, not one once between long rests', () => {
    const ch = hero('wl', {
      spellcasting: {
        ...PACT,
        spells: [O('wyrms-breath'), O('stopped-clock')],
        grants: {
          [O('wyrms-breath')]: { source: "Wyrm's Breath", free: true, per: 'short' },
          [O('stopped-clock')]: { source: 'Stopped Clock', free: true, per: 'long' },
        },
      },
    });
    ch.live!.usesSpent = { [`grant:${O('wyrms-breath')}`]: 1, [`grant:${O('stopped-clock')}`]: 1 };
    const r = decideCharacter(ch, { type: 'character.rest', kind: 'short' }, { actor: { userId: 'u-wl' }, rng: scriptedRng([]) });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.state.live!.usesSpent).toEqual({ [`grant:${O('stopped-clock')}`]: 1 });
  });

  it('Scales of the Wyrm: a melee hit from beside scorches the attacker', () => {
    const t = new Table({ rows: HALL });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.hero('wl', 2, 1, traits({ retaliate: { type: 'fire', amount: 3, source: 'Scales of the Wyrm' } }));
    t.start([20, 1]);
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'wl', attackId: t.c('g').attacks[0]!.id }, [18, 2]);
    const back = r.filter((e) => e.event.type === 'damage.dealt').map((e) => e.event as Extract<typeof e.event, { type: 'damage.dealt' }>);
    expect(back.find((d) => d.targetId === 'g')).toMatchObject({ sourceId: 'wl', total: 3, parts: [{ type: 'fire' }] });
    replays(t);
  });
});

describe('the Bone Orchard', () => {
  it('Withering Root: necrotic damage ignores resistance', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 2, 1, { attacks: [sword({ damage: [{ dice: '1d8', bonus: 3, type: 'necrotic' }] })], ...traits({ pierceResist: ['necrotic'] }) });
    t.monster({ ...mob('goblin', 'g', 40), resist: ['necrotic'] }, 3, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'attack', attackerId: 'wl', targetId: 'g', attackId: 'longsword' }, [15, 5], wl);
    expect(ev(r, 'damage.dealt')).toMatchObject({ total: 8, parts: [{ applied: 8, modifier: 'none' }] });
  });

  it('Grave Harvest names itself in the log', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 2, 1, { attacks: [sword()], ...traits({ tempHpOnKill: 8, tempHpOnKillSource: 'Grave Harvest' }) });
    t.monster(mob('goblin', 'g', 3), 3, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'attack', attackerId: 'wl', targetId: 'g', attackId: 'longsword' }, [15, 5], wl);
    expect(ev(r, 'tempHp.gained')).toMatchObject({ targetId: 'wl', after: 8, source: 'Grave Harvest' });
  });
});

describe('Eldritch Curse', () => {
  it('a bonus action: while held, each creature a spell damages takes 2 more force', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 1, { spellcasting: { ...PACT, spells: [O('eldritch-curse'), S('eldritch-blast'), S('burning-hands')] } });
    t.monster(mob('goblin', 'g', 80), 5, 1);
    t.monster(mob('goblin', 'h', 80), 5, 3);
    t.start([20, 1, 1]);
    t.do({ type: 'cast', casterId: 'wl', spellId: O('eldritch-curse') }, [], wl);
    expect(t.c('wl').concentration?.spellId).toBe(O('eldritch-curse'));
    expect(t.c('wl').turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: S('eldritch-blast'), targets: ['g'] }, [15, 6], wl);
    const hit = ev(r, 'damage.dealt');
    expect(hit.total).toBe(6 + 2);
    expect(hit.parts.find((p) => p.type === 'force' && p.dice === '0')).toMatchObject({ applied: 2 });
    replays(t);
  });
});

/** A Bone Orchard thrall as the sheet works it out: AC 13, 12 HP, claws +5 for 1d8 + 3. */
const THRALL: SheetCompanion = {
  id: 'orchard-thrall',
  featureId: 'orchard-thrall',
  name: 'Orchard thrall',
  text: 't',
  stats: {
    name: 'Orchard thrall',
    creatureType: 'undead',
    sizeFt: 5,
    ac: 13,
    maxHp: 12,
    speedFt: 30,
    abilities: { str: 14, dex: 14, con: 14, int: 6, wis: 10, cha: 4 },
    profBonus: 2,
    saveProfs: [],
    initiativeBonus: 2,
    attacksPerAction: 1,
    attacks: [{ id: 'claws', name: 'Bone claws', kind: 'melee', toHit: 5, reachFt: 5, damage: [{ dice: '1d8', bonus: 3, type: 'slashing' }] }],
    resist: [],
    immune: ['poison'],
    vulnerable: [],
    conditionImmune: [],
    spellcasting: null,
  },
  skills: {},
  gmAttacks: [],
  turn: 'own-turn',
  actCost: 'none',
  summon: { when: 'rest', cost: 'action' },
  lasts: null,
  limit: 1,
  rebuild: { cost: 'action', spends: 'spell-slot' },
};

describe('the Orchard thrall', () => {
  it('called for an action, it takes its own turn; its hits heal its owner (Withering Root); destroyed, it is rebuilt with a slot', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 1, { hp: 10, spellcasting: PACT, sheet: { companions: [THRALL], traits: { thrallDrain: true } } });
    t.monster(mob('goblin', 'g', 80), 4, 1);
    t.start([20, 1]);
    const r = t.do({ type: 'pet.call', creatureId: 'wl', key: 'orchard-thrall', point: sq(3, 1) }, [10, 500], wl);
    const th = ev(r, 'pet.called').petId;
    expect(ev(r, 'pet.called')).toMatchObject({ creatureId: 'wl', made: true, cost: 'action' });
    expect(t.c(th)).toMatchObject({ name: 'Orchard thrall', bond: { pet: 'orchard-thrall' } });
    expect(t.c('wl').turn.actionUsed).toBe(true);
    expect(t.w.scene.combat!.order).toEqual(['wl', th, 'g']);
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    const hit = t.do({ type: 'attack', attackerId: th, targetId: 'g', attackId: 'claws' }, [15, 5], wl);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 8 });
    expect(ev(hit, 'hp.healed')).toMatchObject({ targetId: 'wl', amount: 4 });
    t.do({ type: 'turn.end', creatureId: th }, [], wl);
    /* Destroyed: gone from the map, and its record says so. */
    t.do({ type: 'attack', attackerId: 'g', targetId: th, attackId: t.c('g').attacks[0]!.id }, [20, 6, 6]);
    expect(t.c(th)).toBeFalsy();
    expect(t.w.characters.wl!.live!.pets?.['orchard-thrall']).toMatchObject({ gone: true });
    t.do({ type: 'turn.end', creatureId: 'g' });
    const back = t.do({ type: 'pet.call', creatureId: 'wl', key: 'orchard-thrall', point: sq(2, 1) }, [10, 500], wl);
    expect(ev(back, 'slot.used')).toMatchObject({ level: 3 });
    expect(t.c(ev(back, 'pet.called').petId).hp).toBe(12);
    replays(t);
  });
});

describe('familiars', () => {
  const caster = (more: Partial<CreatureTraits> = {}) => ({
    spellcasting: { ...PACT, spells: [S('find-familiar'), S('shocking-grasp')] },
    attacks: [sword()],
    ...traits(more),
  });

  it('Find Familiar puts it on the map; sent away it keeps its hit points; called back within 30 ft; it never attacks', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 1, caster());
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: S('find-familiar'), point: sq(2, 1), variant: 'owl' }, [], wl);
    const famId = ev(r, 'pet.called').petId;
    expect(t.c(famId)).toMatchObject({ name: "wl's owl", bond: { familiar: true, pet: 'familiar' } });
    expect(t.w.characters.wl!.live!.pets?.familiar).toMatchObject({ form: 'srd51:monster:owl' });
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.start([20, 15, 1]);
    expect(t.refuse({ type: 'attack', attackerId: famId, targetId: 'g', attackId: t.c(famId).attacks[0]!.id }, wl)).toBeTruthy();
    /* Sent away for the action. */
    t.do({ type: 'pet.dismiss', creatureId: 'wl', key: 'familiar' }, [], wl);
    expect(t.c('wl').turn.actionUsed).toBe(true);
    expect(t.c(famId)).toBeFalsy();
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'pet.call', creatureId: 'wl', key: 'familiar', point: sq(10, 3) }, wl)).toBe('out_of_range');
    const back = t.do({ type: 'pet.call', creatureId: 'wl', key: 'familiar', point: sq(2, 2) }, [10, 500], wl);
    expect(ev(back, 'pet.called')).toMatchObject({ made: false, cost: 'action' });
    replays(t);
  });

  it('delivers a touch spell within 100 ft with its reaction; with Pact of the Chain it strikes for one of its master’s attacks', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 1, caster({ pactChain: true }));
    const famId = ev(t.do({ type: 'cast', casterId: 'wl', spellId: S('find-familiar'), point: sq(3, 1), variant: 'cat' }, [], wl), 'pet.called').petId;
    t.monster(mob('goblin', 'g', 40), 4, 1);
    t.start([20, 15, 1]);
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: S('shocking-grasp'), targets: ['g'], familiar: true }, [15, 4, 4], wl);
    expect(ev(r, 'spell.cast')).toMatchObject({ via: famId });
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'g', total: 8 });
    expect(t.c(famId).turn.reactionUsed).toBe(true);
    /* Its reaction is spent: no strike this round. */
    expect(t.refuse({ type: 'familiar.strike', creatureId: 'wl', targetId: 'g' }, wl)).toBeTruthy();
    t.do({ type: 'turn.end', creatureId: 'wl' }, [], wl);
    t.do({ type: 'turn.end', creatureId: famId }, [], wl);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const s = t.do({ type: 'familiar.strike', creatureId: 'wl', targetId: 'g' }, [18], wl);
    expect(ev(s, 'familiar.struck')).toMatchObject({ creatureId: 'wl', familiarId: famId, targetId: 'g' });
    expect(t.c('wl').turn).toMatchObject({ actionUsed: true, attacksMade: 1 });
    replays(t);
  });
});

describe('invocations', () => {
  const blaster = (more: CreatureTraits) => ({ spellcasting: { ...PACT, spells: [S('eldritch-blast')] }, ...traits(more) });

  it('Repelling Blast: each beam that hits pushes the creature 10 ft away', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 2, blaster({ repel: { spells: [S('eldritch-blast')], ft: 10 } }));
    t.monster(mob('goblin', 'g', 40), 4, 2);
    t.start([20, 1]);
    const r = t.do({ type: 'cast', casterId: 'wl', spellId: S('eldritch-blast'), targets: ['g'] }, [15, 5], wl);
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g', ft: 10 });
    expect(t.c('g').pos).toEqual(sq(6, 2));
  });

  it('Eldritch Spear: the beam reaches 300 ft', () => {
    const rows = ['#'.repeat(34), `#${'.'.repeat(32)}#`, '#'.repeat(34)];
    const t = new Table({ rows });
    t.hero('wl', 1, 1, blaster({}));
    t.monster(mob('goblin', 'g', 40), 30, 1);
    t.start([20, 1]);
    expect(t.refuse({ type: 'cast', casterId: 'wl', spellId: S('eldritch-blast'), targets: ['g'] }, wl)).toBeTruthy();
    const far = new Table({ rows });
    far.hero('wl', 1, 1, blaster({ spellRange: { spells: [S('eldritch-blast')], ft: 300 } }));
    far.monster(mob('goblin', 'g', 40), 30, 1);
    far.start([20, 1]);
    expect(ev(far.do({ type: 'cast', casterId: 'wl', spellId: S('eldritch-blast'), targets: ['g'] }, [15, 5], wl), 'spell.cast')).toBeTruthy();
  });

  it("Dark One's Own Luck: a d10 turns a failed save round, a use each", () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('wl', 2, 1, traits({ ownLuck: { featureId: 'dark-ones-own-luck', name: "Dark One's Own Luck", die: 'd10', uses: 1 } }));
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: S('burning-hands'), slot: 1, toward: sq(5, 1) }, [2, 2, 2, 10, 5], player('wiz'));
    expect(ev(r, 'save.rolled')).toMatchObject({ targetId: 'wl', success: true, luck: { name: "Dark One's Own Luck", roll: 5 } });
    expect(ev(r, 'uses.spent')).toMatchObject({ featureId: 'dark-ones-own-luck', used: 1 });
    replays(t);
  });

  it('One with Shadows: in dim light or darkness, invisible until it moves', () => {
    const t = new Table({ rows: HALL });
    t.hero('wl', 1, 1, traits({ shadowMerge: true }));
    expect(t.refuse({ type: 'shadows.merge', creatureId: 'wl' }, wl)).toBe('invalid');
    t.do({ type: 'scene.light', level: 'dark' });
    t.do({ type: 'shadows.merge', creatureId: 'wl' }, [], wl);
    expect(t.c('wl').conditions).toContain('invisible');
    t.do({ type: 'move', creatureId: 'wl', path: [sq(2, 1)] }, [], wl);
    expect(t.c('wl').conditions).not.toContain('invisible');
    replays(t);
  });
});
