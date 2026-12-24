/*
 * A character sheet drawn from a derived CharacterSheet: the live preview
 * beside the editor. It reads only the sheet, so drafts, finished characters
 * and next-level previews all look the same.
 */

import { ABILITIES, SRD_CONTENT, spellEntry, type CharacterSheet } from '@graywatch/engine';
import { classSubText, nameOf } from '../home/Home';
import { NoProf } from './NoProf';
import { GwFacts } from './Talents';

const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const ABILITY_SHORT: Record<string, string> = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
const label = (id: string) =>
  SRD_CONTENT.skills.find((s) => s.id === id)?.name ??
  SRD_CONTENT.languages.find((s) => s.id === id)?.name ??
  SRD_CONTENT.tools.find((s) => s.id === id)?.name ??
  SRD_CONTENT.weapons.find((s) => s.id === id)?.name ??
  id.replace(/^srd51:\w+:/, '').replace(/-/g, ' ');

export function SheetPreview({ sheet, caption }: { sheet: CharacterSheet; caption?: string }) {
  const skills = Object.entries(sheet.skills).filter(([, s]) => s.proficient);
  return (
    <div className="sheet-preview" aria-label="Character sheet preview">
      {caption && <div className="preview-caption">{caption}</div>}
      <h2>{sheet.name || 'Unnamed character'}</h2>
      <div className="muted">
        Level {sheet.level} {[sheet.subrace ?? nameOf(sheet.race), classSubText(sheet)].filter(Boolean).join(' ') || '—'}
        {sheet.backgroundName && ` · ${sheet.backgroundName}`}
      </div>
      <div className="vitals">
        <div>
          <b>{sheet.maxHp}</b>
          <span>max HP</span>
        </div>
        <div title={sheet.ac.breakdown}>
          <b>{sheet.ac.value}</b>
          <span>AC</span>
        </div>
        <div>
          <b>{sheet.speedFt} ft</b>
          <span>speed</span>
        </div>
        <div>
          <b>{fmt(sheet.initiative)}</b>
          <span>init</span>
        </div>
        <div>
          <b>{fmt(sheet.profBonus)}</b>
          <span>prof</span>
        </div>
      </div>
      <div className="ability-grid">
        {ABILITIES.map((a) => (
          <div key={a} className="ability">
            <span>{ABILITY_SHORT[a]}</span>
            <b>{fmt(sheet.mods[a])}</b>
            <small>{sheet.abilities[a]}</small>
            <small className={sheet.saveProfs.includes(a) ? 'prof' : ''}>save {fmt(sheet.saves[a])}</small>
          </div>
        ))}
      </div>
      <GwFacts sheet={sheet} />
      <h3>Skills</h3>
      <p>
        {skills.length ? skills.map(([id, s]) => `${label(id)} ${fmt(s.bonus)}${s.expertise ? ' (expertise)' : ''}`).join(', ') : 'none'}
        <br />
        <span className="muted">Passive Perception {sheet.passivePerception}</span>
      </p>
      <h3>Attacks{(sheet.attacksPerAction ?? 1) > 1 ? ` (${sheet.attacksPerAction} per action)` : ''}</h3>
      <ul className="plain">
        {sheet.attacks.map((a) => (
          <li key={a.id}>
            <b>{a.name}</b>
            {a.notProficient && <NoProf />} {fmt(a.toHit)} · {a.damage.map((d) => `${d.dice}${d.bonus ? fmt(d.bonus) : ''} ${d.type}`).join(' + ')}
            <span className="muted"> · {a.kind === 'ranged' && a.rangeFt ? `${a.rangeFt[0]}/${a.rangeFt[1]} ft` : `${a.reachFt ?? 5} ft`}</span>
          </li>
        ))}
      </ul>
      {sheet.features.length > 0 && (
        <>
          <h3>Features</h3>
          <ul className="plain features">
            {sheet.features.map((f) => (
              <li key={f.id}>
                <b>{f.name}</b>
                {f.uses ? ` (${f.uses.max}/${f.uses.per} rest)` : ''}. {f.summary}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Proficiencies</h3>
      <p className="small">
        <b>Armor:</b> {sheet.armorProf.join(', ') || 'none'}
        <br />
        <b>Weapons:</b> {sheet.weaponProf.map(label).join(', ') || 'none'}
        <br />
        <b>Tools:</b> {sheet.tools.map(label).join(', ') || 'none'}
        <br />
        <b>Languages:</b> {sheet.languages.map(label).join(', ') || 'none'}
        {sheet.darkvisionFt > 0 && (
          <>
            <br />
            <b>Darkvision</b> {sheet.darkvisionFt} ft
          </>
        )}
      </p>
      {sheet.spellcasting && (
        <>
          <h3>Spells</h3>
          <p className="small">
            <b>Save DC</b> {sheet.spellcasting.saveDc}, <b>attack</b> {sheet.spellcasting.attackBonus >= 0 ? '+' : ''}
            {sheet.spellcasting.attackBonus}
            {sheet.spellcasting.slots.some((n) => n > 0) && (
              <>
                {' '}
                · <b>slots</b>{' '}
                {sheet.spellcasting.slots
                  .map((n, l) => (l > 0 && n > 0 ? `${n}×${l}` : ''))
                  .filter(Boolean)
                  .join(', ')}
              </>
            )}
            {sheet.cantrips.length > 0 && (
              <>
                <br />
                <b>Cantrips:</b> {sheet.cantrips.map((id) => spellEntry(id)?.name ?? id).join(', ')}
              </>
            )}
            {sheet.casting?.always.length ? (
              <>
                <br />
                <b>Always prepared:</b> {sheet.casting.always.map((id) => spellEntry(id)?.name ?? id).join(', ')}
              </>
            ) : null}
            {sheet.casting?.spellbook.length ? (
              <>
                <br />
                <b>{sheet.casting.prepares === 'known' ? 'Spells known' : 'Spellbook'}:</b>{' '}
                {sheet.casting.spellbook.map((id) => spellEntry(id)?.name ?? id).join(', ')}
              </>
            ) : null}
          </p>
        </>
      )}
      {sheet.items.length > 0 && (
        <>
          <h3>Equipment</h3>
          <p className="small">{sheet.items.map((i) => (i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(', ')}</p>
        </>
      )}
    </div>
  );
}
