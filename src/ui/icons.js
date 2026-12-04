/**
 * Fencefall v6 (1:1 《向僵尸开炮》) — Cel-Shaded Parametric SVG Badge Library.
 *
 * Covers every catalog asset with a provably unique geometry signature:
 * - 14 Skills (gun + 13 active skills)
 * - 6 Gear Slots (helmet, armor, bracer, gloves, pants, boots)
 * - 7 Gem Rarity Cuts (gem_common .. gem_supreme)
 * - 8 Currencies (coins, blueprints, manuals, forgingStones, washSolvent, wallMats, keys, diamonds)
 * - 10 Bastion Wall Skills (shockwave .. warp_counter)
 * - 6 Damage Element Badges (physical, fire, ice, electric, wind, energy) + Air/Ground layers
 * - 30 Enemies & Bosses (18 regular + mini_rusher + 11 iconic bosses)
 * - Hero portrait, Supply Crates, Patrol Car, and crisp UI navigation icons.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const INK = '#0e141b';
const WHITE = '#ffffff';

let gradSeq = 0;

const THEMES = Object.freeze({
  fire:     {top: '#962b12', mid: '#4e160a', bot: '#1e0805', border: '#ff7d34'},
  ice:      {top: '#186a8c', mid: '#0d384f', bot: '#061a26', border: '#74e8ff'},
  electric: {top: '#284a90', mid: '#14264e', bot: '#091126', border: '#ffe54d'},
  wind:     {top: '#166a4c', mid: '#0c3a2a', bot: '#061a14', border: '#64eba8'},
  energy:   {top: '#522482', mid: '#2c1248', bot: '#140822', border: '#d678ff'},
  physical: {top: '#645032', mid: '#382c1a', bot: '#19130b', border: '#e6c278'},
  gold:     {top: '#7e5214', mid: '#442b0a', bot: '#1d1204', border: '#f8d262'},
  crimson:  {top: '#821a2e', mid: '#440d18', bot: '#1c050a', border: '#ff5d6e'},
  steel:    {top: '#3e5c72', mid: '#203342', bot: '#0f1922', border: '#98cae4'},
  emerald:  {top: '#1a6842', mid: '#0e3a24', bot: '#071b11', border: '#5de898'},
  hero:     {top: '#285a86', mid: '#14324d', bot: '#091826', border: '#f8d262'},
  zombie:   {top: '#2c4a38', mid: '#182b20', bot: '#0c1611', border: '#78b48c'},
  boss:     {top: '#78142c', mid: '#3e0a18', bot: '#1a040b', border: '#ff5864'},
  common:   {top: '#4c5968', mid: '#2b333d', bot: '#14191f', border: '#cbd5e1'},
  fine:     {top: '#1b6a3c', mid: '#0f3c22', bot: '#071c10', border: '#4ade80'},
  rare:     {top: '#14588c', mid: '#0b3252', bot: '#061828', border: '#38bdf8'},
  epic:     {top: '#5e248a', mid: '#34134e', bot: '#180824', border: '#c084fc'},
  legendary:{top: '#8e4512', mid: '#4e2408', bot: '#220f04', border: '#fb923c'},
  mythic:   {top: '#8c1630', mid: '#4c0b1a', bot: '#20040b', border: '#f43f5e'},
  supreme:  {top: '#9a6812', mid: '#562052', bot: '#161b3a', border: '#fbbf24'},
});

const P = (d, fill = 'none', stroke = INK, width = 1.8) => ['path', {
  d, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
}];
const C = (cx, cy, r, fill, stroke = INK, width = 1.8) => ['circle', {
  cx, cy, r, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
}];
const E = (cx, cy, rx, ry, fill, stroke = INK, width = 1.8, tf) => ['ellipse', {
  cx, cy, rx, ry, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
}];
const R = (x, y, w, h, fill, stroke = INK, rx = 2, width = 1.8, tf) => ['rect', {
  x, y, width: w, height: h, rx, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  ...(tf ? {transform: tf} : {}),
}];
const G = (points, fill, stroke = INK, width = 1.8) => ['polygon', {
  points, fill, stroke,
  'stroke-width': stroke === 'none' ? 0 : width,
  'stroke-linejoin': 'round',
}];
const L = (x1, y1, x2, y2, stroke, width = 2) => ['line', {
  x1, y1, x2, y2, stroke, 'stroke-width': width, 'stroke-linecap': 'round',
}];

function star4(cx, cy, outer, inner, fill = '#fff8c4', stroke = INK, width = 1.1) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i * Math.PI) / 4;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return G(pts.join(' '), fill, stroke, width);
}

function bullet(cx, cy, deg, len, rad, body, tip, shine = '#fff6cc') {
  const tf = `rotate(${deg} ${cx} ${cy})`;
  const x0 = cx - len * 0.55;
  const w = len * 0.62;
  return [['g', {transform: tf}, [
    R(x0, cy - rad, w, rad * 2, body, INK, 1.3, 1.6),
    P(`M${x0 + w - 0.5} ${cy - rad} Q${cx + len * 0.55} ${cy} ${x0 + w - 0.5} ${cy + rad} Z`, tip, INK, 1.6),
    R(x0 + 2, cy - rad * 0.55, w * 0.7, rad * 0.45, shine, 'none', 0.8),
  ]]];
}

function zombieBust({skin = '#7ec472', shade = '#4c8848', eye = '#fff4a0', pupil = '#141c18', mouth = '#2c1016', r = 12, cy = 26, extras = []}) {
  return [
    C(24, cy, r, skin, INK, 2.0),
    P(`M${24 - r * 0.7} ${cy + r * 0.35} A${r * 0.9} ${r * 0.9} 0 0 0 ${24 + r * 0.8} ${cy + r * 0.1} A${r * 0.94} ${r * 0.94} 0 0 1 ${24 - r * 0.7} ${cy + r * 0.35} Z`, shade, 'none'),
    C(24 - r * 0.36, cy - r * 0.1, r * 0.25, eye, INK, 1.4),
    C(24 + r * 0.36, cy - r * 0.08, r * 0.21, eye, INK, 1.4),
    C(24 - r * 0.33, cy - r * 0.08, r * 0.1, pupil, 'none'),
    C(24 + r * 0.33, cy - r * 0.06, r * 0.09, pupil, 'none'),
    R(24 - r * 0.42, cy + r * 0.34, r * 0.84, r * 0.3, mouth, INK, 1.8, 1.3),
    R(24 - r * 0.24, cy + r * 0.36, r * 0.19, r * 0.18, '#f8f4e4', 'none', 0.5),
    R(24 + r * 0.08, cy + r * 0.36, r * 0.19, r * 0.18, '#f8f4e4', 'none', 0.5),
    ...extras,
  ];
}

function gemCut(outer, top, left, right, cMain, cTop, cDark, cRim, extra = []) {
  return [
    G(outer, cMain, INK, 2.1),
    G(top, cTop, 'none'),
    G(left, cRim, 'none'),
    G(right, cDark, 'none'),
    G(outer, 'none', INK, 2.0),
    star4(15, 13, 3.8, 1.2, WHITE, 'none'),
    ...extra,
  ];
}

const MARKS = {
  // =========================================================================
  // HERO PORTRAIT
  // =========================================================================
  hero: {
    theme: 'hero',
    draw: () => [
      P('M11 33 Q6 37 8 42 L18 38 Z', '#d93842', INK, 1.7),
      R(13, 30, 22, 13, '#2f5878', INK, 5, 1.9),
      E(12, 34, 5, 5.5, '#e8b042', INK, 1.8),
      E(36, 34, 5, 5.5, '#e8b042', INK, 1.8),
      C(24, 37, 3.2, '#6cf4ff', INK, 1.3),
      C(24, 19, 12, '#467698', INK, 2.0),
      P('M21 7 H27 L26 16 H22 Z', '#f8d262', INK, 1.3),
      R(14.5, 16, 19, 7.2, '#46d8f8', INK, 3.4, 1.8),
      P('M17 17.5 H23 L20.5 21.5 H16.5 Z', 'rgba(255,255,255,0.85)', 'none'),
    ],
  },

  // =========================================================================
  // 14 SKILLS (gun + 13 active skills)
  // =========================================================================
  gun: {
    theme: 'gold',
    draw: () => [
      G('34,11 43,16 36,20 42,24 34,26 36,19', '#ff9e2c', INK, 1.4),
      R(7, 17, 25, 9, '#5e788a', INK, 2.2, 2.0),
      R(28, 18.5, 10, 4.5, '#9cb6c8', INK, 1.2, 1.6),
      R(10, 14, 14, 3.5, '#f2c864', INK, 1, 1.4),
      P('M12 26 L9 39 L16 39 L18 26 Z', '#334652', INK, 1.8),
      P('M21 26 L23 36 L28 35 L26 26 Z', '#c99332', INK, 1.6),
      ...bullet(36, 34, -22, 12, 2.6, '#f6c848', '#ff642c'),
    ],
  },
  thermobaric: {
    theme: 'fire',
    draw: () => [
      C(24, 24, 15, 'rgba(255,112,40,0.28)', '#ff8c38', 1.5),
      G('24,6 28,16 39,14 32,23 41,31 30,31 28,42 21,33 10,36 16,26 7,19 18,18', '#ff5e1c', INK, 1.9),
      G('24,13 27,20 34,20 28,25 31,32 24,28 17,32 20,25 14,20 21,20', '#ffe45e', 'none'),
      ...bullet(24, 24, -40, 18, 4.2, '#d83a22', '#ffcb48'),
    ],
  },
  dry_ice: {
    theme: 'ice',
    draw: () => [
      G('10,13 17,22 17,35 10,27', '#4cc4f0', INK, 1.7),
      G('38,13 38,27 31,35 31,22', '#4cc4f0', INK, 1.7),
      G('24,5 31,20 24,41 17,20', '#8cf0ff', INK, 2.1),
      G('24,7 24,38 19,20', WHITE, 'none'),
      star4(24, 16, 4.2, 1.4, WHITE, 'none'),
    ],
  },
  electro_pierce: {
    theme: 'electric',
    draw: () => [
      E(24, 39, 14, 4.2, 'rgba(255,232,74,0.34)', '#ffe84a', 1.4),
      G('31,5 15,23 23,23 16,41 34,21 25,21', '#ffe84a', INK, 2.1),
      G('28,10 19,22 25,22 20,35 30,22 24,22', WHITE, 'none'),
      star4(36, 13, 3.8, 1.3, '#88f4ff', INK, 1.0),
    ],
  },
  armored_car: {
    theme: 'steel',
    draw: () => [
      R(8, 16, 6, 24, '#1b242a', INK, 2, 1.8),
      R(34, 16, 6, 24, '#1b242a', INK, 2, 1.8),
      R(13, 15, 22, 26, '#526e80', INK, 4.5, 2.0),
      R(16, 23, 16, 6, '#5ce2ff', INK, 2, 1.6),
      C(24, 34, 4.2, '#334652', INK, 1.5),
      C(24, 34, 1.9, '#ff4d3c', 'none'),
      G('24,6 41,13 39,18 24,13 9,18 7,13', '#dce8f0', INK, 2.0),
    ],
  },
  high_energy_ray: {
    theme: 'wind',
    draw: () => [
      R(18, 4, 12, 40, 'rgba(82,240,200,0.34)', '#52f0c8', 3, 1.5),
      R(21, 4, 6, 40, '#96ffe6', INK, 2, 1.6),
      R(22.8, 4, 2.4, 40, WHITE, 'none', 1),
      E(24, 38, 15, 4.8, '#52f0c8', INK, 1.7),
      star4(24, 16, 5.5, 1.6, WHITE, INK, 1.1),
    ],
  },
  guided_laser: {
    theme: 'energy',
    draw: () => [
      C(24, 26, 13, 'none', '#e08cff', 2.0),
      L(24, 9, 24, 16, '#f6b8ff', 2.0),
      L(24, 36, 24, 43, '#f6b8ff', 2.0),
      L(7, 26, 14, 26, '#f6b8ff', 2.0),
      L(34, 26, 41, 26, '#f6b8ff', 2.0),
      P('M19 4 L29 4 L26 26 L22 26 Z', '#d26bff', INK, 1.7),
      C(24, 26, 5.2, '#ff88f2', INK, 1.7),
      C(24, 26, 2.2, WHITE, 'none'),
    ],
  },
  cyclone: {
    theme: 'wind',
    draw: () => [
      P('M10 12 Q24 6 38 12 Q36 18 24 18 Q12 18 10 12 Z', '#80f4b8', INK, 1.8),
      P('M13 21 Q24 17 35 21 Q33 26 24 26 Q15 26 13 21 Z', '#52dc96', INK, 1.8),
      P('M17 30 Q24 27 31 30 Q29 34 24 34 Q19 34 17 30 Z', '#38b878', INK, 1.8),
      P('M21 37 Q24 35 27 37 L24 43 Z', '#a8ffd0', INK, 1.6),
    ],
  },
  fuel_bomb: {
    theme: 'fire',
    draw: () => [
      E(24, 38, 16, 4.8, '#e83c14', INK, 1.8),
      P('M10 38 C8 29 13 23 17 27 C18 17 24 11 26 19 C30 13 36 19 34 27 C39 24 41 31 38 38 Z', '#ff5a1a', INK, 1.9),
      P('M16 37 C15 31 19 27 22 30 C24 24 28 24 29 30 C32 28 34 32 33 37 Z', '#ffdc52', 'none'),
      ['g', {transform: 'rotate(-26 22 16)'}, [
        R(15, 8, 13, 14, '#d93226', INK, 3, 1.8),
        R(15, 13, 13, 4, '#ffd84c', INK, 0.5, 1.2),
      ]],
    ],
  },
  ice_storm: {
    theme: 'ice',
    draw: () => [
      C(24, 24, 15, 'rgba(78,184,255,0.28)', '#64d0ff', 1.8),
      L(24, 7, 24, 41, '#a8f4ff', 2.8),
      L(7, 24, 41, 24, '#a8f4ff', 2.8),
      L(12, 12, 36, 36, '#58c8ff', 2.2),
      L(36, 12, 12, 36, '#58c8ff', 2.2),
      G('24,16 32,24 24,32 16,24', WHITE, INK, 1.8),
    ],
  },
  arc_electron: {
    theme: 'energy',
    draw: () => [
      C(12, 14, 5.2, '#b098ff', INK, 1.8),
      C(36, 16, 5.2, '#82e6ff', INK, 1.8),
      C(24, 37, 5.8, '#ffe552', INK, 1.8),
      P('M16 15 L23 12 L25 18 L31 16', 'none', '#fff078', 2.6),
      P('M34 20 L31 28 L27 27 L26 32', 'none', '#84f4ff', 2.6),
      P('M14 19 L17 28 L21 26 L22 32', 'none', '#d6b4ff', 2.6),
    ],
  },
  air_blade: {
    theme: 'wind',
    draw: () => [
      P('M9 35 C12 16 26 8 40 12 C28 16 22 24 20 38 C16 37 12 36 9 35 Z', '#96f8d8', INK, 2.0),
      P('M14 33 C17 19 27 13 36 14 C27 18 22 25 20 34 Z', WHITE, 'none'),
      L(28, 30, 39, 24, '#64eba8', 2.2),
      L(30, 36, 40, 31, '#64eba8', 2.0),
    ],
  },
  airstrike: {
    theme: 'fire',
    draw: () => [
      P('M24 7 L29 17 L41 21 L29 24 L27 33 L24 30 L21 33 L19 24 L7 21 L19 17 Z', '#8ca4b4', INK, 1.9),
      C(16, 36, 4.5, '#ff6a28', INK, 1.6),
      C(24, 39, 5.2, '#ffae34', INK, 1.6),
      C(32, 36, 4.5, '#ff6a28', INK, 1.6),
    ],
  },
  drone: {
    theme: 'steel',
    draw: () => [
      L(11, 13, 37, 35, '#9ec4dc', 2.6),
      L(37, 13, 11, 35, '#9ec4dc', 2.6),
      C(11, 13, 5.2, 'rgba(110,196,255,0.45)', '#6ec4ff', 1.8),
      C(37, 13, 5.2, 'rgba(110,196,255,0.45)', '#6ec4ff', 1.8),
      C(11, 35, 5.2, 'rgba(110,196,255,0.45)', '#6ec4ff', 1.8),
      C(37, 35, 5.2, 'rgba(110,196,255,0.45)', '#6ec4ff', 1.8),
      R(18, 17, 12, 14, '#4b6c82', INK, 4, 2.0),
      C(24, 24, 3.2, '#ff5c4a', INK, 1.3),
    ],
  },

  // =========================================================================
  // 6 GEAR SLOTS
  // =========================================================================
  helmet: {
    theme: 'steel',
    draw: () => [
      P('M10 27 C10 13 17 8 24 8 C31 8 38 13 38 27 L35 37 L13 37 Z', '#5b7f98', INK, 2.1),
      P('M21 8 H27 L26 20 H22 Z', '#f6cd5a', INK, 1.5),
      R(14, 21, 20, 8, '#58e4ff', INK, 3.5, 1.8),
      P('M17 22.5 H24 L21.5 27 H16.5 Z', 'rgba(255,255,255,0.82)', 'none'),
    ],
  },
  armor: {
    theme: 'steel',
    draw: () => [
      P('M14 9 L20 13 H28 L34 9 L41 17 L36 24 L34 39 H14 L12 24 L7 17 Z', '#4c6d84', INK, 2.1),
      G('24,17 30,23 24,31 18,23', '#68e8ff', INK, 1.6),
      R(16, 33, 16, 4, '#e6b84c', INK, 1, 1.3),
    ],
  },
  bracer: {
    theme: 'gold',
    draw: () => [
      P('M14 11 H34 L37 37 H11 Z', '#7d8e9c', INK, 2.1),
      R(13, 15, 22, 5, '#e8b642', INK, 1.5, 1.5),
      R(12, 28, 24, 5, '#e8b642', INK, 1.5, 1.5),
      C(24, 24, 3.4, '#6cf0ff', INK, 1.4),
    ],
  },
  gloves: {
    theme: 'physical',
    draw: () => [
      R(13, 19, 22, 16, '#8c6b42', INK, 5, 2.0),
      R(14, 11, 5, 11, '#b8925c', INK, 2.2, 1.7),
      R(20, 9, 5, 13, '#b8925c', INK, 2.2, 1.7),
      R(26, 10, 5, 12, '#b8925c', INK, 2.2, 1.7),
      R(32, 13, 5, 10, '#b8925c', INK, 2.2, 1.7),
      R(15, 34, 18, 6, '#e6bd56', INK, 2, 1.7),
    ],
  },
  pants: {
    theme: 'steel',
    draw: () => [
      P('M12 9 H36 L38 39 H27 L24 23 L21 39 H10 Z', '#476278', INK, 2.1),
      R(12, 9, 24, 5, '#d8a43c', INK, 1.2, 1.5),
      R(12, 24, 8, 5, '#7c9cb2', INK, 1.5, 1.3),
      R(28, 24, 8, 5, '#7c9cb2', INK, 1.5, 1.3),
    ],
  },
  boots: {
    theme: 'physical',
    draw: () => [
      P('M15 9 H27 L28 28 L39 31 C40 35 38 39 34 39 H12 L13 28 Z', '#6b543c', INK, 2.1),
      R(14, 12, 14, 4.5, '#e2b44c', INK, 1.2, 1.4),
      R(12, 35, 26, 4.5, '#2b3640', INK, 1.5, 1.5),
    ],
  },

  // =========================================================================
  // 7 GEM RARITY CUTS
  // =========================================================================
  gem_common: {
    theme: 'common',
    draw: () => gemCut('24,8 37,24 24,40 11,24', '24,8 32,20 24,25 16,20', '11,24 16,20 24,40', '37,24 32,20 24,40', '#cbd5e1', '#f8fafc', '#64748b', '#e2e8f0'),
  },
  gem_fine: {
    theme: 'fine',
    draw: () => gemCut('16,8 32,8 39,24 32,40 16,40 9,24', '16,8 32,8 28,19 20,19', '9,24 16,8 20,19 16,40', '39,24 32,8 28,19 32,40', '#4ade80', '#bbf7d0', '#15803d', '#86efac'),
  },
  gem_rare: {
    theme: 'rare',
    draw: () => gemCut('24,6 38,20 33,39 15,39 10,20', '24,6 32,19 24,24 16,19', '10,20 16,19 15,39', '38,20 32,19 33,39', '#38bdf8', '#e0f2fe', '#0369a1', '#7dd3fc'),
  },
  gem_epic: {
    theme: 'epic',
    draw: () => gemCut('15,7 33,7 41,17 41,31 33,41 15,41 7,31 7,17', '15,7 33,7 33,18 15,18', '7,17 15,18 15,41 7,31', '41,17 33,18 33,41 41,31', '#c084fc', '#f3e8ff', '#6b21a8', '#d8b4fe'),
  },
  gem_legendary: {
    theme: 'legendary',
    draw: () => gemCut('24,5 38,16 34,36 24,43 14,36 10,16', '24,5 32,16 24,25 16,16', '10,16 16,16 24,43 14,36', '38,16 32,16 24,43 34,36', '#fb923c', '#ffedd5', '#c2410c', '#fdba74', [star4(34, 13, 3.6, 1.2, '#fff7cc', 'none')]),
  },
  gem_mythic: {
    theme: 'mythic',
    draw: () => gemCut('24,6 39,14 39,29 24,43 9,29 9,14', '24,6 34,15 24,24 14,15', '9,14 14,15 24,43 9,29', '39,14 34,15 24,43 39,29', '#f43f5e', '#ffe4e6', '#9f1239', '#fda4af', [star4(24, 24, 5.4, 1.8, '#fff2b2', INK, 1.0)]),
  },
  gem_supreme: {
    theme: 'supreme',
    draw: () => gemCut('24,4 37,11 42,24 37,37 24,44 11,37 6,24 11,11', '24,4 33,14 24,24 15,14', '6,24 15,14 24,44 11,37', '42,24 33,14 24,44 37,37', '#fbbf24', '#fef9c3', '#e11d48', '#38bdf8', [
      G('24,13 32,24 24,35 16,24', '#ffffff', INK, 1.4),
      star4(36, 11, 4.2, 1.4, '#fff8c4', 'none'),
    ]),
  },

  // =========================================================================
  // 8 CURRENCIES
  // =========================================================================
  coins: {
    theme: 'gold',
    draw: () => [
      C(24, 24, 15, '#f6c848', INK, 2.1),
      C(24, 24, 11, '#d89a24', '#fff2a6', 1.4),
      R(21.5, 16, 5, 16, '#fff2a6', INK, 1.5, 1.4),
    ],
  },
  blueprints: {
    theme: 'rare',
    draw: () => [
      R(9, 10, 30, 28, '#1e62a8', INK, 3, 2.0),
      R(13, 14, 22, 20, 'none', '#8cd4ff', 1.5, 1.3),
      L(17, 20, 31, 20, '#d8f4ff', 1.6),
      L(17, 26, 28, 26, '#d8f4ff', 1.6),
      C(29, 28, 3.2, '#f8d262', INK, 1.2),
    ],
  },
  manuals: {
    theme: 'emerald',
    draw: () => [
      R(11, 8, 26, 32, '#2c8a56', INK, 3.5, 2.0),
      R(11, 8, 6, 32, '#1a5a36', INK, 2, 1.6),
      R(20, 14, 13, 8, '#f6d468', INK, 1.5, 1.4),
      L(20, 27, 33, 27, '#c8f8dc', 2.0),
      L(20, 32, 30, 32, '#c8f8dc', 2.0),
    ],
  },
  forgingStones: {
    theme: 'fire',
    draw: () => [
      G('14,13 28,8 39,18 35,36 18,40 9,28', '#8c5236', INK, 2.1),
      G('18,16 28,12 34,20 27,31 16,27', '#ff8234', INK, 1.4),
      star4(26, 20, 4.5, 1.5, '#fff0a4', 'none'),
    ],
  },
  washSolvent: {
    theme: 'epic',
    draw: () => [
      R(19, 7, 10, 6, '#9cb0c0', INK, 1.5, 1.7),
      P('M19 13 L12 29 C10 35 14 40 20 40 H28 C34 40 38 35 36 29 L29 13 Z', '#c084fc', INK, 2.0),
      P('M14 31 H34 C35 35 32 38 28 38 H20 C16 38 13 35 14 31 Z', '#f0abfc', 'none'),
      C(21, 27, 2.2, WHITE, 'none'),
    ],
  },
  wallMats: {
    theme: 'steel',
    draw: () => [
      R(8, 27, 15, 10, '#8ca0b0', INK, 1.5, 1.8),
      R(25, 27, 15, 10, '#728696', INK, 1.5, 1.8),
      R(16, 16, 16, 10, '#a6bccd', INK, 1.5, 1.8),
      R(11, 9, 26, 6, '#e6b84c', INK, 1.5, 1.6),
    ],
  },
  keys: {
    theme: 'gold',
    draw: () => [
      C(16, 20, 8, '#f8d262', INK, 2.0),
      C(16, 20, 3.2, '#442b0a', INK, 1.4),
      R(23, 18, 17, 4.5, '#f8d262', INK, 1.2, 1.8),
      R(31, 22, 3.5, 7, '#f8d262', INK, 1, 1.6),
      R(36, 22, 3.5, 5.5, '#f8d262', INK, 1, 1.6),
    ],
  },
  diamonds: {
    theme: 'rare',
    draw: () => [
      G('14,10 34,10 42,20 24,40 6,20', '#54dcff', INK, 2.1),
      G('14,10 34,10 29,20 19,20', '#dff9ff', 'none'),
      G('6,20 19,20 24,40', '#24a0dc', 'none'),
      G('42,20 29,20 24,40', '#1676b2', 'none'),
      L(6, 20, 42, 20, INK, 1.5),
    ],
  },

  // =========================================================================
  // 10 BASTION WALL SKILLS
  // =========================================================================
  shockwave: {
    theme: 'gold',
    draw: () => [
      R(8, 34, 32, 7, '#7c92a2', INK, 2, 1.8),
      P('M12 28 Q24 18 36 28', 'none', '#ffd858', 3.2),
      P('M8 21 Q24 7 40 21', 'none', '#ff9838', 3.0),
    ],
  },
  reinforced_armor: {
    theme: 'steel',
    draw: () => [
      P('M24 7 L38 13 V25 C38 34 31 39 24 42 C17 39 10 34 10 25 V13 Z', '#7ea2ba', INK, 2.1),
      P('M24 12 L33 16 V24 C33 30 29 34 24 37 C19 34 15 30 15 24 V16 Z', '#dcebf5', INK, 1.5),
      R(21.5, 17, 5, 14, '#4c6c82', 'none', 1),
      R(17, 21.5, 14, 5, '#4c6c82', 'none', 1),
    ],
  },
  fire_moat: {
    theme: 'fire',
    draw: () => [
      R(7, 33, 34, 8, '#5a6e7e', INK, 2, 1.8),
      P('M9 33 C8 23 13 18 16 23 C19 14 24 10 26 20 C30 14 35 18 34 24 C38 22 40 28 39 33 Z', '#ff5e1c', INK, 1.9),
      P('M15 32 C15 26 19 23 22 27 C24 21 28 22 30 27 C33 25 34 29 33 32 Z', '#ffe252', 'none'),
    ],
  },
  frag_mines: {
    theme: 'crimson',
    draw: () => [
      E(24, 30, 14, 8, '#4a5a66', INK, 2.0),
      E(24, 27, 11, 5.5, '#6e8290', INK, 1.6),
      C(24, 25, 3.8, '#ff4238', INK, 1.4),
      star4(24, 12, 5.2, 1.6, '#ffcf48', INK, 1.1),
    ],
  },
  interceptor_missile: {
    theme: 'fire',
    draw: () => [
      ...bullet(26, 22, -45, 26, 4.5, '#d6e2ec', '#ff4c32'),
      P('M12 36 Q16 32 19 29', 'none', '#ffbe42', 3.4),
      G('10,27 16,29 14,35', '#ff642c', INK, 1.3),
    ],
  },
  deflect_ranged: {
    theme: 'ice',
    draw: () => [
      P('M17 9 Q31 24 17 39', 'none', '#78ecff', 4.0),
      P('M38 14 L25 23 L38 33', 'none', '#ffe258', 2.8),
      G('40,34 32,35 37,28', '#ffe258', INK, 1.3),
    ],
  },
  emergency_shield: {
    theme: 'ice',
    draw: () => [
      C(24, 24, 15, 'rgba(98,230,255,0.28)', '#74ecff', 2.4),
      G('24,11 35,17 35,31 24,37 13,31 13,17', 'rgba(180,248,255,0.4)', WHITE, 1.6),
      star4(24, 24, 5.2, 1.8, WHITE, 'none'),
    ],
  },
  repair_drone: {
    theme: 'emerald',
    draw: () => [
      R(13, 16, 22, 18, '#44b878', INK, 5, 2.0),
      R(21.5, 19, 5, 12, WHITE, 'none', 1),
      R(18, 22.5, 12, 5, WHITE, 'none', 1),
      L(10, 12, 20, 12, '#a8ffd0', 2.6),
      L(28, 12, 38, 12, '#a8ffd0', 2.6),
    ],
  },
  electric_fence: {
    theme: 'electric',
    draw: () => [
      R(9, 10, 5, 30, '#6e8496', INK, 1.5, 1.8),
      R(34, 10, 5, 30, '#6e8496', INK, 1.5, 1.8),
      P('M14 16 L21 13 L26 19 L34 15', 'none', '#ffe84a', 2.8),
      P('M14 27 L22 24 L27 30 L34 26', 'none', '#7ceeff', 2.8),
    ],
  },
  warp_counter: {
    theme: 'energy',
    draw: () => [
      E(24, 24, 14, 16, 'rgba(200,118,255,0.34)', '#d882ff', 2.4),
      E(24, 24, 8, 10, 'rgba(120,236,255,0.45)', '#88f0ff', 1.8),
      P('M24 34 L24 14 M18 20 L24 14 L30 20', 'none', WHITE, 2.4),
    ],
  },

  // =========================================================================
  // 6 DAMAGE ELEMENTS + AIR/GROUND + CRATES
  // =========================================================================
  physical: {
    theme: 'physical',
    draw: () => [
      ...bullet(24, 24, -45, 24, 4.8, '#e8bc54', '#fff0a4'),
      L(10, 38, 20, 38, '#e8bc54', 2.4),
    ],
  },
  fire: {
    theme: 'fire',
    draw: () => [
      P('M24 41 C14 41 10 31 14 23 C17 26 19 18 22 14 C23 18 26 9 28 7 C30 15 34 17 36 23 C39 21 39 31 36 36 C33 40 29 41 24 41 Z', '#ff581a', INK, 2.0),
      P('M24 38 C18 38 17 31 20 26 C22 28 24 21 26 19 C28 24 31 25 31 31 C31 36 28 38 24 38 Z', '#ffe258', 'none'),
    ],
  },
  ice: {
    theme: 'ice',
    draw: () => [
      G('24,6 34,24 24,42 14,24', '#7ee8ff', INK, 2.1),
      G('24,8 24,40 16,24', '#e0fbff', 'none'),
      L(10, 24, 38, 24, WHITE, 2.0),
    ],
  },
  electric: {
    theme: 'electric',
    draw: () => [
      G('29,5 13,25 22,25 17,43 36,21 26,21', '#ffe84a', INK, 2.1),
      G('27,10 18,23 24,23 21,36 31,23 25,23', WHITE, 'none'),
    ],
  },
  wind: {
    theme: 'wind',
    draw: () => [
      P('M9 18 H30 C35 18 35 11 30 11 C26 11 25 14 26 15', 'none', '#7cf4b8', 3.0),
      P('M7 25 H36 C41 25 41 32 36 32 C32 32 31 29 32 28', 'none', '#b4ffe0', 3.0),
      P('M12 32 H26', 'none', '#56d896', 2.8),
    ],
  },
  energy: {
    theme: 'energy',
    draw: () => [
      C(24, 24, 13, 'rgba(214,120,255,0.34)', '#e094ff', 2.0),
      star4(24, 24, 13, 4.5, '#f2ccff', INK, 1.6),
      C(24, 24, 4.2, WHITE, 'none'),
    ],
  },
  layer_air: {
    theme: 'ice',
    draw: () => [
      P('M6 27 Q16 14 24 22 Q32 14 42 27 Q31 24 24 31 Q17 24 6 27 Z', '#9ee8ff', INK, 2.0),
    ],
  },
  layer_ground: {
    theme: 'physical',
    draw: () => [
      R(8, 29, 32, 8, '#a88456', INK, 2, 1.9),
      P('M15 29 L19 15 H29 L33 29', '#d8b478', INK, 1.8),
    ],
  },
  crate_ordinary: {
    theme: 'rare',
    draw: () => [
      R(9, 14, 30, 24, '#2a6c9e', INK, 4, 2.1),
      R(9, 14, 30, 9, '#4494cc', INK, 3, 1.9),
      R(20, 19, 8, 9, '#f8d262', INK, 2, 1.6),
    ],
  },
  crate_radiant: {
    theme: 'legendary',
    draw: () => [
      R(8, 13, 32, 26, '#c85e16', INK, 4.5, 2.1),
      R(8, 13, 32, 10, '#f8b434', INK, 3.5, 1.9),
      G('24,18 29,24 24,31 19,24', '#6cf4ff', INK, 1.6),
      star4(37, 11, 4.5, 1.5, '#fff6b0', 'none'),
    ],
  },
  patrol_car: {
    theme: 'emerald',
    draw: () => [
      R(9, 19, 30, 14, '#448a62', INK, 4, 2.0),
      R(15, 12, 18, 9, '#72c294', INK, 3, 1.8),
      C(16, 34, 4.6, '#1c262c', '#d8e6ee', 1.6),
      C(32, 34, 4.6, '#1c262c', '#d8e6ee', 1.6),
      R(21, 9, 6, 3, '#ff5442', INK, 1, 1.2),
    ],
  },

  // =========================================================================
  // 18 REGULAR ZOMBIES + MINI_RUSHER
  // =========================================================================
  walker: {
    theme: 'zombie',
    draw: () => zombieBust({skin: '#7bc272', shade: '#4c8646'}),
  },
  hyena: {
    theme: 'zombie',
    draw: () => [
      G('12,18 10,8 20,14', '#9c724c', INK, 1.8),
      G('36,18 38,8 28,14', '#9c724c', INK, 1.8),
      ...zombieBust({skin: '#b88656', shade: '#7c5432', eye: '#ff5242', r: 11, cy: 27}),
    ],
  },
  heavy: {
    theme: 'zombie',
    draw: () => zombieBust({
      skin: '#648e66', shade: '#3c5e3e', r: 14.5, cy: 26,
      extras: [R(12, 10, 24, 5, '#4c5c66', INK, 2, 1.6)],
    }),
  },
  twohead: {
    theme: 'zombie',
    draw: () => [
      C(17, 25, 9.5, '#78b86a', INK, 1.9),
      C(31, 25, 9.5, '#86c674', INK, 1.9),
      C(15, 23, 2.2, '#ffe868', INK, 1.2),
      C(29, 23, 2.2, '#ffe868', INK, 1.2),
      C(34, 23, 2.2, '#ffe868', INK, 1.2),
      R(13, 29, 8, 3, '#2b1218', INK, 1, 1.1),
      R(27, 29, 8, 3, '#2b1218', INK, 1, 1.1),
    ],
  },
  crow: {
    theme: 'ice',
    draw: () => [
      P('M6 22 Q15 11 24 20 Q33 11 42 22 Q34 26 24 24 Q14 26 6 22 Z', '#2e3844', INK, 2.0),
      C(24, 23, 7, '#465464', INK, 1.8),
      G('24,26 28,33 20,33', '#f2b844', INK, 1.6),
      C(21.5, 21.5, 1.8, '#ff4c42', 'none'),
      C(26.5, 21.5, 1.8, '#ff4c42', 'none'),
    ],
  },
  wasp: {
    theme: 'electric',
    draw: () => [
      E(14, 17, 8, 4, 'rgba(200,248,255,0.6)', INK, 1.4, 'rotate(-28 14 17)'),
      E(34, 17, 8, 4, 'rgba(200,248,255,0.6)', INK, 1.4, 'rotate(28 34 17)'),
      E(24, 27, 9, 12, '#ffd83a', INK, 2.0),
      R(16, 23, 16, 3.2, '#1c1e22', 'none', 0.5),
      R(17, 29, 14, 3.2, '#1c1e22', 'none', 0.5),
      G('21,38 27,38 24,44', '#72f054', INK, 1.4),
    ],
  },
  basketball: {
    theme: 'fire',
    draw: () => [
      ...zombieBust({skin: '#76b86c', shade: '#487e42', r: 10.5, cy: 22}),
      C(34, 34, 7.5, '#f07424', INK, 1.8),
      L(27, 34, 41, 34, INK, 1.3),
      L(34, 27, 34, 41, INK, 1.3),
    ],
  },
  tennis: {
    theme: 'emerald',
    draw: () => [
      ...zombieBust({skin: '#78be72', shade: '#4b8248', r: 10.5, cy: 23}),
      C(34, 33, 6.5, '#c8f042', INK, 1.8),
      P('M30 29 Q34 33 30 37', 'none', WHITE, 1.5),
      P('M38 29 Q34 33 38 37', 'none', WHITE, 1.5),
    ],
  },
  antenna: {
    theme: 'electric',
    draw: () => [
      L(24, 6, 24, 16, '#c8dce8', 2.4),
      C(24, 7, 3.2, '#ffe84a', INK, 1.4),
      ...zombieBust({skin: '#6ea884', shade: '#406c52', eye: '#72f0ff', r: 11, cy: 28}),
    ],
  },
  shield: {
    theme: 'steel',
    draw: () => [
      ...zombieBust({skin: '#70b068', shade: '#447640', r: 10, cy: 20}),
      R(12, 23, 24, 18, '#547086', INK, 3.5, 2.0),
      R(16, 26, 16, 5, '#6cf0ff', INK, 1.5, 1.4),
    ],
  },
  armored: {
    theme: 'steel',
    draw: () => [
      R(11, 10, 26, 28, '#688296', INK, 7, 2.1),
      R(16, 18, 16, 6, '#ff6a42', INK, 2, 1.5),
      R(15, 28, 18, 5, '#b6cad8', INK, 1.5, 1.4),
      star4(36, 12, 4.0, 1.4, '#88f4ff', 'none'),
    ],
  },
  bandage: {
    theme: 'emerald',
    draw: () => zombieBust({
      skin: '#e6dec8', shade: '#b8ae92', eye: '#52e884', r: 12, cy: 26,
      extras: [
        L(13, 21, 35, 24, '#9e9478', 1.6),
        R(21.5, 9, 5, 9, '#ef4444', INK, 1, 1.2),
        R(19.5, 11, 9, 5, '#ef4444', INK, 1, 1.2),
      ],
    }),
  },
  flame: {
    theme: 'fire',
    draw: () => [
      P('M12 22 C13 11 20 7 24 12 C28 6 35 11 36 22 Z', '#ff641e', INK, 1.8),
      ...zombieBust({skin: '#c44a2a', shade: '#7c2414', eye: '#ffe852', r: 11, cy: 28}),
    ],
  },
  lizard: {
    theme: 'electric',
    draw: () => [
      G('10,20 18,12 30,12 38,20 32,36 16,36', '#4aa88c', INK, 2.0),
      C(18, 22, 2.8, '#ffe84a', INK, 1.3),
      C(30, 22, 2.8, '#ffe84a', INK, 1.3),
      G('26,7 20,16 25,16 22,23 29,14 24,14', '#ffe84a', INK, 1.2),
    ],
  },
  frostbeast: {
    theme: 'ice',
    draw: () => [
      G('10,33 13,15 24,8 35,15 38,33 30,39 18,39', '#6ed4f4', INK, 2.1),
      G('16,16 24,11 32,16 28,28 20,28', '#c8f6ff', INK, 1.4),
      C(19, 25, 2.4, '#143046', 'none'),
      C(29, 25, 2.4, '#143046', 'none'),
    ],
  },
  berserker: {
    theme: 'crimson',
    draw: () => [
      ...zombieBust({skin: '#b85c58', shade: '#7a3230', eye: '#ff3838', r: 11, cy: 22}),
      R(8, 31, 32, 7, '#d8e4ec', INK, 2, 1.8),
      R(8, 31, 10, 7, '#e84438', INK, 2, 1.6),
    ],
  },
  splitter: {
    theme: 'energy',
    draw: () => [
      C(16, 22, 8.5, '#9c68d8', INK, 1.9),
      C(32, 26, 8.5, '#b67cf0', INK, 1.9),
      C(22, 34, 6.5, '#7ee874', INK, 1.7),
      C(15, 21, 2.0, '#fff278', 'none'),
      C(32, 25, 2.0, '#fff278', 'none'),
    ],
  },
  burrower: {
    theme: 'physical',
    draw: () => [
      E(24, 36, 16, 5, '#684c32', INK, 1.8),
      P('M14 35 C14 16 18 10 24 10 C30 10 34 16 34 35 Z', '#9e7850', INK, 2.0),
      C(24, 21, 5.5, '#3a1414', INK, 1.6),
      star4(24, 21, 4.2, 1.6, '#f6e8c8', 'none'),
    ],
  },
  mini_rusher: {
    theme: 'zombie',
    draw: () => zombieBust({skin: '#9ce068', shade: '#609c38', eye: '#ff5242', r: 8.5, cy: 27}),
  },

  // =========================================================================
  // 11 ICONIC BOSSES
  // =========================================================================
  boss_corpse_ball: {
    theme: 'boss',
    draw: () => [
      C(24, 25, 15.5, '#7c8e64', INK, 2.2),
      C(17, 20, 5.2, '#96aa78', INK, 1.5),
      C(31, 21, 5.2, '#869a6a', INK, 1.5),
      C(24, 30, 5.8, '#6c7e54', INK, 1.5),
      C(17, 19, 2.0, '#ff4838', 'none'),
      C(31, 20, 2.0, '#ff4838', 'none'),
      C(24, 29, 2.2, '#ffe852', 'none'),
    ],
  },
  boss_glutton: {
    theme: 'boss',
    draw: () => [
      C(24, 25, 15, '#925e6c', INK, 2.2),
      C(18, 17, 2.6, '#ffe852', INK, 1.3),
      C(30, 17, 2.6, '#ffe852', INK, 1.3),
      P('M12 26 Q24 41 36 26 Z', '#380a14', INK, 1.9),
      G('15,27 18,32 21,27 24,33 27,27 30,32 33,27', '#f8f0dc', 'none'),
    ],
  },
  boss_abyssal: {
    theme: 'ice',
    draw: () => [
      P('M10 38 Q12 28 18 30 M38 38 Q36 28 30 30 M16 40 Q24 32 32 40', 'none', '#28a0b8', 3.4),
      C(24, 21, 13, '#1d6e8c', INK, 2.2),
      C(18, 19, 3.2, '#74ffdc', INK, 1.4),
      C(30, 19, 3.2, '#74ffdc', INK, 1.4),
      R(18, 26, 12, 4, '#0c2432', INK, 1.5, 1.3),
    ],
  },
  boss_troll: {
    theme: 'emerald',
    draw: () => [
      ...zombieBust({
        skin: '#4ea064', shade: '#2a663c', eye: '#ff5242', r: 13.5, cy: 26,
        extras: [
          G('14,32 11,24 18,31', '#f6f0d8', INK, 1.4),
          G('34,32 37,24 30,31', '#f6f0d8', INK, 1.4),
        ],
      }),
    ],
  },
  boss_harvester: {
    theme: 'steel',
    draw: () => [
      R(11, 10, 26, 16, '#5c7282', INK, 4, 2.1),
      R(16, 15, 16, 5, '#ff4838', INK, 2, 1.5),
      G('12,26 36,26 24,42', '#d2dee8', INK, 2.1),
      L(16, 30, 32, 30, INK, 1.6),
      L(19, 35, 29, 35, INK, 1.6),
    ],
  },
  boss_elem_breaker: {
    theme: 'energy',
    draw: () => [
      G('24,6 40,18 34,39 14,39 8,18', '#3c2454', INK, 2.2),
      G('24,12 34,20 30,34 18,34 14,20', '#b86cff', INK, 1.6),
      C(24, 24, 5.2, '#ffffff', INK, 1.6),
      L(13, 13, 35, 35, '#ff4858', 2.6),
    ],
  },
  boss_flame_overlord: {
    theme: 'fire',
    draw: () => [
      G('12,18 10,6 19,14 24,5 29,14 38,6 36,18', '#ffae28', INK, 1.9),
      C(24, 27, 13.5, '#b82814', INK, 2.2),
      G('16,24 22,26 18,29', '#fff068', 'none'),
      G('32,24 26,26 30,29', '#fff068', 'none'),
      R(17, 32, 14, 4.5, '#ffdc52', INK, 1.5, 1.4),
    ],
  },
  boss_storm_vanguard: {
    theme: 'electric',
    draw: () => [
      P('M8 14 L20 22 L12 36 L24 30 L36 36 L28 22 L40 14 L24 17 Z', '#3e6cb8', INK, 2.0),
      C(24, 24, 7.5, '#ffe84a', INK, 1.9),
      C(24, 24, 3.0, WHITE, 'none'),
    ],
  },
  boss_warden: {
    theme: 'steel',
    draw: () => [
      R(9, 10, 30, 30, '#445868', INK, 5, 2.2),
      R(14, 15, 20, 20, '#6a8498', INK, 3, 1.8),
      R(17, 20, 14, 5, '#68e8ff', INK, 2, 1.5),
      R(17, 28, 14, 4, '#f0c048', INK, 1, 1.3),
    ],
  },
  boss_chaos_maker: {
    theme: 'supreme',
    draw: () => [
      C(24, 24, 16, '#2e1042', '#ff5478', 2.2),
      G('24,6 28,15 38,11 33,21 42,26 32,30 35,40 24,34 13,40 16,30 6,26 15,21 10,11 20,15', '#a636e8', INK, 1.8),
      C(24, 24, 6.2, '#ffdc4a', INK, 1.7),
      C(24, 24, 2.6, '#ff2644', 'none'),
    ],
  },
  boss_wasp_queen: {
    theme: 'boss',
    draw: () => [
      E(12, 16, 9, 4.5, 'rgba(255,220,240,0.65)', INK, 1.5, 'rotate(-30 12 16)'),
      E(36, 16, 9, 4.5, 'rgba(255,220,240,0.65)', INK, 1.5, 'rotate(30 36 16)'),
      G('18,12 21,6 24,11 27,6 30,12', '#f8d262', INK, 1.5),
      E(24, 27, 10.5, 13, '#ff4c58', INK, 2.0),
      R(15, 23, 18, 3.5, '#1c1018', 'none', 0.5),
      R(16, 29, 16, 3.5, '#1c1018', 'none', 0.5),
      G('20,39 28,39 24,45', '#ffe852', INK, 1.5),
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
    draw: () => [
      G(`24,${inset} ${48 - inset},24 24,${48 - inset} ${inset},24`, '#f6cc52', INK, 2.0),
      C(24, 24, 3 + (n % 3), WHITE, INK, 1.3),
    ],
  };
}

function serializeParts(parts) {
  return parts.map(([tag, attrs, children]) => {
    const keys = Object.keys(attrs || {}).sort();
    const attrStr = keys.map((k) => `${k}=${attrs[k]}`).join(',');
    const childStr = Array.isArray(children) ? `[${serializeParts(children)}]` : '';
    return `${tag}(${attrStr})${childStr}`;
  }).join(';');
}

// Compile-time uniqueness check across every icon in MARKS
const seen = new Map();
for (const id of Object.keys(MARKS)) {
  const entry = MARKS[id];
  const parts = entry.draw();
  if (!parts.length) throw new Error(`Fencefall icon "${id}" is blank`);
  const sig = `${entry.theme}|${serializeParts(parts)}`;
  if (seen.has(sig)) throw new Error(`Fencefall icon "${id}" matches "${seen.get(sig)}"`);
  seen.set(sig, id);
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
  const parts = entry.draw();
  const safe = key.replace(/[^A-Za-z0-9_-]/g, '-');
  const gid = `ffbg-${++gradSeq}`;
  const px = Number.isFinite(size) ? size : 44;

  const svg = svgElement(doc, 'svg', {
    class: 'catalog-icon',
    viewBox: '0 0 48 48',
    width: String(px),
    height: String(px),
    style: `width:${px}px;height:${px}px;min-width:${px}px;min-height:${px}px;flex:0 0 ${px}px;display:block`,
    'data-icon': key,
    'data-testid': `catalog-icon-${safe}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  const grad = svgElement(doc, 'radialGradient', {id: gid, cx: '36%', cy: '26%', r: '78%'});
  grad.appendChild(svgElement(doc, 'stop', {offset: '0%', 'stop-color': theme.top}));
  grad.appendChild(svgElement(doc, 'stop', {offset: '58%', 'stop-color': theme.mid}));
  grad.appendChild(svgElement(doc, 'stop', {offset: '100%', 'stop-color': theme.bot}));
  defs.appendChild(grad);
  svg.appendChild(defs);

  svg.appendChild(svgElement(doc, 'rect', {x: '1', y: '1', width: '46', height: '46', rx: '11', fill: '#0a1016'}));
  svg.appendChild(svgElement(doc, 'rect', {
    x: '2.2', y: '2.2', width: '43.6', height: '43.6', rx: '9.8',
    fill: `url(#${gid})`, stroke: theme.border, 'stroke-width': '1.8',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M4.5 13 C4.5 7 7.5 4.5 13 4.5 H35 C40.5 4.5 43.5 7 43.5 13 V17 Q24 23 4.5 17 Z',
    fill: 'rgba(255, 255, 255, 0.13)',
  }));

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

const DIORAMA_BIOMES = [
  {skyTop: '#241a32', skyMid: '#4c2620', skyBot: '#8c4420', moon: '#ffd978', beam: 'rgba(255, 218, 128, 0.14)', road: '#272c38', accent: '#ff9d2e'},
  {skyTop: '#0f2027', skyMid: '#183c34', skyBot: '#296045', moon: '#9bf6b8', beam: 'rgba(110, 240, 165, 0.14)', road: '#1e2c2b', accent: '#4ade80'},
  {skyTop: '#0f1c32', skyMid: '#17385c', skyBot: '#295b82', moon: '#c4f0ff', beam: 'rgba(116, 224, 255, 0.16)', road: '#212d3d', accent: '#5cd8ff'},
  {skyTop: '#220e1c', skyMid: '#521826', skyBot: '#8f2824', moon: '#ff9678', beam: 'rgba(255, 118, 92, 0.16)', road: '#2a222b', accent: '#ff5c5c'},
  {skyTop: '#161433', skyMid: '#28225a', skyBot: '#3d2c7a', moon: '#d8b4ff', beam: 'rgba(196, 148, 255, 0.15)', road: '#22243a', accent: '#c084fc'},
];

export function stageDioramaSvg(doc, chapterIdx = 0, hasBoss = false) {
  const idx = Math.abs(Math.floor(Number(chapterIdx) || 0)) % DIORAMA_BIOMES.length;
  const b = hasBoss ? DIORAMA_BIOMES[3] : DIORAMA_BIOMES[idx];
  const gid = `ffdio-${++gradSeq}`;
  const svg = svgElement(doc, 'svg', {
    class: 'm-stage-diorama-svg',
    viewBox: '0 0 360 128',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  const sky = svgElement(doc, 'linearGradient', {id: gid, x1: '0', y1: '0', x2: '0', y2: '1'});
  sky.appendChild(svgElement(doc, 'stop', {offset: '0%', 'stop-color': b.skyTop}));
  sky.appendChild(svgElement(doc, 'stop', {offset: '55%', 'stop-color': b.skyMid}));
  sky.appendChild(svgElement(doc, 'stop', {offset: '100%', 'stop-color': b.skyBot}));
  defs.appendChild(sky);
  svg.appendChild(defs);

  // Sky + Moon/Sun + Stars
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '360', height: '128', fill: `url(#${gid})`}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '296', cy: '34', r: '18', fill: b.moon, opacity: '0.88'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '296', cy: '34', r: '28', fill: b.moon, opacity: '0.16'}));
  for (const [sx, sy] of [[32, 18], [84, 14], [148, 22], [218, 12], [254, 24], [336, 16]]) {
    svg.appendChild(svgElement(doc, 'circle', {cx: String(sx), cy: String(sy), r: '1.2', fill: '#fff', opacity: '0.6'}));
  }

  // Ruined skyline silhouette
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M0 86 L0 56 L18 56 L22 44 L36 44 L36 62 L58 62 L62 36 L82 40 L82 64 L106 64 L110 48 L128 48 L132 68 L166 68 L174 42 L196 42 L200 62 L236 62 L242 32 L262 36 L264 60 L292 60 L300 46 L326 46 L332 64 L360 64 L360 86 Z',
    fill: '#0e1522',
    opacity: '0.72',
  }));

  // Searchlight beams sweeping from the defense wall
  svg.appendChild(svgElement(doc, 'polygon', {points: '76,104 12,18 68,18', fill: b.beam}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '284,104 298,18 352,18', fill: b.beam}));

  // Wasteland perspective highway
  svg.appendChild(svgElement(doc, 'polygon', {points: '0,84 360,84 360,128 0,128', fill: '#141d2b'}));
  svg.appendChild(svgElement(doc, 'polygon', {points: '126,82 234,82 308,128 52,128', fill: b.road, stroke: '#090e16', 'stroke-width': '1.5'}));
  svg.appendChild(svgElement(doc, 'path', {d: 'M180 86 L180 95 M180 100 L180 112', stroke: b.accent, 'stroke-width': '2.5', 'stroke-linecap': 'round', opacity: '0.7'}));

  // Approaching Zombie Horde Silhouettes (or Giant Boss Silhouette!)
  const zombies = hasBoss
    ? [[118, 72, 0.85], [242, 72, 0.85], [142, 76, 0.95], [218, 76, 0.95]]
    : [[134, 70, 0.82], [166, 66, 0.92], [196, 68, 0.9], [228, 72, 0.84], [180, 74, 1.05]];
  for (const [zx, zy, sc] of zombies) {
    const r = 4.6 * sc;
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx), cy: String(zy), r: String(r), fill: '#0b121c', stroke: b.accent, 'stroke-width': '0.9'}));
    svg.appendChild(svgElement(doc, 'path', {
      d: `M${zx - 5 * sc} ${zy + 12 * sc} L${zx - 3.5 * sc} ${zy + 4 * sc} L${zx + 3.5 * sc} ${zy + 4 * sc} L${zx + 5 * sc} ${zy + 12 * sc} Z`,
      fill: '#0b121c',
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx - 1.5 * sc), cy: String(zy), r: '1', fill: '#7ef98a'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(zx + 1.5 * sc), cy: String(zy), r: '1', fill: '#7ef98a'}));
  }
  if (hasBoss) {
    // Menacing Horned Boss Silhouette at center horizon
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M162 84 L166 56 L157 44 L168 48 L174 38 L180 45 L186 38 L192 48 L203 44 L194 56 L198 84 Z',
      fill: '#14080e',
      stroke: '#ff5258',
      'stroke-width': '1.6',
    }));
    svg.appendChild(svgElement(doc, 'circle', {cx: '175', cy: '56', r: '2.1', fill: '#ffef5c'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: '185', cy: '56', r: '2.1', fill: '#ffef5c'}));
  }

  // Foreground Steel Defense Bastion Wall + Hazard Stripes
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '104', width: '360', height: '24', fill: '#223147', stroke: '#080d14', 'stroke-width': '2'}));
  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '104', width: '360', height: '5', fill: '#456082'}));
  for (let hx = 10; hx < 350; hx += 28) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${hx},128 ${hx + 10},118 ${hx + 18},118 ${hx + 8},128`,
      fill: '#f5b025',
      opacity: '0.85',
    }));
  }
  // Bastion pylons with warm beacons
  for (const px of [44, 132, 228, 316]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(px - 6), y: '98', width: '12', height: '24', rx: '2', fill: '#314561', stroke: '#080d14', 'stroke-width': '1.5'}));
    svg.appendChild(svgElement(doc, 'circle', {cx: String(px), cy: '104', r: '2.4', fill: b.accent}));
  }
  return svg;
}

export function bastionWallSvg(doc, level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const tier = lv >= 60 ? 3 : lv >= 25 ? 2 : lv >= 10 ? 1 : 0;
  const accent = tier >= 3 ? '#ffbe3b' : tier === 2 ? '#5cd8ff' : tier === 1 ? '#4ade80' : '#94a3b8';
  const gid = `ffwall-${++gradSeq}`;
  const svg = svgElement(doc, 'svg', {
    class: 'm-bastion-wall-svg',
    viewBox: '0 0 340 86',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = svgElement(doc, 'defs');
  const bg = svgElement(doc, 'linearGradient', {id: gid, x1: '0', y1: '0', x2: '0', y2: '1'});
  bg.appendChild(svgElement(doc, 'stop', {offset: '0%', 'stop-color': '#122033'}));
  bg.appendChild(svgElement(doc, 'stop', {offset: '100%', 'stop-color': '#0b121e'}));
  defs.appendChild(bg);
  svg.appendChild(defs);

  svg.appendChild(svgElement(doc, 'rect', {x: '0', y: '0', width: '340', height: '86', fill: `url(#${gid})`}));
  // Energy Shield Dome (tier >= 2)
  if (tier >= 2) {
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M24 44 Q170 -6 316 44',
      fill: 'none',
      stroke: accent,
      'stroke-width': '2.4',
      'stroke-dasharray': tier >= 3 ? 'none' : '8 5',
      opacity: '0.78',
    }));
  }
  // Armored Citadel Wall Body
  svg.appendChild(svgElement(doc, 'rect', {x: '14', y: '34', width: '312', height: '42', rx: '5', fill: '#24354d', stroke: '#070c14', 'stroke-width': '2'}));
  svg.appendChild(svgElement(doc, 'rect', {x: '16', y: '36', width: '308', height: '8', fill: '#3d5678'}));
  // Central Armored Gate / Energy Core
  svg.appendChild(svgElement(doc, 'rect', {x: '132', y: '24', width: '76', height: '52', rx: '6', fill: '#2f4664', stroke: accent, 'stroke-width': '2'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '50', r: '13', fill: '#0c1828', stroke: accent, 'stroke-width': '2.2'}));
  svg.appendChild(svgElement(doc, 'circle', {cx: '170', cy: '50', r: '6', fill: accent, opacity: '0.9'}));
  // Twin Bastion Towers
  for (const tx of [38, 272]) {
    svg.appendChild(svgElement(doc, 'rect', {x: String(tx), y: '20', width: '30', height: '56', rx: '4', fill: '#2a3e59', stroke: '#070c14', 'stroke-width': '2'}));
    svg.appendChild(svgElement(doc, 'rect', {x: String(tx + 6), y: '28', width: '18', height: '7', rx: '2', fill: accent, opacity: '0.9'}));
  }
  // Hazard stripe base
  for (let x = 22; x < 314; x += 26) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: `${x},76 ${x + 9},67 ${x + 17},67 ${x + 8},76`,
      fill: '#f5b025',
      opacity: '0.85',
    }));
  }
  return svg;
}

export function settlementCrestSvg(doc, isWin = true) {
  const svg = svgElement(doc, 'svg', {
    class: `m-result-crest${isWin ? ' is-win' : ' is-defeat'}`,
    viewBox: '0 0 180 68',
    width: '180',
    height: '68',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const wingFill = isWin ? '#f5b025' : '#4a607a';
  const wingShade = isWin ? '#c4710e' : '#2b3b50';
  const shieldFill = isWin ? '#ffd95e' : '#7f242a';
  const coreFill = isWin ? '#fff7d6' : '#fca5a5';

  // Left & Right Tactical Wings
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M62 24 L18 14 L28 28 L12 34 L34 42 L26 50 L66 44 Z',
    fill: wingFill,
    stroke: '#070c14',
    'stroke-width': '2.2',
    'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M62 32 L26 28 L38 38 L66 40 Z',
    fill: wingShade,
    opacity: '0.55',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M118 24 L162 14 L152 28 L168 34 L146 42 L154 50 L114 44 Z',
    fill: wingFill,
    stroke: '#070c14',
    'stroke-width': '2.2',
    'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M118 32 L154 28 L142 38 L114 40 Z',
    fill: wingShade,
    opacity: '0.55',
  }));

  // Center Armored Shield Crest
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M90 6 L116 15 L112 44 L90 61 L68 44 L64 15 Z',
    fill: shieldFill,
    stroke: '#070c14',
    'stroke-width': '2.6',
    'stroke-linejoin': 'round',
  }));
  svg.appendChild(svgElement(doc, 'path', {
    d: 'M90 12 L109 19 L106 41 L90 54 L74 41 L71 19 Z',
    fill: isWin ? '#d97706' : '#45141a',
  }));
  // Center Star (Victory) or Tactical Chevron (Retreat/Defeat)
  if (isWin) {
    svg.appendChild(svgElement(doc, 'polygon', {
      points: '90,19 94.5,28.5 105,30 97.5,37 99.2,47.5 90,42.5 80.8,47.5 82.5,37 75,30 85.5,28.5',
      fill: coreFill,
      stroke: '#070c14',
      'stroke-width': '1.6',
      'stroke-linejoin': 'round',
    }));
  } else {
    svg.appendChild(svgElement(doc, 'path', {
      d: 'M79 29 L90 21 L101 29 L101 37 L90 29 L79 37 Z M79 40 L90 32 L101 40 L101 47 L90 39 L79 47 Z',
      fill: coreFill,
      stroke: '#070c14',
      'stroke-width': '1.4',
      'stroke-linejoin': 'round',
    }));
  }
  return svg;
}
