/*
 * The talents of a Graywatch character on the map: what each takes, whether
 * it can be used now, and how many creatures are clicked for it. The engine
 * rules on the rest as it is used.
 */
import { talents, type Creature } from '@graywatch/engine';
import type { Special } from './specials';

const KIND: Record<string, string> = { 'at-will': 'At will', activated: 'Back on a short rest', long: 'Back on a long rest' };

/** How many creatures are clicked for it: foes first, then friends. */
export function talentPicks(use: talents.TalentUse): { foes: number; friends: number } {
  const foes = use.area ? (use.area.from === 'user' ? 0 : 1) : use.attack || use.foes || use.save || use.hit ? (use.foes ?? 1) : 0;
  const friends = use.allies ? (use.allies.count === 'all' ? 0 : use.allies.count) : use.hold?.on === 'ally' ? 1 : 0;
  return { foes, friends };
}

export function talentActs(c: Creature, offTurn: string | null): Special[] {
  const st = c.talents;
  if (!st) return [];
  return st.taken.flatMap((id): Special[] => {
    const t = talents.talent(id);
    if (!t) return [];
    const linked = talents.linkMet(t, st.ranks);
    const use = talents.useOf(id, linked);
    if (!use) return [];
    const { foes, friends } = talentPicks(use);
    const cost = use.cost ?? 'action';
    const count = foes + friends;
    return [
      {
        key: `talent-${id}`,
        name: t.name,
        cost: cost === 'none' ? 'free' : cost,
        title: `${t.kind === 'free' ? `Free ${t.price ?? ''}`.trim() : (KIND[t.kind] ?? '')}. ${t.text}${linked && t.link ? ` ${t.link.text}` : ''}`,
        why: offTurn ?? talents.talentRefused(null, c, id),
        ...(count
          ? { pick: { kind: 'talent' as const, talentId: id, name: t.name, foes, friends, targets: [] } }
          : { intent: { type: 'talent.use', creatureId: c.id, talentId: id, targetIds: [] } }),
      },
    ];
  });
}
