/**
 * Fencefall — v2 Photorealistic Pseudo-3D (2.5D) Elevated-Rampart Environment
 * GTA 6 Vice-Noir × Cyberpunk 2077 Night City Edition (360×640 logical space).
 *
 * Architectural Layers:
 *   1. `drawWorld(ctx, state, opts)` — Distant & street-level backdrop below the Hero:
 *      - Multi-stop twilight/neon sky, painterly domain-warped fBm backlit clouds
 *        (`getCloudCanvas`), diagonal crepuscular light shafts, celestial features
 *      - 3-depth-tier Cyberpunk/Vice-City mega-arcology skyline (atmospheric far ziggurats
 *        -> mid-ground 3D-extruded spire towers with glass reflection bands & clustered
 *        office windows -> near-horizon elevated monorail viaduct & specular holo-ads)
 *      - Sweeping sky searchlights, optical aviation beacons & 3-lane bokeh aerial traffic
 *      - Perspective wet-asphalt boulevard baked at 2× Retina with 3-depth-band mip-foreshortened
 *        `getAsphaltTexture` grain, oil slicks, weathered chipped lane paint, storm drainage
 *        grates, concrete rubble, 3-layer wet-lit road cracks, and irregular organic rain
 *        puddles with physically rippled `drawWetStreak` neon & muzzle-flash reflections
 *      - Detailed 3D flanking street canyon across all 20 biomes (textured concrete facades,
 *        recessed glass bays, rooftop HVAC/antennas, fire escapes, projecting neon blade-signs
 *        casting colored light pools onto wet sidewalks/gutters, overhanging truss streetlamps
 *        with rain-catching volumetric cones, feathered palms, & cyber-sedan wrecks with
 *        headlights and live hazard blinkers)
 *   2. `drawRampartForeground(ctx, state, opts)` — Compressed elevated foreground drawn AFTER enemies,
 *      BEFORE the Hero & rampart defenders (2× Retina cached PBR concrete & gunmetal base):
 *      - Street-level reinforced barricade, glowing plasma/electric perimeter fence & fire-moat trench grate
 *      - Compressed brutalist `getConcreteTexture` fortress drop wall (`sy = 528..548`) with 6
 *        downward-tapering perspective armored buttress pillars, maintenance ladders, overhang AO
 *        shadow, machicolation corbels, and angled volumetric wall searchlights
 *      - Glowing hexagonal Aegis Wall Immunity barrier & stack badge
 *      - Clean beveled concrete/titanium parapet (`sy = 546..564`) with central firing embrasure,
 *        weathered hazard chevrons, dynamic battle-damage cracks & muzzle-flash bounce (Wall HP bar
 *        relocated cleanly below Hero's feet at `y = 626`)
 *      - Brushed-titanium command deck (`sy = 564..640`) with wet weapon-glow sheen, flanking defense
 *        hardpoint bays (`y = 600`), Commander Firing Pad (`cy = 600`, `deckHeroY = 604`), and
 *        foreground flanking rampart wing-bastions with guardrails, sandbags/ammo cases & strobes
 *
 * Simulation state is strictly read-only. Safe minimal-ctx & mock-ctx fallbacks preserved.
 */
import { ARENA, clamp } from '../shared.js';
import {
  CAMERA_3D,
  projectPoint,
  projectSpan,
  roadEdgesAtWorldY,
  roadEdgesAtScreenY,
  getBiomeLighting,
  lerpColor,
  rgba,
} from './camera3d.js';
import {
  fbm2D,
  getAsphaltTexture,
  getConcreteTexture,
  getMetalDeckTexture,
  getCloudCanvas,
  drawGlowSprite,
  drawWetStreak,
} from './textures.js';

const W = CAMERA_3D.width;                       // 360
const H = CAMERA_3D.height;                      // 640
const VANISH_X = CAMERA_3D.vanishX;              // 180
const HORIZON_Y = CAMERA_3D.horizonY;            // 96
const FIELD_TOP_Y = CAMERA_3D.fieldTopY;         // 102
const FENCE_BASE_Y = CAMERA_3D.fenceBaseY;       // 530
const PARAPET_TOP_Y = CAMERA_3D.parapetTopY;     // 546
const PARAPET_BOT_Y = CAMERA_3D.parapetBottomY;  // 564
const DECK_HERO_Y = CAMERA_3D.deckHeroY;         // 604

// =========================================================================
// DETERMINISTIC SEEDED PRNG (ZERO Math.random JITTER)
// =========================================================================
function makeRng(seed) {
  let s = (seed | 0) || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'wasteland');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// =========================================================================
// CHAPTER BIOME ARCHITECTURAL & ENVIRONMENTAL PROFILES
// =========================================================================
const BIOME_PROFILES = Object.freeze({
  wasteland: {
    skyline: 'vice_metro', flank: 'vice_canyon', roadStyle: 'highway',
    puddleDensity: 1.0, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['VICE-01', 'OUTPOST', 'FUEL'], moon: 'crescent',
    curbColor: '#4a5866', curbHi: '#94aab8', stripeColor: '#f4c056',
    accent: '#d89b52',
  },
  harbor: {
    skyline: 'harbor_cranes', flank: 'harbor_dock', roadStyle: 'dockyard',
    puddleDensity: 1.25, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['PIER-09', 'CARGO', 'PORT'], moon: 'crescent',
    curbColor: '#3a556a', curbHi: '#78b4d0', stripeColor: '#66dcff',
    accent: '#62b2d8',
  },
  tundra: {
    skyline: 'arctic_peaks', flank: 'ice_bunker', roadStyle: 'icy',
    puddleDensity: 0.9, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['CRYO-3', 'SECTOR'], moon: 'crescent',
    curbColor: '#5c84a2', curbHi: '#bceaff', stripeColor: '#8ae8ff',
    accent: '#8de2ff',
  },
  industrial: {
    skyline: 'refinery', flank: 'foundry', roadStyle: 'grated',
    puddleDensity: 0.9, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['SMELT', 'FORGE-4', 'WARN'], moon: 'haze',
    curbColor: '#584840', curbHi: '#a4826e', stripeColor: '#ff9d44',
    accent: '#e08b46',
  },
  canyon: {
    skyline: 'mesa_comms', flank: 'red_canyon', roadStyle: 'highway',
    puddleDensity: 0.78, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['RIFT-05', 'NEXUS'], moon: 'crescent',
    curbColor: '#6d4438', curbHi: '#b87a62', stripeColor: '#ff8a54',
    accent: '#ef6e48',
  },
  shadow_factory: {
    skyline: 'arcology', flank: 'cyber_monolith', roadStyle: 'conduit',
    puddleDensity: 1.15, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['CORP', 'BLK-06', 'SYNTH'], moon: 'none',
    curbColor: '#483c66', curbHi: '#927ec8', stripeColor: '#be84ff',
    accent: '#a87dff',
  },
  scorched: {
    skyline: 'ruined_city', flank: 'inferno_ruins', roadStyle: 'lava_cracks',
    puddleDensity: 0.55, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['DANGER', 'FALLOUT'], moon: 'blood',
    curbColor: '#5e2e24', curbHi: '#ba6040', stripeColor: '#ff6e36',
    accent: '#ff5d2e',
  },
  storm_tower: {
    skyline: 'tesla_spires', flank: 'night_city', roadStyle: 'mirror_wet',
    puddleDensity: 1.4, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['VOLT-8', 'CYBER', 'NEXUS'], moon: 'none',
    curbColor: '#3f506c', curbHi: '#88a8d2', stripeColor: '#ffe458',
    accent: '#ffe14f',
  },
  frost_citadel: {
    skyline: 'frost_fortress', flank: 'ice_crystals', roadStyle: 'icy',
    puddleDensity: 1.0, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['CITADEL', 'ZERO-K'], moon: 'crescent',
    curbColor: '#4e7ea2', curbHi: '#a8eaff', stripeColor: '#76e2ff',
    accent: '#63d8ff',
  },
  chaos_front: {
    skyline: 'void_obelisks', flank: 'rift_ruins', roadStyle: 'conduit',
    puddleDensity: 1.1, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['CHAOS', 'RIFT-X'], moon: 'rift',
    curbColor: '#5c3370', curbHi: '#c478ea', stripeColor: '#ff58e8',
    accent: '#e05cff',
  },
  polar_zone: {
    skyline: 'arctic_peaks', flank: 'ice_bunker', roadStyle: 'icy',
    puddleDensity: 1.05, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['POLAR', 'RADAR'], moon: 'aurora',
    curbColor: '#487692', curbHi: '#9ef0ff', stripeColor: '#66ffe0',
    accent: '#75e8ff',
  },
  magma_abyss: {
    skyline: 'volcanic_crags', flank: 'magma_chasm', roadStyle: 'lava_cracks',
    puddleDensity: 0.5, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['CORE-12'], moon: 'blood',
    curbColor: '#662b1c', curbHi: '#d86a38', stripeColor: '#ff7e32',
    accent: '#ff6e26',
  },
  mech_graveyard: {
    skyline: 'titan_hulls', flank: 'salvage_yard', roadStyle: 'grated',
    puddleDensity: 1.0, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['TITAN', 'SCRAP'], moon: 'crescent',
    curbColor: '#4e5b68', curbHi: '#9cb0be', stripeColor: '#98d8f0',
    accent: '#b9c8d6',
  },
  plague_city: {
    skyline: 'quarantine_metro', flank: 'quarantine_blocks', roadStyle: 'toxic_wet',
    puddleDensity: 1.25, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['BIO-14', 'LOCKDN', 'HAZARD'], moon: 'haze',
    curbColor: '#3a5842', curbHi: '#7eb880', stripeColor: '#86f258',
    accent: '#7ee058',
  },
  void_rift: {
    skyline: 'void_obelisks', flank: 'rift_ruins', roadStyle: 'conduit',
    puddleDensity: 1.2, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['VOID-15', 'OMEGA'], moon: 'rift',
    curbColor: '#503276', curbHi: '#b480f8', stripeColor: '#ce68ff',
    accent: '#c06bff',
  },
  dark_abbey: {
    skyline: 'gothic_spires', flank: 'gothic_arches', roadStyle: 'cobble_wet',
    puddleDensity: 1.15, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['ABBEY', 'NOCTIS'], moon: 'crescent',
    curbColor: '#543c5e', curbHi: '#ac80b8', stripeColor: '#ff76ae',
    accent: '#d8769c',
  },
  sky_cliff: {
    skyline: 'cloud_towers', flank: 'skybridge', roadStyle: 'aero_deck',
    puddleDensity: 0.95, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['SKY-17', 'STRATO'], moon: 'crescent',
    curbColor: '#5a7896', curbHi: '#b8e0fc', stripeColor: '#76e0ff',
    accent: '#72d4ff',
  },
  iron_throne: {
    skyline: 'citadel_deco', flank: 'gilded_colonnade', roadStyle: 'runic',
    puddleDensity: 0.95, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['THRONE', 'APEX-18'], moon: 'crescent',
    curbColor: '#5e564e', curbHi: '#d8b672', stripeColor: '#ffd060',
    accent: '#f2b857',
  },
  doomsday: {
    skyline: 'ruined_city', flank: 'magma_chasm', roadStyle: 'lava_cracks',
    puddleDensity: 0.6, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['ZERO-HR', 'ALERT'], moon: 'blood',
    curbColor: '#6c2420', curbHi: '#e45c4a', stripeColor: '#ff4e3c',
    accent: '#ff4838',
  },
  ruined_temple: {
    skyline: 'cyber_temple', flank: 'temple_pillars', roadStyle: 'runic',
    puddleDensity: 1.0, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['SANCTM', 'FINALE'], moon: 'aurora',
    curbColor: '#6d5642', curbHi: '#efcc7c', stripeColor: '#ffd65c',
    accent: '#ffcf54',
  },
  convoy: {
    skyline: 'refinery', flank: 'harbor_dock', roadStyle: 'highway',
    puddleDensity: .75, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['GATE 21', 'CUSTOMS', 'HALT'], moon: 'haze',
    curbColor: '#536174', curbHi: '#aec4d8', stripeColor: '#ffbf34', accent: '#ffc960',
  },
  tide: {
    skyline: 'harbor_cranes', flank: 'harbor_dock', roadStyle: 'dockyard',
    puddleDensity: 1.58, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['TIDE', 'PIER-22', 'BUOY'], moon: 'crescent',
    curbColor: '#30586a', curbHi: '#83cde3', stripeColor: '#7affec', accent: '#67f4d5',
  },
  relay: {
    skyline: 'cloud_towers', flank: 'rift_ruins', roadStyle: 'conduit',
    puddleDensity: 1.1, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['GRID', 'RELAY 23'], moon: 'aurora',
    curbColor: '#4c4477', curbHi: '#b08ee4', stripeColor: '#74c6ff', accent: '#d78fff',
  },
  siege: {
    skyline: 'mesa_comms', flank: 'skybridge', roadStyle: 'aero_deck',
    puddleDensity: .79, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['BATTERY', 'CLIFF', 'B-24'], moon: 'haze',
    curbColor: '#475449', curbHi: '#a7c291', stripeColor: '#ffae62', accent: '#ffa36b',
  },
  molten: {
    skyline: 'refinery', flank: 'magma_chasm', roadStyle: 'lava_cracks',
    puddleDensity: .42, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['SALT', 'F-25'], moon: 'blood',
    curbColor: '#68362a', curbHi: '#ff8e51', stripeColor: '#ffd457', accent: '#ffd057',
  },
  eclipse: {
    skyline: 'void_obelisks', flank: 'temple_pillars', roadStyle: 'runic',
    puddleDensity: 1.18, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['LUNA', 'CORE 26'], moon: 'aurora',
    curbColor: '#524676', curbHi: '#cbcaef', stripeColor: '#a992ff', accent: '#dce5ff',
  },
  tether: {
    skyline: 'mesa_comms', flank: 'skybridge', roadStyle: 'highway',
    puddleDensity: .73, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['SPAN', 'LINE 27', 'WINCH'], moon: 'crescent',
    curbColor: '#564854', curbHi: '#e8be9e', stripeColor: '#ffb85d', accent: '#ff9954',
  },
  beacon: {
    skyline: 'harbor_cranes', flank: 'harbor_dock', roadStyle: 'dockyard',
    puddleDensity: 1.52, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['LIGHT', 'PIER 28'], moon: 'haze',
    curbColor: '#3c565e', curbHi: '#a7eddd', stripeColor: '#95ffed', accent: '#7defda',
  },
  rail: {
    skyline: 'refinery', flank: 'harbor_dock', roadStyle: 'highway',
    puddleDensity: .42, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['YARD', 'GATE 29', 'TRACK'], moon: 'blood',
    curbColor: '#665354', curbHi: '#efb495', stripeColor: '#ff9655', accent: '#ff825d',
  },
  citadel: {
    skyline: 'cloud_towers', flank: 'temple_pillars', roadStyle: 'conduit',
    puddleDensity: .88, palms: false, avTraffic: true, streetLamps: false,
    billboards: ['DAWN', 'CORE 30'], moon: 'aurora',
    curbColor: '#315367', curbHi: '#d5f6ff', stripeColor: '#ffe397', accent: '#ffe599',
  },
  rescue: {
    skyline:'harbor_cranes',flank:'skybridge',roadStyle:'dockyard',
    puddleDensity:1.25,palms:false,avTraffic:false,streetLamps:true,
    billboards:['WORKS','FERRY 31','AID'],moon:'haze',
    curbColor:'#344d50',curbHi:'#88bbbc',stripeColor:'#ffb65d',accent:'#89ffdd',
  },
  refraction: {
    skyline:'void_obelisks',flank:'temple_pillars',roadStyle:'runic',
    puddleDensity:1.16,palms:false,avTraffic:false,streetLamps:true,
    billboards:['ORE','PRISM 32','MINE'],moon:'aurora',
    curbColor:'#514575',curbHi:'#aab7ed',stripeColor:'#69eaff',accent:'#b48fff',
  },
  sluice: {
    skyline:'harbor_cranes',flank:'harbor_dock',roadStyle:'dockyard',
    puddleDensity:1.51,palms:false,avTraffic:false,streetLamps:true,
    billboards:['LOCK','WEST','EAST'],moon:'haze',
    curbColor:'#324254',curbHi:'#8cccca',stripeColor:'#539fbf',accent:'#5ae9ff',
  },
  airlift: {
    skyline:'cloud_towers',flank:'skybridge',roadStyle:'highway',
    puddleDensity:.72,palms:false,avTraffic:true,streetLamps:true,
    billboards:['TWR','34','DROP'],moon:'haze',
    curbColor:'#4b4752',curbHi:'#afb0d7',stripeColor:'#e8c365',accent:'#ffc446',
  },
  salvage: {
    skyline:'refinery',flank:'harbor_dock',roadStyle:'dockyard',
    puddleDensity:.59,palms:false,avTraffic:false,streetLamps:true,
    billboards:['IRON','CRANE','35'],moon:'blood',
    curbColor:'#665144',curbHi:'#e5bd87',stripeColor:'#efc764',accent:'#ffb05b',
  },
  fortress: {
    skyline:'cloud_towers',flank:'skybridge',roadStyle:'conduit',
    puddleDensity:1.12,palms:false,avTraffic:false,streetLamps:true,
    billboards:['36','END','RAIL'],moon:'blood',
    curbColor:'#513645',curbHi:'#f48771',stripeColor:'#ff9674',accent:'#ff835d',
  },
});

// Irregular wet-asphalt rainwater pooling zones aligned under streetlamps, neon signs & horizon glow
const ROAD_PUDDLES = Object.freeze([
  { wx: 62,  wy: 146, rx: 32, ry: 30, seed: 11, side: -1 },
  { wx: 298, wy: 184, rx: 34, ry: 32, seed: 23, side: 1 },
  { wx: 180, wy: 242, rx: 38, ry: 34, seed: 37, side: 0 },
  { wx: 54,  wy: 314, rx: 34, ry: 34, seed: 53, side: -1 },
  { wx: 304, wy: 346, rx: 36, ry: 36, seed: 71, side: 1 },
  { wx: 102, wy: 416, rx: 38, ry: 34, seed: 89, side: -1 },
  { wx: 266, wy: 444, rx: 38, ry: 32, seed: 107, side: 1 },
]);

const ROAD_CRACKS_WORLD = Object.freeze([
  [[74, 126], [92, 150], [86, 178], [104, 202]],
  [[272, 168], [254, 194], [264, 224], [246, 246]],
  [[116, 260], [134, 282], [124, 310], [144, 330]],
  [[282, 312], [264, 338], [274, 366]],
  [[88, 382], [108, 404], [100, 432], [118, 448]],
  [[228, 408], [244, 430], [234, 454]],
]);

const ROAD_SCORCHES_WORLD = Object.freeze([
  [112, 192, 26, 18], [248, 252, 30, 22], [156, 344, 28, 20], [264, 404, 26, 18],
]);

const STREET_LAMP_WYS = Object.freeze([76, 192, 316, 422]);

const ABANDONED_CARS = Object.freeze([
  { wy: 178, side: -1, seed: 19 },
  { wy: 264, side: 1,  seed: 41 },
  { wy: 360, side: -1, seed: 67 },
]);

const CANYON_TIERS = Object.freeze([
  { wyFar: -12, wyNear: 154, hFar: 64, hNear: 98,  seed: 101 },
  { wyFar: 162, wyNear: 292, hFar: 90, hNear: 132, seed: 202 },
  { wyFar: 300, wyNear: 402, hFar: 114, hNear: 156, seed: 303 },
  { wyFar: 410, wyNear: 484, hFar: 134, hNear: 178, seed: 404 },
]);

const STARS = Object.freeze([
  [18, 10, 1.15, false], [46, 21, 0.9, false], [74, 8, 1.35, true],
  [112, 18, 0.95, false], [148, 7, 1.1, false], [192, 15, 1.3, true],
  [226, 9, 1.0, false], [264, 22, 0.85, false], [304, 11, 1.2, false],
  [338, 17, 1.0, true], [34, 33, 0.8, false], [134, 30, 0.85, false],
  [244, 32, 0.9, false], [322, 31, 0.85, false], [166, 24, 0.85, false],
]);

const SKYLINE_HOLO_ADS = Object.freeze([
  { x: 44,  y: 34, w: 11, h: 32, side: -1, idx: 0 },
  { x: 84,  y: 46, w: 13, h: 24, side: -1, idx: 1 },
  { x: 263, y: 42, w: 12, h: 28, side: 1,  idx: 2 },
  { x: 305, y: 30, w: 11, h: 34, side: 1,  idx: 3 },
]);

// =========================================================================
// SAFE CONTEXT HELPERS & OFFSCREEN 2× HD CACHES (BACKDROP + RAMPART)
// =========================================================================
function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.createLinearGradient === 'function'
    && typeof ctx.createRadialGradient === 'function'
  );
}

function safeClip(ctx) {
  if (typeof ctx.clip === 'function') {
    ctx.clip();
    return true;
  }
  return false;
}

function drawEllipsePath(ctx, cx, cy, rx, ry, rot = 0, start = 0, end = Math.PI * 2) {
  const arx = Math.max(0.1, rx);
  const ary = Math.max(0.1, ry);
  if (typeof ctx.ellipse === 'function') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, arx, ary, rot, start, end);
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  if (rot && typeof ctx.rotate === 'function') ctx.rotate(rot);
  if (typeof ctx.scale === 'function') ctx.scale(arx, ary);
  ctx.beginPath();
  ctx.arc(0, 0, 1, start, end);
  ctx.restore();
}

function rRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawPerspectiveQuad(ctx, x1, y1, x2, y2, x3, y3, x4, y4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
}

/**
 * Safely fills a rectangular or currently-clipped region with a procedural PBR texture
 * (`getAsphaltTexture`, `getConcreteTexture`, `getMetalDeckTexture`), gracefully no-oping
 * on headless/mock contexts that lack `createPattern` / `drawImage`.
 */
function fillTextureTiled(
  ctx,
  tex,
  x,
  y,
  w,
  h,
  alpha = 0.36,
  scaleX = 1,
  scaleY = 1,
  composite = 'source-over',
  offX = 0,
  offY = 0
) {
  if (!tex || !ctx || !(w > 0) || !(h > 0) || !(alpha > 0.004)) return;
  const sx = Math.max(0.08, scaleX);
  const sy = Math.max(0.08, scaleY);

  ctx.save();
  if (composite && 'globalCompositeOperation' in ctx) {
    ctx.globalCompositeOperation = composite;
  }
  ctx.globalAlpha = (Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1) * clamp(alpha, 0, 1);

  if (typeof ctx.createPattern === 'function') {
    const pat = ctx.createPattern(tex, 'repeat');
    if (pat) {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      const didClip = safeClip(ctx);
      ctx.translate(x + offX, y + offY);
      if (typeof ctx.scale === 'function') ctx.scale(sx, sy);
      ctx.fillStyle = pat;
      if (didClip) {
        ctx.fillRect(-offX / sx - 2, -offY / sy - 2, w / sx + 4, h / sy + 4);
      } else {
        ctx.fillRect(0, 0, w / sx, h / sy);
      }
      ctx.restore();
      return;
    }
  }
  if (typeof ctx.drawImage === 'function') {
    const tw = Math.max(8, (tex.width || 128) * sx);
    const th = Math.max(8, (tex.height || 128) * sy);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    safeClip(ctx);
    const ox = ((offX % tw) + tw) % tw;
    const oy = ((offY % th) + th) % th;
    for (let ty = y - th + oy; ty < y + h + th; ty += th) {
      for (let tx = x - tw + ox; tx < x + w + tw; tx += tw) {
        ctx.drawImage(tex, tx, ty, tw, th);
      }
    }
  }
  ctx.restore();
}

const STATIC_CACHE = new Map();
const MAX_CACHE_ENTRIES = 3;
const RAMPART_CACHE = new Map();
const MAX_RAMPART_CACHE = 6;
const RAMPART_CACHE_TOP = FENCE_BASE_Y - 10; // 520 — covers compressed wall, buttresses & command deck
const CACHE_SCALE = 2; // 2× Retina crisp offscreen cache

function createOffscreenSurface(width, height) {
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(width, height);
      const octx = c.getContext('2d', { willReadFrequently: true });
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* fallback below */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const octx = c.getContext && c.getContext('2d', { willReadFrequently: true });
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* no offscreen canvas available in headless Node */ }
  return null;
}

// =========================================================================
// STATE & THEME RESOLUTION (BACKWARD-COMPATIBLE `getBiomeTheme`)
// =========================================================================
export function getBiomeTheme(biomeOrStage) {
  const lighting = getBiomeLighting(biomeOrStage || 1, false);
  const profile = BIOME_PROFILES[lighting.biome] || BIOME_PROFILES.wasteland;
  return {
    biome: lighting.biome,
    skyTop: lighting.skyTop,
    skyMid: lighting.skyMid,
    skyBot: lighting.skyHorizon,
    glow: rgba(lighting.neonPrimary, 0.28),
    mesa: lerpColor(lighting.ambientDark, lighting.skyMid, 0.35),
    mesaRim: rgba(lighting.rimColor, 0.42),
    horizon: profile.skyline,
    shoulderA: lerpColor(lighting.ambientDark, lighting.roadTint, 0.65),
    shoulderB: lighting.roadTint,
    roadA: lighting.roadTint,
    roadB: lerpColor(lighting.roadTint, lighting.fogColor, 0.28),
    curb: profile.curbColor,
    curbHi: profile.curbHi,
    stripe: rgba(profile.stripeColor, 0.32),
    accent: profile.accent,
    weather: lighting.weather,
    moonColor: lighting.keyLight,
    lighting,
    profile,
  };
}

function resolveBiomeProfile(lighting) {
  return BIOME_PROFILES[lighting?.biome] || BIOME_PROFILES.wasteland;
}

function fenceRatio(state) {
  const fence = state && state.fence;
  const max = fence && fence.maxHp;
  const hp = fence && fence.hp;
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(hp)) return 1;
  if (hp <= 0) return 0;
  if (hp >= max) return 1;
  return hp / max;
}

function hasLiveBoss(state) {
  if (!state) return false;
  if (state.director && state.director.hasBoss === true) return true;
  if (state.wave && state.wave.bossSpawned === true) {
    const enemies = state.enemies;
    if (!Array.isArray(enemies) || enemies.some((e) => e && !e.dead && (e.isBoss || String(e.kind || '').startsWith('boss')))) {
      return true;
    }
  }
  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e && !e.dead && (e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'))) return true;
    }
  }
  return false;
}

function wallImmunityCount(state) {
  const fromFence = state?.fence?.immunityHits;
  if (Number.isFinite(fromFence) && fromFence > 0) return Math.floor(fromFence);
  const legacy = state?.wallImmunity;
  if (Number.isFinite(legacy) && legacy > 0) return Math.floor(legacy);
  return 0;
}

function unlockedWallSkillSet(state) {
  const raw = state?.metaStats?.unlockedWallSkills || state?.metaStats?.wallSkills;
  if (Array.isArray(raw)) return new Set(raw);
  return new Set();
}

function heroUpgrades(state) {
  if (state?.upgrades && typeof state.upgrades === 'object') return state.upgrades;
  const slots = state?.slots;
  if (!Array.isArray(slots)) return {};
  for (const s of slots) {
    if (s?.unit && (s.unit.kind === 'hero' || s.unit.type === 'hero')) {
      return s.unit.upgrades || {};
    }
  }
  return {};
}

// =========================================================================
// STATIC LAYER 1: PAINTERLY fBm SKY, CREPUSCULAR GOD-RAYS & 3-TIER SKYLINE
// =========================================================================
function drawStaticSky(ctx, lighting, profile, hasBoss) {
  // 1. Multi-stop GTA 6 Vice-Noir × Cyberpunk twilight sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 14);
  skyGrad.addColorStop(0.00, lighting.skyTop);
  skyGrad.addColorStop(0.36, lerpColor(lighting.skyTop, lighting.skyMid, 0.72));
  skyGrad.addColorStop(0.72, lighting.skyMid);
  skyGrad.addColorStop(0.92, lighting.skyHorizon);
  skyGrad.addColorStop(1.00, lerpColor(lighting.skyHorizon, lighting.keyLight, 0.28));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, HORIZON_Y + 14);

  // 2. Dual Vice-City / Night City horizon light-pollution domes
  const leftDome = ctx.createRadialGradient(50, HORIZON_Y + 4, 6, 50, HORIZON_Y + 4, 155);
  leftDome.addColorStop(0, rgba(lighting.neonPrimary, hasBoss ? 0.24 : 0.30));
  leftDome.addColorStop(0.50, rgba(lighting.neonPrimary, 0.09));
  leftDome.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = leftDome;
  ctx.fillRect(0, 0, W, HORIZON_Y + 12);

  const rightDome = ctx.createRadialGradient(310, HORIZON_Y + 4, 6, 310, HORIZON_Y + 4, 158);
  rightDome.addColorStop(0, rgba(lighting.neonSecondary, hasBoss ? 0.34 : 0.30));
  rightDome.addColorStop(0.50, rgba(lighting.neonSecondary, 0.10));
  rightDome.addColorStop(1, rgba(lighting.neonSecondary, 0));
  ctx.fillStyle = rightDome;
  ctx.fillRect(0, 0, W, HORIZON_Y + 12);

  // Center horizon sunset / city glow bloom behind vanishing boulevard
  const centerGlow = ctx.createRadialGradient(VANISH_X, HORIZON_Y - 2, 4, VANISH_X, HORIZON_Y - 2, 168);
  centerGlow.addColorStop(0, rgba(lighting.keyLight, hasBoss ? 0.48 : 0.38));
  centerGlow.addColorStop(0.38, rgba(lighting.puddleSky, 0.19));
  centerGlow.addColorStop(0.75, rgba(lighting.skyHorizon, 0.06));
  centerGlow.addColorStop(1, rgba(lighting.skyHorizon, 0));
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, W, HORIZON_Y + 12);

  // 3. Celestial feature: Crescent Moon / Blood Moon / Gravitational Void Rift
  const mx = 284;
  const my = 27;
  if (profile.moon === 'rift') {
    drawGlowSprite(ctx, VANISH_X, 40, 62, lighting.neonPrimary, 0.48, 'screen');
    drawGlowSprite(ctx, VANISH_X, 40, 34, lighting.neonSecondary, 0.42, 'lighter');
    ctx.save();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.78);
    ctx.lineWidth = 1.9;
    drawEllipsePath(ctx, VANISH_X, 40, 36, 11.5, -0.18);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonSecondary, 0.62);
    ctx.lineWidth = 1.1;
    drawEllipsePath(ctx, VANISH_X, 40, 24, 7.2, -0.18);
    ctx.stroke();
    ctx.fillStyle = '#06020e';
    ctx.beginPath();
    ctx.arc(VANISH_X, 40, 7.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.55);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  } else if (profile.moon !== 'none') {
    const isBlood = hasBoss || profile.moon === 'blood';
    const moonGlowCol = isBlood ? '#ff4a3c' : lighting.keyLight;
    drawGlowSprite(ctx, mx, my, 46, moonGlowCol, isBlood ? 0.52 : 0.36, 'screen');

    ctx.save();
    ctx.fillStyle = isBlood ? '#ff6a56' : lerpColor(lighting.keyLight, '#fff9ec', 0.60);
    if (isBlood || profile.moon === 'haze') {
      ctx.beginPath();
      ctx.arc(mx, my, 10.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(lighting.skyTop, 0.28);
      ctx.beginPath();
      ctx.arc(mx - 3.2, my - 2.2, 3.8, 0, Math.PI * 2);
      ctx.arc(mx + 3.8, my + 2.8, 2.7, 0, Math.PI * 2);
      ctx.arc(mx - 1.0, my + 4.4, 2.0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(mx, my, 10.2, 0.32 * Math.PI, 1.68 * Math.PI, false);
      ctx.quadraticCurveTo(mx - 3.6, my, mx + Math.cos(0.32 * Math.PI) * 10.2, my + Math.sin(0.32 * Math.PI) * 10.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. PAINTERLY BACKLIT fBm VOLUMETRIC CLOUDS (`getCloudCanvas` — ZERO flat ellipses!)
  const cloudKey = `${lighting.biome}|${hasBoss ? 'boss' : 'std'}|v2`;
  const cloudCanvas = typeof ctx.drawImage === 'function'
    ? getCloudCanvas(cloudKey, W, HORIZON_Y + 12, lighting)
    : null;

  if (cloudCanvas) {
    ctx.save();
    // Upper volumetric cloud deck catching backlit sunset & neon underside glow
    ctx.globalAlpha = 0.94;
    ctx.drawImage(cloudCanvas, 0, 0, W, HORIZON_Y + 12);

    // Subtle secondary lower cloud strata shifted horizontally for deep atmospheric layering
    ctx.globalAlpha = 0.36;
    ctx.drawImage(cloudCanvas, -38, 16, W + 76, HORIZON_Y - 2);
    ctx.restore();
  } else {
    // Headless/mock-ctx smooth painterly haze band fallback (zero flat ellipses!)
    const hazeG = ctx.createLinearGradient(0, 18, 0, HORIZON_Y);
    hazeG.addColorStop(0, rgba(lighting.skyTop, 0));
    hazeG.addColorStop(0.42, rgba(lighting.skyMid, 0.34));
    hazeG.addColorStop(0.76, rgba(lighting.puddleSky, 0.22));
    hazeG.addColorStop(1, rgba(lighting.skyHorizon, 0));
    ctx.fillStyle = hazeG;
    ctx.fillRect(0, 18, W, HORIZON_Y - 18);
  }

  // 5. Diagonal Volumetric Crepuscular Sky God-Rays piercing through cloud deck!
  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
  const rayOriginX = profile.moon === 'rift' ? VANISH_X : 272;
  const rays = [
    { ox: rayOriginX - 42, bx: 58,  wTop: 18, wBot: 58, alpha: 0.085, col: lighting.keyLight },
    { ox: rayOriginX - 18, bx: 138, wTop: 22, wBot: 66, alpha: 0.105, col: lighting.puddleSky },
    { ox: rayOriginX + 8,  bx: 218, wTop: 20, wBot: 60, alpha: 0.095, col: lighting.keyLight },
    { ox: rayOriginX + 36, bx: 306, wTop: 16, wBot: 48, alpha: 0.075, col: lighting.neonSecondary },
  ];
  for (let i = 0; i < rays.length; i++) {
    const r = rays[i];
    const rg = ctx.createLinearGradient(r.ox, 4, r.bx, HORIZON_Y + 4);
    rg.addColorStop(0.0, rgba(r.col, 0));
    rg.addColorStop(0.28, rgba(r.col, r.alpha * (hasBoss ? 1.25 : 1)));
    rg.addColorStop(0.78, rgba(r.col, r.alpha * 0.45));
    rg.addColorStop(1.0, rgba(r.col, 0));
    ctx.fillStyle = rg;
    drawPerspectiveQuad(
      ctx,
      r.ox - r.wTop * 0.5, 4,
      r.ox + r.wTop * 0.5, 4,
      r.bx + r.wBot * 0.5, HORIZON_Y + 4,
      r.bx - r.wBot * 0.5, HORIZON_Y + 4
    );
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws an architectural 3D-extruded Cyberpunk / Vice-City skyscraper tower with
 * tapered setbacks, sky-reflective glass curtain bands, and clustered interior windows.
 */
function drawMegaTower(ctx, x, w, topY, baseY, lighting, rng, cfg) {
  const {
    frontFill,
    sideFill,
    rimCol,
    hasWindows = true,
    hasGlassBands = true,
    isFar = false,
  } = cfg;
  const h = Math.max(8, baseY - topY);
  const center = x + w * 0.5;
  const faceRight = center < VANISH_X; // side facing the center horizon glow
  const sideW = Math.max(2.5, Math.min(7, w * 0.24));
  const frontX = faceRight ? x : x + sideW;
  const frontW = Math.max(4, w - sideW);
  const sideX = faceRight ? x + frontW : x;

  // Main tower body with vertical atmospheric shading
  const bodyG = ctx.createLinearGradient(frontX, topY, frontX, baseY);
  bodyG.addColorStop(0, lerpColor(frontFill, lighting.skyHorizon, isFar ? 0.14 : 0.22));
  bodyG.addColorStop(0.65, frontFill);
  bodyG.addColorStop(1, lerpColor(frontFill, lighting.fogColor, isFar ? 0.52 : 0.30));
  ctx.fillStyle = bodyG;
  ctx.fillRect(frontX, topY, frontW, h);

  // Side 3D extruded bevel face catching subtle horizon light
  const sideG = ctx.createLinearGradient(sideX, topY, sideX, baseY);
  sideG.addColorStop(0, lerpColor(sideFill, rimCol, isFar ? 0.10 : 0.20));
  sideG.addColorStop(1, lerpColor(sideFill, lighting.fogColor, isFar ? 0.45 : 0.25));
  ctx.fillStyle = sideG;
  ctx.fillRect(sideX, topY + 1.2, sideW, h - 1.2);

  // Distinct tapered architectural crown silhouettes (6 archetypes, zero boxy boredom!)
  const arch = Math.floor(rng() * 6);
  ctx.fillStyle = frontFill;
  if (arch === 0 && w >= 14) {
    // Stepped Cyberpunk Arcology Pyramid Setback + Needle Spire
    const sw1 = w * 0.72;
    const sh1 = 7 + rng() * 9;
    const sw2 = w * 0.40;
    const sh2 = 5 + rng() * 7;
    ctx.fillRect(x + (w - sw1) * 0.5, topY - sh1, sw1, sh1);
    ctx.fillRect(x + (w - sw2) * 0.5, topY - sh1 - sh2, sw2, sh2);
    ctx.fillStyle = rgba(rimCol, isFar ? 0.35 : 0.62);
    ctx.fillRect(x + w * 0.5 - 0.5, topY - sh1 - sh2 - 11, 1.0, 11);
  } else if (arch === 1 && w >= 12) {
    // Slanted brutalist diagonal monolith crown with lit penthouse edge
    const slant = 7 + rng() * 8;
    ctx.beginPath();
    if (faceRight) {
      ctx.moveTo(x, topY - slant);
      ctx.lineTo(x + w, topY);
      ctx.lineTo(x, topY);
    } else {
      ctx.moveTo(x + w, topY - slant);
      ctx.lineTo(x, topY);
      ctx.lineTo(x + w, topY);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(rimCol, isFar ? 0.25 : 0.55);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(faceRight ? x : x + w, topY - slant);
    ctx.lineTo(faceRight ? x + w : x, topY);
    ctx.stroke();
  } else if (arch === 2 && w >= 14) {
    // Tapered Neo-Deco / Arasaka tapered spire trapezoid
    const crownH = 9 + rng() * 10;
    ctx.beginPath();
    ctx.moveTo(x + 1, topY);
    ctx.lineTo(x + w * 0.26, topY - crownH);
    ctx.lineTo(x + w * 0.74, topY - crownH);
    ctx.lineTo(x + w - 1, topY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba(lighting.neonPrimary, isFar ? 0.22 : 0.58);
    ctx.fillRect(x + w * 0.30, topY - crownH + 2, w * 0.40, 1.4);
    ctx.fillStyle = rgba(rimCol, 0.50);
    ctx.fillRect(x + w * 0.5 - 0.5, topY - crownH - 9, 1, 9);
  } else if (arch === 3 && w >= 13) {
    // Cantilevered rooftop helipad / telecom rack + twin antennas
    ctx.fillRect(x + 2, topY - 4, w - 4, 4);
    ctx.fillStyle = rgba(rimCol, isFar ? 0.25 : 0.52);
    ctx.fillRect(x + w * 0.28, topY - 13, 0.9, 9);
    ctx.fillRect(x + w * 0.72, topY - 9, 0.9, 5);
  } else if (arch === 4 && w >= 15) {
    // Twin shoulder towers with sky-bridge notch
    const sh = 7 + rng() * 6;
    ctx.fillRect(x, topY - sh, w * 0.32, sh);
    ctx.fillRect(x + w * 0.68, topY - sh, w * 0.32, sh);
    ctx.fillStyle = rgba(lighting.neonSecondary, isFar ? 0.20 : 0.48);
    ctx.fillRect(x + w * 0.32, topY - sh * 0.55, w * 0.36, 1.5);
  }

  // Glowing specular glass curtain-wall reflection bands (sky & horizon bounce)
  if (hasGlassBands && frontW >= 8) {
    const bandCount = isFar ? 1 : 2;
    for (let b = 0; b < bandCount; b++) {
      const by = topY + h * (0.18 + b * 0.34);
      const bh = Math.max(3, h * 0.13);
      if (by + bh > baseY - 6) continue;
      const gBand = ctx.createLinearGradient(frontX, by, frontX + frontW, by + bh);
      gBand.addColorStop(0, rgba(lighting.puddleSky, isFar ? 0.08 : 0.16));
      gBand.addColorStop(0.5, rgba(lighting.keyLight, isFar ? 0.05 : 0.14));
      gBand.addColorStop(1, rgba(lighting.neonPrimary, isFar ? 0.06 : 0.12));
      ctx.fillStyle = gBand;
      ctx.fillRect(frontX + 1, by, frontW - 2, bh);
    }
  }

  // Crisp architectural corner rim highlight facing horizon bloom
  const rimEdgeX = faceRight ? x + w - 1.1 : x;
  ctx.fillStyle = rgba(rimCol, isFar ? 0.16 : 0.36);
  ctx.fillRect(rimEdgeX, topY, 1.1, h);
  ctx.fillStyle = rgba(lighting.keyLight, isFar ? 0.12 : 0.26);
  ctx.fillRect(x, topY, w, 0.9);

  // Subtle vertical steel curtain mullions on mid-ground towers
  if (!isFar && frontW >= 12) {
    ctx.fillStyle = rgba('#04070d', 0.32);
    const step = Math.max(3.6, frontW / 4);
    for (let mx = frontX + step; mx < frontX + frontW - 2; mx += step) {
      ctx.fillRect(mx, topY + 2, 0.7, h - 4);
    }
  }

  if (!hasWindows) return;

  // Organic clustered interior office / penthouse window bays (NOT uniform yellow dashes!)
  const startY = topY + 4;
  const endY = baseY - 7;
  const cols = Math.max(2, Math.floor((frontW - 3) / 3.2));
  const cellW = (frontW - 3) / cols;
  const warmCol = '#ffdfa0';
  const coolCol = '#d8f2ff';
  const neonA = lighting.neonPrimary;
  const neonB = lighting.neonSecondary;

  // Occasional vertical corporate neon accent strip along tower spine
  if (!isFar && rng() < 0.42 && h > 34) {
    const stripCol = rng() < 0.5 ? neonA : neonB;
    const sx = faceRight ? frontX + frontW - 2.4 : frontX + 1.4;
    ctx.fillStyle = rgba(stripCol, 0.62);
    ctx.fillRect(sx, topY + 5, 1.1, h * 0.58);
  }

  let wy = startY;
  while (wy < endY) {
    const floorType = rng();
    if (floorType < 0.18) {
      // Illuminated corporate atrium / sky-lobby band with dark mullion breaks
      const col = rng() < 0.55 ? warmCol : rng() < 0.8 ? coolCol : neonA;
      ctx.fillStyle = rgba(col, isFar ? 0.18 : 0.38);
      ctx.fillRect(frontX + 1.5, wy, frontW - 3, 1.6);
      ctx.fillStyle = rgba('#05080f', 0.48);
      for (let c = 1; c < cols; c++) {
        ctx.fillRect(frontX + 1.5 + c * cellW, wy, 0.8, 1.6);
      }
      wy += 4.6;
      continue;
    }
    if (floorType < 0.58) {
      // Clustered contiguous lit apartment/office suite (2-3 adjacent windows lit together)
      const clusterStart = Math.floor(rng() * cols);
      const clusterLen = 1 + Math.floor(rng() * Math.min(3, cols - clusterStart));
      const cRoll = rng();
      const wCol = cRoll < 0.48 ? warmCol : cRoll < 0.72 ? coolCol : cRoll < 0.86 ? neonA : neonB;
      const wAlpha = (isFar ? 0.20 : 0.34) + rng() * (isFar ? 0.12 : 0.28);
      ctx.fillStyle = rgba(wCol, wAlpha);
      for (let c = clusterStart; c < clusterStart + clusterLen; c++) {
        ctx.fillRect(frontX + 1.5 + c * cellW, wy, Math.max(1.1, cellW - 1.1), 1.4);
      }
    }
    wy += 3.6 + (rng() < 0.35 ? 2.2 : 0);
  }
}

function drawStaticHorizonSkyline(ctx, lighting, profile, hasBoss) {
  const rng = makeRng(seedFromString(lighting.biome) + 909);
  const baseY = HORIZON_Y + 6;
  const farFill = lerpColor(lighting.skyMid, lighting.ambientDark, 0.52);
  const farSide = lerpColor(farFill, lighting.skyHorizon, 0.20);
  const midFill = lerpColor(lighting.ambientDark, lighting.skyMid, 0.26);
  const midSide = lerpColor(midFill, lighting.skyHorizon, 0.24);
  const nearFill = lerpColor(lighting.ambientDark, lighting.skyTop, 0.18);
  const rimColor = hasBoss ? '#ff6454' : lighting.rimColor;
  const kind = profile.skyline;
  const isNatural = kind === 'arctic_peaks' || kind === 'volcanic_crags' || kind === 'cyber_temple';

  ctx.save();

  // =========================================================================
  // TIER 1: FAR ATMOSPHERIC MEGA-ARCOLOGIES & FACETED BIOME MOUNTAINS
  // =========================================================================
  if (kind === 'arctic_peaks' || kind === 'volcanic_crags' || kind === 'mesa_comms') {
    const peaks = kind === 'mesa_comms'
      ? [[0, 74], [32, 58], [68, 58], [88, 82], [126, 66], [160, 66], [180, 86], [216, 56], [260, 56], [282, 80], [320, 64], [360, 74]]
      : [[0, 78], [30, 40], [64, 72], [104, 32], [148, 76], [192, 46], [238, 68], [286, 28], [328, 66], [360, 56]];
    // Base mountain silhouette
    const mGrad = ctx.createLinearGradient(0, 28, 0, baseY);
    mGrad.addColorStop(0, lerpColor(farFill, lighting.skyHorizon, 0.22));
    mGrad.addColorStop(1, lerpColor(farFill, lighting.fogColor, 0.45));
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (const [px, py] of peaks) ctx.lineTo(px, py);
    ctx.lineTo(W, baseY);
    ctx.closePath();
    ctx.fill();

    // Faceted 3D light vs shadow mountain faces
    for (let i = 1; i < peaks.length - 1; i += 2) {
      const [px, py] = peaks[i];
      const [nx, ny] = peaks[i + 1];
      const [lx, ly] = peaks[i - 1];
      // Lit flank facing horizon bloom
      ctx.fillStyle = rgba(rimColor, kind === 'volcanic_crags' ? 0.16 : 0.20);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (nx - px) * 0.42, baseY);
      ctx.lineTo(nx, ny);
      ctx.closePath();
      ctx.fill();
      // Deep shadowed leeward ridge
      ctx.fillStyle = rgba(lighting.ambientDark, 0.36);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (lx - px) * 0.38, baseY);
      ctx.lineTo(lx, ly);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = rgba(rimColor, 0.38);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let i = 0; i < peaks.length; i++) {
      if (i === 0) ctx.moveTo(peaks[i][0], peaks[i][1]);
      else ctx.lineTo(peaks[i][0], peaks[i][1]);
    }
    ctx.stroke();
  } else if (kind === 'cyber_temple') {
    // Monumental stepped Cyber-Pyramid Arcology with glowing sanctum spine
    const pyG = ctx.createLinearGradient(VANISH_X, 34, VANISH_X, baseY);
    pyG.addColorStop(0, lerpColor(farFill, lighting.keyLight, 0.20));
    pyG.addColorStop(1, farFill);
    ctx.fillStyle = pyG;
    ctx.beginPath();
    ctx.moveTo(86, baseY);
    ctx.lineTo(126, 54);
    ctx.lineTo(152, 54);
    ctx.lineTo(162, 34);
    ctx.lineTo(198, 34);
    ctx.lineTo(208, 54);
    ctx.lineTo(234, 54);
    ctx.lineTo(274, baseY);
    ctx.closePath();
    ctx.fill();
    // Shadowed left pyramid facet
    ctx.fillStyle = rgba(lighting.ambientDark, 0.34);
    ctx.beginPath();
    ctx.moveTo(86, baseY);
    ctx.lineTo(126, 54);
    ctx.lineTo(162, 34);
    ctx.lineTo(VANISH_X, 34);
    ctx.lineTo(VANISH_X, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.52);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // Sanctum energy beam ascending into sky
    drawGlowSprite(ctx, VANISH_X, 38, 28, lighting.neonPrimary, 0.42, 'lighter');
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.42);
    ctx.fillRect(178.5, 36, 3, baseY - 36);
  } else {
    // Colossal distant Blade-Runner / Arasaka Pyramid Arcologies & Megatowers
    const megaArcologies = [
      { cx: 52,  w: 66, topY: 28 },
      { cx: 142, w: 54, topY: 42 },
      { cx: 220, w: 58, topY: 38 },
      { cx: 312, w: 68, topY: 26 },
    ];
    for (let idx = 0; idx < megaArcologies.length; idx++) {
      const ma = megaArcologies[idx];
      const halfBot = ma.w * 0.5;
      const halfTop = ma.w * 0.24;
      const mh = baseY - ma.topY;
      const ag = ctx.createLinearGradient(ma.cx, ma.topY, ma.cx, baseY);
      ag.addColorStop(0, lerpColor(farFill, lighting.skyHorizon, 0.20));
      ag.addColorStop(0.65, farFill);
      ag.addColorStop(1, lerpColor(farFill, lighting.fogColor, 0.52));
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.moveTo(ma.cx - halfBot, baseY);
      ctx.lineTo(ma.cx - halfTop, ma.topY);
      ctx.lineTo(ma.cx + halfTop, ma.topY);
      ctx.lineTo(ma.cx + halfBot, baseY);
      ctx.closePath();
      ctx.fill();

      // Shadowed half-facet for 3D monumental depth
      ctx.fillStyle = rgba(lighting.ambientDark, 0.26);
      ctx.beginPath();
      if (ma.cx < VANISH_X) {
        ctx.moveTo(ma.cx - halfBot, baseY);
        ctx.lineTo(ma.cx - halfTop, ma.topY);
        ctx.lineTo(ma.cx, ma.topY);
        ctx.lineTo(ma.cx, baseY);
      } else {
        ctx.moveTo(ma.cx, baseY);
        ctx.lineTo(ma.cx, ma.topY);
        ctx.lineTo(ma.cx + halfTop, ma.topY);
        ctx.lineTo(ma.cx + halfBot, baseY);
      }
      ctx.closePath();
      ctx.fill();

      // Recessed horizontal mega-atrium light strips & structural buttress ribs
      for (let f = 0.20; f <= 0.72; f += 0.16) {
        const ly = ma.topY + mh * f;
        const hw = halfTop + (halfBot - halfTop) * f;
        ctx.fillStyle = rgba(idx % 2 === 0 ? lighting.keyLight : lighting.neonPrimary, 0.16);
        ctx.fillRect(ma.cx - hw * 0.72, ly, hw * 1.44, 1.2);
      }
      ctx.strokeStyle = rgba('#04070d', 0.34);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(ma.cx - halfTop * 0.45, ma.topY);
      ctx.lineTo(ma.cx - halfBot * 0.45, baseY);
      ctx.moveTo(ma.cx + halfTop * 0.45, ma.topY);
      ctx.lineTo(ma.cx + halfBot * 0.45, baseY);
      ctx.stroke();

      // Crown communications spire & lit edge facing center horizon
      ctx.fillStyle = rgba(rimColor, 0.32);
      ctx.fillRect(ma.cx - 0.5, ma.topY - 12, 1.0, 12);
      ctx.strokeStyle = rgba(rimColor, 0.24);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (ma.cx < VANISH_X) {
        ctx.moveTo(ma.cx + halfTop, ma.topY);
        ctx.lineTo(ma.cx + halfBot, baseY);
      } else {
        ctx.moveTo(ma.cx - halfTop, ma.topY);
        ctx.lineTo(ma.cx - halfBot, baseY);
      }
      ctx.stroke();
    }

    // Far atmospheric megacity skyline ridge
    for (let x = -4; x < W; ) {
      const bw = 16 + Math.floor(rng() * 20);
      const centerDip = Math.abs(x + bw * 0.5 - VANISH_X) < 58 ? 14 : 0;
      const bh = 28 + Math.floor(rng() * 44) - centerDip;
      const topY = baseY - Math.max(16, bh);
      drawMegaTower(ctx, x, bw - 1, topY, baseY, lighting, rng, {
        frontFill: farFill,
        sideFill: farSide,
        rimCol: rimColor,
        hasWindows: true,
        hasGlassBands: true,
        isFar: true,
      });
      x += bw - 1;
    }
  }

  // Atmospheric veil 1 separating Far Tier 1 from Mid Tier 2
  const mist1 = ctx.createLinearGradient(0, 36, 0, baseY);
  mist1.addColorStop(0, rgba(lighting.fogColor, 0));
  mist1.addColorStop(0.55, rgba(lighting.fogColor, 0.22));
  mist1.addColorStop(1, rgba(lighting.fogColor, 0.54));
  ctx.fillStyle = mist1;
  ctx.fillRect(0, 36, W, baseY - 36);

  // =========================================================================
  // TIER 2: MID-GROUND BIOME LANDMARKS & 3D TAPERED CYBERPUNK SPIRE TOWERS
  // =========================================================================
  if (kind === 'harbor_cranes') {
    ctx.fillStyle = nearFill;
    ctx.fillRect(0, HORIZON_Y - 12, W, baseY - (HORIZON_Y - 12));
    for (const [cx, dir] of [[40, 1], [114, 1], [246, -1], [316, -1]]) {
      // Steel lattice gantry legs
      ctx.fillStyle = nearFill;
      ctx.fillRect(cx - 4, 50, 3, baseY - 50);
      ctx.fillRect(cx + 2, 50, 3, baseY - 50);
      ctx.fillRect(cx - 12, 74, 24, 5);
      ctx.strokeStyle = rgba(lighting.rimColor, 0.24);
      ctx.lineWidth = 0.8;
      for (let ty = 54; ty < baseY - 8; ty += 9) {
        ctx.beginPath();
        ctx.moveTo(cx - 3, ty);
        ctx.lineTo(cx + 4, ty + 7);
        ctx.stroke();
      }
      // Boom arm & tension cables
      ctx.strokeStyle = nearFill;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(cx - 14 * dir, 56);
      ctx.lineTo(cx + 40 * dir, 44);
      ctx.stroke();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.45);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx, 44);
      ctx.lineTo(cx + 38 * dir, 44);
      ctx.moveTo(cx, 44);
      ctx.lineTo(cx - 12 * dir, 56);
      ctx.stroke();
      // Crane floodlight optical glow
      drawGlowSprite(ctx, cx + 22 * dir, 49, 10, lighting.keyLight, 0.50, 'lighter');
    }
  } else if (kind === 'refinery') {
    for (let x = 6; x < W - 12; x += 30) {
      const sw = 8 + (x % 5);
      const topY = 46 + ((x * 13) % 34);
      ctx.fillStyle = nearFill;
      ctx.fillRect(x, topY, sw, baseY - topY);
      // Catwalk truss cross-pipes
      ctx.fillStyle = rgba(lighting.ambientDark, 0.9);
      ctx.fillRect(x - 6, topY + 18, sw + 18, 2.2);
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.60);
      ctx.fillRect(x, topY + 4, sw, 1.8);
      if ((x / 30) % 2 === 0) {
        drawGlowSprite(ctx, x + sw * 0.5, topY - 4, 16, lighting.neonPrimary, 0.65, 'lighter');
        drawGlowSprite(ctx, x + sw * 0.5, topY - 3, 6, '#fff0b2', 0.80, 'lighter');
      }
    }
  } else if (kind === 'tesla_spires') {
    for (const [tx, th] of [[42, 74], [108, 56], [252, 58], [318, 76]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(tx - 8, baseY);
      ctx.lineTo(tx - 2.5, baseY - th);
      ctx.lineTo(tx + 2.5, baseY - th);
      ctx.lineTo(tx + 8, baseY);
      ctx.closePath();
      ctx.fill();
      // Glowing insulator coil rings
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.72);
      ctx.lineWidth = 1.4;
      for (let r = 0; r < 3; r++) {
        const ry = baseY - th + 6 + r * 7;
        const rw = 6 + r * 2.5;
        ctx.beginPath();
        ctx.moveTo(tx - rw, ry);
        ctx.lineTo(tx + rw, ry);
        ctx.stroke();
      }
      drawGlowSprite(ctx, tx, baseY - th - 2, 14, lighting.neonPrimary, 0.58, 'lighter');
    }
  } else if (kind === 'gothic_spires') {
    for (const [sx, sh] of [[24, 72], [66, 56], [108, 78], [252, 76], [294, 58], [336, 74]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(sx - 16, baseY);
      ctx.lineTo(sx - 9, baseY - sh * 0.55);
      ctx.lineTo(sx, baseY - sh);
      ctx.lineTo(sx + 9, baseY - sh * 0.55);
      ctx.lineTo(sx + 16, baseY);
      ctx.closePath();
      ctx.fill();
      // Glowing gothic rose window with soft optical bloom
      drawGlowSprite(ctx, sx, baseY - sh * 0.36, 9, lighting.neonPrimary, 0.45, 'lighter');
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.78);
      ctx.beginPath();
      ctx.arc(sx, baseY - sh * 0.36, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'void_obelisks') {
    for (const [ox, oh] of [[28, 74], [82, 58], [126, 46], [234, 48], [278, 62], [332, 76]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(ox - 10, baseY);
      ctx.lineTo(ox - 6, baseY - oh + 12);
      ctx.lineTo(ox, baseY - oh);
      ctx.lineTo(ox + 6, baseY - oh + 12);
      ctx.lineTo(ox + 10, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.52);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = rgba(lighting.neonSecondary, 0.75);
      ctx.fillRect(ox - 1, baseY - oh + 16, 2, oh - 24);
      // Orbiting fractured shard
      ctx.fillStyle = nearFill;
      ctx.fillRect(ox + (ox < VANISH_X ? 9 : -13), baseY - oh + 8, 4, 7);
    }
  } else if (kind === 'titan_hulls') {
    ctx.fillStyle = nearFill;
    for (const [mx, sc] of [[68, 1.0], [286, 1.1]]) {
      ctx.beginPath();
      ctx.moveTo(mx - 44 * sc, baseY);
      ctx.lineTo(mx - 28 * sc, baseY - 40 * sc);
      ctx.lineTo(mx - 6 * sc, baseY - 48 * sc);
      ctx.lineTo(mx + 20 * sc, baseY - 32 * sc);
      ctx.lineTo(mx + 42 * sc, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(rimColor, 0.30);
      ctx.lineWidth = 1;
      ctx.stroke();
      drawGlowSprite(ctx, mx - 12 * sc, baseY - 31 * sc, 10, lighting.neonPrimary, 0.55, 'lighter');
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.85);
      ctx.fillRect(mx - 16 * sc, baseY - 32 * sc, 7 * sc, 2.0);
      ctx.fillStyle = nearFill;
    }
  } else if (kind === 'ruined_city') {
    // Jagged ruined skyscraper husks with glowing interior fires
    for (const [rx, rw, rh] of [[18, 28, 68], [58, 24, 54], [92, 22, 42], [248, 24, 46], [282, 26, 60], [318, 30, 72]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(rx, baseY);
      ctx.lineTo(rx, baseY - rh);
      ctx.lineTo(rx + rw * 0.35, baseY - rh + 8);
      ctx.lineTo(rx + rw * 0.62, baseY - rh - 3);
      ctx.lineTo(rx + rw, baseY - rh + 12);
      ctx.lineTo(rx + rw, baseY);
      ctx.closePath();
      ctx.fill();
      drawGlowSprite(ctx, rx + rw * 0.45, baseY - rh * 0.45, 14, lighting.neonPrimary, 0.36, 'lighter');
    }
  }

  // Dense Mid-Ground 3D Skyscraper Clusters framing left & right of vanishing boulevard
  const blocks = [
    [0, 24, 30], [21, 21, 44], [39, 25, 26], [62, 19, 50], [78, 21, 58],
    [96, 17, 70], [248, 17, 68], [263, 21, 54], [282, 19, 46],
    [299, 25, 32], [322, 21, 42], [340, 22, 28],
  ];
  for (let i = 0; i < blocks.length; i++) {
    const [bx, bw, baseTop] = blocks[i];
    if (isNatural && (i === 4 || i === 5 || i === 6 || i === 7)) continue;
    const jitter = Math.floor((rng() - 0.5) * 14);
    const topY = clamp(baseTop + jitter + (isNatural ? 22 : 0), 18, baseY - 14);
    drawMegaTower(ctx, bx, bw, topY, baseY, lighting, rng, {
      frontFill: midFill,
      sideFill: midSide,
      rimCol: rimColor,
      hasWindows: !isNatural || i % 2 === 0,
      hasGlassBands: !isNatural,
      isFar: false,
    });
  }

  // Distant center megacity spires receding behind the vanishing road entrance
  for (let x = 116; x < 244; x += 13) {
    const distFromCenter = Math.abs(x + 6 - VANISH_X);
    const topY = (baseY - 40) + Math.floor(rng() * 18) - (distFromCenter > 26 ? 9 : 0);
    drawMegaTower(ctx, x, 11, topY, baseY, lighting, rng, {
      frontFill: lerpColor(midFill, lighting.fogColor, 0.38),
      sideFill: lerpColor(midSide, lighting.fogColor, 0.34),
      rimCol: rimColor,
      hasWindows: !isNatural,
      hasGlassBands: !isNatural,
      isFar: true,
    });
  }

  // Atmospheric veil 2 separating Mid Tier 2 from Near-Horizon Tier 3
  const mist2Top = HORIZON_Y - 26;
  const mist2 = ctx.createLinearGradient(0, mist2Top, 0, baseY + 4);
  mist2.addColorStop(0, rgba(lighting.fogColor, 0));
  mist2.addColorStop(1, rgba(lighting.fogColor, 0.36));
  ctx.fillStyle = mist2;
  ctx.fillRect(0, mist2Top, W, baseY + 4 - mist2Top);

  // =========================================================================
  // TIER 3: NEAR-HORIZON HOLO-ADS, INDUSTRIAL CRANES & MONORAIL OVERPASS
  // =========================================================================
  for (let i = 0; i < SKYLINE_HOLO_ADS.length; i++) {
    const sg = SKYLINE_HOLO_ADS[i];
    const col = i % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary;
    const cx = sg.x + sg.w * 0.5;
    const cy = sg.y + sg.h * 0.5;

    // Optical bloom halo behind holo-ad
    drawGlowSprite(ctx, cx, cy, 24, col, 0.38, 'screen');

    // Steel structural truss posts mounting billboard to roof
    ctx.fillStyle = '#0a0f18';
    ctx.fillRect(sg.x + 2, sg.y + sg.h, 1.5, 9);
    ctx.fillRect(sg.x + sg.w - 3.5, sg.y + sg.h, 1.5, 9);

    // Translucent holo-glass display backing
    const bg = ctx.createLinearGradient(sg.x, sg.y, sg.x + sg.w, sg.y + sg.h);
    bg.addColorStop(0, rgba(col, 0.36));
    bg.addColorStop(0.45, rgba(lighting.ambientDark, 0.88));
    bg.addColorStop(1, rgba(col, 0.24));
    ctx.fillStyle = bg;
    ctx.fillRect(sg.x, sg.y, sg.w, sg.h);

    // Glowing neon frame border
    ctx.strokeStyle = rgba(col, 0.92);
    ctx.lineWidth = 1.1;
    ctx.strokeRect(sg.x, sg.y, sg.w, sg.h);

    // Stylized glowing vertical cyber-glyph blocks
    ctx.fillStyle = rgba('#ffffff', 0.84);
    ctx.fillRect(sg.x + 2, sg.y + 3, sg.w - 4, 2.2);
    ctx.fillStyle = rgba(col, 0.88);
    for (let gy = sg.y + 7.5; gy < sg.y + sg.h - 3; gy += 4.2) {
      const gw = Math.max(2.5, sg.w - 3.5 - ((gy * 7 + i) % 3));
      ctx.fillRect(sg.x + 1.8, gy, gw, 1.6);
    }

    // Diagonal glass specular reflection streak across billboard pane!
    ctx.fillStyle = rgba('#ffffff', 0.20);
    drawPerspectiveQuad(
      ctx,
      sg.x + 1, sg.y + sg.h * 0.38,
      sg.x + sg.w - 1, sg.y + sg.h * 0.14,
      sg.x + sg.w - 1, sg.y + sg.h * 0.26,
      sg.x + 1, sg.y + sg.h * 0.50
    );
    ctx.fill();
  }

  // Near-Horizon Industrial Highway Overpass / Monorail Viaduct Gantry framing boulevard entrance
  const topEdge = roadEdgesAtScreenY(FIELD_TOP_Y);
  const gLeft = topEdge.left - 24;
  const gRight = topEdge.right + 24;
  const gW = gRight - gLeft;
  const gY = HORIZON_Y - 14;

  // Heavy steel viaduct beam + truss cross-bracing
  const bridgeG = ctx.createLinearGradient(0, gY, 0, gY + 6.5);
  bridgeG.addColorStop(0, lerpColor(nearFill, lighting.rimColor, 0.22));
  bridgeG.addColorStop(0.5, lerpColor(nearFill, lighting.fogColor, 0.22));
  bridgeG.addColorStop(1, '#070a10');
  ctx.fillStyle = bridgeG;
  ctx.fillRect(gLeft, gY, gW, 6.2);

  // Truss lattice struts along overpass underside
  ctx.strokeStyle = rgba('#070b12', 0.85);
  ctx.lineWidth = 0.9;
  for (let bx = gLeft + 4; bx < gRight - 6; bx += 9) {
    ctx.beginPath();
    ctx.moveTo(bx, gY + 1);
    ctx.lineTo(bx + 6, gY + 6);
    ctx.stroke();
  }

  // Concrete overpass support piers flanking the road entry
  for (const px of [topEdge.left - 11, topEdge.right + 5]) {
    ctx.fillStyle = lerpColor(nearFill, lighting.fogColor, 0.20);
    ctx.fillRect(px, gY + 2, 6, 20);
    ctx.fillStyle = rgba(rimColor, 0.28);
    ctx.fillRect(px < VANISH_X ? px + 5 : px, gY + 2, 1, 20);
  }

  // Subtle weathered architectural viaduct gantry struts & dimmed sodium-vapor underside lamps
  // (avoids bright horizontal two-color center bars that could read as a floating boss HP bar)
  ctx.fillStyle = '#090e16';
  ctx.fillRect(VANISH_X - 30, gY - 2.6, 60, 3.2);
  ctx.fillStyle = rgba(rimColor, 0.24);
  for (let rx = VANISH_X - 24; rx <= VANISH_X + 24; rx += 12) {
    ctx.fillRect(rx - 0.6, gY - 2.4, 1.2, 2.8);
  }

  for (const lx of [VANISH_X - 42, VANISH_X + 42]) {
    drawGlowSprite(ctx, lx, gY + 6.5, 9, lighting.keyLight, 0.34, 'lighter');
  }

  ctx.restore();
}

// =========================================================================
// STATIC LAYER 2: PIXEL-TEXTURED WET ASPHALT BOULEVARD & 3D STREET CANYON
// =========================================================================
function drawShadedRoadCrack(ctx, poly, lighting, profile, seed) {
  const rng = makeRng(seed);
  const isLava = profile.roadStyle === 'lava_cracks';

  // Fine 4-step micro-subdivision per segment -> genuine natural jagged asphalt fractures (zero straight zig-zags!)
  const pts = [];
  for (let i = 0; i < poly.length; i++) {
    const p = projectPoint(poly[i][0], poly[i][1]);
    if (i > 0) {
      const prev = projectPoint(poly[i - 1][0], poly[i - 1][1]);
      const subs = 4;
      for (let s = 1; s < subs; s++) {
        const f = s / subs;
        const sc = prev.scale + (p.scale - prev.scale) * f;
        const jx = (rng() - 0.5) * 4.2 * sc;
        const jy = (rng() - 0.5) * 2.2 * sc;
        pts.push({
          sx: prev.sx + (p.sx - prev.sx) * f + jx,
          sy: prev.sy + (p.sy - prev.sy) * f + jy,
          scale: sc,
          fog: prev.fog + (p.fog - prev.fog) * f,
        });
      }
    }
    pts.push(p);
  }
  if (pts.length < 2) return;

  const avgScale = pts[Math.floor(pts.length * 0.5)].scale;
  const fade = 1 - pts[0].fog * 0.72;

  const trace = (ox, oy) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].sx + ox, pts[0].sy + oy);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].sx + ox, pts[i].sy + oy);
    }
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // VOLCANIC MOLTEN FISSURES (Ch.7 Scorched, Ch.12 Magma Abyss, Ch.19 Doomsday)
  if (isLava) {
    // 1. Wide charred dark-obsidian scorch & cracked basalt fracture bed
    trace(0, 0.6);
    ctx.strokeStyle = rgba('#0b0303', 0.62 * fade);
    ctx.lineWidth = Math.max(5.5, 11.5 * avgScale);
    ctx.stroke();

    // Scattered charred dark basalt crust chunks flanking the split
    for (let i = 1; i < pts.length - 1; i++) {
      const pt = pts[i];
      const belly = Math.sin((i / (pts.length - 1)) * Math.PI);
      const off = (i % 2 === 0 ? 1 : -1) * (2.6 + rng() * 3.4) * pt.scale;
      const cw = (2.4 + rng() * 3.4) * pt.scale * (0.55 + 0.45 * belly);
      const ch = (1.6 + rng() * 2.2) * pt.scale;
      ctx.fillStyle = rgba('#120504', 0.78 * fade);
      ctx.fillRect(pt.sx + off - cw * 0.5, pt.sy - ch * 0.5, cw, ch);
      // Warm magma-lit inner rock bevel facing the molten split
      ctx.fillStyle = rgba('#b83812', 0.36 * fade * belly);
      ctx.fillRect(pt.sx + off * 0.55 - cw * 0.3, pt.sy - ch * 0.35, cw * 0.55, Math.max(0.7, ch * 0.45));
    }

    // 2. Soft warm volumetric magma bleed glow warming the charred asphalt crust
    for (let i = 1; i < pts.length - 1; i += 2) {
      const pt = pts[i];
      const belly = Math.sin((i / (pts.length - 1)) * Math.PI);
      drawGlowSprite(ctx, pt.sx, pt.sy, (14 + belly * 9) * pt.scale, '#ff4c12', (0.18 + 0.16 * belly) * fade, 'lighter');
    }

    // 3. Recessed dark volcanic basalt trench rim
    trace(0, 0);
    ctx.strokeStyle = rgba('#160504', 0.90 * fade);
    ctx.lineWidth = Math.max(3.2, 5.8 * avgScale);
    ctx.stroke();

    // 4. Tapered molten crimson -> incandescent orange -> intermittent gold-white core segments
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const f = (i + 0.5) / (pts.length - 1);
      const belly = Math.sin(f * Math.PI); // pinches naturally to hairline at both tips!
      const sc = (a.scale + b.scale) * 0.5;

      // Deep molten crimson-orange magma fill
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.strokeStyle = rgba('#e83c0c', (0.52 + 0.36 * belly) * fade);
      ctx.lineWidth = Math.max(0.9, (1.1 + 2.5 * belly) * sc);
      ctx.stroke();

      // Bright incandescent orange lava interior
      if (belly > 0.20) {
        ctx.strokeStyle = rgba('#ff8620', (0.48 + 0.42 * belly) * fade);
        ctx.lineWidth = Math.max(0.6, (0.5 + 1.45 * belly) * sc);
        ctx.stroke();
      }

      // Intermittent hot gold-white magma hotspot filaments (never a uniform cartoon line!)
      if (belly > 0.48 && (i % 3 !== 0)) {
        ctx.strokeStyle = rgba('#ffe884', (0.55 + 0.35 * belly) * fade);
        ctx.lineWidth = Math.max(0.45, 0.78 * belly * sc);
        ctx.stroke();
      }
    }

    // 5. Charred branching micro-fissures weeping dim red embers
    for (let i = 2; i < pts.length - 2; i += 3) {
      const pt = pts[i];
      const dir = (i % 6 === 2) ? 1 : -1;
      const mx = pt.sx + dir * (3.2 + rng() * 3.4) * pt.scale;
      const my = pt.sy + (1.2 + rng() * 2.4) * pt.scale;
      const bx = mx + dir * (2.6 + rng() * 3.2) * pt.scale;
      const by = my + (0.8 + rng() * 2.4) * pt.scale;
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy);
      ctx.lineTo(mx, my);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = rgba('#120403', 0.82 * fade);
      ctx.lineWidth = Math.max(1.5, 2.4 * pt.scale);
      ctx.stroke();
      ctx.strokeStyle = rgba('#d44414', 0.56 * fade);
      ctx.lineWidth = Math.max(0.55, 0.85 * pt.scale);
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  // STANDARD WET ASPHALT CRACKS (non-volcanic biomes)
  // 1. Subtle weathered fracture trough shadow
  trace(0, 0.35);
  ctx.strokeStyle = rgba('#04060a', 0.20 * fade);
  ctx.lineWidth = Math.max(1.2, 2.2 * avgScale);
  ctx.stroke();

  // 2. Delicate wet specular fracture edge catch
  trace(0.65 * avgScale, -0.5 * avgScale);
  ctx.strokeStyle = rgba(lerpColor('#d8f0ff', lighting.puddleSky, 0.45), 0.22 * fade);
  ctx.lineWidth = Math.max(0.5, 0.75 * avgScale);
  ctx.stroke();

  // 3. Crisp fine asphalt crevice core
  trace(0, 0);
  ctx.strokeStyle = rgba('#030508', 0.48 * fade);
  ctx.lineWidth = Math.max(0.6, 1.05 * avgScale);
  ctx.stroke();

  // 4. Short delicate branching hairline micro-fissures
  for (let i = 2; i < pts.length - 2; i += 3) {
    const pt = pts[i];
    const dir = (i % 6 === 2) ? 1 : -1;
    const mx = pt.sx + dir * (2.5 + rng() * 3.0) * pt.scale;
    const my = pt.sy + (1.0 + rng() * 2.2) * pt.scale;
    const bx = mx + dir * (2.2 + rng() * 3.2) * pt.scale;
    const by = my + (0.8 + rng() * 2.6) * pt.scale;
    ctx.beginPath();
    ctx.moveTo(pt.sx, pt.sy);
    ctx.lineTo(mx, my);
    ctx.lineTo(bx, by);
    ctx.strokeStyle = rgba('#030508', 0.38 * fade);
    ctx.lineWidth = Math.max(0.45, 0.65 * pt.scale);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pt.sx + 0.45, pt.sy - 0.35);
    ctx.lineTo(mx + 0.45, my - 0.35);
    ctx.lineTo(bx + 0.45, by - 0.35);
    ctx.strokeStyle = rgba(lighting.puddleSky, 0.16 * fade);
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawCurbDrainageGrate(ctx, wx, wy, side, lighting) {
  const p = projectPoint(wx, wy);
  const fade = 1 - p.fog * 0.65;
  const gw = 10.5 * p.scale;
  const gh = 6.2 * p.scale;
  const x = p.sx - (side < 0 ? 0 : gw);
  const y = p.sy - gh * 0.5;

  ctx.save();
  // Dark recessed storm drain trough
  ctx.fillStyle = rgba('#05080d', 0.82 * fade);
  ctx.fillRect(x, y, gw, gh);
  // Cast-iron perimeter frame + specular edge highlight
  ctx.strokeStyle = rgba(lerpColor('#4a5c6c', lighting.rimColor, 0.22), 0.56 * fade);
  ctx.lineWidth = Math.max(0.7, 1.0 * p.scale);
  ctx.strokeRect(x, y, gw, gh);
  // Parallel iron drainage bars
  ctx.fillStyle = rgba('#2c3844', 0.78 * fade);
  const bars = 4;
  for (let b = 1; b < bars; b++) {
    ctx.fillRect(x + (gw * b) / bars - 0.5, y + 0.6, Math.max(0.8, 1.1 * p.scale), gh - 1.2);
  }
  // Subtle wet runoff sheen draining into gutter grate
  ctx.fillStyle = rgba(lighting.puddleSky, 0.14 * fade);
  ctx.fillRect(x + (side < 0 ? gw : -gw * 0.6), y + gh * 0.2, gw * 0.6, gh * 0.6);
  ctx.restore();
}

function drawStaticBoulevard(ctx, lighting, profile, hasBoss) {
  const biomeSeed = seedFromString(lighting.biome);
  const rng = makeRng(biomeSeed + 404);
  const topEdge = roadEdgesAtScreenY(HORIZON_Y);
  const botEdge = roadEdgesAtScreenY(FENCE_BASE_Y + 12);
  const asphaltTex = getAsphaltTexture(biomeSeed + 7);
  const concreteTex = getConcreteTexture(biomeSeed + 13);

  // 1. Base flanking ground/abyss fill seamlessly fading in from horizon mist
  const flankGrad = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y + 12);
  if (profile.flank === 'magma_chasm') {
    flankGrad.addColorStop(0, rgba(lighting.skyHorizon, 0.25));
    flankGrad.addColorStop(0.10, '#6e1a0c');
    flankGrad.addColorStop(0.50, '#c83c10');
    flankGrad.addColorStop(1, '#f46618');
  } else if (profile.flank === 'harbor_dock') {
    flankGrad.addColorStop(0, rgba(lighting.fogColor, 0.2));
    flankGrad.addColorStop(0.12, '#071a29');
    flankGrad.addColorStop(0.55, '#0b2539');
    flankGrad.addColorStop(1, '#051420');
  } else if (profile.flank === 'skybridge') {
    flankGrad.addColorStop(0, rgba(lighting.skyHorizon, 0.15));
    flankGrad.addColorStop(0.14, lerpColor(lighting.skyHorizon, '#5ea8de', 0.22));
    flankGrad.addColorStop(0.58, lerpColor(lighting.skyMid, '#3876a8', 0.30));
    flankGrad.addColorStop(1, lighting.skyTop);
  } else {
    flankGrad.addColorStop(0, rgba(lighting.fogColor, 0.12));
    flankGrad.addColorStop(0.10, lerpColor(lighting.fogColor, lighting.ambientDark, 0.45));
    flankGrad.addColorStop(0.45, lerpColor(lighting.roadTint, lighting.ambientDark, 0.48));
    flankGrad.addColorStop(1, lighting.ambientDark);
  }
  ctx.fillStyle = flankGrad;
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y + 16 - HORIZON_Y);

  // Biome special full-flank ocean / magma / painterly fBm cloud abyss backdrops
  if (profile.flank === 'harbor_dock') {
    for (const [rx, col] of [
      [22, lighting.neonPrimary],
      [54, lighting.neonSecondary],
      [306, lighting.neonPrimary],
      [338, lighting.keyLight],
    ]) {
      drawWetStreak(ctx, rx, HORIZON_Y + 12, 22, FENCE_BASE_Y - HORIZON_Y - 26, col, 0.44, 0, true);
    }
  } else if (profile.flank === 'magma_chasm') {
    for (const side of [-1, 1]) {
      const lx = side < 0 ? 18 : W - 18;
      const mg = ctx.createLinearGradient(lx - 26, HORIZON_Y, lx + 26, FENCE_BASE_Y);
      mg.addColorStop(0, rgba('#ffdd58', 0.48));
      mg.addColorStop(0.45, rgba('#ff8624', 0.56));
      mg.addColorStop(1, rgba('#ffbe3c', 0.62));
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(side < 0 ? 0 : W, HORIZON_Y + 12);
      ctx.lineTo(side < 0 ? 80 : W - 80, HORIZON_Y + 12);
      ctx.lineTo(side < 0 ? 4 : W - 4, FENCE_BASE_Y - 40);
      ctx.lineTo(side < 0 ? 0 : W, FENCE_BASE_Y - 40);
      ctx.closePath();
      ctx.fill();
      // Cooling dark basalt crust plates floating in molten lava
      ctx.fillStyle = rgba('#1c0806', 0.68);
      for (let k = 0; k < 5; k++) {
        const cy = HORIZON_Y + 34 + k * 62;
        const cx = side < 0 ? 14 + (k % 2) * 14 : W - 14 - (k % 2) * 14;
        drawPerspectiveQuad(ctx, cx - 10, cy - 6, cx + 8, cy - 10, cx + 12, cy + 7, cx - 8, cy + 9);
        ctx.fill();
      }
      ctx.strokeStyle = rgba('#fff096', 0.68);
      ctx.lineWidth = 2.2;
      for (let v = 0; v < 3; v++) {
        ctx.beginPath();
        const sx0 = side < 0 ? 14 + v * 22 : W - 14 - v * 22;
        ctx.moveTo(sx0, HORIZON_Y + 18);
        ctx.quadraticCurveTo(sx0 - side * 12, 220 + v * 18, side < 0 ? 6 + v * 8 : W - 6 - v * 8, 360 + v * 16);
        ctx.stroke();
      }
    }
  } else if (profile.flank === 'skybridge') {
    // Painterly volumetric fBm stratosphere cloud banks drifting below the skybridge!
    const strataClouds = typeof ctx.drawImage === 'function'
      ? getCloudCanvas('skybridge_abyss', W, 160, lighting)
      : null;
    if (strataClouds) {
      ctx.save();
      ctx.globalAlpha = 0.64;
      ctx.drawImage(strataClouds, 0, HORIZON_Y + 14, W, 160);
      ctx.globalAlpha = 0.52;
      ctx.drawImage(strataClouds, -24, HORIZON_Y + 148, W + 48, 195);
      ctx.restore();
    }
  }

  // 2. Main Perspective Wet-Asphalt Boulevard Surface
  ctx.save();
  drawPerspectiveQuad(
    ctx,
    topEdge.left, topEdge.sy,
    topEdge.right, topEdge.sy,
    botEdge.right, botEdge.sy,
    botEdge.left, botEdge.sy
  );
  const roadGrad = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y + 12);
  roadGrad.addColorStop(0.00, lerpColor(lighting.fogColor, lighting.roadTint, 0.42));
  roadGrad.addColorStop(0.24, lerpColor(lighting.roadTint, lighting.fogColor, 0.14));
  roadGrad.addColorStop(0.74, lerpColor(lighting.roadTint, lighting.ambientDark, 0.34));
  roadGrad.addColorStop(1.00, lerpColor(lighting.roadTint, lighting.ambientDark, 0.58));
  ctx.fillStyle = roadGrad;
  ctx.fill();

  // Clip all asphalt grain, wear, cracks & markings strictly inside perspective road trapezoid
  safeClip(ctx);

  // 2a. TRUE PIXEL-TEXTURED WET ASPHALT (`getAsphaltTexture`) in 3 mip-foreshortened depth bands!
  if (asphaltTex) {
    // Far band (compressed vertically for perspective foreshortening)
    fillTextureTiled(ctx, asphaltTex, 0, HORIZON_Y, W, 108, 0.38, 0.46, 0.24, 'source-over', 12, 0);
    // Mid band
    fillTextureTiled(ctx, asphaltTex, 0, HORIZON_Y + 96, W, 136, 0.52, 0.72, 0.44, 'source-over', 34, 18);
    // Foreground near-wall band (crisp gritty mineral aggregate & wet micro-pitting!)
    fillTextureTiled(ctx, asphaltTex, 0, HORIZON_Y + 216, W, 170, 0.62, 1.00, 0.68, 'source-over', 0, 40);
    // Subtle micro-contrast mineral highlight pass so tarmac grain catches neon light
    fillTextureTiled(ctx, asphaltTex, 0, HORIZON_Y + 110, W, 270, 0.26, 0.88, 0.58, 'overlay', 18, 22);

    // Re-harmonize far tarmac smoothly into horizon aerial fog
    const roadFog = ctx.createLinearGradient(0, HORIZON_Y, 0, HORIZON_Y + 140);
    roadFog.addColorStop(0, rgba(lighting.fogColor, 0.68));
    roadFog.addColorStop(0.55, rgba(lighting.roadTint, 0.28));
    roadFog.addColorStop(1, rgba(lighting.roadTint, 0));
    ctx.fillStyle = roadFog;
    ctx.fillRect(0, HORIZON_Y, W, 140);
  } else {
    // Deterministic aggregate fallback when offscreen ImageData is absent
    for (let i = 0; i < 320; i++) {
      const wy = rng() * 512;
      const wx = 10 + rng() * 340;
      const p = projectPoint(wx, wy);
      const sz = (0.7 + rng() * 1.4) * p.scale;
      ctx.fillStyle = rng() < 0.44
        ? rgba(lighting.puddleSky, 0.06 * (1 - p.fog * 0.6))
        : rgba(lighting.ambientDark, 0.18 * (1 - p.fog * 0.5));
      ctx.fillRect(p.sx, p.sy, sz * 1.6, sz * 0.85);
    }
  }

  // 2b. Wet-asphalt specular center sheen & curb gutter neon bounce
  const sheenGrad = ctx.createLinearGradient(0, 0, W, 0);
  sheenGrad.addColorStop(0.00, rgba(lighting.neonPrimary, 0.16));
  sheenGrad.addColorStop(0.13, rgba(lighting.ambientDark, 0.42));
  sheenGrad.addColorStop(0.32, rgba(lighting.neonPrimary, 0.06));
  sheenGrad.addColorStop(0.50, rgba(lighting.puddleSky, 0.16));
  sheenGrad.addColorStop(0.68, rgba(lighting.neonSecondary, 0.07));
  sheenGrad.addColorStop(0.87, rgba(lighting.ambientDark, 0.42));
  sheenGrad.addColorStop(1.00, rgba(lighting.neonSecondary, 0.16));
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y + 12 - HORIZON_Y);

  // Subtle asphalt oil-slick stains & worn dark rubber patches
  for (const [owx, owy, orx, ory, tint] of [
    [136, 170, 28, 18, lighting.neonPrimary],
    [224, 294, 34, 20, lighting.neonSecondary],
    [118, 376, 32, 18, lighting.puddleSky],
    [252, 434, 30, 16, lighting.neonPrimary],
  ]) {
    const sp = projectSpan(owx, owy, orx, ory);
    const og = ctx.createRadialGradient(sp.sx, sp.sy, 1, sp.sx, sp.sy, Math.max(2, sp.rx));
    og.addColorStop(0, rgba('#04060a', 0.38 * (1 - sp.fog * 0.5)));
    og.addColorStop(0.62, rgba(tint, 0.08 * (1 - sp.fog * 0.6)));
    og.addColorStop(1, rgba('#04060a', 0));
    ctx.fillStyle = og;
    drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
    ctx.fill();
  }

  // Biome-specific road deck treatments
  if (profile.roadStyle === 'grated') {
    ctx.strokeStyle = rgba(lighting.ambientDark, 0.36);
    ctx.lineWidth = 1;
    for (let wy = 24; wy <= 500; wy += 28) {
      const e = roadEdgesAtWorldY(wy);
      ctx.beginPath();
      ctx.moveTo(e.left, e.sy);
      ctx.lineTo(e.right, e.sy);
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'cobble_wet') {
    ctx.strokeStyle = rgba(lighting.puddleSky, 0.09);
    ctx.lineWidth = 0.8;
    for (let wy = 32; wy <= 500; wy += 20) {
      const e = roadEdgesAtWorldY(wy);
      ctx.beginPath();
      ctx.moveTo(e.left, e.sy);
      ctx.lineTo(e.right, e.sy);
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'conduit' || profile.roadStyle === 'runic' || profile.roadStyle === 'aero_deck') {
    for (const wx of [44, 316]) {
      const pTop = projectPoint(wx, 0);
      const pBot = projectPoint(wx, 512);
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.30);
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(pTop.sx, pTop.sy);
      ctx.lineTo(pBot.sx, pBot.sy);
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.34);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'icy') {
    for (const [wx, wy, rx, ry] of [[126, 130, 56, 26], [234, 252, 62, 28], [156, 386, 68, 30]]) {
      const sp = projectSpan(wx, wy, rx, ry);
      const ig = ctx.createRadialGradient(sp.sx, sp.sy, 2, sp.sx, sp.sy, Math.max(4, sp.rx));
      ig.addColorStop(0, rgba('#ccf6ff', 0.18 * (1 - sp.fog * 0.5)));
      ig.addColorStop(0.6, rgba('#82dcff', 0.09 * (1 - sp.fog * 0.5)));
      ig.addColorStop(1, rgba('#82dcff', 0));
      ctx.fillStyle = ig;
      drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
      ctx.fill();
    }
  }

  // Worn dark rubber perspective tire ruts across all 4 lanes
  for (const twx of [68, 122, 238, 292]) {
    const p0 = projectPoint(twx, 6);
    const p1 = projectPoint(twx, 504);
    ctx.strokeStyle = rgba(lighting.ambientDark, 0.28);
    ctx.lineWidth = 7.2;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  // 2c. Weathered Perspective Shoulder Lines, Chipped Double Centerlines & Faded Crosswalk
  const stripeCol = hasBoss ? '#ff8864' : profile.stripeColor;
  for (const swx of [16, 344]) {
    const p0 = projectPoint(swx, 4);
    const p1 = projectPoint(swx, 508);
    ctx.strokeStyle = rgba(stripeCol, 0.34);
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  // Weathered mid-boulevard pedestrian crosswalk bars (wy = 228..248) with heavy tire wear!
  for (let cwx = 38; cwx <= 316; cwx += 28) {
    const worn = Math.abs(cwx - 122) < 18 || Math.abs(cwx - 238) < 18 ? 0.42 : 0.78;
    const a = projectPoint(cwx, 230);
    const b = projectPoint(cwx + 14, 230);
    const c = projectPoint(cwx + 14, 246);
    const d = projectPoint(cwx, 246);
    ctx.fillStyle = rgba('#d4e4f0', 0.16 * worn * (1 - a.fog * 0.55));
    drawPerspectiveQuad(ctx, a.sx, a.sy, b.sx, b.sy, c.sx, c.sy, d.sx, d.sy);
    ctx.fill();
  }

  // Double centerlines & lane dashes with realistic chipped asphalt wear gaps
  for (let wy = 16; wy < 462; wy += 48) {
    const wyEnd = Math.min(468, wy + 26);
    for (const ox of [-3.5, 3.5]) {
      const a = projectPoint(VANISH_X + ox, wy);
      const b = projectPoint(VANISH_X + ox, wyEnd);
      const wTop = 1.15 * a.scale;
      const wBot = 1.35 * b.scale;
      ctx.fillStyle = rgba(stripeCol, 0.38 * (1 - a.fog * 0.55));
      drawPerspectiveQuad(
        ctx,
        a.sx - wTop, a.sy, a.sx + wTop, a.sy,
        b.sx + wBot, b.sy, b.sx - wBot, b.sy
      );
      ctx.fill();
      // Subtle dark tarmac scuff chips breaking up uniform vector paint
      if (rng() < 0.7) {
        const mid = projectPoint(VANISH_X + ox, (wy + wyEnd) * 0.5 + (rng() - 0.5) * 6);
        ctx.fillStyle = rgba(lighting.roadTint, 0.58);
        ctx.fillRect(mid.sx - wBot * 1.1, mid.sy - 1.2, wBot * 2.2, 2.2 * mid.scale);
      }
    }
    for (const lwx of [94, 266]) {
      const a = projectPoint(lwx, wy + 8);
      const b = projectPoint(lwx, Math.min(472, wyEnd + 6));
      const wt = 0.85 * a.scale;
      const wb = 1.05 * b.scale;
      ctx.fillStyle = rgba('#d8e8f4', 0.19 * (1 - a.fog * 0.6));
      drawPerspectiveQuad(
        ctx,
        a.sx - wt, a.sy, a.sx + wt, a.sy,
        b.sx + wb, b.sy, b.sx - wb, b.sy
      );
      ctx.fill();
    }
  }

  // 2d. Storm Drainage Grates along gutters + Cast-Iron Manhole Cover + Concrete Rubble Debris
  for (const wy of [118, 258, 392]) {
    drawCurbDrainageGrate(ctx, 11, wy, -1, lighting);
    drawCurbDrainageGrate(ctx, 349, wy + 18, 1, lighting);
  }

  // Foreshortened cast-iron street manhole cover (wx = 204, wy = 342)
  {
    const mh = projectSpan(204, 342, 13, 13);
    ctx.fillStyle = rgba('#06090f', 0.72);
    drawEllipsePath(ctx, mh.sx, mh.sy + 0.8, mh.rx + 1.4, mh.ry + 1.0);
    ctx.fill();
    ctx.fillStyle = '#202a34';
    drawEllipsePath(ctx, mh.sx, mh.sy, mh.rx, mh.ry);
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.rimColor, 0.34);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.strokeStyle = rgba('#090e14', 0.65);
    ctx.lineWidth = 0.8;
    drawEllipsePath(ctx, mh.sx, mh.sy, mh.rx * 0.64, mh.ry * 0.64);
    ctx.stroke();
  }

  // Blast scorch marks
  for (const [sx, sy, rx, ry] of ROAD_SCORCHES_WORLD) {
    const sp = projectSpan(sx, sy, rx, ry);
    const sg = ctx.createRadialGradient(sp.sx, sp.sy, 1, sp.sx, sp.sy, Math.max(2, sp.rx));
    sg.addColorStop(0, rgba('#05070b', 0.46 * (1 - sp.fog * 0.5)));
    sg.addColorStop(0.65, rgba('#05070b', 0.16 * (1 - sp.fog * 0.5)));
    sg.addColorStop(1, rgba('#05070b', 0));
    ctx.fillStyle = sg;
    drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
    ctx.fill();
  }

  // 2e. Shaded 3-layer Road Cracks with dark crevice depth + bright wet edge highlights!
  for (let i = 0; i < ROAD_CRACKS_WORLD.length; i++) {
    drawShadedRoadCrack(ctx, ROAD_CRACKS_WORLD[i], lighting, profile, biomeSeed + 700 + i * 31);
  }

  // Small concrete rubble & curb debris chunks with directional shadows
  for (let i = 0; i < 22; i++) {
    const onLeft = i % 2 === 0;
    const wx = onLeft ? (10 + rng() * 34) : (316 + rng() * 34);
    const wy = 90 + rng() * 380;
    const p = projectPoint(wx, wy);
    const rw = (1.8 + rng() * 2.8) * p.scale;
    const rh = (1.1 + rng() * 1.6) * p.scale;
    const fade = 1 - p.fog * 0.65;
    ctx.fillStyle = rgba('#04060a', 0.65 * fade);
    ctx.fillRect(p.sx + 0.8, p.sy + 0.8, rw, rh);
    ctx.fillStyle = rgba(lerpColor(profile.curbColor, '#647686', 0.35), 0.72 * fade);
    ctx.fillRect(p.sx, p.sy, rw, rh);
    ctx.fillStyle = rgba(profile.curbHi, 0.34 * fade);
    ctx.fillRect(p.sx, p.sy, rw, Math.max(0.5, rh * 0.4));
  }

  // 2f. Weathered Kill-Zone Perspective Warning Line right ahead of the lower fence (wy = 472..496)
  const kTop = roadEdgesAtWorldY(472);
  const kBot = roadEdgesAtWorldY(496);
  ctx.fillStyle = rgba('#080c12', 0.40);
  drawPerspectiveQuad(ctx, kTop.left, kTop.sy, kTop.right, kTop.sy, kBot.right, kBot.sy, kBot.left, kBot.sy);
  ctx.fill();
  ctx.fillStyle = rgba(hasBoss ? '#ff5844' : '#f4c648', 0.22);
  for (let wx = 12; wx < 348; wx += 26) {
    const a = projectPoint(wx, 476);
    const b = projectPoint(wx + 12, 476);
    const c = projectPoint(wx + 7, 492);
    const d = projectPoint(wx - 5, 492);
    drawPerspectiveQuad(ctx, a.sx, a.sy, b.sx, b.sy, c.sx, c.sy, d.sx, d.sy);
    ctx.fill();
  }
  for (const twx of [68, 122, 238, 292]) {
    const p0 = projectPoint(twx, 470);
    const p1 = projectPoint(twx, 498);
    ctx.strokeStyle = rgba('#090d14', 0.48);
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  ctx.restore();

  // 3. Raised 3D Perspective Concrete Curbs & Textured Sidewalks (Left & Right)
  drawPerspectiveCurbs(ctx, lighting, profile, concreteTex);

  // 4. Flanking 3D Street Canyon Architecture (Left & Right, Back-to-Front)
  drawFlankingCanyon(ctx, lighting, profile, hasBoss, concreteTex);
}

function drawPerspectiveCurbs(ctx, lighting, profile, concreteTex) {
  const eTop = roadEdgesAtScreenY(HORIZON_Y);
  const eBot = roadEdgesAtScreenY(FENCE_BASE_Y + 8);
  const curbTopW = 5;
  const curbBotW = 14;
  const walkTopW = 15;
  const walkBotW = 42;

  for (const side of [-1, 1]) {
    const rTop = side < 0 ? eTop.left : eTop.right;
    const rBot = side < 0 ? eBot.left : eBot.right;

    // Raised Sidewalk Deck with concrete texture overlay
    ctx.save();
    drawPerspectiveQuad(
      ctx,
      rTop + side * curbTopW, eTop.sy,
      rTop + side * walkTopW, eTop.sy,
      rBot + side * walkBotW, eBot.sy,
      rBot + side * curbBotW, eBot.sy
    );
    ctx.fillStyle = lerpColor(profile.curbColor, lighting.ambientDark, 0.46);
    ctx.fill();
    if (concreteTex && safeClip(ctx)) {
      fillTextureTiled(ctx, concreteTex, 0, HORIZON_Y, W, FENCE_BASE_Y + 12 - HORIZON_Y, 0.30, 0.65, 0.48, 'overlay');
    }
    ctx.restore();

    // Curb Top Bevel Face
    ctx.fillStyle = profile.curbColor;
    drawPerspectiveQuad(
      ctx,
      rTop, eTop.sy,
      rTop + side * curbTopW, eTop.sy,
      rBot + side * curbBotW, eBot.sy,
      rBot, eBot.sy
    );
    ctx.fill();

    // Wet Specular Curb Lip Highlight
    ctx.strokeStyle = rgba(profile.curbHi, 0.74);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(rTop + side * 1.2, eTop.sy);
    ctx.lineTo(rBot + side * 2.5, eBot.sy);
    ctx.stroke();

    // Deep Dark Gutter AO Seam along road edge
    ctx.strokeStyle = rgba('#04060a', 0.82);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(rTop, eTop.sy);
    ctx.lineTo(rBot, eBot.sy);
    ctx.stroke();

    // Perspective sidewalk expansion joints, glowing cyber curb studs & steel bollards
    for (let wy = 40; wy <= 470; wy += 44) {
      const e = roadEdgesAtWorldY(wy);
      const rx = side < 0 ? e.left : e.right;
      const cw = 5 + 8 * e.depth;
      const ww = 15 + 25 * e.depth;
      ctx.strokeStyle = rgba('#060a0f', 0.48);
      ctx.lineWidth = 1.05 * e.scale;
      ctx.beginPath();
      ctx.moveTo(rx, e.sy);
      ctx.lineTo(rx + side * ww, e.sy);
      ctx.stroke();

      const studCol = wy % 88 === 40 ? lighting.neonPrimary : lighting.neonSecondary;
      ctx.fillStyle = rgba(studCol, 0.70 * (1 - e.fog * 0.5));
      ctx.fillRect(rx + side * (cw * 0.46) - 1, e.sy - 1, 2.2 * e.scale, 2.0 * e.scale);

      // Sleek dark security bollard post on alternating joints
      if (wy === 128 || wy === 260 || wy === 392) {
        const bx = rx + side * (cw * 0.85);
        const bh = 8.5 * e.scale;
        const bw = 2.4 * e.scale;
        ctx.fillStyle = '#141d26';
        ctx.fillRect(bx - bw * 0.5, e.sy - bh, bw, bh);
        ctx.fillStyle = rgba(studCol, 0.85 * (1 - e.fog * 0.5));
        ctx.fillRect(bx - bw * 0.5, e.sy - bh, bw, 1.8 * e.scale);
      }
    }
  }
}

function drawPalmSilhouette(ctx, baseX, baseY, scale, dir, lighting) {
  const h = 44 * scale;
  const topX = baseX + dir * 11 * scale;
  const topY = baseY - h;
  ctx.save();

  // Tapered curved trunk with segmented bark rings & neon rim
  const trunkCol = lerpColor(lighting.ambientDark, '#151b24', 0.36);
  ctx.strokeStyle = trunkCol;
  ctx.lineWidth = Math.max(2.0, 4.0 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.quadraticCurveTo(baseX + dir * 2.4 * scale, baseY - h * 0.54, topX, topY);
  ctx.stroke();

  // Bright Vice-City neon rim tracing street-facing edge of trunk
  ctx.strokeStyle = rgba(lighting.neonSecondary, 0.44);
  ctx.lineWidth = Math.max(0.6, 1.1 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX - dir * 1.1 * scale, baseY);
  ctx.quadraticCurveTo(baseX + dir * 1.3 * scale, baseY - h * 0.54, topX - dir * 0.9 * scale, topY);
  ctx.stroke();

  // Realistic fanning palm fronds with individual feathered drooping leaflets!
  const fronds = [
    { ang: -2.55, len: 21, droop: 7 },
    { ang: -1.95, len: 24, droop: 6 },
    { ang: -1.30, len: 22, droop: 4 },
    { ang: -0.55, len: 24, droop: 6 },
    { ang: 0.12,  len: 21, droop: 8 },
    { ang: 0.72,  len: 18, droop: 9 },
    { ang: 1.35,  len: 15, droop: 8 },
  ];
  for (let f = 0; f < fronds.length; f++) {
    const fr = fronds[f];
    const len = fr.len * scale;
    const fx = topX + Math.cos(fr.ang) * len;
    const fy = topY + Math.sin(fr.ang) * len * 0.52 + fr.droop * scale;
    const ctrlX = (topX + fx) * 0.5;
    const ctrlY = Math.min(topY, fy) - 4.5 * scale;

    // Central rachis stem
    ctx.strokeStyle = lerpColor(lighting.ambientDark, '#0f1620', 0.28);
    ctx.lineWidth = Math.max(1.0, 2.0 * scale);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, fx, fy);
    ctx.stroke();

    // Feathered palm leaflets hanging along the curved frond spine
    const leafCount = 7;
    const rimCol = f % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary;
    for (let k = 1; k <= leafCount; k++) {
      const t = k / (leafCount + 0.6);
      const mt = 1 - t;
      const lx = mt * mt * topX + 2 * mt * t * ctrlX + t * t * fx;
      const ly = mt * mt * topY + 2 * mt * t * ctrlY + t * t * fy;
      const leafLen = (5.2 - Math.abs(t - 0.45) * 4.0) * scale;
      const sideSign = Math.cos(fr.ang) >= 0 ? 1 : -1;

      ctx.strokeStyle = lerpColor(lighting.ambientDark, '#121c26', 0.30);
      ctx.lineWidth = Math.max(0.7, 1.35 * scale);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + sideSign * leafLen * 0.45, ly + leafLen);
      ctx.stroke();

      // Catch subtle neon sky rim on upper leaflets
      if (k % 2 === 0) {
        ctx.strokeStyle = rgba(rimCol, 0.30);
        ctx.lineWidth = Math.max(0.5, 0.7 * scale);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawAbandonedCar(ctx, x, y, scale, side, lighting) {
  // Detailed Cyberpunk wedge-fastback wrecked sedan along curb shoulder
  const w = 21 * scale;
  const h = 12 * scale;
  const frontDir = side < 0 ? 1 : -1;
  ctx.save();

  // Grounded elliptical contact shadow
  ctx.fillStyle = rgba('#020408', 0.64);
  drawEllipsePath(ctx, x, y + 2.2 * scale, w * 0.68, h * 0.40);
  ctx.fill();

  // Wheels tucked in wheel arches
  ctx.fillStyle = '#080b10';
  ctx.beginPath();
  ctx.arc(x - w * 0.32, y + 0.8 * scale, 2.7 * scale, 0, Math.PI * 2);
  ctx.arc(x + w * 0.32, y + 0.8 * scale, 2.7 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Angular wedge lower chassis with metallic bevel shading
  const bodyDark = lerpColor(lighting.ambientDark, '#2a3442', 0.45);
  const bodyG = ctx.createLinearGradient(x, y - h * 0.75, x, y + h * 0.15);
  bodyG.addColorStop(0, lerpColor(bodyDark, lighting.rimColor, 0.16));
  bodyG.addColorStop(0.5, bodyDark);
  bodyG.addColorStop(1, '#0c1118');
  ctx.fillStyle = bodyG;
  rRect(ctx, x - w * 0.52, y - h * 0.68, w * 1.04, h * 0.72, 2.2 * scale);
  ctx.fill();
  ctx.strokeStyle = '#070a0f';
  ctx.lineWidth = Math.max(0.7, 1.0 * scale);
  ctx.stroke();

  // Sloped cyber-fastback roof & tinted glass cabin catching neon reflection
  ctx.fillStyle = lerpColor(bodyDark, lighting.skyMid, 0.34);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.38, y - h * 0.64);
  ctx.lineTo(x - w * 0.22, y - h * 1.18);
  ctx.lineTo(x + w * 0.22, y - h * 1.18);
  ctx.lineTo(x + w * 0.40, y - h * 0.64);
  ctx.closePath();
  ctx.fill();

  // Tinted windshield cyan/magenta specular glint
  const glassG = ctx.createLinearGradient(x - w * 0.22, y - h * 1.12, x + w * 0.22, y - h * 0.68);
  glassG.addColorStop(0, rgba(lighting.puddleSky, 0.34));
  glassG.addColorStop(1, rgba('#060a12', 0.85));
  ctx.fillStyle = glassG;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.31, y - h * 0.68);
  ctx.lineTo(x - w * 0.18, y - h * 1.08);
  ctx.lineTo(x + w * 0.18, y - h * 1.08);
  ctx.lineTo(x + w * 0.31, y - h * 0.68);
  ctx.closePath();
  ctx.fill();

  // Specular metallic hood ridge
  ctx.strokeStyle = rgba(lighting.rimColor, 0.46);
  ctx.lineWidth = Math.max(0.7, 1.05 * scale);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.40, y - h * 0.66);
  ctx.lineTo(x + w * 0.40, y - h * 0.66);
  ctx.stroke();

  // Glowing crimson LED cyber tail-light bar + faint headlight beam cone onto wet street
  const tailX = side < 0 ? x + w * 0.30 : x - w * 0.48;
  ctx.fillStyle = rgba('#ff3648', 0.90);
  ctx.fillRect(tailX, y - h * 0.48, 3.8 * scale, 1.7 * scale);
  drawGlowSprite(ctx, tailX + 1.8 * scale, y - h * 0.40, 6.5 * scale, '#ff3448', 0.42, 'lighter');

  // Weak surviving xenon headlight beam spilling across adjacent wet asphalt
  const headX = side < 0 ? x + w * 0.46 : x - w * 0.46;
  const coneG = ctx.createLinearGradient(headX, y - h * 0.35, headX + frontDir * 24 * scale, y + 6 * scale);
  coneG.addColorStop(0, rgba('#e6f6ff', 0.26));
  coneG.addColorStop(1, rgba('#e6f6ff', 0));
  ctx.fillStyle = coneG;
  ctx.beginPath();
  ctx.moveTo(headX, y - h * 0.42);
  ctx.lineTo(headX + frontDir * 24 * scale, y - h * 0.08);
  ctx.lineTo(headX + frontDir * 24 * scale, y + 9 * scale);
  ctx.lineTo(headX, y - h * 0.18);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawCanyonBuildingTier(ctx, tier, side, lighting, profile, hasBoss, concreteTex) {
  const rng = makeRng(seedFromString(lighting.biome) + tier.seed + (side < 0 ? 11 : 73));
  const eFar = roadEdgesAtWorldY(tier.wyFar);
  const eNear = roadEdgesAtWorldY(tier.wyNear);
  const walkFar = 10 + 6 * eFar.depth;
  const walkNear = 12 + 13 * eNear.depth;

  const sxFar = (side < 0 ? eFar.left : eFar.right) + side * walkFar;
  const sxNear = (side < 0 ? eNear.left : eNear.right) + side * walkNear;
  const outerX = side < 0 ? -4 : W + 4;

  if (side < 0 && sxFar < -2 && sxNear < -2) return;
  if (side > 0 && sxFar > W + 2 && sxNear > W + 2) return;

  const heightMult = tier.seed === 202 ? 1.18 : tier.seed === 303 ? 0.94 : 1.05;
  const hFar = tier.hFar * heightMult * (0.88 + rng() * 0.26);
  const hNear = tier.hNear * heightMult * (0.88 + rng() * 0.24);
  const topFarY = eFar.sy - hFar;
  const topNearY = eNear.sy - hNear;
  const flank = profile.flank;

  // SPECIAL NON-BUILDING FLANK BIOMES
  if (flank === 'skybridge') {
    ctx.save();
    const rFarY = eFar.sy - 13 * eFar.scale;
    const rNearY = eNear.sy - 19 * eNear.scale;
    const railG = ctx.createLinearGradient(sxNear, rNearY, sxNear, eNear.sy);
    railG.addColorStop(0, rgba(lighting.neonPrimary, 0.28));
    railG.addColorStop(1, rgba(lighting.neonPrimary, 0.06));
    ctx.fillStyle = railG;
    drawPerspectiveQuad(ctx, sxFar, rFarY, sxNear, rNearY, sxNear, eNear.sy, sxFar, eFar.sy);
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.88);
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(sxFar, rFarY);
    ctx.lineTo(sxNear, rNearY);
    ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.52);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(sxFar, rFarY + 4.5 * eFar.scale);
    ctx.lineTo(sxNear, rNearY + 6.5 * eNear.scale);
    ctx.stroke();
    // Swept aerodynamic titanium wind-pylon with glowing navigation strobe
    const pyH = 42 * eNear.scale;
    const pyG = ctx.createLinearGradient(sxNear, eNear.sy - pyH, sxNear + side * 14 * eNear.scale, eNear.sy);
    pyG.addColorStop(0, '#5a7f9c');
    pyG.addColorStop(1, '#1a2c3d');
    ctx.fillStyle = pyG;
    ctx.beginPath();
    ctx.moveTo(sxNear, eNear.sy);
    ctx.lineTo(sxNear + side * 6.5 * eNear.scale, eNear.sy);
    ctx.lineTo(sxNear + side * 15 * eNear.scale, eNear.sy - pyH);
    ctx.lineTo(sxNear + side * 9.5 * eNear.scale, eNear.sy - pyH);
    ctx.closePath();
    ctx.fill();
    drawGlowSprite(ctx, sxNear + side * 12 * eNear.scale, eNear.sy - pyH, 9 * eNear.scale, lighting.neonPrimary, 0.72, 'lighter');
    ctx.restore();
    return;
  }

  if (flank === 'magma_chasm') {
    ctx.save();
    const channelW = Math.min(20 * eNear.scale, Math.abs(sxNear - outerX) * 0.48);
    const rockNearX = sxNear + side * channelW;
    const rockFarX = sxFar + side * (channelW * 0.65);

    // Molten orange-gold lava river channel glowing along causeway flank
    const heatG = ctx.createLinearGradient(sxNear, eNear.sy, rockNearX, eNear.sy);
    heatG.addColorStop(0, rgba('#ffe26a', 0.72));
    heatG.addColorStop(0.55, rgba('#ff6618', 0.56));
    heatG.addColorStop(1, rgba('#a82008', 0.22));
    ctx.fillStyle = heatG;
    drawPerspectiveQuad(ctx, sxFar, eFar.sy, rockFarX, eFar.sy, rockNearX, eNear.sy, sxNear, eNear.sy);
    ctx.fill();

    // Multi-layered jagged obsidian basalt canyon cliff rising behind molten river (zero cartoon outline!)
    if ((side < 0 && rockNearX > 4) || (side > 0 && rockNearX < W - 4)) {
      const ridgeY1 = topNearY + 28 + rng() * 14;
      const ridgeY2 = topNearY + 46 + rng() * 12;
      const ridgeY3 = topFarY + 34 + rng() * 12;
      const midX = (rockNearX + outerX) * 0.5;

      // Shadowed basalt cliff mass catching warm molten under-lighting at base
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(outerX, eNear.sy);
      ctx.lineTo(outerX, ridgeY1);
      ctx.lineTo(midX, ridgeY1 + 14);
      ctx.lineTo(rockNearX + side * 6, ridgeY2);
      ctx.lineTo(rockFarX + side * 4, ridgeY3);
      ctx.lineTo(rockFarX, eFar.sy);
      ctx.lineTo(rockNearX, eNear.sy);
      ctx.closePath();
      const spireG = ctx.createLinearGradient(rockNearX, eNear.sy, outerX, ridgeY1);
      spireG.addColorStop(0.00, '#5a1e10');
      spireG.addColorStop(0.28, '#260d0b');
      spireG.addColorStop(0.70, '#140707');
      spireG.addColorStop(1.00, '#0c0405');
      ctx.fillStyle = spireG;
      ctx.fill();
      if (concreteTex && safeClip(ctx)) {
        fillTextureTiled(ctx, concreteTex, side < 0 ? 0 : rockNearX - 4, ridgeY1, Math.abs(outerX - rockNearX) + 8, eNear.sy - ridgeY1, 0.34, 0.7, 0.7, 'overlay');
      }
      ctx.restore();

      // Secondary faceted rock ledge shadow + soft upward volcanic heat bounce
      ctx.fillStyle = rgba('#090304', 0.52);
      ctx.beginPath();
      ctx.moveTo(outerX, ridgeY1 + 18);
      ctx.lineTo(midX, ridgeY1 + 14);
      ctx.lineTo(rockNearX + side * 2, eNear.sy - 8);
      ctx.lineTo(outerX, eNear.sy);
      ctx.closePath();
      ctx.fill();

      // Glowing molten lava fissure trickling down the dark obsidian cliff face
      ctx.strokeStyle = rgba('#ff8c2c', 0.55);
      ctx.lineWidth = Math.max(0.9, 1.4 * eNear.scale);
      ctx.beginPath();
      ctx.moveTo(midX, ridgeY1 + 20);
      ctx.lineTo(midX - side * 4, (ridgeY1 + eNear.sy) * 0.54);
      ctx.lineTo(rockNearX, eNear.sy - 4);
      ctx.stroke();

      // Subtle warm rim glow strictly along cliff base near the magma river
      const lavaGlow = ctx.createLinearGradient(rockNearX, eNear.sy, rockNearX + side * 18, eNear.sy - 26);
      lavaGlow.addColorStop(0, rgba('#ff9028', 0.42));
      lavaGlow.addColorStop(1, rgba('#ff5210', 0));
      ctx.fillStyle = lavaGlow;
      drawPerspectiveQuad(ctx, rockFarX, eFar.sy, rockNearX, eNear.sy, rockNearX + side * 14, eNear.sy - 22, rockFarX + side * 10, eFar.sy - 14);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (flank === 'harbor_dock') {
    ctx.save();
    const chFar = 22 * eFar.scale;
    const chNear = 31 * eNear.scale;
    const palette = ['#214a62', '#6e2e32', '#524b28', '#2a4256'];
    const contCol = palette[(tier.seed + (side < 0 ? 0 : 1)) % palette.length];
    const contColTop = palette[(tier.seed + (side < 0 ? 2 : 3)) % palette.length];
    const contXOuter = sxNear + side * Math.min(54 * eNear.scale, Math.abs(sxNear - outerX));
    const contXOuterFar = sxFar + side * Math.min(36 * eFar.scale, Math.abs(sxFar - outerX));

    // Dock concrete pier pilings under containers
    ctx.fillStyle = '#14202c';
    ctx.fillRect(Math.min(contXOuter, sxNear), eNear.sy - 2, Math.abs(sxNear - contXOuter), 5);

    // Lower corrugated shipping container
    ctx.fillStyle = lerpColor(contCol, lighting.ambientDark, 0.42);
    drawPerspectiveQuad(ctx, contXOuter, eNear.sy - chNear, sxNear, eNear.sy - chNear, sxNear, eNear.sy, contXOuter, eNear.sy);
    ctx.fill();
    ctx.fillStyle = lerpColor(contCol, lighting.ambientDark, 0.16);
    drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar, sxNear, eNear.sy - chNear, sxNear, eNear.sy, sxFar, eFar.sy);
    ctx.fill();
    // Vertical corrugated steel ribs along container side!
    ctx.strokeStyle = rgba('#04080e', 0.34);
    ctx.lineWidth = 1.0;
    for (let r = 1; r <= 5; r++) {
      const f = r / 6;
      const rx = sxFar + (sxNear - sxFar) * f;
      const ryTop = (eFar.sy - chFar) + ((eNear.sy - chNear) - (eFar.sy - chFar)) * f;
      const ryBot = eFar.sy + (eNear.sy - eFar.sy) * f;
      ctx.beginPath();
      ctx.moveTo(rx, ryTop);
      ctx.lineTo(rx, ryBot);
      ctx.stroke();
    }
    // Roof
    ctx.fillStyle = lerpColor(contCol, '#88b4cc', 0.24);
    drawPerspectiveQuad(ctx, contXOuterFar, eFar.sy - chFar, sxFar, eFar.sy - chFar, sxNear, eNear.sy - chNear, contXOuter, eNear.sy - chNear);
    ctx.fill();

    // Stacked upper container
    if (tier.seed === 101 || tier.seed === 303) {
      ctx.fillStyle = lerpColor(contColTop, lighting.ambientDark, 0.36);
      drawPerspectiveQuad(ctx, contXOuter, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear, contXOuter, eNear.sy - chNear);
      ctx.fill();
      ctx.fillStyle = lerpColor(contColTop, lighting.ambientDark, 0.14);
      drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar * 1.9, sxNear, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear, sxFar, eFar.sy - chFar);
      ctx.fill();
    }

    ctx.strokeStyle = rgba(lighting.rimColor, 0.48);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sxFar, eFar.sy - chFar);
    ctx.lineTo(sxNear, eNear.sy - chNear);
    ctx.lineTo(sxNear, eNear.sy);
    ctx.stroke();
    ctx.fillStyle = rgba(lighting.neonSecondary, 0.72);
    drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar * 0.56, sxNear, eNear.sy - chNear * 0.56, sxNear, eNear.sy - chNear * 0.44, sxFar, eFar.sy - chFar * 0.44);
    ctx.fill();
    ctx.restore();
    return;
  }

  // =========================================================================
  // STANDARD 3D PERSPECTIVE URBAN / BIOME CANYON ARCHITECTURE
  // =========================================================================
  ctx.save();
  const baseDark = lerpColor(lighting.ambientDark, lighting.skyMid, 0.30);
  const frontDark = lerpColor(lighting.ambientDark, lighting.skyMid, 0.20);
  const frontLeft = side < 0 ? outerX : sxNear;
  const frontRight = side < 0 ? sxNear : outerX;
  const frontW = Math.max(0, frontRight - frontLeft);
  const frontH = Math.max(10, eNear.sy - topNearY);
  const floors = 5 + Math.floor(rng() * 3);
  const neonA = lighting.neonPrimary;
  const neonB = lighting.neonSecondary;
  const storeCol = (tier.seed + (side < 0 ? 0 : 1)) % 2 === 0 ? neonA : neonB;

  // 1. Roof Plane + Rooftop HVAC Units, Vents & Comms Antennas!
  ctx.fillStyle = lerpColor(lighting.ambientDark, lighting.skyHorizon, 0.26);
  drawPerspectiveQuad(ctx, outerX, topFarY, sxFar, topFarY, sxNear, topNearY, outerX, topNearY);
  ctx.fill();

  if (frontW > 14 && topNearY > 18) {
    const hvacX = side < 0 ? sxNear - Math.min(frontW * 0.65, 18 * eNear.scale) : sxNear + 5 * eNear.scale;
    const hvacW = Math.min(frontW * 0.44, 12 * eNear.scale);
    const hvacH = 6 * eNear.scale;
    ctx.fillStyle = lerpColor(frontDark, '#2a3644', 0.40);
    ctx.fillRect(hvacX, topNearY - hvacH, hvacW, hvacH);
    ctx.fillStyle = rgba(lighting.rimColor, 0.24);
    ctx.fillRect(hvacX, topNearY - hvacH, hvacW, 1.0);
    // Rooftop antenna mast
    const antX = hvacX + hvacW * 0.5;
    ctx.fillStyle = rgba(lighting.rimColor, 0.48);
    ctx.fillRect(antX, topNearY - hvacH - 12 * eNear.scale, 1.0, 12 * eNear.scale);
  }

  // 2. FRONT-FACING WALL (textured poured concrete + recessed glass window bays + billboards!)
  const frontGrad = ctx.createLinearGradient(frontLeft, topNearY, frontRight, eNear.sy);
  frontGrad.addColorStop(0, lerpColor(frontDark, lighting.skyHorizon, 0.16));
  frontGrad.addColorStop(0.6, frontDark);
  frontGrad.addColorStop(1, lerpColor(lighting.ambientDark, '#05070c', 0.36));
  ctx.fillStyle = frontGrad;
  ctx.fillRect(frontLeft, topNearY, frontW, frontH);
  if (concreteTex && frontW > 4) {
    fillTextureTiled(ctx, concreteTex, frontLeft, topNearY, frontW, frontH, 0.22, 0.65, 0.65, 'overlay');
  }

  if (frontW > 10) {
    const winStepX = Math.max(5.0, 6.8 * eNear.scale);
    const pad = 4;
    for (let fl = 1; fl <= floors; fl++) {
      const fy = topNearY + (frontH * fl) / (floors + 1);
      ctx.fillStyle = rgba('#04070c', 0.62);
      ctx.fillRect(frontLeft, fy, frontW, 1.8);
      ctx.fillStyle = rgba(lighting.rimColor, 0.14);
      ctx.fillRect(frontLeft, fy - 0.8, frontW, 0.8);

      if (fl < floors) {
        const winH = Math.max(2.6, 4.4 * eNear.scale);
        const wy = fy - winH - 2.0;
        const winW = winStepX * 0.64;
        for (let wx = frontLeft + pad; wx < frontRight - pad - winW; wx += winStepX) {
          // Recessed dark window frame
          ctx.fillStyle = rgba('#04070d', 0.72);
          ctx.fillRect(wx - 0.6, wy - 0.6, winW + 1.2, winH + 1.2);
          const r = rng();
          if (r < 0.40) {
            // Lit interior room bay (bright upper interior ceiling -> warm gradient -> dim floor)
            const wCol = r < 0.20 ? '#ffd890' : r < 0.31 ? neonA : neonB;
            const wg = ctx.createLinearGradient(wx, wy, wx, wy + winH);
            wg.addColorStop(0, rgba('#ffffff', 0.50));
            wg.addColorStop(0.35, rgba(wCol, 0.56));
            wg.addColorStop(1, rgba(wCol, 0.18));
            ctx.fillStyle = wg;
            ctx.fillRect(wx, wy, winW, winH);
          } else {
            // Unlit glass pane catching subtle vertical twilight reflection
            const ug = ctx.createLinearGradient(wx, wy, wx, wy + winH);
            ug.addColorStop(0, rgba(lighting.puddleSky, 0.20));
            ug.addColorStop(1, rgba(lighting.ambientDark, 0.65));
            ctx.fillStyle = ug;
            ctx.fillRect(wx, wy, winW, winH);
          }
          // Glass sill specular glint
          ctx.fillStyle = rgba(lighting.rimColor, 0.16);
          ctx.fillRect(wx, wy + winH, winW, 0.7);
        }
      }
    }

    // Glowing Cyberpunk Wall Holo-Billboard mounted on front facade
    if (frontW > 22 && (tier.seed === 202 || tier.seed === 303 || tier.seed === 101)) {
      const bw = Math.min(frontW - 10, 26 * eNear.scale);
      const bh = Math.min(frontH * 0.34, 34 * eNear.scale);
      const bx = side < 0 ? sxNear - bw - 5 : sxNear + 5;
      const by = topNearY + frontH * 0.22;
      const bCol = tier.seed === 202 ? neonB : neonA;

      drawGlowSprite(ctx, bx + bw * 0.5, by + bh * 0.5, bw * 1.15, bCol, 0.34, 'screen');
      const bGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
      bGrad.addColorStop(0, rgba(bCol, 0.38));
      bGrad.addColorStop(1, rgba(lighting.ambientDark, 0.92));
      ctx.fillStyle = bGrad;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = rgba(bCol, 0.90);
      ctx.lineWidth = 1.1;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = rgba('#ffffff', 0.78);
      ctx.fillRect(bx + 2.5, by + 3, bw * 0.66, 2.2);
      ctx.fillStyle = rgba(bCol, 0.90);
      for (let ly = by + 8; ly < by + bh - 3; ly += 4.2) {
        ctx.fillRect(bx + 2.5, ly, bw * (0.4 + ((ly * 11) % 5) * 0.1), 1.8);
      }
      // Glass diagonal specular reflection
      ctx.fillStyle = rgba('#ffffff', 0.18);
      drawPerspectiveQuad(ctx, bx + 1, by + bh * 0.42, bx + bw - 1, by + bh * 0.14, bx + bw - 1, by + bh * 0.26, bx + 1, by + bh * 0.54);
      ctx.fill();
    }

    // Ground-level storefront neon awning & spill
    const stH = 18 * eNear.scale;
    const awG = ctx.createLinearGradient(frontLeft, eNear.sy - stH, frontLeft, eNear.sy);
    awG.addColorStop(0, rgba(storeCol, 0.30));
    awG.addColorStop(1, rgba(storeCol, 0.05));
    ctx.fillStyle = awG;
    ctx.fillRect(frontLeft, eNear.sy - stH, frontW, stH - 1);
    ctx.fillStyle = rgba(storeCol, 0.85);
    ctx.fillRect(frontLeft, eNear.sy - stH, frontW, 1.8);
  }

  // 3. PERSPECTIVE STREET-FACING SIDE FACADE (with concrete texture, recessed window strips & fire-escape balconies!)
  ctx.save();
  drawPerspectiveQuad(ctx, sxFar, topFarY, sxNear, topNearY, sxNear, eNear.sy, sxFar, eFar.sy);
  const facadeGrad = ctx.createLinearGradient(sxNear, topNearY, sxNear, eNear.sy);
  facadeGrad.addColorStop(0, lerpColor(baseDark, lighting.skyHorizon, 0.28));
  facadeGrad.addColorStop(0.55, baseDark);
  facadeGrad.addColorStop(1, lerpColor(lighting.ambientDark, '#05070c', 0.42));
  ctx.fillStyle = facadeGrad;
  ctx.fill();
  if (concreteTex && safeClip(ctx)) {
    const minX = Math.min(sxFar, sxNear);
    const maxX = Math.max(sxFar, sxNear);
    const minY = Math.min(topFarY, topNearY);
    fillTextureTiled(ctx, concreteTex, minX, minY, Math.max(2, maxX - minX), eNear.sy - minY, 0.24, 0.55, 0.65, 'overlay');
  }
  ctx.restore();

  // Perspective floor ledges, recessed glowing window bands & steel fire-escape railings
  for (let fl = 1; fl <= floors; fl++) {
    const frac = fl / (floors + 1);
    const yFar = topFarY + (eFar.sy - topFarY) * frac;
    const yNear = topNearY + (eNear.sy - topNearY) * frac;
    ctx.strokeStyle = rgba('#04070c', 0.65);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(sxFar, yFar);
    ctx.lineTo(sxNear, yNear);
    ctx.stroke();

    if (fl < floors && rng() < 0.76) {
      const winCol = rng() < 0.48 ? '#ffd68e' : storeCol;
      const winH = Math.max(2.0, 4.0 * eNear.scale);
      ctx.fillStyle = rgba(winCol, 0.34 + rng() * 0.28);
      drawPerspectiveQuad(
        ctx,
        sxFar, yFar - winH * 0.72,
        sxNear, yNear - winH,
        sxNear, yNear - 1.2,
        sxFar, yFar - 0.8
      );
      ctx.fill();
      // Subtle vertical concrete mullions dividing recessed glass panes along side facade
      ctx.strokeStyle = rgba('#060910', 0.62);
      ctx.lineWidth = 0.9;
      for (const mf of [0.25, 0.50, 0.75]) {
        const mx = sxFar + (sxNear - sxFar) * mf;
        const my = yFar + (yNear - yFar) * mf;
        const mh = winH * (0.72 + 0.28 * mf);
        ctx.beginPath();
        ctx.moveTo(mx, my - mh);
        ctx.lineTo(mx, my - 1.0);
        ctx.stroke();
      }
    }
  }

  // Soft painterly vertical corner rim catch facing the neon street
  ctx.strokeStyle = rgba(hasBoss ? '#ff6458' : lighting.rimColor, 0.34);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(sxNear, topNearY);
  ctx.lineTo(sxNear, eNear.sy);
  ctx.stroke();

  // Subtle top concrete cornice sky highlight
  ctx.strokeStyle = rgba(lighting.keyLight, 0.26);
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(outerX, topNearY);
  ctx.lineTo(sxNear, topNearY);
  ctx.lineTo(sxFar, topFarY);
  ctx.stroke();

  // Ground-floor neon storefront glow spilling onto wet sidewalk & curb!
  const storeHFar = 14 * eFar.scale;
  const storeHNear = 22 * eNear.scale;
  ctx.fillStyle = rgba(storeCol, 0.30);
  drawPerspectiveQuad(
    ctx,
    sxFar, eFar.sy - storeHFar,
    sxNear, eNear.sy - storeHNear,
    sxNear, eNear.sy - 1.5,
    sxFar, eFar.sy - 1
  );
  ctx.fill();
  ctx.strokeStyle = rgba(storeCol, 0.92);
  ctx.lineWidth = Math.max(1.4, 2.2 * eNear.scale);
  ctx.beginPath();
  ctx.moveTo(sxFar, eFar.sy - storeHFar);
  ctx.lineTo(sxNear, eNear.sy - storeHNear);
  ctx.stroke();

  // Colored light pool cast by storefront & blade-sign across the wet sidewalk & gutter!
  const poolX = sxNear - side * (10 * eNear.scale);
  const poolG = ctx.createRadialGradient(poolX, eNear.sy, 1, poolX, eNear.sy, 26 * eNear.scale);
  poolG.addColorStop(0, rgba(storeCol, 0.30));
  poolG.addColorStop(0.55, rgba(storeCol, 0.11));
  poolG.addColorStop(1, rgba(storeCol, 0));
  ctx.fillStyle = poolG;
  drawEllipsePath(ctx, poolX, eNear.sy, 26 * eNear.scale, 10 * eNear.scale);
  ctx.fill();

  // Projecting vertical glowing Cyberpunk neon blade-sign + steel brackets + optical halo
  const signT = 0.54;
  const wallSignX = sxFar + (sxNear - sxFar) * signT;
  const signX = wallSignX - side * (5.2 * eNear.scale);
  const signBaseY = eFar.sy + (eNear.sy - eFar.sy) * signT - 25 * eNear.scale;
  const signH = 30 * eNear.scale;
  const signW = Math.max(4.4, 7.2 * eNear.scale);

  // Steel mounting brackets connecting blade-sign to building corner
  ctx.strokeStyle = '#0e141c';
  ctx.lineWidth = Math.max(1.0, 1.5 * eNear.scale);
  ctx.beginPath();
  ctx.moveTo(wallSignX, signBaseY - signH * 0.80);
  ctx.lineTo(signX, signBaseY - signH * 0.80);
  ctx.moveTo(wallSignX, signBaseY - signH * 0.20);
  ctx.lineTo(signX, signBaseY - signH * 0.20);
  ctx.stroke();

  drawGlowSprite(ctx, signX, signBaseY - signH * 0.5, 24 * eNear.scale, storeCol, 0.44, 'screen');
  ctx.fillStyle = rgba('#050811', 0.94);
  ctx.fillRect(signX - signW * 0.5, signBaseY - signH, signW, signH);
  ctx.strokeStyle = rgba(storeCol, 0.96);
  ctx.lineWidth = 1.25;
  ctx.strokeRect(signX - signW * 0.5, signBaseY - signH, signW, signH);
  ctx.fillStyle = rgba('#ffffff', 0.84);
  ctx.fillRect(signX - signW * 0.30, signBaseY - signH + 2.5, signW * 0.60, 1.8);
  ctx.fillStyle = rgba(storeCol, 0.92);
  for (let gy = signBaseY - signH + 6; gy < signBaseY - 3; gy += 3.6) {
    ctx.fillRect(signX - signW * 0.30, gy, signW * 0.60, 1.5);
  }

  // Biome-specific architectural ornaments on flanks
  if (flank === 'ice_crystals' || flank === 'ice_bunker') {
    const cx = sxNear - side * (4 * eNear.scale);
    const ch = 28 * eNear.scale;
    ctx.fillStyle = rgba('#7ef2ff', 0.74);
    ctx.beginPath();
    ctx.moveTo(cx, eNear.sy - ch);
    ctx.lineTo(cx + 7.5 * eNear.scale, eNear.sy);
    ctx.lineTo(cx - 6.5 * eNear.scale, eNear.sy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.52);
    ctx.beginPath();
    ctx.moveTo(cx, eNear.sy - ch);
    ctx.lineTo(cx + 2.2 * eNear.scale, eNear.sy);
    ctx.lineTo(cx - 2.0 * eNear.scale, eNear.sy);
    ctx.closePath();
    ctx.fill();
    drawGlowSprite(ctx, cx, eNear.sy - ch * 0.45, 11 * eNear.scale, '#7ef2ff', 0.28, 'lighter');
  } else if (flank === 'gilded_colonnade' || flank === 'temple_pillars') {
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.80);
    ctx.lineWidth = 2.4 * eNear.scale;
    ctx.beginPath();
    ctx.moveTo(sxNear - side * 2, topNearY + 8);
    ctx.lineTo(sxNear - side * 2, eNear.sy - 6);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonSecondary, 0.62);
    ctx.lineWidth = 1.2 * eNear.scale;
    ctx.beginPath();
    ctx.moveTo(sxNear + side * 8 * eNear.scale, topNearY + 14);
    ctx.lineTo(sxNear + side * 8 * eNear.scale, eNear.sy - 8);
    ctx.stroke();
  } else if (flank === 'gothic_arches') {
    if (frontW > 14) {
      const ax = side < 0 ? sxNear - frontW * 0.45 : sxNear + frontW * 0.45;
      const aw = Math.min(14, frontW * 0.34);
      const ay = eNear.sy - 32 * eNear.scale;
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.38);
      ctx.beginPath();
      ctx.moveTo(ax - aw * 0.5, eNear.sy - 4);
      ctx.lineTo(ax - aw * 0.5, ay);
      ctx.quadraticCurveTo(ax, ay - 13 * eNear.scale, ax + aw * 0.5, ay);
      ctx.lineTo(ax + aw * 0.5, eNear.sy - 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.78);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (flank === 'quarantine_blocks') {
    // Biohazard quarantine hazard tape & warning floodlight spill
    ctx.fillStyle = rgba('#d4ff48', 0.48);
    drawPerspectiveQuad(ctx, sxFar, eFar.sy - 7 * eFar.scale, sxNear, eNear.sy - 10 * eNear.scale, sxNear, eNear.sy - 7.5 * eNear.scale, sxFar, eFar.sy - 5 * eFar.scale);
    ctx.fill();
  } else if (flank === 'foundry' || flank === 'salvage_yard') {
    // Overhead industrial steel exhaust pipe curving out from facade
    ctx.strokeStyle = '#1b222a';
    ctx.lineWidth = Math.max(2.2, 4.0 * eNear.scale);
    ctx.beginPath();
    ctx.moveTo(sxNear + side * 8, eNear.sy - 38 * eNear.scale);
    ctx.lineTo(sxNear - side * 5 * eNear.scale, eNear.sy - 38 * eNear.scale);
    ctx.lineTo(sxNear - side * 5 * eNear.scale, eNear.sy - 18 * eNear.scale);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFlankingCanyon(ctx, lighting, profile, hasBoss, concreteTex) {
  for (let i = 0; i < CANYON_TIERS.length; i++) {
    const tier = CANYON_TIERS[i];
    drawCanyonBuildingTier(ctx, tier, -1, lighting, profile, hasBoss, concreteTex);
    drawCanyonBuildingTier(ctx, tier, 1, lighting, profile, hasBoss, concreteTex);
  }

  // Tall Vice-City backlit palm trees with feathered fronds
  if (profile.palms) {
    for (const [wy, side] of [[68, -1], [94, 1], [198, -1], [224, 1], [326, -1], [352, 1]]) {
      const e = roadEdgesAtWorldY(wy);
      const px = side < 0 ? e.left - 8 * e.scale : e.right + 8 * e.scale;
      drawPalmSilhouette(ctx, px, e.sy, e.scale * 1.30, -side, lighting);
    }
  }

  // Abandoned Cyberpunk Fastback Sedans along road shoulders
  for (let i = 0; i < ABANDONED_CARS.length; i++) {
    const car = ABANDONED_CARS[i];
    const e = roadEdgesAtWorldY(car.wy);
    const bx = car.side < 0 ? e.left + 8 * e.scale : e.right - 8 * e.scale;
    drawAbandonedCar(ctx, bx, e.sy, e.scale * 0.94, car.side, lighting);
  }

  // Weathered Concrete Jersey Barriers along shoulders
  for (const [wy, side] of [[104, 1], [220, -1], [336, 1], [412, -1]]) {
    const e = roadEdgesAtWorldY(wy);
    const jx = side < 0 ? e.left + 3 * e.scale : e.right - 3 * e.scale;
    const jw = 13 * e.scale;
    const jh = 6.0 * e.scale;
    ctx.fillStyle = rgba('#04060a', 0.55);
    ctx.fillRect(jx - jw * 0.52, e.sy - 1, jw * 1.04, 2.5 * e.scale);
    ctx.fillStyle = '#2d3742';
    ctx.beginPath();
    ctx.moveTo(jx - jw * 0.5, e.sy);
    ctx.lineTo(jx - jw * 0.36, e.sy - jh);
    ctx.lineTo(jx + jw * 0.36, e.sy - jh);
    ctx.lineTo(jx + jw * 0.5, e.sy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#708496';
    ctx.fillRect(jx - jw * 0.36, e.sy - jh, jw * 0.72, 1.5 * e.scale);
    ctx.fillStyle = rgba('#f4c048', 0.78);
    ctx.fillRect(jx - jw * 0.24, e.sy - jh * 0.56, jw * 0.48, 1.4 * e.scale);
  }

  // Detailed Cantilevered Steel Truss Streetlamp Poles reaching OVER curbs
  if (profile.streetLamps) {
    for (const wy of STREET_LAMP_WYS) {
      const e = roadEdgesAtWorldY(wy);
      for (const side of [-1, 1]) {
        const baseX = side < 0 ? e.left - 2 * e.scale : e.right + 2 * e.scale;
        if (baseX < -22 || baseX > W + 22) continue;
        const poleH = 49 * e.scale;
        const armLen = 23 * e.scale;
        const headX = baseX - side * armLen;
        const headY = e.sy - poleH;

        // Octagonal dark base plinth
        ctx.fillStyle = '#141d26';
        ctx.fillRect(baseX - 2.4 * e.scale, e.sy - 6 * e.scale, 4.8 * e.scale, 6 * e.scale);

        // Main steel mast & cantilevered arm
        ctx.strokeStyle = '#121b24';
        ctx.lineWidth = Math.max(1.5, 2.8 * e.scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(baseX, e.sy);
        ctx.lineTo(baseX, headY + 3.5 * e.scale);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // Angled structural gusset strut bracing cantilever arm
        ctx.lineWidth = Math.max(0.8, 1.2 * e.scale);
        ctx.beginPath();
        ctx.moveTo(baseX, headY + 11 * e.scale);
        ctx.lineTo(baseX - side * (armLen * 0.45), headY + 2 * e.scale);
        ctx.stroke();

        // Metallic specular rim highlight on pole
        ctx.strokeStyle = rgba(lighting.rimColor, 0.46);
        ctx.lineWidth = Math.max(0.65, 1.0 * e.scale);
        ctx.beginPath();
        ctx.moveTo(baseX - side * 0.8, e.sy);
        ctx.lineTo(baseX - side * 0.8, headY + 3.5 * e.scale);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // Cobra-head LED fixture housing
        ctx.fillStyle = '#1c2834';
        ctx.fillRect(headX - 3.6 * e.scale, headY - 1.5 * e.scale, 7.2 * e.scale, 2.8 * e.scale);
      }
    }
  }

  // Seamless Atmospheric Horizon Distance Mist (bridges sky smoothly into far boulevard & canyon!)
  const fogGrad = ctx.createLinearGradient(0, HORIZON_Y - 18, 0, FIELD_TOP_Y + 150);
  fogGrad.addColorStop(0.00, rgba(lighting.fogColor, 0));
  fogGrad.addColorStop(0.14, rgba(lighting.fogColor, 0.64));
  fogGrad.addColorStop(0.36, rgba(lighting.fogColor, 0.32));
  fogGrad.addColorStop(0.70, rgba(lighting.fogColor, 0.08));
  fogGrad.addColorStop(1.00, rgba(lighting.fogColor, 0));
  ctx.fillStyle = fogGrad;
  ctx.fillRect(0, HORIZON_Y - 18, W, 172);
}

// =========================================================================
/**
 * Traces an irregular organic rainwater puddle polygon perturbed by 2D fBm
 * so every puddle hugs natural asphalt depressions (baked ONCE into cached backdrop!).
 */
function traceOrganicPuddle(ctx, cx, cy, rx, ry, seed) {
  const steps = 26;
  const pts = new Array(steps);
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const n = fbm2D(ca * 1.45 + seed * 0.37, sa * 1.45 + seed * 0.19, 3, seed);
    const harm = Math.sin(a * 2 + seed * 1.7) * 0.17 + Math.cos(a * 3 - seed * 0.85) * 0.11;
    const rScale = clamp(0.58 + n * 0.64 + harm, 0.40, 1.32);
    pts[i] = [cx + ca * rx * rScale, cy + sa * ry * rScale];
  }
  ctx.beginPath();
  const last = pts[steps - 1];
  const first = pts[0];
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < steps; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % steps];
    ctx.quadraticCurveTo(curr[0], curr[1], (curr[0] + next[0]) * 0.5, (curr[1] + next[1]) * 0.5);
  }
  ctx.closePath();
}

/**
 * Paints a smooth, feathered vertical neon reflection sheen (used ONLY inside
 * clipped wet puddles or along wet curb gutters during static backdrop baking —
 * zero horizontal barcode stacks and zero per-frame cost!).
 */
function drawBakedWetReflectionSheen(ctx, x, topY, w, h, color, alpha) {
  if (!ctx || !(w > 0.6) || !(h > 2) || !(alpha > 0.005)) return;
  const a = clamp(alpha, 0, 1);

  ctx.save();
  if ('globalCompositeOperation' in ctx) {
    ctx.globalCompositeOperation = 'screen';
  }

  const haloG = ctx.createLinearGradient(x, topY, x, topY + h);
  haloG.addColorStop(0.00, rgba(color, 0));
  haloG.addColorStop(0.22, rgba(color, a * 0.44));
  haloG.addColorStop(0.56, rgba(color, a * 0.28));
  haloG.addColorStop(0.86, rgba(color, a * 0.10));
  haloG.addColorStop(1.00, rgba(color, 0));
  ctx.fillStyle = haloG;
  drawPerspectiveQuad(
    ctx,
    x - w * 0.46, topY,
    x + w * 0.46, topY,
    x + w * 0.68, topY + h,
    x - w * 0.68, topY + h
  );
  ctx.fill();

  const coreCol = lerpColor(color, '#ffffff', 0.42);
  const coreG = ctx.createLinearGradient(x, topY, x, topY + h);
  coreG.addColorStop(0.00, rgba(coreCol, 0));
  coreG.addColorStop(0.24, rgba(coreCol, a * 0.56));
  coreG.addColorStop(0.60, rgba(color, a * 0.30));
  coreG.addColorStop(1.00, rgba(color, 0));
  ctx.fillStyle = coreG;
  drawPerspectiveQuad(
    ctx,
    x - w * 0.16, topY + h * 0.06,
    x + w * 0.16, topY + h * 0.06,
    x + w * 0.26, topY + h * 0.90,
    x - w * 0.26, topY + h * 0.90
  );
  ctx.fill();

  ctx.restore();
}

/**
 * Bakes irregular organic rain puddles, strictly puddle-clipped neon reflections,
 * and subtle curb-gutter sheen ONCE into the 2× Retina cached backdrop.
 * Eliminates 182 per-frame `fbm2D` calls and floating dry-lane barcode columns!
 */
function drawStaticWetPuddlesAndReflections(ctx, lighting, profile) {
  const density = profile.puddleDensity ?? 1.0;
  const shown = Math.max(3, Math.round(ROAD_PUDDLES.length * Math.min(1, density)));
  const isToxic = profile.roadStyle === 'toxic_wet';
  const isLava = profile.roadStyle === 'lava_cracks';

  const reflA = isToxic ? '#76f254' : isLava ? '#ff8828' : lighting.neonPrimary;
  const reflB = isToxic ? '#c4f248' : isLava ? '#ff4418' : lighting.neonSecondary;
  const reflSky = isToxic ? '#3cc83e' : isLava ? '#e85a1c' : lighting.puddleSky;

  // 1. Subtle wet-curb gutter reflections hugging ONLY left/right sidewalks (no mid-road dry pillars!)
  for (const [wx, wyStart, wLen, col, alpha] of [
    [16,  112, 118, reflA, 0.34],
    [22,  256, 136, reflB, 0.30],
    [344, 122, 124, reflB, 0.34],
    [338, 270, 140, reflA, 0.30],
  ]) {
    const p0 = projectPoint(wx, wyStart);
    const p1 = projectPoint(wx, Math.min(488, wyStart + wLen));
    const h = Math.max(18, p1.sy - p0.sy);
    const midX = (p0.sx + p1.sx) * 0.5;
    const colW = Math.max(3.5, 7.5 * p1.scale);
    drawBakedWetReflectionSheen(ctx, midX, p0.sy, colW, h, col, alpha * (1 - p0.fog * 0.55));
  }

  // 2. Dark Glossy Organic Wet-Asphalt Rain Puddles with STRICTLY CLIPPED mirror reflections
  for (let i = 0; i < shown; i++) {
    const pd = ROAD_PUDDLES[i];
    const sp = projectSpan(pd.wx, pd.wy, pd.rx, pd.ry);
    const fade = 1 - sp.fog * 0.68;
    if (fade <= 0.1) continue;

    ctx.save();

    const darkBase = isToxic ? '#06160a' : isLava ? '#120504' : lerpColor(lighting.ambientDark, lighting.skyTop, 0.35);
    const deepTint = isToxic ? '#0f2c14' : isLava ? '#280a06' : lerpColor(lighting.skyTop, lighting.skyMid, 0.28);

    // 2a. Soft outer damp-asphalt feather around puddle rim
    const featherG = ctx.createRadialGradient(sp.sx, sp.sy, sp.rx * 0.16, sp.sx, sp.sy, Math.max(4, sp.rx * 1.24));
    featherG.addColorStop(0.00, rgba(darkBase, 0.36 * fade));
    featherG.addColorStop(0.58, rgba(darkBase, 0.16 * fade));
    featherG.addColorStop(1.00, rgba(darkBase, 0));
    ctx.fillStyle = featherG;
    drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx * 1.24, sp.ry * 1.18);
    ctx.fill();

    // 2b. Organic rainwater pool — clip ALL reflections cleanly inside the puddle boundary!
    ctx.save();
    traceOrganicPuddle(ctx, sp.sx, sp.sy, sp.rx * 0.96, sp.ry * 0.92, pd.seed);
    const clipped = safeClip(ctx);

    const mirrorG = ctx.createRadialGradient(sp.sx, sp.sy, sp.rx * 0.08, sp.sx, sp.sy, Math.max(4, sp.rx * 1.05));
    mirrorG.addColorStop(0.00, rgba(deepTint, 0.34 * fade));
    mirrorG.addColorStop(0.65, rgba(darkBase, 0.22 * fade));
    mirrorG.addColorStop(1.00, rgba(darkBase, 0));
    ctx.fillStyle = mirrorG;
    if (clipped) {
      ctx.fillRect(sp.sx - sp.rx * 1.4, sp.sy - sp.ry * 1.4, sp.rx * 2.8, sp.ry * 2.8);

      // Soft reflected neon & skyline pools strictly confined inside standing water
      const colH = Math.max(14, sp.ry * 1.75);
      const colTop = sp.sy - colH * 0.50;
      const sheenW = clamp(sp.rx * 0.38, 4.5, 13.5);
      if (pd.side < 0) {
        drawBakedWetReflectionSheen(ctx, sp.sx - sp.rx * 0.20, colTop, sheenW, colH, reflA, 0.50 * fade);
        drawBakedWetReflectionSheen(ctx, sp.sx + sp.rx * 0.18, colTop + colH * 0.08, sheenW * 0.78, colH * 0.84, lighting.keyLight, 0.34 * fade);
      } else if (pd.side > 0) {
        drawBakedWetReflectionSheen(ctx, sp.sx + sp.rx * 0.20, colTop, sheenW, colH, reflB, 0.50 * fade);
        drawBakedWetReflectionSheen(ctx, sp.sx - sp.rx * 0.18, colTop + colH * 0.08, sheenW * 0.78, colH * 0.84, lighting.keyLight, 0.34 * fade);
      } else {
        drawBakedWetReflectionSheen(ctx, sp.sx - sp.rx * 0.22, colTop, sheenW * 0.80, colH, reflA, 0.30 * fade);
        drawBakedWetReflectionSheen(ctx, sp.sx + sp.rx * 0.22, colTop, sheenW * 0.80, colH, reflB, 0.30 * fade);
        drawBakedWetReflectionSheen(ctx, sp.sx, colTop + colH * 0.06, sheenW * 0.90, colH * 0.86, reflSky, 0.24 * fade);
      }

      // Delicate glossy horizontal water meniscus whisper inside puddle
      ctx.fillStyle = rgba(lerpColor(pd.side < 0 ? reflA : pd.side > 0 ? reflB : reflSky, '#ffffff', 0.45), 0.14 * fade);
      ctx.fillRect(sp.sx - sp.rx * 0.42, sp.sy - sp.ry * 0.12, sp.rx * 0.84, 0.9);
    } else {
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  }
}

/**
 * Bakes static overhanging streetlamp volumetric light cones, wet asphalt pools,
 * subtle curb-side reflection sheen, and LED optical fixtures ONCE into the cached backdrop.
 */
function drawStaticStreetlampLighting(ctx, lighting, profile) {
  if (!profile.streetLamps) return;
  ctx.save();
  for (let i = 0; i < STREET_LAMP_WYS.length; i++) {
    const wy = STREET_LAMP_WYS[i];
    const e = roadEdgesAtWorldY(wy);
    const fade = 1 - e.fog * 0.62;
    for (const side of [-1, 1]) {
      const baseX = side < 0 ? e.left - 2 * e.scale : e.right + 2 * e.scale;
      if (baseX < -22 || baseX > W + 22) continue;
      const poleH = 49 * e.scale;
      const armLen = 23 * e.scale;
      const headX = baseX - side * armLen;
      const headY = e.sy - poleH;
      const lampCol = i % 2 === 0 ? lighting.keyLight : lighting.neonPrimary;

      // 1. Volumetric downward light cone
      const coneW = 29 * e.scale;
      const coneG = ctx.createLinearGradient(headX, headY, headX, e.sy + 12 * e.scale);
      coneG.addColorStop(0.00, rgba(lampCol, 0.30 * fade));
      coneG.addColorStop(0.50, rgba(lampCol, 0.095 * fade));
      coneG.addColorStop(1.00, rgba(lampCol, 0));
      ctx.fillStyle = coneG;
      drawPerspectiveQuad(
        ctx,
        headX - 3.0 * e.scale, headY,
        headX + 3.0 * e.scale, headY,
        headX + coneW, e.sy + 12 * e.scale,
        headX - coneW, e.sy + 12 * e.scale
      );
      ctx.fill();

      // 2. Soft ground specular light pool + smooth wet-curb sheen (no zebra barcodes!)
      const poolG = ctx.createRadialGradient(headX, e.sy + 2 * e.scale, 1, headX, e.sy + 2 * e.scale, coneW * 1.02);
      poolG.addColorStop(0, rgba(lampCol, 0.24 * fade));
      poolG.addColorStop(1, rgba(lampCol, 0));
      ctx.fillStyle = poolG;
      drawEllipsePath(ctx, headX, e.sy + 2 * e.scale, coneW * 1.02, 8 * e.scale);
      ctx.fill();

      drawBakedWetReflectionSheen(ctx, headX, e.sy - 1 * e.scale, 7.5 * e.scale, 30 * e.scale, lampCol, 0.34 * fade);

      // 3. Crisp LED fixture optical bloom
      drawGlowSprite(ctx, headX, headY + 1 * e.scale, 13 * e.scale, lampCol, 0.76 * fade, 'lighter');
      ctx.fillStyle = rgba('#ffffff', 0.94);
      ctx.fillRect(headX - 2.2 * e.scale, headY + 0.4 * e.scale, 4.4 * e.scale, 1.5 * e.scale);
    }
  }
  ctx.restore();
}

// STATIC CACHE BUILDER (2× RETINA OFFSCREEN BACKDROP PER BIOME + BOSS)
// =========================================================================
function renderStaticBackdrop(ctx, lighting, profile, hasBoss) {
  drawStaticSky(ctx, lighting, profile, hasBoss);
  drawStaticHorizonSkyline(ctx, lighting, profile, hasBoss);
  drawStaticBoulevard(ctx, lighting, profile, hasBoss);
  drawStaticWetPuddlesAndReflections(ctx, lighting, profile);
  drawStaticStreetlampLighting(ctx, lighting, profile);

  // Lower wall trench shadow & base deck underfill
  const trenchGrad = ctx.createLinearGradient(0, FENCE_BASE_Y - 8, 0, PARAPET_TOP_Y + 4);
  trenchGrad.addColorStop(0, rgba('#04070c', 0.28));
  trenchGrad.addColorStop(0.45, '#101720');
  trenchGrad.addColorStop(1, '#070b10');
  ctx.fillStyle = trenchGrad;
  ctx.fillRect(0, FENCE_BASE_Y - 8, W, PARAPET_TOP_Y + 12 - (FENCE_BASE_Y - 8));

  ctx.fillStyle = '#0c121a';
  ctx.fillRect(0, PARAPET_TOP_Y, W, H - PARAPET_TOP_Y);
}

function getCachedBackdrop(lighting, profile, hasBoss) {
  const key = `${lighting.biome}|${hasBoss ? 1 : 0}`;
  const hit = STATIC_CACHE.get(key);
  if (hit) {
    STATIC_CACHE.delete(key);
    STATIC_CACHE.set(key, hit);
    return hit;
  }
  const surface = createOffscreenSurface(W * CACHE_SCALE, H * CACHE_SCALE);
  if (!surface) return null;
  surface.ctx.save();
  if (typeof surface.ctx.scale === 'function') {
    surface.ctx.scale(CACHE_SCALE, CACHE_SCALE);
  }
  renderStaticBackdrop(surface.ctx, lighting, profile, hasBoss);
  surface.ctx.restore();

  if (STATIC_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = STATIC_CACHE.keys().next().value;
    if (oldestKey !== undefined) STATIC_CACHE.delete(oldestKey);
  }
  STATIC_CACHE.set(key, surface.canvas);
  return surface.canvas;
}

// =========================================================================
// LIVE ANIMATED LAYERS (STREAMLINED <2.5ms BUDGET OVER CACHED 2× BACKDROP)
// =========================================================================
function drawLiveSkyAnimation(ctx, lighting, profile, time, reduced, hasBoss) {
  // 1. Volumetric Aurora Borealis Vertical Curtains
  if (!hasBoss && lighting.weather === 'aurora') {
    ctx.save();
    for (let s = 0; s < 16; s++) {
      const f = s / 15;
      const ax = 14 + f * (W - 28);
      const undulate = reduced ? 0 : Math.sin(time * 1.1 + f * 5.2) * 8;
      const baseY = 46 + Math.sin(f * Math.PI * 2.1 + 0.6) * 14 + undulate;
      const rayH = 28 + Math.sin(f * 7.4 + (reduced ? 0 : time * 1.5)) * 10;
      const col = s % 3 === 0 ? lighting.neonSecondary : lighting.neonPrimary;
      const alpha = (0.14 + 0.14 * Math.sin(f * Math.PI)) * (reduced ? 0.9 : 0.72 + 0.28 * Math.sin(time * 2.1 + s * 0.7));
      const rg = ctx.createLinearGradient(ax, baseY - rayH, ax, baseY + 6);
      rg.addColorStop(0, rgba(col, 0));
      rg.addColorStop(0.55, rgba(col, alpha));
      rg.addColorStop(0.88, rgba('#ffffff', alpha * 0.52));
      rg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = rg;
      ctx.fillRect(ax - 9, baseY - rayH, 18, rayH + 6);
    }
    ctx.restore();
  }

  // 2. Twinkling Stars (single save/restore, zero per-star state churn!)
  ctx.save();
  const starCap = hasBoss ? 0.36 : 0.78;
  for (let i = 0; i < STARS.length; i++) {
    const [sx, sy, sr, warm] = STARS[i];
    const tw = reduced ? 0.72 : 0.35 + 0.65 * Math.sin(time * 2.1 + i * 1.9);
    ctx.globalAlpha = tw * starCap;
    ctx.fillStyle = warm ? '#ffe8a8' : '#d8f4ff';
    ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }
  ctx.restore();

  // 3. Sweeping Volumetric Sky Searchlight Beams piercing clouds
  if (!reduced) {
    ctx.save();
    if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
    for (const [bx, col, spd, phase] of [
      [74,  lighting.neonPrimary,   0.52, 0.3],
      [286, lighting.neonSecondary, 0.45, 2.4],
      [182, lighting.keyLight,      0.34, 1.4],
    ]) {
      const ang = Math.sin(time * spd + phase) * 0.36;
      const topX = bx + Math.sin(ang) * 102;
      const beamG = ctx.createLinearGradient(bx, HORIZON_Y, topX, 4);
      beamG.addColorStop(0.0, rgba(col, 0.20));
      beamG.addColorStop(0.50, rgba(col, 0.065));
      beamG.addColorStop(1.0, rgba(col, 0));
      ctx.fillStyle = beamG;
      drawPerspectiveQuad(ctx, bx - 2.5, HORIZON_Y, bx + 2.5, HORIZON_Y, topX + 20, 4, topX - 20, 4);
      ctx.fill();
      drawGlowSprite(ctx, bx, HORIZON_Y - 2, 10, col, 0.32, 'lighter');
    }
    ctx.restore();
  }

  // 4. Pulsing Red Aviation Warning Beacons using smooth optical bloom (`drawGlowSprite`)
  const beacons = [
    [28, 28, 0.0], [68, 40, 1.1], [100, 60, 2.2],
    [258, 58, 0.7], [308, 26, 1.8], [344, 32, 2.9],
  ];
  for (let i = 0; i < beacons.length; i++) {
    const [bx, by, ph] = beacons[i];
    const pulse = reduced ? 0.8 : 0.20 + 0.80 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.4 + ph), 3);
    drawGlowSprite(ctx, bx, by, 6.5, '#ff3448', 0.62 * pulse, 'lighter');
    ctx.fillStyle = rgba('#ffd6da', 0.90 * pulse);
    ctx.fillRect(bx - 0.7, by - 0.7, 1.4, 1.4);
  }

  // 5. Subtle Animated Scanline Shimmer on Rooftop Holographic Ads
  if (!reduced) {
    ctx.save();
    for (let i = 0; i < SKYLINE_HOLO_ADS.length; i++) {
      const sg = SKYLINE_HOLO_ADS[i];
      const col = i % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary;
      const scanY = sg.y + ((time * (14 + i * 3) + i * 9) % sg.h);
      ctx.fillStyle = rgba('#ffffff', 0.34);
      ctx.fillRect(sg.x + 1, scanY, sg.w - 2, 1.4);
      ctx.fillStyle = rgba(col, 0.22);
      ctx.fillRect(sg.x + 1, scanY - 1.5, sg.w - 2, 4.4);
    }
    ctx.restore();
  }

  // 6. Bokeh-Lit Multi-Depth Aerial AV / Spinner Traffic Streams (zero per-AV gradient allocs!)
  if (profile.avTraffic && !reduced) {
    ctx.save();
    const priTrail = rgba(lighting.neonPrimary, 0.52);
    const secTrail = 'rgba(255, 70, 92, 0.52)';
    const priTail = rgba(lighting.neonPrimary, 0.18);
    const secTail = 'rgba(255, 70, 92, 0.18)';
    for (let i = 0; i < 6; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const lane = i % 3;
      const spd = (18 + lane * 14) + (i * 3.5);
      const raw = ((time * spd + i * 79) % (W + 84)) - 42;
      const ax = dir > 0 ? raw : W - raw;
      const ay = 44 + lane * 14 + (i > 2 ? 5 : 0);
      const trailLen = 12 + lane * 8;
      const col = dir > 0 ? lighting.neonPrimary : '#ff465c';
      const lw = 0.9 + lane * 0.45;

      ctx.lineWidth = lw;
      ctx.strokeStyle = dir > 0 ? priTail : secTail;
      ctx.beginPath();
      ctx.moveTo(ax - dir * trailLen * 0.45, ay);
      ctx.lineTo(ax - dir * trailLen, ay);
      ctx.stroke();

      ctx.strokeStyle = dir > 0 ? priTrail : secTrail;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - dir * trailLen * 0.5, ay);
      ctx.stroke();

      drawGlowSprite(ctx, ax, ay, 3.2 + lane * 1.4, col, 0.62, 'lighter');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ax - 0.7, ay - 0.6, 1.4, 1.2);
    }
    ctx.restore();
  }

  // 7. Storm Lightning Distant Branching Flash
  if ((lighting.weather === 'storm' || lighting.biome === 'doomsday') && !reduced) {
    const boltCycle = Math.sin(time * 1.9) * Math.sin(time * 7.3);
    if (boltCycle > 0.86) {
      const alpha = (boltCycle - 0.86) * 2.2;
      ctx.save();
      ctx.fillStyle = rgba(lighting.keyLight, Math.min(0.24, alpha));
      ctx.fillRect(0, 0, W, HORIZON_Y);
      const lx = 104 + ((Math.floor(time * 2) * 89) % 152);
      drawGlowSprite(ctx, lx, 34, 34, lighting.keyLight, Math.min(0.55, alpha * 2), 'lighter');
      ctx.strokeStyle = rgba('#ffffff', Math.min(0.90, alpha * 3.2));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx, 4);
      ctx.lineTo(lx - 7, 32);
      ctx.lineTo(lx + 4, 56);
      ctx.lineTo(lx - 5, 84);
      ctx.stroke();
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(lx - 7, 32);
      ctx.lineTo(lx - 17, 50);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// Precomputed projected puddle centers for ultra-fast live glints & muzzle bounce
const LIVE_PUDDLE_INDICES = Object.freeze([3, 5, 6]);

/**
 * Ultra-fast live wet-puddle animations (2-3 cheap animated glints + muzzle bounce).
 * Static puddle shapes & reflections are baked into the 2× cached backdrop!
 */
function drawLivePuddleGlints(ctx, lighting, profile, time, reduced, muzzleFlash) {
  const isRain = lighting.weather === 'rain' || lighting.weather === 'storm';

  // 1. Live Hero Muzzle-Flash warm specular bounce glints in nearest foreground puddles (2 sprites max!)
  if (muzzleFlash > 0.05) {
    const bounceAlpha = Math.min(0.28, muzzleFlash * 0.26);
    for (let i = 5; i <= 6; i++) {
      const pd = ROAD_PUDDLES[i];
      const sp = projectSpan(pd.wx, pd.wy, pd.rx, pd.ry);
      drawGlowSprite(ctx, sp.sx, sp.sy, Math.max(10, sp.rx * 0.72), '#ffd988', bounceAlpha, 'screen');
    }
  }

  if (reduced) return;

  // 2. 3 delicate animated raindrop ripples & subtle neon water shimmer glints (<0.2ms total!)
  ctx.save();
  for (let idx = 0; idx < LIVE_PUDDLE_INDICES.length; idx++) {
    const pd = ROAD_PUDDLES[LIVE_PUDDLE_INDICES[idx]];
    const sp = projectSpan(pd.wx, pd.wy, pd.rx, pd.ry);
    const fade = 1 - sp.fog * 0.65;
    if (fade <= 0.15) continue;

    // Gentle animated water shimmer filament
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + pd.seed);
    if (pulse > 0.25) {
      const col = pd.side < 0 ? lighting.neonPrimary : lighting.neonSecondary;
      const sway = Math.sin(time * 2.1 + pd.seed) * sp.rx * 0.14;
      const gw = sp.rx * (0.30 + 0.20 * pulse);
      ctx.fillStyle = rgba(col, 0.22 * pulse * fade);
      ctx.fillRect(sp.sx + sway - gw * 0.5, sp.sy - 0.5, gw, 1.1);
    }

    // Subtle raindrop expanding arc in rain/storm biomes
    if (isRain) {
      const cyc = (time * 1.05 + pd.seed * 0.13) % 1;
      const rxR = Math.max(1.2, sp.rx * (0.06 + cyc * 0.20));
      const ryR = Math.max(0.6, sp.ry * (0.06 + cyc * 0.16));
      const rpx = sp.sx + ((pd.seed % 11) - 5) * sp.scale;
      const rpy = sp.sy + ((pd.seed % 7) - 3) * 0.5 * sp.scale;
      ctx.strokeStyle = rgba('#d4f2ff', (1 - cyc) * 0.20 * fade);
      ctx.lineWidth = 0.6;
      drawEllipsePath(ctx, rpx, rpy, rxR, ryR, 0, 0.2, Math.PI * 0.8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Ultra-fast live streetlamp accents & car hazard blinkers.
 * Static volumetric cones, ground pools & fixtures are baked into the 2× cached backdrop!
 */
function drawLiveStreetlampAccents(ctx, lighting, profile, time, reduced) {
  if (reduced) return;

  // 1. Live animated amber hazard blinkers on abandoned cyber-sedans
  if (Math.sin(time * 5.2) > 0.1) {
    for (let i = 0; i < ABANDONED_CARS.length; i++) {
      const car = ABANDONED_CARS[i];
      const e = roadEdgesAtWorldY(car.wy);
      const bx = car.side < 0 ? e.left + 8 * e.scale : e.right - 8 * e.scale;
      const hx = bx - car.side * 8 * e.scale;
      const hy = e.sy - 4.2 * e.scale;
      drawGlowSprite(ctx, hx, hy, 7.5 * e.scale, '#ff9a24', 0.50 * (1 - e.fog * 0.5), 'lighter');
    }
  }

  // 2. Single subtly flickering cyberpunk right-flank streetlamp halo (keeps canyon alive at <0.1ms!)
  if (profile.streetLamps) {
    const flick = 0.5 + 0.5 * Math.sin(time * 19.5);
    if (flick > 0.65) {
      const e = roadEdgesAtWorldY(STREET_LAMP_WYS[1]);
      const baseX = e.right + 2 * e.scale;
      const headX = baseX - 23 * e.scale;
      const headY = e.sy - 49 * e.scale;
      const fade = 1 - e.fog * 0.62;
      drawGlowSprite(ctx, headX, headY + 1 * e.scale, 15 * e.scale, lighting.neonPrimary, 0.26 * (flick - 0.65) * 2.8 * fade, 'lighter');
    }
  }
}

function drawWallSearchlights(ctx, lighting, time, reduced, hasBoss) {
  // Long-range sweeping fortress searchlight beams washing across the boulevard kill-zone
  const sweep = reduced ? 0 : Math.sin(time * 0.85) * 36;
  const originY = FENCE_BASE_Y + 6;
  const targetY = FIELD_TOP_Y + 80;
  const beamCol = hasBoss ? '#ff7a64' : lighting.searchlight;

  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
  for (const [lx, dir] of [[76, -1], [284, 1]]) {
    const tipX = lx + sweep * dir + dir * 18;
    const beamGrad = ctx.createLinearGradient(lx, originY, tipX, targetY);
    beamGrad.addColorStop(0.00, rgba(beamCol, hasBoss ? 0.28 : 0.22));
    beamGrad.addColorStop(0.38, rgba(beamCol, hasBoss ? 0.12 : 0.085));
    beamGrad.addColorStop(0.78, rgba(beamCol, 0.025));
    beamGrad.addColorStop(1.00, rgba(beamCol, 0));
    ctx.fillStyle = beamGrad;
    drawPerspectiveQuad(ctx, lx - 8, originY, lx + 8, originY, tipX + 70, targetY, tipX - 70, targetY);
    ctx.fill();
  }
  ctx.restore();
}

function drawBackdropWeather(ctx, lighting, profile, time, reduced, hasBoss) {
  if (reduced) return;
  const w = lighting.weather;

  if (w === 'rain' || w === 'storm') {
    const count = w === 'storm' ? 24 : 16;
    ctx.save();
    ctx.strokeStyle = rgba(lerpColor('#c6e6ff', lighting.neonPrimary, 0.25), w === 'storm' ? 0.26 : 0.18);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const rx = ((i * 59 + time * (55 + (i % 3) * 18)) % (W + 24)) - 12;
      const ry = HORIZON_Y + ((i * 83 + time * (260 + (i % 4) * 45)) % (FENCE_BASE_Y - HORIZON_Y));
      const len = 9 + (i % 3) * 4;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 2.6, ry + len);
    }
    ctx.stroke();
    ctx.restore();
  } else if (w === 'snow') {
    ctx.save();
    ctx.fillStyle = 'rgba(226, 248, 255, 0.56)';
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const fx = ((i * 53 + Math.sin(time * 1.4 + i) * 14 + time * 14) % W + W) % W;
      const fy = HORIZON_Y + ((i * 71 + time * (28 + (i % 3) * 12)) % (FENCE_BASE_Y - HORIZON_Y));
      const r = 1.0 + (i % 3) * 0.55;
      ctx.moveTo(fx + r, fy);
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  } else if (w === 'embers' || w === 'spores') {
    ctx.save();
    const col = w === 'embers' ? '#ff8e3c' : lighting.neonPrimary;
    ctx.fillStyle = rgba(col, 0.52);
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const fx = ((i * 67 + Math.sin(time * 2.0 + i * 1.3) * 18) % W + W) % W;
      const fy = FENCE_BASE_Y - ((i * 49 + time * (24 + (i % 3) * 10)) % (FENCE_BASE_Y - HORIZON_Y));
      const r = 1.1 + (i % 2) * 0.7;
      ctx.moveTo(fx + r, fy);
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  if (profile.flank === 'harbor_dock') {
    ctx.save();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.28);
    ctx.lineWidth = 1.0;
    const shift = (time * 16) % 28;
    ctx.beginPath();
    for (let wy = 70; wy <= 390; wy += 48) {
      const e = roadEdgesAtWorldY(wy);
      const ry = e.sy + shift * 0.25;
      if (e.left > 28) {
        ctx.moveTo(6, ry);
        ctx.quadraticCurveTo(16, ry - 2, 26, ry);
      }
      if (W - e.right > 28) {
        ctx.moveTo(W - 26, ry);
        ctx.quadraticCurveTo(W - 16, ry - 2, W - 6, ry);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  if (hasBoss) {
    const pulse = 0.08 + 0.04 * Math.sin(time * 2.4);
    const wash = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y);
    wash.addColorStop(0, `rgba(220, 34, 58, ${pulse.toFixed(3)})`);
    wash.addColorStop(1, 'rgba(180, 24, 42, 0.02)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y - HORIZON_Y);
  }
}

// =========================================================================
// ELEVATED RAMPART FOREGROUND (PBR CONCRETE WALL, BUTTRESSES, WING-BASTIONS)
// =========================================================================
function drawLowerPerimeterFence(ctx, ratio, wallSkills, lighting, time, reduced, fireMoatActive = false) {
  // Street-level reinforced steel & plasma/electric perimeter fence at sy = 520..534
  // Drawn AFTER ground enemies so feet/boots tuck realistically behind street barricade!
  const baseY = FENCE_BASE_Y; // 530
  const railTopY = baseY - 10; // 520
  const critical = ratio <= 0.35;
  const damaged = ratio <= 0.65;
  const hasElecFence = wallSkills.has('electric_fence');
  const hasFireMoat = fireMoatActive || wallSkills.has('fire_moat');

  ctx.save();
  // Deep street-trench contact shadow beneath perimeter barricade
  const baseSh = ctx.createLinearGradient(0, baseY - 5, 0, baseY + 5);
  baseSh.addColorStop(0, 'rgba(0, 0, 0, 0)');
  baseSh.addColorStop(0.55, 'rgba(2, 4, 8, 0.68)');
  baseSh.addColorStop(1, 'rgba(2, 4, 8, 0.88)');
  ctx.fillStyle = baseSh;
  ctx.fillRect(0, baseY - 5, W, 10);

  // Integrated Fire Moat trench grate & molten thermal nozzles along fence base (`sy = 526..534`)
  if (hasFireMoat) {
    const moatFlick = reduced ? 0.85 : (0.72 + 0.28 * Math.sin(time * 13.5));
    const moatG = ctx.createLinearGradient(0, baseY - 10, 0, baseY + 4);
    moatG.addColorStop(0.0, 'rgba(255, 92, 24, 0)');
    moatG.addColorStop(0.55, `rgba(255, 98, 28, ${(0.34 * moatFlick).toFixed(3)})`);
    moatG.addColorStop(1.0, `rgba(255, 196, 68, ${(0.48 * moatFlick).toFixed(3)})`);
    ctx.fillStyle = moatG;
    ctx.fillRect(0, baseY - 10, W, 14);

    // Scorched thermal trench grate slots & glowing igniter vents
    ctx.fillStyle = '#180c09';
    ctx.fillRect(8, baseY - 2.5, W - 16, 4.5);
    ctx.fillStyle = `rgba(255, 134, 36, ${(0.82 * moatFlick).toFixed(3)})`;
    for (let nx = 18; nx < W - 18; nx += 24) {
      ctx.fillRect(nx, baseY - 1.5, 12, 2.2);
      drawGlowSprite(ctx, nx + 6, baseY - 2.5, 10, '#ff6a20', 0.36 * moatFlick, 'lighter');
    }
  }

  // Glowing horizontal plasma / high-voltage laser-wire strands between stanchions
  const wireCol = hasElecFence
    ? '#6cf4ff'
    : critical ? '#ff4c36' : lighting.neonPrimary;
  const flicker = reduced ? 0.85 : (critical ? (0.35 + 0.65 * Math.abs(Math.sin(time * 18))) : (0.76 + 0.24 * Math.sin(time * 6)));

  for (const wy of [railTopY + 1.8, railTopY + 6.0]) {
    ctx.strokeStyle = rgba(wireCol, 0.34 * flicker);
    ctx.lineWidth = hasElecFence ? 4.8 : 3.4;
    ctx.beginPath();
    ctx.moveTo(0, wy);
    if (hasElecFence && !reduced) {
      for (let x = 16; x <= W; x += 16) {
        ctx.lineTo(x, wy + Math.sin(time * 30 + x * 0.4) * 1.7);
      }
    } else {
      ctx.lineTo(W, wy);
    }
    ctx.stroke();

    ctx.strokeStyle = rgba(hasElecFence ? '#fff4b0' : '#e8fcff', 0.88 * flicker);
    ctx.lineWidth = hasElecFence ? 1.25 : 0.9;
    ctx.stroke();
  }

  // Armored angled steel barricade stanchion posts across street width
  for (let px = 14; px < W; px += 36) {
    const pg = ctx.createLinearGradient(px - 4, railTopY - 2, px + 4, baseY + 2);
    pg.addColorStop(0, critical ? '#7c5a52' : '#8096a6');
    pg.addColorStop(0.5, critical ? '#483430' : '#3a4a56');
    pg.addColorStop(1, '#10161e');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(px - 3.2, railTopY - 1.5);
    ctx.lineTo(px + 3.2, railTopY - 1.5);
    ctx.lineTo(px + 4.8, baseY + 2);
    ctx.lineTo(px - 4.8, baseY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#080c12';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    const emitterCol = hasElecFence ? '#8ef6ff' : (critical ? '#ff4a36' : lighting.neonPrimary);
    drawGlowSprite(ctx, px, railTopY - 1.2, hasElecFence ? 6.2 : 4.5, emitterCol, 0.72 * flicker, 'lighter');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, railTopY - 1.2, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Low armored street blast-curb skirt at trench foot
  const skirtG = ctx.createLinearGradient(0, baseY - 1.5, 0, baseY + 4.5);
  skirtG.addColorStop(0, hasFireMoat ? '#6c3824' : critical ? '#6a4840' : '#4a5c6c');
  skirtG.addColorStop(1, '#10161e');
  ctx.fillStyle = skirtG;
  ctx.fillRect(0, baseY - 1.5, W, 6);
  ctx.fillStyle = rgba(hasFireMoat ? '#ff8a3c' : damaged ? '#ff8a4c' : lighting.rimColor, 0.46);
  ctx.fillRect(0, baseY - 1.5, W, 1.1);
  ctx.restore();
}

/**
 * Renders the STATIC compressed brutalist concrete fortress cliff face, tapering
 * downward armored buttresses, clean beveled parapet (Wall HP bar moved below Hero!),
 * brushed titanium gunmetal command deck, and foreground flanking rampart wing-bastions!
 * Baked into a 2× Retina offscreen cache per (biome, damageTier, armor, boss).
 */
function renderStaticRampartSurface(ctx, damageTier, hasArmor, lighting, hasBoss) {
  const biomeSeed = seedFromString(lighting.biome);
  const concreteTex = getConcreteTexture(biomeSeed + 101);
  const metalTex = getMetalDeckTexture(biomeSeed + 202);
  const severe = damageTier >= 3;
  const critical = damageTier >= 2;
  const damaged = damageTier >= 1;

  // -------------------------------------------------------------------------
  // A. COMPRESSED BRUTALIST FORTRESS CLIFF WALL & BUTTRESSES (sy = 528..548)
  // -------------------------------------------------------------------------
  const wallTopY = FENCE_BASE_Y - 2; // 528 (street trench foot)
  const wallBotY = PARAPET_TOP_Y + 2; // 548 (under overhanging parapet)
  const wallH = wallBotY - wallTopY; // 20px

  ctx.save();
  // Base recessed brutalist wall vertical drop gradient
  const wallG = ctx.createLinearGradient(0, wallTopY, 0, wallBotY);
  if (critical) {
    wallG.addColorStop(0.00, '#2a1d1c');
    wallG.addColorStop(0.42, '#3d2a28');
    wallG.addColorStop(0.80, '#221616');
    wallG.addColorStop(1.00, '#0d0808');
  } else if (damaged) {
    wallG.addColorStop(0.00, '#2b3640');
    wallG.addColorStop(0.42, '#42505e');
    wallG.addColorStop(0.80, '#242e38');
    wallG.addColorStop(1.00, '#0c1118');
  } else {
    wallG.addColorStop(0.00, hasArmor ? '#30404e' : '#2a3744');
    wallG.addColorStop(0.42, hasArmor ? '#4f6478' : '#455768');
    wallG.addColorStop(0.80, '#24303c');
    wallG.addColorStop(1.00, '#0c121a');
  }
  ctx.fillStyle = wallG;
  ctx.fillRect(0, wallTopY, W, wallH);

  // Apply pixel-level poured concrete texture (`getConcreteTexture`) with vertical rain grime!
  if (concreteTex) {
    fillTextureTiled(ctx, concreteTex, 0, wallTopY, W, wallH, 0.34, 0.72, 0.72, 'source-over', 8, 12);
    fillTextureTiled(ctx, concreteTex, 0, wallTopY, W, wallH, 0.44, 0.72, 0.72, 'overlay', 8, 12);
  }

  // Deep dark ambient occlusion shadow recessed down in the street trench foot
  const trenchAO = ctx.createLinearGradient(0, wallTopY, 0, wallTopY + 7);
  trenchAO.addColorStop(0, 'rgba(3, 5, 10, 0.76)');
  trenchAO.addColorStop(1, 'rgba(3, 5, 10, 0)');
  ctx.fillStyle = trenchAO;
  ctx.fillRect(0, wallTopY, W, 7);

  // Recessed armored wall bays & concrete expansion seams
  for (let x = 0; x < W; x += 28) {
    ctx.fillStyle = 'rgba(4, 7, 12, 0.60)';
    ctx.fillRect(x, wallTopY, 1.6, wallH);
    ctx.fillStyle = 'rgba(186, 220, 246, 0.10)';
    ctx.fillRect(x + 1.8, wallTopY, 0.9, wallH);
  }
  // Compact industrial inspection ladders descending the shadowed bays at x = 106 and x = 250
  for (const lx of [106, 250]) {
    ctx.fillStyle = 'rgba(8, 12, 18, 0.75)';
    ctx.fillRect(lx, wallTopY + 1.5, 1.0, wallH - 3);
    ctx.fillRect(lx + 4.5, wallTopY + 1.5, 1.0, wallH - 3);
    ctx.fillStyle = 'rgba(140, 174, 200, 0.26)';
    for (let ry = wallTopY + 3.5; ry < wallBotY - 3; ry += 3.2) {
      ctx.fillRect(lx + 0.8, ry, 3.8, 0.8);
    }
  }
  // Recessed drainage sluice grates along compressed wall face
  for (const vx of [46, 176, 308]) {
    ctx.fillStyle = '#070b11';
    ctx.fillRect(vx, wallTopY + 6, 8, 4.2);
    ctx.fillStyle = 'rgba(150, 186, 212, 0.18)';
    ctx.fillRect(vx, wallTopY + 10.2, 8, 0.8);
  }

  // 6 MASSIVE PERSPECTIVE ARMORED BUTTRESS PILLARS plunging downward into street trench!
  const buttresses = [
    { x: 18,  wTop: 11, wBot: 20, pod: false },
    { x: 76,  wTop: 14, wBot: 25, pod: true },
    { x: 134, wTop: 10, wBot: 17, pod: false },
    { x: 226, wTop: 10, wBot: 17, pod: false },
    { x: 284, wTop: 14, wBot: 25, pod: true },
    { x: 342, wTop: 11, wBot: 20, pod: false },
  ];
  for (let i = 0; i < buttresses.length; i++) {
    const b = buttresses[i];
    const bTopY = FENCE_BASE_Y - 5; // sy = 525 behind perimeter rail
    const bBotY = PARAPET_TOP_Y + 2; // sy = 548 under overhanging parapet lip
    const dir = b.x < VANISH_X ? -1 : 1;
    const topX = b.x - dir * 2.4;
    const botX = b.x + dir * 2.0;

    // Deep cast flank shadow on shadowed concrete bay beside buttress
    ctx.fillStyle = 'rgba(2, 4, 8, 0.62)';
    drawPerspectiveQuad(
      ctx,
      topX - b.wTop * 0.56, bTopY + 2,
      topX + b.wTop * 0.56, bTopY + 2,
      botX + b.wBot * 0.64, bBotY,
      botX - b.wBot * 0.64, bBotY
    );
    ctx.fill();

    // Main beveled concrete/steel buttress pier with 3-facet shading
    ctx.save();
    drawPerspectiveQuad(
      ctx,
      topX - b.wTop * 0.5, bTopY,
      topX + b.wTop * 0.5, bTopY,
      botX + b.wBot * 0.5, bBotY,
      botX - b.wBot * 0.5, bBotY
    );
    const bg = ctx.createLinearGradient(botX - b.wBot * 0.5, bBotY, botX + b.wBot * 0.5, bBotY);
    bg.addColorStop(0.00, '#131a22');
    bg.addColorStop(0.28, critical ? '#6a4b44' : (hasArmor ? '#7a94a8' : '#64798a'));
    bg.addColorStop(0.55, critical ? '#503732' : (hasArmor ? '#5b7285' : '#4a5d6c'));
    bg.addColorStop(1.00, '#0f151d');
    ctx.fillStyle = bg;
    ctx.fill();
    if (concreteTex && safeClip(ctx)) {
      fillTextureTiled(ctx, concreteTex, botX - b.wBot, bTopY, b.wBot * 2, bBotY - bTopY, 0.38, 0.6, 0.6, 'overlay', i * 17, 0);
    }
    ctx.restore();

    // Crisp vertical buttress edge bevels
    ctx.strokeStyle = '#070b10';
    ctx.lineWidth = 1.05;
    drawPerspectiveQuad(
      ctx,
      topX - b.wTop * 0.5, bTopY,
      topX + b.wTop * 0.5, bTopY,
      botX + b.wBot * 0.5, bBotY,
      botX - b.wBot * 0.5, bBotY
    );
    ctx.stroke();

    // Highlight spine running vertically down buttress ridge
    ctx.strokeStyle = rgba(critical ? '#d08874' : lighting.rimColor, 0.34);
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(topX - dir * b.wTop * 0.22, bTopY + 1);
    ctx.lineTo(botX - dir * b.wBot * 0.22, bBotY - 1);
    ctx.stroke();

    // Armored horizontal tie-strap across buttress shaft
    ctx.fillStyle = 'rgba(10, 15, 22, 0.68)';
    const midY = (bTopY + bBotY) * 0.5;
    const midW = (b.wTop + b.wBot) * 0.5;
    const midX = (topX + botX) * 0.5;
    ctx.fillRect(midX - midW * 0.48, midY - 0.9, midW * 0.96, 1.9);

    // Searchlight armored emitter housing pod on main buttresses (x = 76 & 284)
    if (b.pod) {
      rRect(ctx, midX - 6.0, bTopY + 2.5, 12, 6.5, 1.8);
      ctx.fillStyle = '#18222c';
      ctx.fill();
      ctx.strokeStyle = '#090d12';
      ctx.lineWidth = 0.95;
      ctx.stroke();
    }
  }

  // HEAVY AMBIENT OCCLUSION OVERHANG SHADOW directly beneath the projecting parapet!
  const overhangShadow = ctx.createLinearGradient(0, PARAPET_TOP_Y - 11, 0, PARAPET_TOP_Y + 2);
  overhangShadow.addColorStop(0.00, 'rgba(2, 4, 8, 0)');
  overhangShadow.addColorStop(0.45, 'rgba(2, 4, 8, 0.64)');
  overhangShadow.addColorStop(0.80, 'rgba(2, 4, 8, 0.88)');
  overhangShadow.addColorStop(1.00, 'rgba(2, 4, 8, 0.98)');
  ctx.fillStyle = overhangShadow;
  ctx.fillRect(0, PARAPET_TOP_Y - 11, W, 13);

  // Cantilevered machicolation corbel brackets supporting the overhanging battlement lip!
  for (let mx = 34; mx < W; mx += 44) {
    ctx.fillStyle = '#0b1017';
    ctx.beginPath();
    ctx.moveTo(mx - 6.0, PARAPET_TOP_Y + 1);
    ctx.lineTo(mx + 6.0, PARAPET_TOP_Y + 1);
    ctx.lineTo(mx + 3.6, PARAPET_TOP_Y - 7.5);
    ctx.lineTo(mx - 3.6, PARAPET_TOP_Y - 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2c3946';
    ctx.fillRect(mx - 3.0, PARAPET_TOP_Y - 6.8, 6.0, 1.6);
    ctx.fillStyle = rgba(lighting.rimColor, 0.30);
    ctx.fillRect(mx - 2.8, PARAPET_TOP_Y - 6.8, 5.6, 0.8);
  }
  ctx.restore();

  // -------------------------------------------------------------------------
  // B. COMPRESSED POURED-CONCRETE & TITANIUM PARAPET (sy = 546..564)
  //    Clean architectural lip behind Hero's upper torso (Wall HP bar now below Hero!)
  // -------------------------------------------------------------------------
  const topY = PARAPET_TOP_Y; // 546
  const botY = PARAPET_BOT_Y; // 564

  ctx.save();
  // 1. Main 3D Beveled Brutalist Concrete & Titanium Parapet Cap (sy = 546..556)
  const capH = 10;
  const topSlabG = ctx.createLinearGradient(0, topY, 0, topY + capH);
  if (critical) {
    topSlabG.addColorStop(0.00, '#8e6a60');
    topSlabG.addColorStop(0.32, '#58403c');
    topSlabG.addColorStop(1.00, '#2e201e');
  } else if (damaged) {
    topSlabG.addColorStop(0.00, '#96a6b2');
    topSlabG.addColorStop(0.32, '#5c6c7a');
    topSlabG.addColorStop(1.00, '#303c46');
  } else {
    topSlabG.addColorStop(0.00, hasArmor ? '#c8dae6' : '#aebfce');
    topSlabG.addColorStop(0.30, hasArmor ? '#7890a4' : '#667a8a');
    topSlabG.addColorStop(1.00, '#303e4c');
  }
  ctx.fillStyle = topSlabG;
  ctx.fillRect(0, topY, W, capH);

  // Apply rain-slicked concrete texture across the parapet cap!
  if (concreteTex) {
    fillTextureTiled(ctx, concreteTex, 0, topY, W, capH, 0.30, 0.65, 0.65, 'source-over', 16, 4);
    fillTextureTiled(ctx, concreteTex, 0, topY, W, capH, 0.42, 0.65, 0.65, 'overlay', 16, 4);
  }

  // Crisp sky-lit wet rim bevel along outer parapet crest (sy = 546)
  ctx.fillStyle = critical ? '#d49a8a' : lerpColor('#eaf6ff', lighting.keyLight, 0.24);
  ctx.fillRect(0, topY, W, hasArmor ? 2.2 : 1.8);

  // Flush armored expansion joints & bolted titanium cap plates across the clean parapet
  for (let px = 36; px < W - 20; px += 48) {
    ctx.fillStyle = 'rgba(8, 12, 18, 0.55)';
    ctx.fillRect(px, topY + 2, 1.4, capH - 2);
    ctx.fillStyle = 'rgba(204, 232, 250, 0.16)';
    ctx.fillRect(px + 1.5, topY + 2, 0.8, capH - 2);
  }

  // Raised Armored Concrete Battlement Merlon Shoulders flanking the central embrasure!
  const merlons = [
    [0, 34], [46, 68], [246, 68], [326, 34],
  ];
  for (let i = 0; i < merlons.length; i++) {
    const [mx, mw] = merlons[i];
    ctx.save();
    rRect(ctx, mx + 0.5, topY - 4.5, mw - 1, 8.8, 2.0);
    const mg = ctx.createLinearGradient(mx, topY - 4.5, mx, topY + 4.3);
    mg.addColorStop(0.00, critical ? '#9e7a70' : (hasArmor ? '#d4e6f2' : '#b8cad6'));
    mg.addColorStop(0.45, critical ? '#5e4540' : '#667b8c');
    mg.addColorStop(1.00, '#24303a');
    ctx.fillStyle = mg;
    ctx.fill();
    if (concreteTex && safeClip(ctx)) {
      fillTextureTiled(ctx, concreteTex, mx, topY - 4.5, mw, 9, 0.36, 0.55, 0.55, 'overlay', i * 23, 0);
    }
    ctx.restore();

    rRect(ctx, mx + 0.5, topY - 4.5, mw - 1, 8.8, 2.0);
    ctx.strokeStyle = '#0b1117';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Recessed glowing Cyberpunk tactical strip embedded on merlon crest
    const ledCol = critical ? '#ff4636' : lighting.neonPrimary;
    ctx.fillStyle = rgba(ledCol, 0.82);
    ctx.fillRect(mx + 6, topY - 2.6, Math.max(8, mw - 12), 1.4);
    // Steel corner bolts
    ctx.fillStyle = '#151f27';
    ctx.fillRect(mx + 3, topY + 1.0, 1.8, 1.8);
    ctx.fillRect(mx + mw - 4.8, topY + 1.0, 1.8, 1.8);
  }

  // Central Hero Firing Embrasure Notch (x = 122..238) framing Hero's silhouette & line of fire
  ctx.fillStyle = '#18222c';
  ctx.fillRect(122, topY - 0.8, 116, 6.2);
  ctx.strokeStyle = rgba(lighting.keyLight, 0.68);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(124, topY + 0.5);
  ctx.lineTo(236, topY + 0.5);
  ctx.stroke();
  ctx.fillStyle = rgba(lighting.neonPrimary, 0.70);
  for (let tx = 132; tx <= 228; tx += 12) {
    const tall = tx === 180 ? 3.2 : 1.8;
    ctx.fillRect(tx - 0.5, topY + 1.4, 1.1, tall);
  }

  // 2. Weathered Tactical Caution Chevron Trim Strip (sy = 554.5..558.3)
  const bandY = topY + 8.5;
  const bandH = 3.8;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, bandY, W, bandH);
  const bandClipped = safeClip(ctx);
  ctx.fillStyle = '#12181f';
  ctx.fillRect(0, bandY, W, bandH);
  ctx.fillStyle = critical ? '#d85032' : damaged ? '#cf9438' : '#e6b83e';
  const startX = bandClipped ? -10 : 0;
  const endX = bandClipped ? W + 16 : W - 12;
  for (let sx = startX; sx < endX; sx += 18) {
    ctx.beginPath();
    ctx.moveTo(sx, bandY + bandH);
    ctx.lineTo(sx + 8, bandY + bandH);
    ctx.lineTo(sx + 12, bandY);
    ctx.lineTo(sx + 4, bandY);
    ctx.closePath();
    ctx.fill();
  }
  if (concreteTex) {
    fillTextureTiled(ctx, concreteTex, 0, bandY, W, bandH, 0.36, 0.5, 0.5, 'multiply', 4, 9);
  }
  ctx.restore();

  // 3. Inner Shadowed Vertical Parapet Step Down to Command Deck (sy = 558.3..565)
  const innerG = ctx.createLinearGradient(0, bandY + bandH, 0, botY + 1.5);
  innerG.addColorStop(0, '#2a3742');
  innerG.addColorStop(0.55, '#172028');
  innerG.addColorStop(1, '#090e14');
  ctx.fillStyle = innerG;
  ctx.fillRect(0, bandY + bandH, W, botY + 1.5 - (bandY + bandH));

  // Inner parapet recessed neon LED strip washing onto deck step
  ctx.fillStyle = rgba(critical ? '#ff4636' : lighting.neonPrimary, 0.48);
  ctx.fillRect(30, botY - 1.4, W - 60, 1.4);

  // 4. Progressive 3-Tier Concrete Fracture Cracks, Spall Craters & Exposed Rebar (<70% / <40% / <20%)
  if (damaged) {
    // Tier 1 (<70%): crisp primary fractures on parapet flanks & drop wall
    // Tier 2 (<40%): deep branching webs, spall craters & exposed steel rebar
    // Tier 3 (<20%): catastrophic structural splits & glowing crimson/amber stress fissures
    const fractures = [
      // Tier 1 (<70%) — 4 crisp branching cracks
      { tier: 1, glow: false, main: [[56, topY - 4.2], [61, topY - 0.8], [58, topY + 3.2], [63, bandY + 2.8]], forks: [[[61, topY - 0.8], [67, topY + 1.2]]] },
      { tier: 1, glow: false, main: [[298, topY - 4.2], [293, topY - 0.5], [297, topY + 3.6], [292, bandY + 2.4]], forks: [[[293, topY - 0.5], [286, topY + 1.6]]] },
      { tier: 1, glow: false, main: [[102, topY + 0.8], [106, bandY + 0.6], [103, bandY + 4.4], [108, botY - 0.6]], forks: [[[106, bandY + 0.6], [113, bandY + 2.2]]] },
      { tier: 1, glow: false, main: [[254, topY + 0.6], [249, bandY + 0.8], [253, bandY + 4.6], [248, botY - 0.6]], forks: [[[249, bandY + 0.8], [242, bandY + 2.6]]] },
      // Tier 2 (<40%) — 5 deep cross-parapet + wall-face fracture webs
      { tier: 2, glow: true, main: [[22, topY - 4.0], [26, topY + 1.2], [21, bandY + 3.2], [27, botY - 0.5]], forks: [[[26, topY + 1.2], [33, topY + 3.8]], [[21, bandY + 3.2], [14, botY - 1.2]]] },
      { tier: 2, glow: true, main: [[336, topY - 4.0], [331, topY + 1.4], [337, bandY + 3.4], [330, botY - 0.5]], forks: [[[331, topY + 1.4], [324, topY + 4.2]], [[337, bandY + 3.4], [344, botY - 1.0]]] },
      { tier: 2, glow: true, main: [[138, wallTopY + 3], [144, topY - 2.0], [140, topY + 4.0], [147, bandY + 3.6], [142, botY - 0.4]], forks: [[[140, topY + 4.0], [132, bandY + 1.4]]] },
      { tier: 2, glow: true, main: [[220, wallTopY + 4], [215, topY - 1.8], [219, topY + 4.2], [212, bandY + 3.4], [217, botY - 0.4]], forks: [[[219, topY + 4.2], [228, bandY + 1.6]]] },
      { tier: 2, glow: false, main: [[78, wallTopY + 2], [82, wallTopY + 9], [77, topY - 1.2], [84, topY + 3.8]], forks: [[[82, wallTopY + 9], [89, wallTopY + 12]]] },
      // Tier 3 (<20%) — 5 catastrophic fissures + central embrasure shatter
      { tier: 3, glow: true, main: [[176, wallTopY + 2], [181, topY - 1.0], [174, topY + 4.6], [182, bandY + 3.8], [177, botY - 0.2]], forks: [[[174, topY + 4.6], [165, bandY + 2.0]], [[182, bandY + 3.8], [192, botY - 1.0]]] },
      { tier: 3, glow: true, main: [[120, topY - 3.6], [125, topY + 2.4], [118, bandY + 3.6], [126, botY - 0.3]], forks: [[[125, topY + 2.4], [131, topY + 5.0]]] },
      { tier: 3, glow: true, main: [[238, topY - 3.6], [233, topY + 2.6], [240, bandY + 3.8], [232, botY - 0.3]], forks: [[[233, topY + 2.6], [226, topY + 4.8]]] },
      { tier: 3, glow: true, main: [[280, wallTopY + 2], [275, wallTopY + 9], [282, topY - 1.4], [274, topY + 4.8], [280, botY - 0.4]], forks: [[[275, wallTopY + 9], [267, wallTopY + 13]]] },
      { tier: 3, glow: true, main: [[44, topY - 1.0], [50, bandY + 1.8], [43, botY - 0.4]], forks: [[[50, bandY + 1.8], [58, botY - 1.2]]] },
    ];

    const traceLine = (pts, ox = 0, oy = 0) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0] + ox, pts[j][1] + oy);
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < fractures.length; i++) {
      const f = fractures[i];
      if (f.tier > damageTier) continue;
      const coreW = severe ? (f.tier === 1 ? 1.8 : 2.3) : critical ? 1.75 : 1.35;

      // Chipped concrete upper highlight rim (gives razor-sharp 3D relief!)
      traceLine(f.main, 0.75, -0.55);
      ctx.strokeStyle = severe ? 'rgba(232, 206, 198, 0.34)' : 'rgba(218, 234, 246, 0.30)';
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Deep shadowed concrete fracture trench
      traceLine(f.main, 0, 0);
      ctx.strokeStyle = '#07090e';
      ctx.lineWidth = coreW;
      ctx.stroke();

      // Secondary hairline branch forks
      for (let k = 0; k < f.forks.length; k++) {
        traceLine(f.forks[k], 0.5, -0.4);
        ctx.strokeStyle = 'rgba(214, 230, 242, 0.22)';
        ctx.lineWidth = 0.55;
        ctx.stroke();
        traceLine(f.forks[k], 0, 0);
        ctx.strokeStyle = '#090c12';
        ctx.lineWidth = Math.max(0.85, coreW * 0.62);
        ctx.stroke();
      }

      // Glowing structural stress ember inside deep fissures (<40% subtle amber, <20% intense molten red-orange)
      if ((severe || (critical && f.glow))) {
        traceLine(f.main, 0, 0);
        ctx.strokeStyle = severe ? 'rgba(255, 76, 42, 0.88)' : 'rgba(255, 118, 46, 0.56)';
        ctx.lineWidth = severe ? 0.95 : 0.68;
        ctx.stroke();
      }
    }

    // Spalled concrete craters + exposed dark steel rebar rods at <40% (2 craters) and <20% (5 craters)
    if (critical) {
      const spalls = severe
        ? [[60, topY + 2.8, 9.5, 4.6], [142, topY + 3.4, 11.0, 5.0], [178, topY + 3.8, 12.0, 5.2], [218, topY + 3.4, 10.5, 4.8], [295, topY + 2.8, 9.5, 4.6]]
        : [[60, topY + 2.8, 8.2, 4.0], [295, topY + 2.8, 8.2, 4.0]];
      for (let i = 0; i < spalls.length; i++) {
        const [sx, sy, sw, sh] = spalls[i];
        ctx.fillStyle = '#0b0e14';
        ctx.beginPath();
        ctx.moveTo(sx - sw * 0.5, sy);
        ctx.lineTo(sx - sw * 0.22, sy - sh * 0.55);
        ctx.lineTo(sx + sw * 0.34, sy - sh * 0.42);
        ctx.lineTo(sx + sw * 0.52, sy + sh * 0.12);
        ctx.lineTo(sx + sw * 0.16, sy + sh * 0.55);
        ctx.lineTo(sx - sw * 0.36, sy + sh * 0.44);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(208, 224, 236, 0.28)';
        ctx.lineWidth = 0.65;
        ctx.stroke();

        // Exposed ribbed steel rebar bars spanning the concrete crater!
        ctx.strokeStyle = '#607484';
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.moveTo(sx - sw * 0.42, sy - 0.7);
        ctx.lineTo(sx + sw * 0.42, sy - 0.4);
        ctx.moveTo(sx - sw * 0.30, sy + 1.1);
        ctx.lineTo(sx + sw * 0.34, sy + 1.3);
        ctx.stroke();

        if (severe) {
          ctx.fillStyle = 'rgba(255, 84, 38, 0.38)';
          ctx.fillRect(sx - sw * 0.25, sy - 0.9, sw * 0.5, 1.8);
        }
      }
    }
  }
  ctx.restore();

  // -------------------------------------------------------------------------
  // C. BRUSHED TITANIUM & DIAMOND-PLATE COMMAND DECK (sy = 564..640)
  // -------------------------------------------------------------------------
  const deckTop = PARAPET_BOT_Y;
  const deckH = H - deckTop;
  const padCenterY = DECK_HERO_Y - 4; // 600 — frames Hero boots cleanly above bottom Wall HP bar (y=626)!

  ctx.save();
  // Base dark wet gunmetal floor gradient
  const deckG = ctx.createLinearGradient(0, deckTop, 0, H);
  deckG.addColorStop(0.00, '#141e28');
  deckG.addColorStop(0.32, '#1b2733');
  deckG.addColorStop(0.72, '#121a23');
  deckG.addColorStop(1.00, '#090e14');
  ctx.fillStyle = deckG;
  ctx.fillRect(0, deckTop, W, deckH);

  // TRUE PIXEL-TEXTURED BRUSHED GUNMETAL / DIAMOND-PLATE STEEL (`getMetalDeckTexture`)!
  if (metalTex) {
    fillTextureTiled(ctx, metalTex, 0, deckTop, W, deckH, 0.54, 0.82, 0.62, 'source-over', 0, 0);
    fillTextureTiled(ctx, metalTex, 0, deckTop, W, deckH, 0.38, 0.82, 0.62, 'overlay', 0, 0);
  }

  // Deep shadow cast by parapet step onto front edge of deck
  const stepSh = ctx.createLinearGradient(0, deckTop, 0, deckTop + 11);
  stepSh.addColorStop(0, 'rgba(2, 4, 8, 0.72)');
  stepSh.addColorStop(1, 'rgba(2, 4, 8, 0)');
  ctx.fillStyle = stepSh;
  ctx.fillRect(0, deckTop, W, 11);

  // Perspective Steel Floor Plating Seams diverging cleanly from vanishX
  ctx.strokeStyle = 'rgba(6, 10, 16, 0.58)';
  ctx.lineWidth = 1.3;
  for (const y of [deckTop + 14, deckTop + 34, deckTop + 56]) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(W - 24, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(144, 198, 228, 0.14)';
  ctx.lineWidth = 0.8;
  for (const y of [deckTop + 15, deckTop + 35, deckTop + 57]) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(W - 24, y);
    ctx.stroke();
  }
  for (const topX of [52, 116, 180, 244, 308]) {
    const spread = (topX - VANISH_X) * 1.22;
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.52)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(topX, deckTop);
    ctx.lineTo(VANISH_X + spread, H);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(144, 198, 228, 0.12)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(topX + 1.2, deckTop);
    ctx.lineTo(VANISH_X + spread + 1.4, H);
    ctx.stroke();
  }

  // Subtle wet rainwater surface sheen puddles on the brushed-steel deck
  for (const [dx, dy, drx, dry, col] of [
    [118, deckTop + 16, 28, 9, lighting.neonPrimary],
    [244, deckTop + 18, 30, 9, lighting.neonSecondary],
    [180, deckTop + 48, 48, 9, lighting.puddleSky],
  ]) {
    const wg = ctx.createRadialGradient(dx, dy, 1, dx, dy, drx);
    wg.addColorStop(0, rgba(col, 0.13));
    wg.addColorStop(0.6, rgba(col, 0.04));
    wg.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = wg;
    drawEllipsePath(ctx, dx, dy, drx, dry);
    ctx.fill();
  }

  // Recessed tactical deck ventilation grates near front parapet step
  for (const gx of [46, 282]) {
    ctx.fillStyle = '#090e14';
    ctx.fillRect(gx, deckTop + 5.5, 32, 8.5);
    ctx.fillStyle = '#253340';
    for (let sx = gx + 3; sx < gx + 30; sx += 5) {
      ctx.fillRect(sx, deckTop + 7, 2.2, 5.5);
    }
    ctx.strokeStyle = 'rgba(140, 192, 222, 0.22)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(gx, deckTop + 5.5, 32, 8.5);
  }

  // Static Flanking Defense Hardpoint Bay housings (x = 72, 288, y = 600)
  for (const px of [72, 288]) {
    const py = padCenterY;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.54)';
    drawEllipsePath(ctx, px, py + 6, 23, 9.5);
    ctx.fill();

    const padG = ctx.createLinearGradient(px - 19, py - 9.5, px + 19, py + 9.5);
    padG.addColorStop(0, '#4c6172');
    padG.addColorStop(0.5, '#2b3946');
    padG.addColorStop(1, '#141d26');
    rRect(ctx, px - 20, py - 9.5, 40, 19, 5.5);
    ctx.fillStyle = padG;
    ctx.fill();
    ctx.strokeStyle = '#090e14';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    rRect(ctx, px - 13, py - 5.5, 26, 11, 3.0);
    ctx.fillStyle = '#0e151d';
    ctx.fill();
  }

  // Static Recessed Central Commander Firing Pad Bevel Housing (centered at y = 600, clears Wall HP bar at 626!)
  const cx = VANISH_X;
  const cy = padCenterY;
  const platRx = 52;
  const platRy = 18;

  ctx.fillStyle = '#06090e';
  drawEllipsePath(ctx, cx, cy + 3.5, platRx + 2.5, platRy + 2.5);
  ctx.fill();

  const outerG = ctx.createLinearGradient(cx, cy - platRy, cx, cy + platRy);
  outerG.addColorStop(0.00, '#7c94a6');
  outerG.addColorStop(0.42, '#3d4f5f');
  outerG.addColorStop(1.00, '#18222c');
  ctx.fillStyle = outerG;
  drawEllipsePath(ctx, cx, cy, platRx, platRy);
  ctx.fill();
  ctx.strokeStyle = '#080c12';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const innerPadG = ctx.createRadialGradient(cx, cy - 3.5, 4, cx, cy, platRx - 6);
  innerPadG.addColorStop(0, '#273645');
  innerPadG.addColorStop(1, '#101720');
  ctx.fillStyle = innerPadG;
  drawEllipsePath(ctx, cx, cy, platRx - 7.5, platRy - 4.0);
  ctx.fill();

  // -------------------------------------------------------------------------
  // D. FOREGROUND FLANKING RAMPART WING-BASTIONS & GUARDRAILS
  // -------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const outerX = side < 0 ? 0 : W;
    const innerTopX = side < 0 ? 15 : W - 15;
    const innerBotX = side < 0 ? 26 : W - 26;
    const bastTopY = PARAPET_TOP_Y + 2; // 548
    const bastBotY = H;

    // 1. Cast drop shadow from tall wing-bastion wall onto adjacent steel command deck
    const shG = ctx.createLinearGradient(innerBotX, 0, innerBotX - side * 12, 0);
    shG.addColorStop(0, 'rgba(2, 4, 8, 0.72)');
    shG.addColorStop(1, 'rgba(2, 4, 8, 0)');
    ctx.fillStyle = shG;
    drawPerspectiveQuad(
      ctx,
      innerTopX, bastTopY + 16,
      innerTopX - side * 8, bastTopY + 16,
      innerBotX - side * 12, bastBotY,
      innerBotX, bastBotY
    );
    ctx.fill();

    // 2. Poured-Concrete Wing-Bastion Parapet Wall
    ctx.save();
    drawPerspectiveQuad(ctx, outerX, bastTopY, innerTopX, bastTopY, innerBotX, bastBotY, outerX, bastBotY);
    const wG = ctx.createLinearGradient(outerX, bastTopY, innerBotX, bastBotY);
    wG.addColorStop(0.00, critical ? '#523c38' : '#4c5f70');
    wG.addColorStop(0.55, critical ? '#362724' : '#2d3a46');
    wG.addColorStop(1.00, '#131b23');
    ctx.fillStyle = wG;
    ctx.fill();
    if (concreteTex && safeClip(ctx)) {
      fillTextureTiled(ctx, concreteTex, side < 0 ? 0 : W - 32, bastTopY, 32, bastBotY - bastTopY, 0.48, 0.62, 0.62, 'overlay', side < 0 ? 0 : 32, 0);
    }
    ctx.restore();

    // Inner beveled concrete & titanium wing-wall lip + steel safety guardrail bar
    ctx.strokeStyle = '#080c12';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(innerTopX, bastTopY);
    ctx.lineTo(innerBotX, bastBotY);
    ctx.stroke();

    const railTopX = innerTopX + side * 3.0;
    const railBotX = innerBotX + side * 4.0;
    ctx.strokeStyle = '#6f879a';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(railTopX, bastTopY + 5);
    ctx.lineTo(railBotX, bastBotY - 12);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.rimColor, 0.56);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(railTopX - side * 0.7, bastTopY + 5);
    ctx.lineTo(railBotX - side * 0.7, bastBotY - 12);
    ctx.stroke();

    for (const frac of [0.18, 0.50, 0.82]) {
      const sx = railTopX + (railBotX - railTopX) * frac;
      const sy = bastTopY + 5 + (bastBotY - bastTopY - 17) * frac;
      ctx.fillStyle = '#18222c';
      ctx.fillRect(sx - 2.0, sy - 2.0, 4.0, 4.0);
      ctx.fillStyle = '#92adc0';
      ctx.fillRect(sx - 0.9, sy - 0.9, 1.8, 1.8);
    }

    // 3. Heavy Braided Power Cables snaking out from wing-bastion junction into deck edge
    ctx.strokeStyle = '#080b10';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(innerTopX + side * 4, deckTop + 12);
    ctx.quadraticCurveTo(innerBotX - side * 10, deckTop + 22, innerBotX - side * 20, padCenterY - 2);
    ctx.stroke();
    ctx.strokeStyle = '#2c3944';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.34);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(innerTopX + side * 3, deckTop + 16);
    ctx.quadraticCurveTo(innerBotX - side * 9, deckTop + 26, innerBotX - side * 18, padCenterY + 1);
    ctx.stroke();

    // 4. Tactical Armored Militech Ammo Case & Creased Burlap Sandbags tucked above bottom Wall HP bar
    const baseCaseX = side < 0 ? 3 : W - 24;
    const caseY = deckTop + 22; // 586
    ctx.fillStyle = 'rgba(0, 0, 0, 0.54)';
    ctx.fillRect(baseCaseX + 1.2, caseY + 2.5, 21, 12.5);
    rRect(ctx, baseCaseX, caseY, 21, 12.5, 2.0);
    const cg = ctx.createLinearGradient(baseCaseX, caseY, baseCaseX, caseY + 12.5);
    cg.addColorStop(0, '#44564b');
    cg.addColorStop(1, '#1c2621');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#090f0c';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#687f70';
    ctx.fillRect(baseCaseX + 2, caseY + 1.8, 17, 2.2);
    ctx.fillStyle = lighting.keyLight;
    ctx.fillRect(baseCaseX + 6.5, caseY + 6.2, 8, 2.0);

    const bagBaseX = side < 0 ? 2 : W - 23;
    for (const [bx, by, bw, bh, shade] of [
      [bagBaseX + 1, deckTop + 44, 20, 7.0, '#3b3b34'],
      [bagBaseX,     deckTop + 38, 19, 6.8, '#4b4940'],
      [bagBaseX + (side < 0 ? 1.5 : 0), deckTop + 32, 17.5, 6.4, '#58554a'],
    ]) {
      ctx.fillStyle = 'rgba(2, 4, 8, 0.56)';
      rRect(ctx, bx + 1, by + 2.0, bw, bh, 3.2);
      ctx.fill();
      const sbG = ctx.createLinearGradient(bx, by, bx, by + bh);
      sbG.addColorStop(0.0, lerpColor(shade, '#a6a08c', 0.24));
      sbG.addColorStop(0.5, shade);
      sbG.addColorStop(1.0, lerpColor(shade, '#141410', 0.48));
      rRect(ctx, bx, by, bw, bh, 3.2);
      ctx.fillStyle = sbG;
      ctx.fill();
      ctx.strokeStyle = '#141410';
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(14, 14, 10, 0.45)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.46, by + 1.0);
      ctx.quadraticCurveTo(bx + bw * 0.52, by + bh * 0.55, bx + bw * 0.48, by + bh - 1.0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(220, 214, 192, 0.14)';
      ctx.fillRect(bx + 2.5, by + 1.0, bw - 5, 1.0);
    }

    // Corner Strobe Bollard Housing at (x = 11 / 349, y = PARAPET_BOT_Y + 6 = 570)
    const stX = side < 0 ? 11 : W - 11;
    const stY = PARAPET_BOT_Y + 6;
    ctx.fillStyle = '#141d26';
    rRect(ctx, stX - 4.0, stY - 4.0, 8, 8, 2.0);
    ctx.fill();
    ctx.strokeStyle = '#080c12';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  ctx.restore();
}

function getCachedRampart(damageTier, hasArmor, lighting, hasBoss) {
  const key = `${lighting.biome}|${damageTier}|${hasArmor ? 1 : 0}|${hasBoss ? 1 : 0}`;
  const hit = RAMPART_CACHE.get(key);
  if (hit) {
    RAMPART_CACHE.delete(key);
    RAMPART_CACHE.set(key, hit);
    return hit;
  }
  const cacheH = H - RAMPART_CACHE_TOP;
  const surface = createOffscreenSurface(W * CACHE_SCALE, cacheH * CACHE_SCALE);
  if (!surface) return null;
  surface.ctx.save();
  if (typeof surface.ctx.scale === 'function') {
    surface.ctx.scale(CACHE_SCALE, CACHE_SCALE);
  }
  surface.ctx.translate(0, -RAMPART_CACHE_TOP);
  renderStaticRampartSurface(surface.ctx, damageTier, hasArmor, lighting, hasBoss);
  surface.ctx.restore();

  if (RAMPART_CACHE.size >= MAX_RAMPART_CACHE) {
    const oldestKey = RAMPART_CACHE.keys().next().value;
    if (oldestKey !== undefined) RAMPART_CACHE.delete(oldestKey);
  }
  RAMPART_CACHE.set(key, surface.canvas);
  return surface.canvas;
}

/**
 * Dynamic volumetric searchlight cones + drifting dust/rain motes sweeping
 * downward from the towering fortress wall pods over the lower perimeter fence!
 */
function drawRampartSearchlightPods(ctx, ratio, wallSkills, lighting, time, reduced) {
  const critical = ratio <= 0.35;
  const hasDeflector = wallSkills.has('deflect_ranged');
  const lensCol = critical ? '#ff4834' : (hasDeflector ? '#6ef6ff' : lighting.searchlight);
  const sweep = reduced ? 0 : Math.sin(time * 0.85) * 28;
  const blink = critical && !reduced ? (0.42 + 0.58 * Math.sin(time * 10)) : 1;

  ctx.save();
  for (const [bx, dir] of [[76, -1], [284, 1]]) {
    const podY = FENCE_BASE_Y + 2; // 480 — mounted high on main buttress pier
    const tipX = bx + sweep * dir + dir * 16;
    const tipY = FENCE_BASE_Y - 58; // sweeps out over the lower laser fence

    // Volumetric beam emerging from buttress pod down/out over street trench
    if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
    const bGrad = ctx.createLinearGradient(bx, podY, tipX, tipY);
    bGrad.addColorStop(0.00, rgba(lensCol, 0.38 * blink));
    bGrad.addColorStop(0.45, rgba(lensCol, 0.14 * blink));
    bGrad.addColorStop(1.00, rgba(lensCol, 0));
    ctx.fillStyle = bGrad;
    drawPerspectiveQuad(ctx, bx - 4.5, podY, bx + 4.5, podY, tipX + 34, tipY, tipX - 34, tipY);
    ctx.fill();

    // Drifting dust / rain motes illuminated inside the high wall searchlight cone!
    if (!reduced) {
      ctx.fillStyle = rgba('#f0fbff', 0.44 * blink);
      for (let m = 0; m < 5; m++) {
        const f = ((time * (0.45 + m * 0.11) + m * 0.23 + (dir > 0 ? 0.4 : 0)) % 1);
        const mx = bx + (tipX - bx) * f + Math.sin(time * 2.2 + m * 1.9) * (6 + f * 14);
        const my = podY + (tipY - podY) * f;
        ctx.beginPath();
        ctx.arc(mx, my, 0.8 + (m % 2) * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp optical searchlight lens bloom on the armored buttress emitter pod
    drawGlowSprite(ctx, bx, podY, 12.5, lensCol, 0.85 * blink, 'lighter');
    ctx.fillStyle = rgba('#ffffff', 0.94 * blink);
    ctx.beginPath();
    ctx.arc(bx, podY, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawAegisWallShield(ctx, count, shieldTimer, lighting, time, reduced) {
  const hasShield = count > 0 || shieldTimer > 0;
  if (!hasShield) return;
  const pulse = reduced ? 0.86 : 0.72 + 0.28 * Math.sin(time * 4.6);
  const y = FENCE_BASE_Y - 6;

  ctx.save();
  const shieldG = ctx.createLinearGradient(0, y - 22, 0, y + 14);
  shieldG.addColorStop(0, 'rgba(62, 232, 255, 0)');
  shieldG.addColorStop(0.45, `rgba(74, 238, 255, ${(0.30 * pulse).toFixed(3)})`);
  shieldG.addColorStop(1, 'rgba(32, 162, 230, 0.08)');
  ctx.fillStyle = shieldG;
  ctx.fillRect(0, y - 22, W, 36);

  ctx.strokeStyle = `rgba(128, 246, 255, ${(0.22 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.9;
  for (let hx = 12; hx < W; hx += 24) {
    ctx.beginPath();
    ctx.moveTo(hx, y - 10);
    ctx.lineTo(hx + 8, y - 4);
    ctx.lineTo(hx + 8, y + 4);
    ctx.lineTo(hx, y + 8);
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(138, 246, 255, ${(0.92 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(4, y + 2);
  ctx.quadraticCurveTo(W * 0.5, y - 14, W - 4, y + 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.82 * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(14, y);
  ctx.quadraticCurveTo(W * 0.5, y - 13, W - 14, y);
  ctx.stroke();

  if (count > 0) {
    const shown = Math.min(8, Math.floor(count));
    const spacing = 12;
    const startX = W * 0.5 - ((shown - 1) * spacing) * 0.5;
    for (let i = 0; i < shown; i++) {
      const px = startX + i * spacing;
      const py = y - 11;
      ctx.fillStyle = '#092434';
      ctx.beginPath();
      ctx.moveTo(px, py - 5);
      ctx.lineTo(px + 4.4, py - 2);
      ctx.lineTo(px + 3.4, py + 3);
      ctx.lineTo(px, py + 5.2);
      ctx.lineTo(px - 3.4, py + 3);
      ctx.lineTo(px - 4.4, py - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#76f2ff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = '#b4fbff';
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (count > 8 && typeof ctx.fillText === 'function') {
      const bx = startX + shown * spacing + 10;
      const by = y - 11;
      rRect(ctx, bx - 12, by - 6, 24, 12, 6);
      ctx.fillStyle = 'rgba(8, 28, 42, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#7ef4ff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#e0fcff';
      ctx.font = '800 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`x${count}`, bx, by + 0.5);
    }
  }
  ctx.restore();
}

/**
 * Dynamic live elements on top of the cached concrete/steel rampart & command deck:
 * - Gunfire muzzle-flash reflection on parapet embrasure, wet deck & wing-bastions
 * - Animated skill-tinted power conduits & flanking hardpoint LEDs
 * - Central Commander Firing Pad glowing holographic rings & firing chevrons
 * - Pulsing wing-bastion corner warning strobes + wet deck reflection glints
 * - Critical wall-damage rising smoke & electrical sparks
 */
function drawDynamicRampartDetails(ctx, state, ratio, lighting, time, reduced, muzzleFlash) {
  const critical = ratio <= 0.35;
  const topY = PARAPET_TOP_Y;
  const deckTop = PARAPET_BOT_Y;
  const deckH = H - deckTop;
  const cx = VANISH_X;
  const cy = DECK_HERO_Y - 4; // 600 — centered cleanly beneath Hero boots & above bottom Wall HP bar (626)!
  const flankY = cy;
  const platRx = 52;
  const platRy = 18;

  ctx.save();

  // 1. Subtle Dynamic Muzzle-Flash Bounce Lighting across upper embrasure lip & wet steel deck
  if (muzzleFlash > 0.02) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(116, topY - 8, 128, 10.5);
    safeClip(ctx);
    drawGlowSprite(ctx, VANISH_X, topY - 1, 44, '#ffd984', Math.min(0.24, muzzleFlash * 0.22), 'screen');
    ctx.restore();

    drawGlowSprite(ctx, VANISH_X, deckTop + 20, 118, '#ffe294', Math.min(0.16, muzzleFlash * 0.15), 'screen');

    // Subtle specular reflection catching the sloped inner lips of left & right wing-bastions
    ctx.strokeStyle = rgba('#ffe4a0', Math.min(0.30, muzzleFlash * 0.28));
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(18.0, deckTop + 2);
    ctx.lineTo(24.5, deckTop + deckH * 0.68);
    ctx.moveTo(W - 18.0, deckTop + 2);
    ctx.lineTo(W - 24.5, deckTop + deckH * 0.68);
    ctx.stroke();
  } else {
    // Ambient neon city wash gliding subtly across wet steel command deck (cached glow sprite!)
    drawGlowSprite(ctx, VANISH_X, deckTop + 14, 124, lighting.neonPrimary, 0.11, 'screen');
  }

  // 2. Dynamic Skill-Tinted Power Conduits connecting Flanking Defense Bays -> Central Firing Pad
  const upg = heroUpgrades(state);
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const hasFire = (upg.napalm || 0) > 0 || (upg.shrapnel || 0) > 0 || learned.includes('thermobaric') || learned.includes('fuel_bomb');
  const hasFrost = (upg.cryo_barrage || 0) > 0 || (upg.frostbite || 0) > 0 || learned.includes('dry_ice') || learned.includes('ice_storm');
  const hasTech = (upg.orbital_beam || 0) > 0 || (upg.ricochet || 0) > 0 || learned.includes('high_energy_ray') || learned.includes('guided_laser') || learned.includes('electro_pierce') || learned.includes('arc_electron');
  const hasCar = (upg.armored_car || 0) > 0 || learned.includes('armored_car') || learned.includes('airstrike') || learned.includes('drone');
  const hasWind = learned.includes('cyclone') || learned.includes('air_blade');

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#080c12';
  ctx.lineWidth = 6.8;
  ctx.beginPath();
  ctx.moveTo(72, flankY);
  ctx.lineTo(128, flankY);
  ctx.lineTo(cx, cy + 1.5);
  ctx.lineTo(232, flankY);
  ctx.lineTo(288, flankY);
  ctx.stroke();

  ctx.strokeStyle = '#2d3f4e';
  ctx.lineWidth = 3.0;
  ctx.stroke();

  const conduitActive = hasFire || hasFrost || hasTech || hasCar || hasWind;
  const conduitPulse = reduced ? 0.72 : 0.45 + 0.45 * Math.sin(time * 4.2);
  const conduitCol = hasTech ? '#5cf4ff'
    : hasFire ? '#ff8238'
    : hasFrost ? '#82ecff'
    : hasWind ? '#5ceea4'
    : lighting.neonPrimary;
  ctx.strokeStyle = rgba(conduitCol, conduitActive ? conduitPulse : 0.28);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 3. Flanking Hardpoint Bay Optical Core LEDs (x = 72, 288, y = 600)
  for (const [px, accent, lit] of [
    [72,  hasFire ? '#ff7c32' : hasCar ? '#f4c64e' : lighting.neonPrimary, hasFire || hasCar],
    [288, hasFrost ? '#78f0ff' : hasWind ? '#60e8a4' : lighting.neonSecondary, hasFrost || hasTech || hasWind],
  ]) {
    const py = flankY;
    const pulse = reduced ? 0.82 : 0.52 + 0.48 * Math.sin(time * 3.6 + px);
    const col = lit ? accent : lighting.neonPrimary;
    drawGlowSprite(ctx, px, py, lit ? 13 : 8.5, col, (lit ? 0.42 : 0.20) * pulse, 'lighter');
    ctx.fillStyle = rgba(col, lit ? pulse : 0.36);
    ctx.beginPath();
    ctx.arc(px, py, 4.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', lit ? 0.68 * pulse : 0.22);
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  // 4. Central Commander Firing Pad Holographic Tactical Rings & Chevrons (cx = 180, cy = 600)
  const padHalo = ctx.createRadialGradient(cx, cy, 7, cx, cy, 60);
  padHalo.addColorStop(0, rgba(lighting.neonPrimary, 0.22 + muzzleFlash * 0.28));
  padHalo.addColorStop(0.55, rgba(lighting.keyLight, 0.12 + muzzleFlash * 0.16));
  padHalo.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = padHalo;
  drawEllipsePath(ctx, cx, cy, 60, 24);
  ctx.fill();

  const ringPulse = reduced ? 0.78 : 0.56 + 0.34 * Math.sin(time * 2.8);
  ctx.strokeStyle = rgba(lighting.neonPrimary, ringPulse);
  ctx.lineWidth = 1.8;
  drawEllipsePath(ctx, cx, cy, platRx - 7.5, platRy - 3.6);
  ctx.stroke();

  ctx.strokeStyle = rgba(lighting.keyLight, ringPulse * 0.74);
  ctx.lineWidth = 1.0;
  drawEllipsePath(ctx, cx, cy, platRx - 15.5, platRy - 7.5);
  ctx.stroke();

  // Forward firing alignment chevrons pointing over parapet toward battlefield
  ctx.strokeStyle = rgba(lighting.keyLight, 0.54 + muzzleFlash * 0.38);
  ctx.lineWidth = 1.4;
  for (const dy of [-8.5, -13]) {
    ctx.beginPath();
    ctx.moveTo(cx - 7.5, cy + dy + 2.8);
    ctx.lineTo(cx, cy + dy);
    ctx.lineTo(cx + 7.5, cy + dy + 2.8);
    ctx.stroke();
  }

  // Cardinal glowing pad lock lights
  ctx.fillStyle = lighting.keyLight;
  for (const [tx, ty] of [[cx, cy - platRy + 2.2], [cx, cy + platRy - 2.2], [cx - platRx + 5.2, cy], [cx + platRx - 5.2, cy]]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Pulsing Wing-Bastion Tactical Warning Strobes (`x = 11`, `x = 349`, `y = 570`) + Wet Deck Glints!
  for (const [stX, ph] of [[11, 0], [W - 11, Math.PI]]) {
    const stY = PARAPET_BOT_Y + 6;
    const strobeCol = critical ? '#ff3c34' : lighting.keyLight;
    const stPulse = reduced
      ? 0.75
      : critical
        ? (0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * 8.5 + ph), 2))
        : (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.0 + ph), 3));

    drawGlowSprite(ctx, stX, stY, 12, strobeCol, 0.68 * stPulse, 'lighter');
    ctx.fillStyle = rgba('#fff4d8', 0.92 * stPulse);
    ctx.beginPath();
    ctx.arc(stX, stY, 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Subtle colored reflection glint cast onto nearby wet steel deck
    const reflX = stX < VANISH_X ? stX + 18 : stX - 18;
    drawGlowSprite(ctx, reflX, stY + 10, 14, strobeCol, 0.16 * stPulse, 'screen');
  }

  // 6. Progressive Parapet Damage Rising Smoke, Sparks & Shorting Conduit Arcs (<40% & <20%)
  if (ratio < 0.40 && !reduced) {
    const severe = ratio < 0.20;
    const vents = severe ? [58, 142, 180, 218, 296] : [58, 180, 296];
    for (let i = 0; i < vents.length; i++) {
      const sx = vents[i];
      const cyc = (time * (severe ? 1.05 : 0.82) + i * 0.27) % 1;
      const sy = topY + 2 - cyc * (severe ? 28 : 22);
      ctx.save();
      ctx.globalAlpha = (1 - cyc) * (severe ? 0.44 : 0.32);
      ctx.fillStyle = '#191416';
      ctx.beginPath();
      ctx.arc(sx + Math.sin(time * 3.4 + i) * 5, sy, (severe ? 4.2 : 3.4) + cyc * 7.8, 0, Math.PI * 2);
      ctx.fill();
      if (cyc < (severe ? 0.58 : 0.42)) {
        const spA = ((severe ? 0.58 : 0.42) - cyc) * 1.9;
        ctx.globalAlpha = clamp(spA, 0, 1);
        ctx.fillStyle = (severe && (i & 1) === 1) ? '#ff543c' : '#ffba48';
        ctx.fillRect(sx + Math.cos(time * 11 + i * 2) * 8, sy + 5, 2.0, 2.0);
        if (severe) {
          ctx.fillStyle = '#fff0b8';
          ctx.fillRect(sx - Math.sin(time * 13 + i) * 6, sy + 7, 1.4, 1.4);
        }
      }
      ctx.restore();
    }
    // Below 20% HP: intermittent crackling conduit sparks across the shattered parapet lip
    if (severe) {
      const arcFlick = Math.sin(time * 24) * Math.cos(time * 13);
      if (arcFlick > 0.35) {
        const ax = (Math.floor(time * 7) % 2 === 0) ? 142 : 218;
        drawGlowSprite(ctx, ax, topY + 2, 11, '#ff6a38', 0.48 * arcFlick, 'lighter');
        ctx.strokeStyle = `rgba(255, 232, 160, ${(0.82 * arcFlick).toFixed(3)})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(ax - 7, topY + 2);
        ctx.lineTo(ax - 2, topY - 1.5);
        ctx.lineTo(ax + 3, topY + 3.5);
        ctx.lineTo(ax + 8, topY + 1.0);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

// The short-screen fit reveals up to 27 logical pixels on each side of
// the original Canvas painting. Continue the metal facade into that margin
// without stretching the pavement or changing the aiming coordinate grid.
function drawExpandedFlanks(ctx,lighting) {
  for(const side of [-1,1]) {
    const x=side<0 ? 0 : W;
    const led=side<0?lighting.neonPrimary:lighting.neonSecondary;
    const strip=(d,y,w,h,color)=>{
      ctx.fillStyle=color;
      ctx.fillRect(x+side*d,y,side*w,h);
    };
    strip(0,0,40,H,'#0e1825');
    strip(2,0,4,H,'#1a293a');
    strip(8,0,1,H,'#29384b');
    strip(17,0,7,H,'#172536');
    strip(0,0,1,H,'#060d16');
    for(let y=103;y<520;y+=83) {
      strip(1,y,26,2,'#090e17');
      strip(1,y+2,28,1,'#35444e');
      strip(3,y+12,2,9,led);
    }
    strip(0,526,40,5,'#354656');
    strip(2,527,23,1.5,led);
    strip(0,539,40,4,'#08101b');
    strip(0,553,40,6,'#273649');
    strip(1,562,32,1.5,'#a0763e');
    strip(8,570,2,30,'#455d72');
  }
}

// =========================================================================
// MINIMAL-CTX FALLBACK (for unit tests with fillRect-only stubs)
// =========================================================================
function drawMinimalFallback(ctx, ratio, lighting) {
  // 1. Sky
  ctx.fillStyle = lighting.skyMid || '#1a2c38';
  ctx.fillRect(0, 0, W, HORIZON_Y);
  // 2. Street boulevard (covers ARENA.fenceY = 512 cleanly)
  ctx.fillStyle = lighting.roadTint || '#2a3940';
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y - HORIZON_Y);
  // 3. Fortified wall & compressed rampart parapet
  ctx.fillStyle = ratio > 0.35 ? '#8ca0ae' : '#6c4d48';
  ctx.fillRect(0, FENCE_BASE_Y, W, PARAPET_BOT_Y - FENCE_BASE_Y);
  // 4. Elevated command deck (zero 48x48 tower grid cells!)
  ctx.fillStyle = '#16202a';
  ctx.fillRect(0, PARAPET_BOT_Y, W, H - PARAPET_BOT_Y);
}

// =========================================================================
// PUBLIC EXPORTS: `drawWorld`, `drawRampartForeground`, `drawIcon`
// =========================================================================
export function drawWorld(ctx, state, options) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const reduced = Boolean(opts.reducedMotion || opts.settings?.reducedMotion);
  const ratio = fenceRatio(state);
  const hasBoss = typeof opts.hasBoss === 'boolean' ? opts.hasBoss : hasLiveBoss(state);
  const lighting = opts.lighting || getBiomeLighting(state, hasBoss);
  const profile = resolveBiomeProfile(lighting);
  const muzzleFlash = clamp(Number.isFinite(opts.muzzleFlash) ? opts.muzzleFlash : 0, 0, 1);

  if (!isRichCtx(ctx)) {
    drawMinimalFallback(ctx, ratio, lighting);
    return;
  }

  ctx.save();
  try {
    // 1. Blit 2× Retina cached static backdrop (painterly fBm sky, 3-tier skyline,
    //    mip-foreshortened asphalt texture, shaded cracks, 3D street canyon!)
    const cached = typeof ctx.drawImage === 'function' ? getCachedBackdrop(lighting, profile, hasBoss) : null;
    if (cached) {
      ctx.drawImage(cached, 0, 0, W, H);
    } else {
      renderStaticBackdrop(ctx, lighting, profile, hasBoss);
    }

    if (opts.overscan) drawExpandedFlanks(ctx,lighting);

    // 2. Dynamic animated sky (aurora, stars, sweeping sky searchlights, beacons, holo scanlines, bokeh AV streams)
    drawLiveSkyAnimation(ctx, lighting, profile, time, reduced, hasBoss);

    // 3. Lightweight animated wet-puddle glints & muzzle-flash bounce (static puddles baked in cache!)
    drawLivePuddleGlints(ctx, lighting, profile, time, reduced, muzzleFlash);

    // 4. Lightweight animated car hazard blinkers & flickering streetlamp accent (static cones baked!)
    drawLiveStreetlampAccents(ctx, lighting, profile, time, reduced);

    // 5. Long-range wall-mounted sweeping searchlights washing across boulevard kill-zone
    drawWallSearchlights(ctx, lighting, time, reduced, hasBoss);

    // 6. Ambient biome street weather & boss crimson tension wash
    drawBackdropWeather(ctx, lighting, profile, time, reduced, hasBoss);
  } finally {
    ctx.restore();
  }
}

/**
 * Elevated Rampart Foreground Layer — called by `renderer.js` AFTER ground/air
 * zombies and BEFORE the Hero & rampart defenders, establishing unmistakable 3D
 * concrete & titanium fortress elevation above the street perimeter fence!
 */
export function drawRampartForeground(ctx, state, options) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const reduced = Boolean(opts.reducedMotion || opts.settings?.reducedMotion);
  const ratio = fenceRatio(state);
  const hasBoss = typeof opts.hasBoss === 'boolean' ? opts.hasBoss : hasLiveBoss(state);
  const lighting = opts.lighting || getBiomeLighting(state, hasBoss);
  const muzzleFlash = clamp(Number.isFinite(opts.muzzleFlash) ? opts.muzzleFlash : 0, 0, 1);
  const immunity = wallImmunityCount(state);
  const shieldTimer = Number.isFinite(state?.fence?.shieldTimer) ? state.fence.shieldTimer : 0;
  const wallSkills = unlockedWallSkillSet(state);
  const fireMoatActive = Array.isArray(state?.hazards)
    && state.hazards.some((h) => h && h.kind === 'wall_fire_moat');

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = ratio > 0.35 ? '#7c92a2' : '#6c4d48';
    ctx.fillRect(0, PARAPET_TOP_Y, W, PARAPET_BOT_Y - PARAPET_TOP_Y);
    ctx.fillStyle = '#16202a';
    ctx.fillRect(0, PARAPET_BOT_Y, W, H - PARAPET_BOT_Y);
    return;
  }

  const damageTier = ratio < 0.20 ? 3 : ratio < 0.40 ? 2 : ratio < 0.70 ? 1 : 0;
  const hasArmor = wallSkills.has('reinforced_armor');

  ctx.save();
  try {
    // 1. Street-level reinforced barricade, plasma/electric perimeter fence & fire moat trench
    drawLowerPerimeterFence(ctx, ratio, wallSkills, lighting, time, reduced, fireMoatActive);

    // 2. Blit 2× Retina cached compressed concrete fortress cliff face, 6 downward-tapering
    //    buttresses, overhang AO shadow, clean parapet, gunmetal command deck & wing-bastions!
    const cachedRampart = typeof ctx.drawImage === 'function'
      ? getCachedRampart(damageTier, hasArmor, lighting, hasBoss)
      : null;
    if (cachedRampart) {
      ctx.drawImage(cachedRampart, 0, RAMPART_CACHE_TOP, W, H - RAMPART_CACHE_TOP);
    } else {
      renderStaticRampartSurface(ctx, damageTier, hasArmor, lighting, hasBoss);
    }

    // 3. Angled volumetric wall searchlight cones + drifting dust/rain motes over lower fence
    drawRampartSearchlightPods(ctx, ratio, wallSkills, lighting, time, reduced);

    // 4. Glowing hexagonal Aegis Wall Immunity barrier & stack pips
    drawAegisWallShield(ctx, immunity, shieldTimer, lighting, time, reduced);

    // 5. Dynamic muzzle bounce, conduits, firing pad holo-rings, bastion strobes & damage smoke
    drawDynamicRampartDetails(ctx, state, ratio, lighting, time, reduced, muzzleFlash);
  } finally {
    ctx.restore();
  }
}

/** Crisp 3D-styled cyber vector icon drawer (kept exported for compatibility). */
export function drawIcon(ctx, id, x, y, size = 16) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const s = Math.max(8, Number.isFinite(size) ? size : 16);
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.36;
  const key = String(id || '').toLowerCase();

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#f0cb72';
    ctx.fillRect(x + 2, y + 2, Math.max(2, s - 4), Math.max(2, s - 4));
    return;
  }

  ctx.save();
  try {
    rRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, s * 0.22);
    const bg = ctx.createLinearGradient(x, y, x, y + s);
    bg.addColorStop(0, '#1b2a38');
    bg.addColorStop(1, '#0c141d');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#4e748c';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const color = key.includes('fire') || key.includes('napalm') || key.includes('thermo') || key.includes('fuel') || key.includes('burn') ? '#ff6c30'
      : key.includes('frost') || key.includes('cryo') || key.includes('ice') || key.includes('slow') ? '#74efff'
      : key.includes('light') || key.includes('elec') || key.includes('arc') || key.includes('stun') ? '#ffe44a'
      : key.includes('wind') || key.includes('cyclone') || key.includes('blade') ? '#5ceea8'
      : key.includes('energy') || key.includes('ray') || key.includes('laser') || key.includes('orbital') ? '#d46eff'
      : key.includes('poison') ? '#80e85c'
      : '#f4cc6a';

    const orbG = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.12, cx, cy, r);
    orbG.addColorStop(0, '#ffffff');
    orbG.addColorStop(0.35, color);
    orbG.addColorStop(1, lerpColor(color, '#0a1018', 0.55));
    ctx.fillStyle = orbG;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}
