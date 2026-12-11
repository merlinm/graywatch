-- Lanternhold schema, part 1: people, campaigns, content, maps, characters, encounters.
--
-- Encounters are event-sourced. `events` is the source of truth: every intent the
-- engine accepts becomes one or more events, written in the same transaction as
-- the snapshot (`encounters.state`) and the read model (`combatants`). Everything
-- except `events` can be rebuilt by replaying it.

create table users (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null check (length(display_name) between 1 and 80),
  created_at   timestamptz not null default now()
);

create table campaigns (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  ruleset     text not null default 'srd-5.1',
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

-- Rules content (SRD 5.1 and, later, homebrew). Kept as data so attribution
-- and licence are tracked per entry.
create table content_entries (
  id          text primary key,              -- e.g. srd51:monster:goblin
  kind        text not null check (kind in ('monster','weapon','armor','spell','class','subclass','race','subrace','background','feat','feature','item','condition')),
  name        text not null,
  source      text not null,                 -- 'srd-5.1' or 'homebrew:<campaign id>'
  license     text not null,                 -- 'CC-BY-4.0' etc.
  data        jsonb not null,
  campaign_id uuid references campaigns(id) on delete cascade,  -- null = global
  updated_at  timestamptz not null default now()
);
create index content_entries_kind on content_entries(kind);

-- Simplified grid maps. One terrain code per cell, row-major (see engine grid.ts).
create table maps (
  id               uuid primary key default gen_random_uuid(),
  campaign_id      uuid not null references campaigns(id) on delete cascade,
  name             text not null,
  width            int  not null check (width between 1 and 200),
  height           int  not null check (height between 1 and 200),
  terrain          text not null,
  diagonal_rule    text not null default '5e' check (diagonal_rule in ('5e', 'alternating')),
  background_asset text,                     -- picture only; the engine reads terrain
  version          int  not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (length(terrain) = width * height)
);

-- Characters: `build` holds the player's choices (species, class, ability method,
-- picks); `sheet` is what the engine derives from them. Only the engine writes sheet.
create table characters (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  owner_id    uuid not null references users(id),
  name        text not null,
  level       int  not null default 1 check (level between 1 and 20),
  build       jsonb not null,
  sheet       jsonb not null,
  version     int  not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index characters_campaign on characters(campaign_id);

create table encounters (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  map_id      uuid references maps(id) on delete set null,  -- the map is copied into the first event
  name        text not null,
  status      text not null check (status in ('new', 'setup', 'active', 'ended')),
  round       int  not null default 0,
  turn_index  int  not null default 0,
  state       jsonb not null,                -- snapshot after last_seq events
  last_seq    bigint not null default 0,
  engine_version text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index encounters_campaign on encounters(campaign_id);

-- Every intent submitted, accepted or not. The client picks the id, which makes
-- retries idempotent: resubmitting the same id returns the original outcome.
create table intents (
  id            uuid primary key,
  encounter_id  uuid not null references encounters(id) on delete cascade,
  actor_user_id uuid not null references users(id),
  intent        jsonb not null,
  accepted      boolean not null,
  error_code    text,
  error_message text,
  first_seq     bigint,
  last_seq      bigint,
  created_at    timestamptz not null default now()
);
create index intents_encounter on intents(encounter_id, created_at);

-- The event log. Append-only: the app role gets INSERT and SELECT, never UPDATE or DELETE.
create table events (
  encounter_id   uuid   not null references encounters(id) on delete cascade,
  seq            bigint not null check (seq > 0),
  type           text   not null,
  payload        jsonb  not null,
  intent_id      uuid   references intents(id),
  actor_user_id  uuid   references users(id),
  engine_version text   not null,
  created_at     timestamptz not null default now(),
  primary key (encounter_id, seq)
);
create index events_intent on events(intent_id);
create index events_type on events(encounter_id, type);

-- Read model for queries and dashboards ("who is below half HP?"). Rebuilt from
-- the snapshot on every accepted intent.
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
