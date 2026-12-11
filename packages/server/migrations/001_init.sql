-- Lanternhold schema.
--
-- Ownership:
--   users own characters and a library (maps, encounter templates);
--   campaigns are run by a GM, have members, house rules, adventures and scenes;
--   a character is attached to at most one campaign at a time.
--
-- Game state is event-sourced. `events` holds every stream: one per encounter
-- and one per character. Every accepted intent is written in one transaction
-- with the stream's snapshot and read models; everything except `events`
-- can be rebuilt by replaying it.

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
  -- House rules, read by the engine (CampaignRules) and the encounter map defaults.
  settings    jsonb not null default '{
    "abilityMethods": ["standard-array", "point-buy", "rolled"],
    "startingLevel": 1,
    "approvalRequired": true,
    "allowedSources": ["srd-5.1", "lanternhold"],
    "allowCustomBackground": true,
    "diagonalRule": "5e"
  }',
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

-- Built-in content (SRD 5.1, Lanternhold's own) and user homebrew share one
-- table. Homebrew is mechanics in the author's own words: no trademarks, no
-- art or text copied from non-open sources (see docs/DESIGN.md, Content policy).
create table content_entries (
  id          text primary key,              -- e.g. srd51:monster:goblin, hb:<uuid>
  kind        text not null check (kind in ('monster','weapon','armor','item','spell','class','subclass','race','subrace','background','feat','condition')),
  name        text not null,
  source      text not null,                 -- 'srd-5.1', 'lanternhold', 'homebrew'
  license     text not null,                 -- 'CC-BY-4.0', 'ORC', 'all-rights-reserved' (private homebrew), ...
  attribution text,                          -- notice to display, required by CC-BY and similar
  data        jsonb not null,
  owner_id    uuid references users(id) on delete cascade,      -- homebrew author; null = built in
  visibility  text not null default 'private' check (visibility in ('builtin', 'private', 'campaign', 'public')),
  campaign_id uuid references campaigns(id) on delete cascade,  -- set when visibility = 'campaign'
  -- Public sharing needs an open licence and can be taken down after review.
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

create table maps (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references users(id) on delete cascade,
  name             text not null,
  width            int  not null check (width between 1 and 200),
  height           int  not null check (height between 1 and 200),
  terrain          text not null,           -- one code per cell, row-major (engine grid.ts)
  diagonal_rule    text not null default '5e' check (diagonal_rule in ('5e', 'alternating')),
  background_asset text,                    -- a picture only; the engine reads terrain
  version          int  not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (length(terrain) = width * height)
);
create index maps_owner on maps(owner_id);

-- A prepared fight: monsters placed on a map. Playing it creates an encounter.
create table encounter_templates (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references users(id) on delete cascade,
  map_id      uuid not null references maps(id) on delete restrict,
  name        text not null,
  -- [{ "ref": "srd51:monster:goblin", "id": "g1", "x": 4, "y": 2, "name"?: "...", "hidden"?: true }]
  placements  jsonb not null default '[]',
  -- where party members may start: [{ "x": 1, "y": 1 }, ...]
  start_cells jsonb not null default '[]',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index encounter_templates_owner on encounter_templates(owner_id);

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

create table scenes (
  id           uuid primary key default gen_random_uuid(),
  adventure_id uuid not null references adventures(id) on delete cascade,
  title        text not null,
  position     int  not null,
  map_id       uuid references maps(id) on delete set null,
  template_id  uuid references encounter_templates(id) on delete set null,
  gm_notes     text not null default '',
  unique (adventure_id, position) deferrable initially deferred
);

/* ------------------------------------------------------------------ */
/* Streams: encounters and characters                                 */
/* ------------------------------------------------------------------ */

create table encounters (
  id             uuid primary key default gen_random_uuid(),
  campaign_id    uuid not null references campaigns(id) on delete cascade,
  scene_id       uuid references scenes(id) on delete set null,
  template_id    uuid references encounter_templates(id) on delete set null,
  name           text not null,
  status         text not null check (status in ('new', 'setup', 'active', 'ended')),
  round          int  not null default 0,
  turn_index     int  not null default 0,
  state          jsonb not null,             -- snapshot after last_seq events
  last_seq       bigint not null default 0,
  engine_version text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index encounters_campaign on encounters(campaign_id);

-- Characters belong to the account. `build` is the player's choices,
-- `sheet` is frozen by the engine at finalize, `preview` is the derived
-- draft sheet with what's still to choose (rebuilt on every save).
create table characters (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references users(id) on delete cascade,
  name           text not null default '',
  status         text not null check (status in ('new', 'draft', 'active', 'retired')),
  level          int  not null default 1,
  build          jsonb not null,
  sheet          jsonb,
  preview        jsonb,
  state          jsonb not null,             -- snapshot after last_seq events
  last_seq       bigint not null default 0,
  engine_version text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index characters_owner on characters(owner_id);

-- Read model of attachments, maintained from character events. The partial
-- unique index enforces "one campaign at a time" in the database as well.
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

-- Every intent submitted, accepted or not. The client picks the id, which
-- makes retries idempotent: resubmitting the same id returns the first outcome.
create table intents (
  id            uuid primary key,
  stream_type   text not null check (stream_type in ('encounter', 'character')),
  stream_id     uuid not null,
  actor_user_id uuid not null references users(id),
  intent        jsonb not null,
  accepted      boolean not null,
  error_code    text,
  error_message text,
  first_seq     bigint,
  last_seq      bigint,
  created_at    timestamptz not null default now()
);
create index intents_stream on intents(stream_type, stream_id, created_at);

-- The event log for all streams. Append-only: grant the app role INSERT and
-- SELECT only. stream_id is not a foreign key so one table serves every stream.
create table events (
  stream_type    text   not null check (stream_type in ('encounter', 'character')),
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

-- Read model of an encounter's combatants, rebuilt on each accepted intent.
create table combatants (
  encounter_id uuid not null references encounters(id) on delete cascade,
  id           text not null,
  name         text not null,
  kind         text not null check (kind in ('character', 'monster')),
  source_ref   text,
  side         text not null,
  controller   text,
  x            int  not null,
  y            int  not null,
  size         int  not null,
  ac           int  not null,
  hp           int  not null,
  max_hp       int  not null,
  temp_hp      int  not null,
  initiative   int,
  conditions   text[] not null default '{}',
  is_dead      boolean not null default false,
  primary key (encounter_id, id)
);
