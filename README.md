# Worldsmith

<p align="center">
  <a href="https://youtu.be/webftXg1AEs">
    <img src="docs/images/video.jpg" alt="Watch the Worldsmith presentation video" width="100%">
  </a>
</p>

**Procedural planets, generated in your browser.** 101 kinds of world, built on the GPU in raw WebGL2: no
dependencies, no textures, no server. Every world is a type and a seed, so a link brings it back exactly.

**[Try it in your browser](https://ovidiuvio.github.io/worldsmith/)** ([mirror](https://worldsmith-an1.pages.dev/)) · [Watch the presentation](https://youtu.be/webftXg1AEs) · [Quick start](#quick-start) · [User guide](docs/GUIDE.md) ·
[How it works](docs/ARCHITECTURE.md)

## A hundred and one kinds of world

| | | |
|:---:|:---:|:---:|
| ![Terran](docs/images/w-terran.jpg) | ![Emerald World](docs/images/w-emerald.jpg) | ![Gaia World](docs/images/w-gaia.jpg) |
| Terran | Emerald World | Gaia World |
| ![Ocean](docs/images/w-ocean.jpg) | ![Dune](docs/images/w-dune.jpg) | ![Glacial](docs/images/w-glacial.jpg) |
| Ocean | Dune | Glacial |
| ![Alpine](docs/images/w-alpine.jpg) | ![Subsurface Ocean](docs/images/w-europa.jpg) | ![Toxic](docs/images/w-toxic.jpg) |
| Alpine | Subsurface Ocean | Toxic |
| ![Crystalline](docs/images/w-crystalline.jpg) | ![Ecumenopolis at night](docs/images/w-ecumenopolis.jpg) | ![Machine World at night](docs/images/w-machine.jpg) |
| Crystalline | Ecumenopolis, night side | Machine World |

Terrestrial worlds are grown rather than painted: tectonic plates, erosion and rivers, a climate with its biomes,
weather systems and a layered atmosphere.

![A terran world seen whole and close up](docs/images/closeup.jpg)

## Gas giants and their moons

![A ringed giant with its moons](docs/images/s-system.jpg)

| | |
|:---:|:---:|
| ![A moon under its giant](docs/images/s-moonview.jpg) | ![A close pass of a moon](docs/images/s-flyby.jpg) |
| A moon world, its giant in the sky | Click any moon and you are there |

Giants have flowing bands and storms, rings, aurora and up to 16 moons plus a swarm; eclipses and transits fall where
they should, and the giant lights its moons.

| | | |
|:---:|:---:|:---:|
| ![Gas giant in its Painted Belts look](docs/images/g-painted.jpg) | ![Rose giant](docs/images/g-rose.jpg) | ![Furnace giant](docs/images/g-furnace.jpg) |

## Beyond planets

| | |
|:---:|:---:|
| ![Asteroid field](docs/images/b-asteroids.jpg) | ![Ring world](docs/images/b-ringworld.jpg) |
| Asteroid field | Ring world |
| ![Dyson swarm](docs/images/b-dyson.jpg) | ![Noetic loom](docs/images/b-loom.jpg) |
| Dyson swarm | Noetic Loom |
| ![Shattered world](docs/images/b-shattered.jpg) | ![Broken world](docs/images/b-broken.jpg) |
| Shattered | Broken |
| ![Crescent](docs/images/b-crescent.jpg) | ![Shrouded world](docs/images/b-shrouded.jpg) |
| Crescent | Shrouded |

## Make it yours

![The interface: types on the left, controls on the right](docs/images/ui-tune.jpg)

Hundreds of controls change the world in front of you; looks and colourways give a type other faces, and the share
link carries your changes.

| | |
|:---:|:---:|
| ![The atlas of all types](docs/images/ui-atlas.jpg) | ![The survey map](docs/images/ui-map.jpg) |
| The atlas | The survey map |

The same seed, two looks:

| | |
|:---:|:---:|
| ![Terran, the default Woven look](docs/images/l-woven.jpg) | ![The same world in its Classic look](docs/images/l-classic.jpg) |
| Terran: Woven, the default | Terran: Classic |
| ![Gas giant, default](docs/images/l-giant.jpg) | ![The same giant in Painted Belts](docs/images/l-painted.jpg) |
| Gas giant: default | Gas giant: Painted Belts |

## A camera crew included

Scripted flights around any world or system, an in-picture HUD in seven styles, generated music and a recorded
soundtrack, and an offline renderer that makes films frame by frame at up to 8K. The presentation above was made
with it. Below is a flight in to Lauria V, a terran world (type `terran`, seed `145237`):

<p align="center">
  <a href="https://youtu.be/2jyObj279h0">
    <img src="https://img.youtube.com/vi/2jyObj279h0/maxresdefault.jpg" alt="Watch Lauria V, a Worldsmith flight around a terran world" width="100%">
  </a>
  <br>
  <a href="https://youtu.be/2jyObj279h0">▶ Watch <i>Lauria V</i> on YouTube</a>
</p>

| | |
|:---:|:---:|
| ![Survey HUD](docs/images/c-survey.jpg) | ![Cockpit HUD](docs/images/c-cockpit.jpg) |
| ![Mission control HUD](docs/images/c-mission.jpg) | ![Hologram HUD](docs/images/c-holo.jpg) |

## Quick start

Open [the published app](https://ovidiuvio.github.io/worldsmith/), or download the code and open `index.html` in Chrome
(or another Chromium browser) or Firefox; it works straight from disk. To make one
self-contained file:

```bash
node build.mjs
```

The result is `dist/worldsmith.html`.

| key | does |
|---|---|
| `R` | random seed |
| `←` `→` | previous / next type |
| `[` `]` | previous / next seed |
| `G` | atlas of all types |
| `M` | survey map |
| `T` `I` `E` `C` | tune, data, export, cinema panels |
| `?` | all shortcuts |

A world is its type and seed, with changes in `o`:

```
index.html?type=terran&seed=7&q=high
index.html?type=gas-giant&seed=3&o={"look":"painted-belts"}
index.html?system=ringed-colossus&seed=1
```

## Requirements

* WebGL2 with `EXT_color_buffer_float`, on a desktop GPU.
* Developed on an Apple M4 Max in Chrome. Still pictures of the main kinds of world have also been checked in Firefox
  on the same machine. **Windows, Linux, Safari, phones and weaker GPUs are untested**, as is recording video in
  anything but Chrome; reports are welcome.
* Quality is chosen under Tune → Rendering or with `?q=low|medium|high|ultra|max`. High is the default; Ultra and Max
  need several gigabytes of video memory.

## Project layout

| path | contents |
|---|---|
| `src/core`, `src/shaders` | math, random, colour, WebGL helpers, shared GLSL |
| `src/gen` | types, specs, presets, colour variants, looks, terrain and gas baking, moon systems |
| `src/render` | sky, post-processing and one renderer family per kind of world |
| `src/ui` | interface, atlas, survey map, export and the Cinema tab |
| `src/cinema`, `src/audio` | camera patterns and film rendering, generated music |
| `music` | the soundtrack; your own packed tracks land beside it |
| `tools` | screenshots, contact sheets, the map baker, the film renderer, the music packer |
| `test` | unit tests (`npm test`) and browser checks |
| `docs` | [guide](docs/GUIDE.md), [architecture](docs/ARCHITECTURE.md), [terrain and plugins](docs/FEATURES.md), [controls](docs/CONTROLS.md), [sky](docs/SKY.md), [colour rules](docs/COLOR-BIBLE.md) |

Status: work in progress. See [CONTRIBUTING.md](CONTRIBUTING.md) to help.

## Licence

The code is under the [MIT license](LICENSE). The [soundtrack](music/soundtrack/LICENSE.md) is © Ovidiu Ionescu under
CC BY 4.0. Third-party code and data are listed in [CREDITS.md](CREDITS.md). Contains modified Copernicus
Sentinel data 2016 & 2017 (EOxCloudless by EOX IT Services GmbH, CC BY 4.0) as a few derived colour values.
