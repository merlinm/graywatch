# Graywatch

A virtual tabletop for fifth-edition-compatible role-playing, with a rules
engine that resolves play and Postgres that records every event.

See [docs/DESIGN.md](docs/DESIGN.md) for the architecture.

## Layout

- `packages/engine`: pure TypeScript rules engine, shared by server and client
- `packages/server`: Postgres schema, migrations and the intent → event pipeline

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

Apply migrations to a database:

```bash
DATABASE_URL=postgres://... pnpm --filter @graywatch/server migrate
```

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
