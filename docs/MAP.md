# The map: sources, processing and approximations

## Sources

| Data | Source | Licence |
| --- | --- | --- |
| Streets, paths, railways, buildings, land use, water, trees, places | OpenStreetMap, through the OSM API in 20 small tiles | ODbL |
| Elevation | SRTM 1 arc-second tile N47E018 from the Mapzen Terrain Tiles on AWS | public data, attribution |

Overpass was the first choice, but its public servers did not answer when the map was built, so `tools/mapdata/fetch_osm.py` uses the main OSM API. Google Maps was not used.

To rebuild (Python with numpy, scipy, Pillow and shapely):

```
npm run map:fetch   # downloads into tools/mapdata/.cache
npm run map:build   # writes public/map
```

## Frame

- 1 game metre is 1 real metre. The map covers 9.9 × 8.3 km.
- The origin is Fő tér (47.4743° N, 18.8235° E). x points east, z points south.
- The projection is a local plane. Over this area the error is far below the accuracy of the source data.

## Real

- Position, shape, name and class of streets, tracks, footpaths and railway lines, one-way rules and roundabouts
- Building outlines, and house numbers and floor counts where OSM has them
- Hills and valleys. The ground is a 5 m grid made from 30 m elevation data
- Outlines of lakes, streams, forests, fields, vineyards, parks and cemeteries
- Position and names of shops, restaurants, offices, churches, viewpoints and bus stops

## Approximated

**Terrain**
- SRTM measures the tops of trees and houses. A filter removes them, so single slopes can be wrong by a few metres.
- The elevation data contains the viaduct as a wall. The valley under it was rebuilt from profiles up- and downstream, with a floor of about 149 m and the decks at 169 m.
- Cliffs are sharpened along the lines mapped in OSM, because 30 m data smooths them away.
- Roads, streams and house plots are cut into the ground so wheels, water and floors fit.

**Landmarks**
- The viaduct, Sándor–Metternich Castle, Szily–Fáy Castle, the churches, the station platforms, Nyakas-kő, Madárszirt and the Kaptárkövek are modelled by hand in code. Position and outline are right. Proportions follow public descriptions, and ornaments are simplified.
- The niches of the Kaptárkövek and the shapes of single rocks are free interpretations.

**Buildings**
- Colours, windows, doors, chimneys and roof materials are generated from the building type.
- Missing floor counts are estimated from type and area. Roof shapes are always generated.
- The front door is on the wall that faces the closest street.
- Interiors are modular and invented. Their size does not follow the outline of the building.

**Street furniture and plants**
- Where OSM has no street lights, fences, garden trees or parked cars, they are placed by rule.
- Forest trees are scattered inside the real forest outlines. The mix of species is a guess. Single trees mapped in OSM stand in their real place.

**Transport**
- The two town bus lines join real stops in a plausible order. They are not the official routes or timetable.
- Trains run on the real line at invented times.

**Safety**
- Bathing areas with buoys at the lakes exist only in the game. They say nothing about where swimming is allowed in reality.
- The game lets you walk on rocks and tracks that may be protected or closed in reality.

**People**
- Residents are generated and assigned to buildings at random. Names of real people in the OSM data, such as doctors' surgeries, are removed.
