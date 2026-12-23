# Development

## Why this technology

TypeScript, three.js and Vite: the game starts from a link, needs no installation and no licence, and the same build runs on Windows, macOS, Linux and phones. The interface is plain DOM. Physics is a small kinematic solver of its own, because walking and arcade driving on a height field do not need a full rigid-body engine.

## Stages

Every stage ended with a playable version and its own commit.

1. **World:** map pipeline, terrain, roads, player, camera, collision
2. **Buildings and vehicles:** landmarks, driving, traffic, trains
3. **People:** residents, dialogue, shops, interactive objects, interiors
4. **Life:** economy, jobs, missions, inventory, homes, activities, saves, menus
5. **Polish:** weather, seasons, lighting, sound, touch controls, graphics levels, tests

## Structure

| Folder | Contents |
| --- | --- |
| `tools/mapdata` | Python scripts that turn raw map data into `public/map` |
| `src/world` | map loading, terrain, roads, buildings, landmarks, plants, water, sky, interiors, routing |
| `src/entities` | characters, animals, vehicles, traffic |
| `src/npc` | residents, their routines and dialogue |
| `src/game` | main loop, driving, jobs, missions, races, economy, weather, saves |
| `src/audio` | synthesized effects, engines, ambience and music |
| `src/ui` | HUD, menus, map, dialogue, touch controls |
| `src/core` | math, input, camera, events, adaptive resolution |

Systems talk through an event bus (`src/core/events.ts`). Missions, awards and sound listen to the same events, for example `buy`, `fish` or `race`.

## Performance

- Terrain is a quadtree. Tiles are built on demand within a time budget and dropped when unused.
- Buildings are merged into 640 m blocks. Plants turn into flat images beyond 58 m. Props and parked cars are instanced around the player.
- Traffic and pedestrians exist only near the player. Other residents are simulated by their timetable.
- At 1280 × 720 a frame takes about 470 to 640 draw calls on High and 300 to 380 on Low, with 0.9 to 1.6 million triangles.

The frame rate has not been measured on real graphics hardware: development ran on a machine without a GPU. The 30 to 60 FPS target is a goal that the numbers above and the adaptive resolution support, not a measured result.

## Tests

`npm test` checks map scale, landmark positions, elevations, routes between landmarks, save files and game data.

`npm run e2e` plays the game in a headless browser. Each file in `tests/e2e/checks` runs in its own page: jobs, all missions, favours, races, activities, driving and memory use, entering buildings, saving and loading, and touch input with real touch events. Add `--dist` to test the finished build.

`tests/e2e/shot.mjs` takes screenshots of any spot in any state.

## Known limits

- Sound was checked through measurements and spectrograms, not by ear.
- The controller code has not been tried with a physical controller.
- There is no damage model beyond a condition value and bumps.
- Trains can be watched but not boarded.
- Vehicle prices, wages and rents are scaled so that progress takes hours, not years.
