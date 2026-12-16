/*
 * Armor worn against the rules: without proficiency, or without the
 * Strength it asks. The sheet allows it and says so loudly, at the top of
 * the inventory and beside the item; a click shows the rules the player
 * plays by, which the sheet does not apply for them.
 */

import { useEffect } from 'react';
import type { ArmorAlert } from '@graywatch/engine';

const what = (a: ArmorAlert) => (a.kind === 'proficiency' ? 'not proficient' : `needs Strength ${a.need}`);

/** The banner at the top of the inventory. */
export function ArmorAlarm({ alerts, onOpen }: { alerts: ArmorAlert[]; onOpen(): void }) {
  const items = [...new Set(alerts.map((a) => a.name))];
  return (
    <button type="button" className="armor-alarm" onClick={onOpen}>
      <span className="armor-alarm-icon" aria-hidden>
        !
      </span>
      <span>
        <b>{items.join(' and ')}</b> worn against the rules: {[...new Set(alerts.map(what))].join(', ')}. <u>What applies</u>
      </span>
    </button>
  );
}

/** The small mark beside the item itself. */
export function ArmorBadge({ alerts, onOpen }: { alerts: ArmorAlert[]; onOpen(): void }) {
  return (
    <button type="button" className="armor-badge" title={`Worn against the rules: ${alerts.map(what).join(', ')}. Click for what applies.`} onClick={onOpen}>
      ! rules
    </button>
  );
}

/** The rules the player plays by while wearing it. */
export function ArmorRulesModal({ alerts, str, onClose }: { alerts: ArmorAlert[]; str: number; onClose(): void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const unskilled = alerts.filter((a) => a.kind === 'proficiency');
  const heavy = alerts.find((a) => a.kind === 'strength');
  return (
    <div className="hp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hp-modal armor-rules" role="dialog" aria-label="Armor worn against the rules">
        <h2>Armor worn against the rules</h2>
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
          The armor's AC counts in full. Rolls and spells don't apply the rest for you: play by it at the table, or ask your GM. Take it off to clear this.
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
