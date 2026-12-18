/*
 * A campaign's guide for its GM: the places worth a look on its maps, what
 * is coming, the people in it and its puzzles. The GM keeps it on the
 * campaign page and reads it in play in the GM HUD; built-in campaigns
 * bring theirs. Everything ties to a map by the scene's name, and to a
 * token by the NPC's name.
 */

/** A place on a map worth the GM's attention: a rectangle in feet, and what is there to do. */
export interface GuideArea {
  id: string;
  /** The scene (map) it is on, by name. */
  scene: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Things to do and find there (Markdown). */
  todo: string;
}

/** Something that is coming: when, and what happens. */
export interface GuideEvent {
  id: string;
  title: string;
  /** When it comes, in words ("the second night", "once the ford is crossed"). */
  when: string;
  details: string;
  done: boolean;
  /** The events it comes after, by id: it waits until they are done. */
  after: string[];
}

/** Someone the party meets: who they are, and how they talk. */
export interface GuideNpc {
  id: string;
  /** As the token is named. */
  name: string;
  /** Where they are met, by scene name; empty: anywhere. */
  scene: string;
  /** In a few words: "the reeve of Millrace". */
  role: string;
  /** What the GM knows of them; the GM adds to it in play. */
  info: string;
  /** How they speak, what they say and what they hold back. */
  dialog: string;
}

/** A puzzle: how it is put to the players, its answer and its hints. */
export interface GuidePuzzle {
  id: string;
  name: string;
  scene: string;
  details: string;
  solution: string;
  hints: string;
}

export interface CampaignGuide {
  areas: GuideArea[];
  events: GuideEvent[];
  npcs: GuideNpc[];
  puzzles: GuidePuzzle[];
}

export const GUIDE_LIMITS = { items: 300, name: 120, text: 8000, id: 64 };

export const emptyGuide = (): CampaignGuide => ({ areas: [], events: [], npcs: [], puzzles: [] });

export class GuideError extends Error {}

const str = (v: unknown, what: string, max: number, needed = false): string => {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new GuideError(`${what} is text`);
  const s = v.trim();
  if (needed && !s) throw new GuideError(`${what} is needed`);
  if (s.length > max) throw new GuideError(`${what} is at most ${max} characters`);
  return s;
};

const ft = (v: unknown, what: string, min: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > 2000) throw new GuideError(`${what} is a number of feet from ${min} to 2000`);
  return Math.round(v);
};

function list<T>(v: unknown, what: string, one: (x: Record<string, unknown>, at: string) => T): T[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new GuideError(`${what} is a list`);
  if (v.length > GUIDE_LIMITS.items) throw new GuideError(`at most ${GUIDE_LIMITS.items} ${what}`);
  const ids = new Set<string>();
  return v.map((x, k) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw new GuideError(`${what} ${k + 1} is not an entry`);
    const o = x as Record<string, unknown>;
    const at = `${what} ${k + 1}`;
    const id = str(o.id, `${at}: id`, GUIDE_LIMITS.id, true);
    if (!/^[\w:.-]+$/.test(id)) throw new GuideError(`${at}: id is letters, digits and - _ : .`);
    if (ids.has(id)) throw new GuideError(`${at}: id ${id} is used twice`);
    ids.add(id);
    return one(o, at);
  });
}

/** A list of ids, each once. */
function ids(v: unknown, what: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new GuideError(`${what} is a list of event ids`);
  return [...new Set((v as string[]).map((x) => x.trim()).filter(Boolean))];
}

/** Each event comes after events that are there, never itself, and no chain of them comes round again. */
function checkOrder(events: GuideEvent[]): void {
  const byId = new Map(events.map((e) => [e.id, e]));
  for (const e of events)
    for (const id of e.after) {
      if (id === e.id) throw new GuideError(`event ${e.title}: it cannot come after itself`);
      if (!byId.has(id)) throw new GuideError(`event ${e.title}: comes after ${id}, which is no event`);
    }
  /* Depth first: an event met again while its own chain is being walked closes a loop. */
  const state = new Map<string, 'walking' | 'done'>();
  const walk = (e: GuideEvent) => {
    if (state.get(e.id) === 'done') return;
    if (state.get(e.id) === 'walking') throw new GuideError(`event ${e.title}: the events it comes after come round to it again`);
    state.set(e.id, 'walking');
    for (const id of e.after) walk(byId.get(id)!);
    state.set(e.id, 'done');
  };
  events.forEach(walk);
}

/** The guide as sent, checked and trimmed; a GuideError says what is wrong. */
export function cleanGuide(v: unknown): CampaignGuide {
  const g = cleanParts(v);
  checkOrder(g.events);
  return g;
}

function cleanParts(v: unknown): CampaignGuide {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new GuideError('the guide is an object');
  const g = v as Record<string, unknown>;
  const { name, text } = GUIDE_LIMITS;
  return {
    areas: list(g.areas, 'areas', (o, at) => ({
      id: String(o.id).trim(),
      scene: str(o.scene, `${at}: scene`, name),
      name: str(o.name, `${at}: name`, name, true),
      x: ft(o.x, `${at}: x`, 0),
      y: ft(o.y, `${at}: y`, 0),
      w: ft(o.w, `${at}: w`, 1),
      h: ft(o.h, `${at}: h`, 1),
      todo: str(o.todo, `${at}: things to do`, text),
    })),
    events: list(g.events, 'events', (o, at) => ({
      id: String(o.id).trim(),
      title: str(o.title, `${at}: title`, name, true),
      when: str(o.when, `${at}: when`, name),
      details: str(o.details, `${at}: details`, text),
      done: o.done === true,
      after: ids(o.after, `${at}: comes after`),
    })),
    npcs: list(g.npcs, 'npcs', (o, at) => ({
      id: String(o.id).trim(),
      name: str(o.name, `${at}: name`, name, true),
      scene: str(o.scene, `${at}: scene`, name),
      role: str(o.role, `${at}: role`, name),
      info: str(o.info, `${at}: info`, text),
      dialog: str(o.dialog, `${at}: dialog`, text),
    })),
    puzzles: list(g.puzzles, 'puzzles', (o, at) => ({
      id: String(o.id).trim(),
      name: str(o.name, `${at}: name`, name, true),
      scene: str(o.scene, `${at}: scene`, name),
      details: str(o.details, `${at}: details`, text),
      solution: str(o.solution, `${at}: solution`, text),
      hints: str(o.hints, `${at}: hints`, text),
    })),
  };
}

/** A guide with `more`'s entries added where `g` has none of the same id: what the GM changed stays. */
export function mergeGuide(g: CampaignGuide, more: CampaignGuide): CampaignGuide {
  const add = <T extends { id: string }>(a: T[], b: T[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
  const events = add(g.events, more.events);
  /* An event of the GM's with nothing it comes after takes the order the campaign sets out (made before events had one), where those events are there. */
  const there = new Set(events.map((e) => e.id));
  const ordered = events.map((e) => {
    const theirs = more.events.find((x) => x.id === e.id);
    return !e.after.length && theirs?.after.length && theirs.after.every((id) => there.has(id)) ? { ...e, after: theirs.after } : e;
  });
  return { areas: add(g.areas, more.areas), events: ordered, npcs: add(g.npcs, more.npcs), puzzles: add(g.puzzles, more.puzzles) };
}
