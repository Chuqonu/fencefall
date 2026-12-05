/**
 * Fencefall — AAA 3D-Shaded Cyberpunk × Vice-Noir Parametric SVG Art Library.
 *
 * Covers every catalog asset with layered <defs> gradients, ambient shadows,
 * metallic/glass specular highlights, neon rim lighting, and a provably unique
 * geometry signature:
 * - Hero portrait, Supply Crates (ordinary/radiant), Patrol Car
 * - 14 Skills (gun + 13 active skills)
 * - 6 Gear Slots (helmet, armor, bracer, gloves, pants, boots)
 * - 7 Gem Rarity Cuts (gem_common .. gem_supreme)
 * - 8 Currencies (coins, blueprints, manuals, forgingStones, washSolvent, wallMats, keys, diamonds)
 * - 10 Bastion Wall Skills (shockwave .. warp_counter)
 * - 6 Damage Element Badges + Air/Ground layers
 * - 30 Enemies & Bosses (18 regular + mini_rusher + 11 iconic bosses)
 * - Crisp UI navigation/currency glyphs + 3D Vice-Cyber Diorama, Bastion Wall & Settlement Crest SVGs.
 *
 * Strictly uses createElementNS / setAttribute / appendChild (zero innerHTML)
 * so every helper works seamlessly in both browsers and lightweight test DOM stubs.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const INK = '#060a14';
const WHITE = '#ffffff';

let gradSeq = 0;

// Cohesive Vice-Noir × Cyberpunk 2077 3D Backdrop Themes
const THEMES = Object.freeze({
  fire:      {hi: '#ff7034', top: '#782012', mid: '#2c0b0e', bot: '#09040a', border: '#ff6b35', rim2: '#ffb347', accent: '#ff8a42'},
  ice:       {hi: '#5ef5ff', top: '#10587a', mid: '#08233a', bot: '#040a16', border: '#38f2ff', rim2: '#7cf6ff', accent: '#38f2ff'},
  electric:  {hi: '#ffef68', top: '#244684', mid: '#101d42', bot: '#050918', border: '#ffe84d', rim2: '#38f2ff', accent: '#ffe84d'},
  wind:      {hi: '#54ffb0', top: '#0e5c44', mid: '#072822', bot: '#040c10', border: '#2ef296', rim2: '#38f2ff', accent: '#2ef296'},
  energy:    {hi: '#e490ff', top: '#4e1a80', mid: '#200b3c', bot: '#080416', border: '#cf6eff', rim2: '#ff3366', accent: '#cf6eff'},
  physical:  {hi: '#ffe08a', top: '#5a4222', mid: '#251a12', bot: '#0b080a', border: '#f5cd78', rim2: '#ffb347', accent: '#f5cd78'},
  gold:      {hi: '#ffdf78', top: '#7a4a10', mid: '#321c0c', bot: '#0b0708', border: '#ffb347', rim2: '#ffe49c', accent: '#ffb347'},
  crimson:   {hi: '#ff5282', top: '#7a1230', mid: '#300818', bot: '#0a040c', border: '#ff3366', rim2: '#ffb347', accent: '#ff3366'},
  steel:     {hi: '#74e8ff', top: '#284460', mid: '#122034', bot: '#060b16', border: '#5cd8ff', rim2: '#9ec4e0', accent: '#38f2ff'},
  emerald:   {hi: '#54ffb0', top: '#105c3c', mid: '#08291e', bot: '#040c0e', border: '#2ef296', rim2: '#88ffd0', accent: '#2ef296'},
  hero:      {hi: '#5ef5ff', top: '#184a74', mid: '#0c223c', bot: '#050a18', border: '#38f2ff', rim2: '#ffb347', accent: '#ffb347'},
  zombie:    {hi: '#68f098', top: '#1c4430', mid: '#0c201a', bot: '#050b0c', border: '#4ce088', rim2: '#38f2ff', accent: '#54f096'},
  boss:      {hi: '#ff4274', top: '#740e2c', mid: '#2c0616', bot: '#0a030a', border: '#ff3366', rim2: '#ffb347', accent: '#ff3366'},
  common:    {hi: '#e2ecf8', top: '#425064', mid: '#1d2534', bot: '#080c14', border: '#cbd5e1', rim2: '#94a3b8', accent: '#cbd5e1'},
  fine:      {hi: '#6effba', top: '#125c38', mid: '#092a1c', bot: '#040c0c', border: '#2ef296', rim2: '#86efac', accent: '#2ef296'},
  rare:      {hi: '#70f6ff', top: '#0e4e7c', mid: '#07223e', bot: '#040a18', border: '#38f2ff', rim2: '#7dd3fc', accent: '#38f2ff'},
  epic:      {hi: '#e096ff', top: '#541a84', mid: '#240b42', bot: '#090416', border: '#c46bff', rim2: '#ff4d94', accent: '#c46bff'},
  legendary: {hi: '#ffda74', top: '#883e0e', mid: '#3a1808', bot: '#0e0708', border: '#ffb347', rim2: '#ff5c38', accent: '#ffb347'},
  mythic:    {hi: '#ff6690', top: '#840e32', mid: '#380618', bot: '#0c030a', border: '#ff3366', rim2: '#ff88a8', accent: '#ff3366'},
  supreme:   {hi: '#fff288', top: '#8a5210', mid: '#481444', bot: '#0a102c', border: '#ffe055', rim2: '#38f2ff', accent: '#ffe055'},
});

// Shared 3D PBR-inspired SVG material shaders (emitted on demand into each icon's <defs>)
const SHADERS = Object.freeze({
  metal:     {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#dcebfa'], [28, '#88a4be'], [68, '#32465e'], [100, '#162234']]},
  metalDark: {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#5a728c'], [40, '#2a3a50'], [85, '#111a2a'], [100, '#203248']]},
  chrome:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [32, '#c8dced'], [64, '#546e86'], [100, '#a0c6e2']]},
  gold:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fff7cc'], [30, '#ffd458'], [68, '#e87e12'], [100, '#6e2806']]},
  goldDeep:  {type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1, stops: [[0, '#ffcb4c'], [52, '#c45d0e'], [100, '#541e04']]},
  cyan:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ebfeff'], [28, '#38f2ff'], [68, '#0092be'], [100, '#063454']]},
  fire:      {type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1, stops: [[0, '#fff7b8'], [30, '#ffa42e'], [68, '#ff3e1a'], [100, '#780e14']]},
  ice:       {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#f5feff'], [30, '#84f4ff'], [68, '#169ee2'], [100, '#0a3668']]},
  volt:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [30, '#fff05c'], [68, '#f59c14'], [100, '#7a3400']]},
  bio:       {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#e0ffef'], [30, '#34f59a'], [68, '#0d8f56'], [100, '#063424']]},
  energy:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fceaff'], [30, '#d878ff'], [68, '#7e22d4'], [100, '#2a0852']]},
  crimson:   {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffd8e6'], [30, '#ff386b'], [68, '#b20e3c'], [100, '#400418']]},
  copper:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fad8aa'], [35, '#c2824a'], [75, '#683a1a'], [100, '#2e160a']]},
  ivory:     {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [45, '#f2e8cc'], [100, '#a89674']]},
  fireBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fff6b8'], [35, '#ff7d28'], [72, 'rgba(255,56,24,0.34)'], [100, 'rgba(255,56,24,0)']]},
  cyanBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#e6feff'], [38, 'rgba(56,242,255,0.62)'], [75, 'rgba(56,242,255,0.18)'], [100, 'rgba(56,242,255,0)']]},
  voltBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fffce0'], [38, 'rgba(255,232,77,0.62)'], [76, 'rgba(255,179,71,0.18)'], [100, 'rgba(255,179,71,0)']]},
  bioBloom:    {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#e0fff2'], [38, 'rgba(46,242,150,0.6)'], [76, 'rgba(46,242,150,0.16)'], [100, 'rgba(46,242,150,0)']]},
  energyBloom: {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fceaff'], [38, 'rgba(207,110,255,0.62)'], [76, 'rgba(255,51,102,0.18)'], [100, 'rgba(207,110,255,0)']]},
  crimsonBloom:{type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#ffd8e6'], [40, 'rgba(255,51,102,0.6)'], [76, 'rgba(255,51,102,0.16)'], [100, 'rgba(255,51,102,0)']]},
  goldBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fff8cc'], [40, 'rgba(255,179,71,0.58)'], [76, 'rgba(255,179,71,0.14)'], [100, 'rgba(255,179,71,0)']]},
});

// Concise SVG primitive builders
const P = (d, fill = 'none', stroke = INK, width = 1.6, extra) => ['path', {
  d, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  ...(extra || {}),
}];
const C = (cx, cy, r, fill, stroke = INK, width = 1.6, extra) => ['circle', {
  cx, cy, r, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(extra || {}),
}];
const E = (cx, cy, rx, ry, fill, stroke = INK, width = 1.6, tf, extra) => ['ellipse', {
  cx, cy, rx, ry, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
  ...(extra || {}),
}];
const R = (x, y, w, h, fill, stroke = INK, rx = 2, width = 1.6, tf, extra) => ['rect', {
  x, y, width: w, height: h, rx, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
  ...(extra || {}),
}];
const G = (points, fill, stroke = INK, width = 1.6, extra) => ['polygon', {
  points, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linejoin': 'round',
  ...(extra || {}),
}];
const L = (x1, y1, x2, y2, stroke, width = 2, extra) => ['line', {
  x1, y1, x2, y2, stroke, 'stroke-width': width, 'stroke-linecap': 'round',
  ...(extra || {}),
}];

function star4(cx, cy, outer, inner, fill = '#fff9d6', stroke = 'none', width = 1.0) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i * Math.PI) / 4;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return G(pts.join(' '), fill, stroke, width);
}

// 3D-shaded ballistic ordnance / missile helper with specular stripe & plasma rim
function ordnance3D(cx, cy, deg, len, rad, bodyFill, tipFill, shine = 'rgba(255,255,255,0.78)') {
  const tf = `rotate(${deg} ${cx} ${cy})`;
  const x0 = cx - len * 0.56;
  const w = len * 0.62;
  return [['g', {transform: tf}, [
    R(x0, cy - rad, w, rad * 2, bodyFill, INK, 1.4, 1.5),
    P(`M${(x0 + w - 0.5).toFixed(1)} ${(cy - rad).toFixed(1)} Q${(cx + len * 0.56).toFixed(1)} ${cy.toFixed(1)} ${(x0 + w - 0.5).toFixed(1)} ${(cy + rad).toFixed(1)} Z`, tipFill, INK, 1.5),
    R(x0 + 1.8, cy - rad * 0.62, w * 0.72, rad * 0.44, shine, 'none', 0.9),
    R(x0 + 1.2, cy + rad * 0.3, w * 0.8, rad * 0.38, 'rgba(6,10,20,0.42)', 'none', 0.7),
  ]]];
}

// 3D-shaded volumetric bio-cyber zombie bust with radial sphere lighting, rim glow & brow depth
function zombieBust3D(sh, {
  hi = '#b4f89c',
  skin = '#62b862',
  shade = '#2b6434',
  deep = '#122c1a',
  rim = '#38f2ff',
  eye = '#fff27a',
  eyeGlow = 'rgba(255,242,122,0.45)',
  pupil = '#0a1214',
  mouth = '#1e0810',
  r = 12,
  cy = 26,
  cx = 24,
  extras = [],
}) {
  const skinGrad = sh.rad('zskin', 34, 28, 72, [[0, hi], [36, skin], [78, shade], [100, deep]]);
  const rx = (v) => (cx + v).toFixed(1);
  const ry = (v) => (cy + v).toFixed(1);
  return [
    // Subtle dark neck/shoulders silhouette for 3D bust grounding
    P(`M${rx(-r * 0.95)} ${ry(r * 1.15)} Q${rx(0)} ${ry(r * 0.65)} ${rx(r * 0.95)} ${ry(r * 1.15)} L${rx(r * 0.8)} ${ry(r * 1.35)} H${rx(-r * 0.8)} Z`, deep, INK, 1.3),
    // Volumetric 3D cranium sphere
    C(cx, cy, r, skinGrad, INK, 1.8),
    // Top-left soft key-light specular
    E(cx - r * 0.3, cy - r * 0.38, r * 0.34, r * 0.2, 'rgba(255,255,255,0.28)', 'none', 0, `rotate(-25 ${rx(-r * 0.3)} ${ry(-r * 0.38)})`),
    // Cool Vice-Cyber edge rim highlight on right temple
    P(`M${rx(r * 0.52)} ${ry(-r * 0.7)} A${(r * 0.9).toFixed(1)} ${(r * 0.9).toFixed(1)} 0 0 1 ${rx(r * 0.72)} ${ry(r * 0.45)}`, 'none', rim, 1.2, {opacity: '0.68'}),
    // Sunken eye sockets + emissive eye glows
    C(cx - r * 0.35, cy - r * 0.08, r * 0.34, eyeGlow, 'none'),
    C(cx + r * 0.35, cy - r * 0.06, r * 0.3, eyeGlow, 'none'),
    C(cx - r * 0.35, cy - r * 0.08, r * 0.24, eye, INK, 1.2),
    C(cx + r * 0.35, cy - r * 0.06, r * 0.2, eye, INK, 1.2),
    C(cx - r * 0.33, cy - r * 0.08, r * 0.09, pupil, 'none'),
    C(cx + r * 0.33, cy - r * 0.06, r * 0.08, pupil, 'none'),
    // Scowling brow ridge
    P(`M${rx(-r * 0.62)} ${ry(-r * 0.32)} L${rx(-r * 0.1)} ${ry(-r * 0.16)} M${rx(r * 0.6)} ${ry(-r * 0.3)} L${rx(r * 0.12)} ${ry(-r * 0.14)}`, 'none', deep, 1.4),
    // Snarling jaw cavity & ivory teeth
    R(cx - r * 0.44, cy + r * 0.32, r * 0.88, r * 0.32, mouth, INK, 1.8, 1.2),
    R(cx - r * 0.26, cy + r * 0.34, r * 0.18, r * 0.18, '#f8f2de', 'none', 0.4),
    R(cx + r * 0.08, cy + r * 0.34, r * 0.18, r * 0.18, '#f8f2de', 'none', 0.4),
    ...extras,
  ];
}

// 3D Multi-faceted Jewel Cut builder with internal glow, table reflection & rim fire
function gemCut3D(sh, {
  outer, table, topFacet, leftFacet, rightFacet, botFacet,
  cHi, cMain, cMid, cDark, cRim, glow, extra = [],
}) {
  const bodyG = sh.lin('gbody', 0, 0, 1, 1, [[0, cHi], [35, cMain], [75, cMid], [100, cDark]]);
  const topG = sh.lin('gtop', 0, 0, 0, 1, [[0, WHITE], [45, cHi], [100, cMain]]);
  const leftG = sh.lin('gleft', 0, 0, 1, 1, [[0, cRim], [100, cMid]]);
  const rightG = sh.lin('gright', 0, 0, 1, 1, [[0, cMid], [100, cDark]]);
  return [
    C(24, 24, 17, glow, 'none'),
    G(outer, bodyG, INK, 1.9),
    G(topFacet, topG, 'none', 0, {opacity: '0.92'}),
    G(leftFacet, leftG, 'none', 0, {opacity: '0.88'}),
    G(rightFacet, rightG, 'none', 0, {opacity: '0.9'}),
    botFacet ? G(botFacet, cDark, 'none', 0, {opacity: '0.68'}) : null,
    G(table, 'rgba(255,255,255,0.34)', 'rgba(255,255,255,0.62)', 0.9),
    G(outer, 'none', INK, 1.8),
    star4(15.5, 13, 4.0, 1.1, WHITE, 'none'),
    ...extra,
  ].filter(Boolean);
}

const MARKS = {
  // =========================================================================
  // HERO PORTRAIT (Cyberpunk Tactical Rampart Commando)
  // =========================================================================
  hero: {
    theme: 'hero',
    draw: (sh) => {
      const helmetG = sh.rad('hhelm', 34, 26, 70, [[0, '#96c6e4'], [38, '#3f6c92'], [78, '#1a324c'], [100, '#0c1828']]);
      const visorG = sh.lin('hvis', 0, 0, 1, 1, [[0, '#d6feff'], [32, '#38f2ff'], [74, '#0090be'], [100, '#083a5c']]);
      const scarfG = sh.lin('hscf', 0, 0, 1, 1, [[0, '#ff5278'], [50, '#d41c46'], [100, '#6c0820']]);
      return [
        // Ambient cyan tactical halo
        C(24, 22, 17, sh.u('cyanBloom'), 'none', 0, {opacity: '0.52'}),
        // Flowing Vice-crimson tactical scarf
        P('M12 31 Q5 36 7 43 L19 39 Z', scarfG, INK, 1.5),
        // Armored chestplate + glowing arc core
        P('M11 32 L16 28 H32 L37 32 L35 43 H13 Z', sh.u('metalDark'), INK, 1.7),
        P('M16 30 H32 L30 41 H18 Z', sh.u('metal'), INK, 1.2),
        // Sunset-gold beveled pauldrons
        E(11.5, 34.5, 5.2, 5.6, sh.u('gold'), INK, 1.6),
        E(36.5, 34.5, 5.2, 5.6, sh.u('gold'), INK, 1.6),
        C(24, 36.5, 3.6, sh.u('cyan'), INK, 1.2),
        C(24, 36.5, 1.6, WHITE, 'none'),
        // 3D Sculpted Commando Helmet + gold crest fin
        P('M12 22 C12 10.5 17 7 24 7 C31 7 36 10.5 36 22 L33.5 29 H14.5 Z', helmetG, INK, 1.8),
        P('M21.2 6.5 H26.8 L25.8 16 H22.2 Z', sh.u('gold'), INK, 1.2),
        // Glowing Cyberpunk Wraparound Visor + diagonal specular glass glint
        R(14, 15.8, 20, 7.6, visorG, INK, 3.4, 1.6),
        P('M16.5 17.2 H23.5 L20.5 21.8 H16 Z', 'rgba(255,255,255,0.85)', 'none'),
        C(30.2, 19.6, 1.2, '#ffb347', 'none'),
        // Rim light along helmet crown
        P('M28.5 9.2 A10.5 10.5 0 0 1 34.4 16', 'none', '#80f6ff', 1.1, {opacity: '0.8'}),
      ];
    },
  },

  // =========================================================================
  // 14 SKILLS (gun + 13 active skills — 3D Shaded Cyberpunk Ordnance)
  // =========================================================================
  gun: {
    theme: 'gold',
    draw: (sh) => [
      C(37, 19, 10, sh.u('fireBloom'), 'none', 0, {opacity: '0.75'}),
      G('34,11 44,16 37,20 43,24 34,27 36,19', sh.u('fire'), INK, 1.3),
      // Main Militech pulse carbine receiver
      P('M7 16.5 H32 L34 21 V26 H7 Z', sh.u('metal'), INK, 1.8),
      R(9, 18.5, 18, 2.6, sh.u('cyan'), 'none', 1),
      R(28, 18, 10.5, 4.6, sh.u('chrome'), INK, 1.2, 1.5),
      // Top gold smart-optic rail
      R(10, 13.2, 14.5, 3.6, sh.u('gold'), INK, 1, 1.3),
      // Pistol grip & angled magazine
      P('M12 26 L9 39.5 L16 39.5 L18 26 Z', sh.u('metalDark'), INK, 1.7),
      P('M21 26 L23.5 36.5 L28.5 35.5 L26 26 Z', sh.u('goldDeep'), INK, 1.5),
      // Ejected 3D tracer round
      ...ordnance3D(35.5, 35, -24, 13, 2.7, sh.u('gold'), sh.u('fire')),
    ],
  },
  thermobaric: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 24, 18, sh.u('fireBloom'), 'none'),
      C(24, 24, 14.5, 'rgba(255,100,32,0.22)', '#ffb347', 1.3),
      G('24,5 28.5,15.5 39.5,13.5 32.5,23 41.5,31.5 30,31.5 27.5,42.5 20.5,33.5 9.5,36.5 15.5,26 6.5,18.5 18,17.5', sh.u('fire'), INK, 1.7),
      G('24,12 27.2,19.5 34.5,19.5 28.5,25 31,32.5 24,28 17,32.5 19.5,25 13.5,19.5 20.8,19.5', '#fff082', 'none'),
      ...ordnance3D(24, 24, -40, 19, 4.3, sh.u('crimson'), sh.u('gold')),
      star4(36, 11, 3.6, 1.1, '#fff8c4', 'none'),
    ],
  },
  dry_ice: {
    theme: 'ice',
    draw: (sh) => {
      const darkIce = sh.lin('diced', 0, 0, 1, 1, [[0, '#38d8ff'], [100, '#0a3a6c']]);
      return [
        C(24, 24, 17, sh.u('cyanBloom'), 'none', 0, {opacity: '0.58'}),
        G('9,13 17,22 17,36 9,27', sh.u('ice'), INK, 1.6),
        G('39,13 39,27 31,36 31,22', darkIce, INK, 1.6),
        G('24,4.5 31.8,20.5 24,42 16.2,20.5', sh.u('ice'), INK, 1.9),
        // Bright 3D front-left crystal facet & dark back-right facet
        G('24,6.5 24,39.5 17.8,20.5', 'rgba(255,255,255,0.68)', 'none'),
        G('24,6.5 30.2,20.5 24,39.5', 'rgba(8,52,102,0.45)', 'none'),
        star4(24, 16, 4.4, 1.3, WHITE, 'none'),
        star4(35, 34, 2.8, 0.9, '#b8fbff', 'none'),
      ];
    },
  },
  electro_pierce: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 23, 17, sh.u('voltBloom'), 'none', 0, {opacity: '0.68'}),
      E(24, 39, 15, 4.4, 'rgba(56,242,255,0.22)', '#38f2ff', 1.4),
      E(24, 39, 9.5, 2.5, 'rgba(255,232,77,0.45)', '#ffe84d', 1.1),
      G('31.5,4.5 14.5,23 23,23 15.5,41.5 34.5,20.5 25,20.5', sh.u('volt'), INK, 1.9),
      G('28.5,9.5 18.5,22 24.8,22 19.8,35.5 30.2,21.8 24.2,21.8', WHITE, 'none'),
      P('M12 13 L16 16 L13 19', 'none', '#38f2ff', 1.5),
      star4(36.5, 12.5, 4.0, 1.2, '#8cf6ff', 'none'),
    ],
  },
  armored_car: {
    theme: 'steel',
    draw: (sh) => [
      // Twin xenon headlight cones
      G('14,15 8,5 19,5 18,15', 'rgba(56,242,255,0.28)', 'none'),
      G('34,15 29,5 40,5 30,15', 'rgba(56,242,255,0.28)', 'none'),
      // Heavy armored treads
      R(7.5, 16, 6.2, 24.5, sh.u('metalDark'), INK, 2, 1.7),
      R(34.3, 16, 6.2, 24.5, sh.u('metalDark'), INK, 2, 1.7),
      // 3D beveled APC fuselage
      P('M13 15 H35 L36.5 39 Q36.5 41.5 34 41.5 H14 Q11.5 41.5 11.5 39 Z', sh.u('metal'), INK, 1.9),
      P('M16 17 H32 L31 21 H17 Z', 'rgba(255,255,255,0.26)', 'none'),
      // Glowing cyan armored cockpit windshield
      R(15.5, 22.5, 17, 6.2, sh.u('cyan'), INK, 2, 1.5),
      P('M17.5 23.6 H24 L21.5 27.6 H17 Z', 'rgba(255,255,255,0.72)', 'none'),
      // Roof turret cupola with crimson optic
      C(24, 34, 4.4, sh.u('metalDark'), INK, 1.5),
      C(24, 34, 2.0, sh.u('crimson'), 'none'),
      // Chrome spiked ramming plow
      G('24,6.5 41.5,13 39.5,18.5 24,13.5 8.5,18.5 6.5,13', sh.u('chrome'), INK, 1.8),
    ],
  },
  high_energy_ray: {
    theme: 'wind',
    draw: (sh) => {
      const beamG = sh.lin('hbeam', 0, 0, 1, 0, [[0, 'rgba(46,242,150,0.22)'], [25, '#2ef296'], [50, '#ffffff'], [75, '#38f2ff'], [100, 'rgba(56,242,255,0.22)']]);
      return [
        C(24, 37, 15, sh.u('bioBloom'), 'none', 0, {opacity: '0.68'}),
        R(16.5, 4, 15, 39, 'rgba(46,242,150,0.24)', '#2ef296', 4, 1.2),
        R(19.5, 4, 9, 39, beamG, INK, 2.5, 1.4),
        R(22.6, 4, 2.8, 39, WHITE, 'none', 1),
        E(24, 38.5, 15.5, 5.0, 'rgba(46,242,150,0.34)', '#2ef296', 1.6),
        E(24, 38.5, 8.5, 2.6, '#e2fff2', 'none'),
        star4(24, 16, 6.2, 1.6, WHITE, '#2ef296', 0.9),
      ];
    },
  },
  guided_laser: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 26, 16, sh.u('energyBloom'), 'none', 0, {opacity: '0.72'}),
      C(24, 26, 13.5, 'none', '#d878ff', 1.8),
      C(24, 26, 9.2, 'none', '#38f2ff', 1.1, {'stroke-dasharray': '4 3'}),
      L(24, 9, 24, 16, '#f6c8ff', 2.0),
      L(24, 36, 24, 43, '#f6c8ff', 2.0),
      L(7, 26, 14, 26, '#f6c8ff', 2.0),
      L(34, 26, 41, 26, '#f6c8ff', 2.0),
      // Orbital plasma beam shaft
      P('M18.5 4 L29.5 4 L26.2 26 L21.8 26 Z', sh.u('energy'), INK, 1.6),
      P('M22.5 4 L25.5 4 L24.8 26 L23.2 26 Z', WHITE, 'none', 0, {opacity: '0.86'}),
      C(24, 26, 5.4, sh.u('crimson'), INK, 1.6),
      C(24, 26, 2.3, WHITE, 'none'),
    ],
  },
  cyclone: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 23, 17, sh.u('bioBloom'), 'none', 0, {opacity: '0.45'}),
      P('M9.5 11.5 Q24 5.5 38.5 11.5 Q36.5 18 24 18.2 Q11.5 18 9.5 11.5 Z', sh.u('bio'), INK, 1.7),
      P('M12 11.5 Q24 8 36 11.5', 'none', WHITE, 1.2, {opacity: '0.68'}),
      P('M12.5 21 Q24 16.5 35.5 21 Q33.5 26.2 24 26.5 Q14.5 26.2 12.5 21 Z', sh.u('bio'), INK, 1.7),
      P('M16.5 30 Q24 26.8 31.5 30 Q29.5 34.2 24 34.5 Q18.5 34.2 16.5 30 Z', sh.u('cyan'), INK, 1.6),
      P('M20.5 37.2 Q24 35 27.5 37.2 L24 43.5 Z', sh.u('bio'), INK, 1.5),
      G('37,22 41,20 39,25', '#88ffd0', 'none'),
      G('9,28 13,26 11,31', '#38f2ff', 'none'),
    ],
  },
  fuel_bomb: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 30, 17, sh.u('fireBloom'), 'none', 0, {opacity: '0.78'}),
      E(24, 38.5, 16.5, 4.8, sh.u('crimson'), INK, 1.7),
      P('M9.5 38 C7.5 28.5 13 22.5 17 26.5 C18 16.5 24 10.5 26.2 18.8 C30.2 12.8 36.2 18.5 34.2 26.8 C39.2 23.5 41.2 30.8 38.2 38 Z', sh.u('fire'), INK, 1.8),
      P('M15.8 37 C14.8 30.8 18.8 26.8 22 30 C24 23.8 28.2 23.8 29.2 30 C32.2 27.8 34.2 31.8 33.2 37 Z', '#fff288', 'none'),
      // 3D tilted hazard napalm canister
      ['g', {transform: 'rotate(-26 22 15.5)'}, [
        R(14.5, 7.5, 13.5, 14.5, sh.u('crimson'), INK, 3.2, 1.7),
        R(14.5, 12.6, 13.5, 4.2, sh.u('gold'), INK, 0.6, 1.2),
        R(16.2, 8.8, 3.2, 11.5, 'rgba(255,255,255,0.34)', 'none', 1.2),
      ]],
    ],
  },
  ice_storm: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 17, sh.u('cyanBloom'), 'none', 0, {opacity: '0.68'}),
      C(24, 24, 15.2, 'rgba(56,242,255,0.18)', '#38f2ff', 1.6),
      C(24, 24, 11.2, 'none', '#a8fbff', 1.1, {'stroke-dasharray': '5 3'}),
      L(24, 6.5, 24, 41.5, '#b8fcff', 2.8),
      L(6.5, 24, 41.5, 24, '#b8fcff', 2.8),
      L(11.5, 11.5, 36.5, 36.5, '#38f2ff', 2.2),
      L(36.5, 11.5, 11.5, 36.5, '#38f2ff', 2.2),
      G('24,15 33,24 24,33 15,24', sh.u('ice'), INK, 1.7),
      G('24,17.5 24,30.5 17.5,24', WHITE, 'none', 0, {opacity: '0.82'}),
    ],
  },
  arc_electron: {
    theme: 'energy',
    draw: (sh) => {
      const s1 = sh.rad('ae1', 34, 30, 65, [[0, '#fceeff'], [40, '#c46bff'], [100, '#3a0a6e']]);
      const s2 = sh.rad('ae2', 34, 30, 65, [[0, '#ebfeff'], [40, '#38f2ff'], [100, '#083a62']]);
      const s3 = sh.rad('ae3', 34, 30, 65, [[0, '#fffce0'], [40, '#ffe84d'], [100, '#843800']]);
      return [
        E(24, 25, 15, 11, 'none', 'rgba(56,242,255,0.34)', 1.2, 'rotate(-18 24 25)'),
        P('M16 15 L23 11.5 L25 18 L31.5 15.5', 'none', '#fff078', 2.6),
        P('M34 20 L31 28 L27 27 L26 32.5', 'none', '#38f2ff', 2.6),
        P('M14 19 L17 28 L21 26 L22 32.5', 'none', '#e094ff', 2.6),
        C(12, 14, 5.4, s1, INK, 1.6),
        C(36, 16, 5.4, s2, INK, 1.6),
        C(24, 37, 6.0, s3, INK, 1.6),
        C(10.5, 12.4, 1.5, WHITE, 'none', 0, {opacity: '0.78'}),
        C(34.5, 14.4, 1.5, WHITE, 'none', 0, {opacity: '0.78'}),
        C(22.2, 35.2, 1.7, WHITE, 'none', 0, {opacity: '0.82'}),
      ];
    },
  },
  air_blade: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 24, 17, sh.u('bioBloom'), 'none', 0, {opacity: '0.52'}),
      P('M8.5 35.5 C11.5 15.5 26 7.5 40.5 11.5 C28 16 22 24 20 38.5 C15.8 37.5 11.8 36.5 8.5 35.5 Z', sh.u('bio'), INK, 1.9),
      P('M13.2 33.5 C16.5 18.8 27 12.5 36.8 13.8 C27 17.8 22 25 20 34.5 Z', WHITE, 'none', 0, {opacity: '0.82'}),
      L(27.5, 29.5, 39.5, 23.5, '#38f2ff', 2.2),
      L(29.5, 36, 40.5, 30.5, '#2ef296', 2.0),
      star4(37.5, 12.5, 3.6, 1.1, WHITE, 'none'),
    ],
  },
  airstrike: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 37, 13, sh.u('fireBloom'), 'none', 0, {opacity: '0.85'}),
      // Stealth cyber-bomber swept delta fuselage
      P('M24 6.5 L29.2 16.5 L41.5 20.8 L29.2 24 L27.2 32.5 L24 29.2 L20.8 32.5 L18.8 24 L6.5 20.8 L18.8 16.5 Z', sh.u('metal'), INK, 1.8),
      P('M24 9 L26.2 16 L24 19 L21.8 16 Z', sh.u('cyan'), 'none'),
      C(15.8, 36.5, 4.6, sh.u('fire'), INK, 1.4),
      C(24, 39.2, 5.4, sh.u('gold'), INK, 1.4),
      C(32.2, 36.5, 4.6, sh.u('fire'), INK, 1.4),
      C(24, 39, 2.2, WHITE, 'none'),
    ],
  },
  drone: {
    theme: 'steel',
    draw: (sh) => [
      L(11, 13, 37, 35, sh.u('chrome'), 2.6),
      L(37, 13, 11, 35, sh.u('chrome'), 2.6),
      // 4 glowing cyan holographic rotor rings
      C(11, 13, 5.4, 'rgba(56,242,255,0.28)', '#38f2ff', 1.6),
      C(37, 13, 5.4, 'rgba(56,242,255,0.28)', '#38f2ff', 1.6),
      C(11, 35, 5.4, 'rgba(56,242,255,0.28)', '#38f2ff', 1.6),
      C(37, 35, 5.4, 'rgba(56,242,255,0.28)', '#38f2ff', 1.6),
      C(11, 13, 1.6, '#e6feff', 'none'),
      C(37, 13, 1.6, '#e6feff', 'none'),
      C(11, 35, 1.6, '#e6feff', 'none'),
      C(37, 35, 1.6, '#e6feff', 'none'),
      // Chamfered 3D fuselage & crimson sensor eye
      P('M19 16 H29 L31 20 V28 L29 32 H19 L17 28 V20 Z', sh.u('metal'), INK, 1.8),
      C(24, 24, 3.6, sh.u('crimson'), INK, 1.2),
      C(23, 23, 1.1, WHITE, 'none'),
    ],
  },

  // =========================================================================
  // 6 GEAR SLOTS (3D Cyber-Tactical Armor Plates)
  // =========================================================================
  helmet: {
    theme: 'steel',
    draw: (sh) => [
      C(24, 24, 16, sh.u('cyanBloom'), 'none', 0, {opacity: '0.35'}),
      P('M9.5 27 C9.5 12.5 16.5 7.5 24 7.5 C31.5 7.5 38.5 12.5 38.5 27 L35.2 38 H12.8 Z', sh.u('metal'), INK, 1.9),
      P('M21 7.8 H27 L26 20.5 H22 Z', sh.u('gold'), INK, 1.4),
      R(13.8, 21, 20.4, 8.2, sh.u('cyan'), INK, 3.4, 1.7),
      P('M16.5 22.4 H24 L21 27.4 H16 Z', 'rgba(255,255,255,0.84)', 'none'),
      L(15, 33.5, 33, 33.5, '#0b1422', 1.4),
    ],
  },
  armor: {
    theme: 'steel',
    draw: (sh) => [
      P('M13.5 8.5 L20 12.8 H28 L34.5 8.5 L41.5 16.8 L36.2 24 L34.2 39.5 H13.8 L11.8 24 L6.5 16.8 Z', sh.u('metal'), INK, 1.9),
      P('M16 15 H32 L30 31 H18 Z', sh.u('metalDark'), INK, 1.3),
      G('24,16.5 30.5,23 24,31 17.5,23', sh.u('cyan'), INK, 1.5),
      G('24,19 27.5,23 24,27.5 20.5,23', WHITE, 'none', 0, {opacity: '0.72'}),
      R(15.5, 33.2, 17, 4.2, sh.u('gold'), INK, 1.1, 1.3),
    ],
  },
  bracer: {
    theme: 'gold',
    draw: (sh) => [
      P('M13.8 10.5 H34.2 L37.5 37.5 H10.5 Z', sh.u('metal'), INK, 1.9),
      R(12.8, 14.5, 22.4, 5.2, sh.u('gold'), INK, 1.4, 1.5),
      R(11.8, 28, 24.4, 5.2, sh.u('gold'), INK, 1.4, 1.5),
      C(24, 23.8, 3.8, sh.u('cyan'), INK, 1.4),
      C(23, 22.8, 1.3, WHITE, 'none'),
    ],
  },
  gloves: {
    theme: 'physical',
    draw: (sh) => [
      R(13, 19, 22, 16, sh.u('copper'), INK, 5, 1.8),
      R(13.8, 10.5, 5, 11.2, sh.u('gold'), INK, 2.2, 1.6),
      R(19.8, 8.5, 5, 13.2, sh.u('gold'), INK, 2.2, 1.6),
      R(25.8, 9.5, 5, 12.2, sh.u('gold'), INK, 2.2, 1.6),
      R(31.8, 12.5, 5, 10.2, sh.u('gold'), INK, 2.2, 1.6),
      R(15, 34, 18, 6.2, sh.u('metalDark'), INK, 2, 1.6),
      R(19, 35.8, 10, 2.4, sh.u('cyan'), 'none', 1),
    ],
  },
  pants: {
    theme: 'steel',
    draw: (sh) => [
      P('M11.8 8.8 H36.2 L38.5 39.5 H27 L24 23 L21 39.5 H9.5 Z', sh.u('metalDark'), INK, 1.9),
      R(11.8, 8.8, 24.4, 5.2, sh.u('gold'), INK, 1.2, 1.5),
      R(11.5, 23.5, 8.5, 5.6, sh.u('metal'), INK, 1.5, 1.3),
      R(28, 23.5, 8.5, 5.6, sh.u('metal'), INK, 1.5, 1.3),
      L(13.5, 26.2, 18, 26.2, '#38f2ff', 1.3),
      L(30, 26.2, 34.5, 26.2, '#38f2ff', 1.3),
    ],
  },
  boots: {
    theme: 'physical',
    draw: (sh) => [
      P('M14.8 8.8 H27.2 L28.2 27.8 L39.5 31 C40.5 35 38.2 39.2 34 39.2 H11.8 L12.8 27.8 Z', sh.u('copper'), INK, 1.9),
      R(13.8, 11.8, 14.4, 4.6, sh.u('gold'), INK, 1.2, 1.4),
      P('M27 29.5 L37.5 32.2 L36 35 H27 Z', sh.u('metal'), INK, 1.2),
      R(11.8, 35.2, 26.4, 4.5, sh.u('metalDark'), INK, 1.5, 1.5),
    ],
  },

  // =========================================================================
  // 7 GEM RARITY CUTS (Multi-Faceted 3D Illuminated Cyber Crystals)
  // =========================================================================
  gem_common: {
    theme: 'common',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,7 37.5,24 24,41 10.5,24',
      table: '24,14 31,24 24,33 17,24',
      topFacet: '24,7 32,20 24,25 16,20',
      leftFacet: '10.5,24 16,20 24,41',
      rightFacet: '37.5,24 32,20 24,41',
      cHi: '#f8fafc', cMain: '#cbd5e1', cMid: '#8a99ad', cDark: '#475569', cRim: '#e2e8f0',
      glow: 'rgba(203,213,225,0.22)',
    }),
  },
  gem_fine: {
    theme: 'fine',
    draw: (sh) => gemCut3D(sh, {
      outer: '15.5,7.5 32.5,7.5 39.5,24 32.5,40.5 15.5,40.5 8.5,24',
      table: '18.5,14 29.5,14 33,24 29.5,34 18.5,34 15,24',
      topFacet: '15.5,7.5 32.5,7.5 28.5,18.5 19.5,18.5',
      leftFacet: '8.5,24 15.5,7.5 19.5,18.5 15.5,40.5',
      rightFacet: '39.5,24 32.5,7.5 28.5,18.5 32.5,40.5',
      cHi: '#c8ffe4', cMain: '#2ef296', cMid: '#12a866', cDark: '#064e32', cRim: '#88ffd0',
      glow: sh.u('bioBloom'),
    }),
  },
  gem_rare: {
    theme: 'rare',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,5.5 38.5,20 33.2,39.5 14.8,39.5 9.5,20',
      table: '24,13 32,21 29,32 19,32 16,21',
      topFacet: '24,5.5 32.5,19 24,24 15.5,19',
      leftFacet: '9.5,20 15.5,19 14.8,39.5',
      rightFacet: '38.5,20 32.5,19 33.2,39.5',
      cHi: '#e2feff', cMain: '#38f2ff', cMid: '#0096cc', cDark: '#053a6e', cRim: '#88f8ff',
      glow: sh.u('cyanBloom'),
    }),
  },
  gem_epic: {
    theme: 'epic',
    draw: (sh) => gemCut3D(sh, {
      outer: '14.5,6.5 33.5,6.5 41.5,16.5 41.5,31.5 33.5,41.5 14.5,41.5 6.5,31.5 6.5,16.5',
      table: '18,14 30,14 34,19 34,29 30,34 18,34 14,29 14,19',
      topFacet: '14.5,6.5 33.5,6.5 33,18 15,18',
      leftFacet: '6.5,16.5 15,18 14.5,41.5 6.5,31.5',
      rightFacet: '41.5,16.5 33,18 33.5,41.5 41.5,31.5',
      cHi: '#f6e4ff', cMain: '#c46bff', cMid: '#8a22df', cDark: '#3b096e', cRim: '#e2b0ff',
      glow: sh.u('energyBloom'),
    }),
  },
  gem_legendary: {
    theme: 'legendary',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,4.5 38.5,15.5 34.5,36.5 24,43.5 13.5,36.5 9.5,15.5',
      table: '24,12.5 32,18.5 29.5,31.5 24,35.5 18.5,31.5 16,18.5',
      topFacet: '24,4.5 32.5,16 24,25 15.5,16',
      leftFacet: '9.5,15.5 15.5,16 24,43.5 13.5,36.5',
      rightFacet: '38.5,15.5 32.5,16 24,43.5 34.5,36.5',
      cHi: '#fff3c4', cMain: '#ffb347', cMid: '#e86a14', cDark: '#7c2406', cRim: '#ffda88',
      glow: sh.u('goldBloom'),
      extra: [star4(34.5, 12.5, 4.0, 1.2, '#fff8cc', 'none')],
    }),
  },
  gem_mythic: {
    theme: 'mythic',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,5.5 39.5,14 39.5,29.5 24,43.5 8.5,29.5 8.5,14',
      table: '24,13 33,18 33,27 24,34 15,27 15,18',
      topFacet: '24,5.5 34.5,15 24,24 13.5,15',
      leftFacet: '8.5,14 13.5,15 24,43.5 8.5,29.5',
      rightFacet: '39.5,14 34.5,15 24,43.5 39.5,29.5',
      cHi: '#ffe0ea', cMain: '#ff3366', cMid: '#c40e42', cDark: '#52041d', cRim: '#ff8ca8',
      glow: sh.u('crimsonBloom'),
      extra: [star4(24, 24, 5.8, 1.8, '#fff4b8', INK, 0.9)],
    }),
  },
  gem_supreme: {
    theme: 'supreme',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,3.8 37.5,10.5 42.5,24 37.5,37.5 24,44.2 10.5,37.5 5.5,24 10.5,10.5',
      table: '24,12.5 32.5,24 24,35.5 15.5,24',
      topFacet: '24,3.8 33.5,14 24,24 14.5,14',
      leftFacet: '5.5,24 14.5,14 24,44.2 10.5,37.5',
      rightFacet: '42.5,24 33.5,14 24,44.2 37.5,37.5',
      cHi: '#fffad0', cMain: '#ffe055', cMid: '#ff3366', cDark: '#4a0c66', cRim: '#38f2ff',
      glow: sh.u('goldBloom'),
      extra: [
        G('24,13 31.8,24 24,35 16.2,24', sh.u('cyan'), INK, 1.3),
        G('24,17 28,24 24,31 20,24', WHITE, 'none', 0, {opacity: '0.88'}),
        star4(36.5, 10.5, 4.5, 1.4, '#fff8c4', 'none'),
      ],
    }),
  },

  // =========================================================================
  // 8 CURRENCIES (3D Cyber-Luxe Resources)
  // =========================================================================
  coins: {
    theme: 'gold',
    draw: (sh) => [
      C(24, 24, 17, sh.u('goldBloom'), 'none', 0, {opacity: '0.52'}),
      // 3D beveled edge thickness
      C(25.2, 25.4, 14.8, sh.u('goldDeep'), INK, 1.7),
      C(23.6, 23.6, 14.8, sh.u('gold'), INK, 1.9),
      C(23.6, 23.6, 10.6, sh.u('goldDeep'), '#fff4ba', 1.3),
      R(21.1, 15.6, 5, 16, '#fff4ba', INK, 1.4, 1.3),
      star4(33, 13, 3.6, 1.1, WHITE, 'none'),
    ],
  },
  blueprints: {
    theme: 'rare',
    draw: (sh) => {
      const bpG = sh.lin('bpg', 0, 0, 1, 1, [[0, '#2a80d8'], [55, '#12468a'], [100, '#09224a']]);
      return [
        R(8.5, 9.5, 31, 29, bpG, INK, 3, 1.9),
        R(12.5, 13.5, 23, 21, 'none', '#38f2ff', 1.4, 1.2),
        L(16.5, 19.5, 31.5, 19.5, '#cffcff', 1.5),
        L(16.5, 25.5, 27.5, 25.5, '#cffcff', 1.5),
        L(16.5, 30.5, 23, 30.5, '#7cf4ff', 1.3),
        C(29.5, 28, 3.5, sh.u('gold'), INK, 1.2),
        C(28.5, 27, 1.1, WHITE, 'none'),
      ];
    },
  },
  manuals: {
    theme: 'emerald',
    draw: (sh) => [
      R(10.5, 7.5, 27, 33, sh.u('bio'), INK, 3.4, 1.9),
      R(10.5, 7.5, 6.5, 33, '#0a482c', INK, 2, 1.6),
      R(19.5, 13.5, 13.5, 8.2, sh.u('gold'), INK, 1.5, 1.4),
      L(19.5, 27, 33.2, 27, '#d4ffea', 1.9),
      L(19.5, 32.2, 30, 32.2, '#8affcb', 1.8),
      P('M18 9 H35', 'none', 'rgba(255,255,255,0.45)', 1.2),
    ],
  },
  forgingStones: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 24, 16, sh.u('fireBloom'), 'none', 0, {opacity: '0.58'}),
      G('13.5,12.5 28,7.5 39.5,17.5 35.5,36.5 18,40.5 8.5,28', sh.u('copper'), INK, 1.9),
      G('17.5,15.5 28.2,11.5 34.5,20 27.2,31.5 15.8,27', sh.u('fire'), INK, 1.4),
      P('M14 20 L22 23 L29 18 M22 23 L25 32', 'none', '#fff4a8', 1.3),
      star4(26, 19.5, 4.6, 1.4, WHITE, 'none'),
    ],
  },
  washSolvent: {
    theme: 'epic',
    draw: (sh) => [
      C(24, 29, 15, sh.u('energyBloom'), 'none', 0, {opacity: '0.62'}),
      R(18.5, 6.5, 11, 6.2, sh.u('chrome'), INK, 1.6, 1.6),
      P('M18.8 12.8 L11.5 29 C9.5 35.2 13.8 40.5 20 40.5 H28 C34.2 40.5 38.5 35.2 36.5 29 L29.2 12.8 Z', sh.u('energy'), INK, 1.9),
      P('M13.5 30.5 H34.5 C35.5 34.8 32.2 38.2 28 38.2 H20 C15.8 38.2 12.5 34.8 13.5 30.5 Z', '#f4b8ff', 'none', 0, {opacity: '0.82'}),
      P('M18 16 L14.2 27.5', 'none', 'rgba(255,255,255,0.68)', 1.8),
      C(21.5, 27, 2.2, WHITE, 'none'),
      C(27.5, 33, 1.4, '#38f2ff', 'none'),
    ],
  },
  wallMats: {
    theme: 'steel',
    draw: (sh) => [
      R(7.5, 27, 15.5, 10.5, sh.u('metal'), INK, 1.6, 1.7),
      R(25, 27, 15.5, 10.5, sh.u('metalDark'), INK, 1.6, 1.7),
      R(15.8, 16, 16.4, 10.2, sh.u('chrome'), INK, 1.6, 1.7),
      R(10.5, 8.5, 27, 6.2, sh.u('gold'), INK, 1.5, 1.6),
      L(13, 11.6, 35, 11.6, '#fff8cc', 1.1, {opacity: '0.7'}),
    ],
  },
  keys: {
    theme: 'gold',
    draw: (sh) => [
      C(16, 20, 12, sh.u('goldBloom'), 'none', 0, {opacity: '0.5'}),
      C(16, 20, 8.2, sh.u('gold'), INK, 1.9),
      C(16, 20, 3.3, '#221204', '#38f2ff', 1.3),
      R(23, 17.8, 17.5, 4.6, sh.u('gold'), INK, 1.2, 1.7),
      R(31, 22, 3.6, 7.2, sh.u('goldDeep'), INK, 1, 1.5),
      R(36.2, 22, 3.6, 5.6, sh.u('goldDeep'), INK, 1, 1.5),
      L(24.5, 19.2, 38.5, 19.2, '#fff8d4', 1.1),
    ],
  },
  diamonds: {
    theme: 'rare',
    draw: (sh) => [
      C(24, 24, 17, sh.u('cyanBloom'), 'none', 0, {opacity: '0.62'}),
      G('13.5,9.5 34.5,9.5 42.5,20 24,40.8 5.5,20', sh.u('cyan'), INK, 1.9),
      G('13.5,9.5 34.5,9.5 29.2,20 18.8,20', '#ebfeff', 'none', 0, {opacity: '0.92'}),
      G('5.5,20 18.8,20 24,40.8', '#14a6dc', 'none', 0, {opacity: '0.86'}),
      G('42.5,20 29.2,20 24,40.8', '#085294', 'none', 0, {opacity: '0.9'}),
      L(5.5, 20, 42.5, 20, INK, 1.4),
      star4(17, 13, 3.4, 1.0, WHITE, 'none'),
    ],
  },

  // =========================================================================
  // 10 BASTION WALL SKILLS (Cyber Fortress Hardware + Neon VFX)
  // =========================================================================
  shockwave: {
    theme: 'gold',
    draw: (sh) => [
      R(7.5, 34, 33, 7.2, sh.u('metal'), INK, 2, 1.7),
      R(10, 35.8, 28, 2, sh.u('gold'), 'none', 0.8),
      P('M12 28.5 Q24 18 36 28.5', 'none', '#ffe866', 3.2),
      P('M7.5 21 Q24 6.5 40.5 21', 'none', '#ff8c2c', 3.0),
      P('M15 24 Q24 16.5 33 24', 'none', WHITE, 1.3, {opacity: '0.78'}),
    ],
  },
  reinforced_armor: {
    theme: 'steel',
    draw: (sh) => [
      P('M24 6.5 L38.5 12.8 V25 C38.5 34.2 31.2 39.5 24 42.5 C16.8 39.5 9.5 34.2 9.5 25 V12.8 Z', sh.u('metal'), INK, 1.9),
      P('M24 11.5 L33.5 15.8 V24.2 C33.5 30.2 29.2 34.2 24 37.2 C18.8 34.2 14.5 30.2 14.5 24.2 V15.8 Z', sh.u('chrome'), INK, 1.4),
      R(21.5, 16.8, 5, 14.4, sh.u('cyan'), INK, 1, 1.1),
      R(16.8, 21.5, 14.4, 5, sh.u('cyan'), INK, 1, 1.1),
    ],
  },
  fire_moat: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 26, 17, sh.u('fireBloom'), 'none', 0, {opacity: '0.66'}),
      R(6.8, 33, 34.4, 8.2, sh.u('metalDark'), INK, 2, 1.7),
      P('M8.8 33 C7.8 22.8 13 17.5 16 22.8 C19 13.5 24 9.5 26.2 19.8 C30.2 13.5 35.2 17.8 34.2 24 C38.2 21.8 40.2 27.8 39.2 33 Z', sh.u('fire'), INK, 1.8),
      P('M14.8 32 C14.8 25.8 18.8 22.8 22 26.8 C24 20.8 28.2 21.8 30 26.8 C33 24.8 34.2 28.8 33.2 32 Z', '#fff288', 'none'),
    ],
  },
  frag_mines: {
    theme: 'crimson',
    draw: (sh) => [
      C(24, 15, 11, sh.u('fireBloom'), 'none', 0, {opacity: '0.64'}),
      E(24, 30.5, 14.5, 8.2, sh.u('metalDark'), INK, 1.9),
      E(24, 27.2, 11.2, 5.6, sh.u('metal'), INK, 1.5),
      C(24, 25, 4.0, sh.u('crimson'), INK, 1.3),
      C(23, 24, 1.3, WHITE, 'none'),
      star4(24, 11.8, 5.5, 1.7, '#ffe066', INK, 1.0),
    ],
  },
  interceptor_missile: {
    theme: 'fire',
    draw: (sh) => [
      C(14, 34, 11, sh.u('fireBloom'), 'none', 0, {opacity: '0.68'}),
      P('M11 37 Q15.5 32.5 19.5 28.5', 'none', '#ffd258', 3.6),
      G('9.5,27 16.2,29 14,35.5', sh.u('fire'), INK, 1.3),
      ...ordnance3D(26.5, 21.5, -45, 26.5, 4.6, sh.u('chrome'), sh.u('crimson')),
    ],
  },
  deflect_ranged: {
    theme: 'ice',
    draw: (sh) => [
      C(22, 24, 15, sh.u('cyanBloom'), 'none', 0, {opacity: '0.45'}),
      P('M16.5 8.5 Q31.5 24 16.5 39.5', 'none', '#38f2ff', 4.4),
      P('M17.2 11 Q29.5 24 17.2 37', 'none', WHITE, 1.5, {opacity: '0.82'}),
      P('M38.5 13.5 L25 23 L38.5 33.5', 'none', '#ffe858', 2.8),
      G('40.5,34.5 32,35.5 37,28', sh.u('gold'), INK, 1.3),
    ],
  },
  emergency_shield: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 17, sh.u('cyanBloom'), 'none', 0, {opacity: '0.62'}),
      C(24, 24, 15.2, 'rgba(56,242,255,0.22)', '#38f2ff', 2.2),
      G('24,10.5 35.5,17 35.5,31 24,37.5 12.5,31 12.5,17', 'rgba(180,250,255,0.34)', '#e8feff', 1.6),
      star4(24, 24, 5.6, 1.8, WHITE, 'none'),
    ],
  },
  repair_drone: {
    theme: 'emerald',
    draw: (sh) => [
      C(24, 25, 16, sh.u('bioBloom'), 'none', 0, {opacity: '0.5'}),
      R(12.8, 16, 22.4, 18.2, sh.u('bio'), INK, 5, 1.9),
      R(21.4, 19.2, 5.2, 11.8, WHITE, 'none', 1.1),
      R(18.1, 22.5, 11.8, 5.2, WHITE, 'none', 1.1),
      L(9.5, 11.8, 20.5, 11.8, '#88ffd0', 2.6),
      L(27.5, 11.8, 38.5, 11.8, '#88ffd0', 2.6),
      L(15, 12.5, 15, 16, '#c4d8e8', 1.8),
      L(33, 12.5, 33, 16, '#c4d8e8', 1.8),
    ],
  },
  electric_fence: {
    theme: 'electric',
    draw: (sh) => [
      R(8.5, 9.5, 5.4, 30.5, sh.u('metal'), INK, 1.5, 1.7),
      R(34.1, 9.5, 5.4, 30.5, sh.u('metal'), INK, 1.5, 1.7),
      C(11.2, 10, 2.4, sh.u('volt'), INK, 1.1),
      C(36.8, 10, 2.4, sh.u('volt'), INK, 1.1),
      P('M14 16 L21 12.8 L26 19.2 L34 15', 'none', '#ffe84d', 2.8),
      P('M14 27.5 L22 24 L27 30.5 L34 26', 'none', '#38f2ff', 2.8),
      P('M14 16 L21 12.8 L26 19.2 L34 15', 'none', WHITE, 1.0, {opacity: '0.85'}),
    ],
  },
  warp_counter: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 17, sh.u('energyBloom'), 'none', 0, {opacity: '0.64'}),
      E(24, 24, 14.5, 16.5, 'rgba(207,110,255,0.28)', '#d878ff', 2.2),
      E(24, 24, 8.5, 10.5, 'rgba(56,242,255,0.4)', '#38f2ff', 1.8),
      P('M24 34.5 L24 13.5 M17.5 20 L24 13.5 L30.5 20', 'none', WHITE, 2.5),
    ],
  },

  // =========================================================================
  // 6 DAMAGE ELEMENTS + AIR/GROUND + 3D CRATES + PATROL CAR
  // =========================================================================
  physical: {
    theme: 'physical',
    draw: (sh) => [
      ...ordnance3D(24, 23.5, -45, 25, 4.9, sh.u('gold'), '#fff6cc'),
      L(9.5, 38.5, 21.5, 38.5, '#ffb347', 2.5),
    ],
  },
  fire: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 27, 16, sh.u('fireBloom'), 'none', 0, {opacity: '0.68'}),
      P('M24 41.5 C13.5 41.5 9.5 31 13.8 22.8 C16.8 26 19 17.8 22 13.8 C23 18 26 8.8 28.2 6.5 C30.2 14.8 34.2 17 36.2 23 C39.2 21 39.2 31 36.2 36.2 C33.2 40.2 29 41.5 24 41.5 Z', sh.u('fire'), INK, 1.9),
      P('M24 38.2 C18 38.2 17 31 20 26 C22 28 24 21 26.2 19 C28.2 24 31 25 31 31 C31 36 28 38.2 24 38.2 Z', '#fff288', 'none'),
    ],
  },
  ice: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 16, sh.u('cyanBloom'), 'none', 0, {opacity: '0.58'}),
      G('24,5.5 34.5,24 24,42.5 13.5,24', sh.u('ice'), INK, 1.9),
      G('24,8 24,40 16,24', 'rgba(255,255,255,0.74)', 'none'),
      L(10, 24, 38, 24, WHITE, 2.0),
    ],
  },
  electric: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 24, 16, sh.u('voltBloom'), 'none', 0, {opacity: '0.64'}),
      G('29.5,4.5 12.5,25 22,25 16.5,43.5 36.5,21 26,21', sh.u('volt'), INK, 1.9),
      G('27.2,9.8 17.8,23 24,23 20.8,36.2 31.2,22.8 25,22.8', WHITE, 'none'),
    ],
  },
  wind: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 24, 16, sh.u('bioBloom'), 'none', 0, {opacity: '0.45'}),
      P('M8.5 17.5 H30 C35.5 17.5 35.5 10.5 30 10.5 C26 10.5 25 13.8 26 15', 'none', '#2ef296', 3.2),
      P('M6.5 25 H36.5 C41.5 25 41.5 32.2 36.5 32.2 C32.5 32.2 31.2 29 32.2 28', 'none', '#a4ffdc', 3.2),
      P('M12 32.5 H26.5', 'none', '#38f2ff', 2.8),
    ],
  },
  energy: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 16, sh.u('energyBloom'), 'none', 0, {opacity: '0.68'}),
      C(24, 24, 13.2, 'rgba(207,110,255,0.28)', '#e094ff', 1.8),
      star4(24, 24, 13.4, 4.4, sh.u('energy'), INK, 1.5),
      C(24, 24, 4.2, WHITE, 'none'),
    ],
  },
  layer_air: {
    theme: 'ice',
    draw: (sh) => [
      P('M5.8 27 Q16 13.5 24 22 Q32 13.5 42.2 27 Q31 24 24 31.5 Q17 24 5.8 27 Z', sh.u('cyan'), INK, 1.9),
      P('M11 24.5 Q18 18 24 23.5 Q30 18 37 24.5', 'none', WHITE, 1.2, {opacity: '0.78'}),
    ],
  },
  layer_ground: {
    theme: 'physical',
    draw: (sh) => [
      R(7.5, 29, 33, 8.2, sh.u('copper'), INK, 2, 1.8),
      P('M14.5 29 L19 14.5 H29 L33.5 29', sh.u('gold'), INK, 1.7),
      L(10, 33, 38, 33, '#2b160a', 1.4),
    ],
  },
  crate_ordinary: {
    theme: 'rare',
    draw: (sh) => [
      C(24, 24, 16, sh.u('cyanBloom'), 'none', 0, {opacity: '0.46'}),
      // 3D beveled cyber supply crate
      P('M8.5 14.5 H39.5 L38 38.5 H10 Z', sh.u('metal'), INK, 1.9),
      P('M7.5 13 H40.5 L39.5 22.5 H8.5 Z', sh.u('cyan'), INK, 1.8),
      R(19.5, 18.5, 9, 9.5, sh.u('gold'), INK, 2, 1.5),
      C(24, 23.2, 1.8, '#0b1628', 'none'),
      L(11, 16, 37, 16, 'rgba(255,255,255,0.65)', 1.3),
    ],
  },
  crate_radiant: {
    theme: 'legendary',
    draw: (sh) => [
      C(24, 24, 18, sh.u('goldBloom'), 'none', 0, {opacity: '0.72'}),
      P('M7.8 13.5 H40.2 L38.5 39.5 H9.5 Z', sh.u('goldDeep'), INK, 1.9),
      P('M6.8 11.8 H41.2 L40.2 22.5 H7.8 Z', sh.u('gold'), INK, 1.8),
      G('24,17.5 29.8,24 24,31.5 18.2,24', sh.u('cyan'), INK, 1.5),
      G('24,20 27,24 24,28 21,24', WHITE, 'none', 0, {opacity: '0.82'}),
      star4(37.5, 10.5, 4.6, 1.4, '#fff8c4', 'none'),
    ],
  },
  patrol_car: {
    theme: 'emerald',
    draw: (sh) => [
      // Underglow neon strip
      E(24, 37.5, 16, 2.8, 'rgba(56,242,255,0.34)', 'none'),
      R(8.5, 19, 31, 14, sh.u('bio'), INK, 4, 1.8),
      P('M14.5 19 L17.5 11.5 H30.5 L33.5 19 Z', sh.u('cyan'), INK, 1.7),
      P('M18.5 13 H26 L24 17.5 H17.5 Z', 'rgba(255,255,255,0.62)', 'none'),
      // Emergency Vice lightbar (red + cyan)
      R(20, 8.5, 4, 3, '#ff3366', INK, 0.8, 1.1),
      R(24, 8.5, 4, 3, '#38f2ff', INK, 0.8, 1.1),
      C(15.8, 34, 4.7, sh.u('metalDark'), '#d8ecf8', 1.6),
      C(32.2, 34, 4.7, sh.u('metalDark'), '#d8ecf8', 1.6),
      C(15.8, 34, 1.6, '#38f2ff', 'none'),
      C(32.2, 34, 1.6, '#38f2ff', 'none'),
    ],
  },

  // =========================================================================
  // 18 REGULAR ZOMBIES + MINI_RUSHER (3D Bio-Cyber Mutants)
  // =========================================================================
  walker: {
    theme: 'zombie',
    draw: (sh) => zombieBust3D(sh, {
      hi: '#aef894', skin: '#68b862', shade: '#316a34', deep: '#142e18', rim: '#38f2ff',
    }),
  },
  hyena: {
    theme: 'zombie',
    draw: (sh) => [
      G('11.5,18.5 9.5,7.5 20.5,13.8', sh.u('copper'), INK, 1.7),
      G('36.5,18.5 38.5,7.5 27.5,13.8', sh.u('copper'), INK, 1.7),
      ...zombieBust3D(sh, {
        hi: '#e8b684', skin: '#b87c4c', shade: '#6e4224', deep: '#301a0e',
        rim: '#ffb347', eye: '#ff3852', eyeGlow: 'rgba(255,56,82,0.52)', r: 11.2, cy: 27,
      }),
    ],
  },
  heavy: {
    theme: 'zombie',
    draw: (sh) => zombieBust3D(sh, {
      hi: '#8ec492', skin: '#54825a', shade: '#2a4c30', deep: '#122416',
      rim: '#ffb347', r: 14.2, cy: 26.5,
      extras: [
        R(11.5, 9.5, 25, 5.4, sh.u('metal'), INK, 2, 1.6),
        R(19, 10.8, 10, 2.2, '#ffb347', 'none', 0.8),
      ],
    }),
  },
  twohead: {
    theme: 'zombie',
    draw: (sh) => {
      const h1 = sh.rad('th1', 35, 28, 70, [[0, '#aef496'], [45, '#68ae5c'], [100, '#224a26']]);
      const h2 = sh.rad('th2', 35, 28, 70, [[0, '#bcf89e'], [45, '#76bc68'], [100, '#28542c']]);
      return [
        C(16.8, 25, 9.6, h1, INK, 1.8),
        C(31.2, 25, 9.6, h2, INK, 1.8),
        C(14.5, 23, 2.3, '#ffe858', INK, 1.1),
        C(29, 23, 2.3, '#ffe858', INK, 1.1),
        C(34.2, 23, 2.3, '#ffe858', INK, 1.1),
        R(12.5, 29, 8.2, 3.2, '#240c14', INK, 1.1, 1.1),
        R(27.2, 29, 8.2, 3.2, '#240c14', INK, 1.1, 1.1),
        P('M34 17.5 A8 8 0 0 1 38 25', 'none', '#38f2ff', 1.1, {opacity: '0.68'}),
      ];
    },
  },
  crow: {
    theme: 'ice',
    draw: (sh) => [
      P('M5.5 22 Q15 10.5 24 20 Q33 10.5 42.5 22 Q34 26.5 24 24.5 Q14 26.5 5.5 22 Z', sh.u('metalDark'), INK, 1.9),
      P('M9 21 Q16 14 23 19.5', 'none', '#38f2ff', 1.1, {opacity: '0.65'}),
      C(24, 23, 7.2, sh.u('metal'), INK, 1.7),
      G('24,26 28.4,33.5 19.6,33.5', sh.u('gold'), INK, 1.5),
      C(21.4, 21.5, 1.9, '#ff3366', 'none'),
      C(26.6, 21.5, 1.9, '#ff3366', 'none'),
    ],
  },
  wasp: {
    theme: 'electric',
    draw: (sh) => [
      E(13.5, 16.8, 8.5, 4.2, 'rgba(150,248,255,0.52)', '#38f2ff', 1.3, 'rotate(-28 13.5 16.8)'),
      E(34.5, 16.8, 8.5, 4.2, 'rgba(150,248,255,0.52)', '#38f2ff', 1.3, 'rotate(28 34.5 16.8)'),
      E(24, 27, 9.2, 12.2, sh.u('volt'), INK, 1.9),
      R(15.8, 22.8, 16.4, 3.2, '#10141c', 'none', 0.6),
      R(16.8, 29, 14.4, 3.2, '#10141c', 'none', 0.6),
      G('20.8,38.2 27.2,38.2 24,44.5', sh.u('bio'), INK, 1.4),
    ],
  },
  basketball: {
    theme: 'fire',
    draw: (sh) => [
      ...zombieBust3D(sh, {
        hi: '#a8f28e', skin: '#64ae5c', shade: '#2d6230', deep: '#142e18',
        rim: '#ffb347', r: 10.4, cy: 21.5,
      }),
      C(34, 34, 7.8, sh.u('fire'), INK, 1.7),
      L(26.8, 34, 41.2, 34, INK, 1.2),
      L(34, 26.8, 34, 41.2, INK, 1.2),
      C(31.8, 31.6, 2.0, 'rgba(255,255,255,0.42)', 'none'),
    ],
  },
  tennis: {
    theme: 'emerald',
    draw: (sh) => [
      ...zombieBust3D(sh, {
        hi: '#aaf494', skin: '#68b464', shade: '#306636', deep: '#142e1a',
        rim: '#2ef296', r: 10.4, cy: 22.5,
      }),
      C(34, 33, 6.8, sh.u('bio'), INK, 1.7),
      P('M29.8 29 Q34 33 29.8 37', 'none', WHITE, 1.4),
      P('M38.2 29 Q34 33 38.2 37', 'none', WHITE, 1.4),
    ],
  },
  antenna: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 7.5, 6.5, sh.u('voltBloom'), 'none', 0, {opacity: '0.78'}),
      L(24, 6.5, 24, 16.5, sh.u('chrome'), 2.4),
      C(24, 7, 3.4, sh.u('volt'), INK, 1.3),
      ...zombieBust3D(sh, {
        hi: '#9ef2cc', skin: '#589c78', shade: '#265640', deep: '#102820',
        rim: '#ffe84d', eye: '#38f2ff', eyeGlow: 'rgba(56,242,255,0.52)', r: 11, cy: 28,
      }),
    ],
  },
  shield: {
    theme: 'steel',
    draw: (sh) => [
      ...zombieBust3D(sh, {
        hi: '#9ce88c', skin: '#5ca058', shade: '#2a5a2c', deep: '#122a16',
        rim: '#38f2ff', r: 9.8, cy: 19.5,
      }),
      R(11.8, 23, 24.4, 18.2, sh.u('metal'), INK, 3.4, 1.9),
      R(15.8, 26, 16.4, 5.2, sh.u('cyan'), INK, 1.5, 1.4),
      P('M17.5 27.2 H24 L22 30 H17 Z', 'rgba(255,255,255,0.72)', 'none'),
    ],
  },
  armored: {
    theme: 'steel',
    draw: (sh) => [
      R(10.8, 9.8, 26.4, 28.4, sh.u('metal'), INK, 7, 1.9),
      R(15.8, 17.8, 16.4, 6.2, sh.u('fire'), INK, 2, 1.5),
      R(14.8, 28, 18.4, 5.2, sh.u('chrome'), INK, 1.5, 1.4),
      L(16, 13.5, 32, 13.5, 'rgba(255,255,255,0.42)', 1.3),
      star4(36.2, 11.8, 4.2, 1.3, '#38f2ff', 'none'),
    ],
  },
  bandage: {
    theme: 'emerald',
    draw: (sh) => zombieBust3D(sh, {
      hi: '#fffcf0', skin: '#dcd2b8', shade: '#9e9278', deep: '#4c4638',
      rim: '#2ef296', eye: '#2ef296', eyeGlow: 'rgba(46,242,150,0.52)', r: 12, cy: 26,
      extras: [
        L(12.8, 21, 35.2, 24, '#8c8068', 1.6),
        R(21.4, 8.8, 5.2, 9.2, sh.u('crimson'), INK, 1, 1.2),
        R(19.4, 10.8, 9.2, 5.2, sh.u('crimson'), INK, 1, 1.2),
      ],
    }),
  },
  flame: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 18, 16, sh.u('fireBloom'), 'none', 0, {opacity: '0.68'}),
      P('M11.5 22.5 C12.8 10.5 20 6.5 24 12 C28 5.5 35.2 10.5 36.5 22.5 Z', sh.u('fire'), INK, 1.7),
      ...zombieBust3D(sh, {
        hi: '#ff8a54', skin: '#c44224', shade: '#6e1c10', deep: '#300a08',
        rim: '#ffe84d', eye: '#fff066', eyeGlow: 'rgba(255,240,102,0.58)', r: 11, cy: 28,
      }),
    ],
  },
  lizard: {
    theme: 'electric',
    draw: (sh) => {
      const lizG = sh.rad('liz', 34, 28, 72, [[0, '#88ffd8'], [45, '#369a82'], [100, '#123e36']]);
      return [
        G('9.5,20 18,11.8 30,11.8 38.5,20 32.2,36.5 15.8,36.5', lizG, INK, 1.9),
        C(18, 22.2, 3.0, sh.u('volt'), INK, 1.3),
        C(30, 22.2, 3.0, sh.u('volt'), INK, 1.3),
        G('26.2,6.5 19.8,16 25,16 21.8,23.5 29.2,14 24,14', sh.u('volt'), INK, 1.2),
      ];
    },
  },
  frostbeast: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 16, sh.u('cyanBloom'), 'none', 0, {opacity: '0.52'}),
      G('9.5,33.5 12.8,14.8 24,7.5 35.2,14.8 38.5,33.5 30,39.5 18,39.5', sh.u('ice'), INK, 1.9),
      G('15.8,15.8 24,10.8 32.2,15.8 28.2,28.2 19.8,28.2', '#e0fcff', INK, 1.3),
      C(19, 25, 2.5, '#0a2238', '#38f2ff', 0.9),
      C(29, 25, 2.5, '#0a2238', '#38f2ff', 0.9),
    ],
  },
  berserker: {
    theme: 'crimson',
    draw: (sh) => [
      ...zombieBust3D(sh, {
        hi: '#f28a86', skin: '#b44848', shade: '#661c22', deep: '#2c0a10',
        rim: '#ff3366', eye: '#ff3366', eyeGlow: 'rgba(255,51,102,0.58)', r: 10.8, cy: 21.5,
      }),
      R(7.5, 31, 33, 7.2, sh.u('chrome'), INK, 2, 1.7),
      R(7.5, 31, 10.5, 7.2, sh.u('crimson'), INK, 2, 1.5),
    ],
  },
  splitter: {
    theme: 'energy',
    draw: (sh) => {
      const sp1 = sh.rad('sp1', 34, 28, 70, [[0, '#e6b8ff'], [45, '#9658d8'], [100, '#361262']]);
      const sp2 = sh.rad('sp2', 34, 28, 70, [[0, '#f2ccff'], [45, '#b26ef0'], [100, '#441678']]);
      const sp3 = sh.rad('sp3', 34, 28, 70, [[0, '#c8ffd0'], [45, '#58d868'], [100, '#185424']]);
      return [
        C(15.8, 22, 8.6, sp1, INK, 1.8),
        C(32.2, 26, 8.6, sp2, INK, 1.8),
        C(22, 34.2, 6.6, sp3, INK, 1.6),
        C(14.8, 21, 2.1, '#fff478', 'none'),
        C(32.2, 25, 2.1, '#fff478', 'none'),
      ];
    },
  },
  burrower: {
    theme: 'physical',
    draw: (sh) => [
      E(24, 36.2, 16.4, 5.2, '#4a321e', INK, 1.7),
      P('M13.5 35.5 C13.5 15.5 18 9.5 24 9.5 C30 9.5 34.5 15.5 34.5 35.5 Z', sh.u('copper'), INK, 1.9),
      C(24, 21, 5.8, '#260a0e', INK, 1.5),
      star4(24, 21, 4.5, 1.6, sh.u('ivory'), 'none'),
    ],
  },
  mini_rusher: {
    theme: 'zombie',
    draw: (sh) => zombieBust3D(sh, {
      hi: '#d4ff96', skin: '#86d658', shade: '#407c28', deep: '#1a3812',
      rim: '#ff3366', eye: '#ff3858', eyeGlow: 'rgba(255,56,88,0.52)', r: 8.6, cy: 27,
      extras: [
        L(7, 22, 13, 24, '#38f2ff', 1.4),
        L(7, 29, 13, 28, '#38f2ff', 1.4),
      ],
    }),
  },

  // =========================================================================
  // 11 ICONIC BOSSES (3D Threat Portraits with Rim Lighting & Glow Cores)
  // =========================================================================
  boss_corpse_ball: {
    theme: 'boss',
    draw: (sh) => {
      const cb = sh.rad('cb', 34, 28, 72, [[0, '#b4c892'], [48, '#6e8256'], [100, '#26301c']]);
      return [
        C(24, 25, 17.5, sh.u('crimsonBloom'), 'none', 0, {opacity: '0.48'}),
        C(24, 25, 15.6, cb, INK, 2.0),
        C(16.8, 20, 5.4, '#92a872', INK, 1.4),
        C(31.2, 21, 5.4, '#809662', INK, 1.4),
        C(24, 30.2, 5.8, '#667a4e', INK, 1.4),
        C(16.8, 19, 2.2, '#ff3366', 'none'),
        C(31.2, 20, 2.2, '#ff3366', 'none'),
        C(24, 29.2, 2.4, '#ffe852', 'none'),
      ];
    },
  },
  boss_glutton: {
    theme: 'boss',
    draw: (sh) => {
      const gl = sh.rad('gl', 35, 28, 70, [[0, '#cc8ca0'], [48, '#8a4c5e'], [100, '#361420']]);
      return [
        C(24, 25, 15.4, gl, INK, 2.0),
        C(17.8, 16.8, 2.8, '#ffe852', INK, 1.2),
        C(30.2, 16.8, 2.8, '#ffe852', INK, 1.2),
        P('M11.5 25.8 Q24 41.8 36.5 25.8 Z', '#280610', INK, 1.8),
        G('14.8,26.8 18,32.5 21,26.8 24,33.5 27,26.8 30,32.5 33.2,26.8', sh.u('ivory'), 'none'),
      ];
    },
  },
  boss_abyssal: {
    theme: 'ice',
    draw: (sh) => {
      const ab = sh.rad('ab', 34, 26, 72, [[0, '#5ef2ff'], [45, '#186c8e'], [100, '#072236']]);
      return [
        C(24, 22, 16.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.52'}),
        P('M9.5 38.5 Q12 28 18 30 M38.5 38.5 Q36 28 30 30 M15.5 40.5 Q24 32 32.5 40.5', 'none', '#28c4dc', 3.4),
        C(24, 21, 13.2, ab, INK, 2.0),
        C(17.8, 19, 3.4, '#78ffe4', INK, 1.3),
        C(30.2, 19, 3.4, '#78ffe4', INK, 1.3),
        R(17.8, 26, 12.4, 4.2, '#081c2c', INK, 1.5, 1.3),
      ];
    },
  },
  boss_troll: {
    theme: 'emerald',
    draw: (sh) => zombieBust3D(sh, {
      hi: '#88f2a2', skin: '#429658', shade: '#1e5832', deep: '#0c2618',
      rim: '#ffb347', eye: '#ff3366', eyeGlow: 'rgba(255,51,102,0.55)', r: 13.6, cy: 26,
      extras: [
        G('13.8,32.5 10.5,23.5 18.2,31.2', sh.u('ivory'), INK, 1.4),
        G('34.2,32.5 37.5,23.5 29.8,31.2', sh.u('ivory'), INK, 1.4),
      ],
    }),
  },
  boss_harvester: {
    theme: 'steel',
    draw: (sh) => [
      R(10.8, 9.8, 26.4, 16.4, sh.u('metal'), INK, 4, 1.9),
      R(15.8, 14.8, 16.4, 5.2, sh.u('crimson'), INK, 2, 1.4),
      G('11.8,26 36.2,26 24,42.5', sh.u('chrome'), INK, 1.9),
      L(15.8, 30.2, 32.2, 30.2, INK, 1.6),
      L(18.8, 35.2, 29.2, 35.2, INK, 1.6),
    ],
  },
  boss_elem_breaker: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 17, sh.u('energyBloom'), 'none', 0, {opacity: '0.6'}),
      G('24,5.5 40.5,18 34.5,39.5 13.5,39.5 7.5,18', '#2a1444', INK, 2.0),
      G('24,11.5 34.5,20 30.2,34.5 17.8,34.5 13.5,20', sh.u('energy'), INK, 1.5),
      C(24, 24, 5.4, WHITE, INK, 1.5),
      L(12.5, 12.5, 35.5, 35.5, '#ff3366', 2.8),
    ],
  },
  boss_flame_overlord: {
    theme: 'fire',
    draw: (sh) => {
      const fl = sh.rad('fl', 36, 28, 72, [[0, '#ff8848'], [45, '#b82414'], [100, '#44080a']]);
      return [
        C(24, 22, 17.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.68'}),
        G('11.8,18.2 9.5,5.5 19,14 24,4.5 29,14 38.5,5.5 36.2,18.2', sh.u('gold'), INK, 1.8),
        C(24, 27, 13.8, fl, INK, 2.0),
        G('15.8,24 22.2,26.2 18,29.5', '#fff478', 'none'),
        G('32.2,24 25.8,26.2 30,29.5', '#fff478', 'none'),
        R(16.8, 32, 14.4, 4.6, sh.u('gold'), INK, 1.5, 1.4),
      ];
    },
  },
  boss_storm_vanguard: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 24, 17, sh.u('voltBloom'), 'none', 0, {opacity: '0.62'}),
      P('M7.5 13.8 L20 22 L11.8 36.5 L24 30 L36.2 36.5 L28 22 L40.5 13.8 L24 16.8 Z', sh.u('cyan'), INK, 1.9),
      C(24, 24, 7.6, sh.u('volt'), INK, 1.8),
      C(24, 24, 3.2, WHITE, 'none'),
    ],
  },
  boss_warden: {
    theme: 'steel',
    draw: (sh) => [
      R(8.8, 9.8, 30.4, 30.4, sh.u('metalDark'), INK, 5, 2.0),
      R(13.8, 14.8, 20.4, 20.4, sh.u('metal'), INK, 3, 1.7),
      R(16.8, 19.8, 14.4, 5.2, sh.u('cyan'), INK, 2, 1.4),
      R(16.8, 28, 14.4, 4.2, sh.u('gold'), INK, 1.1, 1.3),
    ],
  },
  boss_chaos_maker: {
    theme: 'supreme',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.66'}),
      C(24, 24, 16, '#220a38', '#ff3366', 2.0),
      G('24,5.5 28.2,14.8 38.5,10.8 33.2,21 42.5,26 32.2,30 35.2,40.5 24,34.2 12.8,40.5 15.8,30 5.5,26 14.8,21 9.5,10.8 19.8,14.8', sh.u('energy'), INK, 1.7),
      C(24, 24, 6.4, sh.u('gold'), INK, 1.6),
      C(24, 24, 2.8, '#ff2454', 'none'),
    ],
  },
  boss_wasp_queen: {
    theme: 'boss',
    draw: (sh) => [
      E(11.8, 15.8, 9.2, 4.6, 'rgba(255,204,234,0.58)', '#ff6699', 1.4, 'rotate(-30 11.8 15.8)'),
      E(36.2, 15.8, 9.2, 4.6, 'rgba(255,204,234,0.58)', '#ff6699', 1.4, 'rotate(30 36.2 15.8)'),
      G('17.5,12 20.8,5.5 24,10.8 27.2,5.5 30.5,12', sh.u('gold'), INK, 1.4),
      E(24, 27, 10.6, 13.2, sh.u('crimson'), INK, 1.9),
      R(14.8, 22.8, 18.4, 3.6, '#140812', 'none', 0.6),
      R(15.8, 29, 16.4, 3.6, '#140812', 'none', 0.6),
      G('19.8,39.2 28.2,39.2 24,45.2', sh.u('volt'), INK, 1.5),
    ],
  },
};

function fallback(id) {
  let n = 0;
  const text = String(id || '');
  for (let i = 0; i < text.length; i++) n = (n + text.charCodeAt(i) * (i + 1)) % 97;
  const inset = 10 + (n % 5);
  return {
    theme: 'gold',
    draw: (sh) => [
      G(`24,${inset} ${48 - inset},24 24,${48 - inset} ${inset},24`, sh.u('gold'), INK, 1.9),
      C(24, 24, 3 + (n % 3), WHITE, INK, 1.3),
    ],
  };
}

function collectPartSig(parts, out) {
  for (const [tag, attrs, children] of parts) {
    if (Array.isArray(children)) collectPartSig(children, out);
    out.push(tag + ':' + (attrs.d || attrs.points || [attrs.cx, attrs.cy, attrs.r, attrs.x, attrs.y, attrs.x1, attrs.y1].filter((v) => v != null).join(',')));
  }
}

// Compile-time uniqueness verification matching catalog-icons.test.mjs `data-paths` invariant
const seenDataPaths = new Map();
const dryShader = {
  u: (name) => `url(#_${name})`,
  rad: (name) => `url(#_${name})`,
  lin: (name) => `url(#_${name})`,
};
for (const id of Object.keys(MARKS)) {
  const entry = MARKS[id];
  const parts = entry.draw(dryShader);
  if (!parts.length) throw new Error(`Fencefall icon "${id}" is blank`);
  const sig = [entry.theme];
  collectPartSig(parts, sig);
  const dp = sig.join('|');
  if (seenDataPaths.has(dp)) throw new Error(`Fencefall icon "${id}" has duplicate data-paths matching "${seenDataPaths.get(dp)}"`);
  seenDataPaths.set(dp, id);
}

function svgElement(doc, tag, attrs) {
  let node = null;
  if (doc && typeof doc.createElementNS === 'function') {
    try { node = doc.createElementNS(SVG_NS, tag); } catch { node = null; }
  }
  if (!node) node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    node.setAttribute(key, String(value));
  }
  return node;
}

function appendGradientDef(doc, defs, id, spec) {
  const node = spec.type === 'radial'
    ? svgElement(doc, 'radialGradient', {id, cx: `${spec.cx}%`, cy: `${spec.cy}%`, r: `${spec.r}%`})
    : svgElement(doc, 'linearGradient', {id, x1: String(spec.x1), y1: String(spec.y1), x2: String(spec.x2), y2: String(spec.y2)});
  for (const [offset, color] of spec.stops) {
    node.appendChild(svgElement(doc, 'stop', {offset: `${offset}%`, 'stop-color': color}));
  }
  defs.appendChild(node);
}

function appendParts(doc, parent, parts, sigOut) {
  for (const [tag, attrs, children] of parts) {
    const node = svgElement(doc, tag, attrs);
    if (Array.isArray(children)) appendParts(doc, node, children, sigOut);
    parent.appendChild(node);
    sigOut.push(tag + ':' + (attrs.d || attrs.points || [attrs.cx, attrs.cy, attrs.r, attrs.x, attrs.y, attrs.x1, attrs.y1].filter((v) => v != null).join(',')));
  }
}

export function catalogIcon(doc, id, size = 44) {
  const key = typeof id === 'string' && id ? id : 'mark';
  const entry = Object.prototype.hasOwnProperty.call(MARKS, key) ? MARKS[key] : fallback(key);
  const theme = THEMES[entry.theme] || THEMES.gold;
  const safe = key.replace(/[^A-Za-z0-9_-]/g, '_');
  const inst = ++gradSeq;
  const gid = (slot) => `g_${safe}_${inst}_${slot}`;
  const px = Number.isFinite(size) ? size : 44;

  const usedPresets = new Set();
  const customGrads = [];
  const sh = {
    u(name) {
      if (Object.prototype.hasOwnProperty.call(SHADERS, name)) usedPresets.add(name);
      return `url(#${gid(name)})`;
    },
    rad(name, cx, cy, r, stops) {
      const fullId = gid(name);
      customGrads.push([fullId, {type: 'radial', cx, cy, r, stops}]);
      return `url(#${fullId})`;
    },
    lin(name, x1, y1, x2, y2, stops) {
      const fullId = gid(name);
      customGrads.push([fullId, {type: 'linear', x1, y1, x2, y2, stops}]);
      return `url(#${fullId})`;
    },
  };

  const parts = entry.draw(sh);

  const svg = svgElement(doc, 'svg', {
    class: 'catalog-icon',
    viewBox: '0 0 48 48',
    width: String(px),
    height: String(px),
    style: `width:${px}px;height:${px}px;min-width:${px}px;min-height:${px}px;flex:0 0 ${px}px;display:block`,
    'data-icon': key,
    'data-testid': `catalog-icon-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  // Core 3D Tactical Frame Gradients (scoped uniquely to this icon ID + instance)
  appendGradientDef(doc, defs, gid('bg'), {
    type: 'radial', cx: 32, cy: 22, r: 84,
    stops: [[0, theme.top], [56, theme.mid], [100, theme.bot]],
  });
  appendGradientDef(doc, defs, gid('rim'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, theme.hi], [38, theme.border], [72, '#1d2d46'], [100, theme.rim2]],
  });
  appendGradientDef(doc, defs, gid('sheen'), {
    type: 'linear', x1: 0, y1: 0, x2: 0.4, y2: 1,
    stops: [[0, 'rgba(255,255,255,0.22)'], [55, 'rgba(56,242,255,0.06)'], [100, 'rgba(255,255,255,0)']],
  });
  appendGradientDef(doc, defs, gid('floor'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, 'rgba(3,6,14,0.72)'], [70, 'rgba(3,6,14,0.28)'], [100, 'rgba(3,6,14,0)']],
  });

  for (const preset of usedPresets) {
    appendGradientDef(doc, defs, gid(preset), SHADERS[preset]);
  }
  for (const [fullId, spec] of customGrads) {
    appendGradientDef(doc, defs, fullId, spec);
  }
  svg.appendChild(defs);

  // 1. Chamfered Deep Obsidian Outer Housing
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M8.5 1 H39.5 L47 8.5 V39.5 L39.5 47 H8.5 L1 39.5 V8.5 Z',
    fill: '#040710',
  }));
  // 2. Recessed 3D-Lit Atmospheric Well + Metallic Bevel Border
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M9.2 2.2 H38.8 L45.8 9.2 V38.8 L38.8 45.8 H9.2 L2.2 38.8 V9.2 Z',
    fill: `url(#${gid('bg')})`,
    stroke: `url(#${gid('rim')})`,
    'stroke-width': '1.7',
  }));
  // 3. Subtle Cyber Corner Crosshair Brackets + Top Bevel Glint
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M6 12 V8.5 L8.5 6 H12 M36 6 H39.5 L42 8.5 V12 M42 36 V39.5 L39.5 42 H36 M12 42 H8.5 L6 39.5 V36',
    fill: 'none',
    stroke: theme.accent,
    'stroke-width': '0.9',
    opacity: '0.42',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M9.8 3.2 H38.2 L44.6 9.6 V16 Q24 21.5 3.4 16 V9.6 Z',
    fill: `url(#${gid('sheen')})`,
  }));
  // 4. Grounded 3D Ambient Occlusion Floor Shadow
  svg.appendChild(svgElement(doc, 'ellipse', {
    cx: '24', cy: '40.5', rx: '14.5', ry: '3.6',
    fill: `url(#${gid('floor')})`,
  }));

  // 5. Layered 3D Subject Artwork + Deterministic `data-paths` Signature
  const sig = [entry.theme];
  appendParts(doc, svg, parts, sig);
  svg.setAttribute('data-paths', sig.join('|'));
  return svg;
}

export function hasCatalogIcon(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(MARKS, id);
}

const UI_PATHS = {
  battle: 'M12 2L4 6v6c0 5.5 3.4 9.6 8 11 4.6-1.4 8-5.5 8-11V6l-8-4zm0 4.2l4.5 2.3v3.5c0 3.2-1.8 5.9-4.5 7-2.7-1.1-4.5-3.8-4.5-7V8.5L12 6.2z',
  armory: 'M12 2l3 5.5L21 9l-4.5 4.2 1.2 6.3L12 16.5 6.3 19.5l1.2-6.3L3 9l6-1.5L12 2z',
  skills: 'M13 2L4 14h7l-1 8 10-12h-7l0-8z',
  bastion: 'M3 20h18v-2H3v2zm2-4h14V7h-3v3h-2V7h-4v3H8V7H5v9z',
  codex: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3V4zm3 3v10h8V7H8z',
  settings: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8.2 4.6l-1.7 1a6.9 6.9 0 0 1-.6 1.4l.5 1.9-1.8 1.8-1.9-.5a6.9 6.9 0 0 1-1.4.6l-1 1.7H9.7l-1-1.7a6.9 6.9 0 0 1-1.4-.6l-1.9.5-1.8-1.8.5-1.9a6.9 6.9 0 0 1-.6-1.4l-1.7-1v-2.2l1.7-1a6.9 6.9 0 0 1 .6-1.4l-.5-1.9 1.8-1.8 1.9.5a6.9 6.9 0 0 1 1.4-.6l1-1.7h2.6l1 1.7a6.9 6.9 0 0 1 1.4.6l1.9-.5 1.8 1.8-.5 1.9a6.9 6.9 0 0 1 .6 1.4l1.7 1v2.2z',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 3a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm-1 2.5v7h2v-7h-2z',
  diamond: 'M6 4h12l4 6-10 11L2 10l4-6zm2.3 2L5.5 9.8 12 17.2l6.5-7.4L15.7 6H8.3z',
  key: 'M7.5 14.5a4.5 4.5 0 1 1 4.1-6.3H21v3h-2v2.5h-2.5V11.2h-4.9a4.5 4.5 0 0 1-4.1 3.3zm0-6.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  manual: 'M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 4v10h8V7H8z',
  blueprint: 'M4 5h16v14H4V5zm2 2v10h12V7H6zm2 2h8v2H8V9zm0 4h5v2H8v-2z',
  wallMat: 'M3 15h8v5H3v-5zm10 0h8v5h-8v-5zM8 9h8v5H8V9zM5 4h14v4H5V4z',
  stone: 'M12 2l7 5 2 8-5 7H8l-5-7 2-8 7-5z',
  solvent: 'M9 3h6v2h-1v4.2l4.6 8.3A2 2 0 0 1 16.9 21H7.1a2 2 0 0 1-1.7-3.5L10 9.2V5H9V3z',
  soundOn: 'M4 9v6h4l5 4V5L8 9H4zm12.5 3a3.5 3.5 0 0 0-2-3.2v6.4a3.5 3.5 0 0 0 2-3.2zm-2-7.3v2.1a5.8 5.8 0 0 1 0 10.4v2.1a7.8 7.8 0 0 0 0-14.6z',
  soundOff: 'M4 9v6h4l5 4V5L8 9H4zm12.6 3l2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7z',
  pause: 'M6 5h4v14H6V5zm8 0h4v14h-4V5z',
  play: 'M7 5v14l12-7L7 5z',
  menu: 'M4 6h16v2.2H4V6zm0 4.9h16v2.2H4v-2.2zm0 4.9h16V18H4v-2.2z',
  reroll: 'M17.6 6.4A7.5 7.5 0 1 0 19.3 14h-2.2a5.4 5.4 0 1 1-1.1-5.8L13.5 11H20V4.5l-2.4 1.9z',
  shield: 'M12 2L4 5.5v6c0 5.1 3.4 9.4 8 10.8 4.6-1.4 8-5.7 8-10.8v-6L12 2z',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4h2v10H5V11h2zm2 0h6V7a3 3 0 0 0-6 0v4z',
  unlock: 'M7 11V7a5 5 0 0 1 9.5-2h-2.2A3 3 0 0 0 9 7v4h10v10H5V11h2z',
  power: 'M13 2L4 14h7l-1 8 10-12h-7V2z',
  skull: 'M12 3a8 8 0 0 0-8 8c0 3 1.6 5.4 4 6.7V21h8v-3.3c2.4-1.3 4-3.7 4-6.7a8 8 0 0 0-8-8zm-3 9a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6zm6 0a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6z',
  crate: 'M3 7l9-4 9 4v10l-9 4-9-4V7zm9 2.2L6.2 6.8 12 4.3l5.8 2.5L12 9.2zm-7 1.2v5.4l6 2.7v-5.4l-6-2.7zm14 0l-6 2.7v5.4l6-2.7v-5.4z',
  aim: 'M11 2h2v3.1A7 7 0 0 1 18.9 11H22v2h-3.1A7 7 0 0 1 13 18.9V22h-2v-3.1A7 7 0 0 1 5.1 13H2v-2h3.1A7 7 0 0 1 11 5.1V2zm1 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  trash: 'M6 7h12l-1 13H7L6 7zm3-3h6l1 2H8l1-2z',
  user: 'M12 12a4.5 4.5 0 1 0-4.5-4.5A4.5 4.5 0 0 0 12 12zm0 2.2c-4.2 0-7.6 2.1-7.6 4.8V21h15.2v-2c0-2.7-3.4-4.8-7.6-4.8z',
  sync: 'M12 4V1L8 5l4 4V6a6 6 0 0 1 6 6c0 1-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12a8 8 0 0 0-8-8zm-6 8c0-1 .25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12a8 8 0 0 0 8 8v3l4-4-4-4v3a6 6 0 0 1-6-6z',
  cloud: 'M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z',
};

const CURRENCY_TO_NAV = Object.freeze({
  coins: 'coin',
  diamonds: 'diamond',
  keys: 'key',
  manuals: 'manual',
  blueprints: 'blueprint',
  wallMats: 'wallMat',
  forgingStones: 'stone',
  washSolvent: 'solvent',
});

export function navIcon(doc, name, size = 20) {
  const mapped = CURRENCY_TO_NAV[name] || name;
  const svg = svgElement(doc, 'svg', {
    class: 'ui-icon',
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    'aria-hidden': 'true',
    focusable: 'false',
  });
  svg.appendChild(svgElement(doc, 'path', {
    d: UI_PATHS[mapped] || UI_PATHS.battle,
    fill: 'currentColor',
  }));
  return svg;
}

export function currencyIcon(doc, currencyId, size = 15) {
  return navIcon(doc, CURRENCY_TO_NAV[currencyId] || 'coin', size);
}

// =========================================================================
// VICE-NOIR × CYBERPUNK 2077 3D STAGE DIORAMA BANNER
// =========================================================================
const DIORAMA_BIOMES = [
  {skyTop: '#0b0a22', skyMid: '#3a1638', skyBot: '#c44a32', sun: '#ffb347', neon: '#38f2ff', neon2: '#ff3366', beam: 'rgba(56, 242, 255, 0.16)', road: '#13192a'},
  {skyTop: '#07141c', skyMid: '#0e323c', skyBot: '#1c685a', sun: '#54ffb0', neon: '#2ef296', neon2: '#38f2ff', beam: 'rgba(46, 242, 150, 0.16)', road: '#101d22'},
  {skyTop: '#070f24', skyMid: '#102a52', skyBot: '#1e5888', sun: '#7cf6ff', neon: '#38f2ff', neon2: '#ffb347', beam: 'rgba(56, 242, 255, 0.18)', road: '#111b2e'},
  {skyTop: '#160618', skyMid: '#4c0d28', skyBot: '#a81c3a', sun: '#ff5278', neon: '#ff3366', neon2: '#ffb347', beam: 'rgba(255, 51, 102, 0.2)', road: '#1d1222'},
  {skyTop: '#0c0824', skyMid: '#261456', skyBot: '#5e2288', sun: '#e096ff', neon: '#c46bff', neon2: '#38f2ff', beam: 'rgba(196, 107, 255, 0.18)', road: '#15122c'},
];

export function stageDioramaSvg(doc, chapterIdx = 0, hasBoss = false) {
  const idx = Math.abs(Math.floor(Number(chapterIdx) || 0)) % DIORAMA_BIOMES.length;
  const b = hasBoss ? DIORAMA_BIOMES[3] : DIORAMA_BIOMES[idx];
  const inst = ++gradSeq;
  const gSky = `g_dio_${inst}_sky`;
  const gRoad = `g_dio_${inst}_road`;
  const gSun = `g_dio_${inst}_sun`;

  const svg = svgElement(doc, 'svg', {
    class: 'm-stage-diorama-svg',
    viewBox: '0 0 360 128',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  appendGradientDef(doc, defs, gSky, {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.skyTop], [54, b.skyMid], [100, b.skyBot]],
  });
  appendGradientDef(doc, defs, gRoad, {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.road], [100, '#070b16']],
  });
  appendGradientDef(doc, defs, gSun, {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, '#fff7cc'], [42, b.sun], [100, 'rgba(255,179,71,0)']],
  });
  svg.appendChild(defs);

  // Vice-Noir twilight sky + neon atmospheric sun/moon glow
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '360', height: '128', fill: `url(#${gSky})`}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '286', cy: '36', r: '34', fill: `url(#${gSun})`, opacity: '0.55'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '286', cy: '36', r: '14', fill: b.sun, opacity: '0.92'}));
  for (const [sx, sy] of [[28, 16], [82, 12], [142, 20], [210, 14], [248, 24], [336, 15]]) {
    svg.appendChild(svgElement(doc, 'circle', {cx: String(sx), cy: String(sy), r: '1.1', fill: '#fff', opacity: '0.68'}));
  }

  // Night City Megacorp Skyline Silhouette + Neon Window Accents
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 84 L0 42 L18 42 L22 28 L38 28 L38 52 L54 52 L60 22 L82 26 L82 58 L104 58 L110 38 L128 38 L132 64 L162 64 L170 32 L192 32 L198 58 L228 58 L236 20 L258 24 L262 54 L288 54 L298 34 L324 34 L330 56 L360 56 L360 84 Z',
    fill: '#080d1a',
    opacity: '0.88',
  }));
  // Glowing neon skyscraper edge signs
  for (const [rx, ry, rw, rh, col] of [
    [64, 30, 14, 2.2, b.neon], [174, 38, 14, 2.2, b.neon2],
    [240, 28, 14, 2.2, b.neon], [302, 40, 16, 2.2, b.neon2],
    [25, 35, 10, 2.0, b.neon2], [114, 44, 10, 2.0, b.neon],
  ]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(rx), y: String(ry), width: String(rw), height: String(rh), fill: col, opacity: '0.82'}));
  }

  // Sweeping volumetric searchlight cones from rampart towers
  svg.appendChild(svgElement(doc, 'polygon', {points: '68,104 10,12 66,12', fill: b.beam}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '292,104 294,12 350,12', fill: b.beam}));

  // Wet-asphalt perspective boulevard with glowing neon curb reflections
  svg.appendChild(svgElement(doc, 'polygon', {points: '0,82 360,82 360,128 0,128', fill: '#0b1120'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '126,80 234,80 318,128 42,128', fill: `url(#${gRoad})`, stroke: b.neon, 'stroke-width': '1.2', opacity: '0.94'}));
  svg.appendChild(svgElement(doc, 'path', {d: 'M180 84 L180 92 M180 97 L180 109', stroke: b.neon2, 'stroke-width': '2.4', 'stroke-linecap': 'round', opacity: '0.85'}));

  // Approaching Backlit Zombie / Boss Silhouettes
  const zombies = hasBoss
    ? [[118, 72, 0.85], [242, 72, 0.85], [142, 76, 0.95], [218, 76, 0.95]]
    : [[134, 70, 0.82], [166, 66, 0.92], [196, 68, 0.9], [228, 72, 0.84], [180, 74, 1.05]];
  for (const [zx, zy, sc] of zombies) {
    const r = 4.6 * sc;
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx), cy: String(zy), r: String(r), fill: '#070b14', stroke: b.neon, 'stroke-width': '0.9'}));
    svg.appendChild(svgElement(doc, 'path', {
      d: `M${zx - 5 * sc} ${zy + 12 * sc} L${zx - 3.5 * sc} ${zy + 4 * sc} L${zx + 3.5 * sc} ${zy + 4 * sc} L${zx + 5 * sc} ${zy + 12 * sc} Z`,
      fill: '#070b14',
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx - 1.5 * sc), cy: String(zy), r: '1', fill: '#2ef296'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx + 1.5 * sc), cy: String(zy), r: '1', fill: '#2ef296'}));
  }
  if (hasBoss) {
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M162 84 L166 56 L157 44 L168 48 L174 37 L180 45 L186 37 L192 48 L203 44 L194 56 L198 84 Z',
      fill: '#10050e',
      stroke: '#ff3366',
      'stroke-width': '1.6',
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: '175', cy: '56', r: '2.1', fill: '#ffe852'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: '185', cy: '56', r: '2.1', fill: '#ffe852'}));
  }

  // Elevated Foreground Armored Cyber-Rampart Parapet
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '103', width: '360', height: '25', fill: '#152036', stroke: '#040710', 'stroke-width': '2'}));
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '103', width: '360', height: '4', fill: '#324d72'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '0', y1: '103.5', x2: '360', y2: '103.5', stroke: b.neon, 'stroke-width': '1.2', opacity: '0.8'}));
  for (let hx = 10; hx < 350; hx += 28) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${hx},128 ${hx + 10},118 ${hx + 18},118 ${hx + 8},128`,
      fill: '#ffb347',
      opacity: '0.82',
    }));
  }
  for (const px of [44, 132, 228, 316]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(px - 6), y: '97', width: '12', height: '25', rx: '2', fill: '#223350', stroke: '#040710', 'stroke-width': '1.5'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(px), cy: '103', r: '2.5', fill: b.neon}));
  }
  return svg;
}

// =========================================================================
// 3D CYBER-FORTRESS BASTION WALL BANNER
// =========================================================================
export function bastionWallSvg(doc, level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const tier = lv >= 60 ? 3 : lv >= 25 ? 2 : lv >= 10 ? 1 : 0;
  const accent = tier >= 3 ? '#ffb347' : tier === 2 ? '#38f2ff' : tier === 1 ? '#2ef296' : '#94a3b8';
  const inst = ++gradSeq;
  const gBg = `g_wall_${inst}_bg`;
  const gMetal = `g_wall_${inst}_m`;

  const svg = svgElement(doc, 'svg', {
    class: 'm-bastion-wall-svg',
    viewBox: '0 0 340 86',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  appendGradientDef(doc, defs, gBg, {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#0d1930'], [100, '#050914']],
  });
  appendGradientDef(doc, defs, gMetal, {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#324868'], [45, '#1c2b44'], [100, '#0e1628']],
  });
  svg.appendChild(defs);

  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '340', height: '86', fill: `url(#${gBg})`}));
  if (tier >= 2) {
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M20 46 Q170 -8 320 46',
      fill: 'none', stroke: accent, 'stroke-width': '2.6',
      'stroke-dasharray': tier >= 3 ? 'none' : '8 5', opacity: '0.84',
    }));
  }
  svg.appendChild(svgElement(doc, 'rect', {x: '14', y: '34', width: '312', height: '42', rx: '4', fill: `url(#${gMetal})`, stroke: '#040710', 'stroke-width': '2'}));
  svg.appendChild(svgElement(doc, 'rect', {x: '16', y: '36', width: '308', height: '6', fill: '#4a6890', opacity: '0.7'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '16', y1: '35', x2: '324', y2: '35', stroke: accent, 'stroke-width': '1.2', opacity: '0.75'}));

  svg.appendChild(svgElement(doc, 'rect', {x: '132', y: '23', width: '76', height: '53', rx: '5', fill: `url(#${gMetal})`, stroke: accent, 'stroke-width': '1.8'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '50', r: '13.5', fill: '#060c18', stroke: accent, 'stroke-width': '2.2'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '50', r: '6.2', fill: accent, opacity: '0.94'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '168', cy: '48', r: '2.0', fill: '#ffffff', opacity: '0.8'}));

  for (const tx of [38, 272]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(tx), y: '19', width: '30', height: '57', rx: '4', fill: `url(#${gMetal})`, stroke: '#040710', 'stroke-width': '2'}));
    svg.appendChild(svgElement(doc, 'rect', {x: String(tx + 6), y: '27', width: '18', height: '6.5', rx: '2', fill: accent, opacity: '0.92'}));
  }
  for (let x = 22; x < 314; x += 26) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${x},76 ${x + 9},67 ${x + 17},67 ${x + 8},76`,
      fill: '#ffb347', opacity: '0.85',
    }));
  }
  return svg;
}

// =========================================================================
// 3D METALLIC VICE-CYBER SETTLEMENT CREST
// =========================================================================
export function settlementCrestSvg(doc, isWin = true) {
  const inst = ++gradSeq;
  const gWing = `g_crest_${inst}_w`;
  const gShield = `g_crest_${inst}_s`;
  const svg = svgElement(doc, 'svg', {
    class: `m-result-crest${isWin ? ' is-win' : ' is-defeat'}`,
    viewBox: '0 0 180 68',
    width: '180',
    height: '68',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  appendGradientDef(doc, defs, gWing, {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: isWin
      ? [[0, '#fff2a4'], [45, '#ffb347'], [100, '#b84e0a']]
      : [[0, '#6e84a2'], [50, '#364964'], [100, '#182234']],
  });
  appendGradientDef(doc, defs, gShield, {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: isWin
      ? [[0, '#fff6c4'], [40, '#ffb347'], [100, '#d45a0c']]
      : [[0, '#ff668c'], [45, '#b81440'], [100, '#46081a']],
  });
  svg.appendChild(defs);

  const coreFill = isWin ? '#fff9d8' : '#ffd2de';
  const trimStroke = isWin ? '#38f2ff' : '#ff3366';

  svg.appendChild(svgElement(doc, 'path', {
    d: 'M62 24 L18 14 L28 28 L12 34 L34 42 L26 50 L66 44 Z',
    fill: `url(#${gWing})`, stroke: '#040710', 'stroke-width': '2.1', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M62 32 L26 28 L38 38 L66 40 Z',
    fill: 'rgba(4,7,16,0.34)',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M118 24 L162 14 L152 28 L168 34 L146 42 L154 50 L114 44 Z',
    fill: `url(#${gWing})`, stroke: '#040710', 'stroke-width': '2.1', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M118 32 L154 28 L142 38 L114 40 Z',
    fill: 'rgba(4,7,16,0.34)',
  }));

  svg.appendChild(svgElement(doc, 'path', {
    d: 'M90 6 L116 15 L112 44 L90 61 L68 44 L64 15 Z',
    fill: `url(#${gShield})`, stroke: '#040710', 'stroke-width': '2.5', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M90 11.5 L110 18.5 L106.5 41.5 L90 54.5 L73.5 41.5 L70 18.5 Z',
    fill: isWin ? '#1a233c' : '#2a0a16', stroke: trimStroke, 'stroke-width': '1.3',
  }));

  if (isWin) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: '90,19 94.5,28.5 105,30 97.5,37 99.2,47.5 90,42.5 80.8,47.5 82.5,37 75,30 85.5,28.5',
      fill: coreFill, stroke: '#040710', 'stroke-width': '1.5', 'stroke-linejoin': 'round',
    }));
  } else {
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M79 29 L90 21 L101 29 L101 37 L90 29 L79 37 Z M79 40 L90 32 L101 40 L101 47 L90 39 L79 47 Z',
      fill: coreFill, stroke: '#040710', 'stroke-width': '1.4', 'stroke-linejoin': 'round',
    }));
  }
  return svg;
}
