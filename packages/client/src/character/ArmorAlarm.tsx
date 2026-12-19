/*
 * Armor worn against the rules: without proficiency, or without the
 * Strength it asks. The sheet allows it and says so loudly, at the top of
 * the inventory and beside the item; a click shows the rules the player
 * plays by, which the sheet does not apply for them.
 */

import { useEffect } from 'react';
import { SRD_CONTENT, baseItem, type ArmorAlert, type CharacterSheet } from '@graywatch/engine';

/** What is against the rules about an item: armor's, or a weapon held without proficiency. */
export type GearAlert = ArmorAlert | { item: string; name: string; kind: 'weapon' };

export const what = (a: GearAlert) => (a.kind === 'strength' ? `needs Strength ${a.need}` : 'not proficient');

/** What would be against the rules about an item, were it worn or wielded: for the list of what can go in a slot. */
export function gearAlerts(sheet: CharacterSheet, id: string): GearAlert[] {
  const name = sheet.items.find((x) => x.id === id)?.name ?? id;
  const w = SRD_CONTENT.weapons.find((x) => x.id === baseItem(id));
  if (w) return sheet.weaponProf.includes(w.category) || sheet.weaponProf.includes(w.id) ? [] : [{ item: id, name, kind: 'weapon' }];
  const a = SRD_CONTENT.armor.find((x) => x.id === baseItem(id));
  if (!a) return [];
  const out: GearAlert[] = [];
  if (!sheet.armorProf.includes(a.category)) out.push({ item: id, name, kind: 'proficiency' });
  const dwarf = sheet.features.some((f) => f.id === 'dwarf-speed');
  if (a.strength > sheet.abilities.str && !dwarf) out.push({ item: id, name, kind: 'strength', need: a.strength });
  return out;
}

/** The alarm beside the inventory's Add button: an icon only, loud in colour. */
export function ArmorAlarm({ alerts, onOpen }: { alerts: GearAlert[]; onOpen(): void }) {
  const items = [...new Set(alerts.map((a) => a.name))];
  return (
    <button
      type="button"
      className="armor-alarm"
      aria-label={`${items.join(' and ')} worn against the rules: what applies`}
      title={`${items.join(' and ')} worn against the rules: ${[...new Set(alerts.map(what))].join(', ')}. Click for what applies.`}
      onClick={onOpen}
    >
      !
    </button>
  );
}

/** The small mark beside the item itself. */
export function ArmorBadge({ alerts, onOpen }: { alerts: GearAlert[]; onOpen(): void }) {
  return (
    <button type="button" className="armor-badge" title={`Worn against the rules: ${alerts.map(what).join(', ')}. Click for what applies.`} onClick={onOpen}>
      ! rules
    </button>
  );
}

/** The rules the player plays by while wearing it. */
export function ArmorRulesModal({ alerts, str, onClose }: { alerts: GearAlert[]; str: number; onClose(): void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const unskilled = alerts.filter((a) => a.kind === 'proficiency');
  const weapons = alerts.filter((a) => a.kind === 'weapon');
  const heavy = alerts.find((a): a is ArmorAlert => a.kind === 'strength');
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hp-modal armor-rules" role="dialog" aria-label="Armor worn against the rules">
        <h2>{weapons.length && weapons.length === alerts.length ? 'A weapon used without proficiency' : 'Gear used against the rules'}</h2>
        {unskilled.length > 0 && (
          <section>
            <h3>Not proficient with {unskilled.map((a) => a.name).join(' or ')}</h3>
            <ul>
              <li>
                <b>Disadvantage</b> on every ability check, saving throw and attack roll that uses <b>Strength or Dexterity</b>.
              </li>
              <li>
                <b>No spellcasting</b> while wearing it.
              </li>
            </ul>
          </section>
        )}
        {weapons.length > 0 && (
          <section>
            <h3>Not proficient with {weapons.map((a) => a.name).join(' or ')}</h3>
            <ul>
              <li>
                <b>No proficiency bonus</b> on attack rolls with it. The sheet already counts this.
              </li>
            </ul>
          </section>
        )}
        {heavy && (
          <section>
            <h3>
              {heavy.name} asks for Strength {heavy.need}; yours is {str}
            </h3>
            <ul>
              <li>
                Your <b>speed is 10 feet less</b> while wearing it. The sheet already counts this.
              </li>
            </ul>
          </section>
        )}
        <p className="muted small">
          {unskilled.length || heavy
            ? "The armor's AC counts in full. Rolls and spells don't apply the rest for you: play by it at the table, or ask your GM. Take it off to clear this."
            : 'You can still use it: you just hit less often.'}
        </p>
        <div className="hp-buttons">
          <button type="button" className="primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
