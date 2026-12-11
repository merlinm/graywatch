/*
 * Graywatch schema.
 *
 * Ownership:
 *   accounts own characters and a library (maps, scene setups);
 *   campaigns are run by a GM, have members, house rules, adventures and
 *   scenes; a character is attached to at most one campaign at a time, and
 *   stands on at most one scene.
 *
 * Keys: accounts, campaigns and characters are roots with an identity key.
 * Everything else is keyed under its owner, numbered from a counter on the
 * owner's row (next_*_id), which is locked when a child is made.
 *
 * Game state is event-sourced. Each scene and each character is a stream;
 * scene_event and character_event hold them, and gw.gpos orders all events
 * together. Characters are never copied into scenes: what happens to a
 * character is written to its own stream, in the same transaction as the
 * scene's events. Everything except the event tables can be rebuilt.
 *
 * The rules engine (TypeScript) decides what happens. Everything that writes
 * goes through the functions at the end of this file.
 *
 * The engine names streams with strings: a character by its id ('41'), a
 * scene by '<campaign_id>.<scene_id>' ('3.2'), a map version by
 * '<account_id>.<map_id>.<version>'.
 */

CREATE SCHEMA IF NOT EXISTS gw;

CREATE TABLE gw.account (
  account_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  display_name TEXT NOT NULL,
  next_session_id INT NOT NULL DEFAULT 1,
  next_map_id INT NOT NULL DEFAULT 1,
  next_setup_id INT NOT NULL DEFAULT 1,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_display_name
    CHECK (length(display_name) BETWEEN 1 AND 80)
);

/*
 * A client of a signed-in account. It numbers its intents 1, 2, 3...
 * within the session; (account_id, session_id, intent_no) makes a retry
 * idempotent. A sign-in is a session with a token (only its SHA-256 is
 * kept); each browser tab then opens a session of its own, without one.
 */
CREATE TABLE gw.session (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  session_id INT,
  token_hash BYTEA,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended TIMESTAMPTZ,
  PRIMARY KEY (account_id, session_id)
);
CREATE UNIQUE INDEX session_token ON gw.session (token_hash)
WHERE token_hash IS NOT NULL;

/* ------------------------------------------------------------------ */
/* Campaigns                                                          */
/* ------------------------------------------------------------------ */

CREATE TABLE gw.campaign (
  campaign_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT 'srd-5.1',
  /* House rules, read by the engine (CampaignRules) and scene defaults. */
  settings JSONB NOT NULL DEFAULT '{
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
  /* In-game seconds since the campaign began: the furthest any scene got. */
  clock BIGINT NOT NULL DEFAULT 0,
  account_id BIGINT NOT NULL REFERENCES gw.account, /* who made it */
  next_adventure_id INT NOT NULL DEFAULT 1,
  next_scene_id INT NOT NULL DEFAULT 1,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campaign_name CHECK (name <> '' AND length(name) <= 120),
  CONSTRAINT campaign_clock CHECK (clock >= 0)
);

CREATE TABLE gw.campaign_member (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  role TEXT NOT NULL,
  joined TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, account_id),
  CONSTRAINT campaign_member_role CHECK (role IN ('gm', 'player'))
);
CREATE INDEX campaign_member_account ON gw.campaign_member (account_id);

/* ------------------------------------------------------------------ */
/* Rules content                                                      */
/* ------------------------------------------------------------------ */

/*
 * Built-in content (SRD 5.1, Graywatch's own) and homebrew share one table,
 * keyed by name: 'srd51:monster:goblin', 'hb:<account_id>:<n>'. Homebrew is
 * mechanics in the author's own words: no trademarks, no art or text copied
 * from sources that aren't open (docs/DESIGN.md, Content policy).
 */
CREATE TABLE gw.content (
  content_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT NOT NULL, /* 'srd-5.1', 'graywatch', 'homebrew' */
  license TEXT NOT NULL, /* 'CC-BY-4.0', 'ORC', 'all-rights-reserved' */
  attribution TEXT, /* notice to display, required by CC-BY and similar */
  data JSONB NOT NULL,
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE, /* author */
  visibility TEXT NOT NULL DEFAULT 'private',
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  /* Public sharing needs an open licence, and can be taken down. */
  moderation TEXT NOT NULL DEFAULT 'none',
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT content_kind CHECK (
    kind IN (
      'monster', 'weapon', 'armor', 'item', 'spell', 'class', 'subclass',
      'race', 'subrace', 'background', 'feat', 'condition'
    )
  ),
  CONSTRAINT content_visibility
    CHECK (visibility IN ('builtin', 'private', 'campaign', 'public')),
  CONSTRAINT content_moderation
    CHECK (moderation IN ('none', 'reported', 'removed')),
  CONSTRAINT content_builtin
    CHECK ((visibility = 'builtin') = (account_id IS NULL)),
  CONSTRAINT content_campaign
    CHECK ((visibility = 'campaign') = (campaign_id IS NOT NULL)),
  CONSTRAINT content_public_license CHECK (
    visibility <> 'public'
    OR license IN ('CC-BY-4.0', 'CC-BY-SA-4.0', 'CC0-1.0', 'ORC')
  )
);
CREATE INDEX content_kind ON gw.content (kind);
CREATE INDEX content_account ON gw.content (account_id)
WHERE account_id IS NOT NULL;
CREATE INDEX content_campaign ON gw.content (campaign_id)
WHERE campaign_id IS NOT NULL;

/* ------------------------------------------------------------------ */
/* The GM's library: reusable across campaigns                        */
/* ------------------------------------------------------------------ */

/*
 * Maps are grids of 1 ft cells (engine grid.ts), one terrain code per cell,
 * row-major. The size limit is the engine's (MAP_LIMITS), not the schema's.
 */
CREATE TABLE gw.map (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  map_id INT,
  name TEXT NOT NULL,
  width INT NOT NULL, /* feet */
  height INT NOT NULL,
  terrain TEXT NOT NULL,
  background_asset TEXT, /* a picture only; the engine reads terrain */
  next_version INT NOT NULL DEFAULT 1,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, map_id),
  CONSTRAINT map_size CHECK (width >= 1 AND height >= 1),
  CONSTRAINT map_terrain CHECK (length(terrain) = width * height)
);

/*
 * An immutable copy of a map's terrain, taken when a scene opens. Scenes and
 * their events refer to it (a 400 x 400 ft map is 160,000 cells, too much to
 * repeat in every snapshot), and editing the map later never changes a past
 * scene.
 */
CREATE TABLE gw.map_version (
  account_id BIGINT,
  map_id INT,
  version INT,
  width INT NOT NULL,
  height INT NOT NULL,
  terrain TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, map_id, version),
  FOREIGN KEY (account_id, map_id) REFERENCES gw.map ON DELETE RESTRICT,
  CONSTRAINT map_version_terrain CHECK (length(terrain) = width * height)
);

/* A prepared scene: monsters placed on a map. */
CREATE TABLE gw.scene_setup (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  setup_id INT,
  map_id INT NOT NULL,
  name TEXT NOT NULL,
  /*
   * [{"ref": "srd51:monster:goblin", "id": "g1", "x": 22, "y": 12,
   *   "name"?: "...", "hidden"?: true}]
   * x, y are the centre of the base, in feet.
   */
  placements JSONB NOT NULL DEFAULT '[]',
  /* Where party members may start: [{"x": 7, "y": 7}, ...] (feet). */
  start_cells JSONB NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, setup_id),
  FOREIGN KEY (account_id, map_id) REFERENCES gw.map ON DELETE RESTRICT
);

/* ------------------------------------------------------------------ */
/* Adventures and scenes                                              */
/* ------------------------------------------------------------------ */

/* A campaign is an ordered series of adventures, each a series of scenes. */
CREATE TABLE gw.adventure (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  adventure_id INT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  position INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned',
  PRIMARY KEY (campaign_id, adventure_id),
  CONSTRAINT adventure_position UNIQUE (campaign_id, position)
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT adventure_status
    CHECK (status IN ('planned', 'running', 'done'))
);

/*
 * A scene is a map and everything on it, and its own stream. It can be
 * prepared in an adventure before it opens: then it is 'new', with no
 * events and no snapshot. Combat is a mode of the scene; mode, round and
 * clock are copied out of the snapshot for queries.
 */
CREATE TABLE gw.scene (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  scene_id INT,
  adventure_id INT,
  position INT,
  name TEXT NOT NULL,
  map_account_id BIGINT,
  map_id INT,
  map_version INT, /* set when it opens */
  setup_id INT, /* a setup of the map's owner */
  gm_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'free',
  locked BOOLEAN NOT NULL DEFAULT false,
  round INT NOT NULL DEFAULT 0,
  clock BIGINT NOT NULL DEFAULT 0,
  state JSONB, /* snapshot after last_seq events */
  last_seq INT NOT NULL DEFAULT 0,
  engine_version TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, scene_id),
  FOREIGN KEY (campaign_id, adventure_id) REFERENCES gw.adventure
    ON DELETE SET NULL (adventure_id),
  FOREIGN KEY (map_account_id, map_id, map_version) REFERENCES gw.map_version
    ON DELETE RESTRICT,
  FOREIGN KEY (map_account_id, setup_id) REFERENCES gw.scene_setup
    ON DELETE SET NULL (setup_id),
  CONSTRAINT scene_position UNIQUE (campaign_id, adventure_id, position)
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT scene_status CHECK (status IN ('new', 'open')),
  CONSTRAINT scene_mode CHECK (mode IN ('free', 'combat')),
  CONSTRAINT scene_state CHECK (status = 'new' OR state IS NOT NULL)
);

/* ------------------------------------------------------------------ */
/* Characters                                                         */
/* ------------------------------------------------------------------ */

/*
 * Characters belong to the account. build is the player's choices, sheet
 * is frozen by the engine at finalize, preview is the derived draft sheet
 * with what is still to choose (rebuilt on every save). A 'new' character
 * has no events and no snapshot yet.
 */
CREATE TABLE gw.character (
  character_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES gw.account ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  level INT NOT NULL DEFAULT 1,
  build JSONB NOT NULL DEFAULT '{}',
  sheet JSONB,
  preview JSONB,
  /* Copied out of the snapshot for queries; the stream is the truth. */
  campaign_id BIGINT,
  scene_id INT,
  hp INT,
  max_hp INT,
  state JSONB, /* snapshot after last_seq events */
  last_seq INT NOT NULL DEFAULT 0,
  engine_version TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (campaign_id, scene_id) REFERENCES gw.scene
    ON DELETE SET NULL (campaign_id, scene_id),
  CONSTRAINT character_status
    CHECK (status IN ('new', 'draft', 'active', 'retired')),
  CONSTRAINT character_state CHECK (status = 'new' OR state IS NOT NULL)
);
CREATE INDEX character_account ON gw.character (account_id);
CREATE INDEX character_scene ON gw.character (campaign_id, scene_id)
WHERE scene_id IS NOT NULL;

/*
 * Attachments, kept from character events. The partial unique index holds
 * "one campaign at a time" in the database as well.
 */
CREATE TABLE gw.campaign_character (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  character_id BIGINT REFERENCES gw.character ON DELETE CASCADE,
  attached TIMESTAMPTZ DEFAULT now(),
  status TEXT NOT NULL,
  departed TIMESTAMPTZ,
  PRIMARY KEY (campaign_id, character_id, attached),
  CONSTRAINT campaign_character_status
    CHECK (status IN ('pending', 'approved', 'left'))
);
CREATE UNIQUE INDEX campaign_character_one ON gw.campaign_character
  (character_id)
WHERE status IN ('pending', 'approved');
CREATE INDEX campaign_character_campaign ON gw.campaign_character
  (campaign_id)
WHERE status IN ('pending', 'approved');

/* ------------------------------------------------------------------ */
/* Intents and events                                                 */
/* ------------------------------------------------------------------ */

/*
 * Every intent submitted, accepted or not, keyed by the client's own
 * numbering within its session, so a retry returns the first outcome. A
 * request the server carries out in several steps (opening a scene: create,
 * then place each monster) records each step under the same number. An
 * intent goes to one stream, a scene or a character, but its events can
 * land on several (a hit on a character).
 */
CREATE TABLE gw.intent (
  account_id BIGINT,
  session_id INT,
  intent_no BIGINT,
  step INT DEFAULT 0,
  campaign_id BIGINT,
  scene_id INT,
  character_id BIGINT,
  intent JSONB NOT NULL,
  accepted BOOLEAN NOT NULL,
  error_code TEXT,
  error_message TEXT,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, session_id, intent_no, step),
  FOREIGN KEY (account_id, session_id) REFERENCES gw.session,
  CONSTRAINT intent_no CHECK (intent_no > 0),
  CONSTRAINT intent_scene CHECK ((campaign_id IS NULL) = (scene_id IS NULL)),
  CONSTRAINT intent_stream CHECK ((scene_id IS NULL) <> (character_id IS NULL))
);
CREATE INDEX intent_scene ON gw.intent (campaign_id, scene_id, created)
WHERE scene_id IS NOT NULL;
CREATE INDEX intent_character ON gw.intent (character_id, created)
WHERE character_id IS NOT NULL;

/* Global position: orders events across every stream. */
CREATE SEQUENCE gw.gpos;

/*
 * The event logs. Append-only: grant the app role INSERT and SELECT only.
 * seq orders a stream; gpos orders everything, so a scene and the
 * characters in it can be replayed together exactly as it happened.
 */
CREATE TABLE gw.scene_event (
  campaign_id BIGINT,
  scene_id INT,
  seq INT,
  gpos BIGINT NOT NULL DEFAULT nextval('gw.gpos'),
  type TEXT NOT NULL,
  payload JSONB NOT NULL,
  account_id BIGINT NOT NULL,
  session_id INT NOT NULL,
  intent_no BIGINT NOT NULL,
  step INT NOT NULL,
  engine_version TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, scene_id, seq),
  FOREIGN KEY (campaign_id, scene_id) REFERENCES gw.scene,
  FOREIGN KEY (account_id, session_id, intent_no, step) REFERENCES gw.intent,
  CONSTRAINT scene_event_gpos UNIQUE (gpos),
  CONSTRAINT scene_event_seq CHECK (seq > 0)
);
CREATE INDEX scene_event_intent ON gw.scene_event
  (account_id, session_id, intent_no, step);

CREATE TABLE gw.character_event (
  character_id BIGINT REFERENCES gw.character,
  seq INT,
  gpos BIGINT NOT NULL DEFAULT nextval('gw.gpos'),
  type TEXT NOT NULL,
  payload JSONB NOT NULL,
  account_id BIGINT NOT NULL,
  session_id INT NOT NULL,
  intent_no BIGINT NOT NULL,
  step INT NOT NULL,
  engine_version TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (character_id, seq),
  FOREIGN KEY (account_id, session_id, intent_no, step) REFERENCES gw.intent,
  CONSTRAINT character_event_gpos UNIQUE (gpos),
  CONSTRAINT character_event_seq CHECK (seq > 0)
);
CREATE INDEX character_event_intent ON gw.character_event
  (account_id, session_id, intent_no, step);

/* Both logs in one, in the engine's terms. */
CREATE VIEW gw.v_event AS
  SELECT
    'scene' AS stream,
    campaign_id || '.' || scene_id AS stream_id,
    seq,
    gpos,
    type,
    payload,
    account_id,
    session_id,
    intent_no,
    step
  FROM gw.scene_event
  UNION ALL SELECT
    'character',
    character_id::TEXT,
    seq,
    gpos,
    type,
    payload,
    account_id,
    session_id,
    intent_no,
    step
  FROM gw.character_event;

/*
 * What stands on each scene, rewritten on each accepted intent. HP is
 * filled in for monsters only: a character's is on gw.character.
 */
CREATE TABLE gw.scene_token (
  campaign_id BIGINT,
  scene_id INT,
  token_id TEXT,
  kind TEXT NOT NULL,
  character_id BIGINT REFERENCES gw.character ON DELETE CASCADE,
  name TEXT NOT NULL,
  x INT NOT NULL, /* feet, centre of the base */
  y INT NOT NULL,
  side TEXT NOT NULL,
  hidden BOOLEAN NOT NULL,
  hp INT,
  max_hp INT,
  initiative INT,
  in_combat BOOLEAN NOT NULL,
  is_dead BOOLEAN NOT NULL,
  PRIMARY KEY (campaign_id, scene_id, token_id),
  FOREIGN KEY (campaign_id, scene_id) REFERENCES gw.scene ON DELETE CASCADE,
  CONSTRAINT scene_token_kind CHECK (kind IN ('character', 'monster'))
);

/* ------------------------------------------------------------------ */
/* Functions: accounts, sessions, campaigns                           */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION gw.account_create(
  _display_name TEXT,
  account_id OUT BIGINT) AS
$$
  INSERT INTO gw.account (display_name)
  VALUES (_display_name)
  RETURNING account_id;
$$ LANGUAGE SQL;

/*
 * A new session for an account; it numbers its intents from 1. Give a
 * token's hash for a sign-in, NULL for a client of one.
 */
CREATE OR REPLACE FUNCTION gw.session_open(
  _account_id BIGINT,
  _token_hash BYTEA,
  session_id OUT INT) AS
$$
BEGIN
  UPDATE gw.account a SET
    next_session_id = a.next_session_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_session_id - 1 INTO session_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such account' USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO gw.session (account_id, session_id, token_hash)
  VALUES (_account_id, session_open.session_id, _token_hash);
END;
$$ LANGUAGE PLPGSQL;

/* The account a sign-in token belongs to, while the sign-in lasts. */
CREATE OR REPLACE FUNCTION gw.session_account(
  _token_hash BYTEA) RETURNS BIGINT AS
$$
  SELECT account_id
  FROM gw.session
  WHERE token_hash = _token_hash AND ended IS NULL;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION gw.session_end(
  _token_hash BYTEA) RETURNS VOID AS
$$
  UPDATE gw.session SET ended = now()
  WHERE token_hash = _token_hash AND ended IS NULL;
$$ LANGUAGE SQL;

/* The next intent number a session should use: one past the highest seen. */
CREATE OR REPLACE FUNCTION gw.session_next_intent(
  _account_id BIGINT,
  _session_id INT) RETURNS BIGINT AS
$$
  SELECT coalesce(max(intent_no), 0) + 1
  FROM gw.intent
  WHERE account_id = _account_id AND session_id = _session_id;
$$ LANGUAGE SQL STABLE;

/* A campaign, with the account that makes it as its GM. */
CREATE OR REPLACE FUNCTION gw.campaign_create(
  _account_id BIGINT,
  _name TEXT,
  campaign_id OUT BIGINT) AS
$$
BEGIN
  INSERT INTO gw.campaign AS c (name, account_id)
  VALUES (_name, _account_id)
  RETURNING c.campaign_id INTO campaign_id;

  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (campaign_create.campaign_id, _account_id, 'gm');
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.campaign_join(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _role TEXT) RETURNS VOID AS
$$
  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (_campaign_id, _account_id, _role)
  ON CONFLICT (campaign_id, account_id) DO UPDATE SET role = excluded.role;
$$ LANGUAGE SQL;

CREATE OR REPLACE FUNCTION gw.member_role(
  _campaign_id BIGINT,
  _account_id BIGINT) RETURNS TEXT AS
$$
  SELECT role
  FROM gw.campaign_member
  WHERE campaign_id = _campaign_id AND account_id = _account_id;
$$ LANGUAGE SQL STABLE;

/* ------------------------------------------------------------------ */
/* Functions: the library                                             */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION gw.map_create(
  _account_id BIGINT,
  _name TEXT,
  _width INT,
  _height INT,
  _terrain TEXT,
  map_id OUT INT) AS
$$
BEGIN
  UPDATE gw.account a SET
    next_map_id = a.next_map_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_map_id - 1 INTO map_id;

  INSERT INTO gw.map (account_id, map_id, name, width, height, terrain)
  VALUES (_account_id, map_create.map_id, _name, _width, _height, _terrain);
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.setup_create(
  _account_id BIGINT,
  _map_id INT,
  _name TEXT,
  _placements JSONB,
  setup_id OUT INT) AS
$$
BEGIN
  UPDATE gw.account a SET
    next_setup_id = a.next_setup_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_setup_id - 1 INTO setup_id;

  INSERT INTO gw.scene_setup (account_id, setup_id, map_id, name, placements)
  VALUES (_account_id, setup_create.setup_id, _map_id, _name, _placements);
END;
$$ LANGUAGE PLPGSQL;

/* An adventure at the end of the campaign's list. */
CREATE OR REPLACE FUNCTION gw.adventure_create(
  _campaign_id BIGINT,
  _title TEXT,
  adventure_id OUT INT) AS
$$
BEGIN
  UPDATE gw.campaign c SET
    next_adventure_id = c.next_adventure_id + 1
  WHERE c.campaign_id = _campaign_id
  RETURNING c.next_adventure_id - 1 INTO adventure_id;

  INSERT INTO gw.adventure (campaign_id, adventure_id, title, position)
  SELECT _campaign_id, adventure_create.adventure_id, _title, count(*) + 1
  FROM gw.adventure
  WHERE campaign_id = _campaign_id;
END;
$$ LANGUAGE PLPGSQL;

/* ------------------------------------------------------------------ */
/* Functions: the write path                                          */
/*                                                                    */
/* A command on a stream runs in one transaction:                     */
/*   lock (scene_lock, then character_lock)                           */
/*   -> look for an earlier outcome (intent_prior)                    */
/*   -> the engine decides                                            */
/*   -> intent_refuse, or intent_commit (append events, NOTIFY)       */
/*   -> scene_save / character_save (snapshots and read models).      */
/* Locks serialise commands per stream, so each seq is gap-free. The  */
/* scene is locked first, then characters in id order.                */
/* ------------------------------------------------------------------ */

/*
 * Opens a new scene: from a setup (its map and placements), a library map,
 * or terrain given directly (which becomes a library map). The map's
 * terrain is copied into a new map version. The scene has no snapshot until
 * its first event; the caller runs scene.create and places the monsters.
 */
CREATE OR REPLACE FUNCTION gw.scene_new(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _name TEXT,
  _map_id INT,
  _setup_id INT,
  _width INT,
  _height INT,
  _terrain TEXT,
  _adventure_id INT,
  _position INT,
  _engine_version TEXT,
  scene_id OUT INT,
  scene_name OUT TEXT,
  map_id OUT INT,
  map_version OUT INT,
  width OUT INT,
  height OUT INT,
  placements OUT JSONB) AS
$$
DECLARE
  _m gw.map;
BEGIN
  placements := '[]';
  scene_name := _name;
  map_id := _map_id;

  IF _setup_id IS NOT NULL THEN
    SELECT s.map_id, coalesce(_name, s.name), s.placements
    INTO map_id, scene_name, placements
    FROM gw.scene_setup s
    WHERE s.account_id = _account_id AND s.setup_id = _setup_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'no such scene setup' USING ERRCODE = 'no_data_found';
    END IF;
  END IF;

  IF map_id IS NULL THEN
    IF _terrain IS NULL THEN
      RAISE EXCEPTION 'a scene needs a map'
        USING ERRCODE = 'invalid_parameter_value';
    END IF;

    map_id := gw.map_create(
      _account_id,
      coalesce(scene_name, 'Scene'),
      _width,
      _height,
      _terrain);
  END IF;

  UPDATE gw.map m SET
    next_version = m.next_version + 1
  WHERE m.account_id = _account_id AND m.map_id = scene_new.map_id
  RETURNING * INTO _m;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such map' USING ERRCODE = 'no_data_found';
  END IF;

  scene_name := coalesce(scene_name, _m.name);
  map_version := _m.next_version - 1;
  width := _m.width;
  height := _m.height;

  INSERT INTO gw.map_version (
    account_id,
    map_id,
    version,
    width,
    height,
    terrain)
  VALUES (
    _account_id,
    scene_new.map_id,
    scene_new.map_version,
    _m.width,
    _m.height,
    _m.terrain);

  UPDATE gw.campaign c SET
    next_scene_id = c.next_scene_id + 1
  WHERE c.campaign_id = _campaign_id
  RETURNING c.next_scene_id - 1 INTO scene_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such campaign' USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO gw.scene (
    campaign_id,
    scene_id,
    adventure_id,
    position,
    name,
    map_account_id,
    map_id,
    map_version,
    setup_id,
    status,
    engine_version)
  VALUES (
    _campaign_id,
    scene_new.scene_id,
    _adventure_id,
    _position,
    scene_name,
    _account_id,
    scene_new.map_id,
    scene_new.map_version,
    _setup_id,
    'new',
    _engine_version);
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.character_new(
  _account_id BIGINT,
  _engine_version TEXT,
  character_id OUT BIGINT) AS
$$
  INSERT INTO gw.character (account_id, engine_version)
  VALUES (_account_id, _engine_version)
  RETURNING character_id;
$$ LANGUAGE SQL;

/* Locks a scene for a command and returns its snapshot (NULL while new). */
CREATE OR REPLACE FUNCTION gw.scene_lock(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS TABLE (
    state JSONB,
    last_seq INT) AS
$$
  SELECT s.state, s.last_seq
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id
  FOR UPDATE;
$$ LANGUAGE SQL;

/* Locks characters for a command, in id order, and returns their snapshots. */
CREATE OR REPLACE FUNCTION gw.character_lock(
  _character_ids BIGINT[]) RETURNS TABLE (
    character_id BIGINT,
    state JSONB,
    last_seq INT) AS
$$
  SELECT c.character_id, c.state, c.last_seq
  FROM gw.character c
  WHERE c.character_id = ANY(_character_ids)
  ORDER BY c.character_id
  FOR UPDATE;
$$ LANGUAGE SQL;

/*
 * The outcome of an intent seen before: whether it was accepted, why not,
 * its stream, and its events in the order they happened.
 */
CREATE OR REPLACE FUNCTION gw.intent_prior(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT) RETURNS TABLE (
    accepted BOOLEAN,
    error_code TEXT,
    error_message TEXT,
    campaign_id BIGINT,
    scene_id INT,
    character_id BIGINT,
    events JSONB) AS
$$
  SELECT
    i.accepted,
    i.error_code,
    i.error_message,
    i.campaign_id,
    i.scene_id,
    i.character_id,
    coalesce(
      (
        SELECT
          jsonb_agg(
            jsonb_build_object(
              'stream', e.stream,
              'streamId', e.stream_id,
              'seq', e.seq,
              'gpos', e.gpos,
              'type', e.type,
              'payload', e.payload)
              ORDER BY e.gpos)
        FROM gw.v_event e
        WHERE
          e.account_id = i.account_id
          AND e.session_id = i.session_id
          AND e.intent_no = i.intent_no
          AND e.step = i.step
      ),
      '[]')
  FROM gw.intent i
  WHERE
    i.account_id = _account_id
    AND i.session_id = _session_id
    AND i.intent_no = _intent_no
    AND i.step = _step;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION gw.intent_refuse(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _campaign_id BIGINT,
  _scene_id INT,
  _character_id BIGINT,
  _intent JSONB,
  _error_code TEXT,
  _error_message TEXT) RETURNS VOID AS
$$
  INSERT INTO gw.intent (
    account_id,
    session_id,
    intent_no,
    step,
    campaign_id,
    scene_id,
    character_id,
    intent,
    accepted,
    error_code,
    error_message)
  VALUES (
    _account_id,
    _session_id,
    _intent_no,
    _step,
    _campaign_id,
    _scene_id,
    _character_id,
    _intent,
    false,
    _error_code,
    _error_message);
$$ LANGUAGE SQL;

/*
 * Records an accepted intent and appends its events, in the order given,
 * each to its own stream: [{"character_id": 41, "payload": {...}}, ...],
 * where an event without character_id goes to the intent's scene. Each
 * stream is numbered on from its last_seq (its row is already locked), and
 * gpos follows the order given. Sends one NOTIFY per stream written:
 * {"stream", "streamId", "fromSeq", "toSeq"}. Returns the events stored.
 */
CREATE OR REPLACE FUNCTION gw.intent_commit(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _campaign_id BIGINT,
  _scene_id INT,
  _character_id BIGINT,
  _intent JSONB,
  _events JSONB,
  _engine_version TEXT) RETURNS TABLE (
    stream TEXT,
    stream_id TEXT,
    seq INT,
    gpos BIGINT,
    event_type TEXT,
    payload JSONB) AS
$$
DECLARE
  _e JSONB;
  _c BIGINT;
  _first JSONB := '{}';
  _next JSONB := '{}';
  _key TEXT;
BEGIN
  INSERT INTO gw.intent (
    account_id,
    session_id,
    intent_no,
    step,
    campaign_id,
    scene_id,
    character_id,
    intent,
    accepted)
  VALUES (
    _account_id,
    _session_id,
    _intent_no,
    _step,
    _campaign_id,
    _scene_id,
    _character_id,
    _intent,
    true);

  FOR _e IN SELECT x FROM jsonb_array_elements(_events) x LOOP
    _c := (_e->>'character_id')::BIGINT;

    IF _c IS NULL THEN
      stream := 'scene';
      stream_id := _campaign_id || '.' || _scene_id;
    ELSE
      stream := 'character';
      stream_id := _c::TEXT;
    END IF;

    _key := stream || ':' || stream_id;

    IF _next ? _key THEN
      seq := (_next->>_key)::INT;
    ELSIF _c IS NULL THEN
      SELECT s.last_seq + 1 INTO seq
      FROM gw.scene s
      WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id;
    ELSE
      SELECT c.last_seq + 1 INTO seq
      FROM gw.character c
      WHERE c.character_id = _c;
    END IF;

    IF NOT _first ? _key THEN
      _first := _first || jsonb_build_object(_key, seq);
    END IF;

    _next := _next || jsonb_build_object(_key, seq + 1);
    event_type := _e->'payload'->>'type';
    payload := _e->'payload';

    IF _c IS NULL THEN
      INSERT INTO gw.scene_event AS x (
        campaign_id,
        scene_id,
        seq,
        type,
        payload,
        account_id,
        session_id,
        intent_no,
        step,
        engine_version)
      VALUES (
        _campaign_id,
        _scene_id,
        intent_commit.seq,
        event_type,
        intent_commit.payload,
        _account_id,
        _session_id,
        _intent_no,
        _step,
        _engine_version)
      RETURNING x.gpos INTO gpos;
    ELSE
      INSERT INTO gw.character_event AS x (
        character_id,
        seq,
        type,
        payload,
        account_id,
        session_id,
        intent_no,
        step,
        engine_version)
      VALUES (
        _c,
        intent_commit.seq,
        event_type,
        intent_commit.payload,
        _account_id,
        _session_id,
        _intent_no,
        _step,
        _engine_version)
      RETURNING x.gpos INTO gpos;
    END IF;

    RETURN NEXT;
  END LOOP;

  FOR _key IN SELECT jsonb_object_keys(_first) LOOP
    PERFORM pg_notify(
      'graywatch_events',
      jsonb_build_object(
        'stream', split_part(_key, ':', 1),
        'streamId', split_part(_key, ':', 2),
        'fromSeq', (_first->>_key)::INT,
        'toSeq', (_next->>_key)::INT - 1)::TEXT);
  END LOOP;
END;
$$ LANGUAGE PLPGSQL;

/*
 * Saves a scene's snapshot after a command, with the columns copied out of
 * it, its tokens ([{"token_id", "kind", "character_id", "name", "x", "y",
 * "side", "hidden", "hp", "max_hp", "initiative", "in_combat",
 * "is_dead"}]), and the campaign clock, which is the furthest any scene
 * has got to.
 */
CREATE OR REPLACE FUNCTION gw.scene_save(
  _campaign_id BIGINT,
  _scene_id INT,
  _state JSONB,
  _tokens JSONB,
  _engine_version TEXT) RETURNS VOID AS
$$
BEGIN
  UPDATE gw.scene SET
    state = _state,
    last_seq = (_state->>'version')::INT,
    status = _state->>'status',
    mode = _state->>'mode',
    locked = (_state->>'locked')::BOOLEAN,
    round = coalesce((_state->'combat'->>'round')::INT, 0),
    clock = (_state->>'clock')::BIGINT,
    name = coalesce(nullif(_state->>'name', ''), 'Scene'),
    engine_version = _engine_version,
    updated = now()
  WHERE campaign_id = _campaign_id AND scene_id = _scene_id;

  UPDATE gw.campaign SET
    clock = (_state->>'clock')::BIGINT
  WHERE
    campaign_id = _campaign_id
    AND clock < (_state->>'clock')::BIGINT;

  /* Small per scene, so rewrite it whole. */
  DELETE FROM gw.scene_token
  WHERE campaign_id = _campaign_id AND scene_id = _scene_id;

  INSERT INTO gw.scene_token (
    campaign_id,
    scene_id,
    token_id,
    kind,
    character_id,
    name,
    x,
    y,
    side,
    hidden,
    hp,
    max_hp,
    initiative,
    in_combat,
    is_dead)
  SELECT
    _campaign_id,
    _scene_id,
    t.token_id,
    t.kind,
    t.character_id,
    t.name,
    t.x,
    t.y,
    t.side,
    t.hidden,
    t.hp,
    t.max_hp,
    t.initiative,
    t.in_combat,
    t.is_dead
  FROM jsonb_to_recordset(_tokens) AS t (
    token_id TEXT,
    kind TEXT,
    character_id BIGINT,
    name TEXT,
    x INT,
    y INT,
    side TEXT,
    hidden BOOLEAN,
    hp INT,
    max_hp INT,
    initiative INT,
    in_combat BOOLEAN,
    is_dead BOOLEAN);
END;
$$ LANGUAGE PLPGSQL;

/*
 * Saves a character's snapshot after a command, with the columns copied out
 * of it, and keeps gw.campaign_character in step with the events written.
 * _preview is the derived draft sheet (the engine works it out).
 */
CREATE OR REPLACE FUNCTION gw.character_save(
  _character_id BIGINT,
  _state JSONB,
  _preview JSONB,
  _events JSONB,
  _engine_version TEXT) RETURNS VOID AS
$$
DECLARE
  _e JSONB;
  _scene TEXT := _state->>'sceneId';
BEGIN
  UPDATE gw.character SET
    state = _state,
    last_seq = (_state->>'version')::INT,
    name = coalesce(
      _state->'sheet'->>'name',
      _state->'build'->'details'->>'name',
      ''),
    status = _state->>'status',
    level = greatest(jsonb_array_length(_state->'levels'), 1),
    build = _state->'build',
    sheet = nullif(_state->'sheet', 'null'),
    preview = _preview,
    campaign_id = nullif(split_part(_scene, '.', 1), '')::BIGINT,
    scene_id = nullif(split_part(_scene, '.', 2), '')::INT,
    hp = (_state->'live'->>'hp')::INT,
    max_hp = (_state->'sheet'->>'maxHp')::INT,
    engine_version = _engine_version,
    updated = now()
  WHERE character_id = _character_id;

  FOR _e IN SELECT x FROM jsonb_array_elements(_events) x LOOP
    CASE _e->>'type'
      WHEN 'character.attached' THEN
        INSERT INTO gw.campaign_character (campaign_id, character_id, status)
        VALUES ((_e->>'campaignId')::BIGINT, _character_id, _e->>'status');
      WHEN 'character.approved' THEN
        UPDATE gw.campaign_character SET
          status = 'approved'
        WHERE
          character_id = _character_id
          AND campaign_id = (_e->>'campaignId')::BIGINT
          AND status = 'pending';
      WHEN 'character.detached' THEN
        UPDATE gw.campaign_character SET
          status = 'left',
          departed = now()
        WHERE
          character_id = _character_id
          AND status IN ('pending', 'approved');
      ELSE
        NULL;
    END CASE;
  END LOOP;
END;
$$ LANGUAGE PLPGSQL;
