/** Land cover classes; ids match tools/mapdata/build_map.py */
export const Cover = {
  open: 0, garden: 1, forest: 2, scrub: 3, farmland: 4, meadow: 5, vineyard: 6, orchard: 7, water: 8, wetland: 9, rock: 10, sand: 11,
  industrial: 12, park: 13, cemetery: 14, pitch: 15, parking: 16, construction: 17, allotments: 18, ballast: 19, road: 20, plaza: 21,
  path: 22, building: 23,
} as const;

/** Ground colours (sRGB) per class for the summer base look. */
export const COVER_RGB: [number, number, number][] = [
  [104, 110, 66], [88, 102, 56], [62, 70, 40], [82, 92, 52], [146, 130, 84], [104, 114, 60], [108, 104, 68], [90, 106, 56], [84, 86, 64],
  [76, 92, 58], [146, 137, 118], [172, 154, 116], [126, 122, 114], [80, 104, 52], [90, 106, 60], [76, 108, 54], [92, 92, 95],
  [146, 128, 104], [92, 106, 56], [114, 106, 98], [82, 82, 86], [150, 142, 132], [136, 120, 92], [108, 101, 90],
];
