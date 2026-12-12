# Colour bible: every world recognisable from its thumbnail

The colour rules for every planet type. Clean colours with clear land, liquid and ice contrast against a plain dark
sky, without saturation for its own sake; planets of one class differ from each other and share a family likeness.

## Rules
1. **Identity first.** Each type owns a dominant hue + lightness. Two types of one category never share both.
2. **Natural first.** Living and geological worlds look photographed: muted vegetation (olive, never pure green),
   white or lightly tinted clouds, believable skies. Readability comes from value contrast, texture and geography, not
   saturation. Strong hues only where chemistry or artifice justifies them (sulfur, toxic, crystals, machines, glow).
   The hex values below name hue families, not paint to apply flat.
9. **Depth.** Several related tones per surface class, varying with latitude, altitude, moisture and geological
   province, with a few small accents.
3. **Liquids differ** (hex below). Do not leave every sea navy.
4. **The limb tells the type:** set atmosphere colour per type; thick hazes tint the whole disc.
5. **Clouds differ** in colour and amount; keep surface identity visible (most types ≤ 0.45 cover).
6. **Quiet sky.** For the classic sky, `spec.sky.nebula` ≤ 0.3 and `milkyWay` ≤ 0.6 unless the type is a special anomaly; give
   `spec.sky.tint` a hue that contrasts with the planet. The planet is the hero. The cosmos sky (the default) follows the photometric
   ladder of `docs/SKY.md` section 4 instead, and keeps the planet the hero by placement and brightness, not by an empty sky.
7. **Seeds vary clearly within the identity**: each class has several palette variants (different soils, rocks,
   vegetation, water, haze) so two worlds of one class look different, never like a neighbouring class.
8. Check with `node tools/contact.mjs --types ... --out qa` then `node tools/palette-check.mjs --dir qa`.

## Solid worlds (hex are sRGB targets of the dominant colours as seen from orbit)

| type | identity in one line | surface | liquid | limb / haze | clouds, night |
|---|---|---|---|---|---|
| desert | bright orange-gold sand | `#E39A3B` `#F2C57C` `#A85A24` | rare teal `#1F7F86` | pale peach `#F2B98A` | sparse cream |
| arid | dusty rose-brown scrubland, mesas | `#A8664A` `#C99A72` `#7C7A45` | muddy `#4F6A5A` | mauve `#C9A0A8` | thin tan |
| savannah | straw gold with olive tree belts | `#D2AE45` `#8F9A2E` `#B5622C` | blue-green `#1E6F78` | warm azure `#8CC6F0` | towering white |
| dune | deep burnt-orange sand seas, crimson shadows | `#D2601E` `#F08A2C` `#7A2A12` | none | rust haze `#E0854A` | dust storms ochre |
| badlands | striped brick red, maroon and cream strata | `#B2391F` `#E8CDA4` `#5E1F22` | dry white playas | dusty pink `#E6A98F` | almost none |
| salt-flat | blinding white with blush and aqua brine | `#F7F3EA` `#F0C9C4` `#CBB9A2` | aqua `#58D6C8` pink `#E78AA0` | very pale blue `#CFE6FF` | wisps |
| ocean | saturated cobalt water, tiny green islands | `#2F8F4E` | `#0A47A8` / shallows `#1FA6D8` | clear blue | big white systems |
| continental | classic green/tan continents | `#3F7F34` `#C9A35E` `#E9EEF2` | `#14508C` | blue | moderate |
| terran | Earth reference (keep as is) | – | – | blue | – |
| tropical | jade rainforest and warm turquoise shelves | `#0E8A52` `#4DBB45` | `#0A6F8E` / `#2ED3C2` | soft aqua | heavy cumulus |
| jungle | dark olive rainforest, silty brown rivers, red clearings | `#1C2C18` `#37422A` `#7E4A30` | deep blue, silt `#8A6E48` | humid soft blue | heavy white convection, low mist |
| swamp | murky olive and tea-brown water, grey mist | `#5C5A24` `#78703A` `#3D4A24` | tea `#3A2A14` | grey-olive `#A7AF8A` | flat fog banks |
| archipelago | bright aqua sea speckled with sandy isles | `#E9D49A` `#3E9A4A` | `#0E86B0` / `#35E0D6` | cyan | scattered puffs |
| pelagic | indigo abyss with dark kelp rafts and current swirls | kelp `#1F5A3A` `#7A8A2A` | `#081B5C` / `#1546A0` | deep violet-blue | giant cyclones |
| forest | rich greens with autumn orange-red regions | `#2C6A28` `#C86A22` `#8F2F1C` | `#1C4F6E` | blue-teal | moderate |
| atoll | pale turquoise lagoons and white ring reefs | `#F5E6C2` `#52A85A` | `#0C6FA6` / `#5CF0DE` | light cyan | light |
| gaia-world | luminous lime, emerald and blossom magenta, gold light | `#58C93C` `#14A06A` `#D24A9A` | `#0C63C8` / `#25D9E8` | rose-gold to blue | soft, auroras |
| super-earth | steel-teal shallow seas, ochre flat islands, thick air | `#A88A3C` `#5E7A3A` | `#1C5A68` / `#4C9C9A` | milky blue-white, thick | dense banded |
| mediterranean | limestone cream, olive and azure | `#E3D3A6` `#8A9A45` `#B97F45` | `#0E5FB4` / `#3FC0E0` | crisp azure | few |
| monsoon | deep teal-green under slate storm spirals | `#127060` `#3F8C3A` | `#124A64` | slate-blue | massive grey-white cyclones |
| steppes | pale khaki and russet grass, long cirrus | `#B3A66A` `#A5603A` `#6E7C55` | `#3D6E86` | pale steel | streaked cirrus |
| prairie | wheat gold and spring green patchwork, black soil | `#E0C84A` `#7DB334` `#4A3422` | `#2468A0` | clear light blue | fair-weather |
| highland | cool sage plateaus, plum rock, valley fog | `#6F8F72` `#8C6A86` `#C9CFC4` | `#35586E` | lavender-grey | valley mist |
| boreal | very dark blue-green conifers, mirror lakes | `#123D34` `#1F5A4A` `#9AA89A` | `#1B3E66` | cold blue | grey sheets |
| tundra | mauve-brown moss, lichen yellow, snow patches | `#8C6A5A` `#A8A04A` `#E8ECEE` | `#2E4E5E` | pale grey-blue | low overcast |
| arctic | white ice sheets with deep navy leads | `#F4F8FC` `#BFD6EA` | `#06204A` | ice blue | thin |
| snow | soft cream snow, dark pine speckle, warm low sun | `#FBF4EA` `#2E4A3A` `#D8C8C0` | frozen `#7FA8C0` | peach-grey | snow bands |
| alpine | grey granite and snow crests, deep blue valleys | `#7E8088` `#FFFFFF` `#27465A` | `#123A5C` | deep thin blue | summit streaks |
| glacial | electric cyan glaciers, dark fjords | `#7FE0F0` `#D8F6FF` `#2A8AB0` | `#04304A` | turquoise-white | light |
| ice | pale blue crust with sapphire crevasse networks | `#DCEBFA` `#7AA6E8` `#2A4CA8` | none | faint blue | none |
| frozen | cream nitrogen plains, dark red tholins | `#F0DCC0` `#8A3418` `#B9876A` | none | thin blue ring | haze layers |
| subsurface-ocean | ivory shell slashed by rust-red lineae | `#E8DCC4` `#9A3C1E` `#6F8FA8` | none | faint | plumes |
| barren | neutral lunar greys, dark maria, white rays | `#8F8D8A` `#4A484A` `#D8D6D0` | none | none | none |
| metallic | brushed steel with copper and gunmetal patches | `#A9B0B8` `#B5733C` `#3C4250` (metalness) | none | none | none |
| carbon | glossy black graphite, indigo tar, diamond glints | `#17161A` `#2A2440` sparkle `#DDEBFF` | tar `#07060C` | sooty amber-brown | dark soot |
| ash | charcoal and pale ash with sparse ember glow | `#2E2C2C` `#8E8884` ember `#FF5A1A` | none | brown-grey, dense | smoke plumes |
| lava | black basalt cut by orange-red rivers | `#14100F` `#3A201A` | lava `#FF5A00` → `#FFC030` | dim red | smoke |
| molten | mostly incandescent yellow-orange, dark crust rafts | `#FFB020` `#FF4A00` `#2A0E08` | magma | orange glow | vapour |
| sulfuric | acid yellow, orange and white with red rings | `#F4D23A` `#EE8A18` `#FBF6D8` `#B82E18` | brimstone `#C9641A` | pale yellow | plumes |
| toxic | sickly chartreuse cloud deck, dark gaps | `#B7C81E` `#6F8A0E` `#E6F06A` | acid `#8FE000` | green-yellow thick | 0.9 cover, lightning |
| irradiated | scorched black-brown, teal glass craters, violet aurora | `#3A241C` `#25C9A8` `#6A4A2A` | none | violet | ion storms |
| hydrocarbon | opaque amber-orange haze, black seas | `#C87A1E` `#7A4A18` | `#0C0804` | thick orange, blue detached layer | haze |
| ammonia | pale mint seas and lilac-white ice | `#C9C2F0` `#E8F4EE` | `#4FC7A8` | pale aqua-violet | pale bands |
| crystalline | iridescent cyan, violet and pink facets | `#6FE8FF` `#B06CFF` `#FF7FD0` `#EAF8FF` | none | prismatic pink-cyan | thin, glints |
| tidally-locked | white-hot rust dayside, green twilight ring, blue ice night | `#E8B488` `#B4401E` `#3F8A3C` `#7FA6E0` | terminator `#1F5C7A` | orange to blue | substellar storm |
| geothermal | dark slate frost with vivid emerald-turquoise vent valleys | `#28323E` `#9AB0C0` `#18D08A` | vents `#12C8C8` | dim teal | steam |
| bioluminescent | dim indigo world, cyan-magenta-emerald glow | `#141040` `#2A1858` glow `#00F0E0` `#D030FF` `#30FF90` | `#060A30` with glowing coasts | deep violet | thin; bright night side |
| fungal | magenta, plum and ochre fungal carpets | `#B03A8C` `#6A2A78` `#D8922A` `#E8D8C0` | violet-brown `#3A1A3A` | pink spore haze | pink spore swirls |
| tomb-world | ash-olive ruins, sickly green glow, brown sky | `#6F6A48` `#3E3A30` glow `#8CFF3A` | black-green `#101C10` | dirty brown-yellow | fallout clouds |
| relic-world | bronze-gold precursor geometry under teal growth | `#C09A3C` `#1F7A66` `#6A4A20` glyphs `#FFC85A` | `#0E4E5E` | golden haze | light |
| ecumenopolis | graphite-umber city, amber and white lights | `#4A423C` `#8A7A68` lights `#FFB44A` `#CFE4FF` | reservoirs `#12303E` | smoggy orange | industrial haze |
| hive-world | wet crimson-purple flesh, amber pustules | `#7A1832` `#4A1648` `#B4562A` glow `#FFB030` | ichor `#3A0A1E` | maroon | spore mist |
| machine-world | blue-black gunmetal, cold cyan and red power lines | `#1A2028` `#4A5868` glow `#20C8FF` `#FF2838` | coolant `#0A3048` | faint steel | exhaust |
| nanite-world | liquid chrome silver with oil-slick iridescence | `#C8D0D8` `#808A96` sheen `#7FF0E0` `#E0A0FF` | none | cool silver | shimmer |
| cybernetic | teal-green land fused with bright circuit grids and bronze | `#1E7A5E` `#B8863C` glow `#30FFD0` | `#0A3C5A` | teal | light |
| rust-desert | rust dust, dark basalt markings, white polar caps | `#C98A58` `#64483C` `#F2EBE2` | none | thin pink | faint dust |
| two-tone-moon | one soot-dark and one ice-bright hemisphere | `#C3BCAE` `#332A24` | none | none | none |
| dark-ice-moon | brown ancient ice with small bright impacts | `#5B5045` `#D8D2C6` | none | none | none |
| grooved-ice-moon | dark terrain cut by pale grooved ice | `#8F877C` `#544A40` | none | none | none |
| greenhouse | pale unbroken overcast | `#EADDBD` | none | cream | total |
| eyeball | one dark sea ringed by ice | `#E6ECEE` `#BCD0DA` | `#04182E` | blue | light |
| crimson-forest | wine-red and rust vegetation | `#3E221A` `#7C4A2C` | `#0A1C2A` | blue | moderate |
| haze-ocean | washed-out sea under pale deep haze | - | `#0A2F55` | milky blue | heavy, pale |
| ember-ice | white ice with glowing volcanic provinces | `#E8EDF1` `#2A2224` glow orange | none | thin blue | none |
| industrial-wasteland | grey-brown spoil under smog | `#7A6C48` `#8A7A58` | `#1C2420` | brown smog | grey |
| ochre-fracture | salmon ice, charcoal fields, fine dark fractures | `#C4845C` `#45413F` `#8A9498` | none | none | none |
| tholin-mosaic | peach plains and ragged maroon ground | `#DCAA84` `#8E563E` `#3A1C19` | none | none | none |
| sage-ice | white ice with sage and slate-green patches | `#D4D9D3` `#496562` | none | none | none |
| teal-ice | pale blue ice with teal provinces and thin fractures | `#BCCAD5` `#4A7D79` | none | none | none |
| ash-rust | grey frost, charcoal bands, rust deposits | `#A4A19D` `#302E34` `#8E5540` | none | none | none |
| rose-slate | rose-white and slate-blue mottled, densely pitted | `#CBB3BD` `#596990` | none | none | none |
| jasper-marble | brick red and slate blue marbled rock | `#87503F` `#3C4C62` `#AD9D92` | none | thin blue | streaked white |
| crimson-ember | near-black crust with red molten fields | `#32211F` `#140D0D` glow `#D81C0C` | none | thin hot haze | none |
| storm-marble | umber rock under flowing storm bands | `#5E4638` `#2B2120` | none | thin | heavy streaks and cyclones |
| olive-marble | olive and moss-dark mineral ground | `#74724A` `#363C26` `#826234` | none | thin | pale streaks |
| emerald-world | emerald and jade forest with lime-olive clearings, green end to end | `#1A7644` `#4C9C50` `#7CA648` | teal-green `#08564A` / jade `#46D2AE` | clean aqua-blue | white cumulus, faint green aurora |

Looks (`src/gen/looks-*.js`) are alternative palettes inside a type. For Hydrocarbon and Ecumenopolis the table
describes the Classic look; their defaults are now an opaque amber haze and a lamp-lit world city.

Gas giants, asteroid belt, broken, shattered, crescent, shrouded and the megastructures keep their own renderers; gas
types are already distinct. Shrouded stays deep violet-magenta.

## Surface effects that carry identity (feature plugins)

| type | effect | plugin (`src/gen/features/`) |
|---|---|---|
| dune | lee slip-face shadows across the wind | `landDuneLee` (land) |
| badlands | exposed strata bands | `landStrataBands` (land) |
| salt-flat | coloured brine ponds, hues per colourway | `landBrinePools` (land) |
| arctic, alpine, snow | sea-ice leads, ridge shading, conifer stands | `cold-*` (cold) |
| ice, subsurface-ocean | sapphire crevasses; rust lineae and cryovolcanic vents | `cold-*` (cold) |
| lava, molten, ash | layered incandescence, crust rafts, ember fissures | `volcanicGlow`, `emberFissures` (volcanic) |
| carbon, crystalline, sulfuric | facet glints; red fumarole rings | `facetGlints`, `brimstoneRings` (volcanic) |

Authoring traps: `fbm` / `tfbm` / `gnoise` are centred on 0 (add 0.5 before 0..1 thresholds); `Voro.f1` and
`Voro.border` are in radians (multiply by the frequency for cell units); the wind is tangent to the sphere, so a
stripe phase cannot be `dot(p, wind)`; cube-grid cells used as province masks show up as squares from orbit.
