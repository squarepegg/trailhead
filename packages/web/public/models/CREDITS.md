# Model credits

All models are CC0 1.0 (public domain) except the vinish.dev bikes, which are CC BY 4.0 and credited below. CC0 needs no attribution, but here it is anyway.

## Riders

From [tevy.dev](https://tevy.dev):

- `mountain-bicycle-lod1.glb`: [Mountain Bicycle](https://tevy.dev/models/mountain-bicycle), v1
- `cyclist-lod1.glb`: [Cyclist](https://tevy.dev/models/cyclist), v1
- `casual-walker-lod1.glb`: [Casual Walker](https://tevy.dev/models/casual-walker), v1
- `dog-walker-lod1.glb`: [Dog Walker](https://tevy.dev/models/dog-walker), v1
- `hiker-lod1.glb`: [Hiker](https://tevy.dev/models/hiker), v1
- `road-worker-lod1.glb`: [Road Worker](https://tevy.dev/models/road-worker), v1
- `astronaut-lod1.glb`: [Astronaut in Spacesuit](https://tevy.dev/models/astronaut), v1

The meshes use EXT_meshopt_compression and KHR_texture_basisu, so the app loads them with the meshopt decoder and the Basis transcoder in `../basis/`.

## vinish.dev bikes (CC BY 4.0)

- `enduro-bike-lod1.glb`: "Enduro Bike" by [vinish.dev](https://vinish.dev/free-3d-models/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the [Bicycles pack](https://vinish.dev/free-3d-models/bicycles).
- `mountain-bike-lod1.glb`: "Mountain Bike" by [vinish.dev](https://vinish.dev/free-3d-models/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the [Bicycles pack](https://vinish.dev/free-3d-models/bicycles).
- `bmx-bike-lod1.glb`: "BMX Bike" by [vinish.dev](https://vinish.dev/free-3d-models/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the [Bicycles pack](https://vinish.dev/free-3d-models/bicycles).
- `electric-bike-lod1.glb`: "Electric Bike" by [vinish.dev](https://vinish.dev/free-3d-models/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the [Bicycles pack](https://vinish.dev/free-3d-models/bicycles).

Changes: all simplified (enduro about 42k triangles, mountain 40k, BMX 33k, electric 35k) triangles and meshopt-compressed with [glTF-Transform](https://gltf-transform.dev); frame and accent colours are repainted per project at runtime; the downhill variant adds a triple-crown fork (crowns, long stanchions, number plate) built in `src/triple-crown.ts`. The same credit is shown in the page footer.

## Scenery

`scenery.glb` bundles models by [Quaternius](https://quaternius.com), fetched from [poly.pizza](https://poly.pizza):

- [Stylized Nature MegaKit](https://quaternius.com/packs/stylizednaturemegakit.html): pines, broadleaf trees, rocks, pebbles, grass, ferns, flowers, flowering bush
- [Medieval Village Pack](https://poly.pizza/bundle/x-NsHhjhlrfY): Fantasy Inn (the pub), barrel, bench, crate, hay, bonfire

The bundle was merged, de-duplicated, simplified (barrel), textured at 512 px WebP, and meshopt-compressed with [glTF-Transform](https://gltf-transform.dev). Foliage materials are alpha-cutout. Its trees were moved out into `nature.glb`.

`nature.glb` holds the full-detail trees from the same Stylized Nature MegaKit (CC0, by Quaternius, via poly.pizza): `Pine_1` to `Pine_5`, `CommonTree_1` to `CommonTree_5`, `DeadTree_1` and `DeadTree_5` (1.6k to 6.3k triangles each; the app thins them per quality tier at load). Built with the glTF-Transform CLI: `merge`, `dedup`, `webp --quality 85` (1024 px textures kept), the scenes folded into one, `BLEND` leaf materials set to alpha-cutout (0.5), then `meshopt --level medium`.

`village.glb`: from the [Medieval Village Pack](https://poly.pizza/bundle/x-NsHhjhlrfY) by Quaternius (CC0, via poly.pizza): Bell Tower, Fantasy House 1 and 2, Stable, Market Stand 1 and 2, Well. Merged and de-duplicated into one scene and meshopt-compressed with the glTF-Transform CLI; the models carry flat-colour materials, no textures.
