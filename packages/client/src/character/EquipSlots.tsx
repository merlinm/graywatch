/*
 * What the character has on, as boxes: the weapon sets (the one in hand
 * lit), then a box for each place on the body. Clicking a box picks what
 * goes there; clicking a set's name takes it in hand.
 */

import { useState } from 'react';
import { SRD_CONTENT, baseItem, throwOnly, type CharacterSheet, type Wield, type WornSlot } from '@graywatch/engine';
import { gearAlerts, what, type GearAlert } from './ArmorAlarm';

export const GLYPH = {
  melee: 'M20 4l-1 4.5-8 8-3.5-3.5 8-8zM5.5 13.5l5 5M8 16l-4 4',
  ranged: 'M6 3c8 1 14 7 15 15M6 3l15 15M3 21l11-11M10 10h4v4',
  thrown: 'M21 3l-2.5 5.5-6 6-3-3 6-6zM9.5 14.5l-2 2M2 10h5M3 14h3.5M5 18h3',
  unarmed:
    'M7 12V8a1.5 1.5 0 0 1 3 0v3M10 11V6.5a1.5 1.5 0 0 1 3 0V11M13 11V7.5a1.5 1.5 0 0 1 3 0V12M16 12v-2a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-1.5A5.5 5.5 0 0 1 6 14.5V13a1.5 1.5 0 0 1 3 0',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  head: 'M5 15a7 7 0 0 1 14 0v4h-4v-4H9v4H5zM12 8V5',
  neck: 'M6 3c0 6 3 9 6 9s6-3 6-9M12 12v2M12 14a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z',
  shoulders: 'M9 3h6l4 18H5zM9 3l3 5 3-5M12 8v13',
  armor: 'M8 3l4 2 4-2 4 4-3 2v12H7V9L4 7zM12 5v16',
  /* A gauntlet: cuff, back of the hand, fingers together, thumb out. */
  hands: 'M7 21v-4h9v4M7 17l-1-7 1.5-5.5h2L10 9l.5-5h2l.3 5 .7-4.5h2L15 10l2-2.5 1.8 1L16 17',
  waist: 'M3 10h18v4H3zM10 8.5h4v7h-4z',
  feet: 'M8 3h5v9l6 3.5V20H6v-4.5l2-3z',
  ring: 'M12 10a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM10 4h4l1.5 3L12 9.5 8.5 7z',
};

export const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

/* Each place on the body, and what goes there. */
const BODY: { id: WornSlot | 'armor'; name: string; about: string }[] = [
  { id: 'head', name: 'Head', about: 'Helms, hats, circlets, headbands, goggles and magic eyes.' },
  { id: 'neck', name: 'Neck', about: 'Amulets, necklaces, periapts, medallions, brooches and scarabs.' },
  { id: 'shoulders', name: 'Shoulders', about: 'Cloaks, capes, mantles, robes and wings.' },
  {
    id: 'armor',
    name: 'Body',
    about: 'Body armor: light, medium or heavy. Without proficiency, or the Strength heavy armor asks, it still counts, with penalties.',
  },
  { id: 'hands', name: 'Hands', about: 'Gloves, gauntlets and bracers.' },
  { id: 'waist', name: 'Waist', about: 'Belts.' },
  { id: 'feet', name: 'Feet', about: 'Boots and slippers.' },
  { id: 'ring', name: 'Ring', about: 'A ring on each hand: two at most.' },
];

type Sheet = CharacterSheet;
type Item = Sheet['items'][number];
type WeaponSet = 'melee' | 'ranged' | 'thrown';
/** Put on or take off: a weapon into the set named. */
export type EquipFn = (item: string, on: boolean, as?: WeaponSet) => void;

export function EquipSlots({
  sheet,
  live,
  onHand,
  onEquip,
  onRules,
}: {
  sheet: Sheet;
  live: boolean;
  onHand(h: Wield): void;
  onEquip: EquipFn;
  /** Opens the rules for an item used against them. */
  onRules(alerts: GearAlert[]): void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const items = sheet.items;
  const name = (id?: string) => (id ? (items.find((i) => i.id === id)?.name ?? id) : undefined);
  /* One of a kind: as the plain weapon it was made from. */
  const weapon = (id: string) => SRD_CONTENT.weapons.find((w) => w.id === baseItem(id));
  const wield = sheet.wield ?? { hand: 'unarmed' as const, melee: [], ranged: [], thrown: [] };
  const shield = items.find((i) => i.kind === 'shield' && i.equipped);
  const armor = items.find((i) => i.kind === 'armor' && i.equipped);
  const weapons = items.filter((i) => i.kind === 'weapon');

  /* Each box: what fills it, what could, and the set a weapon put there joins. */
  type Box = { key: string; label: string; glyph: string; item?: string; choices: Item[]; set?: WeaponSet; empty?: string; about: string };
  const sets: { id: WeaponSet; label: string; boxes: Box[] }[] = [
    {
      id: 'melee',
      label: 'Melee',
      boxes: [
        {
          key: 'main',
          label: 'Main hand',
          glyph: GLYPH.melee,
          item: wield.melee[0],
          choices: weapons.filter((i) => weapon(i.id)?.kind === 'melee'),
          set: 'melee',
          about: 'The weapon you swing when the melee set is in hand. A two-handed one takes both hands, and sets the shield aside.',
        },
        {
          key: 'off',
          label: 'Off hand',
          glyph: wield.melee[1] ? GLYPH.melee : GLYPH.shield,
          item: wield.melee[1] ?? shield?.id,
          /* A shield, or a second light weapon beside a light one. */
          choices: [
            ...items.filter((i) => i.kind === 'shield'),
            ...(wield.melee[0] && weapon(wield.melee[0])?.properties.includes('light')
              ? weapons.filter((i) => weapon(i.id)?.kind === 'melee' && weapon(i.id)?.properties.includes('light'))
              : []),
          ],
          set: 'melee',
          empty: 'a shield, or a second light weapon',
          about: 'A shield (+2 AC), or a second light weapon beside a light one: its strike is a bonus action after the Attack action.',
        },
      ],
    },
    {
      id: 'ranged',
      label: 'Ranged',
      boxes: [
        {
          key: 'ranged',
          label: 'Ranged',
          glyph: GLYPH.ranged,
          item: wield.ranged[0],
          choices: weapons.filter((i) => weapon(i.id)?.kind === 'ranged' && !throwOnly(weapon(i.id)!)),
          set: 'ranged',
          about: 'A bow, crossbow or sling, for when the ranged set is in hand. Shooting with one in both hands sets the shield aside.',
        },
      ],
    },
    {
      id: 'thrown',
      label: 'Thrown',
      boxes: [
        {
          key: 'thrown',
          label: 'Thrown',
          glyph: GLYPH.thrown,
          item: wield.thrown?.[0],
          choices: weapons.filter((i) => weapon(i.id)?.properties.includes('thrown')),
          set: 'thrown',
          about: 'What you throw when the thrown set is in hand: darts, javelins, or a dagger or handaxe readied to throw. It may also be your melee weapon.',
        },
      ],
    },
  ];
  const worn = (slot: WornSlot) => items.filter((i) => i.slot === slot && i.equipped).map((i) => i.id);
  const body: Box[] = BODY.flatMap((b) =>
    b.id === 'armor'
      ? [
          {
            key: 'armor',
            label: 'Body',
            glyph: GLYPH.armor,
            item: armor?.id,
            choices: items.filter((i) => i.kind === 'armor'),
            empty: 'no armor',
            about: b.about,
          },
        ]
      : b.id === 'ring'
        ? [0, 1].map((n) => ({
            key: `ring${n}`,
            label: `Ring ${n + 1}`,
            glyph: GLYPH.ring,
            item: worn('ring')[n],
            /* Rings not already on the other hand. */
            choices: items.filter((i) => i.slot === 'ring' && !(i.equipped && i.id !== worn('ring')[n])),
            about: b.about,
          }))
        : [{ key: b.id, label: b.name, glyph: GLYPH[b.id], item: worn(b.id)[0], choices: items.filter((i) => i.slot === b.id), about: b.about }],
  );
  const all = [...sets.flatMap((s) => s.boxes), ...body];
  const shown = all.find((b) => b.key === (pick ?? hover));
  /* A pair of the same weapon reads "Dagger ×2"; two different ones "Dagger & Handaxe". */
  const setName = (s: WeaponSet) => {
    const ids = wield[s] ?? [];
    return ids.length === 2 && ids[0] === ids[1] ? `${name(ids[0])} ×2` : ids.map((id) => name(id)).join(' & ');
  };
  const handName = wield.hand === 'unarmed' ? 'Unarmed strike' : setName(wield.hand) || 'nothing';
  const asSet = (b: Box, id: string | undefined) => (b.set && items.find((i) => i.id === id)?.kind === 'weapon' ? b.set : undefined);

  const put = (b: Box, id: string | null) => {
    setPick(null);
    if (id) {
      /* A ring put on in a box another ring fills: that one comes off first. */
      if (b.key.startsWith('ring') && b.item && b.item !== id) onEquip(b.item, false);
      onEquip(id, true, asSet(b, id));
    } else if (b.item) onEquip(b.item, false, asSet(b, b.item));
  };

  const box = (b: Box) => (
    <button
      key={b.key}
      type="button"
      className={`eq-box${b.item ? ' full' : ''}${pick === b.key ? ' picking' : ''}`}
      aria-label={`${b.label}: ${name(b.item) ?? 'empty'}`}
      title={`${b.label}: ${name(b.item) ?? b.empty ?? 'empty'}. ${b.about}`}
      onMouseEnter={() => setHover(b.key)}
      onMouseLeave={() => setHover(null)}
      onFocus={() => setHover(b.key)}
      disabled={!live}
      onClick={() => setPick(pick === b.key ? null : b.key)}
    >
      <Glyph d={b.glyph} />
    </button>
  );

  return (
    <div className="eq">
      <div className="eq-sets" role="group" aria-label="Weapon sets: the lit one is in hand">
        {sets
          .filter((s) => s.boxes.some((b) => b.item || b.choices.length))
          .map((s) => (
            <div key={s.id} className={`eq-set${wield.hand === s.id ? ' on' : ''}`}>
              <button
                type="button"
                className="eq-set-head"
                title={wield.hand === s.id ? `In hand: ${setName(s.id) || 'nothing'}` : `Take in hand: ${setName(s.id) || 'nothing readied'}`}
                aria-pressed={wield.hand === s.id}
                disabled={!live}
                onClick={() => wield.hand !== s.id && setName(s.id) && onHand(s.id)}
              >
                <Glyph d={GLYPH[s.id]} />
                {s.label}
              </button>
              <div className="eq-row">{s.boxes.map(box)}</div>
            </div>
          ))}
      </div>
      <div className="eq-body" role="group" aria-label="Worn">
        {body.map(box)}
      </div>
      <div className="eq-caption">
        {shown ? (
          <>
            <b>{shown.label}:</b> {name(shown.item) ?? <i>{shown.empty ?? 'empty'}</i>}
          </>
        ) : (
          <>
            <b>In hand:</b> {handName}
          </>
        )}
      </div>
      {pick && shown && (
        <ul className="eq-pick" role="menu">
          <li className="eq-about">{shown.about}</li>
          {shown.choices.map((i) => {
            const alerts = gearAlerts(sheet, i.id);
            return (
              <li key={i.id}>
                <button type="button" className={shown.item === i.id ? 'on' : ''} onClick={() => put(shown, i.id)}>
                  {i.name}
                </button>
                {alerts.length > 0 && (
                  <button
                    type="button"
                    className="eq-alarm"
                    aria-label={`${i.name}: ${alerts.map(what).join(', ')}: what applies`}
                    title={`${i.name}: ${alerts.map(what).join(', ')}. Click for what applies.`}
                    onClick={() => onRules(alerts)}
                  >
                    !
                  </button>
                )}
              </li>
            );
          })}
          {shown.item && (
            <li>
              <button type="button" className="eq-off" onClick={() => put(shown, null)}>
                Take off
              </button>
            </li>
          )}
          {!shown.choices.length && <li className="muted small">Nothing carried goes here.</li>}
        </ul>
      )}
    </div>
  );
}
