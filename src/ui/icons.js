/**
 * Fencefall v2 — AAA Cyberpunk 2077 × GTA 6 Vice-Noir Parametric SVG Art Library.
 *
 * Covers every catalog asset with layered <defs> PBR-inspired gradients, ambient
 * shadows, razor-sharp realistic-proportioned bio-horror & tactical silhouettes,
 * metallic/glass specular edge glints, neon rim lighting, and a provably unique
 * deterministic geometry signature (`data-paths`):
 * - Realistic hooded/armored Hero portrait, Supply Crates, Patrol Car
 * - 14 Skills (heavy railgun + 13 active skills)
 * - 6 Gear Slots (Militech composite-titanium combat armor)
 * - 7 Gem Rarity Cuts (prismatic multi-faceted cyber crystals)
 * - 8 Currencies (cyber-luxe resources)
 * - 10 Bastion Wall Skills (fortress hardware + neon VFX)
 * - 6 Damage Element Badges + Air/Ground layers
 * - 30 Enemies & Bosses (gritty angular bio-horror skulls/optics & raid colossi)
 * - Crisp UI navigation/currency glyphs
 * - 2.5D Vice-Noir Elevated Rampart Lobby Diorama (all 20 chapter biomes + hero!)
 * - 3D Architectural Cutaway Bastion Megawall (hex aegis, searchlights, laser trench)
 * - Dramatic Metallic-Glass Holographic Victory / Defeat Settlement Crest
 *
 * Strictly uses createElementNS / setAttribute / appendChild (zero innerHTML)
 * so every helper works seamlessly in both browsers and lightweight test DOM stubs.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const INK = '#050812';
const WHITE = '#ffffff';

let gradSeq = 0;

// Cohesive Vice-Noir × Cyberpunk 2077 3D Backdrop Themes
const THEMES = Object.freeze({
  fire:      {hi: '#ff7a3c', top: '#782012', mid: '#2a0a0e', bot: '#070309', border: '#ff6b35', rim2: '#ffb347', accent: '#ff8a42'},
  ice:       {hi: '#6ef7ff', top: '#0e587c', mid: '#07223a', bot: '#030914', border: '#38f2ff', rim2: '#88f8ff', accent: '#38f2ff'},
  electric:  {hi: '#fff274', top: '#224486', mid: '#0e1b40', bot: '#040816', border: '#ffe84d', rim2: '#38f2ff', accent: '#ffe84d'},
  wind:      {hi: '#62ffb8', top: '#0c5c44', mid: '#062620', bot: '#030b0f', border: '#2ef296', rim2: '#38f2ff', accent: '#2ef296'},
  energy:    {hi: '#ea98ff', top: '#4e1884', mid: '#1e0a3c', bot: '#070314', border: '#cf6eff', rim2: '#ff3366', accent: '#cf6eff'},
  physical:  {hi: '#ffe496', top: '#5a4020', mid: '#231811', bot: '#09070a', border: '#f5cd78', rim2: '#ffb347', accent: '#f5cd78'},
  gold:      {hi: '#ffe484', top: '#7c4a0e', mid: '#301a0a', bot: '#090608', border: '#ffb347', rim2: '#ffeaac', accent: '#ffb347'},
  crimson:   {hi: '#ff5c8a', top: '#7c1030', mid: '#2e0717', bot: '#08030a', border: '#ff3366', rim2: '#ffb347', accent: '#ff3366'},
  steel:     {hi: '#84ecff', top: '#264260', mid: '#101e32', bot: '#050a14', border: '#5cd8ff', rim2: '#a6cce6', accent: '#38f2ff'},
  emerald:   {hi: '#62ffb8', top: '#0e5c3a', mid: '#07271c', bot: '#030b0d', border: '#2ef296', rim2: '#92ffd6', accent: '#2ef296'},
  hero:      {hi: '#6cf6ff', top: '#164672', mid: '#0a1f38', bot: '#040916', border: '#38f2ff', rim2: '#ffb347', accent: '#ffb347'},
  zombie:    {hi: '#74f4a2', top: '#1a422e', mid: '#0b1e18', bot: '#040a0b', border: '#4ce088', rim2: '#38f2ff', accent: '#54f096'},
  boss:      {hi: '#ff4c7c', top: '#780c2c', mid: '#2a0515', bot: '#080209', border: '#ff3366', rim2: '#ffb347', accent: '#ff3366'},
  common:    {hi: '#e6effa', top: '#404e64', mid: '#1b2332', bot: '#070b13', border: '#cbd5e1', rim2: '#94a3b8', accent: '#cbd5e1'},
  fine:      {hi: '#76ffbe', top: '#105c38', mid: '#08281a', bot: '#030b0b', border: '#2ef296', rim2: '#86efac', accent: '#2ef296'},
  rare:      {hi: '#78f7ff', top: '#0c4e7e', mid: '#06203c', bot: '#030916', border: '#38f2ff', rim2: '#7dd3fc', accent: '#38f2ff'},
  epic:      {hi: '#e69eff', top: '#541886', mid: '#220a40', bot: '#080314', border: '#c46bff', rim2: '#ff4d94', accent: '#c46bff'},
  legendary: {hi: '#ffe07c', top: '#8a3e0c', mid: '#381607', bot: '#0c0607', border: '#ffb347', rim2: '#ff5c38', accent: '#ffb347'},
  mythic:    {hi: '#ff6e98', top: '#860c30', mid: '#360516', bot: '#0a0209', border: '#ff3366', rim2: '#ff8ea8', accent: '#ff3366'},
  supreme:   {hi: '#fff594', top: '#8c520e', mid: '#461244', bot: '#080e2a', border: '#ffe055', rim2: '#38f2ff', accent: '#ffe055'},
});

// Shared 3D PBR-inspired SVG material shaders (emitted on demand into each icon's <defs>)
const SHADERS = Object.freeze({
  metal:     {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#eaf4ff'], [24, '#92aec8'], [62, '#344962'], [88, '#142032'], [100, '#2a415a']]},
  metalDark: {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#627c98'], [34, '#293950'], [78, '#0e1726'], [100, '#1e3046']]},
  titanium:  {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#d6e9fa'], [22, '#7894b0'], [58, '#28394f'], [92, '#0d1524'], [100, '#304964']]},
  obsidian:  {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#50647e'], [35, '#1d293e'], [78, '#080d18'], [100, '#1b2b44']]},
  trench:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#445c78'], [38, '#1e2c40'], [82, '#0b1220'], [100, '#263a52']]},
  chrome:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [28, '#cfe2f2'], [60, '#526c86'], [86, '#9ec6e4'], [100, '#dceefb']]},
  gold:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fff9d6'], [26, '#ffd65c'], [64, '#e67a10'], [100, '#682405']]},
  goldDeep:  {type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1, stops: [[0, '#ffd054'], [52, '#c0580c'], [100, '#4e1a04']]},
  cyan:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#f0feff'], [26, '#38f2ff'], [66, '#008eba'], [100, '#053050']]},
  fire:      {type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1, stops: [[0, '#fff9c4'], [28, '#ffa42e'], [66, '#ff3a18'], [100, '#700c12']]},
  magma:     {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fff7ba'], [32, '#ff8e24'], [68, '#d41e14'], [100, '#42060a']]},
  ice:       {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#f8feff'], [28, '#88f6ff'], [66, '#149ce0'], [100, '#083264']]},
  volt:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [28, '#fff262'], [66, '#f29810'], [100, '#723000']]},
  bio:       {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#e4fff0'], [28, '#32f498'], [66, '#0c8a52'], [100, '#053020']]},
  energy:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fdf0ff'], [28, '#da7aff'], [66, '#7c1ed4'], [100, '#26064e']]},
  crimson:   {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffe0ea'], [28, '#ff3468'], [66, '#ae0c3a'], [100, '#3a0416']]},
  copper:    {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#fce0b4'], [34, '#c28046'], [72, '#643618'], [100, '#281208']]},
  ivory:     {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#ffffff'], [40, '#eee2c4'], [78, '#9e8c6a'], [100, '#443a28']]},
  bone:      {type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, '#f6efda'], [38, '#beb192'], [76, '#6a5e49'], [100, '#241e16']]},
  fireBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fff8c2'], [34, '#ff7d28'], [72, 'rgba(255,56,24,0.36)'], [100, 'rgba(255,56,24,0)']]},
  cyanBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#ebfeff'], [36, 'rgba(56,242,255,0.66)'], [74, 'rgba(56,242,255,0.18)'], [100, 'rgba(56,242,255,0)']]},
  voltBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fffde2'], [36, 'rgba(255,232,77,0.66)'], [74, 'rgba(255,179,71,0.18)'], [100, 'rgba(255,179,71,0)']]},
  bioBloom:    {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#e4fff4'], [36, 'rgba(46,242,150,0.64)'], [74, 'rgba(46,242,150,0.16)'], [100, 'rgba(46,242,150,0)']]},
  energyBloom: {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fdeeff'], [36, 'rgba(207,110,255,0.66)'], [74, 'rgba(255,51,102,0.18)'], [100, 'rgba(207,110,255,0)']]},
  crimsonBloom:{type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#ffe0ea'], [38, 'rgba(255,51,102,0.66)'], [74, 'rgba(255,51,102,0.16)'], [100, 'rgba(255,51,102,0)']]},
  goldBloom:   {type: 'radial', cx: 50, cy: 50, r: 50, stops: [[0, '#fffad0'], [38, 'rgba(255,179,71,0.62)'], [74, 'rgba(255,179,71,0.14)'], [100, 'rgba(255,179,71,0)']]},
});

// Concise SVG primitive builders
const P = (d, fill = 'none', stroke = INK, width = 1.5, extra) => ['path', {
  d, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  ...(extra || {}),
}];
const C = (cx, cy, r, fill, stroke = INK, width = 1.5, extra) => ['circle', {
  cx, cy, r, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(extra || {}),
}];
const E = (cx, cy, rx, ry, fill, stroke = INK, width = 1.5, tf, extra) => ['ellipse', {
  cx, cy, rx, ry, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
  ...(extra || {}),
}];
const R = (x, y, w, h, fill, stroke = INK, rx = 1.6, width = 1.5, tf, extra) => ['rect', {
  x, y, width: w, height: h, rx, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
  ...(extra || {}),
}];
const G = (points, fill, stroke = INK, width = 1.5, extra) => ['polygon', {
  points, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linejoin': 'round',
  ...(extra || {}),
}];
const L = (x1, y1, x2, y2, stroke, width = 1.8, extra) => ['line', {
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

// 3D-shaded tactical ballistic ordnance / warhead with metallic bevels & specular glint
function ordnance3D(cx, cy, deg, len, rad, bodyFill, tipFill, shine = 'rgba(255,255,255,0.82)') {
  const tf = `rotate(${deg} ${cx} ${cy})`;
  const x0 = cx - len * 0.56;
  const w = len * 0.6;
  return [['g', {transform: tf}, [
    // Stabilizer fins
    G(`${(x0 - 2.2).toFixed(1)},${(cy - rad * 1.45).toFixed(1)} ${(x0 + 3.5).toFixed(1)},${(cy - rad * 0.85).toFixed(1)} ${(x0 + 3.5).toFixed(1)},${(cy + rad * 0.85).toFixed(1)} ${(x0 - 2.2).toFixed(1)},${(cy + rad * 1.45).toFixed(1)}`, '#24344c', INK, 1.1),
    // Cylindrical body + sharpened warhead ogive
    R(x0, cy - rad, w, rad * 2, bodyFill, INK, 1.0, 1.4),
    P(`M${(x0 + w - 0.5).toFixed(1)} ${(cy - rad).toFixed(1)} L${(cx + len * 0.54).toFixed(1)} ${cy.toFixed(1)} L${(x0 + w - 0.5).toFixed(1)} ${(cy + rad).toFixed(1)} Z`, tipFill, INK, 1.4),
    // Specular metallic highlight ridge & lower core shadow
    R(x0 + 1.5, cy - rad * 0.68, w * 0.78, rad * 0.38, shine, 'none', 0.6),
    R(x0 + 1.0, cy + rad * 0.28, w * 0.84, rad * 0.42, 'rgba(5,8,18,0.48)', 'none', 0.5),
  ]]];
}

// Realistic Angular Bio-Horror Undead Skull/Bust Sculpt (replaces cute rounded circles!)
function bioBust3D(sh, {
  hi = '#a6d892',
  skin = '#568e56',
  shade = '#24482c',
  deep = '#0d1c15',
  rim = '#38f2ff',
  eye = '#fff068',
  eyeGlow = 'rgba(255,240,104,0.52)',
  jawCol = '#18060c',
  toothCol = '#eee4c8',
  collarFill = null,
  cx = 24,
  cy = 25,
  sx = 1.0,
  sy = 1.0,
  wide = false,
  extras = [],
}) {
  const skinGrad = sh.lin('bskin', 0.15, 0.05, 0.88, 0.95, [[0, hi], [32, skin], [74, shade], [100, deep]]);
  const px = (dx) => (cx + dx * sx).toFixed(1);
  const py = (dy) => (cy + dy * sy).toFixed(1);
  const browW = wide ? 12.2 : 10.4;
  const cheekW = wide ? 11.4 : 9.2;
  const jawW = wide ? 8.0 : 6.0;
  const craniumD = [
    `M${px(-browW)} ${py(-3.5)}`,
    `L${px(-browW * 0.82)} ${py(-10.8)}`,
    `L${px(-browW * 0.28)} ${py(-13.4)}`,
    `L${px(browW * 0.28)} ${py(-13.4)}`,
    `L${px(browW * 0.82)} ${py(-10.8)}`,
    `L${px(browW)} ${py(-3.5)}`,
    `L${px(cheekW)} ${py(2.8)}`,
    `L${px(jawW)} ${py(10.6)}`,
    `L${px(0)} ${py(12.2)}`,
    `L${px(-jawW)} ${py(10.6)}`,
    `L${px(-cheekW)} ${py(2.8)}`,
    'Z',
  ].join(' ');
  const shoulderD = [
    `M${px(-16.2)} ${py(16.5)}`,
    `L${px(-12.5)} ${py(9.2)}`,
    `L${px(-5.6)} ${py(7.6)}`,
    `L${px(0)} ${py(10.2)}`,
    `L${px(5.6)} ${py(7.6)}`,
    `L${px(12.5)} ${py(9.2)}`,
    `L${px(16.2)} ${py(16.5)}`,
    'Z',
  ].join(' ');
  const col = collarFill || deep;
  return [
    // Hunched angular armored/tattered shoulders
    P(shoulderD, col, INK, 1.4),
    // Collarbone / torn jacket rim glint
    P(`M${px(-11.5)} ${py(10.2)} L${px(-4.5)} ${py(9.2)} M${px(11.5)} ${py(10.2)} L${px(4.5)} ${py(9.2)}`, 'none', rim, 0.9, {opacity: '0.45'}),
    // Sculpted gaunt angular cranium & mandible
    P(craniumD, skinGrad, INK, 1.7),
    // Forehead directional key-light bevel plane
    P(`M${px(-browW * 0.65)} ${py(-10.2)} L${px(-browW * 0.12)} ${py(-12.2)} L${px(browW * 0.32)} ${py(-10.2)} L${px(-browW * 0.25)} ${py(-6.8)} Z`, 'rgba(255,255,255,0.22)', 'none'),
    // Gaunt sunken cheekbone shadow crevices
    P(`M${px(-cheekW * 0.85)} ${py(2.2)} L${px(-jawW * 0.85)} ${py(6.5)} L${px(-jawW * 0.55)} ${py(8.5)}`, 'none', deep, 1.3, {opacity: '0.8'}),
    P(`M${px(cheekW * 0.85)} ${py(2.2)} L${px(jawW * 0.85)} ${py(6.5)} L${px(jawW * 0.55)} ${py(8.5)}`, 'none', deep, 1.3, {opacity: '0.8'}),
    // Razor-sharp right-side neon Vice-Cyber rim edge light
    P(`M${px(browW * 0.72)} ${py(-10.2)} L${px(browW * 0.92)} ${py(-3.2)} L${px(cheekW * 0.92)} ${py(2.6)} L${px(jawW * 0.88)} ${py(9.5)}`, 'none', rim, 1.15, {opacity: '0.78'}),
    // Deep recessed dark orbital sockets
    G(`${px(-browW * 0.78)},${py(-3.0)} ${px(-1.6)},${py(-1.2)} ${px(-2.4)},${py(1.8)} ${px(-browW * 0.66)},${py(0.8)}`, '#070a10', 'none'),
    G(`${px(browW * 0.78)},${py(-3.0)} ${px(1.6)},${py(-1.2)} ${px(2.4)},${py(1.8)} ${px(browW * 0.66)},${py(0.8)}`, '#070a10', 'none'),
    // Optical bloom behind piercing predator/cyber eyes
    E(cx - 4.4 * sx, cy - 0.8 * sy, 3.6 * sx, 2.2 * sy, eyeGlow, 'none'),
    E(cx + 4.4 * sx, cy - 0.8 * sy, 3.6 * sx, 2.2 * sy, eyeGlow, 'none'),
    // Fierce narrow angular glowing optic slits + bright inner core
    G(`${px(-7.4)},${py(-2.1)} ${px(-2.2)},${py(-0.8)} ${px(-3.2)},${py(1.0)} ${px(-6.8)},${py(0.2)}`, eye, 'none'),
    G(`${px(7.4)},${py(-2.1)} ${px(2.2)},${py(-0.8)} ${px(3.2)},${py(1.0)} ${px(6.8)},${py(0.2)}`, eye, 'none'),
    C(cx - 4.5 * sx, cy - 0.7 * sy, 0.85 * Math.min(sx, sy), WHITE, 'none'),
    C(cx + 4.5 * sx, cy - 0.7 * sy, 0.85 * Math.min(sx, sy), WHITE, 'none'),
    // Heavy scowling brow ridge & gaunt nasal cavity
    P(`M${px(-browW * 0.82)} ${py(-4.2)} L${px(-1.2)} ${py(-1.8)} M${px(browW * 0.82)} ${py(-4.2)} L${px(1.2)} ${py(-1.8)}`, 'none', INK, 1.45),
    G(`${px(0)},${py(0.6)} ${px(1.5)},${py(3.5)} ${px(-1.5)},${py(3.5)}`, '#090c12', 'none'),
    // Snarling angular jaw maw + jagged skeletal fangs
    G(`${px(-jawW * 0.82)},${py(5.0)} ${px(jawW * 0.82)},${py(5.0)} ${px(jawW * 0.64)},${py(9.4)} ${px(-jawW * 0.64)},${py(9.4)}`, jawCol, INK, 1.15),
    G(`${px(-jawW * 0.66)},${py(5.2)} ${px(-jawW * 0.44)},${py(7.6)} ${px(-jawW * 0.22)},${py(5.2)} ${px(0)},${py(7.4)} ${px(jawW * 0.22)},${py(5.2)} ${px(jawW * 0.44)},${py(7.6)} ${px(jawW * 0.66)},${py(5.2)}`, toothCol, 'none'),
    ...extras,
  ];
}

// 3D Multi-faceted Jewel Cut builder with internal prismatic fire, table reflection & rim sheen
function gemCut3D(sh, {
  outer, table, topFacet, leftFacet, rightFacet, botFacet,
  cHi, cMain, cMid, cDark, cRim, glow, extra = [],
}) {
  const bodyG = sh.lin('gbody', 0, 0, 1, 1, [[0, cHi], [32, cMain], [72, cMid], [100, cDark]]);
  const topG = sh.lin('gtop', 0, 0, 0, 1, [[0, WHITE], [42, cHi], [100, cMain]]);
  const leftG = sh.lin('gleft', 0, 0, 1, 1, [[0, cRim], [100, cMid]]);
  const rightG = sh.lin('gright', 0, 0, 1, 1, [[0, cMid], [100, cDark]]);
  return [
    C(24, 24, 17.5, glow, 'none'),
    G(outer, bodyG, INK, 1.8),
    G(topFacet, topG, 'none', 0, {opacity: '0.94'}),
    G(leftFacet, leftG, 'none', 0, {opacity: '0.88'}),
    G(rightFacet, rightG, 'none', 0, {opacity: '0.92'}),
    botFacet ? G(botFacet, cDark, 'none', 0, {opacity: '0.72'}) : null,
    G(table, 'rgba(255,255,255,0.38)', 'rgba(255,255,255,0.74)', 0.9),
    G(outer, 'none', INK, 1.75),
    star4(15.2, 12.6, 4.2, 1.0, WHITE, 'none'),
    ...extra,
  ].filter(Boolean);
}

const MARKS = {
  // =========================================================================
  // PROTAGONIST EMBLEM (Heavy Rotary Gatling Turret — Non-Humanoid)
  // =========================================================================
  hero: {
    theme: 'hero',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.44'}),
      // Heavy hydraulic stabilizer tripod legs & swivel pedestal base
      P('M9 42 L17.5 32.5 H30.5 L39 42 H32.5 L26.5 35.5 H21.5 L15.5 42 Z', sh.u('obsidian'), INK, 1.5),
      R(18.5, 29, 11, 5, sh.u('titanium'), INK, 1.0, 1.4),
      // Sloped armored ballistic gunshield
      P('M9.5 18.5 L16 14.5 H32 L38.5 18.5 L35.5 29.5 H12.5 Z', sh.u('titanium'), INK, 1.7),
      // Multi-barrel rotary Gatling cluster pointing up-right
      ['g', {transform: 'rotate(-24 26 20)'}, [
        R(19, 14.5, 21.5, 2.5, sh.u('chrome'), INK, 0.7, 1.1),
        R(19, 18.2, 22.5, 2.8, sh.u('titanium'), INK, 0.7, 1.1),
        R(19, 22.2, 21.5, 2.5, sh.u('metalDark'), INK, 0.7, 1.1),
        R(27.5, 13.5, 3.2, 12.2, sh.u('gold'), INK, 0.7, 1.2),
        R(35.8, 13.8, 3.0, 11.6, sh.u('gold'), INK, 0.7, 1.2),
      ]],
      // Side armored belt ammo drum
      R(8.5, 22.5, 8.2, 9.8, sh.u('goldDeep'), INK, 1.6, 1.4),
      L(10.5, 25.5, 14.8, 25.5, '#ffe866', 1.3),
      L(10.5, 28.5, 14.8, 28.5, '#ffe866', 1.3),
      // Top fire-control electro-optic targeting pod + glowing cyan aperture
      P('M15.5 14.5 L18 9.2 H28.5 L30.5 14.5 Z', sh.u('metalDark'), INK, 1.4),
      C(26.5, 11.8, 2.3, sh.u('cyan'), INK, 1.0),
      C(26.1, 11.4, 0.8, WHITE, 'none'),
    ],
  },

  // =========================================================================
  // 14 SKILLS (gun + 13 active skills — Sharp Cyberpunk Tactical Ordnance)
  // =========================================================================
  gun: {
    theme: 'gold',
    draw: (sh) => [
      C(39, 17, 10, sh.u('fireBloom'), 'none', 0, {opacity: '0.78'}),
      // Sharp multi-spike ballistic muzzle flash
      G('35.5,11 45,15 39,18.2 44.5,22 35.5,23.5 37.8,17.5', sh.u('fire'), INK, 1.1),
      G('37,14.2 42,16.6 37.8,19.4', WHITE, 'none'),
      // Heavy angular Cyberpunk railgun receiver + twin barrel shroud
      P('M6 19.5 L9.5 16.5 H31.5 L34 18.8 V23.5 H11 L8 25.5 H6 Z', sh.u('titanium'), INK, 1.6),
      R(12, 18.2, 18.5, 2.2, sh.u('cyan'), 'none', 0.8),
      R(30, 16.8, 9.2, 4.2, sh.u('chrome'), INK, 0.8, 1.4),
      L(31.5, 18.9, 38.2, 18.9, '#38f2ff', 1.1),
      // Precision gold holo-optic sight on picatinny rail
      P('M11.5 16.5 L13.5 12.2 H23.5 L25 16.5 Z', sh.u('gold'), INK, 1.3),
      L(15, 14.3, 22, 14.3, '#38f2ff', 1.1),
      // Ergonomic tactical grip, foregrip & slanted mag
      P('M11.5 23.5 L8.8 37.5 L15 37.5 L17 23.5 Z', sh.u('obsidian'), INK, 1.5),
      P('M20 23.5 L23 34.5 L27.8 33.5 L24.8 23.5 Z', sh.u('goldDeep'), INK, 1.4),
      R(28.5, 23.5, 3.2, 5.2, sh.u('metalDark'), INK, 0.8, 1.1),
      // Arcing hot ballistic shell round
      ...ordnance3D(35.8, 34.8, -26, 13.5, 2.5, sh.u('gold'), sh.u('fire')),
    ],
  },
  thermobaric: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 24, 18.5, sh.u('fireBloom'), 'none'),
      C(24, 24, 15, 'rgba(255,96,28,0.18)', '#ffb347', 1.2, {'stroke-dasharray': '5 3'}),
      G('24,4.2 28.2,15 40.5,12.2 32.8,22.8 42.2,32 29.8,31.5 27.2,43.2 20.5,33.5 8.8,36.8 15.2,25.8 5.8,17.8 18,17', sh.u('fire'), INK, 1.6),
      G('24,11.2 27.2,19.2 35,19 28.6,25 31.2,33 24,28.2 16.8,33 19.4,25 13,19 20.8,19.2', '#fff294', 'none'),
      ...ordnance3D(24, 24, -40, 20.5, 4.1, sh.u('crimson'), sh.u('gold')),
      star4(36.8, 10.5, 3.8, 1.0, '#fff8c4', 'none'),
    ],
  },
  dry_ice: {
    theme: 'ice',
    draw: (sh) => {
      const darkIce = sh.lin('diced', 0, 0, 1, 1, [[0, '#38d8ff'], [100, '#072f5c']]);
      return [
        C(24, 24, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.58'}),
        G('8.2,12 16.8,20.8 16.8,36.8 8.2,27.5', sh.u('ice'), INK, 1.5),
        G('39.8,12 39.8,27.5 31.2,36.8 31.2,20.8', darkIce, INK, 1.5),
        G('24,4 32.4,20.2 24,43 15.6,20.2', sh.u('ice'), INK, 1.8),
        // Razor 3D crystalline refraction facets
        G('24,6.2 24,40.2 17.4,20.2', 'rgba(255,255,255,0.74)', 'none'),
        G('24,6.2 30.6,20.2 24,40.2', 'rgba(6,44,92,0.48)', 'none'),
        L(24, 6.5, 24, 39.5, WHITE, 0.9, {opacity: '0.82'}),
        star4(24, 15.5, 4.6, 1.1, WHITE, 'none'),
        star4(35.5, 34.5, 2.8, 0.8, '#b8fbff', 'none'),
      ];
    },
  },
  electro_pierce: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 23, 17.5, sh.u('voltBloom'), 'none', 0, {opacity: '0.68'}),
      E(24, 39.2, 15.5, 4.2, 'rgba(56,242,255,0.24)', '#38f2ff', 1.3),
      E(24, 39.2, 9.2, 2.3, 'rgba(255,232,77,0.48)', '#ffe84d', 1.0),
      G('32,4 13.8,23 22.8,23 14.8,42.2 35.2,20 25.2,20', sh.u('volt'), INK, 1.8),
      G('28.8,9 18.2,22 24.8,22 19.2,36.2 30.6,21.5 24.2,21.5', WHITE, 'none'),
      P('M10.5 12.5 L15.5 15.8 L12 19.5 M35 28 L39.5 30.5 L36.5 34', 'none', '#38f2ff', 1.4),
      star4(37, 12, 4.0, 1.0, '#8cf6ff', 'none'),
    ],
  },
  armored_car: {
    theme: 'steel',
    draw: (sh) => [
      // Twin volumetric xenon headlight cones
      G('13.5,14.5 7,4.5 19.5,4.5 18,14.5', 'rgba(56,242,255,0.34)', 'none'),
      G('34.5,14.5 28.5,4.5 41,4.5 30,14.5', 'rgba(56,242,255,0.34)', 'none'),
      // Heavy armored twin tracks
      R(7, 15.5, 6.2, 25.5, sh.u('obsidian'), INK, 1.4, 1.6),
      R(34.8, 15.5, 6.2, 25.5, sh.u('obsidian'), INK, 1.4, 1.6),
      // Beveled Militech tactical APC hull
      P('M12.5 14.5 H35.5 L37.2 39.5 L34.5 42 H13.5 L10.8 39.5 Z', sh.u('titanium'), INK, 1.8),
      P('M15.2 16.5 H32.8 L31.2 20.5 H16.8 Z', 'rgba(255,255,255,0.28)', 'none'),
      // Angular armored cyan windshield slit
      G('15,22 33,22 31.2,27.8 16.8,27.8', sh.u('cyan'), INK, 1.4),
      P('M17 23 H24 L21.8 26.8 H17.5 Z', 'rgba(255,255,255,0.78)', 'none'),
      // Tactical NCPD/Militech roof strobe & turret cupola
      R(17.5, 29.8, 6.5, 2.4, '#ff3366', INK, 0.6, 0.9),
      R(24, 29.8, 6.5, 2.4, '#38f2ff', INK, 0.6, 0.9),
      G('24,33.2 28.5,35.8 24,39.5 19.5,35.8', sh.u('metalDark'), INK, 1.3),
      // Serrated titanium ramming plow
      G('24,6 42,12.8 40,18.2 24,13.2 8,18.2 6,12.8', sh.u('chrome'), INK, 1.7),
    ],
  },
  high_energy_ray: {
    theme: 'wind',
    draw: (sh) => {
      const beamG = sh.lin('hbeam', 0, 0, 1, 0, [[0, 'rgba(46,242,150,0.24)'], [24, '#2ef296'], [50, '#ffffff'], [76, '#38f2ff'], [100, 'rgba(56,242,255,0.24)']]);
      return [
        C(24, 37.5, 15.5, sh.u('bioBloom'), 'none', 0, {opacity: '0.72'}),
        R(16, 3.8, 16, 39.4, 'rgba(46,242,150,0.22)', '#2ef296', 3.5, 1.1),
        R(19.2, 3.8, 9.6, 39.4, beamG, INK, 2.0, 1.4),
        R(22.5, 3.8, 3.0, 39.4, WHITE, 'none', 0.8),
        E(24, 38.8, 16, 4.8, 'rgba(46,242,150,0.34)', '#2ef296', 1.5),
        E(24, 38.8, 8.8, 2.5, '#e8fff5', 'none'),
        star4(24, 15.5, 6.5, 1.4, WHITE, '#2ef296', 0.9),
      ];
    },
  },
  guided_laser: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 26.5, 16.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.74'}),
      // Precision angular cyber lock-on ring
      C(24, 26.5, 13.8, 'none', '#d878ff', 1.6),
      C(24, 26.5, 9.4, 'none', '#38f2ff', 1.1, {'stroke-dasharray': '4 3'}),
      L(24, 9, 24, 16.2, '#f8d0ff', 2.0),
      L(24, 36.8, 24, 43.5, '#f8d0ff', 2.0),
      L(6.5, 26.5, 13.8, 26.5, '#f8d0ff', 2.0),
      L(34.2, 26.5, 41.5, 26.5, '#f8d0ff', 2.0),
      // Focused orbital plasma beam
      P('M18 3.8 L30 3.8 L26.2 26.5 L21.8 26.5 Z', sh.u('energy'), INK, 1.5),
      P('M22.4 3.8 L25.6 3.8 L24.8 26.5 L23.2 26.5 Z', WHITE, 'none', 0, {opacity: '0.9'}),
      G('24,21 29.5,26.5 24,32 18.5,26.5', sh.u('crimson'), INK, 1.4),
      C(24, 26.5, 2.2, WHITE, 'none'),
    ],
  },
  cyclone: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 23, 17.5, sh.u('bioBloom'), 'none', 0, {opacity: '0.48'}),
      P('M8.5 11.2 Q24 5.2 39.5 11.2 L36.2 17.8 Q24 19 11.8 17.8 Z', sh.u('bio'), INK, 1.6),
      P('M11.5 11.2 Q24 7.8 36.5 11.2', 'none', WHITE, 1.2, {opacity: '0.72'}),
      P('M12 20.8 Q24 16.2 36 20.8 L33.2 26.4 Q24 27.2 14.8 26.4 Z', sh.u('bio'), INK, 1.6),
      P('M16 29.8 Q24 26.5 32 29.8 L29.5 34.4 Q24 35 18.5 34.4 Z', sh.u('cyan'), INK, 1.5),
      G('20.2,37 27.8,37 24,44', sh.u('bio'), INK, 1.4),
      G('37.2,21.5 42,19 39.5,25', '#88ffd0', 'none'),
      G('8.5,28 13,25.5 10.5,31.5', '#38f2ff', 'none'),
    ],
  },
  fuel_bomb: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 30, 17.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.8'}),
      E(24, 39, 17, 4.6, sh.u('crimson'), INK, 1.6),
      // Jagged turbulent fire ribbons (organic, NOT cute rounded clouds)
      P('M8.5 38.5 L11.5 24.5 L15.8 28.2 L18.5 16.5 L23.2 23.2 L26.8 11.5 L30.2 22.8 L35.5 17.5 L36.2 27.8 L40.5 25.2 L39.2 38.5 Z', sh.u('fire'), INK, 1.6),
      P('M14.5 37.5 L17.2 27.5 L21.5 30.8 L25.2 20.8 L28.5 29.5 L33.2 26.5 L33.8 37.5 Z', '#fff494', 'none'),
      // Tilted tactical incendiary fuel canister
      ['g', {transform: 'rotate(-28 21.5 14.8)'}, [
        R(14, 7.2, 13.8, 14.2, sh.u('crimson'), INK, 2.2, 1.6),
        R(14, 12.2, 13.8, 4.2, sh.u('gold'), INK, 0.5, 1.2),
        R(15.6, 8.4, 2.8, 11.4, 'rgba(255,255,255,0.42)', 'none', 0.8),
      ]],
    ],
  },
  ice_storm: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.7'}),
      C(24, 24, 15.6, 'rgba(56,242,255,0.16)', '#38f2ff', 1.5),
      C(24, 24, 11.4, 'none', '#b4fcff', 1.0, {'stroke-dasharray': '5 3'}),
      G('24,5 26.2,17 24,24 21.8,17', '#d0feff', INK, 1.0),
      G('24,43 26.2,31 24,24 21.8,31', '#78f2ff', INK, 1.0),
      G('5,24 17,21.8 24,24 17,26.2', '#d0feff', INK, 1.0),
      G('43,24 31,21.8 24,24 31,26.2', '#78f2ff', INK, 1.0),
      L(11, 11, 37, 37, '#38f2ff', 2.0),
      L(37, 11, 11, 37, '#38f2ff', 2.0),
      G('24,14.5 33.5,24 24,33.5 14.5,24', sh.u('ice'), INK, 1.6),
      G('24,17.2 24,30.8 17.2,24', WHITE, 'none', 0, {opacity: '0.86'}),
    ],
  },
  arc_electron: {
    theme: 'energy',
    draw: (sh) => {
      const s1 = sh.rad('ae1', 34, 28, 65, [[0, '#fdeeff'], [40, '#c46bff'], [100, '#360868']]);
      const s2 = sh.rad('ae2', 34, 28, 65, [[0, '#ebfeff'], [40, '#38f2ff'], [100, '#06365e']]);
      const s3 = sh.rad('ae3', 34, 28, 65, [[0, '#fffce0'], [40, '#ffe84d'], [100, '#7c3400']]);
      return [
        E(24, 25, 15.5, 11, 'none', 'rgba(56,242,255,0.38)', 1.2, 'rotate(-18 24 25)'),
        P('M15.5 14.5 L23 11 L25 18 L32 15.2', 'none', '#fff078', 2.4),
        P('M34.5 20 L31 28 L27 26.8 L26 33', 'none', '#38f2ff', 2.4),
        P('M13.5 19 L17 28 L21 26 L22 33', 'none', '#e094ff', 2.4),
        G('12,8.4 17.2,13.6 12,18.8 6.8,13.6', s1, INK, 1.5),
        G('36,10.6 41.2,15.8 36,21 30.8,15.8', s2, INK, 1.5),
        G('24,31 30,37 24,43 18,37', s3, INK, 1.5),
        C(11.2, 12.6, 1.3, WHITE, 'none'),
        C(35.2, 14.8, 1.3, WHITE, 'none'),
        C(23, 35.8, 1.5, WHITE, 'none'),
      ];
    },
  },
  air_blade: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('bioBloom'), 'none', 0, {opacity: '0.52'}),
      P('M7.5 36.2 C10.8 14.8 25.5 6.8 41.2 10.8 C28.2 15.8 22 24 19.5 39.2 L7.5 36.2 Z', sh.u('bio'), INK, 1.8),
      P('M12.5 33.8 C16 18.2 27 11.8 37.2 13.2 C27 17.5 21.8 24.8 19.8 35.2 Z', WHITE, 'none', 0, {opacity: '0.86'}),
      L(27, 29.5, 40, 23, '#38f2ff', 2.1),
      L(29, 36.2, 41, 30.2, '#2ef296', 1.9),
      star4(38, 11.8, 3.8, 1.0, WHITE, 'none'),
    ],
  },
  airstrike: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 37.5, 13.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.86'}),
      // Angular stealth delta cyber-bomber
      P('M24 5.8 L29.5 16 L42.2 21 L29.5 24.2 L27.5 32.8 L24 29 L20.5 32.8 L18.5 24.2 L5.8 21 L18.5 16 Z', sh.u('titanium'), INK, 1.7),
      G('24,8.5 26.4,15.8 24,19.2 21.6,15.8', sh.u('cyan'), INK, 0.9),
      L(11, 20.5, 17.8, 18.5, '#ffb347', 1.1),
      L(37, 20.5, 30.2, 18.5, '#ffb347', 1.1),
      G('15.5,32 19.8,37.2 15.5,41.5 11.2,37.2', sh.u('fire'), INK, 1.2),
      G('24,33.5 29.5,39.2 24,44 18.5,39.2', sh.u('gold'), INK, 1.3),
      G('32.5,32 36.8,37.2 32.5,41.5 28.2,37.2', sh.u('fire'), INK, 1.2),
      C(24, 39, 2.0, WHITE, 'none'),
    ],
  },
  drone: {
    theme: 'steel',
    draw: (sh) => [
      L(10.5, 12.5, 37.5, 35.5, sh.u('chrome'), 2.4),
      L(37.5, 12.5, 10.5, 35.5, sh.u('chrome'), 2.4),
      // 4 crisp holographic VTOL rotor shrouds
      C(10.5, 12.5, 5.5, 'rgba(56,242,255,0.24)', '#38f2ff', 1.5),
      C(37.5, 12.5, 5.5, 'rgba(56,242,255,0.24)', '#38f2ff', 1.5),
      C(10.5, 35.5, 5.5, 'rgba(56,242,255,0.24)', '#38f2ff', 1.5),
      C(37.5, 35.5, 5.5, 'rgba(56,242,255,0.24)', '#38f2ff', 1.5),
      C(10.5, 12.5, 1.5, '#e8feff', 'none'),
      C(37.5, 12.5, 1.5, '#e8feff', 'none'),
      C(10.5, 35.5, 1.5, '#e8feff', 'none'),
      C(37.5, 35.5, 1.5, '#e8feff', 'none'),
      // Angular stealth fuselage + crimson targeting optic
      G('24,13.5 31.5,19.5 30,30.5 24,34.5 18,30.5 16.5,19.5', sh.u('titanium'), INK, 1.7),
      G('24,20.5 27.5,24 24,27.5 20.5,24', sh.u('crimson'), INK, 1.1),
      C(23.2, 23.2, 1.0, WHITE, 'none'),
    ],
  },

  // =========================================================================
  // 6 GATLING TURRET MECHANICAL PARTS (Optics, Gunshield, Rotary Barrels,
  // Drive Motor, Belt Ammo Drum, Hydraulic Stabilizer)
  // =========================================================================
  helmet: {
    // Fire-Control Optics (火控瞄具): armored electro-optic sight pod + targeting lens + crosshair
    theme: 'steel',
    draw: (sh) => [
      C(24, 23, 16.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.42'}),
      // Picatinny rail mount clamp base
      P('M12 34.5 H36 L34 40.5 H14 Z', sh.u('obsidian'), INK, 1.6),
      // Armored cylindrical electro-optic scope housing
      P('M8.5 16.5 L14 11.5 H34 L39.5 16.5 V30.5 L34 34.5 H14 L8.5 30.5 Z', sh.u('titanium'), INK, 1.8),
      R(16, 8.2, 16, 4.0, sh.u('gold'), INK, 1.0, 1.3),
      // Luminous precision targeting optic lens + crosshair reticle
      C(24, 23, 9.2, sh.u('obsidian'), INK, 1.5),
      C(24, 23, 6.8, sh.u('cyan'), INK, 1.2),
      L(24, 15.2, 24, 19.2, '#ffffff', 1.2),
      L(24, 26.8, 24, 30.8, '#ffffff', 1.2),
      L(16.2, 23, 20.2, 23, '#ffffff', 1.2),
      L(27.8, 23, 31.8, 23, '#ffffff', 1.2),
      C(24, 23, 2.0, '#ff4858', 'none'),
      C(21.2, 19.8, 1.5, WHITE, 'none', 0, {opacity: '0.88'}),
    ],
  },
  armor: {
    // Armored Gunshield (装甲护盾架): sloped heavy bolted ballistic turret shield + barrel embrasure
    theme: 'steel',
    draw: (sh) => [
      // Heavy V-angled composite turret ballistic shield
      P('M6.5 13 L15 7.5 H33 L41.5 13 L39 38.5 L24 42.5 L9 38.5 Z', sh.u('titanium'), INK, 1.8),
      P('M11 14.5 H37 L35 35 L24 38 L13 35 Z', sh.u('metalDark'), INK, 1.3),
      // Central armored rotary-barrel embrasure port
      G('19,17 29,17 31,24 29,31 19,31 17,24', sh.u('obsidian'), '#38f2ff', 1.4),
      C(24, 24, 3.6, sh.u('cyan'), INK, 1.1),
      // Top amber hazard bar + side anchor rivets
      R(14.5, 10.2, 19, 3.2, sh.u('gold'), INK, 0.8, 1.1),
      C(12.2, 19, 1.3, '#cfe2f2', INK, 0.8),
      C(35.8, 19, 1.3, '#cfe2f2', INK, 0.8),
      C(13.2, 33, 1.3, '#cfe2f2', INK, 0.8),
      C(34.8, 33, 1.3, '#cfe2f2', INK, 0.8),
    ],
  },
  bracer: {
    // Rotary Barrels (旋转枪管组): multi-barrel Gatling cluster with twin fluted steel clamp discs
    theme: 'gold',
    draw: (sh) => [
      C(37, 13, 10.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.52'}),
      ['g', {transform: 'rotate(-32 24 24)'}, [
        // 4 layered precision steel rotary barrels
        R(5.5, 15.2, 34, 3.2, sh.u('chrome'), INK, 0.9, 1.2),
        R(5.5, 19.6, 36.5, 3.6, sh.u('titanium'), INK, 0.9, 1.2),
        R(5.5, 24.4, 36.5, 3.6, sh.u('metalDark'), INK, 0.9, 1.2),
        R(5.5, 29.0, 34, 3.2, sh.u('obsidian'), INK, 0.9, 1.2),
        // Rear receiver collar + twin fluted golden barrel clamp rings
        R(4.2, 13.8, 6.2, 20.2, sh.u('obsidian'), INK, 1.4, 1.5),
        R(16.5, 13.4, 4.4, 21.0, sh.u('gold'), INK, 1.0, 1.4),
        R(30.2, 13.6, 4.4, 20.6, sh.u('gold'), INK, 1.0, 1.4),
        // Incandescent muzzle tip flare
        R(39.2, 17.5, 3.2, 13.0, sh.u('fire'), INK, 0.8, 1.1),
      ]],
    ],
  },
  gloves: {
    // Rotary Drive Motor (电机驱动器): finned brushless electric servo motor + copper stator coils + drive gear
    theme: 'physical',
    draw: (sh) => [
      C(24, 24, 16, sh.u('voltBloom'), 'none', 0, {opacity: '0.42'}),
      // Cylindrical finned brushless servo housing
      R(8.5, 13.5, 23, 21, sh.u('titanium'), INK, 3.2, 1.8),
      // Copper/gold electromagnetic stator cooling fins
      R(12.2, 14.5, 3.2, 19, sh.u('copper'), INK, 0.6, 1.1),
      R(17.4, 14.5, 3.2, 19, sh.u('gold'), INK, 0.6, 1.1),
      R(22.6, 14.5, 3.2, 19, sh.u('copper'), INK, 0.6, 1.1),
      // High-torque output rotor shaft & toothed drive pinion gear
      R(31.2, 19.5, 5.2, 9.0, sh.u('chrome'), INK, 0.8, 1.4),
      G('36.2,14.5 41.2,17 41.2,31 36.2,33.5', sh.u('gold'), INK, 1.4),
      // Electric power bolt indicator badge
      G('20.8,17.2 14.6,24.8 18.8,24.8 16.5,31.2 24.4,22.8 20.0,22.8', '#38f2ff', INK, 0.9),
    ],
  },
  pants: {
    // Belt Ammo Drum (弹链供弹箱): heavy cylindrical rotary ammo drum + advancing brass cartridge belt
    theme: 'steel',
    draw: (sh) => [
      // Heavy bolted cylindrical rotary ammunition drum
      C(19.5, 26.5, 12.8, sh.u('metalDark'), INK, 1.8),
      C(19.5, 26.5, 8.6, sh.u('titanium'), INK, 1.4),
      C(19.5, 26.5, 3.4, sh.u('obsidian'), '#ffb347', 1.3),
      // Advancing golden brass cartridge belt looping upward to feed chute
      P('M23.5 14.5 Q31.5 8.5 39.5 11.5 L38.5 23.5 Q33 20.5 29.5 24.5 Z', sh.u('obsidian'), INK, 1.5),
      R(28.2, 10.6, 3.2, 9.6, sh.u('gold'), INK, 0.8, 1.1),
      R(32.4, 10.4, 3.2, 9.8, sh.u('gold'), INK, 0.8, 1.1),
      R(36.4, 11.2, 3.2, 9.6, sh.u('fire'), INK, 0.8, 1.1),
      // Hazard stencil stripe on drum front
      R(12.2, 33.4, 14.6, 3.0, '#ffb347', INK, 0.7, 0.9),
    ],
  },
  boots: {
    // Hydraulic Stabilizer (液压稳座): splayed steel tripod outrigger legs + chrome pistons + swivel ring
    theme: 'physical',
    draw: (sh) => [
      // Upper toothed azimuth turret ring & central column
      E(24, 12.5, 11.5, 4.4, sh.u('titanium'), INK, 1.6),
      R(18.5, 14.5, 11, 10.5, sh.u('metalDark'), INK, 1.2, 1.5),
      // Left, right & center splayed hydraulic outrigger legs
      P('M18.5 22 L6.5 36.5 H14.5 L22 25.5 Z', sh.u('titanium'), INK, 1.6),
      P('M29.5 22 L41.5 36.5 H33.5 L26 25.5 Z', sh.u('titanium'), INK, 1.6),
      P('M21.2 24.5 H26.8 L28.2 40.5 H19.8 Z', sh.u('chrome'), INK, 1.5),
      // Chrome hydraulic stabilizer pistons
      L(16.8, 19.5, 10.2, 32.5, '#e8f6ff', 2.0),
      L(31.2, 19.5, 37.8, 32.5, '#e8f6ff', 2.0),
      // Heavy bolted anchor footplates with amber caution trim
      R(5.5, 35.5, 10, 4.2, sh.u('gold'), INK, 0.9, 1.3),
      R(32.5, 35.5, 10, 4.2, sh.u('gold'), INK, 0.9, 1.3),
      R(18.5, 38.2, 11, 4.2, sh.u('gold'), INK, 0.9, 1.3),
    ],
  },

  // =========================================================================
  // 7 GEM RARITY CUTS (Multi-Faceted 3D Prismatic Cyber Crystals)
  // =========================================================================
  gem_common: {
    theme: 'common',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,6.5 38,24 24,41.5 10,24',
      table: '24,13.5 31.2,24 24,33.5 16.8,24',
      topFacet: '24,6.5 32.2,20 24,25 15.8,20',
      leftFacet: '10,24 15.8,20 24,41.5',
      rightFacet: '38,24 32.2,20 24,41.5',
      cHi: '#f8fafc', cMain: '#cbd5e1', cMid: '#8a99ad', cDark: '#475569', cRim: '#e2e8f0',
      glow: 'rgba(203,213,225,0.24)',
    }),
  },
  gem_fine: {
    theme: 'fine',
    draw: (sh) => gemCut3D(sh, {
      outer: '15.2,7 32.8,7 40,24 32.8,41 15.2,41 8,24',
      table: '18.2,13.8 29.8,13.8 33.4,24 29.8,34.2 18.2,34.2 14.6,24',
      topFacet: '15.2,7 32.8,7 28.5,18.5 19.5,18.5',
      leftFacet: '8,24 15.2,7 19.5,18.5 15.2,41',
      rightFacet: '40,24 32.8,7 28.5,18.5 32.8,41',
      cHi: '#ceffe8', cMain: '#2ef296', cMid: '#10a664', cDark: '#054a2e', cRim: '#8cffd2',
      glow: sh.u('bioBloom'),
    }),
  },
  gem_rare: {
    theme: 'rare',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,5 39,20 33.5,40 14.5,40 9,20',
      table: '24,12.8 32.2,21 29.2,32.5 18.8,32.5 15.8,21',
      topFacet: '24,5 32.8,19 24,24 15.2,19',
      leftFacet: '9,20 15.2,19 14.5,40',
      rightFacet: '39,20 32.8,19 33.5,40',
      cHi: '#e6feff', cMain: '#38f2ff', cMid: '#0094ca', cDark: '#04386c', cRim: '#90f8ff',
      glow: sh.u('cyanBloom'),
    }),
  },
  gem_epic: {
    theme: 'epic',
    draw: (sh) => gemCut3D(sh, {
      outer: '14.2,6 33.8,6 42,16.2 42,31.8 33.8,42 14.2,42 6,31.8 6,16.2',
      table: '17.8,13.8 30.2,13.8 34.2,19 34.2,29 30.2,34.2 17.8,34.2 13.8,29 13.8,19',
      topFacet: '14.2,6 33.8,6 33,18 15,18',
      leftFacet: '6,16.2 15,18 14.2,42 6,31.8',
      rightFacet: '42,16.2 33,18 33.8,42 42,31.8',
      cHi: '#f8e6ff', cMain: '#c46bff', cMid: '#8a20df', cDark: '#38086c', cRim: '#e6b6ff',
      glow: sh.u('energyBloom'),
    }),
  },
  gem_legendary: {
    theme: 'legendary',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,4 39,15.2 34.8,36.8 24,44 13.2,36.8 9,15.2',
      table: '24,12.2 32.2,18.2 29.8,31.8 24,35.8 18.2,31.8 15.8,18.2',
      topFacet: '24,4 32.8,16 24,25 15.2,16',
      leftFacet: '9,15.2 15.2,16 24,44 13.2,36.8',
      rightFacet: '39,15.2 32.8,16 24,44 34.8,36.8',
      cHi: '#fff5cc', cMain: '#ffb347', cMid: '#e86812', cDark: '#782205', cRim: '#ffde90',
      glow: sh.u('goldBloom'),
      extra: [star4(34.8, 12.2, 4.2, 1.1, '#fff8cc', 'none')],
    }),
  },
  gem_mythic: {
    theme: 'mythic',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,5 40,13.8 40,29.8 24,44 8,29.8 8,13.8',
      table: '24,12.8 33.2,17.8 33.2,27.2 24,34.2 14.8,27.2 14.8,17.8',
      topFacet: '24,5 34.8,15 24,24 13.2,15',
      leftFacet: '8,13.8 13.2,15 24,44 8,29.8',
      rightFacet: '40,13.8 34.8,15 24,44 40,29.8',
      cHi: '#ffe4ee', cMain: '#ff3366', cMid: '#c20c40', cDark: '#4e031b', cRim: '#ff90ae',
      glow: sh.u('crimsonBloom'),
      extra: [star4(24, 24, 6.0, 1.6, '#fff4b8', INK, 0.9)],
    }),
  },
  gem_supreme: {
    theme: 'supreme',
    draw: (sh) => gemCut3D(sh, {
      outer: '24,3.5 38,10.2 43,24 38,37.8 24,44.5 10,37.8 5,24 10,10.2',
      table: '24,12.2 32.8,24 24,35.8 15.2,24',
      topFacet: '24,3.5 33.8,14 24,24 14.2,14',
      leftFacet: '5,24 14.2,14 24,44.5 10,37.8',
      rightFacet: '43,24 33.8,14 24,44.5 38,37.8',
      cHi: '#fffbd4', cMain: '#ffe055', cMid: '#ff3366', cDark: '#460a64', cRim: '#38f2ff',
      glow: sh.u('goldBloom'),
      extra: [
        G('24,12.8 32,24 24,35.2 16,24', sh.u('cyan'), INK, 1.3),
        G('24,16.8 28.2,24 24,31.2 19.8,24', WHITE, 'none', 0, {opacity: '0.9'}),
        star4(36.8, 10.2, 4.6, 1.2, '#fff8c4', 'none'),
      ],
    }),
  },

  // =========================================================================
  // 8 CURRENCIES (3D Cyber-Luxe Resources)
  // =========================================================================
  coins: {
    theme: 'gold',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('goldBloom'), 'none', 0, {opacity: '0.54'}),
      C(25.2, 25.4, 14.8, sh.u('goldDeep'), INK, 1.6),
      C(23.5, 23.5, 14.8, sh.u('gold'), INK, 1.8),
      C(23.5, 23.5, 10.5, sh.u('goldDeep'), '#fff4ba', 1.2),
      G('21,15.2 26,15.2 26,31.8 21,31.8', '#fff6c4', INK, 1.2),
      star4(33.2, 12.8, 3.8, 1.0, WHITE, 'none'),
    ],
  },
  blueprints: {
    theme: 'rare',
    draw: (sh) => {
      const bpG = sh.lin('bpg', 0, 0, 1, 1, [[0, '#2a82dc'], [55, '#104488'], [100, '#082048']]);
      return [
        R(8, 9.2, 32, 29.6, bpG, INK, 2.2, 1.8),
        R(12, 13.2, 24, 21.6, 'none', '#38f2ff', 1.0, 1.15),
        L(16, 19.2, 31.8, 19.2, '#d6feff', 1.5),
        L(16, 25.2, 27.8, 25.2, '#d6feff', 1.5),
        L(16, 30.2, 23.2, 30.2, '#7ef4ff', 1.3),
        G('29.5,24.2 33.2,28 29.5,31.8 25.8,28', sh.u('gold'), INK, 1.1),
        C(29.2, 27.4, 1.0, WHITE, 'none'),
      ];
    },
  },
  manuals: {
    theme: 'emerald',
    draw: (sh) => [
      R(10, 7.2, 28, 33.6, sh.u('bio'), INK, 2.6, 1.8),
      R(10, 7.2, 6.8, 33.6, '#084228', INK, 1.4, 1.5),
      R(19.5, 13.2, 13.8, 8.2, sh.u('gold'), INK, 1.2, 1.3),
      L(19.5, 26.8, 33.5, 26.8, '#dcffee', 1.8),
      L(19.5, 32, 30.2, 32, '#8effce', 1.7),
      P('M18 9 H35.5', 'none', 'rgba(255,255,255,0.48)', 1.2),
    ],
  },
  forgingStones: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.6'}),
      G('13,12 28.2,7 40,17.2 35.8,37 17.8,41 8,28', sh.u('copper'), INK, 1.8),
      G('17.2,15.2 28.4,11.2 35,19.8 27.4,32 15.4,27.2', sh.u('fire'), INK, 1.3),
      P('M13.8 19.8 L22 23 L29.2 17.8 M22 23 L25.2 32.5', 'none', '#fff5b0', 1.3),
      star4(26, 19.2, 4.8, 1.2, WHITE, 'none'),
    ],
  },
  washSolvent: {
    theme: 'epic',
    draw: (sh) => [
      C(24, 29, 15.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.64'}),
      R(18.2, 6.2, 11.6, 6.2, sh.u('chrome'), INK, 1.2, 1.5),
      P('M18.5 12.5 L11 29.2 L14.5 40.5 H33.5 L37 29.2 L29.5 12.5 Z', sh.u('energy'), INK, 1.8),
      P('M13.2 30.2 H34.8 L32.2 38.2 H15.8 Z', '#f6beff', 'none', 0, {opacity: '0.84'}),
      P('M18 15.8 L14 27.5', 'none', 'rgba(255,255,255,0.72)', 1.8),
      C(21.5, 27, 2.0, WHITE, 'none'),
      C(27.8, 33, 1.4, '#38f2ff', 'none'),
    ],
  },
  wallMats: {
    theme: 'steel',
    draw: (sh) => [
      R(7, 27, 16, 10.6, sh.u('titanium'), INK, 1.2, 1.6),
      R(25, 27, 16, 10.6, sh.u('obsidian'), INK, 1.2, 1.6),
      R(15.5, 15.8, 17, 10.4, sh.u('chrome'), INK, 1.2, 1.6),
      R(10, 8.2, 28, 6.4, sh.u('gold'), INK, 1.2, 1.5),
      L(12.5, 11.4, 35.5, 11.4, '#fff8cc', 1.1, {opacity: '0.75'}),
    ],
  },
  keys: {
    theme: 'gold',
    draw: (sh) => [
      C(16, 20, 12.5, sh.u('goldBloom'), 'none', 0, {opacity: '0.52'}),
      G('16,11.2 24.5,20 16,28.8 7.5,20', sh.u('gold'), INK, 1.8),
      C(16, 20, 3.2, '#1e1004', '#38f2ff', 1.3),
      R(23.5, 17.6, 17.5, 4.8, sh.u('gold'), INK, 0.9, 1.6),
      R(31.2, 22, 3.6, 7.4, sh.u('goldDeep'), INK, 0.8, 1.4),
      R(36.4, 22, 3.6, 5.8, sh.u('goldDeep'), INK, 0.8, 1.4),
      L(24.8, 19.2, 39, 19.2, '#fff8d4', 1.1),
    ],
  },
  diamonds: {
    theme: 'rare',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.64'}),
      G('13,9.2 35,9.2 43,20 24,41.2 5,20', sh.u('cyan'), INK, 1.8),
      G('13,9.2 35,9.2 29.4,20 18.6,20', '#effeff', 'none', 0, {opacity: '0.94'}),
      G('5,20 18.6,20 24,41.2', '#12a4dc', 'none', 0, {opacity: '0.88'}),
      G('43,20 29.4,20 24,41.2', '#074e90', 'none', 0, {opacity: '0.92'}),
      L(5, 20, 43, 20, INK, 1.3),
      star4(16.8, 12.8, 3.6, 1.0, WHITE, 'none'),
    ],
  },

  // =========================================================================
  // 10 BASTION WALL SKILLS (Cyber Fortress Hardware + Neon VFX)
  // =========================================================================
  shockwave: {
    theme: 'gold',
    draw: (sh) => [
      R(7, 34, 34, 7.2, sh.u('titanium'), INK, 1.4, 1.6),
      R(9.5, 35.8, 29, 2, sh.u('gold'), 'none', 0.6),
      P('M11.5 28.5 Q24 17.5 36.5 28.5', 'none', '#ffe866', 3.0),
      P('M7 20.5 Q24 6 41 20.5', 'none', '#ff8c2c', 2.8),
      P('M14.5 23.8 Q24 16 33.5 23.8', 'none', WHITE, 1.3, {opacity: '0.82'}),
    ],
  },
  reinforced_armor: {
    theme: 'steel',
    draw: (sh) => [
      P('M24 6 L39 12.5 V25.2 L32 37.5 L24 42.8 L16 37.5 L9 25.2 V12.5 Z', sh.u('titanium'), INK, 1.8),
      P('M24 11 L34 15.5 V24.5 L29.2 33.5 L24 37.2 L18.8 33.5 L14 24.5 V15.5 Z', sh.u('chrome'), INK, 1.3),
      R(21.6, 16.5, 4.8, 14.8, sh.u('cyan'), INK, 0.8, 1.0),
      R(16.6, 21.5, 14.8, 4.8, sh.u('cyan'), INK, 0.8, 1.0),
    ],
  },
  fire_moat: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 25, 17.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.68'}),
      R(6.5, 33.2, 35, 8.2, sh.u('obsidian'), INK, 1.4, 1.6),
      // Jagged turbulent plasma-fire wall
      P('M8 33.2 L10.8 19.5 L15.2 24.2 L19 13.2 L23.5 20.8 L27.2 9.5 L31.2 20.2 L35.8 15.8 L39.8 33.2 Z', sh.u('fire'), INK, 1.6),
      P('M14.2 32.5 L17.2 23.5 L21.5 27 L25.2 18.2 L28.8 26.8 L33.8 23.8 L34.2 32.5 Z', '#fff490', 'none'),
    ],
  },
  frag_mines: {
    theme: 'crimson',
    draw: (sh) => [
      C(24, 14.5, 11.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.66'}),
      G('13,24.5 35,24.5 40.2,32.2 35,39 13,39 7.8,32.2', sh.u('obsidian'), INK, 1.8),
      G('16,23.5 32,23.5 35.5,29.5 32,34.5 16,34.5 12.5,29.5', sh.u('titanium'), INK, 1.4),
      C(24, 28.5, 3.8, sh.u('crimson'), INK, 1.2),
      C(23, 27.6, 1.2, WHITE, 'none'),
      star4(24, 11.2, 5.8, 1.5, '#ffe066', INK, 0.9),
    ],
  },
  interceptor_missile: {
    theme: 'fire',
    draw: (sh) => [
      C(13.5, 34.5, 11.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.7'}),
      P('M10.5 37.5 L19.5 28.5', 'none', '#ffd258', 3.4),
      G('9,27 16.4,29 14,36', sh.u('fire'), INK, 1.2),
      ...ordnance3D(26.8, 21.2, -45, 27, 4.4, sh.u('chrome'), sh.u('crimson')),
    ],
  },
  deflect_ranged: {
    theme: 'ice',
    draw: (sh) => [
      C(22, 24, 15.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.48'}),
      P('M16 8 Q32 24 16 40', 'none', '#38f2ff', 4.2),
      P('M16.8 10.8 Q29.8 24 16.8 37.2', 'none', WHITE, 1.5, {opacity: '0.86'}),
      P('M39 13 L25 23 L39 33.8', 'none', '#ffe858', 2.6),
      G('41,34.8 32,35.8 37.2,27.8', sh.u('gold'), INK, 1.2),
    ],
  },
  emergency_shield: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.64'}),
      C(24, 24, 15.4, 'rgba(56,242,255,0.2)', '#38f2ff', 2.0),
      G('24,10 36,16.8 36,31.2 24,38 12,31.2 12,16.8', 'rgba(180,250,255,0.34)', '#ebfeff', 1.6),
      star4(24, 24, 5.8, 1.6, WHITE, 'none'),
    ],
  },
  repair_drone: {
    theme: 'emerald',
    draw: (sh) => [
      C(24, 25, 16.5, sh.u('bioBloom'), 'none', 0, {opacity: '0.52'}),
      G('15,15.5 33,15.5 36.2,24.8 33,34.5 15,34.5 11.8,24.8', sh.u('bio'), INK, 1.8),
      R(21.5, 19, 5, 12, WHITE, 'none', 0.8),
      R(18, 22.5, 12, 5, WHITE, 'none', 0.8),
      L(9, 11.5, 20.5, 11.5, '#88ffd0', 2.5),
      L(27.5, 11.5, 39, 11.5, '#88ffd0', 2.5),
      L(15, 12.2, 15, 15.5, '#c4d8e8', 1.8),
      L(33, 12.2, 33, 15.5, '#c4d8e8', 1.8),
    ],
  },
  electric_fence: {
    theme: 'electric',
    draw: (sh) => [
      R(8, 9.2, 5.6, 31, sh.u('titanium'), INK, 1.0, 1.6),
      R(34.4, 9.2, 5.6, 31, sh.u('titanium'), INK, 1.0, 1.6),
      G('10.8,6.5 13.8,9.8 10.8,13 7.8,9.8', sh.u('volt'), INK, 1.1),
      G('37.2,6.5 40.2,9.8 37.2,13 34.2,9.8', sh.u('volt'), INK, 1.1),
      P('M13.8 15.8 L21 12.5 L26 19.2 L34.2 14.8', 'none', '#ffe84d', 2.6),
      P('M13.8 27.5 L22 23.8 L27 30.8 L34.2 25.8', 'none', '#38f2ff', 2.6),
      P('M13.8 15.8 L21 12.5 L26 19.2 L34.2 14.8', 'none', WHITE, 1.0, {opacity: '0.88'}),
    ],
  },
  warp_counter: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.66'}),
      E(24, 24, 14.8, 16.8, 'rgba(207,110,255,0.26)', '#d878ff', 2.0),
      E(24, 24, 8.6, 10.8, 'rgba(56,242,255,0.4)', '#38f2ff', 1.7),
      P('M24 35 L24 13 M17.2 19.8 L24 13 L30.8 19.8', 'none', WHITE, 2.4),
    ],
  },

  // =========================================================================
  // 6 DAMAGE ELEMENTS + AIR/GROUND + 3D CRATES + PATROL CAR
  // =========================================================================
  physical: {
    theme: 'physical',
    draw: (sh) => [
      ...ordnance3D(24, 23.2, -45, 25.5, 4.6, sh.u('gold'), '#fff6cc'),
      L(9, 38.8, 22, 38.8, '#ffb347', 2.4),
    ],
  },
  fire: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 27, 16.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.7'}),
      P('M24 41.8 L14.2 38.5 L10.2 27.5 L14.8 19.5 L18.2 23.8 L21.8 11.8 L25 16.5 L28.5 6.2 L32.2 17.5 L36.8 21.5 L38.2 32.5 L33.5 39.2 Z', sh.u('fire'), INK, 1.7),
      P('M24 38.2 L18.5 35.8 L17.8 27.8 L21.8 24.5 L24.5 18.2 L28.2 25.2 L30.8 31.2 L28.5 37.2 Z', '#fff494', 'none'),
    ],
  },
  ice: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.6'}),
      G('24,5 35,24 24,43 13,24', sh.u('ice'), INK, 1.8),
      G('24,7.8 24,40.2 15.8,24', 'rgba(255,255,255,0.78)', 'none'),
      L(9.5, 24, 38.5, 24, WHITE, 1.9),
    ],
  },
  electric: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('voltBloom'), 'none', 0, {opacity: '0.66'}),
      G('30,4 12,25 22,25 16,44 37,20.8 26,20.8', sh.u('volt'), INK, 1.8),
      G('27.4,9.5 17.5,23 24,23 20.5,36.5 31.5,22.5 25,22.5', WHITE, 'none'),
    ],
  },
  wind: {
    theme: 'wind',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('bioBloom'), 'none', 0, {opacity: '0.48'}),
      P('M8 17.2 H30.2 C35.8 17.2 35.8 10.2 30.2 10.2 C26.2 10.2 25 13.5 26 14.8', 'none', '#2ef296', 3.0),
      P('M6 25 H37 C42 25 42 32.4 37 32.4 C32.8 32.4 31.5 29.2 32.5 28', 'none', '#a8ffde', 3.0),
      P('M11.5 32.8 H27', 'none', '#38f2ff', 2.6),
    ],
  },
  energy: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.7'}),
      C(24, 24, 13.4, 'rgba(207,110,255,0.26)', '#e498ff', 1.7),
      star4(24, 24, 13.8, 4.2, sh.u('energy'), INK, 1.4),
      C(24, 24, 4.0, WHITE, 'none'),
    ],
  },
  layer_air: {
    theme: 'ice',
    draw: (sh) => [
      P('M5.2 26.8 L15.5 15.5 L24 21.8 L32.5 15.5 L42.8 26.8 L31.2 24.5 L24 31.8 L16.8 24.5 Z', sh.u('cyan'), INK, 1.8),
      P('M10.8 24.2 L17.8 18.8 L24 23.5 L30.2 18.8 L37.2 24.2', 'none', WHITE, 1.2, {opacity: '0.82'}),
    ],
  },
  layer_ground: {
    theme: 'physical',
    draw: (sh) => [
      R(7, 29, 34, 8.4, sh.u('copper'), INK, 1.4, 1.7),
      P('M14 29 L18.8 14.2 H29.2 L34 29', sh.u('gold'), INK, 1.6),
      L(9.5, 33.2, 38.5, 33.2, '#2b160a', 1.4),
    ],
  },
  crate_ordinary: {
    theme: 'rare',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.48'}),
      P('M8 14.2 H40 L38.2 38.8 H9.8 Z', sh.u('titanium'), INK, 1.8),
      P('M7 12.8 H41 L40 22.5 H8 Z', sh.u('cyan'), INK, 1.7),
      R(19.2, 18.5, 9.6, 9.6, sh.u('gold'), INK, 1.4, 1.4),
      G('24,21.2 26,23.2 24,25.2 22,23.2', '#0a1426', 'none'),
      L(10.5, 15.8, 37.5, 15.8, 'rgba(255,255,255,0.7)', 1.3),
    ],
  },
  crate_radiant: {
    theme: 'legendary',
    draw: (sh) => [
      C(24, 24, 18.5, sh.u('goldBloom'), 'none', 0, {opacity: '0.74'}),
      P('M7.5 13.2 H40.5 L38.8 39.8 H9.2 Z', sh.u('goldDeep'), INK, 1.8),
      P('M6.5 11.5 H41.5 L40.5 22.5 H7.5 Z', sh.u('gold'), INK, 1.7),
      G('24,17.2 30.2,24 24,31.8 17.8,24', sh.u('cyan'), INK, 1.4),
      G('24,19.8 27.2,24 24,28.2 20.8,24', WHITE, 'none', 0, {opacity: '0.86'}),
      star4(37.8, 10.2, 4.8, 1.2, '#fff8c4', 'none'),
    ],
  },
  patrol_car: {
    theme: 'emerald',
    draw: (sh) => [
      E(24, 38, 16.8, 2.6, 'rgba(56,242,255,0.38)', 'none'),
      P('M7.8 20 L11 18.5 H37 L40.2 20 V33 H7.8 Z', sh.u('bio'), INK, 1.7),
      P('M13.5 18.5 L17.2 11.2 H30.8 L34.5 18.5 Z', sh.u('cyan'), INK, 1.6),
      P('M18 12.6 H26.2 L24 17.2 H17 Z', 'rgba(255,255,255,0.68)', 'none'),
      R(19.5, 8.2, 4.5, 3, '#ff3366', INK, 0.6, 1.0),
      R(24, 8.2, 4.5, 3, '#38f2ff', INK, 0.6, 1.0),
      C(15.5, 34, 4.8, sh.u('obsidian'), '#d8ecf8', 1.5),
      C(32.5, 34, 4.8, sh.u('obsidian'), '#d8ecf8', 1.5),
      C(15.5, 34, 1.6, '#38f2ff', 'none'),
      C(32.5, 34, 1.6, '#38f2ff', 'none'),
    ],
  },

  // =========================================================================
  // 18 REGULAR ZOMBIES + MINI_RUSHER (v2 Gritty Bio-Horror Realistic Skulls)
  // =========================================================================
  walker: {
    theme: 'zombie',
    draw: (sh) => bioBust3D(sh, {
      hi: '#a6dc8e', skin: '#5a9456', shade: '#284f2c', deep: '#0f2014',
      rim: '#38f2ff', eye: '#f4ff78', eyeGlow: 'rgba(244,255,120,0.48)',
      collarFill: sh.u('trench'),
      extras: [
        // Cybernetic temple scar & exposed metal bolt
        P('M16.5 16.5 L19.2 19.8 M30.2 18 L32.2 20.5', 'none', '#14241a', 1.2),
      ],
    }),
  },
  hyena: {
    theme: 'zombie',
    draw: (sh) => {
      const houndG = sh.lin('hyg', 0, 0, 1, 1, [[0, '#e6b27e'], [42, '#9e6238'], [82, '#4a2816'], [100, '#1e0e08']]);
      return [
        // Jagged swept predator ears
        G('11.5,19.5 8,5.8 20.5,13.2', sh.u('copper'), INK, 1.6),
        G('36.5,19.5 40,5.8 27.5,13.2', sh.u('copper'), INK, 1.6),
        // Angular snarling cyber-hound skull & elongated snout
        P('M12 19.5 L15.5 12.2 H32.5 L36 19.5 L32 30.5 L24 38.5 L16 30.5 Z', houndG, INK, 1.7),
        // Chrome cyber-jaw hinge plating
        P('M12.5 23 L16.2 29.8 L14 31.8 L10.8 25 Z M35.5 23 L31.8 29.8 L34 31.8 L37.2 25 Z', sh.u('titanium'), INK, 1.1),
        // Slanted blazing crimson beast optics
        E(18.5, 21.5, 3.6, 2.0, 'rgba(255,46,82,0.58)', 'none'),
        E(29.5, 21.5, 3.6, 2.0, 'rgba(255,46,82,0.58)', 'none'),
        G('15,19.5 21.8,21.8 19.8,23.6 15.8,21.8', '#ff3458', 'none'),
        G('33,19.5 26.2,21.8 28.2,23.6 32.2,21.8', '#ff3458', 'none'),
        // Snarling fangs
        G('18,30.5 30,30.5 28.2,35.5 19.8,35.5', '#1a060b', INK, 1.2),
        G('19.2,30.8 21.2,34.8 23,30.8 25,30.8 26.8,34.8 28.8,30.8', sh.u('ivory'), 'none'),
      ];
    },
  },
  heavy: {
    theme: 'zombie',
    draw: (sh) => bioBust3D(sh, {
      hi: '#88bc8c', skin: '#4c7652', shade: '#243f29', deep: '#0e1b12',
      rim: '#ffb347', eye: '#ffbc42', eyeGlow: 'rgba(255,188,66,0.54)',
      collarFill: sh.u('metalDark'),
      wide: true, sx: 1.08, sy: 1.04, cy: 26,
      extras: [
        // Heavy bolted steel brow plate + hazard amber visor strip
        P('M10.2 15.5 L14.5 9.2 H33.5 L37.8 15.5 L35.5 19.5 H12.5 Z', sh.u('titanium'), INK, 1.6),
        R(17.5, 11.8, 13, 2.4, '#ffb347', 'none', 0.6),
      ],
    }),
  },
  twohead: {
    theme: 'zombie',
    draw: (sh) => {
      const h1 = sh.lin('th1', 0, 0, 1, 1, [[0, '#a6ea8e'], [48, '#589a50'], [100, '#18361c']]);
      const h2 = sh.lin('th2', 0, 0, 1, 1, [[0, '#b6f498'], [48, '#66aa5a'], [100, '#1e4222']]);
      return [
        // Shared hulking mutated torso shoulders
        P('M6.5 42.5 L11 33 H37 L41.5 42.5 Z', sh.u('obsidian'), INK, 1.5),
        // Left angular bio-skull
        P('M7.5 23 L10 14.5 L18 13 L23 18.5 L21.5 29 L15 34.5 L9.5 30.5 Z', h1, INK, 1.6),
        // Right angular bio-skull
        P('M25 18.5 L30 13 L38 14.5 L40.5 23 L38.5 30.5 L33 34.5 L26.5 29 Z', h2, INK, 1.6),
        // Fierce slanted eyes on both skulls
        G('10.2,21.5 15.2,22.8 14,24.4 10.8,23.4', '#ffe858', 'none'),
        G('20.2,21.5 16.6,22.8 17.5,24.4 19.8,23.4', '#ffe858', 'none'),
        G('27.8,21.5 31.4,22.8 30.5,24.4 28.2,23.4', '#38f2ff', 'none'),
        G('37.8,21.5 32.8,22.8 34,24.4 37.2,23.4', '#38f2ff', 'none'),
        // Twin snarling jaws
        G('11,28 19.5,28 18.2,31.8 12.2,31.8', '#1a060c', INK, 1.0),
        G('28.5,28 37,28 35.8,31.8 29.8,31.8', '#1a060c', INK, 1.0),
      ];
    },
  },
  crow: {
    theme: 'ice',
    draw: (sh) => [
      // Serrated carbon-fiber biomechanical swept wings
      P('M4.5 21.5 L15.5 10.2 L24 19.2 L32.5 10.2 L43.5 21.5 L37.5 26.8 L30.5 23.5 L24 25.5 L17.5 23.5 L10.5 26.8 Z', sh.u('obsidian'), INK, 1.7),
      P('M8.5 20.5 L15.8 13.5 L22.5 19.2 M39.5 20.5 L32.2 13.5 L25.5 19.2', 'none', '#38f2ff', 1.1, {opacity: '0.72'}),
      // Angular skull-bird cranium + hooked gold-steel beak
      G('24,14.5 30.8,21.2 28.5,29 24,31.5 19.5,29 17.2,21.2', sh.u('titanium'), INK, 1.6),
      G('24,24.8 28.6,34.5 24,38.2 19.4,34.5', sh.u('gold'), INK, 1.4),
      G('19.2,20.5 22.8,21.8 21.8,23.2 19.5,22.2', '#ff3366', 'none'),
      G('28.8,20.5 25.2,21.8 26.2,23.2 28.5,22.2', '#ff3366', 'none'),
    ],
  },
  wasp: {
    theme: 'electric',
    draw: (sh) => [
      // Razor veined translucent cyber-insect wings
      G('22,19.5 7,8.5 5.8,17.2 16.5,23.2', 'rgba(130,248,255,0.44)', '#38f2ff', 1.3),
      G('26,19.5 41,8.5 42.2,17.2 31.5,23.2', 'rgba(130,248,255,0.44)', '#38f2ff', 1.3),
      // Segmented angular wasp carapace + compound optic head
      G('24,11 32.5,20.5 30.5,34.5 24,41 17.5,34.5 15.5,20.5', sh.u('volt'), INK, 1.7),
      R(16.2, 22.2, 15.6, 3.0, '#0a0e16', 'none', 0.4),
      R(17.5, 28.2, 13, 3.0, '#0a0e16', 'none', 0.4),
      G('18.5,16.5 22.8,18.2 21.2,20 18.2,18.4', '#ff3366', 'none'),
      G('29.5,16.5 25.2,18.2 26.8,20 29.8,18.4', '#ff3366', 'none'),
      G('21,38.5 27,38.5 24,45.2', sh.u('bio'), INK, 1.3),
    ],
  },
  basketball: {
    theme: 'fire',
    draw: (sh) => [
      ...bioBust3D(sh, {
        hi: '#a2e48a', skin: '#589c52', shade: '#26522a', deep: '#0f2214',
        rim: '#ffb347', eye: '#ff9638', eyeGlow: 'rgba(255,150,56,0.52)',
        collarFill: sh.u('crimson'),
        cx: 21, cy: 21.5, sx: 0.88, sy: 0.88,
      }),
      // Incendiary cyber-basketball orb
      C(34.5, 34.5, 7.6, sh.u('fire'), INK, 1.6),
      L(27.2, 34.5, 41.8, 34.5, INK, 1.2),
      L(34.5, 27.2, 34.5, 41.8, INK, 1.2),
      P('M29.8 29.2 Q34.5 34.5 29.8 39.8', 'none', INK, 1.1),
      C(32.2, 31.8, 1.8, 'rgba(255,255,255,0.46)', 'none'),
    ],
  },
  tennis: {
    theme: 'emerald',
    draw: (sh) => [
      ...bioBust3D(sh, {
        hi: '#a4e890', skin: '#5ca45a', shade: '#285830', deep: '#102416',
        rim: '#2ef296', eye: '#78ffb8', eyeGlow: 'rgba(120,255,184,0.5)',
        collarFill: sh.u('obsidian'),
        cx: 21, cy: 22, sx: 0.88, sy: 0.88,
      }),
      C(34.5, 33.8, 6.8, sh.u('bio'), INK, 1.6),
      P('M30.2 29.6 Q34.5 33.8 30.2 38', 'none', WHITE, 1.3),
      P('M38.8 29.6 Q34.5 33.8 38.8 38', 'none', WHITE, 1.3),
    ],
  },
  antenna: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 7.5, 6.8, sh.u('voltBloom'), 'none', 0, {opacity: '0.8'}),
      L(24, 6.5, 24, 15.8, sh.u('chrome'), 2.3),
      G('24,4 27.8,7.5 24,11 20.2,7.5', sh.u('volt'), INK, 1.2),
      P('M16 9.5 Q18.5 7.5 16 5.5 M32 9.5 Q29.5 7.5 32 5.5', 'none', '#38f2ff', 1.2),
      ...bioBust3D(sh, {
        hi: '#92e8c4', skin: '#4c8e70', shade: '#1f4a38', deep: '#0c201a',
        rim: '#ffe84d', eye: '#38f2ff', eyeGlow: 'rgba(56,242,255,0.58)',
        collarFill: sh.u('metalDark'),
        cy: 27.5, sx: 0.94, sy: 0.92,
      }),
    ],
  },
  shield: {
    theme: 'steel',
    draw: (sh) => [
      ...bioBust3D(sh, {
        hi: '#94dc88', skin: '#508e50', shade: '#244e28', deep: '#0e2012',
        rim: '#38f2ff', eye: '#ff5278', eyeGlow: 'rgba(255,82,120,0.5)',
        cy: 19, sx: 0.84, sy: 0.82,
      }),
      // Heavy angular ballistic riot shield with glowing viewport
      P('M10.5 22.8 H37.5 L35.8 41.8 H12.2 Z', sh.u('titanium'), INK, 1.8),
      G('14.8,26 33.2,26 32,31.2 16,31.2', sh.u('cyan'), INK, 1.3),
      P('M16.8 27.2 H24 L21.8 30.2 H16.6 Z', 'rgba(255,255,255,0.78)', 'none'),
      L(14.5, 36.2, 33.5, 36.2, '#ffb347', 1.6),
    ],
  },
  armored: {
    theme: 'steel',
    draw: (sh) => [
      // Heavy juggernaut bolted titanium war-helm
      P('M9.5 18.5 L14 9.2 H34 L38.5 18.5 L36.2 38.2 L24 41.5 L11.8 38.2 Z', sh.u('titanium'), INK, 1.8),
      P('M13.5 12.5 H34.5 L35.8 18 H12.2 Z', sh.u('metalDark'), INK, 1.2),
      // Cracked burning crimson optic slit
      G('14.5,19.2 33.5,19.2 31.8,24.8 16.2,24.8', sh.u('fire'), INK, 1.4),
      P('M21.5 19.5 L23.5 24.5', 'none', '#fff8c4', 1.2),
      // Heavy respirator grill
      P('M15 29 H33 L31.2 35.8 H16.8 Z', sh.u('chrome'), INK, 1.3),
      L(19.5, 29.5, 19.5, 35.4, INK, 1.2),
      L(24, 29.5, 24, 35.4, INK, 1.2),
      L(28.5, 29.5, 28.5, 35.4, INK, 1.2),
      star4(36.5, 11.5, 4.2, 1.1, '#38f2ff', 'none'),
    ],
  },
  bandage: {
    theme: 'emerald',
    draw: (sh) => bioBust3D(sh, {
      hi: '#fcf6e8', skin: '#d2c6aa', shade: '#8e8268', deep: '#3c362a',
      rim: '#2ef296', eye: '#2ef296', eyeGlow: 'rgba(46,242,150,0.58)',
      collarFill: '#4a4336',
      extras: [
        // Asymmetric stained medical wraps & glowing crimson bio-cross
        P('M13.5 19.5 L34.5 22.8 M14.8 28.5 L33.2 26.2', 'none', '#746850', 1.6),
        R(21.6, 8.8, 4.8, 8.8, sh.u('crimson'), INK, 0.8, 1.1),
        R(19.6, 10.8, 8.8, 4.8, sh.u('crimson'), INK, 0.8, 1.1),
      ],
    }),
  },
  flame: {
    theme: 'fire',
    draw: (sh) => [
      C(24, 17, 16.5, sh.u('fireBloom'), 'none', 0, {opacity: '0.72'}),
      // Jagged incandescent flame crown
      P('M11 22.5 L14.5 10.2 L19.2 15.5 L24 5.5 L28.8 15.5 L33.5 10.2 L37 22.5 Z', sh.u('fire'), INK, 1.6),
      ...bioBust3D(sh, {
        hi: '#ff8a50', skin: '#b8381e', shade: '#64180e', deep: '#280706',
        rim: '#ffe84d', eye: '#fff478', eyeGlow: 'rgba(255,244,120,0.62)',
        collarFill: '#2c0b0a',
        cy: 27.5, sx: 0.94, sy: 0.92,
      }),
    ],
  },
  lizard: {
    theme: 'electric',
    draw: (sh) => {
      const lizG = sh.lin('liz', 0, 0, 1, 1, [[0, '#88ffd8'], [42, '#2e8e78'], [82, '#103630'], [100, '#071c1a']]);
      return [
        // Swept armored bio-reptile head & dorsal spikes
        G('10.5,14.5 14.5,7.2 19,12.5', sh.u('volt'), INK, 1.2),
        G('37.5,14.5 33.5,7.2 29,12.5', sh.u('volt'), INK, 1.2),
        G('8.5,20.5 16.8,11.5 31.2,11.5 39.5,20.5 32.5,37.8 24,41 15.5,37.8', lizG, INK, 1.8),
        // Fierce vertical-slit volt reptile eyes
        G('14.2,19.8 21.2,21.5 19.5,24.5 14.8,22.8', sh.u('volt'), INK, 1.1),
        G('33.8,19.8 26.8,21.5 28.5,24.5 33.2,22.8', sh.u('volt'), INK, 1.1),
        L(17.8, 20.8, 17.8, 23.6, INK, 1.2),
        L(30.2, 20.8, 30.2, 23.6, INK, 1.2),
        // Crackling forehead bio-bolt
        G('26.4,6 19.6,15.8 25,15.8 21.6,23.8 29.4,13.8 24,13.8', sh.u('volt'), INK, 1.1),
      ];
    },
  },
  frostbeast: {
    theme: 'ice',
    draw: (sh) => [
      C(24, 24, 16.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.54'}),
      // Jagged crystalline ice-golem silhouette
      G('8.2,34.5 11.8,14 24,6.2 36.2,14 39.8,34.5 30.8,41 17.2,41', sh.u('ice'), INK, 1.8),
      G('15,15.5 24,9.8 33,15.5 28.8,28.5 19.2,28.5', '#e4fdff', INK, 1.2),
      G('15.8,22.8 21.8,24.4 20.5,26.8 16.4,25.2', '#061a2e', '#38f2ff', 0.9),
      G('32.2,22.8 26.2,24.4 27.5,26.8 31.6,25.2', '#061a2e', '#38f2ff', 0.9),
      C(18.8, 24.8, 1.0, '#78f8ff', 'none'),
      C(29.2, 24.8, 1.0, '#78f8ff', 'none'),
      L(16.5, 34, 31.5, 34, '#083258', 1.6),
    ],
  },
  berserker: {
    theme: 'crimson',
    draw: (sh) => [
      ...bioBust3D(sh, {
        hi: '#ee8280', skin: '#aa3e42', shade: '#5c1820', deep: '#24070c',
        rim: '#ff3366', eye: '#ff3868', eyeGlow: 'rgba(255,56,104,0.64)',
        collarFill: '#2a0810',
        cy: 20.5, sx: 0.92, sy: 0.86,
      }),
      // Blood-stained heavy cyber-cleaver blade across foreground
      P('M6.8 31.2 H36.5 L41.5 34.8 L36.5 38.8 H6.8 Z', sh.u('chrome'), INK, 1.6),
      R(6.8, 31.2, 10.5, 7.6, sh.u('crimson'), INK, 1.2, 1.4),
      L(19.5, 33.2, 36, 33.2, WHITE, 1.0, {opacity: '0.72'}),
    ],
  },
  splitter: {
    theme: 'energy',
    draw: (sh) => {
      const sp1 = sh.lin('sp1', 0, 0, 1, 1, [[0, '#e6b8ff'], [48, '#8c4ed0'], [100, '#2e0e56']]);
      const sp2 = sh.lin('sp2', 0, 0, 1, 1, [[0, '#f4ceff'], [48, '#a864ea'], [100, '#3c126c']]);
      const sp3 = sh.lin('sp3', 0, 0, 1, 1, [[0, '#c8ffd4'], [48, '#4ec862'], [100, '#144820']]);
      return [
        // 3 angular dividing bio-skulls
        G('9,21 14,12.5 22,14.5 23.5,24 18,30.5 10.5,28', sp1, INK, 1.6),
        G('24.5,23.5 31,16.5 39,19.5 40,29 34,35 26,31.5', sp2, INK, 1.6),
        G('16,33 21.5,27 28,29.5 28.5,37.5 22.5,41.5 16.5,38.5', sp3, INK, 1.5),
        G('12.5,20 17.5,21.2 16.2,22.8 13,21.8', '#fff478', 'none'),
        G('29.2,24 34.5,25.2 33.2,26.8 29.8,25.8', '#fff478', 'none'),
        G('20,33.5 24.5,34.5 23.5,36 20.5,35', '#38f2ff', 'none'),
      ];
    },
  },
  burrower: {
    theme: 'physical',
    draw: (sh) => [
      // Fractured asphalt rubble rim
      G('6,37.5 12.5,32 24,33.5 35.5,32 42,37.5 36.5,41.5 11.5,41.5', '#3a2618', INK, 1.6),
      // Segmented chitin subterranean maw emerging upward
      P('M12.5 36 L14.5 16.5 L20 9.5 H28 L33.5 16.5 L35.5 36 Z', sh.u('copper'), INK, 1.8),
      L(14.5, 29.5, 33.5, 29.5, '#2e160a', 1.4),
      C(24, 20.8, 6.2, '#1e060a', INK, 1.4),
      star4(24, 20.8, 5.2, 1.5, sh.u('ivory'), 'none'),
    ],
  },
  mini_rusher: {
    theme: 'zombie',
    draw: (sh) => bioBust3D(sh, {
      hi: '#ceff90', skin: '#78cc50', shade: '#366e22', deep: '#14300e',
      rim: '#ff3366', eye: '#ff3458', eyeGlow: 'rgba(255,52,88,0.58)',
      collarFill: '#182418',
      cx: 26, cy: 26.5, sx: 0.78, sy: 0.78,
      extras: [
        // High-speed neon motion streaks
        L(6, 20, 14.5, 22.5, '#38f2ff', 1.6),
        L(5.5, 26.5, 13.5, 27.2, '#ff3366', 1.5),
        L(7.5, 32.5, 14.5, 31.8, '#38f2ff', 1.4),
      ],
    }),
  },

  // =========================================================================
  // 11 ICONIC BOSSES (v2 Terrifying AAA Raid Colossi with Angular Threat)
  // =========================================================================
  boss_corpse_ball: {
    theme: 'boss',
    draw: (sh) => {
      const cb = sh.lin('cb', 0, 0, 1, 1, [[0, '#a6be84'], [46, '#50663c'], [100, '#162010']]);
      return [
        C(24, 25, 18.5, sh.u('crimsonBloom'), 'none', 0, {opacity: '0.58'}),
        // Jagged armored biomechanical bone-steel sphere with protruding iron ribs
        G('24,6.5 34.5,11 41.5,20.5 39.5,33.5 31,41.5 17,41.5 8.5,33.5 6.5,20.5 13.5,11', cb, INK, 1.9),
        // Corroded iron rib-bands binding the amalgamated skulls
        P('M9.5 24 H38.5 M24 8.5 V39.5', 'none', '#1c2632', 2.2),
        // Three sharp angular snarling skull reliefs
        G('10.5,18 15.8,12.5 21.8,17.2 19.6,23.8 12.6,23.8', sh.u('bone'), INK, 1.3),
        G('26.2,17.2 32.2,12.5 37.5,18 35.4,23.8 28.4,23.8', sh.u('bone'), INK, 1.3),
        G('18,28.5 24,23.5 30,28.5 28.2,37.2 19.8,37.2', sh.u('bone'), INK, 1.3),
        G('13,18.2 18.8,19.8 17.5,21.5 13.6,20.2', '#ff3366', 'none'),
        G('35,18.2 29.2,19.8 30.5,21.5 34.4,20.2', '#ff3366', 'none'),
        G('20.5,29.5 27.5,29.5 26.2,31.8 21.8,31.8', '#ffe852', 'none'),
        G('21,34 27,34 26,36.2 22,36.2', '#1c050a', 'none'),
      ];
    },
  },
  boss_glutton: {
    theme: 'boss',
    draw: (sh) => {
      const gl = sh.lin('gl', 0, 0, 1, 1, [[0, '#c88098'], [45, '#7e3c52'], [100, '#2a0c18']]);
      return [
        C(24, 25, 17.5, sh.u('crimsonBloom'), 'none', 0, {opacity: '0.46'}),
        // Hulking scarred bio-horror cranium split by giant fanged maw
        P('M9 22 L13.5 10.5 H34.5 L39 22 L36.5 37.5 L24 42.5 L11.5 37.5 Z', gl, INK, 1.9),
        // Deep sunken glowing yellow predator slits
        G('13.5,15.5 21.2,17.8 19.5,19.8 14.2,18', '#ffe852', INK, 0.9),
        G('34.5,15.5 26.8,17.8 28.5,19.8 33.8,18', '#ffe852', INK, 0.9),
        // Enormous gaping maw with double serrated fangs
        P('M11 24.8 L24 23.2 L37 24.8 L34.2 36.8 L24 40.2 L13.8 36.8 Z', '#1e040c', INK, 1.7),
        G('13.5,25.2 16.8,31.5 19.8,25.2 24,33 28.2,25.2 31.2,31.5 34.5,25.2', sh.u('ivory'), 'none'),
        G('16.5,36.2 20,31.5 24,37.8 28,31.5 31.5,36.2', sh.u('bone'), 'none'),
      ];
    },
  },
  boss_abyssal: {
    theme: 'ice',
    draw: (sh) => {
      const ab = sh.lin('ab', 0, 0, 1, 1, [[0, '#62f2ff'], [42, '#146286'], [100, '#051c30']]);
      return [
        C(24, 22, 17.5, sh.u('cyanBloom'), 'none', 0, {opacity: '0.58'}),
        // Whipping razor abyssal cyber-tentacles
        P('M6.5 40.5 L11.5 27.5 L17 31 M41.5 40.5 L36.5 27.5 L31 31 M13.5 43 L24 32.5 L34.5 43', 'none', '#28d6f0', 2.8),
        // Jagged glacial-chitin crown fins
        G('11.5,18 6.5,10 16.5,12.5', sh.u('ice'), INK, 1.3),
        G('36.5,18 41.5,10 31.5,12.5', sh.u('ice'), INK, 1.3),
        // Faceted eldritch kraken-skull mantle
        P('M10.5 21.5 L14.5 8.5 L24 5.2 L33.5 8.5 L37.5 21.5 L32 32.5 L24 35.8 L16 32.5 Z', ab, INK, 1.9),
        // Angular bioluminescent triple-slit predator optics
        G('14.2,17.8 22,20.2 20,23 14.8,20.8', '#8effea', INK, 1.0),
        G('33.8,17.8 26,20.2 28,23 33.2,20.8', '#8effea', INK, 1.0),
        G('24,11.5 26.2,15.5 24,18 21.8,15.5', '#e4feff', 'none'),
        // Serrated vertical abyssal mandible
        G('17.5,26.5 30.5,26.5 28.2,32.5 19.8,32.5', '#051424', INK, 1.2),
        G('19.2,26.8 21.4,31 24,26.8 26.6,31 28.8,26.8', '#a8fbff', 'none'),
      ];
    },
  },
  boss_troll: {
    theme: 'emerald',
    draw: (sh) => bioBust3D(sh, {
      hi: '#84ea9e', skin: '#3c8a52', shade: '#1a4c2a', deep: '#0a1e12',
      rim: '#ffb347', eye: '#ff3366', eyeGlow: 'rgba(255,51,102,0.62)',
      collarFill: sh.u('obsidian'),
      wide: true, sx: 1.08, sy: 1.04, cy: 25.5,
      extras: [
        // Massive curved bone war-tusks & iron brow-horns
        G('13.5,34 8.5,21.5 17.8,31.5', sh.u('ivory'), INK, 1.4),
        G('34.5,34 39.5,21.5 30.2,31.5', sh.u('ivory'), INK, 1.4),
        G('12.5,14.5 7.5,7.5 16.5,11.2', sh.u('bone'), INK, 1.3),
        G('35.5,14.5 40.5,7.5 31.5,11.2', sh.u('bone'), INK, 1.3),
      ],
    }),
  },
  boss_harvester: {
    theme: 'steel',
    draw: (sh) => [
      // Heavy angular cyber-reaper chassis
      P('M9.5 14 L14.5 8.5 H33.5 L38.5 14 L36.8 26.5 H11.2 Z', sh.u('titanium'), INK, 1.8),
      // Blazing crimson laser visor slit
      G('14.2,14.8 33.8,14.8 31.8,20.4 16.2,20.4', sh.u('crimson'), INK, 1.4),
      L(17.5, 17.5, 30.5, 17.5, '#ffd4e0', 1.1),
      // Serrated industrial rotary shredder maw
      G('10.5,26.5 37.5,26.5 32.5,34.5 24,43.5 15.5,34.5', sh.u('chrome'), INK, 1.8),
      L(14.5, 30.5, 33.5, 30.5, INK, 1.5),
      L(17.8, 35.5, 30.2, 35.5, INK, 1.5),
      L(24, 27, 24, 42, '#ff3366', 1.2, {opacity: '0.78'}),
    ],
  },
  boss_elem_breaker: {
    theme: 'energy',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('energyBloom'), 'none', 0, {opacity: '0.64'}),
      G('24,4.8 41.2,17.8 34.8,40.2 13.2,40.2 6.8,17.8', '#220e3c', INK, 1.9),
      G('24,10.8 35.2,19.8 30.6,35 17.4,35 12.8,19.8', sh.u('energy'), INK, 1.4),
      G('24,18.2 29.8,24 24,29.8 18.2,24', WHITE, INK, 1.4),
      L(11.5, 11.5, 36.5, 36.5, '#ff3366', 2.8),
    ],
  },
  boss_flame_overlord: {
    theme: 'fire',
    draw: (sh) => {
      const fl = sh.lin('fl', 0, 0, 1, 1, [[0, '#ff8844'], [45, '#b22012'], [100, '#3c0608']]);
      return [
        C(24, 22, 18, sh.u('fireBloom'), 'none', 0, {opacity: '0.72'}),
        // Jagged infernal obsidian-gold horned crown
        G('11.2,18.5 7.8,4.8 18.8,13.5 24,3.8 29.2,13.5 40.2,4.8 36.8,18.5', sh.u('gold'), INK, 1.7),
        // Angular volcanic demon-mech skull
        P('M10.5 23 L14.5 15.2 H33.5 L37.5 23 L33.5 36.8 L24 41.5 L14.5 36.8 Z', fl, INK, 1.9),
        // Glowing magma cracks
        P('M18 16.5 L20.5 21 M30 16.5 L27.5 21', 'none', '#fff278', 1.2),
        G('14.8,23.5 22.5,25.8 18,29.5', '#fff478', 'none'),
        G('33.2,23.5 25.5,25.8 30,29.5', '#fff478', 'none'),
        G('16.5,32.2 31.5,32.2 29.5,36.8 18.5,36.8', sh.u('gold'), INK, 1.3),
      ];
    },
  },
  boss_storm_vanguard: {
    theme: 'electric',
    draw: (sh) => [
      C(24, 24, 17.5, sh.u('voltBloom'), 'none', 0, {opacity: '0.66'}),
      // Razor-swept supersonic storm-valkyrie winged crest
      P('M6.5 13.2 L19.8 21.8 L11 37.2 L24 30.2 L37 37.2 L28.2 21.8 L41.5 13.2 L24 16.2 Z', sh.u('cyan'), INK, 1.8),
      G('24,15.5 31.8,24 24,32.5 16.2,24', sh.u('volt'), INK, 1.6),
      G('24,20 27.5,24 24,28 20.5,24', WHITE, 'none'),
    ],
  },
  boss_warden: {
    theme: 'steel',
    draw: (sh) => [
      // Heavy fortress riot-colossus obsidian helm
      P('M8.5 15 L14 8.5 H34 L39.5 15 L38 38.5 L24 42 L10 38.5 Z', sh.u('obsidian'), INK, 1.9),
      P('M13.5 14 H34.5 L33.5 34.5 H14.5 Z', sh.u('titanium'), INK, 1.5),
      G('16.2,19.2 31.8,19.2 30.5,24.8 17.5,24.8', sh.u('cyan'), INK, 1.4),
      L(18.5, 21.5, 29.5, 21.5, WHITE, 1.0, {opacity: '0.78'}),
      R(16.5, 28.2, 15, 4.4, sh.u('gold'), INK, 0.9, 1.3),
    ],
  },
  boss_chaos_maker: {
    theme: 'supreme',
    draw: (sh) => [
      C(24, 24, 18, sh.u('energyBloom'), 'none', 0, {opacity: '0.7'}),
      C(24, 24, 16.2, '#1e0834', '#ff3366', 1.9),
      G('24,4.8 28.2,14.5 39,10.2 33.4,20.8 43,26 32.4,30 35.5,41 24,34.4 12.5,41 15.6,30 5,26 14.6,20.8 9,10.2 19.8,14.5', sh.u('energy'), INK, 1.6),
      G('24,17 30.8,24 24,31 17.2,24', sh.u('gold'), INK, 1.5),
      C(24, 24, 2.8, '#ff2050', 'none'),
    ],
  },
  boss_wasp_queen: {
    theme: 'boss',
    draw: (sh) => [
      G('22,19 5.5,7.8 4.8,17.2 16.5,23.5', 'rgba(255,196,232,0.56)', '#ff5c94', 1.4),
      G('26,19 42.5,7.8 43.2,17.2 31.5,23.5', 'rgba(255,196,232,0.56)', '#ff5c94', 1.4),
      G('16.8,12 20.5,4.8 24,10.5 27.5,4.8 31.2,12', sh.u('gold'), INK, 1.4),
      G('24,11.5 34.5,21.5 32.5,35.5 24,42 15.5,35.5 13.5,21.5', sh.u('crimson'), INK, 1.8),
      R(15, 22.8, 18, 3.4, '#140610', 'none', 0.4),
      R(16.2, 29, 15.6, 3.4, '#140610', 'none', 0.4),
      G('19.5,39.2 28.5,39.2 24,45.5', sh.u('volt'), INK, 1.4),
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
      G(`24,${inset} ${48 - inset},24 24,${48 - inset} ${inset},24`, sh.u('gold'), INK, 1.8),
      C(24, 24, 3 + (n % 3), WHITE, INK, 1.2),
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
  for (const [offset, color, stopOpacity] of spec.stops) {
    node.appendChild(svgElement(doc, 'stop', {
      offset: `${offset}%`,
      'stop-color': color,
      ...(stopOpacity != null ? {'stop-opacity': String(stopOpacity)} : {}),
    }));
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
    type: 'radial', cx: 30, cy: 20, r: 86,
    stops: [[0, theme.top], [54, theme.mid], [100, theme.bot]],
  });
  appendGradientDef(doc, defs, gid('rim'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, theme.hi], [34, theme.border], [68, '#1a2a42'], [100, theme.rim2]],
  });
  appendGradientDef(doc, defs, gid('sheen'), {
    type: 'linear', x1: 0, y1: 0, x2: 0.55, y2: 1,
    stops: [[0, 'rgba(255,255,255,0.24)'], [44, 'rgba(56,242,255,0.06)'], [100, 'rgba(255,255,255,0)']],
  });
  appendGradientDef(doc, defs, gid('floor'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, 'rgba(3,6,14,0.78)'], [68, 'rgba(3,6,14,0.3)'], [100, 'rgba(3,6,14,0)']],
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
    d: 'M8.5 0.8 H39.5 L47.2 8.5 V39.5 L39.5 47.2 H8.5 L0.8 39.5 V8.5 Z',
    fill: '#03060e',
  }));
  // 2. Recessed 3D-Lit Atmospheric Chamber + Metallic Bevel Border
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M9.2 2.2 H38.8 L45.8 9.2 V38.8 L38.8 45.8 H9.2 L2.2 38.8 V9.2 Z',
    fill: `url(#${gid('bg')})`,
    stroke: `url(#${gid('rim')})`,
    'stroke-width': '1.75',
  }));
  // 3. Sharp Inner Specular Rim + Cyber Corner Reticles + Diagonal Glass Glint
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M10 3.6 H38 M3.6 10 V18',
    fill: 'none',
    stroke: '#ffffff',
    'stroke-width': '0.75',
    opacity: '0.32',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M6 12 V8.4 L8.4 6 H12 M36 6 H39.6 L42 8.4 V12 M42 36 V39.6 L39.6 42 H36 M12 42 H8.4 L6 39.6 V36',
    fill: 'none',
    stroke: theme.accent,
    'stroke-width': '0.95',
    opacity: '0.48',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M9.8 3.2 H38.2 L44.6 9.6 V15.5 L3.4 20.5 V9.6 Z',
    fill: `url(#${gid('sheen')})`,
  }));
  // 4. Grounded 3D Ambient Occlusion Floor Shadow
  svg.appendChild(svgElement(doc, 'ellipse', {
    cx: '24', cy: '41', rx: '14.5', ry: '3.4',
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
  synergy: 'M9.5 5.5L11.4 11.1L17 13L11.4 14.9L9.5 20.5L7.6 14.9L2 13L7.6 11.1ZM18 2.3L19.1 5.4L22.2 6.5L19.1 7.6L18 10.7L16.9 7.6L13.8 6.5L16.9 5.4ZM18.5 15.2L20.8 17.5L18.5 19.8L16.2 17.5Z',
  counter: 'M3 9V5a2 2 0 0 1 2-2h4v2.4H5.4V9H3zM15 3h4a2 2 0 0 1 2 2v4h-2.4V5.4H15V3zM21 15v4a2 2 0 0 1-2 2h-4v-2.4h3.6V15H21zM9 21H5a2 2 0 0 1-2-2v-4h2.4v3.6H9V21zM12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10zm0 2.6a2.4 2.4 0 1 1 0 4.8a2.4 2.4 0 0 1 0-4.8zM12 10.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 0 0 0-2.8z',
  warn: 'M12 2.5L22.2 20.5H1.8L12 2.5zM10.8 8.8h2.4v5.6h-2.4V8.8zM10.8 16.2h2.4v2.3h-2.4v-2.3z',
  air: 'M12 2.5L15 9.5L22 12.2V15L14.8 13.6L14.2 18.2L17.4 20.2V22L12 20.4L6.6 22V20.2L9.8 18.2L9.2 13.6L2 15V12.2L9 9.5L12 2.5z',
  ground: 'M10.5 3h3v7h3.2L12 15.2L7.3 10h3.2V3zM2.5 17h19v4H2.5v-4zm3 1.3v1.4h3v-1.4h-3zm5 0v1.4h3v-1.4h-3zm5 0v1.4h3v-1.4h-3z',
  boss_skull: 'M4.5 3.5L8.2 6.8A7.6 7.6 0 0 1 15.8 6.8L19.5 3.5L18.4 8.8A7.4 7.4 0 0 1 19.6 12.6C19.6 15.6 18 17.8 16 19V21.5H14V19.6H12.8V21.5H11.2V19.6H10V21.5H8V19C6 17.8 4.4 15.6 4.4 12.6A7.4 7.4 0 0 1 5.6 8.8L4.5 3.5zM6.8 11.4L10.6 12.5L9.8 14.7L7.1 13.8ZM17.2 11.4L13.4 12.5L14.2 14.7L16.9 13.8ZM12 14.6L13.1 16.8H10.9Z',
  info: 'M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 0 0 0-19zM10.7 6.8h2.6v2.5h-2.6V6.8zM10.7 10.8h2.6v6.6h-2.6v-6.6z',
  bolt: 'M13.8 2L4.2 13.4h6.3L9.2 22l10.6-12.2h-6.4L13.8 2z',
  rune: 'M7 2h10l5 5v10l-5 5H7l-5-5V7l5-5zm1.2 3.2L5.2 8.2v7.6l3 3h7.6l3-3V8.2l-3-3H8.2zM12 7.5L16.5 12L12 16.5L7.5 12L12 7.5z',
  rune_mark: 'M12 2L20 7v4.5L12 22L4 11.5V7l8-5zm0 3.4L7.2 8.4v2.3L12 17l4.8-6.3V8.4L12 5.4z',
  rune_seal: 'M4 4h16v12l-8 6l-8-6V4zm3 3v7.4l5 3.7l5-3.7V7H7z',
  rune_glyph: 'M12 2l9 5v10l-9 5l-9-5V7l9-5zm0 3.3L6 8.6v6.8l6 3.3l6-3.3V8.6l-6-3.3zM10.5 9h3v6h-3V9z',
  rune_quint: 'M8 2h8l6 6v8l-6 6H8l-6-6V8l6-6zm4 4.2L6.2 12L12 17.8L17.8 12L12 6.2zm0 3.1L14.7 12L12 14.7L9.3 12L12 9.3z',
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
    'data-nav-icon': mapped,
    'aria-hidden': 'true',
    focusable: 'false',
  });
  svg.appendChild(svgElement(doc, 'path', {
    d: UI_PATHS[mapped] || UI_PATHS.battle,
    fill: 'currentColor',
    'fill-rule': 'evenodd',
  }));
  return svg;
}


const DOCK_LINE_SPECS = Object.freeze({
  battle: [
    ['path', {d: 'M5 19L15.5 8.5M14 5l5 5M4.5 15.5l4 4M19 5l-3.5 3.5'}],
    ['path', {d: 'M19 19L8.5 8.5M10 5L5 10M19.5 15.5l-4 4M5 5l3.5 3.5'}],
  ],
  gear: [
    ['path', {d: 'M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6'}],
    ['path', {d: 'M6 7.5L8 6h8l2 1.5V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V7.5z'}],
    ['path', {d: 'M9 11h6v4.5H9V11zM6 12H4v4h2M18 12h2v4h-2'}],
  ],
  runes: [
    ['polygon', {points: '12,2.5 20,7.5 18,17.5 12,21.5 6,17.5 4,7.5'}],
    ['polygon', {points: '12,6.8 16,12 12,17.2 8,12'}],
    ['path', {d: 'M12 2.5V6.8M12 17.2V21.5'}],
  ],
  skills: [
    ['polygon', {points: '12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2'}],
    ['circle', {cx: '12', cy: '12', r: '2.6'}],
    ['path', {d: 'M12 2.5v6.9M12 14.6v6.9M3.8 7.2l6 3.5M14.2 13.3l6 3.5M20.2 7.2l-6 3.5M9.8 13.3l-6 3.5'}],
  ],
  codex: [
    ['path', {d: 'M3.5 5.5C3.5 4.8 4 4.3 4.7 4.3H9c1.7 0 3 .9 3 2.4v12.8c0-1.1-1.3-1.8-3-1.8H4.7c-.7 0-1.2-.5-1.2-1.2V5.5z'}],
    ['path', {d: 'M20.5 5.5c0-.7-.5-1.2-1.2-1.2H15c-1.7 0-3 .9-3 2.4v12.8c0-1.1 1.3-1.8 3-1.8h4.3c.7 0 1.2-.5 1.2-1.2V5.5z'}],
    ['path', {d: 'M6.2 8.5h3M6.2 11.5h3M14.8 8.5h3M14.8 11.5h3'}],
  ],
});

/**
 * Crisp monochrome line SVG icon for the v11 minimal hairline bottom dock.
 */
export function dockIcon(doc, name, size = 19) {
  const key = DOCK_LINE_SPECS[name] ? name : 'battle';
  const svg = svgElement(doc, 'svg', {
    class: 'ui-icon dock-line-icon',
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.6',
    'stroke-linecap': 'square',
    'stroke-linejoin': 'miter',
    'data-dock-icon': key,
    'aria-hidden': 'true',
    focusable: 'false',
  });
  for (const [tag, attrs] of DOCK_LINE_SPECS[key]) {
    svg.appendChild(svgElement(doc, tag, attrs));
  }
  return svg;
}

export function currencyIcon(doc, currencyId, size = 15) {
  return navIcon(doc, CURRENCY_TO_NAV[currencyId] || 'coin', size);
}

// =========================================================================
// v2 VICE-NOIR × CYBERPUNK 2077 2.5D ELEVATED RAMPART LOBBY DIORAMA (20 BIOMES)
// =========================================================================
const DIORAMA_BIOMES = Object.freeze([
  // 1: Wasteland Outpost (Vice Sunset × Cyan)
  {skyTop: '#070a18', skyMid: '#241838', skyBot: '#943c3c', cloudDark: '#16142c', cloudRim: '#ff9658', sun: '#ffc064', neon: '#38f2ff', neon2: '#ff3b72', road: '#151b2b', fog: '#522638', eye: '#54ff9c'},
  // 2: Harbor Horde (Wet Cyber Port)
  {skyTop: '#040b1a', skyMid: '#0b223a', skyBot: '#1d5672', cloudDark: '#0b1c30', cloudRim: '#62e8ff', sun: '#8ef0ff', neon: '#34f2ff', neon2: '#ff9638', road: '#111d2a', fog: '#174058', eye: '#4effb4'},
  // 3: Frozen Frontline (Glacial Tundra)
  {skyTop: '#050f22', skyMid: '#102a4a', skyBot: '#2e688c', cloudDark: '#0f223c', cloudRim: '#9cf6ff', sun: '#cef8ff', neon: '#78f4ff', neon2: '#b674ff', road: '#162638', fog: '#224c6e', eye: '#72f6ff'},
  // 4: Industrial Ruins (Smelter Amber)
  {skyTop: '#10080c', skyMid: '#2c1718', skyBot: '#7c341e', cloudDark: '#201112', cloudRim: '#ff9a46', sun: '#ffb85c', neon: '#ff8a34', neon2: '#38e2ff', road: '#1e191b', fog: '#48241a', eye: '#ffaa44'},
  // 5: Rift Fortress (Crimson Canyon)
  {skyTop: '#140810', skyMid: '#3a1622', skyBot: '#8c3626', cloudDark: '#261018', cloudRim: '#ff7e52', sun: '#ff9e62', neon: '#ff5e42', neon2: '#2ef2e0', road: '#22171b', fog: '#562622', eye: '#ff6c50'},
  // 6: Shadow Factory (Synthwave Violet)
  {skyTop: '#080518', skyMid: '#1c0f3c', skyBot: '#4e2278', cloudDark: '#140c2c', cloudRim: '#d08aff', sun: '#de9eff', neon: '#bd6eff', neon2: '#34f6ff', road: '#171228', fog: '#321a54', eye: '#d678ff'},
  // 7: Scorched Purgatory (Volcanic Ember)
  {skyTop: '#140406', skyMid: '#3e100c', skyBot: '#942814', cloudDark: '#2a0a0a', cloudRim: '#ff6c34', sun: '#ff9442', neon: '#ff4e24', neon2: '#ffd44c', road: '#221210', fog: '#5a1a12', eye: '#ff6428'},
  // 8: Storm Spire (High-Voltage Squall)
  {skyTop: '#040a1a', skyMid: '#0e1e42', skyBot: '#24467a', cloudDark: '#0b1630', cloudRim: '#ffea68', sun: '#fff288', neon: '#ffe44a', neon2: '#44e8ff', road: '#121b2c', fog: '#1c345c', eye: '#ffe852'},
  // 9: Frost Citadel (Cryo Fortress)
  {skyTop: '#040d20', skyMid: '#0e2648', skyBot: '#265c8a', cloudDark: '#0c1e3a', cloudRim: '#88eeff', sun: '#a8f4ff', neon: '#5ce4ff', neon2: '#e462ff', road: '#132234', fog: '#1c446c', eye: '#6ef2ff'},
  // 10: Chaos Frontline (Neon Magenta Anomaly)
  {skyTop: '#12041e', skyMid: '#300c46', skyBot: '#741e82', cloudDark: '#200a32', cloudRim: '#ff64ea', sun: '#ff8ef0', neon: '#ff3ce0', neon2: '#36fff0', road: '#1d1028', fog: '#4c185e', eye: '#ff52e6'},
  // 11: Polar Deadzone (Aurora Ice)
  {skyTop: '#030b1a', skyMid: '#0a223c', skyBot: '#1c566e', cloudDark: '#081b30', cloudRim: '#68ffe4', sun: '#94ffee', neon: '#52ffd8', neon2: '#66dcff', road: '#102030', fog: '#164058', eye: '#58ffe0'},
  // 12: Magma Abyss (Inferno Trench)
  {skyTop: '#180405', skyMid: '#440e09', skyBot: '#9c2610', cloudDark: '#2c0a08', cloudRim: '#ff8438', sun: '#ffa84a', neon: '#ff6220', neon2: '#ffd048', road: '#22100e', fog: '#601c10', eye: '#ff7828'},
  // 13: Mech Graveyard (Rain-Slicked Steel)
  {skyTop: '#080c14', skyMid: '#182230', skyBot: '#36485a', cloudDark: '#121a24', cloudRim: '#9ee2ff', sun: '#c0ecff', neon: '#72e8ff', neon2: '#ffa248', road: '#181e26', fog: '#283644', eye: '#7ee6ff'},
  // 14: Plague Metropolis (Biohazard Emerald)
  {skyTop: '#051009', skyMid: '#0f2c18', skyBot: '#285c2e', cloudDark: '#0c2012', cloudRim: '#92ff66', sun: '#b2ff80', neon: '#7cff48', neon2: '#ffe048', road: '#132016', fog: '#1e4624', eye: '#86ff54'},
  // 15: Void Rift (Astral Rift)
  {skyTop: '#080416', skyMid: '#1b0b3c', skyBot: '#4c1c82', cloudDark: '#13082a', cloudRim: '#d87eff', sun: '#e49cff', neon: '#c85cff', neon2: '#ff3468', road: '#160d28', fog: '#321456', eye: '#d874ff'},
  // 16: Dark Abbey (Gothic Rose Noir)
  {skyTop: '#0e0614', skyMid: '#281232', skyBot: '#602458', cloudDark: '#1c0c24', cloudRim: '#ff88bc', sun: '#ffa4cc', neon: '#ff5c9c', neon2: '#ffd068', road: '#1c1222', fog: '#401a40', eye: '#ff6ca8'},
  // 17: Skyward Cliff (High-Altitude Horizon)
  {skyTop: '#051026', skyMid: '#12325c', skyBot: '#326ea2', cloudDark: '#0e2444', cloudRim: '#9cecff', sun: '#c6f4ff', neon: '#62deff', neon2: '#ff9666', road: '#162638', fog: '#245480', eye: '#78e6ff'},
  // 18: Iron Throne (Gilded Obsidian Citadel)
  {skyTop: '#0a0910', skyMid: '#1e1b2c', skyBot: '#483e52', cloudDark: '#161420', cloudRim: '#ffd46e', sun: '#ffe494', neon: '#ffc852', neon2: '#74dcff', road: '#1a1824', fog: '#342e40', eye: '#ffd25c'},
  // 19: Doomsday Inferno (Apocalyptic Blood Sky)
  {skyTop: '#180306', skyMid: '#480a0f', skyBot: '#a41a1c', cloudDark: '#2e080a', cloudRim: '#ff5c4e', sun: '#ff7c62', neon: '#ff3438', neon2: '#ff9e32', road: '#240e10', fog: '#681418', eye: '#ff4248'},
  // 20: Ruined Temple (Imperial Gold Twilight)
  {skyTop: '#0e0618', skyMid: '#28123e', skyBot: '#622a74', cloudDark: '#1b0d2c', cloudRim: '#ffe06e', sun: '#ffea92', neon: '#ffd452', neon2: '#46f6e8', road: '#1e132a', fog: '#422052', eye: '#ffde62'},
]);

const BOSS_DIORAMA_OVERRIDE = Object.freeze({
  skyTop: '#14030c', skyMid: '#460a20', skyBot: '#a41834',
  cloudDark: '#240714', cloudRim: '#ff5278', sun: '#ff7064',
  neon: '#ff3366', neon2: '#ffb347', road: '#1a0f1d', fog: '#641226', eye: '#ffe852',
});

export function stageDioramaSvg(doc, chapterIdx = 0, hasBoss = false) {
  const idx = Math.abs(Math.floor(Number(chapterIdx) || 0)) % DIORAMA_BIOMES.length;
  const base = DIORAMA_BIOMES[idx];
  const b = hasBoss ? {...base, ...BOSS_DIORAMA_OVERRIDE, neon2: base.neon} : base;
  const inst = ++gradSeq;
  const g = (slot) => `g_dio_${inst}_${slot}`;

  const svg = svgElement(doc, 'svg', {
    class: 'm-stage-diorama-svg',
    viewBox: '0 0 360 140',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  // Luminous twilight/cyberpunk atmospheric sky & horizon bloom
  appendGradientDef(doc, defs, g('sky'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.skyTop], [34, b.skyMid], [62, b.skyBot], [82, b.fog], [100, '#050812']],
  });
  appendGradientDef(doc, defs, g('horizon'), {
    type: 'radial', cx: 66, cy: 52, r: 58,
    stops: [[0, b.sun, 0.56], [36, b.skyBot, 0.34], [74, b.fog, 0.14], [100, b.skyTop, 0]],
  });
  appendGradientDef(doc, defs, g('sun'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, '#fffbe0', 0.96], [28, b.sun, 0.78], [62, b.skyBot, 0.24], [100, b.skyBot, 0]],
  });
  appendGradientDef(doc, defs, g('cloud'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.cloudDark, 0.88], [68, b.cloudDark, 0.74], [92, b.cloudRim, 0.48], [100, b.sun, 0.22]],
  });
  appendGradientDef(doc, defs, g('farCity'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.cloudDark, 0.86], [58, b.fog, 0.68], [100, b.fog, 0.28]],
  });
  appendGradientDef(doc, defs, g('midCity'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#0a1122', 0.96], [62, '#070b18', 0.98], [100, '#050812', 1]],
  });
  appendGradientDef(doc, defs, g('facadeL'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, b.neon, 0.24], [48, '#132038', 0.92], [100, '#070c18', 0.98]],
  });
  appendGradientDef(doc, defs, g('facadeR'), {
    type: 'linear', x1: 1, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.neon2, 0.26], [48, '#141c32', 0.92], [100, '#070b17', 0.98]],
  });
  appendGradientDef(doc, defs, g('fog'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.fog, 0], [44, b.fog, 0.64], [78, b.skyBot, 0.34], [100, '#050914', 0.12]],
  });
  appendGradientDef(doc, defs, g('road'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.fog], [22, b.road], [72, '#0a0f1c'], [100, '#040710']],
  });
  appendGradientDef(doc, defs, g('roadSheen'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.sun, 0.36], [35, b.neon, 0.14], [78, b.neon2, 0.08], [100, '#040710', 0]],
  });
  appendGradientDef(doc, defs, g('reflN'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.neon, 0.44], [55, b.neon, 0.18], [100, b.neon, 0]],
  });
  appendGradientDef(doc, defs, g('reflN2'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.neon2, 0.44], [55, b.neon2, 0.18], [100, b.neon2, 0]],
  });
  appendGradientDef(doc, defs, g('reflS'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.sun, 0.42], [55, b.sun, 0.15], [100, b.sun, 0]],
  });
  appendGradientDef(doc, defs, g('bloomN'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, b.neon, 0.56], [48, b.neon, 0.18], [100, b.neon, 0]],
  });
  appendGradientDef(doc, defs, g('bloomN2'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, b.neon2, 0.56], [48, b.neon2, 0.18], [100, b.neon2, 0]],
  });
  appendGradientDef(doc, defs, g('beamL'), {
    type: 'linear', x1: 0, y1: 1, x2: 0, y2: 0,
    stops: [[0, b.neon, 0.34], [52, b.neon, 0.09], [100, b.neon, 0]],
  });
  appendGradientDef(doc, defs, g('beamR'), {
    type: 'linear', x1: 0, y1: 1, x2: 0, y2: 0,
    stops: [[0, b.neon2, 0.34], [52, b.neon2, 0.09], [100, b.neon2, 0]],
  });
  appendGradientDef(doc, defs, g('lampL'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.neon, 0.38], [62, b.neon, 0.1], [100, b.neon, 0]],
  });
  appendGradientDef(doc, defs, g('lampR'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.neon2, 0.38], [62, b.neon2, 0.1], [100, b.neon2, 0]],
  });
  appendGradientDef(doc, defs, g('zed'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, b.sun, 0.42], [18, '#1b1d2e', 0.96], [62, '#0a0e1a', 0.99], [100, '#04060d', 1]],
  });
  appendGradientDef(doc, defs, g('bossAura'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, '#ff3366', 0.44], [50, '#a41038', 0.18], [100, '#a41038', 0]],
  });
  appendGradientDef(doc, defs, g('bossBody'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#3a1024'], [30, '#180814'], [75, '#0b050d'], [100, '#040207']],
  });
  appendGradientDef(doc, defs, g('deck'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#445c7d'], [48, '#23344e'], [100, '#131f33']],
  });
  appendGradientDef(doc, defs, g('wall'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#2a3d58'], [20, '#18253a'], [68, '#0d1525'], [100, '#050811']],
  });
  appendGradientDef(doc, defs, g('coat'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#455e7e'], [36, '#1c2a3e'], [78, '#0c1322'], [100, '#060a14']],
  });
  appendGradientDef(doc, defs, g('armor'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#86a8c6'], [40, '#304762'], [100, '#101b2c']],
  });
  appendGradientDef(doc, defs, g('vig'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#03060e', 0.42], [22, '#03060e', 0], [80, '#03060e', 0], [100, '#03060e', 0.48]],
  });
  svg.appendChild(defs);

  // 1. Deep Luminous Vice-Noir Sky + Horizon Glow + Celestial Disc
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '360', height: '140', fill: `url(#${g('sky')})`}));
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '360', height: '112', fill: `url(#${g('horizon')})`}));
  // Subtle high-altitude stars + distant skyway traffic light trails
  for (const [sx, sy, sr, op] of [[24, 11, 0.9, 0.65], [64, 8, 1.0, 0.58], [114, 15, 0.8, 0.52], [162, 10, 1.0, 0.6], [208, 14, 0.8, 0.5], [310, 10, 1.0, 0.62], [342, 17, 0.8, 0.48]]) {
    svg.appendChild(svgElement(doc, 'circle', {cx: String(sx), cy: String(sy), r: String(sr), fill: '#ffffff', opacity: String(op)}));
  }
  svg.appendChild(svgElement(doc, 'line', {x1: '92', y1: '24', x2: '132', y2: '22', stroke: b.neon, 'stroke-width': '0.9', opacity: '0.35'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '216', y1: '19', x2: '244', y2: '20.5', stroke: b.neon2, 'stroke-width': '0.9', opacity: '0.34'}));

  // Dramatic backlit sun/moon halo + clean retro diffraction slices
  svg.appendChild(svgElement(doc, 'circle', {cx: '244', cy: '46', r: '56', fill: `url(#${g('sun')})`, opacity: '0.72'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '244', cy: '46', r: '16.5', fill: b.sun, opacity: '0.88'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '244', cy: '44', r: '10.5', fill: '#fff8dc', opacity: '0.52'}));
  for (const sy of [48.5, 52.5, 56]) {
    svg.appendChild(svgElement(doc, 'rect', {x: '224', y: String(sy), width: '40', height: '1.3', fill: b.skyMid, opacity: '0.46'}));
  }

  // 2. Sculpted Multi-Tone Backlit Volumetric Clouds (rich filled gradients, zero wireframe strokes)
  const clouds = [
    'M-12 37 Q14 23 44 30 Q68 17 98 26 Q124 22 148 35 L156 42 H-12 Z',
    'M148 33 Q180 19 214 27 Q244 15 276 25 Q304 20 332 31 Q350 26 372 35 V44 H142 Z',
    'M66 53 Q102 41 140 48 Q170 37 204 46 Q234 42 260 54 H58 Z',
  ];
  for (const cd of clouds) {
    svg.appendChild(svgElement(doc, 'path', {d: cd, fill: `url(#${g('cloud')})`}));
  }

  // 3. Multi-Tier Backlit Night-City Mega-Skyline (3 Depth Tiers + 3D Facades + Glowing Billboards)
  // Tier 0: Far misty mega-arcologies & needle spires
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 84 V44 L14 44 L20 26 L36 26 L40 50 L60 50 L68 17 L72 8 L76 17 L88 22 L92 52 L114 52 L122 32 L140 36 L146 58 L166 58 L174 26 L180 14 L186 26 L196 54 L218 54 L228 20 L250 25 L256 50 L282 50 L292 16 L312 22 L318 44 L340 44 L348 30 L360 30 V84 Z',
    fill: `url(#${g('farCity')})`,
  }));
  // Far spire aviation beacons
  for (const [bx, by] of [[72, 8.5], [180, 14.5], [292, 16.5]]) {
    svg.appendChild(svgElement(doc, 'circle', {cx: String(bx), cy: String(by), r: '3.2', fill: `url(#${g('bloomN2')})`, opacity: '0.75'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(bx), cy: String(by), r: '1.1', fill: '#ff4270'}));
  }

  // Tier 1: Mid-ground sculpted dark skyscrapers with 3D lit side facades
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 86 V34 L24 34 L28 22 L46 26 L48 56 L62 56 L66 28 L92 31 L96 62 L124 62 L130 44 L148 46 L152 72 L208 72 L214 42 L234 40 L238 60 L264 60 L270 26 L296 29 L300 54 L318 54 L324 22 L348 26 L360 38 V86 Z',
    fill: `url(#${g('midCity')})`,
  }));
  // 3D directional lit architectural planes catching cyan (left) & magenta/amber (right) neon bounce
  const facades = [
    ['M24 34 L28 22 L34 23.5 L34 76 L24 76 Z', g('facadeL')],
    ['M66 28 L76 29 L76 78 L66 78 Z', g('facadeL')],
    ['M130 44 L137 44.8 L137 78 L130 78 Z', g('facadeL')],
    ['M224 41 L234 40 L234 78 L224 78 Z', g('facadeR')],
    ['M284 27.6 L296 29 L296 78 L284 78 Z', g('facadeR')],
    ['M338 24.4 L348 26 L348 78 L338 78 Z', g('facadeR')],
  ];
  for (const [fd, gid] of facades) {
    svg.appendChild(svgElement(doc, 'path', {d: fd, fill: `url(#${gid})`, opacity: '0.82'}));
  }

  // Glowing holographic skyline billboards + ambient neon bloom pools
  const billboards = [
    [10, 40, 4.4, 19, b.neon2, g('bloomN2')],
    [29, 30, 12, 2.6, b.neon, g('bloomN')],
    [70, 34, 16, 2.8, b.neon, g('bloomN')],
    [78, 41, 3.6, 16, b.neon2, g('bloomN2')],
    [133, 50, 10, 2.2, b.neon, g('bloomN')],
    [217, 46, 12, 2.4, b.neon2, g('bloomN2')],
    [274, 33, 17, 2.8, b.neon, g('bloomN')],
    [281, 40, 3.8, 17, b.neon2, g('bloomN2')],
    [329, 30, 14, 2.6, b.neon2, g('bloomN2')],
    [336, 38, 3.6, 18, b.neon, g('bloomN')],
  ];
  for (const [rx, ry, rw, rh, col, bloomId] of billboards) {
    svg.appendChild(svgElement(doc, 'ellipse', {
      cx: (rx + rw * 0.5).toFixed(1), cy: (ry + rh * 0.5).toFixed(1),
      rx: (Math.max(rw, rh) * 0.95).toFixed(1), ry: (Math.max(rw, rh) * 0.72).toFixed(1),
      fill: `url(#${bloomId})`, opacity: '0.46',
    }));
    svg.appendChild(svgElement(doc, 'rect', {
      x: String(rx), y: String(ry), width: String(rw), height: String(rh), rx: '0.8',
      fill: col, opacity: '0.94',
    }));
  }

  // Multi-row lit skyscraper glass windows (high-density Cyberpunk tower lights)
  const windowClusters = [
    [28, 38, 3, 4, b.sun], [68, 44, 3, 4, b.sun], [84, 42, 2, 4, b.neon],
    [134, 56, 3, 2, b.sun], [218, 53, 3, 3, b.sun], [274, 44, 2, 4, b.sun],
    [287, 43, 2, 4, b.neon], [328, 42, 2, 4, b.sun], [342, 40, 2, 4, b.neon],
  ];
  for (const [wx, wy, cols, rows, col] of windowClusters) {
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if ((r + c) % 3 === 2) continue;
        svg.appendChild(svgElement(doc, 'rect', {
          x: (wx + c * 3.8).toFixed(1), y: (wy + r * 4.2).toFixed(1),
          width: '2.4', height: '1.5', rx: '0.3',
          fill: (r === 1 && c === 0) ? b.neon : col, opacity: String(r % 2 === 0 ? 0.76 : 0.48),
        }));
      }
    }
  }

  // Horizon atmospheric fog band blending skyline into street canyon
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '60', width: '360', height: '26', fill: `url(#${g('fog')})`}));

  // 4. Sweeping Volumetric Rampart Searchlights
  svg.appendChild(svgElement(doc, 'polygon', {points: '52,110 0,2 72,2', fill: `url(#${g('beamL')})`}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '310,110 284,2 360,2', fill: `url(#${g('beamR')})`}));

  // 5. Perspective Rain-Slicked Asphalt Boulevard + Vertical Neon Reflections
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '78', width: '360', height: '62', fill: '#060a14'}));
  // Flanking dark urban canyon side-blocks
  svg.appendChild(svgElement(doc, 'polygon', {points: '0,62 66,76 66,118 0,118', fill: '#080e1c'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '360,62 294,76 294,118 360,118', fill: '#080e1c'}));
  // Perspective wet asphalt roadway + luminous center reflection sheen
  svg.appendChild(svgElement(doc, 'polygon', {points: '132,78 228,78 336,124 24,124', fill: `url(#${g('road')})`}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '154,78 206,78 258,122 102,122', fill: `url(#${g('roadSheen')})`}));

  // Soft glowing vertical neon reflections on wet asphalt + subtle horizontal water ripples
  const reflections = [
    [138, 80, 14, 30, g('reflN'), b.neon],
    [172, 79, 18, 32, g('reflS'), b.sun],
    [206, 80, 16, 30, g('reflN2'), b.neon2],
    [104, 92, 22, 24, g('reflN'), b.neon],
    [234, 91, 24, 24, g('reflN2'), b.neon2],
  ];
  for (const [rx, ry, rw, rh, gradId, col] of reflections) {
    svg.appendChild(svgElement(doc, 'rect', {
      x: String(rx), y: String(ry), width: String(rw), height: String(rh), rx: '5',
      fill: `url(#${gradId})`, opacity: '0.66',
    }));
    for (let s = 0; s < 4; s += 1) {
      const sy = ry + 3 + s * (rh * 0.22);
      const sw = rw * (0.95 - s * 0.14);
      const sx = rx + (rw - sw) * 0.5 + (s % 2 === 0 ? -1.4 : 1.4);
      svg.appendChild(svgElement(doc, 'rect', {
        x: sx.toFixed(1), y: sy.toFixed(1), width: sw.toFixed(1), height: '1.35', rx: '0.7',
        fill: col, opacity: String((0.38 - s * 0.07).toFixed(2)),
      }));
    }
  }

  // Glowing neon curb edges + receding dashed center lane markings
  svg.appendChild(svgElement(doc, 'polygon', {points: '132,78 134.5,78 36,122 29,122', fill: b.neon, opacity: '0.32'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '225.5,78 228,78 331,122 324,122', fill: b.neon2, opacity: '0.32'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '133', y1: '78', x2: '32', y2: '122', stroke: b.neon, 'stroke-width': '1.2', opacity: '0.86'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '227', y1: '78', x2: '328', y2: '122', stroke: b.neon2, 'stroke-width': '1.2', opacity: '0.86'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '179.2,80 180.8,80 181.2,85 178.8,85', fill: b.sun, opacity: '0.7'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '178.8,89 181.2,89 181.8,96 178.2,96', fill: b.sun, opacity: '0.78'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '178.2,101 181.8,101 182.6,109 177.4,109', fill: b.sun, opacity: '0.84'}));

  // Flanking cyberpunk streetlamps with gradient-filled volumetric cones
  for (const [lx, side, col, coneId, bloomId] of [
    [116, 1, b.neon, g('lampL'), g('bloomN')],
    [244, -1, b.neon2, g('lampR'), g('bloomN2')],
    [78, 1, b.neon, g('lampL'), g('bloomN')],
    [282, -1, b.neon2, g('lampR'), g('bloomN2')],
  ]) {
    const near = lx === 78 || lx === 282;
    const topY = near ? 55 : 64;
    const baseY = near ? 98 : 86;
    const armX = lx + side * (near ? 14 : 11);
    svg.appendChild(svgElement(doc, 'path', {
      d: `M${lx} ${baseY} V${topY} L${armX} ${topY + 2}`,
      fill: 'none', stroke: '#1b2b42', 'stroke-width': near ? '2.1' : '1.6',
    }));
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${armX},${topY + 2} ${armX - (near ? 14 : 10)},${baseY + 10} ${armX + (near ? 14 : 10)},${baseY + 10}`,
      fill: `url(#${coneId})`,
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(armX), cy: String(topY + 2), r: '5.5', fill: `url(#${bloomId})`, opacity: '0.78'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(armX), cy: String(topY + 2), r: '1.8', fill: '#ffffff', opacity: '0.92'}));
  }

  // 6. Menacing Backlit Bio-Horror Zombie Horde + Towering Boss Colossus
  const zombies = hasBoss
    ? [[132, 86, 0.72, -1], [228, 86, 0.72, 1], [148, 93, 0.88, -1], [214, 94, 0.88, 1], [244, 98, 0.96, 1]]
    : [[144, 84, 0.64, -1], [174, 82, 0.62, 1], [208, 85, 0.68, 1], [158, 91, 0.82, -1], [194, 92, 0.86, 1], [228, 95, 0.90, 1], [178, 99, 0.98, -1]];
  for (const [zx, zy, sc, lean] of zombies) {
    const lx = lean * 1.4 * sc;
    // Contact shadow + subtle wet-asphalt glow reflection beneath feet
    svg.appendChild(svgElement(doc, 'ellipse', {
      cx: zx.toFixed(1), cy: (zy + 12.4 * sc).toFixed(1),
      rx: (5.4 * sc).toFixed(1), ry: (1.7 * sc).toFixed(1),
      fill: '#02040a', opacity: '0.84',
    }));
    svg.appendChild(svgElement(doc, 'ellipse', {
      cx: zx.toFixed(1), cy: (zy + 13.8 * sc).toFixed(1),
      rx: (3.2 * sc).toFixed(1), ry: (1.0 * sc).toFixed(1),
      fill: b.eye, opacity: '0.24',
    }));
    const bodyD = [
      `M${(zx - 3.6 * sc).toFixed(1)} ${(zy + 12.2 * sc).toFixed(1)}`,
      `L${(zx - 2.2 * sc).toFixed(1)} ${(zy + 5.8 * sc).toFixed(1)}`,
      `L${(zx - 3.2 * sc).toFixed(1)} ${(zy + 1.8 * sc).toFixed(1)}`,
      `L${(zx - 6.2 * sc).toFixed(1)} ${(zy + 5.4 * sc).toFixed(1)}`,
      `L${(zx - 5.4 * sc).toFixed(1)} ${(zy + 0.6 * sc).toFixed(1)}`,
      `L${(zx - 2.6 * sc + lx * 0.4).toFixed(1)} ${(zy - 1.8 * sc).toFixed(1)}`,
      `L${(zx - 1.7 * sc + lx).toFixed(1)} ${(zy - 5.7 * sc).toFixed(1)}`,
      `L${(zx + 1.7 * sc + lx).toFixed(1)} ${(zy - 5.7 * sc).toFixed(1)}`,
      `L${(zx + 2.5 * sc + lx * 0.4).toFixed(1)} ${(zy - 1.6 * sc).toFixed(1)}`,
      `L${(zx + 5.8 * sc).toFixed(1)} ${(zy + 1.6 * sc).toFixed(1)}`,
      `L${(zx + 4.8 * sc).toFixed(1)} ${(zy + 6.4 * sc).toFixed(1)}`,
      `L${(zx + 2.4 * sc).toFixed(1)} ${(zy + 2.8 * sc).toFixed(1)}`,
      `L${(zx + 2.0 * sc).toFixed(1)} ${(zy + 6.0 * sc).toFixed(1)}`,
      `L${(zx + 3.8 * sc).toFixed(1)} ${(zy + 12.2 * sc).toFixed(1)}`,
      `L${(zx + 1.4 * sc).toFixed(1)} ${(zy + 12.2 * sc).toFixed(1)}`,
      `L${zx.toFixed(1)} ${(zy + 7.4 * sc).toFixed(1)}`,
      `L${(zx - 1.4 * sc).toFixed(1)} ${(zy + 12.2 * sc).toFixed(1)} Z`,
    ].join(' ');
    svg.appendChild(svgElement(doc, 'path', {d: bodyD, fill: `url(#${g('zed')})`}));
    // Soft backlit top shoulder/crown rim highlight
    svg.appendChild(svgElement(doc, 'path', {
      d: `M${(zx - 4.5 * sc).toFixed(1)} ${(zy + 0.4 * sc).toFixed(1)} L${(zx - 1.6 * sc + lx).toFixed(1)} ${(zy - 5.6 * sc).toFixed(1)} L${(zx + 1.6 * sc + lx).toFixed(1)} ${(zy - 5.6 * sc).toFixed(1)} L${(zx + 4.6 * sc).toFixed(1)} ${(zy + 0.8 * sc).toFixed(1)}`,
      fill: 'none', stroke: b.sun, 'stroke-width': '0.75', opacity: '0.62', 'stroke-linecap': 'round',
    }));
    // Piercing bio-glow eyes + soft bloom dot
    svg.appendChild(svgElement(doc, 'ellipse', {
      cx: (zx + lx).toFixed(1), cy: (zy - 3.6 * sc).toFixed(1),
      rx: (2.6 * sc).toFixed(1), ry: (1.2 * sc).toFixed(1),
      fill: b.eye, opacity: '0.26',
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: (zx - 0.85 * sc + lx).toFixed(1), cy: (zy - 3.6 * sc).toFixed(1), r: (0.8 * sc).toFixed(1), fill: b.eye}));
    svg.appendChild(svgElement(doc, 'circle', {cx: (zx + 0.85 * sc + lx).toFixed(1), cy: (zy - 3.6 * sc).toFixed(1), r: (0.8 * sc).toFixed(1), fill: b.eye}));
  }

  if (hasBoss) {
    // Towering bio-mech Raid Colossus rising out of crimson fog halo
    svg.appendChild(svgElement(doc, 'ellipse', {cx: '180', cy: '74', rx: '48', ry: '32', fill: `url(#${g('bossAura')})`}));
    svg.appendChild(svgElement(doc, 'ellipse', {cx: '180', cy: '106', rx: '24', ry: '4.5', fill: '#02040a', opacity: '0.88'}));
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M156 106 L164 81 L150 88 L146 71 L157 56 L167 52 L160 39 L171 46 L175 42 H185 L189 46 L200 39 L193 52 L203 56 L214 71 L210 88 L196 81 L204 106 L188 106 L180 85 L172 106 Z',
      fill: `url(#${g('bossBody')})`,
    }));
    // Armored shoulder plates & fiery crimson-gold rim backlight
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M148 70 L157 56 L167 52 L160 39 L171 46 L175 42 H185 L189 46 L200 39 L193 52 L203 56 L212 70',
      fill: 'none', stroke: '#ff4274', 'stroke-width': '1.35', opacity: '0.92', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
    // Pulsing magma reactor chest core + optical bloom + fierce narrow eyes
    svg.appendChild(svgElement(doc, 'circle', {cx: '180', cy: '69', r: '12', fill: `url(#${g('bossAura')})`, opacity: '0.9'}));
    svg.appendChild(svgElement(doc, 'polygon', {points: '180,61 187,69 180,77 173,69', fill: '#ff3366'}));
    svg.appendChild(svgElement(doc, 'polygon', {points: '180,64.5 183.5,69 180,73.5 176.5,69', fill: '#fff4a8'}));
    svg.appendChild(svgElement(doc, 'polygon', {points: '171.5,50.5 178,52.8 176.5,54.6 172,52.8', fill: '#ffe852'}));
    svg.appendChild(svgElement(doc, 'polygon', {points: '188.5,50.5 182,52.8 183.5,54.6 188,52.8', fill: '#ffe852'}));
  }

  // 7. Brutalist Concrete & Titanium Elevated Foreground Rampart (3D Top Deck + Overhang AO)
  // Upper parapet deck bevel plane
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 103 H110 L120 110 H240 L250 103 H360 V112 H0 Z',
    fill: `url(#${g('deck')})`,
  }));
  // Vertical brutalist concrete wall face
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 108 H108 L118 115 H242 L252 108 H360 V140 H0 Z',
    fill: `url(#${g('wall')})`,
  }));
  // Deep cast shadow directly under parapet lip
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 108 H108 L118 115 H242 L252 108 H360 V112 H252 L242 119 H118 L108 112 H0 Z',
    fill: '#02040a', opacity: '0.68',
  }));
  // Crisp sunlit steel lip & neon tactical guide rail
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 103.5 H110 L120 110.5 H240 L250 103.5 H360',
    fill: 'none', stroke: '#7aa0c6', 'stroke-width': '1.4', opacity: '0.72',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 107.2 H108.5 L118.5 114.2 H241.5 L251.5 107.2 H360',
    fill: 'none', stroke: b.neon, 'stroke-width': '1.2', opacity: '0.9',
  }));
  // Armored trapezoidal buttress piers with specular top edges & glowing diodes
  for (const bx of [24, 96, 264, 336]) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${bx - 7},100 ${bx + 7},100 ${bx + 8.5},140 ${bx - 8.5},140`,
      fill: '#18253a', stroke: '#040710', 'stroke-width': '1.2',
    }));
    svg.appendChild(svgElement(doc, 'rect', {x: String(bx - 5.5), y: '101.5', width: '11', height: '2.6', rx: '0.6', fill: '#6c8fb6', opacity: '0.78'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(bx), cy: '109', r: '4.2', fill: `url(#${g('bloomN')})`, opacity: '0.72'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(bx), cy: '109', r: '1.8', fill: b.neon}));
  }
  // Tactical hazard chevrons along central firing bay
  for (let hx = 122; hx < 236; hx += 18) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${hx},140 ${hx + 7},131 ${hx + 13},131 ${hx + 6},140`,
      fill: '#ffb347', opacity: '0.78',
    }));
  }

  // 8. Grounded Industrial-Military Heavy Rotary Gatling Turret on the Elevated Rampart
  const heroGroup = svgElement(doc, 'g', {
    class: 'diorama-hero',
    transform: 'translate(78 138) scale(1.14) translate(-73 -138)',
  });
  // Backlit atmospheric rim aura separating the Gatling turret silhouette cleanly from skyline
  heroGroup.appendChild(svgElement(doc, 'ellipse', {cx: '74', cy: '104', rx: '30', ry: '30', fill: `url(#${g('bloomN')})`, opacity: '0.40'}));
  // Grounded contact shadow on rampart steel pad
  heroGroup.appendChild(svgElement(doc, 'ellipse', {cx: '73', cy: '137', rx: '22', ry: '4.6', fill: '#02040a', opacity: '0.88'}));
  // Heavy splayed hydraulic stabilizer tripod legs & central azimuth pedestal column
  heroGroup.appendChild(svgElement(doc, 'path', {
    d: 'M65 114 L52 137 H61 L69 121 H77 L85 137 H94 L81 114 Z',
    fill: `url(#${g('armor')})`, stroke: '#03060e', 'stroke-width': '1.0',
  }));
  heroGroup.appendChild(svgElement(doc, 'rect', {x: '66', y: '101', width: '14', height: '19', rx: '1.5', fill: `url(#${g('coat')})`, stroke: '#040710', 'stroke-width': '1.0'}));
  heroGroup.appendChild(svgElement(doc, 'ellipse', {cx: '73', cy: '117', rx: '11', ry: '3.2', fill: `url(#${g('armor')})`, stroke: '#040710', 'stroke-width': '0.9'}));
  // Side cylindrical armored belt ammo drum & brass feed belt
  heroGroup.appendChild(svgElement(doc, 'rect', {x: '51', y: '100', width: '12', height: '14', rx: '2.5', fill: '#222d3d', stroke: '#040710', 'stroke-width': '1.0'}));
  heroGroup.appendChild(svgElement(doc, 'rect', {x: '53', y: '103', width: '8', height: '2', fill: '#ffb347', opacity: '0.88'}));
  heroGroup.appendChild(svgElement(doc, 'path', {d: 'M61 102 Q66 94 72 95', fill: 'none', stroke: '#f5b838', 'stroke-width': '2.4', 'stroke-dasharray': '2.2 1.2'}));
  // Sloped armored ballistic gunshield & heavy rotary breech block
  heroGroup.appendChild(svgElement(doc, 'path', {
    d: 'M60 88 L72 84 H86 L90 100 L74 103 L60 99 Z',
    fill: `url(#${g('armor')})`, stroke: '#040710', 'stroke-width': '1.1',
  }));
  heroGroup.appendChild(svgElement(doc, 'path', {
    d: 'M60.5 88.5 L72 84.5 H85.5', fill: 'none', stroke: b.neon, 'stroke-width': '1.1', opacity: '0.86',
  }));
  // Top-mounted Fire-Control Electro-Optic Targeting Pod + glowing lens
  heroGroup.appendChild(svgElement(doc, 'path', {
    d: 'M67 84 L70 77.5 H82 L84 84 Z',
    fill: '#182436', stroke: '#040710', 'stroke-width': '1.0',
  }));
  heroGroup.appendChild(svgElement(doc, 'circle', {cx: '81.5', cy: '80.8', r: '3.8', fill: `url(#${g('bloomN')})`, opacity: '0.88'}));
  heroGroup.appendChild(svgElement(doc, 'circle', {cx: '81.5', cy: '80.8', r: '1.4', fill: '#fff8c8'}));
  // Heavy 6-barrel rotating Gatling barrel cluster pointing downrange over the parapet!
  const barrelG = svgElement(doc, 'g', {transform: 'rotate(-16 88 90)'});
  barrelG.appendChild(svgElement(doc, 'rect', {x: '82', y: '84.5', width: '34', height: '2.3', rx: '0.6', fill: '#a8c2d8', stroke: '#040710', 'stroke-width': '0.65'}));
  barrelG.appendChild(svgElement(doc, 'rect', {x: '82', y: '87.6', width: '36', height: '2.5', rx: '0.6', fill: `url(#${g('armor')})`, stroke: '#040710', 'stroke-width': '0.65'}));
  barrelG.appendChild(svgElement(doc, 'rect', {x: '82', y: '91.0', width: '36', height: '2.5', rx: '0.6', fill: '#3c5068', stroke: '#040710', 'stroke-width': '0.65'}));
  barrelG.appendChild(svgElement(doc, 'rect', {x: '82', y: '94.2', width: '34', height: '2.2', rx: '0.6', fill: '#182434', stroke: '#040710', 'stroke-width': '0.65'}));
  barrelG.appendChild(svgElement(doc, 'rect', {x: '94', y: '83.5', width: '3.2', height: '13.8', rx: '0.6', fill: '#ffb347', stroke: '#040710', 'stroke-width': '0.7'}));
  barrelG.appendChild(svgElement(doc, 'rect', {x: '108', y: '83.8', width: '3.2', height: '13.2', rx: '0.6', fill: '#ffb347', stroke: '#040710', 'stroke-width': '0.7'}));
  barrelG.appendChild(svgElement(doc, 'circle', {cx: '118', cy: '90', r: '4.2', fill: `url(#${g('bloomN')})`, opacity: '0.76'}));
  heroGroup.appendChild(barrelG);
  // Collimated optical tactical laser sightline locking downrange onto the horde
  heroGroup.appendChild(svgElement(doc, 'line', {
    x1: '116', y1: '82', x2: '176', y2: '94', stroke: b.neon, 'stroke-width': '1.8', opacity: '0.22',
  }));
  heroGroup.appendChild(svgElement(doc, 'line', {
    x1: '116', y1: '82', x2: '176', y2: '94', stroke: b.neon, 'stroke-width': '0.9', opacity: '0.72', 'stroke-dasharray': '5 3',
  }));
  svg.appendChild(heroGroup);

  // 9. Atmospheric diagonal rain streaks & subtle top/bottom cinematic framing vignette
  for (const [rx1, ry1] of [[32, 16], [56, 42], [96, 20], [142, 28], [228, 22], [292, 34], [326, 16]]) {
    svg.appendChild(svgElement(doc, 'line', {
      x1: String(rx1), y1: String(ry1), x2: String(rx1 - 5), y2: String(ry1 + 14),
      stroke: '#e8faff', 'stroke-width': '0.7', opacity: '0.26',
    }));
  }
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '360', height: '140', fill: `url(#${g('vig')})`}));

  return svg;
}

// =========================================================================
// v2 ARCHITECTURAL 3D CUTAWAY CYBERPUNK MEGAWALL (BASTION PREVIEW)
// =========================================================================
export function bastionWallSvg(doc, level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const tier = lv >= 60 ? 3 : lv >= 25 ? 2 : lv >= 10 ? 1 : 0;
  const accent = tier >= 3 ? '#ffb347' : tier === 2 ? '#38f2ff' : tier === 1 ? '#2ef296' : '#7dd3fc';
  const accent2 = tier >= 3 ? '#38f2ff' : '#ffb347';
  const inst = ++gradSeq;
  const g = (slot) => `g_wall_${inst}_${slot}`;

  const svg = svgElement(doc, 'svg', {
    class: 'm-bastion-wall-svg',
    viewBox: '0 0 340 112',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  appendGradientDef(doc, defs, g('bg'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#070d1e'], [52, '#101d36'], [100, '#040710']],
  });
  appendGradientDef(doc, defs, g('concrete'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#3a5070'], [22, '#24344e'], [68, '#141f34'], [100, '#0a1120']],
  });
  appendGradientDef(doc, defs, g('deck'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#506c90'], [100, '#1e2e48']],
  });
  appendGradientDef(doc, defs, g('aegis'), {
    type: 'radial', cx: 50, cy: 100, r: 90,
    stops: [[0, 'rgba(56,242,255,0.22)'], [58, 'rgba(56,242,255,0.08)'], [100, 'rgba(56,242,255,0)']],
  });
  appendGradientDef(doc, defs, g('beam'), {
    type: 'linear', x1: 0, y1: 1, x2: 0, y2: 0,
    stops: [[0, accent], [55, 'rgba(56,242,255,0.08)'], [100, 'rgba(56,242,255,0)']],
  });
  appendGradientDef(doc, defs, g('moat'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#050812'], [50, '#2a1216'], [100, '#6e2214']],
  });
  svg.appendChild(defs);

  // 1. Night-City Tactical Backdrop + Distant Arcology Silhouette
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '340', height: '112', fill: `url(#${g('bg')})`}));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 52 V24 L20 24 L26 14 L46 14 L50 34 L82 34 L90 18 L114 22 L118 42 L222 42 L228 18 L254 20 L258 36 L292 36 L298 14 L320 16 L326 30 L340 30 V52 Z',
    fill: '#081022', opacity: '0.8',
  }));

  // 2. Dual Sweeping Volumetric Watchtower Searchlights
  svg.appendChild(svgElement(doc, 'polygon', {points: '54,32 10,0 64,0', fill: `url(#${g('beam')})`, opacity: '0.28'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '286,32 276,0 330,0', fill: `url(#${g('beam')})`, opacity: '0.28'}));

  // 3. Holographic Hex-Aegis Energy Shield Dome arching above the megawall
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M14 58 Q170 -16 326 58 Z',
    fill: `url(#${g('aegis')})`, opacity: tier >= 2 ? '0.95' : '0.52',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M16 56 Q170 -14 324 56',
    fill: 'none', stroke: accent, 'stroke-width': tier >= 2 ? '2.2' : '1.4',
    'stroke-dasharray': tier >= 3 ? 'none' : '7 4', opacity: tier >= 1 ? '0.88' : '0.45',
  }));
  // Subtle hexagonal lattice marks along the energy dome
  for (const [hx, hy] of [[86, 30], [126, 18], [170, 14], [214, 18], [254, 30]]) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${hx},${hy - 6} ${hx + 7},${hy - 2.5} ${hx + 7},${hy + 3.5} ${hx},${hy + 7} ${hx - 7},${hy + 3.5} ${hx - 7},${hy - 2.5}`,
      fill: 'none', stroke: accent, 'stroke-width': '0.9', opacity: tier >= 2 ? '0.52' : '0.24',
    }));
  }

  // 4. 3D Architectural Cutaway — Upper Titanium Command Deck
  svg.appendChild(svgElement(doc, 'polygon', {
    points: '24,38 316,38 328,48 12,48',
    fill: `url(#${g('deck')})`, stroke: '#040710', 'stroke-width': '1.6',
  }));
  // Recessed command deck guardrails & glowing trim line
  svg.appendChild(svgElement(doc, 'line', {x1: '24', y1: '38', x2: '316', y2: '38', stroke: accent, 'stroke-width': '1.3', opacity: '0.85'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '18', y1: '43', x2: '322', y2: '43', stroke: '#84b0d8', 'stroke-width': '0.8', opacity: '0.45'}));

  // 5. Towering Brutalist Poured-Concrete & Titanium Armored Megawall Face
  svg.appendChild(svgElement(doc, 'polygon', {
    points: '12,48 328,48 322,94 18,94',
    fill: `url(#${g('concrete')})`, stroke: '#03060e', 'stroke-width': '1.8',
  }));
  // Deep ambient shadow under the overhanging parapet lip
  svg.appendChild(svgElement(doc, 'rect', {x: '14', y: '48', width: '312', height: '5', fill: '#03060e', opacity: '0.62'}));
  // Architectural panel seams & vertical rain-weathering streaks
  for (const sx of [86, 128, 212, 254]) {
    svg.appendChild(svgElement(doc, 'line', {x1: String(sx), y1: '49', x2: String(sx), y2: '92', stroke: '#070c18', 'stroke-width': '1.2', opacity: '0.75'}));
    svg.appendChild(svgElement(doc, 'line', {x1: String(sx + 1.4), y1: '52', x2: String(sx + 1.4), y2: '88', stroke: '#6c8cb0', 'stroke-width': '0.7', opacity: '0.28'}));
  }
  // Protruding 3D trapezoidal armored buttress piers plunging to the trench
  for (const bx of [28, 98, 242, 312]) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${bx - 8},48 ${bx + 8},48 ${bx + 11},96 ${bx - 11},96`,
      fill: '#1b2a42', stroke: '#040710', 'stroke-width': '1.5',
    }));
    svg.appendChild(svgElement(doc, 'line', {x1: String(bx - 6), y1: '50', x2: String(bx - 8), y2: '94', stroke: '#5c7ca4', 'stroke-width': '0.9', opacity: '0.48'}));
    svg.appendChild(svgElement(doc, 'rect', {x: String(bx - 4), y: '56', width: '8', height: '2.2', fill: accent, opacity: '0.88'}));
  }

  // Twin Flanking Armored Rail-Turret Watchtowers on Command Deck
  for (const [tx, dir] of [[42, -1], [272, 1]]) {
    svg.appendChild(svgElement(doc, 'path', {
      d: `M${tx} 48 L${tx + 2} 25 H${tx + 24} L${tx + 26} 48 Z`,
      fill: `url(#${g('concrete')})`, stroke: '#040710', 'stroke-width': '1.6',
    }));
    svg.appendChild(svgElement(doc, 'rect', {x: String(tx + 5), y: '31', width: '16', height: '4.5', rx: '1.2', fill: accent, opacity: '0.92'}));
    // Twin rail-turret barrels
    const bx0 = tx + 13;
    svg.appendChild(svgElement(doc, 'line', {x1: String(bx0), y1: '27', x2: String(bx0 + dir * 14), y2: '22', stroke: '#9ab8d4', 'stroke-width': '2.4'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(bx0), cy: '25', r: '1.8', fill: accent2}));
  }

  // Central Armored Aegis Command Core Cupola (3D Cutaway Centerpiece!)
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M130 94 L134 32 L146 24 H194 L206 32 L210 94 Z',
    fill: `url(#${g('concrete')})`, stroke: accent, 'stroke-width': '1.6',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M146 26 H194 L201 33 H139 Z',
    fill: '#506e94', opacity: '0.68',
  }));
  // Concentric Aegis Reactor Rings & Optical Core Lens
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '60', r: '16.5', fill: '#050a16', stroke: accent, 'stroke-width': '2.0'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '60', r: '11.5', fill: 'none', stroke: accent2, 'stroke-width': '1.1', 'stroke-dasharray': '5 3', opacity: '0.85'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '170,50 179,60 170,70 161,60', fill: accent, opacity: '0.92'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '168.2', cy: '58.2', r: '2.4', fill: '#ffffff', opacity: '0.9'}));
  // Horizontal power conduits radiating from core
  svg.appendChild(svgElement(doc, 'line', {x1: '36', y1: '70', x2: '132', y2: '70', stroke: accent, 'stroke-width': '1.3', opacity: '0.65'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '208', y1: '70', x2: '304', y2: '70', stroke: accent, 'stroke-width': '1.3', opacity: '0.65'}));

  // Bold Tactical Hazard Chevron Armored Base Skirt
  for (let x = 26; x < 308; x += 22) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${x},94 ${x + 7},86 ${x + 14},86 ${x + 7},94`,
      fill: '#ffb347', opacity: '0.82',
    }));
  }

  // 6. Lower Perimeter Laser-Fence Trench & Fire-Moat Foreground
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '94', width: '340', height: '18', fill: `url(#${g('moat')})`}));
  // Twin glowing horizontal perimeter laser-fence beams
  svg.appendChild(svgElement(doc, 'line', {x1: '8', y1: '101', x2: '332', y2: '101', stroke: '#ff3366', 'stroke-width': '1.6', opacity: '0.85'}));
  svg.appendChild(svgElement(doc, 'line', {x1: '8', y1: '106', x2: '332', y2: '106', stroke: accent, 'stroke-width': '1.3', opacity: '0.78'}));
  // Laser emitter pylons rooted in the trench
  for (const px of [18, 86, 170, 254, 322]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(px - 3), y: '95', width: '6', height: '15', rx: '1', fill: '#1c2b44', stroke: '#040710', 'stroke-width': '1.1'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(px), cy: '101', r: '1.6', fill: '#ff5278'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(px), cy: '106', r: '1.4', fill: accent}));
  }

  return svg;
}

// =========================================================================
// v2 METALLIC-GLASS HOLOGRAPHIC CYBERPUNK SETTLEMENT CREST
// =========================================================================
export function settlementCrestSvg(doc, isWin = true) {
  const inst = ++gradSeq;
  const g = (slot) => `g_crest_${inst}_${slot}`;
  const svg = svgElement(doc, 'svg', {
    class: `m-result-crest${isWin ? ' is-win' : ' is-defeat'}`,
    viewBox: '0 0 200 76',
    width: '200',
    height: '76',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  appendGradientDef(doc, defs, g('aura'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: isWin
      ? [[0, 'rgba(255,216,102,0.52)'], [45, 'rgba(56,242,255,0.22)'], [100, 'rgba(56,242,255,0)']]
      : [[0, 'rgba(255,51,102,0.52)'], [50, 'rgba(130,14,44,0.2)'], [100, 'rgba(130,14,44,0)']],
  });
  appendGradientDef(doc, defs, g('wing'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: isWin
      ? [[0, '#fff7c4'], [35, '#ffb347'], [74, '#d9660e'], [100, '#6a2606']]
      : [[0, '#7c94b2'], [45, '#384c68'], [85, '#162234'], [100, '#2a101e']],
  });
  appendGradientDef(doc, defs, g('wingSub'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: isWin
      ? [[0, '#96f7ff'], [50, '#148cb8'], [100, '#072c48']]
      : [[0, '#ff5c84'], [50, '#9c1238'], [100, '#340614']],
  });
  appendGradientDef(doc, defs, g('shield'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: isWin
      ? [[0, '#fffad4'], [32, '#ffd052'], [68, '#d65e0c'], [100, '#5a1e04']]
      : [[0, '#ff6e94'], [40, '#b8103e'], [80, '#440618'], [100, '#1c040c']],
  });
  appendGradientDef(doc, defs, g('glass'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, 'rgba(255,255,255,0.34)'], [45, 'rgba(56,242,255,0.08)'], [100, 'rgba(255,255,255,0)']],
  });
  svg.appendChild(defs);

  const trim = isWin ? '#38f2ff' : '#ff3366';
  const coreFill = isWin ? '#fff9d8' : '#ffd2de';

  // 1. Holographic Radial Bloom + Anamorphic Flare Line + Precision HUD Ring
  svg.appendChild(svgElement(doc, 'ellipse', {cx: '100', cy: '38', rx: '82', ry: '34', fill: `url(#${g('aura')})`}));
  svg.appendChild(svgElement(doc, 'line', {x1: '8', y1: '38', x2: '192', y2: '38', stroke: trim, 'stroke-width': '1.0', opacity: '0.42'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '100', cy: '38', r: '31', fill: 'none', stroke: trim, 'stroke-width': '1.0', 'stroke-dasharray': '8 5', opacity: '0.52'}));

  // 2. Multi-Layered Articulated Cyber-Wings (Left & Right)
  // Secondary optical under-blades
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M72 30 L24 22 L38 35 L18 42 L44 48 L74 44 Z',
    fill: `url(#${g('wingSub')})`, stroke: '#040710', 'stroke-width': '1.6', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M128 30 L176 22 L162 35 L182 42 L156 48 L126 44 Z',
    fill: `url(#${g('wingSub')})`, stroke: '#040710', 'stroke-width': '1.6', 'stroke-linejoin': 'round',
  }));
  // Primary metallic beveled swept wing blades
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M72 24 L14 11 L30 27 L10 34 L36 42 L26 52 L74 47 Z',
    fill: `url(#${g('wing')})`, stroke: '#040710', 'stroke-width': '1.9', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M128 24 L186 11 L170 27 L190 34 L164 42 L174 52 L126 47 Z',
    fill: `url(#${g('wing')})`, stroke: '#040710', 'stroke-width': '1.9', 'stroke-linejoin': 'round',
  }));
  // Neon fiber-optic wing spine inlays
  svg.appendChild(svgElement(doc, 'path', {d: 'M24 17 L68 29 M22 35 L68 38', fill: 'none', stroke: trim, 'stroke-width': '1.1', opacity: '0.78'}));
  svg.appendChild(svgElement(doc, 'path', {d: 'M176 17 L132 29 M178 35 L132 38', fill: 'none', stroke: trim, 'stroke-width': '1.1', opacity: '0.78'}));

  // 3. Sculpted Chamfered Hex-Shield Metallic-Glass Centerpiece
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M100 5 L129 15.5 L124.5 48.5 L100 69 L75.5 48.5 L71 15.5 Z',
    fill: `url(#${g('shield')})`, stroke: '#040710', 'stroke-width': '2.3', 'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M100 11 L122.5 19 L118.8 45.5 L100 62 L81.2 45.5 L77.5 19 Z',
    fill: isWin ? '#0e1a32' : '#220612', stroke: trim, 'stroke-width': '1.4',
  }));
  // Diagonal glossy glass reflection across inner shield chamber
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M100 12 L121.5 19.5 L119.5 34 L79.5 42 L78.5 19.5 Z',
    fill: `url(#${g('glass')})`,
  }));

  if (isWin) {
    // Glowing holographic Victory Starburst Emblem
    svg.appendChild(svgElement(doc, 'polygon', {
      points: '100,18 105.2,29.5 117.5,31 108.5,39.5 110.8,51.8 100,45.8 89.2,51.8 91.5,39.5 82.5,31 94.8,29.5',
      fill: coreFill, stroke: '#040710', 'stroke-width': '1.5', 'stroke-linejoin': 'round',
    }));
    svg.appendChild(svgElement(doc, 'polygon', {
      points: '100,24 102.8,31.5 110,32.5 104.8,37.5 106,44.5 100,41 94,44.5 95.2,37.5 90,32.5 97.2,31.5',
      fill: '#38f2ff', opacity: '0.55',
    }));
  } else {
    // Fractured Crimson Defeat Chevron & Shatter Crack Emblem
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M87 30 L100 20 L113 30 L113 38.5 L100 29 L87 38.5 Z M87 42.5 L100 32.5 L113 42.5 L113 50.5 L100 41 L87 50.5 Z',
      fill: coreFill, stroke: '#040710', 'stroke-width': '1.4', 'stroke-linejoin': 'round',
    }));
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M94 14 L102 28 L97 38 L106 56',
      fill: 'none', stroke: '#ff3366', 'stroke-width': '1.6', opacity: '0.88',
    }));
  }
  return svg;
}

// =========================================================================
// HEAVY ROTARY GATLING TURRET SHOWCASE SVG (ARMORY 6-PART ASSEMBLY STAGE)
// Displays all 6 upgradeable mechanical assemblies: Fire-Control Optics,
// Armored Gunshield, Rotary Barrels, Drive Motor, Belt Ammo Drum, Stabilizer.
// =========================================================================
export function gatlingTurretSvg(doc, size = 140, opts = {}) {
  const px = Math.max(64, Math.round(Number(size) || 140));
  const h = Math.round(px);
  const inst = ++gradSeq;
  const g = (slot) => `g_gt2_${inst}_${slot}`;
  const selectedSlot = opts && typeof opts === 'object' ? String(opts.selectedSlot || '') : '';

  const svg = svgElement(doc, 'svg', {
    class: 'm-hero-standing-svg m-gatling-stage-svg',
    viewBox: '0 0 240 240',
    width: String(px),
    height: String(h),
    'data-icon': 'gatling_turret',
    'data-selected-part': selectedSlot || 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  // Tactical hangar lighting & realistic hard-surface PBR-style metallic gradients
  appendGradientDef(doc, defs, g('deckGlow'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, '#f59e0b', 0.24], [48, '#38bdf8', 0.12], [100, '#070a10', 0]],
  });
  appendGradientDef(doc, defs, g('steelBright'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#d8e6f4'], [26, '#8da2b8'], [62, '#3d4c5e'], [100, '#161e28']],
  });
  appendGradientDef(doc, defs, g('steelPlate'), {
    type: 'linear', x1: 0, y1: 0, x2: 0.9, y2: 1,
    stops: [[0, '#6a7d91'], [34, '#344150'], [74, '#1b232e'], [100, '#0b1016']],
  });
  appendGradientDef(doc, defs, g('steelDeep'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#364352'], [48, '#171f29'], [100, '#080c12']],
  });
  appendGradientDef(doc, defs, g('chrome'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#eff7ff'], [32, '#9db4ca'], [68, '#415264'], [100, '#c6daec']],
  });
  appendGradientDef(doc, defs, g('barrelHeat'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0,
    stops: [[0, '#5a6d80'], [48, '#7e93a8'], [74, '#6d5e66'], [88, '#a66b3c'], [96, '#d98a38'], [100, '#5a6776']],
  });
  appendGradientDef(doc, defs, g('barrelMid'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0,
    stops: [[0, '#2e3a48'], [56, '#48596c'], [84, '#6b5140'], [100, '#2b3542']],
  });
  appendGradientDef(doc, defs, g('barrelDark'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0,
    stops: [[0, '#141b24'], [65, '#222d3a'], [100, '#121820']],
  });
  appendGradientDef(doc, defs, g('amber'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#fbbf24'], [45, '#d98212'], [100, '#6e3406']],
  });
  appendGradientDef(doc, defs, g('brass'), {
    type: 'linear', x1: 0, y1: 0, x2: 0, y2: 1,
    stops: [[0, '#fff2bc'], [36, '#e2a93b'], [78, '#965d14'], [100, '#442407']],
  });
  appendGradientDef(doc, defs, g('flirGlass'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1,
    stops: [[0, '#aef6ff'], [28, '#1cc8e8'], [68, '#074e72'], [100, '#031929']],
  });
  appendGradientDef(doc, defs, g('ember'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0,
    stops: [[0, '#ff6b1a'], [52, '#ffb338'], [100, '#ff4d14']],
  });
  appendGradientDef(doc, defs, g('laserBeam'), {
    type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0,
    stops: [[0, '#38f2ff', 0.85], [55, '#38f2ff', 0.28], [100, '#38f2ff', 0]],
  });
  appendGradientDef(doc, defs, g('muzzleGlow'), {
    type: 'radial', cx: 50, cy: 50, r: 50,
    stops: [[0, '#ffbe55', 0.42], [45, '#f97316', 0.14], [100, '#f97316', 0]],
  });
  svg.appendChild(defs);

  const SEAM = '#070b10';
  const RIM = 'rgba(208, 228, 248, 0.42)';
  const partHighlight = (slot) => selectedSlot === slot;

  // =========================================================================
  // 1. TACTICAL HANGAR CALIBRATION DECK & GROUND CONTACT SHADOW
  // =========================================================================
  svg.appendChild(svgElement(doc, 'ellipse', {cx: '108', cy: '198', rx: '96', ry: '26', fill: `url(#${g('deckGlow')})`}));
  svg.appendChild(svgElement(doc, 'ellipse', {cx: '108', cy: '201', rx: '86', ry: '20', fill: '#030509', opacity: '0.86'}));
  svg.appendChild(svgElement(doc, 'ellipse', {
    cx: '108', cy: '197', rx: '84', ry: '20', fill: 'none',
    stroke: 'rgba(148, 178, 206, 0.22)', 'stroke-width': '0.75', 'stroke-dasharray': '10 6',
  }));
  svg.appendChild(svgElement(doc, 'ellipse', {
    cx: '108', cy: '197', rx: '64', ry: '14.5', fill: 'none',
    stroke: partHighlight('boots') ? 'rgba(245, 166, 10, 0.72)' : 'rgba(245, 166, 10, 0.24)', 'stroke-width': '0.8',
  }));

  // =========================================================================
  // 2. HEAVY 4-LEG HYDRAULIC SIEGE STABILIZER BASE (boots / 液压稳座)
  // =========================================================================
  const baseGroup = svgElement(doc, 'g', {'data-part': 'boots'});

  // Rear outrigger legs (receding perspective, darker value for atmospheric depth)
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M78 168 L36 184 L28 190 L50 192 L84 176 Z',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.65',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M134 166 L176 182 L184 188 L162 190 L128 175 Z',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.65',
  }));

  // Heavy Cast-Steel Octagonal Azimuth Slew Ring & Armored Turntable Skirt
  baseGroup.appendChild(svgElement(doc, 'ellipse', {
    cx: '106', cy: '176', rx: '46', ry: '15.5',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.7',
  }));
  baseGroup.appendChild(svgElement(doc, 'ellipse', {
    cx: '106', cy: '170', rx: '43', ry: '13.5',
    fill: '#080c12', stroke: SEAM, 'stroke-width': '0.6',
  }));
  // Machined individual azimuth gear teeth along front perimeter
  for (let i = 0; i < 13; i += 1) {
    const a = 0.14 + (i / 12) * (Math.PI - 0.28);
    const gx = (106 + Math.cos(a) * 41.5).toFixed(1);
    const gy = (170.5 + Math.sin(a) * 12.6).toFixed(1);
    baseGroup.appendChild(svgElement(doc, 'rect', {
      x: String(Number(gx) - 2.1), y: String(Number(gy) - 2.2), width: '4.2', height: '4.6', rx: '0.5',
      fill: i % 2 === 0 ? '#5c6f82' : '#3a4959', stroke: SEAM, 'stroke-width': '0.4',
    }));
  }
  baseGroup.appendChild(svgElement(doc, 'ellipse', {
    cx: '106', cy: '166', rx: '38', ry: '11.5',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.7',
  }));

  // Foreground Left & Right Armored Hydraulic Outrigger A-Frame Legs + Chrome Pistons
  // Left front outrigger
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M78 167 L32 198 L24 205 L50 208 L64 198 L88 176 Z',
    fill: `url(#${g('steelPlate')})`, stroke: SEAM, 'stroke-width': '0.7',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M78 167 L32 198 L40 200 L82 172 Z',
    fill: `url(#${g('steelBright')})`, opacity: '0.78',
  }));
  // Left hydraulic cylinder jacket + gleaming chrome rod
  baseGroup.appendChild(svgElement(doc, 'line', {
    x1: '72', y1: '176', x2: '52', y2: '191', stroke: '#151c25', 'stroke-width': '5.8', 'stroke-linecap': 'round',
  }));
  baseGroup.appendChild(svgElement(doc, 'line', {
    x1: '54', y1: '189.5', x2: '37', y2: '201', stroke: `url(#${g('chrome')})`, 'stroke-width': '3.0', 'stroke-linecap': 'round',
  }));
  // Left bolted deck anchor spade
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M18 202 L48 200 L56 208 L46 213 L20 212 Z',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.6',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M24 205 L44 204 L46 207.5 L25 208.5 Z', fill: `url(#${g('amber')})`,
  }));

  // Right front outrigger
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M134 167 L180 198 L188 205 L162 208 L148 198 L124 176 Z',
    fill: `url(#${g('steelPlate')})`, stroke: SEAM, 'stroke-width': '0.7',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M134 167 L180 198 L172 200 L130 172 Z',
    fill: `url(#${g('steelBright')})`, opacity: '0.62',
  }));
  // Right hydraulic cylinder jacket + gleaming chrome rod
  baseGroup.appendChild(svgElement(doc, 'line', {
    x1: '140', y1: '176', x2: '160', y2: '191', stroke: '#151c25', 'stroke-width': '5.8', 'stroke-linecap': 'round',
  }));
  baseGroup.appendChild(svgElement(doc, 'line', {
    x1: '158', y1: '189.5', x2: '175', y2: '201', stroke: `url(#${g('chrome')})`, 'stroke-width': '3.0', 'stroke-linecap': 'round',
  }));
  // Right bolted deck anchor spade
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M194 202 L164 200 L156 208 L166 213 L192 212 Z',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.6',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M188 205 L168 204 L166 207.5 L187 208.5 Z', fill: `url(#${g('amber')})`,
  }));

  // Center front stabilizer strut & footplate
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M95 174 L117 174 L122 208 L90 208 Z',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.65',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M86 206 L126 206 L130 215 L82 215 Z',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.6',
  }));
  baseGroup.appendChild(svgElement(doc, 'rect', {
    x: '96', y: '208.5', width: '20', height: '3.2', rx: '0.6', fill: `url(#${g('amber')})`,
  }));

  // Squat Armored Elevation Trunnion Pedestal Hull (thick, planted, muscular)
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M74 166 L80 124 L132 124 L138 166 Z',
    fill: `url(#${g('steelPlate')})`, stroke: SEAM, 'stroke-width': '0.75',
  }));
  baseGroup.appendChild(svgElement(doc, 'path', {
    d: 'M84 164 L88 128 L124 128 L128 164 Z',
    fill: `url(#${g('steelDeep')})`, stroke: RIM, 'stroke-width': '0.5',
  }));
  // Recessed armored radiator grille with warm internal turbine glow
  baseGroup.appendChild(svgElement(doc, 'rect', {
    x: '93', y: '136', width: '26', height: '20', rx: '1.5', fill: '#06090e', stroke: SEAM, 'stroke-width': '0.6',
  }));
  for (let row = 0; row < 4; row += 1) {
    baseGroup.appendChild(svgElement(doc, 'rect', {
      x: '96', y: String(139 + row * 4.2), width: '20', height: '2.0', rx: '0.4',
      fill: row === 1 || row === 2 ? `url(#${g('ember')})` : '#25313e', opacity: row === 1 || row === 2 ? '0.78' : '1',
    }));
  }
  // Flanking chrome elevation hydraulic actuators
  for (const hx of [76, 130]) {
    baseGroup.appendChild(svgElement(doc, 'rect', {
      x: String(hx), y: '132', width: '6', height: '28', rx: '1.5', fill: '#121922', stroke: SEAM, 'stroke-width': '0.5',
    }));
    baseGroup.appendChild(svgElement(doc, 'rect', {
      x: String(hx + 1.6), y: '122', width: '2.8', height: '16', rx: '0.8', fill: `url(#${g('chrome')})`,
    }));
  }
  svg.appendChild(baseGroup);

  // =========================================================================
  // 3. LEFT-FLANK ARMORED 20MM AMMO DRUM & ARTICULATED BRASS BELT (pants / 弹链供弹箱)
  // =========================================================================
  const ammoGroup = svgElement(doc, 'g', {'data-part': 'pants'});
  // Armored curved steel ammo feed chute track
  ammoGroup.appendChild(svgElement(doc, 'path', {
    d: 'M52 124 C50 96, 66 88, 92 92',
    fill: 'none', stroke: '#10161f', 'stroke-width': '13.5', 'stroke-linecap': 'round',
  }));
  ammoGroup.appendChild(svgElement(doc, 'path', {
    d: 'M52 124 C50 96, 66 88, 92 92',
    fill: 'none', stroke: '#3a4959', 'stroke-width': '10.8', 'stroke-linecap': 'round', 'stroke-dasharray': '1.5 5.5',
  }));
  // 9 individually detailed brass 20mm Vulcan cartridges advancing along the curve
  const beltPts = [
    [51, 121, -76], [52, 114, -68], [54.5, 107.5, -56], [58.5, 101.5, -42],
    [64, 96.5, -28], [70.5, 93, -15], [77.5, 91.5, -4], [84.5, 91.2, 4], [91, 92, 10],
  ];
  for (const [bx, by, ang] of beltPts) {
    const cg = svgElement(doc, 'g', {transform: `translate(${bx} ${by}) rotate(${ang})`});
    cg.appendChild(svgElement(doc, 'rect', {x: '-5.5', y: '-1.8', width: '8.2', height: '3.6', rx: '0.6', fill: `url(#${g('brass')})`}));
    cg.appendChild(svgElement(doc, 'path', {d: 'M2.7 -1.5 L6.2 0 L2.7 1.5 Z', fill: '#c87c42'}));
    cg.appendChild(svgElement(doc, 'rect', {x: '-2.2', y: '-2.1', width: '2.2', height: '4.2', rx: '0.3', fill: '#18202a'}));
    ammoGroup.appendChild(cg);
  }
  // Faceted heavy cylindrical 20mm armored drum housing
  ammoGroup.appendChild(svgElement(doc, 'path', {
    d: 'M24 128 L34 114 L64 114 L74 128 L72 152 L60 162 L34 162 L24 150 Z',
    fill: `url(#${g('steelPlate')})`, stroke: partHighlight('pants') ? '#f5a60a' : SEAM, 'stroke-width': partHighlight('pants') ? '1.2' : '0.75',
  }));
  ammoGroup.appendChild(svgElement(doc, 'circle', {
    cx: '49', cy: '138', r: '18.5', fill: `url(#${g('steelDeep')})`, stroke: RIM, 'stroke-width': '0.65',
  }));
  ammoGroup.appendChild(svgElement(doc, 'circle', {
    cx: '49', cy: '138', r: '12.5', fill: `url(#${g('steelPlate')})`, stroke: SEAM, 'stroke-width': '0.6',
  }));
  ammoGroup.appendChild(svgElement(doc, 'circle', {
    cx: '49', cy: '138', r: '5.0', fill: '#090e15', stroke: `url(#${g('amber')})`, 'stroke-width': '1.2',
  }));
  // Stamped radial drum ribs & vertical live ammo LED indicator
  for (let a = 0; a < 6; a += 1) {
    const rad = (a * Math.PI) / 3;
    ammoGroup.appendChild(svgElement(doc, 'line', {
      x1: (49 + Math.cos(rad) * 6.4).toFixed(1), y1: (138 + Math.sin(rad) * 6.4).toFixed(1),
      x2: (49 + Math.cos(rad) * 16.5).toFixed(1), y2: (138 + Math.sin(rad) * 16.5).toFixed(1),
      stroke: 'rgba(12, 18, 26, 0.72)', 'stroke-width': '1.8',
    }));
  }
  ammoGroup.appendChild(svgElement(doc, 'rect', {x: '36', y: '155', width: '26', height: '3.2', rx: '0.6', fill: `url(#${g('amber')})`}));
  svg.appendChild(ammoGroup);

  // =========================================================================
  // 4. RIGHT-UNDER-FLANK BRUSHLESS HIGH-TORQUE SERVO DRIVE MOTOR (gloves / 电机驱动器)
  // =========================================================================
  const motorGroup = svgElement(doc, 'g', {'data-part': 'gloves'});
  // Braided armored power conduit curving into pedestal
  motorGroup.appendChild(svgElement(doc, 'path', {
    d: 'M136 138 Q144 156 126 162',
    fill: 'none', stroke: '#141c26', 'stroke-width': '4.4', 'stroke-linecap': 'round',
  }));
  motorGroup.appendChild(svgElement(doc, 'path', {
    d: 'M136 138 Q144 156 126 162',
    fill: 'none', stroke: '#5c7288', 'stroke-width': '2.0', 'stroke-dasharray': '2.4 2.4',
  }));
  const mg = svgElement(doc, 'g', {transform: 'translate(136 124) rotate(-24.5)'});
  mg.appendChild(svgElement(doc, 'rect', {
    x: '-18', y: '-11', width: '38', height: '22', rx: '3.5',
    fill: `url(#${g('steelPlate')})`, stroke: partHighlight('gloves') ? '#38f2ff' : SEAM, 'stroke-width': partHighlight('gloves') ? '1.2' : '0.7',
  }));
  // Machined radial heatsink fins + glowing copper/cyan induction coils
  for (let f = 0; f < 6; f += 1) {
    const fx = -13 + f * 5.4;
    mg.appendChild(svgElement(doc, 'rect', {x: String(fx), y: '-10', width: '2.4', height: '20', rx: '0.5', fill: '#0b1017'}));
    mg.appendChild(svgElement(doc, 'rect', {x: String(fx + 2.4), y: '-7.5', width: '2.0', height: '15', rx: '0.4', fill: `url(#${g('ember')})`, opacity: '0.78'}));
  }
  mg.appendChild(svgElement(doc, 'rect', {x: '-14', y: '-1.5', width: '30', height: '3.0', rx: '0.8', fill: '#38f2ff', opacity: '0.88'}));
  motorGroup.appendChild(mg);
  svg.appendChild(motorGroup);

  // =========================================================================
  // 5. SCULPTED STEALTH-ARMOR TURRET HULL & SWEPT V-WING GUNSHIELD (armor / 装甲护盾架)
  // =========================================================================
  const armorGroup = svgElement(doc, 'g', {'data-part': 'armor'});
  const ag = svgElement(doc, 'g', {transform: 'translate(110 106) rotate(-24.5)'});

  // Heavy rear counterweight bustle + twin chrome recoil damper rods
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-64 -16 L-44 -22 L-44 22 L-64 16 L-68 10 L-68 -10 Z',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.7',
  }));
  ag.appendChild(svgElement(doc, 'rect', {x: '-62', y: '-11', width: '16', height: '3.2', rx: '0.8', fill: `url(#${g('chrome')})`}));
  ag.appendChild(svgElement(doc, 'rect', {x: '-62', y: '7.8', width: '16', height: '3.2', rx: '0.8', fill: `url(#${g('chrome')})`}));

  // Main faceted stealth-armor breech receiver housing
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-46 -26 L4 -28 L16 -20 L16 20 L4 28 L-46 26 L-50 18 L-50 -18 Z',
    fill: `url(#${g('steelPlate')})`, stroke: partHighlight('armor') ? '#f5a60a' : SEAM, 'stroke-width': partHighlight('armor') ? '1.3' : '0.75',
  }));
  // Sunlit top bevel plane & dark shadowed lower plane for true 3D volume
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-44 -25 L3 -27 L13 -19 L-42 -16 Z',
    fill: `url(#${g('steelBright')})`, opacity: '0.72',
  }));
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-44 16 L13 19 L3 27 L-44 25 Z',
    fill: '#080c12', opacity: '0.72',
  }));
  // Recessed side armored inspection plate, ejection chute & spine heat core
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-36 -13 L-4 -13 L2 -7 L2 7 L-4 13 L-36 13 Z',
    fill: `url(#${g('steelDeep')})`, stroke: RIM, 'stroke-width': '0.55',
  }));
  ag.appendChild(svgElement(doc, 'rect', {x: '-30', y: '-3.2', width: '24', height: '6.4', rx: '1.2', fill: '#05080d'}));
  ag.appendChild(svgElement(doc, 'rect', {x: '-28', y: '-1.6', width: '20', height: '3.2', rx: '0.6', fill: `url(#${g('ember')})`}));
  ag.appendChild(svgElement(doc, 'rect', {x: '-24', y: '8.5', width: '14', height: '3.0', rx: '0.6', fill: '#06090e'}));

  // Swept Composite V-Wing Ballistic Blast Shield framing the rotary collar
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-8 -35 L14 -31 L22 -18 L22 18 L14 31 L-8 35 L-14 27 L0 19 L0 -19 L-14 -27 Z',
    fill: `url(#${g('steelBright')})`, stroke: SEAM, 'stroke-width': '0.75',
  }));
  ag.appendChild(svgElement(doc, 'path', {
    d: 'M-4 -31 L12 -28 L18 -17 L18 17 L12 28 L-4 31 L4 18 L4 -18 Z',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.6',
  }));
  // Matte coyote-amber tactical chevron trim & micro-rivets on blast shield
  ag.appendChild(svgElement(doc, 'rect', {x: '-6', y: '-31.5', width: '11', height: '3.2', rx: '0.5', fill: `url(#${g('amber')})`}));
  ag.appendChild(svgElement(doc, 'rect', {x: '-6', y: '28.3', width: '11', height: '3.2', rx: '0.5', fill: `url(#${g('amber')})`}));
  for (const [rx, ry] of [[8, -24], [8, 24], [-38, -18], [-38, 18]]) {
    ag.appendChild(svgElement(doc, 'circle', {cx: String(rx), cy: String(ry), r: '1.35', fill: '#bcd2e6'}));
  }
  armorGroup.appendChild(ag);
  svg.appendChild(armorGroup);

  // =========================================================================
  // 6. MASSIVE 6-BARREL ROTARY VULCAN CANNON + 3D ELLIPTICAL MUZZLE CROWN (bracer / 旋转枪管组)
  // =========================================================================
  const barrelGroup = svgElement(doc, 'g', {'data-part': 'bracer'});
  const bg = svgElement(doc, 'g', {transform: 'translate(110 106) rotate(-24.5)'});

  // Subtle ambient thermal glow halo around barrel muzzle crown
  bg.appendChild(svgElement(doc, 'ellipse', {cx: '114', cy: '0', rx: '22', ry: '26', fill: `url(#${g('muzzleGlow')})`}));

  // Dark inner rotary central drive spindle
  bg.appendChild(svgElement(doc, 'rect', {x: '14', y: '-12', width: '98', height: '24', fill: '#060a10'}));

  // 6 Individually Depth-Shaded Blued-Steel Vulcan Barrels (back-to-front ordering)
  const bSpecs = [
    {y: -14.2, h: 4.8, grad: g('barrelDark'), spec: 0.16},
    {y: 9.4, h: 4.8, grad: g('barrelDark'), spec: 0.16},
    {y: -11.4, h: 5.8, grad: g('barrelMid'), spec: 0.36},
    {y: 5.6, h: 5.8, grad: g('barrelMid'), spec: 0.32},
    {y: -6.8, h: 6.4, grad: g('barrelHeat'), spec: 0.72},
    {y: 0.4, h: 6.4, grad: g('barrelHeat'), spec: 0.64},
  ];
  for (const b of bSpecs) {
    bg.appendChild(svgElement(doc, 'rect', {
      x: '14', y: String(b.y - 0.5), width: '99', height: String(b.h + 1.0), rx: '1.2', fill: '#05080d',
    }));
    bg.appendChild(svgElement(doc, 'rect', {
      x: '14', y: String(b.y), width: '98', height: String(b.h), rx: '1.0', fill: `url(#${b.grad})`,
    }));
    // Razor-sharp cylindrical specular metal ridge
    bg.appendChild(svgElement(doc, 'rect', {
      x: '16', y: String(b.y + b.h * 0.18), width: '94', height: String(Math.max(0.8, b.h * 0.22)), rx: '0.4',
      fill: '#eef7ff', opacity: String(b.spec),
    }));
  }

  // Perforated Ventilated Steel Rear Cooling Shroud wrapping rear 34px of barrels
  bg.appendChild(svgElement(doc, 'path', {
    d: 'M12 -20 L46 -18.5 L49 -15 L49 15 L46 18.5 L12 20 Z',
    fill: `url(#${g('steelPlate')})`, stroke: partHighlight('bracer') ? '#f5a60a' : RIM, 'stroke-width': partHighlight('bracer') ? '1.2' : '0.65',
  }));
  bg.appendChild(svgElement(doc, 'path', {
    d: 'M14 -19 L45 -17.5 L45 -11 L14 -11 Z', fill: `url(#${g('steelBright')})`, opacity: '0.55',
  }));
  // Machined cooling slots punched through shroud showing hot interior glow
  for (let row = 0; row < 3; row += 1) {
    const sy = -11.5 + row * 9.5;
    for (let col = 0; col < 3; col += 1) {
      const sx = 18 + col * 9.5;
      bg.appendChild(svgElement(doc, 'rect', {
        x: String(sx), y: String(sy), width: '6.8', height: '4.0', rx: '1.8',
        fill: '#06090e', stroke: 'rgba(180, 206, 232, 0.22)', 'stroke-width': '0.45',
      }));
      if (row === 1) {
        bg.appendChild(svgElement(doc, 'rect', {
          x: String(sx + 1.0), y: String(sy + 1.1), width: '4.8', height: '1.8', rx: '0.8',
          fill: `url(#${g('ember')})`, opacity: '0.62',
        }));
      }
    }
  }

  // 2 Heavy Machined Octagonal Rotary Barrel Clamp Collars with Fluted Grooves
  for (const cx of [66, 94]) {
    bg.appendChild(svgElement(doc, 'path', {
      d: `M${cx} -19.5 L${cx + 8.5} -18.5 L${cx + 10} -15 L${cx + 10} 15 L${cx + 8.5} 18.5 L${cx} 19.5 L${cx - 1.5} 15 L${cx - 1.5} -15 Z`,
      fill: `url(#${g('steelBright')})`, stroke: SEAM, 'stroke-width': '0.7',
    }));
    bg.appendChild(svgElement(doc, 'rect', {
      x: String(cx + 1.4), y: '-17.5', width: '5.8', height: '35', rx: '0.8',
      fill: `url(#${g('steelPlate')})`,
    }));
    // Fluted cooling notches + matte tactical amber indexing band on forward clamp
    for (const ny of [-13, -5, 3, 11]) {
      bg.appendChild(svgElement(doc, 'rect', {
        x: String(cx + 2.4), y: String(ny), width: '3.8', height: '2.2', rx: '0.4', fill: '#070b10',
      }));
    }
    if (cx === 94) {
      bg.appendChild(svgElement(doc, 'rect', {
        x: String(cx + 0.5), y: '-17', width: '1.8', height: '34', fill: `url(#${g('amber')})`, opacity: '0.92',
      }));
    }
  }

  // TRUE 3D PERSPECTIVE ELLIPTICAL 6-BORE ROTARY MUZZLE CROWN (x = 112)
  bg.appendChild(svgElement(doc, 'ellipse', {
    cx: '112.5', cy: '0', rx: '6.8', ry: '17.2',
    fill: `url(#${g('steelPlate')})`, stroke: RIM, 'stroke-width': '0.8',
  }));
  bg.appendChild(svgElement(doc, 'ellipse', {
    cx: '113.0', cy: '0', rx: '5.6', ry: '15.2',
    fill: '#111822', stroke: SEAM, 'stroke-width': '0.5',
  }));
  // 6 radially arranged dark rifled barrel bores + crisp metallic muzzle lips
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3 + 0.25;
    const bx = 113.2 + Math.cos(a) * 3.1;
    const by = Math.sin(a) * 10.6;
    bg.appendChild(svgElement(doc, 'ellipse', {
      cx: bx.toFixed(1), cy: by.toFixed(1), rx: '1.9', ry: '3.1',
      fill: '#04060a', stroke: '#9ab4cc', 'stroke-width': '0.65',
    }));
    bg.appendChild(svgElement(doc, 'ellipse', {
      cx: (bx - 0.3).toFixed(1), cy: by.toFixed(1), rx: '0.8', ry: '1.4',
      fill: '#ff9638', opacity: '0.42',
    }));
  }
  // Central machined rotary drive spindle nut
  bg.appendChild(svgElement(doc, 'ellipse', {
    cx: '113.2', cy: '0', rx: '1.8', ry: '3.2', fill: `url(#${g('chrome')})`, stroke: SEAM, 'stroke-width': '0.5',
  }));
  barrelGroup.appendChild(bg);
  svg.appendChild(barrelGroup);

  // =========================================================================
  // 7. ASYMMETRIC MILITARY MULTI-SPECTRAL FLIR / LASER OPTICS POD (helmet / 火控瞄具)
  //    Low-profile angular armored targeting sight + translucent laser beam — ZERO cartoon eyeballs!
  // =========================================================================
  const optGroup = svgElement(doc, 'g', {'data-part': 'helmet'});
  const og = svgElement(doc, 'g', {transform: 'translate(102 74) rotate(-24.5)'});

  // Subtle razor-thin tactical laser targeter beam extending parallel to barrels
  og.appendChild(svgElement(doc, 'line', {
    x1: '24', y1: '-2', x2: '132', y2: '-2',
    stroke: `url(#${g('laserBeam')})`, 'stroke-width': '1.25',
  }));

  // Cantilevered Picatinny mounting riser rail
  og.appendChild(svgElement(doc, 'path', {
    d: 'M-22 10 L14 10 L10 18 L-18 18 Z',
    fill: `url(#${g('steelDeep')})`, stroke: SEAM, 'stroke-width': '0.6',
  }));
  // Angular armored FLIR / electro-optic sight housing with overhanging glare sun-hood
  og.appendChild(svgElement(doc, 'path', {
    d: 'M-26 -8 L16 -10 L26 -4 L22 10 L-22 11 L-28 4 Z',
    fill: `url(#${g('steelPlate')})`, stroke: partHighlight('helmet') ? '#38f2ff' : SEAM, 'stroke-width': partHighlight('helmet') ? '1.3' : '0.75',
  }));
  // Top sunlit beveled lid + low-profile tactical antenna stub
  og.appendChild(svgElement(doc, 'path', {
    d: 'M-24 -7.5 L15 -9.4 L23 -4.5 L-22 -3 Z',
    fill: `url(#${g('steelBright')})`, opacity: '0.74',
  }));
  og.appendChild(svgElement(doc, 'rect', {x: '-18', y: '-15', width: '2.2', height: '7', rx: '0.5', fill: '#8ba2b8'}));
  og.appendChild(svgElement(doc, 'rect', {x: '-12', y: '-11.5', width: '16', height: '2.6', rx: '0.5', fill: `url(#${g('amber')})`}));

  // Recessed armored front bezel holding rectangular FLIR sapphire glass + ruby laser rangefinder
  og.appendChild(svgElement(doc, 'path', {
    d: 'M12 -6.5 L23 -4.2 L20.5 8.2 L10.5 8.2 Z',
    fill: '#050910', stroke: RIM, 'stroke-width': '0.55',
  }));
  og.appendChild(svgElement(doc, 'rect', {
    x: '12.5', y: '-4.4', width: '7.4', height: '6.6', rx: '0.9',
    fill: `url(#${g('flirGlass')})`, stroke: '#7af4ff', 'stroke-width': '0.45',
  }));
  // Diagonal optical glass glare streak
  og.appendChild(svgElement(doc, 'line', {
    x1: '13.6', y1: '1.0', x2: '18.2', y2: '-3.4', stroke: WHITE, 'stroke-width': '1.0', opacity: '0.82',
  }));
  // Secondary recessed ruby rangefinder lens
  og.appendChild(svgElement(doc, 'rect', {
    x: '12.5', y: '3.6', width: '7.0', height: '3.2', rx: '0.7', fill: '#ef4444', stroke: '#fca5a5', 'stroke-width': '0.35',
  }));
  og.appendChild(svgElement(doc, 'circle', {cx: '14.6', cy: '5.2', r: '0.8', fill: WHITE, opacity: '0.88'}));
  optGroup.appendChild(og);
  svg.appendChild(optGroup);

  // =========================================================================
  // 8. PRECISION TACTICAL CALLOUT RETICLE FOR CURRENTLY SELECTED PART
  // =========================================================================
  const calloutCoords = {
    helmet: [108, 72, 26],
    armor: [110, 108, 34],
    bracer: [176, 80, 32],
    gloves: [138, 126, 24],
    pants: [52, 134, 28],
    boots: [106, 186, 36],
  };
  if (selectedSlot && calloutCoords[selectedSlot]) {
    const [cx, cy, r] = calloutCoords[selectedSlot];
    const col = selectedSlot === 'helmet' || selectedSlot === 'gloves' ? '#38f2ff' : '#f5a60a';
    svg.appendChild(svgElement(doc, 'circle', {
      cx: String(cx), cy: String(cy), r: String(r),
      fill: 'none', stroke: col, 'stroke-width': '0.95', 'stroke-dasharray': '5 4', opacity: '0.78',
    }));
  }

  return svg;
}

export function heroStandingSvg(doc, size = 140, opts = {}) {
  return gatlingTurretSvg(doc, size, opts);
}

