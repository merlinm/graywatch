# Lanternhold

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
pnpm --filter @lanternhold/engine test
```

The server tests need a Postgres database (they drop and recreate its `public` schema):

```bash
DATABASE_URL=postgres://postgres@localhost:5432/lanternhold_test pnpm --filter @lanternhold/server test
```

Apply migrations to a database:

```bash
DATABASE_URL=postgres://... pnpm --filter @lanternhold/server migrate
```

## Licence notice for rules content

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License,
available at https://creativecommons.org/licenses/by/4.0/legalcode.
