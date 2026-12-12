// Physical data + strategy-game data for every planet type (docs/ARCHITECTURE.md §6).
// A spec finalizer sets spec.name (unless a preset or override chose one) and fills spec.physical and spec.game.
// Anything a preset / override already put in spec.physical or spec.game is kept and everything else is derived from it
// (so radius, density, mass and gravity, or year and day of a locked world, always agree).
// Read when present, so the numbers match what is on screen: spec.moons / spec.gas.moons.list, spec.gas.rings,
// spec.display.tidallyLocked, spec.star.temperature, spec.climate.{equatorTemp,poleTemp},
// spec.ocean.{enabled,coverage,liquid}, spec.terrain.{oceanCoverage,lava.seas}, spec.belt, spec.shatter, spec.ring,
// spec.dyson, spec.loom.
//
// spec.physical = the contract fields {radiusKm, massEarth, gravityG, dayHours, yearDays, meanTempC, minTempC,
// maxTempC, pressureBar, atmosphere:[{gas,formula,pct}], waterPct, moons} plus icePct, liquid (name or null),
// liquidPct, density (g/cm³, planets only), orbitAU, starClass, tidallyLocked, and for engineered or debris worlds
// radiusKind (what radiusKm measures), gravityKind ('spin' | 'induced') and yearKind.
(function () {
  'use strict';
  const WS = window.WS;

  const R_EARTH = 6371, RHO_EARTH = 5.514, AU_KM = 1.495978707e8;

  // ---------------------------------------------------------------- helpers
  const isNum = Number.isFinite;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const round = (x, d = 0) => { const k = 10 ** d; return Math.round(x * k) / k + 0; }; // "+ 0" turns -0 into 0
  const sig = (x, n = 3) => (x === 0 ? 0 : Number(x.toPrecision(n)));
  /** bell-ish value in [a, b] (mean of two uniforms) */
  const tri = (rng, [a, b]) => a + (b - a) * (rng.next() + rng.next()) / 2;
  const logRange = (rng, [a, b]) => (a === b ? a : Math.exp(rng.range(Math.log(a), Math.log(b))));

  // ---------------------------------------------------------------- atmospheres: [gas, nominal %, relative jitter]
  const GASES = {
    N2: ['Nitrogen', 'N₂'], O2: ['Oxygen', 'O₂'], Ar: ['Argon', 'Ar'], CO2: ['Carbon dioxide', 'CO₂'], H2O: ['Water vapor', 'H₂O'],
    CH4: ['Methane', 'CH₄'], H2: ['Hydrogen', 'H₂'], He: ['Helium', 'He'], NH3: ['Ammonia', 'NH₃'], SO2: ['Sulfur dioxide', 'SO₂'],
    H2S: ['Hydrogen sulfide', 'H₂S'], S2: ['Sulfur', 'S₂'], CO: ['Carbon monoxide', 'CO'], Ne: ['Neon', 'Ne'], Xe: ['Xenon', 'Xe'],
    Na: ['Sodium', 'Na'], K: ['Potassium', 'K'], Mg: ['Magnesium', 'Mg'], Ca: ['Calcium', 'Ca'], Fe: ['Iron vapor', 'Fe'],
    SiO: ['Silicon monoxide', 'SiO'], C2H6: ['Ethane', 'C₂H₆'], C2H2: ['Acetylene', 'C₂H₂'], HCN: ['Hydrogen cyanide', 'HCN'],
    H2SO4: ['Sulfuric acid', 'H₂SO₄'], O3: ['Ozone', 'O₃'], TiO: ['Titanium oxide', 'TiO'],
    ash: ['Volcanic ash', 'ash'], dust: ['Suspended dust', 'dust'], spore: ['Spore aerosols', 'spores'], pher: ['Pheromone aerosols', 'pheromones'],
    nano: ['Nanite aerosol', 'nanites'], smog: ['Industrial smog', 'smog'], rad: ['Radioactive fallout', 'fallout'], psi: ['Psionic ether', 'ψ'],
  };
  const mixOf = (text) => text.split(',').map((e) => { const [g, p, j] = e.trim().split(/\s+/); return [g, +p, j === undefined ? 0.2 : +j]; });
  const ATM = Object.fromEntries(Object.entries({
    earth: 'N2 77.3 .02, O2 20.9 .05, Ar .93 .15, H2O .8 .5, CO2 .04 .4',
    rich: 'N2 75.4 .02, O2 22.4 .05, Ar .9 .15, H2O 1.2 .4, CO2 .05 .4',
    gaia: 'N2 75.8 .01, O2 22.5 .03, Ar .9 .1, H2O .8 .3, CO2 .04 .3',
    humid: 'N2 75 .03, O2 21 .06, H2O 2.9 .4, Ar .9 .2, CO2 .08 .5',
    jungle: 'N2 70 .03, O2 25.4 .07, H2O 3.3 .4, Ar .8 .2, CO2 .3 .4, CH4 .06 .5',
    swamp: 'N2 73 .03, O2 18 .08, H2O 3.6 .4, CO2 2.6 .4, CH4 1.5 .5, Ar .8 .2, H2S .08 .6',
    dry: 'N2 76 .05, O2 15 .2, CO2 6.5 .4, Ar 1.6 .3, H2O .3 .5, Ne .03 .5',
    cold: 'N2 78 .02, O2 19.6 .08, Ar 1.4 .3, CO2 .4 .6, H2O .2 .5',
    thin: 'N2 76 .03, O2 20.2 .07, Ar 2 .3, CO2 .8 .5, H2O .4 .5',
    dense: 'N2 70 .05, O2 17 .15, CO2 8 .4, Ar 3 .3, H2O 1.8 .4',
    volcanic: 'N2 52 .15, CO2 35 .2, SO2 6 .4, H2O 4 .4, Ar 1.5 .3, CO .8 .5, ash 1.2 .5',
    volcanicCold: 'N2 80 .05, CO2 12 .4, H2O 3 .4, SO2 1.8 .5, Ar 1.5 .3, CH4 .6 .5',
    lavaAir: 'CO2 55 .2, SO2 21 .3, N2 14 .4, CO 6 .4, H2O 2.5 .5, Na 1.5 .6',
    rockVapor: 'Na 47 .15, O2 23 .25, SiO 19 .3, K 6.5 .4, Mg 3.2 .5, Fe 1.3 .5',
    venus: 'CO2 95.6 .01, N2 3.3 .25, SO2 .8 .5, H2SO4 .2 .5, Ar .07 .5, CO .03 .5',
    sulfur: 'SO2 61 .15, CO2 22 .3, N2 10 .4, H2S 4 .4, S2 3 .5',
    titan: 'N2 94.4 .01, CH4 4.9 .3, H2 .2 .4, C2H6 .35 .4, HCN .08 .5, C2H2 .07 .5',
    ammonia: 'N2 58 .12, H2 22 .3, CH4 11 .3, NH3 6.5 .3, He 2.4 .4, H2O .1 .5',
    carbon: 'CO 45 .2, N2 28 .2, CH4 15 .3, CO2 9 .4, C2H2 2 .5, HCN 1 .5',
    crystal: 'N2 68 .08, Ar 17 .3, O2 10 .4, CO2 3.4 .4, Ne 1.6 .4',
    exo: 'O2 42 .3, Na 29 .3, H2 22 .3, He 6 .4, K .6 .5',
    exoIce: 'O2 90 .05, H2O 7 .4, H2 3 .4',
    exoCryo: 'N2 92 .04, CH4 6 .5, CO 2 .5',
    exoMetal: 'Na 45 .25, O2 24 .3, Mg 15 .4, K 10 .4, Ca 6 .4',
    exoRock: 'H2O 42 .35, CO2 30 .35, Na 17 .35, dust 11 .4',
    exoDebris: 'SiO 45 .25, Na 23 .3, CO2 18 .4, SO2 14 .4',
    irradiated: 'N2 71 .08, CO2 19 .3, Ar 4.2 .4, O2 4 .4, rad 1.4 .5, O3 .4 .5',
    shroud: 'psi 47 .2, N2 31 .2, Xe 12 .4, Ar 7.5 .4, O3 2.5 .5',
    tidal: 'N2 74 .04, CO2 12 .3, O2 11 .25, H2O 1.8 .5, Ar 1.2 .3',
    spore: 'N2 68 .04, O2 23 .08, spore 3.5 .4, CO2 3 .4, H2O 2.1 .4, CH4 .4 .5',
    hive: 'N2 63 .05, O2 21 .1, CO2 8 .4, CH4 3.5 .4, pher 2.5 .4, NH3 1 .5, H2O 1.2 .5',
    urban: 'N2 76.5 .02, O2 19.6 .06, CO2 1.8 .4, Ar .9 .15, H2O .8 .4, smog .4 .6',
    machine: 'N2 68 .08, CO2 20 .3, Ar 6 .4, CO 3.5 .4, smog 2.5 .5',
    nanite: 'N2 71 .08, CO2 17 .3, Ar 7 .4, nano 5 .4',
    tomb: 'N2 74 .04, O2 14 .2, CO2 8.5 .4, CO 1.8 .5, rad 1.2 .5, Ar .8 .3',
    habitat: 'N2 74 .02, O2 24 .04, Ar .9 .3, H2O .8 .4, CO2 .3 .5',
    loom: 'He 58 .12, N2 30 .2, O2 10 .2, Ar 2 .4',
    sanctuary: 'N2 68 .04, O2 22 .07, Ne 6.5 .4, Ar 3 .4, psi .5 .5',
    jovian: 'H2 89.4 .015, He 10.2 .1, CH4 .3 .4, NH3 .04 .5, H2O .02 .5',
    saturnian: 'H2 92.3 .015, He 7.1 .15, CH4 .45 .4, NH3 .12 .4, H2O .01 .5',
    warmGiant: 'H2 87.2 .015, He 11.5 .1, H2O .8 .5, CH4 .4 .4, NH3 .1 .5',
    uranian: 'H2 80.5 .025, He 16.8 .1, CH4 2.5 .3, H2O .12 .5, NH3 .05 .5',
    methaneGiant: 'H2 68 .04, He 16 .12, CH4 14 .2, C2H6 1.6 .4, NH3 .4 .4',
    hydrogenGiant: 'H2 95.6 .008, He 3.9 .15, CH4 .35 .4, NH3 .15 .5',
    heliumGiant: 'He 59 .1, H2 38 .12, CH4 1.7 .4, Ne 1.1 .4, H2O .2 .5',
    hotGiant: 'H2 84 .02, He 14.2 .08, CO .9 .4, H2O .6 .5, Na .09 .5, K .02 .5',
    roaster: 'H2 83 .02, He 15 .08, CO .8 .4, H2O .5 .5, SiO .3 .5, Na .2 .5, TiO .03 .5',
  }).map(([k, v]) => [k, mixOf(v)]));

  /** composition in percent (2 decimals), sorted, summing to exactly 100 */
  function atmosphere(rng, key) {
    const parts = (ATM[key] || ATM.earth).map(([g, p, j]) => [g, p * (1 + j * (rng.next() * 2 - 1))]);
    const total = parts.reduce((s, p) => s + p[1], 0);
    const units = parts.map(([g, p]) => [g, Math.round((p / total) * 10000)]).sort((a, b) => b[1] - a[1]);
    units[0][1] = 10000 - units.slice(1).reduce((s, u) => s + u[1], 0);
    return units.filter((u) => u[1] > 0).map(([g, u]) => ({ gas: GASES[g][0], formula: GASES[g][1], pct: u / 100 }));
  }

  // ---------------------------------------------------------------- stars (main sequence): [T K, L sun, M sun]
  const STARS = [[2400, 0.0005, 0.08], [3200, 0.006, 0.2], [3700, 0.05, 0.47], [4400, 0.17, 0.67], [5000, 0.38, 0.8], [5772, 1, 1],
    [6300, 1.9, 1.18], [7000, 3.8, 1.4], [8500, 12, 1.9], [10000, 40, 2.6], [15000, 500, 5], [25000, 12000, 12], [40000, 180000, 30]];
  function star(T) {
    const t = clamp(T, STARS[0][0], STARS[STARS.length - 1][0]);
    let i = 0;
    while (i < STARS.length - 2 && t > STARS[i + 1][0]) i++;
    const [t0, l0, m0] = STARS[i], [t1, l1, m1] = STARS[i + 1], k = (t - t0) / (t1 - t0);
    return { L: Math.exp(Math.log(l0) + (Math.log(l1) - Math.log(l0)) * k), M: Math.exp(Math.log(m0) + (Math.log(m1) - Math.log(m0)) * k) };
  }
  function starClass(T) {
    const bands = [['O', 30000, 50000], ['B', 10000, 30000], ['A', 7500, 10000], ['F', 6000, 7500], ['G', 5200, 6000], ['K', 3700, 5200], ['M', 2400, 3700]];
    const b = bands.find(([, lo]) => T >= lo);
    if (!b) return 'L';
    return `${b[0]}${clamp(Math.floor(((b[2] - T) / (b[2] - b[1])) * 10), 0, 9)} V`;
  }

  // ---------------------------------------------------------------- type profiles
  // r radius km · d density g/cm³ · t mean °C · lo/hi spread below/above the mean · p pressure bar · atm mix key
  // w liquid water % · ice % · liquid/lp other surface liquid · day hours · hab habitability · alb Bond albedo
  // haz: always hazards (string) and possible ones [name, chance] · res: [name, min, max, chance]; the first is signature
  const PROFILES = {
    desert: { r: [5000, 7000], d: [4.9, 5.6], t: [24, 38], lo: [40, 60], hi: [16, 28], p: [0.55, 1.15], atm: 'dry', w: [1, 7], ice: [0, 2], day: [20, 52], hab: [40, 55], alb: 0.32,
      haz: ['Extreme heat', ['Dust storms', 0.8], ['Water scarcity', 0.85], ['Sandblasting winds', 0.3]],
      res: [['Silica Sands', 4, 5], ['Solar Energy', 3, 5, 0.95], ['Rare Earths', 1, 4, 0.7], ['Lithium Brines', 1, 3, 0.5], ['Buried Aquifers', 1, 2, 0.45], ['Base Metals', 1, 3, 0.4]],
      hooks: ['Rust-gold ergs and basalt ridges roll under a hard white sun, with brine seas covering just {water} of the surface',
        'Daytime heat soars to {max} on this parched world, where life clings to buried aquifers',
        'Wind-cut buttes and shimmering basins stretch to every horizon beneath a dust-laden sky'] },
    arid: { r: [5200, 7100], d: [4.9, 5.6], t: [18, 28], lo: [35, 50], hi: [16, 24], p: [0.7, 1.2], atm: 'dry', w: [8, 20], ice: [1, 5], day: [19, 40], hab: [46, 62],
      haz: [['Water scarcity', 0.85], ['Dust storms', 0.55], ['Wildfires', 0.3], ['Flash floods', 0.3]],
      res: [['Base Metals', 3, 4], ['Solar Energy', 3, 4, 0.85], ['Rare Earths', 2, 4, 0.6], ['Hardy Crops', 1, 3, 0.6], ['Buried Aquifers', 2, 3, 0.4], ['Salt Minerals', 1, 3, 0.35]],
      hooks: ['Scrub-dotted mesas and pale dust plains wait on brief seasonal rains',
        'Cracked red uplands and shallow, shrinking seas make up this dry world, only {water} of it open water',
        'Hardy thornlands thrive wherever the rare rains pool in the lowlands'] },
    savannah: { r: [5600, 7300], d: [5.0, 5.6], t: [22, 29], lo: [18, 30], hi: [14, 20], p: [0.9, 1.25], atm: 'earth', w: [28, 48], ice: [0, 3], day: [20, 34], hab: [68, 82],
      haz: [['Wildfires', 0.65], ['Predator herds', 0.5], ['Seasonal drought', 0.6]],
      res: [['Food', 3, 5], ['Grazing Herds', 3, 5, 0.9], ['Fertile Soil', 2, 4, 0.7], ['Biodiversity', 2, 4, 0.5], ['Solar Energy', 2, 3, 0.45], ['Base Metals', 1, 3, 0.45]],
      hooks: ['Endless amber grasslands, stitched with flat-crowned groves, follow the rhythm of wet and dry seasons',
        'Great migrating herds cross sun-warmed plains between seas covering {water} of the surface',
        'A long dry season and a violent wet one paint these grasslands gold, then green'] },
    dune: { r: [4600, 6800], d: [4.4, 5.4], t: [28, 46], lo: [45, 70], hi: [20, 34], p: [0.5, 1.0], atm: 'dry', w: [0, 1], ice: [0, 0.5], day: [22, 70], hab: [24, 40], alb: 0.35,
      haz: ['Dust storms', 'Water scarcity', ['Sandblasting winds', 0.7], ['Quicksand', 0.2], ['Burrowing megafauna', 0.35]],
      res: [['Silica Sands', 5, 5], ['Solar Energy', 4, 5], ['Wind Energy', 3, 5, 0.6], ['Rare Earths', 2, 4, 0.6], ['Sandborne Crystals', 1, 3, 0.35], ['Buried Aquifers', 1, 1, 0.3]],
      hooks: ['Seas of sand with dunes taller than towers march across entire continents',
        'Ceaseless winds sculpt star dunes and barchan fields from pole to pole under skies hazed with grit',
        'Nothing but dune oceans and wind-scoured gravel, baking to {max} at noon'] },
    badlands: { r: [5000, 6900], d: [4.8, 5.5], t: [16, 30], lo: [35, 55], hi: [18, 28], p: [0.6, 1.1], atm: 'dry', w: [3, 12], ice: [0, 4], day: [18, 38], hab: [36, 52],
      haz: [['Flash floods', 0.6], ['Rockfalls', 0.5], ['Water scarcity', 0.65], ['Dust storms', 0.4]],
      res: [['Rare Earths', 3, 5], ['Base Metals', 3, 4, 0.8], ['Hydrocarbons', 2, 4, 0.6], ['Precious Metals', 1, 3, 0.45], ['Salt Minerals', 2, 3, 0.35], ['Precursor Fossils', 1, 2, 0.15]],
      hooks: ['Canyon systems slice through banded red strata, exposing a billion years of sediment',
        'Hoodoos, buttes and dry riverbeds record the oceans this world once had',
        'A maze of gorges and salt pans glows crimson at every sunrise'] },
    'salt-flat': { r: [4600, 6600], d: [4.6, 5.4], t: [20, 36], lo: [35, 55], hi: [18, 28], p: [0.55, 1.05], atm: 'dry', w: [2, 10], ice: [0, 1], day: [20, 48], hab: [28, 44], alb: 0.45,
      haz: ['Water scarcity', ['Blinding glare', 0.6], ['Corrosive salt storms', 0.55], ['Sinkholes', 0.3]],
      res: [['Lithium Brines', 4, 5], ['Salt Minerals', 4, 5, 0.95], ['Solar Energy', 3, 5, 0.8], ['Rare Earths', 1, 3, 0.4], ['Buried Aquifers', 1, 2, 0.3], ['Base Metals', 1, 2, 0.3]],
      hooks: ['Blinding white evaporite basins mark where oceans boiled away',
        'Mirror-bright salt crusts crackle across dead sea floors beneath a fierce sky',
        'The ghost of a vanished ocean lies in dazzling pans of halite and gypsum'] },
    ocean: { r: [5800, 7600], d: [4.6, 5.3], t: [12, 22], lo: [16, 30], hi: [12, 18], p: [1.0, 1.8], atm: 'humid', w: [88, 97], ice: [1, 5], day: [18, 32], hab: [62, 76],
      haz: [['Hurricanes', 0.75], ['Rogue waves', 0.6], ['Limited land', 0.45]],
      res: [['Marine Harvest', 4, 5], ['Fresh Water', 4, 5, 0.8], ['Tidal Energy', 3, 5, 0.7], ['Biodiversity', 2, 4, 0.6], ['Deuterium', 2, 3, 0.45], ['Dissolved Metals', 1, 3, 0.3]],
      hooks: ['A global sea covers {water} of this world, broken only by scattered volcanic islands',
        'Deep blue gyres and towering storm fronts wheel above an almost endless ocean',
        'Island chains rise like beads from abyssal water that spans {water} of the planet'] },
    continental: { r: [5700, 7100], d: [5.1, 5.6], t: [10, 18], lo: [40, 60], hi: [22, 30], p: [0.85, 1.25], atm: 'earth', w: [55, 70], ice: [3, 12], day: [20, 30], hab: [82, 93],
      haz: [['Seismic activity', 0.35], ['Severe storms', 0.3], ['Wildfires', 0.2]],
      res: [['Food', 4, 5], ['Base Metals', 3, 5, 0.85], ['Fresh Water', 3, 5, 0.8], ['Timber', 2, 4, 0.7], ['Biodiversity', 2, 4, 0.6], ['Rare Earths', 1, 3, 0.35]],
      hooks: ['Balanced continents and oceans, with water over {water} of the globe, hold forests, deserts and ice caps alike',
        'From polar ice to tropical rainforest, its continents host nearly every biome',
        'Winding rivers cross fertile landmasses set in oceans that cover {water} of the globe'] },
    tropical: { r: [5600, 7200], d: [5.0, 5.6], t: [25, 31], lo: [12, 18], hi: [10, 16], p: [1.05, 1.55], atm: 'humid', w: [55, 75], ice: [0, 0], day: [19, 30], hab: [70, 84],
      haz: [['Endemic disease', 0.6], ['Hurricanes', 0.55], ['Aggressive fauna', 0.35]],
      res: [['Biodiversity', 4, 5], ['Food', 4, 5, 0.9], ['Medicinal Flora', 3, 5, 0.75], ['Timber', 3, 4, 0.6], ['Marine Harvest', 2, 4, 0.5], ['Hydrocarbons', 1, 2, 0.2]],
      hooks: ['Steaming rainforests and warm turquoise shallows wrap this humid world',
        'Daily downpours feed mangrove coasts and teeming reefs beneath towering cumulus',
        'Jade jungles and sunlit lagoons bask in a balmy {T}'] },
    swamp: { r: [5300, 6900], d: [4.8, 5.4], t: [20, 28], lo: [12, 20], hi: [10, 16], p: [1.2, 1.8], atm: 'swamp', w: [45, 62], ice: [0, 1], day: [22, 36], hab: [52, 66],
      haz: ['Endemic disease', ['Quagmires', 0.7], ['Toxic miasma', 0.35], ['Aggressive fauna', 0.4]],
      res: [['Peat & Biomass', 4, 5], ['Medicinal Flora', 3, 5, 0.8], ['Hydrocarbons', 2, 4, 0.6], ['Biodiversity', 3, 4, 0.6], ['Food', 1, 3, 0.4], ['Organic Precursors', 2, 3, 0.3]],
      hooks: ['Mist-shrouded bayous and peat bogs sprawl across low, drowned continents',
        'Mangrove labyrinths and tannin-black channels breathe a heavy, humid fog',
        'Endless wetlands steam beneath thick clouds, rank with decay and new growth'] },
    archipelago: { r: [5200, 7000], d: [4.9, 5.5], t: [23, 28], lo: [10, 16], hi: [8, 13], p: [1.0, 1.4], atm: 'humid', w: [82, 92], ice: [0, 1], day: [18, 30], hab: [70, 82],
      haz: [['Tsunamis', 0.55], ['Volcanic eruptions', 0.5], ['Hurricanes', 0.5]],
      res: [['Marine Harvest', 4, 5], ['Geothermal Energy', 3, 4, 0.7], ['Reef Calcite', 2, 4, 0.7], ['Tidal Energy', 3, 4, 0.6], ['Precious Metals', 1, 3, 0.4], ['Biodiversity', 2, 4, 0.5]],
      hooks: ['Thousands of volcanic islands and reef-ringed straits scatter across a shallow sea',
        'Island arcs trace restless plate boundaries through bright, warm water covering {water} of the surface',
        'No true continent exists, only chains of green islands strung between lagoons'] },
    pelagic: { r: [6200, 8400], d: [3.9, 4.7], t: [8, 20], lo: [14, 26], hi: [10, 16], p: [1.2, 2.6], atm: 'humid', w: [100, 100], ice: [0, 0], day: [16, 28], hab: [42, 56],
      haz: ['No dry land', ['Hurricanes', 0.75], ['Rogue waves', 0.6], ['Leviathan fauna', 0.35]],
      res: [['Marine Harvest', 4, 5], ['Kelp Biomass', 3, 5, 0.8], ['Deuterium', 3, 5, 0.8], ['Tidal Energy', 3, 5, 0.65], ['Dissolved Metals', 1, 3, 0.45], ['Research Anomalies', 1, 2, 0.2]],
      hooks: ['Not a single rock breaks the surface of this abyssal waterworld',
        'Planet-spanning currents carry drifting kelp mats the size of continents',
        'Beneath relentless storms lies an ocean hundreds of kilometers deep'] },
    terran: { r: [5900, 6900], d: [5.3, 5.6], t: [11, 18], lo: [45, 65], hi: [22, 32], p: [0.9, 1.15], atm: 'earth', w: [60, 74], ice: [4, 10], day: [21, 28], hab: [88, 97],
      haz: [['Severe storms', 0.25], ['Seismic activity', 0.2]],
      res: [['Food', 4, 5], ['Biodiversity', 4, 5, 0.85], ['Fresh Water', 4, 5, 0.85], ['Timber', 3, 4, 0.7], ['Base Metals', 2, 4, 0.65], ['Hydrocarbons', 1, 3, 0.35]],
      hooks: ['Blue oceans, green continents and drifting weather systems mark an Earth-like jewel',
        'A thriving biosphere flourishes across temperate continents set in seas covering {water} of the surface',
        'Mild seasons, abundant liquid water and rich biodiversity make this a world worth fighting for'] },
    jungle: { r: [5700, 7300], d: [5.0, 5.5], t: [26, 33], lo: [10, 16], hi: [10, 16], p: [1.1, 1.7], atm: 'jungle', w: [40, 60], ice: [0, 0], day: [20, 32], hab: [64, 78],
      haz: ['Aggressive fauna', ['Endemic disease', 0.7], ['Hostile flora', 0.55], ['Wildfires', 0.2]],
      res: [['Biodiversity', 5, 5], ['Medicinal Flora', 4, 5, 0.9], ['Timber', 4, 5, 0.75], ['Food', 3, 4, 0.6], ['Rare Earths', 1, 3, 0.3], ['Organic Precursors', 2, 3, 0.35]],
      hooks: ['A choking green canopy smothers every continent, alive with predators',
        'Strangler vines, giant trees and hungry fauna fight for light under steaming skies',
        'Hyper-fertile forests regrow overnight in air thick with pollen and humidity'] },
    forest: { r: [5500, 7000], d: [5.0, 5.5], t: [10, 16], lo: [30, 45], hi: [18, 25], p: [0.9, 1.3], atm: 'rich', w: [45, 62], ice: [2, 8], day: [20, 32], hab: [80, 90],
      haz: [['Wildfires', 0.55], ['Severe storms', 0.2], ['Territorial fauna', 0.3]],
      res: [['Timber', 5, 5], ['Biodiversity', 3, 5, 0.8], ['Food', 3, 4, 0.7], ['Fresh Water', 3, 5, 0.7], ['Base Metals', 2, 3, 0.4], ['Medicinal Flora', 2, 4, 0.35]],
      hooks: ['Deep deciduous and evergreen woodland carpets nearly every continent',
        'Autumn-gold and pine-dark forests stretch unbroken between clear rivers and lakes',
        'Old-growth giants rise from misty valleys across a mild, wooded world'] },
    atoll: { r: [5300, 6800], d: [4.9, 5.4], t: [24, 28], lo: [8, 12], hi: [6, 10], p: [1.0, 1.3], atm: 'humid', w: [88, 95], ice: [0, 0], day: [20, 30], hab: [70, 82],
      haz: [['Hurricanes', 0.55], ['Sea-level surges', 0.4], ['Reef predators', 0.25]],
      res: [['Marine Harvest', 4, 5], ['Reef Calcite', 3, 5, 0.9], ['Biodiversity', 3, 5, 0.7], ['Food', 2, 4, 0.6], ['Tidal Energy', 2, 3, 0.4], ['Pearl Shell', 1, 3, 0.35]],
      hooks: ['Ring-shaped reefs cradle turquoise lagoons across a warm global sea',
        'Coral crowns of sunken volcanoes form necklaces of fertile islands',
        'Shallow lagoons glow cyan between palm-fringed rings of living reef'] },
    arctic: { r: [5200, 7000], d: [4.8, 5.4], t: [-28, -14], lo: [35, 50], hi: [18, 28], p: [0.8, 1.2], atm: 'cold', w: [8, 22], ice: [65, 82], day: [18, 40], hab: [26, 40], alb: 0.5,
      haz: ['Whiteout blizzards', ['Crevasse fields', 0.45], ['Polar night', 0.55]],
      res: [['Water Ice', 4, 5], ['Hydrocarbons', 2, 4, 0.7], ['Marine Harvest', 2, 3, 0.6], ['Rare Earths', 1, 3, 0.5], ['Hardy Livestock', 1, 3, 0.3], ['Base Metals', 2, 3, 0.35]],
      hooks: ['Sea ice and snowfields blanket a world locked in permanent winter, with ice over {ice} of its surface',
        'Auroras ripple above frozen seas and wind-carved drifts',
        'Long polar nights and howling katabatic winds rule its ice-bound continents'] },
    tundra: { r: [5200, 6900], d: [4.9, 5.5], t: [-8, 2], lo: [30, 45], hi: [20, 28], p: [0.8, 1.2], atm: 'cold', w: [35, 55], ice: [15, 30], day: [19, 36], hab: [40, 56], alb: 0.38,
      haz: [['Permafrost collapse', 0.6], ['Whiteout blizzards', 0.45], ['Biting insect swarms', 0.25]],
      res: [['Hydrocarbons', 3, 5], ['Base Metals', 2, 4, 0.7], ['Fresh Water', 3, 4, 0.6], ['Hardy Livestock', 2, 3, 0.55], ['Peat & Biomass', 2, 3, 0.5], ['Rare Earths', 1, 3, 0.3]],
      hooks: ['Mosses, lichens and meltwater ponds carpet the permafrost during brief summers',
        'Treeless plains thaw into a patchwork of bogs before winter returns',
        'Frost-heaved ground and braided meltwater rivers define this sub-arctic world'] },
    alpine: { r: [4800, 6600], d: [5.0, 5.7], t: [-4, 8], lo: [30, 45], hi: [18, 26], p: [0.45, 0.8], atm: 'thin', w: [20, 40], ice: [18, 35], day: [20, 32], hab: [50, 66],
      haz: ['Avalanches', ['Thin air', 0.6], ['Rockfalls', 0.35], ['Seismic activity', 0.35]],
      res: [['Base Metals', 3, 5], ['Precious Metals', 2, 4, 0.7], ['Hydroelectric Power', 3, 5, 0.7], ['Fresh Water', 3, 5, 0.65], ['Rare Earths', 1, 3, 0.4], ['Wind Energy', 2, 4, 0.35]],
      hooks: ['Jagged snow-crowned ranges tower over hidden valleys and cold turquoise lakes',
        'Thin, clear air sweeps great mountain chains where glaciers feed deep valleys',
        'Relentless tectonics raise peaks that pierce the cloud deck'] },
    glacial: { r: [5000, 6800], d: [4.5, 5.2], t: [-45, -28], lo: [30, 45], hi: [20, 35], p: [0.7, 1.1], atm: 'cold', w: [2, 10], ice: [86, 96], day: [18, 36], hab: [18, 32], alb: 0.6,
      haz: ['Whiteout blizzards', 'Crevasse fields', ['Ice quakes', 0.4]],
      res: [['Water Ice', 5, 5], ['Deuterium', 2, 4, 0.6], ['Base Metals', 1, 3, 0.4], ['Geothermal Energy', 1, 3, 0.4], ['Frozen Biosamples', 1, 2, 0.35], ['Hydrocarbons', 1, 2, 0.3]],
      hooks: ['A global ice age buries {ice} of the surface beneath grinding glaciers',
        'Rivers of ice carve fjords across every continent while the equator clings to a narrow thaw',
        'Crevassed ice sheets and frozen oceans glare white under a distant-feeling sun'] },
    snow: { r: [5000, 6800], d: [4.8, 5.4], t: [-14, -4], lo: [28, 40], hi: [16, 24], p: [0.85, 1.25], atm: 'cold', w: [20, 38], ice: [40, 60], day: [20, 34], hab: [40, 56], alb: 0.5,
      haz: [['Whiteout blizzards', 0.6], ['Avalanches', 0.4], ['Territorial fauna', 0.3]],
      res: [['Timber', 3, 4], ['Water Ice', 3, 5, 0.7], ['Hardy Livestock', 2, 3, 0.6], ['Base Metals', 2, 3, 0.5], ['Fresh Water', 3, 4, 0.55], ['Hydrocarbons', 1, 3, 0.3]],
      hooks: ['Gentle but ceaseless snowfall drapes dense pine forests and frozen rivers',
        'Deep snowpack hushes boreal valleys under leaden skies',
        'Pine forests and frozen lakes glitter through a winter averaging {T}'] },
    mediterranean: { r: [5600, 6800], d: [5.1, 5.6], t: [16, 22], lo: [20, 30], hi: [16, 22], p: [0.95, 1.15], atm: 'earth', w: [48, 66], ice: [1, 5], day: [21, 28], hab: [85, 95],
      haz: [['Wildfires', 0.45], ['Summer drought', 0.35]],
      res: [['Food', 4, 5], ['Fertile Soil', 3, 5, 0.8], ['Marine Harvest', 2, 4, 0.65], ['Base Metals', 2, 3, 0.45], ['Solar Energy', 2, 4, 0.45], ['Precious Metals', 1, 2, 0.25]],
      hooks: ['Sun-drenched coasts, silver-green hills and calm inland seas enjoy mild, wet winters',
        'Long dry summers and gentle winters bless its intricate coastlines with rich soil',
        'Azure bays and terraced hillsides make this a settler\'s dream'] },
    boreal: { r: [5500, 6900], d: [5.0, 5.5], t: [0, 8], lo: [35, 50], hi: [20, 28], p: [0.9, 1.2], atm: 'earth', w: [40, 55], ice: [10, 22], day: [20, 34], hab: [62, 76],
      haz: [['Wildfires', 0.45], ['Harsh winters', 0.55], ['Territorial fauna', 0.25]],
      res: [['Timber', 4, 5], ['Fresh Water', 3, 5, 0.75], ['Peat & Biomass', 2, 4, 0.6], ['Base Metals', 2, 4, 0.55], ['Hydrocarbons', 1, 3, 0.4], ['Hardy Livestock', 1, 3, 0.3]],
      hooks: ['Immense coniferous taiga, dotted with countless lakes, circles the cool latitudes',
        'Dark spruce forests and peat bogs spread beneath short, bright summers',
        'Resin-scented taiga stretches for thousands of kilometers between glacier-cut lakes'] },
    monsoon: { r: [5700, 7200], d: [5.0, 5.5], t: [22, 28], lo: [14, 22], hi: [12, 18], p: [1.05, 1.45], atm: 'humid', w: [52, 68], ice: [0, 2], day: [20, 32], hab: [70, 83],
      haz: ['Monsoon floods', ['Cyclones', 0.6], ['Endemic disease', 0.35], ['Landslides', 0.3]],
      res: [['Food', 4, 5], ['Fertile Soil', 3, 5, 0.8], ['Hydroelectric Power', 3, 4, 0.6], ['Biodiversity', 3, 4, 0.6], ['Wind Energy', 2, 3, 0.4], ['Medicinal Flora', 2, 3, 0.35]],
      hooks: ['Seasonal wind reversals drive torrential rains across lush river deltas',
        'Half the year parched, half drowned: its coasts live by the monsoon',
        'Swollen rivers and emerald floodplains ride the great seasonal storms'] },
    steppes: { r: [5400, 6800], d: [5.0, 5.6], t: [6, 14], lo: [40, 55], hi: [22, 32], p: [0.8, 1.1], atm: 'earth', w: [25, 42], ice: [3, 9], day: [19, 32], hab: [58, 72],
      haz: [['Temperature swings', 0.7], ['Windstorms', 0.5], ['Wildfires', 0.4]],
      res: [['Grazing Herds', 3, 5], ['Wind Energy', 3, 5, 0.8], ['Food', 2, 3, 0.6], ['Base Metals', 2, 4, 0.55], ['Hydrocarbons', 1, 3, 0.4], ['Rare Earths', 1, 2, 0.25]],
      hooks: ['Wind-swept grasslands roll to the horizon under vast, changeable skies',
        'Dry grass seas and shallow basins swing from searing summers to bitter winters',
        'Few trees break the endless pale-gold plains, where the wind never rests'] },
    prairie: { r: [5600, 7000], d: [5.0, 5.6], t: [12, 19], lo: [32, 45], hi: [20, 28], p: [0.9, 1.2], atm: 'rich', w: [35, 55], ice: [2, 7], day: [21, 30], hab: [80, 90],
      haz: [['Tornadoes', 0.45], ['Wildfires', 0.35]],
      res: [['Food', 5, 5], ['Fertile Soil', 4, 5, 0.9], ['Grazing Herds', 3, 4, 0.7], ['Fresh Water', 2, 4, 0.5], ['Wind Energy', 2, 3, 0.35], ['Base Metals', 1, 3, 0.3]],
      hooks: ['Tall-grass plains, winding rivers and deep black topsoil promise bountiful harvests',
        'Rolling meadows ripple beneath gentle rains across fertile mid-latitude continents',
        'A breadbasket world of endless grassland and slow, silver rivers'] },
    highland: { r: [5000, 6600], d: [5.2, 5.8], t: [6, 15], lo: [25, 40], hi: [16, 24], p: [0.65, 0.95], atm: 'thin', w: [25, 45], ice: [5, 15], day: [20, 34], hab: [64, 78],
      haz: [['Thin air', 0.45], ['Landslides', 0.45], ['Windstorms', 0.4]],
      res: [['Base Metals', 3, 4], ['Hydroelectric Power', 3, 5, 0.75], ['Precious Metals', 1, 4, 0.55], ['Medicinal Flora', 2, 3, 0.5], ['Wind Energy', 2, 4, 0.45], ['Food', 2, 3, 0.4]],
      hooks: ['Terraced plateaus and windswept mesas rise above misty cloud-forest valleys',
        'Tectonic upheaval has lifted whole continents into cool, thin-aired tablelands',
        'Great escarpments and waterfalls plunge from high plateaus into hidden gorges'] },
    ash: { r: [4400, 6600], d: [4.8, 5.6], t: [8, 40], lo: [30, 55], hi: [30, 90], p: [0.6, 2.2], atm: 'volcanic', w: [4, 25], ice: [0, 3], day: [18, 60], hab: [8, 20], alb: 0.2,
      haz: ['Ashfall', ['Volcanic eruptions', 0.8], ['Seismic activity', 0.55], ['Choking particulates', 0.6]],
      res: [['Sulfur', 3, 5], ['Geothermal Energy', 3, 5, 0.85], ['Rare Earths', 2, 4, 0.55], ['Volcanic Glass', 2, 4, 0.55], ['Fertile Soil', 1, 2, 0.25], ['Heavy Metals', 1, 3, 0.35]],
      hooks: ['Gray volcanic soot smothers the land beneath towering eruption columns',
        'Dunes of black cinder drift across a restless crust that never stops venting',
        'Perpetual ashfall dims the sky over cracked basalt fields'] },
    ice: { r: [1500, 4800], d: [1.8, 3.2], t: [-190, -145], lo: [20, 40], hi: [15, 40], p: [1e-9, 0.01], atm: 'exoCryo', w: [0, 0], ice: [98, 100], day: [30, 400], hab: [4, 12], alb: 0.65, gh: 0,
      haz: ['Cryogenic cold', ['Ice quakes', 0.55], ['Radiation belts', 0.35]],
      res: [['Water Ice', 5, 5], ['Deuterium', 3, 4, 0.8], ['Volatile Ices', 2, 4, 0.6], ['Base Metals', 1, 2, 0.3], ['Frozen Biosamples', 1, 2, 0.15], ['Helium-3', 1, 2, 0.3]],
      hooks: ['Kilometers-thick ice sheathes rock that has not seen open sky in eons',
        'A frozen shell, fractured by tidal stress, gleams at a cryogenic {T}',
        'Blue-white ice plains and ridged fault belts cover the entire globe'] },
    lava: { r: [4200, 7800], d: [5.2, 6.8], t: [550, 1100], lo: [200, 450], hi: [300, 650], p: [0.05, 4], atm: 'lavaAir', w: [0, 0], ice: [0, 0], liquid: 'magma', lp: [20, 45], day: [20, 200], hab: [0, 4], alb: 0.1,
      haz: ['Lava flows', 'Volcanic eruptions', ['Seismic activity', 0.6], ['Toxic outgassing', 0.5]],
      res: [['Geothermal Energy', 5, 5], ['Heavy Metals', 3, 5, 0.85], ['Precious Metals', 2, 4, 0.5], ['Radioactives', 1, 3, 0.5], ['Volcanic Glass', 2, 3, 0.35], ['Rare Earths', 1, 3, 0.3]],
      hooks: ['Rivers of magma lace a crust of black basalt split by glowing fissures',
        'Tectonic seams pour incandescent rock across its scorched surface',
        'Fresh flood basalts roll over old crust, with magma glowing across {liquidPct} of the face'] },
    barren: { r: [1500, 4500], d: [3.0, 4.4], t: [-60, 60], lo: [90, 160], hi: [80, 180], p: [1e-15, 1e-11], atm: 'exo', w: [0, 0], ice: [0, 2], day: [30, 1400], hab: [1, 8], alb: 0.12, gh: 0,
      haz: [['Micrometeorite showers', 0.55], ['Ionizing radiation', 0.55], ['Abrasive regolith', 0.35]],
      res: [['Base Metals', 2, 5], ['Helium-3', 2, 4, 0.65], ['Rare Earths', 1, 3, 0.5], ['Water Ice', 1, 2, 0.4], ['Heavy Metals', 1, 3, 0.35], ['Precious Metals', 1, 3, 0.3]],
      hooks: ['An airless, cratered ball of gray rock records every impact since its birth',
        'Silent regolith plains and ancient crater walls lie unchanged for eons',
        'No air, no water, no magnetic shield: only dust and the scars of impacts'] },
    toxic: { r: [5200, 7000], d: [5.0, 5.5], t: [160, 440], lo: [8, 20], hi: [8, 25], p: [8, 95], atm: 'venus', w: [0, 0], ice: [0, 0], day: [600, 5800], hab: [0, 6], alb: 0.7,
      haz: ['Toxic atmosphere', 'Acid rain', ['Corrosive vapors', 0.7]],
      res: [['Noble Gases', 3, 5], ['Industrial Acids', 3, 4, 0.7], ['Sulfur', 3, 5, 0.8], ['Rare Earths', 1, 2, 0.3], ['Research Anomalies', 1, 2, 0.2], ['Heavy Metals', 1, 3, 0.25]],
      hooks: ['A crushing blanket of corrosive cloud hides plains baking at {T}',
        'Sulfuric haze and runaway greenhouse heat turn the surface into a furnace',
        'Pale yellow clouds conceal a hellscape under {P} of poisonous air'] },
    sulfuric: { r: [3000, 6000], d: [3.5, 5.0], t: [30, 140], lo: [40, 90], hi: [250, 900], p: [0.3, 4], atm: 'sulfur', w: [0, 0], ice: [0, 0], liquid: 'acid', lp: [2, 12], day: [20, 120], hab: [2, 9], alb: 0.5,
      haz: ['Volcanic eruptions', 'Toxic outgassing', ['Acid geysers', 0.7]],
      res: [['Sulfur', 5, 5], ['Geothermal Energy', 3, 5, 0.75], ['Industrial Acids', 2, 4, 0.6], ['Heavy Metals', 2, 3, 0.45], ['Rare Earths', 1, 2, 0.25], ['Volcanic Glass', 1, 2, 0.2]],
      hooks: ['Yellow-ochre sulfur plains, steaming vents and acid geysers stain the crust',
        'Brimstone lakes simmer beside fuming calderas painted in saffron and rust',
        'Constant eruptions repaint its surface in vivid yellows and burnt orange'] },
    irradiated: { r: [4200, 6800], d: [4.6, 5.5], t: [-20, 45], lo: [40, 80], hi: [40, 70], p: [0.1, 0.8], atm: 'irradiated', w: [0, 8], ice: [0, 10], day: [16, 80], hab: [2, 9],
      haz: ['Ionizing radiation', ['Solar flares', 0.75], ['Ion storms', 0.55]],
      res: [['Radioactives', 4, 5], ['Exotic Isotopes', 2, 4, 0.7], ['Heavy Metals', 2, 4, 0.55], ['Research Anomalies', 2, 3, 0.5], ['Salvage', 1, 2, 0.2], ['Base Metals', 1, 3, 0.3]],
      hooks: ['Flare-star radiation has fused the soil to glass and set auroras blazing',
        'Ionized storms crawl across blasted plains scarred by glassy craters',
        'Spectral auroras flicker over a surface sterilized by hard radiation'] },
    molten: { r: [4500, 8200], d: [5.0, 6.6], t: [1200, 1900], lo: [200, 400], hi: [250, 500], p: [0.2, 12], atm: 'rockVapor', w: [0, 0], ice: [0, 0], liquid: 'magma', lp: [75, 98], day: [10, 80], hab: [0, 0], alb: 0.1,
      haz: ['Magma oceans', ['Crustal foundering', 0.6], ['Rock-vapor storms', 0.5]],
      res: [['Heavy Metals', 4, 5], ['Geothermal Energy', 5, 5, 0.9], ['Precious Metals', 2, 5, 0.6], ['Radioactives', 2, 4, 0.45], ['Rare Earths', 1, 3, 0.3]],
      hooks: ['A seething global magma ocean glows beneath a haze of vaporized rock',
        'No solid ground survives long: crusted plates founder constantly into molten rock',
        'Incandescent seas cover {liquidPct} of this world, hot enough to boil stone'] },
    frozen: { r: [1200, 5200], d: [1.6, 2.8], t: [-235, -195], lo: [10, 25], hi: [10, 30], p: [1e-9, 0.01], atm: 'exoCryo', w: [0, 0], ice: [90, 100], day: [20, 500], hab: [0, 3], alb: 0.65, gh: 0,
      haz: ['Cryogenic cold', ['Sublimation geysers', 0.35], ['Micrometeorite showers', 0.35]],
      res: [['Volatile Ices', 4, 5], ['Water Ice', 3, 5, 0.75], ['Helium-3', 1, 3, 0.45], ['Deuterium', 2, 3, 0.45], ['Rare Earths', 1, 2, 0.2], ['Organic Precursors', 1, 2, 0.25]],
      hooks: ['Rock and frozen volatiles lie inert in the dim light of the outer system',
        'Nitrogen frost and methane ice mantle a world averaging a brutal {T}',
        'Even the air has frozen out onto this near-lightless outer-system rock'] },
    hydrocarbon: { r: [2300, 5200], d: [1.7, 2.6], t: [-190, -166], lo: [4, 10], hi: [4, 10], p: [1.1, 2.0], atm: 'titan', w: [0, 0], ice: [0, 6], liquid: 'methane', lp: [4, 28], day: [200, 600], hab: [6, 16], alb: 0.25, gh: 10,
      haz: ['Cryogenic cold', ['Methane monsoons', 0.6], ['Flammable seas', 0.45]],
      res: [['Hydrocarbons', 5, 5], ['Methane', 4, 5, 0.85], ['Organic Precursors', 2, 4, 0.55], ['Water Ice', 2, 3, 0.45], ['Noble Gases', 1, 3, 0.4], ['Ammonia', 1, 2, 0.3]],
      hooks: ['Orange tholin haze veils methane seas and dunes of frozen organic grit',
        'Rivers of liquid methane carve water-ice bedrock beneath a deep amber sky',
        'Slow methane rain fills dark seas covering {liquidPct} of the surface'] },
    ammonia: { r: [4800, 7800], d: [3.2, 4.6], t: [-75, -45], lo: [18, 35], hi: [10, 20], p: [2, 8], atm: 'ammonia', w: [0, 0], ice: [5, 20], liquid: 'ammonia', lp: [35, 65], day: [18, 60], hab: [8, 18], alb: 0.4,
      haz: ['Toxic atmosphere', ['Ammonia storms', 0.55], ['Corrosive vapors', 0.4]],
      res: [['Ammonia', 5, 5], ['Water Ice', 3, 4, 0.7], ['Organic Precursors', 2, 3, 0.5], ['Research Anomalies', 1, 3, 0.45], ['Noble Gases', 1, 3, 0.35], ['Methane', 2, 3, 0.35]],
      hooks: ['Pale-blue skies hang over seas of liquid ammonia and mountains of water ice',
        'Cold ammonia rain feeds oceans that cover {liquidPct} of its surface',
        'Milky cyan seas lap at frosted shores under a dense nitrogen-methane sky'] },
    carbon: { r: [4000, 7500], d: [3.0, 4.4], t: [-40, 160], lo: [30, 60], hi: [40, 90], p: [0.5, 4], atm: 'carbon', w: [0, 0], ice: [0, 3], liquid: 'tar', lp: [2, 14], day: [20, 80], hab: [4, 14], alb: 0.08,
      haz: [['Tar sinks', 0.6], ['Toxic atmosphere', 0.55], ['Soot storms', 0.55]],
      res: [['Diamond Strata', 4, 5], ['Graphene Seams', 3, 5, 0.75], ['Hydrocarbons', 2, 4, 0.65], ['Precious Metals', 1, 3, 0.35], ['Rare Earths', 1, 2, 0.25], ['Organic Precursors', 1, 3, 0.35]],
      hooks: ['Graphite plains, tar lakes and diamond-studded rifts glitter darkly',
        'Born in a carbon-rich nebula, its soot-black crust hides diamond strata',
        'Black hydrocarbon lakes pool among glassy graphite ridges'] },
    crystalline: { r: [3800, 6600], d: [3.4, 4.8], t: [-30, 30], lo: [40, 70], hi: [30, 50], p: [0.3, 1.3], atm: 'crystal', w: [0, 6], ice: [0, 6], day: [16, 50], hab: [18, 32],
      haz: [['Razor shards', 0.6], ['Resonance quakes', 0.45], ['Blinding glare', 0.35]],
      res: [['Prism Crystals', 4, 5], ['Silica Sands', 3, 4, 0.6], ['Rare Earths', 2, 4, 0.55], ['Research Anomalies', 1, 3, 0.45], ['Precious Metals', 1, 3, 0.35], ['Solar Energy', 2, 3, 0.3]],
      hooks: ['Forests of translucent quartz spires refract starlight into drifting rainbows',
        'Colossal silicate prisms jut from the plains, humming in the wind',
        'Facets the size of mountains throw shards of color across the landscape'] },
    metallic: { r: [1800, 4600], d: [6.5, 8.0], t: [-90, 180], lo: [80, 140], hi: [100, 200], p: [1e-12, 1e-6], atm: 'exoMetal', w: [0, 0], ice: [0, 0], day: [10, 900], hab: [3, 11], alb: 0.2, gh: 0,
      haz: [['Magnetic storms', 0.65], ['Micrometeorite showers', 0.45], ['Metal dust', 0.35]],
      res: [['Heavy Metals', 5, 5], ['Base Metals', 4, 5, 0.9], ['Precious Metals', 3, 5, 0.7], ['Radioactives', 1, 3, 0.45], ['Rare Earths', 2, 3, 0.35], ['Refined Alloys', 1, 2, 0.15]],
      hooks: ['A stripped planetary core of iron and nickel gleams with cratered metal plains',
        'Rust-streaked metal crags and mirror-bright flats expose a naked core',
        'Dense nickel-iron mountains crowd a world once buried under a rocky mantle'] },
    'tidally-locked': { r: [4800, 7600], d: [5.0, 5.8], t: [-5, 25], lo: [90, 150], hi: [60, 110], p: [0.7, 2.5], atm: 'tidal', w: [20, 45], ice: [20, 40], day: [24, 1000], hab: [28, 46], locked: true,
      haz: ['Terminator storms', ['Permanent night side', 0.6], ['Solar flares', 0.45]],
      res: [['Solar Energy', 3, 5], ['Wind Energy', 3, 5, 0.75], ['Water Ice', 2, 4, 0.6], ['Food', 1, 3, 0.55], ['Base Metals', 2, 3, 0.4], ['Medicinal Flora', 1, 2, 0.25]],
      hooks: ['One face burns under an unmoving sun while the other freezes in endless night',
        'A narrow twilight ring of life circles between scorched desert and a frozen night side',
        'Storms churn forever at the substellar point, while beyond the terminator ice never melts'] },
    'subsurface-ocean': { r: [1400, 3600], d: [2.6, 3.2], t: [-180, -140], lo: [20, 40], hi: [10, 30], p: [1e-12, 1e-7], atm: 'exoIce', w: [0, 0], ice: [99, 100], day: [30, 200], hab: [14, 26], alb: 0.6, gh: 0,
      haz: ['Cryogenic cold', ['Ice quakes', 0.55], ['Radiation belts', 0.6]],
      res: [['Water Ice', 4, 5], ['Alien Biology', 2, 4, 0.6], ['Deuterium', 3, 4, 0.6], ['Tidal Energy', 2, 3, 0.45], ['Salt Minerals', 1, 3, 0.35], ['Research Anomalies', 2, 3, 0.35]],
      hooks: ['Rust-red lineae scar an icy shell hiding a warm, global ocean',
        'Beneath kilometers of cracked ice, tidal heat sustains abyssal seas',
        'Chaos terrain and double ridges betray the living ocean stirring below'] },
    geothermal: { r: [3000, 6000], d: [3.4, 4.8], t: [-70, -20], lo: [30, 60], hi: [60, 110], p: [0.5, 1.4], atm: 'volcanicCold', w: [5, 18], ice: [55, 78], day: [24, 90], hab: [34, 50], teq: [70, 110],
      haz: [['Geyser eruptions', 0.65], ['Seismic activity', 0.55], ['Toxic outgassing', 0.35]],
      res: [['Geothermal Energy', 5, 5], ['Medicinal Flora', 2, 4, 0.65], ['Water Ice', 3, 4, 0.6], ['Sulfur', 2, 3, 0.45], ['Food', 1, 3, 0.45], ['Rare Earths', 1, 3, 0.3]],
      hooks: ['Steaming oasis valleys bloom where tidal heat breaks through the ice',
        'Hydrothermal vents and geyser fields warm green refuges in a frigid wasteland',
        'Volcanic springs feed lush gorges while the surrounding plains stay locked in ice'] },
    bioluminescent: { r: [5200, 7200], d: [4.9, 5.5], t: [12, 24], lo: [16, 28], hi: [10, 16], p: [1.0, 1.6], atm: 'rich', w: [55, 75], ice: [0, 6], day: [28, 96], hab: [60, 76], alb: 0.25,
      haz: [['Prolonged darkness', 0.5], ['Hostile flora', 0.35], ['Photophage predators', 0.3]],
      res: [['Biolume Compounds', 4, 5], ['Biodiversity', 4, 5, 0.8], ['Medicinal Flora', 3, 4, 0.65], ['Marine Harvest', 2, 4, 0.55], ['Food', 2, 4, 0.45], ['Research Anomalies', 1, 3, 0.3]],
      hooks: ['Fungal forests and plankton blooms light the long nights in cyan and violet',
        'By night its coastlines blaze emerald as living light pulses across the seas',
        'A dim sun gives way to a world that glows from within'] },
    fungal: { r: [5200, 6900], d: [4.8, 5.4], t: [16, 28], lo: [14, 24], hi: [10, 18], p: [1.2, 2.0], atm: 'spore', w: [28, 48], ice: [0, 4], day: [22, 48], hab: [42, 58],
      haz: ['Spore blooms', ['Mycotoxins', 0.6], ['Parasitic infection', 0.35]],
      res: [['Fungal Pharmaceuticals', 4, 5], ['Biomass', 4, 5, 0.8], ['Organic Precursors', 2, 4, 0.5], ['Food', 2, 3, 0.5], ['Research Anomalies', 1, 3, 0.35], ['Base Metals', 1, 3, 0.25]],
      hooks: ['Towering shelf fungi and mycelial plains choke the continents in drifting spores',
        'Violet and ochre colonies war for ground across spore-hazed marshes',
        'A single mycelial web threads its soil, fruiting into mushroom forests'] },
    'hive-world': { r: [5600, 7800], d: [4.8, 5.4], t: [22, 34], lo: [10, 18], hi: [10, 18], p: [1.3, 2.4], atm: 'hive', w: [18, 35], ice: [0, 2], day: [20, 40], hab: [34, 52],
      haz: ['Hive immune response', ['Assimilation spores', 0.55], ['Neural interference', 0.3]],
      res: [['Biomass', 5, 5], ['Chitin Composites', 3, 5, 0.8], ['Neural Substrate', 2, 4, 0.55], ['Organic Precursors', 2, 3, 0.4], ['Research Anomalies', 1, 3, 0.3], ['Food', 2, 3, 0.3]],
      hooks: ['Pulsing organic spires and vein-like channels knit the planet into one mind',
        'Every continent has become living tissue, breathing in unison',
        'Chitin towers and breathing membranes serve a single colossal intelligence'] },
    'gaia-world': { r: [6000, 7200], d: [5.3, 5.6], t: [17, 21], lo: [18, 28], hi: [12, 18], p: [1.0, 1.12], atm: 'gaia', w: [58, 68], ice: [2, 5], day: [22, 26], hab: [100, 100],
      haz: [], noHazards: true,
      res: [['Food', 5, 5], ['Biodiversity', 5, 5], ['Fresh Water', 4, 5, 0.9], ['Medicinal Flora', 3, 5, 0.7], ['Timber', 3, 4, 0.5], ['Rare Earths', 1, 2, 0.2]],
      hooks: ['Perfect climate, gentle seas and flourishing life make this a true paradise',
        'Every continent is a garden, from emerald forests to flowering meadows',
        'Nature holds a flawless balance here, with ideal conditions at every latitude'] },
    'tomb-world': { r: [5600, 7000], d: [5.0, 5.6], t: [2, 20], lo: [30, 60], hi: [15, 35], p: [0.8, 1.4], atm: 'tomb', w: [25, 50], ice: [5, 20], day: [20, 32], hab: [3, 12], alb: 0.25,
      haz: ['Nuclear fallout', ['Unexploded ordnance', 0.55], ['Ruin collapse', 0.35], ['Feral mutants', 0.35]],
      res: [['Salvage', 4, 5], ['Radioactives', 3, 4, 0.75], ['Ancient Technology', 2, 4, 0.6], ['Research Anomalies', 2, 3, 0.45], ['Base Metals', 2, 3, 0.4], ['Precursor Artifacts', 1, 2, 0.15]],
      hooks: ['Glass craters and ash-choked cities mark a civilization that destroyed itself',
        'Fallout winds howl through the skeletons of drowned and burned metropolises',
        'Radioactive dust blankets the ruins of a people who left only silence'] },
    'relic-world': { r: [5600, 7200], d: [5.0, 5.5], t: [10, 22], lo: [25, 45], hi: [18, 28], p: [0.9, 1.2], atm: 'earth', w: [30, 55], ice: [2, 8], day: [22, 32], hab: [55, 72],
      haz: [['Ancient defenses', 0.55], ['Ruin collapse', 0.4], ['Dormant sentinels', 0.35]],
      res: [['Precursor Artifacts', 4, 5], ['Research Anomalies', 3, 5, 0.85], ['Salvage', 2, 4, 0.6], ['Food', 2, 4, 0.55], ['Rare Earths', 1, 3, 0.35], ['Ancient Technology', 2, 4, 0.35]],
      hooks: ['Overgrown precursor cities spread beneath the jungle in impossible geometries',
        'Silent canals and vast ruined arcologies whisper of a fallen empire',
        'Vaults of a forgotten civilization lie half-buried, still humming'] },
    'super-earth': { r: [8200, 11000], d: [5.9, 7.2], t: [10, 24], lo: [25, 45], hi: [15, 25], p: [1.8, 4.5], atm: 'dense', w: [70, 90], ice: [1, 6], day: [22, 44], hab: [56, 72],
      haz: [['Severe storms', 0.5], ['Seismic activity', 0.4]],
      res: [['Heavy Metals', 3, 5], ['Base Metals', 3, 5, 0.8], ['Food', 3, 4, 0.65], ['Marine Harvest', 2, 4, 0.55], ['Geothermal Energy', 2, 4, 0.5], ['Radioactives', 1, 3, 0.35]],
      hooks: ['At {mass} Earth masses, its heavy gravity flattens mountains into island-studded shallow seas',
        'Dense air and broad, shallow oceans wrap a world far larger than a typical terrestrial',
        'Low, wide continents and countless islands lie beneath a thick, stormy sky'] },
    ecumenopolis: { r: [5600, 7600], d: [5.0, 5.6], t: [14, 26], lo: [25, 40], hi: [15, 22], p: [0.95, 1.2], atm: 'urban', w: [6, 22], ice: [0, 2], day: [20, 30], hab: [78, 90], group: 'urban',
      haz: [['Civil unrest', 0.4], ['Industrial pollution', 0.45], ['Structural decay', 0.2]],
      res: [['Skilled Labor', 4, 5], ['Trade Wealth', 4, 5, 0.9], ['Refined Alloys', 3, 4, 0.7], ['Computing Capacity', 2, 4, 0.6], ['Research Output', 2, 4, 0.45], ['Salvage', 1, 2, 0.2]],
      hooks: ['Arcologies and webs of light cover every continent in a single endless city',
        'From orbit its night side blazes with the glow of a planet-wide metropolis',
        'Not one patch of wild ground survives beneath layer upon layer of city'] },
    'machine-world': { r: [4800, 7600], d: [5.6, 7.0], t: [20, 80], lo: [30, 60], hi: [40, 120], p: [0.2, 1.4], atm: 'machine', w: [0, 3], ice: [0, 1], day: [16, 40], hab: [4, 14], group: 'synthetic', alb: 0.2,
      haz: [['Autonomous defenses', 0.7], ['Industrial pollution', 0.5], ['Electromagnetic surges', 0.4]],
      res: [['Industrial Capacity', 5, 5], ['Refined Alloys', 4, 5, 0.85], ['Computing Capacity', 3, 5, 0.7], ['Fusion Energy', 2, 4, 0.45], ['Rare Earths', 1, 3, 0.35], ['Salvage', 1, 3, 0.25]],
      hooks: ['Server canyons, reactor trenches and factory plates tile the lifeless surface',
        'Silent industry hums across a planet rebuilt as one vast computing engine',
        'Grids of foundries vent heat into space beneath cold signal lights'] },
    'nanite-world': { r: [4600, 7000], d: [5.4, 7.0], t: [-10, 60], lo: [25, 50], hi: [25, 60], p: [0.3, 1.0], atm: 'nanite', w: [0, 2], ice: [0, 0], day: [14, 36], hab: [0, 8], group: 'synthetic', alb: 0.4,
      haz: ['Gray-goo assimilation', ['Electromagnetic surges', 0.5], ['Equipment corrosion', 0.6]],
      res: [['Nanomaterials', 5, 5], ['Mimetic Alloys', 3, 5, 0.75], ['Computing Capacity', 2, 4, 0.5], ['Research Anomalies', 2, 4, 0.5], ['Rare Earths', 1, 2, 0.2]],
      hooks: ['Rippling gray goo reshapes itself into lattices and standing waves',
        'Self-replicating machines have devoured every rock and rebuilt it as shimmering metal',
        'Liquid-silver tides crawl across continents that rearrange themselves daily'] },
    cybernetic: { r: [5400, 7000], d: [5.2, 6.2], t: [8, 22], lo: [25, 45], hi: [15, 28], p: [0.9, 1.3], atm: 'urban', w: [35, 55], ice: [1, 6], day: [20, 32], hab: [55, 70],
      haz: [['Network intrusion', 0.45], ['Electromagnetic surges', 0.35], ['Autonomous defenses', 0.25]],
      res: [['Computing Capacity', 4, 5], ['Refined Alloys', 3, 4, 0.7], ['Food', 2, 4, 0.55], ['Nanomaterials', 2, 3, 0.45], ['Biodiversity', 2, 3, 0.4], ['Skilled Labor', 2, 4, 0.35]],
      hooks: ['Glowing circuit grids and cooling spires fuse seamlessly with living continents',
        'Forests thread between conduits on a world where nature and machine are one',
        'Pulsing data veins run along the rivers and ridgelines of a techno-organic landscape'] },
    'ring-world': { au: [0.95, 1.06], m: [200, 420], spin: [0.9, 1.0], t: [15, 22], lo: [12, 22], hi: [10, 18], p: [0.95, 1.08], atm: 'gaia', w: [45, 68], ice: [0, 3], day: [24, 30], hab: [90, 98], group: 'mega', size: 'Megastructure', kind: 'ring', radiusKind: 'ring orbit',
      haz: [['Structural fatigue', 0.35], ['Meteoroid punctures', 0.25]],
      res: [['Living Space', 5, 5], ['Food', 4, 5, 0.9], ['Solar Energy', 4, 5, 0.85], ['Precursor Artifacts', 2, 4, 0.45], ['Biodiversity', 3, 4, 0.45], ['Fresh Water', 3, 5, 0.4]],
      variants: { ancient: [['Precursor Artifacts', 4, 5], ['Living Space', 4, 5], ['Salvage', 3, 4], ['Research Anomalies', 2, 4, 0.6], ['Food', 2, 3, 0.6]] },
      hooks: ['A band wider than a hundred Earths circles its star, carrying continents on its {ringStyle} inner face',
        'Across a ribbon of land hundreds of millions of kilometers long, night is cast by drifting shadow panels',
        'The land arches overhead on this engineered ring around a star'] },
    'orbital-habitat': { r: [1.5, 16], m: [2e-14, 3e-12], spin: [0.75, 1.0], t: [18, 23], lo: [2, 5], hi: [2, 5], p: [0.75, 1.0], atm: 'habitat', w: [6, 18], ice: [0, 0], day: [24, 24], hab: [70, 84], group: 'mega', size: 'Station', radiusKind: 'station hull',
      haz: [['Hull breaches', 0.4], ['Orbital debris', 0.45], ['Life-support strain', 0.3]],
      res: [['Skilled Labor', 3, 4], ['Trade Wealth', 3, 5, 0.8], ['Refined Alloys', 2, 4, 0.55], ['Solar Energy', 3, 4, 0.5], ['Food', 2, 3, 0.5], ['Research Output', 2, 3, 0.4]],
      hooks: ['A spinning station of farms, domes and docks orbits high above its host world',
        'Rotating rings house thousands within a self-sustaining biosphere',
        'Mirror arrays pour artificial daylight into its greenhouse decks'] },
    'noetic-loom': { r: [180, 900], m: [2e-6, 6e-5], spin: [0.15, 0.4], t: [-4, 14], lo: [20, 40], hi: [30, 80], p: [0.2, 0.6], atm: 'loom', w: [0, 0], ice: [0, 0], day: [8, 40], au: [0.8, 2.5], hab: [22, 38], group: 'mega', size: 'Megastructure', radiusKind: 'neural spindle',
      haz: ['Neural feedback', ['Signal overload', 0.6], ['Psionic bleed', 0.3]],
      res: [['Research Output', 5, 5], ['Neural Substrate', 4, 5, 0.8], ['Computing Capacity', 3, 5, 0.75], ['Psionic Residue', 1, 3, 0.35]],
      hooks: ['{loomRings} counter-rotating rings write thoughts into a colossal neural lattice',
        'Strands of light blaze along a spindle where a vast mind weaves its thoughts',
        'This silent cathedral of cognition turns starlight into thought'] },
    'dyson-swarm': { au: [0.2, 0.45], m: [0.05, 0.8], spin: [0.6, 1.0], t: [18, 26], lo: [150, 220], hi: [260, 420], p: [0.8, 1.0], atm: 'habitat', w: [0, 2], ice: [0, 0], day: [24, 24], hab: [45, 62], group: 'mega', size: 'Megastructure', radiusKind: 'swarm orbit',
      haz: ['Stellar flares', ['Collector collisions', 0.5], ['Extreme heat', 0.5]],
      res: [['Solar Energy', 5, 5], ['Industrial Capacity', 2, 4, 0.6], ['Computing Capacity', 2, 4, 0.55], ['Exotic Isotopes', 2, 4, 0.5], ['Refined Alloys', 1, 3, 0.35]],
      hooks: ['A swarm of {collectors} mirrors and {habitats} habitats wheels around its captive star, drinking the light',
        'A glittering constellation of collectors dims the sun it feeds upon',
        'Ring after ring of solar foils harvests staggering amounts of stellar power'] },
    'gas-giant': { r: [58000, 76000], d: [0.9, 1.5], t: [-150, -112], lo: [10, 30], hi: [40, 120], p: [1000, 1000], atm: 'jovian', w: [0, 0], ice: [0, 0], day: [9.5, 14], hab: [0, 0], group: 'gas', alb: 0.45, moons: { range: [28, 92] },
      haz: ['No solid surface', 'Hypersonic winds', ['Lightning storms', 0.6], ['Radiation belts', 0.55]],
      res: [['Hydrogen Fuel', 4, 5], ['Helium-3', 3, 5, 0.85], ['Deuterium', 2, 4, 0.6], ['Noble Gases', 1, 3, 0.45], ['Ammonia', 1, 3, 0.3]],
      hooks: ['Colossal bands of ammonia cloud and centuries-old storms swirl across a world of {mass} Earth masses',
        'A vast banded giant, some {earths} Earths wide, churns with lightning',
        'Turbulent jet streams shear its cream and russet cloud decks around a hidden core'] },
    'hot-gas-giant': { r: [68000, 98000], d: [0.4, 0.95], t: [450, 900], lo: [60, 160], hi: [150, 350], p: [1000, 1000], atm: 'hotGiant', w: [0, 0], ice: [0, 0], day: [10, 30], hab: [0, 0], group: 'gas', alb: 0.12, moons: { range: [0, 4] },
      haz: ['No solid surface', 'Extreme heat', ['Thermal superwinds', 0.8]],
      res: [['Exotic Isotopes', 3, 5], ['Hydrogen Fuel', 3, 4, 0.8], ['Metal Vapors', 2, 4, 0.6], ['Noble Gases', 2, 3, 0.5], ['Solar Energy', 2, 4, 0.35]],
      hooks: ['Fierce stellar heat inflates its atmosphere, driving thermal winds of terrifying speed',
        'Orbiting at just {AU} AU, this superheated giant glows with scorched sodium clouds',
        'Scalding jets race around a puffed-up giant baked by its nearby star'] },
    'temperate-gas-giant': { r: [48000, 72000], d: [0.6, 1.4], t: [-20, 40], lo: [20, 40], hi: [60, 150], p: [1000, 1000], atm: 'warmGiant', w: [0, 0], ice: [0, 0], day: [9, 18], hab: [0, 3], group: 'gas', alb: 0.5, moons: { range: [6, 40] },
      haz: ['No solid surface', ['Hypersonic winds', 0.7], ['Lightning storms', 0.6]],
      res: [['Hydrogen Fuel', 4, 5], ['Helium-3', 2, 4, 0.7], ['Deuterium', 2, 3, 0.55], ['Organic Precursors', 1, 3, 0.45], ['Noble Gases', 2, 3, 0.35]],
      hooks: ['Soft cream and amber bands drift across a giant mild enough for floating platforms',
        'Towering water clouds billow between its banded decks at an almost comfortable altitude',
        'Calm temperate cloud layers offer a perfect berth for aerostat harvesters'] },
    'cold-gas-giant': { r: [48000, 68000], d: [0.65, 1.3], t: [-190, -150], lo: [8, 20], hi: [40, 100], p: [1000, 1000], atm: 'saturnian', w: [0, 0], ice: [0, 0], day: [9.5, 18], hab: [0, 0], group: 'gas', alb: 0.45, moons: { range: [18, 80] },
      haz: ['No solid surface', 'Deep cold', ['Hypersonic winds', 0.7], ['Radiation belts', 0.45]],
      res: [['Volatile Ices', 3, 5], ['Helium-3', 3, 4, 0.75], ['Methane', 2, 4, 0.6], ['Ammonia', 2, 4, 0.6], ['Noble Gases', 2, 4, 0.45], ['Hydrogen Fuel', 3, 4, 0.5]],
      hooks: ['Frigid ammonia clouds paint muted gold bands across a distant colossus',
        'Methane and ammonia ices drift through pale cloud decks far from its star',
        'Hushed butterscotch bands circle a giant on the cold rim of the system'] },
    'ice-giant': { r: [21000, 30000], d: [1.3, 1.9], t: [-222, -192], lo: [4, 10], hi: [40, 110], p: [1000, 1000], atm: 'uranian', w: [0, 0], ice: [0, 0], day: [14, 20], hab: [0, 0], group: 'gas', alb: 0.4, moons: { range: [5, 30] },
      haz: ['No solid surface', 'Hypersonic winds', 'Deep cold'],
      res: [['Volatile Ices', 4, 5], ['Deuterium', 3, 5, 0.8], ['Methane', 3, 4, 0.65], ['Ammonia', 2, 3, 0.45], ['Diamond Strata', 1, 3, 0.35], ['Helium-3', 1, 3, 0.35]],
      hooks: ['Deep azure methane haze cloaks a mantle of water and ammonia ices',
        'Supersonic winds streak bright methane clouds across a serene blue face',
        'Beneath its sapphire atmosphere, slushy ices are crushed into exotic superionic forms'] },
    'hot-jupiter': { r: [75000, 112000], d: [0.3, 0.9], t: [1000, 2000], lo: [350, 700], hi: [250, 550], p: [1000, 1000], atm: 'roaster', w: [0, 0], ice: [0, 0], day: [24, 144], hab: [0, 0], group: 'gas', alb: 0.08, moons: { weighted: [[0, 1]] }, locked: true, lockMax: 8, lockRange: [1.2, 6],
      haz: ['No solid surface', 'Silicate rain', 'Extreme heat', ['Stellar tides', 0.45]],
      res: [['Exotic Isotopes', 3, 5], ['Metal Vapors', 3, 5, 0.75], ['Solar Energy', 3, 5, 0.55], ['Research Anomalies', 1, 3, 0.4], ['Hydrogen Fuel', 2, 4, 0.5]],
      hooks: ['Locked face-to-star, its dayside smolders crimson beneath rains of molten silicate',
        'Vaporized rock condenses into glittering glass clouds on the night side of this scorched giant',
        'Circling at just {AU} AU, it is torn by winds that outrace the speed of sound'] },
    'gas-methane': { r: [26000, 50000], d: [1.0, 1.7], t: [-200, -162], lo: [6, 16], hi: [40, 100], p: [1000, 1000], atm: 'methaneGiant', w: [0, 0], ice: [0, 0], day: [11, 19], hab: [0, 0], group: 'gas', alb: 0.4, moons: { range: [6, 36] },
      haz: ['No solid surface', ['Flammable cloud decks', 0.55], ['Hypersonic winds', 0.6]],
      res: [['Methane', 5, 5], ['Hydrocarbons', 3, 5, 0.75], ['Hydrogen Fuel', 2, 4, 0.6], ['Noble Gases', 1, 3, 0.35], ['Diamond Strata', 1, 2, 0.25], ['Ammonia', 1, 3, 0.3]],
      hooks: ['Thick methane layers tint this gas world a luminous cyan-blue',
        'Hydrocarbon hazes drift over deep teal cloud decks rich in fuel',
        'Vast reservoirs of methane make it a refinery in waiting'] },
    'gas-hydrogen': { r: [66000, 82000], d: [1.1, 1.9], t: [-140, -90], lo: [10, 25], hi: [50, 140], p: [1000, 1000], atm: 'hydrogenGiant', w: [0, 0], ice: [0, 0], day: [9, 12], hab: [0, 0], group: 'gas', alb: 0.4, moons: { range: [20, 80] },
      haz: ['No solid surface', 'Crushing pressure', ['Radiation belts', 0.75]],
      res: [['Hydrogen Fuel', 5, 5], ['Metallic Hydrogen', 3, 5, 0.8], ['Research Anomalies', 3, 4, 0.55], ['Deuterium', 3, 4, 0.5], ['Helium-3', 2, 3, 0.35]],
      hooks: ['An enormous reservoir of hydrogen crushes into a metallic sea around its core',
        'Currents of metallic hydrogen drive a titanic magnetic field and brilliant auroras',
        'One of the heaviest worlds of its kind, it brims with fuel and scientific riddles'] },
    'gas-helium': { r: [42000, 62000], d: [1.0, 1.8], t: [-120, -60], lo: [10, 25], hi: [50, 120], p: [1000, 1000], atm: 'heliumGiant', w: [0, 0], ice: [0, 0], day: [10, 18], hab: [0, 0], group: 'gas', alb: 0.45, moons: { range: [8, 45] },
      haz: ['No solid surface', ['Hypersonic winds', 0.55], ['Helium squalls', 0.3]],
      res: [['Helium-3', 5, 5], ['Noble Gases', 3, 5, 0.75], ['Trade Wealth', 2, 4, 0.55], ['Deuterium', 2, 4, 0.55], ['Hydrogen Fuel', 2, 3, 0.35]],
      hooks: ['Pale, helium-heavy cloud decks wrap a dense giant coveted for fusion fuel',
        'Helium rain sinks through its ivory atmosphere toward a warm interior',
        'Smooth, creamy bands hide the richest helium reserves for light-years around'] },
    asteroids: { r: [180, 520], d: [1.9, 3.4], t: [-110, -60], lo: [40, 70], hi: [50, 110], p: [1e-15, 1e-13], atm: 'exoRock', w: [0, 0], ice: [3, 25], day: [4, 18], au: [2.2, 3.5], hab: [4, 12], group: 'debris', voice: 'belt', size: 'Belt', radiusKind: 'largest body', moons: { weighted: [[0, 1]] },
      haz: ['Collision risk', ['Micrometeorite showers', 0.5]],
      res: [['Base Metals', 4, 5], ['Heavy Metals', 3, 5, 0.8], ['Precious Metals', 2, 5, 0.7], ['Water Ice', 2, 3, 0.55], ['Rare Earths', 1, 3, 0.35], ['Radioactives', 1, 2, 0.2]],
      // a belt preset's composition decides what is mined there
      variants: {
        stony: [['Silicates', 4, 5], ['Base Metals', 3, 5, 0.9], ['Precious Metals', 2, 3, 0.6], ['Rare Earths', 1, 3, 0.5], ['Water Ice', 1, 3, 0.4]],
        rust: [['Base Metals', 5, 5], ['Heavy Metals', 3, 4, 0.8], ['Silicates', 2, 4, 0.7], ['Precious Metals', 1, 3, 0.4], ['Rare Earths', 1, 2, 0.3]],
        carbon: [['Organic Precursors', 4, 5], ['Water Ice', 3, 5, 0.85], ['Hydrocarbons', 2, 4, 0.7], ['Base Metals', 2, 3, 0.5], ['Rare Earths', 1, 2, 0.25]],
        metal: [['Heavy Metals', 5, 5], ['Precious Metals', 3, 5, 0.9], ['Base Metals', 4, 5, 0.8], ['Rare Earths', 2, 3, 0.5], ['Radioactives', 1, 3, 0.35]],
        ice: [['Water Ice', 5, 5], ['Volatile Ices', 3, 5, 0.9], ['Deuterium', 2, 4, 0.65], ['Base Metals', 1, 3, 0.5], ['Organic Precursors', 1, 2, 0.25]],
      },
      hooks: ['A drifting field of rock and metal spans millions of kilometers, studded with mining outposts',
        'Tumbling boulders and dwarf planetoids drift in {beltKind} shoals, ripe for microgravity mining',
        '{beltKind} fragments glint among rubble piles awaiting the drills'] },
    crescent: { r: [2800, 5200], d: [1.6, 2.8], spin: [0.78, 0.95], t: [10, 20], lo: [20, 30], hi: [10, 16], p: [0.75, 1.0], atm: 'sanctuary', w: [8, 25], ice: [0, 5], day: [26, 40], hab: [55, 76], group: 'sanctuary', gravityKind: 'induced', moons: { weighted: [[0, 7], [1, 3]] },
      haz: [['Phase instability', 0.65], ['Umbral whispers', 0.35]],
      res: [['Phase Crystals', 4, 5], ['Psionic Residue', 3, 5, 0.7], ['Research Anomalies', 2, 4, 0.55], ['Ancient Technology', 1, 3, 0.3], ['Food', 1, 2, 0.35]],
      hooks: ['A luminous horn of terraced halls hangs half in our reality, half beyond it',
        'This veiled haven appears only when its phase aligns',
        'Gyroscopic rings circle a pale core inside a hidden, hushed refuge'] },
    broken: { r: [4800, 7600], d: [3.6, 4.8], t: [-40, 220], lo: [60, 120], hi: [700, 1400], p: [0.001, 0.4], atm: 'volcanic', w: [0, 12], ice: [0, 10], day: [8, 60], hab: [0, 3], group: 'debris', voice: 'broken', teq: [200, 300], moons: { weighted: [[0, 6], [1, 3], [2, 1]] },
      haz: ['Crustal collapse', 'Debris impacts', ['Seismic upheaval', 0.6], ['Exposed mantle', 0.7]],
      res: [['Heavy Metals', 4, 5], ['Precious Metals', 3, 5, 0.6], ['Radioactives', 2, 4, 0.55], ['Research Anomalies', 2, 4, 0.55], ['Salvage', 1, 3, 0.35], ['Geothermal Energy', 3, 5, 0.4]],
      hooks: ['Catastrophic fracture split this world open, exposing a glowing mantle between drifting slabs',
        'Continent-sized fragments hang above the wound, still bound by the planet\'s gravity',
        'Cleaved to the core, it bleeds molten rock into orbit'] },
    shattered: { r: [4200, 8200], d: [3.0, 4.5], t: [200, 900], lo: [250, 450], hi: [900, 2200], p: [1e-10, 1e-6], atm: 'exoDebris', w: [0, 0], ice: [0, 0], day: [3, 30], hab: [0, 0], group: 'debris', voice: 'shattered', teq: [220, 300], size: 'Debris Field', radiusKind: 'former planet', moons: { weighted: [[0, 8], [1, 2]] },
      haz: ['Debris impacts', 'Gravitational shear', ['Superheated fragments', 0.7]],
      res: [['Heavy Metals', 4, 5], ['Salvage', 2, 4, 0.7], ['Exotic Isotopes', 2, 4, 0.55], ['Precious Metals', 2, 4, 0.5], ['Research Anomalies', 3, 4, 0.45]],
      hooks: ['Nothing remains of this world but a glowing core and a spreading cloud of debris',
        'A planet-cracking weapon reduced this {former} to an incandescent core wreathed in tumbling rubble',
        'Shards of an annihilated world orbit the ruin of its core'] },
    shrouded: { r: [4600, 7800], d: [4.0, 5.6], t: [-60, 80], lo: [60, 150], hi: [60, 150], p: [0.5, 30], atm: 'shroud', w: [0, 0], ice: [0, 0], day: [6, 120], hab: [0, 0], group: 'shroud', teq: [180, 300], moons: { weighted: [[0, 6], [1, 4]] },
      haz: ['Psionic storms', 'Reality distortion', ['Psychic madness', 0.7]],
      res: [['Psionic Residue', 4, 5], ['Research Anomalies', 3, 5, 0.85], ['Phase Crystals', 1, 3, 0.5], ['Exotic Isotopes', 1, 2, 0.2]],
      hooks: ['Violet psionic storms coil around a world that sensors cannot pierce',
        'Whispering energy veils hide whatever lies beneath, and probes never return',
        'Extradimensional tempests wrap the planet in writhing purple light'] },
  };

  const DEFAULT_MOONS = { small: [[0, 5], [1, 3], [2, 1.5], [3, 0.5]], large: [[0, 2.5], [1, 4], [2, 2.5], [3, 1]] };

  // ---------------------------------------------------------------- derivations
  const SPECIAL_GROUPS = ['gas', 'mega', 'debris', 'shroud', 'sanctuary'];
  const isPlanet = (prof) => !SPECIAL_GROUPS.includes(prof.group); // an ordinary rocky world with terrain and climate

  function seaCoverage(spec) {
    const found = [spec.ocean?.coverage, spec.terrain?.oceanCoverage, spec.terrain?.hydrology?.oceanCoverage, spec.hydrology?.oceanCoverage,
      spec.terrain?.ocean?.coverage, spec.climate?.oceanCoverage].find((x) => isNum(x) && x >= 0 && x <= 1);
    return found === undefined ? null : found;
  }

  /** mean / min / max temperature; follows the terrain climate settings when they agree with the type */
  function temperatures(spec, prof, rng, locked, phys) {
    const dLo = tri(rng, prof.lo), dHi = tri(rng, prof.hi);
    let mean = tri(rng, prof.t), min = mean - dLo, max = mean + dHi;
    const c = spec.climate;
    if (isPlanet(prof) && c && isNum(c.equatorTemp) && isNum(c.poleTemp)) {
      const lockedClimate = locked || c.tidallyLocked;
      const tilt = Math.abs(spec.display?.axialTilt || 0);
      const k = lockedClimate ? 0.67 : 0.3125 * (1 - 0.35 * Math.abs(Math.sin(tilt))) + 0.04;
      const est = c.equatorTemp - (c.equatorTemp - c.poleTemp) * k;
      if (est >= prof.t[0] - 8 && est <= prof.t[1] + 8) {
        mean = est;
        min = Math.min(c.poleTemp - dLo * (lockedClimate ? 0.15 : 0.4), mean - 4);
        max = Math.max(c.equatorTemp + dHi * (lockedClimate ? 0.15 : 0.6), mean + 4);
      }
    }
    if (isNum(phys.meanTempC)) { min += phys.meanTempC - mean; max += phys.meanTempC - mean; mean = phys.meanTempC; }
    const m = round(mean);
    return {
      meanTempC: m,
      minTempC: isNum(phys.minTempC) ? phys.minTempC : Math.min(m, Math.max(-272, round(min))),
      maxTempC: isNum(phys.maxTempC) ? phys.maxTempC : Math.max(m, round(max)),
    };
  }

  function physicalData(spec, prof, rng) {
    const phys = spec.physical && typeof spec.physical === 'object' ? spec.physical : {};
    const f = (label) => rng.fork(label);
    const locked = prof.locked === true || spec.display?.tidallyLocked === true;
    const T = spec.star?.temperature || 5772;
    const { L, M } = star(T);
    const megaShell = prof.kind === 'ring' || (prof.au && !prof.r); // ring world and dyson swarm: radius is an orbit

    // size, mass, gravity: gravity follows from mass and radius, except where it is engineered (spin / induced)
    let au = !megaShell ? null : isNum(phys.radiusKm) ? phys.radiusKm / AU_KM : isNum(phys.orbitAU) ? phys.orbitAU : tri(f('au'), prof.au) * Math.sqrt(L);
    const density = prof.d ? tri(f('density'), prof.d) : null;
    let radiusKm = phys.radiusKm;
    if (!isNum(radiusKm)) {
      if (au !== null) radiusKm = au * AU_KM;
      else if (isNum(phys.massEarth) && density) radiusKm = R_EARTH * Math.cbrt(phys.massEarth / (density / RHO_EARTH));
      else radiusKm = tri(f('radius'), prof.r);
    }
    radiusKm = radiusKm >= 100 ? round(radiusKm) : round(radiusKm, 2);
    const rr = radiusKm / R_EARTH;
    const spun = prof.spin ? (isNum(phys.gravityG) ? phys.gravityG : tri(f('spin'), prof.spin)) : null;
    let massEarth = phys.massEarth;
    if (!isNum(massEarth)) {
      if (prof.m) massEarth = logRange(f('mass'), prof.m);
      else if (isNum(phys.gravityG) && !prof.spin) massEarth = phys.gravityG * rr * rr;
      else massEarth = (density / RHO_EARTH) * rr * rr * rr;
      massEarth = sig(massEarth, 3);
    }
    const g = isNum(phys.gravityG) ? phys.gravityG : spun !== null ? spun : massEarth / (rr * rr);
    const gravityG = g < 0.1 ? round(g, 3) : round(g, 2);

    const pressureBar = isNum(phys.pressureBar) ? phys.pressureBar : sig(logRange(f('pressure'), prof.p), prof.p[1] < 1e-3 ? 2 : 3);
    const atm = Array.isArray(phys.atmosphere) && phys.atmosphere.length ? phys.atmosphere : atmosphere(f('atmosphere'), prof.atm);
    const temps = temperatures(spec, prof, f('temperature'), locked, phys);

    // surface liquids and ice: whatever the renderer floods (spec.ocean / lava seas), else the type's own range
    const ocean = spec.ocean || {};
    const named = typeof ocean.liquid === 'string' && !/^(water|brine)$/i.test(ocean.liquid) ? ocean.liquid.toLowerCase() : null;
    const liquid = prof.liquid || named || 'water';
    let cover = ocean.enabled !== false ? seaCoverage(spec) : null;
    if (cover === null && prof.liquid === 'magma' && spec.terrain?.lava?.enabled && isNum(spec.terrain.lava.seas)) cover = spec.terrain.lava.seas;
    const wr = f('water');
    const icebound = !prof.liquid && prof.t[1] <= -10; // there a flooded basin is mostly frozen over
    let sheet = 0;
    // a liquid world whose seas are switched off (a look, or the user) has none to describe; magma has its own test
    if (prof.liquid) sheet = cover !== null ? cover * 100 : ocean.enabled === false && prof.liquid !== 'magma' ? 0 : tri(wr, prof.lp);
    else {
      // what is drawn counts, also where the type has no seas of its own (a toxic world's acid, a switch turned on by the user)
      const drawn = cover !== null && (prof.w[1] > 0 || (spec.family === 'terrestrial' && ocean.enabled === true));
      if (drawn) sheet = icebound && prof.w[1] > 0 ? Math.min(cover * 100, prof.w[1]) : cover * 100;
      else if (prof.w[1] > 0) sheet = ocean.enabled === false && isPlanet(prof) ? (prof.w[0] > 5 ? wr.range(0.5, 4) : 0) : tri(wr, prof.w);
    }
    // broken worlds are too thin or too hot in places to hold water
    if (prof.group === 'debris' && liquid === 'water' && (pressureBar < 0.006 || temps.minTempC > 100)) sheet = 0;
    const waterPct = isNum(phys.waterPct) ? phys.waterPct : liquid === 'water' ? round(sheet) : 0;
    const liquidPct = isNum(phys.liquidPct) ? phys.liquidPct : liquid === 'water' ? waterPct : round(sheet);
    const iceRoll = Math.min(round(tri(f('ice'), prof.ice)), 100 - Math.round(Math.max(waterPct, liquidPct)));
    const icePct = isNum(phys.icePct) ? phys.icePct : Math.max(0, iceRoll);

    // orbit: distance that gives this surface temperature around this star (Kepler for the year)
    let yearDays;
    const or = f('orbit');
    if (au === null && isNum(phys.orbitAU)) au = phys.orbitAU;
    else if (au === null) {
      if (prof.au) au = tri(or, prof.au) * Math.sqrt(L);
      else {
        const Ts = temps.meanTempC + 273.15;
        const gh = prof.gh !== undefined ? prof.gh : pressureBar > 1e-3 ? Math.min(0.45 * Ts, 33 * Math.pow(pressureBar, 0.6)) : 0;
        const Teq = prof.teq ? tri(or, prof.teq) : Math.max(35, prof.group === 'gas' ? Ts * 0.82 : Ts - gh);
        au = Math.pow(278.5 * Math.pow(L, 0.25) * Math.pow(1 - (prof.alb ?? 0.3), 0.25) / Teq, 2) * or.range(0.96, 1.04);
      }
    }
    yearDays = Math.sqrt((au * au * au) / M) * 365.25;
    if (locked && !isNum(phys.yearDays) && !isNum(phys.orbitAU) && yearDays > (prof.lockMax ?? 60)) {
      yearDays = or.range(...(prof.lockRange ?? [6, 48]));
      au = Math.cbrt(Math.pow(yearDays / 365.25, 2) * M);
    }
    if (prof.kind === 'ring') yearDays = (2 * Math.PI * Math.sqrt((radiusKm * 1000) / (gravityG * 9.80665))) / 86400; // spin period
    if (isNum(phys.yearDays)) yearDays = phys.yearDays;
    else if (locked && isNum(phys.dayHours)) yearDays = phys.dayHours / 24;
    // a moon of a giant goes round the star with its giant, and one locked to the giant turns once an orbit of it
    const sys = spec.system?.giant?.enabled && spec.family !== 'gas' ? spec.system : null;
    const giant = sys && WS.gen.system ? WS.gen.system.giantInfo(sys.giant) : null;
    if (giant) {
      if (!isNum(phys.orbitAU)) au = giant.spec.physical.orbitAU;
      if (!isNum(phys.yearDays)) yearDays = giant.spec.physical.yearDays;
    }
    const orbitHours = giant && sys.moon?.lock ? WS.gen.system.periodHours(sys.moon.orbit, giant.km, giant.massEarth) : null;
    yearDays = yearDays >= 100 ? round(yearDays) : round(yearDays, yearDays < 1 ? 3 : 1);
    const dayHours = isNum(phys.dayHours) ? phys.dayHours : orbitHours !== null ? round(orbitHours, 1) : locked ? round(yearDays * 24, 1) : round(logRange(f('day'), prof.day), 1);

    // moons: the rendered ones win
    const rendered = [spec.moons, spec.moons?.list, spec.family === 'gas' ? spec.gas?.moons?.list : null].find(Array.isArray);
    let moons;
    if (rendered) moons = rendered.length + (spec.family === 'gas' ? Math.max(0, Math.round(spec.gas?.moons?.swarm?.count || 0)) : 0);   // minor moons of a swarm count too
    else if (isNum(phys.moons)) moons = phys.moons;
    else if (locked || prof.group === 'mega') moons = 0;
    else {
      const m = prof.moons || { weighted: radiusKm < 4500 ? DEFAULT_MOONS.small : DEFAULT_MOONS.large };
      moons = m.range ? f('moons').int(...m.range) : f('moons').weighted(m.weighted);
    }

    const out = {
      radiusKm, massEarth, gravityG, dayHours, yearDays, ...temps, pressureBar, atmosphere: atm, waterPct, moons,
      icePct, liquid: liquidPct > 0 ? liquid : null, liquidPct, density: round((massEarth / (rr * rr * rr)) * RHO_EARTH, 2),
      orbitAU: sig(au, 3), starClass: starClass(T), tidallyLocked: locked,
    };
    if (prof.radiusKind) { out.radiusKind = prof.radiusKind; delete out.density; }
    if (prof.spin) out.gravityKind = prof.gravityKind || 'spin';
    if (prof.kind === 'ring') out.yearKind = 'spin period';
    for (const k in phys) if (!(k in out)) out[k] = phys[k];
    return out;
  }

  // ---------------------------------------------------------------- game data
  function habitability(prof, p, rng) {
    const [lo, hi] = prof.hab;
    if (lo === hi) return lo;
    let h = rng.int(lo, hi);
    if (isPlanet(prof) && hi > 15) { // natural worlds: gravity far from Earth's costs points
      if (p.gravityG > 1.25) h -= (p.gravityG - 1.25) * 12;
      if (p.gravityG < 0.75) h -= (0.75 - p.gravityG) * 18;
    }
    return clamp(Math.round(h), Math.max(0, lo - 8), hi);
  }

  function sizeClass(prof, p) {
    if (prof.size) return prof.size;
    const R = p.radiusKm;
    if (prof.group === 'gas') return R < 60000 ? 'Giant' : 'Colossal';
    return R < 2400 ? 'Tiny' : R < 4300 ? 'Small' : R < 6800 ? 'Medium' : R < 8800 ? 'Large' : 'Huge';
  }

  const TWINS = { 'Deep cold': 'Cryogenic cold', 'Thin atmosphere': 'Thin air' };
  // words for open liquid: a liquid world whose seas are switched off (a look, or the user) must not talk about them
  const SEAS = /\b(seas?|oceans?|lakes?)\b/i;
  const dryLiquid = (prof, p) => !!prof.liquid && prof.liquid !== 'magma' && !(p.liquidPct > 0);
  function hazards(prof, p, rng) {
    if (prof.noHazards) return [];
    const out = [];
    const dry = dryLiquid(prof, p);
    const add = (h) => { if (h && !(dry && SEAS.test(h)) && !out.includes(h) && !out.includes(TWINS[h])) out.push(h); };
    for (const h of prof.haz) if (typeof h === 'string') add(h);
    if (prof.group !== 'gas' && prof.group !== 'mega') {
      if (p.gravityG >= 1.45) add('High gravity');
      if (p.maxTempC >= 65) add('Extreme heat');
      if (p.minTempC <= -75) add('Deep cold');
      if (p.pressureBar >= 5) add('Crushing pressure');
      if (p.pressureBar < 0.001) add('Vacuum exposure');
      else if (p.pressureBar < 0.3) add('Thin atmosphere');
      if (p.gravityG <= 0.38) add('Low gravity');
    }
    for (const h of prof.haz) if (Array.isArray(h) && rng.chance(h[1])) add(h[0]);
    if (!out.length && prof.hab[1] < 80) add(prof.haz.reduce((a, b) => (b[1] > a[1] ? b : a))[0]); // no rough world is risk free
    return out.slice(0, 5);
  }

  const resourceTable = (spec, prof) => prof.variants?.[spec.belt?.composition ?? spec.ring?.style] || prof.res;

  function resources(table, rng) {
    const picked = [], rest = [];
    for (const [name, lo, hi, chance = 1] of table) {
      const hit = rng.next() < chance;
      (hit ? picked : rest).push({ name, abundance: rng.int(lo, hi) });
    }
    while (picked.length < 3 && rest.length) picked.push(rest.shift());
    return picked.slice(0, 5).sort((a, b) => b.abundance - a.abundance);
  }

  // ---------------------------------------------------------------- summary text
  const commas = (n) => String(n).replace(/^(-?\d+)/, (m) => m.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  const fTemp = (c) => `${c < 0 ? '−' : ''}${commas(Math.abs(c))} °C`;
  const fG = (g) => `${g < 0.1 ? g.toFixed(3) : g.toFixed(2)} g`;
  const fPressure = (p) => (p < 0.001 ? 'a hard vacuum' : p >= 10 ? `${commas(Math.round(p))} bar` : `${sig(p, 2)} bar`);
  const article = (n) => (/^(8|1[18](\.|,|$))/.test(String(n)) ? 'an' : 'a');
  const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  // how a hazard reads inside a sentence; null = not usable there (temperature hazards would clash with the numbers)
  const HAZARD_PHRASE = {
    'No solid surface': null, 'No dry land': null, 'Limited land': null, 'Extreme heat': null, 'Deep cold': null,
    'Vacuum exposure': 'a hard vacuum', 'High gravity': 'crushing gravity', 'Low gravity': 'feeble gravity', 'Permanent night side': 'a frozen night side',
    'Thin atmosphere': 'thin air', 'Magma oceans': 'magma seas', 'Toxic atmosphere': 'a toxic atmosphere', 'Collision risk': 'constant collision risk',
    'Hive immune response': 'the hive immune response',
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function words(spec, prof, p, game) {
    const lower = (s) => s.toLowerCase().replace(' & ', ' and ');
    const hours = p.dayHours;
    const dayValue = hours < 72 ? round(hours, hours < 12 ? 1 : 0) : commas(round(hours / 24, hours < 480 ? 1 : 0));
    const dayUnit = hours < 72 ? 'hour' : 'day';
    const yd = p.yearDays;
    const yearValue = yd < 2 ? round(yd * 24, 1) : yd < 800 ? commas(round(yd, yd < 20 ? 1 : 0)) : commas(round(yd / 365.25, yd < 3653 ? 1 : 0));
    const every = `${yearValue} ${yd < 2 ? 'hours' : yd < 800 ? 'days' : 'years'}`;
    const year = yd < 2 ? `${article(yearValue)} ${yearValue}-hour orbit` : yd < 800 ? `${article(yearValue)} ${yearValue}-day year` : `${article(yearValue)} ${yearValue}-year orbit`;
    const [a, b] = p.atmosphere;
    const gas1 = a ? lower(a.gas) : 'trace gases';
    const gas2 = b ? lower(b.gas) : null;
    const air = p.pressureBar < 0.001 ? 'no real atmosphere' : gas2 && b.pct >= 5 ? `${gas1}-${gas2} air` : `${gas1} air`;
    const haz = game.hazards.map((h) => (h in HAZARD_PHRASE ? HAZARD_PHRASE[h] : lower(h))).find(Boolean) || null;
    const signature = resourceTable(spec, prof)[0][0];
    const names = game.resources.map((r) => r.name);
    const res1 = lower(names.includes(signature) ? signature : names[0] || signature);
    const res2 = lower(names.find((n) => lower(n) !== res1) || 'raw materials');
    const h = game.habitability;
    const aT = `${p.meanTempC < 0 ? 'a' : article(p.meanTempC)} ${fTemp(p.meanTempC)}`;
    const former = String(p.formerWorld || spec.shatter?.crustLabel || '').toLowerCase() || null;
    const rings = spec.gas?.rings?.enabled ? spec.gas.rings : null;
    const count = (n) => (isNum(n) && n > 0 ? (n <= 12 ? cap(COUNT[n]) : commas(n)) : null);
    return {
      former, aFormer: former && `${/^[aeiou]/.test(former) ? 'an' : 'a'} ${former}`, D: `${commas(p.radiusKm * 2)} km`,
      largest: p.belt?.largestBody || spec.belt?.hero?.name || null,
      beltKind: { stony: 'silicate-rich', rust: 'rust-red', carbon: 'carbon-dark', metal: 'metal-rich', ice: 'ice-bright' }[spec.belt?.composition] || null,
      ringWord: rings && ({ saturn: 'sweeping', bright: 'brilliant', narrow: 'slender', dusty: 'dusty', broad: 'broad' }[rings.style] || 'encircling'),
      ringStyle: { pristine: 'pristine', azure: 'ocean-bright', verdant: 'verdant', arid: 'sun-baked', ancient: 'overgrown, ancient', frost: 'frost-rimmed' }[spec.ring?.style] || null,
      collectors: count(spec.dyson?.collectors), habitats: isNum(spec.dyson?.habitats) ? commas(spec.dyson.habitats) : null, loomRings: count(spec.loom?.rings?.count),
      aT, breathable: p.atmosphere.some((x) => x.gas === 'Oxygen' && x.pct >= 12),
      extreme: p.meanTempC < -60 || p.meanTempC > 80 || p.pressureBar > 5 || p.pressureBar < 0.01, hasMoons: p.moons > 0,
      T: fTemp(p.meanTempC), min: fTemp(p.minTempC), max: fTemp(p.maxTempC), P: fPressure(p.pressureBar), g: fG(p.gravityG),
      R: `${commas(p.radiusKm)} km`, earths: p.radiusKm / R_EARTH < 12.5 ? COUNT[Math.round(p.radiusKm / R_EARTH)] : commas(Math.round(p.radiusKm / R_EARTH)),
      mass: commas(p.massEarth >= 10 ? Math.round(p.massEarth) : sig(p.massEarth, 2)), AU: sig(p.orbitAU, 2),
      water: p.waterPct >= 1 ? `${p.waterPct}%` : null, ice: p.icePct >= 1 ? `${p.icePct}%` : null, liquidPct: p.liquidPct >= 1 ? `${p.liquidPct}%` : null,
      locked: p.tidallyLocked,
      aDay: p.tidallyLocked ? 'a permanent day side' : `${article(dayValue)} ${dayValue}-${dayUnit} day`,
      days: p.tidallyLocked ? 'an unmoving sun' : `${dayValue}-${dayUnit} days`,
      spin: `${dayValue} ${dayUnit}s`, year, Year: cap(year), every, air, gas1, gas2: gas2 || 'trace gases', haz, res1, res2,
      moons: p.moons === 0 ? 'no moons' : p.moons === 1 ? 'a single moon' : `${p.moons <= 12 ? COUNT[p.moons] : p.moons} moons`,
      hab: `${h}%`,
      habPhrase: h >= 90 ? 'a paradise colony world' : h >= 75 ? 'an excellent colony prospect' : h >= 65 ? 'a solid colony prospect'
        : h >= 40 ? 'a marginal but workable colony' : h >= 15 ? 'a harsh frontier world' : 'hostile to organic life',
    };
  }

  // second sentence: numbers and what it means for an empire (a template returns a falsy value when it does not apply)
  const SENTENCES = {
    garden: [
      (v) => `With ${v.g} gravity, ${v.air} and a mean of ${v.T}, it rates ${v.hab} habitable.`,
      (v) => `Colonists will find ${v.days}, ${v.g} gravity and plentiful ${v.res1} (${v.hab} habitability).`,
      (v) => `${v.Year} and ${v.aT} average make it ${v.habPhrase}, prized for ${v.res1} and ${v.res2}.`,
      (v) => `At ${v.g} and a mean of ${v.T}, it is ${v.habPhrase} rich in ${v.res1}.`,
      (v) => v.breathable && `Settlers breathe ${v.air} under ${v.g} gravity, with ${v.res1} and ${v.res2} close at hand (${v.hab} habitability).`,
    ],
    frontier: [
      (v) => `Averaging ${v.T} at ${v.g}, it is ${v.habPhrase} (${v.hab}) with ${v.res1} and ${v.res2} for the taking.`,
      (v) => v.haz && `Settlers who brave ${v.haz} and temperatures from ${v.min} to ${v.max} are repaid in ${v.res1}.`,
      (v) => v.haz && `Rated ${v.hab} habitable at ${v.g}, it asks colonists to weather ${v.haz} for its ${v.res1}.`,
      (v) => `With ${v.aDay} and ${v.aT} average, it is ${v.habPhrase}, valued for ${v.res1}.`,
      (v) => v.haz && `${cap(v.res1)} and ${v.res2} reward those who endure ${v.haz} at ${v.g} (${v.hab} habitability).`,
      (v) => `Colony charters rate it ${v.hab} habitable and promise rich returns in ${v.res1} and ${v.res2}.`,
    ],
    harsh: [
      (v) => v.haz && `Enduring ${v.haz} at ${v.T} takes hardened settlements (${v.hab} habitability), but the prize is ${v.res1}.`,
      (v) => `At ${v.hab} habitability it demands domes and discipline, repaid in ${v.res1} and ${v.res2}.`,
      (v) => `A ${v.g} world averaging ${v.T}, it suits only hardy outposts working its ${v.res1}.`,
      (v) => `Sealed colonies cope with ${v.g} gravity and ${v.aT} mean to harvest ${v.res1} and ${v.res2}.`,
    ],
    dead: [
      (v) => v.extreme && `At ${v.T} under ${v.P}, it is lethal to organic life, yet automated rigs still harvest its ${v.res1}.`,
      (v) => `Habitability sits at ${v.hab}; only remote extraction of ${v.res1} and ${v.res2} justifies a visit.`,
      (v) => v.haz && `With ${v.haz} ruling out colonies, prospectors still covet its ${v.res1} (${v.g}, ${v.T}).`,
      (v) => `Nothing survives here unprotected (${v.hab} habitability), so only drone outposts exploit its ${v.res1} at ${v.g} and ${v.T}.`,
    ],
    gas: [
      (v) => !v.locked && `Some ${v.earths} Earths wide, it spins every ${v.spin} and commands ${v.moons}; skimmer fleets harvest its ${v.res1}.`,
      (v) => v.locked && `Some ${v.earths} Earths wide, it whips around its star every ${v.every}, and daring skimmers harvest its ${v.res1}.`,
      (v) => `Cloud tops averaging ${v.T} under ${v.g} gravity hide a wealth of ${v.res1} and ${v.res2}.`,
      (v) => `This ${v.mass}-Earth-mass giant of ${v.gas1} and ${v.gas2} completes ${v.year} and yields ${v.res1}.`,
      (v) => v.hasMoons && `Harvesters based ${v.moons === 'a single moon' ? 'on its lone moon' : `among its ${v.moons}`} skim ${v.res1} from clouds at ${v.T}.`,
      (v) => v.ringWord && `Its ${v.ringWord} rings make a spectacular anchorage for fleets harvesting ${v.res1} at ${v.g} cloud-top gravity.`,
    ],
    mega: [
      (v) => `Spin gravity of ${v.g} and a managed ${v.T} climate give it ${v.hab} habitability, with ample ${v.res1}.`,
      (v) => `Managed ${v.air} at ${v.P} sustains ${v.hab} habitability, and its chief yield is ${v.res1}.`,
      (v) => `Built to endure, it offers ${v.hab} habitability, ${v.g} spin gravity and abundant ${v.res1}.`,
    ],
    belt: [
      (v) => v.largest && `Its largest body, ${v.largest}, is ${v.R} in radius, and crews across the belt mine ${v.res1} and ${v.res2}.`,
      (v) => v.haz && `Mining fleets brave ${v.haz} to wrest ${v.res1} and ${v.res2} from the rubble.`,
      (v) => `A dwarf world ${v.R} in radius anchors the swarm at ${v.g}, a natural hub for extracting ${v.res1}.`,
    ],
    broken: [
      (v) => v.haz && `What remains is ${v.R} in radius at ${v.g}, and prospectors brave ${v.haz} to reach its ${v.res1}.`,
      (v) => v.haz && `Prospectors work amid ${v.haz} to wrest ${v.res1} and ${v.res2} from the wreckage.`,
      (v) => `Mining crews comb the fracture for ${v.res1} and ${v.res2}, though no one could call it home (${v.hab} habitability).`,
    ],
    shattered: [
      (v) => v.former && `Once ${v.aFormer} ${v.D} across, it now yields ${v.res1} and ${v.res2} to fleets daring enough to work the debris.`,
      (v) => `Mining crews comb the wreckage for ${v.res1} and ${v.res2}, though no one could call it home (${v.hab} habitability).`,
      (v) => v.haz && `Prospectors work amid ${v.haz} to wrest ${v.res1} and ${v.res2} from the wreckage.`,
    ],
    shroud: [
      (v) => `Instruments read ${v.hab} habitability and wildly shifting temperatures, but its ${v.res1} tempts the bold.`,
      (v) => `No colony can survive here (${v.hab} habitability), yet seers covet the ${v.res1} it exudes.`,
      (v) => `Its ${v.res1} could rewrite physics, if more expeditions came back to deliver it.`,
    ],
    sanctuary: [
      (v) => `Its sheltered halls rate ${v.hab} habitable under ${v.g} of induced gravity, rich in ${v.res1}.`,
      (v) => `Within, ${v.air} at ${v.T} sustains a hidden population (${v.hab} habitability) tending ${v.res1}.`,
      (v) => `Cloistered keepers guard its ${v.res1}, living at ${v.g} and ${v.T} beyond the reach of ordinary sensors.`,
    ],
    urban: [
      (v) => `Billions live here at ${v.g} and ${v.T}, shipping ${v.res1} and ${v.res2} off-world (${v.hab} habitability).`,
      (v) => `Rated ${v.hab} habitable, this urban colossus runs on ${v.days} and trades in ${v.res1}.`,
      (v) => `Orbital docks ship ${v.res1} and ${v.res2} around the clock from this ${v.g} world-city (${v.hab} habitability).`,
    ],
    synthetic: [
      (v) => `Organic habitability is just ${v.hab}, but its output of ${v.res1} is staggering.`,
      (v) => `Machine minds thrive where flesh cannot (${v.hab} habitability), turning out ${v.res1} and ${v.res2}.`,
      (v) => `Its ${v.air} and ${v.T} mean suit machines far better than flesh, and its true wealth is ${v.res1}.`,
    ],
  };

  /** hook + data sentence. Variants rotate with the seed, so neighbouring seeds of one type never read alike. */
  function summary(spec, prof, p, game) {
    const v = words(spec, prof, p, game);
    const seed = spec.seed >>> 0, turn = (seed + WS.gen.typeHash(spec.derivedType || spec.typeId)) >>> 0;
    const dry = dryLiquid(prof, p);
    const usable = prof.hooks.filter((h) => !(dry && SEAS.test(h)) && [...h.matchAll(/\{(\w+)\}/g)].every((m) => v[m[1]] !== null && v[m[1]] !== undefined));
    const list = usable.length ? usable : prof.hooks;
    const template = list[turn % list.length];
    const hook = template.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? '?');
    const h = game.habitability;
    const group = prof.voice || prof.group || (h >= 70 ? 'garden' : h >= 35 ? 'frontier' : h >= 10 ? 'harsh' : 'dead');
    const all = SENTENCES[group].map((t) => t(v)).filter(Boolean);
    // prefer a second sentence that neither quotes the hook's figures again nor echoes its words
    const quoted = [...template.matchAll(/\{(\w+)\}/g)].map((m) => String(v[m[1]]));
    const longWords = (t) => t.toLowerCase().match(/[a-z]{6,}/g) || [];
    const said = new Set(longWords(hook));
    const echo = (t) => 10 * quoted.filter((q) => t.includes(q)).length + longWords(t).filter((w) => said.has(w)).length;
    const least = Math.min(...all.map(echo));
    const options = all.filter((t) => echo(t) <= Math.max(1, least)); // one shared word is fine
    // for a fixed hook the second sentence steps through every option as the seed advances
    return `${cap(hook)}. ${cap(options[(Math.floor(turn / list.length) + (turn % list.length)) % options.length])}`;
  }

  function gameData(spec, prof, p, rng) {
    const given = spec.game && typeof spec.game === 'object' ? spec.game : {};
    const f = (label) => rng.fork(label);
    const out = {};
    out.habitability = isNum(given.habitability) ? given.habitability : habitability(prof, p, f('habitability'));
    out.sizeClass = given.sizeClass || sizeClass(prof, p);
    out.hazards = Array.isArray(given.hazards) ? given.hazards : hazards(prof, p, f('hazards'));
    out.resources = Array.isArray(given.resources) ? given.resources : resources(resourceTable(spec, prof), f('resources'));
    out.summary = given.summary || summary(spec, prof, p, out);
    for (const k in given) if (!(k in out)) out[k] = given[k];
    return out;
  }

  /** fill spec.physical and spec.game (spec.name too unless a preset or override already chose one) */
  function finalize(spec, rng) {
    const type = WS.gen.type(spec.derivedType || spec.typeId) || WS.gen.type('terran');
    if (WS.gen.planetName && (!spec.name || spec.name === `${spec.typeName} ${spec.seed}`)) spec.name = WS.gen.planetName(rng.fork('name'), type);
    const prof = PROFILES[type.id] || PROFILES[type.base] || PROFILES.terran;
    const r = rng.fork('stats');
    spec.physical = physicalData(spec, prof, r.fork('physical'));
    spec.game = gameData(spec, prof, spec.physical, r.fork('game'));
  }

  WS.gen.finalizer(finalize, true);
  WS.gen.stats = { profiles: PROFILES, atmospheres: ATM, gases: GASES, finalize };
})();
