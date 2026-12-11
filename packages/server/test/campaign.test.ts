import { mapFromRows, scriptedRng, type CharacterBuild, type CharacterIntent } from '@lanternhold/engine';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate';
import { createCharacter, loadCharacter, loadEncounter, runTemplate, submitCharacterIntent, submitIntent, verifyStream } from '../src/store';

const url = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/lanternhold_test?host=/tmp';
const pool = new pg.Pool({ connectionString: url, max: 8 });
let gm: string, alice: string, bob: string, campaign: string, other: string;

const build = (): CharacterBuild => ({
  race: 'srd51:race:dwarf',
  subrace: 'srd51:subrace:hill-dwarf',
  classId: 'srd51:class:fighter',
  background: 'srd51:background:acolyte',
  abilities: { method: 'standard-array', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  choices: {
    'race/tool': ['smiths-tools'],
    'class/skills': ['athletics', 'perception'],
    'class/style': ['defense'],
    'class/equip-1': ['chain'],
    'class/equip-2': ['weapon-shield'],
    'class/equip-2=weapon-shield/weapon': ['srd51:weapon:battleaxe'],
    'class/equip-3': ['handaxes'],
    'class/equip-4': ['explorers'],
    'background/languages': ['elvish', 'giant'],
  },
  details: { name: 'Brannoc' },
});

const act = (characterId: string, userId: string, intent: CharacterIntent, extra: { rolls?: number[]; intentId?: string } = {}) =>
  submitCharacterIntent(pool, { characterId, userId, intent, intentId: extra.intentId ?? randomUUID(), ...(extra.rolls ? { rng: scriptedRng(extra.rolls) } : {}) });

beforeAll(async () => {
  await pool.query('drop schema public cascade; create schema public');
  await migrate(pool);
  [gm, alice, bob] = (await pool.query<{ id: string }>(`insert into users (display_name) values ('GM'), ('Alice'), ('Bob') returning id`)).rows.map((r) => r.id) as [string, string, string];
  campaign = (await pool.query<{ id: string }>(`insert into campaigns (name, created_by) values ('The Sunken Crypt', $1) returning id`, [gm])).rows[0]!.id;
  other = (await pool.query<{ id: string }>(`insert into campaigns (name, created_by) values ('Elsewhere', $1) returning id`, [gm])).rows[0]!.id;
  await pool.query(`insert into campaign_members values ($1, $2, 'gm'), ($1, $3, 'player'), ($4, $2, 'gm'), ($4, $3, 'player')`, [campaign, gm, alice, other]);
});
afterAll(() => pool.end());

describe('characters on the account', () => {
  it('drafts, finalizes and stores the derived sheet', async () => {
    const { characterId } = await createCharacter(pool, { userId: alice, name: 'Brannoc' });
    const draft = await pool.query('select status, preview from characters where id = $1', [characterId]);
    expect(draft.rows[0].status).toBe('draft');
    expect(draft.rows[0].preview.pending.map((p: { id: string }) => p.id)).toContain('race');

    expect(await act(characterId, bob, { type: 'character.saveDraft', build: build() })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await act(characterId, alice, { type: 'character.saveDraft', build: build() })).toMatchObject({ ok: true });
    const saved = (await pool.query('select preview from characters where id = $1', [characterId])).rows[0].preview;
    expect(saved).toMatchObject({ complete: true, pending: [], errors: [] });

    expect(await act(characterId, alice, { type: 'character.finalize' })).toMatchObject({ ok: true });
    const row = (await pool.query(`select status, name, level, sheet->'ac'->>'value' as ac, preview from characters where id = $1`, [characterId])).rows[0];
    expect(row).toEqual({ status: 'active', name: 'Brannoc', level: 1, ac: '19', preview: null });
    expect(await verifyStream(pool, 'character', characterId)).toEqual({ ok: true, events: 3 });
  });

  it('rolls ability scores once; a retried request returns the same roll', async () => {
    const { characterId } = await createCharacter(pool, { userId: alice, name: 'Roller' });
    const intentId = randomUUID();
    const rolls = Array(24).fill(3);
    const first = await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls, intentId });
    const retry = await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls: Array(24).fill(6), intentId });
    expect(retry).toMatchObject({ ok: true, replayed: true });
    expect(retry.ok && retry.events[0]!.payload).toEqual(first.ok && first.events[0]!.payload);
    expect(await act(characterId, alice, { type: 'character.rollAbilities' }, { rolls })).toMatchObject({ ok: false, code: 'invalid' });
    expect((await loadCharacter(pool, characterId))!.rolled!.sets.map((s) => s.total)).toEqual([9, 9, 9, 9, 9, 9]);
  });
});

describe('campaigns', () => {
  let characterId: string;

  beforeAll(async () => {
    ({ characterId } = await createCharacter(pool, { userId: alice, name: 'Brannoc' }));
    await act(characterId, alice, { type: 'character.saveDraft', build: build() });
    await act(characterId, alice, { type: 'character.finalize' });
  });

  it('attaches with GM approval, one campaign at a time', async () => {
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: 'not-a-uuid' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: campaign })).toMatchObject({ ok: true });
    const status = async () => (await pool.query('select campaign_id, status from campaign_characters where character_id = $1 order by attached_at', [characterId])).rows;
    expect(await status()).toEqual([{ campaign_id: campaign, status: 'pending' }]);

    expect(await act(characterId, alice, { type: 'character.attach', campaignId: other })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await act(characterId, alice, { type: 'character.approve' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await act(characterId, gm, { type: 'character.approve' })).toMatchObject({ ok: true });
    expect(await status()).toEqual([{ campaign_id: campaign, status: 'approved' }]);

    // The database enforces it too, whatever the application does.
    await expect(pool.query(`insert into campaign_characters (campaign_id, character_id, status) values ($1, $2, 'approved')`, [other, characterId])).rejects.toThrow(/campaign_characters_one_active/);
  });

  it('runs a library encounter template with the party at their current HP', async () => {
    const map = mapFromRows(['##########', '#........#', '#..,,....#', '#..##....#', '#........#', '##########']);
    const mapId = (await pool.query<{ id: string }>(`insert into maps (owner_id, name, width, height, terrain) values ($1, 'Crypt hall', $2, $3, $4) returning id`, [gm, map.width, map.height, map.terrain])).rows[0]!.id;
    const placements = [
      { ref: 'srd51:monster:goblin', id: 'g1', x: 6, y: 1 },
      { ref: 'goblin', id: 'g2', x: 7, y: 4, name: 'Goblin archer', hidden: true },
    ];
    const templateId = (await pool.query<{ id: string }>(`insert into encounter_templates (owner_id, map_id, name, placements) values ($1, $2, 'Goblin ambush', $3) returning id`, [gm, mapId, JSON.stringify(placements)])).rows[0]!.id;
    const adventureId = (await pool.query<{ id: string }>(`insert into adventures (campaign_id, title, position) values ($1, 'Into the crypt', 1) returning id`, [campaign])).rows[0]!.id;
    const sceneId = (await pool.query<{ id: string }>(`insert into scenes (adventure_id, title, position, map_id, template_id) values ($1, 'The hall', 1, $2, $3) returning id`, [adventureId, mapId, templateId])).rows[0]!.id;

    await expect(runTemplate(pool, { campaignId: campaign, userId: alice, templateId, sceneId, party: [] })).rejects.toThrow(/only the GM/);
    const { encounterId } = await runTemplate(pool, { campaignId: campaign, userId: gm, templateId, sceneId, party: [{ characterId, x: 1, y: 1 }] });

    const rows = (await pool.query('select id, name, kind, controller, hp, ac from combatants where encounter_id = $1 order by id', [encounterId])).rows;
    expect(rows).toEqual([
      { id: 'g1', name: 'Goblin', kind: 'monster', controller: null, hp: 7, ac: 15 },
      { id: 'g2', name: 'Goblin archer', kind: 'monster', controller: null, hp: 7, ac: 15 },
      { id: `pc-${characterId.slice(0, 8)}`, name: 'Brannoc', kind: 'character', controller: alice, hp: 14, ac: 19 },
    ]);
    const enc = (await pool.query('select scene_id, template_id from encounters where id = $1', [encounterId])).rows[0];
    expect(enc).toEqual({ scene_id: sceneId, template_id: templateId });
    expect((await loadEncounter(pool, encounterId))!.combatants.g2!.hidden).toBe(true);

    const start = await submitIntent(pool, { encounterId, intentId: randomUUID(), userId: gm, intent: { type: 'encounter.start' } });
    expect(start.ok).toBe(true);
    expect(await verifyStream(pool, 'encounter', encounterId)).toMatchObject({ ok: true });
  });

  it('players can leave, and then join another campaign', async () => {
    expect(await act(characterId, alice, { type: 'character.detach', reason: 'new table' })).toMatchObject({ ok: true });
    expect(await act(characterId, alice, { type: 'character.attach', campaignId: other })).toMatchObject({ ok: true });
    const rows = (await pool.query('select campaign_id, status from campaign_characters where character_id = $1 order by attached_at', [characterId])).rows;
    expect(rows).toEqual([
      { campaign_id: campaign, status: 'left' },
      { campaign_id: other, status: 'pending' },
    ]);
    expect(await verifyStream(pool, 'character', characterId)).toMatchObject({ ok: true });
  });
});
