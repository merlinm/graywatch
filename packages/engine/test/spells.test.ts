import { describe, expect, it } from 'vitest';
import {
  findPath,
  rollBy,
  DEFAULT_CAMPAIGN_ROLLS,
  canReact,
  saveContext,
  applyCharacter,
  boardOf,
  linkedCharacterIds,
  monster,
  monsterInit,
  replayScene,
  attackContext,
  decideScene,
  movementBudget,
  isArea,
  spell,
  spellArea,
  spellEntry,
  SPELL_LIST,
  SPELLS,
  type SceneIntent,
  type Spellcasting,
  type CharacterEvent,
  type SceneLogEvent,
} from '../src';
import { CLERIC, ev, GM, player, sq, Table, WIZARD } from './helpers';

const wiz = player('wiz');
const cleric = player('cleric');
const ana = player('ana');
const mob = (kind: string, id: string, hp?: number) => monsterInit(monster(kind)!, { id, ...(hp !== undefined ? { hp } : {}) });

/** Every stream replays from its own events to exactly what the table holds. */
function replays(t: Table) {
  const sceneEvents = t.log.filter((r) => r.stream === 'scene').map((r) => r.event as SceneLogEvent);
  expect(replayScene(t.w.scene.id, sceneEvents)).toEqual(t.w.scene);
  for (const id of Object.keys(t.initial)) {
    const evs = t.log.filter((r) => r.stream === 'character' && r.id === id).map((r) => r.event as CharacterEvent);
    expect(evs.reduce((s, e) => applyCharacter(s, e), t.initial[id]!)).toEqual(t.w.characters[id]);
  }
}

describe('spell content', () => {
  it('every spell is well formed', () => {
    /* The SRD's 268, then Graywatch's own 27 (granted by its subclasses and patrons, or on class lists of their own choosing). */
    expect(SPELL_LIST.length).toBe(295);
    expect(SPELLS.map((s) => s.name)).toEqual(expect.arrayContaining(['Fire Bolt', 'Magic Missile', 'Cure Wounds', 'Bless', 'Hold Person', 'Fireball']));
    expect(SPELLS).toHaveLength(113);
    for (const s of SPELL_LIST) {
      expect(s.id).toMatch(/^(srd51|original):spell:[a-z-]+$/);
      if (s.id.startsWith('srd51:')) expect(s.classes.length).toBeGreaterThan(0);
      /* Graywatch's own: granted by subclasses, or (Shimmery Barbs, Eldritch Curse) on class lists of their own choosing. */ else
        expect(s.classes.length === 0 || ['original:spell:shimmery-barbs', 'original:spell:eldritch-curse'].includes(s.id)).toBe(true);
      expect(s.level).toBeLessThanOrEqual(6);
    }
    for (const s of SPELLS) {
      expect(s.steps.length).toBeGreaterThan(0);
      if (s.concentration) expect(s.durationRounds).not.toBeNull();
    }
    expect(spell('fireball')!.level).toBe(3);
    expect(spell('wish')).toBeUndefined();
    expect(spellEntry('raise-dead')).toMatchObject({ level: 5, classes: ['bard', 'cleric', 'paladin'] });
    expect(spell('raise-dead')).toBeUndefined();
  });

  it('every spell the engine plays can be cast on the map, at its own level and higher', () => {
    /* Dice that never run out: 1, 2, 3, ... wrapped to each die. */
    let n = 0;
    const rng = { int: (sides: number) => (n++ % sides) + 1 };
    for (const s of SPELLS) {
      /* Discharge wants a staff with Charge in it (Channel Weaver, traits.test.ts). */
      if (s.id === 'original:spell:weave-discharge') continue;
      for (const slot of s.level === 0 ? [0] : [s.level, 6]) {
        const t = new Table();
        const all: Spellcasting = { ...WIZARD, casterLevel: 12, spells: SPELL_LIST.map((x) => x.id), slots: [0, 4, 3, 3, 3, 2, 1, 0, 0, 0] };
        t.hero('wiz', 1, 1, { spellcasting: all });
        t.hero('bo', 1, 2);
        t.monster(mob('goblin', 'g'), 2, 1);
        /* A spell that takes minutes is cast outside combat. */
        if (s.castingTime !== 'longer') t.start([15, 5, 10]);
        const base = {
          type: 'cast' as const,
          casterId: 'wiz',
          spellId: s.id,
          ...(slot ? { slot } : {}),
          ...(s.variants ? { variant: s.variants[0]!.id } : {}),
        };
        const tries: SceneIntent[] =
          isArea(s.target) || s.target.kind === 'point' || s.target.kind === 'self'
            ? [
                { ...base, point: sq(2, 1), toward: sq(2, 1) },
                { ...base, point: sq(3, 1), toward: sq(3, 1) },
              ]
            : [
                { ...base, targets: s.target.kind === 'darts' ? Array(s.target.count + (slot - s.level) * s.target.perSlot).fill('g') : ['g'] },
                { ...base, targets: ['bo'] },
              ];
        const ok = tries.map((i) => decideScene(t.w, i, { actor: wiz, rng, now: t.now })).find((r) => r.ok);
        expect(ok, `${s.name} at slot ${slot}`).toBeDefined();
      }
    }
  });
});

describe('casting', () => {
  it('Fire Bolt is a ranged spell attack that uses the action, scales with caster level, and spends no slot', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 10]);
    /* d20 14 (+5 = 19 vs AC 15), then 2d10 at caster level 5. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [14, 6, 7], wiz);
    expect(t.types(r)).toEqual(['spell.cast', 'attack.rolled', 'damage.dealt', 'creature.downed', 'death.outcome']);
    expect(ev(r, 'attack.rolled')).toMatchObject({ attackerId: 'wiz', spellId: 'srd51:spell:fire-bolt', total: 19, outcome: 'hit' });
    expect(ev(r, 'damage.dealt').parts[0]).toMatchObject({ dice: '2d10', rolls: [6, 7], type: 'fire', applied: 13 });
    expect(t.c('wiz').turn).toMatchObject({ actionUsed: true, attacksMade: 0 });
    expect(t.c('wiz').slotsUsed).toEqual(Array(10).fill(0));
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, wiz)).toBe('no_action');
    replays(t);
  });

  it('Chaos Channeler: spell attacks are critical hits on 18 or more, and a natural 1 hurts the caster by the spell level', () => {
    const t = new Table();
    const spells = { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:scorching-ray'] };
    t.hero('wiz', 1, 1, { spellcasting: spells, sheet: { traits: { chaosChanneler: true } } });
    t.monster(mob('goblin', 'g', 100), 6, 1);
    t.start([15, 10]);
    /* A natural 18: a critical hit, the 2d10 doubled. */
    let r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [18, 1, 1, 1, 1], wiz);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'crit' });
    expect(ev(r, 'damage.dealt').total).toBe(4);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A natural 1 on a cantrip: 1d4 force to the caster. */
    const hp = t.c('wiz').hp;
    r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [1, 3], wiz);
    expect(ev(r, 'attack.rolled')).toMatchObject({ outcome: 'miss', backfire: true });
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'wiz', total: 3 });
    expect(t.c('wiz').hp).toBe(hp - 3);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A 2nd-level spell: 2d4, for each ray that rolls a 1. */
    r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'scorching-ray', slot: 2, targets: ['g', 'g', 'g'] }, [1, 2, 2, 5, 5], wiz);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'wiz', total: 4 });
    expect(t.c('wiz').hp).toBe(hp - 7);
    replays(t);
  });

  it('refuses spells the caster does not know, and targets out of range or behind walls', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('bo', 1, 4);
    t.monster(mob('goblin', 'g'), 6, 1);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'bless', targets: ['bo'] }, wiz)).toBe('unknown_spell');
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'nope', targets: ['bo'] }, wiz)).toBe('unknown_spell');
    expect(t.refuse({ type: 'cast', casterId: 'bo', spellId: 'fire-bolt', targets: ['g'] }, wiz)).toBe('forbidden');
    t.start([15, 1, 10]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['wiz'] }, wiz)).toBe('invalid');
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g', 'bo'] }, wiz)).toBe('invalid');

    const walled = new Table({ rows: ['##########', '#...#....#', '#...#....#', '##########'] });
    walled.hero('wiz', 1, 1, { spellcasting: WIZARD });
    walled.monster(mob('goblin', 'g'), 6, 1);
    walled.start([15, 10]);
    expect(walled.refuse({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, wiz)).toBe('blocked');
  });

  it('a harmful spell can be cast outside combat, and costs no action there', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g'), 6, 1);
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [18, 1, 1], wiz);
    expect(t.types(r)).toContain('damage.dealt');
    expect(t.c('wiz').turn.actionUsed).toBe(false);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-bolt', targets: ['g'] }, [18, 1, 1], wiz);
  });

  it('Magic Missile: a target per dart, always hits; more darts from a higher slot; slots run out', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD, slotsUsed: [0, 3, 2, 0, 0, 0, 0, 0, 0, 0] });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.monster(mob('wolf', 'w'), 6, 3);
    t.start([15, 10, 9]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: ['g', 'w'] }, wiz)).toBe('invalid');
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', slot: 2, targets: ['g', 'g', 'w'] }, wiz)).toBe('invalid');
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: ['w', 'g', 'w'] }, [1, 2, 3], wiz);
    expect(t.types(r)).toEqual(['spell.cast', 'slot.used', 'damage.dealt', 'damage.dealt', 'damage.dealt']);
    expect(
      r.filter((e) => e.event.type === 'damage.dealt').map((e) => [(e.event as { targetId: string }).targetId, (e.event as { total: number }).total]),
    ).toEqual([
      ['w', 2],
      ['g', 3],
      ['w', 4],
    ]);
    expect(t.c('wiz').slotsUsed[1]).toBe(4);
    expect(t.w.characters.wiz!.live!.slotsUsed[1]).toBe(4); /* on the character, not the scene */
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'w' });
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: ['g', 'g', 'g'] }, wiz)).toBe('no_slot');
    /* The goblin has 4 HP left: two darts kill it, and the other three are wasted (no dice rolled for them). */
    const up = t.do({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', slot: 3, targets: ['g', 'g', 'g', 'g', 'g'] }, [1, 1], wiz);
    expect(up.filter((e) => e.event.type === 'damage.dealt')).toHaveLength(2);
    replays(t);
  });

  it('Burning Hands: a 15 ft cone from the caster; damage rolled once, each creature saves for half', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g1'), 2, 1);
    t.monster(mob('goblin', 'g2'), 4, 1);
    t.monster(mob('goblin', 'g3'), 6, 1); /* beyond 15 ft */
    t.monster(mob('goblin', 'g4'), 2, 3); /* 27° off the axis: outside a cone as wide as it is long */
    t.start([15, 1, 1, 1, 1]);
    /* 3d6 = 12, then Dex saves (+2 vs DC 13): g1 rolls 5 (fails), g2 rolls 15 (saves). */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) }, [4, 4, 4, 5, 15], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['g1', 'g2'], slot: 1, toward: sq(8, 1) });
    expect(t.c('g1').hp).toBe(0);
    expect(t.c('g2').hp).toBe(1);
    expect(t.c('g3').hp).toBe(7);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'burning-hands' }, wiz)).toBe('no_action');
  });

  it('Thunderwave: a 15 ft cube out of the caster; those who fail take it all and are pushed 10 ft away, as far as the way is clear', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:thunderwave'] } });
    t.monster(mob('goblin', 'g1'), 2, 1);
    t.monster(mob('goblin', 'g2'), 4, 1);
    t.monster(mob('goblin', 'g3'), 2, 4); /* south of the cube's band */
    t.start([15, 1, 1, 1]);
    /* 2d8 = 2, then Con saves (+0 vs DC 13): g1 rolls 5 (fails), g2 rolls 15 (saves). */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'thunderwave', toward: sq(8, 1) }, [1, 1, 5, 15], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['g1', 'g2'], toward: sq(8, 1) });
    expect([t.c('g1').hp, t.c('g2').hp, t.c('g3').hp]).toEqual([5, 6, 7]);
    /* g1 goes east until g2 is in the way (their bases may overlap by a foot); g2 saved and stays. */
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g1', from: sq(2, 1), to: { x: 18, y: 7 }, ft: 6, stoppedBy: 'Goblin #2' });
    expect(t.c('g2').pos).toEqual(sq(4, 1));
    expect(r.filter((x) => x.event.type === 'pushed')).toHaveLength(1);
  });

  it('Thunderwave aimed along a column pushes up to a wall, and a cube aimed on the diagonal turns to face that way', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:thunderwave'] } });
    t.monster(mob('goblin', 'g'), 1, 3);
    t.start([15, 1]);
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'thunderwave', toward: sq(1, 4) }, [1, 1, 5], wiz);
    /* 10 ft south would put its base into the room's south wall: it stops 6 ft on. */
    expect(ev(r, 'pushed')).toMatchObject({ creatureId: 'g', from: sq(1, 3), to: { x: 7, y: 23 }, ft: 6, stoppedBy: 'wall' });
    /* South-east: the cube turns to face that way, its near face against the caster's base. */
    const b = boardOf(t.w);
    const s = spell('thunderwave')!;
    const caster = b.creatures.wiz!;
    const cells = spellArea(b, s, caster, null, { x: caster.pos.x + 10, y: caster.pos.y + 10 }).cells;
    const w = b.map.width;
    const has = (dx: number, dy: number) => cells.has((caster.pos.y + dy) * w + caster.pos.x + dx);
    expect(has(7, 7)).toBe(true);
    /* Its near corners reach round the caster's sides: 5 ft due east and due south. */
    expect(has(5, 0)).toBe(true);
    expect(has(0, 5)).toBe(true);
    /* Past its near face (inside the caster's own square) is not in it. */
    expect(has(1, 1)).toBe(false);
  });

  it('Cure Wounds heals by touch, adds the caster modifier, works outside combat, and does nothing to undead', () => {
    const t = new Table();
    t.hero('ana', 2, 1, { hp: 5 });
    t.monster(mob('acolyte', 'priest'), 3, 1, { side: 'party' });
    t.monster(mob('skeleton', 'bones'), 3, 2, { side: 'party' });
    /* Acolyte: Wis 14 (+2). 1d8 = 6. */
    const r = t.do({ type: 'cast', casterId: 'priest', spellId: 'cure-wounds', targets: ['ana'] }, [6]);
    expect(t.types(r)).toEqual(['spell.cast', 'slot.used', 'hp.healed']);
    expect(ev(r, 'hp.healed')).toMatchObject({ amount: 8, hpBefore: 5, hpAfter: 13, roll: { dice: '1d8', rolls: [6], bonus: 2 } });
    expect(t.c('priest').slotsUsed[1]).toBe(1);
    expect(t.types(t.do({ type: 'cast', casterId: 'priest', spellId: 'cure-wounds', targets: ['bones'] }))).toEqual(['spell.cast', 'slot.used']);
    expect(t.refuse({ type: 'cast', casterId: 'priest', spellId: 'cure-wounds', targets: ['ana'], slot: 2 })).toBe('no_slot');
    t.w.scene.tokens.ana!.pos = sq(6, 4);
    expect(t.refuse({ type: 'cast', casterId: 'priest', spellId: 'cure-wounds', targets: ['ana'] })).toBe('out_of_range');
  });
});

describe('areas on the 1 ft grid', () => {
  it('a cube turns to any angle; a creature is caught if any 1 ft square of its base is in it', () => {
    const t = new Table({ rows: ['##########', '#........#', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'] });
    t.hero('wiz', 2, 2, { spellcasting: { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:thunderwave'] } });
    /* Aimed 2:1 (about 27 degrees south of east), from (12, 12). */
    t.do({ type: 'token.place', monster: mob('goblin', 'clip'), pos: { x: 14, y: 23 } });
    t.do({ type: 'token.place', monster: mob('goblin', 'miss'), pos: { x: 26, y: 7 } });
    const b = boardOf(t.w);
    const caster = b.creatures.wiz!;
    const area = spellArea(b, spell('thunderwave')!, caster, null, { x: caster.pos.x + 20, y: caster.pos.y + 10 });
    const w = b.map.width;
    const has = (x: number, y: number) => area.cells.has(y * w + x);
    /* Its far corner, and a square just past its side. */
    expect(has(24, 26)).toBe(true);
    expect(has(17, 24)).toBe(false);
    /* 'clip' has its centre outside, but the edge of its base inside: caught. 'miss' stands just past the other side. */
    expect(area.creatures).toEqual(['clip']);
  });

  const ROWS = ['##########', '#....#...#', '#........#', '#........#', '##########'];

  it('walls stop a plain sphere, but a spreading one flows around the corner', () => {
    const t = new Table({ rows: ROWS });
    t.hero('wiz', 1, 3, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'near'), 2, 1);
    t.monster(mob('goblin', 'behind'), 6, 1); /* the wall stub at column 5 hides it from the point */
    t.monster(mob('goblin', 'far'), 8, 3);
    const c = t.c('wiz');
    const point = sq(3, 1);
    expect(spellArea(t.board, spell('sleep')!, c, point).creatures).toEqual(['wiz', 'near']); /* a sphere can catch its own caster */
    expect(spellArea(t.board, spell('fireball')!, c, point).creatures).toEqual(['wiz', 'near', 'behind']);
    expect(() => spellArea(t.board, spell('fireball')!, c, { x: 2, y: 2 })).toThrow(/solid/); /* a point inside the wall */
    expect(() => spellArea(t.board, spell('sleep')!, c, { x: 500, y: 5 })).toThrow(/off the map/);
  });

  it('a sphere catches a creature if any part of its base is inside; range is measured from the caster', () => {
    const t = new Table({ rows: ['#'.repeat(42), ...Array(8).fill('#' + '.'.repeat(40) + '#'), '#'.repeat(42)] });
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('ogre', 'ogre'), 9, 4); /* Large: 10 ft base, centre (47, 22) */
    const c = t.c('wiz');
    /* Point 24 ft from the ogre's centre: outside 20 ft, but its 5 ft radius reaches in. */
    expect(spellArea(t.board, spell('sleep')!, c, { x: 47, y: 46 - 24 }).creatures).toContain('ogre');
    expect(spellArea(t.board, spell('sleep')!, c, { x: 77, y: 22 }).creatures).not.toContain('ogre'); /* 30 ft away */
    expect(() => spellArea(t.board, spell('sleep')!, c, { x: 7 + 95, y: 7 })).toThrow(/range/); /* Sleep: 90 ft */
  });
});

describe('saving throws: rolled by the server, or by the player', () => {
  it("with saveRolls 'player', a fireball waits for each player's roll; damage was rolled once at the cast", () => {
    const t = new Table({ settings: { saveRolls: 'player', reactionTimeoutSec: 30 } });
    t.hero('ana', 1, 1);
    t.hero('bo', 2, 3);
    t.monster(mob('mage', 'mage'), 8, 1);
    t.start([1, 1, 20]);
    expect(t.current).toBe('mage');
    const r = t.do({ type: 'cast', casterId: 'mage', spellId: 'fireball', point: sq(2, 2) }, [3, 3, 3, 3, 3, 3, 3, 3]);
    expect(t.types(r)).toEqual(['spell.cast', 'slot.used', 'save.prompted', 'save.prompted']);
    expect(t.w.scene.prompts.map((p) => [p.creatureId, p.ability, p.dc, p.deadline])).toEqual([
      ['ana', 'dex', 14, 1_030_000],
      ['bo', 'dex', 14, 1_030_000],
    ]);
    expect(t.w.scene.prompts[0]!.then).toMatchObject({ op: 'spell', half: true, damage: [{ dice: '8d6', raw: 24 }] });
    expect(t.refuse({ type: 'turn.end', creatureId: 'mage' })).toBe('save_pending');

    /* Ana rolls (the server rolls the die when she presses the button): 18 + 1 saves, half damage. */
    const id = t.w.scene.prompts[0]!.id;
    expect(t.refuse({ type: 'save.roll', promptId: id }, player('bo'))).toBe('forbidden');
    const a = t.do({ type: 'save.roll', promptId: id }, [18], ana);
    expect(t.types(a)).toEqual(['save.closed', 'save.rolled', 'damage.dealt']);
    expect(ev(a, 'save.rolled')).toMatchObject({ targetId: 'ana', success: true, by: 'player', label: 'Fireball' });
    expect(t.c('ana').hp).toBe(8);

    /* Bo never answers: after the timeout anyone may close it and the server rolls. */
    const bo = t.w.scene.prompts[0]!.id;
    expect(t.refuse({ type: 'save.expire', promptId: bo }, ana)).toBe('invalid');
    t.now += 30_000;
    const b = t.do({ type: 'save.expire', promptId: bo }, [2], ana);
    expect(ev(b, 'save.rolled')).toMatchObject({ targetId: 'bo', success: false, by: 'timeout' });
    expect(t.c('bo')).toMatchObject({ hp: 0, conditions: ['unconscious', 'prone'] });
    t.do({ type: 'turn.end', creatureId: 'mage' });
    replays(t);
  });

  it("with saveRolls 'entered', the player types in the d20 they rolled; monsters still save at once", () => {
    /* A wolf's bite: Strength save or knocked prone. */
    const fb = new Table({ settings: { saveRolls: 'entered' } });
    fb.hero('ana', 2, 1);
    fb.monster(mob('wolf', 'w'), 3, 1);
    fb.start([1, 20]);
    const bite = fb.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    expect(fb.types(bite)).toEqual(['attack.rolled', 'damage.dealt', 'save.prompted']);
    const id = fb.w.scene.prompts[0]!.id;
    expect(fb.refuse({ type: 'save.roll', promptId: id, natural: [21] }, ana)).toBe('invalid');
    const s = fb.do({ type: 'save.roll', promptId: id, natural: [4] }, [], ana);
    expect(ev(s, 'save.rolled')).toMatchObject({ roll: { rolls: [4], natural: 4 }, success: false, by: 'entered' });
    expect(fb.c('ana').conditions).toEqual(['prone']);

    /* Monster saves are never prompted: Ana's cleric friend holds the wolf... it's a beast, so Sacred Flame instead. */
    fb.do({ type: 'turn.end', creatureId: 'w' });
    const t = new Table({ settings: { saveRolls: 'entered' } });
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.monster(mob('goblin', 'g'), 4, 1);
    t.start([15, 1]);
    const flame = t.do({ type: 'cast', casterId: 'cleric', spellId: 'sacred-flame', targets: ['g'] }, [5, 3], cleric);
    expect(t.types(flame)).toEqual(['spell.cast', 'save.rolled', 'damage.dealt']);
    expect(ev(flame, 'save.rolled')).toMatchObject({ by: 'server', success: false });
  });

  it('with typed dice off, entered dice are refused', () => {
    const t = new Table({ settings: { saveRolls: 'player', manualOff: true } });
    t.hero('ana', 2, 1);
    t.monster(mob('wolf', 'w'), 3, 1);
    t.start([1, 20]);
    t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    expect(t.refuse({ type: 'save.roll', promptId: t.w.scene.prompts[0]!.id, natural: [20] }, ana)).toBe('invalid');
  });
});

describe('roll settings: the campaign decides, or leaves it to each player', () => {
  it('works out who rolls from the campaign, the player and the manual switch', () => {
    const all = (v: 'engine' | 'player' | 'choice') => ({ saves: v, attacks: v, initiative: v, checks: v, spellDamage: v });
    const prefs = { saves: 'manual', attacks: 'engine', initiative: 'player', checks: 'engine', spellDamage: 'engine' } as const;
    const base = { reactionTimeoutSec: null, monsterReactions: 'ask' as const, players: { me: prefs } };
    /* Player's choice: as the player says; the defaults for anyone who has not said. */
    expect(rollBy({ ...base, rolls: all('choice') }, 'me', 'saves')).toBe('player');
    expect(rollBy({ ...base, rolls: all('choice') }, 'me', 'initiative')).toBe('player');
    expect(rollBy({ ...base, rolls: all('choice') }, 'other', 'saves')).toBe('player');
    expect(rollBy({ ...base, rolls: all('choice') }, 'other', 'attacks')).toBe('engine');
    /* The campaign's engine wins; its player has them roll, even one who would leave it to the server. */
    expect(rollBy({ ...base, rolls: all('engine') }, 'me', 'saves')).toBe('engine');
    expect(rollBy({ ...base, rolls: all('player') }, 'me', 'attacks')).toBe('player');
    expect(rollBy({ ...base, rolls: all('player') }, 'me', 'saves')).toBe('player');
    /* No manual dice in this campaign: the Roll button instead. */
    expect(rollBy({ ...base, rolls: all('choice'), manualRolls: false }, 'me', 'saves')).toBe('player');
    /* Creatures the GM runs roll on the server. */
    expect(rollBy({ ...base, rolls: all('player') }, null, 'saves')).toBe('engine');
    /* The GM's switches take a choice away, and give it back. */
    expect(rollBy({ ...base, rolls: all('player'), playerRollsOff: true }, 'me', 'saves')).toBe('engine');
    expect(rollBy({ ...base, rolls: all('choice'), manualOff: true }, 'me', 'saves')).toBe('player');
    expect(rollBy({ ...base, rolls: all('choice'), manualOff: false }, 'me', 'saves')).toBe('player');
    /* The player's own choice in play sets every kind, as far as the campaign and the GM allow. */
    const as = (by: 'engine' | 'player' | 'manual') => ({ ...base, rolls: all('choice'), rollAs: { me: by } });
    expect(rollBy(as('manual'), 'me', 'attacks')).toBe('player');
    expect(rollBy(as('player'), 'me', 'saves')).toBe('player');
    expect(rollBy(as('player'), 'me', 'attacks')).toBe('player');
    expect(rollBy(as('engine'), 'me', 'saves')).toBe('engine');
    /* Manual dice taken away since: back to the account's choices. */
    expect(rollBy({ ...as('manual'), manualOff: true }, 'me', 'attacks')).toBe('engine');
    expect(rollBy({ ...as('manual'), rolls: { ...all('choice'), attacks: 'engine' } }, 'me', 'attacks')).toBe('engine');
    /* Where the campaign has them roll, the server is no choice: the Roll button. */
    expect(rollBy({ ...base, rolls: all('player'), rollAs: { me: 'engine' } }, 'me', 'saves')).toBe('player');
    /* The cap scenes kept before is no longer read. */
    expect(rollBy({ ...base, rolls: all('choice'), rollIn: { me: 'engine' } }, 'me', 'saves')).toBe('player');
    /* The switch scenes kept before: typed dice or the Roll button; the server's stay the server's. */
    expect(rollBy({ ...base, rolls: all('choice'), manualIn: { me: true } }, 'me', 'initiative')).toBe('player');
    expect(rollBy({ ...base, rolls: all('choice'), manualIn: { me: true } }, 'me', 'attacks')).toBe('engine');
    expect(rollBy({ ...base, rolls: all('choice'), manualIn: { me: false } }, 'me', 'saves')).toBe('player');
    /* Scenes from before: saveRolls stands in for the campaign's say on saves. */
    expect(rollBy({ ...base, players: {}, saveRolls: 'auto' }, 'me', 'saves')).toBe('engine');
    expect(rollBy({ ...base, players: {}, saveRolls: 'entered' }, 'me', 'saves')).toBe('player');
  });

  it("follows the GM's settings and each player's own, set on the scene", () => {
    const t = new Table();
    t.hero('ana', 2, 1);
    t.monster(mob('wolf', 'w'), 3, 1);
    t.do({ type: 'scene.rolls', rolls: { ...DEFAULT_CAMPAIGN_ROLLS }, manual: true });
    expect(t.refuse({ type: 'scene.rolls', rolls: { ...DEFAULT_CAMPAIGN_ROLLS }, manual: true }, ana)).toBe('forbidden');
    expect(t.refuse({ type: 'rolls.mine', rolls: { saves: 'manual' } as never })).toBe('forbidden');
    expect(t.refuse({ type: 'rolls.mine', rolls: { saves: 'dice' } as never }, ana)).toBe('invalid');
    t.do({ type: 'rolls.mine', rolls: { saves: 'manual', attacks: 'engine', initiative: 'engine', checks: 'engine', spellDamage: 'engine' } }, [], ana);
    t.start([1, 20]);
    t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    const id = t.w.scene.prompts[0]!.id;
    t.do({ type: 'save.roll', promptId: id, natural: [18] }, [], ana);

    /* The GM switches entered dice off in play: Ana's next save is the game's dice only. */
    t.do({ type: 'scene.rollsOff', player: false, manual: true });
    t.do({ type: 'turn.end', creatureId: 'w' });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2]);
    const next = t.w.scene.prompts[0]!.id;
    expect(t.refuse({ type: 'save.roll', promptId: next, natural: [18] }, ana)).toBe('invalid');
    t.do({ type: 'save.roll', promptId: next }, [12], ana);

    /* Switches in play: the player's own, and the GM's over everyone. */
    expect(t.refuse({ type: 'rolls.as', by: 'manual' }, ana)).toBe('invalid'); /* manual dice are off */
    expect(t.refuse({ type: 'scene.rollsOff', player: false, manual: true }, ana)).toBe('forbidden');
    t.do({ type: 'scene.rollsOff', player: false, manual: false });
    t.do({ type: 'rolls.as', by: 'engine' }, [], ana);
    expect(t.w.scene.settings.rollAs).toEqual({ [ana.userId]: 'engine' });
    /* With the rules engine off, Engine is Prompt for now, and not to be picked; back on, it stands again. */
    t.do({ type: 'scene.engine', on: false });
    expect(rollBy(t.w.scene.settings, ana.userId, 'saves', t.w.scene.engine === false)).toBe('player');
    t.do({ type: 'rolls.as', by: null }, [], ana);
    expect(t.refuse({ type: 'rolls.as', by: 'engine' }, ana)).toBe('invalid');
    t.do({ type: 'rolls.as', by: 'player' }, [], ana);
    t.do({ type: 'rolls.as', by: null }, [], ana);
    t.do({ type: 'scene.engine', on: true });
    t.do({ type: 'rolls.as', by: 'engine' }, [], ana);
    expect(rollBy(t.w.scene.settings, ana.userId, 'saves')).toBe('engine');
    t.do({ type: 'rolls.as', by: null }, [], ana);
    t.do({ type: 'scene.rollsOff', player: true, manual: false });
    expect(t.refuse({ type: 'rolls.as', by: 'player' }, ana)).toBe('invalid'); /* the GM has the server rolling */
    t.do({ type: 'scene.rollsOff', player: false, manual: false });
    t.do({ type: 'scene.rollsOff', player: true, manual: false });
    t.do({ type: 'turn.end', creatureId: 'w' });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    const off = t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 1, 1, 20]);
    expect(t.types(off)).toEqual(['attack.rolled', 'damage.dealt', 'save.rolled']);
    t.do({ type: 'scene.rollsOff', player: false, manual: false });

    /* The campaign rolls saves on the server: no prompt at all. */
    t.do({ type: 'scene.rolls', rolls: { ...DEFAULT_CAMPAIGN_ROLLS, saves: 'engine' }, manual: true });
    t.do({ type: 'turn.end', creatureId: 'w' });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 20 } });
    const bite = t.do({ type: 'attack', attackerId: 'w', targetId: 'ana', attackId: 'bite' }, [15, 2, 2, 10]);
    expect(t.types(bite)).toEqual(['attack.rolled', 'damage.dealt', 'save.rolled']);
    replays(t);
  });
});

describe('initiative rolled by players', () => {
  const rolls = (initiative: 'engine' | 'player' | 'manual') =>
    ({ saves: 'player', attacks: 'engine', initiative, checks: 'engine', spellDamage: 'engine' }) as const;
  const bob = player('bob');

  it('waits for the players who roll their own; nobody acts meanwhile; the fight starts with the last roll', () => {
    const t = new Table({ settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls('manual'), [bob.userId]: rolls('player') } } });
    t.hero('ana', 2, 1);
    t.hero('bob', 2, 2);
    t.monster(mob('wolf', 'w'), 5, 1);
    /* Only the wolf rolls now (d20, tiebreak). */
    t.now = 1000;
    const start = t.do({ type: 'combat.start' }, [9, 500]);
    expect(t.types(start)).toEqual(['initiative.prompted']);
    expect(t.w.scene.mode).toBe('free');
    expect(t.w.scene.initiative).toMatchObject({ waiting: ['ana', 'bob'], deadline: 31_000 });
    expect(t.refuse({ type: 'move', creatureId: 'ana', path: [sq(3, 1)] }, ana)).toBe('initiative_pending');
    expect(t.refuse({ type: 'initiative.roll', creatureId: 'ana', natural: [17] }, bob)).toBe('forbidden');
    expect(t.refuse({ type: 'initiative.expire' }, ana)).toBe('invalid'); /* not timed out */
    const a = t.do({ type: 'initiative.roll', creatureId: 'ana', natural: [17] }, [700], ana);
    expect(ev(a, 'initiative.rolled')).toMatchObject({ roll: { creatureId: 'ana', roll: { natural: 17 } }, by: 'entered' });
    const b = t.do({ type: 'initiative.roll', creatureId: 'bob' }, [4, 100], bob);
    expect(t.types(b)).toContain('combat.started');
    expect(t.w.scene.mode).toBe('combat');
    expect(t.w.scene.initiative).toBeNull();
    expect(t.w.scene.combat!.order[0]).toBe('ana');
    replays(t);
  });

  it('the GM, or anyone once it times out, has the server roll the rest', () => {
    const t = new Table({ settings: { reactionTimeoutSec: 30, players: { [ana.userId]: rolls('player') } } });
    t.hero('ana', 2, 1);
    t.monster(mob('wolf', 'w'), 5, 1);
    t.now = 1000;
    t.do({ type: 'combat.start' }, [9, 500]);
    t.now = 40_000;
    const late = t.do({ type: 'initiative.expire' }, [12, 300], ana);
    expect(ev(late, 'initiative.rolled')).toMatchObject({ by: 'timeout' });
    expect(t.w.scene.mode).toBe('combat');

    /* With the engine rolling initiative for everyone, the fight starts at once. */
    const e = new Table({
      settings: {
        players: { [ana.userId]: rolls('player') },
        rolls: { saves: 'choice', attacks: 'choice', initiative: 'engine', checks: 'choice', spellDamage: 'choice' },
      },
    });
    e.hero('ana', 2, 1);
    e.monster(mob('wolf', 'w'), 5, 1);
    expect(e.types(e.start([10, 9]))).toContain('combat.started');
  });
});

describe('spell damage rolled by players', () => {
  const rolls = (spellDamage: 'engine' | 'player' | 'manual') =>
    ({ saves: 'player', attacks: 'engine', initiative: 'engine', checks: 'engine', spellDamage }) as const;
  const table = (by: 'player' | 'manual') => {
    const t = new Table({ settings: { reactionTimeoutSec: 30, players: { [wiz.userId]: rolls(by) } } });
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g1'), 2, 1);
    t.monster(mob('goblin', 'g2'), 4, 1);
    t.start([15, 1, 1]);
    t.now = 1000;
    return t;
  };
  const hands = { type: 'cast', casterId: 'wiz', spellId: 'burning-hands', toward: sq(8, 1) } as const;

  it('typed: the damage before anything happens, then the cast and its saves go ahead with it', () => {
    const t = table('manual');
    const w = t.do(hands, [], wiz);
    expect(t.types(w)).toEqual(['cast.waiting']);
    expect(t.w.scene.castWait).toMatchObject({ name: 'Burning Hands', deadline: 31_000, parts: [{ dice: '3d6', count: 3, type: 'fire' }] });
    expect(t.c('wiz').slotsUsed[1]).toBe(0); /* nothing spent yet */
    expect(t.refuse({ type: 'turn.end', creatureId: 'wiz' }, wiz)).toBe('cast_pending');
    expect(t.refuse({ type: 'cast.roll', dice: [[4, 4]] }, wiz)).toBe('invalid');
    expect(t.refuse({ type: 'cast.roll', dice: [19] }, wiz)).toBe('invalid'); /* 3d6 is 3 to 18 */
    expect(t.refuse({ type: 'cast.roll', dice: [[4, 4, 7]] }, wiz)).toBe('invalid');
    /* 4+4+4 = 12, then the goblins' Dex saves: g1 5 (fails), g2 15 (saves). */
    const r = t.do({ type: 'cast.roll', dice: [[4, 4, 4]] }, [5, 15], wiz);
    expect(t.types(r).slice(0, 3)).toEqual(['cast.settled', 'spell.cast', 'slot.used']);
    expect(t.c('g1').hp).toBe(0);
    expect(t.c('g2').hp).toBe(1);
    expect(t.w.scene.castWait).toBeNull();
    replays(t);
  });

  it('Roll has the server roll it; Magic Missile asks a roll per dart; the spell may be held back', () => {
    const t = table('player');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: ['g1', 'g2', 'g1'] }, [], wiz);
    expect(t.w.scene.castWait!.parts.map((p) => [p.dice, p.targetId, p.bonus])).toEqual([
      ['1d4', 'g1', 1],
      ['1d4', 'g2', 1],
      ['1d4', 'g1', 1],
    ]);
    expect(t.types(t.do({ type: 'cast.cancel' }, [], wiz))).toEqual(['cast.settled']);
    t.do(hands, [], wiz);
    /* Or the total alone: 12 over three dice. */
    const total = t.do({ type: 'cast.roll', dice: [12] }, [20, 20], wiz);
    expect(t.types(total)).toContain('spell.cast');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g1' });
    t.do({ type: 'turn.end', creatureId: 'g2' });
    t.do(hands, [], wiz);
    expect(t.types(t.do({ type: 'cast.roll' }, [1, 1, 1, 20, 20], wiz))).toContain('spell.cast');
  });

  it('the GM, or anyone after the timeout, has the server cast it', () => {
    const t = table('player');
    t.do(hands, [], wiz);
    expect(t.refuse({ type: 'cast.expire' }, wiz)).toBe('invalid');
    t.now = 40_000;
    const r = t.do({ type: 'cast.expire' }, [1, 1, 1, 20, 20], wiz);
    expect(ev(r, 'cast.settled')).toMatchObject({ by: 'timeout' });
    expect(t.types(r)).toContain('spell.cast');
  });
});

describe('lasting effects', () => {
  it('Stubborn: advantage on the save to keep concentration', () => {
    const t = new Table();
    t.hero('cleric', 2, 1, { spellcasting: CLERIC, sheet: { traits: { saveAdvantage: [{ vs: 'concentration', source: 'Stubborn' }] } } });
    t.hero('ana', 2, 2);
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 10, 1]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['cleric', 'ana'] }, [], cleric);
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    /* Hit for 5: the Con save's d20s 3 and 18, the better kept, + Bless 1d4 (1): concentration held. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'cleric', attackId: 'scimitar' }, [15, 3, 3, 18, 1]);
    expect(ev(hit, 'save.rolled')).toMatchObject({ label: 'concentration on Bless', roll: { mode: 'advantage', natural: 18 }, success: true });
    expect(t.types(hit)).not.toContain('concentration.ended');
    replays(t);
  });

  it('Bless adds 1d4 to attacks and saves, and needs concentration: damage can break it', () => {
    const t = new Table();
    t.hero('cleric', 2, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 2);
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 10, 1]);
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['cleric', 'ana'] }, [], cleric);
    expect(t.types(r)).toEqual([
      'spell.cast',
      'slot.used',
      'concentration.started',
      'effect.gained',
      'concentration.changed',
      'effect.gained',
      'concentration.changed',
    ]);
    /* Each target holds the effect on its own stream; the caster holds the concentration. */
    const fx = t.c('ana').effects[0]!;
    expect(fx).toMatchObject({ name: 'Bless', caster: { id: 'cleric', sceneId: null }, concentration: true, endsAt: 60, tickOn: 'cleric' });
    expect(t.c('cleric').effects.map((x) => x.id)).toEqual([fx.id]);
    expect(t.c('cleric').concentration).toMatchObject({
      effectId: fx.id,
      targets: [
        { id: 'cleric', sceneId: null },
        { id: 'ana', sceneId: null },
      ],
      endsAt: 60,
    });
    expect(r.every((x) => x.stream === 'scene' || x.id === (x.event as { targetId?: string }).targetId)).toBe(true);
    expect(t.c('ana').attackDice).toEqual([{ effectId: fx.id, dice: '1d4' }]);
    expect(t.c('cleric').concentratingOn).toBe(fx.id);
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);

    /* Ana's attack: d20 9 + 5 + 1d4 (2) = 16 vs AC 15. */
    const atk = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [9, 2, 1], ana);
    expect(ev(atk, 'attack.rolled')).toMatchObject({ total: 16, outcome: 'hit', bonusDice: [{ effectId: fx.id, dice: '1d4', rolls: [2], total: 2 }] });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);

    /* The goblin hits the cleric for 5: Con save DC 10, d20 3 + 4 + Bless 1d4 (1) = 8: concentration lost. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'cleric', attackId: 'scimitar' }, [15, 3, 3, 1]);
    expect(t.types(hit)).toEqual(['attack.rolled', 'damage.dealt', 'save.rolled', 'concentration.ended', 'effect.lost', 'effect.lost']);
    expect(ev(hit, 'save.rolled')).toMatchObject({ ability: 'con', dc: 10, total: 8, label: 'concentration on Bless' });
    expect(ev(hit, 'concentration.ended')).toMatchObject({ reason: 'cleric lost concentration' });
    expect(t.c('ana').attackDice).toEqual([]);
    expect(t.c('ana').effects).toEqual([]);
    replays(t);
  });

  it('Hold Person paralyses a humanoid that fails; it saves again at the end of each of its turns', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.monster(mob('goblin', 'g'), 3, 1);
    t.monster(mob('wolf', 'w'), 5, 1);
    t.start([15, 10, 1]);
    expect(t.refuse({ type: 'cast', casterId: 'cleric', spellId: 'hold-person', targets: ['w'] }, cleric)).toBe('invalid'); /* beasts aren't people */
    /* Goblin Wis save: d20 4 - 1 = 3 vs DC 13. */
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'hold-person', targets: ['g'] }, [4], cleric);
    expect(t.types(r)).toEqual([
      'spell.cast',
      'slot.used',
      'concentration.started',
      'save.rolled',
      'effect.gained',
      'concentration.changed',
      'condition.added',
    ]);
    expect(t.c('cleric').slotsUsed[2]).toBe(1);
    expect(t.c('g').conditions).toEqual(['paralyzed']);
    /* A monster's effect lives on the scene stream with the monster. */
    expect(t.w.scene.monsters['g']!.effects.map((x) => x.name)).toEqual(['Hold Person']);
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    /* Paralysed: no action. At the end of its turn it saves again: 19 - 1 = 18, free. */
    expect(t.refuse({ type: 'attack', attackerId: 'g', targetId: 'cleric', attackId: 'scimitar' })).toBe('incapacitated');
    const end = t.do({ type: 'turn.end', creatureId: 'g' }, [19]);
    expect(t.types(end)).toEqual(['save.rolled', 'effect.lost', 'condition.removed', 'concentration.changed', 'concentration.ended', 'turn.started']);
    expect(t.c('g').conditions).toEqual([]);
    expect(t.c('g').effects).toEqual([]);
    expect(t.c('cleric').concentratingOn).toBeNull();
    replays(t);
  });

  it('a new concentration spell ends the old one; the caster can also drop it', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 1]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['cleric'] }, [], cleric);
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'hold-person', targets: ['g'] }, [2], cleric);
    expect(ev(r, 'concentration.ended')).toMatchObject({ reason: 'cleric cast Hold Person' });
    expect(t.c('cleric').effects).toEqual([]);
    expect(t.c('cleric').concentration?.name).toBe('Hold Person');
    const id = t.c('cleric').concentration!.effectId;
    expect(t.refuse({ type: 'effect.end', effectId: id }, ana)).toBe('forbidden');
    const drop = t.do({ type: 'effect.end', effectId: id }, [], cleric);
    expect(t.types(drop)).toEqual(['concentration.ended', 'effect.lost', 'condition.removed']);
  });

  it('Sleep: lowest HP first while the pool lasts; damage wakes a sleeper; healing does not', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g1', 6), 6, 1);
    t.monster(mob('goblin', 'g2'), 7, 1);
    t.monster(mob('wolf', 'w'), 7, 3);
    t.monster(mob('skeleton', 'sk', 1), 6, 3); /* undead: unaffected however few HP it has */
    t.start([15, 1, 1, 1, 1]);
    /* 5d8 = 15: g1 (6) and g2 (7) sleep, 2 left is not enough for the wolf (11). */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'sleep', point: sq(7, 2) }, [3, 3, 3, 3, 3], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['g1', 'g2', 'w', 'sk'], pool: { dice: '5d8', total: 15 } });
    expect(['g1', 'g2', 'w', 'sk'].map((id) => t.c(id).conditions)).toEqual([['unconscious'], ['unconscious'], [], []]);
    expect(['g1', 'g2', 'w', 'sk'].map((id) => t.c(id).effects.length)).toEqual([1, 1, 0, 0]);
    expect(t.c('g1').effects[0]).toMatchObject({ concentration: false, endsOnDamage: true });
    expect(t.c('wiz').concentration).toBeNull();

    t.do({ type: 'heal', targetId: 'g2', amount: 1 });
    expect(t.c('g2').conditions).toEqual(['unconscious']);
    /* Next round the wizard sends a Magic Missile dart at g1: it wakes. */
    for (const id of ['wiz', 'g1', 'g2', 'w', 'sk']) t.do({ type: 'turn.end', creatureId: id }, [], id === 'wiz' ? wiz : GM);
    const hit = t.do({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: ['g1', 'w', 'w'] }, [1, 1, 1], wiz);
    expect(t.types(hit)).toContain('effect.lost');
    expect(t.c('g1').conditions).toEqual([]);
    expect(t.c('g2').conditions).toEqual(['unconscious']);
  });

  it('a sleeper knocked to 0 HP stays unconscious when the damage ends the spell on it', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.hero('ana', 5, 1, { hp: 3 });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 1, 10]);
    /* 5d8 = 5: only Ana (3 HP) falls asleep. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'sleep', point: sq(5, 1) }, [1, 1, 1, 1, 1], wiz);
    expect(t.c('ana').effects.map((x) => x.name)).toEqual(['Sleep']);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* The goblin stabs the sleeping Ana: a critical hit (unconscious, within 5 ft) drops her to 0. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 15, 3, 3]); /* advantage: two d20s */
    expect(t.types(hit)).toEqual(['attack.rolled', 'damage.dealt', 'creature.downed', 'condition.added', 'effect.lost']);
    expect(t.c('ana')).toMatchObject({ hp: 0, conditions: ['unconscious', 'prone'] });
  });

  it('effects last their rounds in combat: each round is 6 s on the clock, and they end as the timed turn comes round', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g'), 7, 1);
    t.start([15, 1]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'sleep', point: sq(7, 1) }, [8, 8, 8, 8, 8], wiz);
    expect(t.c('g').effects[0]).toMatchObject({ endsAt: 60, tickOn: 'wiz' });
    for (let round = 1; round <= 10; round++) {
      t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
      expect(t.c('g').conditions).toEqual(['unconscious']);
      const next = t.do({ type: 'turn.end', creatureId: 'g' });
      if (round < 10) expect(t.types(next)).toEqual(['time.advanced', 'turn.started']);
      else expect(t.types(next)).toEqual(['time.advanced', 'effect.lost', 'condition.removed', 'turn.started']);
      expect(t.w.scene.clock).toBe(6 * round);
    }
    expect(t.c('g').conditions).toEqual([]);
    replays(t);
  });

  it('a round starting ends effects timed to a creature with no turn coming', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 6, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['ana'] }, [], cleric);
    t.do({ type: 'time.advance', seconds: 54 });
    /* The cleric stays out of the fight, so has no turn for Bless to end on. */
    t.do({ type: 'combat.start', participants: ['ana', 'g'] }, [15, 999, 10, 998]);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.c('ana').effects).toHaveLength(1);
    const r = t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.types(r)).toEqual(['time.advanced', 'concentration.ended', 'effect.lost', 'turn.started']);
    expect(t.c('ana').effects).toEqual([]);
    replays(t);
  });

  it('outside combat, time passes when the GM says so', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 6, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['ana'] }, [], cleric); /* harmless: allowed outside combat */
    expect(t.c('ana').effects[0]).toMatchObject({ endsAt: 60 });
    expect(t.refuse({ type: 'time.advance', seconds: 30 }, cleric)).toBe('forbidden');
    expect(t.refuse({ type: 'time.advance', seconds: 0 })).toBe('invalid');
    expect(t.types(t.do({ type: 'time.advance', seconds: 30 }))).toEqual(['time.advanced']);
    expect(t.c('ana').effects).toHaveLength(1);
    const r = t.do({ type: 'time.advance', seconds: 30 });
    expect(t.types(r)).toEqual(['time.advanced', 'concentration.ended', 'effect.lost']);
    expect(ev(r, 'time.advanced')).toMatchObject({ seconds: 30, clock: 60, reason: 'gm' });
    t.start([15, 10, 1]);
    expect(t.refuse({ type: 'time.advance', seconds: 60 })).toBe('wrong_mode');
    replays(t);
  });

  it('removing the caster ends their concentration; removing a target keeps its effect with it', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 6, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['cleric', 'ana', 'g'] }, [], cleric);
    const r = t.do({ type: 'token.remove', tokenId: 'g' });
    expect(t.types(r)).toEqual(['effect.lost', 'concentration.changed', 'token.removed']);
    const r2 = t.do({ type: 'token.remove', tokenId: 'ana' });
    expect(t.types(r2)).toEqual(['token.removed', 'character.left']);
    expect(t.c('cleric').concentration!.targets.map((x) => x.id)).toEqual(['cleric', 'ana']);
    const r3 = t.do({ type: 'token.remove', tokenId: 'cleric' });
    expect(t.types(r3)).toEqual(['concentration.ended', 'effect.lost', 'effect.lost', 'token.removed', 'character.left']);
  });

  it('a character elsewhere, held by an effect, is still reached when it ends', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.hero('ana', 2, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'bless', targets: ['ana'] }, [], cleric);
    t.do({ type: 'token.remove', tokenId: 'ana' });
    /* Ana left the scene but is still blessed; the server keeps loading her because of the link. */
    expect(linkedCharacterIds(t.w.scene, t.w.characters)).toEqual(['ana']);
    expect(t.w.characters['ana']!.live!.effects).toHaveLength(1);
    const r = t.do({ type: 'effect.end', effectId: t.c('cleric').concentration!.effectId }, [], cleric);
    expect(r.map((x) => `${x.stream}:${x.id}:${x.event.type}`)).toEqual([
      'character:cleric:concentration.ended',
      'character:ana:effect.lost',
      'scene:sc-1:action.checkpoint',
    ]);
    expect(linkedCharacterIds(t.w.scene, t.w.characters)).toEqual([]);
    replays(t);
  });
});

describe('undo and GM edits', () => {
  it('undoing a cast gives back the slot and takes away the effect and its conditions', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 1]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'hold-person', targets: ['g'] }, [2], cleric);
    expect(t.c('g').conditions).toEqual(['paralyzed']);
    const u = t.do({ type: 'action.undo' });
    expect(t.types(u)).toEqual(['action.undone', 'vitals.set']);
    expect(t.c('cleric').slotsUsed[2]).toBe(0);
    expect(t.c('g').conditions).toEqual([]);
    expect(t.c('g').effects).toEqual([]);
    expect(t.c('cleric').concentration).toBeNull();
    expect(t.c('cleric').turn.actionUsed).toBe(false);
    replays(t);
  });

  it('the GM can set spent slots', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CLERIC });
    t.do({ type: 'gm.set', targetId: 'cleric', set: { slotsUsed: [0, 4, 2, 0, 0, 0, 0, 0, 0, 0] } });
    expect(t.refuse({ type: 'cast', casterId: 'cleric', spellId: 'cure-wounds', targets: ['cleric'] }, cleric)).toBe('no_slot');
    expect(t.refuse({ type: 'gm.set', targetId: 'cleric', set: { slotsUsed: [1] } })).toBe('invalid');
  });
});

describe('more spells', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['bane', 'scorching-ray', 'prayer-of-healing', 'color-spray'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };

  it('Bane: a Charisma save, or 1d4 off attack rolls and saves', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g1'), 3, 1);
    t.monster(mob('goblin', 'g2'), 3, 2);
    t.start([15, 1, 1]);
    /* Goblins' Cha -1: 2 fails, 18 saves. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'bane', targets: ['g1', 'g2'] }, [2, 18], wiz);
    expect(t.board.creatures['g1']!.attackDice).toMatchObject([{ dice: '-1d4' }]);
    expect(t.board.creatures['g1']!.saveDice).toMatchObject([{ dice: '-1d4' }]);
    expect(t.board.creatures['g2']!.attackDice).toEqual([]);
    expect(t.c('wiz').concentration?.name).toBe('Bane');
    replays(t);
  });

  it('Scorching Ray: one attack per ray, at one target or several; a ray more per slot level', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 4, 1);
    t.monster(mob('wolf', 'w'), 4, 2);
    t.start([15, 1, 1]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'scorching-ray', targets: ['g', 'w'] }, wiz)).toBe('invalid');
    /* Three rays: two miss the goblin, one hits the wolf for 2d6. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'scorching-ray', targets: ['g', 'g', 'w'] }, [1, 1, 15, 3, 4], wiz);
    expect(t.types(r).filter((x) => x === 'attack.rolled')).toHaveLength(3);
    expect(ev(r, 'damage.dealt')).toMatchObject({ targetId: 'w', parts: [{ dice: '2d6', type: 'fire', rolls: [3, 4] }] });
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'w' });
    const four = t.do({ type: 'cast', casterId: 'wiz', spellId: 'scorching-ray', slot: 3, targets: ['g', 'g', 'g', 'g'] }, [1, 1, 1, 1], wiz);
    expect(t.types(four).filter((x) => x === 'attack.rolled')).toHaveLength(4);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'w' });
    /* The first ray drops the goblin (2d6 = 12 against 7 HP): the other two go nowhere. */
    const drop = t.do({ type: 'cast', casterId: 'wiz', spellId: 'scorching-ray', targets: ['g', 'g', 'g'] }, [15, 6, 6], wiz);
    expect(t.types(drop).filter((x) => x === 'attack.rolled')).toHaveLength(1);
  });

  it('Prayer of Healing: up to six, 2d8 + modifier each, and only outside combat', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER, hp: 2 });
    t.hero('ana', 2, 1, { hp: 1 });
    t.hero('bo', 3, 1, { hp: 0, conditions: ['unconscious', 'prone'] });
    /* The test hero's Int is 10: no modifier. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'prayer-of-healing', targets: ['wiz', 'ana', 'bo'] }, [1, 1, 2, 2, 3, 3], wiz);
    expect(t.types(r).filter((x) => x === 'hp.healed')).toHaveLength(3);
    expect(t.c('ana').hp).toBe(1 + 4);
    expect(t.c('bo').hp).toBe(6);
    expect(t.c('wiz').slotsUsed[2]).toBe(1);
    t.monster(mob('goblin', 'g'), 8, 1);
    t.start([15, 1, 1, 1]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'prayer-of-healing', targets: ['ana'] }, wiz)).toBe('wrong_mode');
  });

  it('Color Spray: the cone blinds the weakest first while the 6d10 lasts, until the caster next acts', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'big'), 2, 1);
    t.monster(mob('goblin', 'small', 3), 3, 1);
    t.start([15, 1, 1]);
    /* 6d10 = 6: the 3 HP goblin is blinded; 3 left is not enough for the 7 HP one. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'color-spray', toward: sq(3, 1) }, [1, 1, 1, 1, 1, 1], wiz);
    expect(t.c('small').conditions).toEqual(['blinded']);
    expect(t.c('big').conditions).toEqual([]);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'big' });
    t.do({ type: 'turn.end', creatureId: 'small' });
    expect(t.c('small').conditions).toEqual([]);
    replays(t);
  });
});

describe('more spells, second batch', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['lightning-bolt', 'faerie-fire', 'mage-armor', 'ray-of-enfeeblement', 'haste'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };

  it('Lightning Bolt: a 100 ft line, 5 ft wide, any way it is aimed; walls stop it', () => {
    const t = new Table({
      rows: [
        '#########################',
        '#.......................#',
        '#.......................#',
        '#.......#...............#',
        '#.......................#',
        '#########################',
      ],
    });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'near'), 4, 1);
    t.monster(mob('goblin', 'far'), 20, 1);
    t.monster(mob('goblin', 'aside'), 4, 2);
    t.monster(mob('goblin', 'behind'), 12, 3);
    t.monster(mob('goblin', 'before'), 5, 3);
    const c = t.board.creatures['wiz']!;
    expect(spellArea(t.board, spell('lightning-bolt')!, c, null, sq(9, 1)).creatures).toEqual(['near', 'far']);
    /* From the row of the pillar: the goblin before it is struck, the one past it is not. */
    const low = { ...c, pos: sq(1, 3) };
    expect(spellArea(t.board, spell('lightning-bolt')!, low, null, sq(12, 3)).creatures).toEqual(['before']);
    t.start([15, 1, 1, 1, 1, 1]);
    /* 8d6 = 8; the near goblin fails (1), the far one saves (20): 8 and 4. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'lightning-bolt', toward: sq(9, 1) }, [1, 1, 1, 1, 1, 1, 1, 1, 1, 20], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ area: ['near', 'far'], toward: sq(9, 1) });
    expect(t.c('near').hp).toBe(0);
    expect(t.c('far').hp).toBe(7 - 4);
    replays(t);
  });

  it('Faerie Fire: those who fail are outlined; attacks against them have advantage, unseen or not', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 1, 3);
    t.hero('bo', 6, 1, { conditions: ['invisible'] });
    t.start([15, 1, 1]);
    expect(attackContext(t.board, 'ana', 'bo', 'shortbow').disadvantage).toContain('target unseen');
    /* Centred on Bo, 20 ft across: Ana and the wizard are outside it. Bo's Dex save, 1 + 1: fails. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'faerie-fire', point: sq(6, 1) }, [1], wiz);
    expect(t.board.creatures['bo']!.outlined).toBe(true);
    expect(t.board.creatures['ana']!.outlined).toBe(false);
    const ctx = attackContext(t.board, 'ana', 'bo', 'shortbow');
    expect(ctx.advantage).toContain('target outlined');
    expect(ctx.disadvantage).not.toContain('target unseen');
    expect(t.c('wiz').concentration?.name).toBe('Faerie Fire');
  });

  it('Mage Armor: AC 13 + Dex without armor; not on someone in armor', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER, ac: 11 });
    t.hero('ana', 2, 1, { ac: 18, sheet: { armorWorn: 'srd51:armor:plate' } });
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'mage-armor', targets: ['ana'] }, wiz)).toBe('invalid');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'mage-armor', targets: ['wiz'] }, [], wiz);
    /* Dex 12: 13 + 1. */
    expect(t.board.creatures['wiz']!.ac).toBe(14);
    expect(t.c('wiz').effects[0]).toMatchObject({ name: 'Mage Armor', concentration: false, endsAt: 8 * 3600 });
  });

  it('Ray of Enfeeblement: a hit halves its Strength attacks; a Constitution save each turn ends it', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 1, 10]);
    /* A miss holds no one, and starts no concentration. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'ray-of-enfeeblement', targets: ['g'] }, [1], wiz);
    expect(t.c('wiz').concentration).toBeNull();
    expect(t.c('wiz').slotsUsed[2]).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'ray-of-enfeeblement', targets: ['g'] }, [15], wiz);
    expect(t.board.creatures['g']!.weakened).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* Scimitar (Strength, for a monster's melee): 1d6 + 2 = 6, halved to 3. */
    const hit = t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: 'scimitar' }, [15, 4]);
    expect(ev(hit, 'damage.dealt')!.parts[0]).toMatchObject({ raw: 3 });
    /* End of the goblin's turn: Con save 20 frees it. */
    t.do({ type: 'turn.end', creatureId: 'g' }, [20]);
    expect(t.board.creatures['g']!.weakened).toBe(false);
  });

  it('Haste: double speed, +2 AC, advantage on Dex saves, one more limited action; lethargy after', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 3, 1);
    t.start([15, 10, 1]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'haste', targets: ['ana'] }, [], wiz);
    const a = t.board.creatures['ana']!;
    expect(a).toMatchObject({ hasted: true, ac: 18, speedFt: 60 });
    expect(a.traits?.saveAdvantage).toMatchObject([{ abilities: ['dex'] }]);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* Ana's turn: her attack, then the hasted one; then no more. */
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1], ana);
    const extra = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [1], ana);
    expect(ev(extra, 'attack.rolled')).toMatchObject({ hasted: true });
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('no_attacks_left');
    expect(t.refuse({ type: 'action', creatureId: 'ana', action: 'dash' }, ana)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* Dash twice: 60 ft three times over. */
    t.do({ type: 'action', creatureId: 'ana', action: 'dash' }, [], ana);
    expect(t.refuse({ type: 'action', creatureId: 'ana', action: 'dodge' }, ana)).toBe('no_action');
    t.do({ type: 'action', creatureId: 'ana', action: 'dash' }, [], ana);
    expect(movementBudget(t.board.creatures['ana']!)).toBe(180);
    /* The wizard drops it: Ana is lethargic until after her next turn. */
    t.do({ type: 'effect.end', effectId: t.c('wiz').concentration!.effectId }, [], wiz);
    expect(t.board.creatures['ana']).toMatchObject({ hasted: false, lethargic: true, speedFt: 0, ac: 16 });
    expect(t.refuse({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, ana)).toBe('incapacitated');
    /* It ended during her own turn: this one does not count. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.board.creatures['ana']!.lethargic).toBe(true);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    expect(t.refuse({ type: 'action', creatureId: 'ana', action: 'dash' }, ana)).toBe('incapacitated');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    expect(t.board.creatures['ana']!.lethargic).toBe(false);
    replays(t);
  });
});

describe('zone spells', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['moonbeam', 'call-lightning', 'spirit-guardians'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

  it('Moonbeam: a turn started in the beam, or moving into it, means a Con save; the caster moves it with an action', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.monster(mob('goblin', 'g2'), 12, 1);
    t.start([15, 5, 1]);
    /* Casting it hurts no one: the light has to be entered, or stood in. */
    const cast = t.do({ type: 'cast', casterId: 'wiz', spellId: 'moonbeam', point: sq(6, 1) }, [], wiz);
    expect(ev(cast, 'damage.dealt')).toBeUndefined();
    expect(t.w.scene.zones).toMatchObject([{ kind: 'beam', at: sq(6, 1), radiusFt: 5 }]);
    expect(t.c('wiz').concentration?.name).toBe('Moonbeam');
    /* The goblin starts its turn in it: 2d10 = 6, Con save 1 fails. */
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [3, 3, 1], wiz);
    expect(t.c('g').hp).toBe(1);
    /* Out and back in, the same turn: once a turn is all. */
    t.do({ type: 'move', creatureId: 'g', path: [sq(8, 1)] });
    const back = t.do({ type: 'move', creatureId: 'g', path: [sq(6, 1)] });
    expect(ev(back, 'save.rolled')).toBeUndefined();
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'g2' });
    /* The caster moves it onto the other goblin: that alone hurts no one. */
    const moved = t.do({ type: 'zone.act', id: t.w.scene.zones![0]!.id, point: sq(12, 1) }, [], wiz);
    expect(ev(moved, 'zone.moved')).toMatchObject({ at: sq(12, 1) });
    expect(ev(moved, 'damage.dealt')).toBeUndefined();
    expect(t.refuse({ type: 'zone.act', id: t.w.scene.zones![0]!.id, point: sq(14, 1) }, wiz)).toBe('no_action');
    /* g is no longer in it; g2 starts its turn there: 10, saved (20), 5. */
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    expect(t.c('g').hp).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'g' }, [5, 5, 20]);
    expect(t.c('g2').hp).toBe(2);
    /* Dropping concentration puts the light out. */
    t.do({ type: 'effect.end', effectId: t.c('wiz').concentration!.effectId }, [], wiz);
    expect(t.w.scene.zones).toEqual([]);
    replays(t);
  });

  it('Spirit Guardians: enemies near the caster are slowed and save as they start a turn or come in; friends are spared', () => {
    const t = new Table({ rows: HALL });
    t.hero('cleric', 1, 1, { spellcasting: { ...CLERIC, spells: CASTER.spells, slots: CASTER.slots } });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 3, 1);
    t.monster(mob('goblin', 'g2'), 10, 1);
    t.start([15, 10, 5, 1]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'spirit-guardians' }, [], cleric);
    expect(t.w.scene.zones).toMatchObject([{ kind: 'aura', at: null, radiusFt: 15 }]);
    expect(t.board.creatures['g']!.speedFt).toBe(15);
    expect(t.board.creatures['ana']!.speedFt).toBe(30);
    expect(t.board.creatures['g2']!.speedFt).toBe(30);
    /* Ana starts her turn among them, unharmed. */
    const anaTurn = t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    expect(ev(anaTurn, 'save.rolled')).toBeUndefined();
    /* The goblin's turn: 3d8 = 6, Wis save 1 fails. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [2, 2, 2, 1], ana);
    expect(t.c('g').hp).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* g2 walks in: 3, saved, 1. */
    const walk = t.do({ type: 'move', creatureId: 'g2', path: [sq(4, 1)] }, [1, 1, 1, 20]);
    expect(ev(walk, 'save.rolled')).toBeDefined();
    expect(t.c('g2').hp).toBe(6);
    replays(t);
  });

  it('Globe of Invulnerability: spells of 5th level or lower from outside do nothing inside; it moves with its caster', () => {
    const t = new Table({ rows: HALL });
    const GLOBE: Spellcasting = { ...WIZARD, spells: [...WIZARD.spells, 'srd51:spell:globe-of-invulnerability'], slots: [0, 4, 3, 3, 3, 2, 1, 1, 0, 0] };
    t.hero('wiz', 1, 1, { spellcasting: GLOBE });
    t.hero('mage', 18, 1, { spellcasting: WIZARD });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.monster(mob('goblin', 'g2'), 8, 1);
    t.start([15, 10, 5, 1]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:globe-of-invulnerability', slot: 6 }, [], wiz);
    expect(t.w.scene.zones).toMatchObject([{ kind: 'aura', at: null, radiusFt: 10, globe: 5, slot: 6 }]);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* From outside: a Fire Bolt at the goblin inside is turned away, no roll. */
    const bolt = t.do({ type: 'cast', casterId: 'mage', spellId: 'srd51:spell:fire-bolt', targets: ['g'] }, [], player('mage'));
    expect(ev(bolt, 'spell.cast')).toMatchObject({ targets: [], warded: ['g'] });
    expect(t.c('g').hp).toBe(7);
    t.do({ type: 'turn.end', creatureId: 'mage' }, [], player('mage'));
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'g2' });
    /* From inside, the caster's own spell lands as ever. */
    const own = t.do(
      { type: 'cast', casterId: 'wiz', spellId: 'srd51:spell:fire-bolt', targets: ['g'] },
      [15, 15, 5, 5],
      wiz,
    ); /* disadvantage: the goblin is beside it */
    expect(ev(own, 'spell.cast')?.warded).toBeUndefined();
    expect(t.c('g').hp).toBe(0);
    /* It moves with the caster: walked away, the goblin out at 8 is inside it now. */
    t.do({ type: 'move', creatureId: 'wiz', path: [sq(6, 1)] }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    const ball = t.do({ type: 'cast', casterId: 'mage', spellId: 'srd51:spell:fireball', slot: 3, point: sq(8, 1) }, Array(8).fill(1), player('mage'));
    expect(ev(ball, 'spell.cast')).toMatchObject({ warded: expect.arrayContaining(['g2', 'wiz']) });
    expect(t.c('g2').hp).toBe(7);
    expect(t.c('wiz').hp).toBe(20);
    replays(t);
  });

  it('Call Lightning: a bolt as it is cast, then one each turn for an action, within 60 ft of the cloud', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g1'), 8, 1);
    t.monster(mob('goblin', 'g2'), 9, 1);
    t.monster(mob('goblin', 'g3'), 14, 1);
    t.start([15, 5, 4, 3]);
    /* Both goblins within 5 ft of the point: 3 (failed), and 6 halved to 3. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'call-lightning', point: sq(8, 1) }, [1, 1, 1, 1, 2, 2, 2, 20], wiz);
    expect(t.c('g1').hp).toBe(4);
    expect(t.c('g2').hp).toBe(4);
    expect(t.c('g3').hp).toBe(7);
    const id = t.w.scene.zones![0]!.id;
    expect(t.refuse({ type: 'zone.act', id, point: sq(14, 1) }, wiz)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'g1' });
    t.do({ type: 'turn.end', creatureId: 'g2' });
    /* Nothing happens to anyone standing under the cloud, between bolts. */
    t.do({ type: 'turn.end', creatureId: 'g3' });
    expect(t.c('g1').hp).toBe(4);
    const bolt = t.do({ type: 'zone.act', id, point: sq(14, 1) }, [10, 10, 10, 1], wiz);
    expect(ev(bolt, 'zone.acted')).toMatchObject({ cost: 'action' });
    expect(t.c('g3').hp).toBe(0);
    expect(t.w.scene.zones).toHaveLength(1);
    replays(t);
  });
});

describe('growth spells', () => {
  const GROWER: Spellcasting = {
    ...WIZARD,
    spells: ['plant-growth', 'spike-growth'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

  it('Spike Growth: thorny ground costs double to cross and cuts 2d4 for every 5 ft moved in it', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: GROWER });
    t.monster(mob('goblin', 'g'), 12, 1);
    t.start([15, 5]);
    /* 20 ft round sq(8, 1): the goblin stands on its edge. Casting it hurts no one. */
    const cast = t.do({ type: 'cast', casterId: 'wiz', spellId: 'spike-growth', point: sq(8, 1) }, [], wiz);
    expect(ev(cast, 'damage.dealt')).toBeUndefined();
    expect(t.w.scene.zones ?? []).toEqual([]);
    const at = sq(8, 1);
    expect(t.w.scene.images).toMatchObject([
      {
        x: at.x + 0.5,
        y: at.y + 0.5,
        w: 40,
        h: 40,
        area: 'circle',
        spreads: true,
        effect: { costFt: 1, thorns: [{ dice: '2d4', type: 'piercing' }] },
        source: { casterId: 'wiz' },
      },
    ]);
    expect(t.c('wiz').concentration?.name).toBe('Spike Growth');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* 10 ft in: 20 ft of movement, and the thorns twice (4d4 = 4). */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(10, 1)] }, [1, 1, 1, 1]);
    expect(ev(walk, 'moved')).toMatchObject({ costFt: 20 });
    expect(ev(walk, 'damage.dealt')).toMatchObject({ sourceId: 'wiz', targetId: 'g' });
    expect(t.c('g').hp).toBe(3);
    /* 10 ft of speed left: another 10 ft through the thorns is too dear. */
    expect(t.refuse({ type: 'move', creatureId: 'g', path: [sq(8, 1)] })).toBe('not_enough_movement');
    /* The pathfinder prices the thorns too. */
    expect(findPath(t.board, 'g', sq(11, 1))?.costFt).toBe(10);
    /* Dropping concentration clears the ground. */
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'effect.end', effectId: t.c('wiz').concentration!.effectId }, [], wiz);
    expect(t.w.scene.images).toEqual([]);
    replays(t);
  });

  it('overgrowth stops at walls: the corridor beyond a wall stays clear', () => {
    const t = new Table({
      rows: ['######################', '#....................#', '######################', '#....................#', '######################'],
    });
    t.hero('wiz', 1, 1, { spellcasting: GROWER });
    t.monster(mob('goblin', 'g'), 12, 3);
    t.start([15, 5]);
    /* 20 ft round sq(8, 1) reaches 10 ft past the wall, but not through it. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'spike-growth', point: sq(8, 1) }, [], wiz);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    expect(findPath(t.board, 'g', sq(6, 3))?.costFt).toBe(30);
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(6, 3)] });
    expect(ev(walk, 'moved')).toMatchObject({ costFt: 30 });
    expect(ev(walk, 'damage.dealt')).toBeUndefined();
    replays(t);
  });

  it('Plant Growth: 4 ft a foot, harmless, needing no concentration; it stays until the GM clears it', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: GROWER });
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'plant-growth', point: sq(10, 1) }, [], wiz);
    expect(t.w.scene.images).toMatchObject([{ w: 200, effect: { costFt: 3 }, source: { spellId: 'srd51:spell:plant-growth' } }]);
    expect(t.c('wiz').concentration).toBeFalsy();
    expect(findPath(t.board, 'wiz', sq(3, 1))?.costFt).toBe(40);
    const walk = t.do({ type: 'move', creatureId: 'wiz', path: [sq(3, 1)] }, [], wiz);
    expect(ev(walk, 'moved')).toMatchObject({ costFt: 40 });
    expect(ev(walk, 'damage.dealt')).toBeUndefined();
    const id = t.w.scene.images![0]!.id;
    expect(t.refuse({ type: 'image.remove', id }, wiz)).toBe('forbidden');
    t.do({ type: 'image.remove', id });
    expect(t.w.scene.images).toEqual([]);
    replays(t);
  });
});

describe("Hunter's Mark", () => {
  const RANGER: Spellcasting = { ...WIZARD, ability: 'wis', spells: ['srd51:spell:hunters-mark'], slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] };

  it('a bonus action marks a creature: weapon hits on it deal 1d6 more; once it drops, a bonus action moves the mark', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { spellcasting: RANGER });
    t.monster(mob('goblin', 'g', 7), 2, 1);
    t.monster(mob('goblin', 'g2'), 4, 1);
    t.start([15, 5, 1]);
    t.do({ type: 'cast', casterId: 'ana', spellId: 'hunters-mark', targets: ['g'] }, [], ana);
    expect(t.board.creatures['g']!.effects).toMatchObject([{ name: "Hunter's Mark", mods: { mark: '1d6' } }]);
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    expect(t.c('ana').turn.actionUsed).toBe(false);
    /* The mark cannot move while its creature stands. */
    expect(t.refuse({ type: 'mark.move', casterId: 'ana', targetId: 'g2' }, ana)).toBe('invalid');
    /* Longsword: 15 hits; 1d8 = 2, +3, and the mark's 1d6 = 2: 7 drops the goblin. */
    const hit = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 2, 2], ana);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 7, parts: [{ dice: '1d8' }, { dice: '1d6', type: 'slashing' }] });
    expect(t.c('g').hp).toBe(0);
    /* Concentration holds with the creature down; the bonus action is spent this turn. */
    expect(t.c('ana').concentration?.name).toBe("Hunter's Mark");
    expect(t.refuse({ type: 'mark.move', casterId: 'ana', targetId: 'g2' }, ana)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g2' });
    const moved = t.do({ type: 'mark.move', casterId: 'ana', targetId: 'g2' }, [], ana);
    expect(ev(moved, 'mark.moved')).toMatchObject({ targetId: 'g2', cost: 'bonus' });
    expect(t.board.creatures['g']!.effects).toEqual([]);
    expect(t.board.creatures['g2']!.effects).toMatchObject([{ name: "Hunter's Mark" }]);
    expect(t.c('ana').concentration?.targets).toMatchObject([{ id: 'g2' }]);
    replays(t);
  });
});

describe('Branding Smite', () => {
  const PALADIN: Spellcasting = { ...CLERIC, ability: 'cha', spells: ['srd51:spell:branding-smite'], slots: [0, 4, 3, 2, 0, 0, 0, 0, 0, 0] };

  it('a bonus action readies it; the next weapon hit deals more radiant and brands the creature hit', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { spellcasting: PALADIN });
    t.monster(mob('goblin', 'g', 30), 2, 1);
    t.start([15, 5]);
    t.do({ type: 'cast', casterId: 'ana', spellId: 'branding-smite', slot: 3 }, [], ana);
    expect(t.board.creatures['ana']!.effects).toMatchObject([{ name: 'Branding Smite', mods: { smite: '3d6' } }]);
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    /* A miss keeps it ready. */
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [2], ana);
    expect(t.board.creatures['ana']!.effects).toHaveLength(1);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* Longsword: 1d8 = 2, +3; the smite's 3d6 = 3, radiant. */
    const hit = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 2, 1, 1, 1], ana);
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 8, parts: [{ dice: '1d8' }, { dice: '3d6', type: 'radiant' }] });
    expect(t.board.creatures['ana']!.effects).toEqual([]);
    expect(t.board.creatures['g']!.effects).toMatchObject([{ name: 'Branding Smite', mods: { glowing: true } }]);
    expect(t.c('g').glowing).toBe(true);
    expect(t.c('ana').concentration?.targets).toMatchObject([{ id: 'g' }]);
    /* The next hit is plain. */
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    const again = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 2], ana);
    expect(ev(again, 'damage.dealt')).toMatchObject({ total: 5 });
    replays(t);
  });
});

describe('Slow', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:slow'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };

  it('up to six creatures that fail a Wisdom save: -2 AC, -2 to hit and on Dexterity saves, no reactions', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.monster(mob('goblin', 'g2'), 2, 2);
    t.start([15, 10, 5]);
    const ac = t.c('g').ac;
    const hit = attackContext(t.board, 'g', 'ana', 'scimitar').attack.toHit;
    const dex = saveContext(t.c('g'), 'dex').bonus;
    /* Goblin Wis saves: 2 fails; 19 passes. */
    t.do({ type: 'cast', casterId: 'ana', spellId: 'slow', targets: ['g', 'g2'] }, [2, 19], ana);
    expect(t.c('g').effects).toMatchObject([{ name: 'Slow', mods: { slowed: true, acBonus: -2 } }]);
    expect(t.c('g2').effects).toEqual([]);
    expect(t.c('g').ac).toBe(ac - 2);
    expect(attackContext(t.board, 'g', 'ana', 'scimitar').attack.toHit).toBe(hit - 2);
    expect(saveContext(t.c('g'), 'dex').bonus).toBe(dex - 2);
    expect(saveContext(t.c('g'), 'wis').bonus).toBe(saveContext(t.c('g2'), 'wis').bonus);
    expect(canReact(t.c('g'))).toBe(false);
    expect(canReact(t.c('g2'))).toBe(true);
    replays(t);
  });
});

describe('Vampiric Touch', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:vampiric-touch'], slots: [0, 4, 3, 3, 1, 0, 0, 0, 0, 0] };

  it('a melee spell attack that heals the caster by half; the touch again as an action on later turns', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { spellcasting: CASTER, hp: 4 });
    t.monster(mob('goblin', 'g', 30), 2, 1);
    t.start([15, 5]);
    /* A 4th-level slot: 4d6 = 2+2+2+2 = 8 necrotic; ana regains 4. */
    const r = t.do({ type: 'cast', casterId: 'ana', spellId: 'vampiric-touch', targets: ['g'], slot: 4 }, [15, 2, 2, 2, 2], ana);
    expect(ev(r, 'damage.dealt')).toMatchObject({ total: 8, parts: [{ type: 'necrotic' }] });
    expect(t.c('ana').hp).toBe(8);
    expect(t.c('ana').effects).toMatchObject([{ name: 'Vampiric Touch', mods: { touch: '4d6' } }]);
    expect(t.refuse({ type: 'spell.repeat', casterId: 'ana', targetId: 'g' }, ana)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* A miss heals nothing. */
    t.do({ type: 'spell.repeat', casterId: 'ana', targetId: 'g' }, [2], ana);
    expect(t.c('ana').turn.actionUsed).toBe(true);
    expect(t.c('ana').hp).toBe(8);
    expect(t.c('ana').slotsUsed[4]).toBe(1);
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], ana);
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'spell.repeat', casterId: 'ana', targetId: 'g' }, [15, 3, 3, 3, 3], ana);
    expect(t.c('g').hp).toBe(10);
    expect(t.c('ana').hp).toBe(14);
    replays(t);
  });
});

describe('Misty Step', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:misty-step'], slots: [0, 4, 3, 0, 0, 0, 0, 0, 0, 0] };

  it('a bonus action steps up to 30 ft to an open space, with no path walked and no opportunity attack', () => {
    const t = new Table();
    t.hero('ana', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.start([15, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'ana', spellId: 'misty-step', point: sq(8, 4) }, ana)).toBe('out_of_range');
    expect(t.refuse({ type: 'cast', casterId: 'ana', spellId: 'misty-step', point: sq(3, 3) }, ana)).toBe('blocked');
    expect(t.refuse({ type: 'cast', casterId: 'ana', spellId: 'misty-step', point: sq(2, 1) }, ana)).toBe('occupied');
    const r = t.do({ type: 'cast', casterId: 'ana', spellId: 'misty-step', point: sq(6, 1) }, [], ana);
    expect(t.types(r)).toEqual(['spell.cast', 'slot.used', 'teleported']);
    expect(t.c('ana').pos).toEqual(sq(6, 1));
    expect(t.c('ana').turn.bonusUsed).toBe(true);
    expect(t.c('ana').turn.movementUsedFt).toBe(0);
    replays(t);
  });
});

describe('Stinking Cloud', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:stinking-cloud'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

  it('those starting a turn wholly inside save (Con) or lose the action; poison-proof creatures do not; passing through is harmless', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 9, 1);
    t.monster(mob('skeleton', 's'), 10, 1);
    t.monster(mob('goblin', 'g2'), 15, 1);
    t.start([15, 10, 5, 1]);
    const cast = t.do({ type: 'cast', casterId: 'wiz', spellId: 'stinking-cloud', point: sq(9, 1) }, [], wiz);
    expect(t.types(cast)).not.toContain('save.rolled');
    expect(t.w.scene.images).toMatchObject([{ w: 40, area: 'circle', effect: { reel: true, save: { ability: 'con' } } }]);
    /* The goblin's turn starts in the cloud: Con save d20 2 fails; its action is gone. */
    const next = t.do({ type: 'turn.end', creatureId: 'wiz' }, [2], wiz);
    expect(ev(next, 'save.rolled')).toMatchObject({ targetId: 'g', ability: 'con', success: false });
    expect(ev(next, 'action.lost')).toMatchObject({ creatureId: 'g' });
    expect(t.c('g').turn.actionUsed).toBe(true);
    expect(t.refuse({ type: 'attack', attackerId: 'g', targetId: 'wiz', attackId: 'shortbow' })).toBe('no_action');
    /* The skeleton does not breathe the gas. */
    const sk = t.do({ type: 'turn.end', creatureId: 'g' });
    expect(ev(sk, 'save.rolled')).toBeUndefined();
    t.do({ type: 'turn.end', creatureId: 's' });
    /* Walking through costs no save. */
    const walk = t.do({ type: 'move', creatureId: 'g2', path: [sq(12, 2)] });
    expect(ev(walk, 'save.rolled')).toBeUndefined();
    replays(t);
  });

  it('the gas stops at walls: those beyond one breathe clean air', () => {
    const t = new Table({
      rows: ['######################', '#....................#', '######################', '#....................#', '######################'],
    });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 11, 1);
    t.monster(mob('goblin', 'g2'), 9, 3); /* 10 ft from the point, but through the wall */
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'stinking-cloud', point: sq(9, 1) }, [], wiz);
    const next = t.do({ type: 'turn.end', creatureId: 'wiz' }, [2], wiz);
    expect(ev(next, 'save.rolled')).toMatchObject({ targetId: 'g', success: false });
    const beyond = t.do({ type: 'turn.end', creatureId: 'g' });
    expect(ev(beyond, 'save.rolled')).toBeUndefined();
    expect(t.c('g2').turn.actionUsed).toBe(false);
    replays(t);
  });
});

describe('Sleet Storm and ice', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:sleet-storm'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

  it('ice where it falls: difficult, and a Dexterity save for every 5 ft crossed, or prone', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 20, 1);
    t.start([15, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'sleet-storm', point: sq(12, 2) }, [], wiz);
    expect(t.w.scene.images).toMatchObject([{ w: 80, effect: { costFt: 1, slipDc: t.c('wiz').spellcasting!.saveDc } }]);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* 15 ft in (2 ft of it on its very edge): 30 ft of movement; three saves, the second failing (d20 2 + 2). */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(17, 1)] }, [15, 2]);
    expect(ev(walk, 'moved')).toMatchObject({ costFt: 30 });
    expect(t.types(walk).filter((x) => x === 'save.rolled')).toHaveLength(2);
    expect(t.c('g').conditions).toContain('prone');
    replays(t);
  });

  it('ice painted on the map: difficult, and a DC 10 save every 5 ft', () => {
    const t = new Table({ rows: ['########', '#.====.#', '#......#', '########'] });
    t.monster(mob('goblin', 'g'), 1, 1);
    t.start([5]);
    /* 13 ft of it crossed: two saves, the second failing (d20 7 + 2). */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(4, 1)] }, [10, 7]);
    expect(t.types(walk).filter((x) => x === 'save.rolled')).toHaveLength(2);
    expect(t.c('g').conditions).toContain('prone');
    replays(t);
  });
});

describe('Flaming Sphere', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:flaming-sphere'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];

  it('scorches whoever ends a turn beside it; a bonus action rolls it, and it stops against the creature it rams', () => {
    const t = new Table({ rows: HALL });
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g', 20), 5, 3);
    t.monster(mob('goblin', 'g2', 20), 9, 2);
    t.start([15, 10, 5]);
    const cast = t.do({ type: 'cast', casterId: 'wiz', spellId: 'flaming-sphere', point: sq(4, 2) }, [], wiz);
    expect(t.types(cast)).not.toContain('save.rolled');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* The goblin ends its turn 7 ft from the ball's centre: 2d6 = 6, Dex save d20 2 fails. */
    const end = t.do({ type: 'turn.end', creatureId: 'g' }, [3, 3, 2]);
    expect(ev(end, 'save.rolled')).toMatchObject({ targetId: 'g', ability: 'dex', success: false });
    expect(t.c('g').hp).toBe(14);
    /* The other goblin, far off, is untouched. */
    expect(ev(t.do({ type: 'turn.end', creatureId: 'g2' }), 'save.rolled')).toBeUndefined();
    /* Rolled toward g2: it stops against it, and g2 saves (2d6 = 6, d20 2). */
    const ram = t.do({ type: 'zone.act', id: t.w.scene.zones![0]!.id, point: sq(10, 2) }, [3, 3, 2], wiz);
    expect(ev(ram, 'zone.acted')).toMatchObject({ cost: 'bonus' });
    expect(ev(ram, 'save.rolled')).toMatchObject({ targetId: 'g2' });
    expect(t.c('g2').hp).toBe(14);
    expect(t.w.scene.zones![0]!.at!.x).toBe(sq(9, 2).x - 5);
    expect(t.c('wiz').turn.bonusUsed).toBe(true);
    expect(t.c('wiz').turn.actionUsed).toBe(false);
    replays(t);
  });
});

describe('Shield of Faith, Heroism, Guiding Bolt', () => {
  const CASTER: Spellcasting = {
    ...CLERIC,
    spells: ['shield-of-faith', 'heroism', 'guiding-bolt'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0],
  };

  it('Shield of Faith: +2 AC, a bonus action', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 10, 5]);
    const ac = t.c('ana').ac;
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'shield-of-faith', targets: ['ana'] }, [], cleric);
    expect(t.c('ana').ac).toBe(ac + 2);
    expect(t.c('cleric').turn.bonusUsed).toBe(true);
    replays(t);
  });

  it('Heroism: no fear, and temporary hit points each turn that go with the spell', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'heroism', targets: ['ana'] }, [], cleric);
    const n = t.c('ana').effects[0]!.mods.heroism!;
    expect(n).toBeGreaterThan(0);
    expect(t.c('ana').conditionImmune).toContain('frightened');
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    expect(t.c('ana').tempHp).toBe(n);
    t.do({ type: 'effect.end', effectId: t.c('ana').effects[0]!.id }, [], cleric);
    expect(t.c('ana').tempHp).toBe(0);
    expect(t.c('ana').conditionImmune).not.toContain('frightened');
    replays(t);
  });

  it('Guiding Bolt: a hit lights the target; the next attack on it has advantage and uses the light up', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 2);
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'guiding-bolt', targets: ['g'] }, [15, 1, 1, 1, 1], cleric);
    expect(t.c('g').guided).toBe(true);
    expect(attackContext(t.board, 'ana', 'g', 'shortbow').advantage).toContain('target lit by Guiding Bolt');
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [2, 3], player('ana'));
    expect(t.c('g').guided).toBe(false);
    replays(t);
  });
});

describe('Mirror Image', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:mirror-image'], slots: [0, 4, 3, 0, 0, 0, 0, 0, 0, 0] };
  const images = (t: Table) => t.c('wiz').effects.find((fx) => fx.mods.images)?.mods.images ?? 0;
  /* The goblin's turn: one swing at the wizard; then round to its next turn. */
  const swing = (t: Table, rolls: number[]) => {
    const a = ev(t.do({ type: 'attack', attackerId: 'g', targetId: 'wiz', attackId: 'scimitar' }, rolls), 'attack.rolled');
    t.do({ type: 'turn.end', creatureId: 'g' });
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    return a;
  };

  it('turns attacks onto duplicates by how many are left; a hit on one destroys it and harms no one', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'mirror-image' }, [], wiz);
    expect(images(t)).toBe(3);
    t.start([5, 15]);
    const hp = t.c('wiz').hp;
    /* Three left: 6 or more goes to a duplicate, rolled against AC 10 + Dex; a hit destroys it. */
    const a = swing(t, [6, 19]);
    expect(a.mirror).toEqual({ natural: 6, needed: 6, images: 3, struck: true });
    expect(a.targetAc).toBe(10 + Math.floor((t.c('wiz').abilities.dex - 10) / 2));
    expect(a.outcome).toBe('hit');
    expect(t.c('wiz').hp).toBe(hp);
    expect(images(t)).toBe(2);
    /* Two left: 7 is not enough; the attack is on the wizard. */
    const b = swing(t, [7, 1]);
    expect(b.mirror).toMatchObject({ needed: 8, struck: false });
    expect(b.targetAc).toBe(t.c('wiz').ac);
    /* A miss on a duplicate leaves it. */
    swing(t, [8, 1]);
    expect(images(t)).toBe(2);
    swing(t, [8, 19]);
    expect(swing(t, [10, 1]).mirror).toMatchObject({ needed: 11, struck: false });
    swing(t, [11, 19]);
    expect(images(t)).toBe(0);
    expect(swing(t, [1]).mirror).toBeUndefined();
    replays(t);
  });
});

describe('Longstrider, Barkskin, Darkvision, Invisibility, Stoneskin', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['longstrider', 'barkskin', 'darkvision', 'invisibility', 'stoneskin'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 3, 0, 0, 0, 0, 0],
  };

  it('speed, an AC floor, darkvision and resistance while they last', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    const { speedFt, ac } = t.c('ana');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'longstrider', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').speedFt).toBe(speedFt + 10);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'barkskin', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').ac).toBe(Math.max(ac, 16));
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'darkvision', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').darkvisionFt).toBe(60);
    /* Stoneskin needs concentration too: Barkskin ends. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'stoneskin', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').resist).toEqual(expect.arrayContaining(['bludgeoning', 'piercing', 'slashing']));
    expect(t.c('ana').ac).toBe(ac);
    replays(t);
  });

  it('Invisibility: two creatures with a 3rd-level slot; it ends when the holder attacks', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 40), 6, 1);
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'invisibility', slot: 3, targets: ['ana', 'wiz'] }, [], wiz);
    expect(t.c('ana').conditions).toContain('invisible');
    expect(t.c('wiz').conditions).toContain('invisible');
    expect(attackContext(t.board, 'ana', 'g', 'shortbow').advantage).toContain('attacker unseen');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [2, 3], player('ana'));
    expect(t.c('ana').conditions).not.toContain('invisible');
    expect(t.c('wiz').conditions).toContain('invisible');
    replays(t);
  });

  it('Invisibility ends when its holder casts a spell, and a fresh casting stays', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'invisibility', targets: ['wiz'] }, [], wiz);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'invisibility', targets: ['wiz'] }, [], wiz);
    expect(t.c('wiz').conditions).toContain('invisible');
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'darkvision', targets: ['ana'] }, [], wiz);
    expect(t.c('wiz').conditions).not.toContain('invisible');
    replays(t);
  });
});

describe('Divine Favor, Magic Weapon, Blur, False Life, Heal and more', () => {
  const CASTER: Spellcasting = {
    ...CLERIC,
    spells: ['divine-favor', 'magic-weapon', 'blur', 'false-life', 'heal', 'greater-invisibility', 'protection-from-poison'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 3, 2, 1, 0, 0, 0],
  };

  it('Divine Favor adds 1d4 radiant to weapon hits; Magic Weapon adds to the attack and damage rolls', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 60), 2, 2);
    const toHit = attackContext(t.board, 'ana', 'g', 'shortbow').attack.toHit;
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'magic-weapon', slot: 4, targets: ['ana'] }, [], cleric);
    expect(attackContext(t.board, 'ana', 'g', 'shortbow').attack.toHit).toBe(toHit + 2);
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'divine-favor' }, [], cleric);
    expect(t.c('cleric').effects.some((fx) => fx.mods.hitDice?.type === 'radiant')).toBe(true);
    const r = t.do({ type: 'attack', attackerId: 'cleric', targetId: 'g', attackId: t.c('cleric').attacks[0]!.id }, [19, 3, 2], cleric);
    expect(ev(r, 'damage.dealt').parts.some((p: { type: string; dice: string }) => p.type === 'radiant' && p.dice === '1d4')).toBe(true);
    replays(t);
  });

  it('Blur: attacks against the caster have disadvantage', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 2, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'blur' }, [], cleric);
    expect(attackContext(t.board, 'g', 'cleric', t.c('g').attacks[0]!.id).disadvantage).toContain('target blurred');
    replays(t);
  });

  it('False Life: 1d4 + 4 temporary hit points, 5 more per slot above 1st', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'false-life', slot: 2 }, [3], cleric);
    expect(t.c('cleric').tempHp).toBe(12);
    replays(t);
  });

  it('Heal: 70 hit points and the end of blindness; Greater Invisibility outlasts an attack; Protection from Poison', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 100), 5, 1);
    t.do({ type: 'gm.set', targetId: 'g', set: { hp: 10 } }, [], GM);
    t.do({ type: 'effect.add', creatureId: 'g', conditions: ['blinded'] }, [], GM);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'heal', targets: ['g'] }, [], cleric);
    expect(t.c('g').hp).toBe(80);
    expect(t.c('g').conditions).not.toContain('blinded');
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'greater-invisibility', targets: ['ana'] }, [], cleric);
    t.start([5, 15, 1]);
    t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'shortbow' }, [2, 3], player('ana'));
    expect(t.c('ana').conditions).toContain('invisible');
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'protection-from-poison', targets: ['ana'] }, [], cleric);
    expect(t.c('ana').resist).toContain('poison');
    replays(t);
  });
});

describe('Protection from Energy, Fire Shield, Death Ward, Fly, Chain Lightning', () => {
  const CASTER: Spellcasting = {
    ...WIZARD,
    spells: ['protection-from-energy', 'fire-shield', 'death-ward', 'fly', 'chain-lightning'].map((x) => `srd51:spell:${x}`),
    slots: [0, 4, 3, 3, 3, 2, 1, 0, 0, 0],
  };

  it('Protection from Energy resists the type picked, and must be told which', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    expect(() => t.do({ type: 'cast', casterId: 'wiz', spellId: 'protection-from-energy', targets: ['ana'] }, [], wiz)).toThrow(/choose/);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'protection-from-energy', targets: ['ana'], variant: 'cold' }, [], wiz);
    expect(t.c('ana').resist).toContain('cold');
    replays(t);
  });

  it('Fire Shield: a melee hit burns the attacker back; the shield resists the other element', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g', 40), 2, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'fire-shield', variant: 'warm' }, [], wiz);
    expect(t.c('wiz').resist).toContain('cold');
    t.start([5, 15]);
    const hp = t.c('g').hp;
    const r = t.do({ type: 'attack', attackerId: 'g', targetId: 'wiz', attackId: t.c('g').attacks[0]!.id }, [19, 1, 4, 5], GM);
    expect(t.c('g').hp).toBe(hp - 9);
    expect(t.types(r).filter((x) => x === 'damage.dealt')).toHaveLength(2);
    replays(t);
  });

  it('Death Ward: the first drop to 0 stops at 1 and spends the ward', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 40), 3, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'death-ward', targets: ['ana'] }, [], wiz);
    t.do({ type: 'gm.set', targetId: 'ana', set: { hp: 2 } }, [], GM);
    t.start([5, 1, 15]);
    t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: t.c('g').attacks[0]!.id }, [19, 6], GM);
    expect(t.c('ana').hp).toBe(1);
    expect(t.c('ana').effects).toHaveLength(0);
    replays(t);
  });

  it('Fly: 60 ft of speed, over heights and ledges', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'fly', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').speedFt).toBe(60);
    expect(t.c('ana').climbing).toBe(true);
    replays(t);
  });

  it('Chain Lightning: leaps only to creatures within 30 ft of the first', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g', 80), 2, 4);
    t.monster(mob('goblin', 'g2', 80), 2, 2);
    t.monster(mob('goblin', 'g3', 80), 8, 1);
    t.start([15, 10, 5, 1]);
    expect(() => t.do({ type: 'cast', casterId: 'wiz', spellId: 'chain-lightning', targets: ['g', 'g3'] }, [], wiz)).toThrow(/within 30 ft/);
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'chain-lightning', targets: ['g', 'g2'] }, [...Array(10).fill(3), 5, 5], wiz);
    expect(ev(r, 'spell.cast')).toMatchObject({ targets: ['g', 'g2'] });
    replays(t);
  });
});

describe('Falling Stars', () => {
  it('starlight falls in a 15-ft radius: a Dexterity save, 2d4 radiant, half on a success', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: { ...WIZARD, spells: ['original:spell:falling-star'], slots: [0, 4, 3, 0, 0, 0, 0, 0, 0, 0] } });
    t.hero('ana', 2, 1);
    t.monster(mob('goblin', 'g', 20), 6, 1);
    t.monster(mob('goblin', 'g2', 20), 7, 4);
    t.start([15, 10, 5, 1]);
    /* A 2nd-level slot: 3d4 (3); the first goblin fails its save, the second makes it and takes half. Ana is outside. */
    const r = t.do({ type: 'cast', casterId: 'wiz', spellId: 'original:spell:falling-star', slot: 2, point: sq(7, 2) }, [1, 1, 1, 2, 20], wiz);
    expect(t.types(r)).not.toContain('attack.rolled');
    expect(t.c('g').hp).toBe(17);
    expect(t.c('g2').hp).toBe(19);
    expect(t.c('ana').hp).toBe(t.c('ana').maxHp);
    replays(t);
  });
});

describe('Enlarge/Reduce', () => {
  const CASTER: Spellcasting = { ...WIZARD, spells: ['srd51:spell:enlarge-reduce'], slots: [0, 4, 3, 0, 0, 0, 0, 0, 0, 0] };

  it('enlarges an ally at once; reduces an enemy that fails a Con save', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 3, 2);
    t.monster(mob('goblin', 'g', 20), 4, 2);
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'enlarge-reduce', targets: ['ana'] }, [], wiz);
    expect(t.c('ana').resize).toBe('enlarge');
    expect(t.c('ana').sizeFt).toBe(10);
    expect(saveContext(t.c('ana'), 'str').mode).toBe('advantage');
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    /* Enlarged: the longsword's 1d8 = 2, +3, and 1d4 = 3 more. */
    const hit = t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: 'longsword' }, [15, 2, 3], player('ana'));
    expect(ev(hit, 'damage.dealt')).toMatchObject({ total: 8 });
    t.do({ type: 'turn.end', creatureId: 'ana' }, [], player('ana'));
    t.do({ type: 'turn.end', creatureId: 'g' });
    /* On the goblin: a Con save (d20 2) fails; Ana's enlargement ends with the old concentration. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'enlarge-reduce', targets: ['g'] }, [2], wiz);
    expect(t.c('ana').resize).toBeNull();
    expect(t.c('ana').sizeFt).toBe(5);
    expect(t.c('g').resize).toBe('reduce');
    expect(saveContext(t.c('g'), 'str').mode).toBe('disadvantage');
    replays(t);
  });
});

describe('Aid', () => {
  const CASTER: Spellcasting = { ...CLERIC, spells: ['srd51:spell:aid'], slots: [0, 4, 3, 2, 0, 0, 0, 0, 0, 0] };

  it('raises up to three creatures’ maximum and current hit points, 5 more a slot level; not twice; gone when it ends', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('ana', 2, 1, { hp: 12 });
    t.monster(mob('goblin', 'g', 3), 3, 1);
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'aid', targets: ['cleric', 'ana', 'g'], slot: 3 }, [], cleric);
    /* A 3rd-level slot: +10. */
    expect(t.c('ana').maxHp).toBe(30);
    expect(t.c('ana').hp).toBe(22);
    expect(t.c('g').maxHp).toBe(13);
    expect(t.c('g').hp).toBe(13);
    /* Cast again at 2nd: the larger still counts, and no more hit points. */
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'aid', targets: ['ana'], slot: 2 }, [], cleric);
    expect(t.c('ana').maxHp).toBe(30);
    expect(t.c('ana').hp).toBe(22);
    /* Ended: the maximum falls back, and hit points above it with it. */
    for (const fx of [...t.board.creatures['ana']!.effects]) t.do({ type: 'effect.end', effectId: fx.id });
    expect(t.c('ana').maxHp).toBe(20);
    expect(t.c('ana').hp).toBe(20);
    replays(t);
  });
});

describe('Spiritual Weapon', () => {
  const CASTER: Spellcasting = { ...CLERIC, spells: ['srd51:spell:spiritual-weapon'], slots: [0, 4, 3, 3, 0, 0, 0, 0, 0, 0] };
  const HALL = ['######################', '#....................#', '#....................#', '#....................#', '######################'];
  const weaponOf = (t: Table) => Object.values(t.w.scene.monsters).find((m) => m.summon)!;

  it('appears as a token its caster runs and strikes as it appears; later it moves 20 ft and strikes as a bonus action; never an opportunity attack', () => {
    const t = new Table({ rows: HALL });
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'cleric', spellId: 'spiritual-weapon', point: sq(6, 1) }, cleric)).toBe('occupied');
    expect(t.refuse({ type: 'cast', casterId: 'cleric', spellId: 'spiritual-weapon', point: sq(2, 2), targets: ['g'] }, cleric)).toBe('out_of_range');
    /* Slot 3: 3 more hit points; the strike as it appears: d20 15 + 5 hits the goblin's AC 15, d8 6. */
    const r = t.do({ type: 'cast', casterId: 'cleric', spellId: 'spiritual-weapon', slot: 3, point: sq(5, 1), targets: ['g'] }, [15, 6], cleric);
    expect(t.types(r)).toEqual(expect.arrayContaining(['spell.cast', 'slot.used', 'token.placed', 'attack.rolled', 'damage.dealt']));
    const w = weaponOf(t);
    const mod = Math.floor((t.c('cleric').abilities.wis - 10) / 2);
    expect(w).toMatchObject({ name: 'Spiritual Weapon', hp: 18, maxHp: 18, ac: 13, controller: t.c('cleric').controller });
    expect(w.attacks[0]).toMatchObject({ toHit: 5, damage: [{ dice: '1d8', bonus: mod, type: 'force' }] });
    expect(t.w.scene.tokens[w.id]).toMatchObject({ side: 'party', art: 'builtin/spiritual-weapon.svg', pos: sq(5, 1) });
    expect(ev(r, 'attack.rolled')).toMatchObject({ attackerId: w.id, targetId: 'g' });
    expect(t.c('cleric').effects).toMatchObject([{ name: 'Spiritual Weapon', mods: { summon: w.id } }]);
    expect(t.c('cleric').turn.bonusUsed).toBe(true);
    expect(t.w.scene.combat!.order).not.toContain(w.id);
    /* Its bonus action is spent this turn. */
    expect(t.refuse({ type: 'summon.act', summonId: w.id, targetId: 'g' }, cleric, [10, 1])).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'cleric' }, [], cleric);
    /* The goblin walks off: the weapon takes no opportunity attack. */
    const walk = t.do({ type: 'move', creatureId: 'g', path: [sq(9, 1)] });
    expect(t.types(walk)).not.toContain('reaction.pending');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.refuse({ type: 'summon.act', summonId: w.id, point: sq(10, 1) }, cleric)).toBe('out_of_range');
    expect(t.refuse({ type: 'summon.act', summonId: w.id, targetId: 'g' }, cleric)).toBe('out_of_range');
    expect(t.refuse({ type: 'summon.act', summonId: w.id, point: sq(6, 1), targetId: 'g' }, ana)).toBe('forbidden');
    const go = t.do({ type: 'summon.act', summonId: w.id, point: sq(8, 1), targetId: 'g' }, [15, 3], cleric);
    expect(t.types(go)).toEqual(expect.arrayContaining(['summon.acted', 'attack.rolled']));
    expect(t.w.scene.tokens[w.id]!.pos).toEqual(sq(8, 1));
    expect(t.c('cleric').turn.bonusUsed).toBe(true);
    expect(t.c('cleric').turn.movementUsedFt).toBe(0);
    replays(t);
  });

  it('succeeds on every save; at 0 hit points it is gone, and so is the spell; when the spell ends, it goes', () => {
    const t = new Table();
    t.hero('cleric', 1, 1, { spellcasting: CASTER });
    t.hero('wiz', 1, 3, {
      spellcasting: { ...WIZARD, spells: ['srd51:spell:sacred-flame', 'srd51:spell:magic-missile'], slots: [0, 4, 3, 3, 3, 2, 0, 0, 0, 0] },
    });
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'spiritual-weapon', point: sq(4, 1) }, [], cleric);
    const w = weaponOf(t);
    const flame = t.do({ type: 'cast', casterId: 'wiz', spellId: 'sacred-flame', targets: [w.id] }, [5, 5], wiz);
    expect(ev(flame, 'save.rolled')).toMatchObject({ targetId: w.id, success: true, autoSuccess: true, roll: null });
    expect(t.w.scene.monsters[w.id]!.hp).toBe(15);
    /* Three darts of 4 + 1: 15, all it has. */
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'magic-missile', targets: [w.id, w.id, w.id] }, [4, 4, 4], wiz);
    expect(t.w.scene.tokens[w.id]).toBeUndefined();
    expect(t.c('cleric').effects).toEqual([]);
    /* Cast again; the GM ends it by hand: the weapon goes. */
    t.do({ type: 'cast', casterId: 'cleric', spellId: 'spiritual-weapon', point: sq(4, 1) }, [], cleric);
    const w2 = weaponOf(t);
    t.do({ type: 'effect.end', targetId: 'cleric', effectId: t.c('cleric').effects[0]!.id });
    expect(t.w.scene.tokens[w2.id]).toBeUndefined();
    replays(t);
  });
});

describe('a second class’s spells (multiclassing)', () => {
  it('a spell listed apart goes by its own attack bonus and save DC', () => {
    const t = new Table();
    const sc: Spellcasting = {
      ...CLERIC,
      spells: ['srd51:spell:fire-bolt', 'srd51:spell:sacred-flame'],
      bySpell: { 'srd51:spell:fire-bolt': { ability: 'int', saveDc: 16, attackBonus: 8 } },
    };
    t.hero('cleric', 1, 1, { spellcasting: sc });
    t.monster(mob('goblin', 'g'), 3, 1);
    const bolt = t.do({ type: 'cast', casterId: 'cleric', spellId: 'fire-bolt', targets: ['g'] }, [10, 1], cleric);
    expect(ev(bolt, 'attack.rolled')).toMatchObject({ toHit: 8 });
    const flame = t.do({ type: 'cast', casterId: 'cleric', spellId: 'sacred-flame', targets: ['g'] }, [1, 10], cleric);
    expect(ev(flame, 'save.rolled')).toMatchObject({ dc: CLERIC.saveDc });
  });
});

describe('Shield, a reaction cast at any moment (house rule)', () => {
  const MAGE: Spellcasting = { ...WIZARD, spells: ['srd51:spell:shield'], slots: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] };

  it("is cast on another's turn with the reaction: +5 AC until the start of the caster's next turn", () => {
    const t = new Table();
    t.monster(mob('goblin', 'g'), 6, 1);
    t.hero('wiz', 1, 1, { spellcasting: MAGE });
    /* The goblin first, then the wizard: cast in the goblin's turn, it lasts to the wizard's turn this round. */
    t.start([15, 5]);
    const ac = t.c('wiz').ac;
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'shield' }, [], wiz);
    expect(t.c('wiz').ac).toBe(ac + 5);
    expect(t.c('wiz').turn.reactionUsed).toBe(true);
    expect(t.c('wiz').slotsUsed[1]).toBe(1);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'shield' }, wiz)).toBe('no_action');
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('wiz').ac).toBe(ac);
    replays(t);
  });

  it("cast after the caster's turn, it lasts round to its next turn", () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: MAGE });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 5]);
    t.do({ type: 'turn.end', creatureId: 'wiz' }, [], wiz);
    const ac = t.c('wiz').ac;
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'shield' }, [], wiz);
    expect(t.c('wiz').ac).toBe(ac + 5);
    t.do({ type: 'turn.end', creatureId: 'g' });
    expect(t.c('wiz').ac).toBe(ac);
    expect(t.c('wiz').turn.reactionUsed).toBe(false);
    replays(t);
  });

  it('not while something waits, nor for someone else', () => {
    const t = new Table();
    t.monster(mob('goblin', 'g'), 6, 1);
    t.hero('wiz', 1, 1, { spellcasting: MAGE });
    t.start([15, 5]);
    expect(t.refuse({ type: 'cast', casterId: 'wiz', spellId: 'shield' }, player('bob'))).toBe('forbidden');
  });

  it('on its own turn too, with the reaction', () => {
    const t = new Table();
    t.hero('wiz', 1, 1, { spellcasting: MAGE });
    t.monster(mob('goblin', 'g'), 6, 1);
    t.start([15, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'shield' }, [], wiz);
    expect(t.c('wiz').turn.reactionUsed).toBe(true);
    expect(t.c('wiz').turn.actionUsed).toBe(false);
  });
});

describe('Shimmery Barbs (Graywatch original, reaction)', () => {
  const BARD: Spellcasting = { ...WIZARD, spells: ['original:spell:shimmery-barbs'], slots: [0, 4, 2, 0, 0, 0, 0, 0, 0, 0] };

  it("off its turn: the ally's next attack has advantage, the next attack against the ally disadvantage, each spent by its roll", () => {
    const t = new Table();
    t.monster(mob('goblin', 'g'), 3, 1);
    t.hero('ana', 2, 1);
    t.hero('wiz', 1, 3, { spellcasting: BARD });
    t.start([15, 10, 5]);
    t.do({ type: 'cast', casterId: 'wiz', spellId: 'original:spell:shimmery-barbs', targets: ['ana'] }, [], wiz);
    expect(t.c('wiz').turn.reactionUsed).toBe(true);
    expect(t.c('wiz').slotsUsed[2]).toBe(1);
    expect(t.c('ana')).toMatchObject({ edge: true, warded: true });
    /* The goblin swings at Ana: at disadvantage, and the ward is spent; the edge stays. */
    const g = t.c('g').attacks[0]!.id;
    const swing = ev(t.do({ type: 'attack', attackerId: 'g', targetId: 'ana', attackId: g }, [2, 18]), 'attack.rolled');
    expect(swing.disadvantage).toContain('target warded by Shimmery Barbs');
    expect(t.c('ana').warded).toBeUndefined();
    expect(t.c('ana').edge).toBe(true);
    /* Ana's own swing: with advantage, and that spends the rest. */
    t.do({ type: 'turn.end', creatureId: 'g' });
    const hit = ev(t.do({ type: 'attack', attackerId: 'ana', targetId: 'g', attackId: t.c('ana').attacks[0]!.id }, [2, 3], player('ana')), 'attack.rolled');
    expect(hit.advantage).toContain('Shimmery Barbs');
    expect(t.c('ana').edge).toBeUndefined();
    expect(t.c('ana').effects).toEqual([]);
    replays(t);
  });
});
