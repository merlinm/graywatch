/*
 * Events as lines of the table's log: the game's own log and the
 * campaign's Discord channel read the same. Each event also falls in a kind,
 * which the GM picks for Discord.
 */

import { spell, spellEntry } from './spells';
import { talent } from './talents/data';
import {
  ASPECT_NAMES,
  METAMAGIC_NAMES,
  OVERFLOW_NAMES,
  SHOT_NAME,
  SIGIL_NAME,
  SUBSTANCE_NAMES,
  type ArmourRoll,
  type Aspect,
  type EarnedBy,
  type Metamagic,
  type Shot,
  type Sigil,
  type Substance,
} from './types';

/** An attack's name in the log: a talent's own attack by the talent's. */
const attackWord = (id: string) => (id.startsWith('talent:') ? (talent(id.slice(7))?.name ?? id) : id);

/** An event as stored: its type, the stream it is on, and what it says. */
export interface LogEvent {
  type: string;
  streamId: string;
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  payload: Record<string, any>;
}

export type Names = (id: string) => string;

/** Who is behind a user id, and whether a creature's exact HP may be shown. */
export interface LogContext {
  name: Names;
  who: (userId: string) => string;
  exactHp: (creatureId: string) => boolean;
}

const rolled = (r: { expr: string; total: number; terms: { rolls?: number[]; kept?: number[] }[] }) => {
  const dice = r.terms.flatMap((t) => (t.rolls ? t.rolls.map((v, i) => (t.kept!.includes(i) ? `${v}` : `~${v}~`)) : []));
  return `${r.expr} → ${dice.length ? `[${dice.join(', ')}] = ` : ''}${r.total}`;
};

const fmtClock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const roll = (r: { rolls: number[]; mode: string } | null) =>
  r
    ? r.rolls.length > 1
      ? `${r.rolls.length > 2 ? '2×' : ''}${r.mode.endsWith('advantage') && !r.mode.endsWith('disadvantage') ? 'adv' : 'dis'} ${r.rolls.join('/')}`
      : `${r.rolls[0]}`
    : '—';
const spellName = (id: string) => spell(id)?.name ?? id;
/** "sneak-attack" → "Sneak Attack". */
const titled = (id: string) => id.replace(/(^|-)(\w)/g, (_, dash: string, c: string) => `${dash ? ' ' : ''}${c.toUpperCase()}`);

/** Why a hit earned extra damage, in brackets; nothing on attacks from before it was kept. */
const because = (why: EarnedBy | undefined, name: Names) =>
  !why ? '' : why.by === 'ally' ? ` (${name(why.allyId)} is beside the target)` : why.by === 'stealth' ? ' (from stealth)' : ' (advantage)';

/** Automatic reactions that the line of the attack they answer (or make) already tells. */
const IN_THE_ROLL = new Set(['Cutting Words', 'Guiding Star', 'Deflect Missiles', 'Riposte']);

/** The talents ruleset: what is in an attack's bonus besides its own. */
const noted = (notes: { name: string; value: number }[] | undefined) =>
  notes?.length ? ` (${notes.map((n) => `${n.name} ${n.value < 0 ? '−' : '+'}${Math.abs(n.value)}`).join(', ')})` : '';

/** The talents ruleset: what armour took off a hit. */
const stopped = (a: ArmourRoll | undefined) =>
  a?.stopped ? `, ${a.stopped} stopped by armour${a.rolls.length ? ` (${a.dice}: ${a.rolls.join(', ')})` : ''}` : '';

/** One line, or null for bookkeeping events that people need not read. */
export function logLine(e: LogEvent, ctx: LogContext): string | null {
  const { name, who } = ctx;
  const p = e.payload;
  switch (e.type) {
    case 'scene.created':
      return `Scene "${p.name}" created`;
    case 'time.advanced':
      return p.reason === 'gm' ? `${p.seconds} s pass (clock ${fmtClock(p.clock)})` : null;
    case 'scene.locked':
      return p.locked ? 'The GM locked the scene' : 'The GM unlocked the scene';
    case 'scene.engine':
      return p.on
        ? 'The GM turned the rules engine on: the server plays the rules again'
        : 'The GM turned the rules engine off: moves are free, dice are rolled by hand, and the GM rules on the rest';
    case 'scene.pathfinding':
      return p.on ? 'The GM turned pathfinding on: walls and heights hold again' : 'The GM turned pathfinding off: tokens go straight where they are put';
    case 'token.placed':
      /* A summon named for its caster already (a reflection) is not named for it twice. */
      return p.monster?.summon && !p.monster.name.startsWith(`${name(p.monster.summon.casterId)}'s`)
        ? `${name(p.monster.summon.casterId)}'s ${p.monster.name} appears`
        : `${p.monster?.name ?? name(p.token.id)} appears`;
    case 'token.removed':
      return `${name(p.tokenId)} is removed`;
    case 'combat.started':
      return `Combat! Initiative: ${(p.rolls as { creatureId: string; total: number }[])
        .sort((a, b) => b.total - a.total)
        .map((r) => `${name(r.creatureId)} ${r.total}`)
        .join(', ')}`;
    case 'cast.waiting':
      return `${name(p.wait.casterId)} casts ${p.wait.name}: waiting for the damage roll`;
    case 'cast.settled':
      return p.by === 'timeout'
        ? `Out of time: the server rolls ${name(p.casterId)}'s spell damage`
        : p.by === 'cancel'
          ? `${name(p.casterId)} calls off the spell`
          : null;
    case 'attack.waiting':
      return p.wait.stage === 'hit' ? `${name(p.wait.attackerId)} attacks ${name(p.wait.targetId)} with ${p.wait.name}: waiting for the roll` : null;
    case 'attack.settled':
      return p.by === 'timeout'
        ? `Out of time: the server rolls ${name(p.attackerId)}'s attack`
        : p.by === 'cancel'
          ? `${name(p.attackerId)} calls off the attack`
          : null;
    case 'death.prompted':
      return `${name(p.creatureId)} must make a death save: waiting for their roll`;
    case 'death.done':
      return p.by === 'timeout' ? `Out of time: the server rolls ${name(p.creatureId)}'s death save` : null;
    case 'initiative.prompted':
      return `Roll for initiative! Waiting for ${(p.wait.waiting as string[]).map(name).join(', ')}`;
    case 'initiative.rolled':
      return `${name(p.roll.creatureId)} rolls initiative: ${roll(p.roll.roll)}+${p.roll.bonus} = ${p.roll.total}${p.by === 'timeout' || p.by === 'gm' ? ' (rolled by the server)' : p.by === 'entered' ? ' (their own dice)' : ''}`;
    case 'combat.joined':
      return `${name(p.creatureId)} joins combat (initiative ${p.total})`;
    case 'combat.reordered':
      return p.creatureId ? `The GM moves ${name(p.creatureId)} in the initiative order` : 'The GM changes the initiative order';
    case 'combat.left':
      return `${name(p.creatureId)} leaves combat`;
    case 'encounter.created':
      return `Encounter "${p.encounter.name}" prepared`;
    case 'encounter.deleted':
    case 'encounter.updated':
      return null;
    case 'combat.ended':
      return 'Combat ends';
    case 'turn.started':
      return `Round ${p.round}: ${name(p.creatureId)}'s turn`;
    /* Moves show on the map; the log needn't count every step. */
    case 'moved':
      return null;
    case 'pushed':
      return p.ft > 0
        ? `${name(p.creatureId)} is ${p.pulled ? 'dragged' : 'pushed'} ${p.ft} ft${p.stoppedBy ? ` (stopped by ${p.stoppedBy})` : ''}`
        : `${name(p.creatureId)} isn't moved: ${p.stoppedBy} is in the way`;
    case 'summon.acted': {
      const ft = Math.round(Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y));
      return ft ? `${name(p.summonId)} flies ${ft} ft` : null;
    }
    case 'teleported':
      return `${name(p.creatureId)} vanishes in silver mist and steps out ${Math.round(Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y))} ft away`;
    case 'move.stopped':
      return `${name(p.creatureId)} stops: ${p.reason}`;
    case 'stood':
      return `${name(p.creatureId)} stands up`;
    case 'action.taken':
      return p.action === 'reload'
        ? `${name(p.creatureId)} loads two bolts into each crossbow again`
        : p.free
          ? `${name(p.creatureId)} ${p.action === 'dash' ? 'dashes' : 'disengages'} (Cunning Action, free)`
          : `${name(p.creatureId)} takes the ${p.action[0].toUpperCase() + p.action.slice(1)} action`;
    case 'help.given':
      return p.help.kind === 'attack'
        ? `${name(p.help.helperId)} helps against ${name(p.help.targetId)}: the next ally to attack it has advantage`
        : `${name(p.help.helperId)} helps ${name(p.help.targetId)}: advantage on their next check`;
    case 'help.ended':
      return null;
    case 'braced':
      return `${name(p.creatureId)} plants their feet for a Bracing Shot (no more moving this turn)`;
    case 'whirlwind.started':
      return `${name(p.creatureId)} spins into a Whirlwind against ${p.targets.map(name).join(', ')}`;
    case 'uses.spent':
      if (p.featureId === 'channel-divinity') return `${name(p.targetId)} channels divinity: ${p.reason}`;
      if (p.featureId === 'ki') return `${name(p.targetId)} spends ki on ${p.reason}`;
      /* The rest are told by their own lines (the spell cast, the die given, the slot made). */
      return null;
    case 'dryads.summoned':
      return `${name(p.creatureId)} sings up ${p.dryads.length === 1 ? 'a dryad' : `${p.dryads.length} dryads`}${p.wolves.length ? `, with ${p.wolves.length === 1 ? 'a dire wolf' : `${p.wolves.length} dire wolves`}` : ''}, for a minute`;
    case 'song.sung':
      return `${name(p.creatureId)} sings the ${p.song === 'wolf' ? 'Song of the Wolf: +2 to hit and damage beside a friend' : p.song === 'eagle' ? 'Song of the Eagle: +10 ft and 5 temporary HP at turn start' : 'Song of the Spring: 3 HP back at turn start'}, within 30 ft`;
    case 'flurry.begun':
    case 'technique.set':
      return null;
    case 'bell.tolled':
      return `${name(p.creatureId)} tolls the bell: ${p.targets.map((x: { id: string; rings: number }) => `${name(x.id)} (${x.rings} ring${x.rings === 1 ? '' : 's'})`).join(', ')}`;
    case 'bell.pealed':
      return `${name(p.creatureId)} rings the Great Bell${p.targets.length ? `: ${p.targets.map(name).join(', ')}` : ', and no foe is near'}`;
    case 'venom.bit':
      return `${name(p.creatureId)}'s strike carries venom into ${name(p.targetId)} (Venom Fang)`;
    case 'fangs.struck':
      return `${name(p.creatureId)} strikes out a thousand ways (Thousand Fangs)${p.targets.length ? `: ${p.targets.map(name).join(', ')}` : ', and no foe is in reach'}`;
    case 'school.used':
      return p.note ? `${name(p.creatureId)}'s ${p.name}: ${p.note}` : `${name(p.creatureId)} uses ${p.name}${p.targetId ? ` on ${name(p.targetId)}` : ''}`;
    case 'lantern.set':
      return p.open ? `${name(p.creatureId)} opens their inner lantern` : `${name(p.creatureId)} shutters their inner lantern`;
    case 'moth.darted':
      return `${name(p.creatureId)} darts at ${name(p.targetId)}, drawn by the blow on ${name(p.forId)} (Moth to the Flame)`;
    case 'lantern.flared':
      return `${name(p.creatureId)}'s lantern flares${p.targets.length ? `: ${p.targets.map(name).join(', ')}` : ', and no foe sees it'}`;
    case 'bronze.rang':
      return `${name(p.creatureId)}'s Bronze Body takes ${p.amount} off the blow and rings it back on ${name(p.attackerId)}`;
    case 'sanctuary.balked':
      return `${name(p.creatureId)} cannot bring themselves to harm ${name(p.targetId)} (Sanctuary) and turns aside`;
    case 'body.mended':
      return `${name(p.creatureId)} draws on Wholeness of Body: ${p.amount} hit points back`;
    case 'missile.deflected':
      return `${name(p.creatureId)} deflects the missile (Deflect Missiles), ${p.amount} damage less${p.caught ? ': caught whole' : ''}`;
    case 'fall.slowed':
      return `${name(p.creatureId)} lands on their feet (Slow Fall): not prone`;
    case 'mind.stilled':
      return `${name(p.creatureId)} stills their mind: no longer ${p.ended.join(' or ')}`;
    case 'shape.changed':
      return p.into
        ? `${name(p.creatureId)} takes the shape of ${/^[aeiou]/i.test(p.into as string) ? 'an' : 'a'} ${(p.into as string).toLowerCase()} (Wild Shape)`
        : `${name(p.creatureId)} returns to their own shape${p.reason ? ` (${p.reason as string})` : p.cost === 'bonus' ? ' (bonus action)' : ''}`;
    case 'awareness.sensed': {
      const kinds = (p.types as string[]).map((k) => (k === 'fey' ? 'fey' : k === 'undead' ? 'undead' : `${k}s`));
      return `${name(p.creatureId)} spends a level ${p.level} slot on Primeval Awareness (${p.level} minute${p.level === 1 ? '' : 's'}): ${kinds.length ? `senses ${kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : kinds[0]} nearby` : 'senses none of those kinds nearby'}; the GM adds any further off, within a mile`;
    }
    case 'wind.caught':
      return `${name(p.creatureId)} catches a Second Wind${p.cost === 'bonus' ? ' (bonus action)' : ''}`;
    case 'bonus.regained':
      return `${name(p.creatureId)} takes a second bonus action (Fast Hands)`;
    case 'action.surged':
      return p.source
        ? `${name(p.creatureId)} takes another action this turn (${p.source}), and pays for it: half speed until the end of their next turn`
        : `${name(p.creatureId)} surges: another action this turn`;
    case 'timeflux.started':
      return `${name(p.creatureId)} bends time: ${p.allies.length ? `${p.allies.map(name).join(', ')} hasted` : 'no ally near'}${p.foes.length ? `; ${p.foes.map(name).join(', ')} save or slow` : ''}, for a round`;
    case 'zone.added':
      if (p.zone.kind === 'orb') return `A ball of fire blazes up (${p.zone.name})`;
      if (p.zone.kind === 'cloud') return `A foul yellow cloud billows out (${p.zone.name}): start a turn inside and save, or retch`;
      return p.zone.kind === 'storm'
        ? `A storm cloud gathers (${p.zone.name})`
        : p.zone.kind === 'growth'
          ? p.zone.slipFt
            ? `Sleet glazes the ground with ice (${p.zone.name}): each 5 ft costs 10, and may bring a fall`
            : p.zone.everyFt
              ? `Thorns spring up hidden in the ground (${p.zone.name}): each 5 ft costs 10, and cuts`
              : `Plants grow thick and tangled (${p.zone.name}): each 5 ft costs 20`
          : null;
    case 'image.added': {
      /* Ground a spell lays. */
      const { source, effect } = p.image;
      if (!source || !effect) return null;
      if (effect.reel) return `A foul yellow cloud billows out (${source.name}): start a turn inside and save, or retch`;
      if (effect.slipDc) return `Sleet glazes the ground with ice (${source.name}): each 5 ft costs 10, and may bring a fall`;
      if (effect.thorns) return `Thorns spring up hidden in the ground (${source.name}): each 5 ft costs 10, and cuts`;
      return `Plants grow thick and tangled (${source.name}): each 5 ft costs ${5 * (1 + (effect.costFt ?? 0))}`;
    }
    case 'zone.removed':
      return p.reason === 'the GM cleared it' ? 'GM: the overgrown ground is cleared' : null;
    case 'action.lost':
      return `${name(p.creatureId)} loses its action, ${p.reason}`;
    case 'zone.moved':
      return 'The spell on the map moves';
    case 'attack.rolled': {
      /* A spell's weapon striking is named for the spell already: "Spiritual Weapon strikes Goblin". */
      const what = p.spellId && name(p.attackerId).startsWith(spellName(p.spellId)) ? 'strikes' : p.spellId ? spellName(p.spellId) : attackWord(p.attackId);
      const outcome = p.outcome === 'crit' ? 'CRITICAL HIT' : p.outcome === 'hit' ? 'hit' : 'miss';
      const how = p.followThrough
        ? 'Follow-Through: '
        : p.whirlwind
          ? 'whirls: '
          : p.ballet
            ? 'dances past: '
            : p.cleave
              ? 'cleaves on: '
              : p.ricochet
                ? 'ricochets: '
                : p.skewer
                  ? 'skewers on: '
                  : p.volley
                    ? 'storm of shafts: '
                    : p.nock
                      ? 'nocks and looses: '
                      : p.flurry
                        ? 'flurry of blows: '
                        : p.hasted
                          ? 'hasted: '
                          : '';
      /* Mirror Image: the d20 for a duplicate comes first; an attack that went to one is at the duplicate, and a hit destroys it. */
      const m = p.mirror as { natural: number; needed: number; images: number; struck: boolean } | undefined;
      const mirror = m ? `duplicates: ${m.natural} vs ${m.needed}+, ${m.struck ? 'a duplicate draws it' : 'not fooled'}; ` : '';
      const on = m?.struck ? `a duplicate of ${name(p.targetId)}` : name(p.targetId);
      const gone = m?.struck && p.outcome !== 'miss' ? `, the duplicate vanishes (${m.images - 1} left)` : '';
      return `${name(p.attackerId)} ${p.reaction ? 'reacts: ' : how}${what}${p.braced ? ' (braced)' : ''}${p.doubleLoaded ? ' (two bolts)' : ''}${p.backfire ? ' — the spell backfires' : ''}${p.highGround ? ` (from above, +${p.highGround})` : ''}${what === 'strikes' ? '' : ' at'} ${on}: ${mirror}${roll(p.roll)}+${p.toHit}${p.cut ? ` − ${p.cut.roll} (${name(p.cut.creatureId)}'s Cutting Words)` : ''}${p.inspired ? ` + ${p.inspired.roll} (inspired)` : ''}${p.partnered ? ` + ${p.partnered.roll} (Pas de Deux)` : ''}${p.guided ? ` + ${p.guided.bonus} (${name(p.guided.creatureId)}'s Guiding Star)` : ''} = ${p.total}${ctx.exactHp(p.targetId) || m?.struck ? ` vs AC ${p.targetAc}` : ''}, ${outcome}${gone}${p.roll.lucky ? ' (Lucky reroll)' : ''}${noted(p.notes)}${p.entered ? ' (their own dice)' : ''}${p.extras?.length ? `, with ${p.extras.map((x: string) => `${titled(x)}${because(p.why?.[x], name)}`).join(', ')}` : ''}`;
    }
    case 'save.rolled':
      return `${name(p.targetId)} ${p.ability.toUpperCase()} save${p.label ? ` (${p.label})` : ''}: ${p.autoSuccess ? 'succeeds automatically' : p.autoFail ? 'fails automatically' : `${roll(p.roll)}+${p.bonus}${p.inspired ? ` + ${p.inspired.roll} (inspired)` : ''}${p.luck ? ` + ${p.luck.roll} (${p.luck.name})` : ''} = ${p.total} vs DC ${p.dc}, ${p.success ? 'success' : 'failure'}${p.rerolled ? ` (${p.rerolled.name}: rolled again after ${roll(p.rerolled.roll)}+${p.bonus} = ${p.rerolled.total})` : ''}`}`;
    case 'spell.cast':
      return `${name(p.casterId)} casts ${spellName(p.spellId)}${p.slot ? ` (level ${p.slot})` : ''}${p.targets.length ? ` at ${p.targets.map(name).join(', ')}` : ''}${p.meta?.length ? `, ${(p.meta as Metamagic[]).map((m) => METAMAGIC_NAMES[m]).join(' and ')}` : ''}${p.points ? ` (${p.points} sorcery point${p.points === 1 ? '' : 's'})` : ''}${p.rite ? ', by Crimson Rite' : ''}${p.ritual ? ', as a ritual (ten minutes more)' : ''}${p.swift ? ', by Swift Change (no slot)' : ''}${p.via ? `, through ${name(p.via)}` : p.from ? ', through the reflection' : ''}${p.warded?.length ? `. A globe keeps it from ${(p.warded as string[]).map(name).join(', ')}` : ''}`;
    case 'save.prompted':
      return `${name(p.prompt.creatureId)} must make a ${p.prompt.ability.toUpperCase()} save (${p.prompt.label})`;
    case 'reaction.pending':
      return `${p.reaction.reactors.map(name).join(', ')} may react to ${name(p.reaction.moverId)}`;
    case 'reaction.answered':
      return p.answer.take ? null : `${name(p.creatureId)} lets it go`;
    case 'damage.dealt':
      return `${name(p.targetId)} takes ${p.total} damage${p.parts.length && !p.parts.every((d: { dice: string }) => d.dice === 'gm') ? ` (${p.parts.map((d: { applied: number; type: string; modifier: string }) => `${d.applied} ${d.type}${d.modifier !== 'none' ? `, ${d.modifier}` : ''}`).join(' + ')})` : ''}${stopped(p.armour)}${ctx.exactHp(p.targetId) ? `: ${p.hpAfter} HP left` : ''}`;
    case 'talent.used':
      return `${name(p.creatureId)} uses ${p.name}${p.cost === 'bonus' ? ' (bonus action)' : p.cost === 'none' ? ' (free)' : ''}${
        (p.targetIds as string[]).some((x) => x !== p.creatureId) ? ` on ${(p.targetIds as string[]).map(name).join(', ')}` : ''
      }`;
    case 'dice.rolled':
      return `${p.creatureId ? name(p.creatureId) : who(p.by)}${p.label ? `, ${p.label}` : ''}: ${rolled(p as never)}${p.entered ? ' (their own dice)' : ''}`;
    case 'roll.revealed':
      return `GM reveals${p.roll.label ? ` ${p.roll.label}` : ' a roll'}${p.roll.creatureId ? ` (${name(p.roll.creatureId)})` : ''}: ${rolled(p.roll)}`;
    case 'spell.shared':
      return `${p.creatureId ? name(p.creatureId) : who(p.by)} shares ${spellEntry(p.spellId)?.name ?? p.spellId}`;
    case 'guard.set':
      return p.allyId === null ? `${name(p.creatureId)} stops guarding (${p.name})` : `${name(p.creatureId)} guards ${name(p.allyId)} (${p.name})`;
    case 'reaction.used':
      if (p.guard) return `${name(p.creatureId)} steps in for ${name(p.forId)} (${p.name}, reaction)`;
      /* Told in the attack's own line. */
      if (IN_THE_ROLL.has(p.name)) return null;
      return `${name(p.creatureId)} reacts: ${p.name}${p.forId ? ` for ${name(p.forId)}` : ''}`;
    case 'feature.shared':
      return `${name(p.creatureId)} shares ${p.name}`;
    case 'feature.used': {
      const cost = p.cost === 'bonus' ? ' (bonus action)' : p.cost === 'reaction' ? ' (reaction)' : '';
      const spent = p.spent ? `, ${p.spent.amount} ${p.spent.of} spent` : '';
      const rolled = p.rolled ? ` Rolled ${p.rolled.total} on ${p.rolled.dice}: ${p.rolled.text}` : '';
      return `${name(p.creatureId)} uses ${p.name}${cost}${spent}: ${p.summary}${rolled}`;
    }
    case 'chat.said':
      return p.text;
    case 'lore.shared':
      return `GM reveals: ${p.title}`;
    case 'tempHp.gained':
      return `${name(p.targetId)} gains ${p.after - p.before} temporary HP (${p.source})`;
    case 'hp.healed': {
      /* What it actually healed: the maximum may stop it short of what was rolled or asked for. */
      const healed = p.hpAfter - p.hpBefore;
      const capped = healed < p.amount ? (p.roll ? ` (rolled ${p.amount}; at the maximum)` : ' (to the maximum)') : '';
      return `${name(p.targetId)} heals ${healed}${capped}${ctx.exactHp(p.targetId) ? `: ${p.hpAfter} HP` : ''}`;
    }
    case 'condition.added':
      return `${name(p.targetId)} is ${p.condition}`;
    case 'condition.removed':
      return `${name(p.targetId)} is no longer ${p.condition}`;
    case 'creature.downed':
      return p.dying ? `${name(p.creatureId)} falls, dying` : `${name(p.creatureId)} is down`;
    case 'death.save':
      return `${name(p.creatureId)} death save: ${p.roll ? roll(p.roll) : p.cause}${p.entered ? ' (their own dice)' : ''} (${p.successes} successes, ${p.failures} failures)`;
    case 'death.outcome':
      return p.outcome === 'stable' ? `${name(p.creatureId)} is stable` : `${name(p.creatureId)} dies`;
    case 'vitals.set':
      if (p.cause === 'owner') return `${name(p.targetId)}: ${p.reason}`;
      if (p.cause === 'effect') return `${name(p.targetId)} falls back to ${p.after.hp} HP (${p.reason})`;
    /* falls through */
    case 'token.set':
      if (Object.keys(p.after).length === 1 && 'light' in p.after && p.cause !== 'undo')
        return p.after.light
          ? `${name(p.targetId)} carries a light (${String(p.after.light).replace('-spell', ' spell')})`
          : `${name(p.targetId)} puts out the light`;
    /* falls through */
    case 'monster.set':
    case 'combat.set':
      if (e.type === 'token.set' && Object.keys(p.after).length === 1 && 'side' in p.after && p.cause !== 'undo')
        return `GM: ${name(p.targetId)} is now ${({ foe: 'an enemy', neutral: 'neutral', party: 'friendly' } as Record<string, string>)[String(p.after.side)] ?? p.after.side}`;
      /* Riding a piece the GM moved: the map shows it go. */
      if (p.reason === 'carried' && Object.keys(p.after).every((k) => k === 'pos')) return null;
      if (e.type === 'monster.set' && Object.keys(p.after).length === 1 && 'controller' in p.after)
        return p.after.controller ? `GM: ${who(p.after.controller)} now plays ${name(p.targetId)}` : `GM: takes ${name(p.targetId)} back`;
      return `${p.cause === 'undo' ? 'Undo' : 'GM'}: ${name(p.targetId)} ${Object.entries(p.after)
        .map(([k, v]) => `${k} ${JSON.stringify(v)}`)
        .join(', ')}${p.reason ? ` (${p.reason})` : ''}`;
    case 'inspiration.set':
      return `${name(e.streamId)} ${p.on ? 'has inspiration' : 'spends inspiration'}`;
    case 'uses.set':
      return `${name(e.streamId)}: ${String(p.featureId).replace(/-/g, ' ')}, ${p.used} used`;
    case 'hitDice.set':
      return `${name(e.streamId)}: ${p.left} hit dice left`;
    case 'character.levelledDown':
      return `${name(e.streamId)} goes back to level ${p.level}`;
    case 'character.rested': {
      const spent = p.spent as { die: number; rolls: number[]; healed: number } | undefined;
      const won = p.recovered as { name: string; levels: number[] } | undefined;
      return `${name(e.streamId)} takes a ${p.kind} rest${spent ? `, spends ${spent.rolls.length}d${spent.die} (${spent.rolls.join(', ')}) and regains ${spent.healed} hit points` : ''}${won ? `${spent ? ';' : ','} ${won.name} wins back ${won.levels.length === 1 ? 'a' : won.levels.length} spell slot${won.levels.length === 1 ? '' : 's'} (level ${won.levels.join(', ')})` : ''}`;
    }
    case 'effect.gained':
      if (p.effect.spellId === 'talent:memo') return null;
      if (p.effect.spellId === 'talent:wound') return `${name(p.targetId)} is wounded`;
      if (p.effect.mods?.mark) return `${name(p.effect.caster.id)} marks ${name(p.targetId)} (${p.effect.name})`;
      if (p.effect.mods?.touch) return null;
      /* Song of the Dryad: the dryads' coming and their songs have lines of their own. */
      if (p.effect.spellId === 'song-of-the-dryad' || p.effect.spellId === 'bardic-inspiration') return null;
      if (p.effect.mods?.smite) return `${name(p.targetId)}'s weapon gleams with radiance (${p.effect.name})`;
      if (p.effect.mods?.glowing) return `${name(p.targetId)} is branded and sheds light (${p.effect.name})`;
      return `${name(p.targetId)} is under ${p.effect.name}`;
    case 'mark.moved':
      return null;
    case 'dance.started':
      return `${name(p.creatureId)} dances the ${({ ballet: 'Ballet of the Warrior: no opportunity attacks this turn, and a strike at each enemy it comes within reach of', waltz: 'Waltz of the Mirror: attacks against it have disadvantage until its next turn, and a melee miss is answered with a riposte', tarantella: "Tarantella: +15 ft of speed this turn, through enemies' spaces, and each it tumbles through saves or falls prone", 'pas-de-deux': 'Pas de Deux' } as Record<string, string>)[p.dance]}${p.dance === 'pas-de-deux' && p.targetId ? ` with ${name(p.targetId)}: they swap places, and its next attack gains the inspiration die` : ''}`;
    case 'dance.passed':
      return null;
    case 'verse.sung':
      return `${name(p.creatureId)} sings the ${({ valor: 'Verse of Valor: weapon hits ring with 1d4 more thunder', swiftness: 'Verse of Swiftness: +10 ft of speed', resolve: 'Verse of Resolve: temporary hit points each turn, and courage against fear and charm' } as Record<string, string>)[p.verse]}, for 3 rounds`;
    case 'mask.donned':
      return `${name(p.creatureId)} puts on the ${({ devil: 'Mask of the Devil: foes within 30 ft save or are frightened', jester: 'Mask of the Jester: foes within 30 ft save or fall about laughing', myrmidon: 'Mask of the Myrmidon: allies within 30 ft are blessed and hit harder' } as Record<string, string>)[p.mask]}`;
    case 'font.used':
      return p.make
        ? `${name(p.creatureId)} shapes sorcery into a level ${p.make} spell slot (${p.points} sorcery points left)`
        : `${name(p.creatureId)} burns a level ${p.burn} spell slot into sorcery (${p.points} sorcery points)`;
    case 'weave.charged':
      return `${name(p.creatureId)}'s staff gathers the weave: Charge ${p.charge}${p.roll <= p.charge ? ` (d20 ${p.roll}: it overflows!)` : ` (d20 ${p.roll})`}`;
    case 'weave.overflow':
      return `${name(p.creatureId)}'s staff overflows, ${p.charge} Charge lost: ${OVERFLOW_NAMES[p.result - 1]} (d6 ${p.rolls.join(' and ')})`;
    case 'weave.discharged':
      return `${name(p.creatureId)} discharges the staff: ${p.charge}d6 ${p.damageType}`;
    case 'offering.given':
      return `${name(p.creatureId)} opens their wounds as an offering (${p.amount} piercing)${p.healed.length ? `: ${p.healed.map(name).join(', ')} regain${p.healed.length === 1 ? 's' : ''} ${p.amount} hit points` : ''}`;
    case 'hands.laid':
      return p.cured
        ? `${name(p.creatureId)} lays on hands: ${name(p.targetId)}'s poison is cured`
        : `${name(p.creatureId)} lays on hands: ${name(p.targetId)} regains ${p.amount} hit points`;
    case 'divine.sensed': {
      const found = (['celestial', 'fiend', 'undead'] as const).filter((k) => p.sensed[k] > 0).map((k) => `${p.sensed[k]} ${k}${p.sensed[k] === 1 ? '' : 's'}`);
      return `${name(p.creatureId)} reaches out with Divine Sense: ${found.length ? `${found.join(', ')} within 60 ft` : 'nothing celestial, fiendish or undead within 60 ft'}`;
    }
    case 'unholy.turned':
      return `${name(p.creatureId)} presents the holy symbol: ${p.name}${p.targets.length ? ` (${p.targets.map(name).join(', ')} must save)` : ', but nothing answers'}`;
    case 'divinity.channeled':
      return `${name(p.creatureId)} channels divinity: ${p.name}`;
    case 'brace.struck':
      return `${name(p.targetId)} runs onto ${name(p.creatureId)}'s braced weapon`;
    case 'weapon.effected':
      return `${name(p.creatureId)} uses ${p.name}`;
    case 'defend.shifted':
      return `${name(p.creatureId)} turns ${p.amount} of the weapon's bonus to defence (Defending)`;
    case 'wounds.bled':
      return `${name(p.creatureId)}'s ${p.wounds === 1 ? 'wound bleeds' : `${p.wounds} wounds bleed`} (Wounding)`;
    case 'raged':
      return `${name(p.creatureId)} ${p.feral ? 'rages at once, surprised or not (Feral Instinct)' : p.frenzy ? 'flies into a frenzied rage' : 'flies into a rage'}`;
    case 'rage.fed':
    case 'reckless.struck':
    case 'frenzy.struck':
      return p.type === 'reckless.struck' ? `${name(p.creatureId)} attacks recklessly` : null;
    case 'rage.stopped':
      return `${name(p.creatureId)} lets the rage go`;
    case 'arc.leapt':
      return `Lightning leaps from ${name(p.fromId)} to ${name(p.toId)} (Arc Strike)`;
    case 'storm.ridden':
      return `${name(p.creatureId)} rides the lightning`;
    case 'storm.called':
      return `${name(p.creatureId)} calls a bolt down on ${name(p.targetId)} (Eye of the Storm)`;
    case 'sigil.kindled':
      return `${name(p.creatureId)} kindles the ${SIGIL_NAME[p.sigil as Sigil]} sigil`;
    case 'sigil.released':
      return `${name(p.creatureId)}'s ${SIGIL_NAME[p.sigil as Sigil]} sigil goes dark in a burst`;
    case 'shaft.nocked': {
      const shots = (p.shots as Shot[]).map((s) => SHOT_NAME[s]).join(' and ');
      return p.fated ? `${name(p.creatureId)} nocks the Fated Shaft${shots ? ` (${shots})` : ''}` : `${name(p.creatureId)} nocks a marked shaft: ${shots}`;
    }
    case 'volley.loosed':
      return `${name(p.creatureId)} looses a Storm of Shafts`;
    case 'waymark.linked':
      return `${name(p.creatureId)} strings a ${p.as === 'tether' ? 'tether' : 'tripwire'} between two waymarks`;
    case 'pin.pulled':
      return `${name(p.creatureId)} ${p.success ? 'pulls free of the stake' : 'strains at the stake, still pinned'} (Strength ${p.total} vs DC ${p.dc})`;
    case 'bash.struck':
      return `${name(p.creatureId)} slams a shield into ${name(p.targetId)} (Shield Bash)`;
    case 'stand.taken':
      return `${name(p.creatureId)} will not fall, and dares every foe near to come (Last Stand)`;
    case 'wounds.shared':
      return `${name(p.creatureId)} takes ${p.amount} of ${name(p.forId)}'s wounds (Shared Wounds)`;
    case 'cleave.struck':
      return `${name(p.creatureId)} cleaves on from ${name(p.fromId)} into ${name(p.targetId)} (Cleave)`;
    case 'momentum.gained':
      return `${name(p.creatureId)} presses on, ${p.ft} ft more and slipping every guard this turn (Momentum)`;
    case 'reap.struck':
      return p.sure
        ? `${name(p.creatureId)} reaps ${name(p.targetId)}, marked past saving (Reap)`
        : `${name(p.creatureId)} swings to reap ${name(p.targetId)} (Reap)`;
    case 'ram.struck':
      return `${name(p.creatureId)} drives into ${name(p.targetId)} like a ram (Battering Ram)`;
    case 'sun.struck':
      return `${name(p.targetId)} glows with ${name(p.creatureId)}'s sunlight (Sunstrike)`;
    case 'sun.flared':
      return `${name(p.creatureId)} flares like the noon sun (Solar Flare)`;
    case 'green.grown':
      return `the green comes after ${name(p.creatureId)}'s fire: ${name(p.targetId)} is mended (Green After Fire)`;
    case 'phoenix.rose':
      return `${name(p.creatureId)} bursts into flame and rises again (Phoenix Seed)`;
    case 'stone.fell':
      return `the ground heaves around ${name(p.creatureId)} (Stonefall)`;
    case 'aspect.taken':
      return `${name(p.creatureId)} takes on ${(p.aspects as Aspect[]).map((a) => ASPECT_NAMES[a]).join(' and ')} (Aspect of the Wild)`;
    case 'swarm.called':
      return `${name(p.creatureId)} calls ${p.swarms.length === 1 ? 'a swarm' : `${p.swarms.length} swarms`} of bees (Call the Swarm)`;
    case 'swarm.commanded':
      return null;
    case 'defense.braced':
      return `${name(p.targetId)} reads ${name(p.creatureId)}'s next blows (Multiattack Defense)`;
    case 'substance.used': {
      const sub = p.substance as Substance;
      return sub === 'quickwater' || sub === 'steelblood'
        ? `${name(p.creatureId)} drinks ${SUBSTANCE_NAMES[sub]}`
        : p.struck
          ? `${SUBSTANCE_NAMES[sub]} goes into the wound: Con save, or ${sub === 'dreamless' ? 'incapacitated' : 'half speed and no reactions'} until the end of its next turn`
          : `${name(p.creatureId)} coats their weapon with ${SUBSTANCE_NAMES[sub]}`;
    }
    case 'vanished':
      return `${name(p.creatureId)} vanishes (Vanishing Trick)`;
    case 'stance.taken':
      return `${name(p.creatureId)} takes a guarded stance: +2 AC until their next turn`;
    case 'mist.walked':
      return `${name(p.creatureId)} steps into the mist (Mistwalk)`;
    case 'ghost.shot':
      return `${name(p.creatureId)}'s shot comes out of nowhere at ${name(p.targetId)} (Ghost Shot)`;
    case 'crossing.taken':
      return `${name(p.creatureId)} and ${name(p.targetId)} trade places (Crossing)`;
    case 'storm.surged':
      return `${name(p.creatureId)} calls up a storm surge`;
    case 'earth.shaken':
      return `${name(p.creatureId)} slams the ground and it breaks (Earthshaker)`;
    case 'intimidated':
      return `${name(p.creatureId)} glares down ${name(p.targetId)} (Intimidating Presence)`;
    case 'chain.bound':
      return `${name(p.creatureId)} casts a binding chain at ${name(p.targetId)}`;
    case 'healing.denied':
      return `${name(p.targetId)} can't regain hit points: ${name(p.byId)}'s Aura of Shackles holds it`;
    case 'nova.burst':
      return `${name(p.creatureId)} flares into a nova${p.foes.length ? `: ${p.foes.map(name).join(', ')} must save` : ''}`;
    case 'wounds.borne':
      return `${name(p.creatureId)} bears ${name(p.forId)}'s wounds (Bear Their Wounds)`;
    case 'rewound':
      return `${p.source}: the glass turns, and the ${p.amount} damage that would have dropped ${name(p.creatureId)} never lands`;
    case 'shadows.merged':
      return `${name(p.creatureId)} melts into the shadows`;
    case 'pet.called':
      return p.made ? `${name(p.creatureId)} calls up ${name(p.petId)}` : `${name(p.creatureId)} calls ${name(p.petId)} back`;
    case 'pet.dismissed':
      return `${name(p.creatureId)} sends ${name(p.petId)} away`;
    case 'familiar.struck':
      return `${name(p.creatureId)} gives up an attack: ${name(p.familiarId)} strikes at ${name(p.targetId)}`;
    case 'glass.stepped':
      return `${name(p.creatureId)} steps through the glass, trading places with the reflection`;
    case 'reflection.shattered':
      return `${name(p.creatureId)}'s reflection bursts into shards`;
    case 'hp.paid':
      return `${name(p.targetId)} pays ${p.amount} HP: ${p.reason}`;
    case 'weave.siphoned':
      return `${name(p.creatureId)} siphons the staff's ${p.charge} Charge into a level ${p.level} spell slot`;
    case 'inspired':
      return `${name(p.casterId)} inspires ${name(p.targetId)} (Bardic Inspiration, ${p.die})`;
    case 'spell.repeated':
      return `${name(p.casterId)} reaches for ${name(p.targetId)} again (${spell(p.spellId)?.name ?? 'a spell'})`;
    case 'effect.lost':
      if (/-(memo|near)-/.test(p.effectId)) return null;
      if (p.reason === 'the smite struck' || p.reason === 'a new song' || p.reason === 'the inspiration was spent') return null;
      return `${name(p.targetId)} is free of an effect (${p.reason})`;
    case 'concentration.ended':
      return `${name(p.targetId)} stops concentrating (${p.reason})`;
    case 'action.undone':
      return `Undone: ${p.label}`;
    case 'scene.doorSet':
      return p.open ? 'GM: a door opens' : 'GM: a door shuts';
    case 'object.added':
      return `GM: places a ${String(p.object.name).toLowerCase()}`;
    case 'object.removed':
      return p.adopted ? null : 'GM: takes a light away';
    case 'object.set':
      return p.after.lit === true ? 'A light is lit' : p.after.lit === false ? 'A light goes out' : 'GM: moves a light';
    case 'fog.set':
      return p.on ? 'GM: fog of war covers the map' : 'GM: the fog of war lifts';
    case 'fog.paused':
      return p.paused ? 'GM: the fog stays put for now' : 'GM: the fog clears as you explore again';
    case 'fog.reset':
      return 'GM: the fog covers everything again';
    case 'scene.rollsOff':
      return p.player
        ? 'GM: the server rolls every roll for now'
        : p.manual
          ? 'GM: no typed dice for now; players press Roll'
          : "GM: players' rolls are back to their own choices";
    case 'scene.rolls':
      return "GM: the campaign's roll settings changed";
    case 'scene.lit':
      return `GM: the light is now ${p.level === 'dark' ? 'darkness' : p.level}`;
    case 'gm.massed': {
      const n = (p.creatureIds as string[]).length;
      const whom = p.label ?? `${n} creature${n === 1 ? '' : 's'}`;
      return `GM: ${whom}: ${p.op === 'heal' ? `+${p.amount} HP` : p.op === 'damage' ? `−${p.amount} HP` : p.op === 'one' ? 'down to 1 HP' : 'downed'}`;
    }
    case 'monster.scaled':
      /* The GM's own business: those who see the monster's numbers (the GM) read it. */
      if (!ctx.exactHp(p.targetId)) return null;
      return `GM: ${name(p.targetId)} is ${p.steps === 0 ? 'back as it was made' : `${Math.abs(p.steps)} step${Math.abs(p.steps) === 1 ? '' : 's'} ${p.steps > 0 ? 'tougher' : 'weaker'}`}`;
    case 'timer.set':
      return p.timer.shown ? `GM: a timer, ${p.timer.name}, ${Math.round((p.timer.endsAt - p.timer.startedAt) / 1000)} s` : null;
    case 'scene.paced':
      return p.pct === 100 ? 'GM: walking back to normal speed' : `GM: walks out of combat at ${p.pct}% speed`;
    case 'timer.cleared':
    case 'screen.fx':
    case 'piece.carried':
    case 'screen.dark':
    case 'screen.gloom':
      return null;
    default:
      return null;
  }
}

/** What a line of the log is about, for choosing what goes to Discord. */
export const LOG_KINDS = [
  { kind: 'chat', label: 'Chat', title: 'What people say at the table' },
  { kind: 'rolls', label: 'Dice rolled by hand', title: 'The dice roller and /r rolls (secret rolls once revealed)' },
  { kind: 'attacks', label: 'Attack rolls', title: 'Every attack the rules roll, hit or miss' },
  { kind: 'saves', label: 'Saving throws', title: 'Saves against spells and effects, and death saves' },
  { kind: 'damage', label: 'Damage and healing', title: 'Damage taken, healing and temporary HP' },
  { kind: 'spells', label: 'Spells and effects', title: 'Spells cast, effects gained and lost, concentration' },
  { kind: 'conditions', label: 'Conditions', title: 'Prone, grappled, frightened and the rest, on and off' },
  { kind: 'turns', label: 'Turns', title: '"Round 2: Ash\'s turn"' },
  { kind: 'combat', label: 'Combat', title: 'Combat starting and ending, creatures joining, falling and dying' },
  { kind: 'other', label: 'Everything else', title: "Actions, features, the GM's changes, lights, doors, fog, rests" },
] as const;
export type LogKind = (typeof LOG_KINDS)[number]['kind'];
export const LOG_KIND_IDS: readonly LogKind[] = LOG_KINDS.map((k) => k.kind);

const KIND_OF: Record<string, LogKind> = {
  'chat.said': 'chat',
  'dice.rolled': 'rolls',
  'roll.revealed': 'rolls',
  'attack.rolled': 'attacks',
  'talent.used': 'attacks',
  'save.rolled': 'saves',
  'save.prompted': 'saves',
  'death.save': 'saves',
  'death.prompted': 'saves',
  'attack.waiting': 'attacks',
  'cast.waiting': 'spells',
  'cast.settled': 'spells',
  'attack.settled': 'attacks',
  'death.done': 'saves',
  'damage.dealt': 'damage',
  'hp.healed': 'damage',
  'tempHp.gained': 'damage',
  'spell.cast': 'spells',
  'spell.repeated': 'spells',
  'effect.gained': 'spells',
  'effect.lost': 'spells',
  'concentration.ended': 'spells',
  'image.added': 'spells',
  'zone.added': 'spells',
  'zone.removed': 'spells',
  'zone.moved': 'spells',
  'condition.added': 'conditions',
  'condition.removed': 'conditions',
  'turn.started': 'turns',
  'initiative.prompted': 'combat',
  'initiative.rolled': 'combat',
  'combat.started': 'combat',
  'combat.joined': 'combat',
  'combat.left': 'combat',
  'combat.ended': 'combat',
  'combat.reordered': 'combat',
  'reaction.used': 'attacks',
  'guard.set': 'attacks',
  'creature.downed': 'combat',
  'death.outcome': 'combat',
};

/** The kind of line an event makes. */
export const logKind = (type: string): LogKind => KIND_OF[type] ?? 'other';
