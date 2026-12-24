# Graywatch

A virtual tabletop for fifth-edition-compatible role-playing, with a rules
engine that resolves play and Postgres that records every event.

See [docs/DESIGN.md](docs/DESIGN.md) for the architecture.
[docs/graywatch-ruleset.md](docs/graywatch-ruleset.md) is the design of a second
ruleset, being tried out.

## Layout

- `packages/engine`: pure TypeScript rules engine, shared by server and client
- `packages/server`: Postgres schema, migrations, the intent → event pipeline,
  and the HTTP/WebSocket gateway
- `packages/client`: bare-bones React client (Vite), using the engine for previews

## Run it locally (Docker)

```bash
docker compose up --build
```

Then open http://localhost:8080. The first start seeds a demo table: a GM,
two players (Alice and Bob) sharing a party of one character of every class
(barbarian, cleric, two fighters, monk, rogue, wizard), and two maps with
pictures: the crypt hall (goblins, a priest and a hidden skeleton) and the
flooded ossuary (the undead), each with an encounter ready to start. A demo
seeded by an older version gets the maps, pictures, encounters and party members it lacks
on the next start, so after pulling, rebuild:
`docker compose up --build`. Sign in as anyone with the
development sign-in (it lets anyone who can reach the port sign in as
anyone, so the compose file binds to 127.0.0.1 only). Open a second browser
or a private window to play another account; each tab is its own session.

Postgres is on 127.0.0.1:5433 (user, password and database `graywatch`).
Start over with `docker compose down -v`.

To host it for real (Google sign-in, Cloud SQL, behind nginx), see
[docs/HOSTING.md](docs/HOSTING.md).

Maps can be written outside Graywatch, by hand or with an AI that reads the picture: the
format is [packages/client/public/map-format.html](packages/client/public/map-format.html),
also served by every Graywatch at `/map-format.html`.

## Develop

```bash
pnpm install
```

```bash
pnpm --filter @graywatch/engine test
```

The server tests need a Postgres database (they drop and recreate its `gw` schema):

```bash
DATABASE_URL=postgres://postgres@localhost:5432/graywatch_test pnpm --filter @graywatch/server test
```

Run the server against your own Postgres, and the client's dev server
(http://localhost:5173, forwarding the API to :8080):

```bash
DATABASE_URL=postgres://... GRAYWATCH_DEV_SIGNIN=1 GRAYWATCH_SEED=1 pnpm --filter @graywatch/server start
```

```bash
pnpm --filter @graywatch/client dev
```

Server settings (environment): `DATABASE_URL`, `PORT` (8080),
`GRAYWATCH_STATIC_DIR` (built client to serve), `GRAYWATCH_DEV_SIGNIN=1`,
`GRAYWATCH_SEED=1` (demo table into an empty database; tops up an older demo), `GRAYWATCH_SECURE=1`
(Secure cookies, behind HTTPS).

Apply migrations to a database:

```bash
DATABASE_URL=postgres://... pnpm --filter @graywatch/server migrate
```

CI (GitHub Actions) runs typecheck, format check, tests against a Postgres
service, the client build and the Docker build.

Formatting: TypeScript with Prettier, SQL with the pg_lens formatter
(`pglens format`, settings in `.pglens.json`):

```bash
pnpm format
```

```bash
pglens format --check packages/server/migrations/*.sql
```

## Licence notice for rules content

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License,
available at https://creativecommons.org/licenses/by/4.0/legalcode.
