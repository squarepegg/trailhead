# Model credits

All models are released under CC0 1.0 (public domain); no attribution is required, but here it is anyway.

## Riders

From [tevy.dev](https://tevy.dev):

- `mountain-bicycle-lod1.glb`: [Mountain Bicycle](https://tevy.dev/models/mountain-bicycle), v1
- `cyclist-lod1.glb`: [Cyclist](https://tevy.dev/models/cyclist), v1

The meshes use EXT_meshopt_compression and KHR_texture_basisu, so the app loads them with the meshopt decoder and the Basis transcoder in `../basis/`.

## Scenery

`scenery.glb` bundles models by [Quaternius](https://quaternius.com), fetched from [poly.pizza](https://poly.pizza):

- [Stylized Nature MegaKit](https://quaternius.com/packs/stylizednaturemegakit.html): pines, broadleaf trees, rocks, pebbles, grass, ferns, flowers, flowering bush
- [Medieval Village Pack](https://poly.pizza/bundle/x-NsHhjhlrfY): Fantasy Inn (the pub), barrel, bench, crate, hay, bonfire

The bundle was merged, de-duplicated, simplified (trees and barrel), textured at 512 px WebP, and meshopt-compressed with [glTF-Transform](https://gltf-transform.dev). Foliage materials are alpha-cutout.
