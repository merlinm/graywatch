/* The GM edits a monster's stats, in or out of combat: name, AC, hit points and speed, sent as one gm.set. */

import type { Creature } from '@graywatch/engine';
import { useState } from 'react';

export function MonsterEdit({ creature, submit, onDone }: { creature: Creature; submit(intent: object): Promise<boolean>; onDone(): void }) {
  const [f, setF] = useState({
    name: creature.name,
    ac: String(creature.ac),
    hp: String(creature.hp),
    maxHp: String(creature.maxHp),
    speedFt: String(creature.speedFt),
  });
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.currentTarget.value }) });
  const set: Record<string, string | number> = {};
  if (f.name.trim() && f.name.trim() !== creature.name) set.name = f.name.trim();
  for (const k of ['ac', 'hp', 'maxHp', 'speedFt'] as const) {
    const n = Number(f[k]);
    if (f[k] !== '' && Number.isInteger(n) && n !== creature[k]) set[k] = n;
  }
  const changed = Object.keys(set).length > 0;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changed && (await submit({ type: 'gm.set', targetId: creature.id, set }))) onDone();
  };
  return (
    <form className="npc-edit" onSubmit={save}>
      <label className="wide">
        Name
        <input {...field('name')} maxLength={120} />
      </label>
      <label>
        AC
        <input type="number" min={0} {...field('ac')} />
      </label>
      <label>
        HP
        <input type="number" min={0} {...field('hp')} />
      </label>
      <label>
        Max HP
        <input type="number" min={1} {...field('maxHp')} />
      </label>
      <label>
        Speed (ft)
        <input type="number" min={0} step={5} {...field('speedFt')} />
      </label>
      <div className="buttons wide">
        <button className="primary" disabled={!changed}>
          Save
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
