# Third-party render assets

All assets used by `export_pbr.py` and `furnish.py` come from [Poly Haven](https://polyhaven.com/license) under **CC0 1.0** (public domain, commercial use allowed, no attribution required; credited here anyway). `node fetch-assets.cjs` downloads them into `downloads/` (git-ignored) and checks every file against the MD5 published by the Poly Haven API. No asset was purchased and no paid API was used.

| Asset | Type | Used in the bundle | Authors | Source |
| --- | --- | --- | --- | --- |
| Modern Coffee Table 01 (`modern_coffee_table_01`) | model | yes | Amin | https://polyhaven.com/a/modern_coffee_table_01 |
| Modern Arm Chair 01 (`modern_arm_chair_01`) | model | yes | Vibrant Nordic | https://polyhaven.com/a/modern_arm_chair_01 |
| Modern Wooden Cabinet (`modern_wooden_cabinet`) | model | yes | Patrik Pangerl | https://polyhaven.com/a/modern_wooden_cabinet |
| Potted Plant 02 (`potted_plant_02`) | model | yes | Rico Cilliers | https://polyhaven.com/a/potted_plant_02 |
| Potted Plant 01 (`potted_plant_01`) | model | yes | Rico Cilliers | https://polyhaven.com/a/potted_plant_01 |
| Potted Plant 04 (`potted_plant_04`) | model | yes | James Ray Cock | https://polyhaven.com/a/potted_plant_04 |
| Modern Ceiling Lamp 01 (`modern_ceiling_lamp_01`) | model | yes | James Ray Cock | https://polyhaven.com/a/modern_ceiling_lamp_01 |
| Wooden Table 02 (`wooden_table_02`) | model | yes | Serhii Khromov | https://polyhaven.com/a/wooden_table_02 |
| Dining Chair 02 (`dining_chair_02`) | model | yes | James Ray Cock | https://polyhaven.com/a/dining_chair_02 |
| Side Table 01 (`side_table_01`) | model | yes | James Ray Cock | https://polyhaven.com/a/side_table_01 |
| Hanging Picture Frame 02 (`hanging_picture_frame_02`) | model | yes | James Ray Cock | https://polyhaven.com/a/hanging_picture_frame_02 |
| Book Encyclopedia Set 01 (`book_encyclopedia_set_01`) | model | yes | John Malcolm | https://polyhaven.com/a/book_encyclopedia_set_01 |
| Ceramic Vase 01 (`ceramic_vase_01`) | model | yes | James Ray Cock | https://polyhaven.com/a/ceramic_vase_01 |
| Wooden Bowl 01 (`wooden_bowl_01`) | model | yes | Oliver Harries | https://polyhaven.com/a/wooden_bowl_01 |
| Shrub 04 (`shrub_04`) | model | fetched, not placed | Rico Cilliers | https://polyhaven.com/a/shrub_04 |
| Tree Small 02 (`tree_small_02`) | model | fetched, not placed | Rico Cilliers | https://polyhaven.com/a/tree_small_02 |
| Outdoor Table Chair Set 01 (`outdoor_table_chair_set_01`) | model | fetched, not placed | James Ray Cock | https://polyhaven.com/a/outdoor_table_chair_set_01 |
| Shrub 02 (`shrub_02`) | model | fetched, not placed | Rico Cilliers | https://polyhaven.com/a/shrub_02 |
| Shrub 03 (`shrub_03`) | model | fetched, not placed | Rico Cilliers | https://polyhaven.com/a/shrub_03 |
| Throw Pillows 01 (`throw_pillows_01`) | model | fetched, not placed | Serhii Khromov | https://polyhaven.com/a/throw_pillows_01 |
| Wood Floor (`wood_floor`) | texture | yes | Dimitrios Savva | https://polyhaven.com/a/wood_floor |
| White Plaster 02 (`white_plaster_02`) | texture | yes | Rob Tuytel | https://polyhaven.com/a/white_plaster_02 |
| Plastered Wall 02 (`plastered_wall_02`) | texture | yes | Charlotte Baglioni | https://polyhaven.com/a/plastered_wall_02 |
| Concrete Wall 008 (`concrete_wall_008`) | texture | yes | Dario Barresi, Charlotte Baglioni | https://polyhaven.com/a/concrete_wall_008 |
| Box Profile Metal Sheet (`box_profile_metal_sheet`) | texture | yes | Amal Kumar | https://polyhaven.com/a/box_profile_metal_sheet |
| Long White Tiles (`long_white_tiles`) | texture | yes | Jenelle van Heerden, Sergej Majboroda | https://polyhaven.com/a/long_white_tiles |
| Large Grey Tiles (`large_grey_tiles`) | texture | yes | Rob Tuytel | https://polyhaven.com/a/large_grey_tiles |
| Marble 01 (`marble_01`) | texture | yes | Rob Tuytel | https://polyhaven.com/a/marble_01 |
| Kitchen Wood (`kitchen_wood`) | texture | fetched, not used | Rob Tuytel | https://polyhaven.com/a/kitchen_wood |
| Fine Grained Wood (`fine_grained_wood`) | texture | fetched, not used | Rob Tuytel | https://polyhaven.com/a/fine_grained_wood |
| Rough Linen (`rough_linen`) | texture | yes | colormass, Rico Cilliers | https://polyhaven.com/a/rough_linen |
| Wool Boucle (`wool_boucle`) | texture | yes | colormass, Rico Cilliers | https://polyhaven.com/a/wool_boucle |
| Waffle Pique Cotton (`waffle_pique_cotton`) | texture | yes | colormass, Rico Cilliers | https://polyhaven.com/a/waffle_pique_cotton |
| Poly Wool Herringbone (`poly_wool_herringbone`) | texture | yes | colormass, Rico Cilliers | https://polyhaven.com/a/poly_wool_herringbone |
| Leafy Grass (`leafy_grass`) | texture | yes | Charlotte Baglioni | https://polyhaven.com/a/leafy_grass |
| Square Concrete Pavers (`square_concrete_pavers`) | texture | yes | Amal Kumar | https://polyhaven.com/a/square_concrete_pavers |
| Gravel (`gravel`) | texture | yes | Dimitrios Savva | https://polyhaven.com/a/gravel |
| Oak Veneer 01 (`oak_veneer_01`) | texture | yes | Jenelle van Heerden | https://polyhaven.com/a/oak_veneer_01 |
| Wood Planks Grey (`wood_planks_grey`) | texture | yes (plot fence) | Rob Tuytel | https://polyhaven.com/a/wood_planks_grey |
| Wood Chips (`wood_chips`) | texture | yes (planting beds) | eye-candy.xyz | https://polyhaven.com/a/wood_chips |
| Dry Orchard Meadow (`dry_orchard_meadow`) | hdri | yes | Alexander Scholten | https://polyhaven.com/a/dry_orchard_meadow |

Fabric scans (`wool_boucle`, `rough_linen`, `waffle_pique_cotton`) contribute normal maps only; their colour comes from the material palette. `tree_small_02` (2.06 M triangles) and `shrub_04` are fetched but not placed because they exceed the web triangle budget.

## Authored for IRGE

The sofa, beds (headboard, frame, mattress, duvet, pillows, throw) and close-coupled toilet are built procedurally in `library.py`, and the entrance canopy, wall lanterns, gutters, downpipes, plot fence and planting beds in `export_pbr.py`. They are original geometry written for this repository and carry its licence; their surfaces use the CC0 textures above. No CC0 model of a contemporary sofa, upholstered bed or toilet that fits the interior was found (the only CC0 sofa, `sofa_02`, is a dark Victorian piece). Sizes, placement rules, colliders and texture budgets of every piece, authored or downloaded, are listed in [asset-registry.json](asset-registry.json).

