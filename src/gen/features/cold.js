// src/gen/features/cold.js — the cold family's surface markings.  Surface-only: landforms stay with the baker,
// these plugins add the geological-scale detail that has to read at 800x540.  Every global is $-prefixed, fine
// detail is band-limited against c.footprint, and no plugin writes emissive or night lights.
(function () {
  'use strict';
  const WS = window.WS;
  const T = WS.gen.terrain = WS.gen.terrain || {};
  const hex = WS.core.color.hex;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  // ----------------------------------------------------------------------------------------------- arctic
  // Pack ice is never a blank white sheet.  Broad leads, a second branching contour, soft polynyas, fine
  // hairline cracks and irregular floe plates.  Density rises poleward and toward the coast, and the whole
  // effect is restricted to ocean / sea-ice texels (or near-sea-level ice).
  T.feature('cold-sea-ice-leads', {
    description: 'Branching navy leads, polynyas and contrasting floe plates through polar pack ice.',
    params: { strength: 1.0, floeScale: 14, crackScale: 28 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      return {
        strength: p.strength,
        floeScale: p.floeScale,
        crackScale: p.crackScale,
        dark: pal.seabedDeep || pal.lakeBed || hex('#06204A'),
        pale: pal.snow || hex('#F4F8FC'),
        blue: pal.seaIce || hex('#BFD6EA'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
      uniform float $strength, $floeScale, $crackScale;
      uniform vec3 $dark, $pale, $blue, $offset;
      float $major(vec3 p) { return 0.5 + fbm(p * ($crackScale * 0.18) + $offset * 2.0, 3, 0.55, $seed); }
      float $minor(vec3 p) { return 0.5 + fbm(p * $crackScale + $offset * 5.0, 2, 0.6, $seed + 19u); }
      // strong domain warp: the floe lattice can never look like a regular honeycomb
      vec3 $warp(vec3 p) {
        float a = gnoise(p * 3.0 + $offset * 2.0, $seed + 3u);
        float b = gnoise(p * 3.0 + $offset * 5.0 + vec3(7.1), $seed + 5u);
        return normalize(p + vec3(a, a * 0.5 + b * 0.5, b) * 0.12);
      }
    `,
    surface: `
      void $surface(inout Surface s, SurfCtx c) {
        if ($strength <= 0.0) return;
        float zone = max(c.ocean ? 1.0 : 0.0,
                         (1.0 - smoothstep(0.0, 0.18, c.h)) * smoothstep(0.12, 0.45, s.ice));
        float onIce = smoothstep(0.04, 0.35, s.ice) * zone;
        if (onIce <= 0.001) return;
        float latBoost = 0.65 + 0.35 * smoothstep(0.15, 0.8, abs(c.lat));
        float coastBoost = 0.85 + 0.35 * c.coast;
        float density = saturate($strength * latBoost * coastBoost);
        float fp = c.footprint;
        vec3 q = $warp(c.p);
        // two lattices: plate size changes from region to region, tones stay close together
        float region = smoothstep(0.42, 0.62, 0.5 + fbm(c.p * 3.0 + $offset, 2, 0.55, $seed + 23u));
        Voro vA = voronoiSphere(q, $floeScale, $seed, 0.9);
        Voro vB = voronoiSphere(q, $floeScale * 2.3, $seed + 7u, 0.9);
        float plateTone = mix(fract(vA.id * 13.7), fract(vB.id * 7.3 + vB.id2 * 0.4), region);
        vec3 plate = mix($pale, $blue, 0.06 + 0.26 * plateTone);
        s.albedo = mix(s.albedo, plate, 0.24 * onIce);
        // only fragments of cell borders survive, with thin tapering widths
        float fine = 1.0 - smoothstep(0.010, 0.060, abs($minor(c.p) - 0.50));
        fine *= 1.0 - smoothstep(0.25, 0.6, fp * $crackScale * 8.0);
        float mask = smoothstep(0.40, 0.70, fine);
        float rimA = 1.0 - smoothstep(0.001, 0.004 + 0.006 * mask + fp * 0.5, vA.border);
        float rimB = 1.0 - smoothstep(0.001, 0.003 + 0.004 * mask + fp * 0.5, vB.border);
        float rim = max(rimA * (1.0 - region), rimB * region) * mask;
        // winding leads and their branches come from one low-frequency field
        float low = $major(c.p);
        float lead = 1.0 - smoothstep(0.006, 0.030 + fp * 3.0, abs(low - 0.50));
        float branch = (1.0 - smoothstep(0.002, 0.014 + fp * 3.0, abs($minor(c.p * 0.42) - 0.50))) * smoothstep(0.30, 0.55, $major(c.p.zxy));
        float polynya = smoothstep(0.72, 0.80, low);
        float crack = saturate(max(max(lead, branch * 0.9), max(polynya, rim * 0.7))
                               * onIce * density);
        s.albedo = mix(s.albedo, $dark, crack * 0.96);
        s.ice *= 1.0 - crack * 0.9;
        s.roughness = mix(s.roughness, 0.24, crack * 0.8);
      }
    `,
  });

  // ----------------------------------------------------------------------------------------------- alpine
  // Band-limited ridge / gully shading: it follows the baker's erosion ridge mask and a matching noise field,
  // so snow crests keep their texture and valleys read as deep blue from orbit instead of flat white sheets.
  T.feature('cold-alpine-ridges', {
    description: 'Ridge and gully shading for granite walls, snow crests and narrow blue valleys.',
    params: { strength: 1.0, scale: 20 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      return {
        strength: p.strength,
        scale: p.scale,
        shadow: pal.lakeBed || hex('#123A5C'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
      uniform float $strength, $scale;
      uniform vec3 $shadow, $offset;
      float $ridges(vec3 p) { return 0.5 + fbm(p * $scale + $offset * 3.0, 3, 0.6, $seed); }
    `,
    surface: `
      void $surface(inout Surface s, SurfCtx c) {
        if (c.ocean || $strength <= 0.0) return;
        float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * $scale);
        if (fade <= 0.0) return;
        float r = $ridges(c.p);
        float crest = mix(c.t.ridge, smoothstep(0.44, 0.76, r), 0.5);
        float shade = mix(0.62, 1.20, saturate(crest)) * mix(0.74, 1.0, 1.0 - saturate(c.slope));
        s.albedo *= mix(1.0, shade, $strength * fade);
        float gully = (1.0 - smoothstep(0.12, 0.5, c.t.ridge)) * smoothstep(0.40, 0.70, r);
        s.albedo = mix(s.albedo, mix(s.albedo, $shadow, 0.6), gully * 0.55 * $strength * fade);
      }
    `,
  });

  // ----------------------------------------------------------------------------------------------- snow
  // Clustered dark pines on the low, flat, less-snowy ground of valleys.  Stand mask and tree speckle are
  // band-limited; density follows surface.vegetation so palette variants change forest amount on their own.
  T.feature('cold-pine-speckle', {
    description: 'Clustered dark pine stands in sheltered, low, flatter valleys of snow worlds.',
    params: { density: 1.6, scale: 30 },
    uniforms(spec, rng, p) {
      const veg = (spec.surface && spec.surface.vegetation) || 0;
      return {
        density: p.density * clamp01(veg / 0.55),
        scale: p.scale,
        pine: hex('#22382A'),
        pineDark: hex('#152A20'),
        soil: hex('#4C524C'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
      uniform float $density, $scale;
      uniform vec3 $pine, $pineDark, $soil, $offset;
      float $stands(vec3 p) { return 0.5 + fbm(p * 6.5 + $offset * 2.0, 3, 0.55, $seed); }
    `,
    surface: `
      void $surface(inout Surface s, SurfCtx c) {
        if (c.ocean || $density <= 0.0) return;
        float low = 1.0 - smoothstep(0.10, 0.55, c.h);
        float level = 1.0 - smoothstep(0.40, 1.3, c.slope);
        float valley = smoothstep(-0.35, 0.50, c.curv);
        float openGround = 1.0 - 0.45 * smoothstep(0.75, 1.0, s.ice);
        float site = low * level * mix(0.50, 1.0, valley) * openGround;
        if (site <= 0.01) return;
        float cl = smoothstep(0.46, 0.62, $stands(c.p));
        if (cl <= 0.001) return;
        float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * $scale * 1.5);
        if (fade <= 0.0) return;
        float speck = 0.5 + fbm(c.p * $scale + $offset * 7.0, 2, 0.6, $seed + 31u);
        float tree = saturate((0.45 + 0.75 * smoothstep(0.40, 0.58, speck)) * fade * cl * site * $density * 1.25);
        if (tree <= 0.002) return;
        vec3 tint = mix($pine, $pineDark, smoothstep(0.50, 0.80, speck));
        tint *= 0.90 + 0.20 * fract(speck * 19.0);
        s.albedo = mix(s.albedo, tint, tree);
        s.ice *= 1.0 - tree * 0.85;
        s.mask = max(s.mask, tree * 0.7);
        s.roughness = mix(s.roughness, 0.85, tree * 0.6);
      }
    `,
  });

  // ----------------------------------------------------------------------------------------------- ice
  // The engine's ice-shell lineae are narrow bright ridges by default; paint the same mask as deep sapphire
  // crevasses with a thin paler rim so the network reads as fractures rather than white scratches.
  T.feature('cold-sapphire-crevasses', {
    description: 'Deep sapphire crevasse networks painted along the ice shell fracture mask.',
    params: { strength: 1.0 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      return {
        strength: p.strength,
        sapphire: pal.lineae || hex('#2A4CA8'),
        pale: pal.chaos || hex('#7AA6E8'),
      };
    },
    glsl: `
      uniform float $strength;
      uniform vec3 $sapphire, $pale;
    `,
    surface: `
      void $surface(inout Surface s, SurfCtx c) {
        if ($strength <= 0.0) return;
        float v = smoothstep(0.03, 0.55, c.t.lineae);
        if (v <= 0.001) return;
        float rim = (1.0 - smoothstep(0.10, 0.50, c.t.lineae)) * v;
        s.albedo = mix(s.albedo, $pale, rim * 0.3 * $strength);
        s.albedo = mix(s.albedo, $sapphire, v * 0.94 * $strength);
        s.ice = max(s.ice, v * 0.35);
      }
    `,
  });

  // ----------------------------------------------------------------------------------------------- subsurface-ocean
  // Young cryovolcanic fields along the shell fractures.  A soft dark fracture mouth is blended into the ice,
  // then pale fan-shaped frost and downwind plumes are laid over it; no hard pit or radial halo remains.  The
  // whole field is continuous, so nothing can be clipped at a Voronoi border.  Activity, plume length, plume
  // direction, fracture staining and shell wash all vary by seed, including clear low/high activity cases.
  T.feature('cold-cryo-vents', {
    description: 'Cryovolcanic vents along shell fractures: soft fracture mouths, frost plumes and fans.',
    params: { radius: 0.055, sites: 0.88 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      // roughly bimodal so the set of seeds contains both quiet and strongly vented shells
      const activity = rng.chance(0.5) ? rng.range(0.12, 0.38) : rng.range(0.72, 1.0);
      return {
        radius: p.radius * (0.85 + 0.45 * activity) * rng.range(0.92, 1.12),
        sites: p.sites * (0.68 + 0.32 * activity),
        activity,
        amount: 0.55 + 0.75 * activity,
        lineTint: rng.range(0.40, 0.72),
        wash: rng.range(0.02, 0.16),
        shade: rng.range(0.92, 1.05),
        warm: rng.range(0.0, 1.0),
        spin: rng.range(0.0, 6.2832),
        lineae: pal.lineae || hex('#9A3C1E'),
        frost: hex('#F8FCFF'),
        fall: hex('#C8E0F0'),
        fan: hex('#EAF4FF'),
        offset: rng.unitVector(),
        flow: rng.unitVector(),
      };
    },
    glsl: `
      uniform float $radius, $sites, $activity, $amount, $lineTint, $wash, $shade, $warm, $spin;
      uniform vec3 $lineae, $frost, $fall, $fan, $offset, $flow;
      float $ventField(vec3 p) { return 0.5 + fbm(p * 3.1 + $flow * 2.0, 3, 0.55, $seed + 71u); }
      float $fanField(vec3 p) { return 0.5 + fbm(p * 6.2 + $flow * 5.0, 2, 0.55, $seed + 89u); }
    `,
    surface: `
      void $surface(inout Surface s, SurfCtx c) {
        if (c.ocean) return;
        // per-seed shell brightness, then a broad wash: cool blue-white through to a faint rust tint
        s.albedo *= $shade;
        vec3 washCol = mix($fall, $lineae, 0.15 * $warm);
        float wash = smoothstep(0.50, 0.80, 0.5 + fbm(c.p * 1.55 + $offset * 3.0, 3, 0.55, $seed + 97u));
        s.albedo = mix(s.albedo, washCol, wash * $wash);
        // rust lineae on the ivory shell, with varied widths instead of a uniform hairline
        float lw = mix(0.08, 0.42, 0.5 + fbm(c.p * 14.0 + $offset * 2.0, 2, 0.6, $seed + 13u));
        float ln = smoothstep(lw * 0.35, lw, c.t.lineae);
        s.albedo = mix(s.albedo, $lineae * vec3(0.78, 0.9, 1.0), ln * $lineTint);
        float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * 60.0);
        if (fade <= 0.0) return;
        // vents live in broad provinces along the fractures, not on cell centres
        float fracture = smoothstep(0.005, 0.18, c.t.lineae);
        if (fracture <= 0.001) return;
        float core = smoothstep(0.10, 0.55, c.t.lineae);
        float r = $radius;
        // rotate the plume direction per seed, but keep it tangent and stable at the poles
        vec3 wdir = normalize(c.wind + vec3(1e-4, 0.0, 0.0));
        wdir = normalize(wdir * cos($spin) + cross(c.p, wdir) * sin($spin));
        // sampling the province slightly upwind smears it into an elongated downwind plume
        float vent = $ventField(c.p);
        vent = max(vent, $ventField(normalize(c.p - wdir * (r * 1.4))) * 0.90);
        vent = max(vent, $ventField(normalize(c.p - wdir * (r * 2.9))) * 0.78);
        float th = mix(0.80, 0.58, clamp($sites, 0.0, 1.0)) + (1.0 - $activity) * 0.10;
        float province = smoothstep(th, th + 0.14, vent);
        // a second field breaks the deposit into soft lobes, so it reads as a fan rather than a disc
        float lobe = smoothstep(0.36, 0.68, $fanField(c.p));
        float fanMask = province * (0.45 + 0.55 * lobe) * fracture * fade * $amount;
        // soft dark fracture mouth, strongest where the province is active
        float mouth = smoothstep(0.06, 0.30, c.t.lineae) * (0.35 + 0.65 * province) * fade;
        s.albedo = mix(s.albedo, $lineae * 0.30, mouth * 0.24);
        // pale fan body, frost core and a broad additive plume gradient
        s.albedo = mix(s.albedo, $fall, fanMask * 0.18);
        s.albedo = mix(s.albedo, $fan, fanMask * 0.14);
        s.albedo = mix(s.albedo, $frost, core * province * 0.26 * $amount * fade);
        s.albedo += $fan * (fanMask * 0.05 + province * fracture * fade * 0.03);
        s.roughness = mix(s.roughness, 0.58, core * province * 0.30 * fade);
      }
    `,
  });
})();
