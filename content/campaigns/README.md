# Graywatch campaigns

Three connected campaigns, written for Graywatch on SRD 5.1 rules, in our own words. Each takes a party of three to six characters up two
levels; together they open a longer story that ends, in a later campaign, with the fall of the Winter Queen.

| Campaign            | Levels | Chapters | Sessions |
| ------------------- | ------ | -------- | -------- |
| The Tithe Cart      | 1 → 3  | 3        | 3–4      |
| The Unlit Lanterns  | 3 → 5  | 4        | 6–8      |
| The Gray Watch      | 5 → 7  | 4        | 6–8      |

## Layout

Each campaign folder holds its lore, in the order a GM would meet it:

- `players/`: lore written for the table: the setting primer, letters, notices, songs. The GM reveals each one in play.
- `gm/`: lore for the GM alone: the campaign overview, the hidden truth behind it, and a guide to each chapter. These are never revealed.

A file's name (less its number and extension) is only for sorting; the lore's title is its first heading. Pictures (`.webp`, `.png`,
`.jpg`) are lore too; a picture's title comes from `titles` in `campaign.json`, else from its file name.

Each scene in `campaign.json` may carry `encounters`: the fights prepared on its map. When a GM adds the campaign, each
monster is placed as a hidden token and each fight becomes an encounter roster, sized for three characters. Monsters marked
`"from": 4` (or 5, 6) are for bigger parties: placed hidden, named for the party size, and left out of the roster for the GM
to add. A scene may also carry `npcs`: the people met there (`monster` is their statblock, `name` theirs), placed shown on
the neutral side (`"side": "party"` for an ally, `"hidden": true` for someone to be found). Adding the campaign again sets up
any of its maps already in the campaign that have no encounters or monsters yet. Positions are in feet;
`pnpm --filter @graywatch/server exec tsx src/packageCheck.ts` lists any monster or NPC off open floor or on another.

The map of the Lantern Vale grows with the story: `art/region_map.py` draws it as three SVGs, one per campaign, and
`art/render-maps.cjs` renders them into each campaign's `players/` folder, so the server never draws text:

    python3 content/campaigns/art/region_map.py /tmp/vale && node content/campaigns/art/render-maps.cjs /tmp/vale

## Format

Lore is plain Markdown, kept to what the book viewer shows:

- `#` the title (one per file), `##` and `###` headings;
- paragraphs, `*italic*`, `**bold**`;
- `>` set-apart text: letters, notices, orders, and the GM's read-aloud passages;
- `-` and `1.` lists;
- `---` a scene break.

No tables, links or pictures inside lore (this README is not lore). An italic line right under the title is its epigraph.
