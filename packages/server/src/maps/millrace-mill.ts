import { blob, Plan, path, rect, union, wander, type PlannedMap } from './plan';

/** Millrace's watermill on the Wend at evening: the race and its wheel, the mill floor, the yard and the miller's house; below, the dark cellar. */
export const MILLRACE_MILL: PlannedMap = {
  id: 'millrace-mill',
  name: 'Millrace mill and cellar',
  width: 300,
  height: 300,
  about:
    'The Barrow watermill on the Wend at evening: a millrace turning the great wheel, grindstones and the oak shaft on the mill floor, a yard of sacks and the lamplit miller’s house; down the cellar stair, dark storerooms, a rented store with a locked strongbox, a flooded old sluice tunnel and a rat-ridden corner.',
  plan: () => {
    const p = new Plan({ w: 300, h: 300, ground: 'grass', light: 'dim', seed: 401 });
    /* The Wend along the north: shallows and reeds at its edges, deep in midstream. */
    const course: [number, number][] = [
      [-10, 12],
      [80, 18],
      [170, 9],
      [250, 16],
      [310, 10],
    ];
    p.paint(wander(course, 58, 11, 0.25), 'mud');
    p.water(wander(course, 52, 12, 0.2));
    p.water(wander(course, 26, 13, 0.2), true);
    p.scatter('reeds', wander(course, 54, 11, 0.25), 18, { gap: 9, onlyOn: '.~' });
    /* Meadow on the banks; the yard and the house garden. */
    p.paint(blob(250, 70, 40, 14, 0.4), 'meadow').paint(blob(40, 150, 30, 15, 0.4), 'meadow');
    /* The lane between the river and the race, bridged where it crosses the races. */
    p.paint(
      path(
        [
          [0, 64],
          [100, 62],
          [196, 60],
          [236, 70],
          [256, 98],
          [300, 104],
        ],
        10,
      ),
      'road',
    );
    /* The head race from the river down to the wheel, the tail race back to the river. */
    const head = path(
      [
        [16, 34],
        [34, 74],
        [70, 92],
        [150, 98],
        [176, 98],
      ],
      8,
    );
    const tail = path(
      [
        [176, 98],
        [196, 86],
        [210, 44],
      ],
      8,
    );
    p.paint(
      path(
        [
          [16, 34],
          [34, 74],
          [70, 92],
          [150, 98],
          [176, 98],
          [196, 86],
          [210, 44],
        ],
        12,
      ),
      'flagstone',
    );
    p.water(union(head, tail), true);
    p.floor(rect(26, 58, 16, 8), 'planks').floor(rect(198, 56, 18, 8), 'planks');
    p.floor(rect(84, 88, 8, 16), 'planks');
    /* The sluice gate at the head of the race, and the wheel in the race against the mill's north wall. */
    p.block(rect(52, 82, 3, 10), 'timber');
    p.block(rect(138, 95, 22, 6), 'timber');
    p.prop('ladder', 149, 98, { w: 6, h: 22, rot: 90 });
    /* The mill: thick stone walls, a door to the yard and one towards the house. */
    p.room(rect(108, 106, 76, 78), {
      floor: 'planks',
      wall: 'stonewall',
      t: 2,
      doors: [
        { side: 'w', at: 20, w: 6, open: true },
        { side: 'e', at: 46, w: 4 },
      ],
    });
    /* The great oak shaft from the wheel to the spur wheel, the two pairs of grindstones it turns. */
    p.block(rect(148, 101, 3, 5), 'timber').block(rect(148, 108, 3, 18), 'timber');
    p.prop('roundtable', 149.5, 130, { r: 5 });
    p.prop('statue', 132, 134, { r: 4.5 }).prop('statue', 167, 134, { r: 4.5 });
    p.prop('crate', 132, 126, { w: 4, h: 3 }).prop('crate', 167, 126, { w: 4, h: 3 });
    /* Sacks of grain and flour, the miller's table, the ladder to the loft. */
    for (const [x, y] of [
      [128, 172],
      [131, 173],
      [134, 172],
      [129, 176],
      [133, 176],
      [137, 175],
      [140, 112],
      [143, 113],
      [140, 116],
      [170, 160],
      [173, 161],
      [170, 164],
    ] as const)
      p.prop('haystack', x, y, { r: 1.4 });
    p.prop('table', 171, 114, { w: 8, h: 4 }).prop('chair', 171, 118).prop('shelf', 178, 124, { w: 2, h: 8 });
    p.prop('barrel', 176, 172).prop('barrel', 176, 176).prop('crate', 171, 176);
    p.prop('ladder', 114, 114, { w: 3, h: 7 });
    p.prop('bench', 150, 166, { w: 14, h: 3 }).prop('crate', 142, 176).prop('crate', 146, 176).prop('crate', 158, 174).prop('barrel', 134, 158);
    p.prop('haystack', 154, 158, { r: 1.4 }).prop('haystack', 157, 157, { r: 1.4 }).prop('haystack', 160, 159, { r: 1.4 });
    /* The cellar stair: through a trapdoor in the mill floor, down through the rock, shut at the foot of the wall. */
    p.wall(rect(0, 184, 300, 116), 'rock');
    p.stairs(rect(114, 168, 8, 34));
    p.door(rect(114, 182, 8, 2));
    /* The yard west of the mill: a cart, hay and sacks, a fence along the race. */
    p.paint(blob(70, 140, 30, 16, 0.3), 'dirt');
    p.paint(
      path(
        [
          [88, 64],
          [88, 104],
          [100, 128],
          [108, 129],
        ],
        6,
      ),
      'dirt',
    );
    p.prop('cart', 74, 128, { rot: 75 }).prop('haystack', 56, 146, { r: 4 }).prop('haystack', 62, 156, { r: 3 });
    for (const [x, y] of [
      [90, 150],
      [93, 151],
      [90, 154],
      [94, 155],
    ] as const)
      p.prop('haystack', x, y, { r: 1.4 });
    p.prop('crate', 84, 162).prop('barrel', 96, 166).prop('barrel', 99, 164);
    p.prop('well', 46, 124);
    /* The miller's house: kitchen with its hearth, the back room, a door to the lane and one to the mill. */
    p.room(rect(204, 112, 60, 48), {
      floor: 'planks',
      wall: 'stonewall',
      t: 2,
      doors: [
        { side: 'n', at: 12, w: 4 },
        { side: 'w', at: 26, w: 4 },
      ],
    });
    p.line(240, 113, 240, 158, { t: 2 });
    p.door(rect(239, 140, 2, 4));
    p.hazard(rect(206, 140, 3, 8), 'lava');
    p.light(209, 144, { name: 'Hearth', bright: 10, dim: 15 });
    p.prop('table', 222, 130, { w: 8, h: 4 }).prop('chair', 217, 126).prop('chair', 227, 126).prop('bench', 222, 135, { w: 6, h: 2 });
    p.prop('shelf', 222, 115, { w: 10, h: 2 }).prop('barrel', 235, 152).prop('rug', 222, 146, { w: 8, h: 6, tint: '#6a4a2a' });
    p.prop('bed', 248, 120, { w: 4, h: 7 }).prop('bed', 258, 120, { w: 4, h: 7 }).prop('chest', 258, 154).prop('chest', 248, 154);
    p.light(222, 130, { name: 'Lamp', bright: 10, dim: 15 }).light(252, 136, { name: 'Lamp', bright: 5, dim: 10 });
    p.light(218, 110, { name: 'Lamp over the door', bright: 5, dim: 10 });
    /* The garden: beds of kale and roots, a woodpile. */
    p.paint(rect(212, 164, 50, 16), 'dirt');
    for (let x = 214; x < 260; x += 7) p.rough(rect(x, 166, 4, 12), 'crops');
    p.prop('crate', 274, 130).prop('crate', 274, 134).prop('barrel', 196, 166);
    /* Trees and bushes on the banks and about the yard. */
    p.scatter('tree', union(rect(0, 70, 30, 110), rect(270, 140, 30, 40), rect(230, 76, 70, 20)), 9, { gap: 18, r: [6, 8] });
    p.scatter('bush', union(rect(0, 40, 300, 30), rect(0, 160, 110, 22), rect(186, 106, 18, 76)), 14, { gap: 10 });

    /* ---------------- The cellar below: rock all round, low ground, no light. */
    p.level(rect(0, 0, 300, 300), 'high');
    p.level(rect(0, 186, 300, 114), 'low');
    p.stairs(rect(114, 168, 8, 34));
    /* The mill's own stores, west. */
    p.room(rect(38, 194, 60, 44), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 'e', at: 10, w: 4 }] });
    p.prop('shelf', 50, 198, { w: 14, h: 2 }).prop('shelf', 72, 198, { w: 14, h: 2 });
    for (const [x, y] of [
      [46, 210],
      [49, 211],
      [46, 214],
      [50, 215],
      [46, 218],
    ] as const)
      p.prop('haystack', x, y, { r: 1.4 });
    p.prop('barrel', 86, 230).prop('barrel', 90, 230).prop('barrel', 88, 226).prop('crate', 46, 230).prop('crate', 50, 230).prop('crate', 70, 226);
    /* The store rented to the grain-factor: a passage with a loose flag that springs a trap, a locked door, his strongbox. */
    p.floor(rect(160, 205, 32, 10), 'flagstone');
    p.paint(rect(175, 205, 5, 10), 'tile');
    p.room(rect(190, 194, 64, 48), { floor: 'flagstone', wall: 'stonewall', t: 2, doors: [{ side: 'w', at: 12, w: 4 }] });
    p.line(222, 195, 222, 215, { t: 2 });
    p.door(rect(222, 215, 2, 5));
    p.line(222, 220, 222, 241, { t: 2 });
    p.prop('crate', 198, 200).prop('crate', 202, 200).prop('crate', 198, 236).prop('crate', 202, 236).prop('barrel', 214, 236).prop('barrel', 214, 232);
    p.prop('table', 206, 220, { w: 6, h: 4 }).prop('chair', 210, 225).prop('chair', 203, 225).prop('bed', 216, 202, { w: 4, h: 7 });
    p.prop('chest', 246, 234, { w: 4, h: 3 }).prop('shelf', 238, 198, { w: 14, h: 2 }).prop('table', 238, 220, { w: 4, h: 8 }).prop('chair', 244, 220);
    p.prop('rug', 238, 228, { w: 8, h: 6, tint: '#5a3a5a' });
    /* The rat corner: an older, rougher hole off the passage, full of rubble, bones and nests. */
    p.floor(
      wander(
        [
          [104, 218],
          [96, 244],
          [80, 262],
        ],
        8,
        17,
        0.3,
      ),
      'dirt',
    );
    const rats = blob(62, 270, 20, 18, 0.3);
    p.floor(rats, 'cave');
    p.rough(blob(52, 276, 10, 19, 0.35), 'rubble');
    p.prop('bones', 70, 266, { r: 3 }).prop('bones', 56, 262).prop('web', 46, 260, { r: 5 }).prop('mushrooms', 74, 280, { tint: '#b8a888' });
    p.prop('crate', 76, 272, { rot: 30 }).prop('barrel', 66, 282);
    /* The old sluice tunnel: brick-lined, running towards the river, flooded and deep at its far end behind a grate. */
    const sluice: [number, number][] = [
      [150, 216],
      [158, 252],
      [210, 268],
      [292, 262],
    ];
    p.wall(path(sluice, 16), 'brick');
    p.floor(path(sluice, 10), 'flagstone');
    p.floor(rect(146, 214, 10, 6), 'flagstone');
    p.water(
      path(
        [
          [156, 244],
          [158, 252],
          [210, 268],
          [292, 262],
        ],
        10,
      ),
    );
    p.water(
      path(
        [
          [244, 266],
          [292, 262],
        ],
        10,
      ),
      true,
    );
    p.block(rect(272, 257, 2, 10), 'timber');
    p.rough(blob(190, 264, 5, 20, 0.3), 'rubble');
    /* The vaulted passage at the foot of the stair, joining them all. */
    p.floor(rect(96, 202, 66, 16), 'flagstone');
    p.prop('pillar', 108, 210).prop('pillar', 130, 210);
    return p;
  },
};
