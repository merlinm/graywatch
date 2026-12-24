import type { FogWire } from './scene/fogStore';
/*
 * The server's HTTP API, and this tab's session: each tab opens its own
 * session and numbers its intents 1, 2, 3... A failed request is retried
 * with the same number, so the server never applies an intent twice.
 */

import type { RollPrefs, CharacterIntent, CharacterState, GridMap, SceneIntent, SceneState } from '@graywatch/engine';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? 'error', data.message ?? res.statusText);
  return data as T;
}

export interface Me {
  accountId: number;
  displayName: string;
  /** Which dice this account sees roll on the map: none, its own, or everyone's. */
  diceRolls: 'none' | 'mine' | 'players' | 'everything';
  /** Where this account sees damage and healing numbers: over the creature on the map, or (in a fight) over its tile in the turn order. */
  numbersAt: 'map' | 'initiative';
  /** Who rolls this account's dice, where a campaign leaves it to the player. */
  rollPrefs: RollPrefs;
  /** Shows the welcome window after signing in. */
  showWelcome: boolean;
  /** Shows the choice of ruleset (the Graywatch one is still being tried out). */
  rulesets?: boolean;
  campaigns: {
    campaignId: number;
    name: string;
    /** The rules it is played by; missing: 5e. */
    ruleset?: 'talents';
    role: 'gm' | 'player';
    clock: number;
    /** The map the players are on (the GM picks it), or null with no maps. */
    currentSceneId: number | null;
    /** Open to the players; closed, they see no map. */
    open: boolean;
    /** Every map for the GM; for a player, only the current one while open. */
    scenes: { sceneId: number; name: string; status: string; mode: string; background: string | null }[];
    /** Listed on everyone's home page for players to join. */
    lookingForPlayers: boolean;
    /** The characters playing in it, for their tokens on its card. */
    party: { characterId: number; name: string; portrait: string | null }[];
  }[];
  /** Other GMs' campaigns looking for players: not ones this account is in, or was removed from. */
  looking: {
    campaignId: number;
    name: string;
    gmName: string | null;
    players: number;
    approvalRequired: boolean;
    open: boolean;
    background: string | null;
    ruleset?: 'talents';
  }[];
  characters: {
    characterId: number;
    name: string;
    ruleset?: 'talents';
    status: string;
    level: number;
    campaignId: number | null;
    sceneId: number | null;
    hp: number | null;
    maxHp: number | null;
    joined: { campaignId: number; status: 'pending' | 'approved' } | null;
    /** Its picture, as on its token. */
    portrait: string | null;
    /** The effect around its portrait, if any. */
    portraitFx?: string | null;
    race: string | null;
    classId: string | null;
    classes: { classId: string; level: number }[] | null;
  }[];
}

export interface SceneView {
  scene: SceneState;
  characters: Record<string, CharacterState>;
  map: GridMap | null;
  role: 'gm' | 'player';
  members: { accountId: number; displayName: string; role: 'gm' | 'player' }[];
  /** The campaign's chat goes to a Discord channel (and is hidden in the log unless asked for). */
  discordChat?: boolean;
  /** The fog's blocks this page lacks (see scene/fogStore). */
  fog?: FogWire | null;
}

export interface StoredEvent {
  stream: 'scene' | 'character';
  streamId: string;
  seq: number;
  gpos: number;
  type: string;
  payload: Record<string, any>;
}

export type SubmitResult =
  | {
      ok: true;
      events: StoredEvent[];
      replayed: boolean;
      characterId?: number;
      sceneId?: number;
      /** An intent on a scene: the scene as it left it (as the page reads it), so the page needn't fetch it again. */
      view?: Pick<SceneView, 'scene' | 'characters'>;
      /** An intent on a character: the character as it left it, so its page needn't fetch it again. */
      character?: CharacterState;
    }
  | { ok: false; code: string; message: string; replayed: boolean };

export type Target =
  | { campaignId: number; sceneId: number }
  | { characterId: number }
  | { newCharacter: true }
  | { campaignId: number; newScene: true }
  | { campaignId: number; deleteCampaign: true }
  | { campaignId: number; sceneId: number; deleteScene: true }
  | { campaignId: number; removeMember: true };

/** Opens a new map in a campaign (GM): open floor of this size, with its picture, or a map from the library. */
export type NewMapIntent =
  | { type: 'scene.open'; name: string; widthFt: number; heightFt: number; background: string | null }
  | { type: 'scene.open'; name: string; library: string }
  /** A map file's map (its picture uploaded first, as background, unless it names a built-in one). */
  | { type: 'scene.open'; name: string; mapFile: unknown; background: string | null }
  /** A map in the library: the GM's own, or one another GM shares. */
  | { type: 'scene.open'; name: string; map: { accountId: number; mapId: number } }
  /** The GM deletes a map from the campaign (target deleteScene): its characters step off it and stay in the campaign. */
  | { type: 'scene.delete' }
  /** The campaign's maker deletes it (target deleteCampaign); its characters go back to their owners. */
  | { type: 'campaign.delete' }
  /** The GM removes a player (target removeMember): their characters leave the maps and the campaign, and are kept. */
  | { type: 'campaign.removeMember'; accountId: number };

/** A map in the library (GET /maps): everyone's, open to all; only its owner edits it, on the map page. */
export interface StoredMapEntry {
  accountId: number;
  mapId: number;
  name: string;
  widthFt: number;
  heightFt: number;
  owner: string;
  mine: boolean;
  /** builtin/<file>, 'own' (its own picture), or null. */
  picture: string | null;
  updated: string;
  /** How many campaigns have a scene on it: while any do, it cannot be deleted. */
  campaigns: number;
}

/** Where a library map's picture is served. */
export const storedMapPicture = (m: { accountId: number; mapId: number; picture: string | null }) =>
  m.picture?.startsWith('builtin/') ? `/art/${m.picture.slice(8)}` : m.picture ? `/api/maps/${m.accountId}/${m.mapId}/picture` : null;

/** A map in the built-in library (GET /maps/library): walls, terrain and picture ready to play. */
export interface LibraryMap {
  id: string;
  name: string;
  /** Its picture, builtin/<file>. */
  picture: string;
  widthFt: number;
  heightFt: number;
  about: string;
}

export interface CampaignView {
  campaignId: number;
  name: string;
  role: 'gm' | 'player';
  settings: Record<string, unknown>;
  inviteCode: string | null;
  /** Listed on everyone's home page for players to join. */
  lookingForPlayers: boolean;
  members: { accountId: number; displayName: string; role: 'gm' | 'player' }[];
  characters: {
    characterId: number;
    name: string;
    ownerId: number;
    ownerName: string;
    status: 'pending' | 'approved';
    level: number;
    race: string | null;
    classId: string | null;
    classes: { classId: string; level: number }[] | null;
    hp: number | null;
    maxHp: number | null;
    warnings: string[];
    levelsGranted: number;
    /** The scene the character's token is on ("<campaign>.<scene>"), or null. */
    onScene: string | null;
    /** Its picture: p<n> or builtin/<file>, or null. */
    portrait: string | null;
  }[];
  /** The map the players are on (the GM picks it), or null with no maps. */
  currentSceneId: number | null;
  /** Open to the players; closed, they see no map. */
  open: boolean;
  /** Every map for the GM; for a player, only the current one while open. */
  scenes: { sceneId: number; name: string; status: string; mode: string; background: string | null; widthFt: number; heightFt: number }[];
  /** The campaign's own pictures for library monsters, by content id: c<n> or builtin/<file>. */
  monsterArt: Record<string, string>;
}

export interface CharacterView {
  characterId: number;
  state: CharacterState;
  campaign: { campaignId: number; name: string; status: 'pending' | 'approved'; warnings: string[]; settings: Record<string, unknown> } | null;
  /** Who is looking: the owner, the campaign's GM, or one of its players (who only reads). */
  access: 'owner' | 'gm' | 'view';
}

export interface InvitePreview {
  campaignId: number;
  name: string;
  gm: string | null;
  role: 'gm' | 'player' | null;
  ruleset?: 'talents';
}

const KEY = 'graywatch.session';

/** This tab's session. Survives a reload (sessionStorage); a new tab gets a new one. */
class Session {
  private state: { accountId: number; sessionId: number; next: number } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private async ensure(accountId: number) {
    if (this.state?.accountId === accountId) return this.state;
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as typeof this.state;
    if (saved?.accountId === accountId) {
      try {
        const s = await api<{ nextIntentNo: number }>('GET', `/sessions/${saved.sessionId}`);
        this.state = { ...saved, next: s.nextIntentNo };
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
      }
    }
    if (this.state?.accountId !== accountId) {
      const s = await api<{ sessionId: number; nextIntentNo: number }>('POST', '/sessions');
      this.state = { accountId, sessionId: s.sessionId, next: s.nextIntentNo };
    }
    sessionStorage.setItem(KEY, JSON.stringify(this.state));
    return this.state;
  }

  /** Submits intents one at a time, in order. */
  submit(accountId: number, target: Target, intent: SceneIntent | CharacterIntent | NewMapIntent): Promise<SubmitResult> {
    const run = async () => {
      const s = await this.ensure(accountId);
      const body = { sessionId: s.sessionId, intentNo: s.next, target, intent };
      for (let attempt = 0; ; attempt++) {
        try {
          const r = await api<SubmitResult>('POST', '/intents', body);
          s.next++;
          sessionStorage.setItem(KEY, JSON.stringify(s));
          return r;
        } catch (err) {
          /* Network trouble or a server restart: the same number again is safe. */
          if (attempt >= 3 || (err instanceof ApiError && err.status < 500)) throw err;
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        }
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  forget() {
    this.state = null;
    sessionStorage.removeItem(KEY);
  }
}

export const session = new Session();

/** A piece of a campaign's lore as its list shows it (no text). The GM also sees who it was shown to. */
export interface LoreEntry {
  id: number;
  title: string;
  kind: 'text' | 'image';
  gmOnly: boolean;
  revealedAll: boolean;
  revealedTo?: number[];
  packageRef?: string;
  size: number;
  updated: string;
}

export interface Lore {
  id: number;
  title: string;
  kind: 'text' | 'image';
  gmOnly: boolean;
  body?: string;
}

/** A built-in campaign a GM can add to a campaign: its lore and the maps of its scenes. */
export interface CampaignPackageInfo {
  id: string;
  title: string;
  levels: string;
  summary: string;
  scenes: { name: string; library: string; encounters: number; npcs: number }[];
  lore: number;
}

export const lorePictureUrl = (campaignId: number, loreId: number, updated?: string) =>
  `/api/campaigns/${campaignId}/lore/${loreId}/picture${updated ? `?v=${encodeURIComponent(updated)}` : ''}`;
