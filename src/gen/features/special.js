// src/gen/features/special.js — GPU feature plugins for the special terrestrial worlds.
// Registered with WS.gen.terrain.feature(); switched on per preset via spec.terrain.features.
// Every value returned by uniforms() is also a user control: the documented range of each knob is
// clamped there so a bad override cannot break the look.  Bake cost stays low (cubeGrid + hashes,
// at most a 2-octave fbm, no voronoi) and every sub-texel layer is faded with uFootprint.
// Reference: docs/FEATURES.md §3, docs/COLOR-BIBLE.md.
(function () {
  'use strict';
  const WS = window.WS;
  const T = WS.gen.terrain = WS.gen.terrain || {};
  const hex = WS.core.color.hex;
  const lim = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : d));

  // -------------------------------------------------------------------------------------- ecumenopolis
  // Cool graphite-umber megacity: warped districts, deeply recessed cubeGrid blocks with dark
  // interiors, radial boulevards from every district hub, black street trenches and a few dark
  // reflective reservoirs.  Night lamps are amber on residential blocks and cool white at hubs.
  T.feature('ecumenopolis', {
    description:
      'Megacity over all land. Params (range / default): ' +
      'districts 2..8 / 4 (sectors), blocks 12..64 / 30 (nested blocks), ' +
      'height 0..0.2 / 0.10 (building relief), trench 0.1..0.95 / 0.7 (street width), ' +
      'avenue 0..1 / 0.6 (boulevards radiating from district hubs), reservoirs 0..1 / 0.45 ' +
      '(suppresses city texture in basins), dayGlow 0..0.15 / 0.03 (clamped radiance), ' +
      'nightGain 0..1.5 / 0.8 (clamped lamp brightness), ' +
      'amber / white / concrete / concreteHi / trenchColor / reservoirColor #hex (palette).',
    channels: 4, // $C0 block density, $C1 street core, $C2 avenue+hub, $C3 reservoir
    params: {
      districts: 4, blocks: 30, height: 0.10, trench: 0.7, avenue: 0.6, reservoirs: 0.45,
      dayGlow: 0.03, nightGain: 0.8,
      amber: '#FFB44A', white: '#CFE4FF', concrete: '#252A2E',
      concreteHi: '#5C6066', trenchColor: '#0C0E10', reservoirColor: '#1C3846',
    },
    uniforms(spec, rng, p) {
      return {
        districts: lim(p.districts, 4, 2, 8),
        blocks: lim(p.blocks, 30, 12, 64),
        height: lim(p.height, 0.10, 0, 0.2),
        trench: lim(p.trench, 0.7, 0.1, 0.95),
        avenue: lim(p.avenue, 0.6, 0, 1),
        reservoirs: lim(p.reservoirs, 0.45, 0, 1),
        dayGlow: lim(p.dayGlow, 0.03, 0, 0.15),
        nightGain: lim(p.nightGain, 0.8, 0, 1.5),
        amber: hex(p.amber || '#FFB44A'),
        white: hex(p.white || '#CFE4FF'),
        concrete: hex(p.concrete || '#252A2E'),
        concreteHi: hex(p.concreteHi || '#5C6066'),
        trenchColor: hex(p.trenchColor || '#0C0E10'),
        reservoirColor: hex(p.reservoirColor || '#1C3846'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $districts, $blocks, $height, $trench, $avenue, $reservoirs, $dayGlow, $nightGain;
uniform vec3 $amber, $white, $concrete, $concreteHi, $trenchColor, $reservoirColor, $offset;
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  GridCell d = cubeGrid(g.q, $districts);
  float dd = hash1(d.id, $seed + 17u);
  float fb = 1.0 - smoothstep(0.25, 0.6, uFootprint * $blocks);
  GridCell b = cubeGrid(g.p, $blocks);
  float bh = hash1(b.id, $seed + 41u);
  float mn = $blocks * 2.4;
  float fmicro = 1.0 - smoothstep(0.25, 0.6, uFootprint * mn);
  float mh = 0.5;
  if (fmicro > 0.0) { GridCell m = cubeGrid(g.p, mn); mh = hash1(m.id, $seed + 83u); }

  float street = lineCoverage(b.edge, b.size * (0.07 + 0.20 * $trench), g.footprint) * fb;
  float core = lineCoverage(b.edge, b.size * (0.03 + 0.08 * $trench), g.footprint) * fb;

  vec2 du = d.f - 0.5;
  float ang = atan(du.y, du.x);
  float sect = PI * 0.25;
  float aa = abs(mod(ang + sect * 0.5, sect) - sect * 0.5);
  float ap = aa * length(du) * d.size;
  float avenue = lineCoverage(ap, 0.005 + 0.024 * $avenue, g.footprint);
  float plaza = 1.0 - smoothstep(0.0, 0.04, length(du) * d.size);

  float basin = smoothstep(0.52, 0.70, fbm(g.q * 2.2 + $offset * 2.0, 2, 0.55, $seed + 7u));
  float reservoir = basin * $reservoirs * step(0.0, t.h);

  float cover = (0.08 + 0.92 * dd) * (0.18 + 0.82 * bh) * (0.55 + 0.45 * mh);
  float built = (1.0 - 0.95 * street) * (1.0 - 0.5 * avenue) * (1.0 - 0.98 * reservoir);
  if (t.h >= 0.0 && t.water < 0.5) t.h += $height * cover * built;

  t.custom[$C0] = max(t.custom[$C0], saturate(cover));
  t.custom[$C1] = max(t.custom[$C1], core);
  t.custom[$C2] = max(t.custom[$C2], saturate(avenue + plaza));
  t.custom[$C3] = max(t.custom[$C3], reservoir);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float roof = c.t.custom[$C0];
  float street = c.t.custom[$C1];
  float avenue = c.t.custom[$C2];
  float reservoir = c.t.custom[$C3];
  GridCell d = cubeGrid(c.p, $districts);
  float dd = hash1(d.id, $seed + 17u);
  GridCell b = cubeGrid(c.p, $blocks);
  float bh = hash1(b.id, $seed + 41u);
  float mn = $blocks * 2.4;
  float fmicro = 1.0 - smoothstep(0.25, 0.6, uFootprint * mn);
  float mh = 0.5;
  if (fmicro > 0.0) { GridCell m = cubeGrid(c.p, mn); mh = hash1(m.id, $seed + 83u); }
  float plaza = 1.0 - smoothstep(0.0, 0.04, length(d.f - 0.5) * d.size);

  // Cool graphite fabric, dark block interiors, scattered lighter roofs, black trenches,
  // bright boulevards and dark blue-grey reflective reservoirs.
  vec3 col = $concrete * (0.45 + 0.95 * dd);
  vec3 inner = $concrete * (0.30 + 0.45 * bh);
  col = mix(col, inner, 0.6);
  col = mix(col, $concreteHi * (0.55 + 0.75 * mh), step(0.78, bh) * 0.75);
  col = mix(col, $trenchColor, street * 0.98);
  col = mix(col, $concreteHi * 1.5, avenue * 0.85);
  col = mix(col, $white * 0.55, plaza * 0.6);
  col = mix(col, $reservoirColor, reservoir * 0.95);
  s.albedo = mix(s.albedo, col, 0.98);
  s.roughness = mix(s.roughness, mix(0.68, 0.36, roof), 0.88);
  s.roughness = mix(s.roughness, 0.12, reservoir * 0.9);
  s.metal = mix(s.metal, 0.22 + 0.30 * bh, 0.72);
  s.metal = mix(s.metal, 0.55, reservoir * 0.7);
  s.ice *= 1.0 - saturate(roof + reservoir);
  s.mask *= 1.0 - saturate(roof + reservoir) * 0.9;
  s.water = max(s.water, reservoir * 0.75);

  // Faint residential heat; emissive reads by day and night, clamped low.
  float dense = saturate(roof * (1.0 - street) * (1.0 - reservoir));
  s.emissive += $amber * min($dayGlow * dense * dense, 0.05);
  // Reservoirs keep a faint dark reflection instead of reading as black holes.
  s.emissive += $reservoirColor * reservoir * 0.035;

  // Night: amber residential windows, cool white at hub plazas and along major avenues.
  float windows = step(0.5, bh) * dense * (0.35 + 0.5 * mh);
  float whiteSel = smoothstep(0.72, 0.90, bh);
  float light = saturate(windows * 0.40 + avenue * 0.20 + plaza * 0.5);
  light *= (1.0 - reservoir) * (1.0 - street * 0.75);
  float whiteMix = saturate(whiteSel + avenue * 0.8 + plaza);
  vec3 lampCol = mix($amber, $white, whiteMix);
  s.lights += lampCol * min(light * $nightGain, 0.5);
  s.lightPhase = mix(s.lightPhase, fract(bh * 13.7 + dd * 5.3), step(0.02, light));
}
`,
  });

  // ------------------------------------------------------------------------------------- machine-world
  // Fully artificial shell: three nested plating levels with strongly raised / recessed faces and
  // narrow bevels, dark wet coolant channels between panel groups, and sparse one-axis power
  // conduits.  Only those hairlines emit; panel faces do not, so the night side differs from day.
  T.feature('machine-world', {
    description:
      'Nested gunmetal plating with coolant canals and power conduits. Params (range / default): ' +
      'plateScale 8..40 / 16 (primary panel grid), height 0..0.25 / 0.16 (panel relief), ' +
      'recess 0..1 / 0.7 (sunken panel depth), metal 0..1 / 0.95 (metalness), ' +
      'coolant 0..1 / 0.65 (canal width), conduit 0..3 / 1 (conduit radiance), ' +
      'nightGain 0..2 / 0.6 (night-only local conduit light), ' +
      'cyan / red / gunmetal / steel / canal #hex (palette).',
    channels: 4, // $C0 signed panel height, $C1 bevel/joint, $C2 coolant, $C3 conduit
    params: {
      plateScale: 16, height: 0.16, recess: 0.7, metal: 0.95, coolant: 0.65,
      conduit: 1, nightGain: 0.6,
      cyan: '#20C8FF', red: '#FF2838', gunmetal: '#121820', steel: '#68798C', canal: '#0A2436',
    },
    uniforms(spec, rng, p) {
      return {
        plateScale: lim(p.plateScale, 16, 8, 40),
        height: lim(p.height, 0.16, 0, 0.25),
        recess: lim(p.recess, 0.7, 0, 1),
        metal: lim(p.metal, 0.95, 0, 1),
        coolant: lim(p.coolant, 0.65, 0, 1),
        conduit: lim(p.conduit, 1, 0, 3),
        nightGain: lim(p.nightGain, 0.6, 0, 2),
        cyan: hex(p.cyan || '#20C8FF'),
        red: hex(p.red || '#FF2838'),
        gunmetal: hex(p.gunmetal || '#121820'),
        steel: hex(p.steel || '#68798C'),
        canal: hex(p.canal || '#0A2436'),
      };
    },
    glsl: `
uniform float $plateScale, $height, $recess, $metal, $coolant, $conduit, $nightGain;
uniform vec3 $cyan, $red, $gunmetal, $steel, $canal;
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float n1 = $plateScale, n2 = $plateScale * 1.9, n3 = $plateScale * 1.9 * 2.1;
  float f2 = 1.0 - smoothstep(0.25, 0.6, uFootprint * n2);
  float f3 = 1.0 - smoothstep(0.25, 0.6, uFootprint * n3);
  GridCell p0 = cubeGrid(g.p, n1);
  GridCell p1 = cubeGrid(g.p, n2);
  GridCell p2 = cubeGrid(g.p, n3);
  float h0 = hash1(p0.id, $seed + 13u);
  float h1 = hash1(p1.id, $seed + 37u);
  float h2 = hash1(p2.id, $seed + 61u);

  // Narrow bevels leave broad, unmistakable panel faces.
  float b0 = smoothstep(0.0, p0.size * 0.05, p0.edge);
  float b1 = smoothstep(0.0, p1.size * 0.07, p1.edge);
  float b2 = smoothstep(0.0, p2.size * 0.09, p2.edge);
  float lvl0 = (step(0.5, h0) * 2.0 - 1.0) * b0;
  float lvl1 = (step(0.5, h1) * 2.0 - 1.0) * b1 * f2;
  float lvl2 = (step(0.5, h2) * 2.0 - 1.0) * b2 * f3;
  float panel = 0.6 * lvl0 + 0.3 * lvl1 + 0.1 * lvl2;
  float joint = saturate((1.0 - b0) * 0.4 + (1.0 - b1) * 0.5 * f2 + (1.0 - b2) * 0.4 * f3);

  // Wide, deep coolant channels between panel groups.
  float canalSel = step(0.4, h0) * step(0.35, hash1(p0.id + ivec3(7, 0, 0), $seed + 53u));
  float canal = lineCoverage(p0.edge, p0.size * (0.05 + 0.18 * $coolant), g.footprint) * canalSel;
  float core = lineCoverage(p0.edge, p0.size * (0.02 + 0.08 * $coolant), g.footprint) * canalSel;

  // Power lines are single-axis hairlines, not closed squares: a sparse subset of borders.
  float ex = min(p1.f.x, 1.0 - p1.f.x) * p1.size;
  float ey = min(p1.f.y, 1.0 - p1.f.y) * p1.size;
  float axis = step(0.5, hash1(p1.id, $seed + 75u));
  float bus = hash1(p1.id, $seed + 78u);
  float conduit = lineCoverage(mix(ex, ey, axis), p1.size * 0.012, g.footprint)
                * step(0.90, bus);
  float fx = min(p2.f.x, 1.0 - p2.f.x) * p2.size;
  float fy = min(p2.f.y, 1.0 - p2.f.y) * p2.size;
  float fax = step(0.5, hash1(p2.id, $seed + 81u));
  conduit += lineCoverage(mix(fx, fy, fax), p2.size * 0.010, g.footprint)
           * step(0.95, hash1(p2.id, $seed + 83u)) * f3;

  t.h += $height * (0.45 + 1.4 * panel - 1.0 * $recess * joint - 1.4 * core);
  t.custom[$C0] = max(t.custom[$C0], saturate(0.5 + 0.5 * panel));
  t.custom[$C1] = max(t.custom[$C1], joint);
  t.custom[$C2] = max(t.custom[$C2], canal);
  t.custom[$C3] = max(t.custom[$C3], saturate(conduit));
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  float panel = c.t.custom[$C0] * 2.0 - 1.0;
  float joint = c.t.custom[$C1];
  float canal = c.t.custom[$C2];
  float conduit = c.t.custom[$C3];
  GridCell p1 = cubeGrid(c.p, $plateScale * 1.9);
  float cid = hash1(p1.id, $seed + 91u);
  float bus = hash1(p1.id, $seed + 78u);
  vec3 wire = mix($cyan, $red, step(0.72, cid));

  // Raised steel faces against sunken gunmetal panels, black bevels, deep coolant.
  vec3 col = mix($gunmetal * 0.45, $steel * 1.25, saturate(0.5 + 0.5 * panel));
  col = mix(col, $gunmetal * 0.3, joint * 0.9);
  col = mix(col, $canal * 0.7, canal * 0.98);
  s.albedo = mix(s.albedo, col, 0.97);
  s.roughness = mix(s.roughness, mix(0.14, 0.55, saturate(0.5 - 0.5 * panel)), 0.92);
  s.roughness = mix(s.roughness, 0.05, canal * 0.95);           // wet, specular coolant
  s.metal = mix(s.metal, $metal * (0.8 + 0.2 * saturate(0.5 + 0.5 * panel)), 0.92);
  s.metal = mix(s.metal, 1.0, canal * 0.7);
  s.ice *= 0.05;
  s.mask *= 0.1;
  s.water = max(s.water, canal * 0.85);

  // Emissive only on the thin power lines; panel faces and canals stay dark.
  s.emissive += wire * $conduit * conduit * 0.35;
  // Night-only local glow on the busiest lines.
  s.lights += wire * conduit * step(0.96, bus) * $nightGain * 2.0;
  s.lightPhase = mix(s.lightPhase, fract(cid * 9.3), step(0.02, conduit));
}
`,
  });

  // ---------------------------------------------------------------------------------------- cybernetic
  // Living teal land fused with high-contrast orthogonal circuits and bronze pads.  Conduit
  // routing is driven hard by the river / wetness raster so circuits converge on waterways.
  // A teal bio-emissive floor keeps vegetated land legible at night beneath the bright circuits.
  T.feature('cybernetic', {
    description:
      'Living land fused with circuits and bronze pads. Params (range / default): ' +
      'traceScale 10..60 / 28 (orthogonal trace grid), height 0..0.12 / 0.05 (trace relief), ' +
      'trace 0..1 / 0.7 (trace width/density), padScale 4..24 / 9 (bronze pad grid), ' +
      'riverBoost 0..1 / 0.95 (conduits following rivers), bioFloor 0..0.4 / 0.25 ' +
      '(teal night floor on vegetated cells), dayGlow 0..0.2 / 0.08 (day circuit shimmer), ' +
      'nightGain 0..3 / 1.0 (night circuit light), teal / bronze / leaf #hex (palette).',
    channels: 3, // $C0 trace, $C1 bronze pad, $C2 river-boosted conduit
    params: {
      traceScale: 28, height: 0.05, trace: 0.7, padScale: 9, riverBoost: 0.95,
      bioFloor: 0.25, dayGlow: 0.08, nightGain: 1.0,
      teal: '#30FFD0', bronze: '#B8863C', leaf: '#1E7A5E',
    },
    uniforms(spec, rng, p) {
      return {
        traceScale: lim(p.traceScale, 28, 10, 60),
        height: lim(p.height, 0.05, 0, 0.12),
        trace: lim(p.trace, 0.7, 0, 1),
        padScale: lim(p.padScale, 9, 4, 24),
        riverBoost: lim(p.riverBoost, 0.95, 0, 1),
        bioFloor: lim(p.bioFloor, 0.25, 0, 0.4),
        dayGlow: lim(p.dayGlow, 0.08, 0, 0.2),
        nightGain: lim(p.nightGain, 1.0, 0, 3),
        teal: hex(p.teal || '#30FFD0'),
        bronze: hex(p.bronze || '#B8863C'),
        leaf: hex(p.leaf || '#1E7A5E'),
      };
    },
    glsl: `
uniform float $traceScale, $height, $trace, $padScale, $riverBoost, $bioFloor, $dayGlow, $nightGain;
uniform vec3 $teal, $bronze, $leaf;
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float ft = 1.0 - smoothstep(0.25, 0.6, uFootprint * $traceScale);
  GridCell tr = cubeGrid(g.q, $traceScale);
  float sel = hash1(tr.id, $seed + 23u);
  float th = tr.size * (0.014 + 0.040 * $trace);
  float trace = lineCoverage(tr.edge, th, g.footprint) * step(0.35, sel) * ft;
  float fn = $traceScale * 2.2;
  float ff = 1.0 - smoothstep(0.25, 0.6, uFootprint * fn);
  GridCell fine = cubeGrid(g.q, fn);
  float fineTr = lineCoverage(fine.edge, fine.size * 0.022, g.footprint)
               * step(0.65, hash1(fine.id, $seed + 31u)) * ff;

  // Rivers and floodplains dominate the routing; traces visibly converge on waterways.
  float wet = g.stage == 1
    ? saturate(g.river.x * 2.5 + g.river.y * 1.2 + g.river.w * 0.8) : 0.0;
  float conduit = saturate(trace * 0.25 + fineTr * 0.2 + wet * $riverBoost * 2.0);

  GridCell pd = cubeGrid(g.p, $padScale);
  float padR = length(pd.f - 0.5) * pd.size;
  float pad = (1.0 - smoothstep(pd.size * 0.10, pd.size * 0.22, padR))
            * step(0.45, hash1(pd.id, $seed + 59u))
            * (1.0 - smoothstep(0.25, 0.6, uFootprint * $padScale));

  if (t.h >= 0.0 && t.water < 0.5) t.h += $height * (trace * 0.7 + fineTr * 0.3 + pad * 0.6 + conduit * 0.4);
  t.custom[$C0] = max(t.custom[$C0], saturate(trace + fineTr * 0.6));
  t.custom[$C1] = max(t.custom[$C1], pad);
  t.custom[$C2] = max(t.custom[$C2], conduit);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float trace = c.t.custom[$C0];
  float pad = c.t.custom[$C1];
  float conduit = c.t.custom[$C2];
  float wet = saturate(c.river.x * 2.5 + c.river.y * 1.2 + c.river.w * 0.8);

  // Bright bronze pads, dark teal circuit traces and teal-tinted river conduits.
  vec3 col = mix(s.albedo, $bronze * 1.5, pad * 0.98);
  col = mix(col, $leaf * 0.18, trace * 0.95);
  col = mix(col, $teal * 0.6, conduit * 0.5);
  s.albedo = mix(s.albedo, col, 0.85);
  s.metal = mix(s.metal, 1.0, saturate(pad + trace * 0.4 + conduit * 0.3));
  s.roughness = mix(s.roughness, 0.15, saturate(pad * 0.9 + conduit * 0.4));

  // Bio-emissive floor: a base level everywhere, stronger on vegetated cells.
  s.emissive += $teal * $bioFloor * (0.35 + 0.65 * saturate(s.mask));
  s.emissive += $teal * $dayGlow * (trace * 0.4 + conduit * 0.4);

  // Bright teal night circuits, strongest where they follow the rivers.
  float glow = saturate(conduit * 1.2 + trace * 0.25 + wet * 1.0);
  s.lights += $teal * min(glow * $nightGain, 0.75);
  GridCell tr = cubeGrid(c.p, $traceScale);
  s.lightPhase = mix(s.lightPhase, fract(hash1(tr.id, $seed + 23u) * 7.7), step(0.02, glow));
}
`,
  });

  // ----------------------------------------------------------------------------------- bioluminescent
  // Dim indigo crust lit by living colonies.  Surface-only (cheap): broad, band-limited regions
  // shape the glow into continuous structured bands, the bake context routes cyan to coasts / reefs,
  // magenta to river deltas and an accent of the coast, emerald to forest patches.  Ocean texels are
  // skipped so the look is a shoreline / wet-ground pattern, never a flat sea fill.
  T.feature('bioluminescent', {
    description:
      'Coastal / reef / delta / forest bioluminescence on a dim indigo world. Params (range / default): ' +
      'patchScale 4..18 / 8 (broad colony regions), accent 0..1 / 0.7 (magenta share of coastal glow), ' +
      'pattern 0..1 / 0.7 (fine band-limited structure breaking up flat fills), ' +
      'coast 0..1 / 0.95 (coastal and reef glow), delta 0..1 / 0.9 (river-delta glow), ' +
      'forest 0..1 / 0.6 (forest-patch glow), dayGlow 0..0.12 / 0.07 (clamped day+night emissive), ' +
      'nightGain 0..2 / 1.2 (night-only light gain), ' +
      'cyan / magenta / emerald #hex (glow palette).',
    params: {
      patchScale: 8, accent: 0.7, pattern: 0.7, coast: 0.95, delta: 0.9, forest: 0.6,
      dayGlow: 0.07, nightGain: 1.2,
      cyan: '#00F0E0', magenta: '#C048F0', emerald: '#30FF90',
    },
    uniforms(spec, rng, p) {
      // No rng here: uniforms() runs once per stage, so per-seed variety comes from $seed and
      // from the preset's rng-varied params; the values stay identical in every stage.
      return {
        patchScale: lim(p.patchScale, 8, 4, 18),
        accent: lim(p.accent, 0.7, 0, 1),
        pattern: lim(p.pattern, 0.7, 0, 1),
        coast: lim(p.coast, 0.95, 0, 1),
        delta: lim(p.delta, 0.9, 0, 1),
        forest: lim(p.forest, 0.6, 0, 1),
        dayGlow: lim(p.dayGlow, 0.07, 0, 0.12),
        nightGain: lim(p.nightGain, 1.2, 0, 2),
        cyan: hex(p.cyan || '#00F0E0'),
        magenta: hex(p.magenta || '#C048F0'),
        emerald: hex(p.emerald || '#30FF90'),
      };
    },
    glsl: `
uniform float $patchScale, $accent, $pattern, $coast, $delta, $forest, $dayGlow, $nightGain;
uniform vec3 $cyan, $magenta, $emerald;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;                       // sea floor stays indigo; glow lives along the shore
  // Broad, band-limited colonies set where colonies live.
  float fadeR = 1.0 - smoothstep(0.25, 0.6, uFootprint * $patchScale);
  float region = smoothstep(0.30, 0.52,
    fbm(c.p * $patchScale + vec3(3.1, 7.7, 1.3), 3, 0.55, $seed)) * fadeR;
  float patchFill = mix(0.6, 1.0, region);

  // Fine band-limited filaments break large flat fills into patterned coast / reef detail.
  float detailF = $patchScale * 3.2;
  float detailFade = 1.0 - smoothstep(0.25, 0.6, uFootprint * detailF);
  float detail = mix(1.0, 0.4 + 0.6 * smoothstep(0.36, 0.64,
    fbm(c.p * detailF + vec3(7.3, 2.9, 4.1), 2, 0.55, $seed + 67u)), detailFade * $pattern);

  // Habitats: coasts / reefs cyan, deltas magenta, forest colonies emerald.
  float shore = smoothstep(0.04, 0.45, c.coast) * $coast;
  float reef = saturate(c.t.reef) * $coast;
  float deltas = saturate(c.river.w * 1.3 + c.river.x * 0.7 + c.river.z * 0.6) * $delta;
  float forestF = 1.0 - smoothstep(0.25, 0.6, uFootprint * ($patchScale * 0.55));
  float forestPatch = smoothstep(0.36, 0.58,
    fbm(c.p * ($patchScale * 0.55) + vec3(9.2, 1.3, 5.7), 2, 0.5, $seed + 31u)) * forestF;
  float woods = saturate(s.mask) * $forest * forestPatch;

  // Boost magenta and emerald so they read clearly beside cyan instead of being washed out.
  float gC = saturate(shore + reef) * patchFill * 0.7;
  float gD = saturate(deltas) * patchFill * 1.6;
  float gF = saturate(woods) * patchFill * 1.8;
  float total = gC + gD + gF;
  float glow = saturate(total) * detail;
  vec3 tint = ($cyan * gC + $magenta * gD + $emerald * gF) / max(total, 1e-4);
  float accent = smoothstep(0.42, 0.62,
    fbm(c.p * ($patchScale * 0.7) + vec3(5.5, 2.1, 8.3), 2, 0.5, $seed + 47u));
  tint = mix(tint, $magenta, accent * $accent * saturate(gC * 2.0));

  // Day: dim indigo base, but the same masks leave subdued magenta / cyan / emerald traces.
  s.albedo = mix(s.albedo, tint * 0.04, glow * 0.18);
  s.emissive += tint * min($dayGlow * glow, 0.07);
  // Night: structured glow, clamped so cyan never clips to near-white.
  s.lights += tint * min(glow * $nightGain, 0.5);
  s.lightPhase = mix(s.lightPhase, fract(region * 5.3 + detail * 3.1 + c.coast * 2.7), step(0.02, glow));
}
`,
  });

  // -------------------------------------------------------------------------------------- hive-world
  // Wet crimson-purple living crust.  A single Voronoi network supplies both the branching veins
  // (cell borders) and clustered amber pustule domes (cell centres); the masks are stored in custom
  // channels so the surface stage never pays for a second Voronoi pass.  Ichor seas are left alone.
  T.feature('hive-world', {
    description:
      'Wet crimson-purple flesh, branching Voronoi veins and clustered amber pustules. Params (range / default): ' +
      'veinScale 6..26 / 12 (Voronoi network frequency), veinWidth 0.015..0.12 / 0.035 (thin vein width, cell units), ' +
      'branch 0..1 / 0.7 (vein fragmentation into organic branches), ' +
      'pustules 0.05..0.6 / 0.25 (fraction of cells with domes), domeRadius 0.15..0.55 / 0.42 (dome radius, cell units), ' +
      'height 0..0.16 / 0.10 (dome / vein relief), jitter 0..1 / 0.95 (network irregularity), ' +
      'wet 0..1 / 0.8 (wet gloss), dayGlow 0..0.12 / 0.02 (clamped day+night emissive), ' +
      'nightGain 0..2 / 1.3 (night-only dome light), ' +
      'crust / crustDark / veinColor / amber / amberHi #hex (palette).',
    channels: 4, // $C0 veins, $C1 dome mask, $C2 pustule id, $C3 dome radius
    params: {
      veinScale: 12, veinWidth: 0.035, branch: 0.7, pustules: 0.25, domeRadius: 0.42, height: 0.10,
      jitter: 0.95, wet: 0.8, dayGlow: 0.02, nightGain: 1.3,
      crust: '#7A1832', crustDark: '#4A1648', veinColor: '#8A2A42',
      amber: '#FFB030', amberHi: '#FFD878',
    },
    uniforms(spec, rng, p) {
      return {
        veinScale: lim(p.veinScale, 12, 6, 26),
        veinWidth: lim(p.veinWidth, 0.035, 0.015, 0.12),
        branch: lim(p.branch, 0.7, 0, 1),
        pustules: lim(p.pustules, 0.25, 0.05, 0.6),
        domeRadius: lim(p.domeRadius, 0.42, 0.15, 0.55),
        height: lim(p.height, 0.10, 0, 0.16),
        jitter: lim(p.jitter, 0.95, 0, 1),
        wet: lim(p.wet, 0.8, 0, 1),
        dayGlow: lim(p.dayGlow, 0.02, 0, 0.12),
        nightGain: lim(p.nightGain, 1.3, 0, 2),
        crust: hex(p.crust || '#7A1832'),
        crustDark: hex(p.crustDark || '#4A1648'),
        veinColor: hex(p.veinColor || '#8A2A42'),
        amber: hex(p.amber || '#FFB030'),
        amberHi: hex(p.amberHi || '#FFD878'),
      };
    },
    glsl: `
uniform float $veinScale, $veinWidth, $branch, $pustules, $domeRadius, $height, $jitter, $wet, $dayGlow, $nightGain;
uniform vec3 $crust, $crustDark, $veinColor, $amber, $amberHi;
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float f = $veinScale;
  float fade = 1.0 - smoothstep(0.25, 0.6, uFootprint * f);
  float land = (t.h >= 0.0 && t.water < 0.5) ? smoothstep(-0.02, 0.03, g.crust) : 0.0;
  // Warped, high-jitter cells give wavy branching edges instead of dry polygons.
  Voro v = voronoiSphere(g.q, f, $seed, $jitter);
  float branch = mix(1.0, 0.2 + 0.8 * smoothstep(0.34, 0.60,
    fbm(g.q * (f * 0.55) + vec3(4.3, 1.9, 6.7), 2, 0.5, $seed + 13u)), $branch);
  float vein = lineCoverage(v.border, $veinWidth / f, g.footprint) * fade * land * branch;
  // Pustules are confined to tight, seeded clusters on the living crust.
  float cluster = smoothstep(0.50, 0.68, fbm(g.q * 2.1 + vec3(1.7, 5.3, 2.9), 2, 0.55, $seed + 29u));
  float host = step(1.0 - $pustules, v.id) * cluster * land;
  float dR = $domeRadius / f;
  float rr = saturate(v.f1 / dR);
  float dome = (1.0 - smoothstep(0.72, 1.0, rr)) * host;

  if (t.h >= 0.0 && t.water < 0.5) t.h += $height * land * (dome * (0.6 + 0.5 * v.id2) + vein * 0.15);
  t.custom[$C0] = max(t.custom[$C0], vein);
  t.custom[$C1] = max(t.custom[$C1], dome);
  t.custom[$C2] = max(t.custom[$C2], v.id * host);
  t.custom[$C3] = max(t.custom[$C3], rr * host);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;                       // ichor seas stay dark
  float vein = c.t.custom[$C0];
  float dome = c.t.custom[$C1];
  float id = c.t.custom[$C2];
  float rr = c.t.custom[$C3];

  // Wet crimson-purple flesh with thin, dim branching veins.
  vec3 flesh = mix($crustDark, $crust, saturate(0.4 + 0.6 * fract(id * 3.7)));
  flesh = mix(flesh, $veinColor, vein * 0.45);
  // Hemispherical pustule caps: bright amber centre, dark rim, varied per dome.
  float bulge = sqrt(max(0.0, 1.0 - rr * rr));
  vec3 pustule = mix($amber * 0.5, $amberHi * 1.1, pow(bulge, 1.5));
  pustule = mix($crustDark * 0.4, pustule, 1.0 - smoothstep(0.78, 1.0, rr));
  s.albedo = mix(s.albedo, flesh, 0.95);
  s.albedo = mix(s.albedo, pustule, dome * 0.96);
  s.roughness = mix(s.roughness, mix(0.62, 0.24, $wet), 0.85);
  s.roughness = mix(s.roughness, 0.12, dome * 0.9);
  s.ice *= 0.05;

  // Day: caps glow faintly; veins never emit, so no orange web appears at night.
  s.emissive += $amber * min($dayGlow * dome * dome, 0.05);
  // Night: only pustule centres emit, with varying intensity; veins and seas stay dark.
  float lights = saturate(dome * (0.4 + 0.6 * fract(id * 9.1)) * (0.35 + 0.65 * bulge));
  s.lights += $amber * min(lights * $nightGain, 0.6);
  s.lightPhase = mix(s.lightPhase, fract(id * 9.1), step(0.02, lights));
}
`,
  });

  // ----------------------------------------------------------------------------------------- fungal
  // Fungal carpets grown as branching mycelium.  A domain-warped fbm field supplies the filaments
  // (two nearby contours split and merge like hyphae) and a separate soft field places the colonies.
  // No Voronoi cell-centre distance / concentric decals and no hard polygon id threshold remain.
  // Pigments are restrained wine / umber / ochre with bone spore dust, never saturated game pink.
  T.feature('fungal', {
    description:
      'Branching mycelium carpets with soft irregular edges and bone spore dust. Params (range / default): ' +
      'ringScale 3..10 / 5 (colony frequency), rings 2..9 / 5 (branch density), ' +
      'jitter 0..1 / 0.6 (domain-warp irregularity), colonies 0.2..1 / 0.7 (colony coverage), ' +
      'height 0..0.14 / 0.07 (filament relief), coverage 0..1 / 0.85 (carpet colour strength), ' +
      'spores 0..1 / 0.85 (soft spore field amount), sporeScale 30..120 / 70 (spore speckle frequency), ' +
      'dayGlow 0..0.03 / 0.008 (faint day+night emissive), nightGain 0..0.3 / 0.1 (faint night light), ' +
      'plum / magenta / ochre / sporeColor / ringColor / pink #hex (palette).',
    channels: 3, // $C0 mycelium filaments, $C1 colony variation, $C2 soft colony host
    params: {
      ringScale: 5, rings: 5, jitter: 0.6, colonies: 0.7, height: 0.07, coverage: 0.85,
      spores: 0.85, sporeScale: 70, dayGlow: 0.008, nightGain: 0.1,
      plum: '#5A3446', magenta: '#8A4A5E', ochre: '#B08A48',
      sporeColor: '#D8C8AC', ringColor: '#7A4A5A', pink: '#C87A96',
    },
    uniforms(spec, rng, p) {
      return {
        ringScale: lim(p.ringScale, 5, 3, 10),
        rings: lim(p.rings, 5, 2, 9),
        jitter: lim(p.jitter, 0.6, 0, 1),
        colonies: lim(p.colonies, 0.7, 0.2, 1),
        height: lim(p.height, 0.07, 0, 0.14),
        coverage: lim(p.coverage, 0.85, 0, 1),
        spores: lim(p.spores, 0.85, 0, 1),
        sporeScale: lim(p.sporeScale, 70, 30, 120),
        dayGlow: lim(p.dayGlow, 0.008, 0, 0.03),
        nightGain: lim(p.nightGain, 0.1, 0, 0.3),
        plum: hex(p.plum || '#5A3446'),
        magenta: hex(p.magenta || '#8A4A5E'),
        ochre: hex(p.ochre || '#B08A48'),
        sporeColor: hex(p.sporeColor || '#D8C8AC'),
        ringColor: hex(p.ringColor || '#7A4A5A'),
        pink: hex(p.pink || '#C87A96'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $ringScale, $rings, $jitter, $colonies, $height, $coverage, $spores, $sporeScale, $dayGlow, $nightGain;
uniform vec3 $plum, $magenta, $ochre, $sporeColor, $ringColor, $pink, $offset;
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float f = $ringScale;
  float filF = f * (1.0 + 0.35 * $rings);
  float fade = 1.0 - smoothstep(0.25, 0.6, uFootprint * filF);
  if (fade <= 0.0) return;
  // Two domain-warp fields bend the network; both are keyed by $seed and the seeded offset.
  float w1 = fbm(g.p * f * 0.65 + $offset * 2.0, 2, 0.5, $seed + 13u);
  float w2 = fbm(g.p * f * 0.65 + $offset * 3.0 + vec3(4.1, 2.7, 8.3), 2, 0.5, $seed + 19u);
  vec3 q = g.p * f + (w1 - 0.5) * $jitter * 1.4 * vec3(1.0, 0.6, -0.8)
                   + (w2 - 0.5) * $jitter * 0.9 * vec3(-0.4, 1.0, 0.7);
  float net = fbm(q, 3, 0.55, $seed + 29u);
  // Nearby contours split and merge into hyphae with soft (never stamped) edges.
  float core = 1.0 - smoothstep(0.02, 0.11, abs(net - 0.50));
  float branch = 1.0 - smoothstep(0.015, 0.075, abs(net - 0.60));
  float fil = saturate(core + 0.65 * branch) * fade;
  // Colony ground is a soft field, not a hard Voronoi polygon block.
  float host = smoothstep(0.42 - 0.18 * $colonies, 0.62 - 0.12 * $colonies,
    fbm(g.p * f * 0.55 + $offset, 2, 0.5, $seed + 41u));
  float mycel = fil * host;

  if (t.h >= 0.0 && t.water < 0.5) t.h += $height * (mycel * 0.85 + host * 0.18);
  t.custom[$C0] = max(t.custom[$C0], mycel);
  t.custom[$C1] = max(t.custom[$C1], host * (0.35 + 0.65 * fract(net * 7.3)));
  t.custom[$C2] = max(t.custom[$C2], host);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float fil = c.t.custom[$C0];
  float idc = c.t.custom[$C1];
  float host = c.t.custom[$C2];

  // Restrained fungal pigments: wine, umber and ochre, varied per colony and by a low field.
  float carpetN = fbm(c.p * ($ringScale * 0.6) + $offset, 2, 0.5, $seed + 43u);
  vec3 carpet = mix($plum, $magenta, smoothstep(0.32, 0.68, carpetN + 0.25 * idc));
  carpet = mix(carpet, $ochre, smoothstep(0.60, 0.84, carpetN + 0.12 * idc));
  s.albedo = mix(s.albedo, carpet, saturate(host * $coverage * 0.92));
  // Filament ridges are lighter than the carpet but taper softly instead of reading as rings.
  vec3 mat = mix($ringColor, $sporeColor, smoothstep(0.55, 0.85, idc));
  s.albedo = mix(s.albedo, mat, fil * 0.6);
  s.roughness = mix(s.roughness, 0.78, host * 0.65);
  s.roughness = mix(s.roughness, 0.55, fil * 0.4);
  s.ice *= 1.0 - host * 0.8;

  // Sparse soft spore dust: no hard flat pink/white polygon blocks.
  float fieldF = $sporeScale * 0.12;
  float fieldFade = 1.0 - smoothstep(0.25, 0.6, uFootprint * fieldF);
  float field = smoothstep(0.48, 0.68,
    fbm(c.p * fieldF + $offset * 2.0, 2, 0.5, $seed + 59u)) * fieldFade;
  float speckFade = 1.0 - smoothstep(0.25, 0.6, uFootprint * $sporeScale);
  float speck = smoothstep(0.52, 0.72,
    fbm(c.p * $sporeScale + $offset, 2, 0.55, $seed + 83u)) * speckFade;
  float spore = saturate(field * (0.2 + 0.6 * speck)) * $spores * host;
  s.albedo = mix(s.albedo, $sporeColor, spore * 0.45);

  // Faint, localized radiance by day and night, strongest on the mycelium tips.
  s.emissive += $pink * min($dayGlow * (0.15 * fil + 0.45 * spore) * host, 0.01);
  float lights = saturate((fil * 0.2 + spore * 0.3 + 0.02 * host) * $nightGain);
  s.lights += $pink * min(lights, 0.045);
  s.lightPhase = mix(s.lightPhase, fract(idc * 5.7 + carpetN * 2.3), step(0.02, lights));
}
`,
  });

  // ---------------------------------------------------------------------------------------- relic-world
  // Precursor complexes half reclaimed by growth: former ring-and-spoke sites are now warped and
  // partially eroded into broken arcs, fractured walls and cracks, so the same
  // gear / glyph stamp never repeats.  A low-frequency overgrowth field decides which remains
  // stand proud and which are almost buried, so the day side is as articulated as the night side.
  // Crack-light radiates softly by day (emissive) and blazes at night (lights); the bronze / crust
  // contrast is the orbital identity, with the crust and sea palettes chosen per seed.
  T.feature('relic-world', {
    description:
      'Eroded precursor remains: broken walls, fractured arcs and cracks under seed-chosen overgrowth. ' +
      'Params (range / default): ' +
      'siteScale 3..10 / 5 (sites per cube edge), density 0.2..1 / 0.8 (placement density of built sites), ' +
      'inland 0..1 / 0.7 (bias sites to continental interiors instead of coasts/limbs), ' +
      'jitter 0..1 / 0.55 (per-seed offset of each site centre), ' +
      'ringRadius 0.15..0.46 / 0.32 (ring radius, cell units), radiusVariation 0..1 / 0.6 ' +
      '(per-site radius spread, gives vast rings and small plazas), ringWidth 0.006..0.06 / 0.024 (ring width), ' +
      'spokes 3..16 / 8 (radial spokes per site), spokeWidth 0.004..0.04 / 0.014 (spoke width), ' +
      'plazaRadius 0.03..0.2 / 0.1 (central plaza radius), height 0..0.2 / 0.09 (structure relief), ' +
      'growth 0..1 / 0.55 (teal overgrowth amount), glyphs 0..1 / 0.85 (glyph line strength), ' +
      'glyphBright 0..2 / 1.2 (always-on glyph emissive brightness, day and night), ' +
      'glyphVisibility 0..2 / 1.5 (day-side visibility / density of the gold glyph lines), ' +
      'overgrowthMix 0..1 / 0.7 (how much fbm overgrowth partially buries each structure), ' +
      'dayGlow 0..0.1 / 0.03 (clamped emissive on the bronze structure), nightGain 0..2 / 1.1 (night glyph light), ' +
      'bronze / bronzeDark / gold / teal / growthDark #hex (palette).',
    channels: 4, // $C0 exposed structure, $C1 glyph, $C2 overgrowth, $C3 plaza
    params: {
      siteScale: 5, density: 0.8, inland: 0.7, jitter: 0.55,
      ringRadius: 0.32, radiusVariation: 0.6, ringWidth: 0.024,
      spokes: 8, spokeWidth: 0.014, plazaRadius: 0.1, height: 0.09,
      growth: 0.55, glyphs: 0.85, glyphBright: 1.2, glyphVisibility: 1.5,
      overgrowthMix: 0.7, dayGlow: 0.03, nightGain: 1.1,
      bronze: '#C09A3C', bronzeDark: '#6A4A20', gold: '#FFC85A',
      teal: '#1F7A66', growthDark: '#0E4E5E',
    },
    uniforms(spec, rng, p) {
      return {
        siteScale: lim(p.siteScale, 5, 3, 10),
        density: lim(p.density, 0.8, 0.2, 1),
        inland: lim(p.inland, 0.7, 0, 1),
        jitter: lim(p.jitter, 0.55, 0, 1),
        ringRadius: lim(p.ringRadius, 0.32, 0.15, 0.46),
        radiusVariation: lim(p.radiusVariation, 0.6, 0, 1),
        ringWidth: lim(p.ringWidth, 0.024, 0.006, 0.06),
        spokes: lim(p.spokes, 8, 3, 16),
        spokeWidth: lim(p.spokeWidth, 0.014, 0.004, 0.04),
        plazaRadius: lim(p.plazaRadius, 0.1, 0.03, 0.2),
        height: lim(p.height, 0.09, 0, 0.2),
        growth: lim(p.growth, 0.55, 0, 1),
        glyphs: lim(p.glyphs, 0.85, 0, 1),
        glyphBright: lim(p.glyphBright, 1.2, 0, 2),
        glyphVisibility: lim(p.glyphVisibility, 1.5, 0, 2),
        overgrowthMix: lim(p.overgrowthMix, 0.7, 0, 1),
        dayGlow: lim(p.dayGlow, 0.03, 0, 0.1),
        nightGain: lim(p.nightGain, 1.1, 0, 2),
        bronze: hex(p.bronze || '#C09A3C'),
        bronzeDark: hex(p.bronzeDark || '#6A4A20'),
        gold: hex(p.gold || '#FFC85A'),
        teal: hex(p.teal || '#1F7A66'),
        growthDark: hex(p.growthDark || '#0E4E5E'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $siteScale, $density, $inland, $jitter, $ringRadius, $radiusVariation, $ringWidth, $spokes, $spokeWidth, $plazaRadius, $height, $growth, $glyphs, $glyphBright, $glyphVisibility, $overgrowthMix, $dayGlow, $nightGain;
uniform vec3 $bronze, $bronzeDark, $gold, $teal, $growthDark, $offset;
// Low-frequency teal reclaim field, shared so elevation and surface agree on what is buried.
float $overgrowth(vec3 p) {
  float n = fbm(p * 2.4 + $offset * 3.0, 2, 0.55, $seed + 11u);
  return smoothstep(0.44 - 0.26 * $growth, 0.62 - 0.20 * $growth, n);
}
// Fine, seeded encroachment at site scale: growth creeps over individual rings and plazas
// instead of ending in one smooth continental coastline.
float $encroach(vec3 p) {
  return smoothstep(0.42, 0.62, fbm(p * ($siteScale * 1.6) + $offset * 2.0, 2, 0.55, $seed + 71u));
}
// Geometry of one eroded precursor site.  Structures are warped, incomplete arcs and fractured
// walls rather than complete rings / spokes / glyph ticks, so no stamped gear pattern repeats.
// crust = signed distance to the continental margin: interiors host more sites than coasts.
void $site(vec3 p, float fp, float crust, out float ruin, out float glyph, out float crack, out float plaza) {
  GridCell s = cubeGrid(p, $siteScale);
  float sel = hash1(s.id, $seed + 23u);
  float interior = mix(1.0, smoothstep(0.0, 0.12, crust), $inland);
  float live = step(1.0 - $density * interior, sel);
  // Per-seed jitter offsets each centre; the warp bends every structure away from a circle.
  vec2 j = vec2(hash1(s.id, $seed + 101u), hash1(s.id, $seed + 103u)) - 0.5;
  vec2 d = s.f - 0.5 + j * $jitter * 0.16;
  float rot = hash1(s.id, $seed + 29u) * 6.2831853;
  vec2 r = vec2(d.x * cos(rot) - d.y * sin(rot), d.x * sin(rot) + d.y * cos(rot));
  float warp = fbm(vec3(r * 2.4, 0.0) + $offset * 2.0 + float(s.id.x) * 0.13, 2, 0.55, $seed + 37u);
  float rr = length(r) * s.size * (0.88 + 0.24 * warp);
  // Erosion removes sections of every wall; the surviving arcs taper out at their ends.
  float broken = smoothstep(0.24, 0.52, warp + 0.25 * hash1(s.id + ivec3(3, 0, 0), $seed + 39u));
  float radVar = 1.0 + (hash1(s.id, $seed + 107u) - 0.5) * $radiusVariation;
  float R = min($ringRadius * s.size * radVar, s.size * 0.44);
  float w = $ringWidth * s.size * max(0.6, radVar);
  float wall = lineCoverage(abs(rr - R), w, fp) * broken;

  float n = max(2.0, floor($spokes * (0.4 + 0.7 * sel)));
  float sect = 6.2831853 / n;
  float aa = abs(mod(atan(r.y, r.x) + sect * 0.5, sect) - sect * 0.5);
  float bandMask = (1.0 - smoothstep(R * 0.82, R * 1.10, rr))
                 * smoothstep($plazaRadius * s.size * 0.6, $plazaRadius * s.size * 1.2, rr);
  float spoke = lineCoverage(aa * rr, $spokeWidth * s.size, fp) * bandMask * broken
              * step(0.45, hash1(s.id + ivec3(5, 0, 0), $seed + 41u));

  plaza = (1.0 - smoothstep($plazaRadius * s.size * 0.6, $plazaRadius * s.size * 1.2, rr))
        * broken * 0.6;
  ruin = saturate(wall * 1.25 + spoke * 0.85 + plaza * 0.6) * live;
  // Cracks replace the glyph annuli: thin warped contours crossing the ruins and their ground.
  float nf = fbm(vec3(r * 3.2, 0.0) + $offset * 3.0 + float(s.id.z) * 0.11, 2, 0.5, $seed + 47u);
  crack = (1.0 - smoothstep(0.02, 0.075, abs(nf - 0.48))) * broken * live;
  glyph = crack;
}
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float fade = 1.0 - smoothstep(0.25, 0.6, uFootprint * $siteScale * 1.8);
  if (fade <= 0.0) return;
  float ruin, glyph, crack, plaza;
  $site(g.p, g.footprint, g.crust, ruin, glyph, crack, plaza);
  float over = saturate($overgrowth(g.q) * 0.75 + $encroach(g.p) * 0.55);
  float land = step(0.0, t.h) * (1.0 - step(0.5, t.water));
  float exposed = (1.0 - $overgrowthMix * over) * land;
  float built = saturate(ruin * 1.35) * exposed;
  if (t.h >= 0.0 && t.water < 0.5) t.h += $height * fade * built * (1.1 + 0.5 * plaza);
  t.custom[$C0] = max(t.custom[$C0], built * fade);
  t.custom[$C1] = max(t.custom[$C1], glyph * $glyphs * exposed * fade * 0.7);
  t.custom[$C2] = max(t.custom[$C2], over * $growth);
  t.custom[$C3] = max(t.custom[$C3], saturate(crack * exposed) * fade);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float built = c.t.custom[$C0];
  float glyph = c.t.custom[$C1];
  float over = c.t.custom[$C2];
  float crack = c.t.custom[$C3];
  // Dark crust (growth over dark bronze) with eroded metal remnants on top.  A soft shadow band
  // at each broken edge gives relief; cracks darken the ground instead of repeating as glyphs.
  vec3 growth = mix($teal, $growthDark, saturate(fbm(c.p * 3.1 + $offset, 2, 0.5, $seed + 17u))) * 0.7;
  // Crust varies across the world: exposed bedrock, dusty plains and growth patches.
  float crustN = fbm(c.p * 4.6 + $offset * 2.0, 2, 0.5, $seed + 23u);
  vec3 crust = mix($bronzeDark * 0.55, $bronze * 0.8, smoothstep(0.38, 0.68, crustN));
  vec3 host = mix(crust, growth, saturate(over * 0.85));
  float shadow = smoothstep(0.03, 0.22, built) * (1.0 - smoothstep(0.35, 0.8, built));
  host *= 1.0 - 0.3 * shadow;
  host = mix(host, $bronzeDark * 0.5, crack * 0.5);
  vec3 goldStruct = mix($bronze, $gold, saturate(0.5 + 0.35 * built)) * 1.15;
  s.albedo = mix(s.albedo, host, 0.95);
  s.albedo = mix(s.albedo, goldStruct, saturate(built * 1.2));
  s.roughness = mix(s.roughness, 0.26, built * 0.9);
  s.metal = mix(s.metal, 0.65 + 0.3 * built, built * 0.9);
  s.ice *= 1.0 - built * 0.9;
  s.mask *= 1.0 - built * 0.8;
  // Always-on gold glyph radiance so the glyphs survive daylight, scaled by the
  // visibility/density control; nightGain adds the dedicated night-only lamp light.
  s.emissive += $gold * min($dayGlow * built * 0.3
                          + $dayGlow * glyph * 2.6 * $glyphBright * $glyphVisibility, 0.16);
  s.lights += $gold * min(glyph * $nightGain * (0.7 + 0.3 * $glyphVisibility), 0.6);
  GridCell sc = cubeGrid(c.p, $siteScale);
  s.lightPhase = mix(s.lightPhase, fract(hash1(sc.id, $seed + 23u) * 7.3), step(0.02, glyph));
}
`,
  });

  // ------------------------------------------------------------------------------------------ tomb-world
  // Dead city districts: nested cube grids give collapsed street plans and rubble blocks, broken by
  // decay noise and crater ejecta.  Cracks get a raised ejecta rim so impacts read as craters rather
  // than flat blobs; the glow hue and coverage are seed-chosen fallout colours, and the ash-olive
  // fabric keeps a lit floor so no seed renders as a flat dark disk.
  T.feature('tomb-world', {
    description:
      'Ash-olive dead cities with broken street grids, rubble and rimmed crater-cut districts; seed-tinted fallout glow by night. ' +
      'Params (range / default): ' +
      'districtScale 4..16 / 9 (district sectors), blockScale 14..48 / 26 (city blocks), ' +
      'broken 0..1 / 0.72 (district / street collapse), gridBreak 0..1 / 0.78 (domain warp and ' +
      'missing street segments that stop the lattice reading as a wireframe), ' +
      'height 0..0.14 / 0.06 (ruin relief), ' +
      'crackScale 6..30 / 16 (crack network frequency), crackWidth 0..1 / 0.35 (crack width), ' +
      'crackDensity 0..1 / 0.75 (fraction of area with cracks), rubble 0..1 / 0.55 (rubble heaps), ' +
      'craterDensity 0..1 / 0.6 (how hard impacts cut and shadow districts), ' +
      'ruinContrast 0..2 / 1.4 (day-side brightness and tonal separation of ash-olive ruins), ' +
      'glowCover 0..1 / 0.85 (fraction of districts whose cracks/ruin grids emit at night), ' +
      'glowIntensity 0..2 / 1.3 (night crack-glow intensity), ' +
      'dayGlow 0..0.06 / 0.012 (clamped day+night emissive), nightGain 0..2 / 1.2 (night crack light), ' +
      'ash / ashDark / rubbleColor / crack / stain #hex (palette).',
    channels: 4, // $C0 blocks+rubble, $C1 glow cracks, $C2 broken streets, $C3 rubble heaps
    params: {
      districtScale: 9, blockScale: 26, broken: 0.72, gridBreak: 0.78, height: 0.06,
      crackScale: 16, crackWidth: 0.35, crackDensity: 0.75,
      rubble: 0.55, craterDensity: 0.6, ruinContrast: 1.4,
      glowCover: 0.85, glowIntensity: 1.3,
      dayGlow: 0.012, nightGain: 1.2,
      ash: '#6F6A48', ashDark: '#3E3A30', rubbleColor: '#8A8460',
      crack: '#8CFF3A', stain: '#4A5030',
    },
    uniforms(spec, rng, p) {
      return {
        districtScale: lim(p.districtScale, 9, 4, 16),
        blockScale: lim(p.blockScale, 26, 14, 48),
        broken: lim(p.broken, 0.72, 0, 1),
        gridBreak: lim(p.gridBreak, 0.78, 0, 1),
        height: lim(p.height, 0.06, 0, 0.14),
        crackScale: lim(p.crackScale, 16, 6, 30),
        crackWidth: lim(p.crackWidth, 0.35, 0, 1),
        crackDensity: lim(p.crackDensity, 0.75, 0, 1),
        rubble: lim(p.rubble, 0.55, 0, 1),
        craterDensity: lim(p.craterDensity, 0.6, 0, 1),
        ruinContrast: lim(p.ruinContrast, 1.4, 0, 2),
        glowCover: lim(p.glowCover, 0.85, 0, 1),
        glowIntensity: lim(p.glowIntensity, 1.3, 0, 2),
        dayGlow: lim(p.dayGlow, 0.012, 0, 0.06),
        nightGain: lim(p.nightGain, 1.2, 0, 2),
        ash: hex(p.ash || '#6F6A48'),
        ashDark: hex(p.ashDark || '#3E3A30'),
        rubbleColor: hex(p.rubbleColor || '#8A8460'),
        crack: hex(p.crack || '#8CFF3A'),
        stain: hex(p.stain || '#4A5030'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $districtScale, $blockScale, $broken, $gridBreak, $height, $crackScale, $crackWidth, $crackDensity, $rubble, $craterDensity, $ruinContrast, $glowCover, $glowIntensity, $dayGlow, $nightGain;
uniform vec3 $ash, $ashDark, $rubbleColor, $crack, $stain, $offset;
// Large-scale decay: ruined districts concentrate the glow and break the street grid.
float $decay(vec3 p) {
  return fbm(p * 2.3 + $offset * 2.0, 2, 0.55, $seed + 13u);
}
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float fade = 1.0 - smoothstep(0.25, 0.6, uFootprint * $blockScale);
  float fine = 1.0 - smoothstep(0.25, 0.6, uFootprint * $crackScale);
  float land = step(0.0, t.h) * (1.0 - step(0.5, t.water));
  float decay = $decay(g.q);
  // Domain-warp the city grid so streets meander instead of forming a perfect lattice.
  vec3 wp = normalize(g.q + (decay - 0.5) * $gridBreak * 0.18 * vec3(0.85, -0.4, 0.6));
  float craterCut = saturate(t.ejecta * 1.5);
  float craterBreak = 1.0 - $craterDensity * craterCut;   // impacts cut through districts
  // A raised ring at mid ejecta gives craters a real rim instead of a flat dark blob.
  float craterRim = smoothstep(0.10, 0.40, craterCut) * (1.0 - smoothstep(0.52, 0.82, craterCut));
  GridCell d = cubeGrid(wp, $districtScale);
  float dSel = hash1(d.id, $seed + 19u);
  float survive = smoothstep(0.48 - 0.45 * $broken, 0.62 - 0.28 * $broken, dSel);
  GridCell b = cubeGrid(wp, $blockScale);
  float bSel = hash1(b.id, $seed + 31u);
  float block = smoothstep(0.3 - 0.28 * $broken, 0.6 - 0.2 * $broken, bSel) * survive * craterBreak;
  float street = lineCoverage(b.edge, b.size * (0.05 + 0.12 * $broken), g.footprint) * fade;
  float trench = lineCoverage(b.edge, b.size * 0.028, g.footprint) * fade;
  // Missing street segments and decay decide which edges survive as ruin walls.
  float gap = step(0.42 * $gridBreak, hash1(b.id + ivec3(9, 0, 0), $seed + 71u));
  float brokenStreet = street * smoothstep(0.34, 0.66, decay + bSel * 0.32) * gap * craterBreak;
  float rr = length(b.f - 0.5) * b.size;
  float heap = (1.0 - smoothstep(b.size * 0.08, b.size * 0.26, rr))
              * step(1.0 - $rubble, bSel) * block;
  // Organic contour cracks, faded below two texels so they never alias at a distance.
  float nf = fbm(g.q * ($crackScale * 0.38) + $offset * 3.0, 2, 0.5, $seed + 47u);
  float w = max(0.012 + 0.055 * $crackWidth, uFootprint * $crackScale * 0.4);
  float contour = 1.0 - smoothstep(w, w * 2.0, abs(nf - 0.5));
  float contour2 = 1.0 - smoothstep(w, w * 2.0, abs(nf - 0.28));
  float crackGate = smoothstep(0.52 - 0.45 * $crackDensity, 0.68 - 0.3 * $crackDensity, decay);
  float cracks = saturate(contour + contour2 * 0.7) * fine * crackGate;
  // The warped, gapped city grid adds broken corridors to the crack network; craters cut both.
  float gridGlow = trench * gap * smoothstep(0.3, 0.6, decay + bSel * 0.3) * craterBreak;
  float glowGate = smoothstep(1.0 - $glowCover - 0.12, 1.0 - $glowCover + 0.12,
                              hash1(d.id, $seed + 91u) + decay * 0.18);
  float glow = saturate(cracks + gridGlow * 0.55 + craterRim * 0.15) * glowGate * craterBreak;
  if (t.h >= 0.0 && t.water < 0.5) {
    t.h += $height * land * (block * 0.75 + heap * 0.65 - trench * 1.1
                             - brokenStreet * 0.35 - craterCut * 0.3 * $craterDensity
                             + craterRim * 1.2 * $craterDensity);
  }
  t.custom[$C0] = max(t.custom[$C0], saturate(block + heap * 0.4) * land);
  t.custom[$C1] = max(t.custom[$C1], glow * land);
  t.custom[$C2] = max(t.custom[$C2], brokenStreet * land);
  t.custom[$C3] = max(t.custom[$C3], heap * land);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float block = c.t.custom[$C0];
  float glow = c.t.custom[$C1];
  float street = c.t.custom[$C2];
  float heap = c.t.custom[$C3];
  float ashN = fbm(c.p * 2.4 + $offset, 2, 0.5, $seed + 13u);
  float mottle = fbm(c.p * 5.2 + $offset * 2.0, 2, 0.55, $seed + 59u);
  float contrast = 0.78 + 0.42 * $ruinContrast;
  vec3 ashBase = mix($ashDark * 1.7, $ash * 2.0, saturate(0.35 + 0.65 * block + 0.25 * heap));
  // Keep a lit ash floor even on the darkest seed: no flat black disk.
  ashBase *= (0.98 + 0.24 * mottle) * contrast;
  ashBase = max(ashBase, vec3(0.035));
  ashBase = mix(ashBase, $rubbleColor * 1.15, smoothstep(0.5, 0.72, ashN) * 0.35);
  s.albedo = mix(s.albedo, ashBase, 0.96);
  s.albedo = mix(s.albedo, $rubbleColor * 1.25, heap * 0.8);
  s.albedo = mix(s.albedo, $ashDark * 0.6, street * 0.85);
  // Craters cut through the districts: dark floors bounded by a bright, raised ejecta rim.
  float crater = saturate(c.t.ejecta);
  s.albedo = mix(s.albedo, $ashDark * 0.5, crater * $craterDensity * 0.85);
  float rim = smoothstep(0.10, 0.40, crater) * (1.0 - smoothstep(0.52, 0.82, crater));
  s.albedo = mix(s.albedo, $rubbleColor * 1.4, rim * 0.85 * $craterDensity);
  s.albedo = mix(s.albedo, $rubbleColor * 1.0, // faint second ejecta band
                 4.0 * crater * (1.0 - crater) * $craterDensity * 0.7);
  s.albedo = mix(s.albedo, $crack * 0.1, glow * 0.22);
  s.roughness = mix(s.roughness, 0.84, 0.85);
  s.ice *= 0.2;
  s.emissive += $crack * min($dayGlow * glow * $glowIntensity, 0.03);
  s.lights += $crack * min(glow * $nightGain * $glowIntensity, 0.48);
  GridCell b = cubeGrid(c.p, $blockScale);
  s.lightPhase = mix(s.lightPhase, fract(hash1(b.id, $seed + 31u) * 11.3), step(0.02, glow));
}
`,
  });

  // ----------------------------------------------------------------------------------------- geothermal
  // Frosted slate split by vent valleys hugging tectonic rifts.  Vent lines are warped contours;
  // hot springs are a warp-clustered grid with per-vent radii and soft edges, so spacing, size and
  // placement all vary per seed instead of reading as equal teal polka dots.  Mineral chemistry
  // (rust / ochre / sulphur / basalt) tints each vent on top of the emerald-turquoise base.
  T.feature('geothermal', {
    description:
      'Slate frost with rift valleys, varied hot springs and steam vents, tinted by vent minerals. ' +
      'Params (range / default): ' +
      'ventScale 4..28 / 12 (vent line frequency), ventWidth 0.005..0.15 / 0.045 (vent line width), ' +
      'ventDensity 0..1 / 0.6 (fraction of contour lines that emit), ' +
      'valley 0..1 / 0.7 (width of vent valleys), riftBoost 0..1 / 0.9 (rift control on vents), ' +
      'springScale 4..18 / 9 (hot-spring grid), springs 0..1 / 0.6 (fraction of cells with springs), ' +
      'springRadius 0.12..0.48 / 0.32 (mean spring radius, cell units), bands 2..9 / 5 (concentric outlines), ' +
      'steam 0..1 / 0.7 (steam-white vent cores), height 0..0.16 / 0.075 (vent relief), ' +
      'lineEmission 0..1 / 1 (share of emission on vent lines / ring outlines rather than flat fills), ' +
      'riftEmission 0..1 / 1 (extra rift-corridor emission gate; 0 removes all vent emission), ' +
      'lineWidth 0.01..0.1 / 0.035 (ring-outline half width, cell units), ' +
      'steamOpacity 0..1 / 0.85 (day-side opacity of steam-white vents, never emissive at night), ' +
      'hue 0..1 / 0.35 (emerald at 0 to constrained turquoise at 1), ' +
      'mineral 0..1 / 0.35 (seed-wide bias toward rust / ochre / sulphur deposits), ' +
      'dayGlow 0..0.1 / 0.035 (clamped day+night emissive), nightGain 0..2 / 1.15 (night vent light), ' +
      'slate / frost / turquoise / emerald / ventSteam / rust / ochre / sulphur #hex (palette).',
    channels: 4, // $C0 rift valley, $C1 vent lines, $C2 spring fill, $C3 ring outlines / steam
    params: {
      ventScale: 12, ventWidth: 0.045, ventDensity: 0.6,
      valley: 0.7, riftBoost: 0.9,
      springScale: 9, springs: 0.6, springRadius: 0.32, bands: 5,
      steam: 0.7, height: 0.075, lineEmission: 1.0, riftEmission: 1.0,
      lineWidth: 0.035, steamOpacity: 0.85, hue: 0.35, mineral: 0.35,
      dayGlow: 0.035, nightGain: 1.15,
      slate: '#28323E', frost: '#9AB0C0', turquoise: '#16B4A4',
      emerald: '#1CAE82', ventSteam: '#D8F0EE',
      rust: '#8A5230', ochre: '#B89440', sulphur: '#C8B44C',
    },
    uniforms(spec, rng, p) {
      return {
        ventScale: lim(p.ventScale, 12, 4, 28),
        ventWidth: lim(p.ventWidth, 0.045, 0.005, 0.15),
        ventDensity: lim(p.ventDensity, 0.6, 0, 1),
        valley: lim(p.valley, 0.7, 0, 1),
        riftBoost: lim(p.riftBoost, 0.9, 0, 1),
        springScale: lim(p.springScale, 9, 4, 18),
        springs: lim(p.springs, 0.6, 0, 1),
        springRadius: lim(p.springRadius, 0.32, 0.12, 0.48),
        bands: lim(p.bands, 5, 2, 9),
        steam: lim(p.steam, 0.7, 0, 1),
        height: lim(p.height, 0.075, 0, 0.16),
        lineEmission: lim(p.lineEmission, 1.0, 0, 1),
        riftEmission: lim(p.riftEmission, 1.0, 0, 1),
        lineWidth: lim(p.lineWidth, 0.035, 0.01, 0.1),
        steamOpacity: lim(p.steamOpacity, 0.85, 0, 1),
        hue: lim(p.hue, 0.35, 0, 1),
        mineral: lim(p.mineral, 0.35, 0, 1),
        dayGlow: lim(p.dayGlow, 0.035, 0, 0.1),
        nightGain: lim(p.nightGain, 1.15, 0, 2),
        slate: hex(p.slate || '#28323E'),
        frost: hex(p.frost || '#9AB0C0'),
        turquoise: hex(p.turquoise || '#16B4A4'),
        emerald: hex(p.emerald || '#1CAE82'),
        ventSteam: hex(p.ventSteam || '#D8F0EE'),
        rust: hex(p.rust || '#8A5230'),
        ochre: hex(p.ochre || '#B89440'),
        sulphur: hex(p.sulphur || '#C8B44C'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $ventScale, $ventWidth, $ventDensity, $valley, $riftBoost, $springScale, $springs, $springRadius, $bands, $steam, $height, $lineEmission, $riftEmission, $lineWidth, $steamOpacity, $hue, $mineral, $dayGlow, $nightGain;
uniform vec3 $slate, $frost, $turquoise, $emerald, $ventSteam, $rust, $ochre, $sulphur, $offset;
// Rift valley mask from the plate model, warped by a low-frequency field for organic valleys.
float $rift(vec3 p, float divD, float divRate) {
  float w = fbm(p * 2.6 + $offset * 2.0, 2, 0.55, $seed + 17u);
  float d = divD * (0.8 + 0.45 * w);
  return (1.0 - smoothstep(0.03, 0.26, d)) * (0.35 + 0.65 * divRate);
}
// Shared warp: bends the spring grid so vents are clustered and unevenly spaced, never a lattice.
vec3 $springWarp(vec3 p) {
  return vec3(
    fbm(p * $springScale * 0.35 + $offset * 2.0, 2, 0.5, $seed + 61u) - 0.5,
    fbm(p * $springScale * 0.35 + $offset * 3.0, 2, 0.5, $seed + 67u) - 0.5,
    0.0) * (0.85 / $springScale);
}
// Per-vent radius spread, shared by elevation and surface so colour lines up with relief.
float $springRadiusVar(ivec3 id) { return 0.55 + 0.85 * hash1(id, $seed + 59u); }
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float rift = $rift(g.q, g.divergent, g.divRate) * $riftBoost;
  float fadeV = 1.0 - smoothstep(0.25, 0.6, uFootprint * $ventScale);
  float nf = fbm(g.q * ($ventScale * 0.4) + $offset * 3.0, 2, 0.5, $seed + 29u);
  float w = max(0.42 * $ventWidth, uFootprint * $ventScale * 0.4);
  float contour = 1.0 - smoothstep(w, w * 2.0, abs(nf - 0.5));
  // Only a per-seed subset of the contour network emits, and only inside rift corridors.
  float ventSel = smoothstep(1.0 - $ventDensity - 0.12, 1.0 - $ventDensity + 0.12, nf);
  float ventLine = contour * fadeV * smoothstep(0.12, 0.5, rift) * ventSel;
  float hollow = smoothstep(0.52, 0.7, nf);
  float valleyField = rift * hollow * (0.35 + 0.65 * $valley);

  GridCell sp = cubeGrid(g.p + $springWarp(g.p), $springScale);
  float sel = hash1(sp.id, $seed + 53u);
  float cluster = smoothstep(0.32, 0.62, fbm(g.p * 2.4 + $offset, 2, 0.55, $seed + 71u));
  float host = step(1.0 - $springs * (0.35 + 0.65 * cluster), sel)
             * smoothstep(0.08, 0.35, rift);
  float rr = length(sp.f - 0.5) * sp.size;
  float R = $springRadius * sp.size * $springRadiusVar(sp.id);
  float sr = rr / max(R, 1e-5);
  float fadeS = 1.0 - smoothstep(0.25, 0.6, uFootprint * $springScale);
  // Wide smoothstep gives soft mineral edges instead of flat cyan discs.
  float spring = (1.0 - smoothstep(0.55, 1.0, sr)) * host * fadeS;
  float bandFade = 1.0 - smoothstep(0.25, 0.6, uFootprint * $springScale * $bands);
  float rings = 0.5 + 0.5 * cos(sr * $bands * 6.2831853);
  float bandEdge = abs(sr - floor(sr * $bands + 0.5) / $bands) * R;
  float rim = lineCoverage(bandEdge, R * $lineWidth, g.footprint) * spring * bandFade;
  float steam = spring * (1.0 - smoothstep(0.0, 0.3, sr)) * $steam;
  float land = step(0.0, t.h) * (1.0 - step(0.5, t.water));
  if (t.h >= 0.0 && t.water < 0.5) {
    t.h += $height * land * (ventLine * 0.35 + spring * 0.3 - valleyField * 0.5 - rift * 0.15);
  }
  // Valley colour is rift-driven only: no arbitrary teal patches away from rifts.
  t.custom[$C0] = max(t.custom[$C0], saturate(valleyField) * land);
  t.custom[$C1] = max(t.custom[$C1], saturate(ventLine) * land);
  t.custom[$C2] = max(t.custom[$C2], saturate(spring * (0.25 + 0.75 * rings) * bandFade) * land);
  t.custom[$C3] = max(t.custom[$C3], saturate(rim + steam) * land);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float valley = c.t.custom[$C0];
  float vent = c.t.custom[$C1];
  float spring = c.t.custom[$C2];
  float rim = c.t.custom[$C3];
  float frostN = fbm(c.p * 2.8 + $offset, 2, 0.5, $seed + 17u);
  vec3 frost = mix($slate * 0.75, $frost, saturate(0.15 + 0.95 * frostN));
  // Emerald-dominant ramp: even the turquoise endpoint keeps green >= blue.
  vec3 hot = mix($emerald, $turquoise, $hue);
  s.albedo = mix(s.albedo, frost, 0.95);
  // Valley deposits pick up rust / ochre from the seed-biased mineral field.
  float mfield = fbm(c.p * 2.2 + $offset, 2, 0.5, $seed + 83u);
  vec3 deposit = mix($rust, $ochre, smoothstep(0.42, 0.66, mfield));
  vec3 valleyHot = mix(hot, deposit, 0.20 + 0.35 * $mineral);
  s.albedo = mix(s.albedo, valleyHot * (0.8 + 0.35 * mfield), saturate(valley));

  GridCell sp = cubeGrid(c.p + $springWarp(c.p), $springScale);
  float rr2 = length(sp.f - 0.5) * sp.size;
  float sr2 = rr2 / max($springRadius * sp.size * $springRadiusVar(sp.id), 1e-5);
  float bandIdx = floor(sr2 * $bands);
  // Mineral chemistry per vent: a low-frequency seed bias plus a per-cell deposit choice.
  float mk = fract(hash1(sp.id, $seed + 73u) + $mineral + 0.3 * mfield);
  vec3 mineral = mix($rust, $ochre, step(0.34, mk));
  mineral = mix(mineral, $sulphur, step(0.67, mk));
  vec3 hotVar = mix(hot, mineral, 0.30 + 0.45 * fract(hash1(sp.id, $seed + 79u)));
  vec3 bandCol = mix(hotVar * 0.62, hotVar * 1.25,
                     0.5 + 0.5 * sin(bandIdx * 2.7 + hash1(sp.id, $seed + 53u) * 6.28318));
  bandCol = mix(bandCol, $ventSteam, 0.28 * step(0.7, fract(bandIdx * 0.41)));
  s.albedo = mix(s.albedo, bandCol, saturate(spring * 0.92));
  s.albedo = mix(s.albedo, $ventSteam, saturate(rim * 1.1 * $steamOpacity));
  s.roughness = mix(s.roughness, mix(0.42, 0.2, spring), saturate(valley + spring) * 0.85);
  s.ice *= 1.0 - saturate(valley + spring + rim) * 0.9;
  s.mask *= 1.0 - saturate(valley + spring) * 0.8;
  // Emission only on vent lines and ring outlines inside rifts: no flat pool fill at night.
  vec3 glowCol = mix(hotVar, $ventSteam, rim * 0.12);
  float fillShare = spring * (1.0 - $lineEmission);
  s.emissive += glowCol * min($dayGlow * ((vent * 1.5 + rim * 1.2) * $lineEmission
                                           + fillShare * 0.05), 0.09) * $riftEmission;
  s.lights += glowCol * min(((vent * 1.6 + rim * 1.25) * $lineEmission
                             + fillShare * 0.04) * $nightGain, 0.6) * $riftEmission;
  s.lightPhase = mix(s.lightPhase, fract(hash1(sp.id, $seed + 53u) * 9.7), step(0.02, vent + rim));
}
`,
  });
})();
