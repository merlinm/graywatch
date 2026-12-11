/*
 * Graywatch schema.
 *
 * Ownership:
 *   users own characters and a library (maps, scene setups);
 *   campaigns are run by a GM, have members, house rules, adventures and scenes;
 *   a character is attached to at most one campaign at a time, and stands on
 *   at most one scene.
 *
 * Game state is event-sourced. `events` holds every stream: one per scene and
 * one per character. A scene is a map and everything on it; combat is a mode
 * of the scene. Characters are never copied into scenes: what happens to a
 * character is written to the character's own stream, in the same transaction
 * as the scene's events. Everything except `events` can be rebuilt from it.
 */

create table users (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null check (length(display_name) between 1 and 80),
  created_at   timestamptz not null default now()
);

/* ------------------------------------------------------------------ */
/* Campaigns                                                          */
/* ------------------------------------------------------------------ */

create table campaigns (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  ruleset     text not null default 'srd-5.1',
  /* House rules, read by the engine (CampaignRules) and scene defaults. */
  settings    jsonb not null default '{
    "abilityMethods": ["standard-array", "point-buy", "rolled"],
    "startingLevel": 1,
    "approvalRequired": true,
    "allowedSources": ["srd-5.1", "graywatch"],
    "allowCustomBackground": true,
    "levelling": "milestone",
    "hpPerLevel": "average",
    "multiclassing": true,
    "monsterHp": "descriptive",
    "reactionTimeoutSec": 60,
    "saveRolls": "player"
  }',
  /* In-game seconds since the campaign began: the furthest any scene has got to. */
  clock       bigint not null default 0 check (clock >= 0),
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now()
);

create table campaign_members (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  role        text not null check (role in ('gm', 'player')),
  joined_at   timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index campaign_members_user on campaign_members(user_id);

/* ------------------------------------------------------------------ */
/* Rules content                                                      */
/* ------------------------------------------------------------------ */

/*
 * Built-in content (SRD 5.1, Graywatch's own) and user homebrew share one
 * table. Homebrew is mechanics in the author's own words: no trademarks, no
 * art or text copied from non-open sources (see docs/DESIGN.md, Content policy).
 */
create table content_entries (
  id          text primary key, /* e.g. srd51:monster:goblin, hb:<uuid> */
  kind        text not null check (kind in ('monster','weapon','armor','item','spell','class','subclass','race','subrace','background','feat','condition')),
  name        text not null,
  source      text not null,                 /* 'srd-5.1', 'graywatch', 'homebrew' */
  license     text not null,                 /* 'CC-BY-4.0', 'ORC', 'all-rights-reserved' (private homebrew), ... */
  attribution text, /* notice to display, required by CC-BY and similar */
  data        jsonb not null,
  owner_id    uuid references users(id) on delete cascade, /* homebrew author; null = built in */
  visibility  text not null default 'private' check (visibility in ('builtin', 'private', 'campaign', 'public')),
  campaign_id uuid references campaigns(id) on delete cascade,  /* set when visibility = 'campaign' */
  /* Public sharing needs an open licence and can be taken down after review. */
  moderation  text not null default 'none' check (moderation in ('none', 'reported', 'removed')),
  updated_at  timestamptz not null default now(),
  check ((visibility = 'builtin') = (owner_id is null)),
  check ((visibility = 'campaign') = (campaign_id is not null)),
  check (visibility <> 'public' or license in ('CC-BY-4.0', 'CC-BY-SA-4.0', 'CC0-1.0', 'ORC'))
);
create index content_entries_kind on content_entries(kind);
create index content_entries_owner on content_entries(owner_id) where owner_id is not null;
create index content_entries_campaign on content_entries(campaign_id) where campaign_id is not null;

/* ------------------------------------------------------------------ */
/* The GM's library: reusable across campaigns                        */
/* ------------------------------------------------------------------ */

/*
 * Maps are grids of 1 ft cells (engine grid.ts). The size limit lives in the
 * engine (MAP_LIMITS), not here, so it can change without a migration.
 */
create table maps (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references users(id) on delete cascade,
  name             text not null,
  width            int  not null check (width >= 1), /* feet */
  height           int  not null check (height >= 1), /* feet */
  terrain          text not null, /* one code per 1 ft cell, row-major */
  background_asset text, /* a picture only; the engine reads terrain */
  version          int  not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (length(terrain) = width * height)
);
create index maps_owner on maps(owner_id);

/*
 * An immutable copy of a map's terrain, taken when a scene opens. Scenes and
 * their events refer to it by id (a 400 × 400 ft map is 160,000 cells, too
 * much to repeat in every snapshot), and editing the library map later never
 * changes a past scene. Never updated or deleted while a scene uses it.
 */
create table map_versions (
  id         uuid primary key default gen_random_uuid(),
  map_id     uuid references maps(id) on delete set null, /* null: given directly */
  width      int  not null check (width >= 1),
  height     int  not null check (height >= 1),
  terrain    text not null,
  created_at timestamptz not null default now(),
  check (length(terrain) = width * height)
);

/* A prepared scene: monsters placed on a map. Opening it creates a live scene. */
create table scene_setups (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references users(id) on delete cascade,
  map_id      uuid not null references maps(id) on delete restrict,
  name        text not null,
  /*
   * [{ "ref": "srd51:monster:goblin", "id": "g1", "x": 22, "y": 12, "name"?: "...", "hidden"?: true }]
   * x, y are the centre of the base, in feet
   */
  placements  jsonb not null default '[]',
  /* where party members may start: [{ "x": 7, "y": 7 }, ...] (feet) */
  start_cells jsonb not null default '[]',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index scene_setups_owner on scene_setups(owner_id);

/* ------------------------------------------------------------------ */
/* Adventures: a campaign is an ordered series of adventures, each an */
/* ordered series of scenes that point into the GM's library.          */
/* ------------------------------------------------------------------ */

create table adventures (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  title       text not null,
  summary     text not null default '',
  position    int  not null,
  status      text not null default 'planned' check (status in ('planned', 'running', 'done')),
  unique (campaign_id, position) deferrable initially deferred
);

/*
 * A scene is a map and everything on it, and its own event stream. It may be
 * prepared inside an adventure before it is opened (status 'new', no events).
 * Combat is a mode of the scene: `mode` and `round` are copied out for queries.
 */
create table scenes (
  id             uuid primary key default gen_random_uuid(),
  campaign_id    uuid not null references campaigns(id) on delete cascade,
  adventure_id   uuid references adventures(id) on delete set null,
  position       int,
  name           text not null,
  map_id         uuid references maps(id) on delete set null,
  map_version_id uuid references map_versions(id) on delete restrict, /* set when opened */
  setup_id       uuid references scene_setups(id) on delete set null,
  gm_notes       text not null default '',
  status         text not null check (status in ('new', 'open')),
  mode           text not null default 'free' check (mode in ('free', 'combat')),
  locked         boolean not null default false,
  round          int  not null default 0,
  state          jsonb not null, /* snapshot after last_seq events */
  last_seq       bigint not null default 0,
  engine_version text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (adventure_id, position) deferrable initially deferred
);
create index scenes_campaign on scenes(campaign_id);

/*
 * Characters belong to the account. `build` is the player's choices,
 * `sheet` is frozen by the engine at finalize, `preview` is the derived
 * draft sheet with what's still to choose (rebuilt on every save).
 */
create table characters (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references users(id) on delete cascade,
  name           text not null default '',
  status         text not null check (status in ('new', 'draft', 'active', 'retired')),
  level          int  not null default 1,
  build          jsonb not null,
  sheet          jsonb,
  preview        jsonb,
  /* Copied out of `state` for queries; the character's stream is the truth. */
  scene_id       uuid references scenes(id) on delete set null,
  hp             int,
  max_hp         int,
  state          jsonb not null, /* snapshot after last_seq events */
  last_seq       bigint not null default 0,
  engine_version text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index characters_owner on characters(owner_id);
create index characters_scene on characters(scene_id) where scene_id is not null;

/*
 * Read model of attachments, maintained from character events. The partial
 * unique index enforces "one campaign at a time" in the database as well.
 */
create table campaign_characters (
  campaign_id  uuid not null references campaigns(id) on delete cascade,
  character_id uuid not null references characters(id) on delete cascade,
  status       text not null check (status in ('pending', 'approved', 'left')),
  attached_at  timestamptz not null default now(),
  left_at      timestamptz,
  primary key (campaign_id, character_id, attached_at)
);
create unique index campaign_characters_one_active on campaign_characters(character_id) where status in ('pending', 'approved');
create index campaign_characters_campaign on campaign_characters(campaign_id) where status in ('pending', 'approved');

/*
 * Every intent submitted, accepted or not. The client picks the id, which
 * makes retries idempotent: resubmitting the same id returns the first outcome.
 * An intent is sent to one stream but its events may land on several (a hit
 * on a character), so it records the range of global positions it wrote.
 */
create table intents (
  id            uuid primary key,
  stream_type   text not null check (stream_type in ('scene', 'character')),
  stream_id     uuid not null,
  actor_user_id uuid not null references users(id),
  intent        jsonb not null,
  accepted      boolean not null,
  error_code    text,
  error_message text,
  first_gpos    bigint,
  last_gpos     bigint,
  created_at    timestamptz not null default now()
);
create index intents_stream on intents(stream_type, stream_id, created_at);

/*
 * The event log for all streams. Append-only: grant the app role INSERT and
 * SELECT only. stream_id is not a foreign key so one table serves every stream.
 * `seq` orders a stream; `gpos` orders everything, so a scene and the
 * characters in it can be replayed together exactly as it happened.
 */
create table events (
  gpos           bigint generated always as identity unique,
  stream_type    text   not null check (stream_type in ('scene', 'character')),
  stream_id      uuid   not null,
  seq            bigint not null check (seq > 0),
  type           text   not null,
  payload        jsonb  not null,
  intent_id      uuid   references intents(id),
  actor_user_id  uuid   references users(id),
  engine_version text   not null,
  created_at     timestamptz not null default now(),
  primary key (stream_type, stream_id, seq)
);
create index events_intent on events(intent_id);
create index events_type on events(stream_type, type);

/*
 * Read model of what stands on each scene, rebuilt on each accepted intent.
 * HP is filled in for monsters only: a character's HP is on `characters`.
 */
create table scene_tokens (
  scene_id     uuid not null references scenes(id) on delete cascade,
  id           text not null,
  kind         text not null check (kind in ('character', 'monster')),
  character_id uuid references characters(id) on delete cascade,
  name         text not null,
  x            int  not null, /* feet, centre of the base */
  y            int  not null,
  side         text not null,
  hidden       boolean not null,
  hp           int,
  max_hp       int,
  initiative   int,
  in_combat    boolean not null,
  is_dead      boolean not null,
  primary key (scene_id, id)
);
