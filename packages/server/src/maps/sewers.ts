import { blob, disc, Plan, rect, type PlannedMap } from './plan';

/** Sewers under a city: channels and walkways, grates, a sunken cistern, a smugglers' den. */
export const SEWERS: PlannedMap = {
  id: 'sewers',
  name: 'Sewers',
  width: 200,
  height: 200,
  about: 'Brick sewers under the city: deep channels with wading shallows, footbridges, iron grates, a sunken cistern and a smugglers’ den.',
  plan: () => {
    const p = new Plan({ w: 200, h: 200, ground: 'cobble', solid: 'brick', light: 'dark', seed: 606 });
    /* The main channel east to west, and the branch from the north. */
    p.floor(rect(0, 80, 200, 40), 'cobble');
    p.floor(rect(80, 0, 40, 80), 'cobble');
    p.water(rect(0, 88, 200, 24)).water(rect(0, 94, 200, 12), true);
    p.water(rect(88, 0, 24, 88)).water(rect(94, 0, 12, 94), true);
    /* Footbridges. */
    p.floor(rect(40, 88, 8, 24), 'planks')
      .floor(rect(160, 88, 8, 24), 'planks')
      .floor(rect(88, 40, 24, 6), 'planks');
    /* Iron grates across the channels. */
    p.prop('cage', 187, 100, { w: 2, h: 24 }).prop('cage', 100, 6, { w: 24, h: 2 });
    /* The smugglers' den in an old storm vault. */
    const den = rect(12, 12, 58, 46);
    p.room(den, { wall: 'brick', floor: 'planks', doors: [{ side: 's', at: 22, w: 5 }] });
    p.floor(rect(34, 58, 9, 22), 'cobble');
    /* A side tunnel north-east, half fallen in, with a ladder to the street. */
    p.floor(rect(120, 28, 60, 9), 'cobble');
    p.floor(rect(172, 14, 9, 23), 'cobble');
    p.rough(blob(146, 32, 6, 1, 0.3), 'rubble');
    /* The outflow south-west. */
    p.floor(rect(36, 120, 10, 78), 'cobble');
    p.water(rect(39, 120, 4, 78));
    p.prop('cage', 41, 197, { w: 10, h: 2 });
    /* The cistern: a round chamber below, with a stair down. */
    p.floor(rect(145, 119, 10, 17), 'cobble');
    const cistern = disc(150, 166, 30);
    p.floor(cistern, 'flagstone');
    p.water(disc(150, 168, 18)).water(disc(150, 168, 11), true);
    p.level(rect(110, 133, 90, 67), 'low');
    p.stairs(rect(145, 123, 10, 10));
    /* Muck on the walkways. */
    p.rough(blob(70, 116, 5, 2, 0.3), 'mud')
      .rough(blob(116, 60, 4, 3, 0.3), 'mud')
      .rough(blob(14, 84, 4, 4, 0.3), 'mud');
    /* The den: contraband, bunks, a table for counting coin. */
    p.prop('table', 40, 30, { w: 10, h: 5 }).prop('chair', 34, 30).prop('chair', 46, 30).prop('chair', 40, 25);
    for (const x of [18, 24, 30]) p.prop('bed', x, 20, { w: 4, h: 7, tint: '#6a5a4a' });
    for (const [x, y] of [
      [56, 18],
      [60, 18],
      [64, 18],
      [56, 22],
      [60, 22],
    ] as const)
      p.prop('crate', x, y);
    p.prop('barrel', 62, 50).prop('barrel', 66, 50).prop('barrel', 66, 46).prop('chest', 18, 50).prop('rug', 40, 42, { w: 12, h: 6, tint: '#6a2a2a' });
    p.prop('boat', 140, 100, { w: 5, h: 14, rot: 90 });
    p.prop('ladder', 176, 16).prop('bones', 37.5, 150, { r: 1.5 }).prop('crate', 172, 32);
    /* The cistern's pillars. */
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      p.prop('column', 150 + Math.cos(a) * 24, 166 + Math.sin(a) * 24, { r: 2 });
    }
    /* Few lights: the den's lanterns, a street grate, a lamp at the cistern stair. */
    p.light(26, 34, { name: 'Lantern', bright: 15, dim: 15 }).light(56, 36, { name: 'Lantern', bright: 15, dim: 15 });
    p.light(100, 100, { name: 'Light through a street grate', bright: 5, dim: 15 });
    p.light(176, 18, { name: 'Light down the ladder shaft', bright: 5, dim: 10 });
    p.prop('torch', 158, 126).prop('torch', 46, 84);
    p.light(150, 168, { name: 'Pale glow in the cistern', bright: 0, dim: 15 });
    return p;
  },
};
